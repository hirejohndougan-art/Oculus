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

export type EadPlanResult =
  | { readonly ok: true; readonly plan: EadImportPlan }
  | { readonly ok: false; readonly stage: "read" | "plan"; readonly issues: readonly Issue[] }
  | { readonly ok: false; readonly tooManyUnits: number };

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
}

function unreadable(message: string): EadPlanResult {
  return { ok: false, stage: "read", issues: [issue(["content"], "unreadable", message)] };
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
  const timeoutMs = settings.timeoutMs ?? EAD_WORKER_TIMEOUT_MS;
  const message: EadWorkerJob = {
    coreModule: settings.coreModule ?? defaultCoreModule(),
    content: job.content,
    options: job.options,
    maxUnits: job.maxUnits,
  };
  let answer: EadWorkerAnswer | EadPlanResult;
  try {
    answer = await new Promise<EadWorkerAnswer | EadPlanResult>((resolve) => {
      const worker = new Worker(workerFile(), {
        workerData: message,
        execArgv: import.meta.url.endsWith(".ts") ? ["--experimental-strip-types"] : [],
        resourceLimits: { maxOldGenerationSizeMb: settings.heapMb ?? EAD_WORKER_HEAP_MB },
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
  }
}
