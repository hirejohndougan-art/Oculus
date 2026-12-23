/**
 * The text on a file's pages through the service (T-117a, D-384; db:
 * file-texts.ts). OCR (T-117b, T-117c) writes machine-read text here; staff
 * read it, correct it and write their own.
 *
 * **Who.** A file's page text is read by people who may view its record
 * (`records.view` for the whole catalog of its home site) and saved by
 * people who may edit it (`records.edit` there; a Scanner's `media.attach`
 * alone isn't enough: text is description). Marking a page's text public,
 * or no longer public, also takes `records.publish` there (D-033: machine
 * text is staff-only until someone chooses to publish it). Another
 * organization's record, a missing one, one the person can't see, and a
 * file the record doesn't have answer alike. System managers may do
 * everything.
 *
 * **What.** Only page images (any image but SVG) and PDFs take text; a
 * single-image file has one page. A person's save marks the text `person`:
 * written or checked by someone, which a machine's later reading never
 * replaces. Text is kept as plain text: composed (NFC), line ends as line
 * feeds, no control characters but tab and line feed, at most 100,000
 * characters a page.
 *
 * STAFF ONLY: nothing here is public yet (T-117e).
 */
import {
  holdsForWholeCatalog,
  isRecordId,
  isSiteId,
  issue,
  permits,
  type OrganizationId,
  type RecordId,
} from "@oculus/core";
import { readRecordPlace, sql, storedFileById, type Queryable, type RecordPlace } from "@oculus/db";
import {
  listStoppedFileTexts,
  readFileText,
  readFileTextBacklog,
  readFileTextReading,
  readFileTexts,
  readRecordFileTextStates,
  readSiteOcrLanguages,
  saveFileText,
  saveSiteOcrLanguages,
  wantFileText,
  wantUnreadFileTexts,
  type FileTextBacklog,
  type FileTextReading,
  type RecordFileTextState,
  type StoppedFileText,
  type StoredPageText,
  type StoredPageTextSummary,
} from "@oculus/db/on-demand";
import {
  NOT_PERMITTED_MESSAGE,
  nagpraKeepsFiles,
  nagpraKept,
  noSuchRecord,
  readAccess,
} from "./access.js";
import { hasOnly, own, type Runner } from "./admin.js";
import type { ServiceRefusal, ServiceResult } from "./service.js";

export type PageTextSummary = StoredPageTextSummary;
export type PageTextReading = FileTextReading;
export type PageText = StoredPageText;
export type FileTextState = RecordFileTextState;

export interface TextBacklog extends FileTextBacklog {
  /** The first of the stopped files. */
  readonly stoppedFiles: readonly StoppedFileText[];
}

/** The most files one "Read the text of every file here" asks to be read (S-624, D-625). */
export const READ_ALL_LIMIT = 50;

/** The most characters one page's text holds. */
export const MAX_PAGE_TEXT = 100_000;
/** The most pages a file's text may name. */
export const MAX_TEXT_PAGE = 10_000;
/** The most languages one page names. */
export const MAX_TEXT_LANGUAGES = 4;

export interface FileTextOperations {
  /** The pages of a file that have text, without the text. */
  fileTexts(
    context: unknown,
    recordId: unknown,
    fileId: unknown,
  ): Promise<ServiceResult<readonly PageTextSummary[]>>;
  /** One page's text. */
  fileText(
    context: unknown,
    recordId: unknown,
    fileId: unknown,
    page: unknown,
  ): Promise<ServiceResult<PageText>>;
  /**
   * Saves a page's text as a person's (`{ text, languages, public? }`):
   * `expectedVersion` 0 for a page with no text yet, else the version read.
   * `public` left out keeps what the page had (false for a new one).
   */
  saveFileText(
    context: unknown,
    recordId: unknown,
    fileId: unknown,
    page: unknown,
    input: unknown,
    options: { readonly expectedVersion: unknown },
  ): Promise<ServiceResult<PageTextSummary>>;
  /**
   * Saves text a file came with as machine text (T-118b2, D-614: a
   * newspaper page's ALTO), `{ text, languages, engine, words? }`, with
   * its word boxes (T-157a) when given: needs `records.edit`, never
   * public (D-033), never over a person's text (`person_kept`), the same
   * text only gaining its boxes. The file's own note to be read by
   * machine is dropped, so OCR doesn't read it over; a person's is kept.
   */
  saveImportedPageText(
    context: unknown,
    recordId: unknown,
    fileId: unknown,
    page: unknown,
    input: unknown,
  ): Promise<ServiceResult<{ readonly saved: "text" | "words" | "same" }>>;
  /**
   * Whether the file waits for its text to be read by machine (T-117b,
   * D-401), and why it wasn't when it couldn't be: null when it doesn't wait.
   */
  fileTextReading(
    context: unknown,
    recordId: unknown,
    fileId: unknown,
  ): Promise<ServiceResult<PageTextReading | null>>;
  /**
   * "Read the text" (T-117b): asks the background job to read the file's
   * pages by machine (`{ languages? }`: Tesseract's codes; left out, its
   * home site's). A person's text is never replaced; a machine's is.
   */
  readFileTextAgain(
    context: unknown,
    recordId: unknown,
    fileId: unknown,
    input: unknown,
  ): Promise<ServiceResult<PageTextReading>>;
  /**
   * The Text tab's list (S-624): each of the record's files that takes
   * text, with its pages that have text, how many a person checked, and
   * its note. For people who may view the record.
   */
  recordTextStates(
    context: unknown,
    recordId: unknown,
  ): Promise<ServiceResult<readonly FileTextState[]>>;
  /**
   * "Read the text of every file here" (S-624, D-625): notes each of the
   * record's files that takes text, has no text and no note, to be read by
   * machine in its home site's languages, at most `READ_ALL_LIMIT` at a
   * time (`left`: how many more wait for another press). Needs
   * `records.edit` on the record.
   */
  readRecordTexts(
    context: unknown,
    recordId: unknown,
  ): Promise<ServiceResult<{ readonly queued: number; readonly left: number }>>;
  /**
   * How the text of every file stands (S-619): read, waiting, not read yet,
   * stopped and why. All sites, or `siteId`'s; system managers only.
   */
  textBacklog(context: unknown, siteId: unknown): Promise<ServiceResult<TextBacklog>>;
  /**
   * "Read the text of every file not read yet" (S-619, D-721): notes them
   * for the background job, oldest first and after every other note, in
   * each site's languages. `{ siteId?, stopped? }`: `stopped` also asks
   * again for the files whose reading stopped. At most `MAX_TEXT_BACKLOG` a
   * press. System managers only; logged.
   */
  readEveryText(
    context: unknown,
    input: unknown,
  ): Promise<ServiceResult<TextBacklog & { readonly queued: number }>>;
  /** A site's OCR languages ("eng" when it has set none), for people who may see the site. */
  siteOcrLanguages(context: unknown, siteId: unknown): Promise<ServiceResult<string>>;
  /** Sets a site's OCR languages (`site.settings` there). */
  setSiteOcrLanguages(
    context: unknown,
    siteId: unknown,
    languages: unknown,
  ): Promise<ServiceResult<string>>;
}

function refusal(path: (string | number)[], code: string, message: string): ServiceRefusal {
  return { ok: false, issues: [issue(path, code, message)] };
}

const NOT_PERMITTED = (): ServiceRefusal => refusal([], "not_permitted", NOT_PERMITTED_MESSAGE);
const UNKNOWN_FILE = (): ServiceRefusal =>
  refusal(["fileId"], "unknown_file", "The record has no such file.");
const UNKNOWN_SITE = (): ServiceRefusal =>
  refusal(["siteId"], "unknown_site", "There is no such site.");
const NO_TEXT = (): ServiceRefusal => refusal(["page"], "no_text", "This page has no text yet.");
const CONFLICT = (): ServiceRefusal =>
  refusal(
    ["options", "expectedVersion"],
    "version_conflict",
    "It was saved by someone else since you opened it. Read it again.",
  );

/** Whether a stored file is pages that may take text: any image but SVG, or a PDF. */
export function takesText(mediaType: string): boolean {
  return (
    (mediaType.startsWith("image/") && mediaType !== "image/svg+xml") ||
    mediaType === "application/pdf"
  );
}

/** Whether a file of this type can only ever be one page (a single image). */
export function onePage(mediaType: string): boolean {
  return mediaType !== "application/pdf" && mediaType !== "image/tiff";
}

const LANGUAGE = /^[a-z]{3}(_[a-z]{3,4})?$/;

/**
 * Languages as Tesseract names them ("eng", "spa", "chi_sim"): one to four,
 * none twice, joined with "+"; or undefined when they aren't.
 */
export function pageLanguages(value: unknown): string | undefined {
  const list = typeof value === "string" ? value.split("+") : value;
  if (!Array.isArray(list) || list.length < 1 || list.length > MAX_TEXT_LANGUAGES) return undefined;
  const seen = new Set<string>();
  for (const code of list) {
    if (typeof code !== "string" || !LANGUAGE.test(code) || seen.has(code)) return undefined;
    seen.add(code);
  }
  return [...seen].join("+");
}

/**
 * A page's text as kept: composed, line ends as line feeds, no control
 * characters but tab and line feed, no trailing spaces on a line, no blank
 * lines at either end. Undefined when it isn't a string.
 */
export function cleanPageText(value: unknown): string | undefined {
  if (typeof value !== "string") return undefined;
  const lines = value
    .normalize("NFC")
    .replace(/\r\n?/g, "\n")
    // Control characters are what this takes out (the table refuses them too).
    // eslint-disable-next-line no-control-regex
    .replace(/[\u0000-\u0008\u000b-\u001f\u007f]/g, "")
    .split("\n")
    .map(trimLineEnd);
  // Blank lines at either end, counted by hand: a regex anchored at a line's
  // end is quadratic on a long run of spaces (independent review).
  let first = 0;
  while (first < lines.length && lines[first] === "") first += 1;
  let last = lines.length;
  while (last > first && lines[last - 1] === "") last -= 1;
  return lines.slice(first, last).join("\n");
}

/** A line without the spaces and tabs at its end, in one pass from the end. */
function trimLineEnd(line: string): string {
  let end = line.length;
  while (end > 0 && (line.charCodeAt(end - 1) === 0x20 || line.charCodeAt(end - 1) === 0x09)) {
    end -= 1;
  }
  return end === line.length ? line : line.slice(0, end);
}

function pageOf(value: unknown): number | undefined {
  return typeof value === "number" &&
    Number.isSafeInteger(value) &&
    value >= 1 &&
    value <= MAX_TEXT_PAGE
    ? value
    : undefined;
}

/**
 * Word boxes given with imported text (T-157a's form): undefined when none
 * were given, null when they aren't boxes.
 */
function importedWords(
  value: unknown,
): { readonly width: number; readonly height: number; readonly boxes: string } | null | undefined {
  if (value === undefined || value === null) return undefined;
  if (!hasOnly(value, ["width", "height", "boxes"])) return null;
  const width = own(value, "width");
  const height = own(value, "height");
  const boxes = own(value, "boxes");
  const side = (n: unknown): n is number =>
    typeof n === "number" && Number.isSafeInteger(n) && n >= 1 && n <= 100_000;
  if (!side(width) || !side(height)) return null;
  if (typeof boxes !== "string" || boxes.length < 1 || boxes.length > 1_000_000) return null;
  // One word a line, `<left> <top> <width> <height> <word>`, as the OCR pass keeps them.
  for (const line of boxes.split("\n")) {
    if (!/^\d{1,6} \d{1,6} \d{1,6} \d{1,6} \S/.test(line)) return null;
  }
  return { width, height, boxes };
}

export function fileTextOperations(run: Runner): FileTextOperations {
  /** A system manager, and the one site asked about (null: every site). */
  async function everywhere(
    tx: Queryable,
    who: { readonly organizationId: OrganizationId; readonly actor: string },
    siteId: unknown,
  ): Promise<
    ServiceRefusal | { readonly ok: true; readonly siteId: string | null; readonly userId: string }
  > {
    const access = await readAccess(tx, who.organizationId, who.actor);
    if (!access.ok) return access;
    if (!access.value.systemManager) return NOT_PERMITTED();
    if (siteId === undefined || siteId === null) {
      return { ok: true, siteId: null, userId: access.userId };
    }
    if (typeof siteId !== "string" || !isSiteId(siteId)) return UNKNOWN_SITE();
    const known = await readSiteOcrLanguages(tx, who.organizationId, siteId);
    return known === undefined ? UNKNOWN_SITE() : { ok: true, siteId, userId: access.userId };
  }

  async function backlog(
    tx: Queryable,
    organizationId: OrganizationId,
    siteId: string | null,
  ): Promise<TextBacklog> {
    const counts = await readFileTextBacklog(tx, organizationId, siteId);
    const any = Object.keys(counts.stopped).length > 0;
    return Object.freeze({
      ...counts,
      stoppedFiles: any ? await listStoppedFileTexts(tx, organizationId, siteId) : [],
    });
  }

  /**
   * The record and file as the person may `want` them: the refusal, or
   * what the write needs (an unseen record, a missing one and a missing
   * file alike; `not_permitted` only to someone who may view it).
   */
  async function checked(
    tx: Queryable,
    who: { readonly organizationId: OrganizationId; readonly actor: string },
    recordId: unknown,
    fileId: unknown,
    want: "records.view" | "records.edit",
  ): Promise<
    | ServiceRefusal
    | {
        readonly recordId: RecordId;
        readonly fileId: string;
        readonly userId: string;
        readonly mediaType: string;
        readonly mayPublish: boolean;
      }
  > {
    const org = who.organizationId;
    const access = await readAccess(tx, org, who.actor);
    if (!access.ok) return access;
    if (!isRecordId(recordId) || typeof fileId !== "string" || !isRecordId(fileId)) {
      return UNKNOWN_FILE();
    }
    // A change holds the record's row (FOR SHARE) until COMMIT, so it can't
    // move to another site between this check and the write.
    if (want === "records.edit") {
      await tx.execute(sql`
        SELECT 1 FROM public.records
        WHERE organization_id = ${org}::uuid AND id = ${recordId}::uuid FOR SHARE`);
    }
    const place = await readRecordPlace(tx, org, recordId);
    const may = (permission: "records.view" | "records.edit" | "records.publish"): boolean =>
      place !== undefined &&
      (access.value.systemManager ||
        (place.siteId !== null && holdsForWholeCatalog(access.value, permission, place.siteId)));
    if (!may("records.view")) return UNKNOWN_FILE();
    const file = await storedFileById(tx, org, recordId, fileId);
    if (file === undefined) return UNKNOWN_FILE();
    // A marked record's files, read or changed only with `nagpra.view` for
    // the whole catalog where it is (T-171b3b, D-605), as `records.view`
    // here, and for a scan where the record it shows is too.
    if (
      await nagpraKeepsFiles(tx, org, recordId, async () => {
        if (access.value.systemManager) return true;
        const holds = (siteId: RecordPlace["siteId"] | undefined): boolean =>
          siteId != null && holdsForWholeCatalog(access.value, "nagpra.view", siteId);
        if (!holds(place?.siteId)) return false;
        if (place?.represents == null) return true;
        return holds((await readRecordPlace(tx, org, place.represents))?.siteId);
      })
    ) {
      return nagpraKept();
    }
    if (want === "records.edit" && !may("records.edit")) return NOT_PERMITTED();
    if (!takesText(file.mediaType)) {
      // A file that can't have text has none to read: as missing (404) on a
      // read, and a problem with the request on a save.
      return want === "records.view"
        ? UNKNOWN_FILE()
        : refusal(["fileId"], "not_pages", "Only page images and PDFs have text.");
    }
    return {
      recordId,
      fileId,
      userId: access.userId,
      mediaType: file.mediaType,
      mayPublish: may("records.publish"),
    };
  }

  /** The record as the person may `want` it (S-624): as `checked`, without a file. */
  async function checkedRecord(
    tx: Queryable,
    who: { readonly organizationId: OrganizationId; readonly actor: string },
    recordId: unknown,
    want: "records.view" | "records.edit",
  ): Promise<ServiceRefusal | { readonly recordId: RecordId; readonly userId: string }> {
    const org = who.organizationId;
    const access = await readAccess(tx, org, who.actor);
    if (!access.ok) return access;
    if (!isRecordId(recordId)) return noSuchRecord();
    if (want === "records.edit") {
      await tx.execute(sql`
        SELECT 1 FROM public.records
        WHERE organization_id = ${org}::uuid AND id = ${recordId}::uuid FOR SHARE`);
    }
    const place = await readRecordPlace(tx, org, recordId);
    const may = (permission: "records.view" | "records.edit"): boolean =>
      place !== undefined &&
      (access.value.systemManager ||
        (place.siteId !== null && holdsForWholeCatalog(access.value, permission, place.siteId)));
    if (!may("records.view")) return noSuchRecord();
    if (
      await nagpraKeepsFiles(tx, org, recordId, async () => {
        if (access.value.systemManager) return true;
        const holds = (siteId: RecordPlace["siteId"] | undefined): boolean =>
          siteId != null && holdsForWholeCatalog(access.value, "nagpra.view", siteId);
        if (!holds(place?.siteId)) return false;
        if (place?.represents == null) return true;
        return holds((await readRecordPlace(tx, org, place.represents))?.siteId);
      })
    ) {
      return nagpraKept();
    }
    if (want === "records.edit" && !may("records.edit")) return NOT_PERMITTED();
    return { recordId, userId: access.userId };
  }

  /** The record's files that take text, with their states. */
  async function textStates(
    tx: Queryable,
    organizationId: OrganizationId,
    recordId: RecordId,
  ): Promise<FileTextState[]> {
    return (await readRecordFileTextStates(tx, organizationId, recordId))
      .filter((f) => takesText(f.mediaType))
      .map(({ fileId, pages, checked, reading }) =>
        Object.freeze({ fileId, pages, checked, reading }),
      );
  }

  return {
    fileTexts(context, recordId, fileId) {
      return run("fileTexts", context, async (tx, who) => {
        const found = await checked(tx, who, recordId, fileId, "records.view");
        if ("ok" in found) return found;
        return {
          ok: true,
          value: await readFileTexts(tx, who.organizationId, found.recordId, found.fileId),
        };
      });
    },

    fileText(context, recordId, fileId, page) {
      return run("fileText", context, async (tx, who) => {
        const found = await checked(tx, who, recordId, fileId, "records.view");
        if ("ok" in found) return found;
        const n = pageOf(page);
        if (n === undefined) return NO_TEXT();
        const text = await readFileText(tx, who.organizationId, found.recordId, found.fileId, n);
        return text === undefined ? NO_TEXT() : { ok: true, value: text };
      });
    },

    saveFileText(context, recordId, fileId, page, input, options) {
      return run("saveFileText", context, async (tx, who) => {
        const found = await checked(tx, who, recordId, fileId, "records.edit");
        if ("ok" in found) return found;
        const expected = own(options, "expectedVersion");
        if (typeof expected !== "number" || !Number.isSafeInteger(expected) || expected < 0) {
          return refusal(
            ["options", "expectedVersion"],
            "invalid_version",
            "Give the version you edited (a whole number; 0 for a page with no text yet).",
          );
        }
        const n = pageOf(page);
        if (n === undefined || (n > 1 && onePage(found.mediaType))) {
          return refusal(["page"], "invalid_page", "Give a page this file has (1 for an image).");
        }
        if (!hasOnly(input, ["text", "languages", "public"])) {
          return refusal(
            ["text"],
            "invalid_request",
            "A page's text is { text, languages, public }.",
          );
        }
        const raw = own(input, "text");
        // Too long before cleaning is too long after: never clean a megabyte for nothing.
        const text =
          typeof raw === "string" && raw.length > 2 * MAX_PAGE_TEXT ? raw : cleanPageText(raw);
        if (text === undefined) return refusal(["text"], "invalid_text", "The text is a string.");
        if (text.length > MAX_PAGE_TEXT) {
          return refusal(
            ["text"],
            "text_too_long",
            `A page's text is at most ${MAX_PAGE_TEXT.toLocaleString("en-US")} characters.`,
          );
        }
        const languages = pageLanguages(own(input, "languages"));
        if (languages === undefined) {
          return refusal(
            ["languages"],
            "invalid_languages",
            "Name one to four languages by their three-letter codes (eng, spa).",
          );
        }
        const asked = own(input, "public");
        if (asked !== undefined && typeof asked !== "boolean") {
          return refusal(["public"], "invalid_request", "public is true or false.");
        }
        const before = await readFileText(tx, who.organizationId, found.recordId, found.fileId, n, {
          lock: true,
        });
        if ((before?.version ?? 0) !== expected) return CONFLICT();
        const wasPublic = before?.public ?? false;
        const makePublic = asked ?? wasPublic;
        // Publishing, taking off, and changing text already public all
        // change what the public may see: each needs the permission to
        // publish (independent review).
        if ((makePublic !== wasPublic || wasPublic) && !found.mayPublish) {
          return refusal(
            ["public"],
            "not_permitted",
            "Publishing a page's text, taking it off, or changing published text needs the permission to publish records.",
          );
        }
        const saved = await saveFileText(
          tx,
          {
            organizationId: who.organizationId,
            fileId: found.fileId,
            page: n,
            text,
            source: "person",
            languages,
            engine: null,
            confidence: null,
            public: makePublic,
            savedBy: `user:${found.userId}`,
          },
          expected,
        );
        if (!saved.ok) return saved.code === "missing_file" ? UNKNOWN_FILE() : CONFLICT();
        return { ok: true, value: saved.value };
      });
    },

    saveImportedPageText(context, recordId, fileId, page, input) {
      return run("saveImportedPageText", context, async (tx, who) => {
        const found = await checked(tx, who, recordId, fileId, "records.edit");
        if ("ok" in found) return found;
        const n = pageOf(page);
        if (n === undefined || (n > 1 && onePage(found.mediaType))) {
          return refusal(["page"], "invalid_page", "Give a page this file has (1 for an image).");
        }
        if (!hasOnly(input, ["text", "languages", "engine", "words"])) {
          return refusal(
            ["text"],
            "invalid_request",
            "Imported text is { text, languages, engine, words? }.",
          );
        }
        const raw = own(input, "text");
        const text =
          typeof raw === "string" && raw.length > 2 * MAX_PAGE_TEXT ? raw : cleanPageText(raw);
        if (text === undefined || text === "") {
          return refusal(["text"], "invalid_text", "The text is a string with words in it.");
        }
        if (text.length > MAX_PAGE_TEXT) {
          return refusal(
            ["text"],
            "text_too_long",
            `A page's text is at most ${MAX_PAGE_TEXT.toLocaleString("en-US")} characters.`,
          );
        }
        const languages = pageLanguages(own(input, "languages"));
        if (languages === undefined) {
          return refusal(
            ["languages"],
            "invalid_languages",
            "Name one to four languages by their three-letter codes (eng, spa).",
          );
        }
        const engine = own(input, "engine");
        if (
          typeof engine !== "string" ||
          engine.length < 1 ||
          engine.length > 60 ||
          !/^[A-Za-z0-9][A-Za-z0-9 ._()-]*$/.test(engine)
        ) {
          return refusal(["engine"], "invalid_request", "Name what the text came from (ALTO).");
        }
        const words = importedWords(own(input, "words"));
        if (words === null) {
          return refusal(
            ["words"],
            "invalid_words",
            "Word boxes are { width, height, boxes } in the page's own units.",
          );
        }
        const before = await readFileText(tx, who.organizationId, found.recordId, found.fileId, n, {
          lock: true,
        });
        // A person's text is never replaced by a machine's (D-384).
        if (before?.source === "person") {
          return refusal(["text"], "person_kept", "Someone wrote or checked this page's text.");
        }
        // New text over published text takes it off the public pages (the
        // table's guard): that takes the permission to publish, as a person's save does.
        if (before?.public === true && before.text !== text && !found.mayPublish) {
          return refusal(
            ["public"],
            "not_permitted",
            "Replacing published text needs the permission to publish records.",
          );
        }
        const db = await import("@oculus/db/on-demand");
        let saved: "text" | "words" | "same" = "same";
        if (before?.text !== text) {
          const done = await saveFileText(
            tx,
            {
              organizationId: who.organizationId,
              fileId: found.fileId,
              page: n,
              text,
              source: "machine",
              languages,
              engine,
              confidence: null,
              // Machine text is staff-only until someone publishes it (D-033).
              public: false,
              savedBy: `user:${found.userId}`,
            },
            before?.version ?? 0,
          );
          if (!done.ok) return done.code === "missing_file" ? UNKNOWN_FILE() : CONFLICT();
          saved = "text";
        }
        if (words !== undefined) {
          await db.saveFileTextWords(tx, {
            organizationId: who.organizationId,
            fileId: found.fileId,
            page: n,
            ...words,
          });
          if (saved === "same") saved = "words";
        }
        await db.dropSystemFileTextNote(tx, who.organizationId, found.fileId);
        return { ok: true, value: Object.freeze({ saved }) };
      });
    },

    fileTextReading(context, recordId, fileId) {
      return run("fileTextReading", context, async (tx, who) => {
        const found = await checked(tx, who, recordId, fileId, "records.view");
        if ("ok" in found) return found;
        return {
          ok: true,
          value: (await readFileTextReading(tx, who.organizationId, found.fileId)) ?? null,
        };
      });
    },

    readFileTextAgain(context, recordId, fileId, input) {
      return run("readFileTextAgain", context, async (tx, who) => {
        const found = await checked(tx, who, recordId, fileId, "records.edit");
        if ("ok" in found) return found;
        if (input !== undefined && input !== null && !hasOnly(input, ["languages"])) {
          return refusal(["read"], "invalid_request", "Reading a file's text is { languages? }.");
        }
        const asked = input === undefined || input === null ? undefined : own(input, "languages");
        const languages = asked === undefined ? null : pageLanguages(asked);
        if (languages === undefined) {
          return refusal(
            ["languages"],
            "invalid_languages",
            "Name one to four languages by their three-letter codes (eng, spa).",
          );
        }
        const noted = await wantFileText(
          tx,
          who.organizationId,
          found.fileId,
          languages,
          `user:${found.userId}`,
        );
        return noted === undefined ? UNKNOWN_FILE() : { ok: true, value: noted };
      });
    },

    recordTextStates(context, recordId) {
      return run("recordTextStates", context, async (tx, who) => {
        const found = await checkedRecord(tx, who, recordId, "records.view");
        if ("ok" in found) return found;
        return { ok: true, value: await textStates(tx, who.organizationId, found.recordId) };
      });
    },

    readRecordTexts(context, recordId) {
      return run("readRecordTexts", context, async (tx, who) => {
        const found = await checkedRecord(tx, who, recordId, "records.edit");
        if ("ok" in found) return found;
        // Unread: no page has text and no note waits (a problem is a note: read again one by one).
        const unread = (await textStates(tx, who.organizationId, found.recordId)).filter(
          (f) => f.pages === 0 && f.reading === null,
        );
        const now = unread.slice(0, READ_ALL_LIMIT);
        for (const file of now) {
          await wantFileText(tx, who.organizationId, file.fileId, null, `user:${found.userId}`);
        }
        return {
          ok: true,
          value: Object.freeze({ queued: now.length, left: unread.length - now.length }),
        };
      });
    },

    textBacklog(context, siteId) {
      return run("textBacklog", context, async (tx, who) => {
        const where = await everywhere(tx, who, siteId);
        if (!where.ok) return where;
        return { ok: true, value: await backlog(tx, who.organizationId, where.siteId) };
      });
    },

    readEveryText(context, input) {
      return run("readEveryText", context, async (tx, who) => {
        if (!hasOnly(input, ["siteId", "stopped"])) {
          return refusal([], "invalid_request", "Reading every text is { siteId?, stopped? }.");
        }
        const stopped = own(input, "stopped") ?? false;
        if (typeof stopped !== "boolean") {
          return refusal(["stopped"], "invalid_request", "stopped is true or false.");
        }
        const where = await everywhere(tx, who, own(input, "siteId"));
        if (!where.ok) return where;
        const queued = await wantUnreadFileTexts(tx, who.organizationId, where.siteId, {
          stopped,
          userId: where.userId,
        });
        const now = await backlog(tx, who.organizationId, where.siteId);
        return { ok: true, value: Object.freeze({ ...now, queued }) };
      });
    },

    siteOcrLanguages(context, siteId) {
      return run("siteOcrLanguages", context, async (tx, who) => {
        const access = await readAccess(tx, who.organizationId, who.actor);
        if (!access.ok) return access;
        if (typeof siteId !== "string" || !isSiteId(siteId)) return UNKNOWN_SITE();
        const may =
          access.value.systemManager ||
          holdsForWholeCatalog(access.value, "records.view", siteId) ||
          permits(access.value, "site.settings", { on: "site", siteId });
        if (!may) return UNKNOWN_SITE();
        const languages = await readSiteOcrLanguages(tx, who.organizationId, siteId);
        return languages === undefined ? UNKNOWN_SITE() : { ok: true, value: languages };
      });
    },

    setSiteOcrLanguages(context, siteId, value) {
      return run("setSiteOcrLanguages", context, async (tx, who) => {
        const access = await readAccess(tx, who.organizationId, who.actor);
        if (!access.ok) return access;
        if (typeof siteId !== "string" || !isSiteId(siteId)) return UNKNOWN_SITE();
        const sees =
          access.value.systemManager ||
          holdsForWholeCatalog(access.value, "records.view", siteId) ||
          permits(access.value, "site.settings", { on: "site", siteId });
        if (!sees) return UNKNOWN_SITE();
        if (
          !access.value.systemManager &&
          !permits(access.value, "site.settings", { on: "site", siteId })
        ) {
          return NOT_PERMITTED();
        }
        const languages = pageLanguages(value);
        if (languages === undefined) {
          return refusal(
            ["languages"],
            "invalid_languages",
            "Name one to four languages by their three-letter codes (eng, spa).",
          );
        }
        if ((await readSiteOcrLanguages(tx, who.organizationId, siteId)) === undefined) {
          return UNKNOWN_SITE();
        }
        await saveSiteOcrLanguages(tx, who.organizationId, siteId, languages, access.userId);
        return { ok: true, value: languages };
      });
    },
  };
}
