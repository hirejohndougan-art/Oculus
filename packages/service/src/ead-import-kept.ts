/**
 * Finding aids kept for the host's background job (S-1468): where the
 * process that takes the file ends with its answer, the import can't go on in
 * its memory (ead-import-jobs.ts), so the file waits in the database and the
 * background job imports it, all or nothing as ever. Loaded on demand. Read,
 * and stopped, only by the person who started it, as the ones in memory.
 */
import { randomUUID } from "node:crypto";
import type { OrganizationId } from "@oculus/core";
import type { Queryable } from "@oculus/db";
import {
  importJobsOf,
  insertImportJob,
  newestImportJob,
  stopImportJob,
  type StoredImportJob,
} from "@oculus/db/on-demand";
import type { EadImportJobStatus } from "./ead-import-jobs.js";
import type { CheckedImportInput, EadImportStage } from "./ead-import.js";

interface Who {
  readonly organizationId: OrganizationId;
  readonly actor: string;
}

/** What the background job needs again, beside the file itself. */
const KEPT_KEYS = [
  "fileName",
  "from",
  "templateKey",
  "identifierType",
  "fillMissing",
  "asCopy",
  "sessionId",
] as const;

const viewOf = (job: StoredImportJob): EadImportJobStatus => {
  const ended = job.result as Partial<Pick<EadImportJobStatus, "result" | "issues">> | null;
  const waiting = job.state === "waiting";
  return Object.freeze({
    jobId: job.id,
    siteId: job.siteId,
    fileName: String(job.input.fileName),
    state: job.state === "waiting" ? "running" : job.state === "stopped" ? "cancelled" : job.state,
    stage: waiting
      ? job.working
        ? ((job.progress.stage as EadImportStage | undefined) ?? "queued")
        : "queued"
      : "finished",
    made: job.done,
    total: job.total,
    startedAt: job.createdAt,
    finishedAt: job.finishedAt,
    result: ended?.result ?? null,
    issues: ended?.issues ?? null,
    stopping: waiting && job.stopping,
    background: true,
  });
};

/** Whether the organization has one waiting or at work. */
export async function keptEadWaits(tx: Queryable, organizationId: OrganizationId) {
  return (await newestImportJob(tx, organizationId, "ead"))?.state === "waiting";
}

/** Keeps a checked file for the background job; its ID, or undefined when one waits already. */
export async function keepEadImport(
  tx: Queryable,
  who: Who & { readonly siteId: string | null },
  checked: CheckedImportInput,
): Promise<string | undefined> {
  const id = randomUUID();
  const input = Object.fromEntries(
    KEPT_KEYS.flatMap((key) => (checked[key] === undefined ? [] : [[key, checked[key]]])),
  );
  const kept = await insertImportJob(tx, {
    id,
    organizationId: who.organizationId,
    what: "ead",
    kind: "import",
    siteId: who.siteId,
    actor: who.actor,
    sessionId: checked.sessionId ?? null,
    input,
    content: checked.content,
  });
  return kept ? id : undefined;
}

/** The person's own, waiting or ended within the hour, newest first. */
export async function keptEadImports(
  tx: Queryable,
  who: Who,
): Promise<readonly EadImportJobStatus[]> {
  return (await importJobsOf(tx, who.organizationId, "ead", who.actor)).map(viewOf);
}

/** Asks the person's own import to stop; as it is then, or undefined when it isn't theirs. */
export async function stopKeptEadImport(
  tx: Queryable,
  who: Who,
  id: string,
): Promise<EadImportJobStatus | undefined> {
  const mine = async () =>
    (await importJobsOf(tx, who.organizationId, "ead", who.actor)).find((j) => j.id === id);
  if ((await mine()) === undefined) return undefined;
  await stopImportJob(tx, who.organizationId, id);
  const now = await mine();
  return now === undefined ? undefined : viewOf(now);
}
