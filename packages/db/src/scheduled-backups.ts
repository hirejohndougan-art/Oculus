/**
 * Scheduled backups' settings and runs (T-130a, D-284; migration 0301).
 *
 * The schedule is one row, saved by a system manager from the Backups tab
 * (`writeBackupSettings`, with the change log's `backups_changed`). The
 * background job (the cron run on shared hosting, a timer in the
 * always-running app; never a web request) asks `claimBackupRun` for the
 * one run allowed at a time, makes the file, and records how it ended
 * (`finishBackupRun`). Times are the database's own clock; the schedule's
 * time of day is read in its own IANA time zone (`lastScheduledAt`).
 */
import { randomUUID } from "node:crypto";
import { isUserId, type UserId } from "@oculus/core";
import type { Database, Queryable } from "./client.js";

/** A connection that can run a transaction. */
export type TransactionalDb = Queryable & Pick<Database, "transaction">;
import { sql } from "./sql.js";

/** Exactly what the writer may do (roles.ts). */
export const SCHEDULED_BACKUP_TABLE_PRIVILEGES: Readonly<Record<string, readonly string[]>> =
  Object.freeze({
    backup_settings: Object.freeze(["INSERT", "UPDATE"]),
    backup_runs: Object.freeze(["INSERT", "UPDATE"]),
  });

export const BACKUP_KINDS = Object.freeze(["database", "full"] as const);
export type BackupKind = (typeof BACKUP_KINDS)[number];

export interface BackupSettings {
  readonly enabled: boolean;
  readonly frequency: "daily" | "weekly";
  /** 0 = Sunday … 6 = Saturday; used when weekly. */
  readonly weekday: number;
  /** The time of day, in minutes after midnight in `timeZone`. */
  readonly minuteOfDay: number;
  /** An IANA time zone name. */
  readonly timeZone: string;
  /** How many backups to keep; older ones are deleted. */
  readonly keep: number;
  readonly kind: BackupKind;
}

export interface SavedBackupSettings extends BackupSettings {
  /** A "Back up now" waiting for the background job, and its kind. */
  readonly requestedAt?: Date;
  readonly requestedKind?: BackupKind;
  /** When the schedule was last saved. */
  readonly changedAt: Date;
  readonly version: number;
}

export const DEFAULT_BACKUP_SETTINGS: BackupSettings = Object.freeze({
  enabled: false,
  frequency: "daily",
  weekday: 0,
  minuteOfDay: 120,
  timeZone: "UTC",
  keep: 7,
  // Everything, the files too (John, 2027-01-01).
  kind: "full",
});

/** The most backups kept, and the fewest. */
export const MAX_KEPT_BACKUPS = 60;

const TIME_ZONE = /^[A-Za-z][A-Za-z0-9_+/-]{0,63}$/;

/** Whether `name` is a time zone this server's Intl knows. */
export function knownTimeZone(name: unknown): name is string {
  if (typeof name !== "string" || !TIME_ZONE.test(name)) return false;
  try {
    new Intl.DateTimeFormat("en-US", { timeZone: name });
    return true;
  } catch {
    return false;
  }
}

/** Why `input` is not a schedule (a fixed code), or undefined when it is. */
export function backupSettingsProblem(input: unknown): string | undefined {
  if (typeof input !== "object" || input === null || Array.isArray(input)) return "bad_settings";
  const s = input as Record<string, unknown>;
  const allowed = new Set(Object.keys(DEFAULT_BACKUP_SETTINGS));
  if (Object.keys(s).some((k) => !allowed.has(k))) return "bad_settings";
  if (typeof s.enabled !== "boolean") return "bad_enabled";
  if (s.frequency !== "daily" && s.frequency !== "weekly") return "bad_frequency";
  if (!Number.isInteger(s.weekday) || (s.weekday as number) < 0 || (s.weekday as number) > 6) {
    return "bad_weekday";
  }
  if (
    !Number.isInteger(s.minuteOfDay) ||
    (s.minuteOfDay as number) < 0 ||
    (s.minuteOfDay as number) > 1439
  ) {
    return "bad_time";
  }
  if (!knownTimeZone(s.timeZone)) return "bad_time_zone";
  if (
    !Number.isInteger(s.keep) ||
    (s.keep as number) < 1 ||
    (s.keep as number) > MAX_KEPT_BACKUPS
  ) {
    return "bad_keep";
  }
  if (!(BACKUP_KINDS as readonly unknown[]).includes(s.kind)) return "bad_kind";
  return undefined;
}

interface SettingsRow {
  enabled: boolean;
  frequency: "daily" | "weekly";
  weekday: number;
  minute_of_day: number;
  time_zone: string;
  keep: number;
  kind: BackupKind;
  requested_ms: string | null;
  requested_kind: BackupKind | null;
  changed_ms: string;
  version: number;
}

const SETTINGS_COLUMNS = sql`
  enabled, frequency, weekday::integer AS weekday, minute_of_day::integer AS minute_of_day,
  time_zone, keep::integer AS keep, kind,
  (extract(epoch FROM requested_at) * 1000)::bigint::text AS requested_ms, requested_kind,
  (extract(epoch FROM changed_at) * 1000)::bigint::text AS changed_ms, version`;

function settingsOf(r: SettingsRow): SavedBackupSettings {
  return Object.freeze({
    enabled: r.enabled,
    frequency: r.frequency,
    weekday: r.weekday,
    minuteOfDay: r.minute_of_day,
    timeZone: r.time_zone,
    keep: r.keep,
    kind: r.kind,
    ...(r.requested_ms === null ? {} : { requestedAt: new Date(Number(r.requested_ms)) }),
    ...(r.requested_kind === null ? {} : { requestedKind: r.requested_kind }),
    changedAt: new Date(Number(r.changed_ms)),
    version: r.version,
  });
}

/** The saved schedule, or the default (off) when none was ever saved (version 0). */
export async function readBackupSettings(db: Queryable): Promise<SavedBackupSettings> {
  const rows = await db.rows<SettingsRow>(sql`
    SELECT ${SETTINGS_COLUMNS} FROM public.backup_settings WHERE id = 1`);
  const r = rows[0];
  if (r === undefined) {
    return Object.freeze({ ...DEFAULT_BACKUP_SETTINGS, changedAt: new Date(0), version: 0 });
  }
  return settingsOf(r);
}

export type BackupSettingsWrite =
  | { readonly ok: true; readonly settings: SavedBackupSettings }
  | { readonly ok: false; readonly code: string };

function assertActor(actorId: UserId): void {
  if (!isUserId(actorId)) throw new TypeError("a malformed actor");
}

/**
 * Saves the schedule when `expectedVersion` is the saved one (0 for none
 * yet), and writes `backups_changed` to the change log in the same
 * transaction. `version_conflict` when someone saved in between.
 */
export async function writeBackupSettings(
  db: TransactionalDb,
  input: BackupSettings,
  expectedVersion: number,
  actorId: UserId,
): Promise<BackupSettingsWrite> {
  assertActor(actorId);
  const problem = backupSettingsProblem(input);
  if (problem !== undefined) return { ok: false, code: problem };
  if (!Number.isSafeInteger(expectedVersion) || expectedVersion < 0) {
    return { ok: false, code: "version_conflict" };
  }
  return db.transaction(async (tx) => {
    const values = sql`${input.enabled}::boolean, ${input.frequency}, ${input.weekday}::smallint,
      ${input.minuteOfDay}::smallint, ${input.timeZone}, ${input.keep}::smallint, ${input.kind}`;
    const rows =
      expectedVersion === 0
        ? await tx.rows<SettingsRow>(sql`
            INSERT INTO public.backup_settings
              (id, enabled, frequency, weekday, minute_of_day, time_zone, keep, kind, changed_at)
            VALUES (1, ${values}, clock_timestamp())
            ON CONFLICT (id) DO NOTHING
            RETURNING ${SETTINGS_COLUMNS}`)
        : await tx.rows<SettingsRow>(sql`
            UPDATE public.backup_settings
              SET (enabled, frequency, weekday, minute_of_day, time_zone, keep, kind) = (${values}),
                changed_at = clock_timestamp(), version = version + 1
            WHERE id = 1 AND version = ${expectedVersion}::integer
            RETURNING ${SETTINGS_COLUMNS}`);
    const r = rows[0];
    if (r === undefined) return { ok: false, code: "version_conflict" } as const;
    await insertBackupEvent(tx, { kind: "backups_changed", actorId });
    return { ok: true, settings: settingsOf(r) } as const;
  });
}

/**
 * "Back up now": the background job makes one at its next run (within a
 * few minutes). Saves the default schedule (off) first when none was ever
 * saved. Written to the change log as `backups_changed`.
 */
export async function requestBackup(
  db: TransactionalDb,
  kind: BackupKind,
  actorId: UserId,
): Promise<SavedBackupSettings> {
  assertActor(actorId);
  if (!(BACKUP_KINDS as readonly string[]).includes(kind)) throw new TypeError("a malformed kind");
  return db.transaction(async (tx) => {
    await tx.execute(sql`
      INSERT INTO public.backup_settings (id) VALUES (1) ON CONFLICT (id) DO NOTHING`);
    const rows = await tx.rows<SettingsRow>(sql`
      UPDATE public.backup_settings
        SET requested_at = clock_timestamp(), requested_kind = ${kind}, version = version + 1
      WHERE id = 1
      RETURNING ${SETTINGS_COLUMNS}`);
    await insertBackupEvent(tx, { kind: "backups_changed", actorId });
    const r = rows[0];
    if (r === undefined) throw new Error("the backup settings row is missing");
    return settingsOf(r);
  });
}

/** A backup event for the change log (migration 0301's kinds). */
export type BackupEvent =
  | { readonly kind: "backups_changed"; readonly actorId: UserId }
  | {
      readonly kind: "backup_link_made" | "backup_downloaded";
      readonly actorId: UserId;
      readonly bytes: number;
    };

/** Appends one backup event to the change log (system_events). */
export async function insertBackupEvent(tx: Queryable, event: BackupEvent): Promise<void> {
  assertActor(event.actorId);
  if (event.kind === "backups_changed") {
    await tx.execute(sql`
      INSERT INTO public.system_events (id, actor_id, kind)
      VALUES (${randomUUID()}::uuid, ${event.actorId}::uuid, 'backups_changed')`);
    return;
  }
  if (
    // Checked as data too: a caller in plain JavaScript could send anything.
    !(["backup_link_made", "backup_downloaded"] as unknown[]).includes(event.kind) ||
    !Number.isSafeInteger(event.bytes) ||
    event.bytes < 0
  ) {
    throw new TypeError("insertBackupEvent: a malformed event.");
  }
  await tx.execute(sql`
    INSERT INTO public.system_events (id, actor_id, kind, byte_count)
    VALUES (${randomUUID()}::uuid, ${event.actorId}::uuid, ${event.kind}, ${event.bytes}::bigint)`);
}

// ---------------------------------------------------------------------------
// When a backup is due.

/** The offset of `timeZone` from UTC at `at`, in milliseconds. */
function zoneOffsetMs(at: number, timeZone: string): number {
  const parts = new Intl.DateTimeFormat("en-US", {
    timeZone,
    hourCycle: "h23",
    year: "numeric",
    month: "2-digit",
    day: "2-digit",
    hour: "2-digit",
    minute: "2-digit",
    second: "2-digit",
  }).formatToParts(new Date(at));
  const get = (type: string): number => Number(parts.find((p) => p.type === type)?.value ?? "0");
  const asUtc = Date.UTC(
    get("year"),
    get("month") - 1,
    get("day"),
    get("hour"),
    get("minute"),
    get("second"),
  );
  return asUtc - Math.floor(at / 1000) * 1000;
}

/**
 * The instant a local date and minute of the day name in `timeZone`. A
 * time a clock change skips is taken an hour early; a time that comes
 * twice is the first (S-1854).
 */
export function zonedInstant(
  year: number,
  month: number,
  day: number,
  minuteOfDay: number,
  timeZone: string,
): Date {
  const local = Date.UTC(year, month, day, Math.floor(minuteOfDay / 60), minuteOfDay % 60);
  // The offsets a day either side hold the one before and after any change
  // near this time; the earliest instant the clock shows this time at is it.
  // When it never does (a skipped time), the earlier of the two.
  const aDay = 86_400_000;
  const near = [local - aDay, local + aDay].map((at) => local - zoneOffsetMs(at, timeZone));
  const shown = near.filter((at) => at + zoneOffsetMs(at, timeZone) === local);
  return new Date(Math.min(...(shown.length === 0 ? near : shown)));
}

/** The local calendar date of `at` in `timeZone`, as year, month (0-11), day and weekday. */
function localDate(
  at: Date,
  timeZone: string,
): { year: number; month: number; day: number; weekday: number } {
  const shifted = new Date(at.getTime() + zoneOffsetMs(at.getTime(), timeZone));
  return {
    year: shifted.getUTCFullYear(),
    month: shifted.getUTCMonth(),
    day: shifted.getUTCDate(),
    weekday: shifted.getUTCDay(),
  };
}

/**
 * The latest time a backup was due at or before `now` under `settings`
 * (whether or not it is on), or undefined when none is within the last
 * eight days.
 */
export function lastScheduledAt(settings: BackupSettings, now: Date): Date | undefined {
  const today = localDate(now, settings.timeZone);
  for (let back = 0; back <= 8; back++) {
    const date = new Date(Date.UTC(today.year, today.month, today.day - back));
    if (settings.frequency === "weekly" && date.getUTCDay() !== settings.weekday) continue;
    const at = zonedInstant(
      date.getUTCFullYear(),
      date.getUTCMonth(),
      date.getUTCDate(),
      settings.minuteOfDay,
      settings.timeZone,
    );
    if (at.getTime() <= now.getTime()) return at;
  }
  return undefined;
}

/** The next time a backup is due after `now`, for the Backups tab. */
export function nextScheduledAt(settings: BackupSettings, now: Date): Date | undefined {
  const today = localDate(now, settings.timeZone);
  for (let ahead = 0; ahead <= 8; ahead++) {
    const date = new Date(Date.UTC(today.year, today.month, today.day + ahead));
    if (settings.frequency === "weekly" && date.getUTCDay() !== settings.weekday) continue;
    const at = zonedInstant(
      date.getUTCFullYear(),
      date.getUTCMonth(),
      date.getUTCDate(),
      settings.minuteOfDay,
      settings.timeZone,
    );
    if (at.getTime() > now.getTime()) return at;
  }
  return undefined;
}

// ---------------------------------------------------------------------------
// Runs.

export type BackupOutcome = "ok" | "failed" | "interrupted" | "cancelled";

/** What a run being made is doing (S-3190). */
export type BackupStep = "database" | "files" | "finishing";

/** How far a run is. The totals are known once the files were listed. */
export interface BackupProgress {
  readonly step: BackupStep;
  readonly filesDone: number;
  readonly filesTotal?: number;
  readonly bytesDone: number;
  readonly bytesTotal?: number;
}

/** What a person can ask of the run being made. */
export type BackupAction = "pause" | "resume" | "stop";

export interface BackupRun {
  readonly id: string;
  readonly kind: BackupKind;
  /** When it was due; undefined for one asked for with "Back up now". */
  readonly scheduledFor?: Date;
  readonly startedAt: Date;
  readonly finishedAt?: Date;
  readonly outcome?: BackupOutcome;
  readonly fileName?: string;
  readonly bytes?: number;
  readonly errorCode?: string;
  /** When the file was deleted because newer backups are kept. */
  readonly removedAt?: Date;
  /** How far an unfinished run is, once it has said so (S-3190). */
  readonly progress?: BackupProgress;
  /** Asked for and not done yet; `resume` waits for the background job's next run. */
  readonly asked?: BackupAction;
  /** Set while the run is paused. */
  readonly pausedAt?: Date;
}

interface RunRow {
  id: string;
  kind: BackupKind;
  scheduled_ms: string | null;
  started_ms: string;
  finished_ms: string | null;
  outcome: BackupOutcome | null;
  file_name: string | null;
  byte_count: string | null;
  error_code: string | null;
  removed_ms: string | null;
  step: BackupStep | null;
  files_done: number | null;
  files_total: number | null;
  bytes_done: string | null;
  bytes_total: string | null;
  asked: BackupAction | null;
  paused_ms: string | null;
}

const RUN_COLUMNS = sql`
  id::text AS id, kind,
  (extract(epoch FROM scheduled_for) * 1000)::bigint::text AS scheduled_ms,
  (extract(epoch FROM started_at) * 1000)::bigint::text AS started_ms,
  (extract(epoch FROM finished_at) * 1000)::bigint::text AS finished_ms,
  outcome, file_name, byte_count::text AS byte_count, error_code,
  (extract(epoch FROM removed_at) * 1000)::bigint::text AS removed_ms,
  step, files_done, files_total, bytes_done::text AS bytes_done, bytes_total::text AS bytes_total,
  asked, (extract(epoch FROM paused_at) * 1000)::bigint::text AS paused_ms`;

const at = (ms: string | null): Date | undefined =>
  ms === null ? undefined : new Date(Number(ms));

function runOf(r: RunRow): BackupRun {
  const scheduledFor = at(r.scheduled_ms);
  const finishedAt = at(r.finished_ms);
  const removedAt = at(r.removed_ms);
  const pausedAt = at(r.paused_ms);
  const progress: BackupProgress | undefined =
    r.step === null || r.finished_ms !== null
      ? undefined
      : {
          step: r.step,
          filesDone: r.files_done ?? 0,
          ...(r.files_total === null ? {} : { filesTotal: r.files_total }),
          bytesDone: Number(r.bytes_done ?? "0"),
          ...(r.bytes_total === null ? {} : { bytesTotal: Number(r.bytes_total) }),
        };
  return Object.freeze({
    id: r.id,
    kind: r.kind,
    ...(scheduledFor === undefined ? {} : { scheduledFor }),
    startedAt: new Date(Number(r.started_ms)),
    ...(finishedAt === undefined ? {} : { finishedAt }),
    ...(r.outcome === null ? {} : { outcome: r.outcome }),
    // A planned name (planBackupFile) is shown only once the file is recorded.
    ...(r.file_name === null || r.outcome !== "ok" ? {} : { fileName: r.file_name }),
    ...(r.byte_count === null ? {} : { bytes: Number(r.byte_count) }),
    ...(r.error_code === null ? {} : { errorCode: r.error_code }),
    ...(removedAt === undefined ? {} : { removedAt }),
    ...(progress === undefined ? {} : { progress }),
    ...(r.asked === null ? {} : { asked: r.asked }),
    ...(pausedAt === undefined ? {} : { pausedAt }),
  });
}

/** The latest runs, newest first. */
export async function listBackupRuns(db: Queryable, limit = 50): Promise<readonly BackupRun[]> {
  const n = Math.max(1, Math.min(200, Math.floor(limit)));
  const rows = await db.rows<RunRow>(sql`
    SELECT ${RUN_COLUMNS} FROM public.backup_runs
    ORDER BY started_at DESC, id LIMIT ${n}::integer`);
  return rows.map(runOf);
}

/** One run by its ID, or undefined. */
export async function readBackupRun(db: Queryable, id: string): Promise<BackupRun | undefined> {
  if (!isUserId(id)) return undefined;
  const rows = await db.rows<RunRow>(sql`
    SELECT ${RUN_COLUMNS} FROM public.backup_runs WHERE id = ${id}::uuid`);
  const r = rows[0];
  return r === undefined ? undefined : runOf(r);
}

/**
 * A run whose heartbeat (stamped every minute by the process making it,
 * `beatBackupRun`) is this old is taken to have died with its process.
 */
export const STALE_RUN_MINUTES = 10;

/**
 * The process making a run is still at it. False when the run is no longer
 * open (closed as interrupted for a missed heartbeat): the process must
 * stop, since another run may already have started (S-228).
 */
export async function beatBackupRun(db: Queryable, id: string, attempt?: number): Promise<boolean> {
  if (!isUserId(id)) throw new TypeError("a malformed run");
  const n = await db.execute(sql`
    UPDATE public.backup_runs SET heartbeat_at = clock_timestamp()
    WHERE id = ${id}::uuid AND finished_at IS NULL AND paused_at IS NULL
      AND (${attempt ?? null}::integer IS NULL OR attempt = ${attempt ?? null}::integer)`);
  return n > 0;
}

const whole = (n: number | undefined): number | null =>
  n === undefined ? null : Math.max(0, Math.floor(n));

/**
 * Writes how far a run is and answers what was asked of it meanwhile
 * (S-3190). `open` is false when the run ended or another process carried
 * it on: the caller must stop.
 */
export async function reportBackupProgress(
  db: Queryable,
  id: string,
  attempt: number,
  progress: BackupProgress | undefined,
): Promise<{ readonly open: boolean; readonly asked?: BackupAction }> {
  if (!isUserId(id)) throw new TypeError("a malformed run");
  const rows = await db.rows<{ asked: BackupAction | null }>(
    progress === undefined
      ? sql`SELECT asked FROM public.backup_runs
          WHERE id = ${id}::uuid AND attempt = ${attempt}::integer
            AND finished_at IS NULL AND paused_at IS NULL`
      : sql`UPDATE public.backup_runs
          SET step = ${progress.step}, files_done = ${whole(progress.filesDone)}::integer,
            files_total = ${whole(progress.filesTotal)}::integer,
            bytes_done = ${whole(progress.bytesDone)}::bigint,
            bytes_total = ${whole(progress.bytesTotal)}::bigint
          WHERE id = ${id}::uuid AND attempt = ${attempt}::integer
            AND finished_at IS NULL AND paused_at IS NULL
          RETURNING asked`,
  );
  const r = rows[0];
  if (r === undefined) return { open: false };
  return r.asked === null ? { open: true } : { open: true, asked: r.asked };
}

/**
 * The process making a run put it aside with its unfinished file kept
 * (S-3190). It stays paused when a person asked for that; otherwise (the
 * process is ending, or the pause was taken back meanwhile) the background
 * job's next run carries it on. False when it was asked to stop, or is no
 * longer this process's.
 */
export async function putBackupRunAside(
  db: Queryable,
  id: string,
  attempt: number,
): Promise<boolean> {
  if (!isUserId(id)) throw new TypeError("a malformed run");
  const n = await db.execute(sql`
    UPDATE public.backup_runs
      SET paused_at = clock_timestamp(),
        asked = CASE WHEN asked IS DISTINCT FROM 'pause' THEN 'resume' END
    WHERE id = ${id}::uuid AND attempt = ${attempt}::integer
      AND finished_at IS NULL AND paused_at IS NULL AND asked IS DISTINCT FROM 'stop'`);
  return n > 0;
}

export type BackupActionResult =
  | { readonly ok: true; readonly run: BackupRun }
  | { readonly ok: false; readonly code: "not_found" | "not_running" | "cannot_pause" };

/**
 * A system manager pauses, carries on or stops the run being made. The
 * background job does it within seconds when it is at work, and at its next
 * run for a paused one; a paused run that is stopped ends here. In the
 * change log as `backups_changed`.
 */
export async function askBackupRun(
  db: TransactionalDb,
  id: string,
  action: BackupAction,
  actorId: UserId,
): Promise<BackupActionResult> {
  assertActor(actorId);
  if (!isUserId(id)) return { ok: false, code: "not_found" };
  return db.transaction(async (tx) => {
    const found = await tx.rows<RunRow>(sql`
      SELECT ${RUN_COLUMNS} FROM public.backup_runs WHERE id = ${id}::uuid FOR UPDATE`);
    const r = found[0];
    if (r === undefined) return { ok: false, code: "not_found" } as const;
    if (r.outcome !== null) return { ok: false, code: "not_running" } as const;
    const paused = r.paused_ms !== null;
    let change;
    if (action === "stop") {
      change = paused
        ? sql`finished_at = clock_timestamp(), outcome = 'cancelled', error_code = 'cancelled',
              asked = NULL, paused_at = NULL`
        : sql`asked = 'stop'`;
    } else if (r.asked === "stop") {
      return { ok: false, code: "not_running" } as const;
    } else if (action === "pause") {
      // pg_dump can't be put aside and carried on, so a database backup can only be stopped.
      if (r.kind !== "full") return { ok: false, code: "cannot_pause" } as const;
      change = paused ? sql`asked = NULL` : sql`asked = 'pause'`;
    } else {
      change = paused ? sql`asked = 'resume'` : sql`asked = NULL`;
    }
    const rows = await tx.rows<RunRow>(sql`
      UPDATE public.backup_runs SET ${change} WHERE id = ${id}::uuid RETURNING ${RUN_COLUMNS}`);
    await insertBackupEvent(tx, { kind: "backups_changed", actorId });
    const after = rows[0];
    if (after === undefined) return { ok: false, code: "not_found" } as const;
    return { ok: true, run: runOf(after) } as const;
  });
}

/** Takes back a "Back up now" the background job hasn't started. False when none was waiting. */
export async function withdrawBackupRequest(
  db: TransactionalDb,
  actorId: UserId,
): Promise<boolean> {
  assertActor(actorId);
  return db.transaction(async (tx) => {
    const n = await tx.execute(sql`
      UPDATE public.backup_settings
        SET requested_at = NULL, requested_kind = NULL, version = version + 1
      WHERE id = 1 AND requested_at IS NOT NULL`);
    if (n === 0) return false;
    await insertBackupEvent(tx, { kind: "backups_changed", actorId });
    return true;
  });
}

/** Ended runs whose unfinished file may still be in the backup folder. */
export async function endedRunsWithPartials(
  db: Queryable,
): Promise<readonly { readonly id: string; readonly fileName: string }[]> {
  const rows = await db.rows<{ id: string; file_name: string }>(sql`
    SELECT id::text AS id, file_name FROM public.backup_runs
    WHERE partial_kept AND finished_at IS NOT NULL AND file_name IS NOT NULL
    ORDER BY started_at DESC, id LIMIT 20`);
  return rows
    .filter((r) => isBackupFileName(r.file_name))
    .map((r) => ({ id: r.id, fileName: r.file_name }));
}

/** Records that an ended run's unfinished file is gone. */
export async function markPartialRemoved(db: Queryable, id: string): Promise<void> {
  if (!isUserId(id)) throw new TypeError("a malformed run");
  await db.execute(sql`
    UPDATE public.backup_runs SET partial_kept = false
    WHERE id = ${id}::uuid AND finished_at IS NOT NULL`);
}

/** A paused backup is ended after this long, so it never holds up the schedule or the disk. */
export const PAUSED_HOURS = 24;
/** The most times one run is carried on. */
export const MAX_BACKUP_ATTEMPTS = 200;

export type BackupClaim =
  | {
      readonly claimed: true;
      readonly run: BackupRun;
      readonly settings: SavedBackupSettings;
      /** How late a scheduled run starts, in milliseconds (0 for "Back up now" or another try). */
      readonly lateMs: number;
      /** Runs found dead (no heartbeat) and closed as interrupted by this claim. */
      readonly closedStale: number;
      /** 1, or more when an earlier process began this run (S-3190). */
      readonly attempt: number;
      /** The name an earlier process gave the run's file: carry on with it. */
      readonly carryOn?: string;
    }
  | {
      readonly claimed: false;
      readonly reason: "off" | "not_due" | "busy";
      readonly closedStale?: number;
    };

/** How long after a scheduled backup failed it is tried again (S-1448). */
export const BACKUP_RETRY_AFTER_MINUTES = 60;
/** How many times more a scheduled backup that failed is tried, before the next scheduled time. */
export const BACKUP_RETRIES = 3;

/**
 * Whether the scheduled time `due` still needs a run: `first` when none was
 * started, `again` when every one failed or was cut off, the last over an
 * hour ago, and tries are left (S-1448). A good backup of the same kind (or
 * a full one, which holds the database too) made since the first try, "Back
 * up now" included, ends it.
 */
async function scheduledTry(
  tx: Queryable,
  due: Date,
  kind: BackupKind,
): Promise<"first" | "again" | "no"> {
  const rows = await tx.rows<{ tries: number; open: boolean; waited: boolean; good: boolean }>(sql`
    WITH tried AS (
      SELECT started_at, finished_at FROM public.backup_runs
      WHERE scheduled_for >= ${due.toISOString()}::timestamptz
    )
    SELECT count(*)::integer AS tries,
      coalesce(bool_or(finished_at IS NULL), false) AS open,
      coalesce(max(finished_at) <= clock_timestamp()
        - make_interval(mins => ${BACKUP_RETRY_AFTER_MINUTES}::integer), false) AS waited,
      EXISTS (SELECT 1 FROM public.backup_runs AS made
        WHERE made.outcome = 'ok' AND made.kind IN (${kind}, 'full')
          AND made.started_at >= (SELECT min(started_at) FROM tried))
        -- A person stopped it: not to be started again before the next time (S-3190).
        OR EXISTS (SELECT 1 FROM public.backup_runs AS stopped
          WHERE stopped.outcome = 'cancelled'
            AND stopped.scheduled_for >= ${due.toISOString()}::timestamptz) AS good
    FROM tried`);
  const r = rows[0];
  if (r === undefined || r.tries === 0) return "first";
  return !r.open && !r.good && r.waited && r.tries <= BACKUP_RETRIES ? "again" : "no";
}

/**
 * Claims the one run allowed at a time, when one is due at `now`: a "Back
 * up now" waiting, or the latest scheduled time after the schedule was last
 * saved that has no run yet, or only failed ones (`scheduledTry`). A run whose heartbeat is
 * `STALE_RUN_MINUTES` old is closed as interrupted first. Everything happens in one transaction under
 * the settings row's lock, so two background jobs can't both claim.
 */
export async function claimBackupRun(db: TransactionalDb, now: Date): Promise<BackupClaim> {
  return db.transaction(async (tx) => {
    const rows = await tx.rows<SettingsRow>(sql`
      SELECT ${SETTINGS_COLUMNS} FROM public.backup_settings WHERE id = 1 FOR UPDATE`);
    const r = rows[0];
    if (r === undefined) return { claimed: false, reason: "off" } as const;
    const settings = settingsOf(r);
    const isStale = sql`finished_at IS NULL AND paused_at IS NULL
      AND heartbeat_at < clock_timestamp() - make_interval(mins => ${STALE_RUN_MINUTES}::integer)`;
    // Its process died after a person asked it to stop: it has stopped.
    await tx.execute(sql`
      UPDATE public.backup_runs
        SET finished_at = clock_timestamp(), outcome = 'cancelled', error_code = 'cancelled',
          asked = NULL
      WHERE ${isStale} AND asked = 'stop'`);
    // A full backup the host ended is carried on from its unfinished file,
    // as long as it gets further each time (S-3190).
    await tx.execute(sql`
      UPDATE public.backup_runs
        SET paused_at = clock_timestamp(),
          asked = CASE WHEN asked IS DISTINCT FROM 'pause' THEN 'resume' END
      WHERE ${isStale} AND partial_kept AND attempt < ${MAX_BACKUP_ATTEMPTS}::integer
        AND (attempt < 3 OR bytes_done > coalesce(resumed_bytes, 0))`);
    const closedStale =
      (await tx.execute(sql`
        UPDATE public.backup_runs
          SET finished_at = clock_timestamp(), outcome = 'interrupted',
            error_code = 'interrupted', asked = NULL
        WHERE ${isStale}`)) +
      (await tx.execute(sql`
        UPDATE public.backup_runs
          SET finished_at = clock_timestamp(), outcome = 'interrupted',
            error_code = 'paused_too_long', paused_at = NULL
        WHERE finished_at IS NULL AND asked IS NULL
          AND paused_at < clock_timestamp() - make_interval(hours => ${PAUSED_HOURS}::integer)`));
    const stale = closedStale > 0 ? { closedStale } : {};
    const resumed = await tx.rows<RunRow & { planned: string | null; attempt: number }>(sql`
      UPDATE public.backup_runs
        SET paused_at = NULL, asked = NULL, heartbeat_at = clock_timestamp(),
          attempt = attempt + 1, resumed_bytes = bytes_done
      WHERE finished_at IS NULL AND paused_at IS NOT NULL AND asked = 'resume'
        AND attempt < 1000
      RETURNING ${RUN_COLUMNS}, file_name AS planned, attempt::integer AS attempt`);
    const on = resumed[0];
    if (on !== undefined) {
      return {
        claimed: true,
        run: runOf(on),
        settings,
        lateMs: 0,
        closedStale,
        attempt: on.attempt,
        ...(on.planned === null ? {} : { carryOn: on.planned }),
      } as const;
    }
    const busy = await tx.rows(sql`SELECT 1 FROM public.backup_runs WHERE finished_at IS NULL`);
    let kind: BackupKind;
    let scheduledFor: Date | undefined;
    let again = false;
    if (settings.requestedAt !== undefined) {
      if (busy.length > 0) return { claimed: false, reason: "busy", ...stale } as const;
      kind = settings.requestedKind ?? settings.kind;
      await tx.execute(sql`
        UPDATE public.backup_settings SET requested_at = NULL, requested_kind = NULL WHERE id = 1`);
    } else {
      if (!settings.enabled) return { claimed: false, reason: "off", ...stale } as const;
      const due = lastScheduledAt(settings, now);
      if (due === undefined || due.getTime() <= settings.changedAt.getTime()) {
        return { claimed: false, reason: "not_due", ...stale } as const;
      }
      const needed = await scheduledTry(tx, due, settings.kind);
      if (needed === "no") return { claimed: false, reason: "not_due", ...stale } as const;
      if (busy.length > 0) return { claimed: false, reason: "busy", ...stale } as const;
      kind = settings.kind;
      scheduledFor = due;
      again = needed === "again";
    }
    const inserted = await tx.rows<RunRow>(sql`
      INSERT INTO public.backup_runs (id, kind, scheduled_for, started_at, heartbeat_at)
      VALUES (${randomUUID()}::uuid, ${kind}, ${scheduledFor?.toISOString() ?? null}::timestamptz,
              clock_timestamp(), clock_timestamp())
      RETURNING ${RUN_COLUMNS}`);
    const run = inserted[0];
    if (run === undefined) throw new Error("the backup run was not recorded");
    return {
      claimed: true,
      run: runOf(run),
      settings,
      lateMs:
        scheduledFor === undefined || again
          ? 0
          : Math.max(0, now.getTime() - scheduledFor.getTime()),
      closedStale,
      attempt: 1,
    } as const;
  });
}

const ERROR_CODE = /^[a-z_]{1,40}$/;

/**
 * Records how a claimed run ended. A finished run is never changed again,
 * except that a good file still finishes a run closed as interrupted for a
 * missed heartbeat (its process was only slow), so the file is kept track of.
 */
export async function finishBackupRun(
  db: Queryable,
  id: string,
  result:
    | { readonly outcome: "ok"; readonly fileName: string; readonly bytes: number }
    | {
        readonly outcome: "failed" | "interrupted" | "cancelled";
        readonly errorCode: string;
      },
  /** Which try is ending it: one taken for dead never ends the one that carried on (S-3190). */
  attempt?: number,
): Promise<void> {
  if (!isUserId(id)) throw new TypeError("a malformed run");
  const mine = sql`(${attempt ?? null}::integer IS NULL OR attempt = ${attempt ?? null}::integer)`;
  if (result.outcome === "ok") {
    if (!isBackupFileName(result.fileName) || !Number.isSafeInteger(result.bytes)) {
      throw new TypeError("a malformed run result");
    }
    await db.execute(sql`
      UPDATE public.backup_runs
        SET finished_at = clock_timestamp(), outcome = 'ok', file_name = ${result.fileName},
          byte_count = ${result.bytes}::bigint, error_code = NULL, asked = NULL, paused_at = NULL
      WHERE id = ${id}::uuid AND ${mine}
        AND (file_name IS NULL OR file_name = ${result.fileName})
        AND (finished_at IS NULL OR (outcome = 'interrupted' AND byte_count IS NULL))`);
    return;
  }
  const code = ERROR_CODE.test(result.errorCode) ? result.errorCode : "failed";
  await db.execute(sql`
    UPDATE public.backup_runs
      SET finished_at = clock_timestamp(), outcome = ${result.outcome}, error_code = ${code},
        asked = NULL, paused_at = NULL
    WHERE id = ${id}::uuid AND finished_at IS NULL AND ${mine}`);
}

/**
 * Writes the name a claimed run's file will have on the run before the file
 * is made (S-228), so a file put in place by a process killed before it
 * could record it belongs to exactly one run: never guessed by time, and
 * never another install's file in a shared folder. False when the run is no
 * longer open or already has a name. Only a good run shows its name.
 */
export async function planBackupFile(
  db: Queryable,
  id: string,
  fileName: string,
): Promise<boolean> {
  if (!isUserId(id) || !isBackupFileName(fileName)) throw new TypeError("a malformed run");
  const n = await db.execute(sql`
    UPDATE public.backup_runs SET file_name = ${fileName}, partial_kept = (kind = 'full')
    WHERE id = ${id}::uuid AND finished_at IS NULL AND file_name IS NULL`);
  return n > 0;
}

/**
 * Interrupted runs that had named their file (planBackupFile) but never
 * recorded it: the file may be in place, finished, with nobody counting it.
 * Started in the last week, newest first, at most 20.
 */
export async function unadoptedBackupRuns(
  db: Queryable,
): Promise<readonly { readonly id: string; readonly fileName: string }[]> {
  const rows = await db.rows<{ id: string; file_name: string }>(sql`
    SELECT id::text AS id, file_name FROM public.backup_runs
    WHERE outcome = 'interrupted' AND file_name IS NOT NULL AND byte_count IS NULL
      AND started_at > clock_timestamp() - interval '7 days'
    ORDER BY started_at DESC, id LIMIT 20`);
  return rows
    .filter((r) => isBackupFileName(r.file_name))
    .map((r) => ({ id: r.id, fileName: r.file_name }));
}

/**
 * Failed runs that had named their file (planBackupFile) and never recorded
 * it (S-392): a file of such a run that is in the folder belongs to nobody
 * and is never adopted, so it is removed. Started in the last week, newest
 * first, at most 20.
 */
export async function failedBackupFileNames(
  db: Queryable,
): Promise<readonly { readonly id: string; readonly fileName: string }[]> {
  const rows = await db.rows<{ id: string; file_name: string }>(sql`
    SELECT id::text AS id, file_name FROM public.backup_runs
    WHERE outcome = 'failed' AND file_name IS NOT NULL AND byte_count IS NULL
      AND started_at > clock_timestamp() - interval '7 days'
    ORDER BY started_at DESC, id LIMIT 20`);
  return rows
    .filter((r) => isBackupFileName(r.file_name))
    .map((r) => ({ id: r.id, fileName: r.file_name }));
}

/**
 * Adopts the finished file of an interrupted run that had named it (S-228):
 * the run becomes a good one with the file's size, so the number kept
 * counts it and the oldest are deleted as usual. False when the run isn't
 * such a run (any more).
 */
export async function adoptBackupFile(db: Queryable, id: string, bytes: number): Promise<boolean> {
  if (!isUserId(id) || !Number.isSafeInteger(bytes) || bytes < 0) {
    throw new TypeError("a malformed run result");
  }
  const n = await db.execute(sql`
    UPDATE public.backup_runs
      SET outcome = 'ok', byte_count = ${bytes}::bigint, error_code = NULL
    WHERE id = ${id}::uuid AND outcome = 'interrupted' AND file_name IS NOT NULL
      AND byte_count IS NULL`);
  return n > 0;
}

/**
 * The backups of `kind` kept beyond the newest `keep` good ones of that
 * kind, oldest last: to delete. Each kind is counted on its own, so a
 * database backup asked for never pushes out the only full one.
 */
export async function backupsBeyond(
  db: Queryable,
  keep: number,
  kind: BackupKind,
): Promise<readonly BackupRun[]> {
  if (!(BACKUP_KINDS as readonly string[]).includes(kind)) throw new TypeError("a malformed kind");
  const n = Math.max(1, Math.min(MAX_KEPT_BACKUPS, Math.floor(keep)));
  const rows = await db.rows<RunRow>(sql`
    SELECT ${RUN_COLUMNS} FROM public.backup_runs
    WHERE outcome = 'ok' AND removed_at IS NULL AND kind = ${kind}
    ORDER BY started_at DESC, id OFFSET ${n}::integer`);
  // A backup someone is downloading (a link still good) is kept until it ends.
  const busy = new Set(
    (
      await db.rows<{ run_id: string }>(sql`
        SELECT DISTINCT run_id::text AS run_id FROM public.backup_links
        WHERE CASE WHEN first_used_at IS NULL THEN expires_at > clock_timestamp()
                   ELSE used_until > clock_timestamp() END`)
    ).map((r) => r.run_id),
  );
  return rows.filter((r) => !busy.has(r.id)).map(runOf);
}

/** Records that a run's file was deleted. */
export async function markBackupRemoved(db: Queryable, id: string): Promise<void> {
  if (!isUserId(id)) throw new TypeError("a malformed run");
  await db.execute(sql`
    UPDATE public.backup_runs SET removed_at = clock_timestamp()
    WHERE id = ${id}::uuid AND outcome = 'ok' AND removed_at IS NULL`);
}

/**
 * A backup file's name, as Oculus makes it: the kind, the time (UTC) and
 * eight random hex digits. Never a path.
 */
export const BACKUP_FILE_NAME =
  /^oculus-(database|full)-[0-9]{8}T[0-9]{6}Z-[0-9a-f]{8}\.(oculus-backup|oculus-full\.tar)$/;

export function isBackupFileName(name: unknown): name is string {
  if (typeof name !== "string" || !BACKUP_FILE_NAME.test(name)) return false;
  const full = name.startsWith("oculus-full-");
  return full === name.endsWith(".oculus-full.tar");
}

/** A new file name for a backup of `kind` made at `when`. */
export function backupFileName(kind: BackupKind, when: Date, random: string): string {
  if (!/^[0-9a-f]{8}$/.test(random)) throw new TypeError("a malformed random part");
  const stamp = when
    .toISOString()
    .replace(/\.\d{3}Z$/, "Z")
    .replace(/[-:]/g, "");
  return `oculus-${kind}-${stamp}-${random}.${kind === "full" ? "oculus-full.tar" : "oculus-backup"}`;
}
