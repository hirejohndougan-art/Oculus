// A site of 10,000 pages and 1,000 exhibits (T-208d, D-1033): its people add,
// find, change, publish and take off pages as on a small one, and what must
// see every page (a new theme, the move to the page builder's format) reads
// them a few at a time. How much memory it takes on a shared host is measured
// by scripts/many-pages.mjs. Every name is invented.
import { randomUUID } from "node:crypto";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import {
  newOrganizationId,
  starterTheme,
  DEFAULT_STARTER_THEME_KEY,
  type Issue,
  type OrganizationId,
  type SiteId,
} from "@oculus/core";
import { insertOrganization, migrate, openDatabase, sql, type Database } from "@oculus/db";
import { fillSite } from "../../db/src/site-page-parts.fixtures.js";
import { freshDatabase, type TestDatabase } from "../../db/src/test-database.fixtures.js";
import { actorOf, grant, makeSite, people } from "./people.fixtures.js";
import { createService, type RecordService, type ServiceResult } from "./service.js";

const PAGES = 10_000;
const EXHIBITS = 1_000;

let testDb: TestDatabase;
let db: Database;
let service: RecordService;
let site: SiteId;
let org: OrganizationId;
let as: { organizationId: OrganizationId; actor: string };
let root: { organizationId: OrganizationId; actor: string };
let of: Awaited<ReturnType<typeof fillSite>>;

function ok<T>(result: ServiceResult<T>): T {
  if (!result.ok) throw new Error(JSON.stringify(result.issues.slice(0, 5)));
  return result.value;
}
const issuesOf = (result: ServiceResult<unknown>): readonly Issue[] =>
  result.ok ? [] : result.issues;
const save = (changes: unknown) => service.saveSitePageChanges(as, site, changes);
const read = async (id: string) => ok(await service.readSitePage(as, site, id));
const totals = async () => {
  const { pages, exhibits, globals } = ok(await service.summarizeSitePages(as, site, {}));
  return { pages, exhibits, globals };
};
const newPage = (address: string) => ({
  id: randomUUID() as string,
  title: `New at ${address}`,
  address,
  blocks: [{ type: "text", paragraphs: ["Invented."] }],
});

beforeAll(async () => {
  testDb = await freshDatabase();
  await migrate({ connectionString: testDb.url });
  db = openDatabase(testDb.url, { max: 4 });
  service = createService(db);
  const holding = newOrganizationId();
  await insertOrganization(db, { id: holding, name: "Invented Holding Society" });
  const folks = await people(db, holding);
  org = newOrganizationId();
  await insertOrganization(db, { id: org, name: "Invented Large Society" });
  site = await makeSite(service, folks.root, org, "Invented large archive");
  const manager = await folks.member(org, "large");
  await grant(service, folks.root, org, { userId: manager, role: "site_manager", siteId: site });
  as = { organizationId: org, actor: actorOf(manager) };
  root = { organizationId: org, actor: actorOf(folks.root) };
  of = await fillSite(
    db,
    { organizationId: org, siteId: site, by: manager },
    { pages: PAGES, exhibits: EXHIBITS, each: 5 },
  );
}, 180_000);

afterAll(async () => {
  await db.close();
  await testDb.drop();
});

describe("a site of 10,000 pages and 1,000 exhibits (T-208d)", () => {
  it("takes one more page, global block and exhibit, published by themselves", async () => {
    expect(await totals()).toEqual({ pages: PAGES, exhibits: EXHIBITS, globals: 1 });
    const pages = [newPage("/one-more"), newPage("/and-another")];
    const [cover, second] = pages.map((p) => p.id);
    const globals = Array.from({ length: 60 }, (_, n) => ({
      id: randomUUID(),
      name: `Block ${String(n)}`,
      blocks: [{ type: "text", paragraphs: ["Invented."] }],
    }));
    const exhibits = [
      { id: randomUUID() as string, title: "Lamps", coverPageId: cover, pageIds: [second] },
    ];
    const versions = Object.fromEntries([...pages, ...globals, ...exhibits].map((p) => [p.id, 0]));
    ok(await save({ pages, globals, exhibits, versions }));
    // The global blocks are the site's own, the exhibit its own (T-207b).
    ok(await service.publishSiteDesign(as, site));
    ok(await service.publishSiteExhibit(as, site, exhibits[0]?.id));
    expect(await totals()).toEqual({ pages: PAGES + 2, exhibits: EXHIBITS + 1, globals: 61 });
    expect(await read(exhibits[0]?.id ?? "")).toMatchObject({ live: true, pages: 2 });
  });

  it("lets an exhibit lead through a thousand pages, in the order they are put", async () => {
    // The pages of two hundred exhibits, all in the first one; the others go.
    const first = of.exhibit(1);
    const others = Array.from({ length: 199 }, (_, n) => of.exhibit(n + 2));
    const versions = Object.fromEntries([first, ...others].map((id) => [id, 1]));
    const long = Array.from({ length: 999 }, (_, n) => of.page(1000 - n));
    const { document } = await read(first);
    ok(
      await save({
        exhibits: [{ ...(document as object), pageIds: long }],
        remove: others,
        versions,
      }),
    );
    // Visitors still see most of the pages in the others: those go first.
    expect(issuesOf(await service.publishSiteExhibit(as, site, first))).toHaveLength(20);
    for (const id of others) expect(ok(await service.publishSiteExhibit(as, site, id))).toBe(null);
    ok(await service.publishSiteExhibit(as, site, first));
    expect(((await read(first)).document as { pageIds: string[] }).pageIds).toEqual(long);
    const inIt = ok(
      await service.listSitePages(as, site, { kind: "page", exhibit: first, offset: 950 }),
    );
    expect(inIt.total).toBe(1000);
    expect(inIt.parts).toHaveLength(50);
    expect(inIt.parts.at(-1)).toMatchObject({ address: "/p/1/2", exhibit: { at: 999 } });
  });

  it("finds a page among them, and keeps its address its own", async () => {
    const found = ok(await service.listSitePages(as, site, { kind: "page", find: "/p/9999" }));
    expect(found.parts.map((p) => p.address)).toEqual(["/p/9999"]);
    const twin = newPage("/p/9999");
    expect(
      issuesOf(await save({ pages: [twin], versions: { [twin.id]: 0 } })).map((i) => i.code),
    ).toEqual(["duplicate_address"]);
  });

  it("checks every page against a new theme, a few at a time", async () => {
    const theme = starterTheme(DEFAULT_STARTER_THEME_KEY);
    if (theme === undefined) throw new Error("no theme");
    await service.installTheme(root, theme, { expectedRevision: 0 });
    // One page of ten thousand has a warning of its own.
    await db.execute(sql`
      UPDATE public.site_page_parts
      SET live = jsonb_set(live, '{blocks,1,items,0,label}', '"Click here"'),
          version = version + 1, live_version = live_version + 1
      WHERE site_id = ${site}::uuid AND id = ${of.page(7777)}::uuid`);
    ok(
      await service.saveSiteThemeDraft(
        as,
        site,
        { themeKey: theme.key, adjustments: {} },
        { expectedVersion: 0 },
      ),
    );
    const asked = issuesOf(await service.publishSiteDesign(as, site));
    expect(asked.map((i) => i.path[2])).toEqual([expect.stringContaining(of.page(7777))]);
    const confirm = asked.map((i) => ({ code: i.path[1], key: i.path[2] }));
    ok(await service.publishSiteDesign(as, site, { confirm }));
  }, 120_000);

  it("changes and publishes thousands of them together, or none", async () => {
    // As many people's saves would leave it: 5,000 pages drafted.
    const draft = () =>
      db.execute(sql`
        UPDATE public.site_page_parts
        SET draft = live || jsonb_build_object('title', (live ->> 'title') || ', changed'),
            draft_based_on = live_version, version = version + 1
        WHERE site_id = ${site}::uuid AND kind = 'page' AND live_address LIKE '/p/%'
          AND split_part(live_address, '/', 3)::int BETWEEN 5001 AND 10000`);
    await draft();
    // The save that made the design's draft: one more page.
    const last = newPage("/last");
    ok(await save({ pages: [last], versions: { [last.id]: 0 } }));
    await db.execute(sql`
      UPDATE public.site_page_parts
      SET draft = draft || '{"blocks": [{"type": "script"}]}'::jsonb, version = version + 1
      WHERE site_id = ${site}::uuid AND id = ${of.page(9000)}::uuid`);
    expect((await service.publishSiteDesign(as, site)).ok).toBe(false);
    expect(await read(of.page(5001))).toMatchObject({
      drafted: true,
      liveDocument: { title: "Invented page 5001" },
    });
    await db.execute(sql`
      UPDATE public.site_page_parts
      SET draft = live || '{"title": "Invented page 9000, changed"}'::jsonb, version = version + 1
      WHERE site_id = ${site}::uuid AND id = ${of.page(9000)}::uuid`);
    const asked = issuesOf(await service.publishSiteDesign(as, site));
    const confirm = asked.map((i) => ({ code: i.path[1], key: i.path[2] }));
    ok(await service.publishSiteDesign(as, site, { confirm }));
    const [row] = await db.rows<{ changed: number; drafted: number; marked: number }>(sql`
      SELECT count(*) FILTER (WHERE live_name LIKE '%, changed')::int AS changed,
             count(*) FILTER (WHERE draft IS NOT NULL)::int AS drafted,
             count(*) FILTER (WHERE live_name LIKE '%, changed' AND check_mark IS NOT NULL)::int
               AS marked
      FROM public.site_page_parts WHERE site_id = ${site}::uuid`);
    expect(row).toEqual({ changed: 5000, drafted: 0, marked: 5000 });
  }, 180_000);

  it("moves every page kept in an older form to the page builder's, losing none", async () => {
    const before = await totals();
    const moved = ok(await service.moveSiteToBlueprint(as, site));
    expect(moved).toMatchObject({ pages: before.pages, draftPages: 0, kept: [] });
    expect(await totals()).toEqual(before);
    expect((await read(of.page(4321))).document).toMatchObject({
      title: "Invented page 4321",
      blocks: [],
      blueprint: { v: 1 },
    });
    expect(ok(await service.moveSiteToBlueprint(as, site)).pages).toBe(0);
  }, 240_000);
});
