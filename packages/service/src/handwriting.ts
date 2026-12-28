/**
 * Handwriting read on another computer and checked by a person, through the
 * service (T-217, D-1475). Loaded on first use (S-188).
 *
 * **Who.** Whoever may edit the site's whole catalog, as for volunteers'
 * transcriptions; anyone else is answered as for a site that isn't there.
 * Showing an approved text to the public also takes `records.publish` there
 * (D-033). A marked record's pages are left out for whoever hasn't
 * `nagpra.view` there (D-605).
 *
 * **What.** Staff choose a record; its pictures wait. They are taken to the
 * other computer in sets, and what it read comes back as a draft. A draft is
 * kept apart from every page's text: no search and no public page ever reads
 * it. Only a person's approval, line by line beside the picture, makes it the
 * page's text, and then as a person's (T-117a's rule: no machine's reading
 * ever replaces it), with where its words are (T-157a). How much the machine
 * got wrong is counted then.
 */
import {
  holdsForWholeCatalog,
  isRecordId,
  isSiteId,
  issue,
  type OrganizationId,
  type SiteId,
  type UserId,
} from "@oculus/core";
import {
  HANDWRITING_PICTURE_SIDE,
  HANDWRITING_SET_PAGES,
  checkCorrected,
  checkReading,
  correctedWordBoxes,
  readingErrors,
} from "@oculus/core/handwriting";
import { lockRecord, readRecordPlace, siteOfOrganization, type Queryable } from "@oculus/db";
import {
  addHandwriting,
  countHandwriting,
  deleteHandwriting,
  judgeHandwriting,
  listHandwriting,
  readHandwriting,
  writeCorrected,
  writeReading,
  type HandwritingCounts,
  type HandwritingDraft,
  type HandwritingPage,
  type HandwritingState,
} from "@oculus/db/handwriting";
import { readFileText, saveFileText, saveFileTextWords } from "@oculus/db/on-demand";
import { readAccess } from "./access.js";
import { hasOnly, own, type Runner } from "./admin.js";
import { pageLanguages } from "./file-texts.js";
import type { FileOperations } from "./files.js";
import type { ServiceContext, ServiceRefusal, ServiceResult } from "./service.js";

export interface HandwritingView extends HandwritingCounts {
  readonly pages: readonly HandwritingPage[];
  /** Whether the person may show an approved text on the public site. */
  readonly canPublish: boolean;
}

/** One page to compare: the draft, when it has come back, and the text the page has now. */
export interface HandwritingPageView {
  readonly page: HandwritingPage | HandwritingDraft;
  readonly current: { readonly text: string; readonly public: boolean } | null;
  readonly canPublish: boolean;
}

export interface HandwritingOperations {
  /** A site's pages in one state (`waiting` when left out), and how many stand where. */
  siteHandwriting(
    context: unknown,
    siteId: unknown,
    state?: unknown,
  ): Promise<ServiceResult<HandwritingView>>;
  handwritingPage(
    context: unknown,
    siteId: unknown,
    pageId: unknown,
  ): Promise<ServiceResult<HandwritingPageView>>;
  /** `{ recordId, languages? }`: its pictures, and its scans', wait to be read. */
  addHandwritingPages(
    context: unknown,
    siteId: unknown,
    request: unknown,
  ): Promise<ServiceResult<{ readonly added: number; readonly pictures: number }>>;
  removeHandwritingPage(
    context: unknown,
    siteId: unknown,
    pageId: unknown,
  ): Promise<ServiceResult<{ readonly removed: true }>>;
  /** The pages of one set for the other computer (the first is 1), oldest first. */
  handwritingSet(
    context: unknown,
    siteId: unknown,
    set: unknown,
  ): Promise<ServiceResult<readonly HandwritingPage[]>>;
  /** A page's picture as it is sent out and compared with. */
  handwritingPicture(
    context: unknown,
    siteId: unknown,
    pageId: unknown,
  ): Promise<ServiceResult<{ readonly jpeg: Uint8Array }>>;
  /** Keeps what the other computer read on one page as its draft. */
  takeHandwritingReading(
    context: unknown,
    siteId: unknown,
    pageId: unknown,
    reading: unknown,
  ): Promise<ServiceResult<{ readonly taken: true }>>;
  /** `{ lines, expectedVersion }`: keeps a person's corrections, still a draft. */
  saveHandwritingLines(
    context: unknown,
    siteId: unknown,
    pageId: unknown,
    request: unknown,
  ): Promise<ServiceResult<HandwritingPageView>>;
  /** `{ lines, public, expectedVersion }`: the page's text, as a person's. */
  approveHandwriting(
    context: unknown,
    siteId: unknown,
    pageId: unknown,
    request: unknown,
  ): Promise<ServiceResult<HandwritingPageView>>;
  /** `{ note?, expectedVersion }` */
  rejectHandwriting(
    context: unknown,
    siteId: unknown,
    pageId: unknown,
    request: unknown,
  ): Promise<ServiceResult<HandwritingPageView>>;
}

const refusal = (path: (string | number)[], code: string, message: string): ServiceRefusal => ({
  ok: false,
  issues: [issue(path, code, message)],
});
const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/;
const UNKNOWN_SITE = () => refusal(["siteId"], "unknown_site", "There is no such site.");
const UNKNOWN_PAGE = () => refusal(["pageId"], "unknown_page", "There is no such page here.");
const CONFLICT = () =>
  refusal(
    ["expectedVersion"],
    "version_conflict",
    "This page was changed since you opened it. Open it again.",
  );
const NOT_A_DRAFT = () =>
  refusal(["pageId"], "not_a_draft", "This page has no draft waiting to be checked.");
const STATES: readonly unknown[] = ["waiting", "draft", "approved", "rejected"];

export function handwritingOperations(
  run: Runner,
  /** The whole service, for the picture with a file's own checks. */
  files: () => Pick<FileOperations, "fileLargeImage">,
): HandwritingOperations {
  interface Reviewer {
    readonly organizationId: OrganizationId;
    readonly siteId: SiteId;
    readonly actor: UserId;
    readonly publishes: boolean;
    /** Sees marked records' pages. */
    readonly marked: boolean;
  }
  const reviewer = async (
    tx: Queryable,
    who: { readonly organizationId: OrganizationId; readonly actor: string },
    siteId: unknown,
  ): Promise<ServiceResult<Reviewer>> => {
    const access = await readAccess(tx, who.organizationId, who.actor);
    if (!access.ok) return access;
    if (
      !isSiteId(siteId) ||
      !(await siteOfOrganization(tx, who.organizationId, siteId)) ||
      !holdsForWholeCatalog(access.value, "records.edit", siteId)
    ) {
      return UNKNOWN_SITE();
    }
    return {
      ok: true,
      value: {
        organizationId: who.organizationId,
        siteId,
        actor: access.userId,
        publishes: holdsForWholeCatalog(access.value, "records.publish", siteId),
        marked:
          access.value.systemManager || holdsForWholeCatalog(access.value, "nagpra.view", siteId),
      },
    };
  };
  /** One page of the site as the person may see it, held when it is to change. */
  const found = async (
    tx: Queryable,
    who: { readonly organizationId: OrganizationId; readonly actor: string },
    siteId: unknown,
    pageId: unknown,
    lock: boolean,
  ): Promise<
    ServiceResult<{ readonly by: Reviewer; readonly page: HandwritingPage | HandwritingDraft }>
  > => {
    const by = await reviewer(tx, who, siteId);
    if (!by.ok) return by;
    if (typeof pageId !== "string" || !UUID.test(pageId)) return UNKNOWN_PAGE();
    const page = await readHandwriting(tx, who.organizationId, by.value.siteId, pageId, {
      marked: by.value.marked,
      lock,
    });
    return page === undefined ? UNKNOWN_PAGE() : { ok: true, value: { by: by.value, page } };
  };
  const view = async (
    tx: Queryable,
    by: Reviewer,
    pageId: string,
  ): Promise<ServiceResult<HandwritingPageView>> => {
    const { organizationId, siteId, marked } = by;
    const page = await readHandwriting(tx, organizationId, siteId, pageId, { marked });
    if (page === undefined) return UNKNOWN_PAGE();
    const text = await readFileText(tx, organizationId, page.recordId, page.fileId, 1);
    return {
      ok: true,
      value: {
        page,
        // A machine's own reading of the page is no text to keep.
        current:
          text?.source === "person" ? { text: text.text, public: text.public } : null,
        canPublish: by.publishes,
      },
    };
  };
  /** The draft a person is judging, held, at the version they opened. */
  const draft = async (
    tx: Queryable,
    who: { readonly organizationId: OrganizationId; readonly actor: string },
    siteId: unknown,
    pageId: unknown,
    request: unknown,
  ): Promise<ServiceResult<{ readonly by: Reviewer; readonly page: HandwritingDraft }>> => {
    const got = await found(tx, who, siteId, pageId, true);
    if (!got.ok) return got;
    const { by, page } = got.value;
    if (page.state !== "draft" || !("lines" in page)) return NOT_A_DRAFT();
    if (own(request, "expectedVersion") !== page.version) return CONFLICT();
    return { ok: true, value: { by, page } };
  };

  return {
    siteHandwriting(context, siteId, state = "waiting") {
      return run("siteHandwriting", context, async (tx, who) => {
        const by = await reviewer(tx, who, siteId);
        if (!by.ok) return by;
        if (!STATES.includes(state)) {
          return refusal(
            ["state"],
            "invalid_state",
            "A page is waiting, draft, approved or rejected.",
          );
        }
        const { organizationId, siteId: site, marked, publishes } = by.value;
        return {
          ok: true,
          value: {
            pages: await listHandwriting(tx, organizationId, site, state as HandwritingState, {
              marked,
            }),
            ...(await countHandwriting(tx, organizationId, site)),
            canPublish: publishes,
          },
        };
      });
    },
    handwritingPage(context, siteId, pageId) {
      return run("handwritingPage", context, async (tx, who) => {
        const got = await found(tx, who, siteId, pageId, false);
        return got.ok ? view(tx, got.value.by, got.value.page.id) : got;
      });
    },
    addHandwritingPages(context, siteId, request) {
      return run("addHandwritingPages", context, async (tx, who) => {
        const by = await reviewer(tx, who, siteId);
        if (!by.ok) return by;
        const recordId = own(request, "recordId");
        const languages = pageLanguages(own(request, "languages") ?? "eng");
        if (!hasOnly(request, ["recordId", "languages"]) || !isRecordId(recordId)) {
          return refusal(["recordId"], "unknown_record", "Choose a record of this site.");
        }
        if (languages === undefined) {
          return refusal(
            ["languages"],
            "invalid_languages",
            "Name one to four languages by their three-letter codes (eng, spa).",
          );
        }
        // Held, so it can't move to another site between this check and the write.
        const { organizationId, marked } = by.value;
        if ((await lockRecord(tx, organizationId, recordId, "share")) === undefined) {
          return refusal(["recordId"], "unknown_record", "Choose a record of this site.");
        }
        const place = await readRecordPlace(tx, organizationId, recordId);
        if (place?.siteId !== by.value.siteId) {
          return refusal(["recordId"], "unknown_record", "Choose a record of this site.");
        }
        const done = await addHandwriting(tx, by.value, recordId, languages, { marked });
        if (done.pictures === 0) {
          return refusal(["recordId"], "no_pictures", "This record has no pictures to read.");
        }
        return { ok: true, value: done };
      });
    },
    removeHandwritingPage(context, siteId, pageId) {
      return run("removeHandwritingPage", context, async (tx, who) => {
        const got = await found(tx, who, siteId, pageId, true);
        if (!got.ok) return got;
        const { by, page } = got.value;
        if (page.state !== "waiting" && page.state !== "draft") {
          return refusal(["pageId"], "already_judged", "This page has been checked already.");
        }
        await deleteHandwriting(tx, by.organizationId, page.id);
        return { ok: true, value: { removed: true } };
      });
    },
    handwritingSet(context, siteId, set) {
      return run("handwritingSet", context, async (tx, who) => {
        const by = await reviewer(tx, who, siteId);
        if (!by.ok) return by;
        if (typeof set !== "number" || !Number.isSafeInteger(set) || set < 1 || set > 1000) {
          return refusal(["set"], "invalid_set", "Give a set's number.");
        }
        const { organizationId, siteId: site, marked } = by.value;
        return {
          ok: true,
          value: await listHandwriting(tx, organizationId, site, "waiting", {
            marked,
            limit: HANDWRITING_SET_PAGES,
            offset: (set - 1) * HANDWRITING_SET_PAGES,
          }),
        };
      });
    },
    async handwritingPicture(context, siteId, pageId) {
      const got = await run("handwritingPicture", context, async (tx, who) =>
        found(tx, who, siteId, pageId, false),
      );
      if (!got.ok) return got;
      const { recordId, fileId } = got.value.page;
      // The file's own checks (who may read it, its virus scan) are made again there.
      return files().fileLargeImage(
        context as ServiceContext,
        recordId,
        fileId,
        HANDWRITING_PICTURE_SIDE,
      );
    },
    takeHandwritingReading(context, siteId, pageId, reading) {
      return run("takeHandwritingReading", context, async (tx, who) => {
        const got = await found(tx, who, siteId, pageId, true);
        if (!got.ok) return got;
        const { by, page } = got.value;
        if (page.state !== "waiting" && page.state !== "draft") {
          return refusal(["pageId"], "already_judged", "This page has been checked already.");
        }
        // Nobody's corrections are lost to a second reading.
        if ("corrected" in page && page.corrected !== null) {
          return refusal(["pageId"], "being_checked", "Someone has begun checking this page.");
        }
        const checked = checkReading(reading);
        if (!checked.ok) return checked;
        await writeReading(tx, by.organizationId, page.id, checked.value);
        return { ok: true, value: { taken: true } };
      });
    },
    saveHandwritingLines(context, siteId, pageId, request) {
      return run("saveHandwritingLines", context, async (tx, who) => {
        const got = await draft(tx, who, siteId, pageId, request);
        if (!got.ok) return got;
        const { by, page } = got.value;
        const lines = checkCorrected(own(request, "lines"), page.lines.length);
        if (!lines.ok) return lines;
        await writeCorrected(tx, by.organizationId, page.id, lines.value);
        return view(tx, by, page.id);
      });
    },
    approveHandwriting(context, siteId, pageId, request) {
      return run("approveHandwriting", context, async (tx, who) => {
        const got = await draft(tx, who, siteId, pageId, request);
        if (!got.ok) return got;
        const { by, page } = got.value;
        const wantPublic = own(request, "public");
        if (typeof wantPublic !== "boolean") {
          return refusal(["public"], "invalid_request", "Say whether the public may read it.");
        }
        const lines = checkCorrected(own(request, "lines"), page.lines.length);
        if (!lines.ok) return lines;
        if (lines.value.length === 0) {
          return refusal(["lines"], "nothing_left", "Leave at least one line, or reject the page.");
        }
        // Decided where the file's record is now, under its lock, as for any page's text.
        const { organizationId } = by;
        if ((await lockRecord(tx, organizationId, page.recordId, "share")) === undefined) {
          return UNKNOWN_PAGE();
        }
        const place = await readRecordPlace(tx, organizationId, page.recordId);
        if (place?.siteId !== by.siteId) {
          return refusal([], "record_moved", "This record is on another site now. Add it there.");
        }
        const before = await readFileText(tx, organizationId, page.recordId, page.fileId, 1, {
          lock: true,
        });
        // Making text public, or changing public text, takes publishing there (D-033).
        if ((wantPublic || before?.public === true) && !by.publishes) {
          return refusal(
            ["public"],
            "not_permitted",
            "Showing a page's text to the public, or changing one that is shown, needs the permission to publish records.",
          );
        }
        const text = lines.value.map((l) => l.text).join("\n");
        const saved = await saveFileText(
          tx,
          {
            organizationId,
            fileId: page.fileId,
            page: 1,
            text,
            source: "person",
            languages: page.languages,
            engine: null,
            confidence: null,
            public: wantPublic,
            savedBy: `user:${by.actor}`,
          },
          before?.version ?? 0,
        );
        if (!saved.ok) return CONFLICT();
        const boxes = correctedWordBoxes(page, lines.value);
        if (boxes !== "") {
          await saveFileTextWords(tx, {
            organizationId,
            fileId: page.fileId,
            page: 1,
            width: page.width,
            height: page.height,
            boxes,
          });
        }
        await judgeHandwriting(tx, organizationId, page.id, by.actor, {
          state: "approved",
          corrected: lines.value,
          errors: readingErrors(page.lines.map((l) => l.text).join("\n"), text),
        });
        return view(tx, by, page.id);
      });
    },
    rejectHandwriting(context, siteId, pageId, request) {
      return run("rejectHandwriting", context, async (tx, who) => {
        const got = await draft(tx, who, siteId, pageId, request);
        if (!got.ok) return got;
        const { by, page } = got.value;
        const said = own(request, "note") ?? "";
        const note = typeof said === "string" ? said.trim() : undefined;
        if (note === undefined || note.length > 1000) {
          return refusal(["note"], "invalid_note", "A note has at most 1,000 characters.");
        }
        await judgeHandwriting(tx, by.organizationId, page.id, by.actor, {
          state: "rejected",
          note: note === "" ? null : note,
        });
        return view(tx, by, page.id);
      });
    },
  };
}
