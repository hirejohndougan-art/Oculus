// Reading Room always installed (T-110b, D-217): migration 0266 installs it
// on an existing install (once, safe to run again, never over a system
// manager's own install of it), first-time setup installs it on a new one,
// a new database migrated before setup stays empty for setup's check, and
// the database refuses to remove the default theme.
import { randomUUID } from "node:crypto";
import { copyFileSync, mkdtempSync, readFileSync, readdirSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterAll, afterEach, describe, expect, it } from "vitest";
import {
  DEFAULT_STARTER_THEME_KEY,
  STARTER_THEMES,
  starterTheme,
  type Validated,
} from "@oculus/core";
import { tablesWithRows } from "./catalog-fingerprint.js";
import { openDatabase, openSession, type Database } from "./client.js";
import { setUpFirstInstall } from "./first-setup.js";
import { defaultMigrationsDir, migrate } from "./migrate.js";
import { sql } from "./sql.js";
import { freshDatabase, type TestDatabase } from "./test-database.fixtures.js";

const FILE = "0266_reading_room_installed.sql";
const HASH = "$scrypt$ln=14,r=8,p=5$" + "A".repeat(22) + "$" + "A".repeat(43);

const dirs: string[] = [];
const databases: TestDatabase[] = [];
const opened: Database[] = [];

afterEach(async () => {
  await Promise.all(opened.splice(0).map((db) => db.close()));
  for (const dir of dirs.splice(0)) rmSync(dir, { recursive: true, force: true });
});

afterAll(async () => {
  await Promise.all(databases.splice(0).map((db) => db.drop()));
});

function fileText(): string {
  return readFileSync(join(defaultMigrationsDir(), FILE), "utf8");
}

/** A database migrated through every file before 0266 (or through all, with `undefined`). */
async function migratedBefore0266(all = false): Promise<{ db: Database; url: string }> {
  const test = await freshDatabase();
  databases.push(test);
  let dir = defaultMigrationsDir();
  if (!all) {
    dir = mkdtempSync(join(tmpdir(), "oculus-0266-"));
    dirs.push(dir);
    for (const name of readdirSync(defaultMigrationsDir())) {
      if (name < FILE && name.endsWith(".sql")) {
        copyFileSync(join(defaultMigrationsDir(), name), join(dir, name));
      }
    }
  }
  await migrate({ connectionString: test.url, dir });
  const db = openDatabase(test.url, { max: 2 });
  opened.push(db);
  return { db, url: test.url };
}

/** Migrates through 0266 itself and no further (0269 installs the other themes, D-222). */
async function migrateThrough0266(url: string): Promise<{ applied: readonly string[] }> {
  const dir = mkdtempSync(join(tmpdir(), "oculus-0266-"));
  dirs.push(dir);
  for (const name of readdirSync(defaultMigrationsDir())) {
    if (name <= FILE && name.endsWith(".sql")) {
      copyFileSync(join(defaultMigrationsDir(), name), join(dir, name));
    }
  }
  return migrate({ connectionString: url, dir });
}

async function addUser(db: Database): Promise<string> {
  const id = randomUUID();
  await db.execute(sql`
    INSERT INTO public.users (id, email, display_name, password_hash, system_admin, bootstrap)
    VALUES (${id}::uuid, ${`admin-${id}@example.test`}, 'Admin', ${HASH}, true, true)`);
  return id;
}

interface Row {
  key: string;
  revision: number;
  theme: unknown;
  installed_by: string | null;
}

async function themes(db: Database): Promise<Row[]> {
  return db.rows<Row>(sql`
    SELECT key, revision, theme, installed_by::text AS installed_by
    FROM public.themes ORDER BY key`);
}

async function themeEvents(db: Database): Promise<{ actor: string | null; key: string }[]> {
  return db.rows(sql`
    SELECT actor, subject_key AS key FROM public.definition_events
    WHERE subject = 'theme' ORDER BY occurred_at, id`);
}

/** Runs the whole file again, as one script (the simple protocol, as the runner does). */
async function runFileAgain(url: string): Promise<void> {
  const session = await openSession(url, "t110b-again");
  try {
    await session.runScript(fileText());
  } finally {
    await session.close();
  }
}

function ok<T>(r: Validated<T>): T {
  if (!r.ok) throw new Error(JSON.stringify(r.issues));
  return r.value;
}

describe("migration 0266: Reading Room always installed", () => {
  it("holds core's Reading Room, exactly", () => {
    const match = /\$theme\$(.*)\$theme\$::jsonb/s.exec(fileText());
    expect(match).not.toBeNull();
    expect(JSON.parse(match?.[1] ?? "null")).toEqual(starterTheme(DEFAULT_STARTER_THEME_KEY));
    expect(DEFAULT_STARTER_THEME_KEY).toBe("reading-room");
  });

  it("installs it on an existing install, by Oculus itself, once, and is safe to run again", async () => {
    const { db, url } = await migratedBefore0266();
    await addUser(db);
    const result = await migrateThrough0266(url);
    expect(result.applied).toContain(FILE);
    const after = await themes(db);
    expect(after).toEqual([
      {
        key: "reading-room",
        revision: 1,
        theme: starterTheme("reading-room"),
        installed_by: null,
      },
    ]);
    expect(await themeEvents(db)).toEqual([{ actor: "system:oculus", key: "reading-room" }]);

    // The whole file again: nothing changes, nothing new in the change log.
    await runFileAgain(url);
    await runFileAgain(url);
    expect(await themes(db)).toEqual(after);
    expect(await themeEvents(db)).toHaveLength(1);
  });

  it("leaves a system manager's own install of Reading Room exactly as it is", async () => {
    const { db, url } = await migratedBefore0266();
    const admin = await addUser(db);
    const theirs = { ...starterTheme("reading-room"), version: "1.0.1" };
    await db.execute(sql`
      INSERT INTO public.themes (key, revision, theme, installed_by)
      VALUES ('reading-room', 1, ${JSON.stringify(theirs)}::jsonb, ${admin}::uuid)`);
    await db.execute(sql`
      UPDATE public.themes SET revision = 2, theme = ${JSON.stringify(theirs)}::jsonb
      WHERE key = 'reading-room'`);
    const before = await themes(db);
    await migrateThrough0266(url);
    expect(await themes(db)).toEqual(before);
    expect(before[0]?.installed_by).toBe(admin);
    expect(before[0]?.revision).toBe(2);
  });

  it("writes nothing on a new database, so setup still finds it empty, and setup installs it (with the others, D-222)", async () => {
    const { db } = await migratedBefore0266(true);
    expect(await themes(db)).toEqual([]);
    expect(await tablesWithRows(db)).toEqual([]);
    ok(
      await setUpFirstInstall(db, {
        email: "first@example.test",
        displayName: "First Admin",
        password: "a long and unusual passphrase 0266",
        organizationName: "Historical Society",
        siteName: "Archives",
      }),
    );
    const installed = await themes(db);
    expect(installed.find((t) => t.key === "reading-room")).toEqual({
      key: "reading-room",
      revision: 1,
      theme: starterTheme("reading-room"),
      installed_by: null,
    });
    expect(installed).toHaveLength(STARTER_THEMES.length);
    // Reading Room, the default, first.
    expect((await themeEvents(db))[0]).toEqual({ actor: "system:oculus", key: "reading-room" });
  });

  it("refuses to remove the default theme, by DELETE or TRUNCATE, and still removes another", async () => {
    const { db, url } = await migratedBefore0266();
    const admin = await addUser(db);
    await migrateThrough0266(url);
    await expect(
      db.execute(sql`DELETE FROM public.themes WHERE key = 'reading-room'`),
    ).rejects.toMatchObject({ code: "23000", constraint: "themes_keep_default" });
    // Nor renamed away (0079's identity guard).
    await expect(
      db.execute(sql`UPDATE public.themes SET key = 'other' WHERE key = 'reading-room'`),
    ).rejects.toThrow();
    await expect(db.execute(sql`TRUNCATE public.themes CASCADE`)).rejects.toMatchObject({
      code: "23000",
    });
    const other = { ...starterTheme("plain-access") };
    await db.execute(sql`
      INSERT INTO public.themes (key, revision, theme, installed_by)
      VALUES ('plain-access', 1, ${JSON.stringify(other)}::jsonb, ${admin}::uuid)`);
    await db.execute(sql`DELETE FROM public.themes WHERE key = 'plain-access'`);
    expect((await themes(db)).map((t) => t.key)).toEqual(["reading-room"]);
  });
});
