// A published recording on its public host (T-141e1, D-523): played inline
// with one byte range, only for a type a browser plays; its tracks served
// as WebVTT only once the file was found public on the site; and the item
// page's players, tracks and transcript, with media from this host only.
// Every record, file and caption is invented.
import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { csrfTokenFor, newRecordId, newSiteId } from "@oculus/core";
import {
  grantPublicReaderRole,
  openDatabase,
  sql,
  type Database,
  type Queryable,
} from "@oculus/db";
import { insertFileTrack } from "@oculus/db/on-demand";
import { createService, openFileStore, type FileStore } from "@oculus/service";
import type { FastifyInstance } from "fastify";
import { testServerUrl } from "../../db/src/test-database.fixtures.js";
import { OCULUS_COOKIES } from "./cookies.js";
import { pageSecurityHeaders } from "./pages.js";
import { publicApiRoutes } from "./public-api.js";
import { DEFAULT_LOOK, itemPage, type RecordingShown } from "./public-pages.js";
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
  type World,
} from "./staff-api.fixtures.js";

const ADMIN = "http://localhost";
const PUBLIC = "http://127.0.0.1";
let w: World;
let readerRole: string;
let reader: Database;
let filesDir: string;
let store: FileStore;
let staff: FastifyInstance;
let site: FastifyInstance;
let token: string;
const ids = {} as Record<
  "published" | "mp3" | "text" | "captions" | "draft" | "draftMp3" | "draftTrack",
  string
>;

const MP3 = Buffer.concat([
  Buffer.from("ID3\x04\x00\x00\x00\x00\x00\x00", "latin1"),
  Buffer.alloc(5000, 7),
]);
const VTT = "WEBVTT\n\n00:00:01.000 --> 00:00:03.000\nWhere were you born?\n";

async function withRole(q: Queryable, statement: string, role: string): Promise<void> {
  await q.rows(sql`SELECT set_config('oculus_test.role', ${role}, true),
                          set_config('oculus_test.statement', ${statement}, true)`);
  await q.execute(sql`DO $$ BEGIN
    EXECUTE format(current_setting('oculus_test.statement'), current_setting('oculus_test.role'));
  END $$`);
}

const asset = (title: string) => ({
  kind: "digital_asset",
  mediaType: "audio/mpeg",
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

async function track(fileId: string, kind: string, language: string, label: string) {
  const id = newRecordId();
  const saved = await w.db.transaction((tx) =>
    insertFileTrack(tx, {
      organizationId: w.a,
      id,
      fileId,
      kind,
      language,
      label,
      vtt: VTT,
      cueCount: 1,
      savedBy: w.root,
    }),
  );
  expect(saved.ok).toBe(true);
  return id;
}

const publish = async (record: string) =>
  ok(
    await w.service.publish({ organizationId: w.a, actor: actorOf(w.root) }, record as never, {
      expectedVersion: 1,
      confirm: true,
    }),
  );

const get = (url: string, headers: Record<string, string> = {}) =>
  site.inject({ method: "GET", url, headers: { host: "127.0.0.1", ...headers } });

beforeAll(async () => {
  w = await makeWorld();
  readerRole = `oculus_t141e_reader_${newSiteId().slice(0, 8)}`;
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
  filesDir = mkdtempSync(join(tmpdir(), "oculus-t141e-files-"));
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
  ids.published = await makeAs(w, w.a, w.a1, asset("An invented oral history"));
  ids.mp3 = await upload(ids.published, MP3, "interview.mp3");
  ids.text = await upload(ids.published, Buffer.from("An invented note."), "note.txt");
  ids.captions = await track(ids.mp3, "captions", "en", "English");
  await publish(ids.published);
  ids.draft = await makeAs(w, w.a, w.a1, asset("An invented draft recording"));
  ids.draftMp3 = await upload(ids.draft, Buffer.concat([MP3, Buffer.from("d")]), "draft.mp3");
  ids.draftTrack = await track(ids.draftMp3, "captions", "en", "English");
  const sites = await checkPublicSites(w.db, reader, [{ origin: PUBLIC, siteId: w.a1 }]);
  site = await buildServer({
    env: { OCULUS_ORIGINS: `${ADMIN},${PUBLIC}` },
    logger: false,
    routes: publicApiRoutes({ db: reader, sites, files: { store }, staffDb: w.db }),
  });
}, 120_000);

afterAll(async () => {
  await staff.close();
  await site.close();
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

describe("a published recording on its public host (T-141e1)", () => {
  const play = () => `/records/${ids.published}/files/${ids.mp3}/play`;

  it("plays inline, whole or one byte range at a time", async () => {
    const whole = await get(play());
    expect(whole.statusCode, whole.body).toBe(200);
    expect(whole.headers["content-type"]).toBe("audio/mpeg");
    expect(String(whole.headers["content-disposition"])).toMatch(/^inline/);
    expect(whole.headers["accept-ranges"]).toBe("bytes");
    expect(whole.rawPayload.equals(MP3)).toBe(true);
    const part = await get(play(), { range: "bytes=10-19" });
    expect(part.statusCode).toBe(206);
    expect(part.headers["content-range"]).toBe(`bytes 10-19/${String(MP3.length)}`);
    expect(part.rawPayload.equals(MP3.subarray(10, 20))).toBe(true);
    const past = await get(play(), { range: `bytes=${String(MP3.length + 5)}-` });
    expect(past.statusCode).toBe(416);
    // Several ranges are ignored: the whole file, never a multipart reply.
    const several = await get(play(), { range: "bytes=0-1,5-6" });
    expect(several.statusCode).toBe(200);
  });

  it("keeps the download a download, with no ranges", async () => {
    const r = await get(`/records/${ids.published}/files/${ids.mp3}`, { range: "bytes=0-3" });
    expect(r.statusCode).toBe(200);
    expect(String(r.headers["content-disposition"])).toMatch(/^attachment/);
    expect(r.headers["accept-ranges"]).toBeUndefined();
  });

  it("plays nothing that isn't a recording, unpublished or unknown", async () => {
    for (const path of [
      `/records/${ids.published}/files/${ids.text}/play`,
      `/records/${ids.draft}/files/${ids.draftMp3}/play`,
      `/records/${ids.published}/files/${newRecordId()}/play`,
      `/records/${newRecordId()}/files/${ids.mp3}/play`,
    ]) {
      expect((await get(path)).statusCode, path).toBe(404);
    }
  });

  it("serves a published recording's track as WebVTT, and nothing else", async () => {
    const base = `/records/${ids.published}/files/${ids.mp3}/tracks`;
    const r = await get(`${base}/${ids.captions}`);
    expect(r.statusCode, r.body).toBe(200);
    expect(r.headers["content-type"]).toBe("text/vtt; charset=utf-8");
    expect(r.headers["x-content-type-options"]).toBe("nosniff");
    expect(r.body).toBe(VTT);
    for (const path of [
      `${base}/${newRecordId()}`,
      `${base}/not-an-id`,
      // The draft's track, asked for under the published record and under its own.
      `${base}/${ids.draftTrack}`,
      `/records/${ids.draft}/files/${ids.draftMp3}/tracks/${ids.draftTrack}`,
      `/records/${ids.published}/files/${ids.text}/tracks/${ids.captions}`,
    ]) {
      expect((await get(path)).statusCode, path).toBe(404);
    }
  });
});

describe("the item page's players (T-141e1)", () => {
  const RECORD = "0b0e0c4a-1111-4222-8333-444455556666";
  const FILE = "1b0e0c4a-1111-4222-8333-444455556666";
  const look = { ...DEFAULT_LOOK, siteName: "Invented Society", logo: undefined };
  const recording: RecordingShown = {
    fileId: FILE,
    mediaType: "video/mp4",
    tracks: [
      {
        id: "2b0e0c4a-1111-4222-8333-444455556666",
        kind: "captions",
        language: "en",
        label: "English",
      },
      {
        id: "3b0e0c4a-1111-4222-8333-444455556666",
        kind: "chapters",
        language: "",
        label: "Parts",
      },
    ],
    transcript: ["Where were you born?", "In <Dickinson>."],
  };
  const page = (recordings: readonly RecordingShown[]) =>
    itemPage(
      look,
      {
        id: `http://127.0.0.1/records/${RECORD}`,
        recordId: RECORD,
        dublinCore: { title: ["An invented film"] },
        files: [],
      },
      undefined,
      undefined,
      undefined,
      undefined,
      [],
      recordings,
    );

  it("draws the browser's own player, its tracks and the transcript as text", () => {
    const reply = page([recording]);
    const body = reply.body;
    expect(body).toContain(`src="/records/${RECORD}/files/${FILE}/play"`);
    expect(body).toMatch(/<video\s+controls\s+preload="none"/);
    expect(body).toContain(
      `src="/records/${RECORD}/files/${FILE}/tracks/2b0e0c4a-1111-4222-8333-444455556666"`,
    );
    expect(body).toMatch(/kind="captions"[^>]*srclang="en"[^>]*default/);
    expect(body).toMatch(/kind="chapters"(?![^>]*srclang)/);
    expect(body).toContain("Transcript");
    expect(body).toContain("In &lt;Dickinson&gt;.");
    expect(body).toContain("Listen and watch");
    expect(pageSecurityHeaders(reply)["content-security-policy"]).toContain("media-src 'self'");
  });

  it("draws audio for a sound file, and nothing, with no media allowed, for none", () => {
    expect(page([{ ...recording, mediaType: "audio/mpeg", transcript: [] }]).body).toMatch(
      /<audio controls preload="none"/,
    );
    const none = page([]);
    expect(none.body).not.toContain("item-recordings");
    expect(pageSecurityHeaders(none)["content-security-policy"]).not.toContain("media-src");
  });
});
