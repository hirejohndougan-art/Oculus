// A shared item's scans on the receiving site (S-190, D-314, migration 0322):
// an item accepted into a site from another (D-111) shows there with the
// pictures and files of its home site's published scans, as its home page
// does (S-182), read for its home organization and site by the home site's
// rules, and served by the receiving host. The attacks: a scan never shows,
// and its files are never sent, on a site its item isn't shared into; a
// draft or withdrawn scan, a scan another site keeps of the item, a file the
// home site holds back (infected), a share offered, declined, withdrawn or
// removed, and an item taken out of publication all answer the unknown
// path's 404, and the page lists none of them. Every record is invented.
import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import {
  csrfTokenFor,
  newRecordId,
  newSiteId,
  type OrganizationId,
  type SiteId,
} from "@oculus/core";
import {
  checkPublicReaderConnection,
  grantPublicReaderRole,
  insertTemplateVersion,
  openDatabase,
  queueScan,
  readPublicRecord,
  readSharedScanFiles,
  readPublicHiddenAsset,
  readPublicHiddenAssets,
  MAX_HIDDEN_ASSET_IDS,
  recordScanResult,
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
import {
  storeDirectVersion,
  testServerUrl,
  writeRecordDirectly,
} from "../../db/src/test-database.fixtures.js";
import { makeJpeg } from "../../service/src/images.fixtures.js";
import { OCULUS_COOKIES } from "./cookies.js";
import {
  ReadSlots,
  SlowReads,
  publicApiRoutes,
  slowKey,
  type PublicItemView,
} from "./public-api.js";
import { checkPublicSites } from "./public-sites.js";
import { buildServer } from "./server.js";
import { CSRF_HEADER, FILE_NAME_HEADER, staffApiRoutes } from "./staff-api.js";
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
import { makeSite } from "../../service/src/people.fixtures.js";

const ADMIN = "http://localhost";
/** A1's public host (where items are shared into) and A2's (where none are). */
const PUBLIC = "http://127.0.0.1";
const PUBLIC2 = "http://[::1]";

let w: World;
let reader: Database;
let readerRole: string;
let filesDir: string;
let store: FileStore;
let renderer: ThumbnailRenderer;
let staff: FastifyInstance;
let app: FastifyInstance;
/** The item views the public routes handed the page builder, newest last. */
const views: PublicItemView[] = [];
const tokens: Record<string, string> = {};

async function withRole(q: Queryable, statement: string, role: string): Promise<void> {
  await q.rows(sql`SELECT set_config('oculus_test.role', ${role}, true),
                          set_config('oculus_test.statement', ${statement}, true)`);
  await q.execute(sql`DO $$ BEGIN
    EXECUTE format(current_setting('oculus_test.statement'), current_setting('oculus_test.role'));
  END $$`);
}

const as = (organizationId: OrganizationId, siteId?: SiteId) => ({
  organizationId,
  actor: actorOf(w.root),
  ...(siteId === undefined ? {} : { siteId }),
});

const scanOf = (title: string, represents: string, mediaType = "image/jpeg") => ({
  kind: "digital_asset",
  mediaType,
  title,
  templateKey: "t-asset",
  fields: { rights: { uri: INC } },
  represents,
});

async function upload(org: OrganizationId, record: string, body: Buffer, name: string) {
  const session = tokens[org] ?? "";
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

async function markInfected(org: OrganizationId, fileId: string): Promise<void> {
  await w.db.transaction(async (tx) => {
    const [row] = await tx.rows<{ sha256: string }>(sql`
      SELECT sha256 FROM public.stored_files WHERE id = ${fileId}::uuid`);
    const sha = row?.sha256 ?? "";
    await queueScan(tx, org, sha);
    await recordScanResult(
      tx,
      org,
      sha,
      { state: "infected", signature: "Oculus.Invented.Marker" },
      "system:virus-scan",
      0,
    );
  });
}

const get = (url: string, host = "127.0.0.1", accept?: string) =>
  app.inject({
    method: "GET",
    url,
    headers: { host, ...(accept === undefined ? {} : { accept }) },
  });

/** The item page's view for `id` on `host` (the page builder is a recorder here). */
async function pageView(id: string, host = "127.0.0.1"): Promise<PublicItemView | undefined> {
  const before = views.length;
  const r = await get(`/records/${id}`, host, "text/html");
  if (r.statusCode !== 200) return undefined;
  expect(views.length).toBe(before + 1);
  return views.at(-1);
}

const fileIds = (view: PublicItemView | undefined) => view?.files.map((f) => f.id) ?? [];

const PICTURE = makeJpeg(640, 480);

/**
 * An item on `site` of `org` with two published scans (a picture with an
 * infected file beside it, and a transcript), a draft scan, and, given
 * `otherSite`, a published scan of it kept on that other site.
 */
async function itemWithScans(org: OrganizationId, site: SiteId, title: string, otherSite?: SiteId) {
  const made = await makeObject(w, org, site, title);
  await publishAs(w, org, made.id);
  const one = await makeAs(w, org, site, scanOf(`${title} -1`, made.id));
  const two = await makeAs(w, org, site, scanOf(`${title} -2`, made.id, "text/plain"));
  const draft = await makeAs(w, org, site, scanOf(`${title} -3`, made.id));
  const f = {
    picture: await upload(org, one, PICTURE, "Private donor name.jpg"),
    flagged: await upload(org, one, makeJpeg(32, 32), "flagged.jpg"),
    text: await upload(org, two, Buffer.from("An invented transcript."), "transcript.txt"),
    draft: await upload(org, draft, makeJpeg(40, 40), "draft.jpg"),
    elsewhere: "",
  };
  let elsewhere = "";
  if (otherSite !== undefined) {
    elsewhere = await makeAs(w, org, otherSite, scanOf(`${title} -4`, made.id));
    f.elsewhere = await upload(org, elsewhere, makeJpeg(44, 44), "elsewhere.jpg");
    await publishAs(w, org, elsewhere);
  }
  await publishAs(w, org, one);
  await publishAs(w, org, two);
  await markInfected(org, f.flagged);
  return { item: made.id, scans: { one, two, draft, elsewhere }, files: f };
}

async function share(org: OrganizationId, site: SiteId, item: string, accept = true) {
  const offered = ok(
    await w.service.offerRecord(as(org, site), {
      recordId: item,
      targetOrganizationId: w.a,
      targetSiteId: w.a1,
    }),
  );
  if (accept) ok(await w.service.acceptShare(as(w.a, w.a1), offered.id));
  return offered.id;
}

beforeAll(async () => {
  w = await makeWorld();
  readerRole = `oculus_s190_reader_${newSiteId().slice(0, 8)}`;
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
  filesDir = mkdtempSync(join(tmpdir(), "oculus-s190-files-"));
  store = await openFileStore({ dir: filesDir, maxFileBytes: 8 * 1024 * 1024 });
  const service = createService(w.db, { files: store });
  expect(await service.bindFileStore()).toEqual({ ok: true });
  staff = await buildServer({
    env: { OCULUS_ORIGINS: ADMIN },
    logger: false,
    routes: staffApiRoutes({ db: w.db, service, files: store }),
  });
  tokens[w.a] = (await fullSession(w.db, w.root, w.a)).token;
  tokens[w.b] = (await fullSession(w.db, w.root, w.b)).token;
  for (const org of [w.a, w.b]) {
    for (const [template, entries] of [
      ["t-asset", [{ field: "rights", term: "rights" }]],
      [
        "t-object",
        [
          { field: "rights", term: "rights" },
          { field: "note", term: "description" },
        ],
      ],
    ] as const) {
      ok(
        await w.service.saveDublinCoreMapping(
          { organizationId: org, actor: actorOf(w.root) },
          template,
          { entries: [...entries] },
          { expectedVersion: 0 },
        ),
      );
    }
  }
  renderer = createThumbnailRenderer({ maxQueued: 8 });
  // A1 and A2 have public hosts here; B1 (the library) has none on this server.
  const sites = await checkPublicSites(w.db, reader, [
    { origin: PUBLIC, siteId: w.a1 },
    { origin: PUBLIC2, siteId: w.a2 },
  ]);
  app = await buildServer({
    env: { OCULUS_ORIGINS: `${PUBLIC},${PUBLIC2}` },
    logger: false,
    routes: publicApiRoutes({
      db: reader,
      staffDb: w.db,
      sites,
      files: { store, iiif: renderer },
      pages: {
        item: (_site, view) => {
          views.push(view);
          return Promise.resolve(undefined);
        },
        notFound: () => Promise.resolve(undefined),
      },
    }),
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

describe("a shared item's scans on the receiving site (S-190)", () => {
  it("the public reader may still call only its read path, the scans' lookup included", async () => {
    expect(await checkPublicReaderConnection(reader)).toEqual([]);
  });

  it("shows another organization's item with its published scans' files and pictures, sent by this host", async () => {
    const t = await itemWithScans(w.b, w.b1, "An invented harbour map");
    // Before the share is accepted: nothing anywhere here.
    const shareId = await share(w.b, w.b1, t.item, false);
    expect(await pageView(t.item)).toBeUndefined();
    expect((await get(`/records/${t.scans.one}/files/${t.files.picture}`)).statusCode).toBe(404);
    ok(await w.service.acceptShare(as(w.a, w.a1), shareId));

    const view = await pageView(t.item);
    expect(view?.sharedFrom).toBeDefined();
    // The published scans' served files, in title order; never a draft's, an
    // infected file, or the scan of another site (here the same site's draft).
    expect(fileIds(view)).toEqual([t.files.picture, t.files.text]);
    const [picture, text] = view?.files ?? [];
    expect(picture?.url).toBe(`${PUBLIC}/records/${t.scans.one}/files/${t.files.picture}`);
    expect(picture?.image?.service).toBe(`/records/${t.scans.one}/files/${t.files.picture}/iiif`);
    expect(text?.image).toBeUndefined();
    expect(JSON.stringify(view)).not.toContain("Private donor name");

    // Each is sent here, as its home site would (its image service too).
    const sent = await get(`/records/${t.scans.one}/files/${t.files.picture}`);
    expect(sent.statusCode).toBe(200);
    expect(sent.rawPayload.equals(PICTURE)).toBe(true);
    expect((await get(`/records/${t.scans.two}/files/${t.files.text}`)).statusCode).toBe(200);
    const info = await get(`/records/${t.scans.one}/files/${t.files.picture}/iiif/info.json`);
    expect(info.statusCode, info.body).toBe(200);
    // The home site's holds: an infected file, a draft's, nothing.
    expect((await get(`/records/${t.scans.one}/files/${t.files.flagged}`)).statusCode).toBe(404);
    expect((await get(`/records/${t.scans.draft}/files/${t.files.draft}`)).statusCode).toBe(404);
    // A scan isn't itself shared: its own record page isn't here.
    expect((await get(`/records/${t.scans.one}`)).statusCode).toBe(404);
    // Nor on a site the item isn't shared into (A2), nor its files there.
    expect(await pageView(t.item, "[::1]")).toBeUndefined();
    expect(
      (await get(`/records/${t.scans.one}/files/${t.files.picture}`, "[::1]")).statusCode,
    ).toBe(404);
    expect(
      (await get(`/records/${t.scans.one}/files/${t.files.picture}/iiif/info.json`, "[::1]"))
        .statusCode,
    ).toBe(404);
  });

  it("a scan another site of the home organization keeps of the item never rides along", async () => {
    const t = await itemWithScans(w.a, w.a2, "An invented ledger from A2", w.a1);
    await share(w.a, w.a2, t.item);
    const view = await pageView(t.item);
    expect(view?.sharedFrom).toBeDefined();
    // `elsewhere` is on A1 itself here: it is A1's own record, read as A1's own
    // (its own page), never listed as the shared item's scan.
    expect(fileIds(view)).toEqual([t.files.picture, t.files.text]);
    expect(fileIds(view)).not.toContain(t.files.elsewhere);
    // A2's scans sent on A1 under A1's host, and on A2 as A2's own.
    expect((await get(`/records/${t.scans.one}/files/${t.files.picture}`)).statusCode).toBe(200);
    expect(
      (await get(`/records/${t.scans.one}/files/${t.files.picture}`, "[::1]")).statusCode,
    ).toBe(200);
  });

  it("a scan on another site of the home organization isn't sent here, by its ID", async () => {
    const t = await itemWithScans(w.b, w.b1, "An invented second chart");
    // A second site of the library, with a published scan of the same item.
    const annex = await makeSite(w.service, w.root, w.b, "Invented library annex");
    const far = await makeAs(w, w.b, annex, scanOf("An invented annex copy", t.item));
    const farFile = await upload(w.b, far, makeJpeg(50, 50), "annex.jpg");
    await publishAs(w, w.b, far);
    await share(w.b, w.b1, t.item);
    expect(fileIds(await pageView(t.item))).toEqual([t.files.picture, t.files.text]);
    expect((await get(`/records/${far}/files/${farFile}`)).statusCode).toBe(404);
    expect(await readSharedScanFiles(reader, w.a, w.a1, far as never)).toBeUndefined();
  });

  it("withdrawing the item, or the scan, takes the scans off the receiving site at once", async () => {
    const t = await itemWithScans(w.b, w.b1, "An invented withdrawn chart");
    await share(w.b, w.b1, t.item);
    expect(fileIds(await pageView(t.item))).toEqual([t.files.picture, t.files.text]);
    const unknown = (await get("/no-such-path")).body;

    // The scan withdrawn at home: its files leave the page and the routes.
    const scan = ok(await w.service.readRecord(as(w.b, w.b1), t.scans.two as never));
    ok(await w.service.withdraw(as(w.b), t.scans.two as never, { expectedVersion: scan.version }));
    expect(fileIds(await pageView(t.item))).toEqual([t.files.picture]);
    const gone = await get(`/records/${t.scans.two}/files/${t.files.text}`);
    expect([gone.statusCode, gone.body]).toEqual([404, unknown]);

    // The item withdrawn at home: the page and every scan file, gone.
    const item = ok(await w.service.readRecord(as(w.b, w.b1), t.item as never));
    ok(await w.service.withdraw(as(w.b), t.item as never, { expectedVersion: item.version }));
    expect(await pageView(t.item)).toBeUndefined();
    for (const path of [
      `/records/${t.scans.one}/files/${t.files.picture}`,
      `/records/${t.scans.one}/files/${t.files.picture}/iiif/info.json`,
      `/records/${t.scans.one}/files/${t.files.picture}/iiif/full/max/0/default.jpg`,
    ]) {
      const r = await get(path);
      expect([path, r.statusCode]).toEqual([path, 404]);
    }
  });

  it("ends with the share: withdrawn by the home side or removed by the receiving site", async () => {
    const withdrawn = await itemWithScans(w.b, w.b1, "An invented chart taken back");
    const removed = await itemWithScans(w.b, w.b1, "An invented chart removed");
    const withdrawnShare = await share(w.b, w.b1, withdrawn.item);
    const removedShare = await share(w.b, w.b1, removed.item);
    for (const t of [withdrawn, removed]) {
      expect((await get(`/records/${t.scans.one}/files/${t.files.picture}`)).statusCode).toBe(200);
    }
    ok(await w.service.withdrawShare(as(w.b, w.b1), withdrawnShare));
    ok(await w.service.removeShare(as(w.a, w.a1), removedShare));
    for (const t of [withdrawn, removed]) {
      expect(await pageView(t.item)).toBeUndefined();
      expect((await get(`/records/${t.scans.one}/files/${t.files.picture}`)).statusCode).toBe(404);
    }
  });

  it("a scan, or its item, that its home site's publish check holds back is held back here too", async () => {
    const t = await itemWithScans(w.b, w.b1, "An invented chart held back");
    await share(w.b, w.b1, t.item);
    const path = `/records/${t.scans.one}/files/${t.files.picture}`;
    expect((await get(path)).statusCode).toBe(200);
    // Still published, but its output no longer passes the publish check at
    // home (here: its rights statement gone, as a hold, a deed or a rights
    // change can make it): the home site sends none of its files, so neither
    // does this one, and the item's page here lists none.
    const strip = (record: string) =>
      writeRecordDirectly(
        w.db,
        sql`UPDATE public.records SET fields = '{}'::jsonb, version = version + 1
            WHERE organization_id = ${w.b}::uuid AND id = ${record}::uuid`,
        w.b,
        record,
      );
    await strip(t.scans.one);
    const home = await readPublicRecord(reader, w.b, w.b1, t.scans.one as never, {
      baseUrl: `${PUBLIC}/records/`,
    });
    expect(home.ok).toBe(false);
    expect((await get(path)).statusCode).toBe(404);
    expect((await get(`${path}/iiif/info.json`)).statusCode).toBe(404);
    expect(fileIds(await pageView(t.item))).toEqual([t.files.text]);
    // The item held back at home: its page and its scans' files, gone here.
    await strip(t.item);
    expect(await pageView(t.item)).toBeUndefined();
    expect((await get(`/records/${t.scans.two}/files/${t.files.text}`)).statusCode).toBe(404);
  });

  it("answers nothing from the database read for every refused case", async () => {
    const t = await itemWithScans(w.b, w.b1, "An invented chart read directly");
    // Not shared yet.
    expect(await readSharedScanFiles(reader, w.a, w.a1, t.scans.one as never)).toBeUndefined();
    await share(w.b, w.b1, t.item);
    const found = await readSharedScanFiles(reader, w.a, w.a1, t.scans.one as never);
    expect(found?.home).toEqual({ organizationId: w.b, siteId: w.b1, itemId: t.item });
    // The read itself lists the infected file; the routes leave it out (the scan rules).
    expect(found?.files.map((f) => f.id).sort()).toEqual([t.files.picture, t.files.flagged].sort());
    // Another site of the receiving organization; the item itself; a draft scan;
    // an unknown ID; a malformed one.
    expect(await readSharedScanFiles(reader, w.a, w.a2, t.scans.one as never)).toBeUndefined();
    expect(await readSharedScanFiles(reader, w.a, w.a1, t.item as never)).toBeUndefined();
    expect(await readSharedScanFiles(reader, w.a, w.a1, t.scans.draft as never)).toBeUndefined();
    expect(await readSharedScanFiles(reader, w.a, w.a1, newRecordId())).toBeUndefined();
    expect(await readSharedScanFiles(reader, w.a, w.a1, "x" as never)).toBeUndefined();
    // The home organization asking as if it were the receiver: not its own site's share.
    expect(await readSharedScanFiles(reader, w.b, w.b1, t.scans.one as never)).toBeUndefined();
  });

  it("an ID held by a record of the receiving site itself is never read as a shared scan", async () => {
    const t = await itemWithScans(w.b, w.b1, "An invented chart with a twin");
    await share(w.b, w.b1, t.item);
    expect(await readSharedScanFiles(reader, w.a, w.a1, t.scans.one as never)).toBeDefined();
    // A1 gets a draft with the scan's ID (as a restore or an import could):
    // every stored column of the scan, as A1's, on A1, a draft representing nothing.
    await w.db.transaction(async (q) => {
      await q.rows(sql`SELECT set_config('oculus_test.from', ${w.b}, true),
                              set_config('oculus_test.to', ${w.a}, true),
                              set_config('oculus_test.site', ${w.a1}, true),
                              set_config('oculus_test.id', ${t.scans.one}, true)`);
      await q.execute(sql`DO $$
        DECLARE cols text; vals text;
        BEGIN
          SELECT string_agg(quote_ident(column_name), ', ' ORDER BY ordinal_position),
                 string_agg(CASE column_name
                              WHEN 'organization_id' THEN '$1::uuid'
                              WHEN 'site_id' THEN '$2::uuid'
                              WHEN 'represents_id' THEN 'NULL'
                              WHEN 'workflow_state' THEN quote_literal('draft')
                              WHEN 'version' THEN '1'
                              ELSE quote_ident(column_name) END, ', ' ORDER BY ordinal_position)
            INTO cols, vals
            FROM information_schema.columns
           WHERE table_schema = 'public' AND table_name = 'records' AND is_generated = 'NEVER';
          EXECUTE format('INSERT INTO public.records (%s) SELECT %s FROM public.records
                          WHERE organization_id = $3::uuid AND id = $4::uuid', cols, vals)
            USING current_setting('oculus_test.to'), current_setting('oculus_test.site'),
                  current_setting('oculus_test.from'), current_setting('oculus_test.id');
        END $$`);
      await storeDirectVersion(q, w.a, t.scans.one);
    });
    expect(await readSharedScanFiles(reader, w.a, w.a1, t.scans.one as never)).toBeUndefined();
    expect((await get(`/records/${t.scans.one}/files/${t.files.picture}`)).statusCode).toBe(404);
  });
});

describe("one scan's slow read leaves the others (S-270)", () => {
  /**
   * A server whose public reader runs out of time on `failing`'s output
   * (as a statement past its limit would), and notes each limit it set.
   */
  async function serverFailingOn(failing: Set<string>, slowReads: SlowReads, slots?: ReadSlots) {
    const db: Database = {
      ...reader,
      transaction: (work) =>
        reader.transaction((tx) =>
          work({
            rows: async (query) => {
              if (
                query.text.includes("public_record_snapshot") &&
                query.values.some((v) => typeof v === "string" && failing.has(v))
              ) {
                throw Object.assign(new Error("canceling statement due to statement timeout"), {
                  code: "57014",
                });
              }
              return tx.rows(query);
            },
            execute: (query) => tx.execute(query),
          }),
        ),
    };
    const sites = await checkPublicSites(w.db, reader, [{ origin: PUBLIC, siteId: w.a1 }]);
    const seen: PublicItemView[] = [];
    const server = await buildServer({
      env: { OCULUS_ORIGINS: PUBLIC },
      logger: false,
      routes: publicApiRoutes({
        db,
        staffDb: w.db,
        sites,
        files: { store },
        slowReads,
        ...(slots === undefined ? {} : { slots }),
        pages: {
          item: (_site, view) => {
            seen.push(view);
            return Promise.resolve(undefined);
          },
          notFound: () => Promise.resolve(undefined),
        },
      }),
    });
    const view = async (id: string) => {
      const before = seen.length;
      const r = await server.inject({
        method: "GET",
        url: `/records/${id}`,
        headers: { host: "127.0.0.1", accept: "text/html" },
      });
      expect(r.statusCode).toBe(200);
      expect(seen.length).toBe(before + 1);
      return seen.at(-1);
    };
    return { server, view };
  }

  it("on a shared item's page: the next scan still shows, and the slow one is read with the larger limit next time", async () => {
    const t = await itemWithScans(w.b, w.b1, "An invented harbour chart, one scan slow");
    await share(w.b, w.b1, t.item);
    const slowReads = new SlowReads({ limitMs: 1_000 });
    const { server, view } = await serverFailingOn(new Set([t.scans.one]), slowReads);
    try {
      // The first scan (the picture) ran out of time: the transcript still shows.
      expect(fileIds(await view(t.item))).toEqual([t.files.text]);
      const site = { organizationId: w.a, siteId: w.a1, origin: PUBLIC } as never;
      expect(slowReads.isSlow(slowKey(site, t.scans.one))).toBe(true);
    } finally {
      await server.close();
    }
  });

  it("reads the scans only with a read slot free, and gives it back (S-412)", async () => {
    const t = await itemWithScans(w.a, w.a1, "An invented ledger, slots busy");
    // One slot for the record's read, none left for its scans.
    let calls = 0;
    const busy = new (class extends ReadSlots {
      override take(): boolean {
        calls += 1;
        return calls === 1 && super.take();
      }
    })(4);
    const first = await serverFailingOn(new Set(), new SlowReads({ limitMs: 1_000 }), busy);
    try {
      expect(fileIds(await first.view(t.item))).toEqual([]);
    } finally {
      await first.server.close();
    }
    // With slots free: shown, and every slot given back after the page.
    const slots = new ReadSlots(2);
    const second = await serverFailingOn(new Set(), new SlowReads({ limitMs: 1_000 }), slots);
    try {
      expect(fileIds(await second.view(t.item))).toEqual([t.files.picture, t.files.text]);
      expect([slots.take(), slots.take()]).toEqual([true, true]);
    } finally {
      await second.server.close();
    }
  });

  it("on an item's own page: the next scan still shows", async () => {
    const t = await itemWithScans(w.a, w.a1, "An invented ledger, one scan slow");
    const { server, view } = await serverFailingOn(
      new Set([t.scans.one]),
      new SlowReads({ limitMs: 1_000 }),
    );
    try {
      expect(fileIds(await view(t.item))).toEqual([t.files.text]);
    } finally {
      await server.close();
    }
  });
});

describe("an item's own scans on its own site (S-177's review of S-182)", () => {
  it("lists no file of a published scan whose own public output doesn't read", async () => {
    // A scan template with no stored mapping (as public-api.test.ts's plain object).
    ok(
      await insertTemplateVersion(w.db, {
        key: "t-asset-unmapped",
        organizationId: w.a,
        label: "Unmapped scan",
        appliesTo: ["digital_asset"],
        fields: [
          {
            key: "rights",
            label: "rights",
            kind: "rights",
            required: false,
            repeatable: false,
            visibility: "public",
            inherited: false,
          },
        ],
      }),
    );
    const made = await makeObject(w, w.a, w.a1, "An invented ferry timetable");
    await publishAs(w, w.a, made.id);
    const shown = await makeAs(w, w.a, w.a1, scanOf("An invented ferry timetable -1", made.id));
    // Published on the site, but its template maps no rights: its output
    // fails, so its record and files answer 404 and the item's page must not
    // name its files, sizes or picture either.
    const held = await makeAs(w, w.a, w.a1, {
      ...scanOf("An invented ferry timetable -2", made.id),
      templateKey: "t-asset-unmapped",
    });
    const shownFile = await upload(w.a, shown, PICTURE, "shown.jpg");
    const heldFile = await upload(w.a, held, makeJpeg(48, 48), "Held donor scan.jpg");
    await publishAs(w, w.a, shown);
    await publishAs(w, w.a, held);
    expect((await get(`/records/${held}`)).statusCode).toBe(404);
    expect((await get(`/records/${held}/files/${heldFile}`)).statusCode).toBe(404);
    const view = await pageView(made.id);
    expect(fileIds(view)).toEqual([shownFile]);
    expect(JSON.stringify(view)).not.toContain(held);
  });

  it("draws the placeholder for an item whose only picture is a hidden scan, never for a held one (T-132c)", async () => {
    const root = { organizationId: w.a, actor: actorOf(w.root) };
    const made = await makeObject(w, w.a, w.a1, "An invented lighthouse log");
    await publishAs(w, w.a, made.id);
    const scan = await makeAs(w, w.a, w.a1, scanOf("An invented lighthouse log -1", made.id));
    const file = await upload(w.a, scan, makeJpeg(52, 52), "lighthouse.jpg");
    await publishAs(w, w.a, scan);
    const before = await pageView(made.id);
    expect(fileIds(before)).toEqual([file]);
    expect(before?.inPerson).toBeUndefined();
    ok(await w.service.setAssetHidden(root, scan, { hidden: true }));
    // The item: no file of the scan, and the placeholder; the scan itself too.
    const item = await pageView(made.id);
    expect(fileIds(item)).toEqual([]);
    expect(item?.inPerson).toBe(true);
    const own = await pageView(scan);
    expect([fileIds(own), own?.inPerson]).toEqual([[], true]);
    expect((await get(`/records/${scan}/files/${file}`)).statusCode).toBe(404);
    // Shown again: the picture back, no placeholder.
    ok(await w.service.setAssetHidden(root, scan, { hidden: false }));
    expect((await pageView(made.id))?.inPerson).toBeUndefined();

    // A hidden scan whose own public output doesn't read: never hinted at.
    const other = await makeObject(w, w.a, w.a1, "An invented ferry ledger");
    await publishAs(w, w.a, other.id);
    const held = await makeAs(w, w.a, w.a1, {
      ...scanOf("An invented ferry ledger -1", other.id),
      templateKey: "t-asset-unmapped",
    });
    await upload(w.a, held, makeJpeg(50, 50), "held.jpg");
    await publishAs(w, w.a, held);
    ok(await w.service.setAssetHidden(root, held, { hidden: true }));
    expect((await get(`/records/${held}`)).statusCode).toBe(404);
    const view = await pageView(other.id);
    expect(view?.inPerson).toBeUndefined();
    expect(JSON.stringify(view)).not.toContain(held);

    // A page of cards in one read (S-416, 0445): the same rule as one at a
    // time, for each ID; none for a record no hidden asset stands for.
    ok(await w.service.setAssetHidden(root, scan, { hidden: true }));
    const nothing = newRecordId();
    const asked = [made.id, scan, other.id, nothing, made.id, "not-an-id"];
    const together = await readPublicHiddenAssets(reader, w.a, w.a1, asked);
    expect(Object.fromEntries(together)).toEqual({
      [made.id]: scan,
      [scan]: scan,
      [other.id]: held,
    });
    for (const id of [made.id, scan, other.id, nothing]) {
      expect(await readPublicHiddenAsset(reader, w.a, w.a1, id as never)).toBe(
        together.get(id as never),
      );
    }
    // Another site's cards: nothing of this site's.
    expect((await readPublicHiddenAssets(reader, w.a, w.a2, asked)).size).toBe(0);
    await expect(
      readPublicHiddenAssets(
        reader,
        w.a,
        w.a1,
        Array.from({ length: MAX_HIDDEN_ASSET_IDS + 1 }, () => newRecordId()),
      ),
    ).rejects.toThrow(RangeError);
  });
});
