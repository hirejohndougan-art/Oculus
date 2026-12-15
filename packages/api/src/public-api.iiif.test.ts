// The IIIF Image API on the public sites (T-058c3, D-136): a published
// image file's info.json and renderings, behind exactly the download
// route's checks (T-058a); CORS so other sites' viewers can load them,
// while a stored file's own download stays same-origin; the spec's 400 and
// 501 before anything is decoded; everything a visitor isn't shown the
// unknown path's 404. Every record and image here is invented.
import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { csrfTokenFor, newSiteId } from "@oculus/core";
import {
  grantPublicReaderRole,
  openDatabase,
  queueScan,
  recordScanResult,
  sql,
  type Database,
  type Queryable,
} from "@oculus/db";
import {
  createService,
  createInProcessRenderer,
  createThumbnailRenderer,
  makeWantedThumbnails,
  openFileStore,
  type FileStore,
  type ThumbnailRenderer,
} from "@oculus/service";
import type { FastifyInstance } from "fastify";
import { testServerUrl } from "../../db/src/test-database.fixtures.js";
import { decodeJpeg, makeJpeg } from "../../service/src/images.fixtures.js";
import { OCULUS_COOKIES } from "./cookies.js";
import { iiifImageReply, iiifInfoReply, isFileReply, isIiifReply } from "./file-replies.js";
import { publicApiRoutes, watermarkTextOf } from "./public-api.js";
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

const ADMIN = "http://localhost";
const PUBLIC = "http://127.0.0.1";

let w: World;
let reader: Database;
let readerRole: string;
let filesDir: string;
let store: FileStore;
let renderer: ThumbnailRenderer;
let staff: FastifyInstance;
let app: FastifyInstance;
let token = "";
const ids: Record<string, string> = {};

async function withRole(q: Queryable, statement: string, role: string): Promise<void> {
  await q.rows(sql`SELECT set_config('oculus_test.role', ${role}, true),
                          set_config('oculus_test.statement', ${statement}, true)`);
  await q.execute(sql`DO $$ BEGIN
    EXECUTE format(current_setting('oculus_test.statement'), current_setting('oculus_test.role'));
  END $$`);
}

const asset = (title: string) => ({
  kind: "digital_asset",
  mediaType: "image/jpeg",
  title,
  templateKey: "t-asset",
  fields: { rights: { uri: INC } },
});

async function upload(
  record: string,
  body: Buffer,
  name: string,
  session = token,
): Promise<string> {
  const r = await staff.inject({
    method: "POST",
    url: `/api/records/${record}/files`,
    headers: {
      host: "localhost",
      origin: ADMIN,
      cookie: `${OCULUS_COOKIES.session}=${session}`,
      [CSRF_HEADER]: csrfTokenFor(session) ?? "",
      "content-type": "application/octet-stream",
      "if-match": '"v1"',
      [FILE_NAME_HEADER]: encodeURIComponent(name),
    },
    payload: body,
  });
  expect([200, 201], r.body).toContain(r.statusCode);
  return r.json<{ file: { id: string } }>().file.id;
}

const get = (url: string, host = "127.0.0.1") =>
  app.inject({ method: "GET", url, headers: { host } });
const base = (record: string, file: string) => `/records/${record}/files/${file}/iiif`;

/** The first canvas's painted image in a manifest. */
function paintedBody(manifest: unknown): unknown {
  const canvas = (manifest as { items?: { items?: { items?: { body?: unknown }[] }[] }[] })
    .items?.[0];
  return canvas?.items?.[0]?.items?.[0]?.body;
}

beforeAll(async () => {
  w = await makeWorld();
  readerRole = `oculus_t058c3_reader_${newSiteId().slice(0, 8)}`;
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
  filesDir = mkdtempSync(join(tmpdir(), "oculus-t058c3-files-"));
  store = await openFileStore({ dir: filesDir, maxFileBytes: 8 * 1024 * 1024 });
  const service = createService(w.db, { files: store });
  expect(await service.bindFileStore()).toEqual({ ok: true });
  staff = await buildServer({
    env: { OCULUS_ORIGINS: ADMIN },
    logger: false,
    routes: staffApiRoutes({ db: w.db, service, files: store }),
  });
  token = (await fullSession(w.db, w.root, w.a)).token;
  ok(
    await w.service.saveDublinCoreMapping(
      { organizationId: w.a, actor: actorOf(w.root) },
      "t-asset",
      { entries: [{ field: "rights", term: "rights" }] },
      { expectedVersion: 0 },
    ),
  );
  ids.published = await makeAs(w, w.a, w.a1, asset("An invented harbour photograph"));
  ids.image = await upload(ids.published, makeJpeg(1300, 700), "Private donor name.jpg");
  ids.text = await upload(ids.published, Buffer.from("An invented caption."), "caption.txt");
  await publishAs(w, w.a, ids.published);
  ids.draft = await makeAs(w, w.a, w.a1, asset("An invented draft photograph"));
  ids.draftImage = await upload(ids.draft, makeJpeg(64, 64), "draft.jpg");
  ids.withdrawn = await makeAs(w, w.a, w.a1, asset("An invented withdrawn photograph"));
  ids.withdrawnImage = await upload(ids.withdrawn, makeJpeg(80, 60), "gone.jpg");
  await publishAs(w, w.a, ids.withdrawn);

  renderer = createThumbnailRenderer({ maxQueued: 8 });
  const sites = await checkPublicSites(w.db, reader, [{ origin: PUBLIC, siteId: w.a1 }]);
  app = await buildServer({
    env: { OCULUS_ORIGINS: `${ADMIN},${PUBLIC}` },
    logger: false,
    routes: publicApiRoutes({ db: reader, sites, files: { store, iiif: renderer } }),
  });
}, 120_000);

afterAll(async () => {
  await renderer.close();
  await staff.close();
  await app.close();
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

describe("the IIIF Image API on a public host (T-058c3)", () => {
  it("describes a published image in info.json, with CORS, as JSON-LD", async () => {
    const r = await get(`${base(ids.published ?? "", ids.image ?? "")}/info.json`);
    expect(r.statusCode, r.body).toBe(200);
    expect(r.headers["content-type"]).toBe(
      'application/ld+json;profile="http://iiif.io/api/image/3/context.json"',
    );
    expect(r.headers["access-control-allow-origin"]).toBe("*");
    expect(r.headers["cross-origin-resource-policy"]).toBe("cross-origin");
    expect(r.headers["x-content-type-options"]).toBe("nosniff");
    expect(String(r.headers.link)).toContain("level1.json");
    const info = r.json<Record<string, unknown>>();
    expect(info.id).toBe(`${PUBLIC}${base(ids.published ?? "", ids.image ?? "")}`);
    expect([info.width, info.height, info.profile, info.type]).toEqual([
      1300,
      700,
      "level1",
      "ImageService3",
    ]);
    expect(r.body).not.toContain("Private");
  });

  it("redirects the service's base URI to its info.json", async () => {
    const r = await get(base(ids.published ?? "", ids.image ?? ""));
    expect(r.statusCode).toBe(303);
    expect(r.headers.location).toBe(`${base(ids.published ?? "", ids.image ?? "")}/info.json`);
  });

  it("renders tiles and sizes as JPEG that other sites may load", { timeout: 60_000 }, async () => {
    const r = await get(
      `${base(ids.published ?? "", ids.image ?? "")}/0,0,512,512/256,/0/default.jpg`,
    );
    expect(r.statusCode, r.body).toBe(200);
    expect(r.headers["content-type"]).toBe("image/jpeg");
    expect(r.headers["access-control-allow-origin"]).toBe("*");
    expect(decodeJpeg(r.rawPayload)).toMatchObject({ width: 256, height: 256 });
    const full = await get(
      `${base(ids.published ?? "", ids.image ?? "")}/full/!200,200/0/color.jpg`,
    );
    expect(full.statusCode).toBe(200);
    // 700 × 200 / 1300 is 107.7: core rounds a fitted side down (T-058c1's
    // Stage 2 review, on main; this branch had rounded to the nearest).
    expect(decodeJpeg(full.rawPayload)).toMatchObject({ width: 200, height: 107 });
    // The stored file's own download is unchanged: same-origin, no CORS.
    const download = await get(`/records/${ids.published ?? ""}/files/${ids.image ?? ""}`);
    expect(download.statusCode).toBe(200);
    expect(download.headers["cross-origin-resource-policy"]).toBe("same-origin");
    expect(download.headers["access-control-allow-origin"]).toBeUndefined();
  });

  it("answers the spec's 400 and 501", async () => {
    const at = base(ids.published ?? "", ids.image ?? "");
    for (const [path, status, error] of [
      ["/full/1301,/0/default.jpg", 400, "bad_size"],
      ["/full/%5E1301,/0/default.jpg", 501, "upscaling"],
      ["/full/max/0/default.png", 400, "bad_format"],
      ["/full/max/90/default.jpg", 400, "bad_rotation"],
      ["/full/max/0/gray.jpg", 400, "bad_quality"],
      ["/2000,0,10,10/max/0/default.jpg", 400, "empty_region"],
      ["/full/max/0/default", 400, "bad_format"],
    ] as const) {
      const r = await get(`${at}${path}`);
      expect([r.statusCode, r.json()], path).toEqual([status, { error }]);
    }
  });

  it("answers everything a visitor isn't shown as the unknown path's 404, byte for byte", async () => {
    const unknown = await get("/no-such-path");
    expect(unknown.statusCode).toBe(404);
    for (const path of [
      `${base(ids.published ?? "", ids.text ?? "")}/info.json`,
      `${base(ids.published ?? "", ids.text ?? "")}/full/max/0/default.jpg`,
      `${base(ids.draft ?? "", ids.draftImage ?? "")}/info.json`,
      `${base(ids.published ?? "", ids.draftImage ?? "")}/info.json`,
      `${base(ids.draft ?? "", ids.draftImage ?? "")}/full/max/0/default.jpg`,
      `${base(ids.published ?? "", "not-an-id")}/info.json`,
    ]) {
      const r = await get(path);
      expect(r.statusCode, path).toBe(404);
      expect(r.body, path).toBe(unknown.body);
    }
    // The admin's host has no public routes.
    const admin = await get(`${base(ids.published ?? "", ids.image ?? "")}/info.json`, "localhost");
    expect(admin.statusCode).toBe(404);
  });

  it("stops at once when the record is withdrawn", async () => {
    const path = `${base(ids.withdrawn ?? "", ids.withdrawnImage ?? "")}/full/max/0/default.jpg`;
    expect((await get(path)).statusCode).toBe(200);
    ok(
      await w.service.withdraw(
        { organizationId: w.a, actor: actorOf(w.root) },
        (ids.withdrawn ?? "") as never,
        { expectedVersion: 2 },
      ),
    );
    expect((await get(path)).statusCode).toBe(404);
    expect(
      (await get(`${base(ids.withdrawn ?? "", ids.withdrawnImage ?? "")}/info.json`)).statusCode,
    ).toBe(404);
  });
});

// From the Stage 2 review (W19).
describe("the IIIF routes' limits and headers (T-058c3's review)", () => {
  const CORS = ["access-control-allow-origin", "access-control-allow-credentials"] as const;

  it("gives CORS to the image service's replies for a public file, never to a 404", async () => {
    const at = base(ids.published ?? "", ids.image ?? "");
    // S-089b2: the redirect and the spec's 400 and 501 (sent only for a
    // file already found public) carry CORS, so another site's viewer can
    // follow the base URI and read why a request was refused.
    for (const [path, status] of [
      [at, 303],
      [`${at}/full/max/90/default.jpg`, 400],
      [`${at}/full/%5E1301,/0/default.jpg`, 501],
    ] as const) {
      const r = await get(path);
      expect(r.statusCode, path).toBe(status);
      expect(r.headers["access-control-allow-origin"], path).toBe("*");
      expect(r.headers["access-control-allow-credentials"], path).toBeUndefined();
      expect(r.headers["cross-origin-resource-policy"], path).not.toBe("cross-origin");
      expect(r.headers["cache-control"], path).toBe("no-store");
    }
    for (const path of [
      `${base(ids.draft ?? "", ids.draftImage ?? "")}/info.json`,
      base(ids.draft ?? "", ids.draftImage ?? ""),
      `${base(ids.published ?? "", ids.text ?? "")}/full/max/0/default.jpg`,
      `${base(ids.published ?? "", "not-an-id")}/full/max/90/default.jpg`,
    ]) {
      const r = await get(path);
      expect(r.statusCode, path).toBe(404);
      for (const name of CORS) expect(r.headers[name], `${path} ${name}`).toBeUndefined();
      expect(r.headers["cross-origin-resource-policy"], path).not.toBe("cross-origin");
    }
  });

  it("lets a viewer's own browser keep tiles and information for five minutes (S-089b2)", async () => {
    const at = base(ids.published ?? "", ids.image ?? "");
    for (const path of [`${at}/info.json`, `${at}/0,0,512,512/512,/0/default.jpg`]) {
      const r = await get(path);
      expect(r.statusCode, path).toBe(200);
      expect(r.headers["cache-control"], path).toBe("private, max-age=300");
    }
    // A stored file's own download is still never kept.
    const download = await get(`/records/${ids.published ?? ""}/files/${ids.image ?? ""}`);
    expect(download.headers["cache-control"]).toBe("private, no-store");
  });

  it("serves no image service for a file the scan rules hold back", async () => {
    const record = await makeAs(w, w.a, w.a1, asset("An invented quarantined photograph"));
    const file = await upload(record, makeJpeg(90, 70), "held.jpg");
    await publishAs(w, w.a, record);
    const path = `${base(record, file)}/full/max/0/default.jpg`;
    expect((await get(path)).statusCode).toBe(200);
    // Found infected after it was published (and rendered once).
    const [stored] = await w.db.rows<{ sha256: string }>(
      sql`SELECT sha256 FROM public.stored_files WHERE id = ${file}::uuid`,
    );
    await w.db.transaction(async (tx) => {
      await queueScan(tx, w.a, stored?.sha256 ?? "");
      await recordScanResult(
        tx,
        w.a,
        stored?.sha256 ?? "",
        { state: "infected", signature: "Oculus.Invented.Marker" },
        "system:virus-scan",
        0,
      );
    });
    const unknown = await get("/no-such-path");
    for (const p of [path, `${base(record, file)}/info.json`, base(record, file)]) {
      const r = await get(p);
      expect([r.statusCode, r.body], p).toEqual([404, unknown.body]);
    }
  });

  it("holds each address to its share of the decoder", { timeout: 60_000 }, async () => {
    // A decoder that waits until told, so the requests are all in flight.
    let open: () => void = () => undefined;
    const gate = new Promise<void>((resolve) => {
      open = resolve;
    });
    let waiting = 0;
    const slow: ThumbnailRenderer = {
      render: (...args) => renderer.render(...args),
      renderRegion: async (...args) => {
        waiting += 1;
        await gate;
        if (renderer.renderRegion === undefined) throw new Error("no region renderer");
        return renderer.renderRegion(...args);
      },
      processesStarted: () => renderer.processesStarted(),
      close: () => Promise.resolve(),
    };
    const sites = await checkPublicSites(w.db, reader, [{ origin: PUBLIC, siteId: w.a1 }]);
    const limited = await buildServer({
      env: { OCULUS_ORIGINS: `${ADMIN},${PUBLIC}` },
      logger: false,
      routes: publicApiRoutes({
        db: reader,
        sites,
        files: { store, iiif: slow, downloads: { iiifPerClient: 2 } },
      }),
    });
    try {
      const at = base(ids.published ?? "", ids.image ?? "");
      // Sizes info.json doesn't list, so none is answered from the cache.
      const ask = (width: number, remoteAddress = "127.0.0.1") =>
        limited.inject({
          method: "GET",
          url: `${at}/full/${String(width)},/0/default.jpg`,
          headers: { host: "127.0.0.1" },
          remoteAddress,
        });
      const first = ask(301);
      const second = ask(303);
      await expect.poll(() => waiting, { timeout: 20_000 }).toBe(2);
      // A third from the same address is refused; it never reaches the decoder.
      const third = await ask(305);
      expect([third.statusCode, third.json()]).toEqual([429, { error: "too_many_downloads" }]);
      expect(third.headers["access-control-allow-origin"]).toBeUndefined();
      // Another address still gets its turn.
      const other = ask(307, "127.0.0.9");
      await expect.poll(() => waiting, { timeout: 20_000 }).toBe(3);
      open();
      expect((await first).statusCode).toBe(200);
      expect((await second).statusCode).toBe(200);
      expect((await other).statusCode).toBe(200);
      // Their places are given back, refusals' too.
      expect((await ask(309)).statusCode).toBe(200);
      expect((await ask(1301)).statusCode).toBe(400);
      expect((await ask(311)).statusCode).toBe(200);
      expect((await ask(313)).statusCode).toBe(200);
    } finally {
      open();
      await limited.close();
    }
  });
});

describe("each address's share of the public reads (S-089b2)", () => {
  it("holds every IIIF route to it, and gives each place back", { timeout: 60_000 }, async () => {
    const sites = await checkPublicSites(w.db, reader, [{ origin: PUBLIC, siteId: w.a1 }]);
    const build = (iiifReadsPerClient: number) =>
      buildServer({
        env: { OCULUS_ORIGINS: `${ADMIN},${PUBLIC}` },
        logger: false,
        routes: publicApiRoutes({
          db: reader,
          sites,
          files: { store, iiif: renderer, downloads: { iiifReadsPerClient } },
        }),
      });
    const at = base(ids.published ?? "", ids.image ?? "");
    const paths = [at, `${at}/info.json`, `${at}/0,0,512,512/512,/0/default.jpg`];
    const none = await build(0);
    try {
      for (const path of paths) {
        const r = await none.inject({ method: "GET", url: path, headers: { host: "127.0.0.1" } });
        expect([r.statusCode, r.json()], path).toEqual([429, { error: "too_many_downloads" }]);
        expect(r.headers["access-control-allow-origin"], path).toBeUndefined();
      }
    } finally {
      await none.close();
    }
    const one = await build(1);
    try {
      // One at a time from an address, each place given back after its read.
      for (const path of [...paths, ...paths]) {
        const r = await one.inject({ method: "GET", url: path, headers: { host: "127.0.0.1" } });
        expect(r.statusCode, path).toBeLessThan(400);
      }
      // Together: the address's second read waits for no slot, it is refused.
      const together = await Promise.all(
        Array.from({ length: 6 }, () =>
          one.inject({ method: "GET", url: `${at}/info.json`, headers: { host: "127.0.0.1" } }),
        ),
      );
      const codes = together.map((r) => r.statusCode);
      expect(codes).toContain(200);
      expect(codes.every((c) => c === 200 || c === 429)).toBe(true);
    } finally {
      await one.close();
    }
  });
});

// S-089a: the IIIF routes and the download route share one check, so an
// item shared into the site has its image service there, by its home's rules.
describe("a shared item's images (S-089a)", () => {
  it("serves them from the home organization's copy while the share stands", async () => {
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
    const item = await makeAs(w, w.b, w.b1, asset("An invented library photograph"));
    const image = await upload(item, makeJpeg(640, 400), "Library private name.jpg", tokenB);
    const draftItem = await makeAs(w, w.b, w.b1, asset("An invented library draft"));
    const draftImage = await upload(draftItem, makeJpeg(60, 40), "draft.jpg", tokenB);
    await publishAs(w, w.b, item);
    const share = ok(
      await w.service.offerRecord(
        { ...home, siteId: w.b1 },
        { recordId: item, targetOrganizationId: w.a, targetSiteId: w.a1 },
      ),
    );
    const at = base(item, image);
    const unknown = await get("/no-such-path");
    // Offered but not accepted: nothing.
    for (const path of [`${at}/info.json`, `${at}/full/max/0/default.jpg`, at]) {
      const r = await get(path);
      expect([r.statusCode, r.body], path).toEqual([404, unknown.body]);
    }
    ok(
      await w.service.acceptShare(
        { organizationId: w.a, actor: actorOf(w.root), siteId: w.a1 },
        share.id,
      ),
    );
    const info = await get(`${at}/info.json`);
    expect(info.statusCode, info.body).toBe(200);
    // The library has no public host here: the service is under this host.
    expect(info.json()).toMatchObject({ id: `${PUBLIC}${at}`, width: 640, height: 400 });
    expect(info.body).not.toContain("Library private name");
    const full = await get(`${at}/full/max/0/default.jpg`);
    expect(full.statusCode).toBe(200);
    expect(decodeJpeg(full.rawPayload)).toMatchObject({ width: 640, height: 400 });
    expect((await get(at)).statusCode).toBe(303);
    // Only the shared item's own files: not the library's other records',
    // and not this organization's files under the shared item's ID.
    for (const path of [
      `${base(item, draftImage)}/info.json`,
      `${base(draftItem, draftImage)}/info.json`,
      `${base(item, ids.image ?? "")}/info.json`,
      `${base(item, ids.image ?? "")}/full/max/0/default.jpg`,
    ]) {
      const r = await get(path);
      expect([r.statusCode, r.body], path).toEqual([404, unknown.body]);
    }
    // Once the home site takes the share back, nothing.
    ok(await w.service.withdrawShare({ ...home, siteId: w.b1 }, share.id));
    for (const path of [`${at}/info.json`, `${at}/full/max/0/default.jpg`, at]) {
      const r = await get(path);
      expect([r.statusCode, r.body], path).toEqual([404, unknown.body]);
    }
  });

  // From S-089a's review (W16): the home-host branch, a region, and the
  // home site taking the record down while the share stands.
  it("names the service under the home site's host when this server has it, and follows the home record", async () => {
    const HOME = "http://localhost:4747";
    const home = { organizationId: w.b, actor: actorOf(w.root) };
    const tokenB = (await fullSession(w.db, w.root, w.b)).token;
    const item = await makeAs(w, w.b, w.b1, asset("An invented library map"));
    const image = await upload(item, makeJpeg(640, 400), "Library map private name.jpg", tokenB);
    await publishAs(w, w.b, item);
    const share = ok(
      await w.service.offerRecord(
        { ...home, siteId: w.b1 },
        { recordId: item, targetOrganizationId: w.a, targetSiteId: w.a1 },
      ),
    );
    ok(
      await w.service.acceptShare(
        { organizationId: w.a, actor: actorOf(w.root), siteId: w.a1 },
        share.id,
      ),
    );
    const sites = await checkPublicSites(w.db, reader, [
      { origin: PUBLIC, siteId: w.a1 },
      { origin: HOME, siteId: w.b1 },
    ]);
    const both = await buildServer({
      env: { OCULUS_ORIGINS: `${ADMIN},${PUBLIC},${HOME}` },
      logger: false,
      routes: publicApiRoutes({ db: reader, sites, files: { store, iiif: renderer } }),
    });
    try {
      const ask = (url: string, host = "127.0.0.1") =>
        both.inject({ method: "GET", url, headers: { host } });
      const at = base(item, image);
      const unknown = await ask("/no-such-path");
      // Asked on the sharing site: named under the home site's host…
      const info = await ask(`${at}/info.json`);
      expect(info.statusCode, info.body).toBe(200);
      expect(info.json()).toMatchObject({ id: `${HOME}${at}`, width: 640, height: 400 });
      // …which serves the same service, so a viewer following `id` finds it.
      const atHome = await ask(`${at}/info.json`, "localhost:4747");
      expect(atHome.statusCode, atHome.body).toBe(200);
      expect(atHome.json()).toMatchObject({ id: `${HOME}${at}` });
      for (const host of ["127.0.0.1", "localhost:4747"]) {
        const region = await ask(`${at}/0,0,320,200/160,/0/default.jpg`, host);
        expect(region.statusCode, host).toBe(200);
        expect(decodeJpeg(region.rawPayload)).toMatchObject({ width: 160, height: 100 });
      }
      // The home site takes the record down: gone on both, the share still standing.
      ok(await w.service.withdraw(home, item as never, { expectedVersion: 2 }));
      for (const host of ["127.0.0.1", "localhost:4747"]) {
        for (const path of [
          `${at}/info.json`,
          `${at}/0,0,320,200/160,/0/default.jpg`,
          `${at}/full/max/0/default.jpg`,
          at,
        ]) {
          const r = await ask(path, host);
          expect([r.statusCode, r.body], `${host}${path}`).toEqual([404, unknown.body]);
        }
      }
    } finally {
      await both.close();
    }
  });
});

// S-089b1: the IIIF routes count against a limit of their own.
describe("the IIIF routes' own rate limit (S-089b1)", () => {
  it("keeps tiles and record pages from using up each other's limit", async () => {
    const sites = await checkPublicSites(w.db, reader, [{ origin: PUBLIC, siteId: w.a1 }]);
    const limited = await buildServer({
      env: { OCULUS_ORIGINS: `${ADMIN},${PUBLIC}` },
      logger: false,
      routes: publicApiRoutes({
        db: reader,
        sites,
        files: { store, iiif: renderer },
        rateLimits: { iiif: 3, public: 2 },
      }),
    });
    try {
      const ask = (url: string, remoteAddress = "127.0.0.1") =>
        limited.inject({ method: "GET", url, headers: { host: "127.0.0.1" }, remoteAddress });
      const at = base(ids.published ?? "", ids.image ?? "");
      // Three IIIF requests of any kind (the redirect, the information, an image).
      expect((await ask(at)).statusCode).toBe(303);
      expect((await ask(`${at}/info.json`)).statusCode).toBe(200);
      expect((await ask(`${at}/full/max/90/default.jpg`)).statusCode).toBe(400);
      const fourth = await ask(`${at}/info.json`);
      expect([fourth.statusCode, fourth.json()]).toEqual([429, { error: "rate_limited" }]);
      expect(fourth.headers["access-control-allow-origin"]).toBeUndefined();
      // The same for a path nothing is at: the limit is counted before any read.
      expect(
        (await ask(`${base(ids.draft ?? "", ids.draftImage ?? "")}/info.json`)).statusCode,
      ).toBe(429);
      // The address's record pages and downloads still have their own two.
      expect((await ask(`/records/${ids.published ?? ""}`)).statusCode).toBe(200);
      expect(
        (await ask(`/records/${ids.published ?? ""}/files/${ids.image ?? ""}`)).statusCode,
      ).toBe(200);
      expect((await ask(`/records/${ids.published ?? ""}`)).statusCode).toBe(429);
      // And those used up don't stop another address's tiles.
      expect((await ask(`${at}/info.json`, "127.0.0.9")).statusCode).toBe(200);
      // From the review (W16). A path nothing is at is itself counted: one
      // such request and two real ones use up a fresh address's three.
      const nothing = `${base(ids.draft ?? "", ids.draftImage ?? "")}/info.json`;
      expect((await ask(nothing, "127.0.0.20")).statusCode).toBe(404);
      expect((await ask(`${at}/info.json`, "127.0.0.20")).statusCode).toBe(200);
      expect((await ask(`${at}/info.json`, "127.0.0.20")).statusCode).toBe(200);
      expect((await ask(`${at}/info.json`, "127.0.0.20")).statusCode).toBe(429);
      // The other way round: an address whose record pages are used up
      // (a page and a download, which counts as `public`) still gets tiles.
      expect((await ask(`/records/${ids.published ?? ""}`, "127.0.0.21")).statusCode).toBe(200);
      expect(
        (await ask(`/records/${ids.published ?? ""}/files/${ids.image ?? ""}`, "127.0.0.21"))
          .statusCode,
      ).toBe(200);
      expect((await ask(`/records/${ids.published ?? ""}`, "127.0.0.21")).statusCode).toBe(429);
      for (let i = 0; i < 3; i += 1) {
        expect((await ask(`${at}/info.json`, "127.0.0.21")).statusCode).toBe(200);
      }
      expect((await ask(`${at}/info.json`, "127.0.0.21")).statusCode).toBe(429);
    } finally {
      await limited.close();
    }
  });
});

describe("the IIIF reply makers (T-058c3)", () => {
  it("send only a JPEG Oculus rendered, or an ImageService3 document", () => {
    const svg = Buffer.from(
      '<svg xmlns="http://www.w3.org/2000/svg"><script>alert(1)</script></svg>',
    );
    const html = Buffer.from("<!doctype html><script>alert(1)</script>");
    for (const bytes of [svg, html, Buffer.alloc(0), Buffer.from([0xff, 0xd8])]) {
      expect(() => iiifImageReply(bytes)).toThrow();
    }
    expect(() =>
      iiifInfoReply({ "@context": "http://iiif.io/api/image/3/context.json" }),
    ).toThrow();
    expect(() =>
      iiifInfoReply({ "@context": "https://evil.example/context.json", type: "ImageService3" }),
    ).toThrow();
    const reply = iiifImageReply(makeJpeg(4, 4));
    expect(isFileReply(reply) && isIiifReply(reply)).toBe(true);
    expect(reply.headers["content-type"]).toBe("image/jpeg");
    // A copy is not one.
    expect(isIiifReply({ ...reply })).toBe(false);
  });
});

describe("no image service where images are made in process (S-172, D-251)", () => {
  it("answers every image service address 404 as for a file with none, and never decodes", async () => {
    // The public renderer as admin-server.ts makes it in process: no regions.
    const inProcess = createInProcessRenderer({ maxQueued: 8, regions: false });
    const sites = await checkPublicSites(w.db, reader, [{ origin: PUBLIC, siteId: w.a1 }]);
    const here = await buildServer({
      env: { OCULUS_ORIGINS: `${ADMIN},${PUBLIC}` },
      logger: false,
      routes: publicApiRoutes({ db: reader, sites, files: { store, iiif: inProcess } }),
    });
    try {
      const unknown = await here.inject({
        method: "GET",
        url: "/no-such-path",
        headers: { host: "127.0.0.1" },
      });
      const at = base(ids.published ?? "", ids.image ?? "");
      for (const path of [
        at,
        `${at}/info.json`,
        `${at}/full/max/0/default.jpg`,
        `${at}/full/650,/0/default.jpg`,
        `${at}/0,0,512,512/256,/0/default.jpg`,
      ]) {
        const r = await here.inject({ method: "GET", url: path, headers: { host: "127.0.0.1" } });
        expect(r.statusCode, path).toBe(404);
        expect(r.body, path).toBe(unknown.body);
      }
      // The file itself and the manifest (painted with the files) are still served.
      const file = await here.inject({
        method: "GET",
        url: `/records/${ids.published ?? ""}/files/${ids.image ?? ""}`,
        headers: { host: "127.0.0.1" },
      });
      expect(file.statusCode).toBe(200);
      const manifest = await here.inject({
        method: "GET",
        url: `/iiif/${ids.published ?? ""}/manifest`,
        headers: { host: "127.0.0.1" },
      });
      expect(manifest.statusCode).toBe(200);
      expect(manifest.body).not.toContain('/iiif"');
      expect(manifest.body).not.toContain("ImageService");
    } finally {
      await here.close();
      await inProcess.close();
    }
  });
});

describe("an adjusted image on a public host (S-437b2, D-430)", () => {
  it(
    "shows the turned picture through the image service, and the original as the download",
    { timeout: 60_000 },
    async () => {
      const record = await makeAs(w, w.a, w.a1, asset("An invented scan, scanned on its side"));
      const original = makeJpeg(1300, 700);
      const file = await upload(record, original, "side.jpg");
      await publishAs(w, w.a, record);
      ok(
        await w.service.setImageAdjustments(
          { organizationId: w.a, actor: actorOf(w.root) },
          record,
          { all: true, steps: ["rotate_right"] },
        ),
      );
      const info = await get(`${base(record, file)}/info.json`);
      expect(info.statusCode, info.body).toBe(200);
      const read = info.json<Record<string, unknown>>();
      expect([read.width, read.height]).toEqual([700, 1300]);
      const full = await get(`${base(record, file)}/full/!200,200/0/default.jpg`);
      expect(full.statusCode).toBe(200);
      const picture = decodeJpeg(full.rawPayload);
      expect([picture.width, picture.height]).toEqual([107, 200]);
      // The original's bottom left (no red, all green) is the top left now.
      expect(picture.data[0] ?? 0).toBeLessThan(128);
      expect(picture.data[1] ?? 0).toBeGreaterThan(128);
      // The download is the master, as uploaded.
      const download = await get(`/records/${record}/files/${file}`);
      expect(download.statusCode).toBe(200);
      expect(Buffer.from(download.rawPayload).equals(original)).toBe(true);
      // The manifest paints the turned picture (S-437b4): the service's whole
      // picture at its adjusted size, and names the service.
      const manifest = await get(`/iiif/${record}/manifest`);
      expect(manifest.statusCode, manifest.body).toBe(200);
      const body = paintedBody(manifest.json());
      expect(body).toMatchObject({
        id: `http://127.0.0.1${base(record, file)}/full/max/0/default.jpg`,
        format: "image/jpeg",
        width: 700,
        height: 1300,
        service: [{ id: `http://127.0.0.1${base(record, file)}`, type: "ImageService3" }],
      });
      // Reset: the original's size again (a new recipe key, nothing stale).
      ok(
        await w.service.setImageAdjustments(
          { organizationId: w.a, actor: actorOf(w.root) },
          record,
          { all: true, reset: true },
        ),
      );
      const again = (await get(`${base(record, file)}/info.json`)).json<Record<string, unknown>>();
      expect([again.width, again.height]).toEqual([1300, 700]);
    },
  );
});

describe("a largest public side on a public host (T-158b, D-432)", () => {
  it(
    "shows the picture no larger than the cap, and keeps the original staff-only",
    { timeout: 60_000 },
    async () => {
      const record = await makeAs(w, w.a, w.a1, asset("An invented scan under a cap"));
      const original = makeJpeg(1300, 700);
      const file = await upload(record, original, "capped.jpg");
      await publishAs(w, w.a, record);
      const root = { organizationId: w.a, actor: actorOf(w.root) };
      ok(await w.service.setImageRights(root, { recordId: record }, { largestSide: 650 }));
      const info = await get(`${base(record, file)}/info.json`);
      expect(info.statusCode, info.body).toBe(200);
      const read = info.json<Record<string, unknown>>();
      expect([read.width, read.height]).toEqual([650, 350]);
      const full = await get(`${base(record, file)}/full/max/0/default.jpg`);
      expect(full.statusCode).toBe(200);
      const picture = decodeJpeg(full.rawPayload);
      expect([picture.width, picture.height]).toEqual([650, 350]);
      // The manifest paints the capped picture, never the original (S-437b4).
      const manifest = await get(`/iiif/${record}/manifest`);
      expect(manifest.statusCode, manifest.body).toBe(200);
      expect(paintedBody(manifest.json())).toMatchObject({
        id: `http://127.0.0.1${base(record, file)}/full/max/0/default.jpg`,
        width: 650,
        height: 350,
      });
      expect(manifest.body).not.toContain(`/files/${file}"`);
      // The original isn't downloaded publicly under a cap: none until the
      // background job has made the capped copy (T-158c), which the asking
      // noted for it.
      expect((await get(`/records/${record}/files/${file}`)).statusCode).toBe(404);
      const pass = await makeWantedThumbnails({ store, renderer, organizations: [w.a] });
      expect(pass.made).toBeGreaterThanOrEqual(1);
      const copy = await get(`/records/${record}/files/${file}`);
      expect(copy.statusCode).toBe(200);
      expect(String(copy.headers["content-disposition"])).toContain(`${file}.jpg`);
      expect(Buffer.from(copy.rawPayload).equals(original)).toBe(false);
      const copied = decodeJpeg(copy.rawPayload);
      expect([copied.width, copied.height]).toEqual([650, 350]);
      // Where pictures are shown directly (in process), the manifest paints
      // the capped copy at the file's own address, at the cap's size.
      const inProcess = createInProcessRenderer({ maxQueued: 8, regions: false });
      const sites = await checkPublicSites(w.db, reader, [{ origin: PUBLIC, siteId: w.a1 }]);
      const here = await buildServer({
        env: { OCULUS_ORIGINS: `${ADMIN},${PUBLIC}` },
        logger: false,
        routes: publicApiRoutes({ db: reader, sites, files: { store, iiif: inProcess } }),
      });
      try {
        const direct = await here.inject({
          method: "GET",
          url: `/iiif/${record}/manifest`,
          headers: { host: "127.0.0.1" },
        });
        expect(direct.statusCode, direct.body).toBe(200);
        expect(paintedBody(direct.json())).toMatchObject({
          id: `http://127.0.0.1/records/${record}/files/${file}`,
          format: "image/jpeg",
          width: 650,
          height: 350,
        });
      } finally {
        await here.close();
        await inProcess.close();
      }
      // Cleared: full size and the original's download again.
      ok(
        await w.service.setImageRights(
          root,
          { recordId: record },
          {
            largestSide: null,
            watermark: null,
          },
        ),
      );
      const again = (await get(`${base(record, file)}/info.json`)).json<Record<string, unknown>>();
      expect([again.width, again.height]).toEqual([1300, 700]);
      expect((await get(`/records/${record}/files/${file}`)).statusCode).toBe(200);
    },
  );
});

describe("a watermark on a public host (T-158d)", () => {
  it(
    "draws the site's name on the image service's renderings, never on the download",
    { timeout: 60_000 },
    async () => {
      const record = await makeAs(w, w.a, w.a1, asset("An invented scan with a watermark"));
      const original = makeJpeg(1300, 700);
      const file = await upload(record, original, "marked.jpg");
      await publishAs(w, w.a, record);
      const root = { organizationId: w.a, actor: actorOf(w.root) };
      const plain = await get(`${base(record, file)}/full/650,/0/default.jpg`);
      expect(plain.statusCode).toBe(200);
      ok(
        await w.service.setImageRights(
          root,
          { recordId: record },
          { watermark: { kind: "name", position: "center", opacity: 100 } },
        ),
      );
      const marked = await get(`${base(record, file)}/full/650,/0/default.jpg`);
      expect(marked.statusCode).toBe(200);
      expect(Buffer.from(marked.rawPayload).equals(Buffer.from(plain.rawPayload))).toBe(false);
      // The size the service describes is unchanged; the download is the master.
      const info = (await get(`${base(record, file)}/info.json`)).json<Record<string, unknown>>();
      expect([info.width, info.height]).toEqual([1300, 700]);
      const download = await get(`/records/${record}/files/${file}`);
      expect(Buffer.from(download.rawPayload).equals(original)).toBe(true);
    },
  );

  it("takes the site's name, else its host", () => {
    expect(watermarkTextOf({ siteName: " Invented Society ", origin: PUBLIC })).toBe(
      "Invented Society",
    );
    expect(watermarkTextOf({ origin: "https://archive.example.org" })).toBe("archive.example.org");
  });
});
