// A digital asset's files in a sync between two installs (T-162c4a, D-490).
// Two organizations of one test database stand for two installs, as in
// sync-runner.test.ts: "here" (A) runs the link, "there" (B) answers through
// its own sync routes, reached through transports that hand each request to
// B's staff server (no network). Files travel by SHA-256: a new asset's file
// is sent with it, a file added there is fetched, a file taken off here is
// taken off there, a copy whose file didn't arrive is left part-way and
// finished by the next run (never held as a conflict), and bytes that aren't
// the content named are refused. Every file, name and install is invented.
import { createHash, randomBytes } from "node:crypto";
import { existsSync, mkdirSync, mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { Readable } from "node:stream";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { newRecordId, type OrganizationId, type RecordId, type SiteId } from "@oculus/core";
import {
  insertTemplateVersion,
  loadSecretKeyring,
  saveTerm,
  sql,
  type SecretKeyring,
} from "@oculus/db";
import { listSyncConflicts, sealSecret } from "@oculus/db/on-demand";
import { openFileStore, type FileStore } from "@oculus/service";
import type { FastifyInstance } from "fastify";
import { FAKE_TEST_SECRET_KEY } from "../../db/src/second-factor.fixtures.js";
import { buildServer } from "./server.js";
import { staffApiRoutes } from "./staff-api.js";
import {
  INC,
  actorOf,
  makeAs,
  makeObject,
  makeWorld,
  ok,
  type World,
  field,
} from "./staff-api.fixtures.js";
import { runDueSync } from "./sync-runner.js";
import {
  SyncTransportError,
  type SyncFileTransport,
  type SyncTransport,
} from "./sync-transport.js";
import { TEST_ENV } from "./test-server.fixtures.js";

const THERE = "https://there.example.org/oculus";
const ENV = { OCULUS_SYNC_HOSTS: "there.example.org" };

let w: World;
let staff: FastifyInstance;
let keyring: SecretKeyring;
let store: FileStore;
let filesDir: string;
let asset = "";
let setHere = "";
let secretThere = "";
let linkId = "";
/** Fetches of a file from there that fail, for the part-way copy. */
let failGets = 0;
/** Fetches whose bytes stop half-way, and sends the line drops (S-1830). */
let breakGets = 0;
let breakPuts = 0;
/** What the other install answers instead, by request (S-1830); undefined lets it through. */
let instead: ((line: string) => SyncTransportError | number | undefined) | undefined;
const asked: string[] = [];

const at = (org: OrganizationId, siteId: SiteId) => ({
  organizationId: org,
  actor: actorOf(w.root),
  siteId,
});

/** Bytes sniffed as a PNG: its signature, then filler. */
const png = (): Buffer =>
  Buffer.concat([Buffer.from("89504e470d0a1a0a0000000d49484452", "hex"), randomBytes(300)]);
const sha = (b: Buffer) => createHash("sha256").update(b).digest("hex");

const path = (url: URL) => `${url.pathname.slice("/oculus".length)}${url.search}`;

const transport: SyncTransport = async (method, url, headers, body) => {
  expect(url.host).toBe("there.example.org");
  asked.push(`${method} ${url.pathname.slice("/oculus".length)}`);
  const other = instead?.(`${method} ${path(url)}`);
  if (typeof other === "number") return { status: other, json: { error: "rate_limited" } };
  if (other !== undefined) throw other;
  const res = await staff.inject({
    method,
    url: path(url),
    headers: { ...headers, ...(body === undefined ? {} : { "content-type": "application/json" }) },
    ...(body === undefined ? {} : { payload: JSON.stringify(body) }),
  });
  let json: unknown;
  try {
    json = res.body === "" ? undefined : JSON.parse(res.body);
  } catch {
    json = undefined;
  }
  return { status: res.statusCode, json };
};

async function readAll(stream: Readable): Promise<Buffer> {
  const parts: Buffer[] = [];
  for await (const chunk of stream) parts.push(Buffer.from(chunk as Uint8Array));
  return Buffer.concat(parts);
}

const fileTransport: SyncFileTransport = {
  async get(url, headers) {
    expect(url.host).toBe("there.example.org");
    asked.push(`GET ${url.pathname.slice("/oculus".length)}`);
    if (failGets > 0) {
      failGets--;
      return { status: 503 };
    }
    const res = await staff.inject({ method: "GET", url: path(url), headers: { ...headers } });
    if (res.statusCode !== 200) return { status: res.statusCode };
    const bytes = res.rawPayload;
    if (breakGets > 0) {
      breakGets--;
      return {
        status: 200,
        chunks: (async function* () {
          yield await Promise.resolve(new Uint8Array(bytes.subarray(0, 20)));
          throw new SyncTransportError("timeout");
        })(),
      };
    }
    return {
      status: 200,
      chunks: Readable.from([new Uint8Array(bytes)]),
    };
  },
  async put(url, headers, body, size) {
    expect(url.host).toBe("there.example.org");
    asked.push(`PUT ${url.pathname.slice("/oculus".length)}`);
    const bytes = await readAll(body());
    expect(bytes.length).toBe(size);
    if (breakPuts > 0) {
      breakPuts--;
      throw new SyncTransportError("unreachable");
    }
    const other = instead?.(`PUT ${path(url)}`);
    if (typeof other === "number") return { status: other, json: { error: "rate_limited" } };
    const res = await staff.inject({
      method: "PUT",
      url: path(url),
      headers: {
        ...headers,
        "content-type": "application/octet-stream",
        "content-length": String(size),
      },
      payload: bytes,
    });
    let json: unknown;
    try {
      json = JSON.parse(res.body);
    } catch {
      json = undefined;
    }
    return { status: res.statusCode, json };
  },
};

const deps = () => ({
  db: w.db,
  service: w.service,
  keyring,
  env: ENV,
  transport,
  fileTransport,
  files: store,
});

async function run() {
  await w.db.execute(sql`
    UPDATE public.sync_links SET next_run_at = clock_timestamp() - interval '1 second'
    WHERE id = ${linkId}::uuid`);
  const done = await runDueSync(deps());
  expect(done?.linkId).toBe(linkId);
  return done?.report;
}

/** Attaches bytes to an asset as a person would (the ordinary attach). */
async function attach(org: OrganizationId, site: SiteId, id: string, bytes: Buffer, name: string) {
  const now = ok(await w.service.readRecord(at(org, site), id as RecordId));
  const check = ok(
    await w.service.mayAttachFile(at(org, site), id as RecordId, {
      expectedVersion: now.version,
    }),
  );
  const received = await store.receive(org, Readable.from([new Uint8Array(bytes)]), {
    usedBytes: check.usedBytes,
    maxBytes: check.maxFileBytes,
  });
  if (!received.ok) throw new Error(received.code);
  return ok(
    await w.service.attachFile(at(org, site), id as RecordId, received.file, {
      expectedVersion: now.version,
      name,
    }),
  ).file;
}

async function filesOf(org: OrganizationId, site: SiteId, id: string) {
  const listed = await w.service.listFiles(at(org, site), id as RecordId);
  if (!listed.ok) return [];
  return listed.value
    .map((f) => ({ sha256: f.sha256, name: f.name }))
    .sort((a, b) => (a.sha256 < b.sha256 ? -1 : 1));
}

async function partials() {
  return w.db.rows<{ record_id: string; side: string }>(sql`
    SELECT record_id::text, side FROM public.sync_partial_copies WHERE link_id = ${linkId}::uuid`);
}

/** The records of the set here. */
async function setIds(): Promise<string[]> {
  const [row] = await w.db.rows<{ definition: { recordIds: string[] } }>(sql`
    SELECT definition FROM public.record_sets WHERE id = ${setHere}::uuid`);
  return row?.definition.recordIds ?? [];
}

const first = png();
const second = png();
const third = png();

beforeAll(async () => {
  filesDir = mkdtempSync(join(tmpdir(), "oculus-sync-files-"));
  store = await openFileStore({ dir: filesDir, maxFileBytes: 1024 * 1024 });
  w = await makeWorld({ files: store });
  expect(await w.service.bindFileStore()).toEqual({ ok: true });
  keyring = loadSecretKeyring({ OCULUS_SECRET_KEY: FAKE_TEST_SECRET_KEY });
  staff = await buildServer({
    env: TEST_ENV,
    routes: staffApiRoutes({
      db: w.db,
      service: w.service,
      files: store,
      log: () => undefined,
      syncLinks: { keyring, env: ENV },
    }),
  });
  asset = await makeAs(w, w.a, w.a1, {
    kind: "digital_asset",
    mediaType: "image/png",
    title: "An invented ferry photograph",
    templateKey: "t-asset",
    fields: { rights: { uri: INC } },
  });
  await attach(w.a, w.a1, asset, first, "ferry.png");
  setHere = newRecordId();
  ok(
    await w.service.saveRecordSet(at(w.a, w.a1), setHere, {
      name: "Invented shared photographs",
      shared: false,
      contents: { recordIds: [asset] },
      expectedVersion: 0,
    }),
  );
  const keyHere = ok(
    await w.service.makeSyncKey(at(w.a, w.a1), {
      name: "Invented library's link",
      setId: setHere,
      confirm: true,
    }),
  ).key.id;
  const seed = (await makeObject(w, w.b, w.b1, "An invented library seed")).id;
  const setThere = newRecordId();
  ok(
    await w.service.saveRecordSet(at(w.b, w.b1), setThere, {
      name: "Invented partner set",
      shared: false,
      contents: { recordIds: [seed] },
      expectedVersion: 0,
    }),
  );
  secretThere = ok(
    await w.service.makeSyncKey(at(w.b, w.b1), {
      name: "Invented archive",
      setId: setThere,
      confirm: true,
    }),
  ).secret;
  linkId = ok(
    await w.service.makeSyncLink(
      at(w.a, w.a1),
      {
        name: "Invented library",
        url: THERE,
        remoteKey: secretThere,
        syncKeyId: keyHere,
        direction: "both",
        everyMinutes: 60,
        confirm: true,
      },
      (secret, bound) => sealSecret(keyring, Buffer.from(secret, "utf8"), bound),
    ),
  ).id;
}, 120_000);

afterAll(async () => {
  await staff.close();
  await w.db.close();
  await w.testDb.drop();
  rmSync(filesDir, { recursive: true, force: true });
});

describe("a digital asset's files in a sync (T-162c4a, D-490)", () => {
  it("lists an asset's files in what travels, by content hash", async () => {
    const res = await staff.inject({
      method: "GET",
      url: "/api/sync/contents?ids=" + asset,
      headers: { "x-oculus-sync-key": "os_" + "A".repeat(43) },
    });
    // Another install's key: no such key here.
    expect(res.statusCode).toBe(401);
    const mine = ok(
      await w.service.syncRecordContents({ organizationId: w.a, actor: actorOf(w.root) }, setHere, [
        asset,
      ]),
    );
    expect(mine.records[0]?.content.files).toEqual([
      { sha256: sha(first), size: first.length, name: "ferry.png" },
    ]);
  });

  it("sends a new asset's file with it, and then has nothing to do", async () => {
    asked.length = 0;
    const report = await run();
    expect(report).toMatchObject({ pushed: 1, conflicts: 0, failed: 0 });
    expect(asked).toContain(`PUT /api/sync/records/${asset}/files/${sha(first)}`);
    expect(await filesOf(w.b, w.b1, asset)).toEqual([{ sha256: sha(first), name: "ferry.png" }]);
    expect(await partials()).toEqual([]);
    const again = await run();
    expect(again).toMatchObject({ pulled: 0, pushed: 0, conflicts: 0, failed: 0 });
  });

  it("fetches a file added there, attached here by the ordinary attach", async () => {
    await attach(w.b, w.b1, asset, second, "ferry-back.png");
    asked.length = 0;
    const report = await run();
    expect(report).toMatchObject({ pulled: 1, conflicts: 0, failed: 0 });
    expect(asked).toContain(`GET /api/sync/records/${asset}/files/${sha(second)}`);
    expect(await filesOf(w.a, w.a1, asset)).toEqual(await filesOf(w.b, w.b1, asset));
    expect((await filesOf(w.a, w.a1, asset)).length).toBe(2);
    expect((await run())?.pulled).toBe(0);
  });

  it("takes off there a file taken off here", async () => {
    const listed = ok(await w.service.listFiles(at(w.a, w.a1), asset as RecordId));
    const back = listed.find((f) => f.sha256 === sha(second));
    const now = ok(await w.service.readRecord(at(w.a, w.a1), asset as RecordId));
    ok(
      await w.service.removeFile(at(w.a, w.a1), asset as RecordId, back?.id ?? "", {
        expectedVersion: now.version,
      }),
    );
    const report = await run();
    expect(report).toMatchObject({ pushed: 1, conflicts: 0, failed: 0 });
    expect(await filesOf(w.b, w.b1, asset)).toEqual([{ sha256: sha(first), name: "ferry.png" }]);
  });

  it("leaves a copy part-way when a file doesn't arrive, and finishes it next run", async () => {
    await attach(w.b, w.b1, asset, third, "ferry-deck.png");
    failGets = 1;
    const report = await run();
    expect(report).toMatchObject({ pulled: 1, conflicts: 0, failed: 1 });
    expect(await partials()).toEqual([{ record_id: asset, side: "here" }]);
    expect(await listSyncConflicts(w.db, w.a, linkId)).toEqual([]);
    expect((await filesOf(w.a, w.a1, asset)).length).toBe(1);
    // Next run: taken as agreed on what was left here, so the copy finishes.
    const next = await run();
    expect(next).toMatchObject({ pulled: 1, conflicts: 0, failed: 0 });
    expect(await filesOf(w.a, w.a1, asset)).toEqual(await filesOf(w.b, w.b1, asset));
    expect(await partials()).toEqual([]);
    expect((await run())?.pulled).toBe(0);
  });

  it("finishes next run a copy whose bytes stopped half-way, either way (S-1830)", async () => {
    const [bow, mast] = [png(), png()];
    await attach(w.b, w.b1, asset, bow, "ferry-bow.png");
    breakGets = 1;
    expect(await run()).toMatchObject({ pulled: 1, conflicts: 0, failed: 1 });
    expect(await partials()).toEqual([{ record_id: asset, side: "here" }]);
    expect(await run()).toMatchObject({ pulled: 1, conflicts: 0, failed: 0 });
    await attach(w.a, w.a1, asset, mast, "ferry-mast.png");
    breakPuts = 1;
    expect(await run()).toMatchObject({ pushed: 1, conflicts: 0, failed: 1 });
    expect(await partials()).toEqual([{ record_id: asset, side: "there" }]);
    expect(await run()).toMatchObject({ pushed: 1, conflicts: 0, failed: 0 });
    expect(await filesOf(w.b, w.b1, asset)).toEqual(await filesOf(w.a, w.a1, asset));
    expect(await partials()).toEqual([]);
  });

  it("keeps what it did when the line drops later in the run (S-1830)", async () => {
    await attach(w.b, w.b1, asset, png(), "ferry-wheel.png");
    const [setRow] = await w.db.rows<{ version: number }>(sql`
      SELECT version FROM public.record_sets WHERE id = ${setHere}::uuid`);
    const added = (await makeObject(w, w.a, w.a1, "An invented ticket stub")).id;
    ok(
      await w.service.saveRecordSet(at(w.a, w.a1), setHere, {
        name: "Invented shared photographs",
        shared: false,
        contents: { recordIds: [...(await setIds()), added] },
        expectedVersion: setRow?.version,
      }),
    );
    // The pulled copy's file doesn't come, then the pushed one finds no line.
    failGets = 1;
    instead = (line) =>
      line === `PUT /api/sync/records/${added}` ? new SyncTransportError("unreachable") : undefined;
    expect(await run()).toMatchObject({ pulled: 1, pushed: 0, failed: 2, stopped: "unreachable" });
    expect(await partials()).toEqual([{ record_id: asset, side: "here" }]);
    // A copy that can never be sent is left out after three runs.
    await run();
    await run();
    expect(await run()).toMatchObject({ pushed: 0, skipped: 1, conflicts: 0, failed: 0 });
    instead = undefined;
    await w.db.execute(sql`DELETE FROM public.sync_failures WHERE link_id = ${linkId}::uuid`);
    expect(await run()).toMatchObject({ pushed: 1, conflicts: 0, failed: 0 });
    expect(await filesOf(w.a, w.a1, asset)).toEqual(await filesOf(w.b, w.b1, asset));
  });

  it("waits, without a failure, when the other install asks it to slow down (S-1830)", async () => {
    await attach(w.a, w.a1, asset, png(), "ferry-stack.png");
    instead = (line) => (/^PUT .*\/files\//.test(line) ? 429 : undefined);
    expect(await run()).toMatchObject({ pushed: 1, conflicts: 0, failed: 0 });
    const [link] = await w.db.rows<{ last_outcome: string }>(sql`
      SELECT last_outcome FROM public.sync_links WHERE id = ${linkId}::uuid`);
    expect(link?.last_outcome).toBe("more");
    instead = (line) => (line.startsWith("PUT ") ? 429 : undefined);
    expect(await run()).toMatchObject({ pushed: 0, conflicts: 0, failed: 0 });
    instead = undefined;
    expect(await run()).toMatchObject({ pushed: 1, conflicts: 0, failed: 0 });
    expect(await filesOf(w.b, w.b1, asset)).toEqual(await filesOf(w.a, w.a1, asset));
  });

  it("asks again in halves when a reply is too large to read (S-1830)", async () => {
    const ids = await setIds();
    for (const id of ids) {
      const now = ok(await w.service.readRecord(at(w.b, w.b1), id as RecordId));
      ok(
        await w.service.updateRecord(
          at(w.b, w.b1),
          id as RecordId,
          { ...now.record, title: `${now.record.title}, retold there` },
          { expectedVersion: now.version },
        ),
      );
    }
    instead = (line) =>
      line.startsWith("GET /api/sync/contents") && line.includes(",")
        ? new SyncTransportError("reply_too_large")
        : undefined;
    expect(ids.length).toBeGreaterThan(1);
    expect(await run()).toMatchObject({ pulled: ids.length, conflicts: 0, failed: 0 });
    instead = undefined;
  });

  it("leaves the saved public pages alone when nothing here changed (S-1830)", async () => {
    const web = mkdtempSync(join(tmpdir(), "oculus-sync-web-"));
    const card = join(web, "oculus-cache", "archives", "card");
    mkdirSync(card, { recursive: true });
    await w.db.execute(sql`
      UPDATE public.sync_links SET next_run_at = clock_timestamp() - interval '1 second'
      WHERE id = ${linkId}::uuid`);
    const done = await runDueSync({ ...deps(), env: { ...ENV, OCULUS_WEB_DIR: web } });
    expect(done?.report).toMatchObject({ pulled: 0, pushed: 0, failed: 0 });
    expect(existsSync(card)).toBe(true);
    rmSync(web, { recursive: true, force: true });
  });

  it("forgets a part-way copy when the receiver changed meanwhile: a conflict", async () => {
    const extra = png();
    await attach(w.b, w.b1, asset, extra, "ferry-stern.png");
    failGets = 1;
    expect((await run())?.failed).toBe(1);
    expect((await partials()).length).toBe(1);
    // A person here changes the record before the next run.
    const now = ok(await w.service.readRecord(at(w.a, w.a1), asset as RecordId));
    ok(
      await w.service.updateRecord(
        at(w.a, w.a1),
        asset as RecordId,
        { ...now.record, title: "An invented ferry photograph, retitled here" },
        { expectedVersion: now.version },
      ),
    );
    const report = await run();
    expect(report?.conflicts).toBe(1);
    expect(await partials()).toEqual([]);
  });

  it("refuses bytes that aren't the content named, and reads only the set's files", async () => {
    const wrong = png();
    const named = sha(png());
    const put = await staff.inject({
      method: "PUT",
      url: `/api/sync/records/${asset}/files/${named}`,
      headers: {
        "x-oculus-sync-key": secretThere,
        "content-type": "application/octet-stream",
        "content-length": String(wrong.length),
        "x-oculus-file-name": "wrong.png",
      },
      payload: wrong,
    });
    expect(put.statusCode).toBe(409);
    expect((JSON.parse(put.body) as { error?: string }).error).toBe("hash_differs");
    const absent = await staff.inject({
      method: "GET",
      url: `/api/sync/records/${asset}/files/${named}`,
      headers: { "x-oculus-sync-key": secretThere },
    });
    expect(absent.statusCode).toBe(404);
    const present = await staff.inject({
      method: "GET",
      url: `/api/sync/records/${asset}/files/${sha(first)}`,
      headers: { "x-oculus-sync-key": secretThere },
    });
    expect(present.statusCode).toBe(200);
    expect(sha(present.rawPayload)).toBe(sha(first));
    const keyless = await staff.inject({
      method: "GET",
      url: `/api/sync/records/${asset}/files/${sha(first)}`,
    });
    expect(keyless.statusCode).toBe(401);
    // A record outside the key's set: as one that isn't there.
    const outside = (await makeObject(w, w.b, w.b1, "An invented outsider")).id;
    const notInSet = await staff.inject({
      method: "GET",
      url: `/api/sync/records/${outside}/files/${sha(first)}`,
      headers: { "x-oculus-sync-key": secretThere },
    });
    expect(notInSet.statusCode).toBe(404);
  });
});

describe("stored terms beside a copy, by ID (T-162c4b, D-491)", () => {
  const RAILROADS = {
    label: "Railroads",
    vocabulary: "lcsh",
    uri: "http://id.loc.gov/authorities/subjects/sh85110870",
  };
  const FERRIES = { label: "Invented ferries", vocabulary: "local" };

  async function storedTerms(org: OrganizationId) {
    return w.db.rows<{ id: string; label: string }>(sql`
      SELECT id::text, label FROM public.terms WHERE organization_id = ${org}::uuid ORDER BY label`);
  }

  it("adds there the stored terms a copied record uses, under the same IDs, and no others", async () => {
    for (const org of [w.a, w.b]) {
      ok(
        await insertTemplateVersion(w.db, {
          key: "t-subjects",
          organizationId: org,
          label: "Subjects",
          appliesTo: ["object"],
          fields: [
            field("rights", "rights"),
            field("subjects", "controlled_term", { repeatable: true }),
          ],
        }),
      );
    }
    const railroads = ok(
      await w.db.transaction((tx) => saveTerm(tx, { organizationId: w.a, term: RAILROADS })),
    );
    // Stored here but not used by the record: never sent.
    ok(await w.db.transaction((tx) => saveTerm(tx, { organizationId: w.a, term: FERRIES })));
    const subject = await makeAs(w, w.a, w.a1, {
      kind: "object",
      title: "An invented timetable",
      templateKey: "t-subjects",
      fields: { rights: { uri: INC }, subjects: [RAILROADS] },
    });
    const [set] = await w.db.rows<{ version: number }>(sql`
      SELECT version FROM public.record_sets WHERE id = ${setHere}::uuid`);
    ok(
      await w.service.saveRecordSet(at(w.a, w.a1), setHere, {
        name: "Invented shared photographs",
        shared: false,
        contents: { recordIds: [asset, subject] },
        expectedVersion: set?.version,
      }),
    );
    const report = await run();
    expect(report?.pushed).toBeGreaterThanOrEqual(1);
    expect(await storedTerms(w.b)).toEqual([{ id: railroads.id, label: "Railroads" }]);
    // Already stored there: nothing changes, nothing is stored twice.
    expect((await run())?.failed).toBe(0);
    expect(await storedTerms(w.b)).toEqual([{ id: railroads.id, label: "Railroads" }]);
  });

  it("refuses terms that aren't stored terms, and ignores ones the record doesn't use", async () => {
    const [one] = await w.db.rows<{ id: string }>(sql`
      SELECT r.id::text FROM public.records r
      WHERE r.organization_id = ${w.b}::uuid AND r.title = 'An invented timetable'`);
    const id = one?.id ?? "";
    const now = ok(await w.service.readRecord(at(w.b, w.b1), id as RecordId));
    const copy = (terms: unknown) => ({
      copy: {
        version: now.version,
        content: { ...now.record, organizationId: undefined, siteId: undefined },
        terms,
      },
    });
    const put = (body: unknown) =>
      staff.inject({
        method: "PUT",
        url: `/api/sync/records/${id}`,
        headers: { "x-oculus-sync-key": secretThere, "content-type": "application/json" },
        payload: JSON.stringify(body),
      });
    const bad = await put(copy([{ id: "not-a-uuid", term: FERRIES }]));
    expect(bad.statusCode).toBe(422);
    expect(bad.body).toContain("invalid_copy");
    const unused = await put(copy([{ id: newRecordId(), term: FERRIES }]));
    expect(unused.statusCode).toBe(200);
    expect((await storedTerms(w.b)).map((t) => t.label)).toEqual(["Railroads"]);
  });
});
