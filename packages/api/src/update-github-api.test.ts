// Updates from GitHub over HTTP (T-106, D-207), against a fresh migrated
// database, a throwaway updates folder (release scripts stubbed) and a fake
// GitHub behind the transport: only system managers read the notice or
// reach any route (a site manager, a cataloger, a half-signed-in session
// and nobody are refused, with no release data in the reply); the notice
// shows the signed manifest's notes as given, never GitHub's own text;
// dismissing hides that version for that person only; the check runs on
// demand at most once a minute; the download makes the waiting update
// through D-092's check; and with no checker, the notice is empty and the
// changes answer 503. Every person and address is invented.
import { rm } from "node:fs/promises";
import { join } from "node:path";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { csrfTokenFor } from "@oculus/core";
import type { FastifyInstance } from "fastify";
import { OCULUS_COOKIES } from "./cookies.js";
import { buildServer } from "./server.js";
import { CSRF_HEADER, serviceErrorLogger, staffApiRoutes, type ApiLogRecord } from "./staff-api.js";
import {
  fullSession,
  makeWorld,
  pendingSession,
  staleReauth,
  type World,
} from "./staff-api.fixtures.js";
import { SAME_ORIGIN, TEST_ENV } from "./test-server.fixtures.js";
import { GitHubReleases, UpdateChecker } from "./update-github.js";
import { AutomaticUpdates } from "./update-automatic.js";
import { FakeGitHub, OWNER, REPO, signedRelease } from "./update-github.fixtures.js";
import { UpdateManager, type RunScript } from "./update-manager.js";
import { tempDir, testKey, testPackage, writeTemp, type TestKey } from "./update.fixtures.js";

let w: World;
let app: FastifyInstance;
let off: FastifyInstance;
let home: string;
let scratch: string;
let key: TestKey;
let manager: UpdateManager;
let github: FakeGitHub;
const logged: ApiLogRecord[] = [];
const tokens: Record<string, string> = {};
const runScript: RunScript = () => Promise.resolve({ code: 0, output: "" });
const HOSTILE_NOTES = "Fixes. <img src=x onerror=alert(1)><script>alert(2)</script>";

beforeAll(async () => {
  w = await makeWorld({ onError: serviceErrorLogger((r) => logged.push(r)) });
  home = await tempDir("update-github-api");
  scratch = await tempDir("update-github-api-scratch");
  key = testKey();
  const first = new UpdateManager({
    home,
    keys: key.trusted,
    runScript,
    runningRoot: join(home, "current"),
  });
  await first.verifyInto(await writeTemp(scratch, "first.zip", testPackage(key, "0.1.0")));
  await first.install("0.1.0", "release-cli", undefined, {
    requireRunningFromCurrent: false,
    fallbackUrl: "postgresql://owner@db.example.org/invented",
    fallbackWriterRole: "oculus_writer",
  });
  manager = new UpdateManager({
    home,
    keys: key.trusted,
    runScript,
    runningRoot: join(home, "current"),
  });
  github = new FakeGitHub();
  github.releases = [
    signedRelease(key, "0.2.0", {
      notes: HOSTILE_NOTES,
      body: "<script>document.location='https://evil.example.org'</script> GitHub text",
    }),
  ];
  const now = 5_000_000;
  const checker = new UpdateChecker({
    releases: new GitHubReleases({ owner: OWNER, repo: REPO, get: github.get }),
    keys: key.trusted,
    home,
    runningRoot: join(home, "current"),
    maxPackageBytes: manager.maxPackageBytes,
    clock: () => now,
  });
  const routes = (updates: NonNullable<Parameters<typeof staffApiRoutes>[0]["updates"]>) =>
    staffApiRoutes({ db: w.db, service: w.service, log: (r) => logged.push(r), updates });
  const automatic = new AutomaticUpdates({ manager, checker, clock: () => now, hourOf: () => 12 });
  app = await buildServer({ env: TEST_ENV, routes: routes({ manager, checker, automatic }) });
  off = await buildServer({ env: TEST_ENV, routes: routes({ manager }) });
  const make = async (name: string, user: (typeof w)["root"]) => {
    tokens[name] = (await fullSession(w.db, user, w.a)).token;
  };
  await make("root", w.root);
  await make("root2", w.root);
  await make("manager", w.manager);
  await make("cataloger", w.cataloger);
  const stale = await fullSession(w.db, w.root, w.a);
  tokens.stale = stale.token;
  await staleReauth(w.db, stale.sessionId, 11 * 60);
  tokens.pending = (await pendingSession(w.db, w.root, w.a)).token;
}, 180_000);

afterAll(async () => {
  await app.close();
  await off.close();
  await w.db.close();
  await w.testDb.drop();
  await rm(home, { recursive: true, force: true });
  await rm(scratch, { recursive: true, force: true });
});

async function call(
  method: string,
  url: string,
  c: { as?: string; body?: unknown; server?: FastifyInstance } = {},
) {
  const token = c.as === undefined ? undefined : tokens[c.as];
  const headers: Record<string, string> = { origin: SAME_ORIGIN.origin };
  if (token !== undefined) {
    headers.cookie = `${OCULUS_COOKIES.session}=${token}`;
    if (method !== "GET") headers[CSRF_HEADER] = csrfTokenFor(token) ?? "";
  }
  let payload: string | undefined;
  if (c.body !== undefined) {
    payload = JSON.stringify(c.body);
    headers["content-type"] = "application/json";
  }
  const res = await (c.server ?? app).inject({
    method: method as "GET",
    url,
    headers,
    ...(payload === undefined ? {} : { payload }),
  });
  let json: Record<string, unknown> = {};
  try {
    json = JSON.parse(res.body) as Record<string, unknown>;
  } catch {
    // Not JSON.
  }
  return { status: res.statusCode, json, body: res.body };
}

describe("updates from GitHub over HTTP", () => {
  it("before any check there is no notice, and the status says so", async () => {
    expect((await call("GET", "/api/system/update/notice", { as: "root" })).json).toEqual({
      notice: null,
    });
    const status = await call("GET", "/api/system/update", { as: "root" });
    expect(status.json.github).toMatchObject({
      source: `${OWNER}/${REPO}`,
      lastCheckedAt: null,
      available: null,
    });
  });

  it("only system managers may check, read the notice or download", async () => {
    for (const as of ["manager", "cataloger"]) {
      for (const [method, url, body] of [
        ["GET", "/api/system/update/notice", undefined],
        ["POST", "/api/system/update/check", undefined],
        ["POST", "/api/system/update/download", { version: "0.2.0" }],
        ["POST", "/api/system/update/notice/dismiss", { version: "0.2.0" }],
      ] as const) {
        const r = await call(method, url, { as, ...(body === undefined ? {} : { body }) });
        expect(r.status).toBe(403);
        expect(r.body).not.toContain("0.2.0");
      }
    }
    expect((await call("GET", "/api/system/update/notice", { as: "pending" })).status).toBe(401);
    expect((await call("GET", "/api/system/update/notice")).status).toBe(401);
    expect(github.seen).toHaveLength(0);
  });

  it("a system manager checks on demand and sees the notice, with the signed notes as given", async () => {
    const checked = await call("POST", "/api/system/update/check", { as: "root" });
    expect(checked.status).toBe(200);
    expect(checked.json.github).toMatchObject({ available: { version: "0.2.0" }, lastError: null });
    const notice = await call("GET", "/api/system/update/notice", { as: "root" });
    expect(notice.json).toEqual({
      notice: {
        version: "0.2.0",
        builtAt: "2026-11-24T12:00:00.000Z",
        publishedAt: "2026-11-30T12:00:00.000Z",
        notes: HOSTILE_NOTES,
        changesDatabase: false,
        downloaded: false,
        automatic: null,
      },
    });
    // JSON only: the notes are data for the screen to show as text.
    expect(notice.body).not.toContain("GitHub text");
    // The notice doesn't need a fresh code.
    expect((await call("GET", "/api/system/update/notice", { as: "stale" })).status).toBe(200);
    // On demand at most once a minute.
    const again = await call("POST", "/api/system/update/check", { as: "root" });
    expect(again.status).toBe(429);
    expect(again.json.error).toBe("too_soon");
  });

  it("dismissing hides that version for that person only", async () => {
    expect(
      (
        await call("POST", "/api/system/update/notice/dismiss", {
          as: "root",
          body: { version: "0.2.0" },
        })
      ).status,
    ).toBe(200);
    expect((await call("GET", "/api/system/update/notice", { as: "root" })).json.notice).toBeNull();
    // Another session of the same person: still hidden (it's per person).
    expect(
      (await call("GET", "/api/system/update/notice", { as: "root2" })).json.notice,
    ).toBeNull();
    const bad = await call("POST", "/api/system/update/notice/dismiss", {
      as: "root",
      body: { version: "0.2.0", extra: 1 },
    });
    expect(bad.status).toBe(422);
  });

  it("downloads the release into the waiting update", async () => {
    const wrong = await call("POST", "/api/system/update/download", {
      as: "root",
      body: { version: "9.9.9" },
    });
    expect(wrong.status).toBe(409);
    expect(wrong.json.error).toBe("not_available");
    const started = await call("POST", "/api/system/update/download", {
      as: "root",
      body: { version: "0.2.0" },
    });
    expect(started.status).toBe(202);
    await manager.idle();
    const status = await call("GET", "/api/system/update", { as: "root" });
    expect(status.json.job).toMatchObject({ kind: "download", state: "done" });
    expect(status.json.pending).toMatchObject({ version: "0.2.0", notes: HOSTILE_NOTES });
  });

  it("automatic updates are turned on only by a system manager with a fresh code", async () => {
    const body = { enabled: true, windowStart: 1, windowEnd: 4 };
    for (const as of ["manager", "cataloger"]) {
      expect((await call("PUT", "/api/system/update/automatic", { as, body })).status).toBe(403);
    }
    const stale = await call("PUT", "/api/system/update/automatic", { as: "stale", body });
    expect(stale.status).toBe(403);
    expect(stale.json.error).toBe("reauthentication_required");
    expect((await call("GET", "/api/system/update", { as: "root" })).json.automatic).toMatchObject({
      enabled: false,
    });
    const extra = await call("PUT", "/api/system/update/automatic", {
      as: "root",
      body: { ...body, now: true },
    });
    expect(extra.status).toBe(422);
    const bad = await call("PUT", "/api/system/update/automatic", {
      as: "root",
      body: { ...body, windowEnd: 1 },
    });
    expect(bad.status).toBe(422);
    expect(bad.json.error).toBe("invalid_window");
    const done = await call("PUT", "/api/system/update/automatic", { as: "root", body });
    expect(done.status).toBe(200);
    expect(done.json.automatic).toMatchObject({ enabled: true, windowStart: 1, windowEnd: 4 });
    expect(
      (await call("PUT", "/api/system/update/automatic", { as: "root", body, server: off })).status,
    ).toBe(503);
  });

  it("with no checker the notice is empty and the changes answer 503", async () => {
    expect(
      (await call("GET", "/api/system/update/notice", { as: "root", server: off })).json,
    ).toEqual({ notice: null });
    expect(
      (await call("POST", "/api/system/update/check", { as: "root", server: off })).status,
    ).toBe(503);
    expect(
      (await call("GET", "/api/system/update", { as: "root", server: off })).json.github,
    ).toBeNull();
  });
});
