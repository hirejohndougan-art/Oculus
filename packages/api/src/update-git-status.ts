/**
 * Updates by `git pull` on shared hosting (D-227, D-229): what
 * `deploy/siteground/update.sh` did last, for the admin's Updates tab.
 *
 * The script writes one small JSON file after every run (cron, every 30
 * minutes) at the path the server is given in `OCULUS_GIT_UPDATES_STATUS`:
 *
 *   { "version": 1, "checkedAt": "2026-12-02T05:00:00Z", "state": "up_to_date",
 *     "branch": "main", "running": "<40 hex>", "latest": "<40 hex>", "migrations": 0 }
 *
 * Read strictly (it is a file anything running as the hosting account could
 * write, shown to system managers): every field checked, anything else is
 * `unreadable`; at most 4 KiB. A missing file is `never_run`.
 */
import { randomBytes } from "node:crypto";
import { readFile, rename, rm, stat, writeFile } from "node:fs/promises";
import { dirname, join } from "node:path";

export const GIT_UPDATES_STATUS_ENV = "OCULUS_GIT_UPDATES_STATUS";

/** The longest the job may go without a run before the tab warns (cron runs every 30 minutes). */
export const GIT_UPDATES_STALE_MS = 2 * 60 * 60 * 1000;

const STATES = [
  "up_to_date",
  "updated",
  "held",
  "failed",
  "unreachable",
  "not_fast_forward",
  // S-188c: the newer commit's build isn't published on GitHub yet.
  "waiting_for_build",
] as const;

export type GitUpdateState = (typeof STATES)[number];

export type GitUpdateStatus =
  | { readonly state: "never_run" }
  | { readonly state: "unreadable" }
  | {
      readonly state: GitUpdateState;
      readonly checkedAt: string;
      /** No run for longer than `GIT_UPDATES_STALE_MS`. */
      readonly stale: boolean;
      readonly branch: string;
      /** The commit the site runs. */
      readonly running: string;
      /** The newest commit on the branch at the last check. */
      readonly latest: string;
      /** New migrations in `latest` (for `held`). */
      readonly migrations: number;
    };

const COMMIT = /^[0-9a-f]{40}$/;
const BRANCH = /^[A-Za-z0-9._/-]{1,100}$/;
const ISO = /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}Z$/;

/** Checks the file's parsed contents; `unreadable` for anything off. */
export function gitUpdateStatusFrom(value: unknown, now: number): GitUpdateStatus {
  const bad = { state: "unreadable" } as const;
  if (typeof value !== "object" || value === null || Array.isArray(value)) return bad;
  const v = value as Record<string, unknown>;
  const keys = ["version", "checkedAt", "state", "branch", "running", "latest", "migrations"];
  if (Object.keys(v).some((k) => !keys.includes(k))) return bad;
  if (v.version !== 1) return bad;
  const { checkedAt, state, branch, running, latest, migrations } = v;
  if (typeof checkedAt !== "string" || !ISO.test(checkedAt)) return bad;
  const at = Date.parse(checkedAt);
  if (Number.isNaN(at)) return bad;
  if (typeof state !== "string" || !(STATES as readonly string[]).includes(state)) return bad;
  if (typeof branch !== "string" || !BRANCH.test(branch)) return bad;
  if (typeof running !== "string" || !COMMIT.test(running)) return bad;
  if (typeof latest !== "string" || !COMMIT.test(latest)) return bad;
  if (typeof migrations !== "number" || !Number.isInteger(migrations)) return bad;
  if (migrations < 0 || migrations > 10_000) return bad;
  return {
    state: state as GitUpdateState,
    checkedAt,
    stale: now - at > GIT_UPDATES_STALE_MS,
    branch,
    running,
    latest,
    migrations,
  };
}

/** The status in `file`; `never_run` when there is none yet. */
export async function readGitUpdateStatus(
  file: string,
  now: number = Date.now(),
): Promise<GitUpdateStatus> {
  try {
    const info = await stat(file);
    if (!info.isFile() || info.size > 4096) return { state: "unreadable" };
    return gitUpdateStatusFrom(JSON.parse(await readFile(file, "utf8")) as unknown, now);
  } catch (error) {
    const code = (error as { code?: unknown }).code;
    return code === "ENOENT" ? { state: "never_run" } : { state: "unreadable" };
  }
}

/**
 * "Check for updates now" (T-129): a file the update script takes at its
 * next run (`--when-due`, cron every 5 minutes), beside the status file.
 * It holds only when it was asked for.
 */
export function gitUpdateRequestFile(statusFile: string): string {
  return join(dirname(statusFile), "oculus-update-request");
}

/** A request older than this is shown as no longer waiting (the job has stopped). */
const REQUEST_SHOWN_MS = 60 * 60 * 1000;

/** Leaves the request (written whole: a new file, then renamed); answers when. */
export async function requestGitUpdateCheck(
  statusFile: string,
  now: number = Date.now(),
  /**
   * A second line: `backup`, back up the database before switching (S-365);
   * `check`, only look, installing nothing (S-3130).
   */
  options: { readonly backup?: boolean; readonly check?: boolean } = {},
): Promise<string> {
  const at = new Date(now).toISOString().replace(/\.\d{3}Z$/, "Z");
  const file = gitUpdateRequestFile(statusFile);
  // Its own temporary name: two people may ask at the same moment (S-1869).
  const temp = `${file}.${randomBytes(6).toString("hex")}.next`;
  const second = options.check === true ? "check\n" : options.backup === true ? "backup\n" : "";
  await writeFile(temp, `${at}\n${second}`, { mode: 0o600 });
  await rename(temp, file);
  return at;
}

/** What was asked for that the script hasn't taken yet, and when, or `null`. */
export async function readGitUpdateRequest(
  statusFile: string,
  now: number = Date.now(),
): Promise<{ readonly at: string; readonly check: boolean } | null> {
  try {
    const file = gitUpdateRequestFile(statusFile);
    const info = await stat(file);
    if (!info.isFile() || info.size > 64) return null;
    const lines = (await readFile(file, "utf8")).split("\n");
    const at = (lines[0] ?? "").trim();
    if (!ISO.test(at) || Number.isNaN(Date.parse(at))) return null;
    if (now - Date.parse(at) > REQUEST_SHOWN_MS) return null;
    return { at, check: lines[1] === "check" };
  } catch {
    return null;
  }
}

/** There while every update waits for a system manager (S-3130; update.sh reads it). */
export function askFirstFile(statusFile: string): string {
  return join(dirname(statusFile), "oculus-update-ask-first");
}

/** Whether updates without database changes install by themselves. */
export async function updatesInstallThemselves(statusFile: string): Promise<boolean> {
  return await stat(askFirstFile(statusFile)).then(
    () => false,
    () => true,
  );
}

export async function setUpdatesInstallThemselves(
  statusFile: string,
  enabled: boolean,
): Promise<void> {
  if (enabled) await rm(askFirstFile(statusFile), { force: true });
  else await writeFile(askFirstFile(statusFile), "", { mode: 0o600 });
}

/** Where to look when the update job has stopped (deploy/siteground/README.md). */
export const CRON_FIX =
  "Check your host's scheduled jobs (cron) for the one that runs update.sh --when-due every 5 minutes, and read ~/oculus-update.log.";

/**
 * The update job as one of Oculus's checks on itself (T-127, the Problems
 * screen): fine while it runs and the site is on the newest commit; failing,
 * with the fix, when it has stopped, can't be read, couldn't update, or an
 * update with database changes waits for a person.
 */
export function gitUpdateSelfCheck(status: GitUpdateStatus): {
  readonly check: string;
  readonly ok: boolean;
  readonly detail: string;
} {
  const check = "updates from GitHub";
  switch (status.state) {
    case "never_run":
      return {
        check,
        ok: false,
        detail: `The update job hasn't run yet, so this site doesn't update itself. ${CRON_FIX}`,
      };
    case "unreadable":
      return {
        check,
        ok: false,
        detail: `The update job's status file (${GIT_UPDATES_STATUS_ENV}) can't be read. Run the job once by hand and read ~/oculus-update.log.`,
      };
    default:
      break;
  }
  if (status.stale) {
    return {
      check,
      ok: false,
      detail: `The update job hasn't run since ${status.checkedAt}, so this site has stopped updating itself. ${CRON_FIX}`,
    };
  }
  switch (status.state) {
    case "held":
      return {
        check,
        // One that only waits to be chosen (S-3130) is no fault.
        ok: status.migrations === 0,
        detail: "An update is ready. Install it in System settings > Updates.",
      };
    case "failed":
      return {
        check,
        ok: false,
        detail:
          "The last update didn't build, so the site stayed on its version. Read ~/oculus-update.log.",
      };
    case "unreachable":
      return {
        check,
        ok: false,
        detail:
          "The update job couldn't reach GitHub at its last run. It tries again in half an hour; if this lasts, read ~/oculus-update.log.",
      };
    case "waiting_for_build":
      return {
        check,
        ok: true,
        detail: `A newer version (${status.latest.slice(0, 8)}) is being built on GitHub; the update job installs it when its build is published, or builds it here after 30 minutes.`,
      };
    case "not_fast_forward":
      return {
        check,
        ok: false,
        detail: `The ${status.branch} branch's history was rewritten, so nothing was updated. A person must look: read ~/oculus-update.log.`,
      };
    default:
      return {
        check,
        ok: true,
        detail: `The update job last ran at ${status.checkedAt}; the site runs the newest commit on ${status.branch}.`,
      };
  }
}
