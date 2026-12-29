// Files only from Omeka S (T-121a, D-529) over HTTP, against a fixture Omeka
// server on this machine (never the Society's site) and a file store in a
// temporary folder: browsing items and media; copying originals in as scans
// of the item being edited through the normal upload, the checksum checked;
// the key sent to the API only, never to a file or back in an answer; rights
// kept as a note by default and as a statement only when asked; a private
// address for system managers only. Every record is invented.
import { createHash } from "node:crypto";
import { mkdtempSync, rmSync } from "node:fs";
import { createServer, type IncomingMessage, type Server, type ServerResponse } from "node:http";
import type { AddressInfo } from "node:net";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { csrfTokenFor, type OrganizationId, type RecordId, type UserId } from "@oculus/core";
import { createService, openFileStore, type FileStore, type RecordService } from "@oculus/service";
import type { FastifyInstance } from "fastify";
import { OCULUS_COOKIES } from "./cookies.js";
import { omekaFilesApiRoutes } from "./omeka-files-api.js";
import { buildServer } from "./server.js";
import { CSRF_HEADER, OMEKA_FILES_ROUTES, SITE_HEADER, staffApiRoutes } from "./staff-api.js";
import { actorOf, fullSession, makeObject, makeWorld, type World } from "./staff-api.fixtures.js";
import { SAME_ORIGIN, TEST_ENV } from "./test-server.fixtures.js";

const IDENTITY = "inventedIdentity";
const CREDENTIAL = "inventedCredential";
const scan = Buffer.concat([
  Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]),
  Buffer.from("an invented scan of a postcard"),
]);
const sha = (b: Buffer): string => createHash("sha256").update(b).digest("hex");

let w: World;
let app: FastifyInstance;
let service: RecordService;
let store: FileStore;
let filesDir: string;
let omeka: Server;
let base = "";
let seen: URL[] = [];
const tokens: Record<string, string> = {};

function omekaAnswer(req: IncomingMessage, res: ServerResponse): void {
  const url = new URL(req.url ?? "/", base);
  seen.push(url);
  const json = (body: unknown, headers: Record<string, string> = {}) => {
    res.writeHead(200, { "content-type": "application/json", ...headers });
    res.end(JSON.stringify(body));
  };
  const title = (text: string) => [
    { type: "literal", property_id: 1, "@value": text, is_public: true },
  ];
  const item = {
    "o:id": 10,
    "o:is_public": true,
    "o:title": "Main Street, looking north",
    "o:media": [{ "o:id": 31 }, { "o:id": 30 }, { "o:id": 33 }],
    "dcterms:title": title("Main Street, looking north"),
    "dcterms:rights": [
      {
        type: "uri",
        property_id: 15,
        "@id": "http://rightsstatements.org/vocab/NoC-US/1.0/",
        is_public: true,
      },
    ],
  };
  if (url.pathname === "/omeka/api/items") {
    json(
      [
        item,
        { "o:id": 11, "o:is_public": true, "dcterms:title": title("A letter"), "o:media": [] },
      ],
      {
        "omeka-s-total-results": "2",
      },
    );
    return;
  }
  // A bound volume of 130 pages, listed a hundred at a time (S-1725).
  if (url.pathname === "/omeka/api/items/40") {
    json({
      "o:id": 40,
      "o:is_public": true,
      "o:title": "A bound volume",
      "o:media": Array.from({ length: 130 }, (_, i) => ({ "o:id": 1000 + i })),
    });
    return;
  }
  if (url.pathname === "/omeka/api/media" && url.searchParams.get("item_id") === "40") {
    const from = (Number(url.searchParams.get("page") ?? "1") - 1) * 100;
    json(
      Array.from({ length: Math.max(0, Math.min(100, 130 - from)) }, (_, i) => ({
        "o:id": 1000 + from + i,
        "o:is_public": true,
        "o:item": { "o:id": 40 },
        "o:ingester": "upload",
        "o:source": `page-${String(from + i + 1)}.png`,
        "o:media_type": "image/png",
        "o:original_url": `${base}/omeka/files/original/abc.png`,
      })),
      { "omeka-s-total-results": "130" },
    );
    return;
  }
  // Cut off partway through its answer.
  if (url.pathname === "/omeka/api/items/41") {
    res.writeHead(200, { "content-type": "application/json", "content-length": "5000" });
    res.write('{ "o:id": 41,', () => res.destroy());
    return;
  }
  if (url.pathname === "/omeka/api/items/10") {
    json(item);
    return;
  }
  if (url.pathname === "/omeka/api/media" && url.searchParams.get("item_id") === "10") {
    json([
      {
        "o:id": 30,
        "o:is_public": true,
        "o:item": { "o:id": 10 },
        "o:ingester": "upload",
        "o:source": "front.png",
        "o:media_type": "image/png",
        "o:filename": "abc.png",
        "o:original_url": `${base}/omeka/files/original/abc.png`,
        "o:sha256": sha(scan),
        "dcterms:title": title("Front of the postcard"),
      },
      {
        "o:id": 31,
        "o:is_public": true,
        "o:item": { "o:id": 10 },
        "o:ingester": "upload",
        "o:source": "back.png",
        "o:media_type": "image/png",
        "o:filename": "def.png",
        "o:original_url": `${base}/omeka/files/original/def.png`,
        "o:sha256": sha(Buffer.from("something else")),
      },
      {
        "o:id": 33,
        "o:is_public": true,
        "o:item": { "o:id": 10 },
        "o:ingester": "youtube",
        "o:source": "https://www.youtube.com/watch?v=invented",
      },
    ]);
    return;
  }
  if (url.pathname.startsWith("/omeka/files/original/")) {
    res.writeHead(200, { "content-type": "image/png" });
    res.end(scan);
    return;
  }
  res.writeHead(404).end();
}

beforeAll(async () => {
  omeka = createServer(omekaAnswer);
  await new Promise<void>((resolve) => omeka.listen(0, "127.0.0.1", resolve));
  base = `http://127.0.0.1:${String((omeka.address() as AddressInfo).port)}`;
  w = await makeWorld();
  filesDir = mkdtempSync(join(tmpdir(), "oculus-t121a-files-"));
  store = await openFileStore({ dir: filesDir });
  service = createService(w.db, { files: store });
  expect(await service.bindFileStore()).toEqual({ ok: true });
  app = await buildServer({
    env: TEST_ENV,
    routes: staffApiRoutes({
      db: w.db,
      service,
      files: store,
      log: () => undefined,
      rateLimits: { import: 1000 },
      omekaImport: { sleep: () => Promise.resolve() },
    }),
  });
  const make = async (name: string, user: UserId, org: OrganizationId) => {
    tokens[name] = (await fullSession(w.db, user, org)).token;
  };
  await make("root", w.root, w.a);
  await make("cataloger", w.cataloger, w.a);
}, 120_000);

afterAll(async () => {
  await app.close();
  await w.db.close();
  await w.testDb.drop();
  rmSync(filesDir, { recursive: true, force: true });
  await new Promise<void>((resolve) =>
    omeka.close(() => {
      resolve();
    }),
  );
});

async function call(path: string, as: string, body: unknown) {
  const token = tokens[as] ?? "";
  const res = await app.inject({
    method: "POST",
    url: path,
    headers: {
      origin: SAME_ORIGIN.origin,
      cookie: `${OCULUS_COOKIES.session}=${token}`,
      [SITE_HEADER]: w.a1,
      "content-type": "application/json",
      [CSRF_HEADER]: csrfTokenFor(token) ?? "",
    },
    payload: JSON.stringify(body),
  });
  return { status: res.statusCode, text: res.body, json: res.json<Record<string, unknown>>() };
}

const connect = () => ({
  address: `${base}/omeka/`,
  keyIdentity: IDENTITY,
  keyCredential: CREDENTIAL,
  allowPrivate: true,
});

describe("files only from Omeka S (T-121a)", () => {
  it("lists the same routes as its module", () => {
    const loaded = omekaFilesApiRoutes({
      service,
      log: () => undefined,
      signedIn: () => () => Promise.resolve(undefined),
    });
    expect(loaded.map((r) => `${r.method} ${r.path}`).sort()).toEqual(
      OMEKA_FILES_ROUTES.map((r) => `${r.method} ${r.path}`).sort(),
    );
  });

  it("browses items and one item's media, the key going to the API only", async () => {
    seen = [];
    const items = await call("/api/omeka-files/items", "root", { ...connect(), search: "Main" });
    expect(items.status).toBe(200);
    expect(items.json).toMatchObject({
      items: [
        { id: 10, title: "Main Street, looking north", media: 3 },
        { id: 11, title: "A letter", media: 0 },
      ],
      more: false,
    });
    expect(seen[0]?.searchParams.get("fulltext_search")).toBe("Main");
    expect(seen[0]?.searchParams.get("key_credential")).toBe(CREDENTIAL);
    const media = await call("/api/omeka-files/media", "root", { ...connect(), itemId: 10 });
    expect(media.json.media).toEqual([
      { id: 31, title: "back.png", mediaType: "image/png", copyable: true, rights: "" },
      {
        id: 30,
        title: "Front of the postcard",
        mediaType: "image/png",
        copyable: true,
        rights: "",
      },
      {
        id: 33,
        title: "Omeka media 33",
        mediaType: null,
        copyable: false,
        rights: "",
      },
    ]);
    expect(media.text).not.toContain(CREDENTIAL);
  });

  it("lists all of an item's media, however many, and says when the site stopped answering (S-1725)", async () => {
    const media = await call("/api/omeka-files/media", "root", { ...connect(), itemId: 40 });
    expect(media.status, media.text).toBe(200);
    const listed = media.json.media as { id: number; title: string }[];
    expect(listed).toHaveLength(130);
    expect(listed.at(-1)).toMatchObject({ id: 1129, title: "page-130.png" });
    const cut = await call("/api/omeka-files/media", "root", { ...connect(), itemId: 41 });
    expect([cut.status, cut.json.error]).toEqual([502, "unreachable"]);
  });

  it("copies originals in as scans of the item, checksum checked, rights a note by default", async () => {
    const target = await makeObject(w, w.a, w.a1, "An invented postcard");
    seen = [];
    const copied = await call("/api/omeka-files/copy", "root", {
      ...connect(),
      itemId: 10,
      mediaIds: [30, 31, 33],
      recordId: target.id,
      templateKey: "t-asset",
    });
    expect(copied.status).toBe(200);
    expect(copied.text).not.toContain(CREDENTIAL);
    const results = copied.json.results as { mediaId: number; recordId?: string; code?: string }[];
    expect(results.map((r) => [r.mediaId, r.code ?? "copied"])).toEqual([
      [30, "copied"],
      [31, "checksum_mismatch"],
      [33, "no_file"],
    ]);
    expect(copied.json.copied).toBe(1);
    // No key with any file download.
    for (const url of seen.filter((u) => u.pathname.includes("/files/"))) {
      expect(url.search).toBe("");
    }
    const ctx = { organizationId: w.a, actor: actorOf(w.root), siteId: w.a1 };
    const scans = await service.listScansOf(ctx, target.id as RecordId);
    expect(scans.ok && scans.value.scans.map((s) => s.title)).toEqual(["Front of the postcard"]);
    const assetId = results[0]?.recordId as RecordId;
    const asset = await service.readRecord(ctx, assetId);
    // t-asset has no rights note field and no staff notes: nothing kept, no statement made.
    expect(asset.ok && asset.value.record.fields.rights).toBeUndefined();
    const files = await service.listFiles(ctx, assetId);
    expect(files.ok && files.value[0]?.sha256).toBe(sha(scan));
  });

  it("makes the rights statement only when the setting asks", async () => {
    const target = await makeObject(w, w.a, w.a1, "An invented postcard, again");
    const copied = await call("/api/omeka-files/copy", "root", {
      ...connect(),
      itemId: 10,
      mediaIds: [30],
      recordId: target.id,
      templateKey: "t-asset",
      rights: { mode: "statement" },
    });
    const results = copied.json.results as { recordId?: string; rights?: string }[];
    expect(results[0]?.rights).toBe("statement");
    const ctx = { organizationId: w.a, actor: actorOf(w.root), siteId: w.a1 };
    const asset = await service.readRecord(ctx, results[0]?.recordId as RecordId);
    expect(asset.ok && asset.value.record.fields.rights).toEqual({
      uri: "http://rightsstatements.org/vocab/NoC-US/1.0/",
    });
    expect(
      (
        await call("/api/omeka-files/copy", "root", {
          ...connect(),
          itemId: 10,
          mediaIds: [30],
          recordId: target.id,
          templateKey: "t-asset",
          rights: { mode: "cc0" },
        })
      ).json,
    ).toMatchObject({ error: "bad_rights" });
  });

  it("refuses a private address to anyone but a system manager, and odd bodies", async () => {
    const asCataloger = await call("/api/omeka-files/items", "cataloger", connect());
    expect(asCataloger.status).toBe(403);
    const noPrivate = await call("/api/omeka-files/items", "root", {
      ...connect(),
      allowPrivate: false,
    });
    expect(noPrivate.status).toBe(400);
    expect(noPrivate.json).toMatchObject({ error: "not_public" });
    const half = await call("/api/omeka-files/items", "root", {
      address: `${base}/omeka`,
      keyIdentity: IDENTITY,
      allowPrivate: true,
    });
    expect(half.json).toMatchObject({ error: "key_incomplete" });
    const tooMany = await call("/api/omeka-files/copy", "root", {
      ...connect(),
      itemId: 10,
      mediaIds: Array.from({ length: 21 }, (_, i) => i + 1),
      recordId: "00000000-0000-4000-8000-000000000000",
      templateKey: "t-asset",
    });
    expect(tooMany.status).toBe(400);
  });
});
