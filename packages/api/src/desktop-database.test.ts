// The desktop database helper (T-057, D-093): its pieces, and the whole run
// against a throwaway PostgreSQL that uses scram-sha-256 passwords, as an
// installed one does, followed by the launcher connecting as the writer.
import {
  existsSync,
  mkdirSync,
  mkdtempSync,
  readFileSync,
  rmSync,
  statSync,
  utimesSync,
  writeFileSync,
} from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, it } from "vitest";
import {
  checkWriterConnection,
  createDatabase,
  grantWriterRole,
  migrate,
  openDatabase,
  sql,
  Sql,
} from "@oculus/db";
import { runDesktop } from "./desktop-cli.js";
import { SETUP_LOCK, runDesktopDatabase } from "./desktop-database-cli.js";
import {
  addPgpassEntries,
  addressFor,
  pgpassField,
  pgpassPath,
  pgpassTarget,
  removePgpassLines,
  scramVerifier,
} from "./desktop-database.js";

const ADMIN_PASSWORD = "Invented postgres pw: 2026\\";
const ACCOUNT_PASSWORD = "Invented river bend lantern 2026";

let folder: string;
beforeEach(() => {
  folder = mkdtempSync(join(tmpdir(), "oculus-desktop-db-"));
});
const ORIGINAL_PGPASSFILE = process.env.PGPASSFILE;
afterEach(() => {
  if (ORIGINAL_PGPASSFILE === undefined) delete process.env.PGPASSFILE;
  else process.env.PGPASSFILE = ORIGINAL_PGPASSFILE;
  rmSync(folder, { recursive: true, force: true });
});

describe("the pieces", () => {
  it("makes SCRAM-SHA-256 verifiers in PostgreSQL's form, salted afresh each time", () => {
    const one = scramVerifier("x");
    expect(one).toMatch(
      /^SCRAM-SHA-256\$4096:[A-Za-z0-9+/=]{24}\$[A-Za-z0-9+/=]{44}:[A-Za-z0-9+/=]{44}$/,
    );
    expect(scramVerifier("x")).not.toBe(one);
    expect(one).not.toContain("x$");
  });

  it("escapes pgpass fields as libpq reads them, and refuses line breaks", () => {
    expect(pgpassField("a:b\\c")).toBe("a\\:b\\\\c");
    expect(() => pgpassField("a\nb")).toThrow();
  });

  it("puts new lines first, keeps the old ones, and makes the file 0600", () => {
    const file = join(folder, "sub", "pgpass");
    writeFileSync(join(folder, "x"), "");
    addPgpassEntries(file, [
      { host: "h", port: "5432", database: "d", user: "u", password: "p:1" },
    ]);
    addPgpassEntries(file, [{ host: "h", port: "5432", database: "d", user: "v", password: "p2" }]);
    expect(readFileSync(file, "utf8")).toBe("h:5432:d:v:p2\nh:5432:d:u:p\\:1\n");
    if (process.platform !== "win32") expect(statSync(file).mode & 0o777).toBe(0o600);
  });

  it("keeps the existing file's bytes exactly, and takes back only the lines it added", () => {
    const file = join(folder, "pgpass");
    const old = Buffer.from([0x68, 0x3a, 0x31, 0x3a, 0x64, 0x3a, 0x75, 0x3a, 0xe9, 0x0a]); // a Latin-1 password
    writeFileSync(file, old, { mode: 0o644 });
    const added = addPgpassEntries(file, [
      { host: "h", port: "1", database: "d", user: "v", password: "p" },
    ]);
    if (process.platform !== "win32") expect(statSync(file).mode & 0o777).toBe(0o600);
    removePgpassLines(file, added);
    expect(readFileSync(file).equals(old)).toBe(true);
  });

  it("finds the pgpass file where libpq looks", () => {
    expect(pgpassPath("linux", {}, "/home/a")).toBe("/home/a/.pgpass");
    expect(pgpassPath("win32", { APPDATA: "C:\\R" }, "C:\\h")).toBe(
      join("C:\\R", "postgresql", "pgpass.conf"),
    );
    expect(pgpassPath("linux", { PGPASSFILE: "/given" }, "/home/a")).toBe("/given");
  });

  it("makes addresses for the new roles with no password, on the same host and port", () => {
    const address = addressFor(
      "postgresql://postgres:secret@db.example:5433/postgres?sslmode=require",
      "oculus_app",
      "oculus",
    );
    expect(address).toBe("postgresql://oculus_app@db.example:5433/oculus?sslmode=require");
    expect(pgpassTarget(address)).toEqual({ host: "db.example", port: "5433" });
    expect(addressFor("postgresql://p@h/postgres?user=x&dbname=y&host=%2Fs", "o", "oculus")).toBe(
      "postgresql://o@h/oculus?host=%2Fs",
    );
    expect(pgpassTarget("postgresql://a@localhost/oculus?host=%2Ftmp%2Fs")).toEqual({
      host: "/tmp/s",
      port: "5432",
    });
  });
});

describe("npm run desktop:database, then npm run desktop", () => {
  let server: { url: string; stop: () => void };

  beforeAll(async () => {
    const helper = (await import(
      join(
        dirname(fileURLToPath(import.meta.url)),
        "..",
        "..",
        "..",
        "scripts",
        "test-database.mjs",
      )
    )) as {
      findPostgresBin: () => string | undefined;
      startTestDatabase: (o: { bin: string; log: () => void; password: string }) => {
        url: string;
        stop: () => void;
      };
    };
    const bin = helper.findPostgresBin();
    if (bin === undefined) throw new Error("No initdb and pg_ctl for a password server.");
    server = helper.startTestDatabase({ bin, log: () => undefined, password: ADMIN_PASSWORD });
  }, 120_000);
  afterAll(() => {
    server.stop();
  });

  const names = (tag: string) => ({
    database: `t057_${tag}`,
    owner: `t057_${tag}_owner`,
    writer: `t057_${tag}_app`,
  });

  function answers(list: (string | undefined)[]) {
    const asked: string[] = [];
    return {
      asked,
      ask: (question: string) => {
        asked.push(question);
        return Promise.resolve(list.shift());
      },
    };
  }

  function env(extra: Record<string, string> = {}) {
    return {
      OCULUS_DESKTOP_HOME: folder,
      OCULUS_DESKTOP_ADMIN_URL: server.url,
      PGPASSFILE: join(folder, "pgpass"),
      OCULUS_SETUP_ORGANIZATION: "Invented Historical Society",
      OCULUS_SETUP_SITE: "Invented Archive",
      OCULUS_SETUP_NAME: "Invented Root",
      OCULUS_SETUP_EMAIL: "root@example.org",
      // Asked before the passwords otherwise (T-034g).
      OCULUS_SETUP_TIME_ZONE: "America/Chicago",
      ...extra,
    };
  }

  it("makes the roles and database, saves the passwords, sets up, and the launcher then runs as the writer", async () => {
    const n = names("ok");
    const lines: string[] = [];
    const { ask } = answers([ADMIN_PASSWORD, ACCOUNT_PASSWORD, ACCOUNT_PASSWORD]);
    const code = await runDesktopDatabase({
      env: env(),
      ask,
      out: (l) => lines.push(l),
      err: (l) => lines.push(`ERR ${l}`),
      names: n,
    });
    expect(lines.join("\n")).not.toContain("ERR");
    expect(code).toBe(0);

    const settings = JSON.parse(readFileSync(join(folder, "desktop.json"), "utf8")) as Record<
      string,
      string
    >;
    expect(settings.databaseUrl).toContain(`${n.writer}@`);
    expect(settings.ownerDatabaseUrl).toContain(`${n.owner}@`);
    expect(JSON.stringify(settings)).not.toMatch(/:[^/@]+@/); // no passwords
    const pgpass = readFileSync(join(folder, "pgpass"), "utf8");
    expect(pgpass.split("\n").filter((l) => l.includes(n.database))).toHaveLength(2);
    expect(pgpass).not.toContain(ADMIN_PASSWORD);
    const printed = lines.join("\n");
    expect(printed).not.toContain(ADMIN_PASSWORD);
    for (const line of pgpass.split("\n").filter(Boolean)) {
      expect(printed).not.toContain(line.split(":").at(-1));
    }

    // The writer signs in with its pgpass password and is a proper writer.
    const passwordFor = (user: string) => {
      const line = pgpass.split("\n").find((l) => l.includes(`:${user}:`));
      return line?.split(":").at(-1) ?? "";
    };
    const writerUrl = new URL(settings.databaseUrl ?? "");
    writerUrl.password = passwordFor(n.writer);
    const writer = openDatabase(writerUrl.href, { max: 1 });
    try {
      expect(await checkWriterConnection(writer)).toEqual([]);
      const [count] = await writer.rows<{ n: string }>(
        sql`SELECT count(*)::text AS n FROM public.users`,
      );
      expect(count?.n).toBe("1");
    } finally {
      await writer.close();
    }

    // As after an update whose migration adds a table: the writer lacks a
    // privilege the launcher must grant, not refuse (missing_privilege).
    const ownerUrl = new URL(settings.ownerDatabaseUrl ?? "");
    ownerUrl.password = passwordFor(n.owner);
    const owner = openDatabase(ownerUrl.href, { max: 1 });
    try {
      await owner.execute(sql`REVOKE INSERT ON public.records FROM t057_ok_app`);
      const writerCheck = openDatabase(writerUrl.href, { max: 1 });
      try {
        expect((await checkWriterConnection(writerCheck)).map((p) => p.code)).toContain(
          "missing_privilege",
        );
      } finally {
        await writerCheck.close();
      }
    } finally {
      await owner.close();
    }

    // The launcher reads desktop.json and pgpass, and serves as the writer.
    const adminDir = join(folder, "admin-build");
    rmSync(adminDir, { recursive: true, force: true });
    mkdirSync(adminDir);
    writeFileSync(join(adminDir, "index.html"), "<!doctype html><title>Invented admin</title>");
    const out: string[] = [];
    let stop: () => void = () => undefined;
    const stopped = new Promise<void>((resolve) => {
      stop = resolve;
    });
    // pg reads the pgpass file named by the process's own PGPASSFILE.
    process.env.PGPASSFILE = join(folder, "pgpass");
    const run = runDesktop({
      env: { OCULUS_DESKTOP_HOME: folder, PGPASSFILE: join(folder, "pgpass") },
      out: (l) => out.push(l),
      err: (l) => out.push(`ERR ${l}`),
      findBrowser: () => undefined,
      openDefault: () => undefined,
      stopRequested: () => stopped,
      adminDir,
    });
    for (let i = 0; i < 400 && !out.some((l) => l.startsWith("Oculus is running")); i++) {
      if (out.some((l) => l.startsWith("ERR"))) break;
      await new Promise((r) => setTimeout(r, 25));
    }
    expect(out.join("\n")).not.toContain("ERR");
    const address = out.find((l) => l.startsWith("Oculus is running at "))?.slice(21) ?? "";
    // Signing in works as the writer (the first step answers; no error).
    const reply = await fetch(new URL("/api/sign-in", address), {
      method: "POST",
      headers: { "content-type": "application/json", origin: new URL(address).origin },
      body: JSON.stringify({ email: "root@example.org", password: ACCOUNT_PASSWORD }),
    });
    expect(reply.status).toBe(200);
    expect(((await reply.json()) as { next?: string }).next).toBe("set_up");
    stop();
    expect(await run).toBe(0);
    // The grant was put back before serving.
    const writerAfter = openDatabase(writerUrl.href, { max: 1 });
    try {
      expect(await checkWriterConnection(writerAfter)).toEqual([]);
    } finally {
      await writerAfter.close();
    }
  });

  it("keeps the database when a setup answer goes wrong, and finishes the questions on the next run", async () => {
    const n = names("resume");
    writeFileSync(join(folder, "desktop.json"), '{"port":4999}');
    const first = answers([ADMIN_PASSWORD, ACCOUNT_PASSWORD, "a different password"]);
    const lines: string[] = [];
    const code = await runDesktopDatabase({
      env: env(),
      ask: first.ask,
      out: (l) => lines.push(l),
      err: (l) => lines.push(`ERR ${l}`),
      names: n,
    });
    expect(code).toBe(1);
    expect(lines.join("\n")).toContain("Run this again");
    const settings = JSON.parse(readFileSync(join(folder, "desktop.json"), "utf8")) as Record<
      string,
      unknown
    >;
    expect(settings.port).toBe(4999);

    // The launcher sees the unfinished setup and says so with exit code 3.
    process.env.PGPASSFILE = join(folder, "pgpass");
    const launcher: string[] = [];
    const three = await runDesktop({
      env: { OCULUS_DESKTOP_HOME: folder },
      out: (l) => launcher.push(l),
      err: (l) => launcher.push(l),
      findBrowser: () => undefined,
      openDefault: () => undefined,
      stopRequested: () => new Promise(() => undefined),
    });
    expect(three).toBe(3);
    expect(launcher.join("\n")).toContain("desktop:database");

    const second = answers([ACCOUNT_PASSWORD, ACCOUNT_PASSWORD]);
    const again = await runDesktopDatabase({
      env: env(),
      ask: second.ask,
      out: () => undefined,
      err: () => undefined,
      names: n,
    });
    expect(again).toBe(0);
    expect(second.asked.some((q) => q.includes("postgres"))).toBe(false);
    // A third run has nothing to do.
    const third = answers([]);
    expect(
      await runDesktopDatabase({
        env: env(),
        ask: third.ask,
        out: () => undefined,
        err: () => undefined,
        names: n,
      }),
    ).toBe(0);
    expect(third.asked).toEqual([]);
  });

  it("says an unfinished install's migrations don't match this release's, and changes nothing (S-055)", async () => {
    const n = names("mismatch");
    const first = answers([ADMIN_PASSWORD, ACCOUNT_PASSWORD, "a different password"]);
    expect(
      await runDesktopDatabase({
        env: env(),
        ask: first.ask,
        out: () => undefined,
        err: () => undefined,
        names: n,
      }),
    ).toBe(1);
    // As if it had been migrated by another release.
    const address = new URL(server.url);
    address.pathname = `/${n.database}`;
    address.password = ADMIN_PASSWORD;
    const admin = openDatabase(address.toString(), { max: 1 });
    try {
      await admin.execute(
        sql`UPDATE public.oculus_migrations SET sha256 = repeat('0', 64) WHERE name = '0001_migrations_table.sql'`,
      );
    } finally {
      await admin.close();
    }
    // The owner's password is read from the pgpass file, as the launcher does.
    process.env.PGPASSFILE = join(folder, "pgpass");
    const second = answers([ACCOUNT_PASSWORD, ACCOUNT_PASSWORD]);
    const lines: string[] = [];
    const code = await runDesktopDatabase({
      env: env(),
      ask: second.ask,
      out: (l) => lines.push(l),
      err: (l) => lines.push(`ERR ${l}`),
      names: n,
    });
    expect(code).toBe(1);
    expect(lines.join("\n")).toContain("migrations don't match this release's");
    expect(lines.join("\n")).not.toContain("isn't an Oculus database");
    expect(second.asked).toEqual([]);
  });

  it("names what in an unfinished install the migrations don't make, and changes nothing (S-055)", async () => {
    const n = names("foreign");
    const first = answers([ADMIN_PASSWORD, ACCOUNT_PASSWORD, "a different password"]);
    expect(
      await runDesktopDatabase({
        env: env(),
        ask: first.ask,
        out: () => undefined,
        err: () => undefined,
        names: n,
      }),
    ).toBe(1);
    // Someone else's table in it.
    const address = new URL(server.url);
    address.pathname = `/${n.database}`;
    address.password = ADMIN_PASSWORD;
    const admin = openDatabase(address.toString(), { max: 1 });
    try {
      await admin.execute(sql`CREATE TABLE public.theirs (id int)`);
    } finally {
      await admin.close();
    }
    // The owner's password is read from the pgpass file, as the launcher does.
    process.env.PGPASSFILE = join(folder, "pgpass");
    const second = answers([ACCOUNT_PASSWORD, ACCOUNT_PASSWORD]);
    const lines: string[] = [];
    const code = await runDesktopDatabase({
      env: env(),
      ask: second.ask,
      out: (l) => lines.push(l),
      err: (l) => lines.push(`ERR ${l}`),
      names: n,
    });
    expect(code).toBe(1);
    expect(lines.join("\n")).toContain("Not made by Oculus's migrations: relation theirs.");
    expect(lines.join("\n")).not.toContain("isn't an Oculus database");
    expect(second.asked).toEqual([]);
  });

  it("removes what it made, pgpass lines included, when making the database fails", async () => {
    // An upper-case writer name is refused by grantWriterRole after both roles and the database exist.
    const n = { database: "t057_undo", owner: "t057_undo_owner", writer: "T057_Undo_App" };
    writeFileSync(join(folder, "pgpass"), "keep:me:please:x:y\n", { mode: 0o600 });
    const lines: string[] = [];
    const code = await runDesktopDatabase({
      env: env(),
      ask: answers([ADMIN_PASSWORD]).ask,
      out: (l) => lines.push(l),
      err: (l) => lines.push(`ERR ${l}`),
      names: n,
    });
    expect(code).toBe(1);
    expect(lines.join("\n")).toContain("removed");
    expect(existsSync(join(folder, "desktop.json"))).toBe(false);
    expect(readFileSync(join(folder, "pgpass"), "utf8")).toBe("keep:me:please:x:y\n");
    const adminUrl = new URL(server.url);
    adminUrl.password = encodeURIComponent(ADMIN_PASSWORD);
    const admin = openDatabase(adminUrl.href, { max: 1 });
    try {
      const left = await admin.rows(sql`
        SELECT 1 FROM pg_database WHERE datname = ${n.database}
        UNION ALL SELECT 1 FROM pg_roles WHERE rolname IN (${n.owner}, ${n.writer})`);
      expect(left).toEqual([]);
    } finally {
      await admin.close();
    }
  });

  it("changes nothing when the postgres password is wrong", async () => {
    const n = names("wrong");
    const lines: string[] = [];
    const code = await runDesktopDatabase({
      env: env(),
      ask: answers(["not it"]).ask,
      out: (l) => lines.push(l),
      err: (l) => lines.push(`ERR ${l}`),
      names: n,
    });
    expect(code).toBe(1);
    expect(lines.join("\n")).toContain("Couldn't sign in");
    expect(existsSync(join(folder, "desktop.json"))).toBe(false);
    expect(existsSync(join(folder, "pgpass"))).toBe(false);
  });

  it("changes nothing when a role or the database already exists", async () => {
    const n = names("exists");
    const first = await runDesktopDatabase({
      env: env(),
      ask: answers([ADMIN_PASSWORD, ACCOUNT_PASSWORD, ACCOUNT_PASSWORD]).ask,
      out: () => undefined,
      err: () => undefined,
      names: n,
    });
    expect(first).toBe(0);
    // A second folder, same names: refused before anything is made.
    rmSync(join(folder, "desktop.json"));
    const before = readFileSync(join(folder, "pgpass"), "utf8");
    const lines: string[] = [];
    const again = await runDesktopDatabase({
      env: env(),
      ask: answers([ADMIN_PASSWORD]).ask,
      out: (l) => lines.push(l),
      err: (l) => lines.push(`ERR ${l}`),
      names: n,
    });
    expect(again).toBe(1);
    expect(lines.join("\n")).toContain("already has");
    expect(readFileSync(join(folder, "pgpass"), "utf8")).toBe(before);
  });

  /** Runs statements as the server's administrator, in `database` (default postgres). */
  async function asAdmin(statements: Sql[], database = "postgres"): Promise<void> {
    const url = new URL(server.url);
    url.password = encodeURIComponent(ADMIN_PASSWORD);
    url.pathname = `/${database}`;
    const admin = openDatabase(url.href, { max: 1 });
    try {
      for (const statement of statements) await admin.execute(statement);
    } finally {
      await admin.close();
    }
  }
  function adminUrlFor(database: string): string {
    const url = new URL(server.url);
    url.password = encodeURIComponent(ADMIN_PASSWORD);
    url.pathname = `/${database}`;
    return url.href;
  }
  async function present(n: { database: string; owner: string; writer: string }) {
    const url = new URL(server.url);
    url.password = encodeURIComponent(ADMIN_PASSWORD);
    const admin = openDatabase(url.href, { max: 1 });
    try {
      return (
        await admin.rows<{ what: string }>(sql`
          SELECT 'database' AS what FROM pg_database WHERE datname = ${n.database}
          UNION ALL SELECT rolname FROM pg_roles WHERE rolname IN (${n.owner}, ${n.writer})
          ORDER BY 1`)
      ).map((r) => r.what);
    } finally {
      await admin.close();
    }
  }
  function runWith(n: { database: string; owner: string; writer: string }, list: string[]) {
    const lines: string[] = [];
    const { ask, asked } = answers(list);
    const done = runDesktopDatabase({
      env: env(),
      ask,
      out: (l) => lines.push(l),
      err: (l) => lines.push(`ERR ${l}`),
      names: n,
    });
    return { done, lines, asked };
  }

  it("offers to remove an unfinished earlier run's roles and empty database, then starts again (S-034d)", async () => {
    const n = { database: "t034d_left", owner: "t034d_left_owner", writer: "t034d_left_app" };
    // As a run killed after migrating and granting, before desktop.json.
    await asAdmin([sql`CREATE ROLE t034d_left_owner LOGIN`, sql`CREATE ROLE t034d_left_app LOGIN`]);
    await createDatabase(adminUrlFor("postgres"), n.database);
    await asAdmin([sql`ALTER DATABASE t034d_left OWNER TO t034d_left_owner`]);
    await migrate({ connectionString: adminUrlFor(n.database), log: () => undefined });
    const inside = openDatabase(adminUrlFor(n.database), { max: 1 });
    try {
      await inside.transaction((tx) => grantWriterRole(tx, n.writer));
    } finally {
      await inside.close();
    }

    const run = runWith(n, [ADMIN_PASSWORD, "yes", ACCOUNT_PASSWORD, ACCOUNT_PASSWORD]);
    expect(await run.done).toBe(0);
    const said = run.lines.join("\n");
    expect(said).toContain("left by an earlier try");
    expect(said).toContain("Removed. Starting again");
    expect(said).not.toContain("ERR");
    expect(run.asked.some((q) => q.startsWith("Remove it and start again?"))).toBe(true);
    expect(existsSync(join(folder, "desktop.json"))).toBe(true);
  });

  it("keeps leftovers unless told yes", async () => {
    const n = { database: "t034d_no", owner: "t034d_no_owner", writer: "t034d_no_app" };
    await asAdmin([sql`CREATE ROLE t034d_no_owner LOGIN`, sql`CREATE ROLE t034d_no_app LOGIN`]);
    const run = runWith(n, [ADMIN_PASSWORD, "y"]);
    expect(await run.done).toBe(1);
    expect(run.lines.join("\n")).toContain("Nothing was changed");
    expect(await present(n)).toEqual(["t034d_no_app", "t034d_no_owner"]);
    expect(existsSync(join(folder, "desktop.json"))).toBe(false);
  });

  it("refuses, without asking, roles that have more than Oculus gives them or rights elsewhere", async () => {
    const n = { database: "t034d_more", owner: "t034d_more_owner", writer: "t034d_more_app" };
    await asAdmin([
      sql`CREATE ROLE t034d_more_owner LOGIN CREATEDB`,
      sql`CREATE ROLE t034d_more_app LOGIN`,
      sql`GRANT CONNECT ON DATABASE postgres TO t034d_more_app`,
    ]);
    const run = runWith(n, [ADMIN_PASSWORD, "yes"]);
    expect(await run.done).toBe(1);
    const said = run.lines.join("\n");
    expect(said).toContain(`"t034d_more_owner" has more than Oculus gives it`);
    expect(said).toContain(`"t034d_more_app" owns or has rights on things outside`);
    expect(run.asked).toHaveLength(1);
    expect(await present(n)).toEqual(["t034d_more_app", "t034d_more_owner"]);
    await asAdmin([sql`REVOKE CONNECT ON DATABASE postgres FROM t034d_more_app`]);
  });

  it("refuses a role that belongs to a group", async () => {
    const n = { database: "t034d_grp", owner: "t034d_grp_owner", writer: "t034d_grp_app" };
    await asAdmin([
      sql`CREATE ROLE t034d_grp_owner LOGIN`,
      sql`CREATE ROLE t034d_grp_app LOGIN`,
      sql`GRANT pg_read_all_data TO t034d_grp_app`,
    ]);
    const run = runWith(n, [ADMIN_PASSWORD, "yes"]);
    expect(await run.done).toBe(1);
    expect(run.lines.join("\n")).toContain("member of a group");
    expect(await present(n)).toEqual(["t034d_grp_app", "t034d_grp_owner"]);
  });

  it("refuses a database with that name and no roles, owned by the administrator: it may be someone's own", async () => {
    const n = { database: "t034d_own", owner: "t034d_own_owner", writer: "t034d_own_app" };
    await createDatabase(adminUrlFor("postgres"), n.database);
    const run = runWith(n, [ADMIN_PASSWORD, "yes"]);
    expect(await run.done).toBe(1);
    expect(run.lines.join("\n")).toContain("may be someone's own");
    expect(await present(n)).toEqual(["database"]);
  });

  it("refuses a leftover database that holds anything", async () => {
    const n = { database: "t034d_full", owner: "t034d_full_owner", writer: "t034d_full_app" };
    await asAdmin([sql`CREATE ROLE t034d_full_owner LOGIN`]);
    await createDatabase(adminUrlFor("postgres"), n.database);
    await asAdmin([sql`ALTER DATABASE t034d_full OWNER TO t034d_full_owner`]);
    await asAdmin([sql`CREATE TABLE public.notes (body text)`], n.database);
    const run = runWith(n, [ADMIN_PASSWORD, "yes"]);
    expect(await run.done).toBe(1);
    expect(run.lines.join("\n")).toContain(`"t034d_full" isn't empty`);
    expect(await present(n)).toEqual(["database", "t034d_full_owner"]);
  });

  it("checks the leftovers again after yes, and removes nothing that changed meanwhile (Stage 2 review)", async () => {
    const n = { database: "t034d_race", owner: "t034d_race_owner", writer: "t034d_race_app" };
    await asAdmin([sql`CREATE ROLE t034d_race_owner LOGIN`, sql`CREATE ROLE t034d_race_app LOGIN`]);
    await createDatabase(adminUrlFor("postgres"), n.database);
    await asAdmin([sql`ALTER DATABASE t034d_race OWNER TO t034d_race_owner`]);
    const lines: string[] = [];
    const list = [ADMIN_PASSWORD];
    const code = await runDesktopDatabase({
      env: env(),
      ask: async (question: string) => {
        if (question.startsWith("Remove it and start again?")) {
          // Another run (or a person) puts something in it while the question waits.
          await asAdmin([sql`CREATE TABLE public.notes (body text)`], n.database);
          return "yes";
        }
        return list.shift();
      },
      out: (l) => lines.push(l),
      err: (l) => lines.push(`ERR ${l}`),
      names: n,
    });
    expect(code).toBe(1);
    expect(lines.join("\n")).toContain("changed while you were answering");
    expect(await present(n)).toEqual(["database", "t034d_race_app", "t034d_race_owner"]);
  });

  it("runs once at a time: a second window waits for the first, and a dead run's lock is taken over (Stage 2 review)", async () => {
    // A lock held by a running process (this test's parent).
    writeFileSync(join(folder, SETUP_LOCK), String(process.ppid));
    const first = answers([ADMIN_PASSWORD]);
    const lines: string[] = [];
    const code = await runDesktopDatabase({
      env: env(),
      ask: first.ask,
      out: (l) => lines.push(l),
      err: (l) => lines.push(`ERR ${l}`),
      names: names("lock"),
    });
    expect(code).toBe(1);
    expect(first.asked).toEqual([]);
    expect(lines.join("\n")).toContain("Another window is already setting up");
    // One left by a process that has ended: taken over, and released after.
    writeFileSync(join(folder, SETUP_LOCK), "2147483646");
    const second = answers([undefined]);
    await runDesktopDatabase({
      env: env(),
      ask: second.ask,
      out: () => undefined,
      err: () => undefined,
      names: names("lock"),
    });
    expect(second.asked.length).toBe(1);
    expect(existsSync(join(folder, SETUP_LOCK))).toBe(false);
    expect(lines.join("\n")).toContain(join(folder, SETUP_LOCK));
    // A lock with no ID in it, or one twelve hours old (its ID perhaps reused), is taken over.
    for (const [text, hoursAgo] of [
      ["", 1],
      [String(process.ppid), 13],
    ] as const) {
      writeFileSync(join(folder, SETUP_LOCK), text);
      const when = new Date(Date.now() - hoursAgo * 3_600_000);
      utimesSync(join(folder, SETUP_LOCK), when, when);
      const again = answers([undefined]);
      await runDesktopDatabase({
        env: env(),
        ask: again.ask,
        out: () => undefined,
        err: () => undefined,
        names: names("lock"),
      });
      expect([text, again.asked.length]).toEqual([text, 1]);
    }
  });

  it("refuses when desktop.json already names a database, before asking anything", async () => {
    writeFileSync(join(folder, "desktop.json"), '{"databaseUrl":"postgresql://a@localhost/b"}');
    const { ask, asked } = answers([]);
    const code = await runDesktopDatabase({
      env: env(),
      ask,
      out: () => undefined,
      err: () => undefined,
      names: names("set"),
    });
    expect(code).toBe(1);
    expect(asked).toEqual([]);
  });
});
