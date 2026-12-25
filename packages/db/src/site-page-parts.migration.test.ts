// Migration 1040 (T-208a, D-1030) moves every site's pages, global blocks and
// exhibits, live and in draft, out of one JSON document into a row each. It
// must lose nothing: old block pages, both page builders' pages, drafts,
// what a draft takes off, order, versions, dates; run again after it stops
// partway; and a document nobody could have saved. Every name is invented.
import { randomUUID } from "node:crypto";
import {
  copyFileSync,
  mkdtempSync,
  readFileSync,
  readdirSync,
  rmSync,
  writeFileSync,
} from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { type OrganizationId, type SiteId } from "@oculus/core";
import { validateSitePages } from "@oculus/core/site-checks";
import { openDatabase, type Database } from "./client.js";
import { defaultMigrationsDir, migrate } from "./migrate.js";
import { draftedParts, readPartStates } from "./site-page-parts.js";
import { readNextSitePages, readSitePages } from "./site-pages.js";
import { sql } from "./sql.js";
import { freshDatabase, type TestDatabase } from "./test-database.fixtures.js";

const FILE = "1040_site_page_parts.sql";
const HASH = "$scrypt$ln=14,r=8,p=5$" + "A".repeat(22) + "$" + "A".repeat(43);
const id = (n: number) => `${String(n).padStart(8, "0")}-1111-4111-8111-111111111111`;
const text = (words: string) => ({ type: "text", paragraphs: [words] });

const page = (n: number, address: string, more: object = {}) => ({
  id: id(n),
  title: `Page ${String(n)}`,
  address,
  blocks: [text(`Words of page ${String(n)}, with "quotes", é and <b>.`)],
  ...more,
});
/** A page of the first page builder (T-131). */
const layoutPage = (n: number, address: string, words: string) => ({
  id: id(n),
  title: `Built ${String(n)}`,
  address,
  blocks: [],
  layout: {
    sections: [
      {
        id: "sec001",
        kind: "section",
        style: { desktop: { background: "surface" } },
        children: [
          {
            id: "col001",
            kind: "column",
            span: { desktop: 12 },
            children: [
              { id: "wid001", kind: "widget", widget: "text", settings: { paragraphs: [words] } },
            ],
          },
        ],
      },
    ],
  },
});
/** A page of today's (T-199d), with a locked element. */
const builtPage = (n: number, address: string, words: string) => ({
  id: id(n),
  title: `Made ${String(n)}`,
  address,
  blocks: [],
  blueprint: {
    v: 1,
    elements: [
      {
        id: "aaaaaa1",
        elType: "container",
        settings: {},
        elements: [
          { id: "aaaaaa2", elType: "widget", widgetType: "heading", settings: { title: words } },
        ],
      },
    ],
  },
  locks: [{ id: "aaaaaa2", name: "Title" }],
});

const NOTE = {
  id: id(90),
  name: "Holiday note",
  blocks: [
    text("Closed on holidays."),
    { type: "links", items: [{ label: "Visit", link: { type: "page", pageId: id(1) } }] },
  ],
};
const HOURS = { id: id(91), name: "Hours", blocks: [text("Tuesdays.")] };
const TIDES = {
  id: id(95),
  title: "Tides",
  coverPageId: id(2),
  pageIds: [id(3), id(4)],
  summary: "The invented tides.",
  opensOn: "2026-01-01",
};
const LIVE = {
  pages: [
    page(1, "/visit", {
      blocks: [text("Come in."), { type: "global", globalId: NOTE.id }],
      popup: { globalId: HOURS.id, title: "Hours" },
    }),
    page(2, "/tides"),
    layoutPage(3, "/tides/high", "High water."),
    builtPage(4, "/tides/low", "Low water"),
    page(5, "/old-news"),
    page(6, "/swap-a"),
    page(7, "/swap-b"),
  ],
  globals: [NOTE, HOURS],
  exhibits: [TIDES],
  hidden: ["books"],
};
/** Changed, added, taken off, put in another order, two addresses swapped, one page not ready. */
const DRAFT = {
  pages: [
    page(8, "/new"),
    LIVE.pages[0],
    LIVE.pages[1],
    layoutPage(3, "/tides/high", "Higher water."),
    LIVE.pages[3],
    page(7, "/swap-a"),
    page(6, "/swap-b"),
    page(9, "/not-ready", { draft: true }),
    // In place of the one taken off, at its address.
    page(10, "/old-news"),
  ],
  globals: [{ ...NOTE, name: "Holidays" }, HOURS],
  exhibits: [{ ...TIDES, pageIds: [id(4), id(3), id(8)] }],
  hidden: ["books", "news"],
};

let test: TestDatabase;
let db: Database;
const dirs: string[] = [];
const org = randomUUID() as OrganizationId;
const person = randomUUID();
const sites = {
  both: randomUUID() as SiteId,
  live: randomUUID() as SiteId,
  draft: randomUUID() as SiteId,
  empty: randomUUID() as SiteId,
  odd: randomUUID() as SiteId,
};
/** A document only a hand could have stored: two of one ID, two at one address, one with no ID. */
const ODD = {
  pages: [
    page(1, "/one"),
    { ...page(1, "/two"), title: "Same ID" },
    { ...page(3, "/one"), title: "Same address" },
    { title: "No ID" },
    "words",
  ],
  globals: "none",
};

/** The migrations, up to one, with 1040 optionally broken at its end or its middle. */
function migrations(upTo: string, breakAt?: string): string {
  const dir = mkdtempSync(join(tmpdir(), "oculus-1040-"));
  dirs.push(dir);
  for (const name of readdirSync(defaultMigrationsDir())) {
    if (name > upTo) continue;
    if (name === FILE && breakAt !== undefined) {
      const whole = readFileSync(join(defaultMigrationsDir(), name), "utf8");
      const at = whole.indexOf(breakAt);
      if (at < 0) throw new Error(`1040 has no "${breakAt}".`);
      writeFileSync(join(dir, name), `${whole.slice(0, at)}SELECT 1 / 0;\n${whole.slice(at)}`);
    } else {
      copyFileSync(join(defaultMigrationsDir(), name), join(dir, name));
    }
  }
  return dir;
}

async function storeLive(site: string, pages: unknown, version: number): Promise<void> {
  await db.execute(sql`
    INSERT INTO public.site_pages (organization_id, site_id, pages, version, changed_by)
    VALUES (${org}::uuid, ${site}::uuid, '{"pages":[]}'::jsonb, 1, ${person}::uuid)`);
  for (let v = 2; v <= version; v += 1) {
    await db.execute(sql`
      UPDATE public.site_pages SET pages = ${JSON.stringify(pages)}::jsonb, version = version + 1,
        changed_at = clock_timestamp()
      WHERE site_id = ${site}::uuid`);
  }
}

const storeDraft = (site: string, pages: unknown, basedOn: number) =>
  db.execute(sql`
    INSERT INTO public.site_design_drafts
      (organization_id, site_id, part, document, based_on, version, changed_by)
    VALUES (${org}::uuid, ${site}::uuid, 'pages', ${JSON.stringify(pages)}::jsonb, ${basedOn}, 1,
            ${person}::uuid)`);

const headers = () =>
  db.rows<{ site: string; version: number; by: string; at: string }>(sql`
    SELECT site_id::text AS site, version, changed_by::text AS by, changed_at::text AS at
    FROM public.site_pages
    UNION ALL
    SELECT site_id::text || ' draft', version, changed_by::text, changed_at::text
    FROM public.site_design_drafts WHERE part = 'pages'
    ORDER BY 1`);

let before: Awaited<ReturnType<typeof headers>>;
let days: { id: string; day: string }[];

beforeAll(async () => {
  test = await freshDatabase();
  await migrate({ connectionString: test.url, dir: migrations("1039") });
  db = openDatabase(test.url, { max: 2 });
  await db.execute(
    sql`INSERT INTO public.organizations (id, name) VALUES (${org}::uuid, 'Kept Archive')`,
  );
  await db.execute(sql`
    INSERT INTO public.users (id, email, display_name, password_hash, system_admin, bootstrap)
    VALUES (${person}::uuid, 'keeper@example.test', 'Keeper', ${HASH}, true, true)`);
  for (const [name, site] of Object.entries(sites)) {
    await db.execute(sql`
      INSERT INTO public.sites (id, organization_id, name)
      VALUES (${site}::uuid, ${org}::uuid, ${`Invented ${name}`})`);
  }
  await storeLive(sites.both, LIVE, 4);
  await storeDraft(sites.both, DRAFT, 4);
  await storeLive(sites.live, LIVE, 2);
  await storeDraft(sites.draft, DRAFT, 0);
  await storeLive(sites.odd, ODD, 2);
  // The day each page of the live site last changed, as the pass before 1040 kept it.
  await db.execute(sql`
    INSERT INTO public.sitemap_days (organization_id, site_id, item_kind, item_id, fingerprint, day)
    SELECT sp.organization_id, sp.site_id, 'page', (p.value ->> 'id')::uuid,
           encode(sha256(convert_to(p.value::text || '|' || (sp.pages -> 'globals')::text || '|'
             || (sp.pages -> 'exhibits')::text, 'UTF8')), 'hex'), '2026-02-03'
    FROM public.site_pages sp CROSS JOIN LATERAL jsonb_array_elements(sp.pages -> 'pages') AS p
    WHERE sp.site_id = ${sites.live}::uuid`);
  before = await headers();
  days = await db.rows(sql`
    SELECT item_id::text AS id, day::text AS day FROM public.sitemap_days ORDER BY 1`);
}, 180_000);

afterAll(async () => {
  await db.close();
  await test.drop();
  for (const dir of dirs) rmSync(dir, { recursive: true, force: true });
});

describe("each page in a row of its own, moved by migration 1040 (T-208a)", () => {
  it("changes nothing at all when it stops partway, wherever that is", async () => {
    const was = await db.rows(sql`SELECT site_id, pages FROM public.site_pages ORDER BY site_id`);
    for (const at of [
      "-- An exhibit's cover and pages, in order",
      "UPDATE public.site_pages_before_1040 b",
      "ALTER TABLE public.site_page_parts\n  ADD CONSTRAINT",
      "CREATE OR REPLACE FUNCTION public.public_site_page",
    ]) {
      await expect(
        migrate({ connectionString: test.url, dir: migrations(FILE, at) }),
      ).rejects.toThrow(FILE);
      expect(await db.rows(sql`SELECT to_regclass('public.site_page_parts') AS t`)).toEqual([
        { t: null },
      ]);
      expect(
        await db.rows(sql`SELECT site_id, pages FROM public.site_pages ORDER BY site_id`),
      ).toEqual(was);
      expect(await headers()).toEqual(before);
    }
  });

  it("then runs, and gives back every page, global block and exhibit exactly", async () => {
    const result = await migrate({ connectionString: test.url });
    expect(result.applied).toContain(FILE);
    expect((await readSitePages(db, org, sites.both)).pages).toEqual(LIVE);
    expect(await readNextSitePages(db, org, sites.both)).toEqual(DRAFT);
    expect((await readSitePages(db, org, sites.live)).pages).toEqual(LIVE);
    // With no draft, what would be published is what is live.
    expect(await readNextSitePages(db, org, sites.live)).toEqual(LIVE);
    expect((await readSitePages(db, org, sites.draft)).pages).toBeUndefined();
    expect(await readNextSitePages(db, org, sites.draft)).toEqual(DRAFT);
    expect(await readNextSitePages(db, org, sites.empty)).toEqual({ pages: [] });
    // As core reads them, too.
    for (const pages of [LIVE, DRAFT]) expect(validateSitePages(pages)).toMatchObject({ ok: true });
  });

  it("keeps each document's version, who changed it and when", async () => {
    expect(await headers()).toEqual(before);
    const [row] = await db.rows<{ same: boolean }>(sql`
      SELECT bool_and(p.live_changed_at = s.changed_at AND p.live_changed_by = s.changed_by) AS same
      FROM public.site_page_parts p JOIN public.site_pages s USING (organization_id, site_id)
      WHERE p.live IS NOT NULL`);
    expect(row?.same).toBe(true);
  });

  it("knows what the draft changes, and only that", async () => {
    const changed = await draftedParts(db, org, sites.both);
    const of = (list: typeof changed) => list.map((p) => p.id).sort();
    expect(of(changed.filter((p) => p.removed))).toEqual([id(5)]);
    expect(of(changed.filter((p) => !p.live))).toEqual([id(8), id(9), id(10)]);
    expect(of(changed.filter((p) => p.waiting))).toEqual([id(9)]);
    // The exhibit's pages differ, though nothing else of it does.
    expect(of(changed)).toEqual(
      [id(3), id(5), id(6), id(7), id(8), id(9), id(10), NOTE.id, TIDES.id].sort(),
    );
    expect(await draftedParts(db, org, sites.live)).toEqual([]);
    expect(
      (await readPartStates(db, org, sites.both, [id(1)])).map((p) => [p.version, p.drafted]),
    ).toEqual([[1, false]]);
  });

  it("keeps the day each page last changed", async () => {
    expect(
      await db.rows(sql`
        SELECT item_id::text AS id, day::text AS day FROM public.sitemap_days ORDER BY 1`),
    ).toEqual(days);
    // Each fingerprint is the new pass's now, so its first run moves no day.
    const [row] = await db.rows<{ n: string; same: string }>(sql`
      SELECT count(*)::text AS n, count(*) FILTER (WHERE d.fingerprint = p.print)::text AS same
      FROM public.sitemap_days d
      JOIN public.site_page_prints(${org}::uuid, ${sites.live}::uuid) p ON p.id = d.item_id`);
    expect(row).toEqual({ n: "7", same: "7" });
  });

  it("keeps the documents as they were, one nobody could have saved too", async () => {
    const kept = await db.rows<{ site: string; live: boolean; document: unknown; whole: boolean }>(
      sql`SELECT site_id::text AS site, live, document, whole FROM public.site_pages_before_1040`,
    );
    const of = (site: string, live: boolean) =>
      kept.find((k) => k.site === site && k.live === live);
    expect(of(sites.both, true)).toMatchObject({ document: LIVE, whole: true });
    expect(of(sites.both, false)).toMatchObject({ document: DRAFT, whole: true });
    expect(of(sites.draft, false)).toMatchObject({ document: DRAFT, whole: true });
    expect(of(sites.odd, true)).toMatchObject({ document: ODD, whole: false });
    // What could be moved of it was: the first of each ID and address.
    expect((await readSitePages(db, org, sites.odd)).pages).toEqual({ pages: [page(1, "/one")] });
  });

  it("lets no two pages have one address, live or as drafted", async () => {
    const put = (column: "live" | "draft", address: string) => {
      const n = randomUUID();
      const doc = JSON.stringify({ ...page(1, address), id: n });
      return db.execute(
        column === "live"
          ? sql`INSERT INTO public.site_page_parts
                  (organization_id, site_id, id, kind, live, live_position, next_position, version,
                   live_version, changed_by, live_changed_by, live_changed_at)
                VALUES (${org}::uuid, ${sites.both}::uuid, ${n}::uuid, 'page', ${doc}::jsonb, 99, 99,
                        1, 1, ${person}::uuid, ${person}::uuid, now())`
          : sql`INSERT INTO public.site_page_parts
                  (organization_id, site_id, id, kind, draft, next_position, version,
                   draft_based_on, changed_by)
                VALUES (${org}::uuid, ${sites.both}::uuid, ${n}::uuid, 'page', ${doc}::jsonb, 99, 1,
                        0, ${person}::uuid)`,
      );
    };
    // One that is live and unchanged, one that is only drafted.
    for (const address of ["/visit", "/new"]) {
      await expect(put("draft", address)).rejects.toMatchObject({
        constraint: "site_page_parts_next_address",
      });
    }
    await expect(put("live", "/visit")).rejects.toMatchObject({
      constraint: expect.stringMatching(/^site_page_parts_(live|next)_address$/) as string,
    });
  });

  it("holds every change to its next version, and a live change takes its mark away", async () => {
    const change = (more: ReturnType<typeof sql>) =>
      db.execute(sql`UPDATE public.site_page_parts SET ${more}
                     WHERE site_id = ${sites.live}::uuid AND id = ${id(2)}::uuid`);
    const renamed = sql`live = jsonb_set(live, '{title}', '"Renamed"')`;
    await expect(change(renamed)).rejects.toMatchObject({ constraint: "site_page_parts_version" });
    await expect(change(sql`version = version + 2`)).rejects.toMatchObject({
      constraint: "site_page_parts_version",
    });
    await expect(change(sql`${renamed}, version = version + 1`)).rejects.toMatchObject({
      constraint: "site_page_parts_live_version",
    });
    await expect(change(sql`kind = 'global'`)).rejects.toMatchObject({
      constraint: "site_page_parts_identity",
    });
    await change(sql`check_version = ${"a".repeat(16)}, check_mark = ${"b".repeat(43)}`);
    await change(sql`${renamed}, version = version + 1, live_version = live_version + 1`);
    expect(
      await db.rows(sql`SELECT check_mark, version FROM public.site_page_parts
                        WHERE site_id = ${sites.live}::uuid AND id = ${id(2)}::uuid`),
    ).toEqual([{ check_mark: null, version: 2 }]);
  });
});
