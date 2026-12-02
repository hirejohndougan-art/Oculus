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
import { readFile, stat } from "node:fs/promises";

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
