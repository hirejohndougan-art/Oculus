// Copying a page and a whole exhibit (T-207n): an unpublished copy with
// addresses of its own, its links pointing within the copy, and nothing of
// the original changed. Every name is invented.
import { randomUUID } from "node:crypto";
import { afterAll, beforeAll, beforeEach, describe, expect, it } from "vitest";
import {
  newOrganizationId,
  type Exhibit,
  type OrganizationId,
  type SiteId,
  type SitePage,
} from "@oculus/core";
import {
  insertOrganization,
  migrate,
  openDatabase,
  readPublicSitePage,
  type Database,
} from "@oculus/db";
import { freshDatabase, type TestDatabase } from "../../db/src/test-database.fixtures.js";
import { createService, type RecordService, type ServiceResult } from "./service.js";
import { actorOf, grant, makeSite, people, type People } from "./people.fixtures.js";

let testDb: TestDatabase;
let db: Database;
let service: RecordService;
let folks: People;

function ok<T>(result: ServiceResult<T>): T {
  if (!result.ok) throw new Error(JSON.stringify(result.issues));
  return result.value;
}
const codes = (result: ServiceResult<unknown>) =>
  result.ok ? [] : result.issues.map((i) => i.code);

beforeAll(async () => {
  testDb = await freshDatabase();
  await migrate({ connectionString: testDb.url });
  db = openDatabase(testDb.url, { max: 4 });
  service = createService(db);
  const holding = newOrganizationId();
  await insertOrganization(db, { id: holding, name: "Invented Holding Society" });
  folks = await people(db, holding);
}, 120_000);
afterAll(async () => {
  await db.close();
  await testDb.drop();
});

let org: OrganizationId;
let site: SiteId;
let as: { organizationId: OrganizationId; actor: string };
let count = 0;

beforeEach(async () => {
  count += 1;
  org = newOrganizationId();
  await insertOrganization(db, { id: org, name: `Invented Society ${String(count)}` });
  site = await makeSite(service, folks.root, org, `Invented archive ${String(count)}`);
  const manager = await folks.member(org, `copies-${String(count)}`);
  await grant(service, folks.root, org, { userId: manager, role: "site_manager", siteId: site });
  as = { organizationId: org, actor: actorOf(manager) };
});

const to = (label: string, pageId: string) => ({ label, link: { type: "page", pageId } });
const links = (...items: object[]) => ({ type: "links", items });
const page = (address: string, title: string, ...blocks: object[]) => ({
  id: randomUUID() as string,
  title,
  address,
  blocks,
});
const save = async (changes: {
  pages?: readonly { id: string }[];
  exhibits?: readonly { id: string }[];
  globals?: readonly { id: string }[];
}) =>
  ok(
    await service.saveSitePageChanges(as, site, {
      ...changes,
      versions: Object.fromEntries(
        [...(changes.pages ?? []), ...(changes.exhibits ?? []), ...(changes.globals ?? [])].map(
          (p) => [p.id, 0],
        ),
      ),
    }),
  );
const read = async (id: string) => {
  const found = ok(await service.readSitePage(as, site, id));
  return { ...found, document: found.document as SitePage & Exhibit };
};
const live = (address: string) => readPublicSitePage(db, org, site, address);

describe("copying a page (T-207n)", () => {
  it("makes an unpublished one beside it, whose links to itself lead to the copy", async () => {
    const visit = page("/visit", "Visit us");
    const about = page("/about-lamps", "About lamps");
    const lamps = {
      ...about,
      blocks: [links(to("This page", about.id), to("Visit", visit.id))],
    };
    await save({ pages: [visit, lamps] });
    ok(await service.publishSiteDesign(as, site));
    const copy = ok(await service.copySitePage(as, site, about.id));
    expect(copy).toEqual({
      id: copy.id,
      title: "Copy of About lamps",
      address: "/about-lamps-copy",
      pages: 1,
    });
    const made = await read(copy.id);
    expect(made.document).toEqual({
      ...lamps,
      id: copy.id,
      title: "Copy of About lamps",
      address: "/about-lamps-copy",
      blocks: [links(to("This page", copy.id), to("Visit", visit.id))],
      draft: true,
    });
    expect(made).toMatchObject({ live: false, waiting: true });
    // The original is as it was, live and drafted.
    expect((await read(about.id)).document).toEqual(lamps);
    // Publishing the site leaves the copy out: it is marked as a draft.
    const later = page("/later", "Later");
    await save({ pages: [later] });
    ok(await service.publishSiteDesign(as, site));
    expect(await live("/later")).toBeDefined();
    expect(await live("/about-lamps-copy")).toBeUndefined();

    // Another copy, and a copy of the copy, each at an address of its own.
    expect(ok(await service.copySitePage(as, site, about.id)).address).toBe("/about-lamps-copy-2");
    expect(
      ok(await service.copySitePage(as, site, copy.id, { title: "Lamps, again" })),
    ).toMatchObject({ title: "Lamps, again", address: "/about-lamps-copy-copy" });
  });

  it("copies a page of an exhibit whose menu has all the links it can, without one (S-1925)", async () => {
    const [main, depot] = [page("/lines", "Lines"), page("/lines/depot", "Depot")];
    const menu = Array.from({ length: 10 }, (_, i) => ({
      ...to(`Part ${String(i)}`, main.id),
      children: Array.from({ length: 9 }, () => to("Depot", depot.id)),
    }));
    const exhibit = {
      id: randomUUID() as string,
      title: "Lines",
      coverPageId: main.id,
      pageIds: [depot.id],
      header: { blocks: [] },
      menu,
    };
    await save({ pages: [main, depot], exhibits: [exhibit] });
    const copy = ok(await service.copySitePage(as, site, depot.id));
    const { document } = await read(exhibit.id);
    expect(document.pageIds).toEqual([depot.id, copy.id]);
    expect(document.menu).toEqual(menu);
  });

  it("never takes an address a live page has, and copies the home page and long names", async () => {
    const home = page("/", "Home");
    const long = page(`/${"long".repeat(24)}ab`, "L".repeat(120));
    await save({ pages: [home, long, page("/taken-copy", "Taken"), page("/taken", "Original")] });
    ok(await service.publishSiteDesign(as, site));
    expect(ok(await service.copySitePage(as, site, home.id)).address).toBe("/home-copy");
    const copy = ok(await service.copySitePage(as, site, long.id));
    expect(copy.address).toHaveLength(100);
    expect(copy.address).toMatch(/-copy$/);
    expect(copy.title).toHaveLength(120);
    const listed = ok(await service.listSitePages(as, site, { kind: "page", find: "taken" }));
    const [moved, original] = ["/taken-copy", "/taken"].map((address) =>
      listed.parts.find((p) => p.address === address),
    );
    // Moved in the draft, but visitors still find it at its old address.
    const { document, version } = await read(moved?.id ?? "");
    ok(
      await service.saveSitePageChanges(as, site, {
        pages: [{ ...document, address: "/moved" }],
        versions: { [moved?.id ?? ""]: version },
      }),
    );
    expect(ok(await service.copySitePage(as, site, original?.id ?? "")).address).toBe(
      "/taken-copy-2",
    );
  });

  it("puts a copy of an exhibit's page in the exhibit, after it, with a link in its menu", async () => {
    const main = page("/exhibits/rails", "Rails");
    const [one, two] = [page("/one", "One"), page("/two", "Two")];
    const exhibit = {
      id: randomUUID() as string,
      title: "Rails",
      coverPageId: main.id,
      pageIds: [one.id, two.id],
      menu: [to("One", one.id)],
    };
    await save({ pages: [main, one, two], exhibits: [exhibit] });
    const copy = ok(await service.copySitePage(as, site, one.id));
    expect(copy).toMatchObject({ address: "/exhibits/rails/one-copy", exhibitId: exhibit.id });
    const now = (await read(exhibit.id)).document;
    expect(now.pageIds).toEqual([one.id, copy.id, two.id]);
    expect(now.menu).toEqual([to("One", one.id), to("Copy of One", copy.id)]);
    // Its main page's copy is one more of its pages.
    const cover = ok(await service.copySitePage(as, site, main.id));
    expect(cover.address).toBe("/exhibits/rails/rails-copy");
    expect((await read(exhibit.id)).document).toMatchObject({
      coverPageId: main.id,
      pageIds: [cover.id, one.id, copy.id, two.id],
    });
  });
});

describe("copying an exhibit (T-207n)", () => {
  it("copies its header, menus and pages, every link among them within the copy", async () => {
    const visit = page("/visit", "Visit us");
    const block = {
      id: randomUUID() as string,
      name: "Hours",
      blocks: [{ type: "heading", level: 2, text: "Open daily" }],
    };
    const [main, depot, line] = [
      page("/exhibits/rails", "Rails"),
      page("/exhibits/rails/depot", "The depot"),
      page("/exhibits/rails/yards/line", "The line"),
    ];
    main.blocks = [links(to("Depot", depot.id), to("Visit", visit.id))];
    depot.blocks = [
      links(to("Back", main.id), to("Line", line.id)),
      { type: "global", globalId: block.id },
    ];
    line.blocks = [links(to("This line", line.id))];
    const exhibit = {
      id: randomUUID() as string,
      title: "Rails",
      coverPageId: main.id,
      pageIds: [depot.id, line.id],
      summary: "How an invented railroad came to town.",
      opensOn: "2026-01-02",
      closesOn: "2199-03-04",
      menu: [{ ...to("Start", main.id), children: [to("Depot", depot.id)] }, to("Visit", visit.id)],
      more: [{ id: "mabcdefgh123", name: "Rail links", items: [to("The line", line.id)] }],
    };
    await save({ pages: [visit, main, depot, line], exhibits: [exhibit], globals: [block] });
    ok(await service.publishSiteDesign(as, site));
    ok(await service.publishSiteExhibit(as, site, exhibit.id));
    const before = await Promise.all(
      [exhibit.id, main.id, depot.id, line.id].map(async (id) => (await read(id)).document),
    );

    const copy = ok(await service.copySiteExhibit(as, site, exhibit.id));
    expect(copy).toEqual({
      id: copy.id,
      title: "Copy of Rails",
      address: "/exhibits/rails-copy",
      pages: 3,
    });
    const made = (await read(copy.id)).document;
    const [newDepot = "", newLine = ""] = made.pageIds;
    const newMain = made.coverPageId;
    const old = [exhibit.id, main.id, depot.id, line.id];
    expect(new Set([copy.id, newMain, newDepot, newLine, ...old]).size).toBe(8);
    expect(made).toMatchObject({
      title: "Copy of Rails",
      summary: exhibit.summary,
      opensOn: "2026-01-02",
      closesOn: "2199-03-04",
      menu: [{ ...to("Start", newMain), children: [to("Depot", newDepot)] }, to("Visit", visit.id)],
      more: [{ id: "mabcdefgh123", name: "Rail links", items: [to("The line", newLine)] }],
    });
    expect((await read(newMain)).document).toMatchObject({
      title: "Copy of Rails",
      address: "/exhibits/rails-copy",
      blocks: [links(to("Depot", newDepot), to("Visit", visit.id))],
    });
    expect((await read(newDepot)).document).toMatchObject({
      title: "The depot",
      address: "/exhibits/rails-copy/depot",
      blocks: [
        links(to("Back", newMain), to("Line", newLine)),
        { type: "global", globalId: block.id },
      ],
    });
    expect((await read(newLine)).document).toMatchObject({
      address: "/exhibits/rails-copy/yards/line",
      blocks: [links(to("This line", newLine))],
    });
    // Nothing of the copy names anything of the original's.
    const all = await Promise.all([copy.id, newMain, newDepot, newLine].map((id) => read(id)));
    for (const id of old) expect(JSON.stringify(all)).not.toContain(id);

    // The original is as it was, and visitors see nothing of the copy until it is published by itself.
    expect(
      await Promise.all(
        [exhibit.id, main.id, depot.id, line.id].map(async (id) => (await read(id)).document),
      ),
    ).toEqual(before);
    expect(await live("/exhibits/rails-copy")).toBeUndefined();
    expect(ok(await service.readSiteExhibit(as, site, copy.id))).toMatchObject({ live: false });
    ok(
      await service.publishSiteExhibit(as, site, copy.id, {
        confirm: await warnings(copy.id),
      }),
    );
    expect(await live("/exhibits/rails-copy/yards/line")).toBeDefined();
    expect(await live("/exhibits/rails/yards/line")).toBeDefined();
    // Again: at the next free address.
    expect(
      ok(await service.copySiteExhibit(as, site, exhibit.id, { title: "Rails, 2027" })),
    ).toMatchObject({ title: "Rails, 2027", address: "/exhibits/rails-copy-2" });
  });

  /** What publishing would warn of, accepted: a copy's pages have the originals' titles. */
  async function warnings(id: string) {
    const refused = await service.publishSiteExhibit(as, site, id);
    if (refused.ok) throw new Error("published without a warning");
    return refused.issues.flatMap((i) =>
      i.code === "needs_confirmation" ? [{ code: i.path[1], key: i.path[2] }] : [],
    );
  }

  it("shortens the addresses its longer main page leaves no room for, none twice (S-1459)", async () => {
    const main = page("/exhibits/rails", "Rails");
    const full = (end: string) => `/exhibits/rails/${"y".repeat(84 - end.length)}${end}`;
    const pages = ["-aa", "-ab"].map((end) => page(full(end), `Page ${end}`));
    expect(pages.map((p) => p.address.length)).toEqual([100, 100]);
    const exhibit = {
      id: randomUUID() as string,
      title: "Rails",
      coverPageId: main.id,
      pageIds: pages.map((p) => p.id),
    };
    await save({ pages: [main, ...pages], exhibits: [exhibit] });
    const copy = ok(await service.copySiteExhibit(as, site, exhibit.id));
    expect(copy).toMatchObject({ address: "/exhibits/rails-copy", pages: 3 });
    const made = (await read(copy.id)).document;
    const at = await Promise.all(made.pageIds.map(async (id) => (await read(id)).address ?? ""));
    expect(new Set(at).size).toBe(2);
    for (const address of at) {
      expect(address).toMatch(/^\/exhibits\/rails-copy\/y{40,}/);
      expect(address.length).toBeLessThanOrEqual(100);
    }
    // One whose main page's own address is about as long as can be.
    const long = page(`/exhibits/${"z".repeat(87)}`, "Long");
    const under = page(`${long.address}/a`, "A");
    const other = {
      ...{ id: randomUUID() as string, title: "Long" },
      ...{ coverPageId: long.id, pageIds: [under.id] },
    };
    await save({ pages: [long, under], exhibits: [other] });
    expect(ok(await service.copySiteExhibit(as, site, other.id)).address).toHaveLength(80);
  });

  it("is for those who may change the site's design, and for what is there", async () => {
    const main = page("/exhibits/quiet", "Quiet");
    const room = page("/exhibits/quiet/room", "Room");
    const id = randomUUID() as string;
    await save({
      pages: [main, room],
      exhibits: [
        { id, title: "Quiet", coverPageId: main.id, pageIds: [room.id] } as { id: string },
      ],
    });
    const cataloger = await folks.member(org, `cataloger-${String(count)}`);
    await grant(service, folks.root, org, { userId: cataloger, role: "cataloger", siteId: site });
    const other = { organizationId: org, actor: actorOf(cataloger) };
    expect(codes(await service.copySitePage(other, site, room.id))).toEqual(["unknown_site"]);
    expect(codes(await service.copySiteExhibit(other, site, id))).toEqual(["unknown_site"]);
    // Neither is the other, and neither is a word.
    for (const wrong of [id, randomUUID(), "about"])
      expect(codes(await service.copySitePage(as, site, wrong))).toEqual(["unknown_page"]);
    for (const wrong of [main.id, randomUUID(), "about"])
      expect(codes(await service.copySiteExhibit(as, site, wrong))).toEqual(["unknown_exhibit"]);
    expect(codes(await service.copySitePage(as, site, room.id, { title: 7 }))).toEqual([
      "invalid_option",
    ]);
    expect(codes(await service.copySitePage(as, site, room.id, { title: "  " }))).not.toEqual([]);
    expect(ok(await service.listSitePages(as, site, { kind: "page" })).total).toBe(2);
  });
});
