/**
 * The background job's side of long imports kept in the database (S-1468):
 * finding aids, newspaper batches and the Omeka S import asked for where the
 * process ends with its answer.
 *
 * Run by the cron run on shared hosting (cgi-cron.ts waits for the part it
 * began) or a timer in a server that stays up; never inside a web request.
 * Each look takes the job whose turn it is and does one part of it, about
 * `IMPORT_PART_MS` long, through the import's own code, as the person who
 * asked, then lets it go; the next look goes on from the progress kept. A
 * part cut off by the host is taken up again when its hold runs out.
 *
 * - A part never ends before something in it was done, or a site as large as
 *   the time to look through it would never get further; but not past
 *   `LONGEST_PARTS` times its length.
 * - A finding aid is all or nothing, so it is one part however long, as a
 *   backup is; an export's ZIP is unpacked again from its start.
 * - `IMPORT_JOB_TRIES` parts in a row that got nowhere (the host ended each)
 *   end the job as failed (`cut_off`), which its owner is told.
 */
import { randomUUID } from "node:crypto";
import { issue, type SiteId } from "@oculus/core";
import type { Database, SecretKeyring } from "@oculus/db";
import {
  claimImportJob,
  endImportJob,
  importJobSecrets,
  IMPORT_JOB_TRIES,
  noteImportJob,
  type StoredImportJob,
} from "@oculus/db/on-demand";
import {
  MAX_EAD_JOB_UNITS,
  type FileStore,
  type RecordService,
  type ServiceContext,
} from "@oculus/service";
import { importQueue, openJobSecret, PART_OVER, type ImportPartEnd } from "./import-queue.js";
import type { OmekaImportsOptions } from "./omeka-import-jobs.js";
import { redactedError, type ApiLogRecord } from "./staff-api.js";

/** About how long one part takes. */
export const IMPORT_PART_MS = 4 * 60_000;
/** A part that got nowhere is let go after this many times as long. */
const LONGEST_PARTS = 4;
/** How often a part at work says so, and asks whether it is to stop. */
export const IMPORT_NOTE_MS = 5_000;

export interface ImportRunnerOptions {
  readonly db: Database;
  readonly service: RecordService;
  readonly files: FileStore | undefined;
  readonly keyring: SecretKeyring | undefined;
  /** The import folders, undefined when not set up. */
  readonly omekaDir: string | undefined;
  readonly newspaperDir: string | undefined;
  /** The job logger: `service_error` records go to the Problems list. */
  readonly log: (record: ApiLogRecord) => void;
  readonly partMs?: number;
  readonly noteMs?: number;
  /** For tests: the Omeka S reader. */
  readonly read?: OmekaImportsOptions["read"];
}

const runningParts = new Set<Promise<unknown>>();

/** Resolves when no part begun by this process is still at work. */
export async function importPartsIdle(): Promise<void> {
  while (runningParts.size > 0) await Promise.allSettled([...runningParts]);
}

/** Does one part of the next job; the job, or undefined when none waits. Never throws. */
export async function runImportPart(
  options: ImportRunnerOptions,
  /** Aborted when the server closes: the part ends where it is. */
  closing: AbortSignal = new AbortController().signal,
): Promise<StoredImportJob | undefined> {
  const { db, log } = options;
  const failed = (error: unknown): void => {
    log({ event: "service_error", operation: "importJob", ...redactedError(error) });
  };
  const claim = randomUUID();
  try {
    const job = await claimImportJob(db, claim);
    if (job === undefined) return undefined;
    await part(options, job, claim, closing).catch(failed);
    return job;
  } catch (error) {
    failed(error);
    return undefined;
  }
}

async function part(
  options: ImportRunnerOptions,
  job: StoredImportJob,
  claim: string,
  closing: AbortSignal,
): Promise<void> {
  const { db, service, log } = options;
  const partMs = options.partMs ?? IMPORT_PART_MS;
  const context: ServiceContext = {
    organizationId: job.organizationId,
    actor: job.actor,
    siteId: job.siteId as SiteId | null,
    ...(job.sessionId === null
      ? {}
      : { sessionId: job.sessionId as NonNullable<ServiceContext["sessionId"]> }),
  };
  const stop = new AbortController();
  const over = (): void => {
    stop.abort(PART_OVER);
  };
  const now = {
    done: job.done,
    total: job.total,
    progress: undefined as Readonly<Record<string, unknown>> | undefined,
    advanced: false,
    stopping: job.stopping,
    lost: false,
  };
  if (closing.aborted) over();
  else closing.addEventListener("abort", over, { once: true });
  if (job.stopping) stop.abort();

  // Said one after another, never two at once; one that failed stops none after it (S-2043).
  let saying: Promise<unknown> = Promise.resolve();
  const say = (rest = false): Promise<unknown> =>
    (saying = saying
      .catch(() => undefined)
      .then(async () => {
        const { done, total, progress, advanced } = now;
        const held = await noteImportJob(
          db,
          job,
          claim,
          { done, total, progress },
          { rest, advanced },
        );
        if (held === undefined) {
          // Another part has it, or it ended: nothing more is this one's to do.
          now.lost = true;
          stop.abort();
        } else if (held.stopping) {
          now.stopping = true;
          stop.abort();
        }
      }));
  const from = Date.now();
  const longest = Math.max(60_000, LONGEST_PARTS * partMs);
  const timer = setInterval(() => {
    const spent = Date.now() - from;
    if (job.what !== "ead" && spent > partMs && (now.advanced || spent > longest)) {
      over();
    }
    say().catch((error: unknown) => {
      log({ event: "service_error", operation: "importJob", ...redactedError(error) });
    });
  }, options.noteMs ?? IMPORT_NOTE_MS);
  timer.unref();
  let end: ImportPartEnd;
  try {
    end =
      job.tries > IMPORT_JOB_TRIES
        ? await cutOff(job)
        : job.what === "ead"
          ? await findingAid(options, job, claim, context, stop.signal, now)
          : await folderImport(options, job, claim, context, stop.signal, now);
  } catch (error) {
    log({ event: "service_error", operation: "importJob", ...redactedError(error) });
    end = { state: "failed", code: "internal_error", tell: job.what !== "ead" };
  } finally {
    clearInterval(timer);
    closing.removeEventListener("abort", over);
    await saying.catch(() => undefined);
  }
  if (now.lost) return;
  if (end.state === "rest") {
    now.progress = end.progress ?? now.progress;
    // Asked to stop just as its time was over: the next look ends it.
    await say(true);
    return;
  }
  await noteImportJob(db, job, claim, { done: now.done, total: now.total });
  if (!(await endImportJob(db, job, claim, end))) return;
  if (end.tell === true && job.what !== "ead") {
    await service.noteImport(context, { what: job.what, ok: end.state === "done" });
  }
}

/** The host ended every part before it got anywhere. */
async function cutOff(job: StoredImportJob): Promise<ImportPartEnd> {
  return Promise.resolve({
    state: "failed",
    code: "cut_off",
    tell: true,
    ...(job.what === "ead"
      ? {
          result: {
            issues: [
              issue(
                [],
                "cut_off",
                "The web host stopped this import each time before it was done, and nothing was made. Import a smaller file.",
              ),
            ],
          },
        }
      : {}),
  });
}

interface Now {
  done: number;
  total: number;
  progress: Readonly<Record<string, unknown>> | undefined;
  advanced: boolean;
}

/** A finding aid, whole: the service imports it and tells its owner. */
async function findingAid(
  { db, service }: ImportRunnerOptions,
  job: StoredImportJob,
  claim: string,
  context: ServiceContext,
  signal: AbortSignal,
  now: Now,
): Promise<ImportPartEnd> {
  const kept = await importJobSecrets(db, job, claim);
  if (kept?.content == null) throw new Error("A kept finding aid has no file.");
  const done = await service.runKeptEadImport(
    context,
    { ...job.input, content: kept.content },
    {
      maxUnits: MAX_EAD_JOB_UNITS,
      stage: (stage) => {
        now.progress = { stage };
      },
      progress: (made, total) => {
        now.done = made;
        now.total = total;
      },
      cancelled: () => signal.aborted,
    },
  );
  if (done.ok) return { state: "done", code: null, result: { result: done.value } };
  const { issues } = done;
  if (!issues.some((i) => i.code === "cancelled")) {
    return { state: "failed", code: issues[0]?.code ?? "refused", result: { issues } };
  }
  // The server closed in the middle of it: nothing was made, and the next look starts it again.
  return signal.reason === PART_OVER
    ? { state: "rest", progress: {} }
    : { state: "stopped", code: null, result: { issues } };
}

/** One part of an import that works in a folder on the server. */
async function folderImport(
  options: ImportRunnerOptions,
  job: StoredImportJob,
  claim: string,
  context: ServiceContext,
  signal: AbortSignal,
  now: Now,
): Promise<ImportPartEnd> {
  const { db, service, files, keyring, log } = options;
  if (files === undefined && job.kind === "import") {
    return { state: "failed", code: "files_unavailable", tell: true };
  }
  // A read or an upload stores nothing here, so it goes without.
  const store =
    files ??
    ({
      receive: () => Promise.reject(new Error("files_unavailable")),
      discard: () => Promise.resolve(),
    } satisfies Pick<FileStore, "receive" | "discard">);
  const queue = importQueue(db, { later: true, keyring });
  const imports =
    job.what === "omeka"
      ? (await import("./omeka-import-jobs.js")).omekaImports({
          root: options.omekaDir,
          service,
          files: store,
          queue,
          ...(options.read === undefined ? {} : { read: options.read }),
        })
      : (await import("./newspaper-import-api.js")).newspaperImports({
          root: options.newspaperDir,
          service,
          files: store,
          queue,
          log: (error) => {
            log({ event: "service_error", operation: "newspaperImport", ...redactedError(error) });
          },
        });
  return imports.runPart({
    job,
    context,
    signal,
    secret: await openJobSecret(db, keyring, job, claim),
    advanced: () => {
      now.advanced = true;
    },
    note: (done, total, progress) => {
      now.done = done;
      now.total = total;
      if (progress !== undefined) now.progress = progress;
    },
  });
}

export interface ImportJobRunner {
  /** Stops the timer and ends the part at work where it is. */
  stop(): void;
}

/** Looks `firstAfterMs` after the start, then every `everyMs`, one part at a time. */
export function startImportJobs(
  options: ImportRunnerOptions & { readonly firstAfterMs: number; readonly everyMs: number },
): ImportJobRunner {
  const closing = new AbortController();
  let looking = false;
  const look = async (): Promise<void> => {
    if (looking || closing.signal.aborted) return;
    looking = true;
    const work = runImportPart(options, closing.signal);
    runningParts.add(work);
    try {
      await work;
    } finally {
      runningParts.delete(work);
      looking = false;
    }
  };
  const first = setTimeout(() => void look(), options.firstAfterMs);
  first.unref();
  const every = setInterval(() => void look(), options.everyMs);
  every.unref();
  return {
    stop() {
      clearTimeout(first);
      clearInterval(every);
      closing.abort();
    },
  };
}
