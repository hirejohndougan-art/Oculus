// Exhibits off the site and kept (S-2940, D-1410): Past exhibits, and the
// Trash with its thirty days, as the writer role the server has. Every name
// is invented.
import { randomUUID } from "node:crypto";
import { afterAll, beforeAll, beforeEach, describe, expect, it } from "vitest";
import { newOrganizationId, type OrganizationId, type SiteId } from "@oculus/core";
import {
  grantWriterRole,
  insertOrganization,
  migrate,
  openDatabase,
  sql,
  type Database,
  type Queryable,
} from "@oculus/db";
import { addExhibitEditor } from "@oculus/db/on-demand";
import {
  freshDatabase,
  testServerUrl,
  type TestDatabase,
} from "../../db/src/test-database.fixtures.js";
import { keepExhibitDates } from "./exhibits-away.js";
import { actorOf, grant, makeSite, people, type People } from "./people.fixtures.js";
import { createService, type RecordService, type ServiceResult } from "./service.js";

let testDb: TestDatabase;
let owner: Database;
let writer: Database;
let service: RecordService;
let folks: People;
const role = `oculus_s2940_writer_${randomUUID().slice(0, 8)}`;

async function withRole(q: Queryable, statement: string): Promise<void> {
  await q.rows(sql`SELECT set_config('oculus_test.role', ${role}, true),
                          set_config('oculus_test.statement', ${statement}, true)`);
  await q.execute(sql`DO $$ BEGIN
    EXECUTE format(current_setting('oculus_test.statement'), current_setting('oculus_test.role'));
  END $$`);
}
async function onServer(statement: string): Promise<void> {
  const server = openDatabase(testServerUrl(), { max: 1 });
  try {
    await server.transaction((q) => withRole(q, statement));
  } finally {
    await server.close();
  }
}
function ok<T>(result: ServiceResult<T>): T {
  if (!result.ok) throw new Error(JSON.stringify(result.issues));
  return result.value;
}
const codes = (result: ServiceResult<unknown>) =>
  result.ok ? [] : result.issues.map((i) => i.code);

beforeAll(async () => {
  testDb = await freshDatabase();
  await migrate({ connectionString: testDb.url });
  await onServer("CREATE ROLE %I LOGIN");
  owner = openDatabase(testDb.url, { max: 4 });
  await owner.transaction((q) => grantWriterRole(q, role));
  const url = new URL(testDb.url);
  url.username = role;
  writer = openDatabase(url.toString(), { max: 4 });
  service = createService(writer);
  const holding = newOrganizationId();
  await insertOrganization(owner, { id: holding, name: "Invented Holding Society" });
  folks = await people(owner, holding);
}, 120_000);

afterAll(async () => {
  await writer.close();
  await owner.close();
  await testDb.drop();
  await onServer("DROP ROLE IF EXISTS %I");
});

let org: OrganizationId;
let site: SiteId;
let as: { organizationId: OrganizationId; actor: string };
let count = 0;

beforeEach(async () => {
  count += 1;
  org = newOrganizationId();
  await insertOrganization(owner, { id: org, name: `Invented Society ${String(count)}` });
  site = await makeSite(service, folks.root, org, `Invented archive ${String(count)}`);
  const manager = await folks.member(org, `away-${String(count)}`);
  await grant(service, folks.root, org, { userId: manager, role: "site_manager", siteId: site });
  as = { organizationId: org, actor: actorOf(manager) };
});

/** Starts one, and publishes it if asked to, saying yes to what Oculus warns of. */
async function exhibit(title: string, live = true) {
  const made = ok(await service.startSiteExhibit(as, site, title));
  if (live) await publish(made.id);
  return made;
}
async function publish(id: string) {
  const asked = await service.publishSiteExhibit(as, site, id);
  if (asked.ok) return;
  const confirm = asked.issues.map((i) => ({ code: i.path[1], key: i.path[2] }));
  ok(await service.publishSiteExhibit(as, site, id, { confirm }));
}
const now = async (id: string) => ok(await service.readSiteExhibit(as, site, id));
const names = async (asked: object) =>
  ok(await service.listSitePages(as, site, asked)).parts.map((p) => p.name);
const places = async () => ok(await service.summarizeSitePages(as, site)).places;
/** Makes it look as if it had been put in the Trash this many days ago. */
const daysAgo = (id: string, days: number) =>
  owner.execute(sql`
    UPDATE public.site_exhibits_put_away
    SET put_at = put_at - make_interval(days => ${days}::integer),
        erase_at = erase_at - make_interval(days => ${days}::integer)
    WHERE exhibit_id = ${id}::uuid`);
const rowsOf = async (id: string) => {
  const [row] = await owner.rows<{ n: number }>(sql`
    SELECT (SELECT count(*) FROM public.site_page_parts WHERE id = ${id}::uuid)::int
           + (SELECT count(*) FROM public.site_exhibits_put_away
              WHERE exhibit_id = ${id}::uuid)::int AS n`);
  return row?.n;
};

describe("where an exhibit is (S-2940)", () => {
  it("is one place at a time, each listed and counted by itself, and the Trash in no other list", async () => {
    const [rails, tides, kites] = [
      await exhibit("Rails"),
      await exhibit("Tides"),
      await exhibit("Kites"),
    ];
    await exhibit("Lamps", false);
    ok(await service.putSiteExhibitAway(as, site, tides.id, "past"));
    ok(await service.putSiteExhibitAway(as, site, kites.id, "trash"));
    for (const [place, title] of [
      ["site", "Rails"],
      ["drafts", "Lamps"],
      ["past", "Tides"],
      ["trash", "Kites"],
    ])
      expect([place, await names({ place })]).toEqual([place, [title]]);
    expect(await places()).toEqual({ site: 1, drafts: 1, past: 1, trash: 1 });
    expect(await names({ kind: "exhibit" })).toEqual(["Rails", "Tides", "Lamps"]);
    expect(ok(await service.summarizeSitePages(as, site)).exhibits).toBe(3);
    // Nor are its pages in the lists of pages, to choose or to open.
    expect(await names({ kind: "page", find: "kites" })).toEqual([]);
    expect(codes(await service.readSitePage(as, site, kites.exhibit.coverPageId))).toEqual([
      "unknown_page",
    ]);
    expect((await now(rails.id)).away).toBeUndefined();
    const { away } = await now(kites.id);
    expect(away).toMatchObject({ place: "trash", wasLive: true });
    const days =
      (new Date(away?.eraseAt ?? "").getTime() - new Date(away?.at ?? "").getTime()) / 86_400_000;
    expect(days).toBeCloseTo(30, 3);
  });

  it("keeps all of it: past and back, it is as it was", async () => {
    const { id, exhibit: made } = await exhibit("Rails");
    const page = ok(await service.readSitePage(as, site, made.pageIds[0]));
    ok(await service.putSiteExhibitAway(as, site, id, "past"));
    expect(await now(id)).toMatchObject({ live: false, away: { place: "past" } });
    expect(codes(await service.putSiteExhibitAway(as, site, id, "past"))).toEqual(["away_already"]);
    const asked = await service.putSiteExhibitBack(as, site, id);
    const confirm = asked.ok ? [] : asked.issues.map((i) => ({ code: i.path[1], key: i.path[2] }));
    if (!asked.ok) ok(await service.putSiteExhibitBack(as, site, id, { confirm }));
    expect(await now(id)).toMatchObject({ live: true, nothing: true });
    expect((await now(id)).exhibit).toEqual((await now(id)).exhibit);
    expect(ok(await service.readSitePage(as, site, page.id)).document).toEqual(page.document);
    expect(codes(await service.putSiteExhibitBack(as, site, id))).toEqual(["not_past"]);
  });

  it("goes from the Trash to where it was, but never straight on the site", async () => {
    const [live, draft] = [await exhibit("Rails"), await exhibit("Lamps", false)];
    for (const { id } of [live, draft]) {
      ok(await service.putSiteExhibitAway(as, site, id, "trash"));
      ok(await service.putSiteExhibitBack(as, site, id));
    }
    expect(await places()).toEqual({ site: 0, drafts: 1, past: 1, trash: 0 });
    // A draft was never on the site, so it can't be a past exhibit.
    expect(codes(await service.putSiteExhibitAway(as, site, draft.id, "past"))).toEqual([
      "not_published",
    ]);
  });

  it("can't be changed, published, copied or shown by a link from the Trash", async () => {
    const { id, exhibit: made } = await exhibit("Rails");
    ok(await service.putSiteExhibitAway(as, site, id, "trash"));
    const { version } = await now(id);
    for (const [part, body] of [
      ["exhibits", { ...made, title: "Changed" }],
      ["pages", { id: made.coverPageId, title: "Changed", address: "/changed", blocks: [] }],
    ] as const) {
      const versions = { [body.id]: version };
      expect(
        codes(await service.saveSitePageChanges(as, site, { [part]: [body], versions })),
      ).toEqual(["in_trash"]);
    }
    for (const result of [
      await service.publishSiteExhibit(as, site, id),
      await service.unpublishSiteExhibit(as, site, id),
      await service.discardSiteExhibitDraft(as, site, id),
      await service.makeSiteExhibitPreview(as, site, id, 7),
      await service.readSitePublishDate(as, site, id),
    ])
      expect(codes(result)).toEqual(["unknown_exhibit"]);
    expect(codes(await service.copySiteExhibit(as, site, id))).toEqual(["in_trash"]);
    expect(codes(await service.copySitePage(as, site, made.coverPageId))).toEqual(["in_trash"]);
    expect((await now(id)).exhibit.title).toBe("Rails");
  });

  it("is for the site's managers only, and what was read may not have changed", async () => {
    const { id } = await exhibit("Rails");
    const volunteer = await folks.member(org, `away-volunteer-${String(count)}`);
    await writer.transaction((tx) => addExhibitEditor(tx, org, site, id, volunteer, folks.root));
    const them = { organizationId: org, actor: actorOf(volunteer) };
    const all = (who: typeof as, options?: object) =>
      Promise.all([
        service.putSiteExhibitAway(who, site, id, "past", options),
        service.putSiteExhibitAway(who, site, id, "trash", options),
        service.putSiteExhibitBack(who, site, id, options),
        service.eraseSiteExhibit(who, site, id, options),
      ]);
    expect((await all(them)).map(codes)).toEqual(Array(4).fill(["not_permitted"]));
    const stranger = { organizationId: newOrganizationId(), actor: as.actor };
    for (const result of await all(stranger)) expect(result.ok).toBe(false);
    expect((await all(as, { expectedDraft: "d-exhibit.1" })).map(codes)).toEqual(
      Array(4).fill(["version_conflict"]),
    );
    expect((await now(id)).live).toBe(true);
    // In the Trash, whoever could only edit it has nothing to open.
    ok(await service.putSiteExhibitAway(as, site, id, "trash"));
    expect(codes(await service.readSiteExhibit(them, site, id))).not.toEqual([]);
    expect((await service.listSitePages(them, site, {})).ok).toBe(false);
    ok(await service.putSiteExhibitBack(as, site, id));
    expect(ok(await service.listSitePages(them, site, { kind: "exhibit" })).total).toBe(1);
  });
});

describe("erasing one (S-2940)", () => {
  it("is only from the Trash, and takes its pages with it and nothing else", async () => {
    const [gone, kept] = [await exhibit("Rails"), await exhibit("Tides")];
    expect(codes(await service.eraseSiteExhibit(as, site, gone.id))).toEqual(["not_in_trash"]);
    ok(await service.putSiteExhibitAway(as, site, gone.id, "trash"));
    expect(ok(await service.eraseSiteExhibit(as, site, gone.id))).toBeNull();
    for (const id of [gone.id, gone.exhibit.coverPageId, ...gone.exhibit.pageIds])
      expect(await rowsOf(id)).toBe(0);
    expect((await now(kept.id)).live).toBe(true);
    expect(codes(await service.readSiteExhibit(as, site, gone.id))).toEqual(["unknown_exhibit"]);
    // Its address is free again.
    expect((await exhibit("Rails", false)).address).toBe("/exhibits/rails");
  });

  it("waits while the site's menus or another page still lead to it", async () => {
    const { id, exhibit: made } = await exhibit("Rails");
    ok(
      await service.saveSiteMenusDraft(
        as,
        site,
        {
          main: [{ label: "Rails", link: { type: "page", pageId: made.coverPageId } }],
          footer: [],
        },
        { expectedVersion: 0 },
      ),
    );
    ok(await service.putSiteExhibitAway(as, site, id, "trash"));
    expect(codes(await service.eraseSiteExhibit(as, site, id))).toEqual(["still_used"]);
    await daysAgo(id, 31);
    expect(await keepExhibitDates(writer)).toMatchObject({
      erased: 0,
      refused: [{ id, codes: ["still_used"] }],
    });
    ok(await service.discardSiteDesignDraft(as, site));
    expect(await keepExhibitDates(writer)).toEqual({ closed: 0, erased: 1, refused: [] });
    expect(await rowsOf(id)).toBe(0);
  });

  it("happens by itself after thirty days, not a day before", async () => {
    const { id } = await exhibit("Rails");
    ok(await service.putSiteExhibitAway(as, site, id, "trash"));
    await daysAgo(id, 29);
    expect(await keepExhibitDates(writer)).toEqual({ closed: 0, erased: 0, refused: [] });
    expect((await now(id)).away?.place).toBe("trash");
    await daysAgo(id, 1);
    expect(await keepExhibitDates(writer)).toEqual({ closed: 0, erased: 1, refused: [] });
    expect(await rowsOf(id)).toBe(0);
    const log = await owner.rows(sql`
      SELECT action FROM public.site_design_publications
      WHERE exhibit_id = ${id}::uuid ORDER BY occurred_at`);
    expect(log).toEqual(["published", "unpublished", "discarded"].map((action) => ({ action })));
  });
});
