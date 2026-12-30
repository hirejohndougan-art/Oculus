// `npm run admin` refuses to start unless it connects as the plain writer
// role (S-062, D-067): a superuser, a role that owns something, or a writer
// missing a grant (a new migration's table after an update) is named before
// the server listens. Over a fresh database and throwaway login roles.
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import {
  grantWriterRole,
  migrate,
  openDatabase,
  sql,
  type Database,
  type Queryable,
} from "@oculus/db";
import {
  freshDatabase,
  testServerUrl,
  type TestDatabase,
} from "../../db/src/test-database.fixtures.js";
import { mkdtempSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { FAKE_TEST_SECRET_KEY } from "../../db/src/second-factor.fixtures.js";
import { runAdminCli, writerConnectionRefusal } from "./admin-cli.js";
import { answerCgiRequest } from "./cgi.js";
import { runCgiCron } from "./cgi-cron.js";
import { runHoldsCli } from "./holds-cli.js";
import { parseMail, startFakeSmtp } from "./smtp-server.fixtures.js";

let testDb: TestDatabase;
let db: Database;
const suffix = `${String(process.pid)}_${String(Date.now() % 100_000)}`;
const writer = `oculus_test_s062_w_${suffix}`;
const owner = `oculus_test_s062_o_${suffix}`;

/** Runs a statement with a role's name quoted by format('%I'). */
async function withRole(q: Queryable, role: string, statement: string): Promise<void> {
  await q.rows(sql`SELECT set_config('oculus_test.role', ${role}, true),
                          set_config('oculus_test.statement', ${statement}, true)`);
  await q.execute(sql`DO $$ BEGIN
    EXECUTE format(current_setting('oculus_test.statement'), current_setting('oculus_test.role'));
  END $$`);
}

function urlAs(role: string): string {
  const url = new URL(testDb.url);
  url.username = role;
  return url.toString();
}

async function refusalAs(role: string): Promise<string | undefined> {
  const as = openDatabase(urlAs(role), { max: 1 });
  try {
    return await writerConnectionRefusal(as);
  } finally {
    await as.close();
  }
}

beforeAll(async () => {
  testDb = await freshDatabase();
  await migrate({ connectionString: testDb.url });
  db = openDatabase(testDb.url, { max: 2 });
  const server = openDatabase(testServerUrl(), { max: 1 });
  try {
    await server.transaction(async (q) => {
      await withRole(q, writer, "CREATE ROLE %I LOGIN");
      await withRole(q, owner, "CREATE ROLE %I LOGIN");
    });
  } finally {
    await server.close();
  }
  await db.transaction((q) => grantWriterRole(q, writer));
  await db.transaction((q) => grantWriterRole(q, owner));
}, 60_000);

afterAll(async () => {
  await db.close();
  await testDb.drop();
  const server = openDatabase(testServerUrl(), { max: 1 });
  try {
    await server.transaction(async (q) => {
      await withRole(q, writer, "DROP ROLE IF EXISTS %I");
      await withRole(q, owner, "DROP ROLE IF EXISTS %I");
    });
  } finally {
    await server.close();
  }
});

describe("the admin server's database role at start (S-062)", () => {
  it("accepts the plain writer", async () => {
    expect(await refusalAs(writer)).toBeUndefined();
  });

  it("refuses a superuser, naming only the problem's code", async () => {
    const refusal = await writerConnectionRefusal(db);
    expect(refusal).toMatch(/must connect as the plain writer role/);
    expect(refusal).toMatch(/superuser/);
  });

  it("keeps `npm run holds` to the plain writer too (T-034f's review)", async () => {
    const err: string[] = [];
    const out: string[] = [];
    const code = await runHoldsCli(
      [],
      { OCULUS_DATABASE_URL: testDb.url },
      { out: (line) => out.push(line), err: (line) => err.push(line) },
    );
    expect(code).toBe(1);
    expect(err.join("\n")).toMatch(/must connect as the plain writer role/);
    expect(out).toEqual([]);
  });

  it("refuses a writer missing one grant, and says how to grant it", async () => {
    await db.transaction((q) => withRole(q, writer, "REVOKE INSERT ON public.records FROM %I"));
    try {
      const refusal = await refusalAs(writer);
      expect(refusal).toMatch(/missing_privilege/);
      expect(refusal).toMatch(/grant-cli\.js <writer role>/);
      expect(refusal).not.toContain(writer);
    } finally {
      await db.transaction((q) => grantWriterRole(q, writer));
    }
    expect(await refusalAs(writer)).toBeUndefined();
  });

  it("refuses a role that owns a table", async () => {
    await db.transaction((q) => withRole(q, owner, "ALTER TABLE public.sites OWNER TO %I"));
    try {
      const refusal = await refusalAs(owner);
      expect(refusal).toMatch(/never a superuser or the owner; found: .*own/);
      expect(refusal).not.toContain(owner);
    } finally {
      await db.execute(sql`ALTER TABLE public.sites OWNER TO CURRENT_USER`);
    }
  });

  it("refuses when the account can't be checked", async () => {
    const down = openDatabase("postgresql://nobody@127.0.0.1:1/invented", {
      max: 1,
      connectionTimeoutMillis: 2_000,
    });
    try {
      expect(await writerConnectionRefusal(down)).toMatch(/can't be checked/);
    } finally {
      await down.close();
    }
  });

  it("names the REVOKE a shared host must run when CREATE is all that's wrong (D-225)", async () => {
    const name = new URL(testDb.url).pathname.slice(1);
    await db.transaction(async (q) => {
      await withRole(q, writer, "GRANT CREATE ON SCHEMA public TO %I");
      await q.rows(sql`SELECT set_config('oculus_test.db', current_database(), true)`);
      await withRole(q, writer, "GRANT CREATE ON DATABASE " + '"' + name + '"' + " TO %I");
    });
    try {
      const refusal = await refusalAs(writer);
      expect(refusal).toMatch(/found: database_create, schema_create\./);
      expect(refusal).toContain(`must run: REVOKE CREATE ON DATABASE ${name} FROM ${writer};`);
      expect(refusal).toContain(`REVOKE CREATE ON SCHEMA public FROM ${writer};`);
    } finally {
      await db.transaction(async (q) => {
        await withRole(q, writer, "REVOKE CREATE ON SCHEMA public FROM %I");
        await withRole(q, writer, "REVOKE CREATE ON DATABASE " + '"' + name + '"' + " FROM %I");
      });
    }
    expect(await refusalAs(writer)).toBeUndefined();
  });

  const filesDir = mkdtempSync(join(tmpdir(), "oculus-cgi-files-"));

  it("refuses every one-request (CGI) answer unless it connects as the plain writer (D-225)", async () => {
    const request = { method: "GET", url: "/", headers: {} };
    const env = {
      NODE_ENV: "development",
      OCULUS_ORIGINS: "http://localhost",
      OCULUS_ADMIN_ORIGIN: "http://localhost",
      OCULUS_SECRET_KEY: FAKE_TEST_SECRET_KEY,
      // One files folder for this database (filesDir), shared with the cron
      // test: the refused answer's server build runs alongside the role
      // check and may bind the database to its folder first (cgi.ts).
      OCULUS_FILES_DIR: filesDir,
    };
    const said: string[] = [];
    const refused = await answerCgiRequest(
      request,
      { ...env, OCULUS_DATABASE_URL: testDb.url },
      (line) => said.push(line),
    );
    expect(refused.status).toBe(503);
    expect(Buffer.from(refused.body, "base64").toString()).not.toMatch(/superuser/);
    expect(said.join(" ")).toMatch(/must connect as the plain writer role.*superuser/);
    expect(said).toHaveLength(1);
  });

  it("records each cron run as the writer, and none it refused (T-111e, D-242)", async () => {
    const env = {
      NODE_ENV: "development",
      OCULUS_ORIGINS: "http://localhost",
      OCULUS_ADMIN_ORIGIN: "http://localhost",
      OCULUS_SECRET_KEY: FAKE_TEST_SECRET_KEY,
      OCULUS_FILES_DIR: filesDir,
      OCULUS_UPDATE_SOURCE: "off",
      OCULUS_CRON_SECONDS: "4",
    };
    const said: string[] = [];
    // The test server's own superuser connection: refused, and not recorded.
    expect(await runCgiCron({ ...env, OCULUS_DATABASE_URL: testDb.url }, (l) => said.push(l))).toBe(
      1,
    );
    expect(await db.rows(sql`SELECT 1 FROM public.cron_runs`)).toEqual([]);
    said.length = 0;
    const ran = await runCgiCron(
      { ...env, OCULUS_DATABASE_URL: urlAs(writer) },
      (l) => said.push(l),
      { adminFiles: new Map() },
    );
    expect(said).toEqual([]);
    expect(ran).toBe(0);
    const rows = await db.rows<{ runs: string; outcome: string | null; ended: boolean }>(sql`
      SELECT runs::text AS runs, outcome, finished_at >= started_at AS ended FROM public.cron_runs`);
    expect(rows).toEqual([{ runs: "1", outcome: "ok", ended: true }]);
    // The run's own host check, saved, sees this run.
    const jobs = await db.rows<{ status: string; detail: string }>(sql`
      SELECT status, detail FROM public.host_checks WHERE feature = 'jobs'`);
    expect(jobs).toHaveLength(1);
    expect(jobs[0]?.status).toBe("fallback");
    expect(jobs[0]?.detail).toContain("It last ran");
  }, 60_000);

  it("emails system managers, once a day, that the update job has stopped (T-127)", async () => {
    // One-request hosting: a run lasts seconds, so the notice looks in each.
    const statusFile = join(mkdtempSync(join(tmpdir(), "oculus-t127-")), "status.json");
    writeFileSync(
      statusFile,
      JSON.stringify({
        version: 1,
        checkedAt: "2026-12-02T05:00:00Z",
        state: "up_to_date",
        branch: "main",
        running: "a".repeat(40),
        latest: "a".repeat(40),
        migrations: 0,
      }),
    );
    await db.execute(sql`
      INSERT INTO public.users (id, email, display_name, password_hash, system_admin, bootstrap)
      VALUES ('00000000-0000-4000-8000-000000000127'::uuid, 'manager@example.org',
              'Ada Invented', ${`$argon2id$v=19$m=19456,t=2,p=1$${"A".repeat(22)}$${"A".repeat(43)}`}, true, true)`);
    const smtp = await startFakeSmtp();
    try {
      const said: string[] = [];
      const run = () =>
        runCgiCron(
          {
            NODE_ENV: "development",
            OCULUS_DATABASE_URL: urlAs(writer),
            OCULUS_ORIGINS: "http://localhost",
            OCULUS_ADMIN_ORIGIN: "http://localhost",
            OCULUS_SECRET_KEY: FAKE_TEST_SECRET_KEY,
            OCULUS_FILES_DIR: filesDir,
            OCULUS_UPDATE_SOURCE: "off",
            OCULUS_CRON_SECONDS: "3",
            OCULUS_GIT_UPDATES_STATUS: statusFile,
            OCULUS_SMTP_HOST: "127.0.0.1",
            OCULUS_SMTP_PORT: String(smtp.port),
            OCULUS_SMTP_TLS: "none",
            OCULUS_MAIL_FROM: "oculus@example.org",
          },
          (l) => said.push(l),
          { adminFiles: new Map() },
        );
      expect(await run()).toBe(0);
      expect(said).toEqual([]);
      const about = () =>
        smtp.messages
          .map((m) => ({ to: m.to, ...parseMail(m.data) }))
          .filter((m) => JSON.stringify(m).includes("no longer updating itself"));
      expect(about().map((m) => m.to)).toEqual([["manager@example.org"]]);
      // What to check, in words that name no host (S-3130).
      expect(JSON.stringify(about())).toContain("scheduled jobs (cron)");
      expect(JSON.stringify(about())).toContain("update.sh --when-due every 5 minutes");
      // The next run, minutes later: not again the same day.
      expect(await run()).toBe(0);
      expect(about()).toHaveLength(1);
    } finally {
      await smtp.close();
    }
  }, 60_000);

  it("makes npm run admin exit 1 before listening, never showing the URL", async () => {
    const lines: string[] = [];
    // The test server's own superuser connection.
    const code = await runAdminCli({ OCULUS_DATABASE_URL: testDb.url, OCULUS_PORT: "1" }, (line) =>
      lines.push(line),
    );
    expect(code).toBe(1);
    const said = lines.join("\n");
    expect(said).toMatch(/Oculus did not start: OCULUS_DATABASE_URL must connect/);
    expect(said).not.toContain(testDb.url);
    expect(said).not.toContain(new URL(testDb.url).pathname.slice(1));
  });
});
