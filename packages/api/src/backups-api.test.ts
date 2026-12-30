// Scheduled backups over HTTP (T-130a, D-284), against a fresh migrated
// database: only system managers read and change the schedule; a change or
// "Back up now" needs a recent sign-in; a stale version is refused; every
// change is in the change log. Every person is invented.
import { randomUUID } from "node:crypto";
import {
  mkdirSync,
  mkdtempSync,
  readdirSync,
  readlinkSync,
  realpathSync,
  rmSync,
  symlinkSync,
  unlinkSync,
  writeFileSync,
} from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { csrfTokenFor, type OrganizationId, type UserId } from "@oculus/core";
import { backupsBeyond, sql } from "@oculus/db";
import type { FastifyInstance } from "fastify";
import { partBytesFor } from "./backups-api.js";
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
        partBytes: 1024 * 1024,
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
      partBytes: 1024 * 1024,
      config: { dir: join(home, "backups"), connection: false },
    });
  });

  it("says how big a full backup would be before it runs (T-130c)", async () => {
    const read = await call("GET", "/api/system/backups?estimate=full", { as: "root" });
    expect(read.status).toBe(200);
    const estimate = read.json.estimate as { bytes: number; files: number };
    expect(estimate.files).toBe(0);
    expect(estimate.bytes).toBeGreaterThan(1024 * 1024);
    expect((await call("GET", "/api/system/backups?estimate=full", { as: "manager" })).status).toBe(
      403,
    );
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

describe("the backup being made (S-3190)", () => {
  const ID = "0d0d0d0d-0000-4000-8000-000000000001";
  const ask = (action: unknown, as = "root", id = ID) =>
    call("POST", `/api/system/backups/${id}/ask`, { as, body: { action } });

  it("shows how far it is, and asks the job to pause, resume or stop it", async () => {
    await w.db.execute(sql`DELETE FROM public.backup_runs`);
    await w.db.execute(sql`INSERT INTO public.backup_runs
      (id, kind, step, files_done, files_total, bytes_done, bytes_total)
      VALUES (${ID}::uuid, 'full', 'files', 3, 12, 250, 1000)`);
    const seen = await call("GET", "/api/system/backups", { as: "root" });
    expect((seen.json.runs as unknown[])[0]).toMatchObject({
      outcome: null,
      progress: { step: "files", filesDone: 3, filesTotal: 12, bytesDone: 250, bytesTotal: 1000 },
      asked: null,
      pausedAt: null,
    });
    const before = await events("backups_changed");
    const paused = await ask("pause");
    expect(paused.status).toBe(202);
    expect(paused.json).toMatchObject({ run: { asked: "pause" } });
    expect((await ask("resume")).json).toMatchObject({ run: { asked: null } });
    expect((await ask("stop")).json).toMatchObject({ run: { asked: "stop" } });
    expect(await events("backups_changed")).toBe(before + 3);
    expect(await ask("pause")).toMatchObject({ status: 409, json: { error: "not_running" } });
    await w.db.execute(sql`DELETE FROM public.backup_runs`);
  });

  it("refuses anyone else, an unknown action and an unknown backup", async () => {
    expect((await ask("stop", "manager")).status).toBe(403);
    expect((await ask("delete")).status).toBe(400);
    expect((await ask("stop")).status).toBe(404);
    expect((await ask("stop", "root", "not-an-id")).status).toBe(404);
    expect((await call("DELETE", "/api/system/backups/run", { as: "manager" })).status).toBe(403);
  });

  it("takes back a backup asked for that hasn't started", async () => {
    await call("POST", "/api/system/backups/run", { as: "root", body: { kind: "full" } });
    const url = "/api/system/backups/run";
    expect((await call("DELETE", url, { as: "root" })).json).toEqual({ withdrawn: true });
    expect((await call("DELETE", url, { as: "root" })).json).toEqual({ withdrawn: false });
  });
});

describe("downloading a backup (T-130b)", () => {
  const NAME = "oculus-database-20261207T083000Z-0a1b2c3d.oculus-backup";
  // 2.5 MiB: three parts of 1 MiB, 1 MiB and 0.5 MiB.
  const content = Buffer.alloc(2.5 * 1024 * 1024);
  for (let i = 0; i < content.length; i++) content[i] = (i * 7) % 251;
  let runId: string;

  async function addRun(name: string, bytes: number, removed = false): Promise<string> {
    const id = randomUUID();
    await w.db.execute(sql`INSERT INTO public.backup_runs
      (id, kind, started_at, finished_at, outcome, file_name, byte_count, removed_at)
      VALUES (${id}::uuid, 'database', now(), now(), 'ok', ${name}, ${bytes}::bigint,
              ${removed ? new Date().toISOString() : null}::timestamptz)`);
    return id;
  }

  beforeAll(async () => {
    mkdirSync(join(home, "backups"), { recursive: true, mode: 0o700 });
    writeFileSync(join(home, "backups", NAME), content, { mode: 0o600 });
    runId = await addRun(NAME, content.length);
  });

  const link = (as: string, id = runId) =>
    call("POST", `/api/system/backups/${id}/link`, { as, body: {} });

  it("is for a system manager signed in again, only", async () => {
    for (const who of ["manager", "cataloger", "stranger"]) {
      expect([who, (await link(who)).status]).toEqual([who, 403]);
    }
    const stale = await link("stale");
    expect([stale.status, stale.json.error]).toEqual([403, "reauthentication_required"]);
    expect(await events("backup_link_made")).toBe(0);
  });

  it("gives a short-lived link in parts, and sends each part once, whole", async () => {
    const made = await link("root");
    expect(made.status).toBe(201);
    const parts = made.json.parts as {
      part: number;
      url: string;
      fileName: string;
      bytes: number;
    }[];
    expect(parts.map((p) => [p.part, p.bytes, p.fileName])).toEqual([
      [1, 1024 * 1024, `${NAME}.part-001-of-003`],
      [2, 1024 * 1024, `${NAME}.part-002-of-003`],
      [3, 512 * 1024, `${NAME}.part-003-of-003`],
    ]);
    const expires = new Date(made.json.expiresAt as string).getTime();
    expect(expires - Date.now()).toBeLessThanOrEqual(15 * 60 * 1000);
    expect(await events("backup_link_made")).toBe(1);

    const got: Buffer[] = [];
    for (const p of parts) {
      const res = await call("GET", p.url, { as: "root" });
      expect(res.status).toBe(200);
      expect(res.res.headers["content-type"]).toBe("application/octet-stream");
      expect(res.res.headers["content-disposition"]).toContain("attachment");
      expect(res.res.headers["cache-control"]).toBe("private, no-store");
      got.push(res.res.rawPayload);
    }
    expect(Buffer.concat(got).equals(content)).toBe(true);
    expect(await events("backup_downloaded")).toBe(1);

    // A part cut off can be asked for again, but each only three times in all.
    expect((await call("GET", parts[0]?.url ?? "", { as: "root" })).status).toBe(200);
    expect((await call("GET", parts[0]?.url ?? "", { as: "root" })).status).toBe(200);
    const again = await call("GET", parts[0]?.url ?? "", { as: "root" });
    expect([again.status, again.json.error]).toEqual([410, "too_many_tries"]);
    expect(await events("backup_downloaded")).toBe(1);
  });

  it("leaves no file open when the database can't be told a part started (S-1856)", async () => {
    const made = await link("root");
    const [part] = made.json.parts as { url: string }[];
    await w.db.execute(sql`CREATE FUNCTION public.t1856() RETURNS trigger LANGUAGE plpgsql
      AS $f$ BEGIN RAISE EXCEPTION 'not now'; END $f$`);
    await w.db.execute(sql`CREATE TRIGGER t1856 BEFORE UPDATE ON public.backup_links
      FOR EACH ROW EXECUTE FUNCTION public.t1856()`);
    try {
      expect((await call("GET", part?.url ?? "", { as: "root" })).status).toBeGreaterThanOrEqual(
        500,
      );
    } finally {
      await w.db.execute(sql`DROP TRIGGER t1856 ON public.backup_links`);
      await w.db.execute(sql`DROP FUNCTION public.t1856()`);
    }
    const open = readdirSync("/proc/self/fd").filter((fd) => {
      try {
        return readlinkSync(`/proc/self/fd/${fd}`) === join(realpathSync(home), "backups", NAME);
      } catch {
        return false; // The folder's own, closed again.
      }
    });
    expect(open).toEqual([]);
    expect((await call("GET", part?.url ?? "", { as: "root" })).status).toBe(200);
  });

  it("works only for the session that made it, and refuses a made-up token", async () => {
    const made = await link("root");
    const url = (made.json.parts as { url: string }[])[0]?.url ?? "";
    const other = await fullSession(w.db, w.root, w.a);
    tokens.root2 = other.token;
    expect((await call("GET", url, { as: "root2" })).status).toBe(404);
    expect((await call("GET", url, { as: "manager" })).status).toBe(403);
    expect((await call("GET", url)).status).toBe(401);
    const forged = url.replace(/download\/[^/]+/, `download/${"A".repeat(43)}`);
    expect((await call("GET", forged, { as: "root" })).status).toBe(404);
    const badPart = url.replace(/\/1$/, "/9");
    expect((await call("GET", badPart, { as: "root" })).status).toBe(404);
    // The refused tries above counted nothing: all three are still there.
    for (let i = 0; i < 3; i++) expect((await call("GET", url, { as: "root" })).status).toBe(200);
    const fourth = await call("GET", url, { as: "root" });
    expect([fourth.status, fourth.json.error]).toEqual([410, "too_many_tries"]);
  });

  it("refuses an expired link", async () => {
    const made = await link("root");
    const url = (made.json.parts as { url: string }[])[0]?.url ?? "";
    await w.db.execute(sql`UPDATE public.backup_links
      SET created_at = now() - interval '20 minutes', expires_at = now() - interval '5 minutes'
      WHERE first_used_at IS NULL`);
    const res = await call("GET", url, { as: "root" });
    expect([res.status, res.json.error]).toEqual([410, "expired"]);
  });

  it("lasts six hours once used, for a large backup over a slow line, and no longer", async () => {
    const made = await link("root");
    const urls = (made.json.parts as { url: string }[]).map((p) => p.url);
    expect((await call("GET", urls[0] ?? "", { as: "root" })).status).toBe(200);
    // Twenty minutes later: past the 15 minutes to start, within the six hours.
    await w.db.execute(sql`UPDATE public.backup_links
      SET created_at = created_at - interval '20 minutes', expires_at = expires_at - interval '20 minutes',
        first_used_at = first_used_at - interval '20 minutes', used_until = used_until - interval '20 minutes'
      WHERE first_used_at IS NOT NULL AND used_until > now()`);
    expect((await call("GET", urls[1] ?? "", { as: "root" })).status).toBe(200);
    await w.db.execute(sql`UPDATE public.backup_links
      SET created_at = created_at - interval '6 hours', expires_at = expires_at - interval '6 hours',
        first_used_at = first_used_at - interval '6 hours', used_until = used_until - interval '6 hours'
      WHERE first_used_at IS NOT NULL AND used_until > now()`);
    const late = await call("GET", urls[2] ?? "", { as: "root" });
    expect([late.status, late.json.error]).toEqual([410, "expired"]);
  });

  it("keeps a backup someone is downloading from being deleted as an older one", async () => {
    const made = await link("root");
    expect(made.status).toBe(201);
    const beyond = await backupsBeyond(w.db, 1, "database");
    expect(beyond.map((r) => r.id)).not.toContain(runId);
  });

  it("sizes parts for PHP's memory in one-request mode", () => {
    expect(partBytesFor("port", 64 * 1024 * 1024)).toBe(128 * 1024 * 1024);
    expect(partBytesFor("one-request", 256 * 1024 * 1024)).toBe(49 * 1024 * 1024);
    expect(partBytesFor("one-request", 4 * 1024 * 1024)).toBe(1024 * 1024);
    expect(partBytesFor("one-request", undefined)).toBe(16 * 1024 * 1024);
    expect(partBytesFor("one-request", -1)).toBe(64 * 1024 * 1024);
  });

  it("never serves a file outside the backup folder or through a link", async () => {
    // A run whose file was swapped for a link to a private file.
    writeFileSync(join(home, "secret.txt"), "not a backup");
    const linked = "oculus-database-20261207T083000Z-00000001.oculus-backup";
    symlinkSync(join(home, "secret.txt"), join(home, "backups", linked));
    const id = await addRun(linked, 12);
    const res = await link("root", id);
    expect([res.status, res.json.error]).toEqual([410, "removed"]);
    // A name that isn't Oculus's can't even be recorded (the database's check).
    await expect(
      w.db.execute(
        sql`UPDATE public.backup_runs SET file_name = '../secret.txt' WHERE id = ${id}::uuid`,
      ),
    ).rejects.toMatchObject({ code: "23514" });
    // A removed backup, a failed run and an unknown one.
    const gone = await addRun("oculus-database-20261207T083000Z-00000002.oculus-backup", 1, true);
    expect((await link("root", gone)).status).toBe(410);
    expect((await link("root", randomUUID())).status).toBe(404);
    expect((await link("root", "../../etc")).status).toBe(404);
  });

  it("refuses a file that changed since it was made", async () => {
    const changed = "oculus-database-20261207T083000Z-00000003.oculus-backup";
    writeFileSync(join(home, "backups", changed), "short", { mode: 0o600 });
    const id = await addRun(changed, 999);
    const res = await link("root", id);
    expect([res.status, res.json.error]).toEqual([409, "changed"]);
    unlinkSync(join(home, "backups", changed));
  });
});
