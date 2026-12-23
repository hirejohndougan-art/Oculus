/**
 * The background job's technical metadata pass (S-591, D-771): reads, for
 * every stored content whose format is known, the technical metadata core's
 * technical-metadata.ts describes (an image's size and colour with its EXIF,
 * IPTC and XMP; a PDF's pages; a recording's length and codecs), a content
 * at a time for at most `TECHNICAL_PASS_MS`, new files first and files
 * stored before this existed after them. Never in a web request; it runs
 * right after the format pass. Loaded only then (S-188).
 *
 * **Which readers.** Oculus's own always. Then the operator's programs, each
 * only when its full path is set: exiftool (`OCULUS_EXIFTOOL`) for images
 * and PDFs, ffprobe (`OCULUS_FFPROBE`) for recordings, Ghostscript
 * (`OCULUS_GHOSTSCRIPT`) for a PDF's page count. They run by D-113's rules:
 * separate programs, never bundled; no shell; a fixed argument list and a
 * tiny environment; killed after `TOOL_TIMEOUT_MS` or when the job closes;
 * a cap on what they may print. Each reads the stored copy from a read-only
 * descriptor, so nothing is copied and no path or name of the file is given.
 * ffprobe is kept to plain container formats and to that one file, so a
 * playlist can't send it anywhere. A tool that fails leaves the built-in
 * answer, and the file says so.
 */
import { spawn } from "node:child_process";
import { close as closeFd, read as readFd } from "node:fs";
import { isAbsolute } from "node:path";
import { promisify } from "node:util";
import { Worker } from "node:worker_threads";
import {
  BUILT_IN_READER,
  fromExiftool,
  fromFfprobe,
  laidOver,
  readTechnical,
  tagText,
  technicalKind,
  withUnread,
  type TechnicalMetadata,
  type ToolAnswer,
} from "@oculus/core/technical-metadata";
import type { Database } from "@oculus/db";
import type { ContentToDescribe } from "@oculus/db/on-demand";
import type { FileStore } from "@oculus/service";
import type { PdfFacts } from "./pdf-facts-worker.js";

type Env = Readonly<Record<string, string | undefined>>;

/** How long one pass may spend (the cron run's 50 seconds are shared). */
export const TECHNICAL_PASS_MS = 8_000;
/** How long a tool may take for one file. */
export const TOOL_TIMEOUT_MS = 5_000;
/** No file is started with less than this left of the pass. */
const MIN_LEFT_MS = 1_000;
/** The most a tool may print for one file. */
const TOOL_MAX_OUTPUT = 2 * 1024 * 1024;
/** After this many failures in one pass, a tool rests until the next. */
const TOOL_FAILURES_PER_PASS = 3;
/** Files asked for at a time. */
const BATCH = 50;
/** The largest PDF whose pages Oculus counts itself (it is read whole). */
export const PDF_MAX_BYTES = 64 * 1024 * 1024;
const PDF_HEAP_MB = 256;

/** ffprobe reads these containers and nothing else (no playlists, no lists of files). */
const FFPROBE_FORMATS =
  "mov,mp4,m4a,3gp,3g2,mj2,matroska,webm,wav,w64,mp3,flac,ogg,avi,aiff,mpeg,mpegts,mpegvideo,asf,aac,ac3,dv,mxf,flv";

export type ToolName = "exiftool" | "ffprobe" | "ghostscript";

const SETTINGS: Readonly<Record<ToolName, string>> = {
  exiftool: "OCULUS_EXIFTOOL",
  ffprobe: "OCULUS_FFPROBE",
  ghostscript: "OCULUS_GHOSTSCRIPT",
};

/** The operator's programs, by full path. A setting that isn't a full path is left out. */
export function technicalTools(env: Env): ReadonlyMap<ToolName, string> {
  const out = new Map<ToolName, string>();
  for (const [name, setting] of Object.entries(SETTINGS) as [ToolName, string][]) {
    const path = env[setting]?.trim();
    if (path === undefined || path === "" || path.toLowerCase() === "off") continue;
    if (isAbsolute(path) && !/[\0\r\n]/.test(path)) out.set(name, path);
  }
  return out;
}

/** Where a program reads its standard input as a file it can seek in. */
const STDIN = process.platform === "win32" ? "pipe:0" : "/dev/stdin";

const ARGUMENTS: Readonly<Record<ToolName, readonly string[]>> = {
  // An empty -config first: no settings file of the server's user is read.
  exiftool: ["-config", "", "-json", "-G1", "-n", "-api", "LargeFileSupport=1", "-"],
  ffprobe: [
    "-v",
    "error",
    "-protocol_whitelist",
    process.platform === "win32" ? "pipe" : "file",
    "-format_whitelist",
    FFPROBE_FORMATS,
    "-print_format",
    "json",
    "-show_format",
    "-show_streams",
    "-show_program_version",
    "-i",
    STDIN,
  ],
  ghostscript: [
    "-q",
    "-dNODISPLAY",
    "-dSAFER",
    "-dBATCH",
    "--permit-file-read=/dev/stdin",
    "-c",
    "(/dev/stdin) (r) file runpdfbegin (pages ) print pdfpagecount == quit",
  ],
};

/** Runs a tool on an open file (its standard input); its output, or a rejection. */
export function runTool(
  command: string,
  args: readonly string[],
  fd: number,
  env: Env,
  limits: { readonly timeoutMs: number; readonly signal?: AbortSignal },
): Promise<string> {
  return new Promise((resolve, reject) => {
    const child = spawn(command, [...args], {
      stdio: [fd, "pipe", "ignore"],
      env: { PATH: env.PATH ?? "/usr/local/bin:/usr/bin:/bin", LC_ALL: "C" },
      shell: false,
      windowsHide: true,
      timeout: limits.timeoutMs,
      killSignal: "SIGKILL",
      ...(limits.signal === undefined ? {} : { signal: limits.signal }),
    });
    const parts: Buffer[] = [];
    let size = 0;
    child.stdout?.on("data", (part: Buffer) => {
      size += part.length;
      if (size > TOOL_MAX_OUTPUT) child.kill("SIGKILL");
      else parts.push(part);
    });
    child.once("error", (error) => {
      reject(error);
    });
    child.once("close", (code) => {
      if (code === 0 && size <= TOOL_MAX_OUTPUT) resolve(Buffer.concat(parts).toString("utf8"));
      else reject(new Error("The tool failed."));
    });
  });
}

/** What a tool's output says of the file, or undefined when it isn't an answer. */
export function toolAnswer(tool: ToolName, output: string): ToolAnswer | undefined {
  if (tool === "ghostscript") {
    const pages = Number(/(?:^|\n)pages ([0-9]{1,8})\s*$/.exec(output)?.[1]);
    return pages >= 1 ? { reader: "ghostscript", found: { document: { pages } } } : undefined;
  }
  let json: unknown;
  try {
    json = JSON.parse(output);
  } catch {
    return undefined;
  }
  return tool === "exiftool" ? fromExiftool(json) : fromFfprobe(json);
}

/** Counts a PDF's pages in a worker of its own; undefined when it can't. */
async function pdfFacts(bytes: Uint8Array, signal?: AbortSignal): Promise<PdfFacts> {
  return new Promise((resolve) => {
    const fromSource = import.meta.url.endsWith(".ts");
    const worker = new Worker(
      new URL(`./pdf-facts-worker${fromSource ? ".ts" : ".js"}`, import.meta.url),
      {
        workerData: bytes,
        execArgv: fromSource ? ["--experimental-strip-types"] : [],
        resourceLimits: { maxOldGenerationSizeMb: PDF_HEAP_MB },
        env: {},
        stdout: true,
        stderr: true,
      },
    );
    worker.stdout.resume();
    worker.stderr.resume();
    const finish = (facts: PdfFacts) => {
      clearTimeout(timer);
      signal?.removeEventListener("abort", stop);
      void worker.terminate();
      resolve(facts);
    };
    const stop = () => {
      finish({ ok: false });
    };
    const timer = setTimeout(stop, TOOL_TIMEOUT_MS);
    signal?.addEventListener("abort", stop, { once: true });
    worker.once("message", finish);
    worker.once("error", stop);
    worker.once("exit", stop);
  });
}

export interface TechnicalPassOptions {
  readonly db: Database;
  readonly store: FileStore;
  readonly env: Env;
  /** Stops between files, and any tool running, when aborted (the job closing). */
  readonly signal?: AbortSignal;
  /** How long the pass may spend (default `TECHNICAL_PASS_MS`). */
  readonly budgetMs?: number;
  /** Tests only: the clock, in milliseconds. */
  readonly now?: () => number;
  /** Tests only: a tool's run. */
  readonly run?: typeof runTool;
}

export interface TechnicalPassResult {
  /** Contents read and saved. */
  readonly read: number;
  /** Contents whose copy couldn't be read (left for later). */
  readonly unreadable: number;
  /** Results dropped: no record file holds their content any more. */
  readonly dropped: number;
}

const closeFile = promisify(closeFd);

/** Reads the technical metadata of the contents waiting, until the budget is spent (S-591). */
export async function describeWaitingContents(
  options: TechnicalPassOptions,
): Promise<TechnicalPassResult> {
  const { db, env, signal } = options;
  const now = options.now ?? Date.now;
  const deadline = now() + (options.budgetMs ?? TECHNICAL_PASS_MS);
  const {
    contentsToDescribe,
    dropGoneTechnicalMetadata,
    noteUndescribedContent,
    saveTechnicalMetadata,
  } = await import("@oculus/db/on-demand");
  const tools = technicalTools(env);
  const tried = [BUILT_IN_READER, ...tools.keys()];
  const failures = new Map<ToolName, number>();
  const stopped = (): boolean => signal?.aborted === true;
  let read = 0;
  let unreadable = 0;
  const dropped = await dropGoneTechnicalMetadata(db, 1_000);
  outer: for (;;) {
    if (stopped() || deadline - now() < MIN_LEFT_MS) break;
    const batch = await contentsToDescribe(db, BATCH, tried);
    if (batch.length === 0) break;
    for (const content of batch) {
      if (stopped() || deadline - now() < MIN_LEFT_MS) break outer;
      const found = await describe(options, content, tools, failures);
      // Closed in the middle of a file: it is read whole next time.
      if (stopped()) break outer;
      if (found === undefined) {
        await noteUndescribedContent(db, content.organizationId, content.sha256);
        unreadable++;
        continue;
      }
      try {
        await saveTechnicalMetadata(db, content, {
          ...found,
          // A tool resting after failures hasn't had its turn at this file.
          tried: tried.filter((t) => !found.rested.includes(t)),
        });
        read++;
      } catch {
        // One file whose result can't be kept never holds up the rest: it
        // waits (and if the database itself is gone, this throws too).
        await noteUndescribedContent(db, content.organizationId, content.sha256);
        unreadable++;
      }
    }
    // Files a resting tool still owes a turn come back in the next pass.
    if ([...failures.values()].some((n) => n >= TOOL_FAILURES_PER_PASS)) break;
  }
  return { read, unreadable, dropped };
}

async function describe(
  options: TechnicalPassOptions,
  content: ContentToDescribe,
  tools: ReadonlyMap<ToolName, string>,
  failures: Map<ToolName, number>,
): Promise<
  | {
      readonly metadata: TechnicalMetadata;
      readonly readers: readonly string[];
      readonly rested: readonly string[];
    }
  | undefined
> {
  const { store, env, signal } = options;
  const run = options.run ?? runTool;
  const open = () =>
    store
      .openContentDescriptor(content.organizationId, content.sha256, content.bytes)
      .catch(() => undefined);
  const kind = technicalKind(content.mediaType);
  if (kind === undefined) {
    return { metadata: { unread: [] }, readers: [BUILT_IN_READER], rested: [] };
  }
  const fd = await open();
  if (fd === undefined) return undefined;
  let metadata: TechnicalMetadata;
  try {
    metadata = await readTechnical(
      (at, length) =>
        new Promise((resolve, reject) => {
          const buffer = Buffer.alloc(length);
          readFd(fd, buffer, 0, length, at, (error, n) => {
            if (error === null) resolve(buffer.subarray(0, n));
            else reject(error);
          });
        }),
      content.bytes,
      content.mediaType,
    );
  } finally {
    await closeFile(fd).catch(() => undefined);
  }
  const readers = [BUILT_IN_READER];
  const rested: string[] = [];
  const ask = async (tool: ToolName): Promise<void> => {
    const command = tools.get(tool);
    if (command === undefined || signal?.aborted === true) return;
    if ((failures.get(tool) ?? 0) >= TOOL_FAILURES_PER_PASS) {
      rested.push(tool);
      return;
    }
    // A descriptor of its own: a program may leave a shared one at the end.
    const input = await open();
    if (input === undefined) return;
    let answer: ToolAnswer | undefined;
    try {
      const output = await run(command, ARGUMENTS[tool], input, env, {
        timeoutMs: TOOL_TIMEOUT_MS,
        ...(signal === undefined ? {} : { signal }),
      });
      answer = toolAnswer(tool, output);
    } catch {
      failures.set(tool, (failures.get(tool) ?? 0) + 1);
    } finally {
      await closeFile(input).catch(() => undefined);
    }
    if (answer === undefined) {
      metadata = withUnread(metadata, { part: kind, why: "tool_failed" });
      return;
    }
    failures.delete(tool);
    readers.push(answer.reader);
    metadata = laidOver(metadata, answer.found);
  };
  if (kind === "recording") await ask("ffprobe");
  // DjVu has been a way into old exiftools; Oculus reads its size itself.
  else if (content.mediaType !== "image/vnd.djvu") await ask("exiftool");
  if (kind === "document") {
    if (metadata.document?.pages === undefined) await ask("ghostscript");
    if (metadata.document?.pages === undefined) {
      metadata = await countPages(options, content, metadata);
    }
  }
  return { metadata, readers, rested };
}

/** A PDF's pages by Oculus's own reader, or why not. */
async function countPages(
  options: TechnicalPassOptions,
  content: ContentToDescribe,
  metadata: TechnicalMetadata,
): Promise<TechnicalMetadata> {
  if (content.bytes > PDF_MAX_BYTES) {
    return withUnread(metadata, { part: "document", why: "too_large" });
  }
  const bytes = await options.store
    .readContent(content.organizationId, content.sha256, content.bytes, content.bytes)
    .catch(() => undefined);
  const facts =
    bytes === undefined ? ({ ok: false } as const) : await pdfFacts(bytes, options.signal);
  if (!facts.ok) return withUnread(metadata, { part: "document", why: "damaged" });
  const text = (value: string | undefined) => (value === undefined ? undefined : tagText(value));
  const [title, author, producer, creator] = [
    text(facts.title),
    text(facts.author),
    text(facts.producer),
    text(facts.creator),
  ];
  return laidOver(metadata, {
    document: {
      pages: facts.pages,
      ...(title === undefined ? {} : { title }),
      ...(author === undefined ? {} : { author }),
      ...(producer === undefined ? {} : { producer }),
      ...(creator === undefined ? {} : { creator }),
      ...(facts.encrypted ? { encrypted: true } : {}),
    },
  });
}
