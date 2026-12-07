/**
 * The worker thread that reads and plans an EAD file (S-069b2, D-110,
 * D-141): `readEad` and `planEadImport` are synchronous and take seconds
 * and hundreds of megabytes on a large file, so they run here and never on
 * the thread that answers requests (ead-offthread.ts starts it).
 *
 * It holds no state, takes one job (its `workerData`), answers one message
 * and ends. It never opens a connection, a file or a socket; the only thing
 * it imports is core, by the address the starter gives. This file has no
 * relative imports, so it can start from the build or, in tests, from the
 * source with Node's type stripping.
 */
import { getHeapStatistics } from "node:v8";
import { parentPort, workerData } from "node:worker_threads";
import type { EadImportOptions, EadImportPlan, Issue } from "@oculus/core";

export interface EadWorkerJob {
  /** What to `import()` for core: the build's file address, or "@oculus/core". */
  readonly coreModule: string;
  readonly content: Uint8Array;
  readonly options: EadImportOptions;
  /** More units than this is refused before planning. */
  readonly maxUnits: number;
  /**
   * The heap the starter asked for, in MB. A process-wide
   * `--max-old-space-size` (NODE_OPTIONS) overrides a worker's own limit
   * (S-173 saw a worker given 16 MB report 8,240 MB), so the worker checks
   * what it really got before reading anything (S-174, D-272).
   */
  readonly heapMb?: number;
  /**
   * When the heap limit was overridden: the largest file still read (the
   * calling thread's limit on shared hosting, which has no ceiling either);
   * a larger one is refused unread. The worker's time limit still holds, so
   * the unit count needs no smaller limit: memory follows the file's size.
   */
  readonly uncappedMaxBytes?: number;
}

/** How far a worker's real heap limit may exceed what was asked (young generation, code space). */
export const HEAP_LIMIT_SLACK_MB = 512;

export type EadWorkerAnswer =
  | { readonly kind: "planned"; readonly plan: EadImportPlan }
  | {
      readonly kind: "refused";
      /** `read`: the file's own problems (shown under `content`); `plan`: the options'. */
      readonly stage: "read" | "plan";
      readonly issues: readonly Issue[];
    }
  | { readonly kind: "too_many_units"; readonly unitCount: number }
  /** Core could not be loaded here (not built yet): the caller may read in-thread. */
  | { readonly kind: "unavailable" }
  /** The worker's real heap limit is far above what was asked: nothing was read. */
  | { readonly kind: "no_memory_limit"; readonly limitMb: number };

interface Core {
  readonly readEad: (
    input: Uint8Array,
  ) => { ok: true; value: { findingAid: unknown } } | { ok: false; issues: readonly Issue[] };
  readonly eadUnits: (findingAid: never) => readonly unknown[];
  readonly planEadImport: (
    read: never,
    options: EadImportOptions,
  ) => { ok: true; value: EadImportPlan } | { ok: false; issues: readonly Issue[] };
}

async function run(job: EadWorkerJob): Promise<EadWorkerAnswer> {
  if (job.heapMb !== undefined) {
    const limitMb = Math.round(getHeapStatistics().heap_size_limit / 2 ** 20);
    if (
      limitMb > job.heapMb + HEAP_LIMIT_SLACK_MB &&
      (job.uncappedMaxBytes === undefined || job.content.byteLength > job.uncappedMaxBytes)
    ) {
      return { kind: "no_memory_limit", limitMb };
    }
  }
  let core: Core;
  try {
    core = (await import(job.coreModule)) as Core;
  } catch {
    return { kind: "unavailable" };
  }
  const read = core.readEad(job.content);
  if (!read.ok) return { kind: "refused", stage: "read", issues: read.issues };
  // Counted before planning: the plan itself costs time per unit.
  const unitCount = core.eadUnits(read.value.findingAid as never).length;
  if (unitCount > job.maxUnits) return { kind: "too_many_units", unitCount };
  const plan = core.planEadImport(read.value as never, job.options);
  return plan.ok
    ? { kind: "planned", plan: plan.value }
    : { kind: "refused", stage: "plan", issues: plan.issues };
}

if (parentPort !== null) {
  const port = parentPort;
  run(workerData as EadWorkerJob).then(
    (answer) => {
      port.postMessage(answer);
    },
    () => {
      port.postMessage({
        kind: "refused",
        stage: "read",
        issues: [
          {
            path: ["content"],
            code: "unreadable",
            message: "The finding aid could not be read.",
          },
        ],
      } satisfies EadWorkerAnswer);
    },
  );
}
