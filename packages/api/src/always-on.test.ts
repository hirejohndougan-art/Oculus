// The always-running app (S-186b, D-254): one server kept running behind the
// PHP front, answering only with the shared token, only for the front's own
// version and files folder, with the writer check before every request.
// Over a fresh database and throwaway login roles. Every value is invented.
import {
  chmodSync,
  mkdirSync,
  mkdtempSync,
  readdirSync,
  rmSync,
  symlinkSync,
  unlinkSync,
  writeFileSync,
} from "node:fs";
import { createServer, type Server } from "node:http";
import { tmpdir } from "node:os";
import { join } from "node:path";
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
import { FAKE_TEST_SECRET_KEY } from "../../db/src/second-factor.fixtures.js";
import {
  ALWAYS_ON_ANSWER_PATH,
  ALWAYS_ON_HEALTH_PATH,
  ALWAYS_ON_TOKEN_HEADER,
  DEFAULT_ALWAYS_ON_PORT,
  alwaysOnEnv,
  alwaysOnPort,
  alwaysOnToken,
  codeVersionOf,
  createAlwaysOn,
  filesIdOf,
  tokenMatches,
  watchForNewVersion,
  type AlwaysOn,
} from "./always-on.js";
import { runCgiCron } from "./cgi-cron.js";

const TOKEN = "test-token-not-a-secret-0123456789abcdef";
const VERSION = "0123456789abcdef0123456789abcdef01234567";

describe("the always-running app's settings", () => {
  it("takes a token of 32 or more letters and digits only", () => {
    expect(alwaysOnToken({})).toEqual({ problem: "OCULUS_ALWAYS_ON_TOKEN is not set" });
    expect(alwaysOnToken({ OCULUS_ALWAYS_ON_TOKEN: "short" })).toHaveProperty("problem");
    expect(alwaysOnToken({ OCULUS_ALWAYS_ON_TOKEN: `${TOKEN} x` })).toHaveProperty("problem");
    expect(alwaysOnToken({ OCULUS_ALWAYS_ON_TOKEN: ` ${TOKEN} ` })).toEqual({ token: TOKEN });
    expect(tokenMatches(TOKEN, TOKEN)).toBe(true);
    expect(tokenMatches(TOKEN, `${TOKEN}x`)).toBe(false);
    expect(tokenMatches(TOKEN, undefined)).toBe(false);
    expect(tokenMatches(TOKEN, [TOKEN])).toBe(false);
  });

  it("listens on the host's PORT, else OCULUS_ALWAYS_ON_PORT, else 3000", () => {
    expect(alwaysOnPort({ PORT: "8123", OCULUS_ALWAYS_ON_PORT: "9000" })).toBe(8123);
    expect(alwaysOnPort({ PORT: "x", OCULUS_ALWAYS_ON_PORT: "9000" })).toBe(9000);
    expect(alwaysOnPort({ OCULUS_ALWAYS_ON_PORT: "70000" })).toBe(DEFAULT_ALWAYS_ON_PORT);
    expect(alwaysOnPort({})).toBe(3000);
  });

  it("reads the settings file, with the environment over it", () => {
    const dir = mkdtempSync(join(tmpdir(), "oculus-always-env-"));
    try {
      writeFileSync(join(dir, "oculus.env"), "A='from file'\nB=file\n");
      expect(alwaysOnEnv({ HOME: dir, B: "env" })).toMatchObject({ A: "from file", B: "env" });
      writeFileSync(join(dir, "other.env"), "A=other\n");
      expect(alwaysOnEnv({ HOME: dir, OCULUS_ENV_FILE: join(dir, "other.env") })).toMatchObject({
        A: "other",
      });
      expect(alwaysOnEnv({ HOME: join(dir, "none") })).toEqual({ HOME: join(dir, "none") });
    } finally {
      rmSync(dir, { recursive: true, force: true });
    }
  });

  it("knows its version from .git/HEAD, a branch's ref or OCULUS_VERSION", () => {
    const dir = mkdtempSync(join(tmpdir(), "oculus-always-git-"));
    try {
      expect(codeVersionOf(dir)).toBeNull();
      expect(codeVersionOf(dir, { OCULUS_VERSION: VERSION.toUpperCase() })).toBe(VERSION);
      expect(codeVersionOf(dir, { OCULUS_VERSION: "1.2.3" })).toBeNull();
      mkdirSync(join(dir, ".git", "refs", "heads"), { recursive: true });
      writeFileSync(join(dir, ".git", "HEAD"), `${VERSION}\n`);
      expect(codeVersionOf(dir)).toBe(VERSION);
      writeFileSync(join(dir, ".git", "HEAD"), "ref: refs/heads/main\n");
      writeFileSync(join(dir, ".git", "packed-refs"), `# pack-refs\n${VERSION} refs/heads/main\n`);
      expect(codeVersionOf(dir)).toBe(VERSION);
      const other = "f".repeat(40);
      writeFileSync(join(dir, ".git", "refs", "heads", "main"), `${other}\n`);
      expect(codeVersionOf(dir)).toBe(other);
      writeFileSync(join(dir, ".git", "HEAD"), "ref: refs/../../x\n");
      expect(codeVersionOf(dir)).toBeNull();
    } finally {
      rmSync(dir, { recursive: true, force: true });
    }
  });

  it("names the files folder by its marker, none without one", () => {
    const dir = mkdtempSync(join(tmpdir(), "oculus-always-files-"));
    try {
      expect(filesIdOf(dir)).toBeNull();
      expect(filesIdOf(undefined)).toBeNull();
      writeFileSync(join(dir, ".oculus-store-id"), "v2.invented\n");
      expect(filesIdOf(dir)).toMatch(/^[0-9a-f]{16}$/);
    } finally {
      rmSync(dir, { recursive: true, force: true });
    }
  });

  it("restarts when ~/oculus-app points to another copy, at once on SIGHUP", () => {
    const dir = mkdtempSync(join(tmpdir(), "oculus-always-link-"));
    try {
      mkdirSync(join(dir, "a"));
      mkdirSync(join(dir, "b"));
      const link = join(dir, "app");
      symlinkSync(join(dir, "a"), link);
      let restarted = 0;
      const stop = watchForNewVersion({
        appLink: link,
        runningRoot: join(dir, "a"),
        onNewVersion: () => restarted++,
        everyMs: 3_600_000,
      });
      process.emit("SIGHUP");
      expect(restarted).toBe(0);
      unlinkSync(link);
      symlinkSync(join(dir, "b"), link);
      process.emit("SIGHUP");
      process.emit("SIGHUP");
      expect(restarted).toBe(1);
      stop();
      // Not started from the link (another folder, a host's own copy): never.
      let never = 0;
      const none = watchForNewVersion({
        appLink: link,
        runningRoot: join(dir, "a"),
        onNewVersion: () => never++,
      });
      unlinkSync(link);
      symlinkSync(join(dir, "a"), link);
      process.emit("SIGHUP");
      expect(never).toBe(0);
      none();
    } finally {
      rmSync(dir, { recursive: true, force: true });
    }
  });
});

let testDb: TestDatabase;
let db: Database;
const suffix = `${String(process.pid)}_${String(Date.now() % 100_000)}`;
const writer = `oculus_test_s186_w_${suffix}`;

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

describe("the always-running app behind the front (S-186b)", () => {
  let filesDir: string;
  let env: Record<string, string>;
  const running: { app: AlwaysOn; server: Server; base: string }[] = [];

  beforeAll(async () => {
    testDb = await freshDatabase();
    await migrate({ connectionString: testDb.url });
    db = openDatabase(testDb.url, { max: 2 });
    const server = openDatabase(testServerUrl(), { max: 1 });
    try {
      await server.transaction((q) => withRole(q, writer, "CREATE ROLE %I LOGIN"));
    } finally {
      await server.close();
    }
    await db.transaction((q) => grantWriterRole(q, writer));
    filesDir = mkdtempSync(join(tmpdir(), "oculus-always-files-"));
    env = {
      NODE_ENV: "development",
      OCULUS_ORIGINS: "http://localhost",
      OCULUS_ADMIN_ORIGIN: "http://localhost",
      OCULUS_SECRET_KEY: FAKE_TEST_SECRET_KEY,
      OCULUS_FILES_DIR: filesDir,
      OCULUS_DATABASE_URL: urlAs(writer),
    };
  }, 120_000);

  afterAll(async () => {
    for (const r of running) {
      r.server.close();
      await r.app.close();
    }
    await db.close();
    await testDb.drop();
    const server = openDatabase(testServerUrl(), { max: 1 });
    try {
      await server.transaction((q) => withRole(q, writer, "DROP ROLE IF EXISTS %I"));
    } finally {
      await server.close();
    }
    rmSync(filesDir, { recursive: true, force: true });
  });

  async function start(
    over: Record<string, string> = {},
    version: string | null = VERSION,
    err: (line: string) => void = () => undefined,
  ) {
    const app = createAlwaysOn({
      env: { ...env, ...over },
      token: TOKEN,
      version,
      err,
      adminFiles: new Map(),
    });
    const server = createServer(app.handle);
    await new Promise<void>((resolve) => server.listen(0, "127.0.0.1", resolve));
    const address = server.address();
    const port = typeof address === "object" && address !== null ? address.port : 0;
    const r = { app, server, base: `http://127.0.0.1:${String(port)}` };
    running.push(r);
    return r;
  }

  const envelope = (url: string, extra: Record<string, unknown> = {}) => ({
    method: "GET",
    url,
    headers: { host: "localhost" },
    remoteAddress: "192.0.2.10",
    https: false,
    frontVersion: VERSION,
    filesId: filesIdOf(filesDir),
    ...extra,
  });

  const ask = async (base: string, body: unknown, token: string | null = TOKEN) => {
    const r = await fetch(`${base}${ALWAYS_ON_ANSWER_PATH}`, {
      method: "POST",
      headers: {
        "content-type": "application/json",
        ...(token === null ? {} : { [ALWAYS_ON_TOKEN_HEADER]: token }),
      },
      body: JSON.stringify(body),
    });
    return { status: r.status, json: (await r.json()) as Record<string, unknown> };
  };

  it("answers nothing without the token", async () => {
    const { base } = await start();
    expect((await fetch(`${base}/`)).status).toBe(404);
    expect((await fetch(`${base}${ALWAYS_ON_HEALTH_PATH}`)).status).toBe(404);
    expect(
      (
        await fetch(`${base}${ALWAYS_ON_HEALTH_PATH}`, {
          headers: { [ALWAYS_ON_TOKEN_HEADER]: `${TOKEN}x` },
        })
      ).status,
    ).toBe(404);
    expect((await ask(base, envelope("/health"), null)).status).toBe(404);
    const health = await fetch(`${base}${ALWAYS_ON_HEALTH_PATH}`, {
      headers: { [ALWAYS_ON_TOKEN_HEADER]: TOKEN },
    });
    expect(health.status).toBe(200);
    expect(await health.json()).toMatchObject({ oculus: "always-on", version: VERSION });
  });

  it("takes nothing until the front's files folder is its own, then answers", async () => {
    const { base } = await start();
    // A new install: no marker yet in the files folder, so the front answers
    // itself (one-request mode makes the marker).
    expect(await ask(base, envelope("/health"))).toEqual({
      status: 409,
      json: { error: "files_mismatch" },
    });
    // One-request mode's first run (here the host's cron) binds the folder.
    expect(
      await runCgiCron(
        { ...env, OCULUS_UPDATE_SOURCE: "off", OCULUS_CRON_SECONDS: "4" },
        () => undefined,
        {
          adminFiles: new Map(),
        },
      ),
    ).toBe(0);
    expect(filesIdOf(filesDir)).not.toBeNull();
    const again = await ask(base, envelope("/health"));
    expect(again.status).toBe(200);
    expect(again.json.status).toBe(200);
    expect(JSON.parse(Buffer.from(String(again.json.body), "base64").toString())).toMatchObject({
      status: "ok",
    });
    // The server is built once and kept: a second request is answered by it.
    const third = await ask(base, envelope("/api/me"));
    expect(third.status).toBe(200);
    expect(third.json.status).toBe(401);
  }, 60_000);

  it("refuses another version, an unknown one, or another files folder", async () => {
    const { base } = await start();
    expect((await ask(base, envelope("/health", { frontVersion: "f".repeat(40) }))).json).toEqual({
      error: "version_mismatch",
    });
    expect((await ask(base, envelope("/health", { frontVersion: null }))).status).toBe(409);
    expect((await ask(base, envelope("/health", { filesId: "0".repeat(16) }))).json).toEqual({
      error: "files_mismatch",
    });
    const unknown = await start({}, null);
    expect((await ask(unknown.base, envelope("/health", { frontVersion: null }))).status).toBe(409);
    expect((await ask(base, { nonsense: true })).status).toBe(400);
  });

  it("runs the writer check before every request (D-067)", async () => {
    const said: string[] = [];
    const { base } = await start({ OCULUS_DATABASE_URL: testDb.url }, VERSION, (l) => said.push(l));
    const refused = await ask(base, envelope("/health"));
    expect(refused.status).toBe(200);
    expect(refused.json.status).toBe(503);
    expect(Buffer.from(String(refused.json.body), "base64").toString()).not.toMatch(/superuser/);
    expect(said.join(" ")).toMatch(/must connect as the plain writer role.*superuser/);
  });

  it("takes a body the front spooled to a file, and leaves any other to the front (S-199)", async () => {
    const bodies = mkdtempSync(join(tmpdir(), "oculus-always-bodies-"));
    chmodSync(bodies, 0o700);
    try {
      const said: string[] = [];
      const { base } = await start({ OCULUS_BODY_DIR: bodies }, VERSION, (l) => said.push(l));
      const good = join(bodies, `body-${"ab".repeat(16)}.tmp`);
      writeFileSync(good, Buffer.alloc(300 * 1024, 0x20), { mode: 0o600 });
      const post = (bodyFile: unknown, extra: Record<string, unknown> = {}) =>
        ask(
          base,
          envelope("/api/me", {
            method: "POST",
            headers: { host: "localhost", "content-type": "application/octet-stream" },
            body: "",
            bodyFile,
            ...extra,
          }),
        );
      // Opened and answered (the route itself then refuses: no session).
      const taken = await post(good);
      expect(taken.status).toBe(200);
      expect(taken.json.status).not.toBe(503);
      // The file is the front's to delete, never the app's.
      expect(readdirSync(bodies)).toEqual([`body-${"ab".repeat(16)}.tmp`]);
      // Anything else is answered 409, so the front answers it itself.
      const outside = join(filesDir, `body-${"cd".repeat(16)}.tmp`);
      writeFileSync(outside, "x", { mode: 0o600 });
      for (const bodyFile of [outside, join(filesDir, ".oculus-store-id"), "relative", 5]) {
        expect(await post(bodyFile), String(bodyFile)).toEqual({
          status: 409,
          json: { error: "body_file_unusable" },
        });
      }
      expect(await post(good, { body: "eA==" })).toEqual({
        status: 409,
        json: { error: "body_file_unusable" },
      });
      for (const line of said) expect(line).not.toContain(filesDir);
      rmSync(outside);
      // An envelope with a large body inline is refused (a front of another version).
      const big = await ask(base, envelope("/api/me", { body: "A".repeat(5 * 1024 * 1024) }));
      expect(big.status).toBe(413);
    } finally {
      rmSync(bodies, { recursive: true, force: true });
    }
  }, 60_000);
});
