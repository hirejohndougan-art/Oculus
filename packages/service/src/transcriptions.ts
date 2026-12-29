/**
 * Volunteer transcription through the service (T-140a, D-504; core:
 * `@oculus/core/transcriptions`; storage: migration 0554).
 *
 * - **Opening a record** for transcription invites the public to read and
 *   type up its pages, so it takes `records.publish` where the record is
 *   (and the record must be on a site). Closing it takes the same. Reading
 *   whether it is open takes seeing the record.
 * - **Taking a page** (`receiveTranscription`) is for the public host only,
 *   as `PUBLIC_TRANSCRIPTION_ACTOR` (a `system:` job, no person): the
 *   record must be open on that site and public there now, and the file one
 *   of its public files or of a public scan of it (`public_record_files`
 *   decides). Core checks the volunteer's name, email and text; the text is
 *   kept as a page's text is (`cleanPageText`). At most
 *   `MAX_TRANSCRIPTIONS_PER_SITE_PER_DAY` a site in any 24 hours (counted
 *   under the site's lock), and at most
 *   `MAX_TRANSCRIPTIONS_PER_SENDER_PER_DAY` of them from one volunteer email
 *   address, or from one client address the public host names (`sender`,
 *   counted in the database, so one-request mode keeps it; S-507). The
 *   public host adds its seal, timing and honeypot, as for forms (D-150,
 *   D-173; T-140c).
 * - **Erasing an address** (`eraseTranscriptionEmail`, S-507): a site's
 *   managers erase a volunteer's email address from every page they sent
 *   there, at their request; the text, the review, the name and the credit
 *   stay. Rejected sends are deleted three months after their review (the
 *   hourly cleanup).
 *   The answer says only that it was taken.
 * - **Reviewing** is for those who may edit the site's whole catalog: the
 *   queue, approving and rejecting. A volunteer's email address is shown
 *   only to the site's managers (`site.settings`). Approving writes the
 *   text as the page's text, marked a person's (never replaced by OCR), and
 *   the page done. It is public only when the reviewer says so and may
 *   publish there (D-033); otherwise it is staff-only text.
 * - **Structured transcription** (T-140b, D-509): a record may be opened
 *   with columns (`{ open: true, columns }`, 1 to 30 names); it then takes
 *   rows instead of free text, one cell per column, kept as a table and as
 *   the page's text (tab-separated, the column names first). Changing the
 *   columns of an open record takes the same permission as opening it;
 *   pages already sent keep the columns they were sent with. The approved
 *   tables are read by anyone who may see the record.
 * - **Credits** list, for the public host or staff, the names of
 *   volunteers who agreed to be credited and their approved pages, never
 *   an email address.
 */
import {
  holdsForWholeCatalog,
  isRecordId,
  isSiteId,
  issue,
  normalizeEmail,
  permits,
} from "@oculus/core";
import type { OrganizationId, RecordId, SiteId, UserId } from "@oculus/core";
import {
  MAX_REVIEW_NOTE,
  PUBLIC_TRANSCRIPTION_ACTOR,
  transcriptionProgress,
  validateTranscriptionColumns,
  validateVolunteerTranscription,
} from "@oculus/core/transcriptions";
import {
  lockRecord,
  readRecordPlace,
  siteOfOrganization,
  spendFormSeal,
  sql,
  takeRequestCount,
  type Queryable,
} from "@oculus/db";
import {
  countRecentTranscriptions,
  countSenderTranscriptions,
  eraseVolunteerEmail,
  fileOwner,
  insertTranscription,
  listApprovedTables,
  listCreditedVolunteers,
  listTranscriptions,
  listTranscribableFiles,
  readRecordTitle,
  readTranscriptionPageStates,
  lockSiteTranscriptions,
  lockTranscriptionPage,
  publicPageFile,
  readTranscription,
  readTranscriptionCounts,
  readTranscriptionOpening,
  recordPublicOnSite,
  reviewTranscription,
  writeTranscriptionOpening,
  writeTranscriptionPage,
  type StoredTranscription,
  type TranscriptionTable,
} from "@oculus/db/on-demand";
import { readFileText, saveFileText } from "@oculus/db/on-demand";
import {
  RecordAccess,
  nagpraKeepsFiles,
  nagpraKept,
  nagpraViewer,
  noSuchRecord,
  readAccess,
} from "./access.js";
import { hasOnly, own, type Runner } from "./admin.js";
import { cleanPageText, MAX_PAGE_TEXT, MAX_TEXT_PAGE, onePage, takesText } from "./file-texts.js";
import type { ServiceRefusal, ServiceResult } from "./service.js";

/** The actor the public host takes transcriptions as. */
export { PUBLIC_TRANSCRIPTION_ACTOR };
/** The most transcriptions a site takes in any 24 hours. */
export const MAX_TRANSCRIPTIONS_PER_SITE_PER_DAY = 500;
/**
 * The most a site takes in any 24 hours from one sender (S-507, D-562): one
 * volunteer email address, and one client address the public host names.
 */
export const MAX_TRANSCRIPTIONS_PER_SENDER_PER_DAY = 100;
/** The most transcriptions listed at once. */
export const MAX_TRANSCRIPTIONS_LISTED = 100;
/** The transcriptions the review screen reads at a time (S-1755). */
export const TRANSCRIPTIONS_PER_PAGE = 25;
/** The most approved tables read for one record at once. */
export const MAX_TABLES_LISTED = 500;

export interface TranscriptionOpeningView {
  readonly recordId: RecordId;
  readonly open: boolean;
  readonly siteId: SiteId | null;
  readonly pagesNeedingReview: number;
  readonly pagesDone: number;
  /** The columns it takes rows in (T-140b), or null for free text. */
  readonly columns: readonly string[] | null;
  /** Whether the person may open or close it. */
  readonly canChange: boolean;
}

/** A transcription as reviewers see it: the email address only for the site's managers. */
export type TranscriptionView = Omit<StoredTranscription, "volunteerEmail"> & {
  readonly volunteerEmail: string | null;
};

/** A page of a site's transcriptions, and where the next one goes on from (S-1755). */
export interface TranscriptionQueue {
  readonly transcriptions: readonly TranscriptionView[];
  /** Pass as `after` for the next ones; `null` when there are no more. */
  readonly next: string | null;
}

/** One page a volunteer may type up (T-140c). */
export interface TranscriptionTargetPage {
  /** The digital asset the file belongs to: its public address is under it. */
  readonly fileRecordId: RecordId;
  readonly fileId: string;
  readonly mediaType: string;
  readonly page: number;
  readonly state: "open" | "needs_review" | "done";
}

export interface TranscriptionTargetView {
  readonly recordId: RecordId;
  readonly title: string;
  /** The columns rows are typed in (T-140b), or null for free text. */
  readonly columns: readonly string[] | null;
  readonly pages: readonly TranscriptionTargetPage[];
  readonly done: number;
  readonly needsReview: number;
  /** Done, as a whole percentage of the pages listed. */
  readonly percent: number;
}

/** At most this many pages are listed for one record. */
export const MAX_TARGET_PAGES = 500;
/** A PDF the server never read: at most this many pages offered, one after another (D-606). */
export const MAX_UNREAD_PDF_PAGES = 30;

/** Whether the public host sends a file in this scan state (as `publicFileServed`). */
function servedScanState(state: string | null): boolean {
  return state !== "infected" && state !== "pending" && state !== "failed";
}

export interface TranscriptionOperations {
  transcriptionOpening(
    context: unknown,
    recordId: unknown,
  ): Promise<ServiceResult<TranscriptionOpeningView>>;
  /**
   * Opens a record for transcription on its home site (`{ open: true }`,
   * with `columns` for rows, T-140b) or closes it (`{ open: false }`).
   */
  setTranscriptionOpening(
    context: unknown,
    recordId: unknown,
    request: unknown,
  ): Promise<ServiceResult<TranscriptionOpeningView>>;
  /** Takes one page a volunteer typed up (the public host only). */
  receiveTranscription(
    context: unknown,
    siteId: unknown,
    recordId: unknown,
    fileId: unknown,
    page: unknown,
    transcription: unknown,
    /**
     * `sender`: the client address (or a key for it) the public host counts
     * (S-507); `sealNonce`: the form's seal, spent with the send (T-140c,
     * D-606: a seal spent already is `seal_spent`).
     */
    options?: { readonly sender?: unknown; readonly sealNonce?: unknown },
  ): Promise<ServiceResult<{ readonly id: string; readonly receivedAt: string }>>;
  /**
   * What the public item page offers a volunteer (T-140c, the public host
   * only): the open record's title, its columns (or null), and its pages,
   * each open, waiting for review or done, with the progress.
   */
  transcriptionTarget(
    context: unknown,
    siteId: unknown,
    recordId: unknown,
  ): Promise<ServiceResult<TranscriptionTargetView>>;
  /** Whether the record takes transcriptions on the site now (the public host only). */
  transcriptionOpenHere(
    context: unknown,
    siteId: unknown,
    recordId: unknown,
  ): Promise<ServiceResult<boolean>>;
  /** Erases a volunteer's email address from their pages on a site (`{ email }`; its managers). */
  eraseTranscriptionEmail(
    context: unknown,
    siteId: unknown,
    request: unknown,
  ): Promise<ServiceResult<{ readonly erased: number }>>;
  /** A site's transcriptions in one state (`pending` first), newest first. */
  listTranscriptions(
    context: unknown,
    siteId: unknown,
    options?: { readonly state?: unknown },
  ): Promise<ServiceResult<readonly TranscriptionView[]>>;
  /**
   * The same, `TRANSCRIPTIONS_PER_PAGE` at a time (S-1755): `after` is the
   * `next` given, so the oldest waiting are reached however many there are.
   */
  transcriptionQueue(
    context: unknown,
    siteId: unknown,
    options?: { readonly state?: unknown; readonly after?: unknown },
  ): Promise<ServiceResult<TranscriptionQueue>>;
  /** Approves one: its text becomes the page's text (`{ public, note? }`). */
  approveTranscription(
    context: unknown,
    transcriptionId: unknown,
    request: unknown,
  ): Promise<ServiceResult<TranscriptionView>>;
  /** Rejects one (`{ note? }`); the page is open again unless others wait. */
  rejectTranscription(
    context: unknown,
    transcriptionId: unknown,
    request: unknown,
  ): Promise<ServiceResult<TranscriptionView>>;
  /** The credited volunteers of a site and their approved pages (no email addresses). */
  transcriptionCredits(
    context: unknown,
    siteId: unknown,
  ): Promise<ServiceResult<readonly { readonly name: string; readonly pages: number }[]>>;
  /** A record's progress, for the public host: pages done and waiting, and a percentage of `pages`. */
  transcriptionProgress(
    context: unknown,
    siteId: unknown,
    recordId: unknown,
    pages: unknown,
  ): Promise<
    ServiceResult<{ readonly done: number; readonly needsReview: number; readonly percent: number }>
  >;
  /** A record's approved tables (T-140b): each page's latest approved rows. */
  transcriptionTables(
    context: unknown,
    recordId: unknown,
  ): Promise<
    ServiceResult<
      readonly (TranscriptionTable & {
        readonly fileId: string;
        readonly page: number;
        readonly approvedAt: string;
      })[]
    >
  >;
}

function refusal(path: (string | number)[], code: string, message: string): ServiceRefusal {
  return { ok: false, issues: [issue(path, code, message)] };
}

const UNKNOWN_SITE = (): ServiceRefusal =>
  refusal(["siteId"], "unknown_site", "There is no such site here.");
const NOT_OPEN = (): ServiceRefusal =>
  refusal(["recordId"], "not_open", "This item isn't open for transcription.");
const UNKNOWN_TRANSCRIPTION = (): ServiceRefusal =>
  refusal(["transcriptionId"], "unknown_transcription", "There is no such transcription here.");
const NOT_PERMITTED = (): ServiceRefusal =>
  refusal([], "not_permitted", "You don't have permission to do this.");
const PUBLIC_ONLY = (): ServiceRefusal =>
  refusal(["context", "actor"], "not_permitted", "Only the public site takes transcriptions.");

function noteOf(request: unknown): string | null | undefined {
  const note = own(request, "note");
  if (note === undefined || note === null) return null;
  if (typeof note !== "string") return undefined;
  const text = note.trim().normalize("NFC");
  if (Array.from(text).length > MAX_REVIEW_NOTE || /[\p{Cc}]/u.test(text.replace(/\n/g, ""))) {
    return undefined;
  }
  return text === "" ? null : text;
}

export function transcriptionOperations(run: Runner, clock: () => Date): TranscriptionOperations {
  /** The record under its lock, and whether the person may publish it. */
  async function recordFor(
    tx: Queryable,
    who: { organizationId: OrganizationId; actor: string },
    recordId: unknown,
    mode: "read" | "write",
  ): Promise<
    | {
        ok: true;
        recordId: RecordId;
        siteId: SiteId | null;
        userId: UserId;
        publishes: boolean;
        /** Whether the person holds `nagpra.view` where it is (T-171b3b, D-605). */
        nagpraViews: () => Promise<boolean>;
      }
    | ServiceRefusal
  > {
    if (!isRecordId(recordId)) {
      return refusal(["recordId"], "invalid_id", "A record ID is a lowercase version 4 UUID.");
    }
    const access = await readAccess(tx, who.organizationId, who.actor, { lock: true });
    if (!access.ok) return access;
    const checker = new RecordAccess(tx, who.organizationId, access.value, mode);
    await checker.settle();
    if (
      (await lockRecord(
        tx,
        who.organizationId,
        recordId,
        mode === "write" ? "no_key_update" : "share",
      )) === undefined
    ) {
      return noSuchRecord();
    }
    const place = await readRecordPlace(tx, who.organizationId, recordId);
    if (place === undefined) return noSuchRecord();
    const position = {
      kind: place.kind,
      id: recordId,
      parentId: place.parentId,
      represents: place.represents,
      siteId: place.siteId,
    };
    const seen = await checker.onRecord(position, []);
    if (seen) return seen;
    const publishes = (await checker.onRecord(position, ["records.publish"])) === undefined;
    return {
      ok: true,
      recordId,
      siteId: place.siteId,
      userId: access.userId,
      publishes,
      nagpraViews: nagpraViewer(checker, recordId, place),
    };
  }

  async function openingView(
    tx: Queryable,
    organizationId: OrganizationId,
    found: { recordId: RecordId; publishes: boolean },
  ): Promise<TranscriptionOpeningView> {
    const opening = await readTranscriptionOpening(tx, organizationId, found.recordId);
    const counts = await readTranscriptionCounts(tx, organizationId, found.recordId);
    return Object.freeze({
      recordId: found.recordId,
      open: opening !== undefined,
      siteId: opening?.siteId ?? null,
      pagesNeedingReview: counts.needsReview,
      pagesDone: counts.done,
      columns: opening?.columns ?? null,
      canChange: found.publishes,
    });
  }

  /** The site, and what the person may do with its transcriptions. */
  async function reviewerOf(
    tx: Queryable,
    who: { organizationId: OrganizationId; actor: string },
    siteId: unknown,
  ): Promise<
    | {
        ok: true;
        siteId: SiteId;
        userId: UserId;
        manages: boolean;
        publishes: boolean;
        /** `nagpra.view` for the whole catalog (T-171b3b, D-605): sees marked records' pages. */
        nagpraViews: boolean;
      }
    | ServiceRefusal
  > {
    const access = await readAccess(tx, who.organizationId, who.actor);
    if (!access.ok) return access;
    if (!isSiteId(siteId) || !(await siteOfOrganization(tx, who.organizationId, siteId))) {
      return UNKNOWN_SITE();
    }
    // One the person can't review answers like a missing one.
    if (!holdsForWholeCatalog(access.value, "records.edit", siteId)) return UNKNOWN_SITE();
    return {
      ok: true,
      siteId,
      userId: access.userId,
      manages: permits(access.value, "site.settings", { on: "site", siteId }),
      publishes: holdsForWholeCatalog(access.value, "records.publish", siteId),
      nagpraViews:
        access.value.systemManager || holdsForWholeCatalog(access.value, "nagpra.view", siteId),
    };
  }

  /**
   * The records among `ids` whose pages are kept from a reviewer without
   * `nagpra.view` (T-171b3b, D-605): marked, or a scan of a marked record.
   */
  async function nagpraMarkedAmong(
    tx: Queryable,
    organizationId: OrganizationId,
    ids: readonly string[],
  ): Promise<ReadonlySet<string>> {
    if (ids.length === 0) return new Set();
    const rows = await tx.rows<{ id: string }>(sql`
      SELECT r.id::text AS id FROM public.records r
      WHERE r.organization_id = ${organizationId}::uuid
        AND r.id = ANY(${[...new Set(ids)]}::uuid[])
        AND public.record_nagpra_hides(r)`);
    return new Set(rows.map((r) => r.id));
  }

  function shown(t: StoredTranscription, manages: boolean): TranscriptionView {
    return Object.freeze({ ...t, volunteerEmail: manages ? t.volunteerEmail : null });
  }

  /** A site's transcriptions in one state, newest first, at most `limit` after `options.after`. */
  async function queueOf(
    tx: Queryable,
    who: { organizationId: OrganizationId; actor: string },
    siteId: unknown,
    options: { readonly state?: unknown; readonly after?: unknown },
    limit: number,
  ): Promise<ServiceResult<TranscriptionQueue>> {
    const reviewer = await reviewerOf(tx, who, siteId);
    if (!reviewer.ok) return reviewer;
    const state = options.state ?? "pending";
    if (state !== "pending" && state !== "approved" && state !== "rejected") {
      return refusal(["state"], "invalid_state", "A state is pending, approved or rejected.");
    }
    const after = options.after;
    if (after !== undefined && !isRecordId(after)) {
      return refusal(["after"], "invalid_cursor", "This isn't where a list goes on from.");
    }
    // One more than fits says whether there are more.
    const found = await listTranscriptions(
      tx,
      who.organizationId,
      reviewer.siteId,
      state,
      limit + 1,
      after,
    );
    const rows = found.slice(0, limit);
    // A marked record's pages are left out for a reviewer without
    // `nagpra.view` (T-171b3b, D-605): text is the page's content.
    const kept = reviewer.nagpraViews
      ? new Set<string>()
      : await nagpraMarkedAmong(
          tx,
          who.organizationId,
          rows.flatMap((t) => [t.recordId, ...(t.fileRecordId === null ? [] : [t.fileRecordId])]),
        );
    return {
      ok: true,
      value: Object.freeze({
        transcriptions: Object.freeze(
          rows
            .filter(
              (t) =>
                !kept.has(t.recordId) && (t.fileRecordId === null || !kept.has(t.fileRecordId)),
            )
            .map((t) => shown(t, reviewer.manages)),
        ),
        next: found.length > limit ? (rows.at(-1)?.id ?? null) : null,
      }),
    };
  }

  /** The transcription under its lock, if the person may review it. */
  async function reviewed(
    tx: Queryable,
    who: { organizationId: OrganizationId; actor: string },
    id: unknown,
  ): Promise<
    | {
        ok: true;
        t: StoredTranscription;
        reviewer: { userId: UserId; manages: boolean; publishes: boolean };
      }
    | ServiceRefusal
  > {
    if (typeof id !== "string" || !isRecordId(id)) return UNKNOWN_TRANSCRIPTION();
    const t = await readTranscription(tx, who.organizationId, id, { lock: true });
    if (t === undefined) return UNKNOWN_TRANSCRIPTION();
    const reviewer = await reviewerOf(tx, who, t.siteId);
    if (!reviewer.ok) return UNKNOWN_TRANSCRIPTION();
    // A marked record's page, only for `nagpra.view` (T-171b3b, D-605).
    if (
      !reviewer.nagpraViews &&
      (
        await nagpraMarkedAmong(tx, who.organizationId, [
          t.recordId,
          ...(t.fileRecordId === null ? [] : [t.fileRecordId]),
        ])
      ).size > 0
    ) {
      return nagpraKept();
    }
    if (t.state !== "pending") {
      return refusal(["transcriptionId"], "already_reviewed", "This one has been reviewed.");
    }
    return { ok: true, t, reviewer };
  }

  return {
    transcriptionOpening(context, recordId) {
      return run("transcriptionOpening", context, async (tx, who) => {
        const found = await recordFor(tx, who, recordId, "read");
        if (!found.ok) return found;
        return { ok: true, value: await openingView(tx, who.organizationId, found) };
      });
    },

    setTranscriptionOpening(context, recordId, request) {
      return run("setTranscriptionOpening", context, async (tx, who) => {
        if (
          !hasOnly(request, ["open", "columns"]) ||
          typeof own(request, "open") !== "boolean" ||
          (own(request, "open") === false && (own(request, "columns") ?? null) !== null)
        ) {
          return refusal(
            ["request"],
            "invalid_request",
            "Give { open: true, columns } (columns optional) or { open: false }.",
          );
        }
        let columns: readonly string[] | null = null;
        const rawColumns = own(request, "columns") ?? null;
        if (rawColumns !== null) {
          const checked = validateTranscriptionColumns(rawColumns);
          if (!checked.ok) return { ok: false, issues: checked.issues };
          columns = checked.value;
        }
        const found = await recordFor(tx, who, recordId, "write");
        if (!found.ok) return found;
        if (!found.publishes) return NOT_PERMITTED();
        const open = own(request, "open") === true;
        if (open && found.siteId === null) {
          return refusal(
            ["recordId"],
            "no_site",
            "Only a record on a site is opened for transcription.",
          );
        }
        await writeTranscriptionOpening(
          tx,
          who.organizationId,
          found.recordId,
          open ? found.siteId : null,
          found.userId,
          columns,
        );
        return { ok: true, value: await openingView(tx, who.organizationId, found) };
      });
    },

    receiveTranscription(context, siteId, recordId, fileId, page, transcription, options = {}) {
      return run("receiveTranscription", context, async (tx, who) => {
        if (who.actor !== PUBLIC_TRANSCRIPTION_ACTOR) return PUBLIC_ONLY();
        const sender = options.sender;
        if (
          sender !== undefined &&
          (typeof sender !== "string" || sender.length < 1 || sender.length > 200)
        ) {
          return refusal(["sender"], "invalid_sender", "The sender isn't valid.");
        }
        if (!isSiteId(siteId) || !(await siteOfOrganization(tx, who.organizationId, siteId))) {
          return UNKNOWN_SITE();
        }
        if (!isRecordId(recordId)) return NOT_OPEN();
        const opening = await readTranscriptionOpening(tx, who.organizationId, recordId);
        // Closed, open on another site, or no longer public here: all alike.
        if (
          opening?.siteId !== siteId ||
          !(await recordPublicOnSite(tx, who.organizationId, siteId, recordId))
        ) {
          return NOT_OPEN();
        }
        const file =
          typeof fileId === "string"
            ? await publicPageFile(tx, who.organizationId, siteId, recordId, fileId)
            : undefined;
        // Only page images and PDFs take text (as T-117a), and only files the
        // public is sent (never infected, waiting for a scan or failing it).
        if (
          typeof fileId !== "string" ||
          file === undefined ||
          !takesText(file.mediaType) ||
          !servedScanState(file.scanState)
        ) {
          return refusal(["fileId"], "unknown_page", "This item has no such page.");
        }
        if (
          typeof page !== "number" ||
          !Number.isSafeInteger(page) ||
          page < 1 ||
          page > (onePage(file.mediaType) ? 1 : MAX_TEXT_PAGE)
        ) {
          return refusal(["page"], "unknown_page", "This item has no such page.");
        }
        const checked = validateVolunteerTranscription(transcription, opening.columns);
        if (!checked.ok) return { ok: false, issues: checked.issues };
        const text = cleanPageText(checked.value.text);
        if (text === undefined || text === "" || text.length > MAX_PAGE_TEXT) {
          return refusal(
            ["text"],
            "invalid_text",
            `Type what the page says: at most ${MAX_PAGE_TEXT.toLocaleString("en-US")} characters.`,
          );
        }
        const sealNonce = options.sealNonce;
        if (
          sealNonce !== undefined &&
          (typeof sealNonce !== "string" || !/^[0-9a-f]{32}$/.test(sealNonce))
        ) {
          return refusal(["seal"], "invalid_seal", "This form's seal isn't one.");
        }
        await lockSiteTranscriptions(tx, who.organizationId, siteId);
        await lockTranscriptionPage(tx, who.organizationId, fileId, page);
        const since = new Date(clock().getTime() - 24 * 60 * 60 * 1000);
        if (
          (await countRecentTranscriptions(tx, who.organizationId, siteId, since)) >=
          MAX_TRANSCRIPTIONS_PER_SITE_PER_DAY
        ) {
          return refusal(
            [],
            "too_many_transcriptions",
            "This site has taken as many pages as it can for today. Please try again tomorrow.",
          );
        }
        // One sender can't use up the site's day (S-507): by email address,
        // then by the client address, counted last so a refused send isn't.
        const tooMany = (): ServiceRefusal =>
          refusal(
            [],
            "too_many_from_sender",
            "You've sent as many pages as we can take from you today. Thank you! Please try again tomorrow.",
          );
        if (
          (await countSenderTranscriptions(
            tx,
            who.organizationId,
            siteId,
            checked.value.email,
            since,
          )) >= MAX_TRANSCRIPTIONS_PER_SENDER_PER_DAY
        ) {
          return tooMany();
        }
        if (
          sender !== undefined &&
          !(await takeRequestCount(
            tx,
            "transcriptionSender",
            `${who.organizationId}:${siteId}:${sender}`,
            MAX_TRANSCRIPTIONS_PER_SENDER_PER_DAY,
            86_400,
          ))
        ) {
          return tooMany();
        }
        // The form's seal, spent with the send (T-140c, D-606; S-399's rule):
        // last, so a refused send leaves it unspent.
        if (
          typeof sealNonce === "string" &&
          !(await spendFormSeal(tx, who.organizationId, "transcription", sealNonce))
        ) {
          return refusal(["seal"], "seal_spent", "This page has been sent already.");
        }
        const taken = await insertTranscription(tx, who.organizationId, {
          siteId,
          recordId,
          fileId,
          page,
          text,
          volunteerName: checked.value.name,
          volunteerEmail: checked.value.email,
          credit: checked.value.credit,
          table:
            checked.value.rows === undefined || opening.columns === null
              ? null
              : { columns: opening.columns, rows: checked.value.rows },
        });
        return { ok: true, value: taken };
      });
    },

    eraseTranscriptionEmail(context, siteId, request) {
      return run("eraseTranscriptionEmail", context, async (tx, who) => {
        const reviewer = await reviewerOf(tx, who, siteId);
        if (!reviewer.ok) return reviewer;
        // Only those who see the addresses erase them.
        if (!reviewer.manages) return NOT_PERMITTED();
        if (!hasOnly(request, ["email"])) {
          return refusal([], "unexpected_field", "Only an email address is taken.");
        }
        const raw = own(request, "email");
        const email = typeof raw === "string" ? normalizeEmail(raw) : undefined;
        if (email === undefined) {
          return refusal(["email"], "invalid_email", "Type the volunteer's email address.");
        }
        await lockSiteTranscriptions(tx, who.organizationId, reviewer.siteId);
        const erased = await eraseVolunteerEmail(tx, who.organizationId, reviewer.siteId, email);
        return { ok: true, value: { erased } };
      });
    },

    listTranscriptions(context, siteId, options = {}) {
      return run("listTranscriptions", context, async (tx, who) => {
        const read = await queueOf(tx, who, siteId, options, MAX_TRANSCRIPTIONS_LISTED);
        return read.ok ? { ok: true, value: read.value.transcriptions } : read;
      });
    },

    transcriptionQueue(context, siteId, options = {}) {
      return run("transcriptionQueue", context, (tx, who) =>
        queueOf(tx, who, siteId, options, TRANSCRIPTIONS_PER_PAGE),
      );
    },

    approveTranscription(context, transcriptionId, request) {
      return run("approveTranscription", context, async (tx, who) => {
        const wantPublic = own(request, "public");
        const note = noteOf(request);
        if (
          !hasOnly(request, ["public", "note"]) ||
          typeof wantPublic !== "boolean" ||
          note === undefined
        ) {
          return refusal(
            ["request"],
            "invalid_request",
            "Give { public: true or false, note } (the note is optional, at most 1,000 characters).",
          );
        }
        const found = await reviewed(tx, who, transcriptionId);
        if (!found.ok) return found;
        const { t, reviewer } = found;
        // Decided where the file's record is now, under its lock (as T-117a's
        // page text is), not where the page was sent.
        const owner = await fileOwner(tx, who.organizationId, t.fileId);
        if (
          owner === undefined ||
          (await lockRecord(tx, who.organizationId, owner, "share")) === undefined
        ) {
          return UNKNOWN_TRANSCRIPTION();
        }
        const place = await readRecordPlace(tx, who.organizationId, owner);
        const here =
          place === undefined || place.siteId === null
            ? undefined
            : await reviewerOf(tx, who, place.siteId);
        if (here?.ok !== true) return NOT_PERMITTED();
        await lockTranscriptionPage(tx, who.organizationId, t.fileId, t.page);
        const before = await readFileText(tx, who.organizationId, owner, t.fileId, t.page, {
          lock: true,
        });
        // Replacing or taking down public text, or making text public, takes
        // publishing there (D-033), as saving a page's text does.
        if ((wantPublic || before?.public === true) && !here.publishes) return NOT_PERMITTED();
        const saved = await saveFileText(
          tx,
          {
            organizationId: who.organizationId,
            fileId: t.fileId,
            page: t.page,
            text: t.text,
            source: "person",
            languages: before?.languages ?? "eng",
            engine: null,
            confidence: null,
            public: wantPublic,
            savedBy: `user:${here.userId}`,
          },
          before?.version ?? 0,
        );
        if (!saved.ok) {
          return refusal(
            ["transcriptionId"],
            "page_changed",
            "The page's text changed while you reviewed. Try again.",
          );
        }
        await reviewTranscription(tx, who.organizationId, t.id, {
          state: "approved",
          reviewer: reviewer.userId,
          note,
        });
        await writeTranscriptionPage(tx, who.organizationId, {
          fileId: t.fileId,
          page: t.page,
          recordId: t.recordId,
          state: "done",
        });
        const after = await readTranscription(tx, who.organizationId, t.id);
        if (after === undefined) return UNKNOWN_TRANSCRIPTION();
        return { ok: true, value: shown(after, reviewer.manages) };
      });
    },

    rejectTranscription(context, transcriptionId, request) {
      return run("rejectTranscription", context, async (tx, who) => {
        const note = noteOf(request ?? {});
        if (!hasOnly(request ?? {}, ["note"]) || note === undefined) {
          return refusal(
            ["request"],
            "invalid_request",
            "Give { note } (optional, at most 1,000 characters).",
          );
        }
        const found = await reviewed(tx, who, transcriptionId);
        if (!found.ok) return found;
        const { t, reviewer } = found;
        await lockTranscriptionPage(tx, who.organizationId, t.fileId, t.page);
        await reviewTranscription(tx, who.organizationId, t.id, {
          state: "rejected",
          reviewer: reviewer.userId,
          note,
        });
        // Open again unless another waits or the page is done.
        const [left] = await tx.rows<{ waiting: boolean; done: boolean }>(
          sql`
          SELECT EXISTS (SELECT 1 FROM public.transcriptions
                         WHERE organization_id = ${who.organizationId}::uuid
                           AND file_id = ${t.fileId}::uuid AND page = ${t.page}
                           AND state = 'pending') AS waiting,
                 EXISTS (SELECT 1 FROM public.transcription_pages
                         WHERE organization_id = ${who.organizationId}::uuid
                           AND file_id = ${t.fileId}::uuid AND page = ${t.page}
                           AND state = 'done') AS done`,
        );
        if (left !== undefined && !left.waiting && !left.done) {
          await writeTranscriptionPage(tx, who.organizationId, {
            fileId: t.fileId,
            page: t.page,
            recordId: t.recordId,
            state: null,
          });
        }
        const after = await readTranscription(tx, who.organizationId, t.id);
        if (after === undefined) return UNKNOWN_TRANSCRIPTION();
        return { ok: true, value: shown(after, reviewer.manages) };
      });
    },

    transcriptionCredits(context, siteId) {
      return run("transcriptionCredits", context, async (tx, who) => {
        if (who.actor !== PUBLIC_TRANSCRIPTION_ACTOR) {
          const reviewer = await reviewerOf(tx, who, siteId);
          if (!reviewer.ok) return reviewer;
        } else if (
          !isSiteId(siteId) ||
          !(await siteOfOrganization(tx, who.organizationId, siteId))
        ) {
          return UNKNOWN_SITE();
        }
        return {
          ok: true,
          value: await listCreditedVolunteers(tx, who.organizationId, siteId as SiteId, 500),
        };
      });
    },

    transcriptionProgress(context, siteId, recordId, pages) {
      return run("transcriptionProgress", context, async (tx, who) => {
        if (who.actor !== PUBLIC_TRANSCRIPTION_ACTOR) return PUBLIC_ONLY();
        if (!isSiteId(siteId) || !isRecordId(recordId)) return NOT_OPEN();
        const opening = await readTranscriptionOpening(tx, who.organizationId, recordId);
        if (
          opening?.siteId !== siteId ||
          !(await recordPublicOnSite(tx, who.organizationId, siteId, recordId))
        ) {
          return NOT_OPEN();
        }
        const counts = await readTranscriptionCounts(tx, who.organizationId, recordId);
        const total = typeof pages === "number" && Number.isSafeInteger(pages) ? pages : 0;
        return {
          ok: true,
          value: Object.freeze({
            done: counts.done,
            needsReview: counts.needsReview,
            percent: transcriptionProgress(total, counts.done),
          }),
        };
      });
    },

    transcriptionOpenHere(context, siteId, recordId) {
      return run("transcriptionOpenHere", context, async (tx, who) => {
        if (who.actor !== PUBLIC_TRANSCRIPTION_ACTOR) return PUBLIC_ONLY();
        if (!isSiteId(siteId) || !isRecordId(recordId)) return { ok: true, value: false };
        const opening = await readTranscriptionOpening(tx, who.organizationId, recordId);
        return {
          ok: true,
          value:
            opening?.siteId === siteId &&
            (await recordPublicOnSite(tx, who.organizationId, siteId, recordId)),
        };
      });
    },

    transcriptionTarget(context, siteId, recordId) {
      return run("transcriptionTarget", context, async (tx, who) => {
        if (who.actor !== PUBLIC_TRANSCRIPTION_ACTOR) return PUBLIC_ONLY();
        if (!isSiteId(siteId) || !(await siteOfOrganization(tx, who.organizationId, siteId))) {
          return UNKNOWN_SITE();
        }
        if (!isRecordId(recordId)) return NOT_OPEN();
        const opening = await readTranscriptionOpening(tx, who.organizationId, recordId);
        // Closed, open on another site, or no longer public here: all alike.
        if (
          opening?.siteId !== siteId ||
          !(await recordPublicOnSite(tx, who.organizationId, siteId, recordId))
        ) {
          return NOT_OPEN();
        }
        const files = await listTranscribableFiles(tx, who.organizationId, siteId, recordId);
        const states = await readTranscriptionPageStates(tx, who.organizationId, recordId);
        const pages: TranscriptionTargetPage[] = [];
        for (const file of files) {
          // Page images and PDFs only, and only files the public is sent:
          // never one found infected, waiting for its scan or failing it.
          if (!takesText(file.mediaType) || !servedScanState(file.scanState)) continue;
          // An image is one page. A PDF the server read (OCR) has the pages
          // it found. Any other's length isn't known (D-606): those typed or
          // sent so far and the next one, at most MAX_UNREAD_PDF_PAGES. An
          // approved page's text says nothing of how many follow it (S-1740).
          const known = Math.max(file.textPages, file.sentPages);
          const count = onePage(file.mediaType)
            ? 1
            : file.machineRead
              ? Math.min(MAX_TEXT_PAGE, known)
              : Math.max(file.textPages, Math.min(MAX_UNREAD_PDF_PAGES, known + 1));
          for (let page = 1; page <= count && pages.length < MAX_TARGET_PAGES; page++) {
            pages.push(
              Object.freeze({
                fileRecordId: file.fileRecordId,
                fileId: file.fileId,
                mediaType: file.mediaType,
                page,
                state: states.get(`${file.fileId}:${String(page)}`) ?? "open",
              }),
            );
          }
        }
        const done = pages.filter((p) => p.state === "done").length;
        const needsReview = pages.filter((p) => p.state === "needs_review").length;
        return {
          ok: true,
          value: Object.freeze({
            recordId,
            title: (await readRecordTitle(tx, who.organizationId, recordId)) ?? "",
            columns: opening.columns,
            pages: Object.freeze(pages),
            done,
            needsReview,
            percent: transcriptionProgress(pages.length, done),
          }),
        };
      });
    },

    transcriptionTables(context, recordId) {
      return run("transcriptionTables", context, async (tx, who) => {
        const found = await recordFor(tx, who, recordId, "read");
        if (!found.ok) return found;
        // A marked record's pages as rows, only for `nagpra.view` (T-171b3b, D-605).
        if (await nagpraKeepsFiles(tx, who.organizationId, found.recordId, found.nagpraViews)) {
          return nagpraKept();
        }
        return {
          ok: true,
          value: await listApprovedTables(
            tx,
            who.organizationId,
            found.recordId,
            MAX_TABLES_LISTED,
          ),
        };
      });
    },
  };
}
