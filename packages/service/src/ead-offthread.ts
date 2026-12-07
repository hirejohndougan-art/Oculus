/**
 * Reading and planning an EAD file off the request thread (S-069b2, D-110,
 * D-141, D-142's "left for S-097").
 *
 * A 45 MiB file took about 3 s and 165 MiB on the thread that answers
 * every request. `runEadPlan` starts a worker thread (ead-worker.ts) for
 * each job, with its own memory ceiling and a time limit, and answers what
 * the worker answers. A worker that runs out of memory, runs past its time
 * or dies refuses the one import (`unreadable`), never the server.
 *
 * Where core can't be loaded in a worker (the build isn't there: tests
 * that run from source), the worker says so and the job is read in the
 * calling thread, as before; a worker that started and failed is never
 * retried in-thread, since that is the failure this exists to contain.
 *
 * Shared hosting (S-174, D-272): one-request mode and the always-running app
 * on such hosts call `eadOnCallingThread(true)`, as D-241 did for passwords.
 * A worker thread there can't even start (V8's "Failed to reserve virtual
 * memory for CodeRange" ends the whole process, uncatchably), so the file is
 * read on the calling thread, with smaller limits instead of the worker's
 * memory ceiling: at most `CALLING_THREAD_MAX_BYTES` and
 * `CALLING_THREAD_MAX_UNITS`; the request's own time limit stands in for the
 * worker's. A worker whose memory limit was overridden by a process-wide
 * `--max-old-space-size` (NODE_OPTIONS) has no ceiling either, so it keeps
 * to the same file size limit and refuses a larger file unread (its time
 * limit still holds, so the unit count keeps the caller's limit).
 */
import { Worker } from "node:worker_threads";
import {
  eadUnits,
  issue,
  planEadImport,
  readEad,
  type EadImportOptions,
  type EadImportPlan,
  type Issue,
} from "@oculus/core";
import type { EadWorkerAnswer, EadWorkerJob } from "./ead-worker.js";

/** How long one read and plan may take before its worker is ended. */
export const EAD_WORKER_TIMEOUT_MS = 120_000;
/** The most memory a worker may hold (its heap; the file's bytes are extra). */
export const EAD_WORKER_HEAP_MB = 2048;

/** The largest file read on the calling thread (S-174): about a quarter of the worker's. */
export const CALLING_THREAD_MAX_BYTES = 12 * 2 ** 20;
/** The most units planned on the calling thread (S-174): one import's own limit. */
export const CALLING_THREAD_MAX_UNITS = 5_000;

let onCallingThread = false;

/**
 * Reads and plans on the calling thread, never in a worker (S-174, D-272):
 * for one-request mode and the always-running app on shared hosting, where a
 * worker thread's V8 may be refused memory and end the process (D-241).
 */
export function eadOnCallingThread(on: boolean): void {
  onCallingThread = on;
}

/** Whether EAD files are read on the calling thread here (for messages and tests). */
export function eadReadsOnCallingThread(): boolean {
  return onCallingThread;
}

/** Component tags (`<c>`, `<c01>` to `<c12>`, any prefix), counted in the raw bytes. */
const COMPONENT_TAG = /<(?:[A-Za-z_][\w.-]*:)?c(?:0[1-9]|1[0-2])?[\s>/]/g;

/**
 * The units a file describes, counted from its raw bytes without parsing it
 * (S-174 review): every component tag plus the archival description. A
 * tag inside a comment or CDATA counts too, so it can only be too high;
 * a file in UTF-16 counts none and is left to the reader's own count.
 */
export function estimateUnits(content: Uint8Array): number {
  const text = Buffer.from(content.buffer, content.byteOffset, content.byteLength).toString(
    "latin1",
  );
  let count = 0;
  COMPONENT_TAG.lastIndex = 0;
  while (COMPONENT_TAG.exec(text) !== null) count += 1;
  return count + 1;
}

export type EadPlanResult =
  | { readonly ok: true; readonly plan: EadImportPlan }
  | { readonly ok: false; readonly stage: "read" | "plan"; readonly issues: readonly Issue[] }
  | {
      readonly ok: false;
      readonly tooManyUnits: number;
      /** The limit that refused it, when lower than the caller's (the calling thread's). */
      readonly limit?: number;
    };

export interface EadPlanJob {
  readonly content: Uint8Array;
  readonly options: EadImportOptions;
  readonly maxUnits: number;
}

export interface EadWorkerSettings {
  /** What the worker imports for core. Default: where this process finds `@oculus/core`. */
  readonly coreModule?: string;
  readonly timeoutMs?: number;
  readonly heapMb?: number;
  /** Never read in-thread, even where core can't be loaded in the worker. */
  readonly noFallback?: boolean;
  /** Read on the calling thread (default: as `eadOnCallingThread` set). */
  readonly callingThread?: boolean;
}

function unreadable(message: string): EadPlanResult {
  return { ok: false, stage: "read", issues: [issue(["content"], "unreadable", message)] };
}

/** The calling thread's read, with its smaller limits (S-174). */
function planOnCallingThread(job: EadPlanJob): EadPlanResult {
  if (job.content.byteLength > CALLING_THREAD_MAX_BYTES) {
    return {
      ok: false,
      stage: "read",
      issues: [
        issue(
          ["content"],
          "too_large",
          `On this server an EAD file can be at most ${String(CALLING_THREAD_MAX_BYTES / 2 ** 20)} MB. Split it (for example, one file per series) and import the parts.`,
        ),
      ],
    };
  }
  const limit = Math.min(job.maxUnits, CALLING_THREAD_MAX_UNITS);
  // Counted before the file is parsed: on this thread nothing can stop the
  // parse once it starts, and a file just under the size limit can hold
  // over 100,000 small units (several seconds and hundreds of MB).
  const estimate = estimateUnits(job.content);
  if (estimate > limit) {
    return limit < job.maxUnits
      ? { ok: false, tooManyUnits: estimate, limit }
      : { ok: false, tooManyUnits: estimate };
  }
  const result = planInThread({ ...job, maxUnits: limit });
  return "tooManyUnits" in result && limit < job.maxUnits ? { ...result, limit } : result;
}

/** The same work, in this thread (what the worker does). */
export function planInThread(job: EadPlanJob): EadPlanResult {
  const read = readEad(job.content);
  if (!read.ok) return { ok: false, stage: "read", issues: read.issues };
  const unitCount = eadUnits(read.value.findingAid).length;
  if (unitCount > job.maxUnits) return { ok: false, tooManyUnits: unitCount };
  const plan = planEadImport(read.value, job.options);
  return plan.ok
    ? { ok: true, plan: plan.value }
    : { ok: false, stage: "plan", issues: plan.issues };
}

function workerFile(): URL {
  // From the build this file is .js; from the source (tests) it is .ts.
  const extension = import.meta.url.endsWith(".ts") ? ".ts" : ".js";
  return new URL(`./ead-worker${extension}`, import.meta.url);
}

function defaultCoreModule(): string {
  try {
    return import.meta.resolve("@oculus/core");
  } catch {
    return "@oculus/core";
  }
}

export async function runEadPlan(
  job: EadPlanJob,
  settings: EadWorkerSettings = {},
): Promise<EadPlanResult> {
  if (settings.callingThread ?? onCallingThread) return planOnCallingThread(job);
  const timeoutMs = settings.timeoutMs ?? EAD_WORKER_TIMEOUT_MS;
  const heapMb = settings.heapMb ?? EAD_WORKER_HEAP_MB;
  const message: EadWorkerJob = {
    coreModule: settings.coreModule ?? defaultCoreModule(),
    content: job.content,
    options: job.options,
    maxUnits: job.maxUnits,
    heapMb,
    uncappedMaxBytes: CALLING_THREAD_MAX_BYTES,
  };
  let answer: EadWorkerAnswer | EadPlanResult;
  try {
    answer = await new Promise<EadWorkerAnswer | EadPlanResult>((resolve) => {
      const worker = new Worker(workerFile(), {
        workerData: message,
        execArgv: import.meta.url.endsWith(".ts") ? ["--experimental-strip-types"] : [],
        resourceLimits: { maxOldGenerationSizeMb: heapMb },
        // Nothing from the parent's environment: the worker needs none.
        env: {},
        stdout: false,
        stderr: false,
      });
      let settled = false;
      const finish = (value: EadWorkerAnswer | EadPlanResult): void => {
        if (settled) return;
        settled = true;
        clearTimeout(timer);
        void worker.terminate();
        resolve(value);
      };
      const timer = setTimeout(() => {
        finish(
          unreadable("Reading the file took too long, so it was stopped. Try a smaller file."),
        );
      }, timeoutMs);
      worker.once("message", (value: EadWorkerAnswer) => {
        finish(value);
      });
      worker.once("error", () => {
        finish(
          unreadable("The file needed more memory than reading one may use, or could not be read."),
        );
      });
      worker.once("exit", () => {
        finish(unreadable("The finding aid could not be read."));
      });
    });
  } catch {
    return unreadable("The finding aid could not be read.");
  }
  if ("ok" in answer) return answer;
  switch (answer.kind) {
    case "planned":
      return { ok: true, plan: answer.plan };
    case "refused":
      return { ok: false, stage: answer.stage, issues: answer.issues };
    case "too_many_units":
      return { ok: false, tooManyUnits: answer.unitCount };
    case "unavailable":
      return settings.noFallback === true
        ? unreadable("The finding aid could not be read.")
        : planInThread(job);
    case "no_memory_limit":
      // Never read without a ceiling: a large file could take the server's
      // memory. The setting is named; its value is the operator's.
      return unreadable(
        `Oculus can't limit the memory reading uses on this server (a --max-old-space-size in NODE_OPTIONS overrides it), so an EAD file here can be at most ${String(CALLING_THREAD_MAX_BYTES / 2 ** 20)} MB. Split it, or ask the administrator to remove that setting.`,
      );
  }
}
