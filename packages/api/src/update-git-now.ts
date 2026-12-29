/**
 * "Check now" for servers that follow a branch with the update script
 * (T-125a, D-431): asks GitHub at once, in the request, for the newest
 * commit on the branch the site follows, and says whether it is newer than
 * the commit the site runs. Nothing is downloaded or installed here: the
 * update script does that (cron, or the tab's "Update now", T-129 and
 * S-330).
 *
 * - **One GitHub request**, through `GitHubReleases.request` (HTTPS to
 *   `api.github.com` only, public addresses only, redirects checked, the
 *   optional token to the API host only), asking for the commit's SHA alone
 *   (`application/vnd.github.sha`): at most 64 bytes read, within
 *   `CHECK_NOW_TIMEOUT_MS`.
 * - **At most once a minute** for the whole server, whoever asks: the last
 *   answer is kept in a small file beside the update status
 *   (`oculus-update-check-now.json`), so the limit and the answer hold in
 *   one-request mode too, where nothing stays in memory between requests.
 *   A second ask within the minute gets the kept answer (`fresh: false`).
 * - **Read strictly**, like the status file: anything off is no answer.
 */
import { randomBytes } from "node:crypto";
import { readFile, rename, stat, writeFile } from "node:fs/promises";
import { dirname, join } from "node:path";
import { GitHubReleases, type HttpGet } from "./update-github.js";
import { readGitUpdateStatus } from "./update-git-status.js";

/** The least time between two checks that reach GitHub (1 minute). */
export const CHECK_NOW_MIN_MS = 60_000;
/** The longest a check may take (15 seconds): the person waits for it. */
export const CHECK_NOW_TIMEOUT_MS = 15_000;

/** Why GitHub gave no commit. */
export type CheckNowProblem =
  /** No answer, an address that isn't public, or a timeout. */
  | "github_unreachable"
  /** GitHub's own rate limit (403 or 429). */
  | "github_rate_limited"
  /** The repository or branch isn't there (or is private without a token). */
  | "branch_not_found"
  /** An answer that isn't a commit. */
  | "bad_answer"
  /** Another check is asking GitHub this minute: its answer shows when it comes. */
  | "checking";

/** What "Check now" found. */
export interface GitCheckNow {
  /** When GitHub was asked (UTC, whole seconds). */
  readonly checkedAt: string;
  readonly branch: string;
  /** The newest commit on the branch, or null with `problem`. */
  readonly latest: string | null;
  /** The commit the site runs (from the update status), or null when unknown. */
  readonly running: string | null;
  /** Whether `latest` is another commit than `running`; null when either is unknown. */
  readonly newer: boolean | null;
  readonly problem: CheckNowProblem | null;
}

/** The answer, and whether GitHub was asked for it just now. */
export interface GitCheckNowAnswer {
  readonly check: GitCheckNow;
  /** False: the kept answer from the last minute. */
  readonly fresh: boolean;
}

/** Where GitHub is asked: the update source's repository (and token, for a private fork). */
export interface GitHeadSource {
  readonly owner: string;
  readonly repo: string;
  readonly token?: string;
  /** Tests only: the transport. */
  readonly get?: HttpGet;
}

const COMMIT = /^[0-9a-f]{40}$/;
const BRANCH = /^[A-Za-z0-9._/-]{1,100}$/;
const ISO = /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}Z$/;
const PROBLEMS: readonly string[] = [
  "github_unreachable",
  "github_rate_limited",
  "branch_not_found",
  "bad_answer",
  "checking",
];

/** The kept answer's file, beside the update status file. */
export function gitCheckNowFile(statusFile: string): string {
  return join(dirname(statusFile), "oculus-update-check-now.json");
}

/** The kept answer read strictly, or null (none, or not one of ours). */
export async function readGitCheckNow(statusFile: string): Promise<GitCheckNow | null> {
  try {
    const file = gitCheckNowFile(statusFile);
    const info = await stat(file);
    if (!info.isFile() || info.size > 1024) return null;
    const v = JSON.parse(await readFile(file, "utf8")) as unknown;
    if (typeof v !== "object" || v === null || Array.isArray(v)) return null;
    const o = v as Record<string, unknown>;
    const keys = ["checkedAt", "branch", "latest", "running", "newer", "problem"];
    if (Object.keys(o).length !== keys.length || !keys.every((k) => k in o)) return null;
    const { checkedAt, branch, latest, running, newer, problem } = o;
    if (
      typeof checkedAt !== "string" ||
      !ISO.test(checkedAt) ||
      Number.isNaN(Date.parse(checkedAt))
    ) {
      return null;
    }
    if (typeof branch !== "string" || !BRANCH.test(branch)) return null;
    if (latest !== null && (typeof latest !== "string" || !COMMIT.test(latest))) return null;
    if (running !== null && (typeof running !== "string" || !COMMIT.test(running))) return null;
    if (newer !== null && typeof newer !== "boolean") return null;
    if (problem !== null && (typeof problem !== "string" || !PROBLEMS.includes(problem))) {
      return null;
    }
    if ((latest === null) !== (problem !== null)) return null;
    return {
      checkedAt,
      branch,
      latest,
      running,
      newer,
      problem: problem as CheckNowProblem | null,
    };
  } catch {
    return null;
  }
}

/** The newest commit on `branch`, or why there is none. */
export async function branchHead(
  source: GitHeadSource,
  branch: string,
  timeoutMs: number = CHECK_NOW_TIMEOUT_MS,
): Promise<
  { readonly commit: string } | { readonly problem: Exclude<CheckNowProblem, "checking"> }
> {
  if (!BRANCH.test(branch) || branch.includes("..")) return { problem: "branch_not_found" };
  const client = new GitHubReleases({
    owner: source.owner,
    repo: source.repo,
    ...(source.token === undefined ? {} : { token: source.token }),
    ...(source.get === undefined ? {} : { get: source.get }),
  });
  const url = new URL(
    `https://api.github.com/repos/${encodeURIComponent(source.owner)}/${encodeURIComponent(
      source.repo,
    )}/commits/${branch.split("/").map(encodeURIComponent).join("/")}`,
  );
  const controller = new AbortController();
  const timer = setTimeout(() => {
    controller.abort();
  }, timeoutMs);
  timer.unref();
  try {
    const reply = await client.request(url, "application/vnd.github.sha", controller.signal);
    try {
      if (reply.status === 403 || reply.status === 429) return { problem: "github_rate_limited" };
      if (reply.status === 404 || reply.status === 422) return { problem: "branch_not_found" };
      if (reply.status !== 200) return { problem: "github_unreachable" };
      const chunks: Buffer[] = [];
      let length = 0;
      for await (const chunk of reply.body) {
        chunks.push(chunk);
        length += chunk.length;
        if (length > 64) return { problem: "bad_answer" };
      }
      const text = Buffer.concat(chunks).toString("latin1").trim();
      return COMMIT.test(text) ? { commit: text } : { problem: "bad_answer" };
    } finally {
      reply.close();
    }
  } catch {
    return { problem: "github_unreachable" };
  } finally {
    clearTimeout(timer);
  }
}

/**
 * Checks GitHub now, unless it was asked less than `CHECK_NOW_MIN_MS` ago:
 * then the kept answer. The branch and the running commit are the update
 * status's (the branch `main` when the job hasn't run yet).
 */
export async function checkGitNow(
  statusFile: string,
  source: GitHeadSource,
  now: number = Date.now(),
): Promise<GitCheckNowAnswer> {
  const kept = await readGitCheckNow(statusFile);
  if (kept !== null) {
    const age = now - Date.parse(kept.checkedAt);
    if (age >= 0 && age < CHECK_NOW_MIN_MS) return { check: kept, fresh: false };
  }
  const status = await readGitUpdateStatus(statusFile, now);
  const branch = "branch" in status ? status.branch : "main";
  const running = "running" in status ? status.running : null;
  // Kept before asking, so requests arriving together ask GitHub once.
  const checkedAt = new Date(now).toISOString().replace(/\.\d{3}Z$/, "Z");
  const pending: GitCheckNow = {
    checkedAt,
    branch,
    latest: null,
    running,
    newer: null,
    problem: "checking",
  };
  await keep(statusFile, pending);
  const head = await branchHead(source, branch);
  const check: GitCheckNow =
    "commit" in head
      ? {
          checkedAt,
          branch,
          latest: head.commit,
          running,
          newer: running === null ? null : head.commit !== running,
          problem: null,
        }
      : { ...pending, problem: head.problem };
  await keep(statusFile, check);
  return { check, fresh: true };
}

/** Writes the answer whole: a new file, then renamed over the old one. */
async function keep(statusFile: string, check: GitCheckNow): Promise<void> {
  const file = gitCheckNowFile(statusFile);
  // Its own temporary name: two people may ask at the same moment (S-1869).
  const temp = `${file}.${randomBytes(6).toString("hex")}.next`;
  await writeFile(temp, `${JSON.stringify(check)}\n`, { mode: 0o600 });
  await rename(temp, file);
}
