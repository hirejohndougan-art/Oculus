/**
 * T-127b: system managers are emailed once a day while the update job has
 * stopped (the Problems screen's "updates from GitHub" check of T-127a
 * failing because the job never ran, its status file can't be read, or it
 * hasn't run for two hours), with the same fix. A failure that is not a
 * stopped job (an update with database changes waiting, a build that failed,
 * GitHub unreachable at the last run) sends nothing: `held` waits for a
 * person by design, and the others are tried again by the job itself.
 *
 * T-127: on one-request hosting the host's cron runs Oculus's own jobs too,
 * so each of its short runs looks once (cgi-cron.ts), and, since both jobs
 * may have stopped together, so does a system manager's own visit to the
 * admin (`GET /api/system/update/notice`), which also shows the warning.
 *
 * When the last email went is kept in a small file beside the status file, so
 * a restart or a second process doesn't send a second one the same day. The
 * timer doesn't keep the process alive; failures are logged by class only.
 */
import { readFile, rename, stat, writeFile } from "node:fs/promises";
import { dirname, join } from "node:path";
import { readGitUpdateStatus, type GitUpdateStatus } from "./update-git-status.js";
import type { UpdateJobStoppedMailInput } from "./mail-messages.js";
import { redactedError, type ApiLogRecord } from "./staff-api.js";

/** At most one email in this long. */
export const UPDATE_JOB_NOTICE_EVERY_MS = 24 * 60 * 60 * 1000;

/** Default: the first look 30 minutes after the start, then every hour. */
export const UPDATE_JOB_NOTICE_FIRST_AFTER_MS = 30 * 60 * 1000;
export const UPDATE_JOB_NOTICE_CHECK_EVERY_MS = 60 * 60 * 1000;

/** Why the job counts as stopped, or `null` (it runs, or the failure isn't a stopped job). */
export function stoppedJobReason(
  status: GitUpdateStatus,
): UpdateJobStoppedMailInput["reason"] | null {
  switch (status.state) {
    case "never_run":
    case "unreadable":
      return status.state;
    default:
      return "stale" in status && status.stale ? "stale" : null;
  }
}

/** The stopped job as the admin shows it above every screen (T-127), or `null`. */
export async function stoppedJob(
  statusFile: string,
  now: number = Date.now(),
): Promise<{
  readonly reason: UpdateJobStoppedMailInput["reason"];
  /** The job's last run, for `stale`. */
  readonly lastRun: string | null;
} | null> {
  const status = await readGitUpdateStatus(statusFile, now);
  const reason = stoppedJobReason(status);
  if (reason === null) return null;
  return { reason, lastRun: "checkedAt" in status ? status.checkedAt : null };
}

export function updateJobNoticeFile(statusFile: string): string {
  return join(dirname(statusFile), "oculus-update-stopped-notice");
}

async function lastSent(file: string): Promise<number | null> {
  try {
    const info = await stat(file);
    if (!info.isFile() || info.size > 64) return null;
    const at = Date.parse((await readFile(file, "utf8")).trim());
    return Number.isNaN(at) ? null : at;
  } catch {
    return null;
  }
}

export interface UpdateJobNoticeOptions {
  readonly statusFile: string;
  /** The active system managers' addresses. */
  readonly recipients: () => Promise<readonly string[]>;
  readonly deliver: (message: UpdateJobStoppedMailInput) => Promise<void>;
  readonly log: (record: ApiLogRecord) => void;
  readonly now?: () => number;
}

/** One look: sends the day's email when due; answers how many addresses it went to. */
export async function sendUpdateJobNotice(options: UpdateJobNoticeOptions): Promise<number> {
  const now = (options.now ?? Date.now)();
  const status = await readGitUpdateStatus(options.statusFile, now);
  const reason = stoppedJobReason(status);
  if (reason === null) return 0;
  const file = updateJobNoticeFile(options.statusFile);
  const last = await lastSent(file);
  if (last !== null && now - last < UPDATE_JOB_NOTICE_EVERY_MS && now >= last) return 0;
  const emails = await options.recipients();
  if (emails.length === 0) return 0;
  // Marked before sending: a failure to send is not tried again for a day.
  await writeFile(`${file}.next`, `${new Date(now).toISOString()}\n`, { mode: 0o600 });
  await rename(`${file}.next`, file);
  const lastRun =
    "checkedAt" in status ? new Date(Date.parse(status.checkedAt)).toISOString() : undefined;
  let sent = 0;
  for (const email of emails) {
    try {
      await options.deliver({ email, reason, ...(lastRun === undefined ? {} : { lastRun }) });
      sent += 1;
    } catch (error) {
      options.log({
        event: "service_error",
        operation: "updateJobNotice",
        ...redactedError(error),
      });
    }
  }
  return sent;
}

export interface UpdateJobNoticeRunner {
  stop(): Promise<void>;
}

export function startUpdateJobNotice(
  options: UpdateJobNoticeOptions & {
    readonly firstAfterMs?: number;
    readonly everyMs?: number;
  },
): UpdateJobNoticeRunner {
  let running: Promise<void> = Promise.resolve();
  let busy = false;
  let stopped = false;
  const once = (): void => {
    if (stopped || busy) return;
    busy = true;
    running = sendUpdateJobNotice(options)
      .then(() => undefined)
      .catch((error: unknown) => {
        try {
          options.log({
            event: "service_error",
            operation: "updateJobNotice",
            ...redactedError(error),
          });
        } catch {
          // Logging can't stop the runner.
        }
      })
      .finally(() => {
        busy = false;
      });
  };
  const first = setTimeout(once, options.firstAfterMs ?? UPDATE_JOB_NOTICE_FIRST_AFTER_MS);
  first.unref();
  const every = setInterval(once, options.everyMs ?? UPDATE_JOB_NOTICE_CHECK_EVERY_MS);
  every.unref();
  return {
    async stop() {
      stopped = true;
      clearTimeout(first);
      clearInterval(every);
      await running;
    },
  };
}
