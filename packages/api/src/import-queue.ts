/**
 * Long imports where the process ends with its answer (S-1468): the request
 * keeps the import in the database, and the host's background job does it, a
 * part at a time (import-job-runner.ts). The routes of the Omeka S and
 * newspaper imports ask this for the organization's import when none runs in
 * their own process; a finding aid's go through the service.
 */
import { randomUUID } from "node:crypto";
import type { Queryable, SecretKeyring } from "@oculus/db";
import {
  importJobSecrets,
  insertImportJob,
  newestImportJob,
  openSecret,
  sealSecret,
  stopImportJob,
  type ImportJobKind,
  type StoredImportJob,
} from "@oculus/db/on-demand";
import type { ServiceContext } from "@oculus/service";

export type QueuedWhat = "newspaper" | "omeka";

export interface ImportQueue {
  /** Whether imports asked for here are kept for the background job, not run by this process. */
  readonly later: boolean;
  /**
   * Keeps an import; false when the organization has one waiting. `secret`
   * is sealed with the install's secret key (throws without one: `canSeal`).
   */
  add(
    context: ServiceContext,
    what: QueuedWhat,
    kind: ImportJobKind,
    input: Readonly<Record<string, unknown>>,
    secret?: string,
  ): Promise<boolean>;
  readonly canSeal: boolean;
  /** The organization's newest, waiting or ended. */
  newest(organizationId: string, what: QueuedWhat): Promise<StoredImportJob | undefined>;
  stop(job: StoredImportJob): Promise<void>;
}

const sealedFor = (id: string): string => `import job ${id}`;

export function importQueue(
  db: Queryable,
  options: { readonly later: boolean; readonly keyring?: SecretKeyring | undefined },
): ImportQueue {
  const { keyring } = options;
  return {
    later: options.later,
    canSeal: keyring !== undefined,
    add(context, what, kind, input, secret) {
      const id = randomUUID();
      if (secret !== undefined && keyring === undefined) throw new Error("no secret key");
      return insertImportJob(db, {
        id,
        organizationId: context.organizationId,
        what,
        kind,
        siteId: context.siteId ?? null,
        actor: context.actor,
        sessionId: context.sessionId ?? null,
        input,
        ...(secret === undefined || keyring === undefined
          ? {}
          : { sealed: sealSecret(keyring, Buffer.from(secret, "utf8"), sealedFor(id)) }),
      });
    },
    newest: (organizationId, what) => newestImportJob(db, organizationId as never, what),
    stop: async (job) => {
      await stopImportJob(db, job.organizationId, job.id);
    },
  };
}

/** The key sealed with a job; undefined without one, or when it can't be opened. */
export async function openJobSecret(
  db: Queryable,
  keyring: SecretKeyring | undefined,
  job: StoredImportJob,
  claim: string,
): Promise<string | undefined> {
  const kept = await importJobSecrets(db, job, claim);
  if (keyring === undefined || kept?.sealed == null) return undefined;
  return openSecret(keyring, kept.sealed, sealedFor(job.id))?.toString("utf8");
}

/** The import in this process, or the newest kept in the database when that is the later one. */
export function laterOf(
  here: { readonly startedAt: string; readonly state: string } | undefined,
  kept: StoredImportJob | undefined,
): "here" | "kept" | undefined {
  if (here?.state === "running" || kept === undefined)
    return here === undefined ? undefined : "here";
  if (kept.state === "waiting" || here === undefined) return "kept";
  return Date.parse(kept.createdAt) > Date.parse(here.startedAt) ? "kept" : "here";
}

/** Why a part ended before its import did: the time for one part was over. */
export const PART_OVER = new DOMException("The import goes on in the next part.", "AbortError");

/** One part of a kept import, as the runner gives it to the import's own code. */
export interface ImportPart {
  readonly job: StoredImportJob;
  readonly context: ServiceContext;
  /** Aborted with `PART_OVER` as its reason when the part's time is over, else to stop. */
  readonly signal: AbortSignal;
  readonly secret?: string | undefined;
  /** Something was made or read that the next part needn't do again. */
  readonly advanced: () => void;
  /** How far it is, and what a part after this one would go on from. */
  readonly note: (
    done: number,
    total: number,
    progress?: Readonly<Record<string, unknown>>,
  ) => void;
}

export type ImportPartEnd =
  | { readonly state: "rest"; readonly progress?: Readonly<Record<string, unknown>> }
  | {
      readonly state: "done" | "stopped" | "failed";
      readonly code: string | null;
      readonly result?: unknown;
      /** Whoever asked hears how it ended (never of a stop, or of a read or upload). */
      readonly tell?: boolean;
    };

export const partOver = (signal: AbortSignal): boolean => signal.reason === PART_OVER;
