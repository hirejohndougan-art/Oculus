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
  sql,
  type Database,
  type Queryable,
} from "@oculus/db";
import {
  createService,
  createThumbnailRenderer,
  openFileStore,
  type FileStore,
  type ThumbnailRenderer,
} from "@oculus/service";
import type { FastifyInstance } from "fastify";
import { testServerUrl } from "../../db/src/test-database.fixtures.js";
import { decodeJpeg, makeJpeg } from "../../service/src/images.fixtures.js";
import { OCULUS_COOKIES } from "./cookies.js";
import { iiifImageReply, iiifInfoReply, isFileReply, isIiifReply } from "./file-replies.js";
import { publicApiRoutes } from "./public-api.js";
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

async function upload(record: string, body: Buffer, name: string): Promise<string> {
  const r = await staff.inject({
    method: "POST",
    url: `/api/records/${record}/files`,
    headers: {
      host: "localhost",
      origin: ADMIN,
      cookie: `${OCULUS_COOKIES.session}=${token}`,
      [CSRF_HEADER]: csrfTokenFor(token) ?? "",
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
    expect(decodeJpeg(full.rawPayload)).toMatchObject({ width: 200, height: 108 });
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
