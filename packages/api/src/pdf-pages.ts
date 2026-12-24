/**
 * A PDF's pages for the OCR pass (T-117f, D-442): read in a worker thread
 * (pdf-pages-worker.ts) so a large or hostile file can't hold up or exhaust
 * the background job: stopped after `PDF_TIMEOUT_MS`, its JavaScript heap
 * capped, and the process's resident memory watched as the built-in OCR
 * engine's is (`OCULUS_OCR_MEMORY_MB`, D-438). Loaded only by the pass.
 */
import { Worker } from "node:worker_threads";
import type { PdfAnswer, PdfJob, PdfLimits } from "./pdf-pages-worker.js";
import { wasmMemoryMb } from "./ocr-wasm.js";
import { WORKER_CODE_RANGE_MB } from "./worker-memory.js";

type Env = Readonly<Record<string, string | undefined>>;

/** How long reading a PDF's pages (not their OCR) may take. */
export const PDF_TIMEOUT_MS = 120_000;
/** The worker's JavaScript heap. */
const WORKER_HEAP_MB = 256;

export type PdfPagesResult =
  PdfAnswer | { readonly ok: false; readonly code: "timeout" | "too_large" | "failed" };

/** Reads the PDF at `path` (a private copy); pictures to read go to `outDir`. */
export async function readPdfPages(
  env: Env,
  path: string,
  outDir: string,
  limits: PdfLimits,
  options: { readonly timeoutMs?: number; readonly rss?: () => number } = {},
): Promise<PdfPagesResult> {
  let memoryMb: number;
  try {
    memoryMb = wasmMemoryMb(env);
  } catch {
    return { ok: false, code: "failed" };
  }
  const job: PdfJob = { path, outDir, limits };
  const rss = options.rss ?? (() => process.memoryUsage.rss());
  return new Promise<PdfPagesResult>((resolve) => {
    const fromSource = import.meta.url.endsWith(".ts");
    const worker = new Worker(
      new URL(`./pdf-pages-worker${fromSource ? ".ts" : ".js"}`, import.meta.url),
      {
        workerData: job,
        execArgv: fromSource ? ["--experimental-strip-types"] : [],
        resourceLimits: {
          maxOldGenerationSizeMb: WORKER_HEAP_MB,
          codeRangeSizeMb: WORKER_CODE_RANGE_MB,
        },
        env: {},
        stdout: true,
        stderr: true,
      },
    );
    worker.stdout.resume();
    worker.stderr.resume();
    const start = rss();
    let settled = false;
    const finish = (value: PdfPagesResult) => {
      if (settled) return;
      settled = true;
      clearTimeout(timer);
      clearInterval(watch);
      void worker.terminate();
      resolve(value);
    };
    const timer = setTimeout(() => {
      finish({ ok: false, code: "timeout" });
    }, options.timeoutMs ?? PDF_TIMEOUT_MS);
    const watch = setInterval(() => {
      if (rss() - start > memoryMb * 1024 * 1024) finish({ ok: false, code: "too_large" });
    }, 250);
    worker.once("message", (value: PdfAnswer) => {
      // A read that finished between two watches is checked once more, so
      // one over the memory cap is refused however fast it was (M3).
      if (rss() - start > memoryMb * 1024 * 1024) finish({ ok: false, code: "too_large" });
      else finish(value);
    });
    worker.once("error", (error: unknown) => {
      // The heap cap reached: the file asked for too much.
      const code = (error as { code?: unknown } | null)?.code;
      finish({ ok: false, code: code === "ERR_WORKER_OUT_OF_MEMORY" ? "too_large" : "failed" });
    });
    worker.once("exit", () => {
      finish({ ok: false, code: "failed" });
    });
  });
}
