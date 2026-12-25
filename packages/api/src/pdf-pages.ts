/**
 * A PDF's pages for the OCR pass (T-117f, D-442): read apart from the job
 * (pdf-pages-worker.ts, run by file-job.ts) so a large or hostile file can't hold up or exhaust
 * the background job: stopped after `PDF_TIMEOUT_MS`, its JavaScript heap
 * capped, and its resident memory watched as the built-in OCR
 * engine's is (`OCULUS_OCR_MEMORY_MB`, D-438). Loaded only by the pass.
 */
import { runFileJob } from "./file-job.js";
import type { PdfAnswer, PdfJob, PdfLimits } from "./pdf-pages-worker.js";
import { wasmMemoryMb } from "./ocr-wasm.js";

type Env = Readonly<Record<string, string | undefined>>;

/** How long reading a PDF's pages (not their OCR) may take. */
export const PDF_TIMEOUT_MS = 120_000;
/** The reader's JavaScript heap. */
const READER_HEAP_MB = 256;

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
  const done = await runFileJob<PdfAnswer>("pdf-pages-worker", job, {
    heapMb: READER_HEAP_MB,
    timeoutMs: options.timeoutMs ?? PDF_TIMEOUT_MS,
    memoryMb,
    ...(options.rss === undefined ? {} : { rss: options.rss }),
  });
  if (done.ok) return done.answer;
  if (done.why === "timeout") return { ok: false, code: "timeout" };
  // The heap cap reached: the file asked for too much.
  const tooLarge = done.why === "memory" || done.why === "heap";
  return { ok: false, code: tooLarge ? "too_large" : "failed" };
}
