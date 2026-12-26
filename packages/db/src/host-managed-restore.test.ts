// Restoring a backup on a shared host that owns schema `public` (S-887,
// D-225), on a local stand-in laid out as SiteGround lays a database out: a
// hidden admin role owns the database, a "root" role owns `public`, and the
// owner Oculus restores as (a plain login role) and the writer are granted
// USAGE and CREATE on `public` and CONNECT, CREATE and TEMPORARY on the
// database, with nothing for PUBLIC. Without OCULUS_HOST_MANAGED_SCHEMA the
// restore refuses such a database, as before; with it on, it restores and
// checks the backup as the plain owner, and still refuses anything else.
// Every name here is invented.
import { randomBytes } from "node:crypto";
import { chmodSync, mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { backup, BackupError, restore } from "./backup.js";
import { runRestoreCli } from "./backup-cli.js";
import { openDatabase, type Database, type Queryable } from "./client.js";
import { migrate } from "./migrate.js";
import { grantWriterRole } from "./roles.js";
import { sql } from "./sql.js";
import { freshDatabase, testServerUrl, type TestDatabase } from "./test-database.fixtures.js";

const tag = randomBytes(4).toString("hex");
const root = `s887_root_${tag}`;
const admin = `s887_admin_${tag}`;
const owner = `s887_owner_${tag}`;
const writer = `s887_writer_${tag}`;
const other = `s887_other_${tag}`;
const ROLES = [root, admin, owner, writer, other];
/** This machine's own tools: the ones that fit the server are found (S-1150). */
const TOOLS = process.env;
const made: TestDatabase[] = [];
let home: string;
let file: string;

async function run(q: Queryable, statement: string, ...names: string[]): Promise<void> {
  await q.rows(sql`SELECT set_config('oculus_test.statement', ${statement}, true),
                          set_config('oculus_test.names', ${JSON.stringify(names)}, true)`);
  await q.execute(sql`DO $$
    DECLARE n text[] := ARRAY(SELECT jsonb_array_elements_text(current_setting('oculus_test.names')::jsonb));
    BEGIN
      EXECUTE format(current_setting('oculus_test.statement'), VARIADIC n);
    END $$`);
}

function urlAs(url: string, role: string): string {
  const u = new URL(url);
  u.username = role;
  u.password = "";
  return u.toString();
}

async function withDb<T>(url: string, work: (db: Database) => Promise<T>): Promise<T> {
  const db = openDatabase(url, { max: 1 });
  try {
    return await work(db);
  } finally {
    await db.close();
  }
}

/** A new database laid out as SiteGround lays one out. */
async function siteGroundDatabase(): Promise<TestDatabase> {
  const testDb = await freshDatabase();
  made.push(testDb);
  await withDb(testDb.url, (su) =>
    su.transaction(async (q) => {
      await run(q, "ALTER DATABASE %I OWNER TO %I", testDb.name, admin);
      await run(q, "REVOKE ALL ON DATABASE %I FROM PUBLIC", testDb.name);
      await run(
        q,
        "GRANT CONNECT, CREATE, TEMPORARY ON DATABASE %I TO %I, %I",
        testDb.name,
        owner,
        writer,
      );
      await run(q, "ALTER SCHEMA public OWNER TO %I", root);
      await run(q, "REVOKE ALL ON SCHEMA public FROM PUBLIC");
      await run(q, "GRANT USAGE, CREATE ON SCHEMA public TO %I, %I, %I", admin, owner, writer);
    }),
  );
  return testDb;
}

beforeAll(async () => {
  await withDb(testServerUrl(), (server) =>
    server.transaction(async (q) => {
      await run(q, "CREATE ROLE %I NOLOGIN", root);
      await run(q, "CREATE ROLE %I NOLOGIN", admin);
      await run(q, "CREATE ROLE %I LOGIN", owner);
      await run(q, "CREATE ROLE %I LOGIN", writer);
      await run(q, "CREATE ROLE %I NOLOGIN", other);
    }),
  );
  // The backup is made on the host too: migrated there by the plain owner,
  // with the writer's grants, as a SiteGround install is.
  home = mkdtempSync(join(tmpdir(), "oculus-s887-"));
  const source = await siteGroundDatabase();
  const asOwner = urlAs(source.url, owner);
  await migrate({ connectionString: asOwner });
  await withDb(asOwner, (db) => db.transaction((tx) => grantWriterRole(tx, writer)));
  file = join(home, "oculus-20261224T150000Z.oculus-backup");
  await backup({ connectionString: asOwner, file, env: TOOLS });
  // Gone, as after the disaster a restore is for: the owner must have
  // nothing on another database to restore (restoreRoleProblems).
  made.splice(made.indexOf(source), 1);
  await source.drop();
}, 180_000);

afterAll(async () => {
  for (const testDb of made.splice(0)) await testDb.drop();
  await withDb(testServerUrl(), async (server) => {
    for (const role of ROLES) {
      await server.transaction((q) => run(q, "DROP ROLE IF EXISTS %I", role));
    }
  });
  rmSync(home, { recursive: true, force: true });
});

/** A SiteGround-like target, dropped after `work` (the owner may hold nothing on another database). */
async function onTarget(
  work: (target: TestDatabase, asOwner: string) => Promise<void>,
  prepare?: (su: Database, target: TestDatabase) => Promise<void>,
): Promise<void> {
  const target = await siteGroundDatabase();
  try {
    if (prepare !== undefined) await withDb(target.url, (su) => prepare(su, target));
    await work(target, urlAs(target.url, owner));
  } finally {
    made.splice(made.indexOf(target), 1);
    await target.drop();
  }
}

async function cli(env: Record<string, string>): Promise<{ code: number; text: string }> {
  const lines: string[] = [];
  const code = await runRestoreCli(
    [file],
    { ...TOOLS, ...env },
    (l) => lines.push(l),
    (l) => lines.push(l),
  );
  return { code, text: lines.join("\n") };
}

describe("restoring on a host that owns schema public (S-887)", () => {
  it("is refused without the option, nothing restored, with a hint", async () => {
    await onTarget(async (target, asOwner) => {
      const refused = await restore({ connectionString: asOwner, file, env: TOOLS }).catch(
        (error: unknown) => error,
      );
      expect(refused).toBeInstanceOf(BackupError);
      expect((refused as BackupError).code).toBe("target_not_empty");
      expect((refused as BackupError).message).toContain("OCULUS_HOST_MANAGED_SCHEMA=on");
      const tables = await withDb(
        target.url,
        async (db) =>
          (await db.rows(sql`SELECT 1 FROM pg_class WHERE relname = 'oculus_migrations'`)).length,
      );
      expect(tables).toBe(0);
    });
  }, 120_000);

  it("restores and checks the backup as the plain owner with the option on", async () => {
    await onTarget(async (_target, asOwner) => {
      const done = await cli({ OCULUS_DATABASE_URL: asOwner, OCULUS_HOST_MANAGED_SCHEMA: "on" });
      expect(done.code, done.text).toBe(0);
      expect(done.text).toContain("Done: restored and checked");
      await withDb(asOwner, async (db) => {
        const [found] = await db.rows<{ owners: number; schema: string }>(sql`
          SELECT (SELECT count(DISTINCT relowner)::int FROM pg_class
                   WHERE relnamespace = 'public'::regnamespace) AS owners,
                 (SELECT pg_get_userbyid(nspowner)::text FROM pg_namespace
                   WHERE nspname = 'public') AS schema`);
        // Everything is the owner's; the schema stays the host's.
        expect(found).toEqual({ owners: 1, schema: root });
        expect(
          (
            await db.rows(
              sql`SELECT 1 FROM pg_namespace WHERE nspname = 'oculus_restore_unfinished'`,
            )
          ).length,
        ).toBe(0);
      });
    });
  }, 120_000);

  it("says why when pg_restore fails, and leaves the database empty to try again", async () => {
    // A pg_restore that gives its version and then fails, with nothing restored.
    const bin = mkdtempSync(join(home, "bin-"));
    const tool = join(bin, "pg_restore");
    // The server's own version: one that can't restore into it is refused before it runs (S-1150).
    const major = await withDb(testServerUrl(), async (db) => {
      const [row] = await db.rows<{ v: string }>(
        sql`SELECT current_setting('server_version_num') AS v`,
      );
      return Math.floor(Number(row?.v) / 10000);
    });
    writeFileSync(
      tool,
      `#!/bin/sh\ncase "$1" in --version) echo "pg_restore (PostgreSQL) ${String(major)}.1";; *) cat >/dev/null; echo "an invented reason" >&2; exit 1;; esac\n`,
    );
    chmodSync(tool, 0o700);
    await onTarget(async (_target, asOwner) => {
      const failed = await cli({
        OCULUS_DATABASE_URL: asOwner,
        OCULUS_HOST_MANAGED_SCHEMA: "on",
        PG_BIN: bin,
      });
      expect(failed.code).toBe(1);
      expect(failed.text).toContain("nothing was restored");
      expect(failed.text).toContain("an invented reason");
      expect(failed.text).not.toContain("after committing");
      const again = await cli({ OCULUS_DATABASE_URL: asOwner, OCULUS_HOST_MANAGED_SCHEMA: "on" });
      expect(again.code, again.text).toBe(0);
    });
  }, 120_000);

  it("still refuses CREATE for PUBLIC, another role's object, and a value other than on or off", async () => {
    await onTarget(
      async (_target, asOwner) => {
        const refused = await restore({
          connectionString: asOwner,
          file,
          env: TOOLS,
          hostManagedSchema: true,
        }).catch((error: unknown) => error);
        expect((refused as BackupError).code).toBe("target_not_empty");
        expect((refused as BackupError).message).not.toContain("OCULUS_HOST_MANAGED_SCHEMA");
      },
      (su) => su.transaction((q) => run(q, "GRANT CREATE ON SCHEMA public TO PUBLIC")),
    );
    await onTarget(
      async (_target, asOwner) => {
        const refused = await restore({
          connectionString: asOwner,
          file,
          env: TOOLS,
          hostManagedSchema: true,
        }).catch((error: unknown) => error);
        expect((refused as BackupError).code).toBe("target_not_empty");
      },
      async (su) => {
        await su.execute(
          sql`CREATE FUNCTION public.s887_planted() RETURNS int LANGUAGE sql AS 'SELECT 1'`,
        );
        await su.transaction((q) =>
          run(q, "ALTER FUNCTION public.s887_planted() OWNER TO %I", other),
        );
      },
    );
    const usage = await cli({
      OCULUS_DATABASE_URL: "postgresql://x@localhost/x",
      OCULUS_HOST_MANAGED_SCHEMA: "yes",
    });
    expect(usage.code).toBe(2);
    expect(usage.text).toContain("OCULUS_HOST_MANAGED_SCHEMA");
  }, 120_000);
});
