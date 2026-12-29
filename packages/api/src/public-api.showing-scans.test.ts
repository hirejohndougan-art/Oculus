// Scans follow an item shown on other sites (S-230, D-486, migration 0492):
// an item published on A1 and shown on A2 (T-122, D-288) shows on A2 with
// its published scans' files and pictures, and each scan's own page, read
// through A2 as A1's are read through A1. The attacks: a scan never shows on
// a site its item isn't shown on (A3); a draft scan, an infected file, a
// scan another site keeps of the item, and a scan of a draft item never ride
// along; stopping the showing, withdrawing the scan and withdrawing the item
// each take the scans off A2 at once. Every record is invented.
import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { csrfTokenFor, newSiteId, type OrganizationId, type SiteId } from "@oculus/core";
import {
  checkPublicReaderConnection,
  countShownOnSite,
  grantPublicReaderRole,
  listBesideOnSite,
  listCollectionPictureCandidates,
  listRandomShownOnSite,
  listScanCandidates,
  listShownOnSite,
  listTopCollectionCandidates,
  openDatabase,
  publicSearchDocument,
  queueScan,
  recordScanResult,
  representedCandidate,
  sql,
  writeOaiStamps,
  writePublicSearchDocuments,
  type Database,
  type Queryable,
} from "@oculus/db";
import { browseFiltered } from "@oculus/db/browse-filters";
import {
  createService,
  createThumbnailRenderer,
  openFileStore,
  type FileStore,
  type ThumbnailRenderer,
} from "@oculus/service";
import type { FastifyInstance } from "fastify";
import { testServerUrl } from "../../db/src/test-database.fixtures.js";
import { makeJpeg } from "../../service/src/images.fixtures.js";
import { makeSite } from "../../service/src/people.fixtures.js";
import { OCULUS_COOKIES } from "./cookies.js";
import { publicApiRoutes, type PublicItemView } from "./public-api.js";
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

const ADMIN = "http://localhost";
const PUBLIC1 = "http://127.0.0.1";
const PUBLIC2 = "http://[::1]";
const PUBLIC3 = "http://127.0.0.1:8003";
const H1 = "127.0.0.1";
const H2 = "[::1]";
const H3 = "127.0.0.1:8003";

let w: World;
let a3: SiteId;
let reader: Database;
let readerRole: string;
let filesDir: string;
let store: FileStore;
let renderer: ThumbnailRenderer;
let staff: FastifyInstance;
let app: FastifyInstance;
let token = "";
const views: PublicItemView[] = [];

async function withRole(q: Queryable, statement: string, role: string): Promise<void> {
  await q.rows(sql`SELECT set_config('oculus_test.role', ${role}, true),
                          set_config('oculus_test.statement', ${statement}, true)`);
  await q.execute(sql`DO $$ BEGIN
    EXECUTE format(current_setting('oculus_test.statement'), current_setting('oculus_test.role'));
  END $$`);
}

const as = () => ({ organizationId: w.a, actor: actorOf(w.root) });

const scanOf = (title: string, represents: string, mediaType = "image/jpeg") => ({
  kind: "digital_asset",
  mediaType,
  title,
  templateKey: "t-asset",
  fields: { rights: { uri: INC } },
  represents,
});

async function upload(record: string, body: Buffer, name: string) {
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

async function markInfected(fileId: string): Promise<void> {
  await w.db.transaction(async (tx) => {
    const [row] = await tx.rows<{ sha256: string }>(sql`
      SELECT sha256 FROM public.stored_files WHERE id = ${fileId}::uuid`);
    const sha = row?.sha256 ?? "";
    await queueScan(tx, w.a, sha);
    await recordScanResult(
      tx,
      w.a,
      sha,
      { state: "infected", signature: "Oculus.Invented.Marker" },
      "system:virus-scan",
      0,
    );
  });
}

const get = (url: string, host: string, accept?: string) =>
  app.inject({
    method: "GET",
    url,
    headers: { host, ...(accept === undefined ? {} : { accept }) },
  });

async function pageView(id: string, host: string): Promise<PublicItemView | undefined> {
  const before = views.length;
  const r = await get(`/records/${id}`, host, "text/html");
  if (r.statusCode !== 200) return undefined;
  expect(views.length).toBe(before + 1);
  return views.at(-1);
}

const fileIds = (view: PublicItemView | undefined) => view?.files.map((f) => f.id) ?? [];
const status = async (url: string, host: string) => (await get(url, host)).statusCode;

const PICTURE = makeJpeg(640, 480);

/**
 * A published item on A1 with two published scans on A1 (a picture with an
 * infected file beside it, and a transcript), a draft scan, and a published
 * scan of it kept on A3.
 */
async function itemWithScans(title: string) {
  const made = await makeObject(w, w.a, w.a1, title);
  await publishAs(w, w.a, made.id);
  const one = await makeAs(w, w.a, w.a1, scanOf(`${title} -1`, made.id));
  const two = await makeAs(w, w.a, w.a1, scanOf(`${title} -2`, made.id, "text/plain"));
  const draft = await makeAs(w, w.a, w.a1, scanOf(`${title} -3`, made.id));
  const elsewhere = await makeAs(w, w.a, a3, scanOf(`${title} -4`, made.id));
  const f = {
    picture: await upload(one, PICTURE, "Private donor name.jpg"),
    flagged: await upload(one, makeJpeg(32, 32), "flagged.jpg"),
    text: await upload(two, Buffer.from("An invented transcript."), "transcript.txt"),
    draft: await upload(draft, makeJpeg(40, 40), "draft.jpg"),
    elsewhere: await upload(elsewhere, makeJpeg(44, 44), "elsewhere.jpg"),
  };
  await publishAs(w, w.a, one);
  await publishAs(w, w.a, two);
  await publishAs(w, w.a, elsewhere);
  await markInfected(f.flagged);
  return { item: made.id, scans: { one, two, draft, elsewhere }, files: f };
}

beforeAll(async () => {
  w = await makeWorld();
  a3 = await makeSite(w.service, w.root, w.a, "Invented third site");
  readerRole = `oculus_s230_reader_${newSiteId().slice(0, 8)}`;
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
  filesDir = mkdtempSync(join(tmpdir(), "oculus-s230-files-"));
  store = await openFileStore({ dir: filesDir, maxFileBytes: 8 * 1024 * 1024 });
  const service = createService(w.db, { files: store });
  expect(await service.bindFileStore()).toEqual({ ok: true });
  staff = await buildServer({
    env: { OCULUS_ORIGINS: ADMIN },
    logger: false,
    routes: staffApiRoutes({ db: w.db, service, files: store }),
  });
  token = (await fullSession(w.db, w.root, w.a)).token;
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
        as(),
        template,
        { entries: [...entries] },
        {
          expectedVersion: 0,
        },
      ),
    );
  }
  renderer = createThumbnailRenderer({ maxQueued: 8 });
  const sites = await checkPublicSites(w.db, reader, [
    { origin: PUBLIC1, siteId: w.a1 },
    { origin: PUBLIC2, siteId: w.a2 },
    { origin: PUBLIC3, siteId: a3 },
  ]);
  app = await buildServer({
    env: { OCULUS_ORIGINS: `${PUBLIC1},${PUBLIC2},${PUBLIC3}` },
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

describe("scans follow an item shown on other sites (S-230)", () => {
  it("the public reader may still call only its read path", async () => {
    expect(await checkPublicReaderConnection(reader)).toEqual([]);
  });

  it("shows the item's published scans on the site it is shown on, read through that site", async () => {
    const t = await itemWithScans("An invented ferry ledger");
    // Not shown yet: nothing of it on A2.
    expect(await pageView(t.item, H2)).toBeUndefined();
    expect(await status(`/records/${t.scans.one}`, H2)).toBe(404);
    expect(await status(`/records/${t.scans.one}/files/${t.files.picture}`, H2)).toBe(404);

    ok(await w.service.showOnSite(as(), t.item, { siteId: w.a2 }));

    const view = await pageView(t.item, H2);
    // The published scans of its home site, in title order: never the draft,
    // the infected file, or the scan A3 keeps of it.
    expect(fileIds(view)).toEqual([t.files.picture, t.files.text]);
    const [picture] = view?.files ?? [];
    expect(picture?.url).toBe(`${PUBLIC2}/records/${t.scans.one}/files/${t.files.picture}`);
    expect(picture?.image?.service).toBe(`/records/${t.scans.one}/files/${t.files.picture}/iiif`);
    expect(JSON.stringify(view)).not.toContain("Private donor name");

    // Each is sent by A2's host; the scan's own page is there too, as at home.
    const sent = await get(`/records/${t.scans.one}/files/${t.files.picture}`, H2);
    expect(sent.statusCode).toBe(200);
    expect(sent.rawPayload.equals(PICTURE)).toBe(true);
    expect(await status(`/records/${t.scans.two}/files/${t.files.text}`, H2)).toBe(200);
    expect(
      await status(`/records/${t.scans.one}/files/${t.files.picture}/iiif/info.json`, H2),
    ).toBe(200);
    expect(await status(`/records/${t.scans.one}`, H2)).toBe(200);
    // What its home holds back stays back.
    expect(await status(`/records/${t.scans.one}/files/${t.files.flagged}`, H2)).toBe(404);
    expect(await status(`/records/${t.scans.draft}`, H2)).toBe(404);
    expect(await status(`/records/${t.scans.draft}/files/${t.files.draft}`, H2)).toBe(404);
    // A scan another site keeps of the item never rides along.
    expect(await status(`/records/${t.scans.elsewhere}`, H2)).toBe(404);
    expect(await status(`/records/${t.scans.elsewhere}/files/${t.files.elsewhere}`, H2)).toBe(404);
    // Nowhere it isn't shown: A3 has only its own scan, not A1's.
    expect(await pageView(t.item, H3)).toBeUndefined();
    expect(await status(`/records/${t.scans.one}`, H3)).toBe(404);
    expect(await status(`/records/${t.scans.one}/files/${t.files.picture}`, H3)).toBe(404);
    expect(await status(`/records/${t.scans.elsewhere}`, H3)).toBe(200);
    // The home site is unchanged.
    expect(fileIds(await pageView(t.item, H1))).toEqual([t.files.picture, t.files.text]);
  });

  it("lists them on the item's page there, never as cards of their own, and each names its item (S-1561)", async () => {
    const t = await itemWithScans("An invented ferry ledger browsed");
    const shown = [t.item, t.scans.one, t.scans.two];
    const lists = async (site: SiteId) => {
      await writeOaiStamps(
        w.db,
        w.a,
        site,
        new Map(shown.map((id, i) => [id, String(i + 1).padStart(64, "0")])),
      );
      await writePublicSearchDocuments(
        w.db,
        w.a,
        site,
        new Map(shown.map((id) => [id, publicSearchDocument({ title: ["An invented ledger"] })])),
      );
      return {
        cards: (
          await listShownOnSite(w.db, w.a, site, { limit: 10, skipScans: true, items: true })
        ).map((r) => r.id),
        counted: await countShownOnSite(w.db, w.a, site, { skipScans: true, items: true }),
        random: await listRandomShownOnSite(w.db, w.a, site, 10),
        filtered: (await browseFiltered(w.db, w.a, site, {}, { limit: 10 })).ids,
        itsItem: await representedCandidate(w.db, w.a, site, t.scans.one),
      };
    };
    const once = {
      cards: [t.item],
      counted: 1,
      random: [t.item],
      filtered: [t.item],
      itsItem: t.item,
    };
    ok(await w.service.showOnSite(as(), t.item, { siteId: w.a2 }));
    expect(await lists(w.a1)).toEqual(once);
    expect(await lists(w.a2)).toEqual(once);
    const page = await get(`/records/${t.scans.one}`, H2, "text/html");
    expect(page.statusCode).toBe(200);
    expect(views.at(-1)?.partOf?.url).toBe(`${PUBLIC2}/records/${t.item}`);
    // A site the item isn't shown on is told nothing of it.
    expect(await representedCandidate(w.db, w.a, a3, t.scans.one)).toBeUndefined();
    ok(await w.service.stopShowingOnSite(as(), t.item, { siteId: w.a2 }));
    expect(await representedCandidate(w.db, w.a, w.a2, t.scans.one)).toBeUndefined();
  });

  it("a collection shown there is among its collections, and what is in it beside each other (S-1565)", async () => {
    const collection = await makeAs(w, w.a, w.a1, {
      kind: "archival_unit",
      level: "collection",
      title: "An invented ferry company",
      templateKey: "t-unit",
      fields: { rights: { uri: INC } },
    });
    const inIt = async (title: string) => {
      const id = await makeAs(w, w.a, w.a1, {
        kind: "archival_unit",
        level: "file",
        title,
        templateKey: "t-unit",
        parentId: collection,
        fields: { rights: { uri: INC } },
      });
      await publishAs(w, w.a, id);
      return id;
    };
    await publishAs(w, w.a, collection);
    const one = await inIt("Invented tickets");
    const two = await inIt("Invented timetables");
    const lists = async (site: SiteId) => ({
      collections: await listTopCollectionCandidates(w.db, w.a, site),
      pictures: await listCollectionPictureCandidates(w.db, w.a, site, collection),
      beside: await listBesideOnSite(w.db, w.a, site, one, 4),
    });
    await writeOaiStamps(
      w.db,
      w.a,
      w.a2,
      new Map([collection, one, two].map((id, i) => [id, String(i + 1).padStart(64, "0")])),
    );
    const none = { collections: [], pictures: [], beside: undefined };
    expect(await lists(w.a2)).toEqual(none);
    for (const id of [collection, one, two]) {
      ok(await w.service.showOnSite(as(), id, { siteId: w.a2 }));
    }
    expect(await lists(w.a2)).toEqual({
      collections: [collection],
      pictures: [one, two],
      beside: { parentId: collection, ids: [two] },
    });
    expect(await lists(a3)).toEqual(none);
    ok(await w.service.stopShowingOnSite(as(), collection, { siteId: w.a2 }));
    expect(await lists(w.a2)).toEqual({ ...none, pictures: [one, two] });
  });

  it("stopping the showing takes the scans off at once", async () => {
    const t = await itemWithScans("An invented ferry ledger stopped");
    ok(await w.service.showOnSite(as(), t.item, { siteId: w.a2 }));
    expect(await status(`/records/${t.scans.one}`, H2)).toBe(200);
    ok(await w.service.stopShowingOnSite(as(), t.item, { siteId: w.a2 }));
    expect(await status(`/records/${t.scans.one}`, H2)).toBe(404);
    expect(await status(`/records/${t.scans.one}/files/${t.files.picture}`, H2)).toBe(404);
    expect(await listScanCandidates(w.db, w.a, w.a2, t.item)).toEqual([]);
  });

  it("withdrawing the scan, or the item, takes the scan off the other site", async () => {
    const t = await itemWithScans("An invented ferry ledger withdrawn");
    ok(await w.service.showOnSite(as(), t.item, { siteId: w.a2 }));
    ok(await w.service.withdraw(as(), t.scans.two as never, { expectedVersion: 2 }));
    expect(await status(`/records/${t.scans.two}`, H2)).toBe(404);
    expect(fileIds(await pageView(t.item, H2))).toEqual([t.files.picture]);
    ok(await w.service.withdraw(as(), t.item as never, { expectedVersion: 2 }));
    expect(await status(`/records/${t.scans.one}`, H2)).toBe(404);
    expect(await status(`/records/${t.scans.one}/files/${t.files.picture}`, H2)).toBe(404);
    // Still on its home site: a scan's own page doesn't depend on its item's state.
    expect(await status(`/records/${t.scans.one}`, H1)).toBe(200);
  });

  it("the database's rule: only a scan with its item's home, only while the item has a row", async () => {
    const t = await itemWithScans("An invented ferry ledger in the database");
    const publicOn = async (id: string, site: SiteId) => {
      const [row] = await w.db.rows<{ yes: boolean }>(sql`
        SELECT public.record_public_on_site(r, ${site}::uuid) AS yes
        FROM public.records r WHERE r.organization_id = ${w.a}::uuid AND r.id = ${id}::uuid`);
      return row?.yes;
    };
    expect(await publicOn(t.scans.one, w.a2)).toBe(false);
    ok(await w.service.showOnSite(as(), t.item, { siteId: w.a2 }));
    expect(await publicOn(t.scans.one, w.a2)).toBe(true);
    expect(await publicOn(t.scans.draft, w.a2)).toBe(false);
    expect(await publicOn(t.scans.elsewhere, w.a2)).toBe(false);
    expect(await publicOn(t.scans.one, a3)).toBe(false);
    // An item of another organization's site is never reached (rows are per organization).
    const other: OrganizationId = w.b;
    const [none] = await w.db.rows<{ n: string }>(sql`
      SELECT count(*)::text AS n FROM public.records r
      WHERE r.organization_id = ${other}::uuid AND public.record_public_on_site(r, ${w.a2}::uuid)`);
    expect(none?.n).toBe("0");
  });
});
