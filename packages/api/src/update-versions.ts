/**
 * S-330 (D-349): what the Updates tab says about versions on shared hosting,
 * in words a person reads, not only commit hashes.
 *
 * - **The website's version** is the date and time (UTC) of the commit it was
 *   built from, `2026.12.07.1620`: readable, in order, and the same on every
 *   install of that commit. The commit's first 8 characters stay beside it.
 * - **The database's version** is the number of the newest migration the
 *   code brings (`0351_volunteers.sql` is database version 351): a database
 *   update changes it, a code-only update doesn't.
 * - **What an update brings**: the roadmap tasks marked done between the
 *   running commit and the available one (`docs/ROADMAP.md`'s `[x]` lines
 *   that weren't `[x]` before), each as its ID and title, at most 40.
 *
 * update.sh runs `node update-versions.js --repo DIR --running C --latest C
 * --status FILE` after each run whose versions changed (from the running
 * copy); it writes `oculus-update-versions.json` beside the status file
 * (0600). The server reads that file strictly: every field checked, anything
 * else ignored. Git runs with fixed arguments (commits checked as 40 hex
 * characters), never through a shell.
 */
import { execFile } from "node:child_process";
import { randomBytes } from "node:crypto";
import { lstat, open, readFile, rename, writeFile } from "node:fs/promises";
import { runAsCommand } from "./with-env.js";
import { dirname, join } from "node:path";

export const VERSIONS_FILE = "oculus-update-versions.json";
/** The most roadmap changes listed. */
export const MAX_CHANGES = 200;
/** The longest title shown. */
export const MAX_TITLE = 160;

const COMMIT = /^[0-9a-f]{40}$/;
const ISO = /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}Z$/;
const VERSION = /^\d{4}\.\d{2}\.\d{2}\.\d{4}$/;
const TASK_ID = /^[A-Z]{1,3}-\d{1,4}[a-z0-9]{0,6}$/;

export interface VersionInfo {
  readonly commit: string;
  /** `YYYY.MM.DD.HHMM`, the commit's time in UTC. */
  readonly version: string;
  /** The newest migration's number; `null` when the copy has none. */
  readonly database: number | null;
}

export interface UpdateVersions {
  readonly at: string;
  readonly running: VersionInfo;
  readonly latest: VersionInfo;
  /** New migrations between the two. */
  readonly databaseChanges: number;
  readonly changes: readonly { readonly id: string; readonly title: string }[];
  /** Changes past `MAX_CHANGES`, not listed. */
  readonly more: number;
}

export const versionsFile = (statusFile: string): string =>
  join(dirname(statusFile), VERSIONS_FILE);

/** `2026-12-07T16:20:31Z` (or with an offset) → `2026.12.07.1620`, in UTC. */
export function versionLabel(date: string): string | null {
  const ms = Date.parse(date);
  if (Number.isNaN(ms)) return null;
  const d = new Date(ms);
  const two = (n: number) => String(n).padStart(2, "0");
  return `${String(d.getUTCFullYear())}.${two(d.getUTCMonth() + 1)}.${two(d.getUTCDate())}.${two(d.getUTCHours())}${two(d.getUTCMinutes())}`;
}

/** The newest migration's number from file names (`0351_x.sql` → 351). */
export function databaseVersion(names: readonly string[]): number | null {
  let best: number | null = null;
  for (const name of names) {
    const m = /(?:^|\/)(\d{4})_[a-z0-9_]+\.sql$/.exec(name);
    if (m?.[1] !== undefined) {
      const n = Number(m[1]);
      if (best === null || n > best) best = n;
    }
  }
  return best;
}

/** A roadmap line's ID and plain title, or `null` when it isn't a task line. */
export function taskOf(line: string): { id: string; title: string } | null {
  const m = /^\s*- \[x\] ([A-Z]{1,3}-\d{1,4}[a-z0-9]{0,6})\b(.*)$/.exec(line);
  if (m?.[1] === undefined || m[2] === undefined) return null;
  // The title is the first bold part that isn't a label ("**For John:**").
  let title = "";
  for (const bold of m[2].matchAll(/\*\*(.+?)\*\*/g)) {
    const text = (bold[1] ?? "").trim();
    if (text === "" || text.endsWith(":")) continue;
    title = text;
    break;
  }
  // Lines written since late December carry no bold title: what was done, in
  // plain words, follows how it was merged ("MERGED, NOT REVIEWED (…): …").
  if (title === "")
    title = /^ (?:MERGED|DONE)\b[^(:]*(?:\([^)]*\))?\s*:\s*(.+)$/.exec(m[2])?.[1] ?? "";
  title = title
    .replace(/^HIGH PRIORITY(?: \([^)]*\))?\.?\s*/i, "")
    .replace(/^\(needs John\)\s*/i, "")
    .replace(/`/g, "")
    .replace(/\[([^\]]*)\]\([^)]*\)/g, "$1")
    // eslint-disable-next-line no-control-regex
    .replace(/[\u0000-\u001f\u007f]/g, " ")
    .replace(/\s+/g, " ")
    .trim();
  if (title === "") return null;
  title = title.charAt(0).toUpperCase() + title.slice(1);
  if (title.length > MAX_TITLE) title = `${title.slice(0, MAX_TITLE - 1).trimEnd()}…`;
  return { id: m[1], title };
}

/**
 * The tasks a roadmap diff (`git diff -U0 A B -- docs/ROADMAP*.md`) marks
 * done: `[x]` lines added whose ID had no `[x]` line removed.
 */
export function changesFromRoadmapDiff(diff: string): {
  changes: { id: string; title: string }[];
  more: number;
} {
  const doneBefore = new Set<string>();
  const added: { id: string; title: string }[] = [];
  for (const line of diff.split("\n")) {
    if (line.startsWith("---") || line.startsWith("+++")) continue;
    if (line.startsWith("-")) {
      const t = taskOf(line.slice(1));
      if (t !== null) doneBefore.add(t.id);
    } else if (line.startsWith("+")) {
      const t = taskOf(line.slice(1));
      if (t !== null) added.push(t);
    }
  }
  const seen = new Set<string>();
  const all = added.filter((t) => {
    if (doneBefore.has(t.id) || seen.has(t.id)) return false;
    seen.add(t.id);
    return true;
  });
  return { changes: all.slice(0, MAX_CHANGES), more: Math.max(0, all.length - MAX_CHANGES) };
}

function git(repo: string, args: readonly string[], maxBuffer = 8 * 1024 * 1024): Promise<string> {
  return new Promise((resolve, reject) => {
    execFile(
      "git",
      ["-C", repo, ...args],
      { encoding: "utf8", maxBuffer, timeout: 60_000, env: { ...process.env, GIT_PAGER: "cat" } },
      (error, stdout) => {
        if (error) reject(new Error(error.message));
        else resolve(stdout);
      },
    );
  });
}

async function infoOf(repo: string, commit: string): Promise<VersionInfo> {
  const date = (await git(repo, ["show", "-s", "--format=%cI", commit])).trim();
  const files = await git(repo, [
    "ls-tree",
    "--name-only",
    `${commit}:packages/db/migrations`,
  ]).catch(() => "");
  return {
    commit,
    version: versionLabel(date) ?? "",
    database: databaseVersion(files.split("\n")),
  };
}

/** The roadmap's changes, finished tasks moved to their own file included. */
function roadmapDiff(repo: string, from: string, to: string): Promise<string> {
  return git(repo, [
    "diff",
    "-U0",
    from,
    to,
    "--",
    "docs/ROADMAP.md",
    "docs/ROADMAP-DONE.md",
  ]).catch(() => "");
}

/** Works out the versions and what the update brings, from the repository. */
export async function collectVersions(
  repo: string,
  running: string,
  latest: string,
  now: number = Date.now(),
): Promise<UpdateVersions> {
  if (!COMMIT.test(running) || !COMMIT.test(latest)) throw new TypeError("bad commit");
  const runningInfo = await infoOf(repo, running);
  const latestInfo = running === latest ? runningInfo : await infoOf(repo, latest);
  let changes: { id: string; title: string }[] = [];
  let more = 0;
  let databaseChanges = 0;
  if (running !== latest) {
    ({ changes, more } = changesFromRoadmapDiff(await roadmapDiff(repo, running, latest)));
    const added = await git(repo, [
      "diff",
      "--name-only",
      "--diff-filter=A",
      running,
      latest,
      "--",
      "packages/db/migrations",
    ]).catch(() => "");
    databaseChanges = added.split("\n").filter((l) => l.endsWith(".sql")).length;
  }
  return {
    at: new Date(now).toISOString().replace(/\.\d{3}Z$/, "Z"),
    running: runningInfo,
    latest: latestInfo,
    databaseChanges,
    changes,
    more,
  };
}

function infoFrom(value: unknown): VersionInfo | null {
  if (typeof value !== "object" || value === null || Array.isArray(value)) return null;
  const v = value as Record<string, unknown>;
  if (Object.keys(v).some((k) => !["commit", "version", "database"].includes(k))) return null;
  const { commit, version, database } = v;
  if (typeof commit !== "string" || !COMMIT.test(commit)) return null;
  if (typeof version !== "string" || !VERSION.test(version)) return null;
  if (
    database !== null &&
    (typeof database !== "number" || !Number.isInteger(database) || database < 0 || database > 9999)
  ) {
    return null;
  }
  return { commit, version, database };
}

/** A list of changes read strictly; `null` for anything off. */
function changesFrom(changes: unknown, most: number): { id: string; title: string }[] | null {
  if (!Array.isArray(changes) || changes.length > most) return null;
  const list: { id: string; title: string }[] = [];
  for (const entry of changes as unknown[]) {
    if (typeof entry !== "object" || entry === null || Array.isArray(entry)) return null;
    const e = entry as Record<string, unknown>;
    if (Object.keys(e).some((k) => k !== "id" && k !== "title")) return null;
    if (typeof e.id !== "string" || !TASK_ID.test(e.id)) return null;
    if (typeof e.title !== "string" || e.title === "" || e.title.length > MAX_TITLE) return null;
    // eslint-disable-next-line no-control-regex
    if (/[\u0000-\u001f\u007f]/.test(e.title)) return null;
    list.push({ id: e.id, title: e.title });
  }
  return list;
}

/** Checks the versions file's parsed contents; `null` for anything off. */
export function updateVersionsFrom(value: unknown): UpdateVersions | null {
  if (typeof value !== "object" || value === null || Array.isArray(value)) return null;
  const v = value as Record<string, unknown>;
  const keys = ["version", "at", "running", "latest", "databaseChanges", "changes", "more"];
  if (Object.keys(v).some((k) => !keys.includes(k))) return null;
  if (v.version !== 1) return null;
  if (typeof v.at !== "string" || !ISO.test(v.at) || Number.isNaN(Date.parse(v.at))) return null;
  const running = infoFrom(v.running);
  const latest = infoFrom(v.latest);
  if (running === null || latest === null) return null;
  const { databaseChanges, more, changes } = v;
  for (const n of [databaseChanges, more]) {
    if (typeof n !== "number" || !Number.isInteger(n) || n < 0 || n > 10_000) return null;
  }
  const list = changesFrom(changes, MAX_CHANGES);
  if (list === null) return null;
  return {
    at: v.at,
    running,
    latest,
    databaseChanges: databaseChanges as number,
    changes: list,
    more: more as number,
  };
}

/** The versions file, or `null` (none yet, or unreadable). */
export async function readUpdateVersions(statusFile: string): Promise<UpdateVersions | null> {
  const file = versionsFile(statusFile);
  try {
    const info = await lstat(file);
    if (!info.isFile() || info.size > 64 * 1024) return null;
    return updateVersionsFrom(JSON.parse(await readFile(file, "utf8")) as unknown);
  } catch {
    return null;
  }
}

/** `node update-versions.js --repo DIR --running C --latest C --status FILE`. */
export async function runVersionsCli(args: readonly string[]): Promise<number> {
  const value = (name: string) => {
    const at = args.indexOf(name);
    return at < 0 ? undefined : args[at + 1];
  };
  const repo = value("--repo");
  const running = value("--running");
  const latest = value("--latest");
  const status = value("--status");
  if (
    repo === undefined ||
    status === undefined ||
    running === undefined ||
    latest === undefined ||
    !COMMIT.test(running) ||
    !COMMIT.test(latest)
  ) {
    console.error("Usage: update-versions.js --repo DIR --running C --latest C --status FILE");
    return 2;
  }
  const versions = await collectVersions(repo, running, latest);
  const file = versionsFile(status);
  await writeFile(`${file}.next`, `${JSON.stringify({ version: 1, ...versions })}\n`, {
    mode: 0o600,
  });
  await rename(`${file}.next`, file);
  // What the last updates brought (S-3130). The site runs either way.
  const log =
    value("--log") ??
    process.env.OCULUS_UPDATE_LOG ??
    join(process.env.HOME ?? "/", "oculus-update.log");
  await writeUpdateHistory(status, await collectHistory(repo, running, await endOfLog(log)));
  return 0;
}

// --------------------------------------------------------------- the history

/** The last updates and what each brought, beside the status file (S-3130). */
export const HISTORY_FILE = "oculus-update-history.json";
/** Updates kept, and the most changes listed of each. */
export const MAX_HISTORY = 10;
export const MAX_HISTORY_CHANGES = 60;
/** The most log read, and the most installs looked at in it. */
const LOG_BYTES = 512 * 1024;
const LOG_INSTALLS = 80;

export interface PastUpdate {
  readonly at: string;
  readonly version: string;
  readonly commit: string;
  readonly changes: readonly { readonly id: string; readonly title: string }[];
  readonly more: number;
}

export interface UpdateHistory {
  /** The commit the site ran when this was written. */
  readonly running: string;
  /** Whether the last install changed Oculus itself, not only the project's notes. */
  readonly runningChanged: boolean;
  /** Newest first; installs that changed only the project's notes are left out. */
  readonly updates: readonly PastUpdate[];
}

/** update.sh's line for each finished install, from cron, the tab or by hand. */
const INSTALLED =
  /^(\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}Z) update: now running ([0-9a-f]{8}) \(was ([0-9a-f]{8})\)\.$/;
/** The project's own notes: nothing a person using Oculus meets (update.sh has the same rule). */
const NOTES = /^(?:docs|design)\/|\.md$/;

/** The end of the update log, or "" when it can't be read. */
async function endOfLog(file: string): Promise<string> {
  try {
    const handle = await open(file, "r");
    try {
      const { size } = await handle.stat();
      const length = Math.min(size, LOG_BYTES);
      const { buffer, bytesRead } = await handle.read(
        Buffer.alloc(length),
        0,
        length,
        size - length,
      );
      return buffer.subarray(0, bytesRead).toString("utf8");
    } finally {
      await handle.close();
    }
  } catch {
    return "";
  }
}

/** The last installs the log names, and what each brought, from the repository. */
export async function collectHistory(
  repo: string,
  running: string,
  log: string,
): Promise<UpdateHistory> {
  const installs = log
    .split("\n")
    .map((line) => INSTALLED.exec(line))
    .filter((m) => m !== null)
    .slice(-LOG_INSTALLS)
    .reverse();
  const updates: PastUpdate[] = [];
  let runningChanged = true;
  for (const [index, m] of installs.entries()) {
    if (updates.length >= MAX_HISTORY) break;
    const [, at = "", to = "", from = ""] = m;
    try {
      const commit = (await git(repo, ["rev-parse", "--verify", `${to}^{commit}`])).trim();
      const names = await git(repo, ["diff", "--name-only", from, to]);
      if (!names.split("\n").some((name) => name !== "" && !NOTES.test(name))) {
        if (index === 0 && commit === running) runningChanged = false;
        continue;
      }
      const date = (await git(repo, ["show", "-s", "--format=%cI", commit])).trim();
      const { changes, more } = changesFromRoadmapDiff(await roadmapDiff(repo, from, to));
      updates.push({
        at,
        version: versionLabel(date) ?? "",
        commit,
        changes: changes.slice(0, MAX_HISTORY_CHANGES),
        more: more + Math.max(0, changes.length - MAX_HISTORY_CHANGES),
      });
    } catch {
      // A commit this copy doesn't have: nothing can be said of it.
    }
  }
  return { running, runningChanged, updates };
}

export async function writeUpdateHistory(
  statusFile: string,
  history: UpdateHistory,
): Promise<void> {
  const file = join(dirname(statusFile), HISTORY_FILE);
  await writeFile(`${file}.next`, `${JSON.stringify({ ...history, format: 1 })}\n`, {
    mode: 0o600,
  });
  await rename(`${file}.next`, file);
}

/** Checks the history file's parsed contents; `null` for anything off. */
export function updateHistoryFrom(value: unknown): UpdateHistory | null {
  if (typeof value !== "object" || value === null || Array.isArray(value)) return null;
  const v = value as Record<string, unknown>;
  if (Object.keys(v).some((k) => !["format", "running", "runningChanged", "updates"].includes(k))) {
    return null;
  }
  const { running, runningChanged, updates } = v;
  if (v.format !== 1 || typeof running !== "string" || !COMMIT.test(running)) return null;
  if (typeof runningChanged !== "boolean") return null;
  if (!Array.isArray(updates) || updates.length > MAX_HISTORY) return null;
  const list: PastUpdate[] = [];
  for (const entry of updates as unknown[]) {
    if (typeof entry !== "object" || entry === null || Array.isArray(entry)) return null;
    const e = entry as Record<string, unknown>;
    const keys = ["at", "version", "commit", "changes", "more"];
    if (Object.keys(e).some((k) => !keys.includes(k))) return null;
    if (typeof e.at !== "string" || !ISO.test(e.at) || Number.isNaN(Date.parse(e.at))) return null;
    if (typeof e.version !== "string" || !VERSION.test(e.version)) return null;
    if (typeof e.commit !== "string" || !COMMIT.test(e.commit)) return null;
    if (typeof e.more !== "number" || !Number.isInteger(e.more) || e.more < 0 || e.more > 10_000) {
      return null;
    }
    const changes = changesFrom(e.changes, MAX_HISTORY_CHANGES);
    if (changes === null) return null;
    list.push({ at: e.at, version: e.version, commit: e.commit, changes, more: e.more });
  }
  return { running, runningChanged, updates: list };
}

/** The history file, or `null` (none yet, or unreadable). */
export async function readUpdateHistory(statusFile: string): Promise<UpdateHistory | null> {
  const file = join(dirname(statusFile), HISTORY_FILE);
  try {
    const info = await lstat(file);
    if (!info.isFile() || info.size > 512 * 1024) return null;
    return updateHistoryFrom(JSON.parse(await readFile(file, "utf8")) as unknown);
  } catch {
    return null;
  }
}

if (runAsCommand(process.argv, process.execArgv, import.meta.url)) {
  try {
    process.exitCode = await runVersionsCli(process.argv.slice(2));
  } catch (error) {
    console.error(`update-versions: ${error instanceof Error ? error.message : String(error)}`);
    process.exitCode = 1;
  }
}

// ---------------------------------------------------------------- the notice

/** Which finished install each system manager has seen the notice of, beside the status file. */
export const INSTALL_SEEN_FILE = "oculus-update-install-seen.json";
/** A finished install is announced for this long. */
export const INSTALL_NOTICE_MS = 14 * 24 * 60 * 60 * 1000;
const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/;

const seenFile = (statusFile: string): string => join(dirname(statusFile), INSTALL_SEEN_FILE);

/** Person → the finished install (its progress `at`) whose notice they closed. */
export async function readInstallSeen(statusFile: string): Promise<Record<string, string>> {
  try {
    const file = seenFile(statusFile);
    const info = await lstat(file);
    if (!info.isFile() || info.size > 64 * 1024) return {};
    const value = JSON.parse(await readFile(file, "utf8")) as unknown;
    if (typeof value !== "object" || value === null || Array.isArray(value)) return {};
    const out: Record<string, string> = Object.create(null) as Record<string, string>;
    for (const [who, at] of Object.entries(value as Record<string, unknown>)) {
      if (UUID.test(who) && typeof at === "string" && ISO.test(at)) out[who] = at;
    }
    return out;
  } catch {
    return {};
  }
}

/** Records that `userId` closed the notice of the install finished at `at` (at most 200 people kept). */
export async function markInstallSeen(
  statusFile: string,
  userId: string,
  at: string,
): Promise<void> {
  if (!UUID.test(userId) || !ISO.test(at)) throw new TypeError("bad notice");
  const seen = await readInstallSeen(statusFile);
  // Newest last, so the oldest are the ones dropped past 200.
  // eslint-disable-next-line @typescript-eslint/no-dynamic-delete
  delete seen[userId];
  seen[userId] = at;
  const entries = Object.entries(seen).slice(-200);
  // Its own temporary name: two people may close it at the same moment (S-1869).
  const file = seenFile(statusFile);
  const temp = `${file}.${randomBytes(6).toString("hex")}.next`;
  await writeFile(temp, `${JSON.stringify(Object.fromEntries(entries))}\n`, { mode: 0o600 });
  await rename(temp, file);
}

/**
 * The last finished install (from the Updates tab, or "Update now"), until
 * the person closes its notice (S-330), or null.
 */
export async function installNotice(statusFile: string, userId: string) {
  const { readDbUpdateProgress } = await import("./update-owner-handoff.js");
  const p = await readDbUpdateProgress(statusFile);
  if (p === null || (p.state !== "updated" && p.state !== "failed")) return null;
  if (Date.now() - Date.parse(p.at) > INSTALL_NOTICE_MS) return null;
  if ((await readInstallSeen(statusFile))[userId] === p.at) return null;
  // One that brought only the project's own notes is no news (S-3130).
  const history = await readUpdateHistory(statusFile);
  if (p.state === "updated" && history?.running === p.commit && !history.runningChanged)
    return null;
  const versions = await readUpdateVersions(statusFile);
  const version =
    versions === null
      ? null
      : versions.running.commit === p.commit
        ? versions.running.version
        : versions.latest.commit === p.commit
          ? versions.latest.version
          : null;
  return {
    state: p.state,
    kind: p.kind,
    commit: p.commit,
    at: p.at,
    startedAt: p.startedAt,
    step: p.step,
    backup: p.backup,
    version,
  };
}
