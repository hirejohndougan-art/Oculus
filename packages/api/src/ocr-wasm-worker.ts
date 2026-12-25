/**
 * The built-in OCR engine's reader (T-117c, D-438), run apart from the job
 * by file-job.ts: reads one page image with tesseract.js-core (Tesseract compiled to WebAssembly,
 * Apache-2.0), given the models from Oculus's own folder, and answers with
 * the page's TSV. Started for one page and ended after it, so
 * the engine's memory goes back to the system each time.
 *
 * Imports node built-ins only (from the source, tests run it with type
 * stripping). Reads nothing from the network: the engine's glue reads its
 * `.wasm` beside it, and the models and the page come from the paths given.
 * Nothing it reads is logged: the engine's own printing goes nowhere.
 */
import { readFileSync } from "node:fs";
import { createRequire } from "node:module";
import { join } from "node:path";
import { parentPort, workerData } from "node:worker_threads";

/** What the parent sends. */
export interface WasmOcrJob {
  /** tesseract-core-simd-lstm.js, by its full path. */
  readonly engineFile: string;
  /** The folder holding `<language>.traineddata`. */
  readonly modelDir: string;
  /** Checked by the parent: Tesseract's codes, each with a model in `modelDir`. */
  readonly languages: readonly string[];
  /** The page image, a private temporary copy. */
  readonly imagePath: string;
}

/** What the worker answers. */
export type WasmOcrAnswer =
  | { readonly ok: true; readonly tsv: string }
  | { readonly ok: false; readonly code: "unreadable" | "failed" };

interface TessApi {
  Init(dataPath: string, languages: string, oem: number): number;
  SetImageFile(exifOrientation: number, angle: number): number;
  Recognize(monitor: null): number;
  GetTSVText(page: number): string;
  End(): void;
}

interface TessModule {
  readonly FS: { writeFile(path: string, data: Uint8Array): void };
  readonly TessBaseAPI: new () => TessApi;
}

type Factory = (options: Record<string, unknown>) => Promise<TessModule>;

/** Tesseract's LSTM engine only (the fast models hold nothing else). */
const OEM_LSTM_ONLY = 1;

async function read(job: WasmOcrJob): Promise<WasmOcrAnswer> {
  const require = createRequire(job.engineFile);
  const factory = require(job.engineFile) as Factory;
  const engine = await factory({
    // The engine's own printing (warnings about the page) goes nowhere.
    print: () => undefined,
    printErr: () => undefined,
  });
  for (const language of job.languages) {
    engine.FS.writeFile(
      `/${language}.traineddata`,
      readFileSync(join(job.modelDir, `${language}.traineddata`)),
    );
  }
  const api = new engine.TessBaseAPI();
  if (api.Init("/", job.languages.join("+"), OEM_LSTM_ONLY) !== 0) {
    return { ok: false, code: "failed" };
  }
  try {
    engine.FS.writeFile("/input", readFileSync(job.imagePath));
    // 1: the orientation as stored (no EXIF turn); 0: no rotation.
    if (api.SetImageFile(1, 0) !== 0) return { ok: false, code: "unreadable" };
    api.Recognize(null);
    // The page number given is counted from 0; the TSV's from 1.
    return { ok: true, tsv: api.GetTSVText(0) };
  } finally {
    api.End();
  }
}

/** The page's TSV; a page or an engine that fails answers so (file-job.ts). */
export async function runJob(job: WasmOcrJob): Promise<WasmOcrAnswer> {
  try {
    return await read(job);
  } catch {
    return { ok: false, code: "failed" };
  }
}

if (parentPort !== null) {
  const port = parentPort;
  void runJob(workerData as WasmOcrJob).then((answer) => {
    port.postMessage(answer);
  });
}
