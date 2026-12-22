// Published files on the public sites (T-058a, D-131, migration 0076): a
// published digital asset's reply lists the files it serves (ID, URL, size,
// sniffed type; never the original name), and each is sent full size as a
// download, read through the public reader only; an infected file never,
// and with a scanner only a clean (or not yet scanned) one; everything a
// visitor could tell apart (a draft's file, another record's, another
// site's, a withdrawn record's, a malformed ID, the admin's host) is the
// unknown path's 404, byte for byte. Every person, record and file is
// invented; no real virus sample.
import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterAll, beforeAll, describe, expect, it, vi } from "vitest";
import { csrfTokenFor, newRecordId, newSiteId } from "@oculus/core";
import {
  checkPublicReaderConnection,
  grantPublicReaderRole,
  openDatabase,
  queueScan,
  recordScanResult,
  releaseQuarantine,
  sql,
  type Database,
  type Queryable,
} from "@oculus/db";
import { createService, openFileStore, type FileStore } from "@oculus/service";
import type { FastifyInstance } from "fastify";
import { testServerUrl } from "../../db/src/test-database.fixtures.js";
import { OCULUS_COOKIES } from "./cookies.js";
import {
  MAX_PUBLIC_DOWNLOADS,
  PUBLIC_DOWNLOADS_ENV,
  publicApiRoutes,
  publicDownloadsFromEnv,
  publicDownloadsTotalFromEnv,
  MAX_PUBLIC_DOWNLOADS_TOTAL,
  PUBLIC_DOWNLOADS_TOTAL_ENV,
  publicFileName,
  slowKey,
  SlowReads,
} from "./public-api.js";
import { checkPublicSites } from "./public-sites.js";
import { buildServer } from "./server.js";
import { CSRF_HEADER, FILE_NAME_HEADER, staffApiRoutes } from "./staff-api.js";
import {
  INC,
  actorOf,
  fullSession,
  makeAs,
  makeWorld,
  ok,
  publishAs,
  type World,
} from "./staff-api.fixtures.js";
import { pngOf, webpHeader } from "../../service/src/images.fixtures.js";

const ADMIN = "http://localhost";
const PUBLIC = "http://127.0.0.1";

let w: World;
let reader: Database;
let readerRole: string;
let filesDir: string;
let store: FileStore;
/** Staff routes to upload with (no scanner). */
let staff: FastifyInstance;
/** The public routes without a scanner, and with one (its limit: 1 MiB). */
let plain: FastifyInstance;
let scanning: FastifyInstance;
let token = "";
const ids: Record<string, string> = {};
const bodies: Record<string, Buffer> = {};

async function withRole(q: Queryable, statement: string, role: string): Promise<void> {
  await q.rows(sql`SELECT set_config('oculus_test.role', ${role}, true),
                          set_config('oculus_test.statement', ${statement}, true)`);
  await q.execute(sql`DO $$ BEGIN
    EXECUTE format(current_setting('oculus_test.statement'), current_setting('oculus_test.role'));
  END $$`);
}

const asset = (title: string) => ({
  kind: "digital_asset",
  mediaType: "text/plain",
  title,
  templateKey: "t-asset",
  fields: { rights: { uri: INC } },
});

async function upload(record: string, body: Buffer, name: string, as = token): Promise<string> {
  const r = await staff.inject({
    method: "POST",
    url: `/api/records/${record}/files`,
    headers: {
      host: "localhost",
      origin: ADMIN,
      cookie: `${OCULUS_COOKIES.session}=${as}`,
      [CSRF_HEADER]: csrfTokenFor(as) ?? "",
      "content-type": "application/octet-stream",
      "if-match": '"v1"',
      [FILE_NAME_HEADER]: encodeURIComponent(name),
    },
    payload: body,
  });
  expect([200, 201], r.body).toContain(r.statusCode);
  return r.json<{ file: { id: string } }>().file.id;
}

async function shaOf(fileId: string): Promise<string> {
  const rows = await w.db.rows<{ sha256: string }>(sql`
    SELECT sha256 FROM public.stored_files WHERE id = ${fileId}::uuid`);
  return rows[0]?.sha256 ?? "";
}

const get = (server: FastifyInstance, url: string, host = "127.0.0.1") =>
  server.inject({ method: "GET", url, headers: { host } });

interface Listed {
  id: string;
  url: string;
  size: number;
  mediaType: string;
}

async function listed(server: FastifyInstance, record: string): Promise<Listed[] | undefined> {
  const r = await get(server, `/records/${record}`);
  expect(r.statusCode, r.body).toBe(200);
  return r.json<{ files?: Listed[] }>().files;
}

beforeAll(async () => {
  w = await makeWorld();
  readerRole = `oculus_t058a_reader_${newSiteId().slice(0, 8)}`;
  const server = openDatabase(testServerUrl(), { max: 1 });
  try {
    await server.transaction((q) => withRole(q, "CREATE ROLE %I LOGIN", readerRole));
  } finally {
    await server.close();
  }
  await w.db.transaction((q) => grantPublicReaderRole(q, readerRole));
  const url = new URL(w.testDb.url);
  url.username = readerRole;
  reader = openDatabase(url.toString(), { max: 2 });

  filesDir = mkdtempSync(join(tmpdir(), "oculus-t058a-files-"));
  store = await openFileStore({ dir: filesDir, maxFileBytes: 8 * 1024 * 1024 });
  const service = createService(w.db, { files: store });
  expect(await service.bindFileStore()).toEqual({ ok: true });
  staff = await buildServer({
    env: { OCULUS_ORIGINS: ADMIN },
    logger: false,
    routes: staffApiRoutes({ db: w.db, service, files: store }),
  });
  token = (await fullSession(w.db, w.root, w.a)).token;

  // The asset template's Dublin Core mapping (D-096): without one nothing is public.
  ok(
    await w.service.saveDublinCoreMapping(
      { organizationId: w.a, actor: actorOf(w.root) },
      "t-asset",
      { entries: [{ field: "rights", term: "rights" }] },
      { expectedVersion: 0 },
    ),
  );
  // A published asset with a clean file, an infected one and one waiting for its scan.
  ids.published = await makeAs(w, w.a, w.a1, asset("An invented public letter"));
  bodies.clean = Buffer.from("An invented, harmless public letter.");
  bodies.infected = Buffer.from("An invented letter the fake scanner flagged.");
  bodies.pending = Buffer.from("An invented letter waiting for its scan.");
  ids.clean = await upload(ids.published, bodies.clean, "Private name of the donor.txt");
  ids.infected = await upload(ids.published, bodies.infected, "flagged.txt");
  ids.pending = await upload(ids.published, bodies.pending, "waiting.txt");
  await publishAs(w, w.a, ids.published);
  await w.db.transaction(async (tx) => {
    const clean = await shaOf(ids.clean ?? "");
    await queueScan(tx, w.a, clean);
    await recordScanResult(tx, w.a, clean, { state: "clean" }, "system:virus-scan", 0);
    const infected = await shaOf(ids.infected ?? "");
    await queueScan(tx, w.a, infected);
    await recordScanResult(
      tx,
      w.a,
      infected,
      { state: "infected", signature: "Oculus.Invented.Marker" },
      "system:virus-scan",
      0,
    );
    await queueScan(tx, w.a, await shaOf(ids.pending ?? ""));
  });
  // A draft asset with a file; an asset on another site; another organization's.
  ids.draft = await makeAs(w, w.a, w.a1, asset("An invented draft letter"));
  ids.draftFile = await upload(ids.draft, Buffer.from("An invented draft file."), "draft.txt");
  ids.otherSite = await makeAs(w, w.a, w.a2, asset("An invented letter on A2"));
  ids.otherSiteFile = await upload(ids.otherSite, Buffer.from("On another site."), "a2.txt");
  await publishAs(w, w.a, ids.otherSite);
  ids.withdrawn = await makeAs(w, w.a, w.a1, asset("An invented withdrawn letter"));
  ids.withdrawnFile = await upload(ids.withdrawn, Buffer.from("Withdrawn soon."), "gone.txt");
  await publishAs(w, w.a, ids.withdrawn);

  // An image asset (T-058b): two PNGs, a WebP, a text file; and one with only text.
  ids.images = await makeAs(w, w.a, w.a1, {
    ...asset("An invented photograph"),
    mediaType: "image/png",
  });
  ids.png1 = await upload(ids.images, pngOf(640, 480, new Uint8Array([0])), "first.png");
  ids.png2 = await upload(ids.images, pngOf(300, 900, new Uint8Array([1])), "second.png");
  ids.webp = await upload(ids.images, webpHeader(120, 80), "third.webp");
  ids.note = await upload(ids.images, Buffer.from("An invented caption."), "caption.txt");
  // And an image the fake scanner flagged: never a canvas (Stage 2 review).
  ids.flaggedPng = await upload(ids.images, pngOf(77, 55, new Uint8Array([9])), "flagged.png");
  await publishAs(w, w.a, ids.images);
  await w.db.transaction(async (tx) => {
    const flagged = await shaOf(ids.flaggedPng ?? "");
    await queueScan(tx, w.a, flagged);
    await recordScanResult(
      tx,
      w.a,
      flagged,
      { state: "infected", signature: "Oculus.Invented.Marker" },
      "system:virus-scan",
      0,
    );
  });
  // Images where a manifest must not be: a draft, another site's, one withdrawn later
  // (Stage 2 review: with text files only, these were 404 for having no image).
  const picture = (title: string) => ({ ...asset(title), mediaType: "image/png" });
  ids.draftImages = await makeAs(w, w.a, w.a1, picture("An invented draft photograph"));
  await upload(ids.draftImages, pngOf(31, 32, new Uint8Array([2])), "draft.png");
  ids.otherSiteImages = await makeAs(w, w.a, w.a2, picture("An invented photograph on A2"));
  await upload(ids.otherSiteImages, pngOf(33, 34, new Uint8Array([3])), "a2.png");
  await publishAs(w, w.a, ids.otherSiteImages);
  ids.laterWithdrawn = await makeAs(w, w.a, w.a1, picture("An invented photograph, withdrawn"));
  await upload(ids.laterWithdrawn, pngOf(35, 36, new Uint8Array([4])), "later.png");
  await publishAs(w, w.a, ids.laterWithdrawn);
  ids.images2 = await makeAs(w, w.a, w.a1, picture("Another invented photograph"));
  await upload(ids.images2, pngOf(37, 38, new Uint8Array([5])), "another.png");
  await publishAs(w, w.a, ids.images2);
  ids.textOnly = await makeAs(w, w.a, w.a1, asset("An invented transcript"));
  await upload(ids.textOnly, Buffer.from("Only text."), "transcript.txt");
  await publishAs(w, w.a, ids.textOnly);

  const sites = await checkPublicSites(w.db, reader, [{ origin: PUBLIC, siteId: w.a1 }]);
  plain = await buildServer({
    env: { OCULUS_ORIGINS: `${ADMIN},${PUBLIC}` },
    logger: false,
    routes: publicApiRoutes({ db: reader, sites, files: { store } }),
  });
  scanning = await buildServer({
    env: { OCULUS_ORIGINS: `${ADMIN},${PUBLIC}` },
    logger: false,
    routes: publicApiRoutes({ db: reader, sites, files: { store, scanLimitBytes: 1024 * 1024 } }),
  });
}, 120_000);

afterAll(async () => {
  await staff.close();
  await plain.close();
  await scanning.close();
  await reader.close();
  await w.db.close();
  await w.testDb.drop();
  rmSync(filesDir, { recursive: true, force: true });
  const server = openDatabase(testServerUrl(), { max: 1 });
  try {
    await server.transaction((q) => withRole(q, "DROP ROLE IF EXISTS %I", readerRole));
  } finally {
    await server.close();
  }
});

describe("a slow record's files (S-043b with T-058a)", () => {
  it("a record whose read ran out of time on a file or manifest path is read with the larger limit from then on; a timeout of the files list marks nothing", async () => {
    const sites = await checkPublicSites(w.db, reader, [{ origin: PUBLIC, siteId: w.a1 }]);
    const site = sites[0];
    if (site === undefined) throw new Error("no public site");
    let target = ids.published ?? "";
    let failing = true;
    let filesFailing = false;
    const limits: string[] = [];
    // The reader, but the target's snapshot notes its time limit and, while
    // `failing`, ends as a statement past `statement_timeout` would.
    const db: Database = {
      ...reader,
      transaction: (work) =>
        reader.transaction((tx) =>
          work({
            rows: async (query) => {
              if (query.text.includes("public_record_snapshot") && query.values.includes(target)) {
                const [now] = await tx.rows<{ statement: string }>(
                  sql`SELECT pg_catalog.current_setting('statement_timeout') AS statement`,
                );
                limits.push(now?.statement ?? "");
                if (failing) {
                  throw Object.assign(new Error("canceling statement due to statement timeout"), {
                    code: "57014",
                  });
                }
              }
              if (filesFailing && query.text.includes("public_record_files")) {
                throw Object.assign(new Error("canceling statement due to statement timeout"), {
                  code: "57014",
                });
              }
              return tx.rows(query);
            },
            execute: (query) => tx.execute(query),
          }),
        ),
    };
    const slowReads = new SlowReads({ limitMs: 1_000 });
    const server = await buildServer({
      env: { OCULUS_ORIGINS: `${ADMIN},${PUBLIC}` },
      logger: false,
      routes: publicApiRoutes({ db, sites, files: { store }, timeLimitMs: 200, slowReads }),
    });
    try {
      const path = `/records/${target}/files/${ids.clean ?? ""}`;
      const first = await get(server, path);
      expect([first.statusCode, first.json()]).toEqual([503, { error: "busy" }]);
      expect(slowReads.isSlow(slowKey(site, target))).toBe(true);
      // Still slow, but inside the larger limit: the file is sent, not busy for good.
      failing = false;
      const second = await get(server, path);
      expect(second.statusCode).toBe(200);
      expect(second.rawPayload.equals(bodies.clean ?? Buffer.alloc(0))).toBe(true);
      expect(limits).toEqual(["200ms", "1s"]);
      // That read answered within the normal limit: no longer known slow, on any path.
      expect(slowReads.isSlow(slowKey(site, target))).toBe(false);
      // The files' list running out of time is not the record's slowness:
      // busy, and the record isn't marked, on its own path or a file's.
      filesFailing = true;
      for (const url of [`/records/${target}`, path]) {
        const r = await get(server, url);
        expect([url, r.statusCode, r.json()]).toEqual([url, 503, { error: "busy" }]);
        expect(slowReads.isSlow(slowKey(site, target))).toBe(false);
      }
      filesFailing = false;
      // The manifest route marks and reads at the larger limit the same way.
      const images = ids.images2 ?? "";
      target = images;
      failing = true;
      expect((await get(server, `/iiif/${images}/manifest`)).statusCode).toBe(503);
      expect(slowReads.isSlow(slowKey(site, images))).toBe(true);
      failing = false;
      expect((await get(server, `/iiif/${images}/manifest`)).statusCode).toBe(200);
      expect(limits.slice(-2)).toEqual(["200ms", "1s"]);
      expect(slowReads.isSlow(slowKey(site, images))).toBe(false);
    } finally {
      await server.close();
    }
  });
});

describe("a published asset's files on its public host", () => {
  it("are listed by ID, URL, size and sniffed type, never by name, and never an infected one", async () => {
    const files = await listed(plain, ids.published ?? "");
    expect(files).toEqual([
      {
        id: ids.clean,
        url: `${PUBLIC}/records/${ids.published ?? ""}/files/${ids.clean ?? ""}`,
        size: bodies.clean?.length,
        mediaType: "text/plain",
      },
      // No scanner: a file waiting for a scan is served, as staff read it (D-113).
      {
        id: ids.pending,
        url: `${PUBLIC}/records/${ids.published ?? ""}/files/${ids.pending ?? ""}`,
        size: bodies.pending?.length,
        mediaType: "text/plain",
      },
    ]);
    const r = await get(plain, `/records/${ids.published ?? ""}`);
    expect(r.body).not.toContain("Private name");
    expect(r.body).not.toContain(ids.infected ?? "none");
    // With a scanner: only the clean one.
    expect((await listed(scanning, ids.published ?? ""))?.map((f) => f.id)).toEqual([ids.clean]);
  });

  it("sends a file full size as a download, named by its ID", async () => {
    for (const server of [plain, scanning]) {
      const r = await get(server, `/records/${ids.published ?? ""}/files/${ids.clean ?? ""}`);
      expect(r.statusCode).toBe(200);
      expect(r.rawPayload.equals(bodies.clean ?? Buffer.alloc(0))).toBe(true);
      expect(r.headers["content-type"]).toBe("application/octet-stream");
      expect(r.headers["content-disposition"]).toContain(`${ids.clean ?? ""}.txt`);
      expect(r.headers["content-disposition"]).toMatch(/^attachment/);
      expect(r.headers["content-disposition"]).not.toContain("Private");
      expect(r.headers["x-content-type-options"]).toBe("nosniff");
      expect(r.headers["content-security-policy"]).toContain("sandbox");
      expect(r.headers["content-length"]).toBe(String(bodies.clean?.length));
    }
    expect(publicFileName({ id: "x", mediaType: "image/jpeg" })).toBe("x.jpg");
    expect(publicFileName({ id: "x", mediaType: "application/x-unknown" })).toBe("x.bin");
    expect(publicFileName({ id: "x", mediaType: "toString" })).toBe("x.bin");
  });

  it("answers everything else as the unknown path's 404, byte for byte", async () => {
    const unknown = await get(plain, "/no-such-path");
    const P = ids.published ?? "";
    const cases: [FastifyInstance, string][] = [
      [plain, `/records/${P}/files/${ids.infected ?? ""}`],
      [scanning, `/records/${P}/files/${ids.infected ?? ""}`],
      [scanning, `/records/${P}/files/${ids.pending ?? ""}`],
      [plain, `/records/${ids.draft ?? ""}/files/${ids.draftFile ?? ""}`],
      // Another record's file under a published record's ID.
      [plain, `/records/${P}/files/${ids.draftFile ?? ""}`],
      [plain, `/records/${P}/files/${ids.otherSiteFile ?? ""}`],
      [plain, `/records/${ids.otherSite ?? ""}/files/${ids.otherSiteFile ?? ""}`],
      [plain, `/records/${P}/files/${newRecordId()}`],
      [plain, `/records/${newRecordId()}/files/${ids.clean ?? ""}`],
      [plain, `/records/${P}/files/not-an-id`],
      [plain, `/records/${P}/files/${(ids.clean ?? "").toUpperCase()}`],
    ];
    for (const [server, url] of cases) {
      const r = await get(server, url);
      expect([url, r.statusCode, r.body]).toEqual([url, 404, unknown.body]);
    }
    // The admin's host and unlisted hosts.
    for (const host of ["localhost", "unlisted.example.org"]) {
      const r = await get(plain, `/records/${P}/files/${ids.clean ?? ""}`, host);
      expect([host, r.statusCode]).toEqual([host, 404]);
    }
    // Without the files option: no list, and every file path 404.
    const sites = await checkPublicSites(w.db, reader, [{ origin: PUBLIC, siteId: w.a1 }]);
    const none = await buildServer({
      env: { OCULUS_ORIGINS: PUBLIC },
      logger: false,
      routes: publicApiRoutes({ db: reader, sites }),
    });
    try {
      expect(await listed(none, P)).toBeUndefined();
      expect((await get(none, `/records/${P}/files/${ids.clean ?? ""}`)).statusCode).toBe(404);
    } finally {
      await none.close();
    }
  });

  it("never sends a file released from quarantine until a scan finds it clean, scanner or not", async () => {
    // S-040a's review: without a scanner a pending file is "not scanned"
    // and sent; not one that was flagged, released and never found clean.
    // The file that was waiting for its scan: flagged, then released.
    const file = ids.pending ?? "";
    const body = bodies.pending ?? Buffer.alloc(0);
    const sha = await shaOf(file);
    await w.db.transaction(async (tx) => {
      await recordScanResult(
        tx,
        w.a,
        sha,
        { state: "infected", signature: "Oculus.Invented.Marker" },
        "system:virus-scan",
        0,
      );
      expect(
        await releaseQuarantine(
          tx,
          w.a,
          sha,
          "Oculus.Invented.Marker",
          "user:0f6b8a52-3c1e-4d7a-9b2f-5e8c1a7d3b90",
          "Checked by hand.",
        ),
      ).toBe("released");
    });
    const url = `/records/${ids.published ?? ""}/files/${file}`;
    for (const server of [plain, scanning]) {
      expect((await get(server, url)).statusCode).toBe(404);
      expect((await listed(server, ids.published ?? ""))?.map((f) => f.id)).not.toContain(file);
    }
    await w.db.transaction((tx) =>
      recordScanResult(tx, w.a, sha, { state: "clean" }, "system:virus-scan", 1),
    );
    for (const server of [plain, scanning]) {
      const r = await get(server, url);
      expect(r.statusCode).toBe(200);
      expect(r.rawPayload.equals(body)).toBe(true);
    }
  });

  it("stops serving a record's files once it is withdrawn", async () => {
    const path = `/records/${ids.withdrawn ?? ""}/files/${ids.withdrawnFile ?? ""}`;
    expect((await get(plain, path)).statusCode).toBe(200);
    ok(
      await w.service.withdraw(
        { organizationId: w.a, actor: actorOf(w.root) },
        (ids.withdrawn ?? "") as never,
        { expectedVersion: 2 },
      ),
    );
    expect((await get(plain, path)).statusCode).toBe(404);
  });

  it("never serves a hidden asset's files while the asset stays published (T-132a)", async () => {
    const record = ids.published ?? "";
    const path = `/records/${record}/files/${ids.clean ?? ""}`;
    expect((await get(plain, path)).statusCode).toBe(200);
    const root = { organizationId: w.a, actor: actorOf(w.root) };
    const cataloger = { organizationId: w.a, actor: actorOf(w.cataloger) };
    // A cataloger may take files off the public, never put them back.
    expect(await w.service.setAssetHidden(cataloger, record, { hidden: true })).toMatchObject({
      ok: true,
      value: { hidden: true, canHide: true, canShow: false },
    });
    expect((await get(plain, path)).statusCode).toBe(404);
    expect((await get(plain, `/records/${record}/manifest`)).statusCode).toBe(404);
    // The asset itself is still public, with no files.
    expect((await listed(plain, record)) ?? []).toEqual([]);
    expect(await w.service.setAssetHidden(cataloger, record, { hidden: false })).toMatchObject({
      ok: false,
      issues: [{ code: "not_permitted" }],
    });
    // Not a digital asset; a malformed request; nothing logged twice.
    expect(await w.service.setAssetHidden(root, ids.withdrawn, { hidden: "yes" })).toMatchObject({
      ok: false,
      issues: [{ code: "invalid_request" }],
    });
    expect(await w.service.setAssetHidden(root, record, { hidden: true })).toMatchObject({
      ok: true,
      value: { hidden: true },
    });
    expect(await w.service.setAssetHidden(root, record, { hidden: false })).toMatchObject({
      ok: true,
      value: { hidden: false, hiddenAt: null },
    });
    expect((await get(plain, path)).statusCode).toBe(200);
    const log = await w.db.rows<{ action: string }>(sql`
      SELECT action FROM public.hidden_asset_events WHERE record_id = ${record}::uuid
      ORDER BY occurred_at, id`);
    expect(log.map((r) => r.action)).toEqual(["hidden", "shown"]);
    // The audit trail lists both, newest first (T-132b), and pages past them.
    const trail = await w.service.auditTrail(root, { record, limit: 1 });
    expect(trail).toMatchObject({
      ok: true,
      value: { entries: [{ type: "hidden_asset", hidden: false, recordId: record }] },
    });
    const next = trail.ok ? trail.value.next : null;
    expect(next).toMatch(/_u[0-9a-f-]{36}$/);
    expect(await w.service.auditTrail(root, { record, limit: 1, after: next ?? "" })).toMatchObject(
      {
        ok: true,
        value: { entries: [{ type: "hidden_asset", hidden: true, recordId: record }] },
      },
    );
    // The writer can't rewrite the log, and only an asset is ever hidden.
    await expect(w.db.execute(sql`DELETE FROM public.hidden_asset_events`)).rejects.toMatchObject({
      code: "23000",
    });
  });

  it("refuses a client past its downloads at once", async () => {
    const sites = await checkPublicSites(w.db, reader, [{ origin: PUBLIC, siteId: w.a1 }]);
    const capped = await buildServer({
      env: { OCULUS_ORIGINS: PUBLIC },
      logger: false,
      routes: publicApiRoutes({ db: reader, sites, files: { store, downloads: { perClient: 0 } } }),
    });
    try {
      const r = await get(capped, `/records/${ids.published ?? ""}/files/${ids.clean ?? ""}`);
      expect([r.statusCode, r.json()]).toEqual([429, { error: "too_many_downloads" }]);
    } finally {
      await capped.close();
    }
  });

  // From T-058a's Stage 2 review (W14): the cap was checked on arrival but a
  // stream was counted only once the reply opened it, after the reads, so
  // requests arriving together all passed the check.
  it("keeps a burst from one address to its cap, and frees the count however a reply ends", async () => {
    const sites = await checkPublicSites(w.db, reader, [{ origin: PUBLIC, siteId: w.a1 }]);
    const capped = await buildServer({
      env: { OCULUS_ORIGINS: PUBLIC },
      logger: false,
      routes: publicApiRoutes({ db: reader, sites, files: { store, downloads: { perClient: 1 } } }),
    });
    const path = `/records/${ids.published ?? ""}/files/${ids.clean ?? ""}`;
    try {
      const burst = await Promise.all([get(capped, path), get(capped, path), get(capped, path)]);
      expect(burst.map((r) => r.statusCode).sort()).toEqual([200, 429, 429]);
      // Freed after a download sent whole, a 404, and a HEAD (nothing opened).
      expect((await get(capped, path)).statusCode).toBe(200);
      expect(
        (await get(capped, `/records/${ids.published ?? ""}/files/${newRecordId()}`)).statusCode,
      ).toBe(404);
      expect((await get(capped, path)).statusCode).toBe(200);
      const head = await capped.inject({
        method: "HEAD",
        url: path,
        headers: { host: "127.0.0.1" },
      });
      expect(head.statusCode).toBe(200);
      expect((await get(capped, path)).statusCode).toBe(200);
    } finally {
      await capped.close();
    }
  });

  /** A files folder whose checks hang until `comeBack()`; `checks` counts those started. */
  function hangingStore() {
    const waiting: (() => void)[] = [];
    const state = { hang: true, failing: false, checks: 0 };
    const hung: FileStore = {
      ...store,
      openContent: (...args) => {
        state.checks += 1;
        if (state.failing) {
          return Promise.reject(new Error("an invented failure at /an/invented/path"));
        }
        if (!state.hang) return store.openContent(...args);
        return new Promise((resolve, reject) => {
          waiting.push(() => {
            store.openContent(...args).then(resolve, reject);
          });
        });
      },
    };
    const comeBack = async (): Promise<void> => {
      for (const go of waiting.splice(0)) go();
      await new Promise((r) => setTimeout(r, 50));
    };
    return { hung, state, comeBack };
  }

  // S-081 (3): a storage mount that stops answering under `openContent`
  // left the handler waiting, and its client's count held until restart.
  // S-101b: the count is kept while the given-up check still runs (it still
  // holds a file thread), and freed when the check comes back.
  it("answers busy when the files folder doesn't answer in time, and frees the count when the check comes back", async () => {
    const sites = await checkPublicSites(w.db, reader, [{ origin: PUBLIC, siteId: w.a1 }]);
    const { hung, state, comeBack } = hangingStore();
    const log: unknown[] = [];
    const slow = await buildServer({
      env: { OCULUS_ORIGINS: PUBLIC },
      logger: false,
      routes: publicApiRoutes({
        db: reader,
        sites,
        log: (r) => log.push(r),
        files: { store: hung, downloads: { perClient: 1, openMs: 50 } },
      }),
    });
    const path = `/records/${ids.published ?? ""}/files/${ids.clean ?? ""}`;
    try {
      const r = await get(slow, path);
      expect([r.statusCode, r.json()]).toEqual([503, { error: "busy" }]);
      expect(log).toContainEqual({
        event: "service_error",
        operation: "publicFile",
        name: "timeout",
      });
      // The check is still out: the address's one download is still counted.
      state.hang = false;
      expect((await get(slow, path)).statusCode).toBe(429);
      // It comes back: free again.
      await comeBack();
      expect((await get(slow, path)).statusCode).toBe(200);
      // A check that fails outright is unavailable, logged by its class
      // only (never its message, which could hold a path), and frees the count.
      state.failing = true;
      const broken = await get(slow, path);
      expect([broken.statusCode, broken.json()]).toEqual([503, { error: "unavailable" }]);
      expect(log).toContainEqual({
        event: "service_error",
        operation: "publicFile",
        name: "Error",
      });
      expect(JSON.stringify(log)).not.toContain("invented");
      state.failing = false;
      expect((await get(slow, path)).statusCode).toBe(200);
    } finally {
      await slow.close();
    }
    expect(() =>
      publicApiRoutes({ db: reader, sites, files: { store, downloads: { openMs: 0 } } }),
    ).toThrow(RangeError);
  });

  // S-081 (3): whatever else a handler waits on, the handler timeout's 503
  // (or the client leaving) frees the count: the request's signal. S-101b:
  // but not before what the handler was waiting for has settled, so a
  // client that leaves and comes back can't run more lookups than its cap.
  it("keeps the count of a request that ended until its lookup settles, then frees it", async () => {
    const sites = await checkPublicSites(w.db, reader, [{ origin: PUBLIC, siteId: w.a1 }]);
    const { hung, state, comeBack } = hangingStore();
    const slow = await buildServer({
      env: { OCULUS_ORIGINS: PUBLIC },
      logger: false,
      timeouts: { handler: 300 },
      // The open's own limit is far off: only the handler timeout ends the request.
      routes: publicApiRoutes({
        db: reader,
        sites,
        files: { store: hung, downloads: { perClient: 1, openMs: 600_000 } },
      }),
    });
    const path = `/records/${ids.published ?? ""}/files/${ids.clean ?? ""}`;
    try {
      expect((await get(slow, path)).statusCode).toBe(503);
      // The request is over; its lookup isn't. Coming back doesn't start another.
      state.hang = false;
      const before = state.checks;
      expect((await get(slow, path)).statusCode).toBe(429);
      expect(state.checks).toBe(before);
      await comeBack();
      expect((await get(slow, path)).statusCode).toBe(200);
    } finally {
      await slow.close();
    }
  });

  // S-101b (4): a check given up after its time limit still holds one of
  // Node's four file threads until the mount answers; after four, every
  // file call of the server waited.
  it("starts no new check of the files folder while given-up checks are still out", async () => {
    const sites = await checkPublicSites(w.db, reader, [{ origin: PUBLIC, siteId: w.a1 }]);
    const { hung, state, comeBack } = hangingStore();
    const log: unknown[] = [];
    const slow = await buildServer({
      env: { OCULUS_ORIGINS: PUBLIC },
      logger: false,
      routes: publicApiRoutes({
        db: reader,
        sites,
        log: (r) => log.push(r),
        files: { store: hung, downloads: { perClient: 8, openMs: 50, hungChecks: 1 } },
      }),
    });
    const path = `/records/${ids.published ?? ""}/files/${ids.clean ?? ""}`;
    try {
      expect((await get(slow, path)).statusCode).toBe(503);
      expect(state.checks).toBe(1);
      // The next download is busy at once, and asks the files folder nothing.
      const next = await get(slow, path);
      expect([next.statusCode, next.json()]).toEqual([503, { error: "busy" }]);
      expect(state.checks).toBe(1);
      expect(log).toContainEqual({
        event: "service_error",
        operation: "publicFile",
        name: "checks_hung",
      });
      // The record itself still answers: only downloads wait for the mount.
      expect((await get(slow, `/records/${ids.published ?? ""}`)).statusCode).toBe(200);
      state.hang = false;
      await comeBack();
      expect((await get(slow, path)).statusCode).toBe(200);
    } finally {
      await slow.close();
    }
    expect(() =>
      publicApiRoutes({ db: reader, sites, files: { store, downloads: { hungChecks: 0 } } }),
    ).toThrow(RangeError);
  });

  // S-101b (6): each address was held to its own cap, and nothing held all
  // of them together.
  it("holds every address together to a total, answering busy past it", async () => {
    const sites = await checkPublicSites(w.db, reader, [{ origin: PUBLIC, siteId: w.a1 }]);
    const { hung, state, comeBack } = hangingStore();
    const capped = await buildServer({
      env: { OCULUS_ORIGINS: PUBLIC },
      logger: false,
      routes: publicApiRoutes({
        db: reader,
        sites,
        files: { store: hung, downloads: { perClient: 8, total: 1, openMs: 600_000 } },
      }),
    });
    const path = `/records/${ids.published ?? ""}/files/${ids.clean ?? ""}`;
    const from = (remoteAddress: string) =>
      capped.inject({ method: "GET", url: path, headers: { host: "127.0.0.1" }, remoteAddress });
    try {
      // One address's download is under way (its copy is being checked)…
      const first = from("203.0.113.5");
      await vi.waitFor(() => {
        expect(state.checks).toBe(1);
      });
      // …so another address is busy, not refused as if it had too many.
      const other = await from("203.0.113.77");
      expect([other.statusCode, other.json()]).toEqual([503, { error: "busy" }]);
      state.hang = false;
      await comeBack();
      expect((await first).statusCode).toBe(200);
      expect((await from("203.0.113.77")).statusCode).toBe(200);
    } finally {
      await capped.close();
    }
    expect(() =>
      publicApiRoutes({ db: reader, sites, files: { store, downloads: { total: 0 } } }),
    ).toThrow(RangeError);
  });

  it("takes the total of public downloads from its setting, and refuses a malformed one", () => {
    expect(MAX_PUBLIC_DOWNLOADS_TOTAL).toBe(64);
    expect(publicDownloadsTotalFromEnv({})).toBeUndefined();
    expect(publicDownloadsTotalFromEnv({ [PUBLIC_DOWNLOADS_TOTAL_ENV]: " " })).toBeUndefined();
    expect(publicDownloadsTotalFromEnv({ [PUBLIC_DOWNLOADS_TOTAL_ENV]: " 1 " })).toBe(1);
    expect(publicDownloadsTotalFromEnv({ [PUBLIC_DOWNLOADS_TOTAL_ENV]: "4096" })).toBe(4096);
    for (const bad of ["0", "4097", "10000", "-1", "4.5", "08", "many", "1e2", "0x10"]) {
      expect(() => publicDownloadsTotalFromEnv({ [PUBLIC_DOWNLOADS_TOTAL_ENV]: bad }), bad).toThrow(
        /OCULUS_PUBLIC_DOWNLOADS_TOTAL must be a whole number from 1 to 4096/,
      );
    }
  });

  // D-182: eight at once by default, and a setting for hosts whose visitors share an address.
  it("takes the downloads per address from its setting, and refuses a malformed one", () => {
    expect(MAX_PUBLIC_DOWNLOADS).toBe(8);
    expect(publicDownloadsFromEnv({})).toBeUndefined();
    expect(publicDownloadsFromEnv({ [PUBLIC_DOWNLOADS_ENV]: "  " })).toBeUndefined();
    expect(publicDownloadsFromEnv({ [PUBLIC_DOWNLOADS_ENV]: " 1 " })).toBe(1);
    expect(publicDownloadsFromEnv({ [PUBLIC_DOWNLOADS_ENV]: "256" })).toBe(256);
    for (const bad of ["0", "257", "1000", "-1", "4.5", "08", "eight", "1e2", "0x10"]) {
      expect(() => publicDownloadsFromEnv({ [PUBLIC_DOWNLOADS_ENV]: bad }), bad).toThrow(
        /OCULUS_PUBLIC_DOWNLOADS_PER_ADDRESS must be a whole number from 1 to 256/,
      );
    }
  });

  it("is read through a public reader that still holds no table privilege", async () => {
    expect(await checkPublicReaderConnection(reader)).toEqual([]);
    await expect(reader.rows(sql`SELECT * FROM public.stored_files`)).rejects.toThrow(
      /permission denied/,
    );
    // The function answers nothing for a record that isn't public on the site.
    const rows = await reader.rows<{ files: unknown }>(sql`
      SELECT public.public_record_files(${w.a}::uuid, ${w.a1}::uuid, ${ids.draft ?? ""}::uuid)
        AS files`);
    expect(rows).toEqual([{ files: [] }]);
    const other = await reader.rows<{ files: unknown }>(sql`
      SELECT public.public_record_files(${w.a}::uuid, ${w.a1}::uuid, ${ids.otherSite ?? ""}::uuid)
        AS files`);
    expect(other).toEqual([{ files: [] }]);
  });

  // T-058b (D-131): IIIF Presentation 3.0 manifests.
  it("answers a IIIF manifest with a canvas per listed image, sized from its header", async () => {
    const r = await get(plain, `/iiif/${ids.images ?? ""}/manifest`);
    expect(r.statusCode, r.body).toBe(200);
    expect(r.headers["content-type"]).toBe("application/ld+json; charset=utf-8");
    expect(r.headers["cache-control"]).toBe("no-store");
    // Any page may fetch it (T-058f); the record and its files stay same-origin.
    expect(r.headers["access-control-allow-origin"]).toBe("*");
    expect(
      (await get(plain, `/records/${ids.images ?? ""}`)).headers["access-control-allow-origin"],
    ).toBeUndefined();
    expect(
      (await get(plain, `/records/${ids.images ?? ""}/files/${ids.png1 ?? ""}`)).headers[
        "access-control-allow-origin"
      ],
    ).toBeUndefined();
    const manifest = r.json<Record<string, unknown>>();
    const base = `${PUBLIC}/iiif/${ids.images ?? ""}`;
    expect(manifest).toMatchObject({
      "@context": "http://iiif.io/api/presentation/3/context.json",
      id: `${base}/manifest`,
      type: "Manifest",
      label: { none: ["An invented photograph"] },
      rights: "http://rightsstatements.org/vocab/InC/1.0/",
      seeAlso: [{ id: `${PUBLIC}/records/${ids.images ?? ""}`, type: "Dataset" }],
    });
    const canvases = manifest.items as Record<string, unknown>[];
    expect(canvases.map((c) => [c.id, c.width, c.height])).toEqual([
      [`${base}/canvas/${ids.png1 ?? ""}`, 640, 480],
      [`${base}/canvas/${ids.png2 ?? ""}`, 300, 900],
      [`${base}/canvas/${ids.webp ?? ""}`, 120, 80],
    ]);
    const body = (
      (canvases[0]?.items as Record<string, unknown>[])[0]?.items as Record<string, unknown>[]
    )[0]?.body as Record<string, unknown>;
    expect(body).toEqual({
      id: `${PUBLIC}/records/${ids.images ?? ""}/files/${ids.png1 ?? ""}`,
      type: "Image",
      format: "image/png",
      width: 640,
      height: 480,
    });
    // No file names, nothing staff-only.
    expect(r.body).not.toContain("first.png");
    expect(r.body).not.toContain("caption");
    // The flagged image is no canvas, by ID or by name.
    expect(r.body).not.toContain(ids.flaggedPng ?? "none");
    expect(r.body).not.toContain("flagged");
    // The same again (sizes remembered) is the same manifest.
    expect((await get(plain, `/iiif/${ids.images ?? ""}/manifest`)).body).toBe(r.body);
  });

  it("answers the unknown path's 404 for a manifest of anything else", async () => {
    const unknown = await get(plain, "/no-such-path");
    for (const [server, url] of [
      [plain, `/iiif/${ids.textOnly ?? ""}/manifest`],
      [plain, `/iiif/${ids.draft ?? ""}/manifest`],
      [plain, `/iiif/${ids.otherSite ?? ""}/manifest`],
      [plain, `/iiif/${ids.withdrawn ?? ""}/manifest`],
      // With images of their own (Stage 2 review): still nothing to tell apart.
      [plain, `/iiif/${ids.draftImages ?? ""}/manifest`],
      [plain, `/iiif/${ids.otherSiteImages ?? ""}/manifest`],
      [plain, `/iiif/${newRecordId()}/manifest`],
      [plain, "/iiif/not-an-id/manifest"],
    ] as const) {
      const r = await get(server, url);
      expect([url, r.statusCode, r.body]).toEqual([url, 404, unknown.body]);
      expect(r.headers["access-control-allow-origin"]).toBeUndefined();
    }
    const admin = await get(plain, `/iiif/${ids.images ?? ""}/manifest`, "localhost");
    expect([admin.statusCode, admin.headers["access-control-allow-origin"]]).toEqual([
      404,
      undefined,
    ]);
  });

  it("opens only the manifest and its search to other origins, and no staff route (T-058f, T-157b)", async () => {
    const sites = await checkPublicSites(w.db, reader, [{ origin: PUBLIC, siteId: w.a1 }]);
    const open = (routes: readonly { method: string; path: string; anyOrigin?: boolean }[]) =>
      routes.filter((r) => r.anyOrigin === true).map((r) => `${r.method} ${r.path}`);
    expect(open(publicApiRoutes({ db: reader, sites, files: { store } }))).toEqual([
      "GET /iiif/:id/manifest",
      // Other sites' viewers search inside an item as they read its manifest (T-157b).
      "GET /iiif/:id/search",
    ]);
    const service = createService(w.db, { files: store });
    expect(open(staffApiRoutes({ db: w.db, service, files: store }))).toEqual([]);
  });

  // From the Stage 2 review (W11 second run).
  describe("a manifest's header reads", () => {
    /** Public routes of their own (nothing remembered yet) over a watched store. */
    const fresh = async (manifestSizings?: number) => {
      const reads = vi.fn<FileStore["readContent"]>((...args) => store.readContent(...args));
      const watched: FileStore = { ...store, readContent: reads };
      const logged: unknown[] = [];
      const sites = await checkPublicSites(w.db, reader, [{ origin: PUBLIC, siteId: w.a1 }]);
      const server = await buildServer({
        env: { OCULUS_ORIGINS: `${ADMIN},${PUBLIC}` },
        logger: false,
        routes: publicApiRoutes({
          db: reader,
          sites,
          log: (entry) => logged.push(entry),
          files: { store: watched, ...(manifestSizings === undefined ? {} : { manifestSizings }) },
        }),
      });
      return { server, reads, logged };
    };

    it("are made once per image, however many visitors ask, then remembered", async () => {
      const { server, reads } = await fresh();
      try {
        const url = `/iiif/${ids.images ?? ""}/manifest`;
        const together = await Promise.all([get(server, url), get(server, url)]);
        expect(together.map((r) => r.statusCode)).toEqual([200, 200]);
        expect(together[1].body).toBe(together[0].body);
        // Three served images (the flagged one and the text file are never read).
        expect(reads).toHaveBeenCalledTimes(3);
        expect((await get(server, url)).statusCode).toBe(200);
        expect(reads).toHaveBeenCalledTimes(3);
      } finally {
        await server.close();
      }
    });

    it("answer a withdrawn record's manifest 404 even with its sizes remembered", async () => {
      const { server } = await fresh();
      try {
        const url = `/iiif/${ids.laterWithdrawn ?? ""}/manifest`;
        expect((await get(server, url)).statusCode).toBe(200);
        ok(
          await w.service.withdraw(
            { organizationId: w.a, actor: actorOf(w.root) },
            (ids.laterWithdrawn ?? "") as never,
            { expectedVersion: 2 },
          ),
        );
        const unknown = await get(server, "/no-such-path");
        const gone = await get(server, url);
        expect([gone.statusCode, gone.body]).toEqual([404, unknown.body]);
      } finally {
        await server.close();
      }
    });

    it("are a fault when a stored copy is missing: 503, logged by a fixed code, never a manifest with pages missing", async () => {
      const { server, reads, logged } = await fresh();
      try {
        const url = `/iiif/${ids.images ?? ""}/manifest`;
        reads.mockResolvedValueOnce(pngOf(640, 480, new Uint8Array([0])));
        reads.mockResolvedValueOnce(undefined);
        const r = await get(server, url);
        expect([r.statusCode, r.json()]).toEqual([503, { error: "unavailable" }]);
        expect(logged).toEqual([
          { event: "service_error", operation: "publicManifest", name: "missing_copy" },
        ]);
        reads.mockRejectedValueOnce(new RangeError("an invented storage fault at /private/path"));
        const failed = await get(server, url);
        expect(failed.statusCode).toBe(503);
        expect(JSON.stringify(logged)).not.toContain("private");
        // Not remembered as missing: the next request reads again and answers.
        expect((await get(server, url)).statusCode).toBe(200);
      } finally {
        await server.close();
      }
    });

    it("are held to a few manifests at once; one already sized still answers", async () => {
      const { server, reads } = await fresh(1);
      try {
        const sized = `/iiif/${ids.images2 ?? ""}/manifest`;
        expect((await get(server, sized)).statusCode).toBe(200);
        let release: (bytes: Uint8Array | undefined) => void = () => undefined;
        reads.mockImplementationOnce(
          () =>
            new Promise<Uint8Array | undefined>((resolve) => {
              release = resolve;
            }),
        );
        const slow = get(server, `/iiif/${ids.images ?? ""}/manifest`);
        await vi.waitFor(() => {
          expect(reads).toHaveBeenCalledTimes(2);
        });
        const second = await get(server, `/iiif/${ids.images ?? ""}/manifest`);
        expect([second.statusCode, second.json()]).toEqual([503, { error: "busy" }]);
        expect(second.headers["access-control-allow-origin"]).toBeUndefined();
        expect((await get(server, sized)).statusCode).toBe(200);
        release(pngOf(640, 480, new Uint8Array([0])));
        expect((await slow).statusCode).toBe(200);
        // The count was given back: the next sizing is taken.
        expect((await get(server, `/iiif/${ids.images ?? ""}/manifest`)).statusCode).toBe(200);
      } finally {
        await server.close();
      }
    });
  });

  // T-058e: items shared in from another site list and send their files as
  // their home site does, by its rules.
  it("lists and sends a shared item's files from its home organization, by its rules", async () => {
    const home = { organizationId: w.b, actor: actorOf(w.root) };
    ok(
      await w.service.saveDublinCoreMapping(
        home,
        "t-asset",
        { entries: [{ field: "rights", term: "rights" }] },
        { expectedVersion: 0 },
      ),
    );
    const tokenB = (await fullSession(w.db, w.root, w.b)).token;
    const item = await makeAs(w, w.b, w.b1, asset("An invented library letter"));
    const letter = Buffer.from("An invented letter from the library.");
    const kept = await upload(item, letter, "Library private name.txt", tokenB);
    const flagged = await upload(item, Buffer.from("Flagged at the library."), "x.txt", tokenB);
    await publishAs(w, w.b, item);
    await w.db.transaction(async (tx) => {
      const sha = await shaOf(flagged);
      await queueScan(tx, w.b, sha);
      await recordScanResult(
        tx,
        w.b,
        sha,
        { state: "infected", signature: "Oculus.Invented.Marker" },
        "system:virus-scan",
        0,
      );
    });
    const share = ok(
      await w.service.offerRecord(
        { ...home, siteId: w.b1 },
        { recordId: item, targetOrganizationId: w.a, targetSiteId: w.a1 },
      ),
    );
    // Offered but not accepted: nothing.
    expect((await get(plain, `/records/${item}/files/${kept}`)).statusCode).toBe(404);
    ok(
      await w.service.acceptShare(
        { organizationId: w.a, actor: actorOf(w.root), siteId: w.a1 },
        share.id,
      ),
    );
    const r = await get(plain, `/records/${item}`);
    expect(r.statusCode, r.body).toBe(200);
    const body = r.json<{ files?: Listed[]; sharedFrom?: unknown }>();
    expect(body.sharedFrom).toBeDefined();
    // The library has no public host here: the files are under this host's URL.
    expect(body.files).toEqual([
      {
        id: kept,
        url: `${PUBLIC}/records/${item}/files/${kept}`,
        size: letter.length,
        mediaType: "text/plain",
      },
    ]);
    expect(r.body).not.toContain("Library private name");
    const sent = await get(plain, `/records/${item}/files/${kept}`);
    expect(sent.statusCode).toBe(200);
    expect(sent.rawPayload.equals(letter)).toBe(true);
    // The home organization's quarantine holds here too.
    expect((await get(plain, `/records/${item}/files/${flagged}`)).statusCode).toBe(404);
    // A file of the receiving organization's under the shared item's ID: never.
    expect((await get(plain, `/records/${item}/files/${ids.clean ?? ""}`)).statusCode).toBe(404);
    // Once the home site takes the share back, nothing.
    ok(await w.service.withdrawShare({ ...home, siteId: w.b1 }, share.id));
    expect((await get(plain, `/records/${item}/files/${kept}`)).statusCode).toBe(404);
    expect((await get(plain, `/records/${item}`)).statusCode).toBe(404);
  });

  it("names a shared item's files under its home site's host when it has one", async () => {
    const item = await makeAs(w, w.a, w.a2, asset("An invented letter from A2"));
    const letter = Buffer.from("An invented letter from the second site.");
    const file = await upload(item, letter, "a2-letter.txt");
    await publishAs(w, w.a, item);
    const share = ok(
      await w.service.offerRecord(
        { organizationId: w.a, actor: actorOf(w.root), siteId: w.a2 },
        { recordId: item, targetOrganizationId: w.a, targetSiteId: w.a1 },
      ),
    );
    ok(
      await w.service.acceptShare(
        { organizationId: w.a, actor: actorOf(w.root), siteId: w.a1 },
        share.id,
      ),
    );
    const PUBLIC2 = "http://[::1]";
    const sites = await checkPublicSites(w.db, reader, [
      { origin: PUBLIC, siteId: w.a1 },
      { origin: PUBLIC2, siteId: w.a2 },
    ]);
    const both = await buildServer({
      env: { OCULUS_ORIGINS: `${PUBLIC},${PUBLIC2}` },
      logger: false,
      routes: publicApiRoutes({ db: reader, sites, files: { store } }),
    });
    try {
      const r = await get(both, `/records/${item}`);
      expect(r.json<{ files?: Listed[] }>().files?.map((f) => f.url)).toEqual([
        `${PUBLIC2}/records/${item}/files/${file}`,
      ]);
      // Sent by either host.
      for (const host of ["127.0.0.1", "[::1]"]) {
        const sent = await get(both, `/records/${item}/files/${file}`, host);
        expect([host, sent.statusCode]).toEqual([host, 200]);
        expect(sent.rawPayload.equals(letter)).toBe(true);
      }
    } finally {
      await both.close();
    }
  });
});

// Usage statistics (T-151, D-631): a download counted (never who), written in
// one batch, and read back on the site's Statistics screen and as CSV.
describe("usage statistics of a public site's downloads (T-151)", () => {
  it("counts a visitor's download, not a bot's, and shows it to the site's managers only", async () => {
    const { UsageCounter } = await import("./usage-counter.js");
    const { addUsageCounts } = await import("@oculus/db/on-demand");
    const usage = new UsageCounter({ write: (rows) => addUsageCounts(w.db, rows), flushMs: 0 });
    const sites = await checkPublicSites(w.db, reader, [{ origin: PUBLIC, siteId: w.a1 }]);
    const server = await buildServer({
      env: { OCULUS_ORIGINS: `${ADMIN},${PUBLIC}` },
      logger: false,
      routes: publicApiRoutes({ db: reader, sites, files: { store }, usage }),
    });
    try {
      const path = `/records/${ids.published ?? ""}/files/${ids.clean ?? ""}`;
      const browser = "Mozilla/5.0 (X11; Linux x86_64) InventedBrowser/1.0";
      for (const agent of [browser, browser, "Googlebot/2.1 (+http://www.google.com/bot.html)"]) {
        const r = await server.inject({
          method: "GET",
          url: path,
          headers: { host: "127.0.0.1", "user-agent": agent },
        });
        expect(r.statusCode).toBe(200);
      }
      expect(usage.waiting).toBe(1);
      await usage.flush();
      const rows = await w.db.rows<{ kind: string; subject: string; count: string }>(sql`
        SELECT kind, subject, count::text AS count FROM public.usage_counts
        WHERE organization_id = ${w.a}::uuid AND site_id = ${w.a1}::uuid`);
      expect(rows).toEqual([{ kind: "download", subject: ids.published, count: "2" }]);
    } finally {
      await server.close();
    }
    const today = new Date().toISOString().slice(0, 10);
    const ask = async (as: string, query: string) =>
      staff.inject({
        method: "GET",
        url: `/api/sites/${w.a1}/statistics?${query}`,
        headers: {
          host: "localhost",
          origin: ADMIN,
          cookie: `${OCULUS_COOKIES.session}=${as}`,
          [CSRF_HEADER]: csrfTokenFor(as) ?? "",
        },
      });
    const r = await ask(token, `from=${today}&to=${today}&unit=day`);
    expect(r.statusCode, r.body).toBe(200);
    const report = r.json<{
      totals: { downloads: number };
      topDownloads: { recordId: string; title: string | null; count: number }[];
    }>();
    expect(report.totals.downloads).toBe(2);
    expect(report.topDownloads).toEqual([
      { recordId: ids.published, title: "An invented public letter", count: 2 },
    ]);
    const csv = await ask(token, `from=${today}&to=${today}&unit=day&format=csv`);
    expect(csv.statusCode).toBe(200);
    expect(csv.headers["content-disposition"]).toContain(".csv");
    expect(csv.body).toContain(`"An invented public letter","${ids.published ?? ""}","2"`);
    // A cataloger isn't the site's manager: as a missing site.
    const cataloger = (await fullSession(w.db, w.cataloger, w.a)).token;
    const refused = await ask(cataloger, `from=${today}&to=${today}&unit=day`);
    expect(refused.statusCode).toBe(404);
    // Days that aren't days, and a span too long by day, are refused plainly.
    expect((await ask(token, "from=2026-02-30&to=2026-03-01&unit=day")).statusCode).toBe(422);
    expect((await ask(token, "from=2024-01-01&to=2026-01-01&unit=day")).statusCode).toBe(422);
  });
});

// Label scans (T-166): a label's QR code address counted as a scan (never
// who), and the scans shown to the site's managers, a title only for a
// record of this site.
describe("usage statistics of a public site's label scans (T-166)", () => {
  it("counts a visitor's scan of /r/<id> and reports it, with no title for an unknown record", async () => {
    const { UsageCounter } = await import("./usage-counter.js");
    const { addUsageCounts } = await import("@oculus/db/on-demand");
    const usage = new UsageCounter({ write: (rows) => addUsageCounts(w.db, rows), flushMs: 0 });
    const sites = await checkPublicSites(w.db, reader, [{ origin: PUBLIC, siteId: w.a1 }]);
    const server = await buildServer({
      env: { OCULUS_ORIGINS: `${ADMIN},${PUBLIC}` },
      logger: false,
      routes: publicApiRoutes({ db: reader, sites, files: { store }, usage }),
    });
    const unknown = "e9999999-9999-4999-8999-999999999999";
    try {
      const browser = "Mozilla/5.0 (iPhone) InventedBrowser/1.0";
      for (const id of [ids.published ?? "", ids.published ?? "", unknown]) {
        const r = await server.inject({
          method: "GET",
          url: `/r/${id}`,
          headers: { host: "127.0.0.1", "user-agent": browser },
        });
        expect(r.statusCode).toBe(302);
      }
      await usage.flush();
    } finally {
      await server.close();
    }
    const today = new Date().toISOString().slice(0, 10);
    const r = await staff.inject({
      method: "GET",
      url: `/api/sites/${w.a1}/statistics?from=${today}&to=${today}&unit=day`,
      headers: {
        host: "localhost",
        origin: ADMIN,
        cookie: `${OCULUS_COOKIES.session}=${token}`,
        [CSRF_HEADER]: csrfTokenFor(token) ?? "",
      },
    });
    expect(r.statusCode, r.body).toBe(200);
    const report = r.json<{
      totals: { scans: number };
      periods: { scans: number }[];
      topScans: { recordId: string; title: string | null; count: number }[];
    }>();
    expect(report.totals.scans).toBe(3);
    expect(report.periods.map((p) => p.scans)).toEqual([3]);
    expect(report.topScans).toEqual([
      { recordId: ids.published, title: "An invented public letter", count: 2 },
      { recordId: unknown, title: null, count: 1 },
    ]);
  });
});
