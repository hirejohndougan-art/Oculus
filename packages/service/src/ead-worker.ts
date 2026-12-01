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
import { parentPort, workerData } from "node:worker_threads";
import type { EadImportOptions, EadImportPlan, Issue } from "@oculus/core";

export interface EadWorkerJob {
  /** What to `import()` for core: the build's file address, or "@oculus/core". */
  readonly coreModule: string;
  readonly content: Uint8Array;
  readonly options: EadImportOptions;
  /** More units than this is refused before planning. */
  readonly maxUnits: number;
}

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
  | { readonly kind: "unavailable" };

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
