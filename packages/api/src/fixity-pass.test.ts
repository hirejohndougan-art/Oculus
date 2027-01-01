// Scheduled fixity checks (T-144b2, D-544): the background pass reads each
// stored content again once it is due (never a fresh upload), once per
// content however many files hold it; a changed, missing or unreadable copy
// is a failure kept with its finding and put on the Problems list, never
// repaired; a failing content is checked again later, and a copy put back
// is seen right; a large copy is checked across passes, from where the last
// one stopped, and from its start when it changed; the pass keeps to its
// time; only system managers see the Fixity report. Every file is invented.
import { createHash, randomBytes } from "node:crypto";
import { mkdtempSync, rmSync, unlinkSync, utimesSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { Readable } from "node:stream";
import { join } from "node:path";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { csrfTokenFor, type RecordId } from "@oculus/core";
import { sql } from "@oculus/db";
import { overdueFixityCount } from "@oculus/db/on-demand";
import { createService, openFileStore, type FileStore, type RecordService } from "@oculus/service";
import type { FastifyInstance } from "fastify";
import { pngOf } from "../../service/src/images.fixtures.js";
import { actorOf } from "../../service/src/people.fixtures.js";
import { OCULUS_COOKIES } from "./cookies.js";
import { FIXITY_PASS_ALWAYS_ON_MS, checkFixity, type FixityProblem } from "./fixity-pass.js";
import { buildServer } from "./server.js";
import { CSRF_HEADER, SITE_HEADER, staffApiRoutes } from "./staff-api.js";
import { fullSession, INC, makeAs, makeWorld, type World } from "./staff-api.fixtures.js";
import { SAME_ORIGIN, TEST_ENV } from "./test-server.fixtures.js";

let w: World;
let dir: string;
let store: FileStore;
let service: RecordService;
let app: FastifyInstance;
let asset: RecordId;
let other: RecordId;
const tokens: Record<string, string> = {};

const DAY = 24 * 60 * 60 * 1000;
/** Past the 83 days after which a content is due, short of the 90-day cycle. */
const in85Days = () => new Date(Date.now() + 85 * DAY);
const sha = (b: Buffer) => createHash("sha256").update(b).digest("hex");
const ctx = () => ({ organizationId: w.a, actor: actorOf(w.root) });

const GOOD = randomBytes(5000);
const SHARED = randomBytes(777);
const CHANGED = randomBytes(4096);
const GONE = randomBytes(1234);
const LARGE = randomBytes(3 * 1024 * 1024 + 17);

async function attach(body: Buffer, name: string, to: RecordId = asset): Promise<void> {
  const received = await store.receive(
    w.a,
    (async function* () {
      await Promise.resolve();
      yield body;
    })(),
  );
  if (!received.ok) throw new Error(received.code);
  const version = (
    await w.db.rows<{ version: number }>(
      sql`SELECT version FROM public.records WHERE organization_id = ${w.a}::uuid AND id = ${to}::uuid`,
    )
  )[0]?.version;
  const done = await service.attachFile(ctx(), to, received.file, {
    name,
    expectedVersion: version ?? 1,
  });
  if (!done.ok) throw new Error(JSON.stringify(done.issues));
}

interface Check {
  outcome: string;
  last_ok_at: string | null;
}

async function checkOf(body: Buffer): Promise<Check | undefined> {
  const rows = await w.db.rows<Check>(sql`
    SELECT outcome, last_ok_at::text AS last_ok_at FROM public.file_fixity
    WHERE organization_id = ${w.a}::uuid AND sha256 = ${sha(body)}`);
  return rows[0];
}

async function failuresOf(body: Buffer) {
  return w.db.rows<{
    outcome: string;
    found_sha256: string | null;
    found_bytes: string | null;
  }>(sql`
    SELECT outcome, found_sha256, found_bytes::text AS found_bytes FROM public.file_fixity_failures
    WHERE organization_id = ${w.a}::uuid AND sha256 = ${sha(body)} ORDER BY id`);
}

async function progressOf(body: Buffer) {
  return w.db.rows<{ done_bytes: string; copy_stamp: string }>(sql`
    SELECT done_bytes::text AS done_bytes, copy_stamp FROM public.file_fixity_progress
    WHERE organization_id = ${w.a}::uuid AND sha256 = ${sha(body)}`);
}

beforeAll(async () => {
  w = await makeWorld();
  dir = mkdtempSync(join(tmpdir(), "oculus-fixity-"));
  store = await openFileStore({ dir });
  service = createService(w.db, { files: store });
  expect(await service.bindFileStore()).toEqual({ ok: true });
  const draft = {
    kind: "digital_asset",
    mediaType: "image/tiff",
    templateKey: "t-asset",
    fields: { rights: { uri: INC } },
  };
  asset = (await makeAs(w, w.a, w.a1, { ...draft, title: "An invented scan" })) as RecordId;
  other = (await makeAs(w, w.a, w.a1, { ...draft, title: "Another one" })) as RecordId;
  app = await buildServer({
    env: TEST_ENV,
    routes: staffApiRoutes({ db: w.db, service, log: () => undefined }),
  });
  tokens.root = (await fullSession(w.db, w.root, w.a)).token;
  tokens.manager = (await fullSession(w.db, w.manager, w.a)).token;
  await attach(GOOD, "invented-good.tif");
  await attach(SHARED, "invented-shared.tif");
  await attach(SHARED, "same-bytes-again.tif", other);
  await attach(CHANGED, "invented-changed.tif");
  await attach(GONE, "invented-gone.tif");
}, 120_000);

afterAll(async () => {
  await app.close();
  await w.db.close();
  await w.testDb.drop();
  rmSync(dir, { recursive: true, force: true });
});

async function call(url: string, as: string) {
  const token = tokens[as] ?? "";
  const res = await app.inject({
    method: "GET",
    url,
    headers: {
      origin: SAME_ORIGIN.origin,
      [SITE_HEADER]: w.a1,
      cookie: `${OCULUS_COOKIES.session}=${token}`,
      [CSRF_HEADER]: csrfTokenFor(token) ?? "",
    },
  });
  return { status: res.statusCode, json: res.json<Record<string, unknown>>() };
}

describe("the fixity pass (T-144b2)", () => {
  it("leaves fresh uploads alone: their upload hash is their first check", async () => {
    const done = await checkFixity({ db: w.db, store });
    expect(done).toEqual({ ok: 0, failed: 0, paused: 0, bytesRead: 0 });
    expect(await checkOf(GOOD)).toBeUndefined();
  });

  it("checks each content due once, and keeps only its last check when it is right", async () => {
    const problems: FixityProblem[] = [];
    const done = await checkFixity({
      db: w.db,
      store,
      asOf: in85Days(),
      report: (p) => problems.push(p),
    });
    // Four contents: the two files with the same bytes are one.
    expect(done).toMatchObject({ ok: 4, failed: 0, paused: 0 });
    expect(done.bytesRead).toBe(GOOD.length + SHARED.length + CHANGED.length + GONE.length);
    const check = await checkOf(SHARED);
    expect(check?.outcome).toBe("ok");
    expect(check?.last_ok_at).not.toBeNull();
    expect(await failuresOf(SHARED)).toEqual([]);
    expect(problems).toEqual([]);
    // Checked now, so nothing is due again for 83 days.
    expect(await checkFixity({ db: w.db, store, asOf: new Date(Date.now() + 10 * DAY) })).toEqual({
      ok: 0,
      failed: 0,
      paused: 0,
      bytesRead: 0,
    });
  });

  it("keeps a changed or missing copy as a failure, never touches it, and lists it", async () => {
    const changedPath = store.pathFor(w.a, sha(CHANGED));
    const altered = Buffer.from(CHANGED);
    altered[100] = (altered[100] ?? 0) ^ 0xff;
    writeFileSync(changedPath, altered);
    unlinkSync(store.pathFor(w.a, sha(GONE)));
    const problems: FixityProblem[] = [];
    const later = new Date(Date.now() + 100 * DAY);
    const done = await checkFixity({
      db: w.db,
      store,
      asOf: later,
      report: (p, times) => {
        for (let i = 0; i < times; i++) problems.push(p);
      },
    });
    expect(done).toMatchObject({ ok: 2, failed: 2 });
    expect(await checkOf(CHANGED)).toMatchObject({ outcome: "mismatch" });
    expect((await checkOf(CHANGED))?.last_ok_at).not.toBeNull();
    expect(await failuresOf(CHANGED)).toEqual([
      { outcome: "mismatch", found_sha256: sha(altered), found_bytes: String(CHANGED.length) },
    ]);
    expect(await failuresOf(GONE)).toEqual([
      { outcome: "missing", found_sha256: null, found_bytes: null },
    ]);
    // One entry per kind and organization, which Settings › Fixity checks expands.
    expect(problems.map((p) => p.place).sort()).toEqual([
      `fixity: copy changed: ${w.a}`,
      `fixity: copy missing: ${w.a}`,
    ]);
    // Never repaired: the changed copy is as it was found.
    const { readFileSync } = await import("node:fs");
    expect(readFileSync(changedPath).equals(altered)).toBe(true);
  });

  it("checks a failing content again a week later, keeps each failure, and sees a copy put back", async () => {
    // Not again within the week.
    const soon = await checkFixity({ db: w.db, store, asOf: new Date(Date.now() + 3 * DAY) });
    expect(soon.failed).toBe(0);
    const again = await checkFixity({ db: w.db, store, asOf: new Date(Date.now() + 8 * DAY) });
    expect(again).toMatchObject({ ok: 0, failed: 2 });
    expect(await failuresOf(GONE)).toHaveLength(2);
    // The organization puts the right bytes back (from a backup, say).
    writeFileSync(store.pathFor(w.a, sha(CHANGED)), CHANGED);
    const back = await checkFixity({ db: w.db, store, asOf: new Date(Date.now() + 8 * DAY) });
    expect(back).toMatchObject({ ok: 1, failed: 1 });
    expect(await checkOf(CHANGED)).toMatchObject({ outcome: "ok" });
    // Its failure is kept.
    expect(await failuresOf(CHANGED)).toHaveLength(2);
  });

  it("checks a large copy across passes, from where the last one stopped", async () => {
    await attach(LARGE, "invented-large.tif");
    // A clock that runs out once the large copy is being read.
    let large = false;
    const watching: FileStore = {
      ...store,
      openContent: (org, hash, size) => {
        if (hash === sha(LARGE)) large = true;
        return store.openContent(org, hash, size);
      },
    };
    const asOf = new Date(Date.now() + 100 * DAY);
    const now = () => (large ? 1e12 : 0);
    const first = await checkFixity({ db: w.db, store: watching, asOf, now });
    expect(first.paused).toBe(1);
    const saved = await progressOf(LARGE);
    expect(saved).toHaveLength(1);
    const doneBytes = Number(saved[0]?.done_bytes);
    expect(doneBytes).toBeGreaterThan(0);
    expect(doneBytes).toBeLessThan(LARGE.length);
    expect(doneBytes % 64).toBe(0);
    expect(await checkOf(LARGE)).toBeUndefined();
    // The next pass takes it up first, and reads only the rest of it.
    const second = await checkFixity({ db: w.db, store, asOf, budgetMs: 60_000 });
    expect(await checkOf(LARGE)).toMatchObject({ outcome: "ok" });
    expect(await progressOf(LARGE)).toEqual([]);
    expect(second.bytesRead).toBe(
      LARGE.length - doneBytes + GOOD.length + SHARED.length + CHANGED.length,
    );
  });

  it("starts a large copy again when it changed since the check began", async () => {
    // A check in progress whose copy has changed since (another time and
    // size), and whose saved state is wrong: taken up, it would fail.
    await w.db.execute(sql`
      INSERT INTO public.file_fixity_progress
        (organization_id, sha256, done_bytes, hash_state, copy_stamp)
      VALUES (${w.a}::uuid, ${sha(LARGE)}, 65536, ${"ab".repeat(32)}, '1:1')`);
    const done = await checkFixity({
      db: w.db,
      store,
      asOf: new Date(Date.now() + 200 * DAY),
      budgetMs: 60_000,
    });
    expect(await checkOf(LARGE)).toMatchObject({ outcome: "ok" });
    expect(await failuresOf(LARGE)).toEqual([]);
    expect(done.bytesRead).toBeGreaterThanOrEqual(LARGE.length);
    // Its time changed too (touched): still the same bytes, still right.
    utimesSync(store.pathFor(w.a, sha(LARGE)), new Date(2001, 0, 1), new Date(2001, 0, 1));
    const again = await checkFixity({
      db: w.db,
      store,
      asOf: new Date(Date.now() + 300 * DAY),
      budgetMs: 60_000,
    });
    // The one failure is the missing copy's weekly check, not this one.
    expect(again.failed).toBe(1);
    expect(await checkOf(LARGE)).toMatchObject({ outcome: "ok" });
  });

  it("keeps to its time: nothing is read once the budget is spent", async () => {
    const done = await checkFixity({
      db: w.db,
      store,
      asOf: new Date(Date.now() + 350 * DAY),
      budgetMs: 0,
    });
    expect(done).toEqual({ ok: 0, failed: 0, paused: 0, bytesRead: 0 });
  });

  it("puts overdue contents on the Problems list when a pass can't reach them", async () => {
    const far = new Date(Date.now() + 400 * DAY);
    // Four: the failing copy is failing, not late.
    expect(await overdueFixityCount(w.db, { asOf: far })).toBe(4);
    const problems: FixityProblem[] = [];
    // Reading time over at once, with the count's reserve still left.
    let calls = 0;
    const now = () => (calls++ === 0 ? 0 : 9_000);
    await checkFixity({
      db: w.db,
      store,
      asOf: far,
      budgetMs: 10_000,
      now,
      report: (p) => problems.push(p),
    });
    expect(problems.map((p) => p.place)).toEqual(["fixity: overdue"]);
  });

  it("says so on a server that stays up too, whose passes are short (S-1880)", async () => {
    const problems: FixityProblem[] = [];
    // Time goes by as the queue is read, up to the moment reading must stop.
    let time = 0;
    const now = () => {
      const at = time;
      time = Math.min(FIXITY_PASS_ALWAYS_ON_MS - 1, time + 4_500);
      return at;
    };
    await checkFixity({
      db: w.db,
      store,
      asOf: new Date(Date.now() + 400 * DAY),
      budgetMs: FIXITY_PASS_ALWAYS_ON_MS,
      now,
      report: (p) => problems.push(p),
    });
    expect(problems.map((p) => p.place)).toContain("fixity: overdue");
  });

  it("never lets a check be removed or moved, nor a failure changed", async () => {
    await expect(
      w.db.execute(sql`DELETE FROM public.file_fixity WHERE organization_id = ${w.a}::uuid`),
    ).rejects.toThrow(/never removed/);
    await expect(
      w.db.execute(
        sql`UPDATE public.file_fixity SET sha256 = ${"0".repeat(64)} WHERE sha256 = ${sha(GOOD)}`,
      ),
    ).rejects.toThrow(/stays with its content/);
    await expect(
      w.db.execute(sql`UPDATE public.file_fixity_failures SET outcome = 'missing'`),
    ).rejects.toThrow(/only grows/);
    await expect(w.db.execute(sql`DELETE FROM public.file_fixity_failures`)).rejects.toThrow(
      /only grows/,
    );
  });
});

describe("the Fixity report (T-144b2)", () => {
  it("counts the contents and names the failing ones, for system managers", async () => {
    const res = await call("/api/system/preservation/fixity", "root");
    expect(res.status).toBe(200);
    expect(res.json).toMatchObject({ contents: 5, failing: 1, neverChecked: 0, cycleDays: 90 });
    // A time the screen can read, not one in quotes (S-3710).
    expect(Date.parse(String(res.json.lastCheckedAt))).toBeGreaterThan(0);
    const failing = res.json.failingFiles as {
      fileName: string;
      outcome: string;
      failures: number;
      lastOkAt: string | null;
    }[];
    expect(failing.map((f) => [f.fileName, f.outcome])).toEqual([["invented-gone.tif", "missing"]]);
    expect(failing[0]?.failures).toBeGreaterThanOrEqual(2);
    expect(typeof failing[0]?.lastOkAt).toBe("string");
  });

  it("refuses everyone else", async () => {
    expect((await call("/api/system/preservation/fixity", "manager")).status).toBe(403);
  });
});

describe("the fixity pass's harder cases (T-144b2, independent review)", () => {
  const far = () => new Date(Date.now() + 500 * DAY);

  /** The store, with `openContent` and `copyStamp` changed for one content. */
  function storeWith(
    hash: string,
    change: {
      readonly open?: FileStore["openContent"];
      readonly stamp?: FileStore["copyStamp"];
    },
  ): FileStore {
    return {
      ...store,
      openContent: (org, h, size) =>
        h === hash && change.open !== undefined
          ? change.open(org, h, size)
          : store.openContent(org, h, size),
      copyStamp: (org, h) =>
        h === hash && change.stamp !== undefined ? change.stamp(org, h) : store.copyStamp(org, h),
    };
  }

  it("calls a copy of another size changed, with the size found, unread", async () => {
    const body = randomBytes(3000);
    await attach(body, "invented-cut.tif");
    writeFileSync(store.pathFor(w.a, sha(body)), body.subarray(0, 1000));
    await checkFixity({ db: w.db, store, asOf: far(), budgetMs: 60_000 });
    expect(await checkOf(body)).toMatchObject({ outcome: "mismatch" });
    expect(await failuresOf(body)).toEqual([
      { outcome: "mismatch", found_sha256: null, found_bytes: "1000" },
    ]);
  });

  it("tries an unreadable copy once more before keeping a failure", async () => {
    const glitch = randomBytes(2000);
    const broken = randomBytes(2100);
    await attach(glitch, "invented-glitch.tif");
    await attach(broken, "invented-broken.tif");
    const failing = (): ReturnType<NonNullable<FileStore["openContent"]>> =>
      Promise.resolve(() =>
        Readable.from(
          (async function* () {
            await Promise.resolve();
            yield Buffer.alloc(10);
            throw new Error("EIO, invented");
          })(),
        ),
      );
    let glitchOpens = 0;
    let brokenOpens = 0;
    const once = storeWith(sha(glitch), {
      open: (org, h, size) => (++glitchOpens === 1 ? failing() : store.openContent(org, h, size)),
    });
    const both: FileStore = {
      ...once,
      openContent: (org, h, size) => {
        if (h !== sha(broken)) return once.openContent(org, h, size);
        brokenOpens++;
        return failing();
      },
    };
    await checkFixity({ db: w.db, store: both, asOf: far(), budgetMs: 60_000 });
    // A passing error: right on the second try, nothing kept.
    expect(glitchOpens).toBe(2);
    expect(await checkOf(glitch)).toMatchObject({ outcome: "ok" });
    expect(await failuresOf(glitch)).toEqual([]);
    // Wrong twice: kept as unreadable.
    expect(brokenOpens).toBe(2);
    expect(await failuresOf(broken)).toEqual([
      { outcome: "unreadable", found_sha256: null, found_bytes: null },
    ]);
  });

  it("concludes nothing from a copy that changed while it was read", async () => {
    const moving = randomBytes(1500);
    await attach(moving, "invented-moving.tif");
    let stamps = 0;
    const changing = storeWith(sha(moving), {
      stamp: async (org, h) => {
        const real = await store.copyStamp(org, h);
        stamps++;
        return real === undefined ? undefined : { ...real, mtimeNs: real.mtimeNs + BigInt(stamps) };
      },
    });
    await checkFixity({ db: w.db, store: changing, asOf: far(), budgetMs: 60_000 });
    expect(stamps).toBe(2);
    expect(await checkOf(moving)).toBeUndefined();
    expect(await failuresOf(moving)).toEqual([]);
    // Read unchanged next time: right.
    await checkFixity({ db: w.db, store, asOf: far(), budgetMs: 60_000 });
    expect(await checkOf(moving)).toMatchObject({ outcome: "ok" });
  });

  it("keeps a copy that stalls as unreadable, so it can't hold the queue, and stops", async () => {
    const stuck = randomBytes(1800);
    await attach(stuck, "invented-stuck.tif");
    let opened = false;
    const stalling = storeWith(sha(stuck), {
      open: () => {
        opened = true;
        // A copy whose first read never answers (a hung mount).
        return Promise.resolve(() => new Readable({ read: () => undefined }));
      },
    });
    // Reading time nearly over once it is opened: the stall wait is then STALL_MS.
    let calls = 0;
    const now = () => (opened ? 16_999 : calls++ * 0);
    const started = Date.now();
    const done = await checkFixity({
      db: w.db,
      store: stalling,
      asOf: far(),
      budgetMs: 20_000,
      now,
    });
    expect(Date.now() - started).toBeLessThan(10_000);
    expect(done.failed).toBeGreaterThanOrEqual(1);
    expect(await failuresOf(stuck)).toEqual([
      { outcome: "unreadable", found_sha256: null, found_bytes: null },
    ]);
    // Not handed out again before its week is up.
    expect(await checkOf(stuck)).toMatchObject({ outcome: "unreadable" });
  }, 20_000);

  it("saves how far a large copy got when the job closes", async () => {
    const stop = new AbortController();
    const closing = storeWith(sha(LARGE), {
      open: (org, h, size) => {
        stop.abort();
        return store.openContent(org, h, size);
      },
    });
    const done = await checkFixity({
      db: w.db,
      store: closing,
      asOf: new Date(Date.now() + 600 * DAY),
      budgetMs: 60_000,
      signal: stop.signal,
    });
    expect(done.paused).toBe(1);
    expect(Number((await progressOf(LARGE))[0]?.done_bytes)).toBeGreaterThan(0);
    await checkFixity({
      db: w.db,
      store,
      asOf: new Date(Date.now() + 600 * DAY),
      budgetMs: 60_000,
    });
    expect(await progressOf(LARGE)).toEqual([]);
  });

  it("checks contents held by other kinds of file, such as a site logo", async () => {
    const logo = pngOf(320, 120, new Uint8Array([7]));
    const received = await store.receive(
      w.a,
      (async function* () {
        await Promise.resolve();
        yield logo;
      })(),
    );
    if (!received.ok) throw new Error(received.code);
    const session = (await fullSession(w.db, w.root, w.a)).sessionId;
    const set = await service.setSiteLogo(ctx(), w.a1, received.file, {
      description: "An invented logo",
      sessionId: session,
    });
    expect(set.ok).toBe(true);
    unlinkSync(store.pathFor(w.a, sha(logo)));
    await checkFixity({ db: w.db, store, asOf: far(), budgetMs: 60_000 });
    expect(await checkOf(logo)).toMatchObject({ outcome: "missing" });
    const res = await call("/api/system/preservation/fixity", "root");
    const listed = (res.json.failingFiles as { sha256: string; fileName: string | null }[]).find(
      (f) => f.sha256 === sha(logo),
    );
    expect(listed).toMatchObject({ fileName: null });
  });
});
