// A record's recordings and files on one of the site's own pages (T-200d3):
// found by the item page's own public rules, an item's scans included, never
// a draft's; played from this host only. Every name is invented.
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from "node:fs";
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
import type { FastifyInstance } from "fastify";
import { testServerUrl } from "../../db/src/test-database.fixtures.js";
import { FAKE_TEST_SECRET_KEY } from "../../db/src/second-factor.fixtures.js";
import { loadAdminFiles } from "./admin-files.js";
import { buildAdminServer } from "./admin-server.js";
import { OCULUS_COOKIES } from "./cookies.js";
import { CSRF_HEADER, FILE_NAME_HEADER } from "./staff-api.js";
import {
  INC,
  actorOf,
  fullSession,
  makeAs,
  makeObject,
  makeWorld,
  ok,
  publishAs,
  type World,
} from "./staff-api.fixtures.js";

const ADMIN = "http://localhost";
const PUBLIC = "http://127.0.0.1";
const BROWSER = "text/html,application/xhtml+xml,application/xml;q=0.9,*/*;q=0.8";

let w: World;
let reader: Database;
let readerRole: string;
let app: FastifyInstance;
let dir: string;
let filesDir: string;

async function withRole(q: Queryable, statement: string, role: string): Promise<void> {
  await q.rows(sql`SELECT set_config('oculus_test.role', ${role}, true),
                          set_config('oculus_test.statement', ${statement}, true)`);
  await q.execute(sql`DO $$ BEGIN
    EXECUTE format(current_setting('oculus_test.statement'), current_setting('oculus_test.role'));
  END $$`);
}

const get = (url: string, accept?: string, host = "127.0.0.1") =>
  app.inject({
    method: "GET",
    url,
    headers: { host, ...(accept === undefined ? {} : { accept }) },
  });

beforeAll(async () => {
  w = await makeWorld();
  readerRole = `oculus_t200_reader_${newSiteId().slice(0, 8)}`;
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
  // The site's name, with characters that must be escaped.
  await w.db.execute(sql`UPDATE public.sites SET name = 'Invented <Harbour> & Society'
    WHERE id = ${w.a1}::uuid`);
  dir = mkdtempSync(join(tmpdir(), "oculus-t200-"));
  writeFileSync(join(dir, "index.html"), "<!doctype html><title>Oculus admin</title>");
  mkdirSync(join(dir, "assets"));
  filesDir = mkdtempSync(join(tmpdir(), "oculus-t200-files-"));
  app = await buildAdminServer({
    db: w.db,
    publicDb: reader,
    env: {
      NODE_ENV: "development",
      OCULUS_ORIGINS: `${ADMIN},${PUBLIC}`,
      OCULUS_ADMIN_ORIGIN: ADMIN,
      OCULUS_SECRET_KEY: FAKE_TEST_SECRET_KEY,
      OCULUS_PUBLIC_SITES: `${PUBLIC}=${w.a1}`,
      OCULUS_FILES_DIR: filesDir,
    },
    adminFiles: loadAdminFiles(dir),
    log: () => undefined,
  });
}, 120_000);

afterAll(async () => {
  await app.close();
  rmSync(dir, { recursive: true, force: true });
  rmSync(filesDir, { recursive: true, force: true });
  await reader.close();
  await w.db.close();
  await w.testDb.drop();
  const server = openDatabase(testServerUrl(), { max: 1 });
  try {
    await server.transaction((q) => withRole(q, "DROP ROLE IF EXISTS %I", readerRole));
  } finally {
    await server.close();
  }
});

const PAGE = "2e3f4c1e-3b5d-4e7f-8a9b-0c1d2e3f4a5c";
const widget = (id: string, widgetType: string, settings: object) => ({
  id,
  elType: "widget",
  widgetType,
  settings,
});
const box = (id: string, elements: object[], settings: object = {}) => ({
  id,
  elType: "container",
  settings,
  elements,
});

const MP3 = Buffer.concat([
  Buffer.from("ID3\x04\x00\x00\x00\x00\x00\x00", "latin1"),
  Buffer.alloc(3000, 7),
]);
const VTT = "WEBVTT\n\n00:00:01.000 --> 00:00:03.000\nWhere were <b>you</b> born?\n";

describe("a record's files on a site's own page, over the server", () => {
  const as = () => ({ organizationId: w.a, actor: actorOf(w.root) });
  const ids = {} as Record<
    "item" | "scan" | "sound" | "track" | "papers" | "note" | "draft",
    string
  >;
  let page = "";
  let policy = "";
  let token = "";

  const asset = (title: string, represents?: string) => ({
    kind: "digital_asset",
    mediaType: "audio/mpeg",
    title,
    templateKey: "t-asset",
    fields: { rights: { uri: INC } },
    ...(represents === undefined ? {} : { represents }),
  });
  const upload = async (record: string, body: Buffer, name: string): Promise<string> => {
    const reply = await app.inject({
      method: "POST",
      url: `/api/records/${record}/files`,
      headers: {
        host: "localhost",
        origin: ADMIN,
        cookie: `${OCULUS_COOKIES.session}=${token}`,
        [CSRF_HEADER]: csrfTokenFor(token) ?? "",
        "content-type": "application/octet-stream",
        "if-match": '"v1"',
        [FILE_NAME_HEADER]: name,
      },
      payload: body,
    });
    expect([200, 201], reply.body).toContain(reply.statusCode);
    return reply.json<{ file: { id: string } }>().file.id;
  };
  const publish = async (id: string) =>
    ok(await w.service.publish(as(), id as never, { expectedVersion: 1, confirm: true }));

  beforeAll(async () => {
    token = (await fullSession(w.db, w.root, w.a)).token;
    for (const key of ["t-asset", "t-object"]) {
      const entries = [{ field: "rights", term: "rights" }];
      ok(await w.service.saveDublinCoreMapping(as(), key, { entries }, { expectedVersion: 0 }));
    }
    ids.item = (await makeObject(w, w.a, w.a1, "An invented <interview>")).id;
    await publishAs(w, w.a, ids.item);
    ids.scan = await makeAs(w, w.a, w.a1, asset("Side one", ids.item));
    ids.sound = await upload(ids.scan, MP3, "side-one.mp3");
    ids.track = newRecordId();
    const saved = await w.db.transaction((tx) =>
      insertFileTrack(tx, {
        organizationId: w.a,
        id: ids.track,
        fileId: ids.sound,
        kind: "captions",
        language: "en",
        label: "English",
        vtt: VTT,
        cueCount: 1,
        savedBy: w.root,
      }),
    );
    expect(saved.ok).toBe(true);
    await publish(ids.scan);
    ids.papers = await makeAs(w, w.a, w.a1, asset("Invented papers"));
    ids.note = await upload(ids.papers, Buffer.from("An invented note."), "secret-name.txt");
    await publish(ids.papers);
    ids.draft = await makeAs(w, w.a, w.a1, asset("An invented draft"));
    await upload(ids.draft, Buffer.concat([MP3, Buffer.from("d")]), "draft.mp3");
    const record = (id: string) => ({ link: { type: "record", recordId: id } });
    ok(
      await w.service.saveSitePagesDraft(
        as(),
        w.a1,
        {
          pages: [
            {
              id: PAGE,
              title: "Listen",
              address: "/listen",
              blocks: [],
              blueprint: {
                v: 1,
                elements: [
                  box("b", [
                    widget("r1", "recording", { record: record(ids.item), heading: "Hear <her>" }),
                    widget("r2", "recording", { record: record(ids.draft) }),
                    widget("r3", "recording", { record: record(ids.papers), heading: "No sound" }),
                    widget("f1", "file-download", { record: record(ids.papers) }),
                    widget("f2", "file-download", { record: record(ids.draft) }),
                  ]),
                ],
              },
            },
          ],
        },
        { expectedVersion: 0 },
      ),
    );
    const publishing = await w.service.publishSiteDesign(as(), w.a1);
    if (!publishing.ok) {
      const confirm = publishing.issues.flatMap((i) =>
        i.code === "needs_confirmation" ? [{ code: i.path[1], key: i.path[2] }] : [],
      );
      ok(await w.service.publishSiteDesign(as(), w.a1, { confirm }));
    }
    const reply = await get("/listen", BROWSER);
    expect(reply.statusCode).toBe(200);
    page = reply.body;
    policy = String(reply.headers["content-security-policy"]);
  }, 60_000);

  it("plays an item's recording from the scan that holds it, with captions and transcript", async () => {
    expect(page).toContain("Hear &lt;her&gt;");
    const base = `/records/${ids.scan}/files/${ids.sound}`;
    expect(page).toContain(`src="${base}/play"`);
    expect(page).toContain(`src="${base}/tracks/${ids.track}"`);
    expect(page).toContain('aria-label="An invented &lt;interview&gt;"');
    expect(page).toContain("Where were you born?");
    expect(policy).toContain("media-src 'self'");
    // Each address the page names answers.
    expect((await get(`${base}/play`)).statusCode).toBe(200);
    expect((await get(`${base}/tracks/${ids.track}`)).body).toBe(VTT);
    expect(page.match(/<audio/g)).toHaveLength(1);
    expect(page).not.toMatch(/ style="|<script(?! [^>]*src=)|autoplay/);
  });

  it("plays it on the item's own page too, not from an address that isn't there", async () => {
    const item = await get(`/records/${ids.item}`, BROWSER);
    expect(item.body).toContain(`src="/records/${ids.scan}/files/${ids.sound}/play"`);
    expect(item.body).toContain("Where were you born?");
  });

  it("lists a record's files to download by kind and size, never by their stored name", async () => {
    const address = `/records/${ids.papers}/files/${ids.note}`;
    expect(page).toMatch(new RegExp(`href="${address}" download`));
    expect(page).toContain("(Text, 17 bytes)");
    expect(page).not.toContain("secret-name");
    expect((await get(address)).statusCode).toBe(200);
  });

  it("shows nothing for a draft, or for a recording that has no sound", () => {
    expect(page).not.toContain(ids.draft);
    expect(page).not.toContain("An invented draft");
    expect(page).not.toContain("No sound");
  });
});
