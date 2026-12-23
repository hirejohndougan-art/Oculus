/**
 * Reading a set for sync between installs (T-162c2b1, D-361 and D-359).
 * Loaded on demand (one-request mode's start-up budget).
 *
 * The context is the sync key's: its organization and its maker as the
 * actor (the API resolves the key first; nothing here sees a secret). Every
 * call checks, inside its own transaction, that the maker is still an
 * active system manager here and that the key's set still exists and is
 * still theirs (a set deleted and made again under the same ID by someone
 * else reaches nothing, D-361). It reads only the set's records.
 *
 * What travels is core's `syncContent` (the record without this install's
 * organization, site and times), hashed by `syncHash`. A set's record ID
 * no longer found here is a tombstone (`deleted`, version 1,
 * `TOMBSTONE_HASH`).
 *
 * STAFF ONLY in effect: a key acts as a system manager, within its set.
 */
import {
  isRecordId,
  isStoredTermId,
  issue,
  validateControlledTerm,
  type OrganizationId,
  type RecordId,
  type SiteId,
} from "@oculus/core";
import {
  readRecordPlace,
  readStoredRecords,
  readWorkflowState,
  sql,
  type PendingSyncCopy,
  type Queryable,
} from "@oculus/db";
import {
  addSyncTerms,
  readRecordSet,
  readRecordTermKeys,
  readSyncRecordFiles,
  readSyncRecordTerms,
  updateRecordSet,
  type SyncTerm,
} from "@oculus/db/on-demand";
import { NOT_PERMITTED_MESSAGE, readAccess } from "./access.js";
import { hasOnly, own, type Runner } from "./admin.js";
import type { SavedRecord, ServiceRefusal, ServiceResult } from "./service.js";

/** The most records one page of a set's list holds (one read, S-365). */
export const SYNC_PAGE = 500;
/** The most records one content request gives. */
export const SYNC_CONTENT_BATCH = 100;

export interface SyncContentBatch {
  readonly records: readonly SyncRecordContent[];
  readonly deleted: readonly RecordId[];
  readonly unreadable: readonly RecordId[];
}

export interface SyncListEntry {
  readonly id: RecordId;
  readonly version: number;
  readonly hash: string;
  readonly deleted: boolean;
}

export interface SyncListPage {
  /** The hash's format (core's SYNC_FORMAT): a puller of another format stops. */
  readonly format: string;
  readonly records: readonly SyncListEntry[];
  /**
   * IDs of this page that can't be read whole here now: not offered, and not
   * to be taken as having left the set (review of T-162c2b1).
   */
  readonly unreadable: readonly RecordId[];
  /** The last ID of this page, to ask for the next; null on the last page. */
  readonly next: string | null;
}

export interface SyncRecordContent {
  readonly id: RecordId;
  readonly version: number;
  readonly hash: string;
  /** What travels (D-359): the record without this install's organization, site and times. */
  readonly content: Readonly<Record<string, unknown>>;
  /**
   * The stored terms the record uses here, by ID (T-162c4b, D-491): beside
   * the content, never in its hash; the receiver adds those it lacks.
   */
  readonly terms?: readonly SyncTerm[];
}

/** The most stored terms one copy carries beside its record. */
const MAX_SYNC_TERMS = 500;

/** A copy's `terms` as plain data, or undefined when anything is off. */
function readTerms(value: unknown): readonly SyncTerm[] | undefined {
  if (value === undefined) return [];
  if (!Array.isArray(value) || value.length > MAX_SYNC_TERMS) return undefined;
  const out: SyncTerm[] = [];
  for (const item of value as unknown[]) {
    if (!hasOnly(item, ["id", "term"])) return undefined;
    const id = own(item, "id");
    if (!isStoredTermId(id)) return undefined;
    const term = validateControlledTerm(own(item, "term"));
    if (!term.ok) return undefined;
    out.push({ id, term: term.value });
  }
  return out;
}

/**
 * The ordinary save, lent by the service for applying a copy (T-162c2b2,
 * D-365): every check of a person's save runs, in the caller's transaction.
 */
export interface SyncWriters {
  create(
    tx: Queryable,
    who: { organizationId: OrganizationId; actor: string; siteId: SiteId | null },
    draft: unknown,
    reason: string,
    id: RecordId,
  ): Promise<ServiceResult<SavedRecord>>;
  update(
    tx: Queryable,
    who: { organizationId: OrganizationId; actor: string; siteId: SiteId | null },
    recordId: RecordId,
    draft: unknown,
    options: { readonly expectedVersion: number; readonly reason: string },
  ): Promise<ServiceResult<SavedRecord>>;
  heldForReview(
    tx: Queryable,
    org: OrganizationId,
    recordId: RecordId,
  ): Promise<ServiceRefusal | undefined>;
  /**
   * Proposes a copy the approval step holds (S-497, D-750), as its proposer
   * would: `waiting` once it waits (now or already), replacing an older copy
   * from the same install; `busy` behind someone else's change of the
   * record; `rejected` when this very copy was rejected at this version.
   */
  propose(
    tx: Queryable,
    who: { organizationId: OrganizationId; actor: string },
    recordId: RecordId,
    copy: {
      readonly draft: unknown;
      readonly baseVersion: number;
      readonly reason: string;
      readonly sync: PendingSyncCopy;
    },
  ): Promise<ServiceResult<SyncReviewState>>;
  /**
   * Puts a record deleted here back, as a draft (S-583): the Deleted list's
   * restore (D-586), refused past the days or once its deletion is final.
   */
  restore(
    tx: Queryable,
    who: { organizationId: OrganizationId; actor: string },
    recordId: RecordId,
    reason: string,
  ): Promise<ServiceResult<{ readonly version: number }>>;
}

/** Where a copy the receiving organization reviews stands there (S-497). */
export type SyncReviewState = "waiting" | "rejected" | "busy";

/** One file as a sync carries it (T-162c4a, D-490): core's `SyncFile`. */
export interface SyncFileEntry {
  readonly sha256: string;
  readonly size: number;
  readonly name: string;
}

/** A file of the record here that the copy doesn't list (T-162c4a). */
export interface SyncExtraFile {
  /** Its ID here, to take it off the asset. */
  readonly id: string;
  readonly sha256: string;
}

/** What applying a copy did (T-162c2b2). */
export interface SyncApplied {
  readonly id: RecordId;
  /**
   * `created`, `updated`, `unchanged` (the copy matched already), or
   * `withdraw`: a deletion that arrived, for a published record here, which
   * the caller makes the ordinary withdrawal (undone by publishing again);
   * `kept`: a deletion of a record not published here, which changes nothing;
   * `restored`: a record deleted here and restored there, put back here
   * as a draft and the copy saved over it (S-583, D-590);
   * `review`: nothing changed, since the organization here reviews such
   * changes: the copy is proposed for review, `review` saying how it stands
   * (S-497, D-750).
   */
  readonly applied:
    "created" | "updated" | "unchanged" | "withdraw" | "kept" | "restored" | "review";
  readonly review?: SyncReviewState;
  /** The record's version here now. */
  readonly version: number;
  /**
   * Its content hash here now (D-359: the caller agrees only when it equals
   * the plan's); for a deletion (`withdraw`, `kept`) core's DELETED_HASH, as
   * the plan's deletion carries: the record left the key's set here (S-369).
   */
  readonly hash: string;
  /**
   * The copy's files the record here lacks (T-162c4a, D-490): the caller
   * brings each one's bytes (fetched, or sent by the other install) and
   * attaches it through the ordinary attach, scanned as any upload.
   */
  readonly missingFiles: readonly SyncFileEntry[];
  /** Files here the copy doesn't list: the caller takes them off (the ordinary removal). */
  readonly extraFiles: readonly SyncExtraFile[];
}

/** Where a file of a set's record stands here (T-162c4a): for its bytes to go or come. */
export interface SyncFilePlace {
  readonly id: RecordId;
  /** The record's version here (an attach's expected version). */
  readonly version: number;
  /** The file holding that content on the record here, if any. */
  readonly fileId: string | null;
}

/** A record that left the key's set after a deletion arrived (S-369). */
export interface SyncLeft {
  readonly id: RecordId;
  /** What the puller agrees on: core's DELETED_HASH. */
  readonly hash: string;
}

/** The most records a set holds (D-353). */
const MAX_SET_RECORDS = 5000;

/** The longest name of the other install written in the change log's reason. */
const MAX_FROM = 100;

export interface SyncOperations {
  /**
   * Applies one copied version from the other install (T-162c2b2, D-365):
   * `{ create: true, content }` makes a record of that ID (refused when one
   * exists here) and adds it to the key's set; `{ version, content }` saves
   * the content over the set's record at that version; `{ version, content:
   * null }` is a deletion that arrived (`withdraw` or `kept`, never a
   * purge). `from` is the key's name, for the change log.
   */
  syncApplyCopy(
    context: unknown,
    setId: unknown,
    from: unknown,
    recordId: unknown,
    input: unknown,
  ): Promise<ServiceResult<SyncApplied>>;
  /**
   * After the caller withdrew a record for a deletion that arrived
   * (`applied: "withdraw"`): the record leaves the key's set here, as a
   * `kept` one does at once (S-369, D-399). Refused while it is published.
   */
  syncLeaveSet(
    context: unknown,
    setId: unknown,
    recordId: unknown,
  ): Promise<ServiceResult<SyncLeft>>;
  /** One page of the key's set, in ID order, after `after` (an ID) when given. */
  syncSetRecords(
    context: unknown,
    setId: unknown,
    options?: { readonly after?: unknown },
  ): Promise<ServiceResult<SyncListPage>>;
  /**
   * Up to SYNC_CONTENT_BATCH records of the key's set as they travel, in one
   * read (S-365); tombstones and unreadable ones listed apart.
   */
  syncRecordContents(
    context: unknown,
    setId: unknown,
    recordIds: unknown,
  ): Promise<ServiceResult<SyncContentBatch>>;
  /**
   * Where a content (by SHA-256) stands on one record of the key's set
   * (T-162c4a): the record's version, and the file holding it, if any.
   */
  syncFilePlace(
    context: unknown,
    setId: unknown,
    recordId: unknown,
    sha256: unknown,
  ): Promise<ServiceResult<SyncFilePlace>>;
  /** One record of the key's set as it travels; a tombstone answers `deleted_record`. */
  syncRecordContent(
    context: unknown,
    setId: unknown,
    recordId: unknown,
  ): Promise<ServiceResult<SyncRecordContent>>;
}

function refusal(path: (string | number)[], code: string, message: string): ServiceRefusal {
  return { ok: false, issues: [issue(path, code, message)] };
}

const NOT_PERMITTED = (): ServiceRefusal => refusal([], "not_permitted", NOT_PERMITTED_MESSAGE);

export function syncOperations(run: Runner, writers?: SyncWriters): SyncOperations {
  /** The set's record IDs, sorted, when the maker still may use the key. */
  async function setOf(
    tx: Queryable,
    who: { organizationId: OrganizationId; actor: string },
    setId: unknown,
    options: { readonly lock?: boolean } = {},
  ): Promise<
    | {
        ok: true;
        ids: readonly RecordId[];
        set: NonNullable<Awaited<ReturnType<typeof readRecordSet>>>;
      }
    | ServiceRefusal
  > {
    const access = await readAccess(tx, who.organizationId, who.actor);
    if (!access.ok) return access;
    if (!access.value.systemManager) return NOT_PERMITTED();
    if (!isRecordId(setId)) return NOT_PERMITTED();
    const set = await readRecordSet(tx, who.organizationId, setId, options);
    // Gone, or no longer the maker's (made again by someone else): nothing.
    if (set?.ownerId !== access.userId) return NOT_PERMITTED();
    const raw: unknown =
      typeof set.definition === "object" && set.definition !== null
        ? (set.definition as { recordIds?: unknown }).recordIds
        : undefined;
    const ids = Array.isArray(raw) ? raw.filter((id): id is RecordId => isRecordId(id)) : [];
    return { ok: true, ids: [...new Set(ids)].sort(), set };
  }

  type Found = { entry: SyncListEntry; content?: Readonly<Record<string, unknown>> } | undefined;

  /** Each ID's entry (and content), read in one statement (S-365); undefined when unreadable. */
  async function entriesOf(
    tx: Queryable,
    org: OrganizationId,
    ids: readonly RecordId[],
  ): Promise<Map<RecordId, Found>> {
    const stored = await readStoredRecords(tx, org, ids);
    // The files travel with their record (T-162c4a, D-490): one read.
    const files = await readSyncRecordFiles(tx, org, ids);
    const { syncContent, syncHash, TOMBSTONE_HASH } = await core();
    const out = new Map<RecordId, Found>();
    for (const id of ids) {
      const one = stored.get(id);
      if (one === undefined) {
        out.set(id, {
          entry: Object.freeze({ id, version: 1, hash: TOMBSTONE_HASH, deleted: true }),
        });
      } else if (!one.ok) {
        // A record that can't be read whole isn't offered (it would travel broken).
        out.set(id, undefined);
      } else {
        const content = syncContent(one.value.record, files.get(id) ?? []);
        out.set(id, {
          entry: Object.freeze({
            id,
            version: one.value.version,
            hash: syncHash(content),
            deleted: false,
          }),
          content,
        });
      }
    }
    return out;
  }

  /**
   * A saved record's version and hash as they now are here, with what its
   * files lack against the copy's list, and what it has besides (T-162c4a).
   */
  async function hashed(
    tx: Queryable,
    org: OrganizationId,
    saved: SavedRecord,
    wanted: readonly SyncFileEntry[],
  ): Promise<{
    version: number;
    hash: string;
    missingFiles: readonly SyncFileEntry[];
    extraFiles: readonly SyncExtraFile[];
  }> {
    const { syncContent, syncHash } = await core();
    const here = (await readSyncRecordFiles(tx, org, [saved.record.id])).get(saved.record.id) ?? [];
    // The same content under another name is taken off and attached again.
    const same = (a: SyncFileEntry, b: SyncFileEntry) => a.sha256 === b.sha256 && a.name === b.name;
    return {
      version: saved.version,
      hash: syncHash(syncContent(saved.record, here)),
      missingFiles: Object.freeze(wanted.filter((w) => !here.some((h) => same(h, w)))),
      extraFiles: Object.freeze(
        here
          .filter((h) => !wanted.some((w) => same(h, w)))
          .map((h) => Object.freeze({ id: h.id, sha256: h.sha256 })),
      ),
    };
  }

  /**
   * Whether the record was deleted here: `restorable` while its deletion can
   * still be undone (D-586), `too_late` past the days or once final (D-589).
   */
  async function deletedHere(
    tx: Queryable,
    org: OrganizationId,
    recordId: RecordId,
  ): Promise<"restorable" | "too_late" | "no"> {
    const { readDeletion } = await import("@oculus/db/on-demand");
    const deletion = await readDeletion(tx, org, recordId);
    return deletion.ok ? "restorable" : deletion.code === "too_late" ? "too_late" : "no";
  }

  /**
   * The restore carried across (S-583): the record put back here as a
   * draft, at its place now. Past the days, or once final, it stays deleted.
   */
  async function restoreHere(
    tx: Queryable,
    who: { organizationId: OrganizationId; actor: string },
    recordId: RecordId,
    name: string,
  ): Promise<ServiceResult<NonNullable<Awaited<ReturnType<typeof readRecordPlace>>>>> {
    if (writers === undefined) throw new Error("applying a copy needs the service's writers");
    const back = await writers.restore(tx, who, recordId, `Restored from ${name} (sync)`);
    if (!back.ok) {
      if (back.issues.some((i) => i.code === "too_late" || i.code === "not_deleted")) {
        return refusal(
          ["recordId"],
          "deleted_record",
          "This record was deleted here longer ago than a deletion can be undone, so the restore there can't be carried here.",
        );
      }
      return back;
    }
    const place = await readRecordPlace(tx, who.organizationId, recordId);
    if (place === undefined) throw new Error("A restored record was not found.");
    return { ok: true, value: place };
  }

  /** The copy saved over the record here, at `version` (the ordinary save). */
  async function saveOver(
    tx: Queryable,
    who: { organizationId: OrganizationId; actor: string },
    recordId: RecordId,
    content: object,
    place: NonNullable<Awaited<ReturnType<typeof readRecordPlace>>>,
    version: number,
    copy: {
      readonly ids: readonly RecordId[];
      readonly reason: string;
      readonly terms: readonly SyncTerm[];
      readonly files: readonly SyncFileEntry[];
      readonly restored: boolean;
      /** The other install's name and the key's set, kept with a proposed copy (S-497). */
      readonly from: string;
      readonly setId: string;
    },
  ): Promise<ServiceResult<SyncApplied>> {
    if (writers === undefined) throw new Error("applying a copy needs the service's writers");
    const org = who.organizationId;
    const reach =
      outsideReach(content, copy.ids, place) ??
      (await linksOutside(tx, org, content, copy.ids, recordId));
    if (reach !== undefined) return reach;
    const draft: Record<string, unknown> = { ...content, id: recordId };
    delete draft.files;
    // It stays on its site here: the site doesn't travel (D-361; review:
    // a peer naming a site could move a record with none onto it).
    delete draft.siteId;
    if (place.siteId !== null) draft.siteId = place.siteId;
    await tx.execute(sql`SAVEPOINT oculus_sync_copy`);
    const saved = await writers.update(
      tx,
      { organizationId: org, actor: who.actor, siteId: place.siteId },
      recordId,
      draft,
      { expectedVersion: version, reason: copy.reason },
    );
    if (!saved.ok) return saved;
    await addTerms(tx, org, recordId, copy.terms);
    if (saved.value.changed) {
      // A change that reaches the public waits for review where the
      // organization reviews them (S-497, D-750): the save, tried and found
      // good, is undone and proposed instead, as a person would propose it.
      const held = await writers.heldForReview(tx, org, recordId);
      if (held !== undefined) {
        if (copy.restored) return held;
        await tx.execute(sql`ROLLBACK TO SAVEPOINT oculus_sync_copy`);
        const { syncHash, TOMBSTONE_HASH } = await core();
        const proposed = await writers.propose(tx, who, recordId, {
          draft,
          baseVersion: version,
          reason: copy.reason,
          sync: {
            from: copy.from,
            setId: copy.setId,
            hash: syncHash(content),
            terms: copy.terms,
          },
        });
        if (!proposed.ok) return proposed;
        const now = (await entriesOf(tx, org, [recordId])).get(recordId);
        return {
          ok: true,
          value: Object.freeze({
            id: recordId,
            applied: "review",
            review: proposed.value,
            version: now?.entry.version ?? version,
            hash: now?.entry.hash ?? TOMBSTONE_HASH,
            missingFiles: Object.freeze([]),
            extraFiles: Object.freeze([]),
          }),
        };
      }
    }
    await tx.execute(sql`RELEASE SAVEPOINT oculus_sync_copy`);
    return {
      ok: true,
      value: Object.freeze({
        id: recordId,
        applied: copy.restored ? "restored" : saved.value.changed ? "updated" : "unchanged",
        ...(await hashed(tx, org, saved.value, copy.files)),
      }),
    };
  }

  return {
    syncApplyCopy(context, setId, from, recordId, input) {
      return run("syncApplyCopy", context, async (tx, who): Promise<ServiceResult<SyncApplied>> => {
        if (writers === undefined) throw new Error("applying a copy needs the service's writers");
        // The set row held until COMMIT: its records can't change meanwhile.
        const set = await setOf(tx, who, setId, { lock: true });
        if (!set.ok) return set;
        const org = who.organizationId;
        if (!hasOnly(input, ["content", "version", "create", "terms"])) {
          return refusal(
            ["copy"],
            "invalid_copy",
            "A copy is its content, version, create and terms.",
          );
        }
        const terms = readTerms(own(input, "terms"));
        if (terms === undefined) {
          return refusal(["copy", "terms"], "invalid_copy", "A copy's terms are stored terms.");
        }
        const content = own(input, "content");
        const create = own(input, "create");
        let version = own(input, "version");
        if (
          !(content === null || (typeof content === "object" && !Array.isArray(content))) ||
          (create !== undefined && typeof create !== "boolean")
        ) {
          return refusal(["copy"], "invalid_copy", "A copy's content is a record or null.");
        }
        if (!isRecordId(recordId)) {
          return refusal(["recordId"], "unknown_record", "There is no such record in the set.");
        }
        const name = cleanName(from);
        const reason = `Copied from ${name} (sync)`;
        // A digital asset's files, by content hash (T-162c4a, D-490): never
        // saved as part of the record; the caller brings what is missing.
        const files = content === null ? [] : (await core()).readSyncFiles(own(content, "files"));
        if (files === undefined) {
          return refusal(
            ["copy", "content", "files"],
            "invalid_copy",
            "A copy's files are a list of files.",
          );
        }
        if (create === true) {
          if (content === null) {
            return refusal(["copy"], "invalid_copy", "A record is made from its content.");
          }
          // What travels names its own record: never another than the address.
          const named = own(content, "id");
          if (named !== undefined && named !== recordId) {
            return refusal(
              ["copy", "content", "id"],
              "wrong_record",
              "The copy names another record.",
            );
          }
          // Create-only (D-359): a record of that ID already here is refused,
          // whatever set it is in (a peer can name any ID it knows).
          if ((await readRecordPlace(tx, org, recordId)) !== undefined) {
            return refusal(["recordId"], "record_exists", "A record of this ID is already here.");
          }
          // A record deleted here keeps its ID (D-063), and a deleted record
          // outside the key's set stays out of its reach: a create never
          // carries a restore (S-583, D-590; review), only a copy planned
          // over the set's own tombstone does (below).
          if (set.ids.length >= MAX_SET_RECORDS) {
            return refusal(["copy"], "set_full", "The key's set holds as many records as it may.");
          }
          const reach =
            outsideReach(content, set.ids, undefined) ??
            (await linksOutside(tx, org, content, set.ids, undefined));
          if (reach !== undefined) return reach;
          const site = await siteFor(tx, org, content, set.ids);
          if (site === undefined) {
            return refusal(
              ["copy"],
              "no_site",
              "None of the set's records is here yet to say which site a new one joins.",
            );
          }
          const draft: Record<string, unknown> = { ...content };
          delete draft.id;
          delete draft.files;
          // The site doesn't travel (D-361): the one chosen here, never the peer's.
          delete draft.siteId;
          const saved = await writers.create(
            tx,
            { organizationId: org, actor: who.actor, siteId: site },
            draft,
            reason,
            recordId,
          );
          if (!saved.ok) return saved;
          await addTerms(tx, org, recordId, terms);
          // It joins the key's set, so the next run finds it agreed.
          const definition = {
            ...(set.set.definition as Record<string, unknown>),
            // Appended to the owner's list as it is, keeping its order.
            recordIds: [...storedIds(set.set.definition), recordId],
          };
          await updateRecordSet(tx, org, set.set.id, {
            sharedSiteId: set.set.sharedSiteId as SiteId | null,
            name: set.set.name,
            definition,
            version: set.set.version,
          });
          return {
            ok: true,
            value: Object.freeze({
              id: recordId,
              applied: "created",
              ...(await hashed(tx, org, saved.value, files)),
            }),
          };
        }
        if (!set.ids.includes(recordId)) {
          return refusal(["recordId"], "unknown_record", "There is no such record in the set.");
        }
        // What travels names its own record: never another than the address.
        const named = content === null ? undefined : own(content, "id");
        if (named !== undefined && named !== recordId) {
          return refusal(
            ["copy", "content", "id"],
            "wrong_record",
            "The copy names another record.",
          );
        }
        let place = await readRecordPlace(tx, org, recordId);
        if (typeof version !== "number" || !Number.isSafeInteger(version) || version < 1) {
          return refusal(
            ["copy", "version"],
            "invalid_version",
            "Say the version the copy was planned from.",
          );
        }
        let restored = false;
        if (place === undefined) {
          // Deleted here and restored there (S-583, D-590): planned over this
          // side's tombstone (always version 1), the restore is carried
          // across, then the copy saved over it. A deletion that arrived
          // (content null) over a tombstone needs nothing.
          const deleted = content === null ? "no" : await deletedHere(tx, org, recordId);
          if (deleted === "too_late") {
            return refusal(
              ["recordId"],
              "deleted_record",
              "This record was deleted here longer ago than a deletion can be undone, so its restore there can't be carried here.",
            );
          }
          if (deleted === "no") {
            return refusal(["recordId"], "deleted_record", "This record was deleted here.");
          }
          if (version !== 1) {
            return refusal(
              ["copy", "version"],
              "version_conflict",
              "The record changed here since the plan was made: plan again.",
            );
          }
          const back = await restoreHere(tx, who, recordId, name);
          if (!back.ok) return back;
          place = back.value;
          version = place.version;
          restored = true;
        }
        if (version !== place.version) {
          return refusal(
            ["copy", "version"],
            "version_conflict",
            "The record changed here since the plan was made: plan again.",
          );
        }
        if (content === null) {
          // A deletion that arrived: never a purge (D-359). A published
          // record is withdrawn by the caller (the ordinary withdrawal, so it
          // can be published again), which then calls syncLeaveSet; anything
          // else stays as it is and leaves the key's set now (S-369, D-399).
          const state = await readWorkflowState(tx, org, recordId);
          const withdraw = state?.state === "published";
          if (!withdraw) await leaveSet(tx, org, set.set, recordId);
          return {
            ok: true,
            value: Object.freeze({
              id: recordId,
              applied: withdraw ? "withdraw" : "kept",
              version: place.version,
              // What the puller agrees on: both sides hold it as deleted for
              // the sync, so the next run finds it left the set here and
              // copies nothing either way (S-369, D-399).
              hash: (await core()).DELETED_HASH,
              missingFiles: Object.freeze([]),
              extraFiles: Object.freeze([]),
            }),
          };
        }
        return saveOver(tx, who, recordId, content, place, version, {
          ids: set.ids,
          reason,
          terms,
          files,
          restored,
          from: name,
          setId: set.set.id,
        });
      });
    },

    syncLeaveSet(context, setId, recordId) {
      return run("syncLeaveSet", context, async (tx, who): Promise<ServiceResult<SyncLeft>> => {
        const set = await setOf(tx, who, setId, { lock: true });
        if (!set.ok) return set;
        if (!isRecordId(recordId) || !set.ids.includes(recordId)) {
          return refusal(["recordId"], "unknown_record", "There is no such record in the set.");
        }
        // Only a record a deletion withdrew: never a published one (the
        // withdrawal failed or was undone), so a key can't take records out
        // of its set otherwise.
        const state = await readWorkflowState(tx, who.organizationId, recordId);
        if (state?.state === "published") {
          return refusal(["recordId"], "still_published", "The record is still published here.");
        }
        await leaveSet(tx, who.organizationId, set.set, recordId);
        return {
          ok: true,
          value: Object.freeze({ id: recordId, hash: (await core()).DELETED_HASH }),
        };
      });
    },

    syncRecordContents(context, setId, recordIds) {
      return run("syncRecordContents", context, async (tx, who) => {
        const set = await setOf(tx, who, setId);
        if (!set.ok) return set;
        if (
          !Array.isArray(recordIds) ||
          recordIds.length === 0 ||
          recordIds.length > SYNC_CONTENT_BATCH
        ) {
          return refusal(
            ["recordIds"],
            "invalid_ids",
            `Ask for 1 to ${String(SYNC_CONTENT_BATCH)} record IDs.`,
          );
        }
        const inSet = new Set<string>(set.ids);
        const wanted: RecordId[] = [];
        for (const id of recordIds as unknown[]) {
          // One not in the set answers as one that isn't there, nothing more.
          if (!isRecordId(id) || !inSet.has(id)) {
            return refusal(["recordIds"], "unknown_record", "There is no such record in the set.");
          }
          if (!wanted.includes(id)) wanted.push(id);
        }
        const found = await entriesOf(tx, who.organizationId, wanted);
        // The stored terms each record uses, beside it (T-162c4b): one read.
        const terms = await readSyncRecordTerms(tx, who.organizationId, wanted);
        const records: SyncRecordContent[] = [];
        const deleted: RecordId[] = [];
        const unreadable: RecordId[] = [];
        for (const id of wanted) {
          const one = found.get(id);
          if (one === undefined) unreadable.push(id);
          else if (one.content === undefined) deleted.push(id);
          else {
            records.push(
              Object.freeze({
                id,
                version: one.entry.version,
                hash: one.entry.hash,
                content: one.content,
                terms: Object.freeze([...(terms.get(id) ?? [])]),
              }),
            );
          }
        }
        return {
          ok: true,
          value: Object.freeze({
            records: Object.freeze(records),
            deleted: Object.freeze(deleted),
            unreadable: Object.freeze(unreadable),
          }),
        };
      });
    },

    syncSetRecords(context, setId, options = {}) {
      return run("syncSetRecords", context, async (tx, who) => {
        const set = await setOf(tx, who, setId);
        if (!set.ok) return set;
        const after = options.after;
        if (after !== undefined && !isRecordId(after)) {
          return refusal(["after"], "invalid_id", "after is a record ID from the last page.");
        }
        const rest = after === undefined ? set.ids : set.ids.filter((id) => id > after);
        const page = rest.slice(0, SYNC_PAGE);
        const records: SyncListEntry[] = [];
        const unreadable: RecordId[] = [];
        const found = await entriesOf(tx, who.organizationId, page);
        for (const id of page) {
          const one = found.get(id);
          if (one === undefined) unreadable.push(id);
          else records.push(one.entry);
        }
        return {
          ok: true,
          value: Object.freeze({
            format: (await core()).SYNC_FORMAT,
            records: Object.freeze(records),
            unreadable: Object.freeze(unreadable),
            next: rest.length > SYNC_PAGE ? (page[page.length - 1] ?? null) : null,
          }),
        };
      });
    },

    syncFilePlace(context, setId, recordId, sha256) {
      return run(
        "syncFilePlace",
        context,
        async (tx, who): Promise<ServiceResult<SyncFilePlace>> => {
          const set = await setOf(tx, who, setId);
          if (!set.ok) return set;
          if (!isRecordId(recordId) || !set.ids.includes(recordId)) {
            return refusal(["recordId"], "unknown_record", "There is no such record in the set.");
          }
          if (typeof sha256 !== "string" || !/^[0-9a-f]{64}$/.test(sha256)) {
            return refusal(["sha256"], "unknown_file", "There is no such file.");
          }
          const place = await readRecordPlace(tx, who.organizationId, recordId);
          if (place === undefined) {
            return refusal(["recordId"], "deleted_record", "This record was deleted here.");
          }
          const here =
            (await readSyncRecordFiles(tx, who.organizationId, [recordId])).get(recordId) ?? [];
          const file = here.find((f) => f.sha256 === sha256);
          return {
            ok: true,
            value: Object.freeze({
              id: recordId,
              version: place.version,
              fileId: file?.id ?? null,
            }),
          };
        },
      );
    },

    syncRecordContent(context, setId, recordId) {
      return run("syncRecordContent", context, async (tx, who) => {
        const set = await setOf(tx, who, setId);
        if (!set.ok) return set;
        if (!isRecordId(recordId) || !set.ids.includes(recordId)) {
          return refusal(["recordId"], "unknown_record", "There is no such record in the set.");
        }
        const found = (await entriesOf(tx, who.organizationId, [recordId])).get(recordId);
        if (found === undefined) {
          return refusal(["recordId"], "unreadable_record", "This record can't be read whole now.");
        }
        if (found.content === undefined) {
          return refusal(["recordId"], "deleted_record", "This record was deleted here.");
        }
        return {
          ok: true,
          value: Object.freeze({
            id: recordId,
            version: found.entry.version,
            hash: found.entry.hash,
            content: found.content,
          }),
        };
      });
    },
  };
}

/**
 * Adds the stored terms that came with a copy (T-162c4b, D-491), under their
 * IDs there, only those the saved record now uses (so a peer can't fill the
 * term list with others) and only where neither the ID nor the term is
 * stored here already. Runs after the save, in its transaction.
 */
async function addTerms(
  tx: Queryable,
  org: OrganizationId,
  recordId: RecordId,
  terms: readonly SyncTerm[],
): Promise<void> {
  if (terms.length === 0) return;
  await addSyncTerms(tx, org, terms, await readRecordTermKeys(tx, org, recordId));
}

/**
 * The stored terms a proposed copy brought, once it is approved (S-497):
 * checked again as they were when the copy arrived.
 */
export async function addProposedTerms(
  tx: Queryable,
  org: OrganizationId,
  recordId: RecordId,
  given: readonly unknown[],
): Promise<void> {
  await addTerms(tx, org, recordId, readTerms(given) ?? []);
}

/** Core's sync module, its own entry point (loaded with this one, D-273). */
async function core(): Promise<typeof import("@oculus/core/sync-plan")> {
  return import("@oculus/core/sync-plan");
}

/**
 * Which site a record made from a copy joins (D-365): its parent's, when the
 * parent is here; else the site most of the set's records here are on (the
 * first in ID order on a tie); undefined when none is here yet.
 */
async function siteFor(
  tx: Queryable,
  org: OrganizationId,
  content: object,
  ids: readonly RecordId[],
): Promise<SiteId | undefined> {
  const parent = own(content, "parentId");
  if (isRecordId(parent)) {
    const place = await readRecordPlace(tx, org, parent);
    if (place?.siteId !== undefined && place.siteId !== null) return place.siteId;
  }
  // One read (a set holds up to 5,000 records).
  const [row] = await tx.rows<{ site_id: string }>(sql`
    SELECT site_id::text AS site_id FROM public.records
    WHERE organization_id = ${org}::uuid AND id = ANY(${[...ids]}::uuid[]) AND site_id IS NOT NULL
    GROUP BY site_id ORDER BY count(*) DESC, min(id::text) LIMIT 1`);
  return row === undefined ? undefined : (row.site_id as SiteId);
}

/** The other install's name for the change log: no control characters, at most MAX_FROM code points. */
function cleanName(from: unknown): string {
  if (typeof from !== "string") return "another install";
  const kept = Array.from(from)
    .filter((ch) => {
      const c = ch.codePointAt(0) ?? 0;
      return c >= 32 && c !== 127 && !(c >= 0x80 && c <= 0x9f);
    })
    .slice(0, MAX_FROM)
    .join("")
    .trim();
  return kept === "" ? "another install" : kept;
}

/**
 * Takes a record out of the key's set (S-369, D-399): a deletion that
 * arrived leaves the record here, withdrawn or as it was, and no longer
 * synced, so the plan lists it as left on every run and nothing is copied
 * back over the other install's deletion. The set row is held by the caller.
 */
async function leaveSet(
  tx: Queryable,
  org: OrganizationId,
  set: NonNullable<Awaited<ReturnType<typeof readRecordSet>>>,
  recordId: RecordId,
): Promise<void> {
  const definition = {
    ...(set.definition as Record<string, unknown>),
    recordIds: storedIds(set.definition).filter((id) => id !== recordId),
  };
  await updateRecordSet(tx, org, set.id, {
    sharedSiteId: set.sharedSiteId as SiteId | null,
    name: set.name,
    definition,
    version: set.version,
  });
}

/** The set's stored record IDs in the owner's order (valid IDs only). */
function storedIds(definition: unknown): RecordId[] {
  const raw =
    typeof definition === "object" && definition !== null
      ? (definition as { recordIds?: unknown }).recordIds
      : undefined;
  return Array.isArray(raw) ? raw.filter((id): id is RecordId => isRecordId(id)) : [];
}

/**
 * A copy may place its record only among the set's records (review of
 * T-162c2b2): its parent and what it represents are records of the set, or
 * what the record here already has. Links in its fields: `linksOutside`.
 */
function outsideReach(
  content: object,
  ids: readonly RecordId[],
  here: { readonly parentId: string | null; readonly represents: string | null } | undefined,
): ServiceRefusal | undefined {
  for (const [key, current] of [
    ["parentId", here?.parentId ?? null],
    ["represents", here?.represents ?? null],
  ] as const) {
    const value = own(content, key);
    if (value === undefined || value === null || value === current) continue;
    if (!isRecordId(value) || !ids.includes(value)) {
      return refusal(
        ["copy", "content", key],
        "outside_set",
        "A copy places its record only among the records of the key's set.",
      );
    }
  }
  return undefined;
}

/** How deep a copy's field values are walked for links (records allow 9, MAX_FIELD_DEPTH + 1). */
const MAX_LINK_DEPTH = 16;
/** The most values a copy's fields are walked through for links. */
const MAX_LINK_NODES = 100_000;

/**
 * Every record ID a copy's fields link to (S-368, D-398): the `recordId` of
 * any object in a field's value, whatever the template calls the field (a
 * `record_link` value `{ recordId, label }`, a place value naming a place
 * record, or one inside a repeated or grouped value). Read the same way
 * whatever the field's kind, so a template here that differs from the
 * other install's can't hide one. Undefined when the fields are too deep or
 * too many to walk (the ordinary save refuses such a record anyway).
 */
export function fieldLinkTargets(fields: unknown): Set<string> | undefined {
  const found = new Set<string>();
  let nodes = 0;
  const walk = (value: unknown, depth: number): boolean => {
    nodes += 1;
    if (nodes > MAX_LINK_NODES || depth > MAX_LINK_DEPTH) return false;
    if (Array.isArray(value)) {
      for (const item of value as unknown[]) if (!walk(item, depth + 1)) return false;
      return true;
    }
    if (typeof value !== "object" || value === null) return true;
    // Only plain data is walked (review): anything else, or a getter, is refused.
    const proto: unknown = Object.getPrototypeOf(value);
    if (proto !== Object.prototype && proto !== null) return false;
    for (const key of Object.keys(value)) {
      const d = Object.getOwnPropertyDescriptor(value, key);
      if (d === undefined || !("value" in d)) return false;
    }
    const target = own(value, "recordId");
    if (typeof target === "string") found.add(target);
    for (const key of Object.keys(value)) {
      if (!walk(own(value, key), depth + 1)) return false;
    }
    return true;
  };
  if (fields === undefined || fields === null) return found;
  return walk(fields, 0) ? found : undefined;
}

/**
 * A copy's links in its fields may name only records of the key's set, or
 * records the record here already links to (S-368, D-398; as D-365 for
 * `parentId` and `represents`): the key's maker is a system manager, whose
 * ordinary save may link to any record of the organization, so without this
 * a peer could tie a record of the set to, and show on public pages the
 * title of, any record here outside it.
 */
async function linksOutside(
  tx: Queryable,
  org: OrganizationId,
  content: object,
  ids: readonly RecordId[],
  hereId: RecordId | undefined,
): Promise<ServiceRefusal | undefined> {
  const targets = fieldLinkTargets(own(content, "fields"));
  if (targets === undefined) {
    return refusal(
      ["copy", "content", "fields"],
      "invalid_copy",
      "A copy's fields are too deep or too many.",
    );
  }
  const inSet = new Set<string>(ids);
  let outside = [...targets].filter((id) => !inSet.has(id) && id !== hereId);
  if (outside.length === 0) return undefined;
  if (hereId !== undefined) {
    // What the record here already links to stays allowed.
    const stored = (await readStoredRecords(tx, org, [hereId])).get(hereId);
    const already =
      stored?.ok === true ? fieldLinkTargets(stored.value.record.fields) : new Set<string>();
    outside = outside.filter((id) => already?.has(id) !== true);
  }
  if (outside.length === 0) return undefined;
  return refusal(
    ["copy", "content", "fields"],
    "outside_set",
    "A copy links only to records of the key's set, or to those the record here already links to.",
  );
}
