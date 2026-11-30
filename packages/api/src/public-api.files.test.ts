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
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { csrfTokenFor, newRecordId, newSiteId } from "@oculus/core";
import {
  checkPublicReaderConnection,
  grantPublicReaderRole,
  openDatabase,
  queueScan,
  recordScanResult,
  sql,
  type Database,
  type Queryable,
} from "@oculus/db";
import { createService, openFileStore, type FileStore } from "@oculus/service";
import type { FastifyInstance } from "fastify";
import { testServerUrl } from "../../db/src/test-database.fixtures.js";
import { OCULUS_COOKIES } from "./cookies.js";
import { publicApiRoutes, publicFileName } from "./public-api.js";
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
  await publishAs(w, w.a, ids.images);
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
      homepage: [{ id: `${PUBLIC}/records/${ids.images ?? ""}`, type: "Text" }],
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
      [plain, `/iiif/${newRecordId()}/manifest`],
      [plain, "/iiif/not-an-id/manifest"],
    ] as const) {
      const r = await get(server, url);
      expect([url, r.statusCode, r.body]).toEqual([url, 404, unknown.body]);
      expect(r.headers["access-control-allow-origin"]).toBeUndefined();
    }
    expect((await get(plain, `/iiif/${ids.images ?? ""}/manifest`, "localhost")).statusCode).toBe(
      404,
    );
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
