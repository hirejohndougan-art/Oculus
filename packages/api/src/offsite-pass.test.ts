// Off-site copies (S-594, D-781) against a stand-in S3 service on this
// machine (signatures and checksums checked) and the throwaway database:
// off until turned on; every file sent once, verified, with a PREMIS event;
// a large one in parts across runs; bags when asked; nothing removed off-site
// until a person asks; other bytes at a key, a changed file, a refused key, a
// folder that isn't ours and a copy gone since are each said; the secret is
// never given back. Every file, key and secret is invented.
import { createHash, randomBytes, randomUUID } from "node:crypto";
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { csrfTokenFor, type RecordId } from "@oculus/core";
import { loadSecretKeyring, sql } from "@oculus/db";
import { saveFixityCheck } from "@oculus/db/on-demand";
import { createService, openFileStore, type FileStore, type RecordService } from "@oculus/service";
import type { FastifyInstance } from "fastify";
import { actorOf } from "../../service/src/people.fixtures.js";
import { OCULUS_COOKIES } from "./cookies.js";
import {
  OFFSITE_MARKER,
  copyOffsite,
  offsiteAddressProblem,
  type OffsitePassOptions,
} from "./offsite-pass.js";
import { FakeS3, KEY_ID, SECRET } from "./second-bucket.fixtures.js";
import { buildServer } from "./server.js";
import { CSRF_HEADER, SITE_HEADER, staffApiRoutes } from "./staff-api.js";
import {
  fullSession,
  INC,
  makeAs,
  makeWorld,
  staleReauth,
  type World,
} from "./staff-api.fixtures.js";
import { SAME_ORIGIN, TEST_ENV } from "./test-server.fixtures.js";

let w: World;
let root: string;
let bagDir: string;
let store: FileStore;
let service: RecordService;
let app: FastifyInstance;
let asset: RecordId;
let install: string;
const s3 = new FakeS3();
const env = { OCULUS_OFFSITE_PRIVATE: "on" };
const keyring = loadSecretKeyring({ OCULUS_SECRET_KEY: randomBytes(32).toString("base64url") });
const tokens: Record<string, { token: string; sessionId: string }> = {};
const URL_BASE = "/api/system/preservation/offsite";

const sha = (b: Buffer) => createHash("sha256").update(b).digest("hex");
const ctx = () => ({ organizationId: w.a, actor: actorOf(w.root) });
const keyOf = (b: Buffer) => `offsite/${w.a}/sha256/${sha(b).slice(0, 2)}/${sha(b)}`;
const ONE = randomBytes(3000);
const TWO = randomBytes(1700);
/** Sent in parts (from 4 KiB here, 1 KiB parts). */
const BIG = randomBytes(5000);

async function version(): Promise<number> {
  const rows = await w.db.rows<{ version: number }>(
    sql`SELECT version FROM public.records WHERE organization_id = ${w.a}::uuid AND id = ${asset}::uuid`,
  );
  return rows[0]?.version ?? 1;
}

async function attach(body: Buffer, name: string): Promise<string> {
  const received = await store.receive(
    w.a,
    (async function* () {
      await Promise.resolve();
      yield body;
    })(),
  );
  if (!received.ok) throw new Error(received.code);
  const done = await service.attachFile(ctx(), asset, received.file, {
    name,
    expectedVersion: await version(),
  });
  if (!done.ok) throw new Error(JSON.stringify(done.issues));
  return done.value.file.id;
}

async function remove(id: string): Promise<void> {
  const gone = await service.removeFile(ctx(), asset, id, { expectedVersion: await version() });
  if (!gone.ok) throw new Error(JSON.stringify(gone.issues));
}

const problems: string[] = [];
const pass = (extra: Partial<OffsitePassOptions> = {}) => {
  problems.length = 0;
  return copyOffsite({
    db: w.db,
    store,
    keyring,
    env,
    installId: install,
    bagDir: () => bagDir,
    multipartFromBytes: 4096,
    partBytes: 1024,
    report: (p) => problems.push(p.errorCode),
    ...extra,
  });
};

async function copyRow(key: string) {
  const rows = await w.db.rows<{
    state: string;
    failure: string | null;
    done: number;
    sha256: string | null;
  }>(sql`
    SELECT state, failure, done_bytes::int AS done, sha256 FROM public.offsite_copies
    WHERE organization_id = ${w.a}::uuid AND object_key = ${key.slice("offsite/".length)}
    ORDER BY claimed_until DESC, copied_at DESC NULLS LAST LIMIT 1`);
  return rows[0];
}

/** The waits after failures are over. */
const retryNow = () =>
  w.db.execute(sql`UPDATE public.offsite_copies SET retry_at = NULL WHERE state = 'waiting'`);

async function call(method: "GET" | "POST" | "PUT", path: string, as: string, body?: unknown) {
  const token = tokens[as]?.token ?? "";
  const res = await app.inject({
    method,
    url: `${URL_BASE}${path}`,
    headers: {
      origin: SAME_ORIGIN.origin,
      [SITE_HEADER]: w.a1,
      cookie: `${OCULUS_COOKIES.session}=${token}`,
      [CSRF_HEADER]: csrfTokenFor(token) ?? "",
      ...(body === undefined ? {} : { "content-type": "application/json" }),
    },
    ...(body === undefined ? {} : { payload: JSON.stringify(body) }),
  });
  return { status: res.statusCode, text: res.body, json: res.json<Record<string, unknown>>() };
}

interface View {
  settings: Record<string, unknown> & { version: number };
  state: { problem: string | null; reachedAt: string | null };
  summary: Record<string, number> | null;
  files: { key: string; name: string | null; removalAsked: boolean }[];
  bags: { key: string; name: string }[];
  failing: { name: string | null; failure: string }[];
}
const view = async () => (await call("GET", "", "root")).json as unknown as View;

/** The settings saved as given over those saved now. */
async function save(change: Record<string, unknown>) {
  const now = await view();
  return call("PUT", "/settings", "root", {
    enabled: true,
    address: `http://127.0.0.1:${String(s3.port)}/copies/offsite`,
    region: "us-east-1",
    keyId: KEY_ID,
    bags: false,
    version: now.settings.version,
    ...change,
  });
}

beforeAll(async () => {
  await s3.start();
  w = await makeWorld();
  root = mkdtempSync(join(tmpdir(), "oculus-offsite-"));
  const filesDir = join(root, "files");
  bagDir = join(root, "bags");
  mkdirSync(filesDir, { mode: 0o700 });
  mkdirSync(bagDir, { mode: 0o700 });
  store = await openFileStore({ dir: filesDir });
  service = createService(w.db, { files: store });
  expect(await service.bindFileStore()).toEqual({ ok: true });
  install = (await store.readMarker())?.storeId ?? randomUUID();
  asset = (await makeAs(w, w.a, w.a1, {
    kind: "digital_asset",
    mediaType: "image/tiff",
    templateKey: "t-asset",
    fields: { rights: { uri: INC } },
    title: "An invented scan",
  })) as RecordId;
  app = await buildServer({
    env: TEST_ENV,
    routes: staffApiRoutes({
      db: w.db,
      service,
      files: store,
      log: () => undefined,
      offsite: { keyring, env },
    }),
  });
  tokens.root = await fullSession(w.db, w.root, w.a);
  tokens.stale = await fullSession(w.db, w.root, w.a);
  await staleReauth(w.db, tokens.stale.sessionId, 3600);
  tokens.cataloger = await fullSession(w.db, w.cataloger, w.a);
  await attach(ONE, "invented-one.tif");
  await attach(TWO, "invented-two.tif");
}, 120_000);

afterAll(async () => {
  await app.close();
  await s3.stop();
  await w.db.close();
  await w.testDb.drop();
  rmSync(root, { recursive: true, force: true });
});

describe("off-site copies (S-594)", () => {
  it("are off until a system manager turns them on, with a recent sign-in", async () => {
    expect(await pass()).toEqual({ copied: 0, removed: 0, checked: 0, failed: 0 });
    expect(s3.seen).toEqual([]);
    const first = await view();
    expect(first).toMatchObject({
      settings: { enabled: false, version: 0, bags: false, secretHint: "" },
      summary: null,
    });
    expect((await call("GET", "", "cataloger")).status).toBe(403);
    const put = {
      enabled: true,
      address: `http://127.0.0.1:${String(s3.port)}/copies/offsite`,
      region: "us-east-1",
      keyId: KEY_ID,
      secret: SECRET,
      bags: false,
      version: 0,
    };
    expect((await call("PUT", "/settings", "cataloger", put)).status).toBe(403);
    expect((await call("PUT", "/settings", "stale", put)).json.error).toBe(
      "reauthentication_required",
    );
    expect((await call("PUT", "/settings", "root", { ...put, extra: 1 })).status).toBe(422);
    const noSecret = await save({});
    expect([noSecret.status, noSecret.text.includes("Enter the access key's secret.")]).toEqual([
      422,
      true,
    ]);
    expect((await call("POST", "/check", "root", {})).json.error).toBe("offsite_not_set");
    // Saved off first: still nothing sent.
    expect((await save({ enabled: false, secret: SECRET })).status).toBe(200);
    expect(await pass()).toMatchObject({ copied: 0 });
    expect(s3.seen).toEqual([]);
  });

  it("checks the address as typed, and allows only public https ones by default", () => {
    const given = { region: "", keyId: KEY_ID, secret: SECRET };
    const of = (address: string, e = {}) => offsiteAddressProblem({ ...given, address }, e);
    expect(of("https://s3.example.org/bucket/folder")).toBeUndefined();
    expect(of("https://s3.example.org")).toBe("bad_address");
    expect(of("https://user:pw@s3.example.org/bucket")).toBe("bad_address");
    expect(of("http://s3.example.org/bucket")).toBe("not_https");
    expect(of("http://127.0.0.1:9000/bucket")).toBe("not_https");
    expect(of("http://127.0.0.1:9000/bucket", env)).toBeUndefined();
    expect(
      offsiteAddressProblem(
        { ...given, address: "https://s3.example.org/bucket/c", region: "A b" },
        {},
      ),
    ).toBe("bad_region");
  });

  it("never gives the secret back, and asks for it again with a new address", async () => {
    const got = await call("GET", "", "root");
    expect(got.text).not.toContain(SECRET);
    expect((got.json.settings as Record<string, unknown>).secretHint).toBe(SECRET.slice(-4));
    const [row] = await w.db.rows<{ sealed: Buffer }>(
      sql`SELECT secret_sealed AS sealed FROM public.offsite_settings`,
    );
    expect(row?.sealed.includes(Buffer.from(SECRET))).toBe(false);
    const moved = await save({ address: "https://elsewhere.example.org/bucket" });
    expect([moved.status, moved.text.includes("Enter the secret again")]).toEqual([422, true]);
    const stale = await save({ version: 0 });
    expect([stale.status, stale.json.error]).toEqual([409, "conflict"]);
  });

  it("sends every file once, checks what arrived, and records each copy", async () => {
    // Kept from before: the settings turned on without typing the secret again.
    expect((await save({ enabled: true })).status).toBe(200);
    expect((await call("POST", "/check", "root", {})).json).toEqual({ problem: null });
    // The check marked nothing.
    expect(s3.objects.size).toBe(0);
    expect(await pass()).toEqual({ copied: 2, removed: 0, checked: 0, failed: 0 });
    expect(problems).toEqual([]);
    expect(JSON.parse(s3.objects.get(`offsite/${OFFSITE_MARKER}`)?.body.toString() ?? "")).toEqual({
      organization: w.a,
      install,
    });
    for (const body of [ONE, TWO])
      expect(s3.objects.get(keyOf(body))?.body.equals(body)).toBe(true);
    const events = await w.db.rows<{ note: string }>(sql`
      SELECT note FROM public.file_preservation_events
      WHERE event_type = 'replication' AND agent = 'system:offsite-copy' AND outcome = 'success'`);
    expect(events).toHaveLength(2);
    expect(events[0]?.note).toContain("the same SHA-256");
    expect(await pass()).toEqual({ copied: 0, removed: 0, checked: 0, failed: 0 });
    const now = await view();
    expect(now.summary).toMatchObject({
      copied: 2,
      copiedBytes: 4700,
      waiting: 0,
      failing: 0,
      onlyOffsite: 0,
    });
    expect(now.state).toMatchObject({ problem: null });
    expect(now.state.reachedAt).not.toBeNull();
  });

  it("sends a large file in parts across runs, taking up where the last run got", async () => {
    await attach(BIG, "invented-big.tif");
    let clock = 1_000_000;
    let parts = 0;
    s3.onPart = () => {
      parts++;
      // After two parts this run's time is over.
      if (parts === 2) clock += 20_000;
    };
    const now = () => clock;
    expect(await pass({ now })).toMatchObject({ copied: 0, failed: 0 });
    expect(await copyRow(keyOf(BIG))).toMatchObject({ state: "sending", done: 2048 });
    expect(s3.objects.has(keyOf(BIG))).toBe(false);
    expect(await pass({ now })).toMatchObject({ copied: 1, failed: 0 });
    // Five parts in all: none was sent twice.
    expect(parts).toBe(5);
    expect(s3.objects.get(keyOf(BIG))?.body.equals(BIG)).toBe(true);
    expect(await copyRow(keyOf(BIG))).toMatchObject({ state: "copied", done: 0 });
    s3.onPart = undefined;
  });

  it("deletes nothing off-site when a file is removed here, until a person asks", async () => {
    const body = randomBytes(900);
    const id = await attach(body, "invented-withdrawn.tif");
    expect(await pass()).toMatchObject({ copied: 1 });
    await remove(id);
    expect(await pass()).toEqual({ copied: 0, removed: 0, checked: 0, failed: 0 });
    expect(s3.objects.has(keyOf(body))).toBe(true);
    const listed = await view();
    expect(listed.summary).toMatchObject({ onlyOffsite: 1, onlyOffsiteBytes: 900 });
    expect(listed.files).toMatchObject([{ name: "invented-withdrawn.tif", removalAsked: false }]);
    const key = listed.files[0]?.key ?? "";

    expect((await call("POST", "/removals", "cataloger", { copies: "files" })).status).toBe(403);
    expect((await call("POST", "/removals", "stale", { copies: "files" })).json.error).toBe(
      "reauthentication_required",
    );
    expect((await call("POST", "/removals", "root", { copies: "all" })).status).toBe(422);
    // A file still held here may not be asked for.
    const held = keyOf(ONE).slice("offsite/".length);
    expect((await call("POST", "/removals", "root", { copies: [held] })).json).toEqual({
      asked: 0,
    });
    expect((await call("POST", "/removals", "root", { copies: [key] })).json).toEqual({ asked: 1 });
    expect((await view()).files).toMatchObject([{ removalAsked: true }]);
    expect(await pass()).toMatchObject({ removed: 1 });
    expect(s3.objects.has(keyOf(body))).toBe(false);
    expect(s3.objects.has(keyOf(ONE))).toBe(true);
    expect((await view()).files).toEqual([]);
    const events = await w.db.rows<{ kind: string; copies: number | null; actor: string }>(sql`
      SELECT kind, copies, actor FROM public.offsite_events WHERE kind = 'removal_asked'`);
    expect(events).toEqual([{ kind: "removal_asked", copies: 1, actor: actorOf(w.root) }]);

    // Uploaded again: sent again. Asked for, then held again: kept.
    const again = await attach(body, "invented-back.tif");
    expect(await pass()).toMatchObject({ copied: 1 });
    await remove(again);
    expect((await view()).summary).toMatchObject({ onlyOffsite: 1 });
    expect((await call("POST", "/removals", "root", { copies: "files" })).json).toEqual({
      asked: 1,
    });
    await attach(body, "invented-kept.tif");
    expect(await pass()).toMatchObject({ removed: 0 });
    expect(s3.objects.has(keyOf(body))).toBe(true);
  });

  it("sends finished bags when asked, and keeps them off-site after they go here", async () => {
    const name = "oculus-bag-20261223T120000Z-0123abcd";
    const bag = randomBytes(6000);
    writeFileSync(join(bagDir, `${name}.tar`), bag);
    await w.db.execute(sql`
      INSERT INTO public.bag_exports (organization_id, id, scope, site_id, contents, name, state,
        asked_by, started_at, finished_at, bytes)
      VALUES (${w.a}::uuid, ${randomUUID()}::uuid, 'site', ${w.a1}::uuid, 'public', ${name}, 'done',
        ${actorOf(w.root)}, now(), now(), ${bag.length})`);
    expect(await pass()).toMatchObject({ copied: 0 });
    expect((await save({ bags: true })).status).toBe(200);
    expect(await pass()).toMatchObject({ copied: 1, failed: 0 });
    const key = `offsite/${w.a}/bags/${name}.tar`;
    expect(s3.objects.get(key)?.body.equals(bag)).toBe(true);
    // Its SHA-256 worked out as it was read.
    expect(await copyRow(key)).toMatchObject({ state: "copied", sha256: sha(bag) });
    rmSync(join(bagDir, `${name}.tar`));
    expect(await pass()).toMatchObject({ copied: 0, removed: 0, failed: 0 });
    const listed = (await view()).bags;
    expect(listed).toMatchObject([{ name: `${name}.tar` }]);
    expect((await call("POST", "/removals", "root", { copies: [listed[0]?.key] })).json).toEqual({
      asked: 1,
    });
    writeFileSync(join(bagDir, `${name}.tar`), bag);
    // Deleted by choice: never sent again.
    expect(await pass()).toMatchObject({ removed: 1, copied: 0 });
    expect(await pass()).toMatchObject({ removed: 0, copied: 0 });
    expect(s3.objects.has(key)).toBe(false);
  });

  it("reads a bag already there no longer than a copy may take, nor one of another size (S-1883)", async () => {
    const name = "oculus-bag-20261224T120000Z-0123abcd";
    const key = `offsite/${w.a}/bags/${name}.tar`;
    const bag = randomBytes(3_000_000);
    writeFileSync(join(bagDir, `${name}.tar`), bag);
    await w.db.execute(sql`
      INSERT INTO public.bag_exports (organization_id, id, scope, site_id, contents, name, state,
        asked_by, started_at, finished_at, bytes)
      VALUES (${w.a}::uuid, ${randomUUID()}::uuid, 'site', ${w.a1}::uuid, 'public', ${name}, 'done',
        ${actorOf(w.root)}, now(), now(), ${bag.length})`);
    // Sent whole by a run that ended before it could say so. This disk is slow.
    s3.objects.set(key, { body: bag, sha256: sha(bag) });
    let read = 0;
    const slow = async (work: () => Promise<unknown>) => {
      const { ReadStream } = await import("node:fs");
      const reader = ReadStream.prototype as unknown as {
        _read: (this: unknown, n: number) => void;
      };
      const own = reader._read;
      read = 0;
      reader._read = function (this: unknown, n: number) {
        read++;
        setTimeout(() => {
          own.call(this, n);
        }, 40);
      };
      try {
        await work();
      } finally {
        reader._read = own;
      }
    };
    await slow(() => pass({ maxCopyMs: 300 }));
    expect(problems).toEqual(["offsite_too_large"]);
    expect(await copyRow(key)).toMatchObject({ state: "waiting" });
    // Another size there is another file: known without reading this one.
    s3.objects.set(key, { body: randomBytes(20), sha256: undefined });
    await retryNow();
    await slow(() => pass());
    expect([problems, read]).toEqual([["offsite_occupied"], 0]);
    s3.objects.delete(key);
    await retryNow();
    expect(await pass()).toMatchObject({ copied: 1 });
  });

  it("leaves other bytes at a key as they are, and records the same bytes found there", async () => {
    const mine = randomBytes(500);
    const same = randomBytes(510);
    await attach(mine, "invented-occupied.tif");
    await attach(same, "invented-there-already.tif");
    s3.objects.set(keyOf(mine), { body: randomBytes(500), sha256: undefined });
    s3.objects.set(keyOf(same), { body: same, sha256: undefined });
    const theirs = s3.objects.get(keyOf(mine))?.body;
    expect(await pass()).toMatchObject({ copied: 1, failed: 1 });
    expect(problems).toEqual(["offsite_occupied"]);
    expect(s3.objects.get(keyOf(mine))?.body).toBe(theirs);
    // It waits before it is tried again, and is named on the screen.
    expect(await pass()).toMatchObject({ copied: 0, failed: 0 });
    expect((await view()).failing).toMatchObject([
      { name: "invented-occupied.tif", failure: "occupied" },
    ]);
    s3.objects.delete(keyOf(mine));
    await retryNow();
    expect(await pass()).toMatchObject({ copied: 1, failed: 0 });
    expect((await view()).failing).toEqual([]);
  });

  it("never sends a file that isn't what was uploaded, one infected, or one failing its check", async () => {
    const changed = randomBytes(610);
    const infected = randomBytes(620);
    const failing = randomBytes(630);
    await attach(changed, "invented-changed.tif");
    await attach(infected, "invented-infected.tif");
    await attach(failing, "invented-failing.tif");
    rmSync(store.pathFor(w.a, sha(changed)));
    writeFileSync(store.pathFor(w.a, sha(changed)), randomBytes(610), { mode: 0o600 });
    await w.db.execute(sql`
      INSERT INTO public.file_scans (organization_id, sha256, state)
      VALUES (${w.a}::uuid, ${sha(infected)}, 'pending') ON CONFLICT DO NOTHING`);
    await w.db.execute(sql`
      UPDATE public.file_scans SET state = 'infected', signature = 'Invented.Test',
        quarantined_at = now(), scanned_at = now(), next_attempt_at = NULL
      WHERE organization_id = ${w.a}::uuid AND sha256 = ${sha(infected)}`);
    await saveFixityCheck(w.db, w.a, sha(failing), "unreadable");
    expect(await pass()).toMatchObject({ copied: 0, failed: 1 });
    expect(problems).toEqual(["offsite_source_changed"]);
    for (const b of [changed, infected, failing]) expect(s3.objects.has(keyOf(b))).toBe(false);
    // The changed one is a failed fixity check too (D-544).
    const [check] = await w.db.rows<{ outcome: string }>(sql`
      SELECT outcome FROM public.file_fixity
      WHERE organization_id = ${w.a}::uuid AND sha256 = ${sha(changed)} AND location = 'primary'`);
    expect(check?.outcome).toBe("mismatch");
    expect((await view()).summary).toMatchObject({ waiting: 0, heldBack: 3 });
  });

  it("asks about old copies again, without downloading them, and sends a lost one again", async () => {
    await w.db.execute(sql`
      UPDATE public.offsite_copies SET checked_at = now() - interval '91 days'
      WHERE object_key = ${keyOf(ONE).slice("offsite/".length)}`);
    s3.seen.length = 0;
    expect(await pass()).toMatchObject({ checked: 1, failed: 0 });
    expect(s3.seen.filter((r) => r.path.includes(sha(ONE))).map((r) => r.method)).toEqual(["HEAD"]);
    await w.db.execute(sql`
      UPDATE public.offsite_copies SET checked_at = now() - interval '91 days'
      WHERE object_key = ${keyOf(ONE).slice("offsite/".length)}`);
    s3.objects.delete(keyOf(ONE));
    expect(await pass()).toMatchObject({ checked: 1, failed: 1 });
    expect(problems).toEqual(["offsite_copy_missing"]);
    expect(await pass()).toMatchObject({ copied: 1 });
    expect(s3.objects.get(keyOf(ONE))?.body.equals(ONE)).toBe(true);
  });

  it("says when the storage refuses the key, and goes on once it is right", async () => {
    const more = randomBytes(710);
    await attach(more, "invented-more.tif");
    expect((await save({ secret: "a-wrong-fake-secret-000" })).status).toBe(200);
    expect((await call("POST", "/check", "root", {})).json).toEqual({ problem: "refused" });
    expect(await pass()).toMatchObject({ copied: 0 });
    expect(problems).toEqual(["offsite_refused"]);
    expect((await view()).state.problem).toBe("refused");
    expect((await save({ secret: SECRET })).status).toBe(200);
    expect(await pass()).toMatchObject({ copied: 1 });
    expect((await view()).state.problem).toBeNull();
  });

  it("fills only its own folder: not another organization's, install's, a full or an unmarked one", async () => {
    const mark = `offsite/${OFFSITE_MARKER}`;
    const kept = s3.objects.get(mark);
    if (kept === undefined) throw new Error("no mark");
    const marked = (organization: string, by: string) => {
      const body = Buffer.from(JSON.stringify({ organization, install: by }));
      s3.objects.set(mark, { body, sha256: undefined });
    };
    marked(w.b, install);
    await pass();
    expect(problems).toEqual(["offsite_other_organization"]);
    // Another install of this organization's: only when a person says so.
    marked(w.a, randomUUID());
    await pass();
    expect(problems).toEqual(["offsite_other_install"]);
    expect((await view()).state.problem).toBe("other_install");
    expect((await save({ takeOver: true })).status).toBe(200);
    await pass();
    expect(problems).toEqual([]);
    expect(JSON.parse(s3.objects.get(mark)?.body.toString() ?? "")).toEqual({
      organization: w.a,
      install,
    });
    const [flag] = await w.db.rows<{ take: boolean }>(
      sql`SELECT take_over AS take FROM public.offsite_settings`,
    );
    expect(flag?.take).toBe(false);
    s3.objects.delete(mark);
    await pass();
    expect(problems).toEqual(["offsite_mark_lost"]);
    s3.objects.set(mark, kept);

    // A new address is another storage: a folder that holds other files is refused.
    s3.objects.set("full/theirs.txt", { body: Buffer.from("theirs"), sha256: undefined });
    const at = (folder: string) => `http://127.0.0.1:${String(s3.port)}/copies/${folder}`;
    expect((await save({ address: at("full"), secret: SECRET })).status).toBe(200);
    await pass();
    expect(problems).toEqual(["offsite_not_empty"]);
    // An empty one is filled from the start; the old copies are left where they are.
    expect((await save({ address: at("fresh"), secret: SECRET })).status).toBe(200);
    const done = await pass();
    expect(done.copied).toBeGreaterThan(5);
    expect(s3.objects.has(`fresh/${keyOf(ONE).slice("offsite/".length)}`)).toBe(true);
    expect(s3.objects.has(keyOf(ONE))).toBe(true);
  });

  it("refuses a private address without the operator's leave, before asking it anything", async () => {
    s3.seen.length = 0;
    await w.db.execute(sql`
      UPDATE public.offsite_settings
      SET address = ${`https://127.0.0.1:${String(s3.port)}/copies/offsite`}`);
    await pass({ env: {} });
    expect(problems).toEqual(["offsite_private_address"]);
    expect(s3.seen).toEqual([]);
  });
});
