/**
 * EAD imports as background jobs with progress (S-097b, D-197).
 *
 * The job is `importEad`'s own work, unchanged (D-142: one transaction under
 * the arrangement lock, every unit through createRecord's checks, all or
 * nothing), run after the request that started it has been answered. This
 * file only keeps the registry of jobs in memory: what stage a job is in,
 * how many units are made of how many, whether it finished, and the one
 * thing a person can do to it, ask it to stop.
 *
 * - **State is in memory, on purpose.** The transaction rolls back with its
 *   connection, so a job lost to a restart made nothing; the person starts
 *   again. Nothing about a job is stored, so there is no table to keep in
 *   step and no half-made import to find later. Where the process ends with
 *   its answer, the file is kept for the host's background job instead
 *   (S-1468, ead-import-kept.ts).
 * - **Whose.** A job is read, and stopped, only by the person who started it
 *   in the same organization; anyone else gets `unknown_job`, as a job that
 *   doesn't exist does.
 * - **Limits.** One active job per organization (the arrangement lock allows
 *   one import at a time anyway), `MAX_ACTIVE_EAD_JOBS` in the process (each
 *   holds its file, up to 50 MiB, in memory until it ends). A finished job's
 *   answer is kept for `FINISHED_JOB_MS` (at most `MAX_KEPT_EAD_JOBS` of
 *   them), then forgotten; its file is let go the moment it ends.
 */
import { randomUUID } from "node:crypto";
import { issue, type Issue } from "@oculus/core";
import {
  MAX_EAD_JOB_UNITS,
  type EadImportDone,
  type EadImportHooks,
  type EadImportStage,
} from "./ead-import.js";
import type { ServiceResult } from "./service.js";

export const MAX_ACTIVE_EAD_JOBS = 2;
export const MAX_KEPT_EAD_JOBS = 50;
export const FINISHED_JOB_MS = 60 * 60 * 1000;

export type EadJobState = "running" | "done" | "failed" | "cancelled";

export interface EadImportJobStarted {
  readonly jobId: string;
}

export interface EadImportJobStatus {
  readonly jobId: string;
  /** Where it imports, and the file's name, so the person knows which one it is (S-121). */
  readonly siteId: string | null;
  readonly fileName: string;
  readonly state: EadJobState;
  readonly stage: EadImportStage | "finished";
  /** Units made so far and in all (0 and 0 until the plan is known). */
  readonly made: number;
  readonly total: number;
  readonly startedAt: string;
  readonly finishedAt: string | null;
  /** Set when `state` is `done`. */
  readonly result: EadImportDone | null;
  /** Set when `state` is `failed` or `cancelled`: why nothing was made. */
  readonly issues: readonly Issue[] | null;
  /** True once a stop has been asked for and the job hasn't ended yet. */
  readonly stopping: boolean;
  /** The host's background job does it, which runs every few minutes (S-1468). */
  readonly background: boolean;
}

interface Who {
  readonly organizationId: string;
  readonly actor: string;
}

/** What an import is of, for the person who started it (S-121). */
interface What {
  readonly siteId: string | null;
  readonly fileName: string;
}

interface Job {
  readonly id: string;
  readonly who: Who;
  readonly what: What;
  state: EadJobState;
  stage: EadImportStage | "finished";
  made: number;
  total: number;
  readonly startedAt: Date;
  finishedAt: Date | null;
  result: EadImportDone | null;
  issues: readonly Issue[] | null;
  stopping: boolean;
}

export interface EadImportJobs {
  start(
    who: Who,
    what: What,
    work: (hooks: EadImportHooks) => Promise<ServiceResult<EadImportDone>>,
  ): ServiceResult<EadImportJobStarted>;
  status(who: Who, jobId: string): ServiceResult<EadImportJobStatus>;
  cancel(who: Who, jobId: string): ServiceResult<EadImportJobStatus>;
  /** The person's own jobs, running or ended within the hour, newest first (S-121). */
  list(who: Who): readonly EadImportJobStatus[];
  /** Jobs still running (for tests and shutdown). */
  active(): number;
}

function refusal<T>(path: (string | number)[], code: string, message: string): ServiceResult<T> {
  return { ok: false, issues: [issue(path, code, message)] };
}

export function createEadImportJobs(options: { clock: () => Date }): EadImportJobs {
  const jobs = new Map<string, Job>();
  const now = (): Date => options.clock();

  const forget = (): void => {
    const cutoff = now().getTime() - FINISHED_JOB_MS;
    const finished = [...jobs.values()]
      .filter((j) => j.finishedAt !== null)
      .sort((a, b) => (a.finishedAt?.getTime() ?? 0) - (b.finishedAt?.getTime() ?? 0));
    for (const job of finished) {
      if ((job.finishedAt?.getTime() ?? 0) < cutoff) jobs.delete(job.id);
    }
    for (const job of finished.slice(0, Math.max(0, finished.length - MAX_KEPT_EAD_JOBS))) {
      jobs.delete(job.id);
    }
  };

  const view = (job: Job): EadImportJobStatus =>
    Object.freeze({
      jobId: job.id,
      siteId: job.what.siteId,
      fileName: job.what.fileName,
      state: job.state,
      stage: job.stage,
      made: job.made,
      total: job.total,
      startedAt: job.startedAt.toISOString(),
      finishedAt: job.finishedAt === null ? null : job.finishedAt.toISOString(),
      result: job.result,
      issues: job.issues,
      stopping: job.stopping && job.finishedAt === null,
      background: false,
    });

  const mine = (who: Who, jobId: string): Job | undefined => {
    if (typeof jobId !== "string") return undefined;
    const job = jobs.get(jobId);
    // Same person, same organization; anyone else can't tell it exists.
    return job?.who.organizationId === who.organizationId && job.who.actor === who.actor
      ? job
      : undefined;
  };

  const unknown = <T>(): ServiceResult<T> =>
    refusal(["jobId"], "unknown_job", "There is no such import.");

  return {
    start(who, what, work) {
      forget();
      const running = [...jobs.values()].filter((j) => j.finishedAt === null);
      if (running.some((j) => j.who.organizationId === who.organizationId)) {
        return refusal(
          [],
          "import_running",
          "An import is already running for this organization. Wait for it to finish, or stop it.",
        );
      }
      if (running.length >= MAX_ACTIVE_EAD_JOBS) {
        return refusal([], "busy", "Too many imports are running. Try again in a few minutes.");
      }
      const job: Job = {
        id: randomUUID(),
        who: { organizationId: who.organizationId, actor: who.actor },
        what: { siteId: what.siteId, fileName: what.fileName },
        state: "running",
        stage: "queued",
        made: 0,
        total: 0,
        startedAt: now(),
        finishedAt: null,
        result: null,
        issues: null,
        stopping: false,
      };
      jobs.set(job.id, job);
      const hooks: EadImportHooks = {
        maxUnits: MAX_EAD_JOB_UNITS,
        stage: (stage) => {
          job.stage = stage;
        },
        progress: (made, total) => {
          job.made = made;
          job.total = total;
        },
        cancelled: () => job.stopping,
      };
      const finish = (
        state: EadJobState,
        result: EadImportDone | null,
        issues: readonly Issue[] | null,
      ): void => {
        job.state = state;
        job.stage = "finished";
        job.result = result;
        job.issues = issues;
        job.finishedAt = now();
      };
      // The work runs after this call returns; whatever it does ends in
      // `finish`, so a job never stays "running" for good.
      void (async () => {
        try {
          const done = await work(hooks);
          if (done.ok) finish("done", done.value, null);
          else if (done.issues.some((i) => i.code === "cancelled")) {
            finish("cancelled", null, done.issues);
          } else finish("failed", null, done.issues);
        } catch {
          finish("failed", null, [
            issue([], "import_failed", "The import failed, and nothing was made. Try again."),
          ]);
        }
      })();
      return { ok: true, value: Object.freeze({ jobId: job.id }) };
    },

    status(who, jobId) {
      forget();
      const job = mine(who, jobId);
      return job === undefined ? unknown() : { ok: true, value: view(job) };
    },

    cancel(who, jobId) {
      const job = mine(who, jobId);
      if (job === undefined) return unknown();
      if (job.finishedAt === null) job.stopping = true;
      return { ok: true, value: view(job) };
    },

    list(who) {
      forget();
      // Kept in the order they were started.
      return Object.freeze(
        [...jobs.values()]
          .filter((j) => j.who.organizationId === who.organizationId && j.who.actor === who.actor)
          .reverse()
          .map(view),
      );
    },

    active() {
      return [...jobs.values()].filter((j) => j.finishedAt === null).length;
    },
  };
}
