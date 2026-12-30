/**
 * Runs a background job's work on one file apart from the job itself (S-994):
 * a PDF's facts and pages, and the built-in OCR engine's page. Its time, its
 * JavaScript heap and (when asked) its resident memory are capped.
 *
 * **On Linux, in a process of its own** (file-job-process.ts). A shared host
 * limits the address space of each process, and a worker thread adds about
 * 175 MB to its parent's even with a small code range (worker-memory.ts).
 * When the host refused that, V8 ended the whole process: one PDF stopped
 * every background job on SiteGround, every five minutes (2026-12-24). A
 * process has an allowance of its own, and a refusal ends only that file.
 *
 * **Elsewhere, in a worker thread**, as before: there is no such limit, and
 * no `/proc` to watch another process's memory by.
 */
import { spawn } from "node:child_process";
import { readFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { Worker } from "node:worker_threads";
import { JOBS_WASM_PAGES, READER_WASM_PAGES, WORKER_CODE_RANGE_MB } from "./worker-memory.js";

/** The readers: each exports `runJob`, and answers as a worker thread too. */
export type FileReader = "ocr-wasm-worker" | "pdf-facts-worker" | "pdf-pages-worker";

export interface FileJobLimits {
  /** The JavaScript heap. */
  readonly heapMb: number;
  readonly timeoutMs: number;
  /** How far the resident memory may grow while the file is read; not watched without it. */
  readonly memoryMb?: number;
  readonly signal?: AbortSignal;
  /** How often the memory is looked at. */
  readonly watchEveryMs?: number;
  /** Tests only: the resident memory, in bytes. */
  readonly rss?: () => number;
  /** Tests only: a process of its own, or not. */
  readonly apart?: boolean;
}

export type FileJobResult<T> =
  | { readonly ok: true; readonly answer: T }
  | {
      readonly ok: false;
      /**
       * `heap`: out of its JavaScript heap; `memory`: past `memoryMb`;
       * `refused`: ended before it was given the file, so nothing said of it.
       */
      readonly why: "timeout" | "memory" | "heap" | "stopped" | "refused" | "failed";
    };

const WATCH_EVERY_MS = 250;
const MB = 1024 * 1024;
/** What a page may use where the install says nothing (ocr.ts). */
const USUAL_MEMORY_MB = 512;
const fromSource = import.meta.url.endsWith(".ts");
const fileUrl = (name: string): URL =>
  new URL(`./${name}${fromSource ? ".ts" : ".js"}`, import.meta.url);

/** The most resident memory a process has had, in bytes; 0 once it is gone. */
function peakOf(pid: number | undefined): number {
  try {
    const status = readFileSync(`/proc/${String(pid)}/status`, "utf8");
    return Number(/^VmHWM:\s+(\d+) kB$/mu.exec(status)?.[1] ?? 0) * 1024;
  } catch {
    return 0;
  }
}

/** Node's flags for the process: few threads, a capped heap, no large reservations. */
function processFlags(limits: FileJobLimits): string[] {
  // More only where the install allows a page more than the usual (OCULUS_OCR_MEMORY_MB).
  const { memoryMb } = limits;
  const pages =
    memoryMb === undefined
      ? JOBS_WASM_PAGES
      : memoryMb > USUAL_MEMORY_MB
        ? 16384
        : READER_WASM_PAGES;
  return [
    `--max-old-space-size=${String(limits.heapMb)}`,
    "--v8-pool-size=1",
    // Otherwise WebAssembly reserves about 10 GB for each memory (S-179).
    ...(process.allowedNodeEnvironmentFlags.has("--disable-wasm-trap-handler")
      ? ["--disable-wasm-trap-handler", `--wasm-max-mem-pages=${String(pages)}`]
      : []),
    ...(fromSource ? ["--experimental-strip-types", "--no-warnings"] : []),
  ];
}

/** Reads one file with `reader`. Never rejects. */
export function runFileJob<T>(
  reader: FileReader,
  job: unknown,
  limits: FileJobLimits,
): Promise<FileJobResult<T>> {
  return new Promise((resolve) => {
    if (limits.signal?.aborted === true) {
      resolve({ ok: false, why: "stopped" });
      return;
    }
    let settled = false;
    let watch: NodeJS.Timeout | undefined;
    let end: () => void = () => undefined;
    let rss: () => number = limits.rss ?? (() => process.memoryUsage.rss());
    let start = 0;
    const finish = (value: FileJobResult<T>): void => {
      if (settled) return;
      settled = true;
      clearTimeout(timer);
      clearInterval(watch);
      limits.signal?.removeEventListener("abort", stop);
      end();
      resolve(value);
    };
    const stop = (): void => {
      finish({ ok: false, why: "stopped" });
    };
    const timer = setTimeout(() => {
      finish({ ok: false, why: "timeout" });
    }, limits.timeoutMs);
    limits.signal?.addEventListener("abort", stop, { once: true });
    const over = (): boolean =>
      limits.memoryMb !== undefined && rss() - start > limits.memoryMb * MB;
    const begin = (): void => {
      if (limits.memoryMb === undefined || settled) return;
      start = rss();
      watch = setInterval(() => {
        if (over()) finish({ ok: false, why: "memory" });
      }, limits.watchEveryMs ?? WATCH_EVERY_MS);
    };
    const answered = (answer: T): void => {
      // A reading that ended between two looks is checked once more (M3).
      finish(over() ? { ok: false, why: "memory" } : { ok: true, answer });
    };

    if (limits.apart ?? process.platform === "linux") {
      let started = false;
      let child: ReturnType<typeof spawn>;
      try {
        child = spawn(
          process.execPath,
          [
            ...processFlags(limits),
            fileURLToPath(fileUrl("file-job-process")),
            fileUrl(reader).href,
          ],
          {
            stdio: ["ignore", "ignore", "ignore", "ipc"],
            serialization: "advanced",
            // Nothing from the parent's environment but what holds its memory down.
            env: { MALLOC_ARENA_MAX: "1", UV_THREADPOOL_SIZE: "1" },
          },
        );
      } catch {
        finish({ ok: false, why: "refused" });
        return;
      }
      const { pid } = child;
      rss = limits.rss ?? (() => peakOf(pid));
      end = () => {
        child.kill("SIGKILL");
      };
      child.on("error", () => {
        finish({ ok: false, why: started ? "failed" : "refused" });
      });
      child.on("message", (message: { ready?: boolean; answer?: T }) => {
        if (message.ready === true) {
          started = true;
          begin();
          // Gone in the meantime: `exit` says so. The copy made to send a large
          // file can be refused its memory, which throws here, past every
          // caller: it ended the whole background run (S-3372).
          try {
            child.send(job as object, () => undefined);
          } catch {
            finish({ ok: false, why: "refused" });
          }
        } else answered(message.answer as T);
      });
      child.once("exit", (_code, signal) => {
        // V8 out of its heap aborts.
        const heap = signal === "SIGABRT" || signal === "SIGTRAP";
        finish({ ok: false, why: !started ? "refused" : heap ? "heap" : "failed" });
      });
      return;
    }

    const worker = new Worker(fileUrl(reader), {
      workerData: job,
      execArgv: fromSource ? ["--experimental-strip-types"] : [],
      resourceLimits: {
        maxOldGenerationSizeMb: limits.heapMb,
        codeRangeSizeMb: WORKER_CODE_RANGE_MB,
      },
      // Nothing from the parent's environment: the reader needs none.
      env: {},
      stdout: true,
      stderr: true,
    });
    // What a worker prints is read and dropped.
    worker.stdout.resume();
    worker.stderr.resume();
    end = () => {
      void worker.terminate();
    };
    begin();
    worker.once("message", answered);
    worker.once("error", (error: unknown) => {
      const code = (error as { code?: unknown } | null)?.code;
      finish({ ok: false, why: code === "ERR_WORKER_OUT_OF_MEMORY" ? "heap" : "failed" });
    });
    worker.once("exit", () => {
      finish({ ok: false, why: "failed" });
    });
  });
}
