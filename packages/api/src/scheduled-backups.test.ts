// The scheduled backups' background job (T-130a, D-284): where backups may
// go, a due run made and recorded, the oldest deleted beyond the number
// kept, and every failure (no connection, an unsafe folder, the tools
// failing, a late run) on the Problems list through the job logger. The
// backup itself is a stand-in here; backup.ts has its own tests.
import {
  chmodSync,
  existsSync,
  readFileSync,
  mkdirSync,
  mkdtempSync,
  readdirSync as listAll,
  rmSync,
  symlinkSync,
  utimesSync,
  writeFileSync,
} from "node:fs";
import { execFileSync } from "node:child_process";
import { createHash } from "node:crypto";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterAll, beforeAll, beforeEach, describe, expect, it } from "vitest";
import {
  askBackupRun,
  BackupError,
  listBackupRuns,
  readBackupSettings,
  requestBackup,
  sql,
  writeBackupSettings,
  DEFAULT_BACKUP_SETTINGS,
  type Database,
} from "@oculus/db";
import type { UserId } from "@oculus/core";
import {
  backupPlace,
  HEARTBEAT_GIVE_UP_MS,
  keptBackupPath,
  makeBackupFor,
  OWNER_MARKER,
  removeFailedFiles,
  runDueBackup,
  type MakeBackup,
} from "./scheduled-backups.js";
import type { ApiLogRecord } from "./staff-api.js";
import { makeWorld, type World } from "./staff-api.fixtures.js";

let w: World;
let db: Database;
let home = "";
const logged: ApiLogRecord[] = [];

beforeAll(async () => {
  w = await makeWorld();
  db = w.db;
}, 120_000);
afterAll(async () => {
  await w.db.close();
  await w.testDb.drop();
});
beforeEach(async () => {
  logged.length = 0;
  if (home !== "") rmSync(home, { recursive: true, force: true });
  home = mkdtempSync(join(tmpdir(), "oculus-scheduled-"));
  await w.db.execute(sql`DELETE FROM public.backup_runs`);
  await w.db.execute(sql`DELETE FROM public.backup_settings`);
});

const env = () => ({
  OCULUS_BACKUP_DIR: join(home, "backups"),
  OCULUS_BACKUP_DATABASE_URL: "postgresql://owner@localhost/invented",
  OCULUS_FILES_DIR: join(home, "files"),
});
const appDir = () => join(home, "app");
/** The folder's files, without the mark that names the install that owns it (S-392). */
const listing = (dir: string): string[] => listAll(dir).filter((n) => n !== OWNER_MARKER);

/** A stand-in backup: writes a few bytes, as backup.ts would (0600, never overwriting). */
const fake: MakeBackup = ({ file }) => {
  writeFileSync(file, "backup", { mode: 0o600, flag: "wx" });
  return Promise.resolve({ bytes: 6 });
};

const problems = () => logged.filter((r) => r.event === "service_error").map((r) => r.code);

describe("where backups may go", () => {
  it("makes the folder 0700 and uses it", () => {
    const place = backupPlace(env(), { appDir: appDir() });
    expect(place).toEqual({ dir: join(home, "backups") });
  });

  it("says nothing is wrong with a folder that isn't there yet but can be made (S-1866)", () => {
    const shown = backupPlace(env(), { appDir: appDir(), make: false });
    expect(shown).toEqual({ dir: join(home, "backups") });
    // Looking never makes it.
    expect(existsSync(join(home, "backups"))).toBe(false);
    // One that can't be made is a problem: a file is where a folder must go.
    writeFileSync(join(home, "file"), "x");
    expect(
      backupPlace(
        { ...env(), OCULUS_BACKUP_DIR: join(home, "file", "backups") },
        { appDir: appDir(), make: false },
      ),
    ).toMatchObject({ problem: "folder_unusable" });
  });

  it("refuses a folder a web server serves, inside the files or the code, or open to others", () => {
    const at = (dir: string) =>
      backupPlace({ ...env(), OCULUS_BACKUP_DIR: dir }, { appDir: appDir() });
    expect(at(join(home, "public_html", "backups"))).toMatchObject({ problem: "folder_public" });
    expect(at(join(home, "files", "backups"))).toMatchObject({ problem: "folder_in_files" });
    expect(at(join(home, "app", "backups"))).toMatchObject({ problem: "folder_in_app" });
    expect(at("relative/backups")).toMatchObject({ problem: "folder_not_absolute" });
    const open = join(home, "open");
    mkdirSync(open, { mode: 0o755 });
    chmodSync(open, 0o755);
    expect(at(open)).toMatchObject({ problem: "folder_open" });
    const real = join(home, "real");
    mkdirSync(real, { mode: 0o700 });
    symlinkSync(real, join(home, "link"));
    expect(at(join(home, "link"))).toMatchObject({ problem: "folder_link" });
    // A link that leads into a public folder is refused by where it leads.
    mkdirSync(join(home, "public_html"), { mode: 0o700 });
    symlinkSync(join(home, "public_html"), join(home, "sneaky"));
    expect(at(join(home, "sneaky", "backups"))).toMatchObject({ problem: "folder_public" });
  });

  it("marks the folder with the first install to use it, and refuses another install (S-392)", () => {
    const live = { ...env(), OCULUS_BACKUP_DATABASE_URL: "postgresql://owner@db.example.org/live" };
    const staging = {
      ...env(),
      OCULUS_BACKUP_DATABASE_URL: "postgresql://other:secret@db.example.org/staging",
    };
    mkdirSync(join(home, "backups"), { mode: 0o700 });
    // Looking at a folder (the Backups tab) makes no mark.
    expect(backupPlace(live, { appDir: appDir(), make: false })).toEqual({
      dir: join(home, "backups"),
    });
    expect(existsSync(join(home, "backups", OWNER_MARKER))).toBe(false);
    expect(backupPlace(live, { appDir: appDir() })).toEqual({ dir: join(home, "backups") });
    expect(existsSync(join(home, "backups", OWNER_MARKER))).toBe(true);
    // The mark holds a hash, never the connection or its password.
    const text = readFileSync(join(home, "backups", OWNER_MARKER), "utf8");
    expect(text).toMatch(/^\{"install":"[0-9a-f]{16}"\}\n$/);
    // The same install again, even with another user or password, is fine.
    const renewed = {
      ...live,
      OCULUS_BACKUP_DATABASE_URL: "postgresql://x:y@DB.example.org:5432/live",
    };
    expect(backupPlace(renewed, { appDir: appDir() })).toEqual({ dir: join(home, "backups") });
    // A copy on another database is refused, in the tab and in the job.
    expect(backupPlace(staging, { appDir: appDir(), make: false })).toMatchObject({
      problem: "folder_shared",
    });
    expect(backupPlace(staging, { appDir: appDir() })).toMatchObject({ problem: "folder_shared" });
    // A mark that isn't one is treated as none and made again.
    writeFileSync(join(home, "backups", OWNER_MARKER), "not json");
    expect(backupPlace(staging, { appDir: appDir() })).toEqual({ dir: join(home, "backups") });
  });

  it("finds a kept backup only by a name Oculus makes, directly in the folder", async () => {
    const dir = join(home, "kept");
    mkdirSync(dir, { mode: 0o700 });
    const name = "oculus-database-20261207T083000Z-0a1b2c3d.oculus-backup";
    writeFileSync(join(dir, name), "x");
    expect(await keptBackupPath(dir, name)).toBe(join(dir, name));
    writeFileSync(join(home, "secret"), "x");
    expect(await keptBackupPath(dir, "../secret")).toBeUndefined();
    expect(await keptBackupPath(dir, "/etc/passwd")).toBeUndefined();
    const linked = "oculus-database-20261207T083000Z-00000000.oculus-backup";
    symlinkSync(join(home, "secret"), join(dir, linked));
    expect(await keptBackupPath(dir, linked)).toBeUndefined();
  });
});

describe("the background job", () => {
  const root = (): UserId => w.root;
  const ask = () => requestBackup(db, "database", root());

  it("does nothing while off", async () => {
    expect(
      await runDueBackup({
        db,
        env: env(),
        log: (r) => logged.push(r),
        make: fake,
        appDir: appDir(),
      }),
    ).toEqual({
      ran: false,
      reason: "off",
    });
    expect(problems()).toEqual([]);
  });

  it("makes a backup asked for, records it, and keeps only the newest", async () => {
    await writeBackupSettings(db, { ...DEFAULT_BACKUP_SETTINGS, keep: 2 }, 0, root());
    const names: string[] = [];
    for (let i = 0; i < 3; i++) {
      await ask();
      const tick = await runDueBackup({
        db,
        env: env(),
        log: (r) => logged.push(r),
        make: fake,
        appDir: appDir(),
        now: () => new Date(Date.UTC(2026, 11, 7, 10, i)),
      });
      expect(tick).toMatchObject({ ran: true, outcome: "ok" });
      names.push(...listing(join(home, "backups")).filter((n) => !names.includes(n)));
    }
    const left = listing(join(home, "backups")).sort();
    expect(left).toHaveLength(2);
    expect(left).not.toContain(names[0]);
    const runs = await w.db.rows<{ removed: boolean }>(
      sql`SELECT removed_at IS NOT NULL AS removed FROM public.backup_runs ORDER BY started_at`,
    );
    expect(runs.map((r) => r.removed)).toEqual([true, false, false]);
    expect(problems()).toEqual([]);
  });

  it("puts a backup that can't run on the Problems list and records it failed", async () => {
    await ask();
    const noUrl = { ...env(), OCULUS_BACKUP_DATABASE_URL: "" };
    expect(
      await runDueBackup({
        db,
        env: noUrl,
        log: (r) => logged.push(r),
        make: fake,
        appDir: appDir(),
      }),
    ).toMatchObject({ ran: true, outcome: "failed" });
    await ask();
    const tools: MakeBackup = () => Promise.reject(new BackupError("no_tools", "no pg_dump"));
    await runDueBackup({
      db,
      env: env(),
      log: (r) => logged.push(r),
      make: tools,
      appDir: appDir(),
    });
    await ask();
    const unsafe = { ...env(), OCULUS_BACKUP_DIR: join(home, "public_html", "b") };
    await runDueBackup({
      db,
      env: unsafe,
      log: (r) => logged.push(r),
      make: fake,
      appDir: appDir(),
    });
    expect(problems()).toEqual(["backup_not_configured", "no_tools", "folder_public"]);
    expect(logged.every((r) => r.operation === "backup")).toBe(true);
    const runs = await w.db.rows<{ outcome: string; error_code: string }>(
      sql`SELECT outcome, error_code FROM public.backup_runs ORDER BY started_at`,
    );
    expect(runs).toEqual([
      { outcome: "failed", error_code: "backup_not_configured" },
      { outcome: "failed", error_code: "no_tools" },
      { outcome: "failed", error_code: "folder_public" },
    ]);
    expect(existsSync(join(home, "public_html"))).toBe(false);
  });

  it("says the disk is full when it filled while the database was written (S-1850)", async () => {
    await ask();
    await runDueBackup({
      db,
      env: env(),
      log: (r) => logged.push(r),
      make: () =>
        Promise.reject(
          new BackupError("write_failed", "Could not write the backup (EDQUOT).", {
            cause: Object.assign(new Error("full"), { code: "EDQUOT" }),
          }),
        ),
      appDir: appDir(),
    });
    expect(problems()).toEqual(["not_enough_space"]);
  });

  it("reports a scheduled backup that starts more than two hours late as missed", async () => {
    await writeBackupSettings(
      db,
      { ...DEFAULT_BACKUP_SETTINGS, enabled: true, minuteOfDay: 60, timeZone: "UTC" },
      0,
      root(),
    );
    await w.db.execute(sql`UPDATE public.backup_settings SET changed_at = '2026-01-01Z'`);
    const tick = await runDueBackup({
      db,
      env: env(),
      log: (r) => logged.push(r),
      make: fake,
      appDir: appDir(),
      now: () => new Date("2026-12-07T05:00:00Z"),
    });
    expect(tick).toMatchObject({ ran: true, outcome: "ok" });
    expect(problems()).toEqual(["backup_missed"]);
    expect((await readBackupSettings(db)).enabled).toBe(true);
  });

  it("reports a run whose process died, and removes its day-old temporary files", async () => {
    await ask();
    await w.db.execute(sql`INSERT INTO public.backup_runs (id, kind, heartbeat_at)
      VALUES (gen_random_uuid(), 'full', clock_timestamp() - interval '1 hour')`);
    const dir = join(home, "backups");
    mkdirSync(dir, { recursive: true, mode: 0o700 });
    const old = ".oculus-full-20261201T083000Z-0a1b2c3d.oculus-full.tar.0123456789ab.partial";
    const fresh = ".oculus-full-20261207T083000Z-0a1b2c3d.oculus-full.tar.0123456789ab.database";
    const other = "notes.txt";
    for (const n of [old, fresh, other]) writeFileSync(join(dir, n), "x");
    utimesSync(join(dir, old), new Date("2026-12-01"), new Date("2026-12-01"));
    const tick = await runDueBackup({
      db,
      env: env(),
      log: (r) => logged.push(r),
      make: fake,
      appDir: appDir(),
    });
    expect(tick).toMatchObject({ ran: true, outcome: "ok" });
    expect(problems()).toEqual(["interrupted"]);
    const left = listing(dir);
    expect(left).not.toContain(old);
    expect(left).toContain(fresh);
    expect(left).toContain(other);
  });

  it("records a backup ended by the server stopping as interrupted", async () => {
    await ask();
    const controller = new AbortController();
    const slow: MakeBackup = ({ signal }) =>
      new Promise((_, reject) => {
        signal.addEventListener("abort", () => {
          reject(new BackupError("interrupted", "stopped"));
        });
        controller.abort();
      });
    await runDueBackup(
      { db, env: env(), log: (r) => logged.push(r), make: slow, appDir: appDir() },
      controller.signal,
    );
    const runs = await w.db.rows<{ outcome: string }>(sql`SELECT outcome FROM public.backup_runs`);
    expect(runs).toEqual([{ outcome: "interrupted" }]);
  });

  it("makes a real full backup: the database and the stored files (T-130c)", async () => {
    const org = "0c0c0c0c-0000-4000-8000-000000000002";
    const files = join(home, "files");
    mkdirSync(join(files, org, "sha256", "ab"), { recursive: true });
    writeFileSync(join(files, org, "sha256", "ab", "ab" + "0".repeat(62)), "invented");
    await requestBackup(db, "full", root());
    const tick = await runDueBackup({
      db,
      env: { ...env(), OCULUS_BACKUP_DATABASE_URL: w.testDb.url },
      log: (r) => logged.push(r),
      appDir: appDir(),
    });
    expect(problems()).toEqual([]);
    expect(tick).toMatchObject({ ran: true, outcome: "ok" });
    const [name] = listing(join(home, "backups"));
    expect(name).toMatch(/^oculus-full-.*\.oculus-full\.tar$/);
    const list = execFileSync("tar", ["-tf", join(home, "backups", name ?? "")], {
      encoding: "utf8",
    });
    expect(list).toContain("oculus-full/database.oculus-backup");
    expect(list).toContain(`oculus-full/files/${org}/sha256/ab/ab${"0".repeat(62)}`);
  }, 120_000);
});

describe("progress, pause, resume and stop (S-3190)", () => {
  const org = "0c0c0c0c-0000-4000-8000-000000000003";
  /** Every stored file is its own SHA-256's name, as the store keeps them. */
  function storedFilesHere(count: number): void {
    for (let i = 0; i < count; i++) {
      const data = `invented ${String(i)}`.repeat(1000);
      const hash = createHash("sha256").update(data).digest("hex");
      const dir = join(home, "files", org, "sha256", hash.slice(0, 2));
      mkdirSync(dir, { recursive: true });
      writeFileSync(join(dir, hash), data);
    }
  }
  const current = async () => (await listBackupRuns(db))[0];
  const job = (make?: MakeBackup, signal?: AbortSignal) =>
    runDueBackup(
      {
        db,
        env: { ...env(), OCULUS_BACKUP_DATABASE_URL: w.testDb.url },
        log: (r) => logged.push(r),
        appDir: appDir(),
        progressMs: 10,
        ...(make === undefined ? {} : { make }),
      },
      signal,
    );
  const askNow = async (action: "pause" | "resume" | "stop"): Promise<void> => {
    const run = await current();
    expect(await askBackupRun(db, run?.id ?? "", action, w.root)).toMatchObject({ ok: true });
  };
  /** The real full backup, with `then` done as soon as it is at the files. */
  const whenAtFiles =
    (then: () => Promise<void> | void): MakeBackup =>
    (input) => {
      let asked = false;
      return makeBackupFor(env())({
        ...input,
        onProgress: (p) => {
          input.onProgress?.(p);
          if (p.step !== "files" || asked) return;
          asked = true;
          void then();
        },
      });
    };

  it("pauses a real full backup, lets the process go, and finishes the same file later", async () => {
    storedFilesHere(400);
    await requestBackup(db, "full", w.root);
    const paused = await job(whenAtFiles(() => askNow("pause")));
    expect(paused).toMatchObject({ ran: true, outcome: "paused" });
    const run = await current();
    expect(run?.pausedAt).toBeInstanceOf(Date);
    expect(run?.progress?.step).toBe("files");
    expect(run?.progress?.filesDone).toBeLessThan(400);
    const dir = join(home, "backups");
    expect(listing(dir).some((n) => n.endsWith(".oculus-full.tar"))).toBe(false);
    expect(listing(dir)).toHaveLength(2);
    // Nothing happens to it until it is asked for, and it isn't a leftover.
    expect(await job()).toMatchObject({ ran: false });
    for (const n of listing(dir)) utimesSync(join(dir, n), new Date(0), new Date(0));
    await askNow("resume");
    expect(await job()).toMatchObject({ ran: true, outcome: "ok" });
    expect(listing(dir)).toHaveLength(1);
    expect((await listBackupRuns(db)).map((r) => r.outcome)).toEqual(["ok"]);
    const list = execFileSync("tar", ["-tf", join(dir, listing(dir)[0] ?? "")], {
      encoding: "utf8",
    });
    expect(list.split("\n").filter((l) => l.includes("/sha256/"))).toHaveLength(400);
    expect(problems()).toEqual([]);
  }, 120_000);

  it("stops one at work, deletes what it made, and is no problem to report", async () => {
    storedFilesHere(400);
    await requestBackup(db, "full", w.root);
    expect(await job(whenAtFiles(() => askNow("stop")))).toMatchObject({ outcome: "cancelled" });
    expect(listing(join(home, "backups"))).toEqual([]);
    expect((await current())?.outcome).toBe("cancelled");
    expect(problems()).toEqual([]);
  }, 120_000);

  it("deletes a paused one's unfinished file once it is stopped", async () => {
    storedFilesHere(400);
    await requestBackup(db, "full", w.root);
    await job(whenAtFiles(() => askNow("pause")));
    await askNow("stop");
    expect(await job()).toEqual({ ran: false, reason: "off" });
    expect(listing(join(home, "backups"))).toEqual([]);
  }, 120_000);

  it("carries on by itself after the server stopped in the middle", async () => {
    storedFilesHere(400);
    await requestBackup(db, "full", w.root);
    const controller = new AbortController();
    const cut = await job(
      whenAtFiles(() => {
        controller.abort();
      }),
      controller.signal,
    );
    expect(cut).toMatchObject({ outcome: "paused" });
    expect((await current())?.asked).toBe("resume");
    expect(await job()).toMatchObject({ outcome: "ok" });
    expect(problems()).toEqual([]);
  }, 120_000);

  it("records a finished file whose process died before it could say so", async () => {
    await requestBackup(db, "full", w.root);
    // Written, then the process is gone: nothing is recorded.
    let file = "";
    const controller = new AbortController();
    await job((input) => {
      file = input.file;
      controller.abort();
      return Promise.reject(new BackupError("interrupted", "stopped"));
    }, controller.signal);
    writeFileSync(file, "whole", { mode: 0o600 });
    expect(await job(() => Promise.reject(new Error("made again")))).toMatchObject({
      outcome: "ok",
    });
    expect((await current())?.bytes).toBe(5);
  });
});

describe("a run that can't beat, and a file never recorded (S-228)", () => {
  const ask = () => requestBackup(db, "database", w.root);
  /** A backup that never ends until stopped. */
  const hangs: MakeBackup = ({ signal }) =>
    new Promise((_, reject) => {
      signal.addEventListener("abort", () => {
        reject(new BackupError("interrupted", "stopped"));
      });
    });

  it("stops a run that can't reach the database before its run would be closed", async () => {
    await ask();
    let offset = 0;
    const failing: Database = {
      ...db,
      execute: (q) => {
        if (!q.text.includes("heartbeat_at = clock_timestamp")) return db.execute(q);
        // The time runs out only once the run has begun and failed to beat, on a slow machine too.
        offset = HEARTBEAT_GIVE_UP_MS;
        return Promise.reject(new Error("connection lost"));
      },
    };
    const tick = await runDueBackup({
      db: failing,
      env: env(),
      log: (r) => logged.push(r),
      make: hangs,
      appDir: appDir(),
      clock: () => Date.now() + offset,
      heartbeatMs: 10,
    });
    expect(tick).toMatchObject({ ran: true, outcome: "failed" });
    expect(problems()).toEqual(["heartbeat_lost"]);
    const runs = await w.db.rows<{ outcome: string; error_code: string }>(
      sql`SELECT outcome, error_code FROM public.backup_runs`,
    );
    expect(runs).toEqual([{ outcome: "interrupted", error_code: "heartbeat_lost" }]);
  });

  it("keeps going while beats fail briefly", async () => {
    await ask();
    let beats = 0;
    const flaky: Database = {
      ...db,
      execute: (q) => {
        if (!q.text.includes("heartbeat_at = clock_timestamp")) return db.execute(q);
        beats++;
        return Promise.reject(new Error("connection lost"));
      },
    };
    const slowOk: MakeBackup = async (input) => {
      while (beats < 3) await new Promise((r) => setTimeout(r, 5));
      return fake(input);
    };
    const tick = await runDueBackup({
      db: flaky,
      env: env(),
      log: (r) => logged.push(r),
      make: slowOk,
      appDir: appDir(),
      heartbeatMs: 5,
    });
    expect(tick).toMatchObject({ ran: true, outcome: "ok" });
    expect(problems()).toEqual([]);
  });

  it("stops at once when its run was closed for a missed heartbeat", async () => {
    await ask();
    const closer: MakeBackup = async ({ signal }) => {
      await w.db.execute(sql`UPDATE public.backup_runs
        SET finished_at = clock_timestamp(), outcome = 'interrupted', error_code = 'interrupted'
        WHERE finished_at IS NULL`);
      return hangs({ kind: "database", file: "", connectionString: "", signal });
    };
    const tick = await runDueBackup({
      db,
      env: env(),
      log: (r) => logged.push(r),
      make: closer,
      appDir: appDir(),
      heartbeatMs: 10,
    });
    expect(tick).toMatchObject({ ran: true, outcome: "failed" });
    expect(problems()).toEqual(["heartbeat_lost"]);
    expect(listing(join(home, "backups"))).toEqual([]);
  });

  it("adopts the file a killed run named, and never another install's", async () => {
    const dir = join(home, "backups");
    mkdirSync(dir, { recursive: true, mode: 0o700 });
    const orphan = "oculus-database-20261205T083000Z-0a1b2c3d.oculus-backup";
    // Another install sharing the folder, same kind and time: not ours.
    const neighbour = "oculus-database-20261205T083000Z-0a1b2c3e.oculus-backup";
    // A link with the name a killed run planned: never adopted.
    const linked = "oculus-database-20261205T083100Z-0a1b2c3f.oculus-backup";
    for (const [n, started] of [
      [orphan, "2026-12-05T08:30:01Z"],
      [linked, "2026-12-05T08:31:01Z"],
    ] as const) {
      await w.db.execute(sql`INSERT INTO public.backup_runs
        (id, kind, started_at, heartbeat_at, finished_at, outcome, error_code, file_name)
        VALUES (gen_random_uuid(), 'database', clock_timestamp() - interval '1 day',
                ${started}::timestamptz, clock_timestamp() - interval '1 day',
                'interrupted', 'interrupted', ${n})`);
    }
    // A killed run that named no file (killed before naming it): nothing to adopt.
    await w.db.execute(sql`INSERT INTO public.backup_runs
      (id, kind, started_at, heartbeat_at, finished_at, outcome, error_code)
      VALUES (gen_random_uuid(), 'database', clock_timestamp() - interval '2 days',
              clock_timestamp() - interval '2 days', clock_timestamp() - interval '2 days',
              'interrupted', 'interrupted')`);
    writeFileSync(join(dir, orphan), "finished backup");
    writeFileSync(join(dir, neighbour), "their backup");
    writeFileSync(join(home, "secret"), "x");
    symlinkSync(join(home, "secret"), join(dir, linked));
    for (const n of [orphan, neighbour]) {
      utimesSync(join(dir, n), new Date("2026-12-05T08:40:00Z"), new Date("2026-12-05T08:40:00Z"));
    }
    await ask();
    const tick = await runDueBackup({
      db,
      env: env(),
      log: (r) => logged.push(r),
      make: fake,
      appDir: appDir(),
    });
    expect(tick).toMatchObject({ ran: true, outcome: "ok" });
    expect(problems()).toEqual([]);
    const runs = await w.db.rows<{ outcome: string; file_name: string | null; bytes: string }>(
      sql`SELECT outcome, file_name, byte_count::text AS bytes FROM public.backup_runs
          WHERE outcome = 'ok' ORDER BY started_at`,
    );
    expect(runs[0]).toEqual({ outcome: "ok", file_name: orphan, bytes: "15" });
    expect(runs).toHaveLength(2);
    expect(runs.map((r) => r.file_name)).not.toContain(neighbour);
    expect(runs.map((r) => r.file_name)).not.toContain(linked);
    const left = listing(dir);
    expect(left).toContain(neighbour);
    expect(left).toContain(orphan);
  });

  it("names the file on its run before making it", async () => {
    await ask();
    let planned: string | null = null;
    const peek: MakeBackup = async (input) => {
      const [r] = await w.db.rows<{ file_name: string | null }>(
        sql`SELECT file_name FROM public.backup_runs WHERE finished_at IS NULL`,
      );
      planned = r?.file_name ?? null;
      return fake(input);
    };
    await runDueBackup({
      db,
      env: env(),
      log: (r) => logged.push(r),
      make: peek,
      appDir: appDir(),
    });
    const [name] = listing(join(home, "backups"));
    expect(planned).toBe(name);
  });

  it("removes the file of a run recorded as failed, and only what that run named (S-392)", async () => {
    const dir = join(home, "backups");
    mkdirSync(dir, { recursive: true, mode: 0o700 });
    const named = "oculus-database-20261205T083000Z-0a1b2c3d.oculus-backup";
    const fresh = "oculus-database-20261205T083100Z-0a1b2c3e.oculus-backup";
    const theirs = "oculus-database-20261205T083200Z-0a1b2c3f.oculus-backup";
    const linked = "oculus-database-20261205T083300Z-0a1b2c40.oculus-backup";
    for (const n of [named, fresh, linked]) {
      await w.db.execute(sql`INSERT INTO public.backup_runs
        (id, kind, started_at, heartbeat_at, finished_at, outcome, error_code, file_name)
        VALUES (gen_random_uuid(), 'database', clock_timestamp() - interval '1 day',
                clock_timestamp() - interval '1 day', clock_timestamp() - interval '1 day',
                'failed', 'write_failed', ${n})`);
    }
    writeFileSync(join(dir, named), "half");
    writeFileSync(join(dir, fresh), "still being written?");
    writeFileSync(join(dir, theirs), "another install's backup");
    writeFileSync(join(home, "secret"), "x");
    symlinkSync(join(home, "secret"), join(dir, linked));
    const old = new Date("2026-12-05T08:40:00Z");
    for (const n of [named, theirs]) utimesSync(join(dir, n), old, old);
    expect(await removeFailedFiles(db, dir, () => undefined)).toBe(1);
    expect(listing(dir).sort()).toEqual([fresh, linked, theirs].sort());
    expect(existsSync(join(home, "secret"))).toBe(true);
  });

  it("gives up counting from the claim, not after the clean-up", async () => {
    await ask();
    let offset = 0;
    const slowClean: Database = {
      ...db,
      rows: (q) => {
        // The adoption's query hangs long enough for the run to be closed.
        if (q.text.includes("byte_count IS NULL")) offset = HEARTBEAT_GIVE_UP_MS;
        return db.rows(q);
      },
      execute: (q) =>
        q.text.includes("heartbeat_at = clock_timestamp")
          ? Promise.reject(new Error("connection lost"))
          : db.execute(q),
    };
    const tick = await runDueBackup({
      db: slowClean,
      env: env(),
      log: (r) => logged.push(r),
      make: hangs,
      appDir: appDir(),
      clock: () => Date.now() + offset,
      heartbeatMs: 10,
    });
    expect(tick).toMatchObject({ ran: true, outcome: "failed" });
    expect(problems()).toEqual(["heartbeat_lost"]);
  });
});
