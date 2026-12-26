// The server check (S-176, T-051) on a local stand-in for the shared
// host: a home folder with an oculus.env and a log, a real PostgreSQL with
// the plain writer a host makes, and the real always-running app. Every value
// is invented.
import { execFileSync } from "node:child_process";
import { createHash, randomBytes } from "node:crypto";
import {
  mkdirSync,
  mkdtempSync,
  readdirSync,
  readFileSync,
  rmSync,
  statSync,
  utimesSync,
  writeFileSync,
} from "node:fs";
import { createServer, type Server } from "node:http";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import {
  findToolsAtLeast,
  grantWriterRole,
  migrate,
  openDatabase,
  sql,
  type Database,
} from "@oculus/db";
import {
  freshDatabase,
  testServerUrl,
  type TestDatabase,
} from "../../db/src/test-database.fixtures.js";
import { FAKE_TEST_SECRET_KEY } from "../../db/src/second-factor.fixtures.js";
import { createAlwaysOn, type AlwaysOn } from "./always-on.js";
import { defaultHostCheckDeps } from "./host-check.js";
import {
  addLineCommand,
  crashesIn,
  crashKindOf,
  findSettingLine,
  runServerCheck,
  serverCheckLines,
  splitLineCommand,
  type ServerCheckInput,
  type ServerFinding,
} from "./server-check.js";
import { runServerCheckCli } from "./server-check-cli.js";
import { parseEnvFile } from "./with-env.js";

const OAI = "OCULUS_OAI_ADMIN_EMAIL";
const EMAIL = "hello@invented-society.example.org";
const TOKEN = "test-token-not-a-secret-0123456789abcdef";
const VERSION = "0123456789abcdef0123456789abcdef01234567";

const homes: string[] = [];
function newHome(): string {
  const home = mkdtempSync(join(tmpdir(), "oculus-server-check-"));
  homes.push(home);
  return home;
}
afterAll(() => {
  for (const home of homes) rmSync(home, { recursive: true, force: true });
});

describe("finding the OAI-PMH line", () => {
  it("tells a line of its own from one that is missing, commented out or joined", () => {
    expect(findSettingLine("A=1\n", OAI)).toEqual({ kind: "missing" });
    expect(findSettingLine(`# ${OAI}='collections@example.org'\n`, OAI)).toEqual({
      kind: "missing",
    });
    expect(findSettingLine(`A=1\r\n  ${OAI} = '${EMAIL}'`, OAI)).toEqual({
      kind: "own-line",
      times: 1,
    });
    expect(findSettingLine(`B='on'${OAI}=${EMAIL}\n`, OAI)).toEqual({ kind: "joined", after: "B" });
    expect(findSettingLine(`# a note ${OAI}=${EMAIL}\n`, OAI)).toEqual({ kind: "joined" });
    // A longer name isn't this one.
    expect(findSettingLine(`${OAI}_OLD=x\n`, OAI)).toEqual({ kind: "missing" });
  });

  it.each([`OCULUS_ALLOW_HOST_WRITER_CREATE='on'${OAI}=${EMAIL}`, `X=on ${OAI}='${EMAIL}'\nY=2\n`])(
    "gives a command that mends a joined line, keeping both settings: %s",
    (text) => {
      const file = join(newHome(), "oculus.env");
      writeFileSync(file, `FIRST='a b'\n${text}`, { mode: 0o600 });
      execFileSync("bash", ["-c", splitLineCommand(file, OAI)]);
      const after = readFileSync(file, "utf8");
      expect(findSettingLine(after, OAI)).toEqual({ kind: "own-line", times: 1 });
      const values = parseEnvFile(after);
      expect(values[OAI]).toBe(EMAIL);
      expect(values.FIRST).toBe("a b");
      expect(values.OCULUS_ALLOW_HOST_WRITER_CREATE ?? values.X).toBe("on");
      expect(readFileSync(`${file}.before-split`, "utf8")).toContain(text);
      expect(statSync(file).mode & 0o777).toBe(0o600);
      expect(statSync(`${file}.before-split`).mode & 0o777).toBe(0o600);
    },
  );

  it("gives a command that adds the line even when the file has no last line break", () => {
    const file = join(newHome(), "oculus.env");
    writeFileSync(file, "LAST='x'");
    execFileSync("bash", ["-c", addLineCommand(file, OAI, EMAIL)]);
    expect(parseEnvFile(readFileSync(file, "utf8"))).toEqual({ LAST: "x", [OAI]: EMAIL });
  });
});

describe("reading the crash log", () => {
  it("knows each kind of crash, and not Oculus's own lines", () => {
    expect(
      crashKindOf("# Fatal process out of memory: Failed to reserve virtual memory for CodeRange"),
    ).toBe("memory-code");
    expect(crashKindOf("RangeError: WebAssembly.Memory(): could not allocate memory")).toBe(
      "memory-wasm",
    );
    expect(
      crashKindOf(
        "FATAL ERROR: Reached heap limit Allocation failed - JavaScript heap out of memory",
      ),
    ).toBe("memory");
    expect(crashKindOf("runtime: failed to create new OS thread (have 5 already) newosproc")).toBe(
      "processes",
    );
    expect(crashKindOf("# Check failed: 12 == errno.")).toBe("other");
    expect(crashKindOf("# Fatal error in , line 0")).toBeUndefined();
    expect(crashKindOf('{"oculus":{"event":"x","code":"CodeRange"}}')).toBeUndefined();
  });

  it("gives each crash the time of the front's next line, and counts silent stops", async () => {
    const at = "2026-12-20T10:00:00+00:00";
    expect(
      await crashesIn([
        "# Fatal error in , line 0",
        "# Fatal process out of memory: Failed to reserve virtual memory for CodeRange",
        `${at} index.php: Oculus gave no answer (exit status 133, 0 bytes written, GET).`,
        `${at} index.php: Oculus gave no answer (exit status -1, 0 bytes written, GET).`,
        "FATAL ERROR: Reached heap limit",
      ]),
    ).toEqual([
      { kind: "memory-code", at: Date.parse(at) },
      { kind: "silent", at: Date.parse(at) },
      { kind: "memory" },
    ]);
  });
});

describe("the whole check on a stand-in for the shared host", () => {
  const writer = `oculus_check_w_${randomBytes(6).toString("hex")}`;
  const hostRole = `oculus_check_h_${randomBytes(6).toString("hex")}`;
  const restorer = `oculus_check_r_${randomBytes(6).toString("hex")}`;
  let testDb: TestDatabase;
  let hosted: TestDatabase;
  let spare: TestDatabase;
  let db: Database;
  let app: AlwaysOn;
  let server: Server;
  let base: string;

  const urlAs = (url: string, role: string) => {
    const u = new URL(url);
    u.username = role;
    return u.toString();
  };
  const named = async (q: Database, statement: string, ...names: string[]) => {
    // format() quotes the names on the server, as they can't be parameters.
    const [row] = await q.rows<{ s: string }>(
      sql`SELECT format(${statement}, VARIADIC ${names}::text[]) AS s`,
    );
    await q.transaction(async (tx) => {
      await tx.rows(sql`SELECT set_config('oculus.test_statement', ${row?.s ?? ""}, true)`);
      await tx.execute(sql`DO $$ BEGIN EXECUTE current_setting('oculus.test_statement'); END $$`);
    });
  };

  beforeAll(async () => {
    testDb = await freshDatabase();
    hosted = await freshDatabase();
    spare = await freshDatabase();
    await migrate({ connectionString: testDb.url });
    db = openDatabase(testDb.url, { max: 2 });
    await named(db, "CREATE ROLE %I LOGIN", writer);
    await named(db, "CREATE ROLE %I LOGIN", restorer);
    await named(db, "CREATE ROLE %I NOLOGIN", hostRole);
    await db.transaction((q) => grantWriterRole(q, writer));
    const admin = openDatabase(testServerUrl(), { max: 1 });
    try {
      await named(admin, "ALTER DATABASE %I OWNER TO %I", spare.name, restorer);
    } finally {
      await admin.close();
    }
    // As SiteGround does (D-225): a role of the host's own owns `public`.
    const host = openDatabase(hosted.url, { max: 1 });
    try {
      await named(host, "ALTER SCHEMA public OWNER TO %I", hostRole);
      await named(host, "GRANT CREATE ON SCHEMA public TO %I", writer);
      await named(host, "GRANT CREATE ON DATABASE %I TO %I", hosted.name, writer);
    } finally {
      await host.close();
    }
    const files = join(newHome(), "files");
    mkdirSync(files);
    writeFileSync(join(files, ".oculus-store-id"), "v2.invented\n");
    app = createAlwaysOn({
      env: {
        NODE_ENV: "development",
        OCULUS_ORIGINS: "http://localhost",
        OCULUS_ADMIN_ORIGIN: "http://localhost",
        OCULUS_SECRET_KEY: FAKE_TEST_SECRET_KEY,
        OCULUS_FILES_DIR: files,
        OCULUS_DATABASE_URL: urlAs(testDb.url, writer),
      },
      token: TOKEN,
      version: VERSION,
      adminFiles: new Map(),
    });
    server = createServer(app.handle);
    await new Promise<void>((resolve) => server.listen(0, "127.0.0.1", resolve));
    const address = server.address();
    base = `http://127.0.0.1:${String(typeof address === "object" && address !== null ? address.port : 0)}`;
    filesDir = files;
  }, 180_000);
  let filesDir = "";

  afterAll(async () => {
    server.close();
    await app.close();
    await db.close();
    for (const d of [testDb, hosted, spare]) await d.drop();
    const admin = openDatabase(testServerUrl(), { max: 1 });
    try {
      for (const role of [writer, restorer, hostRole])
        await named(admin, "DROP ROLE IF EXISTS %I", role);
    } finally {
      await admin.close();
    }
  });

  const settings = (over: Record<string, string | undefined> = {}) => {
    const all: Record<string, string | undefined> = {
      OCULUS_DATABASE_URL: urlAs(testDb.url, writer),
      OCULUS_PUBLIC_DATABASE_URL: "postgresql://reader@localhost/invented",
      OCULUS_BACKUP_DATABASE_URL: urlAs(spare.url, restorer),
      OCULUS_FILES_DIR: filesDir,
      OCULUS_ALWAYS_ON_TOKEN: TOKEN,
      OCULUS_ALWAYS_ON_URL: base,
      ...(process.env.PG_BIN === undefined ? {} : { PG_BIN: process.env.PG_BIN }),
      [OAI]: EMAIL,
      ...over,
    };
    return Object.entries(all)
      .filter(([, v]) => v !== undefined)
      .map(([k, v]) => `${k}='${v ?? ""}'\n`)
      .join("");
  };
  const deps = { ...defaultHostCheckDeps, ownVersion: () => VERSION };
  const check = async (settingsText: string, over: Partial<ServerCheckInput> = {}) => {
    const findings = await runServerCheck({
      home: over.home ?? newHome(),
      settingsText,
      settingsPath: "~/oculus.env",
      days: 7,
      deps,
      ...over,
    });
    const [postgres, restore, tools, oai, crashes, alwaysOn] = findings as [
      ServerFinding,
      ServerFinding,
      ServerFinding,
      ServerFinding,
      ServerFinding,
      ServerFinding,
    ];
    return { findings, postgres, restore, tools, oai, crashes, alwaysOn };
  };

  it("says what is fine, and changes nothing", async () => {
    await db.execute(sql`
      INSERT INTO public.backup_runs (id, kind, started_at, finished_at, outcome, file_name, byte_count)
      VALUES (gen_random_uuid(), 'database', now() - interval '3 hours', now() - interval '3 hours', 'ok',
              'oculus-database-20261220T100000Z-0123abcd.oculus-backup', 1000)`);
    const home = newHome();
    writeFileSync(join(home, "oculus.env"), settings(), { mode: 0o600 });
    writeFileSync(join(home, "oculus-cgi.log"), '{"oculus":{"event":"started"}}\n');
    const picture = () =>
      readdirSync(home).map((name) => {
        const s = statSync(join(home, name));
        return [
          name,
          s.mtimeMs,
          s.mode,
          createHash("sha256")
            .update(readFileSync(join(home, name)))
            .digest("hex"),
        ];
      });
    const before = picture();
    const out: string[] = [];
    const code = await runServerCheckCli(
      [],
      home,
      { out: (l) => out.push(l), err: (l) => out.push(l) },
      { deps },
    );
    expect(out.join("\n")).toContain("Everything here is fine. Nothing was changed.");
    expect(out.filter((l) => l.startsWith("FINE: "))).toHaveLength(6);
    expect(code).toBe(0);
    expect(picture()).toEqual(before);
    await db.execute(sql`DELETE FROM public.backup_runs`);
  });

  it("only ever reads the database, in read-only transactions", async () => {
    const said: string[] = [];
    await check(settings(), {
      open: (url) => {
        const real = openDatabase(url, { max: 1 });
        return {
          ...real,
          transaction: (work, ...rest) =>
            real.transaction(
              async (tx) => {
                const result = await work(tx);
                const [row] = await tx.rows<{ on: string }>(
                  sql`SELECT current_setting('transaction_read_only') AS "on"`,
                );
                said.push(row?.on ?? "?");
                return result;
              },
              ...rest,
            ),
        };
      },
    });
    expect(said.length).toBeGreaterThanOrEqual(3);
    expect(new Set(said)).toEqual(new Set(["on"]));
  });

  it("finds a host's leftovers and says what to do, showing no value, name or address", async () => {
    const home = newHome();
    const now = Date.parse("2026-12-24T12:00:00Z");
    writeFileSync(
      join(home, "oculus-cgi.log"),
      [
        "2026-11-01T10:00:00+00:00 index.php: Oculus gave no answer (exit status -1, 0 bytes written, GET).",
        `secret line with ${EMAIL}`,
        "# Fatal process out of memory: Failed to reserve virtual memory for CodeRange",
        "2026-12-24T10:00:00+00:00 index.php: Oculus gave no answer (exit status 133, 0 bytes written, GET).",
        "",
      ].join("\n"),
    );
    const text = `${settings({
      [OAI]: undefined,
      OCULUS_BACKUP_DATABASE_URL: urlAs(hosted.url, writer),
      OCULUS_ALWAYS_ON_URL: "http://127.0.0.1:9",
      OCULUS_SECRET_KEY: FAKE_TEST_SECRET_KEY,
    }).trimEnd()}${OAI}=${EMAIL}\n`;
    const r = await check(text, { home, now: () => now });
    expect(r.postgres.status).toBe("ok");
    expect(r.restore).toMatchObject({ status: "do" });
    expect(r.restore.detail).toContain("the database's `public` part");
    expect(r.tools).toMatchObject({ status: "do" });
    expect(r.tools.detail).toContain("cron hasn't finished a backup yet");
    expect(r.oai.detail).toContain("stuck to the end of another line (OCULUS_SECRET_KEY's");
    expect(r.crashes.detail).toBe(
      "1 in the last 7 days (1 older one), the newest 2 hours ago: 1 × no room for the program's code (CodeRange).",
    );
    expect(r.alwaysOn).toMatchObject({ status: "do" });
    expect(r.alwaysOn.detail).toContain("doesn't answer");
    const lines = serverCheckLines(r.findings).join("\n");
    expect(lines).toContain("1 of 6 are fine; 5 need a look");
    for (const secret of [
      EMAIL,
      TOKEN,
      FAKE_TEST_SECRET_KEY,
      writer,
      hosted.name,
      testDb.name,
      filesDir,
      "127.0.0.1",
      "secret line",
    ]) {
      expect(lines).not.toContain(secret);
    }
  });

  it("judges a spare database when ~/oculus-restore.env names one", async () => {
    const restoreText = `OCULUS_DATABASE_URL='${urlAs(spare.url, restorer)}'\n`;
    expect((await check(settings(), { restoreText })).restore).toMatchObject({
      status: "ok",
      detail: "The spare database is empty and its user has what a restore needs.",
    });
    const own = openDatabase(urlAs(spare.url, restorer), { max: 1 });
    try {
      await own.execute(sql`CREATE TABLE public.invented (id int)`);
      expect((await check(settings(), { restoreText })).restore.detail).toContain("isn't empty");
      await own.execute(sql`DROP TABLE public.invented`);
    } finally {
      await own.close();
    }
    // The test server's own user is a superuser: more than a restore accepts.
    expect(
      (await check(settings(), { restoreText: `OCULUS_DATABASE_URL='${spare.url}'\n` })).restore
        .detail,
    ).toContain("more power than a restore accepts (it is a superuser");
    // The user Oculus works as has rights on Oculus's own database.
    const shared = (
      await check(settings(), {
        restoreText: `OCULUS_DATABASE_URL='${urlAs(spare.url, writer)}'\n`,
      })
    ).restore;
    expect(shared.detail).toContain("(it has rights on other databases)");
    expect(shared.steps?.[0]).toContain("make a user for the spare database alone");
    expect((await check(settings(), { restoreText: "X=1\n" })).restore.detail).toContain(
      "has no OCULUS_DATABASE_URL",
    );
  });

  it("doesn't take the everyday user's missing rights for the host's", async () => {
    const r = await check(settings({ OCULUS_BACKUP_DATABASE_URL: undefined }));
    expect(r.restore.status).toBe("ok");
  });

  it("says when the tools are missing or too old for cron, or no account is set for them", async () => {
    const empty = newHome();
    const none = (await check(settings({ PG_BIN: empty }))).tools;
    expect(none.detail).toContain("pg_dump wasn't found");
    expect(none.steps?.join("\n")).toContain(">> ~/oculus.env");
    const old = (
      await check(settings(), {
        findTools: async (...args) => ({ ...(await findToolsAtLeast(...args)), major: 9 }),
      })
    ).tools;
    expect(old.detail).toContain("version 9, older than the database");
    // Too new only for a server before 17 (S-1150).
    const [version] = await db.rows<{ v: string }>(
      sql`SELECT current_setting('server_version_num') AS v`,
    );
    const serverMajor = Math.floor(Number(version?.v) / 10000);
    const newer = (
      await check(settings(), {
        findTools: async (...args) => ({ ...(await findToolsAtLeast(...args)), major: 99 }),
      })
    ).tools;
    if (serverMajor < 17) {
      expect(newer.status).toBe("do");
      expect(newer.detail).toContain("too new for the database");
      expect(newer.steps?.join("\n")).toContain(
        `install the PostgreSQL ${String(serverMajor)} client tools`,
      );
    } else expect(newer.detail).not.toContain("too new");
    const unset = (await check(settings({ OCULUS_BACKUP_DATABASE_URL: undefined }))).tools;
    expect(unset.detail).toContain("no database account is set for backups");
  });

  it("searches for the tools with only what cron has, never this window's own PATH", async () => {
    const seen: Record<string, string | undefined>[] = [];
    await check(settings(), {
      home: "/home/invented",
      findTools: (env) => {
        seen.push(env);
        return Promise.reject(new Error("no"));
      },
    });
    expect(seen[0]).toMatchObject({ PATH: "/usr/bin:/bin", HOME: "/home/invented" });
  });

  it("says when a database doesn't answer, and goes on with the rest", async () => {
    const r = await check(settings({ OCULUS_DATABASE_URL: "postgresql://nobody@127.0.0.1:9/x" }));
    expect(r.postgres).toMatchObject({
      status: "unknown",
      detail: "The database didn't answer (ECONNREFUSED).",
    });
    expect(r.restore.status).toBe("unknown");
    expect(r.oai.status).toBe("ok");
    expect((await check("")).postgres.detail).toContain("OCULUS_DATABASE_URL isn't in");
  });

  it("refuses a PostgreSQL older than 15", async () => {
    const r = await check(settings(), {
      open: (url) => {
        const real = openDatabase(url, { max: 1 });
        const old = {
          rows: () => Promise.resolve([{ v: "140012" }]),
          execute: () => Promise.resolve(0),
        };
        return { ...real, transaction: (work) => work(old as never) };
      },
    });
    expect(r.postgres).toMatchObject({ status: "do" });
    expect(r.postgres.detail).toContain("PostgreSQL 14.12 is too old");
  });

  it("says when the OAI address is missing, unusable, or has no public pages behind it", async () => {
    expect((await check(settings({ [OAI]: undefined }))).oai.detail).toContain("sharing is off");
    const bad = (await check(settings({ [OAI]: "John <x@example.org>" }))).oai;
    expect(bad.detail).toContain("isn't one plain email address");
    expect(JSON.stringify(bad)).not.toContain("John");
    expect((await check(settings({ OCULUS_PUBLIC_DATABASE_URL: undefined }))).oai.detail).toContain(
      "no public pages",
    );
  });

  it("dates a crash with no time after it by the log's last change", async () => {
    const home = newHome();
    const log = join(home, "oculus-cgi.log");
    writeFileSync(log, "FATAL ERROR: Reached heap limit\n");
    const now = Date.now();
    utimesSync(log, new Date(now - 30 * 86_400_000), new Date(now - 30 * 86_400_000));
    expect((await check(settings(), { home, now: () => now })).crashes.detail).toBe(
      "No crashes in the last 7 days (1 older one).",
    );
    expect((await check(settings(), { home, now: () => now, days: 60 })).crashes.status).toBe("do");
  });

  it("refuses bad usage and a missing settings file", async () => {
    const err: string[] = [];
    const io = { out: () => undefined, err: (l: string) => err.push(l) };
    expect(await runServerCheckCli(["--days", "0"], newHome(), io)).toBe(2);
    expect(await runServerCheckCli(["--fix"], newHome(), io)).toBe(2);
    expect(await runServerCheckCli([], newHome(), io)).toBe(2);
    expect(err[2]).toContain("Can't read the settings file ~/oculus.env");
  });
});
