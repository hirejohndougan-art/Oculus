/**
 * Reading the text of page images with the `tesseract` command (T-117b,
 * D-384, D-401). Loaded only when used: by the background job's OCR pass
 * (ocr-pass.ts) and the host check's OCR line, never at start-up (one-request
 * mode's module budget, S-188).
 *
 * The command runs as a child process through `execFile` (no shell), with
 * a fixed small environment (`PATH`, `OMP_THREAD_LIMIT=1` so it takes one
 * thread, and `TESSDATA_PREFIX` when the host set it), a time limit after
 * which it is killed, and a cap on what it may print. Its words come back
 * as TSV (`tesseract <image> stdout -l <languages> tsv`): the page's text
 * is put back together line by line, paragraphs apart, and its mean word
 * confidence kept. Nothing it prints is logged: a page's text is staff data.
 *
 * `OCULUS_TESSERACT` names the command by its full path when it isn't on
 * the PATH; `OCULUS_OCR=off` turns reading by machine off.
 *
 * Where the host has no command (shared hosting), the built-in engine
 * (ocr-wasm.ts, T-117c, D-438) reads the page instead: `findOcrEngine` and
 * `readPage` choose. `OCULUS_OCR_ENGINE` (`auto`, the default; `command`;
 * `built-in`) chooses for the host.
 */
import { execFile } from "node:child_process";
import { accessSync, constants } from "node:fs";
import { isAbsolute } from "node:path";

type Env = Readonly<Record<string, string | undefined>>;

/** The oldest Tesseract read here: 4 (its LSTM engine, D-384). */
export const MIN_TESSERACT_MAJOR = 4;
/** How long one page may take before the command is killed. */
export const OCR_PAGE_TIMEOUT_MS = 120_000;
/** How long `--version` and `--list-langs` may take. */
const PROBE_TIMEOUT_MS = 10_000;
/** The most the command may print for one page (its TSV). */
const MAX_TSV_BYTES = 16 * 1024 * 1024;
/** The most characters one page's text keeps (the table's limit). */
export const MAX_OCR_PAGE_TEXT = 100_000;
/** The most pages one reading keeps (the table's limit). */
const MAX_OCR_PAGES = 10_000;

const LANGUAGE = /^[a-z]{3}(_[a-z]{3,4})?$/;

/** Why the command can't be used: off by setting, or the setting is wrong. */
export class OcrSettingError extends Error {
  constructor(message: string) {
    super(message);
    this.name = "OcrSettingError";
  }
}

/**
 * The command to run: `OCULUS_TESSERACT` (a full path), else `tesseract`
 * on the PATH; undefined when `OCULUS_OCR=off`. Throws `OcrSettingError`
 * for a setting it can't use.
 */
export function tesseractCommand(env: Env): string | undefined {
  const switched = env.OCULUS_OCR?.trim().toLowerCase();
  if (switched === "off") return undefined;
  if (switched !== undefined && switched !== "" && switched !== "on") {
    throw new OcrSettingError("OCULUS_OCR is on or off.");
  }
  const named = env.OCULUS_TESSERACT?.trim();
  if (named === undefined || named === "") return "tesseract";
  if (!isAbsolute(named) || /[\0\r\n]/.test(named)) {
    throw new OcrSettingError("OCULUS_TESSERACT is the command's full path.");
  }
  return named;
}

/** The only environment the command sees. */
function commandEnv(env: Env): Record<string, string> {
  const out: Record<string, string> = {
    PATH: env.PATH ?? "/usr/local/bin:/usr/bin:/bin",
    OMP_THREAD_LIMIT: "1",
    LC_ALL: "C",
  };
  const data = env.TESSDATA_PREFIX;
  if (data !== undefined && isAbsolute(data) && !/[\0\r\n]/.test(data)) {
    out.TESSDATA_PREFIX = data;
  }
  return out;
}

interface Ran {
  readonly stdout: string;
  readonly stderr: string;
}

function run(
  command: string,
  args: readonly string[],
  env: Env,
  timeoutMs: number,
  maxBuffer: number,
): Promise<Ran> {
  return new Promise((resolve, reject) => {
    execFile(
      command,
      [...args],
      {
        env: commandEnv(env),
        timeout: timeoutMs,
        killSignal: "SIGKILL",
        maxBuffer,
        encoding: "utf8",
        windowsHide: true,
        shell: false,
      },
      (error, stdout, stderr) => {
        if (error === null) resolve({ stdout, stderr });
        // What it said on the way out, to tell a memory cap from a bad image.
        else
          reject(Object.assign(error instanceof Error ? error : new Error("failed"), { stderr }));
      },
    );
  });
}

/** How far a page may take an engine's memory, by default (D-438, D-443). */
export const OCR_MEMORY_MB = 512;

/** `OCULUS_OCR_MEMORY_MB`: 128 to 4096, else `OCR_MEMORY_MB`. */
export function ocrMemoryMb(env: Env): number {
  const raw = env.OCULUS_OCR_MEMORY_MB?.trim();
  if (raw === undefined || raw === "") return OCR_MEMORY_MB;
  const n = Number(raw);
  if (!/^\d{1,5}$/.test(raw) || n < 128 || n > 4096) {
    throw new OcrSettingError("OCULUS_OCR_MEMORY_MB is a number of megabytes, 128 to 4096.");
  }
  return n;
}

/** Where util-linux's `prlimit` may be: by full path only, never looked up on the PATH. */
const PRLIMIT_PATHS = ["/usr/bin/prlimit", "/bin/prlimit"];
let prlimitFound: string | null | undefined;

/**
 * `prlimit`, when this host has it (Linux; S-415, D-443): the command is run
 * through it with its address space capped, since Node can't set a child's
 * limits itself. Undefined elsewhere: the pass's size limits are the cap.
 */
export function prlimitCommand(): string | undefined {
  if (prlimitFound === undefined) {
    prlimitFound = null;
    if (process.platform === "linux") {
      for (const path of PRLIMIT_PATHS) {
        try {
          accessSync(path, constants.X_OK);
          prlimitFound = path;
          break;
        } catch {
          // Not here.
        }
      }
    }
  }
  return prlimitFound ?? undefined;
}

/** What Tesseract and Leptonica print when memory runs out under the cap. */
const OUT_OF_MEMORY = /malloc fail|not made|bad_alloc|cannot allocate|out of memory/i;

/** What the host's Tesseract is: its version and the languages it has (never `osd`). */
export interface TesseractFound {
  readonly version: string;
  readonly major: number;
  readonly languages: readonly string[];
  /** The command (the default), or the built-in WebAssembly engine (T-117c). */
  readonly engine?: "command" | "wasm";
  /** What a page read by it records as its engine (default `tesseract <version>`). */
  readonly engineName?: string;
}

/** Which engine reads pages: `OCULUS_OCR_ENGINE`. */
export function ocrEngineSetting(env: Env): "auto" | "command" | "wasm" {
  const raw = env.OCULUS_OCR_ENGINE?.trim().toLowerCase();
  if (raw === undefined || raw === "" || raw === "auto") return "auto";
  if (raw === "command") return "command";
  if (raw === "built-in" || raw === "builtin" || raw === "wasm") return "wasm";
  throw new OcrSettingError("OCULUS_OCR_ENGINE is auto, command or built-in.");
}

/**
 * The engine that reads pages here (T-117c, D-438): the `tesseract`
 * command when the host has a usable one (4 or later), else the built-in
 * WebAssembly engine; undefined when `OCULUS_OCR=off`. `OCULUS_OCR_ENGINE`
 * can name one. Rejects when none can read (the command's reason first).
 */
export async function findOcrEngine(
  env: Env,
  options: { readonly findWasm?: (env: Env) => Promise<TesseractFound> } = {},
): Promise<TesseractFound | undefined> {
  if (tesseractCommand(env) === undefined) return undefined;
  const setting = ocrEngineSetting(env);
  const findWasm =
    options.findWasm ?? (async (e: Env) => (await import("./ocr-wasm.js")).findWasmTesseract(e));
  if (setting === "wasm") return findWasm(env);
  if (setting === "command") return findTesseract(env);
  let commandError: unknown;
  try {
    const found = await findTesseract(env);
    if (found !== undefined && found.major >= MIN_TESSERACT_MAJOR) return found;
  } catch (error) {
    // A setting that is wrong is said, not worked around.
    if (error instanceof OcrSettingError) throw error;
    commandError = error;
  }
  try {
    return await findWasm(env);
  } catch (error) {
    if (error instanceof OcrSettingError) throw error;
    throw commandError ?? error;
  }
}

/** Reads a page with the engine `findOcrEngine` found (the command when not said). */
export async function readPage(
  env: Env,
  path: string,
  languages: string,
  options: { readonly engine?: "command" | "wasm"; readonly timeoutMs?: number } = {},
): Promise<OcrResult> {
  const limit = options.timeoutMs === undefined ? {} : { timeoutMs: options.timeoutMs };
  if (options.engine === "wasm") {
    const { readPageImageWasm } = await import("./ocr-wasm.js");
    return readPageImageWasm(env, path, languages, limit);
  }
  return readPageImage(env, path, languages, limit);
}

/** Reads `--version` and `--list-langs`; rejects when the command isn't there or can't run. */
export async function findTesseract(env: Env): Promise<TesseractFound | undefined> {
  const command = tesseractCommand(env);
  if (command === undefined) return undefined;
  const version = await run(command, ["--version"], env, PROBE_TIMEOUT_MS, 64 * 1024);
  // Tesseract 4 printed its version on stderr, 5 on stdout.
  const match = /tesseract\s+v?(\d{1,3})\.(\d{1,3})(?:\.(\d{1,3}))?/i.exec(
    `${version.stdout}\n${version.stderr}`,
  );
  if (match === null) throw new OcrSettingError("The command didn't say it is Tesseract.");
  const major = Number(match[1]);
  const listed = await run(command, ["--list-langs"], env, PROBE_TIMEOUT_MS, 256 * 1024);
  const languages = [
    ...new Set(
      `${listed.stdout}\n${listed.stderr}`
        .split(/\r?\n/)
        .map((line) => line.trim())
        .filter((line) => LANGUAGE.test(line) && line !== "osd"),
    ),
  ].sort();
  return Object.freeze({
    version: [match[1], match[2], match[3]].filter((p) => p !== undefined).join("."),
    major,
    languages: Object.freeze(languages),
  });
}

/** One page as the command read it. */
export interface OcrPage {
  readonly page: number;
  readonly text: string;
  /** The mean confidence of its words (0 to 100); null when it found none. */
  readonly confidence: number | null;
  /** What read it, when not the pass's engine (a PDF's own text layer, T-117f). */
  readonly engine?: string;
  /**
   * Where its words are on the page image (T-157a): kept only for a page
   * image read whole (not a PDF's page, whose pictures aren't its page).
   */
  readonly words?: OcrWords;
}

/**
 * A page's words with their boxes (T-157a), as `file_text_words` keeps
 * them: the page image's size as the engine read it, and one line per word,
 * `<left> <top> <width> <height> <word>` in the image's pixels.
 */
export interface OcrWords {
  readonly width: number;
  readonly height: number;
  readonly boxes: string;
}

/** The most words one page keeps boxes for. */
export const MAX_PAGE_WORDS = 20_000;
/** The most characters one page's boxes take (the table's limit). */
export const MAX_PAGE_WORDS_CHARS = 1_000_000;
/** The largest side of a page image whose boxes are kept (the table's limit). */
const MAX_WORDS_SIDE = 100_000;

export type OcrResult =
  | { readonly ok: true; readonly pages: readonly OcrPage[] }
  | { readonly ok: false; readonly code: "timeout" | "failed" | "unreadable" | "too_large" };

/**
 * Reads the page image at `path` (a file of Oculus's own) in `languages`
 * ("eng+spa", each one the command has). Never throws for the image's sake:
 * too slow is `timeout`, a refusal of the image `unreadable`, anything
 * else `failed`.
 */
export async function readPageImage(
  env: Env,
  path: string,
  languages: string,
  options: { readonly timeoutMs?: number; readonly prlimit?: string | null } = {},
): Promise<OcrResult> {
  const command = tesseractCommand(env);
  if (command === undefined) return { ok: false, code: "failed" };
  if (!isAbsolute(path) || !languages.split("+").every((l) => LANGUAGE.test(l))) {
    return { ok: false, code: "failed" };
  }
  let memoryMb: number;
  try {
    memoryMb = ocrMemoryMb(env);
  } catch {
    return { ok: false, code: "failed" };
  }
  const args = [path, "stdout", "-l", languages, "tsv"];
  // The address space capped where the host has prlimit (S-415): measured,
  // Tesseract reads a 600 dpi letter page (34 million pixels) in under 256 MB.
  const limiter = options.prlimit === undefined ? prlimitCommand() : (options.prlimit ?? undefined);
  let ran: Ran;
  try {
    ran =
      limiter === undefined
        ? await run(command, args, env, options.timeoutMs ?? OCR_PAGE_TIMEOUT_MS, MAX_TSV_BYTES)
        : await run(
            limiter,
            [`--as=${String(memoryMb * 1024 * 1024)}`, "--", command, ...args],
            env,
            options.timeoutMs ?? OCR_PAGE_TIMEOUT_MS,
            MAX_TSV_BYTES,
          );
  } catch (error) {
    const e = error as {
      killed?: unknown;
      signal?: unknown;
      code?: unknown;
      stderr?: unknown;
    } | null;
    if (e?.killed === true || e?.signal === "SIGKILL" || e?.signal === "SIGTERM") {
      return { ok: false, code: "timeout" };
    }
    // Under the cap, running out of memory is the page's size, not its reading.
    if (
      limiter !== undefined &&
      (e?.signal === "SIGABRT" ||
        e?.signal === "SIGSEGV" ||
        (typeof e?.stderr === "string" && OUT_OF_MEMORY.test(e.stderr)))
    ) {
      return { ok: false, code: "too_large" };
    }
    // `prlimit` (as a shell would) says 126 or 127 when the command can't be
    // run at all: nothing said about the image (S-1727).
    if (limiter !== undefined && (e?.code === 126 || e?.code === 127)) {
      return { ok: false, code: "failed" };
    }
    // An exit with an error code: Tesseract says so for an image it can't read.
    if (typeof e?.code === "number") return { ok: false, code: "unreadable" };
    return { ok: false, code: "failed" };
  }
  return { ok: true, pages: withWords(pagesFromTsv(ran.stdout), ran.stdout) };
}

/** `pages` with each page's word boxes from the same TSV, where it has any (T-157a). */
export function withWords(pages: readonly OcrPage[], tsv: string): OcrPage[] {
  const words = pageWordsFromTsv(tsv);
  return pages.map((p) => {
    const found = words.get(p.page);
    return found === undefined ? p : Object.freeze({ ...p, words: found });
  });
}

/**
 * The word boxes of Tesseract's TSV, page by page (T-157a): a page's size
 * from its level-1 row, each word's box from its level-5 row, in reading
 * order. A box must be inside the page and the word plain text (control
 * characters and spaces taken out); others are left out. A page with no
 * size, or no box, has none.
 */
export function pageWordsFromTsv(tsv: string): Map<number, OcrWords> {
  interface Building {
    width: number;
    height: number;
    lines: string[];
    chars: number;
  }
  const pages = new Map<number, Building>();
  const whole = (text: string | undefined): number => {
    const n = Number(text);
    return Number.isSafeInteger(n) ? n : -1;
  };
  for (const line of tsv.split("\n")) {
    const cells = line.replace(/\r$/, "").split("\t");
    if (cells.length < 12 || cells[0] === "level") continue;
    const page = whole(cells[1]);
    if (page < 1 || page > MAX_OCR_PAGES) continue;
    const [left, top, width, height] = [6, 7, 8, 9].map((i) => whole(cells[i]));
    if (left === undefined || top === undefined || width === undefined || height === undefined) {
      continue;
    }
    if (cells[0] === "1") {
      if (pages.has(page) || pages.size >= MAX_OCR_PAGES) continue;
      if (width < 1 || height < 1 || width > MAX_WORDS_SIDE || height > MAX_WORDS_SIDE) continue;
      pages.set(page, { width, height, lines: [], chars: 0 });
      continue;
    }
    if (cells[0] !== "5") continue;
    const b = pages.get(page);
    if (b === undefined || b.lines.length >= MAX_PAGE_WORDS) continue;
    const word = plainText(cells.slice(11).join(" "))
      .replace(/\s+/g, "")
      .slice(0, 200)
      .replace(/[\ud800-\udbff]$/, "");
    if (word === "") continue;
    if (left < 0 || top < 0 || width < 1 || height < 1) continue;
    if (left + width > b.width || top + height > b.height) continue;
    const entry = `${String(left)} ${String(top)} ${String(width)} ${String(height)} ${word}`;
    if (b.chars + entry.length + 1 > MAX_PAGE_WORDS_CHARS) continue;
    b.lines.push(entry);
    b.chars += entry.length + 1;
  }
  const out = new Map<number, OcrWords>();
  for (const [page, b] of pages) {
    if (b.lines.length === 0) continue;
    out.set(page, Object.freeze({ width: b.width, height: b.height, boxes: b.lines.join("\n") }));
  }
  return out;
}

/**
 * The pages of Tesseract's TSV, put back together: words of a line joined
 * by a space, lines by a line feed, paragraphs and blocks by an empty line;
 * as plain text a page may hold (composed, no control characters but tab
 * and line feed, at most `MAX_OCR_PAGE_TEXT` characters). A page with no
 * words has empty text and no confidence.
 */
export function pagesFromTsv(tsv: string): OcrPage[] {
  interface Building {
    lines: string[];
    words: string[];
    key: string;
    paragraph: string;
    confidence: number;
    counted: number;
  }
  const pages = new Map<number, Building>();
  const endLine = (b: Building): void => {
    if (b.words.length > 0) b.lines.push(b.words.join(" "));
    b.words = [];
  };
  for (const line of tsv.split("\n")) {
    const cells = line.replace(/\r$/, "").split("\t");
    if (cells.length < 12 || cells[0] === "level") continue;
    const [level, pageText, block, par, lineNum] = cells;
    const page = Number(pageText);
    if (!Number.isSafeInteger(page) || page < 1 || page > MAX_OCR_PAGES) continue;
    let b = pages.get(page);
    if (b === undefined) {
      if (pages.size >= MAX_OCR_PAGES) continue;
      b = { lines: [], words: [], key: "", paragraph: "", confidence: 0, counted: 0 };
      pages.set(page, b);
    }
    if (level !== "5") continue;
    const word = cells.slice(11).join(" ").trim();
    if (word === "") continue;
    const paragraph = `${block ?? ""}.${par ?? ""}`;
    const key = `${paragraph}.${lineNum ?? ""}`;
    if (key !== b.key) {
      endLine(b);
      if (b.paragraph !== "" && paragraph !== b.paragraph && b.lines.length > 0) b.lines.push("");
      b.key = key;
      b.paragraph = paragraph;
    }
    b.words.push(word);
    const conf = Number(cells[10]);
    if (Number.isFinite(conf) && conf >= 0) {
      b.confidence += Math.min(conf, 100);
      b.counted += 1;
    }
  }
  return [...pages.entries()]
    .sort(([a], [b]) => a - b)
    .map(([page, b]) => {
      endLine(b);
      return Object.freeze({
        page,
        text: plainText(b.lines.join("\n")),
        confidence: b.counted === 0 ? null : Math.round(b.confidence / b.counted),
      });
    });
}

/** Text as a page keeps it (as the service's cleanPageText, and the table's check). */
function plainText(text: string): string {
  return (
    text
      .normalize("NFC")
      // Control characters are what this takes out (the table refuses them too).
      // eslint-disable-next-line no-control-regex
      .replace(/[\u0000-\u0008\u000b-\u001f\u007f]/g, "")
      .slice(0, MAX_OCR_PAGE_TEXT)
      // A cut never leaves half a surrogate pair.
      .replace(/[\ud800-\udbff]$/, "")
  );
}
