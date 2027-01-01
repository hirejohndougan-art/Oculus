// The saved database owner's sign-in for Oculus's own backups (S-3750,
// D-1509), over HTTP and in the background job: entered in the Backups tab
// on any server, checked before it is saved, used only once turned on, and
// gone once forgotten. Every person and password is invented.
import { randomBytes } from "node:crypto";
import { mkdtempSync, readFileSync, readdirSync, rmSync, statSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterAll, beforeAll, beforeEach, describe, expect, it, vi } from "vitest";
import { csrfTokenFor } from "@oculus/core";
import { listBackupRuns, loadSecretKeyring, requestBackup, sql } from "@oculus/db";
import type { OwnerCheck } from "@oculus/db/owner-check";
import type { FastifyInstance } from "fastify";
import { OCULUS_COOKIES } from "./cookies.js";
import { runDueBackup, type MakeBackup } from "./scheduled-backups.js";
import { buildServer } from "./server.js";
import { CSRF_HEADER, staffApiRoutes, type ApiLogRecord } from "./staff-api.js";
import { ageSession, fullSession, makeWorld, type World } from "./staff-api.fixtures.js";
import { SAME_ORIGIN, TEST_ENV } from "./test-server.fixtures.js";
import { forgetOwnerSignIn, saveOwnerSignIn } from "./update-owner-saved.js";

const PASSWORD = "an invented owner's password";
const OWNER = "invented_owner";
const KEY = randomBytes(32).toString("base64url");
const URL_PATH = "/api/system/backups/owner-sign-in";

let w: World;
let home = "";
let app: FastifyInstance | undefined;
let env: Record<string, string> = {};
let answer: OwnerCheck = "ok";
const asked: string[] = [];
const logged: ApiLogRecord[] = [];
const tokens: Record<string, string> = {};

beforeAll(async () => {
  w = await makeWorld();
  tokens.root = (await fullSession(w.db, w.root, w.a)).token;
  tokens.cataloger = (await fullSession(w.db, w.cataloger, w.a)).token;
  const stale = await fullSession(w.db, w.root, w.a);
  await ageSession(w.db, stale.sessionId, 11 * 60);
  tokens.stale = stale.token;
}, 120_000);

afterAll(async () => {
  vi.unstubAllEnvs();
  await app?.close();
  await w.db.close();
  await w.testDb.drop();
  if (home !== "") rmSync(home, { recursive: true, force: true });
});

const checkOwner = (url: string) => {
  asked.push(url);
  return Promise.resolve(answer);
};

/** A server with no connection for backups; `git`: its updates come by git pull. */
async function server(git: boolean) {
  await app?.close();
  env = {
    OCULUS_BACKUP_DIR: join(home, "backups"),
    OCULUS_DATABASE_URL: "postgresql://writer:w@db.example:5433/invented",
    OCULUS_SECRET_KEY: KEY,
    ...(git ? { OCULUS_GIT_UPDATES_STATUS: join(home, "git-status") } : {}),
  };
  app = await buildServer({
    env: TEST_ENV,
    routes: staffApiRoutes({
      db: w.db,
      service: w.service,
      log: (r) => logged.push(r),
      backups: { env, appDir: join(home, "app"), checkOwner },
    }),
  });
}

beforeEach(async () => {
  if (home !== "") rmSync(home, { recursive: true, force: true });
  home = mkdtempSync(join(tmpdir(), "oculus-backup-owner-"));
  vi.stubEnv("HOME", home);
  answer = "ok";
  asked.length = 0;
  logged.length = 0;
  await w.db.execute(sql`DELETE FROM public.backup_runs`);
  await w.db.execute(sql`DELETE FROM public.backup_settings`);
  await server(false);
});

async function call(method: "GET" | "PUT" | "DELETE", body?: unknown, as = "root") {
  const token = tokens[as] ?? "";
  if (app === undefined) throw new Error("no server");
  const res = await app.inject({
    method,
    url: method === "GET" ? "/api/system/backups" : URL_PATH,
    headers: {
      origin: SAME_ORIGIN.origin,
      cookie: `${OCULUS_COOKIES.session}=${token}`,
      ...(method === "GET"
        ? {}
        : { [CSRF_HEADER]: csrfTokenFor(token) ?? "", "content-type": "application/json" }),
    },
    ...(body === undefined ? {} : { payload: JSON.stringify(body) }),
  });
  return { status: res.statusCode, text: res.body, body: res.json<Record<string, never>>() };
}

const config = async () =>
  ((await call("GET")).body as unknown as { config: Record<string, unknown> }).config;
const good = { owner: OWNER, password: PASSWORD };

/** One backup, asked for and made by the job with a stand-in for the copy. */
async function run() {
  await requestBackup(w.db, "database", w.root);
  const used: string[] = [];
  const make: MakeBackup = ({ file, connectionString }) => {
    used.push(connectionString);
    writeFileSync(file, "backup", { mode: 0o600, flag: "wx" });
    return Promise.resolve({ bytes: 6 });
  };
  await runDueBackup({
    db: w.db,
    env,
    log: (r) => logged.push(r),
    appDir: join(home, "app"),
    make,
    checkOwner,
  });
  const [last] = await listBackupRuns(w.db, 1);
  return { used, outcome: last?.outcome, code: last?.errorCode };
}

const files = (dir: string): string[] =>
  readdirSync(dir, { recursive: true, withFileTypes: true })
    .filter((f) => f.isFile())
    .map((f) => join(f.parentPath, f.name));

describe("a server with no connection for backups", () => {
  it("saves the sign-in from the Backups tab, and its backups then run", async () => {
    expect((await run()).code).toBe("backup_not_configured");
    expect(await config()).toMatchObject({
      connection: false,
      owner: { canSave: true, saved: null, on: false, shared: false },
    });
    const put = await call("PUT", good);
    expect(put.status, put.text).toBe(200);
    expect(put.text).not.toContain(PASSWORD);
    expect(asked[0]).toContain(`${OWNER}:`);
    expect(await config()).toMatchObject({
      connection: true,
      owner: { saved: { owner: OWNER }, opens: true, on: true },
    });
    expect((await call("GET")).text).not.toContain(PASSWORD);
    // Kept sealed, for the account alone.
    const kept = files(join(home, ".oculus-owner"));
    expect(kept.length).toBeGreaterThan(0);
    for (const file of kept) {
      expect(readFileSync(file, "utf8")).not.toContain(PASSWORD);
      expect(statSync(file).mode & 0o077).toBe(0);
    }
    const made = await run();
    expect(made.outcome).toBe("ok");
    const used = new URL(made.used[0] ?? "");
    expect([used.username, decodeURIComponent(used.password)]).toEqual([OWNER, PASSWORD]);
    expect([used.host, used.pathname]).toEqual(["db.example:5433", "/invented"]);
    // A full backup lists the job's settings: the sign-in was never put there.
    expect(JSON.stringify(env)).not.toContain(OWNER);
    expect(JSON.stringify(logged)).not.toContain(PASSWORD);
    const kinds = await w.db.rows<{ kind: string }>(
      sql`SELECT DISTINCT kind FROM public.system_events ORDER BY kind`,
    );
    expect(kinds.map((k) => k.kind)).toEqual(
      expect.arrayContaining(["backups_changed", "owner_sign_in_saved"]),
    );
  });

  it("forgets it when told to stop, as nothing else uses it", async () => {
    await call("PUT", good);
    const stopped = await call("DELETE", {}, "stale");
    expect(stopped.status, stopped.text).toBe(200);
    expect(await config()).toMatchObject({ connection: false, owner: { saved: null, on: false } });
    expect((await run()).code).toBe("backup_not_configured");
  });

  it("saves nothing the database refuses, and waits after five tries", async () => {
    answer = "wrong_password";
    for (let i = 0; i < 5; i++) {
      const bad = await call("PUT", good);
      expect([bad.status, bad.body.error]).toEqual([422, "owner_password_wrong"]);
    }
    answer = "ok";
    expect((await call("PUT", good)).status).toBe(429);
    expect(await config()).toMatchObject({ connection: false, owner: { saved: null, on: false } });
  });

  it("refuses a user who isn't the owner, half a sign-in, and one not saved", async () => {
    answer = "not_owner";
    expect((await call("PUT", good)).body.error).toBe("not_database_owner");
    expect((await call("PUT", { owner: OWNER })).body.error).toBe("owner_password_invalid");
    expect((await call("PUT", {})).body.error).toBe("owner_sign_in_not_saved");
    expect(await config()).toMatchObject({ connection: false });
  });

  it("is for system managers who signed in again", async () => {
    expect((await call("PUT", good, "cataloger")).status).toBe(403);
    expect((await call("DELETE", {}, "cataloger")).status).toBe(403);
    expect((await call("PUT", good, "stale")).body.error).toBe("reauthentication_required");
    expect(asked).toEqual([]);
  });

  it("says when the database no longer takes it, and makes nothing", async () => {
    await call("PUT", good);
    answer = "wrong_password";
    expect(await run()).toEqual({ used: [], outcome: "failed", code: "saved_sign_in_refused" });
  });

  it("says when it can't be opened any more", async () => {
    await call("PUT", good);
    env.OCULUS_SECRET_KEY = randomBytes(32).toString("base64url");
    expect(await config()).toMatchObject({ connection: false, owner: { on: true, opens: false } });
    expect(await run()).toMatchObject({ used: [], code: "saved_sign_in_gone" });
  });

  it("leaves a connection the server sets itself alone", async () => {
    env.OCULUS_BACKUP_DATABASE_URL = "postgresql://other:o@db.example:5433/invented";
    expect(await config()).toMatchObject({ connection: true, owner: null });
    expect((await call("PUT", good)).body.error).toBe("backup_connection_set");
    expect((await run()).used).toEqual([env.OCULUS_BACKUP_DATABASE_URL]);
  });
});

describe("a server whose updates use the saved sign-in too", () => {
  it("uses it for backups only once turned on, and never after it is forgotten", async () => {
    await server(true);
    const status = join(home, "git-status");
    const save = () => saveOwnerSignIn(status, loadSecretKeyring(env), { ...good, by: w.root });
    await save();
    // Saved for updates: not a yes for backups.
    expect(await config()).toMatchObject({
      connection: false,
      owner: { saved: { owner: OWNER }, opens: true, on: false, shared: true },
    });
    expect((await run()).code).toBe("backup_not_configured");
    expect((await call("PUT", {})).status).toBe(200);
    expect((await run()).outcome).toBe("ok");
    // Stopped here, it stays for updates.
    await call("DELETE", {});
    expect(await config()).toMatchObject({ connection: false, owner: { opens: true, on: false } });
    // Forgotten in the Updates tab and saved again: backups stay off.
    await call("PUT", {});
    await forgetOwnerSignIn(status);
    await save();
    expect(await config()).toMatchObject({ connection: false, owner: { opens: true, on: false } });
  });
});
