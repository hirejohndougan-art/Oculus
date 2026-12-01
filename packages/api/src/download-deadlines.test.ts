// S-101a (from S-081's review, D-182): each route that streams a stored
// file hands the reply the longest a file of its size can take at the
// minimum rate (`deadlineMs`) and its count's release (`ended`); and a
// staff download's count is freed when the service throws or the request is
// cut off while its handler still waits. `fileReply` is watched, not
// changed: what each route gives it is recorded and passed on. Every
// person, record and file is invented.
import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterAll, beforeAll, describe, expect, it, vi } from "vitest";
import { csrfTokenFor, newSiteId } from "@oculus/core";
import { grantPublicReaderRole, openDatabase, sql, type Database } from "@oculus/db";
import { createService, openFileStore, type FileStore } from "@oculus/service";
import type { FastifyInstance } from "fastify";
import { testServerUrl } from "../../db/src/test-database.fixtures.js";
import { OCULUS_COOKIES } from "./cookies.js";
import { MIN_DOWNLOAD_BYTES, MIN_DOWNLOAD_WINDOW_MS } from "./download-limits.js";
import type { FileReplyInput } from "./file-replies.js";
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
import { pngOf } from "../../service/src/images.fixtures.js";

const given = vi.hoisted(() => ({ replies: [] as unknown[] }));
vi.mock("./file-replies.js", async (original) => {
  const actual = await original<typeof import("./file-replies.js")>();
  return {
    ...actual,
    fileReply: (input: Parameters<typeof actual.fileReply>[0]) => {
      given.replies.push(input);
      return actual.fileReply(input);
    },
  };
});

const ADMIN = "http://localhost";
const PUBLIC = "http://127.0.0.1";

let w: World;
let reader: Database;
let filesDir: string;
let store: FileStore;
let staff: FastifyInstance;
let site: FastifyInstance;
/** Staff routes with one download a session, a short handler timeout and a service that can fail. */
let fragile: FastifyInstance;
let mode: "real" | "throw" | "hang" = "real";
let token = "";
let record = "";
let file = "";
const body = Buffer.concat([Buffer.from("An invented public letter. "), Buffer.alloc(150_000, 46)]);

const staffHeaders = (): Record<string, string> => ({
  host: "localhost",
  origin: ADMIN,
  cookie: `${OCULUS_COOKIES.session}=${token}`,
});

/** What the last `fileReply` was given. */
function last(): FileReplyInput {
  const input = given.replies.at(-1) as FileReplyInput | undefined;
  if (input === undefined) throw new Error("no file reply was made");
  return input;
}

/** The longest a file of `size` bytes may take at the default minimum rate (D-182). */
const deadlineOf = (size: number): number =>
  (Math.ceil(size / MIN_DOWNLOAD_BYTES) + 3) * MIN_DOWNLOAD_WINDOW_MS;

beforeAll(async () => {
  w = await makeWorld();
  const role = `oculus_s101a_reader_${newSiteId().slice(0, 8)}`;
  const server = openDatabase(testServerUrl(), { max: 1 });
  try {
    await server.transaction(async (q) => {
      await q.rows(sql`SELECT set_config('oculus_test.role', ${role}, true)`);
      await q.execute(sql`DO $$ BEGIN
        EXECUTE format('CREATE ROLE %I LOGIN', current_setting('oculus_test.role'));
      END $$`);
    });
  } finally {
    await server.close();
  }
  await w.db.transaction((q) => grantPublicReaderRole(q, role));
  const url = new URL(w.testDb.url);
  url.username = role;
  reader = openDatabase(url.toString(), { max: 2 });

  filesDir = mkdtempSync(join(tmpdir(), "oculus-s101a-files-"));
  store = await openFileStore({ dir: filesDir, maxFileBytes: 8 * 1024 * 1024 });
  const service = createService(w.db, { files: store });
  expect(await service.bindFileStore()).toEqual({ ok: true });
  staff = await buildServer({
    env: { OCULUS_ORIGINS: ADMIN },
    logger: false,
    routes: staffApiRoutes({ db: w.db, service, files: store }),
  });
  const failing: typeof service = {
    ...service,
    fileContent: (...args) => {
      if (mode === "throw") return Promise.reject(new Error("an invented service failure"));
      if (mode === "hang") return new Promise(() => undefined);
      return service.fileContent(...args);
    },
  };
  fragile = await buildServer({
    env: { OCULUS_ORIGINS: ADMIN },
    logger: false,
    timeouts: { handler: 300 },
    routes: staffApiRoutes({
      db: w.db,
      service: failing,
      files: store,
      downloads: { perSession: 1 },
    }),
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
  record = await makeAs(w, w.a, w.a1, {
    kind: "digital_asset",
    mediaType: "text/plain",
    title: "An invented public letter",
    templateKey: "t-asset",
    fields: { rights: { uri: INC } },
  });
  const made = await staff.inject({
    method: "POST",
    url: `/api/records/${record}/files`,
    headers: {
      ...staffHeaders(),
      [CSRF_HEADER]: csrfTokenFor(token) ?? "",
      "content-type": "application/octet-stream",
      "if-match": '"v1"',
      [FILE_NAME_HEADER]: encodeURIComponent("letter.txt"),
    },
    payload: body,
  });
  expect([200, 201], made.body).toContain(made.statusCode);
  file = made.json<{ file: { id: string } }>().file.id;
  await publishAs(w, w.a, record);
  const sites = await checkPublicSites(w.db, reader, [{ origin: PUBLIC, siteId: w.a1 }]);
  site = await buildServer({
    env: { OCULUS_ORIGINS: PUBLIC },
    logger: false,
    routes: publicApiRoutes({ db: reader, sites, files: { store } }),
  });
}, 120_000);

afterAll(async () => {
  await Promise.all([staff.close(), site.close(), fragile.close()]);
  await reader.close();
  await w.db.close();
  await w.testDb.drop();
  rmSync(filesDir, { recursive: true, force: true });
});

describe("each route that streams a stored file", () => {
  it("gives a staff download its deadline and its count's release", async () => {
    given.replies.length = 0;
    const r = await staff.inject({
      method: "GET",
      url: `/api/records/${record}/files/${file}/content`,
      headers: staffHeaders(),
    });
    expect(r.statusCode, r.body).toBe(200);
    expect(given.replies).toHaveLength(1);
    expect(last().size).toBe(body.byteLength);
    // 150,027 bytes: three windows at 64 KiB, and three more (D-182).
    expect(last().deadlineMs).toBe(deadlineOf(body.byteLength));
    expect(last().deadlineMs).toBe(60_000);
    expect(typeof last().ended).toBe("function");
  });

  it("gives a site's logo its deadline and its count's release", async () => {
    const logo = pngOf(320, 120, new Uint8Array([0]));
    const set = await staff.inject({
      method: "POST",
      url: `/api/sites/${w.a1}/logo?description=${encodeURIComponent("An invented logo")}`,
      headers: {
        ...staffHeaders(),
        [CSRF_HEADER]: csrfTokenFor(token) ?? "",
        "content-type": "application/octet-stream",
      },
      payload: logo,
    });
    expect(set.statusCode, set.body).toBeLessThan(300);
    given.replies.length = 0;
    const r = await staff.inject({
      method: "GET",
      url: `/api/sites/${w.a1}/logo/content`,
      headers: staffHeaders(),
    });
    expect(r.statusCode, r.body).toBe(200);
    expect(given.replies).toHaveLength(1);
    expect(last().deadlineMs).toBe(deadlineOf(last().size));
    expect(typeof last().ended).toBe("function");
  });

  it("gives a public download its deadline and its count's release", async () => {
    given.replies.length = 0;
    const r = await site.inject({
      method: "GET",
      url: `/records/${record}/files/${file}`,
      headers: { host: "127.0.0.1" },
    });
    expect(r.statusCode, r.body).toBe(200);
    expect(r.rawPayload.equals(body)).toBe(true);
    expect(given.replies).toHaveLength(1);
    expect(last().deadlineMs).toBe(60_000);
    expect(typeof last().ended).toBe("function");
  });
});

describe("a staff download's count", () => {
  const read = () =>
    fragile.inject({
      method: "GET",
      url: `/api/records/${record}/files/${file}/content`,
      headers: staffHeaders(),
    });

  it("is freed when the service throws", async () => {
    mode = "throw";
    const failed = await read();
    expect([failed.statusCode, failed.json()]).toEqual([500, { error: "internal_error" }]);
    mode = "real";
    // One download a session: a count left behind would answer 429.
    expect((await read()).statusCode).toBe(200);
  });

  it("is freed when the request is cut off while the service still works", async () => {
    mode = "hang";
    // The handler timeout answers; the handler itself never returns.
    expect((await read()).statusCode).toBe(503);
    mode = "real";
    expect((await read()).statusCode).toBe(200);
    expect((await read()).statusCode).toBe(200);
  });
});
