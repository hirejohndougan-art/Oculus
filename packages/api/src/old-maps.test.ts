// Old maps laid over today's (T-215, D-1465): who may line one up and show it,
// what a change logs, that nothing of one is public until it is shown and only
// while its picture is, the page and the list visitors get, and an item's IIIF
// manifest, which holds its scans' pictures (it answered "not found"). Every
// record and map here is invented.
import { existsSync, mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import type { FastifyInstance } from "fastify";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { csrfTokenFor, newSiteId, type UserId } from "@oculus/core";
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
  type RecordService,
  type ThumbnailRenderer,
} from "@oculus/service";
import { testServerUrl } from "../../db/src/test-database.fixtures.js";
import { makeJpeg } from "../../service/src/images.fixtures.js";
import { OCULUS_COOKIES } from "./cookies.js";
import { oldMapAssets } from "./public-old-maps.js";
import { publicPages } from "./public-pages.js";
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
let role: string;
let dir: string;
let store: FileStore;
let renderer: ThumbnailRenderer;
let service: RecordService;
let staff: FastifyInstance;
let app: FastifyInstance;
let token = "";
let item = "";
let scan = "";
let file = "";

const as = (who: UserId) => ({ organizationId: w.a, actor: actorOf(who) });

async function withRole(q: Queryable, statement: string): Promise<void> {
  await q.rows(sql`SELECT set_config('oculus_test.role', ${role}, true),
                          set_config('oculus_test.statement', ${statement}, true)`);
  await q.execute(sql`DO $$ BEGIN
    EXECUTE format(current_setting('oculus_test.statement'), current_setting('oculus_test.role'));
  END $$`);
}

/** An annotation of a `width` × `height` picture covering 29.42 to 29.5, −95.1 to −95. */
const annotation = (width = 1300, height = 700, id = "https://elsewhere.example/iiif/x") =>
  JSON.stringify({
    type: "Annotation",
    motivation: "georeferencing",
    target: { type: "SpecificResource", source: { id, type: "ImageService3", width, height } },
    body: {
      type: "FeatureCollection",
      features: [
        [0, 0, -95.1, 29.5],
        [width, 0, -95, 29.5],
        [width, height, -95, 29.42],
        [0, height, -95.1, 29.42],
      ].map(([x, y, lng, lat]) => ({
        type: "Feature",
        properties: { resourceCoords: [x, y] },
        geometry: { type: "Point", coordinates: [lng, lat] },
      })),
    },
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

const page = (url: string) =>
  app.inject({ method: "GET", url, headers: { host: "127.0.0.1", accept: "text/html" } });
const view = async () => {
  const pictures = ok(await service.oldMaps(as(w.root), item));
  const found = pictures.find((p) => p.fileId === file);
  if (found === undefined) throw new Error("No picture.");
  return found;
};
const code = (result: { ok: boolean; issues?: readonly { code: string }[] }) =>
  result.ok ? undefined : result.issues?.[0]?.code;

beforeAll(async () => {
  w = await makeWorld();
  role = `oculus_t215_reader_${newSiteId().slice(0, 8)}`;
  const server = openDatabase(testServerUrl(), { max: 1 });
  try {
    await server.transaction((q) => withRole(q, "CREATE ROLE %I LOGIN"));
  } finally {
    await server.close();
  }
  await w.db.transaction((q) => grantPublicReaderRole(q, role));
  const url = new URL(w.testDb.url);
  url.username = role;
  reader = openDatabase(url.toString(), { max: 4 });
  dir = mkdtempSync(join(tmpdir(), "oculus-t215-"));
  store = await openFileStore({ dir, maxFileBytes: 8 * 1024 * 1024 });
  service = createService(w.db, { files: store });
  expect(await service.bindFileStore()).toEqual({ ok: true });
  staff = await buildServer({
    env: { OCULUS_ORIGINS: ADMIN },
    logger: false,
    routes: staffApiRoutes({ db: w.db, service, files: store }),
  });
  token = (await fullSession(w.db, w.root, w.a)).token;
  const root = as(w.root);
  for (const key of ["t-asset", "t-unit"]) {
    ok(
      await service.saveDublinCoreMapping(
        root,
        key,
        { entries: [{ field: "rights", term: "rights" }] },
        { expectedVersion: 0 },
      ),
    );
  }
  item = await makeAs(w, w.a, w.a1, {
    kind: "archival_unit",
    level: "item",
    title: "Invented townsite map",
    templateKey: "t-unit",
    fields: { rights: { uri: INC } },
  });
  scan = await makeAs(w, w.a, w.a1, {
    kind: "digital_asset",
    mediaType: "image/jpeg",
    title: "Invented townsite map, the scan",
    templateKey: "t-asset",
    represents: item,
    fields: { rights: { uri: INC } },
  });
  file = await upload(scan, makeJpeg(1300, 700), "Private donor name.jpg");
  await publishAs(w, w.a, item);
  await publishAs(w, w.a, scan);
  renderer = createThumbnailRenderer({ maxQueued: 8 });
  const sites = await checkPublicSites(w.db, reader, [{ origin: PUBLIC, siteId: w.a1 }]);
  const pages = publicPages({ db: reader, listDb: w.db, sites });
  app = await buildServer({
    env: { OCULUS_ORIGINS: `${ADMIN},${PUBLIC}` },
    logger: false,
    routes: [
      ...pages.routes,
      ...publicApiRoutes({
        db: reader,
        staffDb: w.db,
        sites,
        files: { store, iiif: renderer },
        pages: pages.hooks,
      }),
    ],
  });
}, 120_000);

afterAll(async () => {
  await renderer.close();
  await staff.close();
  await app.close();
  await reader.close();
  await w.db.close();
  await w.testDb.drop();
  rmSync(dir, { recursive: true, force: true });
  const server = openDatabase(testServerUrl(), { max: 1 });
  try {
    await server.transaction((q) => withRole(q, "DROP ROLE IF EXISTS %I"));
  } finally {
    await server.close();
  }
});

describe("an item's IIIF manifest (T-215)", () => {
  it("holds its scans' pictures, at the scans' own addresses", async () => {
    const shown = await page(`/records/${item}`);
    expect(shown.body).toContain(`/iiif/${item}/manifest`);
    const answer = await app.inject({
      url: `/iiif/${item}/manifest`,
      headers: { host: "127.0.0.1" },
    });
    expect(answer.statusCode).toBe(200);
    const manifest = answer.json<{ items: unknown[] }>();
    expect(manifest.items).toHaveLength(1);
    expect(answer.body).toContain(`${PUBLIC}/records/${scan}/files/${file}`);
    expect(answer.body).not.toContain("Private donor");
  });
});

describe("lining an old map up (T-215)", () => {
  it("lists an item's pictures, none lined up, and who may change them", async () => {
    expect(await view()).toMatchObject({ assetId: scan, canEdit: true, version: 0 });
    const read = ok(await service.oldMaps(as(w.reader), item));
    expect(read[0]?.canEdit).toBe(false);
    expect(
      code(
        await service.saveOldMap(as(w.reader), file, {
          annotation: annotation(),
          expectedVersion: 0,
        }),
      ),
    ).toBe("not_permitted");
  });

  it("refuses what isn't this picture's annotation, and showing one that isn't there", async () => {
    const save = async (input: object) =>
      code(await service.saveOldMap(as(w.root), file, { expectedVersion: 0, ...input }));
    expect(await save({ annotation: "{}" })).toBe("not_georeference");
    expect(await save({ annotation: annotation(700, 1300) })).toBe("other_picture");
    expect(
      await save({ annotation: annotation(1300, 700, `https://x.example/files/${item}/iiif`) }),
    ).toBe("other_file");
    expect(await save({ shown: true })).toBe("not_lined_up");
    expect(await save({})).toBe("invalid_input");
    expect(await save({ annotation: annotation(), expectedVersion: 3 })).toBe("version_conflict");
    expect((await view()).version).toBe(0);
  });

  it("keeps it unshown, and nothing of it is public", async () => {
    const saved = ok(
      await service.saveOldMap(as(w.root), file, {
        annotation: annotation(650, 350),
        expectedVersion: 0,
      }),
    );
    expect(saved).toMatchObject({ version: 1, map: { shown: false, sheets: 1, points: 4 } });
    expect((await page(`/records/${item}?oldmap=${file}`)).statusCode).toBe(404);
    expect((await page("/places?view=oldmaps")).statusCode).toBe(404);
    expect((await page(`/records/${item}`)).body).not.toContain("oldmap=");
    const [row] = await reader.rows<{ found: unknown }>(sql`
      SELECT public.public_old_maps(${w.a}::uuid, ${w.a1}::uuid, NULL) AS found`);
    expect(row?.found).toEqual([]);
    // The table itself is closed to the public reader.
    await expect(reader.rows(sql`SELECT 1 FROM public.old_maps`)).rejects.toThrow(/permission/);
  });
});

describe("an old map visitors may see (T-215)", () => {
  it("has its page, its link and its place in the list once it is shown", async () => {
    ok(await service.saveOldMap(as(w.root), file, { shown: true, expectedVersion: 1 }));
    expect((await page(`/records/${item}`)).body).toContain(`/records/${item}?oldmap=${file}`);
    const list = await page("/places?view=oldmaps");
    expect(list.statusCode).toBe(200);
    expect(list.body).toContain("Invented townsite map");
    expect(list.body).toContain(`/records/${item}?oldmap=${file}`);
    expect((await page("/places")).body).toContain("/places?view=oldmaps");
    // On the item's page and on the scan's own.
    for (const id of [item, scan]) {
      const shown = await page(`/records/${id}?oldmap=${file}`);
      expect(shown.statusCode).toBe(200);
      expect(shown.body).toContain('class="old-map-outline"');
      expect(shown.body).toContain("North is at the top of the sheet.");
      expect(shown.body).not.toContain("Private donor");
      expect(shown.headers["content-security-policy"]).toContain(
        "img-src 'self' https://tile.openstreetmap.org",
      );
      expect(shown.headers["content-security-policy"]).not.toContain("blob:");
    }
    // The points are in the size of the picture visitors get, not the copy's they were counted in.
    if (oldMapAssets() !== null) {
      const body = (await page(`/records/${item}?oldmap=${file}`)).body;
      expect(body).toContain("&quot;points&quot;:[[0,0,-95.1,29.5],[1300,0,");
      expect((await page("/site/old-map.js")).statusCode).toBe(200);
      expect((await page("/site/old-map.css")).statusCode).toBe(200);
    } else {
      expect(existsSync(join(import.meta.dirname, "..", "dist", "old-map"))).toBe(false);
    }
  });

  it("answers any other picture as a page that isn't there", async () => {
    for (const other of [item, "x", ""]) {
      expect((await page(`/records/${item}?oldmap=${other}`)).statusCode, other).toBe(404);
    }
  });

  it("goes when the picture is turned out of shape, and staff are told", async () => {
    ok(
      await service.setImageAdjustments(as(w.root), scan, {
        fileId: file,
        steps: ["rotate_right"],
      }),
    );
    expect((await view()).map?.outOfDate).toBe(true);
    expect((await page(`/records/${item}?oldmap=${file}`)).statusCode).toBe(404);
    expect((await page(`/records/${item}`)).body).not.toContain("oldmap=");
    ok(await service.setImageAdjustments(as(w.root), scan, { fileId: file, reset: true }));
    expect((await view()).map?.outOfDate).toBeUndefined();
    expect((await page(`/records/${item}?oldmap=${file}`)).statusCode).toBe(200);
  });

  it("goes when the scan is hidden from the public", async () => {
    ok(await service.setAssetHidden(as(w.root), scan, { hidden: true }));
    expect((await page(`/records/${item}?oldmap=${file}`)).statusCode).toBe(404);
    expect((await page("/places?view=oldmaps")).statusCode).toBe(404);
    ok(await service.setAssetHidden(as(w.root), scan, { hidden: false }));
    expect((await page("/places?view=oldmaps")).statusCode).toBe(200);
  });

  it("logs each change, and goes when it is hidden or removed", async () => {
    ok(await service.saveOldMap(as(w.root), file, { shown: false, expectedVersion: 2 }));
    expect((await page(`/records/${item}?oldmap=${file}`)).statusCode).toBe(404);
    expect(code(await service.removeOldMap(as(w.root), file, 1))).toBe("version_conflict");
    expect(code(await service.removeOldMap(as(w.reader), file, 3))).toBe("not_permitted");
    ok(await service.removeOldMap(as(w.root), file, 3));
    expect((await view()).version).toBe(0);
    const log = await w.db.rows<{ action: string }>(sql`
      SELECT action FROM public.old_map_events WHERE organization_id = ${w.a}::uuid
      ORDER BY occurred_at, id`);
    expect(log.map((e) => e.action)).toEqual(["lined_up", "shown", "hidden", "removed"]);
    await expect(
      w.db.execute(sql`DELETE FROM public.old_map_events WHERE organization_id = ${w.a}::uuid`),
    ).rejects.toMatchObject({ constraint: "old_map_events_append_only" });
  });
});
