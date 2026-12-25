/**
 * The built-in OCR engine (T-117c, D-438): Tesseract compiled to
 * WebAssembly (tesseract.js-core, Apache-2.0), for hosts with no
 * `tesseract` command (shared hosting). Loaded only when used, by ocr.ts.
 *
 * One page at a time, each read apart (ocr-wasm-worker.ts, run by
 * file-job.ts) by a reader that ends after the page, so the engine's memory goes back each time. The
 * models are the release's own (`vendor/tessdata`: English and Spanish,
 * tessdata_fast), read from disk, never fetched. Caps:
 * - time: the reader is stopped after the page's time limit (`timeout`);
 * - memory: the reader's JavaScript heap is capped, and the engine's
 *   memory, which no Node setting caps, is watched: while the page is read
 *   its resident memory is looked at four times a second, and a
 *   page that takes it more than `OCULUS_OCR_MEMORY_MB` (512 by default)
 *   above where it began is stopped (`too_large`).
 */
import { readdir, readFile } from "node:fs/promises";
import { createRequire } from "node:module";
import { fileURLToPath, pathToFileURL } from "node:url";
import { runFileJob } from "./file-job.js";
import type { WasmOcrAnswer, WasmOcrJob } from "./ocr-wasm-worker.js";
import {
  OCR_MEMORY_MB,
  ocrMemoryMb,
  OCR_PAGE_TIMEOUT_MS,
  pagesFromTsv,
  withWords,
  type OcrResult,
  type TesseractFound,
} from "./ocr.js";

type Env = Readonly<Record<string, string | undefined>>;

/** The release's models (packages/api/vendor/tessdata), from dist or src. */
export const WASM_MODEL_DIR = fileURLToPath(new URL("../vendor/tessdata/", import.meta.url));
/** The one build of the engine used: Node always has WebAssembly SIMD. */
const ENGINE_FILE = "tesseract.js-core/tesseract-core-simd-lstm.js";
/** How far above its start a page may take the process's memory, by default. */
export const WASM_MEMORY_MB = OCR_MEMORY_MB;
/** The reader's JavaScript heap (the engine's own memory is apart). */
const WORKER_HEAP_MB = 64;

const LANGUAGE = /^[a-z]{3}(_[a-z]{3,4})?$/;
const MODEL = /^([a-z]{3}(?:_[a-z]{3,4})?)\.traineddata$/;

/** `OCULUS_OCR_MEMORY_MB`: 128 to 4096, else `WASM_MEMORY_MB` (shared with the command's cap, S-415). */
export const wasmMemoryMb = ocrMemoryMb;

/** The engine's file, by its full path; undefined when it isn't installed. */
function engineFile(): string | undefined {
  try {
    return createRequire(import.meta.url).resolve(ENGINE_FILE);
  } catch {
    return undefined;
  }
}

/** The engine's own version (its package's). */
async function engineVersion(file: string): Promise<string> {
  const pkg = JSON.parse(
    await readFile(new URL("./package.json", pathToFileURL(file)), "utf8"),
  ) as {
    version?: unknown;
  };
  return typeof pkg.version === "string" && /^\d{1,3}\.\d{1,3}\.\d{1,3}$/.test(pkg.version)
    ? pkg.version
    : "0.0.0";
}

/**
 * The built-in engine and the languages it has models for; rejects when
 * the engine or its models aren't there (a copy installed without them).
 */
export async function findWasmTesseract(
  env: Env,
  options: { readonly modelDir?: string } = {},
): Promise<TesseractFound> {
  wasmMemoryMb(env);
  const file = engineFile();
  if (file === undefined) throw new Error("ENOENT: the built-in engine isn't installed");
  const names = await readdir(options.modelDir ?? WASM_MODEL_DIR);
  const languages = names
    .map((name) => MODEL.exec(name)?.[1])
    .filter((l): l is string => l !== undefined && l !== "osd")
    .sort();
  if (languages.length === 0) throw new Error("ENOENT: the built-in engine has no models");
  const version = await engineVersion(file);
  return Object.freeze({
    // tesseract.js-core 7 is Tesseract 5.
    version: `5 (built in, tesseract.js-core ${version})`,
    major: 5,
    languages: Object.freeze(languages),
    engine: "wasm" as const,
    engineName: `tesseract.js-core ${version}`,
  });
}

/** Tests only: what the worker is started with. */
export interface WasmReadOptions {
  readonly timeoutMs?: number;
  readonly modelDir?: string;
  /** Tests only: the resident memory, as `process.memoryUsage.rss`. */
  readonly rss?: () => number;
  /** Tests only: how often the memory is looked at. */
  readonly watchEveryMs?: number;
}

/**
 * Reads the page image at `path` (a private copy) in `languages` ("eng+spa",
 * each with a model), apart from the job. Never throws for the image's sake.
 */
export async function readPageImageWasm(
  env: Env,
  path: string,
  languages: string,
  options: WasmReadOptions = {},
): Promise<OcrResult> {
  const file = engineFile();
  const wanted = languages.split("+");
  let memoryMb: number;
  try {
    memoryMb = wasmMemoryMb(env);
  } catch {
    return { ok: false, code: "failed" };
  }
  if (file === undefined || !wanted.every((l) => LANGUAGE.test(l) && l !== "osd")) {
    return { ok: false, code: "failed" };
  }
  const job: WasmOcrJob = {
    engineFile: file,
    modelDir: options.modelDir ?? WASM_MODEL_DIR,
    languages: wanted,
    imagePath: path,
  };
  const done = await runFileJob<WasmOcrAnswer>("ocr-wasm-worker", job, {
    heapMb: WORKER_HEAP_MB,
    timeoutMs: options.timeoutMs ?? OCR_PAGE_TIMEOUT_MS,
    memoryMb,
    ...(options.rss === undefined ? {} : { rss: options.rss }),
    ...(options.watchEveryMs === undefined ? {} : { watchEveryMs: options.watchEveryMs }),
  });
  if (!done.ok) {
    if (done.why === "timeout") return { ok: false, code: "timeout" };
    return { ok: false, code: done.why === "memory" ? "too_large" : "failed" };
  }
  const { answer } = done;
  if (!answer.ok) return answer;
  return { ok: true, pages: withWords(pagesFromTsv(answer.tsv), answer.tsv) };
}
