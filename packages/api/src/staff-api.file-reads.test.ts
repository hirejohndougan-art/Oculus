// Reading files (M-003, T-072, D-097) over real HTTP against a fresh migrated
// database and a throwaway files folder: who may download, view and get
// thumbnails (identical 404s for hidden, other-site, other-organization and
// missing records and files); every type downloads as octet-stream, polyglots
// included; inline only for sniffed JPEG, PNG, GIF and WebP; Content-
// Disposition with awkward names; decompression bombs refused without a
// memory blow-up (the third review's repros among them, and a decode killed
// at the memory cap remembered); a thumbnail cache that can't be poisoned across
// organizations; the sweep taking thumbnails with their bytes; and no file
// names in any log. Every person, record, name and pixel is invented.
import { createHash } from "node:crypto";
import {
  existsSync,
  lstatSync,
  mkdirSync,
  mkdtempSync,
  readFileSync,
  readdirSync,
  rmSync,
  statSync,
  symlinkSync,
  utimesSync,
  writeFileSync,
} from "node:fs";
import { request as httpRequest, type IncomingHttpHeaders } from "node:http";
import type { AddressInfo } from "node:net";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterAll, beforeAll, describe, expect, it, vi } from "vitest";
import { csrfTokenFor, newRecordId, type OrganizationId, type UserId } from "@oculus/core";
import { endSession, readAuditTrail, rotateSession, sql } from "@oculus/db";
import {
  createInProcessRenderer,
  createService,
  createThumbnailRenderer,
  openFileStore,
  type FileStore,
  type ThumbnailRenderer,
} from "@oculus/service";
import type { FastifyInstance } from "fastify";
import { OCULUS_COOKIES } from "./cookies.js";
import { safeFileName } from "./file-replies.js";
import { buildServer } from "./server.js";
import {
  CSRF_HEADER,
  FILE_NAME_HEADER,
  FILE_TYPE_HEADER,
  serviceErrorLogger,
  staffApiRoutes,
  type ApiLogRecord,
} from "./staff-api.js";
import {
  INC,
  fullSession,
  makeAs,
  makeWorld,
  pendingSession,
  type World,
} from "./staff-api.fixtures.js";
import { actorOf, grant } from "../../service/src/people.fixtures.js";
import { RENDERING_VERSION } from "../../service/src/thumbnail-worker.js";
import {
  alphBigTables,
  decodeJpeg,
  flatJpeg,
  hugeGif,
  hugeJpeg,
  makeGif,
  makeJpeg,
  makePng,
  pngBombs,
  jpegDriSlack,
  jpegSmuggles,
  jpegSofSlack,
  makeWebp,
  vp8lBigTables,
  vp8lManyGroups,
  webpAttacks,
  webpHeader,
} from "../../service/src/images.fixtures.js";

const ORIGIN = "http://localhost";
const MAX_FILE = 64 * 1024 * 1024;
// A cached thumbnail's name ends in the rendering version (S-079b).
const THUMB = `${RENDERING_VERSION}.jpg`;

let w: World;
let filesDir: string;
let store: FileStore;
let renderer: ThumbnailRenderer;
let app: FastifyInstance;
let base: { host: string; port: number };
const logged: ApiLogRecord[] = [];
const serverLog: string[] = [];
const tokens: Record<string, string> = {};

const assetDraft = (title: string) => ({
  kind: "digital_asset",
  mediaType: "image/jpeg",
  title,
  templateKey: "t-asset",
  fields: { rights: { uri: INC } },
});

interface Reply {
  status: number;
  headers: IncomingHttpHeaders;
  body: Buffer;
  text: string;
  json: Record<string, unknown>;
}

function send(
  path: string,
  s: {
    as?: string;
    method?: string;
    body?: Buffer;
    headers?: Record<string, string>;
    to?: { host: string; port: number };
  } = {},
): Promise<Reply> {
  const method = s.method ?? "GET";
  const token = s.as === undefined ? undefined : tokens[s.as];
  const headers: Record<string, string> = { host: "localhost", origin: ORIGIN, ...s.headers };
  if (token !== undefined) headers.cookie = `${OCULUS_COOKIES.session}=${token}`;
  if (method !== "GET" && method !== "HEAD" && token !== undefined) {
    headers[CSRF_HEADER] = csrfTokenFor(token) ?? "";
  }
  if (s.body !== undefined) headers["content-length"] = String(s.body.length);
  return new Promise((resolve, reject) => {
    const req = httpRequest(
      { host: (s.to ?? base).host, port: (s.to ?? base).port, method, path, headers, agent: false },
      (res) => {
        const parts: Buffer[] = [];
        res.on("data", (c: Buffer) => parts.push(c));
        res.on("end", () => {
          const body = Buffer.concat(parts);
          const text = body.toString("utf8");
          let json: Record<string, unknown> = {};
          try {
            json = JSON.parse(text) as Record<string, unknown>;
          } catch {
            // not JSON
          }
          resolve({ status: res.statusCode ?? 0, headers: res.headers, body, text, json });
        });
        res.on("error", reject);
      },
    );
    req.on("error", reject);
    req.end(s.body);
  });
}

/** Uploads bytes to an asset as someone; returns the file's ID. */
async function add(
  asset: string,
  body: Buffer,
  name: string,
  as = "cataloger",
  claimed?: string,
): Promise<string> {
  const r = await send(`/api/records/${asset}/files`, {
    as,
    method: "POST",
    body,
    headers: {
      "content-type": "application/octet-stream",
      "if-match": '"v1"',
      [FILE_NAME_HEADER]: encodeURIComponent(name),
      ...(claimed === undefined ? {} : { [FILE_TYPE_HEADER]: claimed }),
    },
  });
  expect([200, 201], r.text).toContain(r.status);
  return (r.json.file as { id: string }).id;
}

const fileUrl = (asset: string, file: string, what: string) =>
  `/api/records/${asset}/files/${file}/${what}`;
const sha = (b: Buffer) => createHash("sha256").update(b).digest("hex");

const JPEG = makeJpeg(640, 480);
const PNG = makePng(300, 600);
const GIF = makeGif(40, 30);
/** A real lossy WebP (made in beforeAll). */
let WEBP: Buffer;
const ACTIVE: Record<string, Buffer> = {
  html: Buffer.from("<!doctype html><title>invented</title><script>alert(1)</script>"),
  svg: Buffer.from('<svg xmlns="http://www.w3.org/2000/svg"><script>alert(1)</script></svg>'),
  pdf: Buffer.from("%PDF-1.4\n% invented\n1 0 obj << /JS (alert(1)) >> endobj\n%%EOF\n"),
  polyglot: Buffer.from("GIF89a<script>alert(1)</script><html><body>invented</body></html>"),
  text: Buffer.from("invented-content-marker plain text"),
};

const ids: Record<string, string> = {};
const fileIds: Record<string, string> = {};

beforeAll(async () => {
  w = await makeWorld();
  filesDir = mkdtempSync(join(tmpdir(), "oculus-file-reads-"));
  store = await openFileStore({ dir: filesDir, maxFileBytes: MAX_FILE });
  // This test database's own folder (D-086): bound while it is empty.
  expect(await createService(w.db, { files: store }).bindFileStore()).toEqual({ ok: true });
  renderer = createThumbnailRenderer();
  const service = createService(w.db, {
    onError: serviceErrorLogger((r) => logged.push(r)),
    files: store,
    thumbnails: renderer,
    thumbnailLimits: { perMinute: 10_000 },
  });
  app = await buildServer({
    env: { OCULUS_ORIGINS: ORIGIN },
    logger: { stream: { write: (line: string) => serverLog.push(line) } },
    routes: staffApiRoutes({
      db: w.db,
      service,
      files: store,
      log: (r) => logged.push(r),
      rateLimits: { write: 10_000, read: 10_000 },
    }),
  });
  await app.listen({ host: "127.0.0.1", port: 0 });
  const address = app.server.address() as AddressInfo;
  base = { host: address.address, port: address.port };
  const scanner: UserId = await w.member(w.a, "Scanner");
  await grant(w.service, w.root, w.a, { userId: scanner, role: "scanner", siteId: w.a1 });
  const make = async (name: string, user: UserId, org: OrganizationId) => {
    tokens[name] = (await fullSession(w.db, user, org)).token;
  };
  await make("root", w.root, w.a);
  await make("manager", w.manager, w.a);
  await make("cataloger", w.cataloger, w.a);
  await make("reader", w.reader, w.a);
  await make("other", w.other, w.a);
  await make("stranger", w.stranger, w.b);
  await make("donor", w.donor, w.a);
  await make("scanner", scanner, w.a);
  tokens.pending = (await pendingSession(w.db, w.cataloger, w.a)).token;
  ids.a1 = await makeAs(w, w.a, w.a1, assetDraft("An invented photograph"));
  ids.a2 = await makeAs(w, w.a, w.a2, assetDraft("An invented second-site photograph"));
  ids.b1 = await makeAs(w, w.b, w.b1, assetDraft("An invented library photograph"));
  fileIds.jpeg = await add(ids.a1, JPEG, "depot photograph.jpg");
  fileIds.png = await add(ids.a1, PNG, "map.png");
  fileIds.gif = await add(ids.a1, GIF, "banner.gif");
  WEBP = await makeWebp(800, 600);
  fileIds.webp = await add(ids.a1, WEBP, "sky.webp");
  for (const [kind, bytes] of Object.entries(ACTIVE)) {
    // Each claims to be a PNG and is named like one: neither counts.
    fileIds[kind] = await add(ids.a1, bytes, `invented-${kind}.png`, "cataloger", "image/png");
  }
  fileIds.a2 = await add(ids.a2, makeJpeg(20, 20), "second site.jpg", "other");
  fileIds.b1 = await add(ids.b1, makeJpeg(21, 21), "library.jpg", "stranger");
}, 120_000);

/** Servers of the tests below with their own limits; closed at the end. */
const extra: { close(): Promise<unknown> }[] = [];

async function serveAlso(
  serviceOptions: Partial<Parameters<typeof createService>[1]>,
  downloads?: {
    perSession?: number;
    perUser?: number;
    playsPerSession?: number;
    playsPerUser?: number;
    minBytes?: number;
    windowMs?: number;
    sessionCheckMs?: number;
  },
): Promise<{ host: string; port: number }> {
  const service = createService(w.db, {
    onError: serviceErrorLogger((r) => logged.push(r)),
    files: store,
    ...serviceOptions,
  });
  const other = await buildServer({
    env: { OCULUS_ORIGINS: ORIGIN },
    logger: { stream: { write: (line: string) => serverLog.push(line) } },
    routes: staffApiRoutes({
      db: w.db,
      service,
      files: store,
      log: (r) => logged.push(r),
      rateLimits: { write: 10_000, read: 10_000 },
      ...(downloads === undefined ? {} : { downloads }),
    }),
  });
  await other.listen({ host: "127.0.0.1", port: 0 });
  extra.push(other);
  const address = other.server.address() as AddressInfo;
  return { host: address.address, port: address.port };
}

afterAll(async () => {
  for (const server of extra) await server.close();
  await app.close();
  await renderer.close();
  await w.db.close();
  await w.testDb.drop();
  rmSync(filesDir, { recursive: true, force: true });
});

/** What a refusal sends that could tell two refusals apart. */
const shape = (r: Reply) => ({
  status: r.status,
  text: r.text,
  type: r.headers["content-type"],
  length: r.headers["content-length"],
  disposition: r.headers["content-disposition"],
  etag: r.headers.etag,
});

describe("who may read a file", () => {
  it("needs a full session", async () => {
    for (const what of ["content", "view", "thumbnail"]) {
      const url = fileUrl(ids.a1 ?? "", fileIds.jpeg ?? "", what);
      expect((await send(url)).status).toBe(401);
      expect((await send(url, { as: "pending" })).status).toBe(401);
    }
  });

  it("follows the view permission by role and site, on every route", async () => {
    const table: [string, string, string, number][] = [
      ["root", "a1", "jpeg", 200],
      ["manager", "a1", "jpeg", 200],
      ["cataloger", "a1", "jpeg", 200],
      ["reader", "a1", "jpeg", 200],
      ["scanner", "a1", "jpeg", 200],
      ["donor", "a1", "jpeg", 404],
      ["other", "a1", "jpeg", 404],
      ["stranger", "a1", "jpeg", 404],
      ["other", "a2", "a2", 200],
      ["cataloger", "a2", "a2", 404],
      ["stranger", "b1", "b1", 200],
      ["root", "b1", "b1", 404],
    ];
    for (const [who, asset, file, status] of table) {
      for (const what of ["content", "view", "thumbnail"]) {
        const r = await send(fileUrl(ids[asset] ?? "", fileIds[file] ?? "", what), { as: who });
        expect(r.status, `${who} ${what} ${asset}`).toBe(status);
      }
    }
  });

  it("answers hidden, other-site, other-organization and missing records and files byte for byte alike", async () => {
    for (const what of ["content", "view", "thumbnail?size=medium"]) {
      const replies = [
        // A record out of sight (another site's), another organization's, a missing one.
        await send(fileUrl(ids.a2 ?? "", fileIds.a2 ?? "", what), { as: "cataloger" }),
        await send(fileUrl(ids.b1 ?? "", fileIds.b1 ?? "", what), { as: "cataloger" }),
        await send(fileUrl(newRecordId(), fileIds.jpeg ?? "", what), { as: "cataloger" }),
        await send(fileUrl("not-an-id", fileIds.jpeg ?? "", what), { as: "cataloger" }),
        // A visible record and a file it doesn't have: another asset's, another
        // organization's, a missing one, a malformed one.
        await send(fileUrl(ids.a1 ?? "", fileIds.a2 ?? "", what), { as: "cataloger" }),
        await send(fileUrl(ids.a1 ?? "", fileIds.b1 ?? "", what), { as: "cataloger" }),
        await send(fileUrl(ids.a1 ?? "", newRecordId(), what), { as: "cataloger" }),
        await send(fileUrl(ids.a1 ?? "", "1234", what), { as: "cataloger" }),
      ];
      const [head] = replies;
      if (head === undefined) throw new Error("no replies");
      const first = shape(head);
      expect(first.status).toBe(404);
      expect(first.text).toBe('{"error":"not_found"}');
      for (const r of replies) expect(shape(r), what).toEqual(first);
    }
  });
});

describe("downloads", () => {
  it("sends every file as an application/octet-stream attachment with its exact bytes", async () => {
    const all: [string, Buffer][] = [
      ["jpeg", JPEG],
      ["png", PNG],
      ["gif", GIF],
      ["webp", WEBP],
      ...Object.entries(ACTIVE),
    ];
    for (const [kind, bytes] of all) {
      const r = await send(fileUrl(ids.a1 ?? "", fileIds[kind] ?? "", "content"), {
        as: "reader",
      });
      expect(r.status, kind).toBe(200);
      expect(r.headers["content-type"], kind).toBe("application/octet-stream");
      expect(r.headers["content-disposition"], kind).toMatch(/^attachment; /);
      expect(r.headers["x-content-type-options"]).toBe("nosniff");
      expect(r.headers["content-security-policy"]).toContain("sandbox");
      expect(r.headers["cross-origin-resource-policy"]).toBe("same-origin");
      expect(r.headers["content-length"]).toBe(String(bytes.length));
      expect(r.headers["accept-ranges"]).toBeUndefined();
      expect(r.headers["set-cookie"]).toBeUndefined();
      expect(r.body.equals(bytes), kind).toBe(true);
    }
  });

  it("answers HEAD with the headers only", async () => {
    const r = await send(fileUrl(ids.a1 ?? "", fileIds.jpeg ?? "", "content"), {
      as: "reader",
      method: "HEAD",
    });
    expect(r.status).toBe(200);
    expect(r.headers["content-length"]).toBe(String(JPEG.length));
    expect(r.body.length).toBe(0);
  });

  it("names the file in Content-Disposition by RFC 6266 and 8187, whatever the name", async () => {
    const names = [
      'quote" and; semicolon=evil.html',
      "..\\..\\windows\\system.ini",
      "../../etc/passwd",
      "résumé 日本語 📷.jpg",
      "percent %0d%0a and %22.jpg",
      "x".repeat(240) + ".jpg",
      "CON.jpg",
      "filename*=UTF-8''evil.exe",
      "   .hidden  ",
    ];
    for (const name of names) {
      const asset = await makeAs(w, w.a, w.a1, assetDraft("An invented named photograph"));
      const body = Buffer.concat([makeJpeg(4, 4), Buffer.from(name)]);
      const id = await add(asset, body, name);
      const r = await send(fileUrl(asset, id, "content"), { as: "cataloger" });
      expect(r.status, name).toBe(200);
      const header = r.headers["content-disposition"] ?? "";
      const match =
        /^attachment; filename="([\x20-\x7e]*)"; filename\*=UTF-8''([A-Za-z0-9%!#$&+.^_`|~-]*)$/.exec(
          header,
        );
      expect(match, `${name}: ${header}`).not.toBeNull();
      const [, ascii = "", encoded = ""] = match ?? [];
      expect(ascii).not.toMatch(/["\\;/]/);
      // The UTF-8 form is the cleaned name, and never names a folder.
      const decoded = decodeURIComponent(encoded);
      expect(decoded).toBe(
        safeFileName(
          name
            .replace(/^.*[/\\]/u, "")
            .normalize("NFC")
            .trim(),
        ),
      );
      expect(decoded).not.toMatch(/[/\\]/);
    }
  });

  it("answers a stored copy that is gone with a plain 500, naming nothing", async () => {
    const asset = await makeAs(w, w.a, w.a1, assetDraft("An invented lost photograph"));
    const body = Buffer.concat([makeJpeg(5, 5), Buffer.from("lost copy")]);
    const id = await add(asset, body, "lost copy.jpg");
    rmSync(store.pathFor(w.a, sha(body)));
    const r = await send(fileUrl(asset, id, "content"), { as: "cataloger" });
    expect(r.status).toBe(500);
    expect(r.text).toBe('{"error":"internal_error"}');
  });
});

describe("viewing inline", () => {
  it("shows only sniffed JPEG, PNG, GIF and WebP, as their bare type with the file headers", async () => {
    for (const [kind, type] of [
      ["jpeg", "image/jpeg"],
      ["png", "image/png"],
      ["gif", "image/gif"],
      ["webp", "image/webp"],
    ] as const) {
      const r = await send(fileUrl(ids.a1 ?? "", fileIds[kind] ?? "", "view"), { as: "reader" });
      expect(r.status, kind).toBe(200);
      expect(r.headers["content-type"]).toBe(type);
      expect(r.headers["content-disposition"]).toMatch(/^inline; /);
      expect(r.headers["x-content-type-options"]).toBe("nosniff");
      expect(r.headers["content-security-policy"]).toMatch(/default-src 'none'.*sandbox/);
    }
  });

  it("refuses everything else, whatever its name and claimed type say", async () => {
    for (const kind of Object.keys(ACTIVE)) {
      const r = await send(fileUrl(ids.a1 ?? "", fileIds[kind] ?? "", "view"), { as: "reader" });
      if (kind === "polyglot") {
        // Sniffed as GIF, but its "screen" is garbage: never shown, never HTML.
        expect(r.headers["content-type"]).not.toMatch(/html|xml|svg/);
      }
      expect(r.status, kind).toBe(422);
      expect(r.text).toBe('{"error":"not_viewable"}');
    }
  });

  it("refuses an image too large to show, by its header", async () => {
    const asset = await makeAs(w, w.a, w.a1, assetDraft("An invented huge photograph"));
    const bombs = await pngBombs(1);
    for (const [name, bytes] of [
      ["huge.png", bombs.huge],
      ["huge.jpg", hugeJpeg()],
      ["huge.gif", hugeGif()],
      ["huge.webp", webpHeader(16_000, 16_000)],
    ] as const) {
      const id = await add(asset, bytes, name);
      const r = await send(fileUrl(asset, id, "view"), { as: "cataloger" });
      expect(r.status, name).toBe(422);
      expect(r.json.error).toBe("not_viewable");
    }
  });
});

describe("playing a recording (T-141a, D-356)", () => {
  /** An invented MP3: an ID3 tag, then counted bytes, so a slice can be checked. */
  const MP3 = Buffer.concat([
    Buffer.from("ID3\x04\x00\x00\x00\x00\x00\x00", "latin1"),
    Buffer.from(Array.from({ length: 4086 }, (_, i) => i % 251)),
  ]);
  /** An invented MP4 (an `ftyp` box with the `isom` brand) and an invented WebM. */
  const MP4 = Buffer.concat([
    Buffer.from([0, 0, 0, 0x18]),
    Buffer.from("ftypisom\x00\x00\x02\x00isomiso2", "latin1"),
    Buffer.alloc(2000, 7),
  ]);
  const WEBM = Buffer.concat([Buffer.from([0x1a, 0x45, 0xdf, 0xa3]), Buffer.alloc(1000, 3)]);
  let asset: string;
  const played: Record<string, string> = {};

  beforeAll(async () => {
    asset = await makeAs(w, w.a, w.a1, assetDraft("An invented oral history"));
    played.mp3 = await add(asset, MP3, "interview.mp3");
    played.mp4 = await add(asset, MP4, "film.mp4");
    played.webm = await add(asset, WEBM, "film.webm");
  });

  it("plays sniffed audio and video inline, whole, saying it takes ranges", async () => {
    for (const [kind, type, bytes] of [
      ["mp3", "audio/mpeg", MP3],
      ["mp4", "video/mp4", MP4],
      ["webm", "video/webm", WEBM],
    ] as const) {
      const r = await send(fileUrl(asset, played[kind] ?? "", "play"), { as: "reader" });
      expect(r.status, kind).toBe(200);
      expect(r.headers["content-type"]).toBe(type);
      expect(r.headers["content-disposition"]).toMatch(/^inline; /);
      expect(r.headers["accept-ranges"]).toBe("bytes");
      expect(r.headers["x-content-type-options"]).toBe("nosniff");
      expect(r.headers["content-security-policy"]).toMatch(/default-src 'none'.*sandbox/);
      expect(r.body.equals(bytes)).toBe(true);
    }
  });

  it("sends one byte range as a 206 with exactly those bytes, from the stored copy", async () => {
    const url = fileUrl(asset, played.mp3 ?? "", "play");
    for (const [range, start, end] of [
      ["bytes=0-0", 0, 0],
      ["bytes=100-199", 100, 199],
      ["bytes=4000-", 4000, MP3.length - 1],
      ["bytes=-96", MP3.length - 96, MP3.length - 1],
      ["bytes=4090-999999999", 4090, MP3.length - 1],
      ["BYTES=10-20", 10, 20],
    ] as const) {
      const r = await send(url, { as: "reader", headers: { range } });
      expect(r.status, range).toBe(206);
      expect(r.headers["content-range"]).toBe(
        `bytes ${String(start)}-${String(end)}/${String(MP3.length)}`,
      );
      expect(r.headers["content-length"]).toBe(String(end - start + 1));
      expect(r.body.equals(MP3.subarray(start, end + 1)), range).toBe(true);
      expect(r.headers["content-type"]).toBe("audio/mpeg");
      expect(r.headers["content-security-policy"]).toMatch(/sandbox/);
    }
  });

  it("answers a range past the end with 416 and nothing of the file", async () => {
    const url = fileUrl(asset, played.mp3 ?? "", "play");
    for (const range of [`bytes=${String(MP3.length)}-`, "bytes=999999999-", "bytes=-0"]) {
      const r = await send(url, { as: "reader", headers: { range } });
      expect(r.status, range).toBe(416);
      expect(r.headers["content-range"]).toBe(`bytes */${String(MP3.length)}`);
      expect(r.body.length).toBe(0);
    }
  });

  it("sends the whole file for several ranges, malformed ranges and an If-Range", async () => {
    const url = fileUrl(asset, played.mp3 ?? "", "play");
    for (const headers of [
      { range: "bytes=0-1,5-9" },
      { range: "bytes=0-1, 0-1, 0-1, 0-1" },
      { range: "bytes=20-10" },
      { range: "bytes=-" },
      { range: "bytes=1.5-2" },
      { range: "items=0-10" },
      { range: "bytes=0-10 x" },
      { range: `bytes=0-${"9".repeat(200)}` },
      { range: "bytes=99999999999999999999-" },
      { range: "bytes=0-10", "if-range": '"abc"' },
    ]) {
      const r = await send(url, { as: "reader", headers });
      expect(r.status, JSON.stringify(headers)).toBe(200);
      expect(r.headers["content-range"]).toBeUndefined();
      expect(r.body.equals(MP3)).toBe(true);
    }
  });

  it("never plays anything but audio or video, whatever its name says, and never ranges a download", async () => {
    for (const kind of ["jpeg", ...Object.keys(ACTIVE)]) {
      const r = await send(fileUrl(ids.a1 ?? "", fileIds[kind] ?? "", "play"), {
        as: "reader",
        headers: { range: "bytes=0-3" },
      });
      expect(r.status, kind).toBe(422);
      expect(r.text).toBe('{"error":"not_playable"}');
    }
    // A download and a view are always the whole file.
    for (const what of ["content"]) {
      const r = await send(fileUrl(asset, played.mp3 ?? "", what), {
        as: "reader",
        headers: { range: "bytes=0-3" },
      });
      expect(r.status).toBe(200);
      expect(r.headers["content-disposition"]).toMatch(/^attachment; /);
      expect(r.headers["accept-ranges"]).toBeUndefined();
      expect(r.body.equals(MP3)).toBe(true);
    }
    const view = await send(fileUrl(ids.a1 ?? "", fileIds.jpeg ?? "", "view"), {
      as: "reader",
      headers: { range: "bytes=0-3" },
    });
    expect(view.status).toBe(200);
    expect(view.headers["accept-ranges"]).toBeUndefined();
    expect(view.body.length).toBe(JPEG.length);
  });

  it("follows the view permission, with the same refusal as a missing file", async () => {
    const url = fileUrl(asset, played.mp3 ?? "", "play");
    const hidden = await send(url, { as: "stranger", headers: { range: "bytes=0-3" } });
    const missing = await send(fileUrl(newRecordId(), newRecordId(), "play"), {
      as: "stranger",
    });
    expect(hidden.status).toBe(404);
    expect(shape(hidden)).toEqual(shape(missing));
    expect((await send(url, { headers: { range: "bytes=0-3" } })).status).toBe(401);
  });

  it("answers HEAD with a range's headers and no body", async () => {
    const r = await send(fileUrl(asset, played.mp3 ?? "", "play"), {
      as: "reader",
      method: "HEAD",
      headers: { range: "bytes=10-19" },
    });
    expect(r.status).toBe(206);
    expect(r.headers["content-range"]).toBe(`bytes 10-19/${String(MP3.length)}`);
    expect(r.headers["content-length"]).toBe("10");
    expect(r.body.length).toBe(0);
  });
});

describe("a recording's tracks (T-141c, D-363)", () => {
  const MP3 = Buffer.concat([
    Buffer.from("ID3\x04\x00\x00\x00\x00\x00\x00", "latin1"),
    Buffer.alloc(2000, 5),
  ]);
  const SRT =
    '1\n00:00:01,000 --> 00:00:03,000\n<font color="red">Where were</font> you <script>alert(1)</script>born?\n\n2\n00:00:04,000 --> 00:00:06,500\nIn Dickinson &amp; Hitchcock.\n';
  let asset: string;
  let mp3: string;
  const base = () => fileUrl(asset, mp3, "tracks");
  const json = (body: unknown) => ({
    method: "POST",
    body: Buffer.from(JSON.stringify(body)),
    headers: { "content-type": "application/json" },
  });

  beforeAll(async () => {
    asset = await makeAs(w, w.a, w.a1, assetDraft("An invented recorded interview"));
    mp3 = await add(asset, MP3, "interview.mp3");
  });

  it("saves captions from SubRip, lists them, and serves them as text/vtt written out again", async () => {
    const made = await send(base(), {
      as: "cataloger",
      ...json({ track: { kind: "captions", language: "en", label: "English", vtt: SRT } }),
    });
    expect(made.status, made.text).toBe(201);
    const track = made.json.track as { id: string; cueCount: number; kind: string };
    expect(track).toMatchObject({
      kind: "captions",
      language: "en",
      label: "English",
      cueCount: 2,
    });
    const list = await send(base(), { as: "reader" });
    expect(list.status).toBe(200);
    expect((list.json.tracks as unknown[]).length).toBe(1);
    expect(JSON.stringify(list.json)).not.toContain("WEBVTT");
    const vtt = await send(`${base()}/${track.id}/vtt`, { as: "reader" });
    expect(vtt.status).toBe(200);
    expect(vtt.headers["content-type"]).toBe("text/vtt; charset=utf-8");
    expect(vtt.headers["content-disposition"]).toBe("inline");
    expect(vtt.headers["x-content-type-options"]).toBe("nosniff");
    expect(vtt.headers["content-security-policy"]).toMatch(/default-src 'none'.*sandbox/);
    expect(vtt.headers["cross-origin-resource-policy"]).toBe("same-origin");
    expect(vtt.text).toBe(
      "WEBVTT\n\n00:00:01.000 --> 00:00:03.000\nWhere were you &lt;script&gt;alert(1)&lt;/script&gt;born?\n\n00:00:04.000 --> 00:00:06.500\nIn Dickinson &amp; Hitchcock.\n",
    );
  });

  it("keeps one track of a kind and language, and replaces and removes them", async () => {
    const again = await send(base(), {
      as: "cataloger",
      ...json({ track: { kind: "captions", language: "en", label: "Again", vtt: SRT } }),
    });
    expect(again.status).toBe(422);
    expect(JSON.stringify(again.json)).toContain("track_exists");
    const es = await send(base(), {
      as: "cataloger",
      ...json({ track: { kind: "subtitles", language: "es", label: "Español", vtt: SRT } }),
    });
    expect(es.status).toBe(201);
    const id = (es.json.track as { id: string }).id;
    const replaced = await send(`${base()}/${id}`, {
      as: "cataloger",
      ...json({
        track: {
          kind: "subtitles",
          language: "es-MX",
          label: "Español (México)",
          vtt: "WEBVTT\n\n00:00:00.000 --> 00:00:02.000\nHola\n",
        },
      }),
      method: "PUT",
    });
    expect(replaced.status, replaced.text).toBe(200);
    expect(replaced.json.track).toMatchObject({ id, language: "es-MX", cueCount: 1 });
    expect((await send(`${base()}/${id}/vtt`, { as: "reader" })).text).toContain("Hola");
    const gone = await send(`${base()}/${id}`, { as: "cataloger", method: "DELETE" });
    expect(gone.status).toBe(204);
    expect((await send(`${base()}/${id}/vtt`, { as: "reader" })).status).toBe(404);
    expect((await send(`${base()}/${id}`, { as: "cataloger", method: "DELETE" })).status).toBe(404);
  });

  it("warns at publish about a recording with no captions, published only once confirmed (T-141e2)", async () => {
    const record = await makeAs(w, w.a, w.a1, assetDraft("An invented oral history"));
    const file = await add(record, Buffer.concat([MP3, Buffer.from("other")]), "oral-history.mp3");
    const publish = async (body: Record<string, unknown>) => {
      const read = await send(`/api/records/${record}`, { as: "manager" });
      return send(`/api/records/${record}/publish`, {
        as: "manager",
        ...json(body),
        headers: { "content-type": "application/json", "if-match": String(read.headers.etag) },
      });
    };
    const warned = await publish({});
    expect([warned.status, warned.json.error], warned.text).toEqual([409, "confirmation_required"]);
    const issues = warned.json.issues as { path: string[]; code: string; message: string }[];
    expect(issues).toHaveLength(1);
    expect(issues[0]?.path).toEqual(["files", file]);
    expect(issues[0]?.message).toContain("oral-history.mp3");
    expect((await publish({ confirm: false })).status).toBe(409);
    expect((await publish({ confirm: "yes" })).status).toBeGreaterThanOrEqual(400);
    // Subtitles aren't captions; captions in any language are.
    const subtitles = await send(fileUrl(record, file, "tracks"), {
      as: "cataloger",
      ...json({ track: { kind: "subtitles", language: "es", label: "Español", vtt: SRT } }),
    });
    expect(subtitles.status).toBe(201);
    expect((await publish({})).json.error).toBe("confirmation_required");
    const captions = await send(fileUrl(record, file, "tracks"), {
      as: "cataloger",
      ...json({ track: { kind: "captions", language: "fr", label: "Français", vtt: SRT } }),
    });
    expect(captions.status).toBe(201);
    const published = await publish({});
    expect(published.status, published.text).toBe(200);
    expect(published.json.state).toBe("published");
  });

  it("publishes a recording without captions when the person confirms (T-141e2)", async () => {
    const record = await makeAs(w, w.a, w.a1, assetDraft("An invented reel of film"));
    await add(record, Buffer.concat([MP3, Buffer.from("third")]), "reel.mp3");
    const read = await send(`/api/records/${record}`, { as: "manager" });
    const published = await send(`/api/records/${record}/publish`, {
      as: "manager",
      ...json({ confirm: true }),
      headers: { "content-type": "application/json", "if-match": String(read.headers.etag) },
    });
    expect(published.status, published.text).toBe(200);
    // Only publish takes it.
    const other = await makeAs(w, w.a, w.a1, assetDraft("An invented tape"));
    const otherRead = await send(`/api/records/${other}`, { as: "manager" });
    const review = await send(`/api/records/${other}/submit-for-review`, {
      as: "manager",
      ...json({ confirm: true }),
      headers: { "content-type": "application/json", "if-match": String(otherRead.headers.etag) },
    });
    expect(review.status).toBe(422);
  });

  it("lets only people who may edit the record change tracks, and answers unseen and missing alike", async () => {
    const body = json({ track: { kind: "captions", language: "fr", label: "Français", vtt: SRT } });
    for (const who of ["reader", "scanner"]) {
      const r = await send(base(), { as: who, ...body });
      expect(r.status, who).toBe(403);
    }
    const hidden = [
      await send(base(), { as: "other" }),
      await send(base(), { as: "stranger" }),
      await send(base(), { as: "donor" }),
      await send(fileUrl(asset, newRecordId(), "tracks"), { as: "cataloger" }),
      await send(fileUrl(newRecordId(), mp3, "tracks"), { as: "cataloger" }),
      await send(fileUrl(ids.a1 ?? "", mp3, "tracks"), { as: "cataloger" }),
      await send(fileUrl(asset, "not-an-id", "tracks"), { as: "cataloger" }),
    ];
    const [first] = hidden;
    if (first === undefined) throw new Error("no replies");
    for (const r of hidden) expect(shape(r)).toEqual(shape(first));
    expect(first.status).toBe(404);
    expect((await send(base(), { as: "stranger", ...body })).status).toBe(404);
    expect((await send(base(), { ...body })).status).toBe(401);
  });

  it("takes tracks only on recordings, and refuses bad tracks", async () => {
    const onImage = await send(fileUrl(ids.a1 ?? "", fileIds.jpeg ?? "", "tracks"), {
      as: "cataloger",
      ...json({ track: { kind: "captions", language: "en", label: "x", vtt: SRT } }),
    });
    expect(onImage.status).toBe(422);
    expect(JSON.stringify(onImage.json)).toContain("not_a_recording");
    for (const [track, code] of [
      [{ kind: "captions", language: "en", label: "x", vtt: "<html>" }, "not_vtt"],
      [{ kind: "metadata", language: "en", label: "x", vtt: SRT }, "invalid_kind"],
      [{ kind: "captions", label: "x", vtt: SRT }, "missing_language"],
      [{ kind: "captions", language: "en", label: "x", vtt: SRT, extra: 1 }, "unknown_key"],
    ] as const) {
      const r = await send(base(), { as: "cataloger", ...json({ track }) });
      expect(r.status, code).toBe(422);
      expect(JSON.stringify(r.json)).toContain(code);
    }
    const notObject = await send(base(), { as: "cataloger", ...json({ track: "WEBVTT" }) });
    expect(notObject.status).toBe(400);
    const extraKey = await send(base(), { as: "cataloger", ...json({ track: {}, more: 1 }) });
    expect(extraKey.status).toBeGreaterThanOrEqual(400);
  });

  it("goes with its file: taking the file off takes its tracks", async () => {
    const other = await add(asset, Buffer.concat([MP3, Buffer.from("x")]), "second.mp3");
    const made = await send(fileUrl(asset, other, "tracks"), {
      as: "cataloger",
      ...json({ track: { kind: "chapters", label: "Chapters", vtt: SRT } }),
    });
    expect(made.status).toBe(201);
    await w.db.execute(
      sql`DELETE FROM public.stored_files WHERE organization_id = ${w.a}::uuid AND id = ${other}::uuid`,
    );
    const [left] = await w.db.rows<{ n: number }>(
      sql`SELECT count(*)::int AS n FROM public.recording_tracks WHERE file_id = ${other}::uuid`,
    );
    expect(left?.n).toBe(0);
  });
});

describe("a recording's track changes in the change log (S-361)", () => {
  it("logs each track added, changed, removed and removed with its file, with who, scoped by site", async () => {
    const asset = await makeAs(w, w.a, w.a1, assetDraft("An invented logged interview"));
    const mp3 = Buffer.concat([
      Buffer.from("ID3\x04\x00\x00\x00\x00\x00\x00", "latin1"),
      Buffer.alloc(1500, 6),
    ]);
    const file = await add(asset, mp3, "logged.mp3");
    const url = fileUrl(asset, file, "tracks");
    const body = (track: Record<string, unknown>, method = "POST") => ({
      method,
      body: Buffer.from(JSON.stringify({ track })),
      headers: { "content-type": "application/json" },
    });
    const vtt = "WEBVTT\n\n00:00.000 --> 00:01.000\nHello\n";
    const made = await send(url, {
      as: "cataloger",
      ...body({ kind: "captions", language: "en", label: "English", vtt }),
    });
    expect(made.status).toBe(201);
    const id = (made.json.track as { id: string }).id;
    expect(
      (
        await send(`${url}/${id}`, {
          as: "cataloger",
          ...body({ kind: "captions", language: "en", label: "English (edited)", vtt }, "PUT"),
        })
      ).status,
    ).toBe(200);
    expect((await send(`${url}/${id}`, { as: "cataloger", method: "DELETE" })).status).toBe(204);
    expect(
      (
        await send(url, {
          as: "cataloger",
          ...body({ kind: "chapters", label: "Chapters", vtt }),
        })
      ).status,
    ).toBe(201);
    await w.db.execute(
      sql`DELETE FROM public.stored_files WHERE organization_id = ${w.a}::uuid AND id = ${file}::uuid`,
    );
    const page = await readAuditTrail(
      w.db,
      w.a,
      { records: [w.a1], people: [] },
      { recordId: asset },
    );
    const tracks = page.entries.filter((e) => e.type === "track");
    expect(tracks.map((e) => [e.kind, e.label])).toEqual([
      ["removed_with_file", "Chapters"],
      ["added", "Chapters"],
      ["removed", "English (edited)"],
      ["replaced", "English (edited)"],
      ["added", "English"],
    ]);
    // Page by page, one line at a time, the same lines in the same order.
    const paged: string[] = [];
    let after: string | undefined;
    for (let i = 0; i < 10; i++) {
      const one = await readAuditTrail(
        w.db,
        w.a,
        { records: [w.a1], people: [] },
        { recordId: asset, limit: 1, ...(after === undefined ? {} : { after }) },
      );
      for (const e of one.entries) if (e.type === "track") paged.push(`${e.kind}:${e.label}`);
      if (one.next === null) break;
      after = one.next;
    }
    expect(paged).toEqual(tracks.map((e) => `${e.kind}:${e.label}`));
    const first = tracks[4];
    expect(first?.actor).toBe(`user:${w.cataloger}`);
    expect(first?.recordId).toBe(asset);
    // Another site's viewer sees none of it.
    const elsewhere = await readAuditTrail(
      w.db,
      w.a,
      { records: [w.a2], people: [] },
      { recordId: asset },
    );
    expect(elsewhere.entries.filter((e) => e.type === "track")).toEqual([]);
  });
});

describe("players and the download limits (S-351)", () => {
  it("counts played recordings apart from downloads, each lane to its own cap", async () => {
    const to = await serveAlso(
      {},
      { perSession: 1, playsPerSession: 1, minBytes: 1, windowMs: 60_000 },
    );
    const asset = await makeAs(w, w.a, w.a1, assetDraft("An invented long recording"));
    const big = Buffer.concat([
      Buffer.from("ID3\x04\x00\x00\x00\x00\x00\x00", "latin1"),
      Buffer.alloc(40 * 1024 * 1024, 9),
    ]);
    const id = await add(asset, big, "long.mp3");
    const token = tokens.cataloger ?? "";
    const stalled: { destroy(): void }[] = [];
    const startStalled = (path: string) =>
      new Promise<number>((resolve, reject) => {
        const req = httpRequest(
          {
            host: to.host,
            port: to.port,
            path,
            headers: { host: "localhost", cookie: `${OCULUS_COOKIES.session}=${token}` },
            agent: false,
          },
          (res) => {
            res.pause();
            res.on("error", () => undefined);
            resolve(res.statusCode ?? 0);
          },
        );
        req.on("error", reject);
        stalled.push(req);
        req.end();
      });
    // A download held open uses the session's one download…
    expect(await startStalled(fileUrl(asset, id, "content"))).toBe(200);
    expect((await send(fileUrl(asset, id, "content"), { as: "cataloger", to })).status).toBe(429);
    // …but a player still plays, in its own lane, up to its own cap.
    expect(await startStalled(fileUrl(asset, id, "play"))).toBe(200);
    const second = await send(fileUrl(asset, id, "play"), { as: "cataloger", to });
    expect(second.status).toBe(429);
    expect(second.json.error).toBe("too_many_downloads");
    for (const req of stalled) req.destroy();
  }, 60_000);
});

describe("thumbnails", () => {
  it("makes JPEG thumbnails of JPEG, PNG, GIF and WebP that fit the size asked", async () => {
    for (const [kind, size, box] of [
      ["jpeg", "small", { width: 160, height: 120 }],
      ["jpeg", "medium", { width: 480, height: 360 }],
      ["png", "small", { width: 80, height: 160 }],
      ["gif", "medium", { width: 40, height: 30 }],
      ["webp", "medium", { width: 480, height: 360 }],
    ] as const) {
      const r = await send(
        `${fileUrl(ids.a1 ?? "", fileIds[kind] ?? "", "thumbnail")}?size=${size}`,
        {
          as: "reader",
        },
      );
      expect(r.status, `${kind} ${size}`).toBe(200);
      expect(r.headers["content-type"]).toBe("image/jpeg");
      expect(r.headers["content-disposition"]).toBe(
        "inline; filename=\"thumbnail.jpg\"; filename*=UTF-8''thumbnail.jpg",
      );
      expect(r.headers["x-content-type-options"]).toBe("nosniff");
      const image = decodeJpeg(r.body);
      expect({ width: image.width, height: image.height }).toEqual(box);
    }
    // Lossless and alpha WebP too: JPEG thumbnails, and every WebP original
    // downloads exactly as it was stored (John: originals kept unchanged).
    const lossless = await makeWebp(400, 300, { lossless: true });
    const alpha = await makeWebp(300, 400, { alpha: true });
    for (const [name, bytes, box] of [
      ["lossless", lossless, { width: 160, height: 120 }],
      ["alpha", alpha, { width: 120, height: 160 }],
      ["lossy", WEBP, { width: 160, height: 120 }],
    ] as const) {
      const id =
        name === "lossy" ? (fileIds.webp ?? "") : await add(ids.a1 ?? "", bytes, `${name}.webp`);
      const thumb = await send(fileUrl(ids.a1 ?? "", id, "thumbnail"), { as: "reader" });
      expect(thumb.status, name).toBe(200);
      expect(thumb.headers["content-type"], name).toBe("image/jpeg");
      expect(decodeJpeg(thumb.body), name).toMatchObject(box);
      const original = await send(fileUrl(ids.a1 ?? "", id, "content"), { as: "reader" });
      expect(original.body.equals(bytes), name).toBe(true);
      expect(original.body.subarray(8, 12).toString("latin1"), name).toBe("WEBP");
    }
    // small is the default; anything else is refused.
    const plain = await send(fileUrl(ids.a1 ?? "", fileIds.jpeg ?? "", "thumbnail"), {
      as: "reader",
    });
    expect(decodeJpeg(plain.body).width).toBe(160);
    for (const bad of ["large", "", "small&size=medium", "../small"]) {
      const r = await send(
        `${fileUrl(ids.a1 ?? "", fileIds.jpeg ?? "", "thumbnail")}?size=${encodeURIComponent(bad)}`,
        { as: "reader" },
      );
      expect(r.status, bad).toBe(400);
    }
  });

  it("caches thumbnails beside the copies, for this user alone", () => {
    const folder = join(filesDir, w.a, "thumbnails", "small", sha(JPEG).slice(0, 2));
    const path = join(folder, `${sha(JPEG)}.${THUMB}`);
    expect(lstatSync(path).isFile()).toBe(true);
    expect(statSync(path).mode & 0o777).toBe(0o600);
    expect(statSync(folder).mode & 0o777).toBe(0o700);
    expect(statSync(join(filesDir, w.a, "thumbnails")).mode & 0o777).toBe(0o700);
  });

  it("makes a thumbnail but keeps none while the disk is down to the uploads' reserve (S-079b)", async () => {
    const asset = await makeAs(w, w.a, w.a1, assetDraft("An invented photograph on a full disk"));
    const body = makeJpeg(70, 50);
    const id = await add(asset, body, "full-disk.jpg");
    let writes = 0;
    const full: FileStore = {
      ...store,
      lowOnSpace: () => Promise.resolve(true),
      writeThumbnail: (...args) => {
        writes += 1;
        return store.writeThumbnail(...args);
      },
    };
    const lowService = createService(w.db, { files: full, thumbnails: renderer });
    const context = { organizationId: w.a, actor: actorOf(w.root), siteId: w.a1 };
    const made = await lowService.fileThumbnail(context, asset as never, id, "small");
    expect(made.ok).toBe(true);
    if (made.ok) expect(decodeJpeg(made.value.jpeg).width).toBe(70);
    expect(writes).toBe(0);
    const folder = join(filesDir, w.a, "thumbnails", "small", sha(body).slice(0, 2));
    expect(existsSync(join(folder, `${sha(body)}.${THUMB}`))).toBe(false);
    // With room again, it is made and kept as before.
    const r = await send(fileUrl(asset, id, "thumbnail"), { as: "cataloger" });
    expect(r.status).toBe(200);
    expect(existsSync(join(folder, `${sha(body)}.${THUMB}`))).toBe(true);
  }, 60_000);

  it("makes an adjusted file's thumbnail turned, under the recipe's name (S-437b3)", async () => {
    const asset = await makeAs(w, w.a, w.a1, assetDraft("An invented photograph scanned sideways"));
    const body = makeJpeg(120, 60);
    const id = await add(asset, body, "sideways.jpg");
    const adjusting = createService(w.db, { files: store, thumbnails: renderer });
    const context = { organizationId: w.a, actor: actorOf(w.root), siteId: w.a1 };
    const plain = await send(fileUrl(asset, id, "thumbnail"), { as: "cataloger" });
    expect(plain.status).toBe(200);
    expect(decodeJpeg(plain.body)).toMatchObject({ width: 120, height: 60 });
    const set = await adjusting.setImageAdjustments(context, asset, {
      fileId: id,
      adjust: { turns: 1 },
    });
    expect(set.ok).toBe(true);
    const turned = await send(fileUrl(asset, id, "thumbnail"), { as: "cataloger" });
    expect(turned.status).toBe(200);
    expect(decodeJpeg(turned.body)).toMatchObject({ width: 60, height: 120 });
    const folder = join(filesDir, w.a, "thumbnails", "small", sha(body).slice(0, 2));
    const names = readdirSync(folder).filter((n) => n.startsWith(sha(body)));
    expect(names).toContain(`${sha(body)}.${THUMB}`);
    expect(names.some((n) => /^[0-9a-f]{64}\.k[0-9a-f]{24}\./.test(n))).toBe(true);
    // Reset: the plain thumbnail again, from the cache.
    expect(
      (await adjusting.setImageAdjustments(context, asset, { fileId: id, reset: true })).ok,
    ).toBe(true);
    const back = await send(fileUrl(asset, id, "thumbnail"), { as: "cataloger" });
    expect(decodeJpeg(back.body)).toMatchObject({ width: 120, height: 60 });

    // The screen's preview of a recipe not yet saved (S-437c).
    const preview = (recipe: string, as: "cataloger" | "reader" = "cataloger") =>
      send(
        `/api/records/${asset}/image-adjustments/${id}/preview?recipe=${encodeURIComponent(recipe)}`,
        { as },
      );
    const shown = await preview('{"turns":3,"crop":{"x":0,"y":0,"width":60,"height":60}}');
    expect(shown.status).toBe(200);
    expect(decodeJpeg(shown.body)).toMatchObject({ width: 60, height: 60 });
    expect((await preview('{"turns":5}')).status).toBe(422);
    expect((await preview("not json")).status).toBe(400);
    expect((await preview('{"turns":1}', "reader")).status).toBe(403);
    // Nothing was saved by previewing.
    const still = await send(fileUrl(asset, id, "thumbnail"), { as: "cataloger" });
    expect(decodeJpeg(still.body)).toMatchObject({ width: 120, height: 60 });
  }, 60_000);

  it("makes none of active types or anything else", async () => {
    for (const kind of Object.keys(ACTIVE)) {
      const r = await send(fileUrl(ids.a1 ?? "", fileIds[kind] ?? "", "thumbnail"), {
        as: "reader",
      });
      expect(r.status, kind).toBe(422);
      expect(r.text).toBe('{"error":"no_thumbnail"}');
    }
  });

  it("refuses decompression bombs without a memory blow-up, and remembers them", async () => {
    const asset = await makeAs(w, w.a, w.a1, assetDraft("An invented bomb"));
    const bombs = await pngBombs(512);
    const webp = await webpAttacks();
    const added: [string, string][] = [];
    for (const [name, bytes] of [
      ["huge.png", bombs.huge],
      ["small-header.png", bombs.small],
      ["interlaced.png", bombs.interlaced],
      ["huge.jpg", hugeJpeg()],
      ["huge.gif", hugeGif()],
      ["huge-lossless.webp", webp.hugeLossless],
      ["huge-canvas.webp", webp.hugeCanvas],
      ["small-canvas.webp", webp.smallCanvas],
      ["lying-riff.webp", webp.lyingRiff],
      ["animated.webp", webp.animated],
      ["many-groups.webp", vp8lManyGroups(1024, 1024)],
      // The third review's repros (T-072).
      ["dri-slack.jpg", jpegDriSlack()],
      ["sof-slack.jpg", jpegSofSlack()],
      ["big-tables.webp", vp8lBigTables()],
      ["alpha-tables.webp", await alphBigTables()],
    ] as const) {
      added.push([name, await add(asset, bytes, name)]);
    }
    const before = process.memoryUsage().rss;
    for (const [name, id] of added) {
      const r = await send(fileUrl(asset, id, "thumbnail"), { as: "cataloger" });
      expect(r.status, name).toBe(422);
      expect(r.json.error).toBe("no_thumbnail");
    }
    // Each holds 512 MiB once inflated; nothing near that was ever allocated.
    expect(process.memoryUsage().rss - before).toBeLessThan(256 * 1024 * 1024);
    // Remembered: a ".none" marker, and the second answer is the same.
    const marker = join(
      filesDir,
      w.a,
      "thumbnails",
      "small",
      sha(bombs.interlaced).slice(0, 2),
      `${sha(bombs.interlaced)}.v2.none`,
    );
    expect(existsSync(marker)).toBe(true);
    const again = await send(fileUrl(asset, added[2]?.[1] ?? "", "thumbnail"), { as: "cataloger" });
    expect(again.status).toBe(422);
  }, 120_000);

  it("can't be poisoned across organizations: each organization's cache is its own", async () => {
    // The same bytes in both organizations.
    const shared = makeJpeg(200, 100);
    const theirs = await makeAs(w, w.b, w.b1, assetDraft("An invented shared photograph"));
    const ours = await makeAs(w, w.a, w.a1, assetDraft("An invented shared photograph"));
    const theirId = await add(theirs, shared, "shared.jpg", "stranger");
    const ourId = await add(ours, shared, "shared.jpg");
    const prefix = sha(shared).slice(0, 2);
    // Organization A's cache entry is planted with another picture.
    const planted = makeJpeg(7, 7);
    const aFolder = join(filesDir, w.a, "thumbnails", "small", prefix);
    mkdirSync(aFolder, { recursive: true, mode: 0o700 });
    writeFileSync(join(aFolder, `${sha(shared)}.${THUMB}`), planted, { mode: 0o600 });
    // B gets its own thumbnail, never A's entry.
    const b = await send(fileUrl(theirs, theirId, "thumbnail"), { as: "stranger" });
    expect(b.status).toBe(200);
    expect(decodeJpeg(b.body).width).toBe(160);
    expect(b.body.equals(planted)).toBe(false);
    // A's cache (and only A's) holds what was planted in it.
    const a = await send(fileUrl(ours, ourId, "thumbnail"), { as: "cataloger" });
    expect(a.body.equals(planted)).toBe(true);
    // A link planted in B's cache, to A's entry, is never followed: B's
    // thumbnail is made again and the link replaced by a plain file.
    const bPath = join(filesDir, w.b, "thumbnails", "medium", prefix, `${sha(shared)}.${THUMB}`);
    mkdirSync(join(filesDir, w.b, "thumbnails", "medium", prefix), {
      recursive: true,
      mode: 0o700,
    });
    symlinkSync(join(aFolder, `${sha(shared)}.${THUMB}`), bPath);
    const linked = await send(`${fileUrl(theirs, theirId, "thumbnail")}?size=medium`, {
      as: "stranger",
    });
    expect(linked.status).toBe(200);
    expect(linked.body.equals(planted)).toBe(false);
    expect(lstatSync(bPath).isSymbolicLink()).toBe(false);
    expect(readFileSync(join(aFolder, `${sha(shared)}.${THUMB}`)).equals(planted)).toBe(true);
    // A linked folder is refused too: no cache read through it.
    const cFolder = join(filesDir, w.b, "thumbnails", "small");
    rmSync(cFolder, { recursive: true, force: true });
    symlinkSync(join(filesDir, w.a, "thumbnails", "small"), cFolder);
    const viaLink = await send(fileUrl(theirs, theirId, "thumbnail"), { as: "stranger" });
    expect(viaLink.body.equals(planted)).toBe(false);
    rmSync(cFolder);
  });

  it("are never deleted on their own (not by removal or the sweep), and go to the purge's trash with their copy (S-052)", async () => {
    const asset = await makeAs(w, w.a, w.a1, assetDraft("An invented removable photograph"));
    const body = makeJpeg(90, 60);
    const id = await add(asset, body, "removable.jpg");
    expect((await send(fileUrl(asset, id, "thumbnail"), { as: "cataloger" })).status).toBe(200);
    expect(
      (await send(`${fileUrl(asset, id, "thumbnail")}?size=medium`, { as: "cataloger" })).status,
    ).toBe(200);
    const thumb = (size: string) =>
      join(filesDir, w.a, "thumbnails", size, sha(body).slice(0, 2), `${sha(body)}.${THUMB}`);
    // The copy last used ten days ago by the file system's clock, so the
    // purge may take it (S-052).
    const tenDays = new Date(Date.now() - 10 * 86_400_000);
    utimesSync(store.pathFor(w.a, sha(body)), tenDays, tenDays);
    const removed = await send(`/api/records/${asset}/files/${id}`, {
      as: "cataloger",
      method: "DELETE",
      headers: { "if-match": '"v1"' },
    });
    expect(removed.status).toBe(200);
    // Eight days later (moved back as the owner, the append-only trigger off
    // inside this transaction only and back on ALWAYS).
    await w.db.transaction(async (q) => {
      await q.execute(
        sql`ALTER TABLE public.stored_file_events DISABLE TRIGGER stored_file_events_append_only`,
      );
      await q.execute(sql`
        UPDATE public.stored_file_events SET occurred_at = occurred_at - interval '8 days'
        WHERE file_id = ${id}::uuid`);
      await q.execute(
        sql`ALTER TABLE public.stored_file_events ENABLE ALWAYS TRIGGER stored_file_events_append_only`,
      );
    });
    const sweeper = createService(w.db, { files: store });
    expect(await sweeper.sweepFiles(0)).toMatchObject({ unbound: false, failed: 0 });
    // The sweep took nothing: the copy and both thumbnails are all there.
    expect(existsSync(store.pathFor(w.a, sha(body)))).toBe(true);
    expect(existsSync(thumb("small"))).toBe(true);
    expect(existsSync(thumb("medium"))).toBe(true);
    // The purge's first step moves the copy and both thumbnails to the trash together.
    const purged = await sweeper.purgeFiles({ apply: true });
    expect(purged.ok && purged.value.trashed.files).toBe(1);
    expect(existsSync(store.pathFor(w.a, sha(body)))).toBe(false);
    expect(existsSync(thumb("small")) || existsSync(thumb("medium"))).toBe(false);
    expect(readdirSync(join(filesDir, w.a, "trash", sha(body))).sort()).toEqual([
      "content",
      "marked",
      `thumbnail-medium-${THUMB}`,
      `thumbnail-small-${THUMB}`,
    ]);
  });
});

describe("the logs", () => {
  it("hold no file name and no file content", () => {
    const text = [...serverLog, ...logged.map((r) => JSON.stringify(r))].join("\n");
    expect(serverLog.length).toBeGreaterThan(0);
    for (const secret of [
      "depot photograph",
      "invented-",
      "semicolon",
      "passwd",
      "system.ini",
      "résumé",
      "r%C3%A9sum",
      "lost copy",
      "shared.jpg",
      "alert(1)",
      "invented-content-marker",
    ]) {
      expect(text).not.toContain(secret);
    }
  });
});

describe("review fixes: timeouts, budgets, HEAD, failures and downloads", () => {
  const thumbPath = (body: Buffer, kind: string, size = "small") =>
    join(
      filesDir,
      w.a,
      "thumbnails",
      size,
      sha(body).slice(0, 2),
      // Refusals are `v2` since T-074a; JPEGs and timeouts stay `v1`.
      `${sha(body)}.${kind === "none" ? "v2" : "v1"}.${kind}`,
    );

  it("remembers a timeout for a day, then tries again (B3)", async () => {
    const slow = createThumbnailRenderer({ timeoutMs: 1 });
    const to = await serveAlso({ thumbnails: slow, thumbnailLimits: { perMinute: 1000 } });
    const asset = await makeAs(w, w.a, w.a1, assetDraft("An invented slow photograph"));
    const body = makeJpeg(900, 700);
    const id = await add(asset, body, "slow.jpg");
    const first = await send(fileUrl(asset, id, "thumbnail"), { as: "cataloger", to });
    expect(first.status).toBe(422);
    expect(first.json.error).toBe("no_thumbnail");
    const marker = thumbPath(body, "timeout");
    expect(existsSync(marker)).toBe(true);
    expect(existsSync(thumbPath(body, "none"))).toBe(false);
    // Asked again within the day: answered from the marker, no new attempt.
    const before = statSync(marker).mtimeMs;
    expect((await send(fileUrl(asset, id, "thumbnail"), { as: "cataloger", to })).status).toBe(422);
    expect(statSync(marker).mtimeMs).toBe(before);
    // A day later it is tried again (and here, too slow again).
    const old = new Date(Date.now() - 25 * 3600 * 1000);
    utimesSync(marker, old, old);
    expect((await send(fileUrl(asset, id, "thumbnail"), { as: "cataloger", to })).status).toBe(422);
    expect(statSync(marker).mtimeMs).toBeGreaterThan(old.getTime() + 3600 * 1000);
    // The normal server, with time enough, makes it then.
    const made = await send(fileUrl(asset, id, "thumbnail"), { as: "cataloger" });
    expect(made.status).toBe(422);
    utimesSync(marker, old, old);
    expect((await send(fileUrl(asset, id, "thumbnail"), { as: "cataloger" })).status).toBe(200);
    await slow.close();
  });

  it("answers 503 busy past an organization's thumbnails a minute, and serves the cache still (B3)", async () => {
    // The limit starts again with each minute, so it counts on a clock of its
    // own that only this test moves, never the machine's (S-1061).
    const start = Date.now();
    let own = new Date(start);
    const to = await serveAlso({
      thumbnails: renderer,
      thumbnailLimits: { perMinute: 2 },
      now: () => own,
    });
    const asset = await makeAs(w, w.a, w.a1, assetDraft("An invented busy photograph"));
    const ids3: string[] = [];
    for (let n = 0; n < 3; n++)
      ids3.push(await add(asset, makeJpeg(30 + n, 20), `busy ${String(n)}.jpg`));
    const status = async (n: number) =>
      (await send(fileUrl(asset, ids3[n] ?? "", "thumbnail"), { as: "cataloger", to })).status;
    vi.useFakeTimers({ toFake: ["Date"], now: start });
    try {
      expect(await status(0)).toBe(200);
      // The machine's minute turns while the test runs: the count goes on.
      vi.setSystemTime(start + 60_000);
      expect([await status(1), await status(2)]).toEqual([200, 503]);
      vi.setSystemTime(start + 120_000);
      expect(await status(2)).toBe(503);
      // Cached ones don't count.
      expect(await status(0)).toBe(200);
      // Its own minute turns: the third is made.
      own = new Date(start + 60_000);
      expect(await status(2)).toBe(200);
    } finally {
      vi.useRealTimers();
    }
  });

  it("never remembers a worker failure as no thumbnail (B3)", async () => {
    // A worker that ran out of memory or crashed: "failed", a 500, nothing cached.
    const broken: ThumbnailRenderer = {
      render: () => Promise.resolve({ ok: false, code: "failed" }),
      processesStarted: () => 0,
      close: () => Promise.resolve(),
    };
    const to = await serveAlso({ thumbnails: broken, thumbnailLimits: { perMinute: 1000 } });
    const asset = await makeAs(w, w.a, w.a1, assetDraft("An invented unlucky photograph"));
    const body = makeJpeg(41, 29);
    const id = await add(asset, body, "unlucky.jpg");
    const r = await send(fileUrl(asset, id, "thumbnail"), { as: "cataloger", to });
    expect(r.status).toBe(500);
    expect(existsSync(thumbPath(body, "none"))).toBe(false);
    expect(existsSync(thumbPath(body, "timeout"))).toBe(false);
    // The normal server makes it.
    expect((await send(fileUrl(asset, id, "thumbnail"), { as: "cataloger" })).status).toBe(200);
    await broken.close();
  });

  it("remembers a decode killed at the memory cap as no thumbnail, and never tries it again (T-072)", async () => {
    // A renderer that skips its plan (tests only), so repro C passes the
    // server's cheap check, reaches the decoder process and is killed there.
    const capped = createThumbnailRenderer({ check: "unplanned", timeoutMs: 60_000 });
    const to = await serveAlso({ thumbnails: capped, thumbnailLimits: { perMinute: 1000 } });
    const asset = await makeAs(w, w.a, w.a1, assetDraft("An invented killed photograph"));
    // Repro C's shape at 784² (bytes of its own: the bomb test above cached 780²'s).
    const body = vp8lBigTables(784);
    const id = await add(asset, body, "killed.webp");
    const r = await send(fileUrl(asset, id, "thumbnail"), { as: "cataloger", to });
    expect(r.status).toBe(422);
    expect(r.json.error).toBe("no_thumbnail");
    expect(existsSync(thumbPath(body, "none"))).toBe(true);
    // Killed, tried once more in a fresh process, killed again: then remembered.
    expect(capped.processesStarted()).toBe(2);
    // Asked again: the cache answers, and no decoder process is started.
    expect((await send(fileUrl(asset, id, "thumbnail"), { as: "cataloger", to })).status).toBe(422);
    expect(capped.processesStarted()).toBe(2);
    await capped.close();
  }, 120_000);

  it("remembers an unconfirmed kill only for a while, like a timeout (review 2)", async () => {
    const lost: ThumbnailRenderer = {
      render: () => Promise.resolve({ ok: false, code: "lost" }),
      processesStarted: () => 0,
      close: () => Promise.resolve(),
    };
    const to = await serveAlso({ thumbnails: lost, thumbnailLimits: { perMinute: 1000 } });
    const asset = await makeAs(w, w.a, w.a1, assetDraft("An invented lost photograph"));
    const body = makeJpeg(44, 28);
    const id = await add(asset, body, "lost.jpg");
    expect((await send(fileUrl(asset, id, "thumbnail"), { as: "cataloger", to })).status).toBe(422);
    expect(existsSync(thumbPath(body, "timeout"))).toBe(true);
    expect(existsSync(thumbPath(body, "none"))).toBe(false);
  });

  it("makes thumbnails in process where child processes are refused, with a placeholder past its limits (T-111f)", async () => {
    const here = createInProcessRenderer();
    const to = await serveAlso({ thumbnails: here, thumbnailLimits: { perMinute: 1000 } });
    const asset = await makeAs(w, w.a, w.a1, assetDraft("An invented in-process photograph"));
    // Small enough: made here, no decoder process started.
    const small = makeJpeg(320, 200);
    const okId = await add(asset, small, "here.jpg");
    const made = await send(fileUrl(asset, okId, "thumbnail"), { as: "cataloger", to });
    expect(made.status).toBe(200);
    expect(here.processesStarted()).toBe(0);
    // 18 megapixels: within the decoder process's limits, too large here.
    const big = flatJpeg(6000, 3000);
    const bigId = await add(asset, big, "large.jpg");
    const first = await send(fileUrl(asset, bigId, "thumbnail"), { as: "cataloger", to });
    expect(first.status).toBe(422);
    expect(first.json.error).toBe("thumbnail_not_here");
    // Remembered only for a while (the host may change), and said again from
    // the cache: under its own marker since S-172 (was the timeout's).
    expect(existsSync(thumbPath(big, "nothere"))).toBe(true);
    expect(existsSync(thumbPath(big, "timeout"))).toBe(false);
    expect(existsSync(thumbPath(big, "none"))).toBe(false);
    const again = await send(fileUrl(asset, bigId, "thumbnail"), { as: "cataloger", to });
    expect(again.json.error).toBe("thumbnail_not_here");
    // A WebP: never decoded here.
    const webp = await makeWebp(24, 24);
    const webpId = await add(asset, webp, "here.webp");
    const w1 = await send(fileUrl(asset, webpId, "thumbnail"), { as: "cataloger", to });
    expect(w1.json.error).toBe("thumbnail_not_here");
    // A hostile file is the image's own fault: remembered as none, as before.
    const bombs = await pngBombs(16);
    const bombId = await add(asset, bombs.small, "bomb.png");
    const b1 = await send(fileUrl(asset, bombId, "thumbnail"), { as: "cataloger", to });
    expect(b1.json.error).toBe("no_thumbnail");
    expect(existsSync(thumbPath(bombs.small, "none"))).toBe(true);
    await here.close();
  }, 60_000);

  it("never shows a decoder process's timeout, cached before a move in process, as too large here (S-172)", async () => {
    // A decoder process that timed out: remembered for a while.
    const slow: ThumbnailRenderer = {
      render: () => Promise.resolve({ ok: false, code: "timeout" }),
      processesStarted: () => 1,
      close: () => Promise.resolve(),
    };
    const before = await serveAlso({ thumbnails: slow, thumbnailLimits: { perMinute: 1000 } });
    const asset = await makeAs(w, w.a, w.a1, assetDraft("An invented slow photograph"));
    const body = makeJpeg(52, 36);
    const id = await add(asset, body, "slow.jpg");
    const first = await send(fileUrl(asset, id, "thumbnail"), { as: "cataloger", to: before });
    expect(first.json.error).toBe("no_thumbnail");
    expect(existsSync(thumbPath(body, "timeout"))).toBe(true);
    // Then the host moves images in process: the cached timeout still says
    // only that there is no thumbnail for now, never "too large here".
    const here = createInProcessRenderer();
    const after = await serveAlso({ thumbnails: here, thumbnailLimits: { perMinute: 1000 } });
    const again = await send(fileUrl(asset, id, "thumbnail"), { as: "cataloger", to: after });
    expect(again.status).toBe(422);
    expect(again.json.error).toBe("no_thumbnail");
    await here.close();
  });

  it("frees its slot and closes the copy when the renderer throws (review 2, B1)", async () => {
    let calls = 0;
    const throwing: ThumbnailRenderer = {
      render: () => {
        calls++;
        return Promise.reject(new Error("invented failure"));
      },
      processesStarted: () => 0,
      close: () => Promise.resolve(),
    };
    const to = await serveAlso({
      thumbnails: throwing,
      thumbnailLimits: { perMinute: 1000, atOnce: 1 },
    });
    const asset = await makeAs(w, w.a, w.a1, assetDraft("An invented throwing photograph"));
    const id = await add(asset, makeJpeg(45, 27), "throwing.jpg");
    // Again and again: a 500 each time, never a stuck slot's 503.
    for (let k = 0; k < 3; k++) {
      expect((await send(fileUrl(asset, id, "thumbnail"), { as: "cataloger", to })).status).toBe(
        500,
      );
    }
    expect(calls).toBe(3);
  });

  it("takes the organizations in turn: one waits after three in a row while another was turned away (review 2)", async () => {
    // A slow renderer that makes nothing (so nothing is cached and the same files can be asked for again).
    const slow: ThumbnailRenderer = {
      render: () =>
        new Promise((resolve) =>
          setTimeout(() => {
            resolve({ ok: false, code: "failed" });
          }, 300),
        ),
      processesStarted: () => 0,
      close: () => Promise.resolve(),
    };
    const to = await serveAlso({
      thumbnails: slow,
      thumbnailLimits: { perMinute: 1000, atOnce: 1 },
    });
    const ours = await makeAs(w, w.a, w.a1, assetDraft("An invented turn-taking photograph"));
    const theirs = await makeAs(w, w.b, w.b1, assetDraft("An invented waiting photograph"));
    const a = await add(ours, makeJpeg(46, 26), "ours.jpg");
    const b = await add(theirs, makeJpeg(47, 25), "theirs.jpg", "stranger");
    const askA = () => send(fileUrl(ours, a, "thumbnail"), { as: "cataloger", to });
    const askB = () => send(fileUrl(theirs, b, "thumbnail"), { as: "stranger", to });
    // A's first is being made; B is turned away for want of the one slot.
    const first = askA();
    await new Promise((resolve) => setTimeout(resolve, 50));
    expect((await askB()).status).toBe(503);
    expect((await first).status).toBe(500);
    // A's second and third; then A has had three in a row while B waits.
    expect((await askA()).status).toBe(500);
    expect((await askA()).status).toBe(500);
    expect((await askA()).status).toBe(503);
    // B's turn, then A again.
    expect((await askB()).status).toBe(500);
    expect((await askA()).status).toBe(500);
  });

  it("can still be turned off: 422 for every file, HEAD too, nothing made, cached or decoded", async () => {
    let calls = 0;
    const spy: ThumbnailRenderer = {
      render: () => {
        calls++;
        return Promise.resolve({ ok: false, code: "refused" });
      },
      processesStarted: () => 0,
      close: () => Promise.resolve(),
    };
    const to = await serveAlso({ thumbnails: spy, thumbnailsEnabled: false });
    const asset = await makeAs(w, w.a, w.a1, assetDraft("An invented unthumbnailed photograph"));
    const body = makeJpeg(43, 27);
    const id = await add(asset, body, "off.jpg");
    for (const method of ["GET", "HEAD"]) {
      const r = await send(fileUrl(asset, id, "thumbnail"), { as: "reader", method, to });
      expect(r.status, method).toBe(422);
    }
    // Still only for people who may see the file: a hidden one is the same 404.
    const hidden = await send(fileUrl(ids.a2 ?? "", fileIds.a2 ?? "", "thumbnail"), {
      as: "cataloger",
      to,
    });
    expect(hidden.text).toBe('{"error":"not_found"}');
    expect(calls).toBe(0);
    expect(existsSync(thumbPath(body, "jpg"))).toBe(false);
    expect(existsSync(thumbPath(body, "none"))).toBe(false);
  });

  it("answers HEAD on a thumbnail from the cache only (item 6)", async () => {
    const asset = await makeAs(w, w.a, w.a1, assetDraft("An invented HEAD photograph"));
    const body = makeJpeg(52, 31);
    const id = await add(asset, body, "head.jpg");
    const url = fileUrl(asset, id, "thumbnail");
    expect((await send(url, { as: "cataloger", method: "HEAD" })).status).toBe(405);
    expect(existsSync(thumbPath(body, "jpg"))).toBe(false);
    expect((await send(url, { as: "cataloger" })).status).toBe(200);
    const head = await send(url, { as: "cataloger", method: "HEAD" });
    expect(head.status).toBe(200);
    expect(head.headers["content-type"]).toBe("image/jpeg");
    expect(head.body.length).toBe(0);
  });

  it("makes one thumbnail at a time per organization (review)", async () => {
    const to = await serveAlso({
      thumbnails: renderer,
      thumbnailLimits: { perMinute: 1000, atOnce: 2 },
    });
    const asset = await makeAs(w, w.a, w.a1, assetDraft("An invented pair of photographs"));
    const one = await add(asset, makeJpeg(1500, 1100), "pair one.jpg");
    const two = await add(asset, makeJpeg(1501, 1100), "pair two.jpg");
    const [a, b] = await Promise.all([
      send(fileUrl(asset, one, "thumbnail"), { as: "cataloger", to }),
      send(fileUrl(asset, two, "thumbnail"), { as: "cataloger", to }),
    ]);
    expect([a.status, b.status].sort()).toEqual([200, 503]);
  });

  it("refuses to show or thumbnail a JPEG whose markers would be read two ways (B2a)", async () => {
    const asset = await makeAs(w, w.a, w.a1, assetDraft("An invented smuggled photograph"));
    const id = await add(asset, jpegSmuggles(900, 700).ff00Smuggle, "smuggled.jpg");
    const view = await send(fileUrl(asset, id, "view"), { as: "cataloger" });
    expect(view.status).toBe(422);
    expect(view.json.error).toBe("not_viewable");
    const thumb = await send(fileUrl(asset, id, "thumbnail"), { as: "cataloger" });
    expect(thumb.status).toBe(422);
    expect(thumb.json.error).toBe("no_thumbnail");
  });

  it("refuses to show a GIF whose frames reach past the limits (item 3)", async () => {
    const asset = await makeAs(w, w.a, w.a1, assetDraft("An invented wide animation"));
    const wide = Buffer.from(makeGif(4, 4));
    const at = wide.indexOf(0x2c, 13 + 12);
    wide.writeUInt16LE(60_000, at + 5);
    wide.writeUInt16LE(60_000, at + 7);
    const id = await add(asset, wide, "wide.gif");
    const r = await send(fileUrl(asset, id, "view"), { as: "cataloger" });
    expect(r.status).toBe(422);
    expect(r.json.error).toBe("not_viewable");
  });

  it("stops a running download once its session ends, and only that one (S-060b)", async () => {
    const to = await serveAlso(
      {},
      { perSession: 4, perUser: 8, minBytes: 1, windowMs: 60_000, sessionCheckMs: 100 },
    );
    const asset = await makeAs(w, w.a, w.a1, assetDraft("An invented scan, session ends"));
    const body = Buffer.concat([makeJpeg(8, 8), Buffer.alloc(40 * 1024 * 1024, 9)]);
    const id = await add(asset, body, "ending.jpg");
    const url = fileUrl(asset, id, "content");
    const ending = (await fullSession(w.db, w.cataloger, w.a)).token;
    const staying = (await fullSession(w.db, w.cataloger, w.a)).token;
    const open: { destroy(): void }[] = [];
    /** A download not read yet (a paused reader); `read` then takes it to its end. */
    const start = (as: string) =>
      new Promise<{ status: number; read: () => Promise<number> }>((resolve, reject) => {
        const req = httpRequest(
          {
            host: to.host,
            port: to.port,
            path: url,
            headers: { host: "localhost", cookie: `${OCULUS_COOKIES.session}=${as}` },
            agent: false,
          },
          (res) => {
            res.pause();
            res.on("error", () => undefined);
            const read = () =>
              new Promise<number>((done) => {
                let bytes = 0;
                res.on("data", (chunk: Buffer) => {
                  bytes += chunk.length;
                });
                res.once("close", () => {
                  done(bytes);
                });
                res.resume();
              });
            resolve({ status: res.statusCode ?? 0, read });
          },
        );
        req.on("error", reject);
        open.push(req);
        req.end();
      });
    // A paused client doesn't notice the server cutting it off; the
    // server's log says so (by code only), with its own event, not as a
    // storage fault (S-094b).
    const cutOff = () => serverLog.filter((l) => l.includes("file_stream_session")).length;
    const faults = () => serverLog.filter((l) => l.includes("file_stream_storage")).length;
    const before = cutOff();
    const faultsBefore = faults();
    const cut = await start(ending);
    const kept = await start(staying);
    expect([cut.status, kept.status]).toEqual([200, 200]);
    await new Promise((r) => setTimeout(r, 500));
    expect(cutOff()).toBe(before);
    // The other session re-enters its password (a new token, the same
    // session): that changes nothing for its download.
    expect((await rotateSession(w.db, staying)).ok).toBe(true);
    // Signed out: the running download stops within a few checks.
    await endSession(w.db, ending);
    const deadline = Date.now() + 5_000;
    while (cutOff() < before + 1 && Date.now() < deadline) {
      await new Promise((r) => setTimeout(r, 50));
    }
    expect(cutOff()).toBe(before + 1);
    await new Promise((r) => setTimeout(r, 1_000));
    expect(cutOff()).toBe(before + 1);
    expect(faults()).toBe(faultsBefore);
    // The signed-out one ended short; the other one comes whole.
    expect(await cut.read()).toBeLessThan(body.length);
    expect(await kept.read()).toBe(body.length);
    for (const req of open) req.destroy();
  }, 60_000);

  it("limits streamed files per session and cuts off one too slow (item 5)", async () => {
    const to = await serveAlso({}, { perSession: 2, minBytes: 2 * 1024 * 1024, windowMs: 300 });
    const asset = await makeAs(w, w.a, w.a1, assetDraft("An invented large scan"));
    const body = Buffer.concat([makeJpeg(8, 8), Buffer.alloc(40 * 1024 * 1024, 7)]);
    const id = await add(asset, body, "large.jpg");
    const url = fileUrl(asset, id, "content");
    const token = tokens.cataloger ?? "";
    /** A download whose body is never read (the reader paused): its status once headers come. */
    const stalled: { destroy(): void }[] = [];
    const startStalled = (as = token) =>
      new Promise<number>((resolve, reject) => {
        const req = httpRequest(
          {
            host: to.host,
            port: to.port,
            path: url,
            headers: { host: "localhost", cookie: `${OCULUS_COOKIES.session}=${as}` },
            agent: false,
          },
          (res) => {
            res.pause();
            res.on("error", () => undefined);
            resolve(res.statusCode ?? 0);
          },
        );
        req.on("error", reject);
        stalled.push(req);
        req.end();
      });
    const cutBefore = serverLog.filter((l) => l.includes("file_stream_slow")).length;
    expect(await startStalled()).toBe(200);
    expect(await startStalled()).toBe(200);
    // A third at once is refused.
    const third = await send(url, { as: "cataloger", to });
    expect(third.status).toBe(429);
    expect(third.json.error).toBe("too_many_downloads");
    // The stalled ones are cut off by the server within a few windows (a
    // paused client doesn't notice; the server's log says so, by code only,
    // as a slow reader, not a storage fault: S-351).
    const deadline = Date.now() + 10_000;
    while (
      serverLog.filter((l) => l.includes("file_stream_slow")).length < cutBefore + 2 &&
      Date.now() < deadline
    ) {
      await new Promise((r) => setTimeout(r, 100));
    }
    expect(serverLog.filter((l) => l.includes("file_stream_slow")).length).toBe(cutBefore + 2);
    // Then the session may download again, whole.
    const again = await send(url, { as: "cataloger", to });
    expect(again.status).toBe(200);
    expect(again.body.equals(body)).toBe(true);
    for (const req of stalled) req.destroy();
    // Per person too, across sessions: a server allowing 3 a session and 2
    // a person refuses a second session's second stream.
    const perUser = await serveAlso(
      {},
      { perSession: 3, perUser: 2, minBytes: 1, windowMs: 60_000 },
    );
    const otherSession = (await fullSession(w.db, w.cataloger, w.a)).token;
    const stalled2: { destroy(): void }[] = [];
    const startOn = (as: string) =>
      new Promise<number>((resolve, reject) => {
        const req = httpRequest(
          {
            host: perUser.host,
            port: perUser.port,
            path: url,
            headers: { host: "localhost", cookie: `${OCULUS_COOKIES.session}=${as}` },
            agent: false,
          },
          (res) => {
            res.pause();
            res.on("error", () => undefined);
            resolve(res.statusCode ?? 0);
          },
        );
        req.on("error", reject);
        stalled2.push(req);
        req.end();
      });
    expect(await startOn(token)).toBe(200);
    expect(await startOn(otherSession)).toBe(200);
    const refused = await send(url, { as: "cataloger", to: perUser });
    expect(refused.status).toBe(429);
    for (const req of stalled2) req.destroy();
  }, 30_000);

  // S-081 (from T-058a's review): the caps were checked on arrival but a
  // stream was counted only once the reply opened it, after the service's
  // reads, so requests arriving together all passed the check.
  it("keeps a burst from one session to its cap, and frees the count however a request ends (S-081)", async () => {
    // The burst's first download is held as it opens its file until the other
    // two are answered, however fast the machine (S-1151). One that gets past
    // the cap to the file counts as well, so a broken cap fails, not hangs.
    let settled = 0;
    let opened = 0;
    let letGo: () => void = () => undefined;
    const everyoneSettled = new Promise<void>((resolve) => (letGo = resolve));
    const settle = () => {
      settled += 1;
      if (settled >= 3) letGo();
    };
    const heldStore: FileStore = {
      ...store,
      openContent: async (...args) => {
        opened += 1;
        settle();
        await everyoneSettled;
        return store.openContent(...args);
      },
    };
    const to = await serveAlso({ files: heldStore }, { perSession: 1 });
    const asset = await makeAs(w, w.a, w.a1, assetDraft("An invented scan asked for three times"));
    const body = Buffer.concat([makeJpeg(8, 8), Buffer.alloc(8 * 1024 * 1024, 5)]);
    const id = await add(asset, body, "burst.jpg");
    const url = fileUrl(asset, id, "content");
    const ask = async () => {
      const reply = await send(url, { as: "cataloger", to });
      settle();
      return reply;
    };
    const burst = await Promise.all([ask(), ask(), ask()]);
    expect(burst.map((r) => r.status).sort()).toEqual([200, 429, 429]);
    // The refused two never reached the file.
    expect(opened).toBe(1);
    expect(burst.find((r) => r.status === 200)?.body.equals(body)).toBe(true);
    // Freed after a download sent whole, a refusal (no such file), a HEAD
    // (nothing opened) and an inline view.
    expect((await send(url, { as: "cataloger", to })).status).toBe(200);
    const missing = fileUrl(asset, "00000000-0000-4000-8000-000000000000", "content");
    expect((await send(missing, { as: "cataloger", to })).status).toBe(404);
    expect((await send(url, { as: "cataloger", to })).status).toBe(200);
    expect((await send(url, { as: "cataloger", to, method: "HEAD" })).status).toBe(200);
    expect((await send(fileUrl(asset, id, "view"), { as: "cataloger", to })).status).toBe(200);
    expect((await send(url, { as: "cataloger", to })).status).toBe(200);
  }, 30_000);
});

describe("the text on a file's pages (T-117a, D-384)", () => {
  let asset: string;
  let scan: string;
  const put = (body: unknown, headers: Record<string, string>) => ({
    method: "PUT",
    body: Buffer.from(JSON.stringify(body)),
    headers: { "content-type": "application/json", ...headers },
  });
  const page = (n: number | string) => `${fileUrl(asset, scan, "text")}/${String(n)}`;

  beforeAll(async () => {
    asset = await makeAs(w, w.a, w.a1, assetDraft("An invented typed letter"));
    scan = await add(asset, makeJpeg(30, 40), "letter page.jpg");
  });

  it("saves a person's text for a page, lists it, reads it back with its version, and keeps it plain", async () => {
    expect((await send(page(1), { as: "reader" })).status).toBe(404);
    const made = await send(page(1), {
      as: "cataloger",
      ...put(
        { text: { text: "Dear Sir,\r\n  Café \u0007opens.  \r\n\r\n", languages: ["eng"] } },
        { "if-none-match": "*" },
      ),
    });
    expect(made.status, made.text).toBe(200);
    expect(made.headers.etag).toBe('"v1"');
    expect(made.json.page).toMatchObject({ page: 1, source: "person", public: false, version: 1 });
    const list = await send(fileUrl(asset, scan, "text"), { as: "reader" });
    expect(list.status).toBe(200);
    expect(list.json.pages).toMatchObject([{ page: 1, languages: "eng", length: 23 }]);
    expect(JSON.stringify(list.json)).not.toContain("Dear Sir");
    const read = await send(page(1), { as: "reader" });
    expect(read.headers.etag).toBe('"v1"');
    expect((read.json.page as { text: string }).text).toBe("Dear Sir,\n  Café opens.");
    // A second "new" save of the same page, and a stale version, are conflicts.
    const again = await send(page(1), {
      as: "cataloger",
      ...put({ text: { text: "x", languages: "eng" } }, { "if-none-match": "*" }),
    });
    expect(again.status).toBe(412);
    const fixed = await send(page(1), {
      as: "cataloger",
      ...put(
        { text: { text: "Dear Sir, Café opens.", languages: "eng+spa" } },
        { "if-match": '"v1"' },
      ),
    });
    expect(fixed.status, fixed.text).toBe(200);
    expect(fixed.headers.etag).toBe('"v2"');
    const stale = await send(page(1), {
      as: "cataloger",
      ...put({ text: { text: "y", languages: "eng" } }, { "if-match": '"v1"' }),
    });
    expect(stale.status).toBe(412);
  });

  it("publishes a page's text only for people who may publish records", async () => {
    const byCataloger = await send(page(1), {
      as: "cataloger",
      ...put(
        { text: { text: "Dear Sir", languages: "eng", public: true } },
        { "if-match": '"v2"' },
      ),
    });
    expect(byCataloger.status).toBe(403);
    const byManager = await send(page(1), {
      as: "manager",
      ...put(
        { text: { text: "Dear Sir", languages: "eng", public: true } },
        { "if-match": '"v2"' },
      ),
    });
    expect(byManager.status, byManager.text).toBe(200);
    expect(byManager.json.page).toMatchObject({ public: true, version: 3 });
    // Changing published text changes what the public sees: a cataloger can't.
    const byCatalogerAgain = await send(page(1), {
      as: "cataloger",
      ...put({ text: { text: "Dear Sir,", languages: "eng" } }, { "if-match": '"v3"' }),
    });
    expect(byCatalogerAgain.status).toBe(403);
    // Left out, `public` stays as it was: the manager's correction keeps it published.
    const kept = await send(page(1), {
      as: "manager",
      ...put({ text: { text: "Dear Sir,", languages: "eng" } }, { "if-match": '"v3"' }),
    });
    expect(kept.status, kept.text).toBe(200);
    expect(kept.json.page).toMatchObject({ public: true, version: 4 });
  });

  it("refuses bad text, pages an image doesn't have, files that aren't pages, and unseen ones alike", async () => {
    const bad: [Record<string, unknown>, number][] = [
      [{ text: 7, languages: "eng" }, 422],
      [{ text: "x".repeat(100_001), languages: "eng" }, 422],
      [{ text: "x", languages: "english" }, 422],
      [{ text: "x", languages: ["eng", "eng"] }, 422],
      [{ text: "x", languages: ["eng", "spa", "fra", "deu", "ita"] }, 422],
      [{ text: "x", languages: "eng", public: "yes" }, 422],
      [{ text: "x", languages: "eng", source: "machine" }, 422],
    ];
    for (const [text, status] of bad) {
      const r = await send(page(2), {
        as: "cataloger",
        ...put({ text }, { "if-none-match": "*" }),
      });
      expect(r.status, JSON.stringify(text).slice(0, 80)).toBe(status);
    }
    // A JPEG is one page.
    const second = await send(page(2), {
      as: "cataloger",
      ...put({ text: { text: "x", languages: "eng" } }, { "if-none-match": "*" }),
    });
    expect(second.status).toBe(422);
    expect(JSON.stringify(second.json)).toContain("invalid_page");
    for (const who of ["reader", "scanner"]) {
      const r = await send(page(1), {
        as: who,
        ...put({ text: { text: "x", languages: "eng" } }, { "if-match": '"v4"' }),
      });
      expect(r.status, who).toBe(403);
    }
    const hidden = [
      await send(page(1), { as: "other" }),
      await send(page(1), { as: "stranger" }),
      await send(page(1), { as: "donor" }),
      await send(`${fileUrl(asset, newRecordId(), "text")}/1`, { as: "cataloger" }),
      await send(`${fileUrl(newRecordId(), scan, "text")}/1`, { as: "cataloger" }),
      await send(`${fileUrl(ids.a1 ?? "", scan, "text")}/1`, { as: "cataloger" }),
      await send(page(0), { as: "cataloger" }),
      await send(page("one"), { as: "cataloger" }),
      await send(page(9), { as: "cataloger" }),
    ];
    const [first] = hidden;
    if (first === undefined) throw new Error("no replies");
    for (const r of hidden) expect(shape(r)).toEqual(shape(first));
    expect(first.status).toBe(404);
    const svg = await add(asset, ACTIVE.svg ?? Buffer.alloc(0), "drawing.svg");
    const onSvg = await send(`${fileUrl(asset, svg, "text")}/1`, {
      as: "cataloger",
      ...put({ text: { text: "x", languages: "eng" } }, { "if-none-match": "*" }),
    });
    expect(onSvg.status).toBe(422);
    expect((await send(page(1), { ...put({ text: {} }, { "if-match": '"v4"' }) })).status).toBe(
      401,
    );
  });

  it("keeps a person's text from a machine's reading, and goes with its file", async () => {
    await expect(
      w.db.execute(sql`UPDATE public.file_texts SET source = 'machine', engine = 'invented 1'
        WHERE organization_id = ${w.a}::uuid AND file_id = ${scan}::uuid AND page = 1`),
    ).rejects.toMatchObject({ constraint: "file_texts_person_kept" });
    // Nor by a system writer keeping the person mark.
    await expect(
      w.db.execute(sql`UPDATE public.file_texts SET text = 'machine words', saved_by = 'system:ocr'
        WHERE organization_id = ${w.a}::uuid AND file_id = ${scan}::uuid AND page = 1`),
    ).rejects.toMatchObject({ constraint: "file_texts_person_kept" });
    // A machine's new reading of public machine text is taken off the public side.
    const other = await add(asset, makeJpeg(31, 41), "second page.jpg");
    await w.db.execute(sql`INSERT INTO public.file_texts
        (organization_id, file_id, page, text, source, languages, engine, confidence, public, saved_by)
      VALUES (${w.a}::uuid, ${other}::uuid, 1, 'old words', 'machine', 'eng', 'invented 1', 80,
              true, 'system:ocr')`);
    await w.db.execute(sql`UPDATE public.file_texts SET text = 'new words'
      WHERE organization_id = ${w.a}::uuid AND file_id = ${other}::uuid AND page = 1`);
    const [read] = await w.db.rows<{ public: boolean; version: number }>(
      sql`SELECT public, version FROM public.file_texts WHERE file_id = ${other}::uuid`,
    );
    expect(read).toEqual({ public: false, version: 2 });
    // A long run of spaces is cleaned in linear time, not quadratic.
    const started = Date.now();
    const spaces = await send(`${fileUrl(asset, other, "text")}/1`, {
      as: "cataloger",
      ...put(
        { text: { text: `${" ".repeat(90_000)}x`, languages: "eng" } },
        { "if-match": '"v2"' },
      ),
    });
    expect(spaces.status, spaces.text).toBe(200);
    expect(Date.now() - started).toBeLessThan(2000);
    const huge = await send(`${fileUrl(asset, other, "text")}/1`, {
      as: "cataloger",
      ...put(
        { text: { text: `${" ".repeat(400_000)}x`, languages: "eng" } },
        { "if-match": '"v3"' },
      ),
    });
    expect(huge.status).toBe(422);
    const [row] = await w.db.rows<{ version: number; saved_at: string }>(
      sql`SELECT version FROM public.file_texts WHERE file_id = ${scan}::uuid AND page = 1`,
    );
    expect(row?.version).toBe(4);
    await w.db.execute(
      sql`DELETE FROM public.stored_files WHERE organization_id = ${w.a}::uuid AND id = ${scan}::uuid`,
    );
    const [left] = await w.db.rows<{ n: number }>(
      sql`SELECT count(*)::int AS n FROM public.file_texts WHERE file_id = ${scan}::uuid`,
    );
    expect(left?.n).toBe(0);
  });
});
