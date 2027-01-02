// The desktop database helper (T-057, D-093): its pieces, and the whole run
// against a throwaway PostgreSQL that uses scram-sha-256 passwords, as an
// installed one does, followed by the launcher connecting as the writer.
import { spawnSync } from "node:child_process";
import {
  existsSync,
  mkdirSync,
  readFileSync,
  readdirSync,
  rmSync,
  statSync,
  utimesSync,
  writeFileSync,
} from "node:fs";
import { request as httpRequest } from "node:http";
import { createServer as createTcpServer } from "node:net";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import { transformSync } from "esbuild";
import { privateTempFolder } from "./desktop-folder.fixtures.js";
import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, it } from "vitest";
import {
  checkPublicReaderConnection,
  checkWriterConnection,
  createDatabase,
  grantWriterRole,
  migrate,
  openDatabase,
  signIn,
  sql,
  Sql,
} from "@oculus/db";
import { csrfTokenFor } from "@oculus/core";
import { OCULUS_COOKIES } from "./cookies.js";
import { CSRF_HEADER } from "./staff-api.js";
import { runDesktop } from "./desktop-cli.js";
import { readDesktopSettings } from "./desktop.js";
import { runDesktopPassword } from "./desktop-password-cli.js";
import {
  NO_ACCOUNT_EMAIL,
  READER_ONLY_FAILED,
  SETUP_LOCK,
  runDesktopDatabase,
  sameServer,
} from "./desktop-database-cli.js";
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
  folder = privateTempFolder("oculus-desktop-db-");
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

  it("never cuts the file short on a disk that fills while it is written (S-1855)", () => {
    const file = join(folder, "pgpass");
    const old = "elsewhere:5432:theirs:someone:kept\n".repeat(100);
    writeFileSync(file, old, { mode: 0o600 });
    const source = readFileSync(
      join(dirname(fileURLToPath(import.meta.url)), "desktop-database.ts"),
      "utf8",
    );
    const script = join(folder, "add.mjs");
    writeFileSync(
      script,
      `${transformSync(source, { loader: "ts", format: "esm", target: "node22" }).code}
addPgpassEntries(process.argv[2], [
  { host: "h", port: "5432", database: "d", user: "u", password: "p" },
]);
`,
    );
    // A size limit inside what is written: the system takes the first part
    // and only counts the rest as not written, as a disk's last free bytes.
    const run = spawnSync(
      "/bin/sh",
      ["-c", 'ulimit -f 2; exec "$@"', "sh", process.execPath, script, file],
      { encoding: "utf8" },
    );
    expect(run.status, run.stderr).not.toBe(0);
    expect(run.stderr).toContain("EFBIG");
    expect(readFileSync(file, "utf8")).toBe(old);
    // Nor is a copy of the passwords left beside it.
    expect(readdirSync(folder).sort()).toEqual(["add.mjs", "pgpass"]);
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
    reader: `t057_${tag}_public`,
  });

  /** A GET to 127.0.0.1:<port> as a browser at http://localhost:<port> sends it. */
  function getAs(port: string, path: string): Promise<{ status: number; body: string }> {
    return new Promise((resolve, reject) => {
      const request = httpRequest(
        { host: "127.0.0.1", port: Number(port), path, headers: { host: `localhost:${port}` } },
        (response) => {
          let body = "";
          response.setEncoding("utf8");
          response.on("data", (chunk: string) => (body += chunk));
          response.on("end", () => {
            resolve({ status: response.statusCode ?? 0, body });
          });
        },
      );
      request.on("error", reject);
      request.end();
    });
  }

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
      // Whether to ask people to sign in (S-3790); its own tests are below.
      OCULUS_SETUP_SIGN_IN: "yes",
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
    expect(settings.publicDatabaseUrl).toContain(`${n.reader}@`);
    expect(JSON.stringify(settings)).not.toMatch(/:[^/@]+@/); // no passwords
    const pgpass = readFileSync(join(folder, "pgpass"), "utf8");
    expect(pgpass.split("\n").filter((l) => l.includes(n.database))).toHaveLength(3);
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
    // The public reader (T-071, D-080): can read no table, passes the public check.
    const readerUrl = new URL(settings.publicDatabaseUrl ?? "");
    readerUrl.password = passwordFor(n.reader);
    const reader = openDatabase(readerUrl.href, { max: 1 });
    try {
      expect(await checkPublicReaderConnection(reader)).toEqual([]);
      await expect(reader.rows(sql`SELECT 1 FROM public.users LIMIT 1`)).rejects.toThrow();
    } finally {
      await reader.close();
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
    // T-105b (D-216): desktop:database marked the database, so the launcher
    // signs someone with no set-up in without a code (it was "set_up").
    expect(((await reply.json()) as { next?: string }).next).toBe("desktop");
    // The site's public side (T-071): its own port on 127.0.0.1, as localhost.
    const line = out.find((l) => l.startsWith('Public site "Invented Archive": ')) ?? "";
    const publicAddress = line.slice('Public site "Invented Archive": '.length);
    expect(publicAddress).toMatch(/^http:\/\/localhost:\d+\/$/);
    const port = new URL(publicAddress).port;
    const home = await getAs(port, "/");
    expect(home.status).toBe(200);
    // The home page (D-222, T-113): the site's name as its heading.
    expect(home.body).toMatch(/<h1[^>]*>Invented Archive<\/h1>/);
    // The staff API isn't there (D-090), and the port is kept for next time.
    expect((await getAs(port, "/api/me")).status).toBe(404);
    const kept = JSON.parse(readFileSync(join(folder, "desktop.json"), "utf8")) as {
      publicPorts?: Record<string, number>;
    };
    expect(Object.values(kept.publicPorts ?? {})).toEqual([Number(port)]);
    stop();
    expect(await run).toBe(0);

    // Next start, with another program on that port: the site gets another
    // free port, is served there, and the new port is kept (T-071 review).
    const squatter = createTcpServer((socket) => socket.destroy());
    await new Promise<void>((resolve) => squatter.listen(Number(port), "127.0.0.1", resolve));
    try {
      const again: string[] = [];
      let stopAgain: () => void = () => undefined;
      const stoppedAgain = new Promise<void>((resolve) => {
        stopAgain = resolve;
      });
      const openedAgain: string[] = [];
      const second = runDesktop({
        env: { OCULUS_DESKTOP_HOME: folder, PGPASSFILE: join(folder, "pgpass") },
        out: (l) => again.push(l),
        err: (l) => again.push(`ERR ${l}`),
        findBrowser: () => undefined,
        openDefault: (url) => openedAgain.push(url),
        stopRequested: () => stoppedAgain,
        adminDir,
      });
      for (let i = 0; i < 400 && !again.some((l) => l.startsWith("Oculus is running")); i++) {
        if (again.some((l) => l.startsWith("ERR"))) break;
        await new Promise((r) => setTimeout(r, 25));
      }
      expect(again.join("\n")).not.toContain("ERR");
      const moved =
        again
          .find((l) => l.startsWith('Public site "Invented Archive": '))
          ?.slice('Public site "Invented Archive": '.length) ?? "";
      const movedPort = new URL(moved).port;
      expect(movedPort).not.toBe(port);
      expect((await getAs(movedPort, "/")).body).toMatch(/<h1[^>]*>Invented Archive<\/h1>/);
      const keptAgain = JSON.parse(readFileSync(join(folder, "desktop.json"), "utf8")) as {
        publicPorts?: Record<string, number>;
      };
      expect(Object.values(keptAgain.publicPorts ?? {})).toEqual([Number(movedPort)]);

      // A site made while Oculus is open is there at once, as on a server (S-3780).
      const at = again.find((l) => l.startsWith("Oculus is running at "))?.slice(21) ?? "";
      const signedIn = await fetch(new URL("/api/sign-in", at), {
        method: "POST",
        headers: { "content-type": "application/json", origin: new URL(at).origin },
        body: JSON.stringify({ email: "root@example.org", password: ACCOUNT_PASSWORD }),
      });
      const pending = signedIn.headers.getSetCookie().map((c) => c.split(";")[0] ?? "");
      const whole = await fetch(new URL("/api/sign-in/desktop", at), {
        method: "POST",
        headers: {
          "content-type": "application/json",
          origin: new URL(at).origin,
          cookie: pending.join("; "),
          [CSRF_HEADER]: csrfTokenFor(pending[0]?.split("=")[1] ?? "") ?? "",
        },
        body: "{}",
      });
      expect(whole.status).toBe(200);
      const cookies = whole.headers.getSetCookie().map((c) => c.split(";")[0] ?? "");
      const token = cookies
        .find((c) => c.startsWith(`${OCULUS_COOKIES.session}=`))
        ?.slice(OCULUS_COOKIES.session.length + 1);
      const ask = (path: string, body: object) =>
        fetch(new URL(path, at), {
          method: "POST",
          headers: {
            "content-type": "application/json",
            origin: new URL(at).origin,
            cookie: cookies.join("; "),
            [CSRF_HEADER]: csrfTokenFor(token ?? "") ?? "",
          },
          body: JSON.stringify(body),
        });
      const me = (await (
        await fetch(new URL("/api/me", at), { headers: { cookie: cookies.join("; ") } })
      ).json()) as { organizationId: string };
      const made = await ask("/api/sites", {
        organizationId: me.organizationId,
        name: "Invented Annex",
      });
      expect(made.status).toBe(201);
      const { site } = (await made.json()) as { site: { id: string } };
      expect((await ask("/api/desktop/public-site", { siteId: site.id })).status).toBe(200);
      const annex =
        again
          .find((l) => l.startsWith('Public site "Invented Annex": '))
          ?.slice('Public site "Invented Annex": '.length) ?? "";
      expect(openedAgain.at(-1)).toBe(annex);
      const annexPort = new URL(annex).port;
      expect(annexPort).not.toBe(movedPort);
      const annexHome = await getAs(annexPort, "/");
      expect(annexHome.body).toMatch(/<h1[^>]*>Invented Annex<\/h1>/);
      expect((await getAs(annexPort, "/api/me")).status).toBe(404);
      // The other site is served as before.
      expect((await getAs(movedPort, "/")).status).toBe(200);
      stopAgain();
      expect(await second).toBe(0);
    } finally {
      await new Promise<void>((resolve) => {
        squatter.close(() => {
          resolve();
        });
      });
    }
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
    const n = {
      database: "t057_undo",
      owner: "t057_undo_owner",
      writer: "T057_Undo_App",
      reader: "t057_undo_public",
    };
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
        UNION ALL SELECT 1 FROM pg_roles WHERE rolname IN (${n.owner}, ${n.writer}, ${n.reader})`);
      expect(left).toEqual([]);
    } finally {
      await admin.close();
    }
  });

  it("without an account: asks no address or password, and makes one later (S-3790)", async () => {
    const n = names("noacc");
    const lines: string[] = [];
    const asked = answers([ADMIN_PASSWORD, "perhaps", ""]);
    const code = await runDesktopDatabase({
      env: env({
        OCULUS_SETUP_SIGN_IN: "",
        OCULUS_SETUP_EMAIL: "",
        OCULUS_SETUP_TIME_ZONE: "",
      }),
      ask: asked.ask,
      out: (l) => lines.push(l),
      err: (l) => lines.push(`ERR ${l}`),
      names: n,
    });
    expect(code, lines.join("\n")).toBe(0);
    expect(asked.asked.slice(1).every((q) => q.startsWith("Ask to sign in?"))).toBe(true);
    expect(lines.join("\n")).not.toContain(NO_ACCOUNT_EMAIL);
    expect(readDesktopSettings(folder)).toMatchObject({ noAccount: true, askForPassword: false });

    const url = readDesktopSettings(folder).databaseUrl ?? "";
    process.env.PGPASSFILE = join(folder, "pgpass");
    const db = openDatabase(url, { max: 1 });
    const signsIn = async (email: string, password: string) =>
      (await signIn(db, { email, password, source: "127.0.0.1" })).ok;
    const account = (list: (string | undefined)[]) =>
      runDesktopPassword({
        env: { OCULUS_DESKTOP_HOME: folder },
        ask: answers(list).ask,
        out: (l) => lines.push(l),
        err: (l) => lines.push(`ERR ${l}`),
      });
    try {
      expect(await account([undefined])).toBe(1);
      expect(readDesktopSettings(folder).noAccount).toBe(true);
      expect(
        await account(["short", "short", ACCOUNT_PASSWORD, ACCOUNT_PASSWORD]),
        lines.join("\n"),
      ).toBe(0);
      expect(readDesktopSettings(folder).noAccount).toBe(false);
      expect(await signsIn(NO_ACCOUNT_EMAIL, ACCOUNT_PASSWORD)).toBe(true);
    } finally {
      await db.close();
    }
  }, 120_000);

  it("where Oculus asks people to sign in, the account questions are asked and it asks each time", async () => {
    const n = names("asks");
    const asked = answers([ADMIN_PASSWORD, "Yes", ACCOUNT_PASSWORD, ACCOUNT_PASSWORD]);
    const code = await runDesktopDatabase({
      env: env({ OCULUS_SETUP_SIGN_IN: "" }),
      ask: asked.ask,
      out: () => undefined,
      err: () => undefined,
      names: n,
    });
    expect(code).toBe(0);
    expect(asked.asked).toHaveLength(4);
    expect(readDesktopSettings(folder)).toMatchObject({ noAccount: false, askForPassword: true });
  }, 120_000);

  it("adds the public reader to a database an earlier version made (T-071)", async () => {
    const n = names("older");
    const made = await runDesktopDatabase({
      env: env(),
      ask: answers([ADMIN_PASSWORD, ACCOUNT_PASSWORD, ACCOUNT_PASSWORD]).ask,
      out: () => undefined,
      err: () => undefined,
      names: n,
    });
    expect(made).toBe(0);
    // As an earlier version left it: no reader role, no publicDatabaseUrl.
    const file = join(folder, "desktop.json");
    const settings = JSON.parse(readFileSync(file, "utf8")) as Record<string, unknown>;
    delete settings.publicDatabaseUrl;
    writeFileSync(file, JSON.stringify(settings));
    const pgpassFile = join(folder, "pgpass");
    const kept = readFileSync(pgpassFile, "utf8")
      .split("\n")
      .filter((l) => !l.includes(":t057_older_public:"))
      .join("\n");
    writeFileSync(pgpassFile, kept, { mode: 0o600 });
    process.env.PGPASSFILE = join(folder, "pgpass");
    const owner = openDatabase(String(settings.ownerDatabaseUrl), { max: 1 });
    try {
      await owner.execute(sql`REVOKE USAGE ON SCHEMA public FROM t057_older_public`);
    } finally {
      await owner.close();
    }
    const adminUrl = new URL(server.url);
    adminUrl.password = encodeURIComponent(ADMIN_PASSWORD);
    const admin = openDatabase(adminUrl.href, { max: 1 });
    try {
      await admin.execute(sql`DROP ROLE t057_older_public`);
    } finally {
      await admin.close();
    }

    const lines: string[] = [];
    const again = answers([ADMIN_PASSWORD]);
    const code = await runDesktopDatabase({
      env: env(),
      ask: again.ask,
      out: (l) => lines.push(l),
      err: (l) => lines.push(`ERR ${l}`),
      names: n,
    });
    expect(lines.join("\n")).not.toContain("ERR");
    expect(code).toBe(0);
    expect(again.asked).toHaveLength(1);
    const after = JSON.parse(readFileSync(file, "utf8")) as Record<string, string>;
    expect(after.publicDatabaseUrl).toContain(`${n.reader}@`);
    const reader = openDatabase(after.publicDatabaseUrl ?? "", { max: 1 });
    try {
      expect(await checkPublicReaderConnection(reader)).toEqual([]);
    } finally {
      await reader.close();
    }
    // Once there, a further run has nothing to do.
    const none = answers([]);
    expect(
      await runDesktopDatabase({
        env: env(),
        ask: none.ask,
        out: () => undefined,
        err: () => undefined,
        names: n,
      }),
    ).toBe(0);
    expect(none.asked).toEqual([]);
  });

  it("refuses to add the reader when the admin address and the owner's are different servers (S-116)", async () => {
    const n = names("twoservers");
    expect(
      await runDesktopDatabase({
        env: env(),
        ask: answers([ADMIN_PASSWORD, ACCOUNT_PASSWORD, ACCOUNT_PASSWORD]).ask,
        out: () => undefined,
        err: () => undefined,
        names: n,
      }),
    ).toBe(0);
    const file = join(folder, "desktop.json");
    const settings = JSON.parse(readFileSync(file, "utf8")) as Record<string, string>;
    // As an earlier version left it: no publicDatabaseUrl.
    const older: Record<string, string> = { ...settings };
    delete older.publicDatabaseUrl;
    writeFileSync(file, JSON.stringify(older));
    process.env.PGPASSFILE = join(folder, "pgpass");

    const adminUrl = new URL(server.url);
    adminUrl.password = encodeURIComponent(ADMIN_PASSWORD);
    const admin = openDatabase(adminUrl.href, { max: 1 });
    try {
      expect(await sameServer(admin, String(settings.ownerDatabaseUrl))).toBe(true);
      expect(await sameServer(admin, "postgresql://nobody@127.0.0.1:1/nothing")).toBe(false);
    } finally {
      await admin.close();
    }

    // A second, separate server as the admin address.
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
    const other = helper.startTestDatabase({
      bin: helper.findPostgresBin() ?? "",
      log: () => undefined,
      password: ADMIN_PASSWORD,
    });
    try {
      const lines: string[] = [];
      const again = answers([ADMIN_PASSWORD]);
      const code = await runDesktopDatabase({
        env: env({ OCULUS_DESKTOP_ADMIN_URL: other.url }),
        ask: again.ask,
        out: () => undefined,
        err: (l) => lines.push(l),
        names: n,
      });
      expect(code).toBe(READER_ONLY_FAILED);
      expect(lines.join("\n")).toContain("different PostgreSQL servers");
      const kept = JSON.parse(readFileSync(file, "utf8")) as Record<string, unknown>;
      expect(kept.publicDatabaseUrl).toBeUndefined();
    } finally {
      other.stop();
    }
  }, 120_000);

  it("takes back the reader it made and granted when saving it fails, exits 5 and calls finished once (T-071)", async () => {
    const n = names("rollback");
    expect(
      await runDesktopDatabase({
        env: env(),
        ask: answers([ADMIN_PASSWORD, ACCOUNT_PASSWORD, ACCOUNT_PASSWORD]).ask,
        out: () => undefined,
        err: () => undefined,
        names: n,
      }),
    ).toBe(0);
    // As an earlier version left it. The pgpass file the helper writes to is
    // a folder this time, so saving the reader's line fails after the role
    // is made and granted (pg itself still reads the real file).
    const file = join(folder, "desktop.json");
    const settings = JSON.parse(readFileSync(file, "utf8")) as Record<string, unknown>;
    delete settings.publicDatabaseUrl;
    writeFileSync(file, JSON.stringify(settings));
    const realOwner = String(settings.ownerDatabaseUrl);
    const unwritable = join(folder, "pgpass-folder");
    mkdirSync(unwritable);
    const pgpassFile = join(folder, "pgpass");
    process.env.PGPASSFILE = pgpassFile;
    const owner = openDatabase(realOwner, { max: 1 });
    try {
      await owner.execute(sql`REVOKE USAGE ON SCHEMA public FROM t057_rollback_public`);
    } finally {
      await owner.close();
    }
    const adminUrl = new URL(server.url);
    adminUrl.password = encodeURIComponent(ADMIN_PASSWORD);
    const admin = openDatabase(adminUrl.href, { max: 1 });
    try {
      await admin.execute(sql`DROP ROLE t057_rollback_public`);
      const pgpassBefore = readFileSync(pgpassFile, "utf8");
      const lines: string[] = [];
      let finishedCalls = 0;
      const code = await runDesktopDatabase({
        env: env({ PGPASSFILE: unwritable }),
        ask: answers([ADMIN_PASSWORD]).ask,
        out: (l) => lines.push(l),
        err: (l) => lines.push(`ERR ${l}`),
        names: n,
        finished: () => {
          finishedCalls++;
        },
      });
      expect(code).toBe(READER_ONLY_FAILED);
      expect(finishedCalls).toBe(1);
      expect(lines.join("\n")).toContain("What was made has been removed");
      const left = await admin.rows(
        sql`SELECT 1 FROM pg_roles WHERE rolname = 't057_rollback_public'`,
      );
      expect(left).toEqual([]);
      expect(readFileSync(pgpassFile, "utf8")).toBe(pgpassBefore);
      const after = JSON.parse(readFileSync(file, "utf8")) as Record<string, unknown>;
      expect(after.publicDatabaseUrl).toBeUndefined();
    } finally {
      await admin.close();
    }
    // Oculus still starts as before, without public sites, and says how to add them.
    const adminDir = join(folder, "admin-build");
    mkdirSync(adminDir, { recursive: true });
    writeFileSync(join(adminDir, "index.html"), "<!doctype html><title>Invented admin</title>");
    const out: string[] = [];
    let stop: () => void = () => undefined;
    const stopped = new Promise<void>((resolve) => {
      stop = resolve;
    });
    const run = runDesktop({
      env: { OCULUS_DESKTOP_HOME: folder, PGPASSFILE: pgpassFile },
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
    expect(out.some((l) => l.startsWith("The public sites aren't set up"))).toBe(true);
    expect(out.some((l) => l.startsWith("Public site "))).toBe(false);
    stop();
    expect(await run).toBe(0);
  });

  it("leaves a role of the reader's name alone when it already exists, and exits 5 (T-071)", async () => {
    const n = names("clash");
    expect(
      await runDesktopDatabase({
        env: env(),
        ask: answers([ADMIN_PASSWORD, ACCOUNT_PASSWORD, ACCOUNT_PASSWORD]).ask,
        out: () => undefined,
        err: () => undefined,
        names: n,
      }),
    ).toBe(0);
    const file = join(folder, "desktop.json");
    const settings = JSON.parse(readFileSync(file, "utf8")) as Record<string, unknown>;
    delete settings.publicDatabaseUrl;
    writeFileSync(file, JSON.stringify(settings));
    process.env.PGPASSFILE = join(folder, "pgpass");
    // The reader role from the first run is still there: someone else's now.
    const code = await runDesktopDatabase({
      env: env(),
      ask: answers([ADMIN_PASSWORD]).ask,
      out: () => undefined,
      err: () => undefined,
      names: n,
    });
    expect(code).toBe(READER_ONLY_FAILED);
    const adminUrl = new URL(server.url);
    adminUrl.password = encodeURIComponent(ADMIN_PASSWORD);
    const admin = openDatabase(adminUrl.href, { max: 1 });
    try {
      const kept = await admin.rows(
        sql`SELECT 1 FROM pg_roles WHERE rolname = 't057_clash_public'`,
      );
      expect(kept).toHaveLength(1);

      // T-071's Stage 2 review: an add stopped before desktop.json was
      // written left the role, and every later run refused it for good.
      // One with rights outside Oculus's database is someone's own: refused
      // without a question.
      await admin.execute(sql`GRANT CONNECT ON DATABASE postgres TO t057_clash_public`);
      const own = answers([ADMIN_PASSWORD, "yes"]);
      const refused: string[] = [];
      expect(
        await runDesktopDatabase({
          env: env(),
          ask: own.ask,
          out: () => undefined,
          err: (l) => refused.push(l),
          names: n,
        }),
      ).toBe(READER_ONLY_FAILED);
      expect(own.asked).toHaveLength(1);
      expect(refused.join("\n")).toContain("owns or has rights on things outside");
      await admin.execute(sql`REVOKE CONNECT ON DATABASE postgres FROM t057_clash_public`);
      // A plain leftover is removed on a typed yes and made again.
      const again = answers([ADMIN_PASSWORD, "yes"]);
      expect(
        await runDesktopDatabase({
          env: env(),
          ask: again.ask,
          out: () => undefined,
          err: () => undefined,
          names: n,
        }),
      ).toBe(0);
      expect(again.asked.some((q) => q.startsWith("Remove it and make it again?"))).toBe(true);
      const after = JSON.parse(readFileSync(file, "utf8")) as Record<string, unknown>;
      expect(String(after.publicDatabaseUrl)).toContain("t057_clash_public");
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
  async function present(n: { database: string; owner: string; writer: string; reader?: string }) {
    const url = new URL(server.url);
    url.password = encodeURIComponent(ADMIN_PASSWORD);
    const admin = openDatabase(url.href, { max: 1 });
    try {
      return (
        await admin.rows<{ what: string }>(sql`
          SELECT 'database' AS what FROM pg_database WHERE datname = ${n.database}
          UNION ALL SELECT rolname FROM pg_roles
          WHERE rolname IN (${n.owner}, ${n.writer}, ${n.reader ?? ""})
          ORDER BY 1`)
      ).map((r) => r.what);
    } finally {
      await admin.close();
    }
  }
  function runWith(
    given: { database: string; owner: string; writer: string; reader?: string },
    list: string[],
  ) {
    // Never the real reader's name on the test server (T-071's Stage 2 review).
    const n = { ...given, reader: given.reader ?? `${given.database}_public` };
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

  // T-071's Stage 2 review: main's leftover handling (S-034d) knew two
  // roles, and T-071 made a third. A run stopped after making the roles
  // then removed two, failed on the third and undid everything.
  it("takes the public reader for a leftover too, and starts again in the same run", async () => {
    const n = {
      database: "t071_left",
      owner: "t071_left_owner",
      writer: "t071_left_app",
      reader: "t071_left_public",
    };
    await asAdmin([
      sql`CREATE ROLE t071_left_owner LOGIN`,
      sql`CREATE ROLE t071_left_app LOGIN`,
      sql`CREATE ROLE t071_left_public LOGIN`,
    ]);
    const run = runWith(n, [ADMIN_PASSWORD, "yes", ACCOUNT_PASSWORD, ACCOUNT_PASSWORD]);
    expect(await run.done).toBe(0);
    const said = run.lines.join("\n");
    expect(said).toContain("role t071_left_public");
    expect(said).toContain("Removed. Starting again");
    expect(said).not.toContain("ERR");
    const settings = JSON.parse(readFileSync(join(folder, "desktop.json"), "utf8")) as Record<
      string,
      unknown
    >;
    expect(String(settings.publicDatabaseUrl)).toContain("t071_left_public");
  });

  it("refuses a reader that has more than Oculus gives it, and drops nothing", async () => {
    const n = {
      database: "t071_more",
      owner: "t071_more_owner",
      writer: "t071_more_app",
      reader: "t071_more_public",
    };
    await asAdmin([
      sql`CREATE ROLE t071_more_owner LOGIN`,
      sql`CREATE ROLE t071_more_app LOGIN`,
      sql`CREATE ROLE t071_more_public LOGIN`,
      sql`GRANT CONNECT ON DATABASE postgres TO t071_more_public`,
    ]);
    const run = runWith(n, [ADMIN_PASSWORD, "yes"]);
    expect(await run.done).toBe(1);
    expect(run.lines.join("\n")).toContain(
      `"t071_more_public" owns or has rights on things outside`,
    );
    expect(run.asked).toHaveLength(1);
    expect(await present(n)).toEqual(["t071_more_app", "t071_more_owner", "t071_more_public"]);
    await asAdmin([sql`REVOKE CONNECT ON DATABASE postgres FROM t071_more_public`]);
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
