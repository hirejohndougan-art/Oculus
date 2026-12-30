// Scheduled backups' settings and runs (T-130a, D-284, migration 0301), as
// the writer role.
import { randomUUID } from "node:crypto";
import { afterAll, beforeAll, beforeEach, describe, expect, it } from "vitest";
import type { UserId } from "@oculus/core";
import { openDatabase, type Database, type Queryable, type Row } from "./client.js";
import { migrate } from "./migrate.js";
import { grantWriterRole } from "./roles.js";
import {
  adoptBackupFile,
  askBackupRun,
  endedRunsWithPartials,
  putBackupRunAside,
  readBackupRun,
  reportBackupProgress,
  withdrawBackupRequest,
  backupFileName,
  backupSettingsProblem,
  backupsBeyond,
  beatBackupRun,
  claimBackupRun,
  DEFAULT_BACKUP_SETTINGS,
  finishBackupRun,
  insertBackupEvent,
  isBackupFileName,
  lastScheduledAt,
  listBackupRuns,
  markBackupRemoved,
  nextScheduledAt,
  readBackupSettings,
  requestBackup,
  planBackupFile,
  unadoptedBackupRuns,
  writeBackupSettings,
  zonedInstant,
  type BackupSettings,
} from "./scheduled-backups.js";
import { hasActiveSecondFactor } from "./backup-links.js";
import { sql, type Sql } from "./sql.js";
import { freshDatabase, type TestDatabase } from "./test-database.fixtures.js";

let testDb: TestDatabase;
let owner: Database;
const role = `backup_writer_${String(process.pid)}`;
const ROOT = randomUUID() as UserId;

const asWriter = <T>(work: (q: Queryable) => Promise<T>): Promise<T> =>
  owner.transaction(async (q) => {
    await q.rows(sql`SELECT set_config('role', ${role}, true)`);
    return work(q);
  });
const db: Database = {
  rows: <R extends Row = Row>(query: Sql) => asWriter((q) => q.rows<R>(query)),
  execute: (query: Sql) => asWriter((q) => q.execute(query)),
  transaction: (work) => asWriter(work),
  close: () => Promise.resolve(),
};

beforeAll(async () => {
  testDb = await freshDatabase();
  await migrate({ connectionString: testDb.url });
  owner = openDatabase(testDb.url, { max: 4 });
  await owner.transaction(async (q) => {
    await q.rows(sql`SELECT set_config('oculus_test.role', ${role}, true)`);
    await q.execute(sql`DO $$ BEGIN
      EXECUTE format('CREATE ROLE %I NOLOGIN', current_setting('oculus_test.role'));
    END $$`);
  });
  await owner.transaction((q) => grantWriterRole(q, role));
  const hash = "$scrypt$ln=14,r=8,p=5$" + "A".repeat(22) + "$" + "A".repeat(43);
  await owner.execute(sql`INSERT INTO public.users
    (id, email, display_name, password_hash, system_admin, bootstrap)
    VALUES (${ROOT}::uuid, 'root@example.org', 'Root', ${hash}, true, true)`);
}, 120_000);
afterAll(async () => {
  await owner.close();
  await testDb.drop();
});
beforeEach(async () => {
  await owner.execute(sql`DELETE FROM public.backup_runs`);
  await owner.execute(sql`DELETE FROM public.backup_settings`);
});

const daily: BackupSettings = {
  ...DEFAULT_BACKUP_SETTINGS,
  enabled: true,
  minuteOfDay: 2 * 60 + 30,
  timeZone: "America/Chicago",
};

/** Sets when the schedule was saved, as if long ago. */
async function savedLongAgo(): Promise<void> {
  await owner.execute(sql`UPDATE public.backup_settings SET changed_at = '2026-01-01T00:00:00Z'`);
}

describe("the schedule's times", () => {
  it("reads a time of day in the schedule's own time zone, across clock changes", () => {
    // 02:30 in Chicago: CST (UTC-6) in December, CDT (UTC-5) in July.
    expect(zonedInstant(2026, 11, 7, 150, "America/Chicago").toISOString()).toBe(
      "2026-12-07T08:30:00.000Z",
    );
    expect(zonedInstant(2026, 6, 7, 150, "America/Chicago").toISOString()).toBe(
      "2026-07-07T07:30:00.000Z",
    );
    expect(zonedInstant(2026, 0, 1, 0, "UTC").toISOString()).toBe("2026-01-01T00:00:00.000Z");
    // A time the clock skips (2026-03-08 02:30 in Chicago) still gives one instant.
    const skipped = zonedInstant(2026, 2, 8, 150, "America/Chicago");
    expect(skipped.toISOString()).toBe("2026-03-08T07:30:00.000Z");
  });

  it("keeps to the time on the clock the day it changes, and takes the first of two (S-1854)", () => {
    // 2026-11-01, Chicago: 02:00 becomes 01:00. 04:00 is CST that day, not an hour early.
    expect(zonedInstant(2026, 10, 1, 240, "America/Chicago").toISOString()).toBe(
      "2026-11-01T10:00:00.000Z",
    );
    // 01:30 comes twice: the first, still CDT.
    expect(zonedInstant(2026, 10, 1, 90, "America/Chicago").toISOString()).toBe(
      "2026-11-01T06:30:00.000Z",
    );
    // The day it goes forward: 04:00 is CDT.
    expect(zonedInstant(2026, 2, 8, 240, "America/Chicago").toISOString()).toBe(
      "2026-03-08T09:00:00.000Z",
    );
    // East of Greenwich: 2026-04-05 in Sydney, 02:30 comes twice; the first is UTC+11.
    expect(zonedInstant(2026, 3, 5, 150, "Australia/Sydney").toISOString()).toBe(
      "2026-04-04T15:30:00.000Z",
    );
  });

  it("finds the latest due time and the next one, daily and weekly", () => {
    const now = new Date("2026-12-07T10:00:00Z"); // Monday 04:00 in Chicago
    expect(lastScheduledAt(daily, now)?.toISOString()).toBe("2026-12-07T08:30:00.000Z");
    expect(nextScheduledAt(daily, now)?.toISOString()).toBe("2026-12-08T08:30:00.000Z");
    const early = new Date("2026-12-07T08:00:00Z"); // before today's
    expect(lastScheduledAt(daily, early)?.toISOString()).toBe("2026-12-06T08:30:00.000Z");
    const weekly = { ...daily, frequency: "weekly" as const, weekday: 3 }; // Wednesday
    expect(lastScheduledAt(weekly, now)?.toISOString()).toBe("2026-12-02T08:30:00.000Z");
    expect(nextScheduledAt(weekly, now)?.toISOString()).toBe("2026-12-09T08:30:00.000Z");
  });

  it("checks every field and refuses anything else", () => {
    expect(backupSettingsProblem(daily)).toBeUndefined();
    expect(backupSettingsProblem({ ...daily, extra: 1 })).toBe("bad_settings");
    expect(backupSettingsProblem({ ...daily, keep: 0 })).toBe("bad_keep");
    expect(backupSettingsProblem({ ...daily, keep: 61 })).toBe("bad_keep");
    expect(backupSettingsProblem({ ...daily, minuteOfDay: 1440 })).toBe("bad_time");
    expect(backupSettingsProblem({ ...daily, timeZone: "Mars/Olympus" })).toBe("bad_time_zone");
    expect(backupSettingsProblem({ ...daily, timeZone: "../etc" })).toBe("bad_time_zone");
    expect(backupSettingsProblem({ ...daily, kind: "everything" })).toBe("bad_kind");
    expect(backupSettingsProblem({ ...daily, weekday: 7 })).toBe("bad_weekday");
    expect(backupSettingsProblem(null)).toBe("bad_settings");
  });

  it("names files only as Oculus makes them", () => {
    const name = backupFileName("database", new Date("2026-12-07T08:30:00.123Z"), "0a1b2c3d");
    expect(name).toBe("oculus-database-20261207T083000Z-0a1b2c3d.oculus-backup");
    expect(isBackupFileName(name)).toBe(true);
    expect(isBackupFileName(backupFileName("full", new Date(), "00000000"))).toBe(true);
    expect(isBackupFileName("../" + name)).toBe(false);
    expect(isBackupFileName(name.replace(".oculus-backup", ".oculus-full.tar"))).toBe(false);
    expect(isBackupFileName("oculus-database-20261207T083000Z-0a1b2c3d.oculus-backup/x")).toBe(
      false,
    );
  });
});

describe("the saved schedule", () => {
  it("is off until saved, then saved with the change log, refusing a stale version", async () => {
    const before = await readBackupSettings(db);
    expect(before).toMatchObject({ enabled: false, version: 0 });
    const saved = await writeBackupSettings(db, daily, 0, ROOT);
    expect(saved).toMatchObject({ ok: true, settings: { enabled: true, version: 1 } });
    expect(await writeBackupSettings(db, daily, 0, ROOT)).toEqual({
      ok: false,
      code: "version_conflict",
    });
    expect(await writeBackupSettings(db, { ...daily, keep: 3 }, 1, ROOT)).toMatchObject({
      ok: true,
      settings: { keep: 3, version: 2 },
    });
    expect(await writeBackupSettings(db, { ...daily, keep: 0 }, 2, ROOT)).toEqual({
      ok: false,
      code: "bad_keep",
    });
    const events = await owner.rows<{ kind: string }>(sql`
      SELECT kind FROM public.system_events WHERE actor_id = ${ROOT}::uuid AND kind = 'backups_changed'`);
    expect(events.length).toBeGreaterThanOrEqual(2);
  });

  it("writes link and download events with a size, and refuses malformed ones", async () => {
    await insertBackupEvent(db, { kind: "backup_link_made", actorId: ROOT, bytes: 1234 });
    await insertBackupEvent(db, { kind: "backup_downloaded", actorId: ROOT, bytes: 1234 });
    await expect(
      insertBackupEvent(db, { kind: "backup_downloaded", actorId: ROOT, bytes: -1 }),
    ).rejects.toThrow(TypeError);
    // The database refuses a download without a person or a size, too.
    await expect(
      owner.execute(sql`INSERT INTO public.system_events (id, kind, byte_count)
        VALUES (gen_random_uuid(), 'backup_downloaded', 1)`),
    ).rejects.toMatchObject({ code: "23514" });
    await expect(
      owner.execute(sql`INSERT INTO public.system_events (id, actor_id, kind)
        VALUES (gen_random_uuid(), ${ROOT}::uuid, 'backup_downloaded')`),
    ).rejects.toMatchObject({ code: "23514" });
  });
});

describe("claiming runs", () => {
  const now = new Date("2026-12-07T10:00:00Z");

  it("claims nothing while off or before the first save", async () => {
    expect(await claimBackupRun(db, now)).toEqual({ claimed: false, reason: "off" });
    await writeBackupSettings(db, { ...daily, enabled: false }, 0, ROOT);
    await savedLongAgo();
    expect(await claimBackupRun(db, now)).toEqual({ claimed: false, reason: "off" });
  });

  it("never counts a time from before the schedule was saved as due", async () => {
    await writeBackupSettings(db, daily, 0, ROOT);
    // Saved just now: today's 02:30 is in the past but before the save.
    expect(await claimBackupRun(db, new Date())).toMatchObject({ claimed: false });
  });

  it("claims a due time once, says how late it is, and one run at a time", async () => {
    await writeBackupSettings(db, daily, 0, ROOT);
    await savedLongAgo();
    const first = await claimBackupRun(db, now);
    expect(first).toMatchObject({ claimed: true, run: { kind: "database" } });
    if (!first.claimed) throw new Error("unreachable");
    expect(first.run.scheduledFor?.toISOString()).toBe("2026-12-07T08:30:00.000Z");
    expect(first.lateMs).toBe(90 * 60 * 1000);
    // The same time again: not due (it has a run), even after the run ends.
    expect(await claimBackupRun(db, now)).toEqual({ claimed: false, reason: "not_due" });
    await finishBackupRun(db, first.run.id, { outcome: "failed", errorCode: "no_tools" });
    expect(await claimBackupRun(db, now)).toEqual({ claimed: false, reason: "not_due" });
    // "Back up now" while a run is unfinished waits.
    const tomorrow = new Date("2026-12-08T09:00:00Z");
    const second = await claimBackupRun(db, tomorrow);
    expect(second.claimed).toBe(true);
    await requestBackup(db, "database", ROOT);
    expect(await claimBackupRun(db, tomorrow)).toEqual({ claimed: false, reason: "busy" });
    if (!second.claimed) throw new Error("unreachable");
    await finishBackupRun(db, second.run.id, {
      outcome: "ok",
      fileName: backupFileName("database", tomorrow, "00000001"),
      bytes: 10,
    });
    const asked = await claimBackupRun(db, tomorrow);
    expect(asked).toMatchObject({ claimed: true, lateMs: 0 });
    if (!asked.claimed) throw new Error("unreachable");
    expect(asked.run.scheduledFor).toBeUndefined();
    expect((await readBackupSettings(db)).requestedAt).toBeUndefined();
  });

  describe("a scheduled backup that failed (S-1448)", () => {
    const weekly: BackupSettings = { ...daily, frequency: "weekly", weekday: 1 };
    const later = new Date("2026-12-07T14:00:00Z");
    /** Every run so far, as if made `hours` earlier. */
    const hoursAgo = (hours: number) =>
      owner.execute(sql`UPDATE public.backup_runs
        SET started_at = started_at - make_interval(hours => ${hours}::integer),
          finished_at = finished_at - make_interval(hours => ${hours}::integer)`);
    const claimed = async (at: Date) => {
      const claim = await claimBackupRun(db, at);
      if (!claim.claimed) throw new Error(`not claimed: ${claim.reason}`);
      return claim;
    };
    const failed = { outcome: "failed", errorCode: "failed" } as const;

    it("is tried again after an hour, at most three times, then waits for the next time", async () => {
      await writeBackupSettings(db, weekly, 0, ROOT);
      await savedLongAgo();
      const first = await claimed(now);
      await finishBackupRun(db, first.run.id, failed);
      expect(await claimBackupRun(db, later)).toEqual({ claimed: false, reason: "not_due" });
      for (let i = 0; i < 3; i++) {
        await hoursAgo(1);
        const again = await claimed(later);
        expect(again.run.scheduledFor).toEqual(first.run.scheduledFor);
        // Another try isn't a backup that was missed.
        expect(again.lateMs).toBe(0);
        // Not while it runs, and not at once when it ends badly.
        expect(await claimBackupRun(db, later)).toEqual({ claimed: false, reason: "not_due" });
        await finishBackupRun(db, again.run.id, { outcome: "interrupted", errorCode: "failed" });
        expect(await claimBackupRun(db, later)).toEqual({ claimed: false, reason: "not_due" });
      }
      await hoursAgo(5);
      expect(await claimBackupRun(db, later)).toEqual({ claimed: false, reason: "not_due" });
      const next = await claimed(new Date("2026-12-14T09:00:00Z"));
      expect(next.run.scheduledFor?.toISOString()).toBe("2026-12-14T08:30:00.000Z");
    });

    it("isn't tried again once a good one is made, by the schedule or by hand", async () => {
      await writeBackupSettings(db, { ...weekly, kind: "full" }, 0, ROOT);
      await savedLongAgo();
      await finishBackupRun(db, (await claimed(now)).run.id, failed);
      const byHand = async (kind: "database" | "full", random: string) => {
        await requestBackup(db, kind, ROOT);
        const { run } = await claimed(later);
        const fileName = backupFileName(kind, later, random);
        await finishBackupRun(db, run.id, { outcome: "ok", fileName, bytes: 1 });
      };
      // The database alone doesn't stand in for a full backup.
      await byHand("database", "00000001");
      await hoursAgo(1);
      await finishBackupRun(db, (await claimed(later)).run.id, failed);
      await byHand("full", "00000002");
      await hoursAgo(2);
      expect(await claimBackupRun(db, later)).toEqual({ claimed: false, reason: "not_due" });
    });
  });

  it("allows only one unfinished run, even when two claims race", async () => {
    await writeBackupSettings(db, daily, 0, ROOT);
    await savedLongAgo();
    const results = await Promise.all([claimBackupRun(db, now), claimBackupRun(db, now)]);
    expect(results.filter((r) => r.claimed)).toHaveLength(1);
    await expect(
      owner.execute(
        sql`INSERT INTO public.backup_runs (id, kind) VALUES (gen_random_uuid(), 'database')`,
      ),
    ).rejects.toMatchObject({ code: "23505" });
  });

  it("closes a run whose heartbeat stopped as interrupted, and says so", async () => {
    await requestBackup(db, "database", ROOT);
    const claim = await claimBackupRun(db, now);
    expect(claim.claimed).toBe(true);
    if (!claim.claimed) throw new Error("unreachable");
    // A long run that still beats is left alone.
    await owner.execute(
      sql`UPDATE public.backup_runs SET started_at = clock_timestamp() - interval '13 hours'`,
    );
    await beatBackupRun(db, claim.run.id);
    await requestBackup(db, "database", ROOT);
    expect(await claimBackupRun(db, now)).toEqual({ claimed: false, reason: "busy" });
    await owner.execute(
      sql`UPDATE public.backup_runs SET heartbeat_at = clock_timestamp() - interval '11 minutes'`,
    );
    expect(await claimBackupRun(db, now)).toMatchObject({ claimed: true, closedStale: 1 });
    // The slow process's good file still finishes its run.
    await finishBackupRun(db, claim.run.id, {
      outcome: "ok",
      fileName: backupFileName("database", now, "000000aa"),
      bytes: 5,
    });
    const runs = await listBackupRuns(db);
    expect(runs.map((r) => r.outcome)).toEqual([undefined, "ok"]);
  });

  it("tells a run whose heartbeat was missed to stop, and adopts its file (S-228)", async () => {
    await requestBackup(db, "database", ROOT);
    const claim = await claimBackupRun(db, now);
    if (!claim.claimed) throw new Error("unreachable");
    expect(await beatBackupRun(db, claim.run.id)).toBe(true);
    // Started from the clock, not a fixed day: unadoptedBackupRuns looks back
    // a week from the clock, so a fixed start aged out of it (S-545).
    await owner.execute(sql`UPDATE public.backup_runs
      SET started_at = clock_timestamp() - interval '12 minutes',
        heartbeat_at = clock_timestamp() - interval '11 minutes'`);
    await requestBackup(db, "database", ROOT);
    const next = await claimBackupRun(db, now);
    expect(next).toMatchObject({ claimed: true, closedStale: 1 });
    expect(await beatBackupRun(db, claim.run.id)).toBe(false);
    if (!next.claimed) throw new Error("unreachable");
    await finishBackupRun(db, next.run.id, { outcome: "failed", errorCode: "no_tools" });

    await finishBackupRun(db, claim.run.id, {
      outcome: "interrupted",
      errorCode: "interrupted",
    });
    // A run names its file before making it; only an open run without one.
    const name = backupFileName("database", now, "0000abcd");
    expect(await planBackupFile(db, claim.run.id, name)).toBe(false);
    expect(await unadoptedBackupRuns(db)).toEqual([]);
    await owner.execute(sql`UPDATE public.backup_runs SET file_name = ${name}
      WHERE id = ${claim.run.id}::uuid`);
    // A planned name isn't shown until the file is recorded.
    expect((await listBackupRuns(db)).find((r) => r.id === claim.run.id)?.fileName).toBeUndefined();
    expect(await unadoptedBackupRuns(db)).toEqual([{ id: claim.run.id, fileName: name }]);
    expect(await adoptBackupFile(db, next.run.id, 3)).toBe(false);
    expect(await adoptBackupFile(db, claim.run.id, 42)).toBe(true);
    expect(await adoptBackupFile(db, claim.run.id, 42)).toBe(false);
    expect(await unadoptedBackupRuns(db)).toEqual([]);
    const runs = await listBackupRuns(db);
    expect(runs.find((r) => r.id === claim.run.id)).toMatchObject({
      outcome: "ok",
      fileName: name,
      bytes: 42,
    });
    // The slow process finishing later with its own name changes nothing; another name is refused.
    await finishBackupRun(db, claim.run.id, { outcome: "ok", fileName: name, bytes: 42 });
    await requestBackup(db, "database", ROOT);
    const third = await claimBackupRun(db, now);
    if (!third.claimed) throw new Error("unreachable");
    const planned = backupFileName("database", now, "0000abd0");
    expect(await planBackupFile(db, third.run.id, planned)).toBe(true);
    expect(await planBackupFile(db, third.run.id, planned)).toBe(false);
    await finishBackupRun(db, third.run.id, {
      outcome: "ok",
      fileName: backupFileName("database", now, "0000abd1"),
      bytes: 1,
    });
    expect((await listBackupRuns(db)).find((r) => r.id === third.run.id)?.outcome).toBeUndefined();
    await finishBackupRun(db, third.run.id, { outcome: "ok", fileName: planned, bytes: 1 });
    expect((await listBackupRuns(db)).find((r) => r.id === third.run.id)?.fileName).toBe(planned);
    await expect(adoptBackupFile(db, "../x", 1)).rejects.toThrow(TypeError);
  });

  it("lists the backups beyond the newest kept, and marks them removed", async () => {
    for (let i = 0; i < 4; i++) {
      await requestBackup(db, "database", ROOT);
      const c = await claimBackupRun(db, now);
      if (!c.claimed) throw new Error("not claimed");
      await finishBackupRun(db, c.run.id, {
        outcome: "ok",
        fileName: backupFileName("database", now, `0000000${String(i)}`),
        bytes: i,
      });
    }
    const beyond = await backupsBeyond(db, 2, "database");
    expect(beyond.map((r) => r.bytes)).toEqual([1, 0]);
    // Full backups are counted on their own: none to remove there.
    expect(await backupsBeyond(db, 1, "full")).toEqual([]);
    for (const r of beyond) await markBackupRemoved(db, r.id);
    expect(await backupsBeyond(db, 2, "database")).toEqual([]);
    // The writer can't delete a run's row.
    await expect(db.execute(sql`DELETE FROM public.backup_runs`)).rejects.toMatchObject({
      code: "42501",
    });
  });

  it("refuses a file name that isn't Oculus's, in the code and in the database", async () => {
    await requestBackup(db, "database", ROOT);
    const c = await claimBackupRun(db, now);
    if (!c.claimed) throw new Error("not claimed");
    await expect(
      finishBackupRun(db, c.run.id, { outcome: "ok", fileName: "../../etc/passwd", bytes: 1 }),
    ).rejects.toThrow(TypeError);
    await expect(
      owner.execute(sql`UPDATE public.backup_runs SET file_name = '../x.oculus-backup'`),
    ).rejects.toMatchObject({ code: "23514" });
  });
});

describe("progress, pause, resume and stop (S-3190)", () => {
  const now = new Date("2026-12-08T09:00:00Z");
  const files = (bytesDone: number) =>
    ({ step: "files", filesDone: 1, filesTotal: 9, bytesDone, bytesTotal: 900 }) as const;

  async function started(kind: "full" | "database" = "full") {
    await requestBackup(db, kind, ROOT);
    const claim = await claimBackupRun(db, now);
    if (!claim.claimed) throw new Error("not claimed");
    await planBackupFile(db, claim.run.id, backupFileName(kind, now, "0a1b2c3d"));
    return claim.run.id;
  }
  const lastBeat = (ago: string) =>
    owner.execute(sql`UPDATE public.backup_runs
      SET heartbeat_at = clock_timestamp() - ${ago}::interval WHERE finished_at IS NULL`);

  it("shows how far a run is while it is being made, and no more once it ended", async () => {
    const id = await started();
    expect(await reportBackupProgress(db, id, 1, files(300))).toEqual({ open: true });
    expect((await readBackupRun(db, id))?.progress).toEqual(files(300));
    // One taken for dead says nothing over the one that carried on.
    expect(await reportBackupProgress(db, id, 2, files(1))).toEqual({ open: false });
    await finishBackupRun(db, id, { outcome: "failed", errorCode: "failed" }, 1);
    expect((await readBackupRun(db, id))?.progress).toBeUndefined();
  });

  it("pauses when the job says so, holds others up, and is carried on when asked", async () => {
    const id = await started();
    expect(await askBackupRun(db, id, "pause", ROOT)).toMatchObject({
      ok: true,
      run: { asked: "pause" },
    });
    expect(await reportBackupProgress(db, id, 1, files(300))).toEqual({
      open: true,
      asked: "pause",
    });
    expect(await putBackupRunAside(db, id, 1)).toBe(true);
    const paused = await readBackupRun(db, id);
    expect(paused?.pausedAt).toBeInstanceOf(Date);
    expect(paused?.asked).toBeUndefined();
    // Paused is not dead, and is still the one run.
    await lastBeat("5 hours");
    await requestBackup(db, "full", ROOT);
    expect(await claimBackupRun(db, now)).toEqual({ claimed: false, reason: "busy" });
    await askBackupRun(db, id, "resume", ROOT);
    expect(await claimBackupRun(db, now)).toMatchObject({
      claimed: true,
      attempt: 2,
      run: { id },
      carryOn: backupFileName("full", now, "0a1b2c3d"),
    });
    expect(await beatBackupRun(db, id, 1)).toBe(false);
    expect(await beatBackupRun(db, id, 2)).toBe(true);
    // The first process, slow to notice, can't end it.
    await finishBackupRun(db, id, { outcome: "failed", errorCode: "failed" }, 1);
    expect((await readBackupRun(db, id))?.outcome).toBeUndefined();
  });

  it("carries on when the pause was taken back before the job got to it", async () => {
    const id = await started();
    await askBackupRun(db, id, "pause", ROOT);
    await askBackupRun(db, id, "resume", ROOT);
    expect(await reportBackupProgress(db, id, 1, undefined)).toEqual({ open: true });
    // The job had already read the pause.
    expect(await putBackupRunAside(db, id, 1)).toBe(true);
    expect((await claimBackupRun(db, now)).claimed).toBe(true);
  });

  it("stops: at once when paused, by the job when at work, and never for a run that ended", async () => {
    const paused = await started();
    await askBackupRun(db, paused, "pause", ROOT);
    await putBackupRunAside(db, paused, 1);
    expect(await askBackupRun(db, paused, "stop", ROOT)).toMatchObject({
      run: { outcome: "cancelled" },
    });
    expect(await endedRunsWithPartials(db)).toEqual([
      { id: paused, fileName: backupFileName("full", now, "0a1b2c3d") },
    ]);
    expect(await askBackupRun(db, paused, "stop", ROOT)).toEqual({
      ok: false,
      code: "not_running",
    });
    await owner.execute(sql`DELETE FROM public.backup_runs`);
    const working = await started();
    await askBackupRun(db, working, "stop", ROOT);
    expect(await askBackupRun(db, working, "pause", ROOT)).toMatchObject({ ok: false });
    // A stop always wins over being put aside.
    expect(await putBackupRunAside(db, working, 1)).toBe(false);
    await lastBeat("11 minutes");
    await claimBackupRun(db, now);
    expect((await readBackupRun(db, working))?.outcome).toBe("cancelled");
    expect(await askBackupRun(db, randomUUID(), "stop", ROOT)).toEqual({
      ok: false,
      code: "not_found",
    });
  });

  it("can stop a database backup but not pause it", async () => {
    const id = await started("database");
    expect(await askBackupRun(db, id, "pause", ROOT)).toEqual({ ok: false, code: "cannot_pause" });
    expect(await askBackupRun(db, id, "stop", ROOT)).toMatchObject({ ok: true });
  });

  it("carries on a full backup its host ended, until it gets no further", async () => {
    const id = await started();
    for (const [attempt, bytes] of [
      [1, 0],
      [2, 100],
      [3, 200],
      [4, 300],
    ] as const) {
      await reportBackupProgress(db, id, attempt, files(bytes));
      await lastBeat("11 minutes");
      expect(await claimBackupRun(db, now)).toMatchObject({ claimed: true, attempt: attempt + 1 });
    }
    await reportBackupProgress(db, id, 5, files(300));
    await lastBeat("11 minutes");
    expect(await claimBackupRun(db, now)).toMatchObject({ claimed: false, closedStale: 1 });
    expect(await readBackupRun(db, id)).toMatchObject({
      outcome: "interrupted",
      errorCode: "interrupted",
    });
  });

  it("ends a run paused for more than a day", async () => {
    const id = await started();
    await askBackupRun(db, id, "pause", ROOT);
    await putBackupRunAside(db, id, 1);
    await owner.execute(
      sql`UPDATE public.backup_runs SET paused_at = clock_timestamp() - interval '25 hours'`,
    );
    expect(await claimBackupRun(db, now)).toMatchObject({ claimed: false, closedStale: 1 });
    expect((await readBackupRun(db, id))?.errorCode).toBe("paused_too_long");
  });

  it("doesn't start a stopped scheduled backup again before the next time", async () => {
    await writeBackupSettings(db, { ...daily, kind: "full" }, 0, ROOT);
    await savedLongAgo();
    const claim = await claimBackupRun(db, now);
    if (!claim.claimed) throw new Error("not claimed");
    await askBackupRun(db, claim.run.id, "stop", ROOT);
    await finishBackupRun(db, claim.run.id, { outcome: "cancelled", errorCode: "cancelled" }, 1);
    await owner.execute(sql`UPDATE public.backup_runs
      SET started_at = started_at - interval '3 hours', finished_at = finished_at - interval '2 hours'`);
    expect(await claimBackupRun(db, now)).toMatchObject({ claimed: false, reason: "not_due" });
  });

  it("takes back a backup asked for that hasn't started", async () => {
    await requestBackup(db, "full", ROOT);
    expect(await withdrawBackupRequest(db, ROOT)).toBe(true);
    expect(await withdrawBackupRequest(db, ROOT)).toBe(false);
    expect((await claimBackupRun(db, now)).claimed).toBe(false);
  });
});

describe("download links (T-130b)", () => {
  it("knows a person with no two-step method in use", async () => {
    expect(await hasActiveSecondFactor(db, ROOT)).toBe(false);
    expect(await hasActiveSecondFactor(db, "not-a-uuid" as UserId)).toBe(false);
  });

  it("refuses a link that would last longer than 15 minutes", async () => {
    await expect(
      owner.execute(sql`INSERT INTO public.backup_links
        (id, token_hash, run_id, user_id, session_id, byte_count, part_bytes, part_count, expires_at)
        VALUES (gen_random_uuid(), decode(repeat('00', 32), 'hex'), gen_random_uuid(),
                ${ROOT}::uuid, gen_random_uuid(), 1, 1048576, 1, now() + interval '16 minutes')`),
    ).rejects.toMatchObject({ code: "23514" });
  });
});
