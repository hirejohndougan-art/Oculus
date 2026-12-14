/**
 * The built-in OCR engine (T-117c, D-438): Tesseract compiled to
 * WebAssembly (tesseract.js-core, Apache-2.0), for hosts with no
 * `tesseract` command (shared hosting). Loaded only when used, by ocr.ts.
 *
 * One page at a time, each in its own worker thread (ocr-wasm-worker.ts)
 * that ends after the page, so the engine's memory goes back each time. The
 * models are the release's own (`vendor/tessdata`: English and Spanish,
 * tessdata_fast), read from disk, never fetched. Caps:
 * - time: the worker is stopped after the page's time limit (`timeout`);
 * - memory: the worker's JavaScript heap is capped, and the engine's
 *   memory, which no Node setting caps, is watched: while the page is read
 *   the process's resident memory is looked at four times a second, and a
 *   page that takes it more than `OCULUS_OCR_MEMORY_MB` (512 by default)
 *   above where it began is stopped (`too_large`).
 */
import { readdir, readFile } from "node:fs/promises";
import { createRequire } from "node:module";
import { fileURLToPath, pathToFileURL } from "node:url";
import { Worker } from "node:worker_threads";
import type { WasmOcrAnswer, WasmOcrJob } from "./ocr-wasm-worker.js";
import {
  OcrSettingError,
  OCR_PAGE_TIMEOUT_MS,
  pagesFromTsv,
  type OcrResult,
  type TesseractFound,
} from "./ocr.js";

type Env = Readonly<Record<string, string | undefined>>;

/** The release's models (packages/api/vendor/tessdata), from dist or src. */
export const WASM_MODEL_DIR = fileURLToPath(new URL("../vendor/tessdata/", import.meta.url));
/** The one build of the engine used: Node always has WebAssembly SIMD. */
const ENGINE_FILE = "tesseract.js-core/tesseract-core-simd-lstm.js";
/** How far above its start a page may take the process's memory, by default. */
export const WASM_MEMORY_MB = 512;
/** The worker's JavaScript heap (the engine's own memory is apart). */
const WORKER_HEAP_MB = 64;
/** How often the memory is looked at while a page is read. */
const WATCH_EVERY_MS = 250;

const LANGUAGE = /^[a-z]{3}(_[a-z]{3,4})?$/;
const MODEL = /^([a-z]{3}(?:_[a-z]{3,4})?)\.traineddata$/;

/** `OCULUS_OCR_MEMORY_MB`: 128 to 4096, else `WASM_MEMORY_MB`. */
export function wasmMemoryMb(env: Env): number {
  const raw = env.OCULUS_OCR_MEMORY_MB?.trim();
  if (raw === undefined || raw === "") return WASM_MEMORY_MB;
  const n = Number(raw);
  if (!/^\d{1,5}$/.test(raw) || n < 128 || n > 4096) {
    throw new OcrSettingError("OCULUS_OCR_MEMORY_MB is a number of megabytes, 128 to 4096.");
  }
  return n;
}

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
 * each with a model) in a worker thread. Never throws for the image's sake.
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
  const rss = options.rss ?? (() => process.memoryUsage.rss());
  const answer = await new Promise<WasmOcrAnswer | { ok: false; code: "timeout" | "too_large" }>(
    (resolve) => {
      const fromSource = import.meta.url.endsWith(".ts");
      const worker = new Worker(
        new URL(`./ocr-wasm-worker${fromSource ? ".ts" : ".js"}`, import.meta.url),
        {
          workerData: job,
          execArgv: fromSource ? ["--experimental-strip-types"] : [],
          resourceLimits: { maxOldGenerationSizeMb: WORKER_HEAP_MB },
          // Nothing from the parent's environment: the worker needs none.
          env: {},
          stdout: true,
          stderr: true,
        },
      );
      // The engine prints nothing here, but what a worker prints is read and dropped.
      worker.stdout.resume();
      worker.stderr.resume();
      const start = rss();
      let settled = false;
      const finish = (value: WasmOcrAnswer | { ok: false; code: "timeout" | "too_large" }) => {
        if (settled) return;
        settled = true;
        clearTimeout(timer);
        clearInterval(watch);
        void worker.terminate();
        resolve(value);
      };
      const timer = setTimeout(() => {
        finish({ ok: false, code: "timeout" });
      }, options.timeoutMs ?? OCR_PAGE_TIMEOUT_MS);
      const watch = setInterval(() => {
        if (rss() - start > memoryMb * 1024 * 1024) finish({ ok: false, code: "too_large" });
      }, options.watchEveryMs ?? WATCH_EVERY_MS);
      worker.once("message", (value: WasmOcrAnswer) => {
        finish(value);
      });
      worker.once("error", () => {
        finish({ ok: false, code: "failed" });
      });
      worker.once("exit", () => {
        finish({ ok: false, code: "failed" });
      });
    },
  );
  if (!answer.ok) return answer;
  return { ok: true, pages: pagesFromTsv(answer.tsv) };
}
