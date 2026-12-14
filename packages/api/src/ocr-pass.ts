/**
 * The background job's OCR pass (T-117b, D-384, D-401): reads, a few at a
 * time, the page images that want their text (0435's file_text_wanted:
 * noted when a page image or PDF is added to a record, or by "Read the
 * text"), with the host's `tesseract` command (ocr.ts), and saves what it
 * reads as machine text (`file_texts`, `system:ocr`). Never in a web
 * request: the cron run in one-request mode, a timer on a server that stays
 * up. Loaded only then (one-request start-up's module budget).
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
 * One page at a time, one thread (`OMP_THREAD_LIMIT=1`); the page is copied
 * to a private temporary folder (0700, the file 0600) for the command and
 * deleted after. Only JPEG, PNG and WebP page images are read here: GIFs
 * and multi-page TIFFs (S-414) and PDFs (T-117f) wait for their own builds.
 * A host with no command reads with the built-in WebAssembly engine
 * (T-117c, D-438: ocr-wasm.ts, a worker thread with time and memory caps). Files a
 * virus scan hasn't found clean (pending, failed, infected, released) are
 * never handed to the decoders (`wantedFileTexts`).
 */
import { mkdtemp, open, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { pipeline } from "node:stream/promises";
import type { Database } from "@oculus/db";
import { imageDimensions, type FileStore } from "@oculus/service";
import {
  findOcrEngine,
  MIN_TESSERACT_MAJOR,
  readPage,
  type OcrResult,
  type TesseractFound,
} from "./ocr.js";

type Env = Readonly<Record<string, string | undefined>>;

/** The page images read here (the rest wait for their own builds). */
// Not GIF yet: its header's screen size says nothing of its frames', which
// the decoder reads in full (independent review: a "1x1" GIF decoded to
// 225 million pixels). It waits with TIFF for S-414's whole-file check.
export const OCR_TYPES: readonly string[] = Object.freeze([
  "image/jpeg",
  "image/png",
  "image/webp",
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
  /** Tests only: where the temporary folders go. */
  readonly tempRoot?: string;
  /** The engine (default: the command, else the built-in one, T-117c). */
  readonly engine?: {
    readonly find: (env: Env) => Promise<TesseractFound | undefined>;
    readonly read: typeof readPage;
  };
}

/** Reads the text of a few files that want it (T-117b). */
export async function readWantedTexts(options: OcrPassOptions): Promise<OcrPassResult> {
  const { db, store, env } = options;
  const engine = options.engine ?? { find: findOcrEngine, read: readPage };
  const {
    dropWantedFileText,
    fileHasText,
    markWantedFileText,
    readFileText,
    saveFileText,
    wantedFileTexts,
  } = await import("@oculus/db/on-demand");
  const wanted = await wantedFileTexts(
    db,
    OCR_TYPES,
    options.perPass ?? OCR_PER_PASS,
    OCR_RETRY_MS,
  );
  // Nothing to read: the command isn't even asked (a pass runs every minute).
  if (wanted.length === 0) return { read: 0, marked: 0, available: true };
  const found = await engine.find(env).catch(() => undefined);
  if (found === undefined || found.major < MIN_TESSERACT_MAJOR) {
    // The notes wait: for a command installed later, or the built-in engine's files.
    return { read: 0, marked: 0, available: false };
  }
  const installed = new Set(found.languages);
  const engineName = (found.engineName ?? `tesseract ${found.version}`).slice(0, 60);
  const which = found.engine ?? "command";
  let read = 0;
  let marked = 0;
  for (const want of wanted) {
    if (options.signal?.aborted === true) break;
    try {
      const done = await readOne(want);
      if (done === "read") read++;
      else marked++;
    } catch {
      // One note's failure never holds up the rest: marked, tried again later.
      await markWantedFileText(db, want, "failed").catch(() => undefined);
      marked++;
    }
  }
  return { read, marked, available: true };

  async function readOne(want: (typeof wanted)[number]): Promise<"read" | "marked"> {
    const mark = async (problem: Parameters<typeof markWantedFileText>[2]) => {
      await markWantedFileText(db, want, problem);
      return "marked" as const;
    };
    if (
      want.requestedBy.startsWith("system:") &&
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
    const size = imageDimensions(want.mediaType, header);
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
    const result = await readCopy(options, want, languages.join("+"), (env, path, langs) =>
      engine.read(env, path, langs, { engine: which }),
    );
    if (!result.ok) {
      return mark(result.code);
    }
    // A single image is one page, whatever the engine says.
    const pages = result.pages.filter((p) => p.page === 1).slice(0, 1);
    const saved = await db.transaction(async (tx) => {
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
        if (before?.text === page.text) continue;
        const done = await saveFileText(
          tx,
          {
            organizationId: want.organizationId,
            fileId: want.fileId,
            page: page.page,
            text: page.text,
            source: "machine",
            languages: languages.join("+"),
            engine: engineName,
            confidence: page.confidence,
            public: before?.public ?? false,
            savedBy: "system:ocr",
          },
          before?.version ?? 0,
        );
        // Refused (a conflict, the file gone, or the guard): the statement
        // failed, so nothing more is tried in this transaction.
        if (!done.ok) return false;
      }
      await dropWantedFileText(tx, want);
      return true;
    });
    return saved ? "read" : mark("failed");
  }
}

/** Copies the stored page to a private temporary file, reads it, and deletes it. */
async function readCopy(
  options: OcrPassOptions,
  want: { organizationId: string; sha256: string; bytes: number },
  languages: string,
  read: (env: Env, path: string, languages: string) => Promise<OcrResult>,
): Promise<OcrResult> {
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
    return await read(options.env, path, languages);
  } catch {
    return { ok: false, code: "failed" };
  } finally {
    await rm(dir, { recursive: true, force: true }).catch(() => undefined);
  }
}
