// Scheduled backups over HTTP (T-130a, D-284), against a fresh migrated
// database: only system managers read and change the schedule; a change or
// "Back up now" needs a recent sign-in; a stale version is refused; every
// change is in the change log. Every person is invented.
import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { csrfTokenFor, type OrganizationId, type UserId } from "@oculus/core";
import { sql } from "@oculus/db";
import type { FastifyInstance } from "fastify";
import { OCULUS_COOKIES } from "./cookies.js";
import { buildServer } from "./server.js";
import { CSRF_HEADER, serviceErrorLogger, staffApiRoutes, type ApiLogRecord } from "./staff-api.js";
import { ageSession, fullSession, makeWorld, type World } from "./staff-api.fixtures.js";
import { SAME_ORIGIN, TEST_ENV } from "./test-server.fixtures.js";

let w: World;
let app: FastifyInstance;
let home: string;
const logged: ApiLogRecord[] = [];
const tokens: Record<string, string> = {};

beforeAll(async () => {
  home = mkdtempSync(join(tmpdir(), "oculus-backups-api-"));
  w = await makeWorld({ onError: serviceErrorLogger((r) => logged.push(r)) });
  app = await buildServer({
    env: TEST_ENV,
    routes: staffApiRoutes({
      db: w.db,
      service: w.service,
      log: (r) => logged.push(r),
      backups: {
        env: { OCULUS_BACKUP_DIR: join(home, "backups") },
        appDir: join(home, "app"),
        now: () => new Date("2026-12-07T10:00:00Z"),
      },
    }),
  });
  const make = async (name: string, user: UserId, org: OrganizationId) => {
    tokens[name] = (await fullSession(w.db, user, org)).token;
  };
  await make("root", w.root, w.a);
  await make("manager", w.manager, w.a);
  await make("cataloger", w.cataloger, w.a);
  await make("stranger", w.stranger, w.b);
  const stale = await fullSession(w.db, w.root, w.a);
  await ageSession(w.db, stale.sessionId, 11 * 60);
  tokens.stale = stale.token;
}, 120_000);

afterAll(async () => {
  await app.close();
  await w.db.close();
  await w.testDb.drop();
  rmSync(home, { recursive: true, force: true });
});

interface Call {
  as?: string;
  body?: unknown;
  headers?: Record<string, string>;
}

async function call(method: string, url: string, c: Call = {}) {
  const token = c.as === undefined ? undefined : tokens[c.as];
  const headers: Record<string, string> = { origin: SAME_ORIGIN.origin, ...c.headers };
  if (token !== undefined) headers.cookie = `${OCULUS_COOKIES.session}=${token}`;
  if (method !== "GET" && token !== undefined) headers[CSRF_HEADER] = csrfTokenFor(token) ?? "";
  let payload: string | undefined;
  if (c.body !== undefined) {
    payload = JSON.stringify(c.body);
    headers["content-type"] = "application/json";
  }
  const res = await app.inject({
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
  return { status: res.statusCode, json, res };
}

const schedule = {
  enabled: true,
  frequency: "weekly",
  weekday: 1,
  minuteOfDay: 150,
  timeZone: "America/Chicago",
  keep: 5,
  kind: "database",
};

async function events(kind: string): Promise<number> {
  const rows = await w.db.rows<{ n: number }>(
    sql`SELECT count(*)::int AS n FROM public.system_events WHERE kind = ${kind}`,
  );
  return rows[0]?.n ?? 0;
}

describe("the Backups tab's routes", () => {
  it("are for system managers only", async () => {
    expect((await call("GET", "/api/system/backups")).status).toBe(401);
    for (const who of ["manager", "cataloger", "stranger"]) {
      const read = await call("GET", "/api/system/backups", { as: who });
      expect([who, read.status]).toEqual([who, 403]);
      const put = await call("PUT", "/api/system/backups", { as: who, body: schedule });
      expect([who, put.status]).toEqual([who, 403]);
      const run = await call("POST", "/api/system/backups/run", { as: who, body: {} });
      expect([who, run.status]).toEqual([who, 403]);
    }
    expect(await events("backups_changed")).toBe(0);
  });

  it("shows the default schedule (off), where backups go, and that no connection is set", async () => {
    const read = await call("GET", "/api/system/backups", { as: "root" });
    expect(read.status).toBe(200);
    expect(read.json).toMatchObject({
      settings: { enabled: false, version: 0, keep: 7 },
      next: null,
      runs: [],
      config: { dir: join(home, "backups"), connection: false },
    });
  });

  it("asks a system manager to sign in again before changing anything", async () => {
    const put = await call("PUT", "/api/system/backups", { as: "stale", body: schedule });
    expect([put.status, put.json.error]).toEqual([403, "reauthentication_required"]);
    const run = await call("POST", "/api/system/backups/run", { as: "stale", body: {} });
    expect([run.status, run.json.error]).toEqual([403, "reauthentication_required"]);
  });

  it("saves the schedule, says when the next is due, and refuses a stale version", async () => {
    const saved = await call("PUT", "/api/system/backups", { as: "root", body: schedule });
    expect(saved.status).toBe(200);
    expect(saved.json).toMatchObject({ settings: { ...schedule, version: 1 } });
    const again = await call("PUT", "/api/system/backups", { as: "root", body: schedule });
    expect([again.status, again.json.error]).toEqual([412, "version_conflict"]);
    const read = await call("GET", "/api/system/backups", { as: "root" });
    // Next Monday 02:30 in Chicago after Monday 2026-12-07 04:00.
    expect(read.json.next).toBe("2026-12-14T08:30:00.000Z");
    expect(read.res.headers.etag).toBe('"v1"');
    const changed = await call("PUT", "/api/system/backups", {
      as: "root",
      body: { ...schedule, keep: 2 },
      headers: { "if-match": '"v1"' },
    });
    expect(changed.json).toMatchObject({ settings: { keep: 2, version: 2 } });
    expect(await events("backups_changed")).toBe(2);
  });

  it("refuses a bad schedule and unknown fields", async () => {
    const bad = await call("PUT", "/api/system/backups", {
      as: "root",
      body: { ...schedule, timeZone: "../../etc/passwd" },
      headers: { "if-match": '"v2"' },
    });
    expect([bad.status, bad.json.error]).toEqual([400, "bad_time_zone"]);
    const extra = await call("PUT", "/api/system/backups", {
      as: "root",
      body: { ...schedule, dir: "/tmp" },
      headers: { "if-match": '"v2"' },
    });
    expect(extra.status).toBe(422);
  });

  it("asks for a backup now without making one in the request", async () => {
    const run = await call("POST", "/api/system/backups/run", {
      as: "root",
      body: { kind: "database" },
    });
    expect(run.status).toBe(202);
    expect(run.json).toMatchObject({ settings: { requestedKind: "database" } });
    const runs = await w.db.rows(sql`SELECT 1 FROM public.backup_runs`);
    expect(runs).toEqual([]);
    const bad = await call("POST", "/api/system/backups/run", { as: "root", body: { kind: "x" } });
    expect(bad.status).toBe(400);
  });
});
