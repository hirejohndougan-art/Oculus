// The preservation settings page (S-597, D-784): the schedule saved once for
// the install and followed by the fixity queue, the pace of the other jobs,
// the cron lines as this server needs them with whether each ran lately, and
// where copies go, for system managers only. Everything is invented.
import { createHash, randomBytes } from "node:crypto";
import { mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { csrfTokenFor, type RecordId } from "@oculus/core";
import { recordCronEnd, recordCronStart, sql } from "@oculus/db";
import { contentsDueForFixity, paced, sweepFixityDue } from "@oculus/db/on-demand";
import { createService, openFileStore, type RecordService } from "@oculus/service";
import type { FastifyInstance } from "fastify";
import { actorOf } from "../../service/src/people.fixtures.js";
import { OCULUS_COOKIES } from "./cookies.js";
import { cronPath, preservationJobs, type JobsOptions } from "./preservation-jobs.js";
import { buildServer } from "./server.js";
import { CSRF_HEADER, SITE_HEADER, staffApiRoutes } from "./staff-api.js";
import { fullSession, INC, makeAs, makeWorld, type World } from "./staff-api.fixtures.js";
import { SAME_ORIGIN, TEST_ENV } from "./test-server.fixtures.js";

let w: World;
let dir: string;
let service: RecordService;
let app: FastifyInstance;
let content = "";
const tokens: Record<string, string> = {};
const DAY = 86_400_000;

async function call(method: "GET" | "PUT", as: string, body?: unknown) {
  const token = tokens[as] ?? "";
  const res = await app.inject({
    method,
    url: "/api/system/preservation/settings",
    headers: {
      origin: SAME_ORIGIN.origin,
      [SITE_HEADER]: w.a1,
      cookie: `${OCULUS_COOKIES.session}=${token}`,
      [CSRF_HEADER]: csrfTokenFor(token) ?? "",
      ...(body === undefined ? {} : { "content-type": "application/json" }),
    },
    ...(body === undefined ? {} : { payload: JSON.stringify(body) }),
  });
  return { status: res.statusCode, json: res.json<Record<string, unknown>>() };
}

const jobs = (over: Partial<JobsOptions> = {}) =>
  preservationJobs({
    db: w.db,
    env: { HOME: "/home/invented" },
    oneRequest: true,
    node: "/usr/local/bin/node",
    ...over,
  });

beforeAll(async () => {
  w = await makeWorld();
  dir = mkdtempSync(join(tmpdir(), "oculus-preservation-settings-"));
  const store = await openFileStore({ dir });
  service = createService(w.db, { files: store });
  expect(await service.bindFileStore()).toEqual({ ok: true });
  const asset = (await makeAs(w, w.a, w.a1, {
    kind: "digital_asset",
    mediaType: "image/tiff",
    templateKey: "t-asset",
    fields: { rights: { uri: INC } },
    title: "An invented scan",
  })) as RecordId;
  const body = randomBytes(300);
  content = createHash("sha256").update(body).digest("hex");
  const received = await store.receive(
    w.a,
    (async function* () {
      await Promise.resolve();
      yield body;
    })(),
  );
  if (!received.ok) throw new Error(received.code);
  const done = await service.attachFile(
    { organizationId: w.a, actor: actorOf(w.root) },
    asset,
    received.file,
    { name: "invented.tif", expectedVersion: 1 },
  );
  if (!done.ok) throw new Error(JSON.stringify(done.issues));
  app = await buildServer({
    env: TEST_ENV,
    routes: staffApiRoutes({
      db: w.db,
      service,
      log: () => undefined,
      secondLocationEnv: { OCULUS_SECOND_COPY_DIR: "/invented/second" },
      preservationJobs: () => jobs(),
    }),
  });
  tokens.root = (await fullSession(w.db, w.root, w.a)).token;
  tokens.cataloger = (await fullSession(w.db, w.cataloger, w.a)).token;
}, 120_000);

afterAll(async () => {
  await app.close();
  await w.db.close();
  await w.testDb.drop();
  rmSync(dir, { recursive: true, force: true });
});

describe("the preservation settings page (S-597)", () => {
  it("starts with what the jobs always did, for system managers only", async () => {
    const { status, json } = await call("GET", "root");
    expect(status).toBe(200);
    expect(json).toMatchObject({
      schedule: { fixityDays: 90, backfillPace: "normal", copyPace: "normal", version: 0 },
      jobs: { mode: "cron", lines: [{ id: "jobs", state: "never" }] },
      secondLocation: true,
      offsite: { enabled: false, problem: null },
    });
    expect((await call("GET", "cataloger")).status).toBe(403);
    expect(
      (
        await call("PUT", "cataloger", {
          fixityDays: 60,
          backfillPace: "normal",
          copyPace: "normal",
          version: 0,
        })
      ).status,
    ).toBe(403);
  });

  it("saves the schedule, and the fixity checks follow it", async () => {
    const put = { fixityDays: 40, backfillPace: "slow", copyPace: "fast", version: 0 };
    for (const wrong of [
      { fixityDays: 29 },
      { fixityDays: 366 },
      { fixityDays: 40.5 },
      { fixityDays: "40" },
      { backfillPace: "never" },
      { copyPace: null },
      { version: -1 },
    ]) {
      expect((await call("PUT", "root", { ...put, ...wrong })).status).toBe(422);
    }
    expect((await call("PUT", "root", { ...put, extra: 1 })).status).toBe(422);
    const due = async (days: number) =>
      (await contentsDueForFixity(w.db, 50, { asOf: new Date(Date.now() + days * DAY) })).some(
        (c) => c.sha256 === content,
      );
    expect(await due(82)).toBe(false);
    expect((await call("PUT", "root", put)).json).toEqual({ ...put, version: 1 });
    // The queue's rows are worked out again by the next sweep: due a week before the end.
    await sweepFixityDue(w.db);
    expect(await due(32)).toBe(false);
    expect(await due(34)).toBe(true);
    const report = await service.fixityReport({
      organizationId: w.a,
      actor: actorOf(w.root),
    });
    expect(report.ok && report.value.cycleDays).toBe(40);
    const health = await service.storageHealth(
      { organizationId: w.a, actor: actorOf(w.root) },
      false,
    );
    expect(health.ok && health.value.cycleDays).toBe(40);

    const stale = await call("PUT", "root", { ...put, fixityDays: 50 });
    expect([stale.status, stale.json.error]).toEqual([409, "conflict"]);
    expect((await call("PUT", "root", { ...put, fixityDays: 365, version: 1 })).json).toMatchObject(
      { fixityDays: 365, version: 2 },
    );
    await sweepFixityDue(w.db);
    expect(await due(100)).toBe(false);
  });

  it("gives a slowed pass enough time to start something, and a fast one twice its usual", () => {
    expect([paced(10_000, "slow"), paced(10_000, "normal"), paced(10_000, "fast")]).toEqual([
      4_000, 10_000, 20_000,
    ]);
    expect(paced(5_000, "slow")).toBe(4_000);
    expect(paced(3_000, "slow")).toBe(3_000);
  });
});

describe("the cron lines (S-597)", () => {
  const LINE =
    "cd ~/oculus-app && UV_THREADPOOL_SIZE=1 /usr/local/bin/node --v8-pool-size=1 --disable-wasm-trap-handler packages/api/dist/with-env.js ~/oculus.env -- /usr/local/bin/node --v8-pool-size=1 --disable-wasm-trap-handler --wasm-max-mem-pages=16384 packages/api/dist/cgi-cron.js >> ~/oculus-cron.log 2>&1";

  it("are the README's own, with this server's paths, and none on a server that stays up", async () => {
    expect((await jobs()).lines[0]?.line).toBe(LINE);
    expect(await jobs({ oneRequest: false })).toEqual({ mode: "running", lines: [] });
    const other = await jobs({
      env: {
        HOME: "/home/invented",
        OCULUS_APP_DIR: "/srv/oculus app",
        OCULUS_CRON_EVERY_MINUTES: "15",
      },
    });
    expect(other.lines[0]).toMatchObject({ everyMinutes: 15 });
    expect(other.lines[0]?.line.startsWith("cd '/srv/oculus app' && ")).toBe(true);
  });

  it("quotes a path the shell or cron would read otherwise", () => {
    expect(cronPath("/home/x/app", "/home/x")).toBe("~/app");
    expect(cronPath("/home/x/my app/1", "/home/x/")).toBe("~/'my app/1'");
    expect(cronPath("/home/xy/app", "/home/x")).toBe("/home/xy/app");
    expect(cronPath("/srv/it's 5%", "/home/x")).toBe("'/srv/it'\\''s 5\\%'");
    expect(cronPath("/srv/app", "/")).toBe("/srv/app");
  });

  it("say whether each ran lately, stopped, failed or never ran", async () => {
    const state = async () => (await jobs()).lines[0]?.state;
    expect(await state()).toBe("never");
    await recordCronStart(w.db);
    expect(await state()).toBe("ok");
    await recordCronEnd(w.db, "failed");
    expect(await state()).toBe("failed");
    await recordCronEnd(w.db, "ok");
    const ran = (await jobs()).lines[0];
    expect(ran?.state).toBe("ok");
    expect(Math.abs(Date.now() - Date.parse(ran?.lastAt ?? ""))).toBeLessThan(5_000);
    await w.db.execute(sql`UPDATE public.cron_runs SET started_at = now() - interval '1 hour'`);
    expect(await state()).toBe("late");

    // The update job too, where the server updates itself from GitHub.
    const file = join(dir, "update-status.json");
    const updates = async (now?: () => number) =>
      (await jobs({ gitStatusFile: file, ...(now === undefined ? {} : { now }) })).lines[1];
    expect(await updates()).toMatchObject({
      id: "updates",
      line: "bash ~/oculus-app/deploy/siteground/update.sh --when-due",
      state: "never",
      lastAt: null,
    });
    const checkedAt = "2026-12-23T12:00:00Z";
    const commit = "a".repeat(40);
    writeFileSync(
      file,
      JSON.stringify({
        version: 1,
        checkedAt,
        state: "up_to_date",
        branch: "main",
        running: commit,
        latest: commit,
        migrations: 0,
      }),
    );
    const at = Date.parse(checkedAt);
    expect(await updates(() => at + 60_000)).toMatchObject({
      state: "ok",
      lastAt: "2026-12-23T12:00:00.000Z",
    });
    expect(await updates(() => at + DAY)).toMatchObject({ state: "late" });
    writeFileSync(file, "not JSON");
    expect(await updates()).toMatchObject({ state: "unknown", lastAt: null });
  });
});
