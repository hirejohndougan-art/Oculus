// A visit reads one page, however many the site has (T-208b, D-1031): the
// page at its address and where it and the menus link to come through the
// indexes, never the site's whole list; and nothing drafted is ever named.
// Every name is invented.
import { randomUUID } from "node:crypto";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { KEPT_PAGES } from "../../core/src/site-page-parts.js";
import type { OrganizationId, SiteId } from "@oculus/core";
import { openDatabase, type Database, type Queryable } from "./client.js";
import { migrate } from "./migrate.js";
import {
  listPublicPages,
  readPublicPageAddresses,
  readPublicSiteLook,
  readPublicSitePage,
} from "./public-look.js";
import { fillSite } from "./site-page-parts.fixtures.js";
import { sql } from "./sql.js";
import { freshDatabase, type TestDatabase } from "./test-database.fixtures.js";

const HASH = "$scrypt$ln=14,r=8,p=5$" + "A".repeat(22) + "$" + "A".repeat(43);
const org = randomUUID() as OrganizationId;
const person = randomUUID();
const big = randomUUID() as SiteId;
const small = randomUUID() as SiteId;
const PAGES = 10_000;

let test: TestDatabase;
let db: Database;
let of: Record<string, Awaited<ReturnType<typeof fillSite>>>;

beforeAll(async () => {
  test = await freshDatabase();
  await migrate({ connectionString: test.url });
  db = openDatabase(test.url, { max: 2 });
  await db.execute(
    sql`INSERT INTO public.organizations (id, name) VALUES (${org}::uuid, 'Invented Archive')`,
  );
  await db.execute(sql`
    INSERT INTO public.users (id, email, display_name, password_hash, system_admin, bootstrap)
    VALUES (${person}::uuid, 'many@example.test', 'Keeper', ${HASH}, true, true)`);
  for (const site of [big, small]) {
    await db.execute(sql`
      INSERT INTO public.sites (id, organization_id, name)
      VALUES (${site}::uuid, ${org}::uuid, ${`Invented ${site}`})`);
  }
  const where = { organizationId: org, by: person };
  of = {
    [big]: await fillSite(db, { ...where, siteId: big }, { pages: PAGES, exhibits: 900 }),
    [small]: await fillSite(db, { ...where, siteId: small }, { pages: 50, exhibits: 5 }),
  };
  for (const site of [big, small]) {
    const link = (n: number) => ({
      label: "There",
      link: { type: "page", pageId: of[site]?.page(n) },
    });
    await db.execute(sql`
      INSERT INTO public.site_menus (organization_id, site_id, menus, version, changed_by)
      VALUES (${org}::uuid, ${site}::uuid,
              ${JSON.stringify({ main: [link(7)], footer: [link(8)] })}::jsonb, 1, ${person}::uuid)`);
  }
}, 180_000);

afterAll(async () => {
  await db.close();
  await test.drop();
});

/** What one read touched of the pages' tables: whole-table scans, and rows. */
async function touched(read: (q: Queryable) => Promise<unknown>) {
  return db.transaction(async (q) => {
    const counted = async () => {
      const [row] = await q.rows<{ scans: number; rows: number }>(sql`
        SELECT coalesce(sum(seq_scan), 0)::int AS scans,
               coalesce(sum(seq_tup_read + idx_tup_fetch), 0)::int AS rows
        FROM pg_stat_xact_user_tables WHERE relname IN ('site_page_parts', 'site_exhibit_pages')`);
      return row ?? { scans: 0, rows: 0 };
    };
    // The connection's earlier reads may still be among them.
    const before = await counted();
    await read(q);
    const after = await counted();
    return { scans: after.scans - before.scans, rows: after.rows - before.rows };
  });
}

const pageAt = (site: string, address: string) => (q: Queryable) =>
  q.rows(sql`SELECT public.public_site_page(${org}::uuid, ${site}::uuid, ${address})`);
const look = (site: string) => (q: Queryable) =>
  q.rows(sql`SELECT public.public_site_look(${org}::uuid, ${site}::uuid)`);

describe("a visit on a site of 10,000 pages (T-208b)", () => {
  it("reads as many rows as on one of 50, and never the whole list", async () => {
    // A page alone, one that shows a global block, an exhibit's cover and one in its middle.
    for (const address of ["/p/45", "/p/50", "/p/1", "/p/5", "/nowhere"]) {
      const large = await touched(pageAt(big, address));
      const little = await touched(pageAt(small, address));
      expect([address, large.scans]).toEqual([address, 0]);
      expect(large.rows).toBeLessThanOrEqual(little.rows + 10);
      expect(large.rows).toBeLessThan(60);
    }
    const large = await touched(look(big));
    expect(large.scans).toBe(0);
    expect(large.rows).toBeLessThan(20);
    const named = await touched((q) =>
      q.rows(sql`SELECT public.public_site_page_addresses(${org}::uuid, ${big}::uuid,
                                                          ${[of[big]?.page(9) ?? ""]}::uuid[])`),
    );
    expect(named).toEqual({ scans: 0, rows: 1 });
  });

  it("takes no longer", async () => {
    const time = async (site: SiteId) => {
      const took: number[] = [];
      for (let n = 1; n <= 40; n += 1) {
        const start = performance.now();
        await readPublicSiteLook(db, org, site);
        await readPublicSitePage(db, org, site, `/p/${String(n)}`);
        took.push(performance.now() - start);
      }
      return took.sort((a, b) => a - b)[20] ?? 0;
    };
    await time(small);
    const [little, large] = [await time(small), await time(big)];
    // Halves of a millisecond: room for a busy machine, none for reading 10,000 pages.
    expect(large).toBeLessThan(little * 2 + 15);
  });

  it("gives a page only where it and its own blocks link to", async () => {
    const names = of[big];
    if (names === undefined) throw new Error("no site");
    const found = await readPublicSitePage(db, org, big, "/p/200");
    // Its own, too: a page may link to itself.
    expect(found?.pageAddresses).toEqual({
      [names.page(200)]: "/p/200",
      [names.page(201)]: "/p/201",
    });
    expect(Object.keys(found?.globals ?? {})).toEqual([names.block]);
    // Nothing is at /p, so no page is above this one.
    expect(found?.pages).toEqual([]);
    expect((await readPublicSiteLook(db, org, big))?.pageAddresses).toEqual({
      [names.page(7)]: "/p/7",
      [names.page(8)]: "/p/8",
    });
  });

  it("gives an exhibit's cover all its pages, and a page of it its neighbours", async () => {
    const part = (n: number) => ({
      id: of[big]?.page(n),
      title: `Invented page ${String(n)}`,
      address: `/p/${String(n)}`,
    });
    const at = async (n: number) =>
      (await readPublicSitePage(db, org, big, `/p/${String(n)}`))?.exhibit;
    expect(await at(11)).toEqual({
      exhibit: { id: of[big]?.exhibit(2), title: "Invented exhibit 2" },
      at: 0,
      of: 9,
      parts: Array.from({ length: 10 }, (_, i) => part(11 + i)),
    });
    expect(await at(12)).toMatchObject({ at: 1, of: 9, parts: [part(11), part(13)] });
    expect(await at(15)).toMatchObject({ at: 4, parts: [part(11), part(14), part(16)] });
    expect(await at(20)).toMatchObject({ at: 9, parts: [part(11), part(19)] });
    expect(await at(9_999)).toBeUndefined();
  });

  it("names the pages above one, and every page only where a page lists them", async () => {
    await db.execute(sql`
      UPDATE public.site_page_parts
      SET live = live || jsonb_build_object('address', '/p', 'blocks', '[]'::jsonb, 'blueprint',
            '{"v": 1, "elements": [{"id": "aaaaaa1", "elType": "container", "settings": {},
              "elements": [{"id": "aaaaaa2", "elType": "widget", "widgetType": "sitemap",
                            "settings": {}}]}]}'::jsonb),
          version = version + 1, live_version = live_version + 1
      WHERE site_id = ${small}::uuid AND id = ${of[small]?.page(50) ?? ""}::uuid`);
    expect((await readPublicSitePage(db, org, small, "/p/3"))?.pages).toEqual([
      { title: "Invented page 50", address: "/p" },
    ]);
    const all = (await readPublicSitePage(db, org, small, "/p"))?.pages;
    expect(all).toHaveLength(50);
    expect(all?.[0]).toEqual({ title: "Invented page 1", address: "/p/1" });
  });

  it("names nothing drafted, taken off or another site's", async () => {
    const names = of[small];
    if (names === undefined) throw new Error("no site");
    const draft = randomUUID();
    await db.execute(sql`
      INSERT INTO public.site_page_parts
        (organization_id, site_id, id, kind, draft, next_position, version, draft_based_on, changed_by)
      VALUES (${org}::uuid, ${small}::uuid, ${draft}::uuid, 'page',
              ${JSON.stringify({ id: draft, title: "Secret plans", address: "/contact", blocks: [] })}::jsonb,
              99, 1, 0, ${person}::uuid)`);
    // A live page and the menu name it, and a live one's draft moves it.
    await db.execute(sql`
      UPDATE public.site_page_parts
      SET live = jsonb_set(live, '{blocks,1,items,0,link,pageId}', to_jsonb(${draft}::text)),
          version = version + 1, live_version = live_version + 1
      WHERE site_id = ${small}::uuid AND id = ${names.page(20)}::uuid`);
    await db.execute(sql`
      UPDATE public.site_menus
      SET menus = jsonb_build_object('main', jsonb_build_array(jsonb_build_object('label', 'There',
            'link', jsonb_build_object('type', 'page', 'pageId', ${draft}::text))), 'footer', '[]'::jsonb),
          version = version + 1, changed_at = clock_timestamp()
      WHERE site_id = ${small}::uuid`);
    await db.execute(sql`
      UPDATE public.site_page_parts
      SET draft = live || '{"address": "/secret-address", "title": "Secret title"}'::jsonb,
          draft_based_on = 1, version = version + 1
      WHERE site_id = ${small}::uuid AND id = ${names.page(21)}::uuid`);
    const answers = [
      await readPublicSitePage(db, org, small, "/p/20"),
      await readPublicSitePage(db, org, small, "/p/21"),
      await readPublicSitePage(db, org, small, "/contact"),
      await readPublicSitePage(db, org, small, "/secret-address"),
      await readPublicSiteLook(db, org, small),
      await readPublicPageAddresses(db, org, small, [draft, names.page(21)]),
      await listPublicPages(db, org, small, { offset: 0, limit: 100 }),
    ];
    expect(JSON.stringify(answers)).not.toMatch(/secret/i);
    expect((answers[0] as { pageAddresses: object }).pageAddresses).toEqual({
      [names.page(20)]: "/p/20",
    });
    expect(answers[2]).toBeUndefined();
    expect(answers[3]).toBeUndefined();
    expect((answers[4] as { pageAddresses: object }).pageAddresses).toEqual({});
    expect(answers[5]).toEqual({ [names.page(21)]: "/p/21" });
    expect(answers[6]).toMatchObject({ count: 50 });
    // Another site's page answers as none, whichever way it is asked for.
    expect(await readPublicPageAddresses(db, org, big, [names.page(21)])).toEqual({});
    expect(await readPublicPageAddresses(db, org, small, ["x"])).toEqual({});
    const other = randomUUID() as OrganizationId;
    expect(await readPublicPageAddresses(db, other, small, [names.page(21)])).toEqual({});
    expect(await listPublicPages(db, other, small, { offset: 0, limit: 9 })).toEqual({
      count: 0,
      pages: [],
    });
  });

  it("lists a site's pages a part at a time, each once", async () => {
    const seen: string[] = [];
    for (let offset = 0; ; offset += 3000) {
      const { count, pages } = await listPublicPages(db, org, big, { offset, limit: 3000 });
      expect(count).toBe(PAGES);
      if (pages.length === 0) break;
      seen.push(...pages.map((p) => p.address));
    }
    expect(new Set(seen).size).toBe(PAGES);
    expect(seen).toHaveLength(PAGES);
  });

  it("knows the same standard pages of a site's own as core does", async () => {
    const site = randomUUID() as SiteId;
    await db.execute(sql`
      INSERT INTO public.sites (id, organization_id, name)
      VALUES (${site}::uuid, ${org}::uuid, 'Invented standard')`);
    for (const { address } of KEPT_PAGES) {
      const page = randomUUID();
      await db.execute(sql`
        INSERT INTO public.site_page_parts
          (organization_id, site_id, id, kind, live, live_position, next_position, version,
           live_version, changed_by, live_changed_by, live_changed_at)
        VALUES (${org}::uuid, ${site}::uuid, ${page}::uuid, 'page',
                ${JSON.stringify({ id: page, title: "One", address, blocks: [] })}::jsonb, 1, 1, 1, 1,
                ${person}::uuid, ${person}::uuid, now())`);
    }
    const addresses = (await readPublicSiteLook(db, org, site))?.pageAddresses ?? {};
    expect(Object.values(addresses).sort()).toEqual(KEPT_PAGES.map((p) => p.address).sort());
  });
});
