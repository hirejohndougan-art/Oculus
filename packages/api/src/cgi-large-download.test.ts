// S-438 (D-422): a published master file of 15 MB (the live 502 was a
// 14.7 MB JPEG) downloads whole in one-request mode, through the answer file
// the front sends a piece at a time; with no answer folder it is refused
// plainly (503) instead of growing base64 copies until the host stops the
// process. Every record and byte is invented.
import { createHash, randomBytes } from "node:crypto";
import { chmodSync, mkdirSync, mkdtempSync, readFileSync, rmSync } from "node:fs";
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
import { createService, openFileStore, type FileStore } from "@oculus/service";
import type { FastifyInstance } from "fastify";
import { testServerUrl } from "../../db/src/test-database.fixtures.js";
import { TOO_LARGE_TO_SEND, answerWithServer } from "./cgi.js";
import { OCULUS_COOKIES } from "./cookies.js";
import { publicApiRoutes } from "./public-api.js";
import { checkPublicSites } from "./public-sites.js";
import { buildServer } from "./server.js";
import { CSRF_HEADER, FILE_NAME_HEADER, staffApiRoutes } from "./staff-api.js";
import {
  INC,
  fullSession,
  makeAs,
  makeWorld,
  publishAs,
  type World,
} from "./staff-api.fixtures.js";
import { actorOf, ok } from "./staff-api.fixtures.js";

const ADMIN = "http://localhost";
const PUBLIC = "http://127.0.0.1";
const SIZE = 15 * 1024 * 1024;

let w: World;
let reader: Database;
let readerRole: string;
let filesDir: string;
let bodyDir: string;
let store: FileStore;
let staff: FastifyInstance;
let pub: FastifyInstance;
let record = "";
let fileId = "";
let body: Buffer;

async function withRole(q: Queryable, statement: string, role: string): Promise<void> {
  await q.rows(sql`SELECT set_config('oculus_test.role', ${role}, true),
                          set_config('oculus_test.statement', ${statement}, true)`);
  await q.execute(sql`DO $$ BEGIN
    EXECUTE format(current_setting('oculus_test.statement'), current_setting('oculus_test.role'));
  END $$`);
}

beforeAll(async () => {
  w = await makeWorld();
  readerRole = `oculus_s438_reader_${newSiteId().slice(0, 8)}`;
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
  filesDir = mkdtempSync(join(tmpdir(), "oculus-s438-files-"));
  const root = mkdtempSync(join(tmpdir(), "oculus-s438-bodies-"));
  bodyDir = join(root, ".oculus-bodies");
  mkdirSync(bodyDir, { mode: 0o700 });
  chmodSync(bodyDir, 0o700);
  store = await openFileStore({ dir: filesDir, maxFileBytes: 32 * 1024 * 1024 });
  const service = createService(w.db, { files: store });
  expect(await service.bindFileStore()).toEqual({ ok: true });
  staff = await buildServer({
    env: { OCULUS_ORIGINS: ADMIN },
    logger: false,
    routes: staffApiRoutes({ db: w.db, service, files: store }),
  });
  const token = (await fullSession(w.db, w.root, w.a)).token;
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
    mediaType: "application/octet-stream",
    title: "An invented large master file",
    templateKey: "t-asset",
    fields: { rights: { uri: INC } },
  });
  body = randomBytes(SIZE);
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
      [FILE_NAME_HEADER]: encodeURIComponent("master.bin"),
    },
    payload: body,
  });
  expect([200, 201], r.body).toContain(r.statusCode);
  fileId = r.json<{ file: { id: string } }>().file.id;
  await publishAs(w, w.a, record);
  const sites = await checkPublicSites(w.db, reader, [{ origin: PUBLIC, siteId: w.a1 }]);
  pub = await buildServer({
    env: { OCULUS_ORIGINS: `${ADMIN},${PUBLIC}` },
    logger: false,
    routes: publicApiRoutes({ db: reader, sites, files: { store } }),
  });
}, 120_000);

afterAll(async () => {
  await staff.close();
  await pub.close();
  await reader.close();
  await w.db.close();
  await w.testDb.drop();
  rmSync(filesDir, { recursive: true, force: true });
  rmSync(bodyDir, { recursive: true, force: true });
  const server = openDatabase(testServerUrl(), { max: 1 });
  try {
    await server.transaction((q) => withRole(q, "DROP ROLE IF EXISTS %I", readerRole));
  } finally {
    await server.close();
  }
});

describe("a large published file in one-request mode (S-438)", () => {
  it("comes back whole in an answer file, with its length and as a download", async () => {
    const answer = await answerWithServer(
      pub,
      undefined,
      { kind: "other" },
      "GET",
      { method: "GET", url: `/records/${record}/files/${fileId}`, headers: { host: "127.0.0.1" } },
      undefined,
      bodyDir,
    );
    expect(answer.status).toBe(200);
    expect(answer.body).toBe("");
    expect(answer.bodyFile).toMatch(/\/body-[0-9a-f]{32}\.tmp$/);
    expect(answer.headers["content-disposition"]).toMatch(/^attachment/);
    const sent = readFileSync(answer.bodyFile ?? "");
    expect(sent.byteLength).toBe(SIZE);
    const hash = (b: Buffer) => createHash("sha256").update(b).digest("hex");
    expect(hash(sent)).toBe(hash(body));
  }, 60_000);

  it("is refused plainly, not held in memory, when there is no answer folder", async () => {
    const answer = await answerWithServer(pub, undefined, { kind: "other" }, "GET", {
      method: "GET",
      url: `/records/${record}/files/${fileId}`,
      headers: { host: "127.0.0.1" },
    });
    expect(answer.status).toBe(503);
    expect(answer.bodyFile).toBeUndefined();
    expect(Buffer.from(answer.body, "base64").toString("utf8")).toBe(TOO_LARGE_TO_SEND);
    // The download's slot was given back: the next one is served.
    const again = await answerWithServer(
      pub,
      undefined,
      { kind: "other" },
      "GET",
      { method: "GET", url: `/records/${record}/files/${fileId}`, headers: { host: "127.0.0.1" } },
      undefined,
      bodyDir,
    );
    expect(again.status).toBe(200);
  }, 60_000);
});
