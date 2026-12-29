// S-542b (D-630): an S3-compatible bucket as the second storage location.
// Against a stand-in S3 service on this machine (signatures and checksums
// checked) and the throwaway database: the pass copies every content into
// the bucket, verified, and marks it; the fixity pass checks those copies
// by the bucket's own SHA-256 without downloading them, and reads a copy
// sent in parts; a large content goes up in parts across runs; a damaged
// copy is put back either way; a bucket refusing the keys is reported.
// Every file, key and secret is invented.
import { createHash, randomBytes, randomUUID } from "node:crypto";
import { mkdirSync, mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import type { RecordId } from "@oculus/core";
import { sql } from "@oculus/db";
import { saveFixityCheck } from "@oculus/db/on-demand";
import { createService, openFileStore, type FileStore, type RecordService } from "@oculus/service";
import { actorOf } from "../../service/src/people.fixtures.js";
import { checkFixity, type FixityProblem } from "./fixity-pass.js";
import { BUCKET_MARKER } from "./second-bucket.js";
import { FakeS3, KEY_ID, SECRET } from "./second-bucket.fixtures.js";
import { bucketStoreForChecks } from "./second-copy-bucket.js";
import {
  copyToSecondLocation,
  secondStoreForChecks,
  type SecondCopyProblem,
} from "./second-copy-pass.js";
import { INC, makeAs, makeWorld, type World } from "./staff-api.fixtures.js";

let w: World;
let root: string;
let store: FileStore;
let service: RecordService;
let asset: RecordId;
let install: string = randomUUID();
let env: Record<string, string>;
const s3 = new FakeS3();

const sha = (b: Buffer) => createHash("sha256").update(b).digest("hex");
const ctx = () => ({ organizationId: w.a, actor: actorOf(w.root) });
const ONE = randomBytes(3000);
const TWO = randomBytes(1700);
/** Sent in parts (from 8 KiB here, 1 KiB parts). */
const BIG = randomBytes(5000);
const keyOf = (b: Buffer) => `oculus/${w.a}/sha256/${sha(b).slice(0, 2)}/${sha(b)}`;

async function version(id: RecordId): Promise<number> {
  const rows = await w.db.rows<{ version: number }>(
    sql`SELECT version FROM public.records WHERE organization_id = ${w.a}::uuid AND id = ${id}::uuid`,
  );
  return rows[0]?.version ?? 1;
}

async function attach(body: Buffer, name: string): Promise<void> {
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
    expectedVersion: await version(asset),
  });
  if (!done.ok) throw new Error(JSON.stringify(done.issues));
}

async function checkOf(body: Buffer, location: "primary" | "second") {
  const rows = await w.db.rows<{ outcome: string }>(sql`
    SELECT outcome FROM public.file_fixity
    WHERE organization_id = ${w.a}::uuid AND sha256 = ${sha(body)} AND location = ${location}`);
  return rows[0]?.outcome;
}

beforeAll(async () => {
  await s3.start();
  w = await makeWorld();
  root = mkdtempSync(join(tmpdir(), "oculus-bucket-"));
  const filesDir = join(root, "files");
  mkdirSync(filesDir, { mode: 0o700 });
  env = {
    OCULUS_FILES_DIR: filesDir,
    OCULUS_SECOND_COPY_BUCKET: `http://127.0.0.1:${String(s3.port)}/copies/oculus`,
    OCULUS_SECOND_COPY_BUCKET_KEY_ID: KEY_ID,
    OCULUS_SECOND_COPY_BUCKET_SECRET: SECRET,
  };
  store = await openFileStore({ dir: filesDir });
  service = createService(w.db, { files: store });
  expect(await service.bindFileStore()).toEqual({ ok: true });
  install = (await store.readMarker())?.storeId ?? install;
  asset = (await makeAs(w, w.a, w.a1, {
    kind: "digital_asset",
    mediaType: "image/tiff",
    templateKey: "t-asset",
    fields: { rights: { uri: INC } },
    title: "An invented scan",
  })) as RecordId;
  await attach(ONE, "invented-one.tif");
  await attach(TWO, "invented-two.tif");
}, 120_000);

afterAll(async () => {
  await s3.stop();
  await w.db.close();
  await w.testDb.drop();
  rmSync(root, { recursive: true, force: true });
});

const copy = (extra: Partial<Parameters<typeof copyToSecondLocation>[0]> = {}) =>
  copyToSecondLocation({
    db: w.db,
    store,
    env,
    installId: install,
    resumableFromBytes: 4096,
    partBytes: 1024,
    ...extra,
  });

describe("an S3-compatible bucket as the second location (S-542b)", () => {
  it("says plainly when the bucket refuses the keys, and copies nothing", async () => {
    const problems: SecondCopyProblem[] = [];
    const done = await copy({
      env: { ...env, OCULUS_SECOND_COPY_BUCKET_SECRET: "a-wrong-fake-secret-000" },
      report: (p) => problems.push(p),
    });
    expect(done).toEqual({ copied: 0, removed: 0, failed: 0 });
    expect(problems.map((p) => p.errorCode)).toEqual(["second_copy_bucket_refused"]);
    expect(s3.objects.size).toBe(0);
  });

  it("copies every content into the bucket, verified, marks it, and records each copy", async () => {
    const problems: SecondCopyProblem[] = [];
    expect(await copy({ report: (p) => problems.push(p) })).toEqual({
      copied: 2,
      removed: 0,
      failed: 0,
    });
    expect(problems).toEqual([]);
    expect(JSON.parse(s3.objects.get(`oculus/${BUCKET_MARKER}`)?.body.toString() ?? "")).toEqual({
      install,
    });
    for (const body of [ONE, TWO]) {
      expect(s3.objects.get(keyOf(body))?.body.equals(body)).toBe(true);
      expect(await checkOf(body, "second")).toBe("ok");
    }
    const events = await w.db.rows<{ n: string }>(sql`
      SELECT count(*)::text AS n FROM public.file_preservation_events
      WHERE organization_id = ${w.a}::uuid AND event_type = 'replication'`);
    expect(events[0]?.n).toBe("2");
    expect(await copy()).toEqual({ copied: 0, removed: 0, failed: 0 });
  });

  it("sends a large content in parts across runs, taking up where the last run got", async () => {
    await attach(BIG, "invented-big.tif");
    // As MinIO and other services write their lists (S-1724).
    s3.quote = "&#34;";
    let clock = 1_000_000;
    let partsSeen = 0;
    s3.onPart = () => {
      partsSeen++;
      // After two parts this run's time for the copy is over.
      if (partsSeen === 2) clock += 5_000;
    };
    const now = () => clock;
    const first = await copy({ now, maxCopyMs: 9_000 });
    expect(first.copied).toBe(0);
    expect(s3.objects.has(keyOf(BIG))).toBe(false);
    const progress = await w.db.rows<{ done_bytes: string }>(sql`
      SELECT done_bytes::text AS done_bytes FROM public.second_copy_progress
      WHERE organization_id = ${w.a}::uuid AND sha256 = ${sha(BIG)}`);
    expect(progress[0]?.done_bytes).toBe("2048");
    s3.onPart = undefined;
    const second = await copy({ now, maxCopyMs: 9_000 });
    expect(second.copied).toBe(1);
    expect(s3.objects.get(keyOf(BIG))?.body.equals(BIG)).toBe(true);
    expect(await checkOf(BIG, "second")).toBe("ok");
    const left = await w.db.rows(sql`SELECT 1 FROM public.second_copy_progress`);
    expect(left).toEqual([]);
    expect(s3.uploads.size).toBe(0);
  });

  it("checks copies by the bucket's own SHA-256, without downloading them", async () => {
    const second = await bucketStoreForChecks(w.db, env, install);
    expect(second).toBeDefined();
    const before = s3.seen.length;
    const problems: FixityProblem[] = [];
    const result = await checkFixity({
      db: w.db,
      store,
      ...(second === undefined ? {} : { second }),
      asOf: new Date(Date.now() + 400 * 86_400_000),
      report: (p) => problems.push(p),
    });
    expect(problems).toEqual([]);
    expect(result.ok).toBeGreaterThanOrEqual(6);
    const gets = s3.seen
      .slice(before)
      .filter((r) => r.method === "GET" && r.path.includes("/sha256/"))
      .map((r) => r.path);
    // Asked about, never downloaded: the parted copy gained a whole
    // SHA-256 when it was copied onto itself after its parts were joined.
    expect(gets).toEqual([]);
  });

  it("finds a changed copy in the bucket, and puts it back from the files folder", async () => {
    const key = keyOf(TWO);
    const changed = Buffer.from(TWO);
    changed[10] = (changed[10] ?? 0) ^ 0xff;
    s3.objects.set(key, { body: changed, sha256: sha(changed), at: Date.now() });
    const second = await secondStoreForChecks(w.db, env, install);
    const problems: FixityProblem[] = [];
    await checkFixity({
      db: w.db,
      store,
      ...(second === undefined ? {} : { second }),
      asOf: new Date(Date.now() + 800 * 86_400_000),
      report: (p) => problems.push(p),
    });
    expect(await checkOf(TWO, "second")).toBe("mismatch");
    expect(problems.some((p) => p.errorCode === "fixity_second_mismatch")).toBe(true);
    const repaired = await service.repairFixityCopy(ctx(), {
      sha256: sha(TWO),
      damaged: "second",
      second,
    });
    expect(repaired).toEqual({ ok: true, value: { repaired: "second", bytes: TWO.length } });
    expect(s3.objects.get(key)?.body.equals(TWO)).toBe(true);
    expect(await checkOf(TWO, "second")).toBe("ok");
    // The temporary key is gone.
    expect([...s3.objects.keys()].some((k) => k.includes(".oculus-incoming/"))).toBe(false);
  });

  it("puts the files folder's copy back from the bucket", async () => {
    await saveFixityCheck(w.db, w.a, sha(ONE), "mismatch", { sha256: null, bytes: ONE.length });
    const second = await secondStoreForChecks(w.db, env, install);
    if (second === undefined) throw new Error("no second store");
    // A bucket that doesn't answer: said, and nothing kept against its copy (S-1876).
    const silent = { ...second, openContent: () => Promise.reject(new Error("no answer")) };
    const refused = await service.repairFixityCopy(ctx(), {
      sha256: sha(ONE),
      damaged: "primary",
      second: silent,
    });
    expect(refused.ok ? [] : refused.issues.map((i) => i.code)).toEqual([
      "second_location_unavailable",
    ]);
    expect(await checkOf(ONE, "second")).toBe("ok");
    const repaired = await service.repairFixityCopy(ctx(), {
      sha256: sha(ONE),
      damaged: "primary",
      second,
    });
    expect(repaired).toEqual({ ok: true, value: { repaired: "primary", bytes: ONE.length } });
    expect(await checkOf(ONE, "primary")).toBe("ok");
  });
});
