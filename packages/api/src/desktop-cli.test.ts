import { spawn } from "node:child_process";
// The launcher against real throwaway databases (D-049): it refuses what it
// should, serves the admin on 127.0.0.1, opens and closes its window, and
// never prints the database password or the secret key.
import { EventEmitter } from "node:events";
import {
  chmodSync,
  cpSync,
  existsSync,
  mkdirSync,
  readdirSync,
  readFileSync,
  rmSync,
  writeFileSync,
} from "node:fs";
import { createServer, type Server } from "node:net";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, it } from "vitest";
import { request } from "node:http";
import { privateTempFolder } from "./desktop-folder.fixtures.js";
import type { UserId } from "@oculus/core";
import { migrate, openDatabase, sql } from "@oculus/db";
import {
  FAKE_TEST_SECRET_KEY,
  FAKE_TEST_SECRET_KEY_2,
  giveTestFactor,
  testKeyring,
} from "../../db/src/second-factor.fixtures.js";
import {
  freshDatabase,
  setUpFirstInstallAsBefore,
  type TestDatabase,
} from "../../db/src/test-database.fixtures.js";
import type { StartTray } from "./desktop-tray.js";
import { runDesktop, type DesktopOptions, type WindowProcess } from "./desktop-cli.js";
import { databaseLabel, updateBackupTag } from "./desktop.js";

const PASSWORD = "Invented-db-pw-4417";

let setUp: TestDatabase;
let empty: TestDatabase;
let folder: string;
let adminDir: string;

/** A database set up as `npm run setup` leaves it (migrations from `dir` if given). */
async function setUpDatabase(dir?: string): Promise<{ database: TestDatabase; userId: UserId }> {
  const database = await freshDatabase();
  await migrate({ connectionString: database.url, ...(dir === undefined ? {} : { dir }) });
  const db = openDatabase(database.url, { max: 1 });
  try {
    // An older release's files store the hash that release made (U-004).
    const result = await setUpFirstInstallAsBefore(db, {
      email: "root@example.org",
      displayName: "Invented Root",
      password: "Invented river bend lantern 2026",
      organizationName: "Invented Historical Society",
      siteName: "Invented Archive",
    });
    if (!result.ok) throw new Error("setup failed");
    return { database, userId: result.value.userId };
  } finally {
    await db.close();
  }
}

/**
 * One files folder for the whole file (M-002, D-086): the set-up database
 * is bound to the first folder it is used with, so each test's fresh
 * settings folder can't hold its own.
 */
let filesFolder: string;

beforeAll(async () => {
  filesFolder = privateTempFolder("oculus-desktop-cli-files-");
  setUp = (await setUpDatabase()).database;
  empty = await freshDatabase();
}, 120_000);

afterAll(async () => {
  rmSync(filesFolder, { recursive: true, force: true });
  await setUp.drop();
  await empty.drop();
});

beforeEach(() => {
  folder = privateTempFolder("oculus-desktop-cli-");
  adminDir = join(folder, "admin-build");
  mkdirSync(adminDir);
  writeFileSync(join(adminDir, "index.html"), "<!doctype html><title>Invented admin</title>");
});
afterEach(() => {
  rmSync(folder, { recursive: true, force: true });
});

/** A stand-in for the browser window: records how it was opened. */
class FakeWindow extends EventEmitter implements WindowProcess {
  killed = false;
  constructor(
    readonly command: string,
    readonly args: readonly string[],
  ) {
    super();
  }
  kill(): boolean {
    this.killed = true;
    this.emit("exit");
    return true;
  }
  close(): void {
    this.emit("exit");
  }
}

interface Run {
  done: Promise<number>;
  lines: string[];
  windows: FakeWindow[];
  defaults: string[];
  stop: () => void;
}

function start(overrides: Partial<DesktopOptions> & { env?: DesktopOptions["env"] } = {}): Run {
  const lines: string[] = [];
  const windows: FakeWindow[] = [];
  const defaults: string[] = [];
  let stop: () => void = () => undefined;
  const stopped = new Promise<void>((resolve) => {
    stop = resolve;
  });
  const done = runDesktop({
    env: {
      OCULUS_DESKTOP_HOME: folder,
      OCULUS_DATABASE_URL: setUp.url,
      OCULUS_DESKTOP_BROWSER: "/invented/browser",
      // The window of its own; the browser and the icon have tests below (S-3790).
      OCULUS_DESKTOP_OPEN_IN: "window",
      OCULUS_FILES_DIR: filesFolder,
      ...overrides.env,
    },
    out: (line) => lines.push(line),
    err: (line) => lines.push(`ERR ${line}`),
    openWindow: (command, args) => {
      const window = new FakeWindow(command, args);
      windows.push(window);
      return window;
    },
    openDefault: (url) => defaults.push(url),
    stopRequested: () => stopped,
    adminDir,
    handOffMs: 0,
    ...Object.fromEntries(Object.entries(overrides).filter(([k]) => k !== "env")),
  });
  return { done, lines, windows, defaults, stop };
}

async function until<T>(read: () => T | undefined, ms = 30_000): Promise<T> {
  const end = Date.now() + ms;
  for (;;) {
    const value = read();
    if (value !== undefined) return value;
    if (Date.now() > end) throw new Error("timed out");
    await new Promise((resolve) => setTimeout(resolve, 25));
  }
}

const running = (run: Run) =>
  until(() => run.lines.find((l) => l.startsWith("Oculus is running at "))?.slice(21));

describe("npm run desktop", () => {
  it("serves the admin on 127.0.0.1, opens its window, and stops when the window closes", async () => {
    const run = start();
    const url = await running(run);
    expect(url).toMatch(/^http:\/\/127\.0\.0\.1:\d+\/$/);
    const window = await until(() => run.windows[0]);
    expect(window.command).toBe("/invented/browser");
    expect(window.args).toContain(`--app=${url}`);
    expect(window.args).toContain(`--user-data-dir=${join(folder, "window")}`);

    const health = await fetch(new URL("/health", url));
    expect(await health.json()).toEqual({ status: "ok" });
    const page = await fetch(url);
    expect(await page.text()).toContain("Invented admin");
    const lock = JSON.parse(readFileSync(join(folder, "desktop.lock"), "utf8")) as Record<
      string,
      unknown
    >;
    expect(lock.pid).toBe(process.pid);
    expect(lock.url).toBe(url);
    expect(lock.token).toMatch(/^[A-Za-z0-9_-]{43}$/);
    expect(existsSync(join(folder, "secret-key"))).toBe(true);

    window.close();
    expect(await run.done).toBe(0);
    await expect(fetch(new URL("/health", url))).rejects.toThrow();
    expect(existsSync(join(folder, "desktop.lock"))).toBe(false);
  });

  it("refuses another site's writes and a rebinding host's (Origin check, D-088)", async () => {
    const run = start();
    const url = await running(run);
    const port = new URL(url).port;
    const post = (headers: Record<string, string>) =>
      new Promise<{ status: number; body: string }>((resolve, reject) => {
        const req = request(
          { host: "127.0.0.1", port, path: "/api/sign-in", method: "POST", headers },
          (reply) => {
            let body = "";
            reply.on("data", (chunk: Buffer) => (body += chunk.toString()));
            reply.on("end", () => {
              resolve({ status: reply.statusCode ?? 0, body });
            });
          },
        );
        req.on("error", reject);
        req.end("{}");
      });
    const json = { "content-type": "application/json" };
    const other = await post({ ...json, origin: "http://evil.example" });
    expect(other.status).toBe(403);
    expect(other.body).toContain("cross_origin");
    const rebound = await post({
      ...json,
      host: `evil.example:${port}`,
      origin: `http://evil.example:${port}`,
    });
    expect(rebound.status).toBe(403);
    expect(rebound.body).toContain("cross_origin");
    // The page's own origin gets past the check (to the body check).
    const own = await post({ ...json, origin: `http://127.0.0.1:${port}` });
    expect(own.body).not.toContain("cross_origin");
    run.windows[0]?.close();
    expect(await run.done).toBe(0);
  });

  it("closes its window and stops on Ctrl+C", async () => {
    const run = start();
    await running(run);
    run.stop();
    expect(await run.done).toBe(0);
    expect(run.windows[0]?.killed).toBe(true);
  });

  it("opens another window on the running server instead of starting a second", async () => {
    const first = start();
    const url = await running(first);
    const second = start();
    expect(await second.done).toBe(0);
    expect(second.windows[0]?.args).toContain(`--app=${url}`);
    expect(second.lines.some((l) => l.startsWith("Oculus is running at"))).toBe(false);
    first.stop();
    expect(await first.done).toBe(0);
  });

  it("refuses to open the running server's window for a different database", async () => {
    const first = start();
    await running(first);
    const second = start({ env: { OCULUS_DATABASE_URL: empty.url } });
    expect(await second.done).toBe(1);
    expect(second.lines.join("\n")).toContain("another database");
    first.stop();
    expect(await first.done).toBe(0);
  });

  it("answers 4 (a message to read) when another start is still starting", async () => {
    const other = spawn(process.execPath, ["-e", "setTimeout(() => {}, 30000)"], {
      stdio: "ignore",
    });
    try {
      writeFileSync(
        join(folder, "desktop.lock"),
        JSON.stringify({
          pid: other.pid,
          token: "t".repeat(43),
          database: "x",
          started: Date.now(),
        }),
      );
      const run = start();
      expect(await run.done).toBe(4);
      expect(run.lines.join("\n")).toContain("already starting");
    } finally {
      other.kill();
      await new Promise((resolve) => other.once("exit", resolve));
    }
  });

  it("starts normally over a stale lock whose PID lives but whose address is dead", async () => {
    writeFileSync(
      join(folder, "desktop.lock"),
      JSON.stringify({
        pid: 1,
        token: "t".repeat(43),
        database: "oculus on localhost",
        started: Date.now(),
        url: "http://127.0.0.1:1/",
      }),
    );
    const run = start();
    await running(run);
    run.stop();
    expect(await run.done).toBe(0);
    expect(existsSync(join(folder, "desktop.lock"))).toBe(false);
  });

  it("stops the server and leaves nothing running when something fails after it listens", async () => {
    const run = start({
      findBrowser: () => undefined,
      openDefault: () => {
        throw new Error("no default browser");
      },
    });
    const url = await running(run);
    expect(await run.done).toBe(1);
    await expect(fetch(new URL("/health", url))).rejects.toThrow();
    expect(existsSync(join(folder, "desktop.lock"))).toBe(false);
  });

  it("falls back to the default browser when the window can't be started", async () => {
    const run = start({
      openWindow: () => {
        throw new Error("spawn EINVAL");
      },
    });
    const url = await running(run);
    expect(await until(() => run.defaults[0])).toBe(url);
    run.stop();
    expect(await run.done).toBe(0);
  });

  it("refuses to make a new secret key when people have set up two-step sign-in", async () => {
    const { database, userId } = await setUpDatabase();
    try {
      const owner = openDatabase(database.url, { max: 1 });
      try {
        await giveTestFactor(owner, testKeyring(), userId, 1, 10);
      } finally {
        await owner.close();
      }
      const run = start({
        env: { OCULUS_DATABASE_URL: database.url, OCULUS_FILES_DIR: undefined },
      });
      expect(await run.done).toBe(1);
      expect(run.lines.join("\n")).toContain("backup");
      expect(existsSync(join(folder, "secret-key"))).toBe(false);
      expect(run.lines.some((l) => l.startsWith("Oculus is running"))).toBe(false);

      // The wrong key is refused too; the key the set-ups were sealed with starts.
      const wrong = start({
        env: {
          OCULUS_DATABASE_URL: database.url,
          OCULUS_FILES_DIR: undefined,
          OCULUS_SECRET_KEY: FAKE_TEST_SECRET_KEY_2,
        },
      });
      expect(await wrong.done).toBe(1);
      expect(wrong.lines.join("\n")).toContain("isn't the one");
      const right = start({
        env: {
          OCULUS_DATABASE_URL: database.url,
          OCULUS_FILES_DIR: undefined,
          OCULUS_SECRET_KEY: FAKE_TEST_SECRET_KEY,
        },
      });
      await running(right);
      right.stop();
      expect(await right.done).toBe(0);

      // Once that set-up is revoked, nothing usable is sealed: a new key is fine.
      const owner2 = openDatabase(database.url, { max: 1 });
      try {
        // As the owner, past the guard (as giveTestFactor does), within one transaction.
        await owner2.transaction(async (q) => {
          await q.execute(
            sql`ALTER TABLE public.second_factors DISABLE TRIGGER second_factors_check_change`,
          );
          await q.execute(
            sql`UPDATE public.second_factors SET state = 'revoked', revoked_at = now()`,
          );
          await q.execute(
            sql`ALTER TABLE public.second_factors ENABLE ALWAYS TRIGGER second_factors_check_change`,
          );
        });
      } finally {
        await owner2.close();
      }
      const fresh = start({
        env: { OCULUS_DATABASE_URL: database.url, OCULUS_FILES_DIR: undefined },
      });
      await running(fresh);
      fresh.stop();
      expect(await fresh.done).toBe(0);
    } finally {
      await database.drop();
    }
  });

  it("applies migrations the database doesn't have yet", async () => {
    const all = join(dirname(fileURLToPath(import.meta.url)), "..", "..", "db", "migrations");
    const older = join(folder, "older-migrations");
    mkdirSync(older);
    const files = readdirSync(all).sort();
    for (const file of files.slice(0, -1)) cpSync(join(all, file), join(older, file));
    const { database } = await setUpDatabase(older);
    try {
      const run = start({
        env: { OCULUS_DATABASE_URL: database.url, OCULUS_FILES_DIR: undefined },
      });
      await running(run);
      const said = run.lines.join("\n");
      expect(said).toContain("Backing it up first");
      expect(said).toContain("Updated the database (1 change(s)).");
      // The backup came first, in the settings folder, before the change.
      expect(said.indexOf("Backup saved")).toBeLessThan(said.indexOf("Updated the database"));
      const saved = readdirSync(join(folder, "backups"));
      expect(saved).toHaveLength(1);
      expect(saved[0]).toMatch(/^before-update-.*-[0-9a-f]{12}\.oculus-backup$/);
      run.stop();
      expect(await run.done).toBe(0);
      const db = openDatabase(database.url, { max: 1 });
      const rows = await db.rows<{ name: string }>(
        sql`SELECT name FROM public.oculus_migrations ORDER BY name DESC LIMIT 1`,
      );
      await db.close();
      expect(rows[0]?.name).toBe(files.at(-1));
    } finally {
      await database.drop();
    }
  });

  it("keeps only the newest update backups, and never someone's own (S-034c)", async () => {
    const all = join(dirname(fileURLToPath(import.meta.url)), "..", "..", "db", "migrations");
    const older = join(folder, "older-migrations");
    mkdirSync(older);
    const files = readdirSync(all).sort();
    for (const file of files.slice(0, -1)) cpSync(join(all, file), join(older, file));
    const { database } = await setUpDatabase(older);
    const backups = join(folder, "backups");
    mkdirSync(backups, { mode: 0o700 });
    // This database's backups carry its tag (S-088b); another database's,
    // and untagged ones from before S-088b, are never counted or removed.
    const tag = updateBackupTag(databaseLabel(database.url));
    const oldOnes = [
      `before-update-2026-01-01T00-00-00-000Z-${tag}.oculus-backup`,
      `before-update-2026-02-01T00-00-00-000Z-${tag}.oculus-backup`,
      `before-update-2026-03-01T00-00-00-000Z-${tag}.oculus-backup`,
    ];
    const untouched = [
      "my-own.oculus-backup",
      "before-update-2025-01-01T00-00-00-000Z.oculus-backup",
      `before-update-2025-02-01T00-00-00-000Z-${updateBackupTag("another database")}.oculus-backup`,
    ];
    for (const name of [...oldOnes, ...untouched]) {
      writeFileSync(join(backups, name), "invented", { mode: 0o600 });
    }
    writeFileSync(join(folder, "desktop.json"), JSON.stringify({ keepUpdateBackups: 2 }), {
      mode: 0o600,
    });
    try {
      const run = start({
        env: { OCULUS_DATABASE_URL: database.url, OCULUS_FILES_DIR: undefined },
      });
      await running(run);
      expect(run.lines.join("\n")).toContain("Removed 2 older update backup(s)");
      run.stop();
      expect(await run.done).toBe(0);
      const left = readdirSync(backups).sort();
      // The update finished, so its note is gone and only backups are left.
      expect(left).not.toContain("update-not-finished");
      expect(left).toHaveLength(5);
      expect(left).toContain(oldOnes[2]);
      for (const name of untouched) expect(left).toContain(name);
      const made = left.filter((n) => !oldOnes.includes(n) && !untouched.includes(n));
      expect(made).toEqual([expect.stringMatching(new RegExp(`-${tag}\\.oculus-backup$`))]);
    } finally {
      await database.drop();
    }
  });

  it("opens the default browser and waits for Ctrl+C when no app-window browser is found", async () => {
    const run = start({ findBrowser: () => undefined });
    const url = await running(run);
    expect(await until(() => run.defaults[0])).toBe(url);
    expect(run.windows).toHaveLength(0);
    run.stop();
    expect(await run.done).toBe(0);
  });

  describe("in the person's browser, with the icon beside the clock (S-3790)", () => {
    const inBrowser = { OCULUS_DESKTOP_OPEN_IN: "browser" };
    function icons(kinds: ("there" | "not shown")[]) {
      const shown: {
        address: string;
        open: boolean;
        closed: boolean;
        end: (how: "stop" | "lost") => void;
      }[] = [];
      const startTray: StartTray = (input) => {
        if (kinds.shift() === "not shown") return Promise.resolve(undefined);
        let end: (how: "stop" | "lost") => void = () => undefined;
        const ended = new Promise<"stop" | "lost">((resolve) => (end = resolve));
        const icon = { ...input, closed: false, end };
        shown.push(icon);
        return Promise.resolve({ ended, close: () => (icon.closed = true) });
      };
      return { shown, startTray };
    }

    it("opens the browser once, keeps running, and stops from the icon", async () => {
      const { shown, startTray } = icons([]);
      const told: string[] = [];
      const run = start({ env: inBrowser, startTray, running: (a) => told.push(a) });
      const url = await running(run);
      const icon = await until(() => shown[0]);
      expect(told).toEqual([url]);
      expect(icon).toMatchObject({ address: url, open: true });
      // The icon opens the browser itself, so that it comes to the front.
      expect(run.defaults).toEqual([]);
      expect(run.windows).toEqual([]);
      // Gone by itself (Explorer restarted it, say): put back, with no new page.
      icon.end("lost");
      const back = await until(() => shown[1]);
      expect(back.open).toBe(false);
      back.end("stop");
      expect(await run.done).toBe(0);
      expect(back.closed).toBe(true);
      await expect(fetch(url)).rejects.toThrow();
    });

    it("opens the window where the icon can't be shown, so that closing it still stops Oculus", async () => {
      const run = start({ env: inBrowser, startTray: icons(["not shown"]).startTray });
      await running(run);
      const window = await until(() => run.windows[0]);
      window.close();
      expect(await run.done).toBe(0);
    });

    it("without an icon, opens the browser and stops with Ctrl+C", async () => {
      const run = start({ env: inBrowser });
      const url = await running(run);
      expect(await until(() => run.defaults[0])).toBe(url);
      expect(run.windows).toEqual([]);
      run.stop();
      expect(await run.done).toBe(0);
    });
  });

  it("keeps running when the window is handed to a browser already open", async () => {
    const run = start({ handOffMs: 60_000 });
    await running(run);
    run.windows[0]?.close();
    await until(() => run.lines.find((l) => l.includes("Press Ctrl+C")));
    run.stop();
    expect(await run.done).toBe(0);
  });

  it("moves to a free port when the wanted one is taken", async () => {
    const busy: Server = createServer();
    const taken = await new Promise<number>((resolve) => {
      busy.listen(0, "127.0.0.1", () => {
        const address = busy.address();
        resolve(typeof address === "object" && address !== null ? address.port : 0);
      });
    });
    try {
      const run = start({ env: { OCULUS_PORT: String(taken) } });
      const url = await running(run);
      expect(url).not.toContain(`:${String(taken)}/`);
      run.stop();
      expect(await run.done).toBe(0);
    } finally {
      await new Promise((resolve) => busy.close(resolve));
    }
  });

  it("refuses a database that hasn't been set up, pointing to npm run setup", async () => {
    const run = start({ env: { OCULUS_DATABASE_URL: empty.url } });
    expect(await run.done).toBe(1);
    expect(run.lines.join("\n")).toContain("npm run setup");
    expect(run.windows).toHaveLength(0);
  });

  it("refuses a database that isn't Oculus's", async () => {
    const other = await freshDatabase();
    try {
      const db = openDatabase(other.url, { max: 1 });
      await db.execute(sql`CREATE TABLE someone_elses (id int)`);
      await db.close();
      const run = start({ env: { OCULUS_DATABASE_URL: other.url } });
      expect(await run.done).toBe(1);
      expect(run.lines.join("\n")).toContain("isn't an Oculus database");
      const after = openDatabase(other.url, { max: 1 });
      const tables = await after.rows(sql`SELECT to_regclass('public.oculus_migrations') AS t`);
      await after.close();
      expect(tables).toEqual([{ t: null }]);
    } finally {
      await other.drop();
    }
  });

  it("refuses a database left by a restore that didn't finish, saying so (S-094a)", async () => {
    const other = await freshDatabase();
    try {
      await migrate({ connectionString: other.url });
      const db = openDatabase(other.url, { max: 1 });
      await db.execute(sql`CREATE SCHEMA oculus_restore_unfinished`);
      await db.close();
      const run = start({ env: { OCULUS_DATABASE_URL: other.url } });
      expect(await run.done).toBe(1);
      const said = run.lines.join("\n");
      expect(said).toContain("A restore into this database did not finish");
      expect(said).toContain("run db:restore again");
      expect(run.windows).toHaveLength(0);
    } finally {
      await other.drop();
    }
  });

  it("names what in an unfinished install the migrations don't make (S-055)", async () => {
    const other = await freshDatabase();
    try {
      await migrate({ connectionString: other.url });
      const db = openDatabase(other.url, { max: 1 });
      await db.execute(sql`CREATE TABLE public."theirs\u001b[2J" (id int)`);
      await db.close();
      const run = start({ env: { OCULUS_DATABASE_URL: other.url } });
      expect(await run.done).toBe(1);
      const said = run.lines.join("\n");
      expect(said).toContain("Not made by Oculus's migrations: relation theirs?[2J.");
      expect(said).not.toContain("isn't an Oculus database");
      expect(run.windows).toHaveLength(0);
    } finally {
      await other.drop();
    }
  });

  it("says an unfinished install's migrations don't match this release's (S-055)", async () => {
    const other = await freshDatabase();
    try {
      const db = openDatabase(other.url, { max: 1 });
      await db.execute(
        sql`CREATE TABLE public.oculus_migrations (name text PRIMARY KEY, sha256 text NOT NULL)`,
      );
      await db.execute(
        sql`INSERT INTO public.oculus_migrations VALUES ('0001_migrations_table.sql', 'not-the-hash')`,
      );
      await db.close();
      const run = start({ env: { OCULUS_DATABASE_URL: other.url } });
      expect(await run.done).toBe(1);
      const said = run.lines.join("\n");
      expect(said).toContain("migrations don't match this release's");
      expect(said).not.toContain("isn't an Oculus database");
      expect(run.windows).toHaveLength(0);
    } finally {
      await other.drop();
    }
  });

  it("updates nothing when the backup before an update can't be made", async () => {
    const all = join(dirname(fileURLToPath(import.meta.url)), "..", "..", "db", "migrations");
    const older = join(folder, "older-migrations");
    mkdirSync(older);
    const files = readdirSync(all).sort();
    for (const file of files.slice(0, -1)) cpSync(join(all, file), join(older, file));
    const { database } = await setUpDatabase(older);
    try {
      const run = start({
        env: { OCULUS_DATABASE_URL: database.url, PG_BIN: join(folder, "no-tools-here") },
      });
      expect(await run.done).toBe(1);
      expect(run.lines.join("\n")).toContain("Nothing was changed");
      const db = openDatabase(database.url, { max: 1 });
      const rows = await db.rows<{ name: string }>(
        sql`SELECT name FROM public.oculus_migrations ORDER BY name DESC LIMIT 1`,
      );
      await db.close();
      expect(rows[0]?.name).toBe(files.at(-2));
    } finally {
      await database.drop();
    }
  });

  it("refuses an owner address that reaches a different database from the app's", async () => {
    const run = start({ env: { OCULUS_DATABASE_OWNER_URL: empty.url } });
    expect(await run.done).toBe(1);
    expect(run.lines.join("\n")).toContain("different databases");
  });

  it("answers 3 (finish the setup questions) only for desktop.json's own owner address", async () => {
    const run = start({
      env: { OCULUS_DATABASE_URL: empty.url, OCULUS_DATABASE_OWNER_URL: empty.url },
    });
    expect(await run.done).toBe(1);
  });

  it("says how to start when no database is named", async () => {
    const run = start({ env: { OCULUS_DATABASE_URL: undefined } });
    expect(await run.done).toBe(2);
    expect(run.lines.join("\n")).toContain("desktop.json");
  });

  it("never prints the database password or the secret key", async () => {
    const withPassword = new URL(setUp.url);
    withPassword.password = PASSWORD;
    const run = start({ env: { OCULUS_DATABASE_URL: withPassword.href } });
    await running(run);
    run.stop();
    expect(await run.done).toBe(0);
    const key = readFileSync(join(folder, "secret-key"), "utf8").trim();
    const printed = run.lines.join("\n");
    expect(printed).toContain("pgpass");
    expect(printed).not.toContain(PASSWORD);
    expect(printed).not.toContain(key);
  });

  it.runIf(process.platform !== "win32")(
    "refuses a settings folder others can change, before reading desktop.json (S-034c)",
    async () => {
      writeFileSync(join(folder, "desktop.json"), JSON.stringify({ port: 4781 }), { mode: 0o600 });
      chmodSync(folder, 0o777);
      const run = start();
      expect(await run.done).toBe(1);
      expect(run.lines.join("\n")).toContain("can be changed by other people");
      expect(run.windows).toHaveLength(0);
      expect(existsSync(join(folder, "secret-key"))).toBe(false);
    },
  );

  it("refuses an OCULUS_PORT that isn't a port", async () => {
    const run = start({ env: { OCULUS_PORT: "80" } });
    expect(await run.done).toBe(2);
  });
});
