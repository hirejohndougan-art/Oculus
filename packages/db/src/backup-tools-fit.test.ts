// Backups and restores with the PostgreSQL tools that fit the server (S-1150),
// on a host where a newer version comes first: stand-ins that say they are
// version 99, whose pg_restore fails as the real 17 and newer do on a server
// before 17 (it sets transaction_timeout, which such a server doesn't know).
// The server's own tools are the real ones. Everything here is invented.
import { randomBytes } from "node:crypto";
import { chmodSync, existsSync, mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { contentsOf } from "./backup-catalog.js";
import {
  backup,
  BackupError,
  findToolsFor,
  readManifest,
  restore,
  toolMajor,
  type RestoreOptions,
} from "./backup.js";
import { openDatabase, type Database } from "./client.js";
import { migrate } from "./migrate.js";
import { sql } from "./sql.js";
import { freshDatabase, testServerUrl, type TestDatabase } from "./test-database.fixtures.js";

const role = `s1150_owner_${randomBytes(4).toString("hex")}`;
let home: string;
/** The stand-ins' folder, and the file their pg_restore makes when it is run. */
let newer: string;
let ran: string;
/** The newer tools first (also for pg_config), then the server's own. */
let both: Record<string, string>;
let onlyNewer: Record<string, string>;
let server: number;
let source: TestDatabase;

async function withDb<T>(url: string, work: (db: Database) => Promise<T>): Promise<T> {
  const db = openDatabase(url, { max: 1 });
  try {
    return await work(db);
  } finally {
    await db.close();
  }
}

/** Runs a statement naming a role or database (`%I`), which no parameter can do. */
async function named(statement: string, ...names: string[]): Promise<void> {
  await withDb(testServerUrl(), async (db) => {
    const [row] = await db.rows<{ s: string }>(
      sql`SELECT format(${statement}, VARIADIC ${names}::text[]) AS s`,
    );
    await db.transaction(async (q) => {
      await q.rows(sql`SELECT set_config('oculus_test.statement', ${row?.s ?? ""}, true)`);
      await q.execute(sql`DO $$ BEGIN EXECUTE current_setting('oculus_test.statement'); END $$`);
    });
  });
}

function script(name: string, body: string): void {
  writeFileSync(join(newer, name), `#!/bin/sh\n${body}\n`);
  chmodSync(join(newer, name), 0o755);
}

/** An empty database the plain role owns, dropped after `work`. */
async function onTarget(work: (url: string) => Promise<void>): Promise<void> {
  const target = await freshDatabase();
  try {
    await named("ALTER DATABASE %I OWNER TO %I", target.name, role);
    const url = new URL(target.url);
    url.username = role;
    url.password = "";
    await work(url.toString());
  } finally {
    await target.drop();
  }
}

async function refused(options: RestoreOptions): Promise<BackupError> {
  const error: unknown = await restore(options).catch((e: unknown) => e);
  expect(error).toBeInstanceOf(BackupError);
  return error as BackupError;
}

beforeAll(async () => {
  server = await withDb(testServerUrl(), async (db) => {
    const [row] = await db.rows<{ v: string }>(
      sql`SELECT current_setting('server_version_num') AS v`,
    );
    return Math.floor(Number(row?.v) / 10000);
  });
  const real = await findToolsFor(process.env, ["pg_dump", "pg_restore"], server);
  expect(real.major).toBe(server);
  home = mkdtempSync(join(tmpdir(), "oculus-s1150-"));
  newer = mkdtempSync(join(home, "newer-"));
  ran = join(home, "newer-pg_restore-ran");
  script("pg_config", `echo '${newer}'`);
  script(
    "pg_dump",
    `if [ "$1" = --version ]; then echo "pg_dump (PostgreSQL) 99.1"; else exec '${join(real.dir, "pg_dump")}' "$@"; fi`,
  );
  script(
    "pg_restore",
    `if [ "$1" = --version ]; then echo "pg_restore (PostgreSQL) 99.1"; exit 0; fi
: > '${ran}'
cat > /dev/null
echo 'pg_restore: error: could not execute query: ERROR:  unrecognized configuration parameter "transaction_timeout"' >&2
exit 1`,
  );
  both = { PATH: [newer, real.dir, "/usr/bin", "/bin"].join(":") };
  onlyNewer = { ...both, PG_BIN: newer };
  await named("CREATE ROLE %I LOGIN", role);
  source = await freshDatabase();
  await migrate({ connectionString: source.url });
}, 180_000);

afterAll(async () => {
  await source.drop();
  await named("DROP ROLE IF EXISTS %I", role);
  rmSync(home, { recursive: true, force: true });
});

describe.skipIf(process.platform === "win32")("tools that fit the server (S-1150)", () => {
  it("backs up and restores with the server's own version, though a newer one comes first", async () => {
    const file = join(home, "own.oculus-backup");
    const logged: string[] = [];
    await backup({
      connectionString: source.url,
      file,
      env: both,
      log: (line) => logged.push(line),
    });
    expect(toolMajor((await readManifest(file)).pgDumpVersion)).toBe(server);
    expect(logged.join("\n")).toContain(`Using pg_dump ${String(server)}`);
    expect(logged.join("\n")).not.toContain("Warning");
    await onTarget(async (url) => {
      const done = await restore({ connectionString: url, file, env: both });
      expect(done.pending).toEqual([]);
    });
    expect(existsSync(ran)).toBe(false);
  }, 120_000);

  it("with only a newer one, touches nothing, says what to install, and works once it is there", async () => {
    const file = join(home, "again.oculus-backup");
    await backup({ connectionString: source.url, file, env: both });
    rmSync(ran, { force: true });
    await onTarget(async (url) => {
      const error = await refused({ connectionString: url, file, env: onlyNewer });
      expect(error.message).toContain("othing was restored");
      if (server < 17) {
        // Refused before it is run, not after it fails.
        expect(error.code).toBe("tools_too_new");
        expect(error.message).toContain(`postgresql-client-${String(server)}`);
        expect(error.message).toContain("PG_BIN");
        expect(existsSync(ran)).toBe(false);
      } else {
        // A newer one can restore into 17 and later: it is run, and here fails.
        expect(error.code).toBe("restore_failed");
        expect(existsSync(ran)).toBe(true);
      }
      expect(await withDb(url, (db) => contentsOf(db))).toEqual({});
      const done = await restore({ connectionString: url, file, env: both });
      expect(done.pending).toEqual([]);
    });
  }, 120_000);

  it("still backs up with only a newer one, and says the backup can't go back into this server", async () => {
    const file = join(home, "newer.oculus-backup");
    const logged: string[] = [];
    await backup({
      connectionString: source.url,
      file,
      env: onlyNewer,
      log: (line) => logged.push(line),
    });
    expect(toolMajor((await readManifest(file)).pgDumpVersion)).toBe(99);
    const warned = logged.filter((line) => line.startsWith("Warning"));
    expect(warned).toHaveLength(server < 17 ? 1 : 0);
    if (server < 17) expect(warned[0]).toContain(`postgresql-client-${String(server)}`);
    await onTarget(async (url) => {
      const error = await refused({ connectionString: url, file, env: both });
      expect(error.code).toBe(server < 17 ? "tools_too_new" : "restore_failed");
      if (server < 17) expect(error.message).toContain("made by pg_dump 99");
      expect(await withDb(url, (db) => contentsOf(db))).toEqual({});
    });
  }, 120_000);
});
