// Preservation copies (T-144b4, D-546): the background pass makes a baseline
// TIFF of a record file whose image format the format pass found at risk,
// places it in the files store as any file is placed (counted, scanned,
// fixity-checked, kept from the purge), records a PREMIS "migration" in the
// original's history, never changes the original, and lets the copy go when
// no record file holds the original any more. Originals it can't copy wait
// with why. Staff who may list the file's record download the copy; nobody
// else learns it exists. Against a fresh migrated database and a throwaway
// files folder (never OCULUS_FILES_DIR). Every file and person is invented.
import { createHash, randomBytes } from "node:crypto";
import { mkdtempSync, readFileSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { csrfTokenFor, type RecordId } from "@oculus/core";
import { queueScan, recordScanResult, sql } from "@oculus/db";
import { contentsDueForFixity, contentsToCopy, fileHistory } from "@oculus/db/on-demand";
import { createService, openFileStore, type FileStore, type RecordService } from "@oculus/service";
import type { FastifyInstance } from "fastify";
import { COPY_FIXTURES } from "../../service/src/preservation-images.fixtures.js";
import { actorOf } from "../../service/src/people.fixtures.js";
import { OCULUS_COOKIES } from "./cookies.js";
import { identifyWaitingFormats } from "./format-pass.js";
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
const tokens: Record<string, string> = {};

const sha = (b: Uint8Array) => createHash("sha256").update(b).digest("hex");
const ctx = () => ({ organizationId: w.a, actor: actorOf(w.root) });
const fixture = (name: string): Buffer =>
  Buffer.from(COPY_FIXTURES.find((f) => f.name === name)?.base64 ?? "", "base64");

const BMP = fixture("rle8.bmp");
const PSD = fixture("psdgray.psd");
// An invented HEIF: its box header only (at risk, and Oculus can't read it).
const HEIC = Buffer.concat([
  Buffer.from([0, 0, 0, 24]),
  Buffer.from("ftypheic\0\0\0\0mif1heic", "latin1"),
  randomBytes(200),
]);
// A bitmap whose header is right and whose pixels are cut short.
const BROKEN = Buffer.from(BMP.subarray(0, 1080));

async function version(id: RecordId): Promise<number> {
  const rows = await w.db.rows<{ version: number }>(
    sql`SELECT version FROM public.records WHERE organization_id = ${w.a}::uuid AND id = ${id}::uuid`,
  );
  return rows[0]?.version ?? 1;
}

async function attach(body: Buffer, name: string, to: RecordId = asset): Promise<string> {
  const received = await store.receive(
    w.a,
    (async function* () {
      await Promise.resolve();
      yield body;
    })(),
  );
  if (!received.ok) throw new Error(received.code);
  const done = await service.attachFile(ctx(), to, received.file, {
    name,
    expectedVersion: await version(to),
  });
  if (!done.ok) throw new Error(JSON.stringify(done.issues));
  const rows = await w.db.rows<{ id: string }>(sql`
    SELECT id::text AS id FROM public.stored_files
    WHERE organization_id = ${w.a}::uuid AND record_id = ${to}::uuid AND sha256 = ${sha(body)}`);
  return rows[0]?.id ?? "";
}

async function copyOf(body: Buffer) {
  const rows = await w.db.rows<{
    sha256: string;
    byte_size: string;
    width: number;
    height: number;
  }>(sql`
    SELECT sha256, byte_size::text, width, height FROM public.preservation_copies
    WHERE organization_id = ${w.a}::uuid AND source_sha256 = ${sha(body)}`);
  return rows[0];
}

async function waitOf(body: Buffer) {
  const rows = await w.db.rows<{ reason: string; copier: string }>(sql`
    SELECT reason, copier FROM public.preservation_copy_waits
    WHERE organization_id = ${w.a}::uuid AND source_sha256 = ${sha(body)}`);
  return rows[0];
}

async function call(url: string, as: string, site = w.a1) {
  const token = tokens[as] ?? "";
  return await app.inject({
    method: "GET",
    url,
    headers: {
      origin: SAME_ORIGIN.origin,
      [SITE_HEADER]: site,
      cookie: `${OCULUS_COOKIES.session}=${token}`,
      [CSRF_HEADER]: csrfTokenFor(token) ?? "",
    },
  });
}

let bmpFile: string;
let psdFile: string;

beforeAll(async () => {
  w = await makeWorld();
  dir = mkdtempSync(join(tmpdir(), "oculus-copies-"));
  store = await openFileStore({ dir });
  service = createService(w.db, { files: store });
  expect(await service.bindFileStore()).toEqual({ ok: true });
  asset = (await makeAs(w, w.a, w.a1, {
    kind: "digital_asset",
    mediaType: "image/bmp",
    templateKey: "t-asset",
    fields: { rights: { uri: INC } },
    title: "An invented scan",
  })) as RecordId;
  app = await buildServer({
    env: TEST_ENV,
    routes: staffApiRoutes({ db: w.db, service, log: () => undefined }),
  });
  tokens.root = (await fullSession(w.db, w.root, w.a)).token;
  tokens.stranger = (await fullSession(w.db, w.stranger, w.b)).token;
  tokens.other = (await fullSession(w.db, w.other, w.a)).token;
  bmpFile = await attach(BMP, "invented scan.bmp");
  psdFile = await attach(PSD, "invented poster.psd");
  await attach(HEIC, "invented phone photo.heic");
  await attach(BROKEN, "invented broken.bmp");
  await identifyWaitingFormats({ db: w.db, store, env: {} });
}, 120_000);

afterAll(async () => {
  await app.close();
  await w.db.close();
  await w.testDb.drop();
  rmSync(dir, { recursive: true, force: true });
});

describe("preservation copies (T-144b4)", () => {
  it("makes nothing when the pass has no time", async () => {
    expect(await service.makePreservationCopies({ budgetMs: 0 })).toMatchObject({ made: 0 });
    expect(await copyOf(BMP)).toBeUndefined();
  });

  it("copies each at-risk image it can read as a baseline TIFF, and notes why for the rest", async () => {
    const result = await service.makePreservationCopies();
    expect(result).toEqual({ made: 2, waiting: 2, released: 0 });
    const bmp = await copyOf(BMP);
    expect(bmp).toMatchObject({ width: 7, height: 5 });
    const psd = await copyOf(PSD);
    expect(psd).toMatchObject({ width: 7, height: 5 });
    // The copy is in the store, a TIFF, and its bytes are its SHA-256.
    const bytes = readFileSync(store.pathFor(w.a, bmp?.sha256 ?? ""));
    expect(sha(bytes)).toBe(bmp?.sha256);
    expect(bytes.subarray(0, 4)).toEqual(Buffer.from([0x49, 0x49, 42, 0]));
    expect(String(bytes.length)).toBe(bmp?.byte_size);
    // The originals are untouched.
    expect(sha(readFileSync(store.pathFor(w.a, sha(BMP))))).toBe(sha(BMP));
    expect(await waitOf(HEIC)).toMatchObject({ reason: "unsupported", copier: "oculus-tiff 1" });
    expect(await waitOf(BROKEN)).toMatchObject({ reason: "damaged" });
    // Logged for the purge as every attach is: the intent, then the attach.
    const events = await w.db.rows<{ kind: string; actor: string }>(sql`
      SELECT kind, actor FROM public.preservation_copy_events
      WHERE organization_id = ${w.a}::uuid AND sha256 = ${bmp?.sha256 ?? ""}
      ORDER BY occurred_at`);
    expect(events).toEqual([
      { kind: "placing", actor: "system:preservation-copies" },
      { kind: "attached", actor: "system:preservation-copies" },
    ]);
    // Counted in the organization's files, kept from the purge.
    const kept = await w.db.rows<{ kept: boolean; counted: boolean }>(sql`
      SELECT public.stored_content_kept(${w.a}::uuid, ${bmp?.sha256 ?? ""}) AS kept,
             EXISTS (SELECT 1 FROM public.stored_contents
                     WHERE organization_id = ${w.a}::uuid AND sha256 = ${bmp?.sha256 ?? ""}) AS counted`);
    expect(kept[0]).toEqual({ kept: true, counted: true });
  });

  it("records the copy in the original's preservation history, and shows it on the file", async () => {
    const history = await fileHistory(w.db, w.a, asset, bmpFile);
    const copy = await copyOf(BMP);
    const migration = history?.events.find((e) => e.type === "migration");
    expect(migration).toMatchObject({
      outcome: "success",
      agent: "oculus-tiff 1",
      relatedSha256: copy?.sha256,
    });
    expect(migration?.note).toMatch(/^Baseline TIFF 6\.0, uncompressed, 7 × 5, 8-bit colour/);
    expect(history?.preservationCopy).toMatchObject({ sha256: copy?.sha256, width: 7, height: 5 });
    const res = await call(`/api/records/${asset}/files/${bmpFile}/history`, "root");
    expect(res.statusCode).toBe(200);
    expect(res.json<{ preservationCopy: { sha256: string } }>().preservationCopy.sha256).toBe(
      copy?.sha256,
    );
  });

  it("does it once: a second pass makes nothing and reads no original again", async () => {
    expect(await service.makePreservationCopies()).toEqual({ made: 0, waiting: 0, released: 0 });
    expect(await contentsToCopy(w.db, 50, "oculus-tiff 1")).toEqual([]);
    // A newer copier asks again for what an older one couldn't read.
    const again = await contentsToCopy(w.db, 50, "oculus-tiff 2");
    expect(again.map((c) => c.sha256).sort()).toEqual([sha(HEIC), sha(BROKEN)].sort());
  });

  it("lets staff who may see the file download its copy, and nobody else", async () => {
    const copy = await copyOf(BMP);
    const res = await call(`/api/records/${asset}/files/${bmpFile}/preservation-copy`, "root");
    expect(res.statusCode).toBe(200);
    expect(sha(res.rawPayload)).toBe(copy?.sha256);
    expect(res.headers["content-disposition"]).toMatch(/attachment/);
    expect(res.headers["content-disposition"]).toMatch(
      /invented%20scan\.preservation\.tif|invented scan\.preservation\.tif/,
    );
    // Another organization's person: the record doesn't exist for them.
    const stranger = await call(
      `/api/records/${asset}/files/${bmpFile}/preservation-copy`,
      "stranger",
      w.b1,
    );
    expect(stranger.statusCode).toBe(404);
    // Someone of the same organization who works only on another site.
    const other = await call(
      `/api/records/${asset}/files/${bmpFile}/preservation-copy`,
      "other",
      w.a2,
    );
    expect(other.statusCode).toBe(404);
    // A file with no copy.
    const none = await w.db.rows<{ id: string }>(sql`
      SELECT id::text AS id FROM public.stored_files
      WHERE organization_id = ${w.a}::uuid AND sha256 = ${sha(HEIC)}`);
    const missing = await call(
      `/api/records/${asset}/files/${none[0]?.id ?? ""}/preservation-copy`,
      "root",
    );
    expect(missing.statusCode).toBe(404);
    expect(missing.json()).toMatchObject({ error: "no_preservation_copy" });
  });

  it("checks the copy's fixity like any other stored content", async () => {
    const copy = await copyOf(BMP);
    const due = await contentsDueForFixity(w.db, 500, {
      asOf: new Date(Date.now() + 200 * 86_400_000),
    });
    expect(due.map((d) => d.sha256)).toContain(copy?.sha256);
  });

  it("never reads an original its virus scan hasn't found clean", async () => {
    const other = Buffer.from(fixture("pil8.bmp"));
    await attach(other, "invented waiting.bmp");
    await identifyWaitingFormats({ db: w.db, store, env: {} });
    await w.db.execute(sql`
      INSERT INTO public.file_scans (organization_id, sha256, state)
      VALUES (${w.a}::uuid, ${sha(other)}, 'pending')
      ON CONFLICT (organization_id, sha256) DO UPDATE SET state = 'pending'`);
    expect((await contentsToCopy(w.db, 50, "oculus-tiff 1")).map((c) => c.sha256)).not.toContain(
      sha(other),
    );
  });

  it("keeps going past an original that fails in an unforeseen way", async () => {
    const body = Buffer.from(fixture("pal4.bmp"));
    await attach(body, "invented flaky.bmp");
    await identifyWaitingFormats({ db: w.db, store, env: {} });
    let failed = 0;
    // The store as it is, but its first upload fails.
    const flaky: FileStore = Object.create(store) as FileStore;
    Object.defineProperty(flaky, "receive", {
      value: (...args: Parameters<FileStore["receive"]>) => {
        if (failed === 0) {
          failed++;
          return Promise.reject(new Error("invented disk trouble"));
        }
        return store.receive(...args);
      },
    });
    const shaky = createService(w.db, { files: flaky });
    const result = await shaky.makePreservationCopies();
    expect(failed).toBe(1);
    expect(result.waiting).toBeGreaterThanOrEqual(1);
    expect(await waitOf(body)).toMatchObject({ reason: "unreadable" });
  });

  it("waits, and tries again later, when the organization has no room", async () => {
    const body = Buffer.from(fixture("pil24.bmp"));
    await attach(body, "invented cramped.bmp");
    await identifyWaitingFormats({ db: w.db, store, env: {} });
    // Room for the copy's upload, not for the organization's files and the copy:
    // refused by the quota check under the organization's file lock.
    const used = await w.db.rows<{ n: string }>(sql`
      SELECT coalesce(sum(byte_size), 0)::text AS n FROM (
        SELECT DISTINCT sha256, byte_size FROM public.stored_contents
        WHERE organization_id = ${w.a}::uuid) c`);
    const tight = await openFileStore({ dir, maxOrganizationBytes: Number(used[0]?.n ?? 0) + 50 });
    const cramped = createService(w.db, { files: tight });
    await cramped.makePreservationCopies();
    expect(await copyOf(body)).toBeUndefined();
    expect(await waitOf(body)).toMatchObject({ reason: "no_room" });
  });

  it("lets the copy go when no record file holds the original, so the purge may free it", async () => {
    const copy = await copyOf(PSD);
    expect(
      (await service.removeFile(ctx(), asset, psdFile, { expectedVersion: await version(asset) }))
        .ok,
    ).toBe(true);
    const result = await service.makePreservationCopies();
    expect(result.released).toBe(1);
    expect(await copyOf(PSD)).toBeUndefined();
    const removed = await w.db.rows<{ kind: string; copy_mtime_ns: string | null }>(sql`
      SELECT kind, copy_mtime_ns::text FROM public.preservation_copy_events
      WHERE organization_id = ${w.a}::uuid AND sha256 = ${copy?.sha256 ?? ""}
      ORDER BY occurred_at DESC LIMIT 1`);
    expect(removed[0]?.kind).toBe("removed");
    // The copy's time, so the purge knows the copy it may free is this one.
    expect(removed[0]?.copy_mtime_ns).toMatch(/^[0-9]+$/);
    const kept = await w.db.rows<{ kept: boolean }>(sql`
      SELECT public.stored_content_kept(${w.a}::uuid, ${copy?.sha256 ?? ""}) AS kept`);
    expect(kept[0]?.kept).toBe(false);
  });

  it("refuses to change a copy in place", async () => {
    await expect(
      w.db.execute(sql`UPDATE public.preservation_copies SET width = 1
        WHERE organization_id = ${w.a}::uuid`),
    ).rejects.toThrow(/never changes in place/);
  });

  it("never serves a copy quarantined, or made from an original quarantined since", async () => {
    const infect = async (content: string): Promise<void> => {
      await w.db.transaction(async (tx) => {
        await queueScan(tx, w.a, content);
        await recordScanResult(
          tx,
          w.a,
          content,
          { state: "infected", signature: "Invented-Test-Signature" },
          "system:virus-scan",
          0,
        );
      });
    };
    // The copy itself found infected.
    const copy = await copyOf(BMP);
    await infect(copy?.sha256 ?? "");
    const url = `/api/records/${asset}/files/${bmpFile}/preservation-copy`;
    expect((await call(url, "root")).statusCode).toBe(423);
    // The original found infected after its copy was made.
    const body = Buffer.from(fixture("rle4.bmp"));
    const file = await attach(body, "invented later.bmp");
    await identifyWaitingFormats({ db: w.db, store, env: {} });
    expect((await service.makePreservationCopies()).made).toBe(1);
    const later = `/api/records/${asset}/files/${file}/preservation-copy`;
    expect((await call(later, "root")).statusCode).toBe(200);
    await infect(sha(body));
    expect((await call(later, "root")).statusCode).toBe(423);
  });
});
