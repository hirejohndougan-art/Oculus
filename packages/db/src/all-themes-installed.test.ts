// Every designed theme installed (D-222): migration 0269 installs the
// nineteen besides Reading Room on an existing install (once, safe to run
// again, never over a system manager's own install of one), and a new
// database migrated before setup stays empty for setup's check. First-time
// setup installing all twenty is checked in reading-room-installed.test.ts.
import { randomUUID } from "node:crypto";
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { afterAll, afterEach, describe, expect, it } from "vitest";
import { DEFAULT_STARTER_THEME_KEY, STARTER_THEMES, starterTheme } from "@oculus/core";
import { tablesWithRows } from "./catalog-fingerprint.js";
import { openDatabase, openSession, type Database } from "./client.js";
import { defaultMigrationsDir, migrate } from "./migrate.js";
import { sql } from "./sql.js";
import { freshDatabase, type TestDatabase } from "./test-database.fixtures.js";

const FILE = "0269_all_themes_installed.sql";
const HASH = "$scrypt$ln=14,r=8,p=5$" + "A".repeat(22) + "$" + "A".repeat(43);
const OTHERS = STARTER_THEMES.filter((t) => t.key !== DEFAULT_STARTER_THEME_KEY);

const databases: TestDatabase[] = [];
const opened: Database[] = [];

afterEach(async () => {
  await Promise.all(opened.splice(0).map((db) => db.close()));
});

afterAll(async () => {
  await Promise.all(databases.splice(0).map((db) => db.drop()));
});

function fileText(): string {
  return readFileSync(join(defaultMigrationsDir(), FILE), "utf8");
}

async function migrated(): Promise<{ db: Database; url: string }> {
  const test = await freshDatabase();
  databases.push(test);
  await migrate({ connectionString: test.url });
  const db = openDatabase(test.url, { max: 2 });
  opened.push(db);
  return { db, url: test.url };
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

async function runFileAgain(url: string): Promise<void> {
  const session = await openSession(url, "d222-again");
  try {
    await session.runScript(fileText());
  } finally {
    await session.close();
  }
}

describe("migration 0269: every designed theme installed (D-222)", () => {
  it("holds core's nineteen other starters, exactly, and not Reading Room", () => {
    const found = [
      ...fileText().matchAll(/SELECT '([a-z-]+)', 1, \$theme\$(.*?)\$theme\$::jsonb/gs),
    ];
    expect(found.map((m) => m[1])).toEqual(OTHERS.map((t) => t.key));
    for (const [, key, json] of found) {
      expect(JSON.parse(json ?? "null")).toEqual(starterTheme(key ?? ""));
    }
    expect(OTHERS).toHaveLength(19);
  });

  it("installs them on an existing install, by Oculus itself, and is safe to run again", async () => {
    const { db, url } = await migrated();
    // A database that already had people when 0266 and 0269 ran: here,
    // people added after, then the two files run again by hand.
    await addUser(db);
    const session = await openSession(url, "d222-first");
    try {
      await session.runScript(
        readFileSync(join(defaultMigrationsDir(), "0266_reading_room_installed.sql"), "utf8"),
      );
    } finally {
      await session.close();
    }
    await runFileAgain(url);
    const after = await themes(db);
    expect(after.map((t) => t.key)).toEqual(STARTER_THEMES.map((t) => t.key).sort());
    for (const row of after) {
      expect(row).toEqual({
        key: row.key,
        revision: 1,
        theme: starterTheme(row.key),
        installed_by: null,
      });
    }
    const events = await db.rows<{ actor: string | null }>(sql`
      SELECT actor FROM public.definition_events WHERE subject = 'theme'`);
    expect(events).toHaveLength(STARTER_THEMES.length);
    expect(new Set(events.map((e) => e.actor))).toEqual(new Set(["system:oculus"]));

    await runFileAgain(url);
    expect(await themes(db)).toEqual(after);
  });

  it("leaves a system manager's own install of one exactly as it is", async () => {
    const { db, url } = await migrated();
    const admin = await addUser(db);
    const theirs = { ...starterTheme("night-archive"), version: "1.0.1" };
    await db.execute(sql`
      INSERT INTO public.themes (key, revision, theme, installed_by)
      VALUES ('night-archive', 1, ${JSON.stringify(theirs)}::jsonb, ${admin}::uuid)`);
    await runFileAgain(url);
    const night = (await themes(db)).find((t) => t.key === "night-archive");
    expect(night).toEqual({
      key: "night-archive",
      revision: 1,
      theme: theirs,
      installed_by: admin,
    });
  });

  it("writes nothing on a new database, so setup still finds it empty", async () => {
    const { db, url } = await migrated();
    await runFileAgain(url);
    expect(await themes(db)).toEqual([]);
    expect(await tablesWithRows(db)).toEqual([]);
  });
});
