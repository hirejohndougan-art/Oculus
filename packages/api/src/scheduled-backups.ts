/**
 * Scheduled backups (T-130a, D-284): the background job that makes them.
 *
 * Run by the background job only: the cron run on shared hosting (cgi-cron.ts
 * waits for a backup it started before it ends) or a timer in the
 * always-running app; never inside a web request. Each tick asks the
 * database for the one run allowed at a time (`claimBackupRun`: a "Back up
 * now" waiting, or a scheduled time that has no run yet, or whose runs all
 * failed and are tried again after an hour, S-1448), makes the file,
 * records how it ended, and deletes the oldest backups beyond the number
 * kept. A failed run, a run that starts more than `LATE_MS` after its time
 * (cron didn't run) and a schedule that can't run at all (no connection
 * for backups, an unsafe folder) go on the Problems list through the job
 * logger, with a fixed code and never a message.
 *
 * **Where backups go.** `OCULUS_BACKUP_DIR`, or `~/oculus-backups` (the
 * folder `update.sh` uses, D-271): an absolute path outside any public web
 * folder (no `public_html`, `www` or `htdocs` in it), outside the stored
 * files' folder and outside Oculus's own code folder, made mode 0700 and
 * refused when someone else owns it or others may read or write it. A
 * symbolic link as the folder itself is refused. Files are 0600 and never
 * overwritten (backup.ts).
 *
 * **The connection.** pg_dump must read every table and sequence, which the
 * app's own writer role can't (D-063): the backup connects as
 * `OCULUS_BACKUP_DATABASE_URL`, or the owner's URL updates already use
 * (`OCULUS_UPDATE_MIGRATE_DATABASE_URL`). It is handed only to the backup's
 * own tools (backup.ts reads it into a private service file), never to the
 * app's pools. Without either, no backup runs and the Backups tab says how
 * to set one up. On a host without a pg_dump as new as the server (D-271),
 * every run fails with `no_tools` or `tools_too_old`, which the Problems
 * list and the tab show with the host's own backups as the way out.
 *
 * **Progress, pause and stop (S-3190).** While a backup is made, the job
 * writes how far it is every few seconds and reads what a system manager
 * asked meanwhile. A stop ends it and deletes what was made; a pause (full
 * backups only) keeps the unfinished file and lets the process go. A full
 * backup whose process ends is carried on at the next run in the same way.
 */
import { createHash, randomBytes } from "node:crypto";
import {
  accessSync,
  closeSync,
  constants,
  lstatSync,
  mkdirSync,
  openSync,
  readFileSync,
  realpathSync,
  writeSync,
} from "node:fs";
import { lstat, readdir, unlink } from "node:fs/promises";
import { homedir } from "node:os";
import { isAbsolute, join, relative, resolve, sep } from "node:path";
import {
  adoptBackupFile,
  backup as databaseBackup,
  BackupError,
  endedRunsWithPartials,
  fullBackup,
  FullBackupError,
  FullBackupPaused,
  backupFileName,
  backupsBeyond,
  failedBackupFileNames,
  beatBackupRun,
  claimBackupRun,
  finishBackupRun,
  isBackupFileName,
  markBackupRemoved,
  markPartialRemoved,
  measuringDatabase,
  planBackupFile,
  putBackupRunAside,
  removePartial,
  reportBackupProgress,
  STALE_RUN_MINUTES,
  unadoptedBackupRuns,
  type BackupKind,
  type BackupProgress,
  type BackupRun,
  type Database,
} from "@oculus/db";
import type { OwnerCheck } from "@oculus/db/owner-check";
import type { ApiLogRecord } from "./staff-api.js";

export const BACKUP_DIR_ENV = "OCULUS_BACKUP_DIR";
export const BACKUP_DATABASE_URL_ENV = "OCULUS_BACKUP_DATABASE_URL";
/** The owner's URL for updates (update-manager.ts), used for backups when no own one is given. */
const UPDATE_MIGRATE_URL_ENV = "OCULUS_UPDATE_MIGRATE_DATABASE_URL";
const FILES_DIR_ENV = "OCULUS_FILES_DIR";

/** A scheduled run that starts this late is reported as missed (cron didn't run in time). */
export const LATE_MS = 2 * 60 * 60 * 1000;
/** How often the always-running app looks for a due backup. */
export const BACKUP_CHECK_EVERY_MS = 5 * 60 * 1000;

/** Path segments that mark a folder a web server serves. */
const PUBLIC_FOLDERS = new Set(["public_html", "www", "htdocs", "httpdocs", "wwwroot"]);

export type BackupFolderProblem =
  | "folder_not_absolute"
  | "folder_public"
  | "folder_in_files"
  | "folder_in_app"
  | "folder_link"
  | "folder_not_folder"
  | "folder_not_owned"
  | "folder_open"
  | "folder_shared"
  | "folder_unusable";

export interface BackupPlace {
  /** The folder backups are written to, its real path. */
  readonly dir: string;
}

export interface BackupConfig {
  /** The folder, or why it can't be used. */
  readonly place: BackupPlace | { readonly problem: BackupFolderProblem; readonly dir: string };
  /**
   * Whether a connection for backups is set (`OCULUS_BACKUP_DATABASE_URL` or
   * the owner's), or the saved sign-in is used (S-3750, `withSavedSignIn`).
   */
  readonly connection: boolean;
}

/** The folder backups go to, as configured (not yet checked). */
export function backupDirFromEnv(env: Readonly<Record<string, string | undefined>>): string {
  const given = env[BACKUP_DIR_ENV]?.trim() ?? "";
  return given === "" ? join(homedir(), "oculus-backups") : given;
}

/** The connection string backups use, or undefined when none is set. */
export function backupConnectionFromEnv(
  env: Readonly<Record<string, string | undefined>>,
): string | undefined {
  for (const name of [BACKUP_DATABASE_URL_ENV, UPDATE_MIGRATE_URL_ENV]) {
    const value = env[name]?.trim() ?? "";
    if (value !== "") return value;
  }
  return undefined;
}

/** The saved owner's sign-in for backups (S-3750), loaded when first used. */
const ownerModule = () => import("./backup-owner.js");

/**
 * The settings with the saved owner's sign-in as the backups' connection
 * (S-3750), when the server names none itself and a system manager turned
 * it on; `gone` when it was turned on but isn't there or doesn't open.
 */
export async function withSavedSignIn(env: Readonly<Record<string, string | undefined>>): Promise<{
  readonly env: Readonly<Record<string, string | undefined>>;
  readonly used: boolean;
  readonly gone: boolean;
}> {
  if (backupConnectionFromEnv(env) !== undefined) return { env, used: false, gone: false };
  const saved = await (await ownerModule()).savedBackupConnection(env);
  return saved.state === "on"
    ? { env: { ...env, [BACKUP_DATABASE_URL_ENV]: saved.url }, used: true, gone: false }
    : { env, used: false, gone: saved.state === "gone" };
}

function inside(parent: string, child: string): boolean {
  const rel = relative(parent, child);
  return rel === "" || (!rel.startsWith("..") && !isAbsolute(rel));
}

/** The real path of `path`, or of its nearest existing parent with the rest added. */
function realish(path: string): string {
  const parts: string[] = [];
  let at = path;
  for (;;) {
    try {
      return join(realpathSync(at), ...parts.reverse());
    } catch {
      const up = resolve(at, "..");
      if (up === at) return path;
      parts.push(at.slice(up.length + (up.endsWith(sep) ? 0 : 1)));
      at = up;
    }
  }
}

/** Whether a missing folder could be made: its nearest parent there is a folder this account may write to. */
function canBeMade(path: string): boolean {
  for (let at = resolve(path, ".."); ; at = resolve(at, "..")) {
    try {
      if (!lstatSync(at).isDirectory()) return false;
      accessSync(at, constants.W_OK | constants.X_OK);
      return true;
    } catch (error) {
      if ((error as NodeJS.ErrnoException).code !== "ENOENT" || resolve(at, "..") === at) {
        return false;
      }
    }
  }
}

/**
 * Checks the backup folder, making it (0700) when it doesn't exist. The
 * `appDir` is Oculus's own code folder (the working folder by default).
 */
export function backupPlace(
  env: Readonly<Record<string, string | undefined>>,
  options: { readonly appDir?: string; readonly make?: boolean } = {},
): BackupConfig["place"] {
  const dir = backupDirFromEnv(env);
  if (!isAbsolute(dir)) return { problem: "folder_not_absolute", dir };
  const real = realish(resolve(dir));
  const segments = real.split(sep).map((s) => s.toLowerCase());
  if (segments.some((s) => PUBLIC_FOLDERS.has(s))) return { problem: "folder_public", dir };
  const files = env[FILES_DIR_ENV]?.trim() ?? "";
  if (files !== "" && isAbsolute(files)) {
    const filesReal = realish(resolve(files));
    if (inside(filesReal, real) || inside(real, filesReal)) {
      return { problem: "folder_in_files", dir };
    }
  }
  const app = realish(resolve(options.appDir ?? process.cwd()));
  if (inside(app, real)) return { problem: "folder_in_app", dir };
  try {
    let stat;
    try {
      stat = lstatSync(dir);
    } catch (error) {
      if ((error as NodeJS.ErrnoException).code !== "ENOENT") throw error;
      // The Backups tab only looks: no folder yet is fine when the job can
      // make it at the first backup (S-1866).
      if (options.make === false) {
        return canBeMade(real) ? { dir: real } : { problem: "folder_unusable", dir };
      }
      mkdirSync(dir, { recursive: true, mode: 0o700 });
      stat = lstatSync(dir);
    }
    if (stat.isSymbolicLink()) return { problem: "folder_link", dir };
    if (!stat.isDirectory()) return { problem: "folder_not_folder", dir };
    if (typeof process.getuid === "function" && stat.uid !== process.getuid()) {
      return { problem: "folder_not_owned", dir };
    }
    if (process.platform !== "win32" && (stat.mode & 0o077) !== 0) {
      return { problem: "folder_open", dir };
    }
    const kept = realpathSync(dir);
    // Two installs on one account must not share a folder: one's clean-up
    // would delete the other's files (S-392). The folder is marked with the
    // first install to use it; the Backups tab only reads the mark.
    const id = backupOwnerId(env);
    if (id !== "" && ownerOf(kept, id, options.make !== false) === "other") {
      return { problem: "folder_shared", dir };
    }
    return { dir: kept };
  } catch {
    return { problem: "folder_unusable", dir };
  }
}

/** The file in the backup folder that names the install the folder belongs to (S-392). */
export const OWNER_MARKER = ".oculus-backup-owner";

/**
 * Who this install is for its backup folder (S-392): a short hash of the
 * database the backups are made from (host, port, name; never the user or
 * password), so a staging copy on another database is not taken for the
 * live site. Empty when no connection is set (no backup runs then).
 */
export function backupOwnerId(env: Readonly<Record<string, string | undefined>>): string {
  const url = backupConnectionFromEnv(env);
  if (url === undefined) return "";
  let key: string;
  try {
    const u = new URL(url);
    key = `${u.hostname.toLowerCase()}:${u.port === "" ? "5432" : u.port}${u.pathname}`;
  } catch {
    return "";
  }
  return createHash("sha256").update(key).digest("hex").slice(0, 16);
}

/**
 * Whether the folder's marker names another install ("other"), this one
 * ("mine") or nobody yet. With `claim`, a folder with no marker is marked
 * as this install's. A marker that can't be read as one counts as none.
 */
function ownerOf(dir: string, id: string, claim: boolean): "mine" | "other" | "none" {
  const path = join(dir, OWNER_MARKER);
  let rewrite = false;
  try {
    const stat = lstatSync(path);
    // A link or a folder in its place is never written through.
    if (!stat.isFile()) return "none";
    rewrite = true;
    if (stat.size <= 512) {
      const parsed: unknown = JSON.parse(readFileSync(path, "utf8"));
      const named = (parsed as { install?: unknown } | null)?.install;
      if (typeof named === "string" && /^[0-9a-f]{16}$/.test(named)) {
        return named === id ? "mine" : "other";
      }
    }
  } catch (error) {
    if ((error as NodeJS.ErrnoException).code !== "ENOENT" && !(error instanceof SyntaxError)) {
      return "none";
    }
  }
  if (claim) {
    try {
      const fd = openSync(path, rewrite ? "w" : "wx", 0o600);
      try {
        writeSync(fd, `${JSON.stringify({ install: id })}\n`);
      } finally {
        closeSync(fd);
      }
    } catch {
      // Another install claimed it first, or the folder can't be written: the next check says.
    }
  }
  return "none";
}

/** The configuration as the Backups tab shows it. */
export function backupConfig(
  env: Readonly<Record<string, string | undefined>>,
  options: { readonly appDir?: string } = {},
): BackupConfig {
  return {
    place: backupPlace(env, { ...options, make: false }),
    connection: backupConnectionFromEnv(env) !== undefined,
  };
}

/**
 * The path of a kept backup, only when `name` is a name Oculus makes and
 * the file there is a regular file (not a link) directly in the folder.
 */
export async function keptBackupPath(dir: string, name: string): Promise<string | undefined> {
  if (!isBackupFileName(name)) return undefined;
  const path = join(dir, name);
  if (resolve(path, "..") !== resolve(dir)) return undefined;
  try {
    const stat = await lstat(path);
    return stat.isFile() ? path : undefined;
  } catch {
    return undefined;
  }
}

/** Makes one backup file of `kind` at `path` (tests replace it). */
export type MakeBackup = (input: {
  readonly kind: BackupKind;
  readonly file: string;
  readonly connectionString: string;
  readonly signal: AbortSignal;
  /** Told how far it is (S-3190). */
  readonly onProgress?: (progress: BackupProgress) => void;
  /** A full backup's: whether to put it aside, and whether to keep it when stopped. */
  readonly pausing?: () => boolean;
  readonly keepWhenStopped?: () => boolean;
}) => Promise<{ readonly bytes: number }>;

/** The database backup (backup.ts). */
export const makeDatabaseBackup: MakeBackup = async ({
  file,
  connectionString,
  signal,
  onProgress,
}) => {
  const result = await measuringDatabase(
    file,
    onProgress === undefined
      ? undefined
      : (bytesDone) => {
          onProgress({ step: "database", filesDone: 0, bytesDone });
        },
    () => databaseBackup({ connectionString, file, signal }),
  );
  const stat = await lstat(result.file);
  return { bytes: stat.size };
};

/**
 * A backup of `kind`: the database alone, or the full system backup
 * (full-backup.ts, T-130c): the database, every stored file and the
 * settings without secrets.
 */
export function makeBackupFor(env: Readonly<Record<string, string | undefined>>): MakeBackup {
  return async (input) => {
    if (input.kind === "database") return makeDatabaseBackup(input);
    const filesDir = env[FILES_DIR_ENV]?.trim() ?? "";
    const result = await fullBackup({
      connectionString: input.connectionString,
      file: input.file,
      ...(filesDir === "" ? {} : { filesDir }),
      env,
      signal: input.signal,
      ...(input.onProgress === undefined ? {} : { onProgress: input.onProgress }),
      resumable: {
        pausing: input.pausing ?? (() => false),
        keepWhenStopped: input.keepWhenStopped ?? (() => false),
      },
    });
    return { bytes: result.bytes };
  };
}

export interface BackupJobOptions {
  /** The writer's pool (the runs and the schedule). */
  readonly db: Database;
  readonly env: Readonly<Record<string, string | undefined>>;
  /** The job logger: `service_error` records go to the Problems list. */
  readonly log: (record: ApiLogRecord) => void;
  readonly make?: MakeBackup;
  readonly now?: () => Date;
  readonly appDir?: string;
  /** Asks the database whether the saved sign-in is still the owner's (S-3750; tests). */
  readonly checkOwner?: (url: string) => Promise<OwnerCheck>;
  /** Milliseconds now, for the heartbeat (tests). */
  readonly clock?: () => number;
  /** How often the heartbeat runs (tests). */
  readonly heartbeatMs?: number;
  /** How often how far it is gets written, and what was asked read (tests). */
  readonly progressMs?: number;
}

/** What one tick did. */
export type BackupTick =
  | { readonly ran: false; readonly reason: "off" | "not_due" | "busy" | "running" }
  | {
      readonly ran: true;
      readonly run: BackupRun;
      readonly outcome: "ok" | "failed" | "cancelled" | "paused";
    };

const ERROR_CODE = /^[a-z_]{1,40}$/;

function codeOf(error: unknown): string {
  // A full disk is said as one, also when the database's backup met it (S-1850).
  if (error instanceof BackupError && error.code === "write_failed" && diskFull(error.cause)) {
    return "not_enough_space";
  }
  if (error instanceof BackupError && ERROR_CODE.test(error.code)) return error.code;
  if (error instanceof FullBackupError && ERROR_CODE.test(error.code)) return error.code;
  if (error instanceof Error && error.name === "AbortError") return "interrupted";
  return diskFull(error) ? "not_enough_space" : "failed";
}

/** Whether a system error says the disk, or this account's share of it, is full. */
function diskFull(error: unknown): boolean {
  const system = (error as { code?: unknown } | null | undefined)?.code;
  return system === "ENOSPC" || system === "EDQUOT";
}

/** The backups being made by this process, so the cron run can wait for them. */
const running = new Set<Promise<unknown>>();

/** Resolves when no backup started by this process is still being made. */
export async function backupsIdle(): Promise<void> {
  while (running.size > 0) await Promise.allSettled([...running]);
}

/**
 * One tick of the background job: claims a due run, makes the file, records
 * it, then deletes the oldest backups beyond the number kept. Never throws:
 * every failure is logged (and so on the Problems list) and recorded.
 */
export async function runDueBackup(
  options: BackupJobOptions,
  signal: AbortSignal = new AbortController().signal,
): Promise<BackupTick> {
  const { db, env, log } = options;
  const now = options.now?.() ?? new Date();
  const report = (code: string): void => {
    log({ event: "service_error", operation: "backup", code });
  };
  let claim;
  try {
    claim = await claimBackupRun(db, now);
  } catch {
    report("claim_failed");
    return { ran: false, reason: "busy" };
  }
  // A run whose process died (killed by the host, say) was closed by this claim.
  for (let i = 0; i < (claim.closedStale ?? 0); i++) report("interrupted");
  if (!claim.claimed) {
    // Nothing is being made here: a run that was stopped or given up while
    // paused may have left its unfinished file.
    if (claim.reason !== "busy") await removeEndedPartials(db, env, options.appDir, report);
    return { ran: false, reason: claim.reason };
  }
  const { run, settings, attempt } = claim;
  if (claim.lateMs > LATE_MS) report("backup_missed");
  const clock = options.clock ?? Date.now;
  const claimedAt = clock();
  const fail = async (code: string): Promise<BackupTick> => {
    report(code);
    await finishBackupRun(db, run.id, { outcome: "failed", errorCode: code }, attempt).catch(() => {
      report("record_failed");
    });
    await removeEndedPartials(db, env, options.appDir, report);
    return { ran: true, run, outcome: "failed" };
  };
  // The saved sign-in stays in this copy: a full backup lists `env`'s settings.
  const withOwner = await withSavedSignIn(env);
  if (withOwner.gone) return fail("saved_sign_in_gone");
  const connectionString = backupConnectionFromEnv(withOwner.env);
  if (connectionString === undefined) return fail("backup_not_configured");
  if (withOwner.used) {
    // Said as what it is, not as a failed copy. Unreachable is the copy's to say.
    const check =
      options.checkOwner ?? (await import("@oculus/db/owner-check")).checkOwnerConnection;
    const answer = await check(connectionString).catch(() => "unreachable" as const);
    if (answer === "wrong_password" || answer === "not_owner") {
      return fail("saved_sign_in_refused");
    }
  }
  const place = backupPlace(
    withOwner.env,
    options.appDir === undefined ? {} : { appDir: options.appDir },
  );
  if ("problem" in place) return fail(place.problem);
  const name = claim.carryOn ?? backupFileName(run.kind, now, randomBytes(4).toString("hex"));
  const file = join(place.dir, name);
  const make = options.make ?? makeBackupFor(env);
  let bytes: number;
  // Stopped by the job (stop()) or by a lost heartbeat (S-228).
  const stop = new AbortController();
  const onOuter = (): void => {
    stop.abort();
  };
  if (signal.aborted) stop.abort();
  else signal.addEventListener("abort", onOuter, { once: true });
  const heart = { lost: false };
  // The heartbeat starts with the claim's own stamp, before any other work:
  // a process that can't beat stops before its run would be closed (and a
  // second run could start beside it); one whose run was closed anyway
  // stops at once (S-228).
  let lastBeat = claimedAt;
  const giveUp = (): void => {
    if (heart.lost) return;
    heart.lost = true;
    stop.abort();
  };
  const beat = setInterval(() => {
    if (clock() - lastBeat >= HEARTBEAT_GIVE_UP_MS) {
      giveUp();
      return;
    }
    void beatBackupRun(db, run.id, attempt).then(
      (open) => {
        if (open) lastBeat = clock();
        else giveUp();
      },
      () => {
        if (clock() - lastBeat >= HEARTBEAT_GIVE_UP_MS) giveUp();
      },
    );
  }, options.heartbeatMs ?? HEARTBEAT_MS);
  beat.unref();
  // How far it is, and what a person asked meanwhile (S-3190).
  const person = { asked: undefined as "pause" | "stop" | undefined };
  let progress: BackupProgress | undefined;
  let telling = false;
  const tell = async (): Promise<void> => {
    if (telling) return;
    telling = true;
    try {
      const answer = await reportBackupProgress(db, run.id, attempt, progress);
      if (!answer.open) giveUp();
      person.asked = answer.asked === "resume" ? undefined : answer.asked;
      if (person.asked === "stop") stop.abort();
    } catch {
      // Told again in a few seconds; a database gone for long is the heartbeat's to notice.
    } finally {
      telling = false;
    }
  };
  const teller = setInterval(() => void tell(), options.progressMs ?? PROGRESS_MS);
  teller.unref();
  const cancelled = async (): Promise<BackupTick> => {
    await finishBackupRun(
      db,
      run.id,
      { outcome: "cancelled", errorCode: "cancelled" },
      attempt,
    ).catch(() => {
      report("record_failed");
    });
    await removeEndedPartials(db, env, options.appDir, report);
    return { ran: true, run, outcome: "cancelled" };
  };
  try {
    try {
      // The file a run being carried on left isn't a leftover, however old.
      await removeLeftovers(place.dir, Date.now(), claim.carryOn);
      await adoptUnrecorded(db, place.dir, report);
      await removeFailedFiles(db, place.dir, report);
      await removeEndedPartials(db, env, options.appDir, report);
      // The file's name goes on the run first, so a file a killed process
      // put in place is adopted by exactly this run (S-228).
      if (claim.carryOn === undefined && !(await planBackupFile(db, run.id, name))) giveUp();
      if (stop.signal.aborted) throw new BackupError("interrupted", "stopped");
      // Its process may have been killed after the file was finished and
      // before that was recorded.
      const finished =
        claim.carryOn === undefined ? undefined : await keptBackupPath(place.dir, name);
      bytes =
        finished === undefined
          ? (
              await make({
                kind: run.kind,
                file,
                connectionString,
                signal: stop.signal,
                onProgress: (p) => {
                  progress = p;
                },
                pausing: () => person.asked === "pause",
                // Kept when the server is stopping; never when a person stopped it.
                keepWhenStopped: () => person.asked !== "stop" && !heart.lost,
              })
            ).bytes
          : (await lstat(finished)).size;
    } finally {
      clearInterval(beat);
      clearInterval(teller);
      signal.removeEventListener("abort", onOuter);
    }
  } catch (error) {
    signal.removeEventListener("abort", onOuter);
    if (person.asked === "stop") return cancelled();
    const paused = error instanceof FullBackupPaused;
    if (paused || (signal.aborted && !heart.lost && run.kind === "full")) {
      await tell(); // The last of how far it got, and a stop asked for meanwhile.
      const aside = await putBackupRunAside(db, run.id, attempt).catch(() => {
        // Its heartbeat stops, so the next run carries it on.
        report("record_failed");
        return true;
      });
      if (aside) return { ran: true, run, outcome: "paused" };
      // Asked to stop just now (or not this process's any more: then nothing is written).
      if (!heart.lost) return cancelled();
    }
    if (heart.lost) {
      await finishBackupRun(
        db,
        run.id,
        { outcome: "interrupted", errorCode: "heartbeat_lost" },
        attempt,
      ).catch(() => undefined);
      report("heartbeat_lost");
      return { ran: true, run, outcome: "failed" };
    }
    const code = signal.aborted ? "interrupted" : codeOf(error);
    if (code === "interrupted") {
      await finishBackupRun(db, run.id, { outcome: "interrupted", errorCode: code }, attempt).catch(
        () => undefined,
      );
      report(code);
      return { ran: true, run, outcome: "failed" };
    }
    return fail(code);
  }
  try {
    await finishBackupRun(db, run.id, { outcome: "ok", fileName: name, bytes }, attempt);
    // The unfinished file is another name of the finished one, or gone already.
    if (run.kind === "full") await removeEndedPartials(db, env, options.appDir, report);
  } catch {
    report("record_failed");
    return { ran: true, run, outcome: "failed" };
  }
  await removeOld(db, place.dir, settings.keep, run.kind, report);
  return { ran: true, run, outcome: "ok" };
}

/** How often how far a run is gets written, and what was asked of it read. */
export const PROGRESS_MS = 5000;

/**
 * Deletes the unfinished files of runs that have ended (S-3190): stopped,
 * given up, failed, or finished. Only names Oculus gave its own runs.
 */
async function removeEndedPartials(
  db: Database,
  env: Readonly<Record<string, string | undefined>>,
  appDir: string | undefined,
  report: (code: string) => void,
): Promise<void> {
  try {
    const ended = await endedRunsWithPartials(db);
    if (ended.length === 0) return;
    const place = backupPlace(env, { ...(appDir === undefined ? {} : { appDir }), make: false });
    if ("problem" in place) return;
    for (const run of ended) {
      await removePartial(join(place.dir, run.fileName));
      await markPartialRemoved(db, run.id);
    }
  } catch {
    report("cleanup_failed");
  }
}

/** How often a run being made stamps its heartbeat. */
export const HEARTBEAT_MS = 60_000;
/**
 * A run that hasn't stamped its heartbeat for this long stops itself, well
 * before `STALE_RUN_MINUTES`, when the next claim would close it (S-228).
 */
export const HEARTBEAT_GIVE_UP_MS = (STALE_RUN_MINUTES - 3) * 60_000;

/**
 * Adopts finished backup files whose process was killed after putting the
 * file in place and before recording it (S-228): each interrupted run that
 * had named its file (planBackupFile) and whose file is in the folder, a
 * plain file (never a link) not changed in the last minute, becomes a good
 * run with that file. Only names this install's runs planned, so another
 * install's files in a shared folder are never taken. Returns how many.
 */
export async function adoptUnrecorded(
  db: Database,
  dir: string,
  report: (code: string) => void,
  now = Date.now(),
): Promise<number> {
  let runs: Awaited<ReturnType<typeof unadoptedBackupRuns>>;
  try {
    runs = await unadoptedBackupRuns(db);
  } catch {
    report("cleanup_failed");
    return 0;
  }
  let adopted = 0;
  for (const run of runs) {
    const path = await keptBackupPath(dir, run.fileName);
    if (path === undefined) continue;
    try {
      const stat = await lstat(path);
      if (!stat.isFile() || now - stat.mtimeMs < 60_000) continue;
      if (await adoptBackupFile(db, run.id, stat.size)) adopted++;
    } catch {
      report("cleanup_failed");
    }
  }
  return adopted;
}

/**
 * Removes the file of a run recorded as failed that had named it (S-392):
 * a file put in place just before the failure belongs to no run and is
 * never adopted, so it would sit in the folder and the disk quota. Only the
 * name the failed run planned, a plain file (never a link) directly in the
 * folder, not changed in the last minute. Returns how many were removed.
 */
export async function removeFailedFiles(
  db: Database,
  dir: string,
  report: (code: string) => void,
  now = Date.now(),
): Promise<number> {
  let runs: Awaited<ReturnType<typeof failedBackupFileNames>>;
  try {
    runs = await failedBackupFileNames(db);
  } catch {
    report("cleanup_failed");
    return 0;
  }
  let removed = 0;
  for (const run of runs) {
    const path = await keptBackupPath(dir, run.fileName);
    if (path === undefined) continue;
    try {
      const stat = await lstat(path);
      if (!stat.isFile() || now - stat.mtimeMs < 60_000) continue;
      await unlink(path);
      removed++;
    } catch {
      report("cleanup_failed");
    }
  }
  return removed;
}

/** Temporary files a backup leaves only when its process is killed: `.oculus-….partial`, `.database` or `.journal`. */
const LEFTOVER =
  /^\.{1,2}oculus-(database|full)-[0-9]{8}T[0-9]{6}Z-[0-9a-f]{8}\.[a-z0-9.-]+\.(partial|database|journal)$/;
const LEFTOVER_AGE_MS = 24 * 60 * 60 * 1000;

/**
 * Removes the temporary files of a backup whose process was killed (they
 * can be gigabytes on a host's disk quota): only names a backup makes,
 * plain files directly in the folder, older than a day (one run at a time,
 * so none of them is being written).
 */
export async function removeLeftovers(
  dir: string,
  now = Date.now(),
  /** The backup being carried on, whose unfinished file is kept however old. */
  except?: string,
): Promise<number> {
  let removed = 0;
  let names: string[];
  try {
    names = await readdir(dir);
  } catch {
    return 0;
  }
  for (const name of names) {
    if (!LEFTOVER.test(name)) continue;
    if (except !== undefined && name.startsWith(`.${except}.`)) continue;
    const path = join(dir, name);
    try {
      const stat = await lstat(path);
      if (!stat.isFile() || now - stat.mtimeMs < LEFTOVER_AGE_MS) continue;
      await unlink(path);
      removed++;
    } catch {
      // Gone already, or not ours to remove.
    }
  }
  return removed;
}

/** Deletes the backups beyond the newest `keep`, only files Oculus made in the folder. */
async function removeOld(
  db: Database,
  dir: string,
  keep: number,
  kind: BackupKind,
  report: (code: string) => void,
): Promise<void> {
  let beyond: readonly BackupRun[];
  try {
    beyond = await backupsBeyond(db, keep, kind);
  } catch {
    report("cleanup_failed");
    return;
  }
  for (const old of beyond) {
    if (old.fileName === undefined) continue;
    const path = await keptBackupPath(dir, old.fileName);
    try {
      if (path !== undefined) await unlink(path);
      await markBackupRemoved(db, old.id);
    } catch {
      report("cleanup_failed");
    }
  }
}

export interface BackupJob {
  /** Stops the timers and ends a backup being made (recorded as interrupted). */
  stop(): void;
}

/**
 * Starts the background job: a first look after `firstAfterMs`, then every
 * `everyMs`; one tick at a time.
 */
export function startBackupJob(
  options: BackupJobOptions & { readonly firstAfterMs?: number; readonly everyMs?: number },
): BackupJob {
  const controller = new AbortController();
  let ticking = false;
  const tick = async (): Promise<void> => {
    if (ticking || controller.signal.aborted) return;
    ticking = true;
    const work = runDueBackup(options, controller.signal);
    running.add(work);
    try {
      await work;
    } finally {
      running.delete(work);
      ticking = false;
    }
  };
  const first = setTimeout(() => void tick(), options.firstAfterMs ?? 60_000);
  first.unref();
  const every = setInterval(() => void tick(), options.everyMs ?? BACKUP_CHECK_EVERY_MS);
  every.unref();
  return {
    stop() {
      clearTimeout(first);
      clearInterval(every);
      controller.abort();
    },
  };
}
