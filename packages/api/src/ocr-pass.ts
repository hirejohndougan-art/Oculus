/**
 * The background job's OCR pass (T-117b, D-384, D-401): reads, a few at a
 * time, the page images that want their text (0435's file_text_wanted:
 * noted when a page image or PDF is added to a record, or by "Read the
 * text"), with the host's `tesseract` command (ocr.ts), and saves what it
 * reads as machine text (`file_texts`, `system:ocr`). Never in a web
 * request: the cron run in one-request mode, a timer on a server that stays
 * up. Loaded only then (one-request start-up's module budget).
 *
 * Turned off in System settings (S-1002), a pass reads nothing and every
 * note waits; settings that can't be read leave it on.
 *
 * For each note, oldest first:
 * - a note made when the file was added (`system:…`), for a file that
 *   already has text (a restored backup's, or a person's): dropped;
 * - past the size or pixel limits: `too_large`; a header that doesn't read
 *   as its type: `unreadable`; none of its languages installed:
 *   `no_language` (each waits until someone asks again);
 * - too slow (killed at the time limit): `timeout`; a failure that says
 *   nothing about the image (the copy unreachable, the command gone):
 *   `failed`; each tried again after `OCR_RETRY_MS`, at most
 *   `FILE_TEXT_ATTEMPTS` times;
 * - read: each page saved as machine text, the note dropped. A person's
 *   text is never replaced (and the table's guard refuses it too); a
 *   machine's earlier reading is, and is taken off the public side until a
 *   person chooses again (0427's guard, D-033).
 *
 * Once per server start, page images the built-in engine called unreadable,
 * or found no words on, while a host's memory limit could make it say so
 * (before S-994) are asked for once more (S-1003).
 *
 * **A long file** (S-1721), a TIFF's or a PDF's pages: saved a few at a time
 * as they are read, the note saying how far it got, so a run the host stops
 * goes on from there the next time instead of from page 1; the claim is made
 * anew each time, so no other run reads the same file meanwhile. A pass
 * claims one file at a time, for the same reason, and none while
 * `MAX_FILE_TEXTS_AT_ONCE` are being read: on a shared host each run of the
 * background job would otherwise start on another long file beside the last
 * run's. A pass that is stopped lets go of its note without counting a try.
 *
 * One page at a time, one thread (`OMP_THREAD_LIMIT=1`); the page is copied
 * to a private temporary folder (0700, the file 0600) for the command and
 * deleted after. JPEG, PNG, WebP, GIF and TIFF page images are read here
 * (PDFs wait for T-117f); a GIF's frames and a TIFF's pages are each walked
 * and checked against the limits first, and a TIFF's pages read and saved
 * one by one (S-414, D-439).
 * A host with no command reads with the built-in WebAssembly engine
 * (T-117c, D-438: ocr-wasm.ts, run apart with time and memory caps). Files a
 * virus scan hasn't found clean (pending, failed, infected, released) are
 * never handed to the decoders (`wantedFileTexts`).
 */
import { mkdtemp, open, rm, type FileHandle } from "node:fs/promises";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import { pipeline } from "node:stream/promises";
import { readsPageText } from "@oculus/core";
import { readSystemSettings, type Database, type Queryable } from "@oculus/db";
import type { WantedFileText } from "@oculus/db/on-demand";
import { imageDimensions, type FileStore } from "@oculus/service";
import {
  findOcrEngine,
  MIN_TESSERACT_MAJOR,
  readPage,
  type OcrPage,
  type OcrResult,
  type OcrWords,
  type TesseractFound,
} from "./ocr.js";
import { tiffPagePatch, walkGif, walkTiff, type ByteReader } from "./ocr-pages.js";

type Env = Readonly<Record<string, string | undefined>>;

/** The page images read here (PDFs wait for T-117f). */
// GIFs and TIFFs only after every frame or page is walked and found within
// the limits (S-414, ocr-pages.ts): a GIF's header gives the screen's size,
// not its frames' (independent review: a "1x1" GIF decoded to 225 million
// pixels), and a TIFF's gives none.
export const OCR_TYPES: readonly string[] = Object.freeze([
  "image/jpeg",
  "image/png",
  "image/webp",
  "image/gif",
  "image/tiff",
  // A PDF's own text first, OCR only for its pages without (T-117f, D-442).
  "application/pdf",
]);
/** The most pages one pass reads (a pass is one cron run, or one minute's timer). */
export const OCR_PER_PASS = 4;
/** The largest page image read, in bytes. */
export const OCR_MAX_BYTES = 64 * 1024 * 1024;
/** The widest or tallest page image read, in pixels. */
export const OCR_MAX_SIDE = 20_000;
/** The most pixels one page image may have (a page at 600 dpi is about 35 million). */
export const OCR_MAX_PIXELS = 80_000_000;
/** How long a `failed` or `timeout` note waits before it is tried again. */
export const OCR_RETRY_MS = 3_600_000;
/** A long file's pages are saved once this many are read, or this long after the last were (S-1721). */
const SAVE_EVERY_PAGES = 25;
const SAVE_EVERY_MS = 15_000;
/** How much of the start of a file is read for its width and height. */
const HEADER_BYTES = 1024 * 1024;

export interface OcrPassResult {
  /** Files read and saved. */
  readonly read: number;
  /** Notes marked with why they weren't read, or dropped. */
  readonly marked: number;
  /** Whether the host could read text from scans (true when there was nothing to read). */
  readonly available: boolean;
}

export interface OcrPassOptions {
  readonly db: Database;
  readonly store: FileStore;
  readonly env: Env;
  /** At most this many files (default `OCR_PER_PASS`). */
  readonly perPass?: number;
  /** Stops between files when aborted (the job closing). */
  readonly signal?: AbortSignal;
  /** Tests only: how many pages are read before they are saved. */
  readonly saveEveryPages?: number;
  /** Tests only: where the temporary folders go. */
  readonly tempRoot?: string;
  /** The engine (default: the command, else the built-in one, T-117c). */
  readonly engine?: {
    readonly find: (env: Env) => Promise<TesseractFound | undefined>;
    readonly read: typeof readPage;
  };
}

/** A file's reading: `gone` when its note is, `stopped` when the pass is. */
type FileResult = OcrResult | { readonly ok: false; readonly code: "gone" | "stopped" };

/** How far an earlier try got, and what is told of each page after it, in order. */
interface Progress {
  /** Pages dealt with already. */
  readonly from: number;
  /** A page read (undefined: it has no text to keep); not "go": nothing more is read. */
  readonly got: (number: number, page?: OcrPage) => Promise<"go" | "gone" | "failed">;
}

/** The databases already looked through for S-1003 by this process. */
const askedAgain = new WeakSet<Database>();

/** Reads the text of a few files that want it (T-117b). */
export async function readWantedTexts(options: OcrPassOptions): Promise<OcrPassResult> {
  const { db, store, env } = options;
  const engine = options.engine ?? { find: findOcrEngine, read: readPage };
  const {
    anyTextsWronglyRead,
    ASKED_AGAIN,
    askWronglyReadTextsAgain,
    dropWantedFileText,
    fileHasText,
    holdWantedFileText,
    keepReadPages,
    markWantedFileText,
    NO_WORDS_FOUND,
    tellTextRead,
    readFileText,
    releaseWantedFileTexts,
    saveFileText,
    wantedFileTexts,
  } = await import("@oculus/db/on-demand");
  // Turned off in System settings (S-1002): every note waits, untouched.
  const settings = await readSystemSettings(db);
  if (settings.ok && !readsPageText(settings.value.settings)) {
    return { read: 0, marked: 0, available: true };
  }
  if (!askedAgain.has(db)) {
    if (await anyTextsWronglyRead(db)) {
      // Only the built-in engine was wrong, and only it is asked again.
      const engineNow = await engine.find(env).catch(() => undefined);
      if (engineNow?.engine === "wasm") await askWronglyReadTextsAgain(db);
    }
    askedAgain.add(db);
  }
  // One at a time (S-1721): a claim must not run out while a long file is read before it.
  const nextWanted = async () => (await wantedFileTexts(db, OCR_TYPES, 1, OCR_RETRY_MS))[0];
  let want = await nextWanted();
  // Nothing to read: the command isn't even asked (a pass runs every minute).
  if (want === undefined) return { read: 0, marked: 0, available: true };
  const found = await engine.find(env).catch(() => undefined);
  if (found === undefined || found.major < MIN_TESSERACT_MAJOR) {
    // The notes wait: for a command installed later, or the built-in engine's files.
    await releaseWantedFileTexts(db, [want]).catch(() => undefined);
    return { read: 0, marked: 0, available: false };
  }
  const installed = new Set(found.languages);
  const engineName = (found.engineName ?? `tesseract ${found.version}`).slice(0, 60);
  const which = found.engine ?? "command";
  let read = 0;
  let marked = 0;
  const perPass = options.perPass ?? OCR_PER_PASS;
  for (let count = 1; want !== undefined; count++) {
    try {
      const done = options.signal?.aborted === true ? "stopped" : await readOne(want);
      if (done === "stopped") {
        // Stopping: the note is left for the next pass, or another server.
        await releaseWantedFileTexts(db, [want]).catch(() => undefined);
        break;
      }
      if (done === "read") read++;
      else marked++;
    } catch {
      // One note's failure never holds up the rest: marked, tried again later.
      await markWantedFileText(db, want, "failed").catch(() => undefined);
      marked++;
    }
    want = count < perPass ? await nextWanted() : undefined;
  }
  return { read, marked, available: true };

  async function readOne(want: WantedFileText): Promise<"read" | "marked" | "stopped"> {
    const mark = async (problem: Parameters<typeof markWantedFileText>[2]) => {
      await markWantedFileText(db, want, problem, {
        sure: which === "wasm" && problem === "unreadable",
      });
      return "marked" as const;
    };
    if (
      want.requestedBy.startsWith("system:") &&
      want.requestedBy !== ASKED_AGAIN &&
      // What an earlier try kept of a long file is no reason to leave the rest (S-1721).
      want.pagesRead === 0 &&
      (await fileHasText(db, want.organizationId, want.fileId))
    ) {
      await dropWantedFileText(db, want);
      return "marked";
    }
    if (want.bytes > OCR_MAX_BYTES) {
      return mark("too_large");
    }
    const header = await store
      .readContent(want.organizationId, want.sha256, want.bytes, HEADER_BYTES)
      .catch(() => undefined);
    if (header === undefined) {
      // The copy can't be reached now: nothing said about the image.
      return mark("failed");
    }
    // A GIF's frames and a TIFF's pages are each checked on the copy (S-414).
    const walked =
      want.mediaType === "image/gif" ||
      want.mediaType === "image/tiff" ||
      want.mediaType === "application/pdf";
    const size = walked ? { width: 1, height: 1 } : imageDimensions(want.mediaType, header);
    if (size === undefined) {
      return mark("unreadable");
    }
    if (
      size.width < 1 ||
      size.height < 1 ||
      size.width > OCR_MAX_SIDE ||
      size.height > OCR_MAX_SIDE ||
      size.width * size.height > OCR_MAX_PIXELS
    ) {
      return mark("too_large");
    }
    const languages = want.languages.split("+").filter((l) => installed.has(l));
    if (languages.length === 0) {
      return mark("no_language");
    }
    let pending: OcrPage[] = [];
    let dealtWith = want.pagesRead;
    let savedTo = want.pagesRead;
    let savedAt = Date.now();
    /** Saves the pages read since the last time, and how far that is. */
    const savePending = async (): Promise<"go" | "gone" | "failed"> => {
      const done = await db.transaction(async (tx) => {
        if (!(await holdWantedFileText(tx, want))) return "gone" as const;
        // Refused: how far it got stays where it was.
        if (!(await savePages(tx, pending))) return "failed" as const;
        await keepReadPages(tx, want, dealtWith);
        return "go" as const;
      });
      if (done === "go") {
        pending = [];
        savedTo = dealtWith;
        savedAt = Date.now();
      }
      return done;
    };
    const progress: Progress = {
      from: want.pagesRead,
      got: async (number, page) => {
        if (page !== undefined) pending.push(page);
        dealtWith = number;
        const enough =
          pending.length >= (options.saveEveryPages ?? SAVE_EVERY_PAGES) ||
          Date.now() - savedAt >= SAVE_EVERY_MS;
        return enough ? savePending() : "go";
      },
    };
    const result = await withCopy(options, want, (path, file) =>
      readCopyPages(
        path,
        file,
        want.mediaType,
        want.bytes,
        (page) => engine.read(env, page, languages.join("+"), { engine: which }),
        options.signal,
        env,
        progress,
      ),
    );
    if (!result.ok) {
      if (result.code === "gone") return "read";
      // What was read before it stopped is kept, for the next try to go on from.
      if (dealtWith > savedTo && (await savePending()) === "gone") return "read";
      return result.code === "stopped" ? "stopped" : mark(result.code);
    }
    const last = [...pending, ...result.pages];
    const saved = await db.transaction(async (tx) => {
      // The note dropped while the page was read (the file's own text was
      // saved, T-118b2) or asked for again: this reading is not wanted.
      if (!(await holdWantedFileText(tx, want))) return true;
      if (!(await savePages(tx, last))) return false;
      await dropWantedFileText(tx, want);
      // Whoever asked for it hears it is there (T-202d).
      await tellTextRead(tx, want);
      return true;
    });
    return saved ? "read" : mark("failed");

    /** Saves pages as machine text; false when one was refused. */
    async function savePages(tx: Queryable, pages: readonly OcrPage[]): Promise<boolean> {
      for (const page of pages) {
        const before = await readFileText(
          tx,
          want.organizationId,
          want.recordId,
          want.fileId,
          page.page,
          { lock: true },
        );
        // A person's text is never replaced by a machine's (D-384).
        if (before?.source === "person") continue;
        const by =
          page.text === "" && which === "wasm" && page.engine === undefined
            ? `${engineName.slice(0, 60 - NO_WORDS_FOUND.length)}${NO_WORDS_FOUND}`
            : (page.engine ?? engineName);
        // No words again: saved again, so it says the engine looked properly (S-1003).
        const looked = page.text === "" && before?.engine !== by;
        if (before?.text === page.text && !looked) {
          // The same words: only their boxes kept, for a page read before them (T-157a).
          if (page.words !== undefined) await keepWords(tx, want, page.page, page.words);
          continue;
        }
        const done = await saveFileText(
          tx,
          {
            organizationId: want.organizationId,
            fileId: want.fileId,
            page: page.page,
            text: page.text,
            source: "machine",
            languages: languages.join("+"),
            engine: by,
            confidence: page.confidence,
            public: before?.public ?? false,
            savedBy: "system:ocr",
          },
          before?.version ?? 0,
        );
        // Refused (a conflict, the file gone, or the guard): the statement
        // failed, so nothing more is tried in this transaction.
        if (!done.ok) return false;
        if (page.words !== undefined) await keepWords(tx, want, page.page, page.words);
      }
      return true;
    }
  }
}

/**
 * Keeps a page's word boxes beside its text (T-157a): loaded only when a
 * reading has boxes. They hold for the text they were read with (the
 * table's check), so a person's later correction leaves them unused.
 */
async function keepWords(
  tx: Queryable,
  want: { readonly organizationId: WantedFileText["organizationId"]; readonly fileId: string },
  page: number,
  words: OcrWords,
): Promise<void> {
  const { saveFileTextWords } = await import("@oculus/db/on-demand");
  await saveFileTextWords(tx, {
    organizationId: want.organizationId,
    fileId: want.fileId,
    page,
    width: words.width,
    height: words.height,
    boxes: words.boxes,
  });
}

/** Copies the stored file to a private temporary file, hands it to `use`, and deletes it. */
async function withCopy(
  options: OcrPassOptions,
  want: { organizationId: string; sha256: string; bytes: number },
  use: (path: string, file: FileHandle) => Promise<FileResult>,
): Promise<FileResult> {
  const opener = await options.store
    .openContent(want.organizationId as never, want.sha256, want.bytes)
    .catch(() => undefined);
  if (opener === undefined) return { ok: false, code: "failed" };
  // mkdtemp makes the folder 0700: only Oculus's own user reads the page.
  const dir = await mkdtemp(join(options.tempRoot ?? tmpdir(), "oculus-ocr-"));
  try {
    const path = join(dir, "page");
    const handle = await open(path, "wx", 0o600);
    try {
      await pipeline(opener(), handle.createWriteStream());
    } finally {
      await handle.close().catch(() => undefined);
    }
    const file = await open(path, "r+");
    try {
      return await use(path, file);
    } finally {
      await file.close().catch(() => undefined);
    }
  } catch {
    return { ok: false, code: "failed" };
  } finally {
    await rm(dir, { recursive: true, force: true }).catch(() => undefined);
  }
}

/** Positional reads of an open file, for the walks (S-414). */
function readerOf(file: FileHandle): ByteReader {
  return async (offset, length) => {
    const buffer = Buffer.alloc(length);
    const { bytesRead } = await file.read(buffer, 0, length, offset);
    return buffer.subarray(0, bytesRead);
  };
}

/**
 * Reads the private copy at `path`: a TIFF page by page (each shown alone
 * in turn, S-414), anything else as one page; GIFs and TIFFs only after
 * every frame or page is found within the limits. A TIFF's and a PDF's pages
 * go to `progress` one by one; a single image's page is the answer.
 */
async function readCopyPages(
  path: string,
  file: FileHandle,
  mediaType: string,
  bytes: number,
  readOnePage: (path: string) => Promise<OcrResult>,
  signal: AbortSignal | undefined,
  env: Env,
  progress: Progress,
): Promise<FileResult> {
  const limits = { maxSide: OCR_MAX_SIDE, maxPixels: OCR_MAX_PIXELS };
  if (mediaType === "application/pdf") {
    return readPdf(path, readOnePage, signal, env, progress);
  }
  const firstPage = (result: OcrResult): OcrResult => {
    if (!result.ok) return result;
    // A single image is one page, whatever the engine says: with no words, if it says nothing.
    const one = result.pages.find((p) => p.page === 1);
    return { ok: true, pages: [one ?? Object.freeze({ page: 1, text: "", confidence: null })] };
  };
  if (mediaType === "image/gif") {
    const walk = await walkGif(readerOf(file), limits);
    if (!walk.ok) return walk;
    // A decoder reads a GIF's first frame: the page.
    return firstPage(await readOnePage(path));
  }
  if (mediaType !== "image/tiff") return firstPage(await readOnePage(path));
  const walk = await walkTiff(readerOf(file), bytes, limits);
  if (!walk.ok) return walk;
  for (let i = progress.from; i < walk.pages.length; i++) {
    if (signal?.aborted === true) return { ok: false, code: "stopped" };
    const patch = tiffPagePatch(walk, i);
    for (const p of patch.apply) await file.write(p.bytes, 0, p.bytes.length, p.offset);
    const result = await readOnePage(path);
    for (const p of patch.undo) await file.write(p.bytes, 0, p.bytes.length, p.offset);
    if (!result.ok) return result;
    const one = result.pages.find((p) => p.page === 1);
    const next = await progress.got(
      i + 1,
      Object.freeze({
        page: i + 1,
        text: one?.text ?? "",
        confidence: one?.confidence ?? null,
        ...(one?.words === undefined ? {} : { words: one.words }),
      }),
    );
    if (next !== "go") return { ok: false, code: next };
  }
  return { ok: true, pages: [] };
}

/** The most pages of a PDF read. */
export const OCR_MAX_PDF_PAGES = 1_000;
/** What a PDF's own text layer is recorded as having been read by. */
export const PDF_TEXT_ENGINE = "pdf text layer";

/**
 * A PDF (T-117f, D-442): each page's own text layer, read in a worker
 * thread; a page with none is read by OCR from its largest picture, written
 * next to the copy. A page with neither keeps no text. Too slow or failing
 * anywhere fails the file (tried again later, from that page); one picture
 * the engine can't read, or that is too large for it, leaves that page
 * without text (S-1723).
 */
async function readPdf(
  path: string,
  readOnePage: (path: string) => Promise<OcrResult>,
  signal: AbortSignal | undefined,
  env: Env,
  progress: Progress,
): Promise<FileResult> {
  const { readPdfPages } = await import("./pdf-pages.js");
  const read = await readPdfPages(env, path, dirname(path), {
    maxPages: OCR_MAX_PDF_PAGES,
    maxSide: OCR_MAX_SIDE,
    maxPixels: OCR_MAX_PIXELS,
  });
  if (!read.ok) return read;
  let any = progress.from > 0;
  let tooLarge = false;
  for (const page of read.pages) {
    if (page.page <= progress.from) continue;
    if (signal?.aborted === true) return { ok: false, code: "stopped" };
    let found: OcrPage | undefined;
    if (page.text !== "") {
      found = Object.freeze({
        page: page.page,
        text: page.text,
        confidence: null,
        engine: PDF_TEXT_ENGINE,
      });
    } else if (page.image !== undefined) {
      const result = await readOnePage(page.image);
      if (result.ok) {
        const one = result.pages.find((p) => p.page === 1);
        if (one !== undefined) {
          found = Object.freeze({ page: page.page, text: one.text, confidence: one.confidence });
        }
      } else if (result.code === "too_large") tooLarge = true;
      else if (result.code !== "unreadable") return result;
    }
    if (found !== undefined) any = true;
    const next = await progress.got(page.page, found);
    if (next !== "go") return { ok: false, code: next };
  }
  if (!any && tooLarge) return { ok: false, code: "too_large" };
  if (!any && read.pages.every((p) => p.image === undefined)) {
    // Nothing to read: no text layer, and no picture in a form the engines read.
    return { ok: false, code: "unreadable" };
  }
  return { ok: true, pages: [] };
}
