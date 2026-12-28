// An exhibit's pages belong to it (T-207a, D-1050): they are under its main
// page, move with it, and links to where they were still work once the
// change is published. Every name is invented.
import { randomUUID } from "node:crypto";
import { afterAll, beforeAll, beforeEach, describe, expect, it } from "vitest";
import {
  newOrganizationId,
  type Access,
  type Issue,
  type OrganizationId,
  type SiteId,
} from "@oculus/core";
import {
  grantWriterRole,
  insertOrganization,
  loadAccess,
  lockPersonForRoleChange,
  migrate,
  openDatabase,
  readPublicSiteRedirect,
  sql,
  type Database,
  type Queryable,
} from "@oculus/db";
import { addExhibitEditor, removeExhibitEditor } from "@oculus/db/on-demand";
import {
  freshDatabase,
  testServerUrl,
  type TestDatabase,
} from "../../db/src/test-database.fixtures.js";
import { createService, type RecordService, type ServiceResult } from "./service.js";
import { actorOf, grant, makeSite, people, type People } from "./people.fixtures.js";

let testDb: TestDatabase;
let owner: Database;
let writer: Database;
let service: RecordService;
let folks: People;
const role = `oculus_t207_writer_${randomUUID().slice(0, 8)}`;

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
const issuesOf = (result: ServiceResult<unknown>): readonly Issue[] =>
  result.ok ? [] : result.issues;
const codes = (result: ServiceResult<unknown>) => issuesOf(result).map((i) => i.code);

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
  const manager = await folks.member(org, `exhibits-${String(count)}`);
  await grant(service, folks.root, org, { userId: manager, role: "site_manager", siteId: site });
  as = { organizationId: org, actor: actorOf(manager) };
});

const page = (address: string, more: object = {}) => ({
  id: randomUUID() as string,
  title: `At ${address}`,
  address,
  blocks: [{ type: "text", paragraphs: [`Words at ${address}.`] }],
  ...more,
});
const exhibit = (title: string, cover: string, ...pageIds: readonly string[]) => ({
  id: randomUUID() as string,
  title,
  coverPageId: cover,
  pageIds,
});
const news = (...parts: readonly { readonly id: string }[]) =>
  Object.fromEntries(parts.map((p) => [p.id, 0]));
const save = (changes: unknown) => service.saveSitePageChanges(as, site, changes);
const read = async (id: string) => ok(await service.readSitePage(as, site, id));
const addressOf = async (id: string) => (await read(id)).address;
const sentOn = (path: string) => readPublicSiteRedirect(owner, org, site, path);

describe("an exhibit's pages are under its main page (T-207a)", () => {
  it("puts them there when they are saved in it, saying which moved", async () => {
    const [main, depot, line] = [page("/exhibits/railroads"), page("/depot"), page("/line")];
    ok(await save({ pages: [depot], versions: news(depot) }));
    const rail = exhibit("Railroads", main.id, depot.id, line.id);
    const saved = ok(
      await save({ pages: [main, line], exhibits: [rail], versions: news(main, line, rail) }),
    );
    expect(saved.moved).toEqual({
      [depot.id]: "/exhibits/railroads/depot",
      [line.id]: "/exhibits/railroads/line",
    });
    expect(saved.versions[depot.id]).toBe(2);
    expect(await addressOf(depot.id)).toBe("/exhibits/railroads/depot");
    // Nothing else of the page changed.
    expect((await read(depot.id)).document).toEqual({
      ...depot,
      address: "/exhibits/railroads/depot",
    });
    // Saved again at another address, it stays the exhibit's.
    const again = ok(
      await save({ pages: [{ ...depot, address: "/station" }], versions: { [depot.id]: 2 } }),
    );
    expect(again.moved).toEqual({ [depot.id]: "/exhibits/railroads/station" });
    // Under it, any address is the person's own choice.
    const deep = "/exhibits/railroads/buildings/depot";
    const chosen = ok(
      await save({ pages: [{ ...depot, address: deep }], versions: { [depot.id]: 3 } }),
    );
    expect(chosen.moved).toBeUndefined();
    expect(await addressOf(depot.id)).toBe(deep);
  });

  it("moves them with their main page, and keeps off other pages' addresses", async () => {
    const [main, depot, other] = [page("/rail"), page("/rail/depot"), page("/trains/depot")];
    const rail = exhibit("Railroads", main.id, depot.id);
    ok(
      await save({
        pages: [main, depot, other],
        exhibits: [rail],
        versions: news(main, depot, other, rail),
      }),
    );
    const saved = ok(
      await save({ pages: [{ ...main, address: "/trains" }], versions: { [main.id]: 1 } }),
    );
    expect(saved.moved).toEqual({ [depot.id]: "/trains/depot-2" });
    expect(await addressOf(other.id)).toBe("/trains/depot");
  });

  it("does the same when the whole set is saved at once", async () => {
    const [main, depot] = [page("/rail"), page("/depot")];
    const rail = exhibit("Railroads", main.id, depot.id);
    ok(
      await service.saveSitePagesDraft(
        as,
        site,
        { pages: [main, depot], exhibits: [rail] },
        { expectedVersion: 0 },
      ),
    );
    expect(await addressOf(depot.id)).toBe("/rail/depot");
  });

  it("refuses a standard page, and an address that would be too long", async () => {
    const [main, contact, deep] = [page("/a/b/c/d"), page("/contact"), page("/depot")];
    const rail = exhibit("Railroads", main.id, deep.id);
    const long = await save({
      pages: [main, deep],
      exhibits: [rail],
      versions: news(main, deep, rail),
    });
    expect(codes(long)).toEqual(["exhibit_too_deep"]);
    expect(issuesOf(long)[0]?.path).toEqual(["pages", "exhibits", 0, "pageIds", 0]);
    const short = page("/rail");
    const help = exhibit("Help", short.id, contact.id);
    const standard = await save({
      pages: [short, contact],
      exhibits: [help],
      versions: news(short, contact, help),
    });
    expect(codes(standard)).toEqual(["standard_page"]);
    const main2 = await save({
      pages: [short, contact],
      exhibits: [{ ...help, coverPageId: contact.id, pageIds: [short.id] }],
      versions: news(short, contact, help),
    });
    expect(issuesOf(main2)[0]?.path).toEqual(["pages", "exhibits", 0, "coverPageId"]);
  });

  it("sends links to where a page was on to where it is, once that is published", async () => {
    const [depot, main] = [page("/depot"), page("/rail")];
    ok(await save({ pages: [depot, main], versions: news(depot, main) }));
    ok(await service.publishSiteDesign(as, site));
    const rail = exhibit("Railroads", main.id, depot.id);
    ok(await save({ exhibits: [rail], versions: news(rail) }));
    // Still where it was, for visitors.
    expect(await sentOn("/depot")).toBeUndefined();
    ok(await service.publishSiteExhibit(as, site, rail.id));
    expect(await sentOn("/depot")).toBe("/rail/depot");
    // Moved again: both old addresses go straight to the new one.
    ok(await save({ pages: [{ ...main, address: "/trains" }], versions: { [main.id]: 1 } }));
    ok(await service.publishSiteExhibit(as, site, rail.id));
    expect(await sentOn("/depot")).toBe("/trains/depot");
    expect(await sentOn("/rail/depot")).toBe("/trains/depot");
    expect(await sentOn("/rail")).toBe("/trains");
    // And back: an address a page has goes nowhere else.
    ok(await save({ pages: [{ ...main, address: "/rail" }], versions: { [main.id]: 2 } }));
    ok(await service.publishSiteExhibit(as, site, rail.id));
    expect(await sentOn("/rail/depot")).toBeUndefined();
    expect(await sentOn("/depot")).toBe("/rail/depot");
    expect(await sentOn("/trains/depot")).toBe("/rail/depot");
  });
});

describe("each exhibit is drafted and published by itself (T-207b)", () => {
  const publish = () => service.publishSiteDesign(as, site);
  const publishExhibit = (id: string, options?: object) =>
    service.publishSiteExhibit(as, site, id, options);
  const exhibitNow = async (id: string) => ok(await service.readSiteExhibit(as, site, id));
  const live = async () => ok(await service.readSitePages(as, site)).pages;
  const liveIds = async () => (await live()).pages.map((p) => p.id).sort();

  /** Two exhibits of two pages each and a page of the site's own, all only drafts. */
  async function setUp() {
    const [a, a1, b, b1, own] = [
      page("/a"),
      page("/a/one"),
      page("/b"),
      page("/b/one"),
      page("/own"),
    ];
    const [first, second] = [exhibit("First", a.id, a1.id), exhibit("Second", b.id, b1.id)];
    const all = [a, a1, b, b1, own, first, second];
    ok(
      await save({
        pages: [a, a1, b, b1, own],
        exhibits: [first, second],
        versions: news(...all),
      }),
    );
    return { a, a1, b, b1, own, first, second };
  }

  it("publishes one and nothing else, whichever comes first", async () => {
    const { a, a1, b, b1, own, first, second } = await setUp();
    const now = ok(await publishExhibit(first.id));
    expect(now).toMatchObject({ live: true, nothing: true, changed: 0, address: "/a" });
    expect(await liveIds()).toEqual([a.id, a1.id].sort());
    expect((await live()).exhibits?.map((e) => e.id)).toEqual([first.id]);
    // The site's own draft is as it was, and publishing it leaves the second exhibit alone.
    expect(ok(await service.readSiteDesign(as, site)).pages).toMatchObject({ changed: 1 });
    expect(ok(await publish()).published).toEqual(["pages"]);
    expect(await liveIds()).toEqual([a.id, a1.id, own.id].sort());
    expect(await exhibitNow(second.id)).toMatchObject({ live: false, changed: 3 });
    ok(await publishExhibit(second.id));
    expect(await liveIds()).toEqual([a.id, a1.id, b.id, b1.id, own.id].sort());
  });

  it("keeps a change of one out of the site's draft, the other's, and what is live", async () => {
    const { a1, own, first, second } = await setUp();
    ok(await publish());
    ok(await publishExhibit(first.id));
    ok(await publishExhibit(second.id));
    const saved = ok(
      await save({ pages: [{ ...a1, title: "Changed" }], versions: { [a1.id]: 1 } }),
    );
    expect(saved.draft).toBeUndefined();
    expect(ok(await service.readSiteDesign(as, site)).pages).toBeNull();
    expect(codes(await publish())).toEqual(["nothing_to_publish"]);
    expect(codes(await publishExhibit(second.id))).toEqual(["nothing_to_publish"]);
    expect(await exhibitNow(first.id)).toMatchObject({ live: true, changed: 1 });
    // And one of the site's own is none of the exhibit's.
    expect(
      ok(await save({ pages: [{ ...own, title: "Mine" }], versions: { [own.id]: 1 } })).draft,
    ).toBeDefined();
    ok(await publishExhibit(first.id));
    const titles = (await live()).pages.map((p) => p.title);
    expect(titles).toContain("Changed");
    expect(titles).not.toContain("Mine");
    const listed = ok(await service.listSitePages(as, site, { kind: "exhibit" })).parts;
    expect(listed.map((e) => e.unpublished)).toEqual([false, false]);
  });

  it("publishes only the draft that was seen", async () => {
    const { a1, first, second, b1 } = await setUp();
    const { tag } = await exhibitNow(first.id);
    // A change of the other exhibit is no change of this one.
    ok(await save({ pages: [{ ...b1, title: "Theirs" }], versions: { [b1.id]: 1 } }));
    expect((await exhibitNow(first.id)).tag).toBe(tag);
    ok(await save({ pages: [{ ...a1, title: "Unseen" }], versions: { [a1.id]: 1 } }));
    expect(codes(await publishExhibit(first.id, { expectedDraft: tag }))).toEqual([
      "version_conflict",
    ]);
    expect(await liveIds()).toEqual([]);
    ok(await publishExhibit(first.id, { expectedDraft: (await exhibitNow(first.id)).tag }));
    expect((await exhibitNow(second.id)).live).toBe(false);
  });

  it("takes one down, keeping it as a draft, and puts it back", async () => {
    const { a, a1, first, second } = await setUp();
    expect(codes(await service.unpublishSiteExhibit(as, site, first.id))).toEqual([
      "not_published",
    ]);
    ok(await publishExhibit(first.id));
    ok(await publishExhibit(second.id));
    ok(await save({ pages: [{ ...a1, title: "Newer" }], versions: { [a1.id]: 1 } }));
    const down = ok(await service.unpublishSiteExhibit(as, site, first.id));
    expect(down).toMatchObject({ live: false, changed: 3, waiting: 0 });
    expect(await liveIds()).not.toContain(a.id);
    expect((await live()).exhibits?.map((e) => e.id)).toEqual([second.id]);
    expect((await read(a1.id)).name).toBe("Newer");
    ok(await publishExhibit(first.id));
    expect((await live()).exhibits?.map((e) => e.id).sort()).toEqual([first.id, second.id].sort());
  });

  it("throws one draft away, and nobody else's", async () => {
    const { a1, b, b1, own, first, second } = await setUp();
    ok(await publishExhibit(first.id));
    const extra = page("/a/extra");
    ok(
      await save({
        pages: [{ ...a1, title: "Changed" }, extra],
        exhibits: [{ ...first, pageIds: [extra.id, a1.id] }],
        versions: { [a1.id]: 1, [first.id]: 1, ...news(extra) },
      }),
    );
    const back = ok(await service.discardSiteExhibitDraft(as, site, first.id));
    expect(back?.exhibit.pageIds).toEqual([a1.id]);
    expect(back).toMatchObject({ live: true, nothing: true, changed: 0 });
    expect((await read(a1.id)).name).toBe("At /a/one");
    expect(codes(await service.readSitePage(as, site, extra.id))).toEqual(["unknown_page"]);
    // One never published goes to the Trash, with its pages (S-2940).
    expect(ok(await service.discardSiteExhibitDraft(as, site, second.id))).toBeNull();
    expect(ok(await service.readSiteExhibit(as, site, second.id)).away?.place).toBe("trash");
    for (const { id } of [b, b1])
      expect(codes(await service.readSitePage(as, site, id))).toEqual(["unknown_page"]);
    // The site's own page is still there; throwing the site's draft away leaves the exhibit.
    expect((await read(own.id)).drafted).toBe(true);
    ok(await save({ pages: [{ ...a1, title: "Again" }], versions: { [a1.id]: 3 } }));
    ok(await service.discardSiteDesignDraft(as, site));
    expect(codes(await service.readSitePage(as, site, own.id))).toEqual(["unknown_page"]);
    expect((await read(a1.id)).name).toBe("Again");
  });

  it("moves a page between the site and exhibits only as each is published", async () => {
    const { a1, b1, own, first, second } = await setUp();
    ok(await publish());
    ok(await publishExhibit(first.id));
    ok(await publishExhibit(second.id));
    // The site's page joins the first exhibit: visitors find it where it was until then.
    ok(
      await save({
        exhibits: [{ ...first, pageIds: [a1.id, own.id] }],
        versions: { [first.id]: 1 },
      }),
    );
    expect(codes(await publish())).toEqual(["nothing_to_publish"]);
    expect((await live()).pages.find((p) => p.id === own.id)?.address).toBe("/own");
    ok(await publishExhibit(first.id));
    expect((await live()).pages.find((p) => p.id === own.id)?.address).toBe("/a/own");
    // From one exhibit to another: the one it leaves is published first.
    ok(
      await save({
        exhibits: [
          { ...first, pageIds: [a1.id] },
          { ...second, pageIds: [b1.id, own.id] },
        ],
        versions: { [first.id]: 2, [second.id]: 1 },
      }),
    );
    const early = await publishExhibit(second.id);
    expect(codes(early)).toEqual(["page_in_two_exhibits"]);
    expect(issuesOf(early)[0]?.message).toContain('"First"');
    ok(await publishExhibit(first.id));
    ok(await publishExhibit(second.id));
    expect((await live()).pages.find((p) => p.id === own.id)?.address).toBe("/b/own");
  });

  it("takes an exhibit off with the pages taken off with it, and leaves the site the rest", async () => {
    const { a, a1, first } = await setUp();
    ok(await publishExhibit(first.id));
    ok(await save({ remove: [first.id, a1.id], versions: { [first.id]: 1, [a1.id]: 1 } }));
    expect(await exhibitNow(first.id)).toMatchObject({ removed: true, live: true });
    expect(await liveIds()).toEqual([a.id, a1.id].sort());
    expect(ok(await publishExhibit(first.id))).toBeNull();
    expect(await liveIds()).toEqual([a.id]);
    expect((await read(a.id)).exhibit).toBeUndefined();
  });

  it("never lets two pages have one address for visitors", async () => {
    const { a, own, first } = await setUp();
    ok(await publish());
    // The site's page gives /own up, in its draft only; the exhibit's main page takes it.
    ok(await save({ pages: [{ ...own, address: "/elsewhere" }], versions: { [own.id]: 1 } }));
    ok(await save({ pages: [{ ...a, address: "/own" }], versions: { [a.id]: 1 } }));
    const early = await publishExhibit(first.id);
    expect(codes(early)).toEqual(["address_in_use"]);
    expect(issuesOf(early)[0]?.message).toContain('"At /own" at /own');
    // And the site can't take it back meanwhile.
    expect(codes(await service.discardSiteDesignDraft(as, site))).toEqual(["address_in_use"]);
    ok(await publish());
    ok(await publishExhibit(first.id));
    expect((await live()).pages.find((p) => p.id === a.id)?.address).toBe("/own");
  });

  it("shows a global block once the site has published it, and lets none go that it shows", async () => {
    const { a1, first } = await setUp();
    const note = {
      id: randomUUID() as string,
      name: "Hours",
      blocks: [{ type: "text", paragraphs: ["Tuesdays."] }],
    };
    ok(await save({ globals: [note], versions: news(note) }));
    const placing = { ...a1, blocks: [{ type: "global", globalId: note.id }] };
    ok(await save({ pages: [placing], versions: { [a1.id]: 1 } }));
    const early = await publishExhibit(first.id);
    expect(codes(early)).toEqual(["global_not_published"]);
    ok(await publish());
    ok(await publishExhibit(first.id));
    // Taken out of the page's draft, the block can go from the draft, but visitors still see it.
    ok(await save({ pages: [a1], versions: { [a1.id]: 2 } }));
    ok(await save({ remove: [note.id], versions: { [note.id]: 1 } }));
    expect(codes(await publish())).toEqual(["still_used"]);
    ok(await publishExhibit(first.id));
    ok(await publish());
  });

  it("lets the site's menu link to an exhibit before it is published, and keeps its pages while it does", async () => {
    const { a, a1, first } = await setUp();
    const link = (pageId: string) => ({
      main: [{ label: "Exhibit", link: { type: "page", pageId } }],
      footer: [],
    });
    ok(await service.saveSiteMenusDraft(as, site, link(a1.id), { expectedVersion: 0 }));
    ok(await publish());
    ok(await publishExhibit(first.id));
    const other = page("/a/two");
    ok(
      await save({
        pages: [other],
        exhibits: [{ ...first, pageIds: [other.id] }],
        remove: [a1.id],
        versions: { ...news(other), [first.id]: 1, [a1.id]: 1 },
      }),
    );
    expect(codes(await publishExhibit(first.id))).toEqual(["still_used"]);
    ok(await service.saveSiteMenusDraft(as, site, link(a.id), { expectedVersion: 0 }));
    ok(await publish());
    ok(await publishExhibit(first.id));
  });

  it("asks about its own pages' warnings, and logs what was done", async () => {
    const { a1, first } = await setUp();
    const vague = { type: "links", items: [{ label: "Click here", link: { type: "home" } }] };
    ok(await save({ pages: [{ ...a1, blocks: [vague] }], versions: { [a1.id]: 1 } }));
    const asked = await publishExhibit(first.id);
    expect(codes(asked)).toEqual(["needs_confirmation"]);
    const confirm = issuesOf(asked).map((i) => ({ code: i.path[1], key: i.path[2] }));
    ok(await publishExhibit(first.id, { confirm }));
    ok(await service.unpublishSiteExhibit(as, site, first.id));
    ok(await service.discardSiteExhibitDraft(as, site, first.id));
    ok(await service.eraseSiteExhibit(as, site, first.id));
    const log = await owner.rows(sql`
      SELECT action, exhibit_id::text AS exhibit FROM public.site_design_publications
      WHERE site_id = ${site}::uuid ORDER BY occurred_at`);
    expect(log).toEqual(
      ["published", "unpublished", "discarded"].map((action) => ({ action, exhibit: first.id })),
    );
  });

  it("is for the site's managers only; one that isn't there answers alike", async () => {
    const { first } = await setUp();
    const editor = await folks.member(org, `editor-${String(count)}`);
    await grant(service, folks.root, org, { userId: editor, role: "cataloger", siteId: site });
    const they = { organizationId: org, actor: actorOf(editor) };
    for (const who of [they, { organizationId: newOrganizationId(), actor: as.actor }]) {
      for (const result of [
        await service.readSiteExhibit(who, site, first.id),
        await service.publishSiteExhibit(who, site, first.id),
        await service.unpublishSiteExhibit(who, site, first.id),
        await service.discardSiteExhibitDraft(who, site, first.id),
      ]) {
        expect(result.ok).toBe(false);
        expect(JSON.stringify(result)).not.toContain("First");
      }
    }
    for (const id of [randomUUID(), "nonsense", first.coverPageId])
      expect(codes(await service.readSiteExhibit(as, site, id))).toEqual(["unknown_exhibit"]);
  });
});

describe("an exhibit's own header and menus (T-207c)", () => {
  const publishExhibit = (id: string, options?: object) =>
    service.publishSiteExhibit(as, site, id, options);
  const exhibitNow = async (id: string) => ok(await service.readSiteExhibit(as, site, id));
  const toPage = (pageId: string, label = "Go") => ({ label, link: { type: "page", pageId } });
  const widget = (id: string, widgetType: string, settings: object = {}) => ({
    id,
    elType: "widget",
    widgetType,
    settings,
  });
  const built = (...elements: object[]) => ({
    blocks: [],
    blueprint: { v: 1, elements: [{ id: "box", elType: "container", settings: {}, elements }] },
  });
  const typesOf = (header: unknown) =>
    JSON.stringify(header).match(/(?<="widgetType":")[a-z-]+/g) ?? [];

  async function setUp() {
    const [main, depot] = [page("/rail"), page("/rail/depot")];
    const rail = exhibit("Railroads", main.id, depot.id);
    ok(
      await save({
        pages: [main, depot],
        exhibits: [rail],
        versions: news(main, depot, rail),
      }),
    );
    return { main, depot, rail };
  }

  it("start as the site's header, with a menu of the exhibit's pages", async () => {
    ok(
      await service.saveSiteHeaderFooterDraft(
        as,
        site,
        {
          header: {
            ...built(
              widget("a", "site-logo"),
              widget("b", "nav-menu"),
              widget("c", "nav-menu", { menu: "mabcdefgh" }),
            ),
            picture: { kind: "none" },
          },
        },
        { expectedVersion: 0 },
      ),
    );
    const { main, depot, rail } = await setUp();
    const { exhibit: now } = await exhibitNow(rail.id);
    expect(typesOf(now.header)).toEqual(["site-link", "site-logo", "nav-menu"]);
    expect(now.header?.picture).toEqual({ kind: "none" });
    expect(now.menu).toEqual([toPage(main.id, "At /rail"), toPage(depot.id, "At /rail/depot")]);
    // Changing the exhibit's changes nothing of the site's, and the other way round.
    const { version, exhibit: mine } = await exhibitNow(rail.id);
    ok(
      await save({
        exhibits: [{ ...mine, header: { blocks: [], back: "To the museum" } }],
        versions: { [rail.id]: version },
      }),
    );
    const site1 = ok(await service.readSiteDesign(as, site)).headerFooter;
    expect(typesOf(site1?.headerFooter.header)).toEqual(["site-logo", "nav-menu", "nav-menu"]);
    expect((await exhibitNow(rail.id)).exhibit.header).toEqual({
      blocks: [],
      back: "To the museum",
    });
  });

  it("never lose the menu or the link back, by whatever way they are saved", async () => {
    const { rail } = await setUp();
    const { version, exhibit: now } = await exhibitNow(rail.id);
    ok(
      await save({
        exhibits: [{ ...now, header: built(widget("a", "heading", { title: "Trains" })) }],
        versions: { [rail.id]: version },
      }),
    );
    const { exhibit: kept } = await exhibitNow(rail.id);
    expect(typesOf(kept.header)).toEqual(["site-link", "nav-menu", "heading"]);
    // An exhibit from before it had its own is given them when asked for.
    await owner.execute(sql`
      UPDATE public.site_page_parts SET draft = draft - 'header' - 'menu', version = version + 1
      WHERE id = ${rail.id}::uuid`);
    const old = await exhibitNow(rail.id);
    expect(old.exhibit.header).toBeUndefined();
    ok(await save({ exhibits: [old.exhibit], versions: { [rail.id]: old.version } }));
    expect((await exhibitNow(rail.id)).exhibit.header).toBeUndefined();
    ok(
      await save({
        exhibits: [{ ...old.exhibit, header: "site" }],
        versions: { [rail.id]: old.version },
      }),
    );
    expect(await exhibitNow(rail.id)).toMatchObject({
      exhibit: { header: { blocks: [] }, menu: [{}, {}] },
    });
  });

  it("link only to what is there, and hold on to it", async () => {
    const { main, depot, rail } = await setUp();
    const other = page("/other");
    ok(await save({ pages: [other], versions: news(other) }));
    const { version, exhibit: now } = await exhibitNow(rail.id);
    const nowhere = randomUUID();
    const bad = await save({
      exhibits: [
        {
          ...now,
          header: { blocks: [], picture: { kind: "image", mediaId: nowhere, decorative: true } },
          menu: [{ label: "Item", link: { type: "record", recordId: nowhere } }],
        },
      ],
      versions: { [rail.id]: version },
    });
    expect(issuesOf(bad).map((i) => [i.path.join("."), i.code])).toEqual([
      ["pages.exhibits.0.menu.0.link.recordId", "unknown_record"],
      ["pages.exhibits.0.header", "unknown_media"],
    ]);
    ok(
      await save({
        exhibits: [{ ...now, menu: [toPage(main.id), toPage(other.id)] }],
        versions: { [rail.id]: version },
      }),
    );
    const used = await save({ remove: [other.id], versions: { [other.id]: 1 } });
    expect(codes(used)).toEqual(["still_used"]);
    expect(issuesOf(used)[0]?.message).toContain('"Railroads" still uses it');
    // One of its own pages is said once, though its menu names it too.
    ok(
      await save({
        exhibits: [{ ...now, menu: [toPage(depot.id)] }],
        versions: { [rail.id]: 2 },
      }),
    );
    expect(codes(await save({ remove: [depot.id], versions: { [depot.id]: 1 } }))).toEqual([
      "still_used",
    ]);
  });

  it("are published with the exhibit, and checked as the site's are", async () => {
    const { main, rail } = await setUp();
    const { version, exhibit: now } = await exhibitNow(rail.id);
    ok(
      await save({
        exhibits: [
          {
            ...now,
            header: built(widget("a", "heading", { title: "Trains", title_color: "#ff0000" })),
            menu: [toPage(main.id, "Click here")],
          },
        ],
        versions: { [rail.id]: version },
      }),
    );
    expect(codes(await publishExhibit(rail.id))).toEqual(["advanced_design_off"]);
    ok(
      await save({
        exhibits: [{ ...now, menu: [toPage(main.id, "Click here")] }],
        versions: { [rail.id]: version + 1 },
      }),
    );
    const asked = await publishExhibit(rail.id);
    expect(codes(asked)).toEqual(["needs_confirmation"]);
    expect(issuesOf(asked)[0]?.message).toContain("Click here");
    const confirm = issuesOf(asked).map((i) => ({ code: i.path[1], key: i.path[2] }));
    ok(await publishExhibit(rail.id, { confirm }));
    const live = ok(await service.readSitePages(as, site)).pages;
    expect(live.exhibits?.[0]?.menu).toEqual([toPage(main.id, "Click here")]);
  });

  it("are read whole though they, or a page of the site, link to what isn't published", async () => {
    const { main, depot, rail } = await setUp();
    const own = page("/own", {
      blocks: [{ type: "links", items: [toPage(main.id, "The trains")] }],
    });
    ok(await save({ pages: [own], versions: news(own) }));
    ok(await service.publishSiteDesign(as, site));
    expect(ok(await service.readSitePages(as, site)).pages.pages.map((p) => p.id)).toEqual([
      own.id,
    ]);
    // Its menu names a page still marked as a draft.
    const extra = page("/rail/later", { draft: true });
    const { version, exhibit: now } = await exhibitNow(rail.id);
    ok(
      await save({
        pages: [extra],
        exhibits: [{ ...now, pageIds: [depot.id, extra.id], menu: [toPage(extra.id, "Later on")] }],
        versions: { ...news(extra), [rail.id]: version },
      }),
    );
    ok(await publishExhibit(rail.id));
    const { exhibits } = ok(await service.readSitePages(as, site)).pages;
    expect(exhibits?.[0]).toMatchObject({ pageIds: [depot.id], menu: [{ label: "Later on" }] });
  });
});

describe("editing one exhibit and nothing else (T-207f), as the writer role the server has", () => {
  it("is drafted, sent and sent back, and the bell says so to whoever it is for", async () => {
    const mine = ok(await service.startSiteExhibit(as, site, "Harbour lights"));
    const other = ok(await service.startSiteExhibit(as, site, "Other lights"));
    const volunteer = await folks.member(org, `volunteer-${String(count)}`);
    const them = { organizationId: org, actor: actorOf(volunteer) };
    const bell = async (who: typeof as) =>
      ok(await service.listNotifications(who, {})).notifications.map((n) => [n.kind, n.name]);
    expect((await service.listSitePages(them, site, {})).ok).toBe(false);
    await writer.transaction((tx) =>
      addExhibitEditor(tx, org, site, mine.id, volunteer, folks.root),
    );
    expect(ok(await service.listSitePages(them, site, { kind: "exhibit" })).total).toBe(1);
    ok(
      await service.saveSitePageChanges(them, site, {
        exhibits: [{ ...mine.exhibit, summary: "Invented words." }],
        versions: { [mine.id]: mine.version },
      }),
    );
    expect(codes(await service.readSiteExhibit(them, site, other.id))).toEqual(["unknown_exhibit"]);
    ok(await service.sendSiteExhibitForReview(them, site, mine.id, {}));
    expect(await bell(as)).toContainEqual(["exhibits_to_review", "Harbour lights"]);
    expect(await bell(them)).toEqual([]);
    ok(await service.returnSiteExhibit(as, site, mine.id, { note: "Say more." }));
    expect(await bell(as)).toEqual([]);
    expect(await bell(them)).toEqual([["exhibit_sent_back", "Harbour lights"]]);
    // Thrown away, it takes its review and its editors with it.
    ok(await service.discardSiteExhibitDraft(as, site, mine.id));
    expect(await bell(them)).toEqual([]);
    expect((await service.listSitePages(them, site, {})).ok).toBe(false);
  });

  it("taken back while they save, isn't theirs to save any more", async () => {
    const mine = ok(await service.startSiteExhibit(as, site, "Harbour lights"));
    const volunteer = await folks.member(org, `volunteer-${String(count)}`);
    await writer.transaction((tx) =>
      addExhibitEditor(tx, org, site, mine.id, volunteer, folks.root),
    );
    let saving: Promise<Access | undefined> | undefined;
    await writer.transaction(async (tx) => {
      expect(await lockPersonForRoleChange(tx, volunteer)).toBe(true);
      expect(await removeExhibitEditor(tx, org, site, mine.id, volunteer)).toBe(true);
      saving = writer.transaction((q) => loadAccess(q, org, volunteer));
      saving.catch(() => undefined);
      // Until the save waits for this one.
      for (let i = 0; ; i++) {
        const [now] = await tx.rows<{ waiting: number }>(sql`
          SELECT count(*)::int AS waiting FROM pg_catalog.pg_locks
          WHERE NOT granted AND pg_catalog.pg_backend_pid() = ANY (pg_catalog.pg_blocking_pids(pid))`);
        if ((now?.waiting ?? 0) > 0) break;
        if (i > 200) throw new Error("The save never waited.");
        await new Promise((resolve) => setTimeout(resolve, 25));
      }
    });
    const access = await saving;
    expect(access).toBeDefined();
    expect(access?.exhibits).toBeUndefined();
  });
});

describe("undoing one of the site's changes (S-2800)", () => {
  const menus = { main: [{ label: "Home", link: { type: "home" } }], footer: [] };
  const undo = async (what: string, more: object = {}) =>
    service.discardSiteDesignDraft(as, site, { undo: what, ...more });
  const publish = () => service.publishSiteDesign(as, site);
  const live = async () => ok(await service.readSitePages(as, site)).pages;
  const drafts = async () => ok(await service.readSiteDesign(as, site));

  it("puts one page back as it is live, and leaves the other changes drafts", async () => {
    const [a, b] = [page("/a"), page("/b")];
    ok(await save({ pages: [a, b], versions: news(a, b) }));
    ok(await publish());
    ok(
      await save({
        pages: [
          { ...a, title: "New A" },
          { ...b, title: "New B" },
        ],
        versions: { [a.id]: 1, [b.id]: 1 },
      }),
    );
    ok(await service.saveSiteMenusDraft(as, site, menus, { expectedVersion: 0 }));
    const { tag } = await drafts();
    expect(ok(await undo(a.id, { expectedDraft: tag })).discarded).toEqual(["pages"]);
    expect((await read(a.id)).name).toBe("At /a");
    expect((await read(b.id)).name).toBe("New B");
    const now = await drafts();
    expect(now.pages).toMatchObject({ changed: 1, waiting: 0, listed: false });
    expect(now.menus).not.toBeNull();
    // What was seen before is no longer what would be published, or undone.
    expect(now.tag).not.toBe(tag);
    expect(codes(await undo(b.id, { expectedDraft: tag }))).toEqual(["version_conflict"]);
    expect(ok(await undo("menus")).discarded).toEqual(["menus"]);
    expect(codes(await undo("menus"))).toEqual(["nothing_to_undo"]);
    // With the last of them undone there is no draft left.
    ok(await undo(b.id));
    expect(await drafts()).toMatchObject({ tag: "d", pages: null, menus: null });
    expect((await live()).pages.map((p) => p.title).sort()).toEqual(["At /a", "At /b"]);
  });

  it("takes off a page never published, unless something still leads to it", async () => {
    const fresh = page("/fresh");
    ok(await save({ pages: [fresh], versions: news(fresh) }));
    ok(
      await service.saveSiteMenusDraft(
        as,
        site,
        { main: [{ label: "Fresh", link: { type: "page", pageId: fresh.id } }], footer: [] },
        { expectedVersion: 0 },
      ),
    );
    ok(await undo("menus"));
    const from = page("/from", {
      blocks: [
        {
          type: "links",
          items: [{ label: "Fresh page", link: { type: "page", pageId: fresh.id } }],
        },
      ],
    });
    ok(await save({ pages: [from], versions: news(from) }));
    expect(codes(await undo(fresh.id))).toEqual(["still_used"]);
    ok(await undo(from.id));
    ok(await undo(fresh.id));
    expect(codes(await service.readSitePage(as, site, fresh.id))).toEqual(["unknown_page"]);
    expect((await drafts()).pages).toBeNull();
  });

  it("never puts back a link to a page another change takes off", async () => {
    const to = page("/to");
    const link = {
      type: "links",
      items: [{ label: "Go there", link: { type: "page", pageId: to.id } }],
    };
    const from = page("/from", { blocks: [link] });
    ok(await save({ pages: [to, from], versions: news(to, from) }));
    ok(await publish());
    ok(await save({ pages: [{ ...from, blocks: to.blocks }], versions: { [from.id]: 1 } }));
    ok(await save({ remove: [to.id], versions: { [to.id]: 1 } }));
    expect(codes(await undo(from.id))).toEqual(["still_used"]);
    // The refusal changed nothing.
    expect((await drafts()).pages).toMatchObject({ changed: 2 });
    ok(await undo(to.id));
    ok(await undo(from.id));
    expect((await read(to.id)).removed).toBe(false);
    expect((await drafts()).pages).toBeNull();
  });

  it("shows a hidden built-in page again by itself", async () => {
    const a = page("/a");
    ok(await save({ pages: [a], hide: ["events"], versions: news(a) }));
    expect((await drafts()).pages).toMatchObject({ changed: 1, listed: true });
    ok(await undo("page_list"));
    expect((await drafts()).pages).toMatchObject({ changed: 1, listed: false });
    expect((await read(a.id)).drafted).toBe(true);
  });

  it("is nobody's but the site's managers', and never an exhibit's", async () => {
    const [main, one, own] = [page("/show"), page("/show/one"), page("/own")];
    const show = exhibit("Show", main.id, one.id);
    ok(
      await save({
        pages: [main, one, own],
        exhibits: [show],
        versions: news(main, one, own, show),
      }),
    );
    expect(codes(await undo(main.id))).toEqual(["nothing_to_undo"]);
    expect(codes(await undo(show.id))).toEqual(["nothing_to_undo"]);
    expect(codes(await undo("pages"))).toEqual(["nothing_to_undo"]);
    const cataloger = await folks.member(org, `undo-${String(count)}`);
    await grant(service, folks.root, org, { userId: cataloger, role: "cataloger", siteId: site });
    expect(
      codes(
        await service.discardSiteDesignDraft(
          { organizationId: org, actor: actorOf(cataloger) },
          site,
          { undo: own.id },
        ),
      ),
    ).toEqual(["unknown_site"]);
    expect((await read(own.id)).drafted).toBe(true);
  });
});
