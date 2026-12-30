// Saving and publishing some of a site's pages (T-208a, D-1030): only what
// changed is read and checked, no one's change is written over unseen, two
// pages never share an address, nothing still used is taken off, and a
// publish makes all of it live or none. Every name is invented.
import { randomUUID } from "node:crypto";
import { afterAll, beforeAll, beforeEach, describe, expect, it } from "vitest";
import { newOrganizationId, type Issue, type OrganizationId, type SiteId } from "@oculus/core";
import {
  grantWriterRole,
  insertOrganization,
  migrate,
  openDatabase,
  sql,
  type Database,
  type Queryable,
} from "@oculus/db";
import {
  freshDatabase,
  testServerUrl,
  type TestDatabase,
} from "../../db/src/test-database.fixtures.js";
import { tamperPart } from "../../db/src/site-page-parts.fixtures.js";
import { createService, type RecordService, type ServiceResult } from "./service.js";
import { actorOf, grant, makeSite, people, type People } from "./people.fixtures.js";

let testDb: TestDatabase;
let owner: Database;
let writer: Database;
let service: RecordService;
let folks: People;
const role = `oculus_t208a_writer_${randomUUID().slice(0, 8)}`;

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
  const manager = await folks.member(org, `pages-${String(count)}`);
  await grant(service, folks.root, org, { userId: manager, role: "site_manager", siteId: site });
  as = { organizationId: org, actor: actorOf(manager) };
});

const text = (words: string) => ({ type: "text", paragraphs: [words] });
const page = (address: string, blocks: readonly unknown[] = [text(`Words at ${address}.`)]) => ({
  id: randomUUID() as string,
  title: `At ${address}`,
  address,
  blocks,
});
const linkTo = (pageId: string) => ({
  type: "links",
  items: [{ label: "Read on", link: { type: "page", pageId } }],
});
const news = (...parts: readonly { readonly id: string }[]) =>
  Object.fromEntries(parts.map((p) => [p.id, 0]));
const save = (changes: unknown) => service.saveSitePageChanges(as, site, changes);
const publish = () => service.publishSiteDesign(as, site);
const publishExhibit = (id: string) => service.publishSiteExhibit(as, site, id);
const live = async () => ok(await service.readSitePages(as, site)).pages;
const drafted = async () => ok(await service.readSiteDesignDraft(as, site)).pages?.pages;

describe("saving some of a site's pages (T-208a)", () => {
  it("saves one page without the others, each with its own version", async () => {
    const [a, b] = [page("/a"), page("/b")];
    const first = ok(await save({ pages: [a, b], versions: news(a, b) }));
    expect(first.versions).toEqual({ [a.id]: 1, [b.id]: 1 });
    const again = ok(await save({ pages: [{ ...a, title: "Renamed" }], versions: { [a.id]: 1 } }));
    expect(again.versions).toEqual({ [a.id]: 2 });
    expect(again.draft?.version).toBe(2);
    expect((await drafted())?.pages.map((p) => p.title)).toEqual(["Renamed", "At /b"]);
    // Saved as it is already: nothing changed, so no version either.
    expect(ok(await save({ pages: [b], versions: { [b.id]: 1 } })).versions).toEqual({ [b.id]: 1 });
  });

  it("refuses a page where visitors would always get Oculus's own instead (S-1928)", async () => {
    const [books, about] = [page("/books"), page("/about-us")];
    expect(issuesOf(await save({ pages: [about, books], versions: news(about, books) }))).toEqual([
      expect.objectContaining({ code: "reserved_address", path: ["pages", "pages", 1, "address"] }),
    ]);
    expect(
      issuesOf(
        await service.saveSitePagesDraft(as, site, { pages: [books] }, { expectedVersion: 0 }),
      ),
    ).toEqual([
      expect.objectContaining({ code: "reserved_address", path: ["pages", "pages", 0, "address"] }),
    ]);
    expect(await drafted()).toBeUndefined();
  });

  it("never writes over a change someone else made, and lets two people save two pages", async () => {
    const [a, b] = [page("/a"), page("/b")];
    ok(await save({ pages: [a, b], versions: news(a, b) }));
    ok(await publish());
    // Both read the live pages; the first saves /a.
    ok(await save({ pages: [{ ...a, title: "Mine" }], versions: { [a.id]: 1 } }));
    const theirs = await save({ pages: [{ ...a, title: "Theirs" }], versions: { [a.id]: 1 } });
    expect(codes(theirs)).toEqual(["version_conflict"]);
    expect(issuesOf(theirs)[0]?.path).toEqual(["versions", a.id]);
    expect(issuesOf(theirs)[0]?.message).toContain('"Mine"');
    expect(codes(await save({ remove: [a.id], versions: { [a.id]: 1 } }))).toEqual([
      "version_conflict",
    ]);
    // The other page is nobody's business but its own.
    ok(await save({ pages: [{ ...b, title: "Theirs" }], versions: { [b.id]: 1 } }));
    expect((await drafted())?.pages.map((p) => p.title)).toEqual(["Mine", "Theirs"]);
    // One conflict and nothing of the save is kept.
    const c = page("/c");
    expect(
      codes(
        await save({ pages: [c, { ...a, title: "Over" }], versions: { ...news(c), [a.id]: 1 } }),
      ),
    ).toEqual(["version_conflict"]);
    expect((await drafted())?.pages).toHaveLength(2);
  });

  it("takes back a manager's mark until the page is published with it (S-1030)", async () => {
    const words = (id: string) => ({
      id,
      elType: "widget",
      widgetType: "text-editor",
      settings: { editor: [{ type: "paragraph", runs: [{ text: "Invented words." }] }] },
    });
    const box = { id: "box0001", elType: "container", settings: {} };
    const about = {
      ...page("/about", []),
      blueprint: { v: 1, elements: [{ ...box, elements: [words("texta01"), words("textb01")] }] },
    };
    const marked = { ...about, locks: [{ id: "texta01", name: "About text" }] };
    let version = 0;
    const put = async (next: object) => {
      const saved = await save({ pages: [next], versions: { [about.id]: version } });
      if (saved.ok) version = saved.value.versions[about.id] ?? version;
      return codes(saved);
    };
    expect(await put(about)).toEqual([]);
    ok(await publish());
    // One page at a time, as the page editor saves.
    expect(await put(marked)).toEqual([]);
    expect(await put(about)).toEqual([]);
    expect(await put(marked)).toEqual([]);
    // All of them at once, as the older route does.
    const whole = async (pages: object[]) => {
      const expectedVersion = ok(await service.readSiteDesignDraft(as, site)).pages?.version ?? 0;
      return codes(await service.saveSitePagesDraft(as, site, { pages }, { expectedVersion }));
    };
    expect(await whole([about])).toEqual([]);
    expect(await whole([marked])).toEqual([]);
    ok(await publish());
    // Visitors have it now: it stays, whichever way it is saved.
    expect(await whole([about])).toEqual(["locked_element"]);
    const [now] = (await live()).pages;
    expect(now?.locks).toEqual(marked.locks);
    version = ok(await service.readSitePage(as, site, about.id)).version;
    expect(await put(about)).toEqual(["locked_element"]);
  });

  it("asks which version each was read at", async () => {
    const a = page("/a");
    for (const changes of [
      { pages: [a] },
      { pages: [a], versions: { [a.id]: "0" } },
      { remove: [a.id], versions: {} },
      { pages: [a], versions: news(a), more: true },
      {},
    ]) {
      expect(codes(await save(changes))).toEqual(["invalid_request"]);
    }
  });

  it("a publish that names the draft it saw stops when a page was saved since", async () => {
    const [a, b] = [page("/a"), page("/b")];
    ok(await save({ pages: [a], versions: news(a) }));
    const { tag } = ok(await service.readSiteDesignDraft(as, site));
    ok(await save({ pages: [b], versions: news(b) }));
    expect(codes(await service.publishSiteDesign(as, site, { expectedDraft: tag }))).toEqual([
      "version_conflict",
    ]);
    expect((await live()).pages).toEqual([]);
  });

  it("gives one put back a version it never had, so an old screen can't match it (S-1938)", async () => {
    const [a, b] = [page("/a"), page("/b")];
    const versionOf = async (id: string) => ok(await service.readSitePage(as, site, id)).version;
    const old = (id: string, title: string) =>
      save({ pages: [{ ...(id === a.id ? a : b), title }], versions: { [id]: 1 } });
    ok(await save({ pages: [a, b], versions: news(a, b) }));
    // Never published, thrown away with the draft, and put back.
    ok(await service.discardSiteDesignDraft(as, site));
    const back = ok(await save({ pages: [{ ...a, title: "Put back" }], versions: news(a) }));
    expect(back.versions).toEqual({ [a.id]: 2 });
    expect(codes(await old(a.id, "From an old screen"))).toEqual(["version_conflict"]);
    // Published, taken off, and put back.
    ok(await save({ pages: [b], versions: news(b) }));
    ok(await publish());
    ok(await save({ remove: [b.id], versions: { [b.id]: await versionOf(b.id) } }));
    ok(await publish());
    const again = ok(await save({ pages: [{ ...b, title: "Put back" }], versions: news(b) }));
    expect(again.versions).toEqual({ [b.id]: 4 });
    for (const read of [1, 2, 3]) {
      const late = await save({ pages: [b], versions: { [b.id]: read } });
      expect(codes(late)).toEqual(["version_conflict"]);
    }
    // Whoever reads it now saves it, and a new page still starts at 1.
    ok(await save({ pages: [{ ...b, title: "Read again" }], versions: { [b.id]: 4 } }));
    const c = page("/c");
    expect(ok(await save({ pages: [c], versions: news(c) })).versions).toEqual({ [c.id]: 1 });
    expect((await drafted())?.pages.map((p) => p.title).sort()).toEqual([
      "At /c",
      "Put back",
      "Read again",
    ]);
  });

  it("publishes no exhibit put back since by the tag of the one before (S-1938)", async () => {
    const [a, b] = [page("/tides"), page("/tides/high")];
    const tides = {
      id: randomUUID() as string,
      title: "Tides",
      coverPageId: a.id,
      pageIds: [b.id],
    };
    const whole = { pages: [a, b], versions: news(a, b, tides) };
    ok(await save({ ...whole, exhibits: [tides] }));
    const { tag } = ok(await service.readSiteExhibit(as, site, tides.id));
    const all = [tides.id, a.id, b.id];
    ok(await save({ remove: all, versions: Object.fromEntries(all.map((id) => [id, 1])) }));
    ok(await save({ ...whole, exhibits: [{ ...tides, title: "Not looked at" }] }));
    expect(
      codes(await service.publishSiteExhibit(as, site, tides.id, { expectedDraft: tag })),
    ).toEqual(["version_conflict"]);
    expect((await live()).exhibits ?? []).toEqual([]);
    const now = ok(await service.readSiteExhibit(as, site, tides.id));
    ok(await service.publishSiteExhibit(as, site, tides.id, { expectedDraft: now.tag }));
  });

  it("keeps an address one page's, over live and draft, and lets two swap", async () => {
    const [a, b] = [page("/a"), page("/b")];
    ok(await save({ pages: [a], versions: news(a) }));
    ok(await publish());
    ok(await save({ pages: [b], versions: news(b) }));
    for (const address of ["/a", "/b"]) {
      const c = page(address);
      const refused = await save({ pages: [c], versions: news(c) });
      expect(codes(refused)).toEqual(["duplicate_address"]);
      expect(issuesOf(refused)[0]?.path).toEqual(["pages", "pages", 0, "address"]);
    }
    ok(await publish());
    ok(
      await save({
        pages: [
          { ...a, address: "/b" },
          { ...b, address: "/a" },
        ],
        versions: { [a.id]: 1, [b.id]: 1 },
      }),
    );
    ok(await publish());
    expect((await live()).pages.map((p) => [p.id, p.address])).toEqual([
      [a.id, "/b"],
      [b.id, "/a"],
    ]);
    // A new page may take the address of one taken off in the same save.
    const c = { ...page("/a"), title: "In its place" };
    ok(await save({ pages: [c], remove: [b.id], versions: { ...news(c), [b.id]: 2 } }));
    ok(await publish());
    expect((await live()).pages.map((p) => p.id)).toEqual([a.id, c.id]);
  });

  it("two people's pages never clash on one address, saved at once", async () => {
    const pages = Array.from({ length: 6 }, () => page("/same"));
    const results = await Promise.all(pages.map((p) => save({ pages: [p], versions: news(p) })));
    expect(results.filter((r) => r.ok)).toHaveLength(1);
    expect(new Set(results.flatMap(codes))).toEqual(new Set(["duplicate_address"]));
  });

  it("links only to pages that are there, and takes off none that is used", async () => {
    const [a, b] = [page("/a"), page("/b")];
    const note = { id: randomUUID() as string, name: "Note", blocks: [linkTo(a.id)] };
    const withLink = { ...b, blocks: [linkTo(a.id), { type: "global", globalId: note.id }] };
    expect(codes(await save({ pages: [withLink], versions: news(b) }))).toEqual([
      "unknown_page",
      "unknown_global",
    ]);
    ok(await save({ pages: [a, withLink], globals: [note], versions: news(a, b, note) }));
    const used = await save({ remove: [a.id, note.id], versions: { [a.id]: 1, [note.id]: 1 } });
    expect(new Set(codes(used))).toEqual(new Set(["still_used"]));
    expect(
      issuesOf(used)
        .map((i) => i.message)
        .join(" "),
    ).toContain('"At /b" still uses it');
    // With what uses it changed in the same save, it goes.
    ok(
      await save({
        pages: [{ ...b, blocks: [] }],
        remove: [a.id, note.id],
        versions: { [a.id]: 1, [b.id]: 1, [note.id]: 1 },
      }),
    );
    expect(await drafted()).toEqual({ pages: [{ ...b, blocks: [] }] });
    // Gone: a link to it is one to nowhere.
    const c = { ...page("/c"), blocks: [linkTo(a.id)] };
    expect(codes(await save({ pages: [c], versions: news(c) }))).toEqual(["unknown_page"]);
  });

  it("puts a page in one exhibit, in order, without touching the page", async () => {
    const [a, b, c] = [page("/a"), page("/b"), page("/c")];
    const exhibit = (title: string, coverPageId: string, ...pageIds: string[]) => ({
      id: randomUUID() as string,
      title,
      coverPageId,
      pageIds,
    });
    const tides = exhibit("Tides", a.id, b.id, c.id);
    ok(await save({ pages: [a, b, c], exhibits: [tides], versions: news(a, b, c, tides) }));
    ok(await publishExhibit(tides.id));
    const lamps = exhibit("Lamps", c.id, b.id);
    const refused = await save({ exhibits: [lamps], versions: news(lamps) });
    expect(codes(refused)).toEqual(["page_in_two_exhibits", "page_in_two_exhibits"]);
    expect(issuesOf(refused)[0]?.path).toEqual(["pages", "exhibits", 0, "coverPageId"]);
    // A page of an exhibit can't be taken off under it.
    expect(codes(await save({ remove: [b.id], versions: { [b.id]: 1 } }))).toEqual(["still_used"]);
    // Another order is a change of the exhibit alone.
    const turned = { ...tides, pageIds: [c.id, b.id] };
    expect(ok(await save({ exhibits: [turned], versions: { [tides.id]: 1 } })).versions).toEqual({
      [tides.id]: 2,
    });
    expect((await live()).exhibits).toMatchObject([tides]);
    ok(await publishExhibit(tides.id));
    expect((await live()).exhibits).toMatchObject([turned]);
    // Turned back, it is as it is live again: there is nothing of it to publish.
    ok(await save({ exhibits: [tides], versions: { [tides.id]: 2 } }));
    ok(await save({ exhibits: [turned], versions: { [tides.id]: 3 } }));
    expect(codes(await publishExhibit(tides.id))).toEqual(["nothing_to_publish"]);
    // None of it was ever the site's own draft (T-207b).
    expect(ok(await service.discardSiteDesignDraft(as, site)).discarded).toEqual([]);
    expect((await live()).exhibits).toMatchObject([turned]);
  });

  it("hides and shows standard pages one by one, whatever another person hides", async () => {
    ok(await save({ hide: ["news"], versions: {} }));
    ok(await save({ hide: ["books"], versions: {} }));
    expect((await drafted())?.hidden).toEqual(["news", "books"]);
    ok(await save({ show: ["news"], versions: {} }));
    ok(await publish());
    expect((await live()).hidden).toEqual(["books"]);
    // A page saved later leaves that as it is.
    const a = page("/a");
    ok(await save({ pages: [a], versions: news(a) }));
    ok(await publish());
    expect((await live()).hidden).toEqual(["books"]);
    expect(codes(await save({ hide: ["about"], versions: {} }))).toEqual(["always_shown"]);
  });

  it("keeps a site's standard pages and refuses a record or picture that isn't here", async () => {
    const about = page("/about");
    ok(await save({ pages: [about], versions: news(about) }));
    ok(await publish());
    expect(codes(await save({ remove: [about.id], versions: { [about.id]: 1 } }))).toEqual([
      "standard_page",
    ]);
    expect(
      codes(await save({ pages: [{ ...about, address: "/us" }], versions: { [about.id]: 1 } })),
    ).toEqual(["standard_page"]);
    const other = randomUUID();
    const built = {
      ...page("/built", []),
      blueprint: {
        v: 1,
        elements: [
          {
            id: "aaaaaa1",
            elType: "container",
            settings: {},
            elements: [
              {
                id: "aaaaaa2",
                elType: "widget",
                widgetType: "oculus-block",
                settings: { block: { type: "tree", recordId: other } },
              },
            ],
          },
        ],
      },
    };
    const refused = await save({ pages: [built], versions: news(built) });
    expect(codes(refused)).toEqual(["unknown_record"]);
    expect(issuesOf(refused)[0]?.message).toContain("At /built");
  });

  it("refuses a picture that isn't the site's in a global block, as on a page (F44)", async () => {
    const picture = { type: "media", mediaId: randomUUID(), description: "An invented quay" };
    const [on, block] = [
      page("/on", [picture]),
      { id: randomUUID() as string, name: "Quay", blocks: [text("Words."), picture] },
    ];
    const at = async (changes: unknown) =>
      issuesOf(await save(changes)).map((i) => [i.code, i.path.join("/")]);
    expect(await at({ pages: [on], versions: news(on) })).toEqual([
      ["unknown_media", "pages/pages/0/blocks/0/mediaId"],
    ]);
    expect(await at({ globals: [block], versions: news(block) })).toEqual([
      ["unknown_media", "pages/globals/0/blocks/1/mediaId"],
    ]);
  });

  it("refuses to take off what isn't an ID as any other change it can't read (F44)", async () => {
    expect(codes(await save({ remove: ["about"], versions: { about: 0 } }))).toEqual([
      "invalid_request",
    ]);
  });

  it("refuses a page too heavy to open, and one that already was from growing (T-208d)", async () => {
    const lines = (count: number) => ({
      type: "text",
      paragraphs: Array.from({ length: count }, () => "x".repeat(5000)),
    });
    const big = page("/big", [lines(50), lines(49)]);
    ok(await save({ pages: [big], versions: news(big) }));
    const heavier = { ...big, blocks: [lines(50), lines(50), lines(1)] };
    const refused = await save({ pages: [heavier], versions: { [big.id]: 1 } });
    expect(codes(refused)).toEqual(["too_heavy"]);
    expect(issuesOf(refused)[0]).toMatchObject({
      path: ["pages", "pages", 0],
      message:
        '"At /big" holds too much to open well (506 KB, and one can hold 500 KB). Move some of it to another page.',
    });
    // One from before this rule: still saved as long as it doesn't grow.
    await owner.execute(sql`
      UPDATE public.site_page_parts SET draft = ${JSON.stringify(heavier)}::jsonb, version = 2
      WHERE site_id = ${site}::uuid AND id = ${big.id}::uuid`);
    const smaller = { ...big, title: "Big", blocks: [lines(50), lines(50)], address: "/big" };
    ok(await save({ pages: [{ ...heavier, title: "At /BIG" }], versions: { [big.id]: 2 } }));
    ok(await save({ pages: [smaller], versions: { [big.id]: 3 } }));
  });

  it("names only the first uses of a global block that is on many pages (T-208d)", async () => {
    const note = { id: randomUUID() as string, name: "Note", blocks: [text("Closed.")] };
    ok(await save({ globals: [note], versions: news(note) }));
    const placing = Array.from({ length: 230 }, (_, n) =>
      page(`/n-${String(n)}`, [{ type: "global", globalId: note.id }]),
    );
    for (let n = 0; n < placing.length; n += 115) {
      const some = placing.slice(n, n + 115);
      ok(await save({ pages: some, versions: news(...some) }));
    }
    const refused = await save({ remove: [note.id], versions: { [note.id]: 1 } });
    expect(new Set(codes(refused))).toEqual(new Set(["still_used"]));
    expect(issuesOf(refused).length).toBeGreaterThanOrEqual(20);
    expect(issuesOf(refused).length).toBeLessThanOrEqual(100);
  });

  it("is for the site's managers", async () => {
    const outsider = await folks.member(org, `outsider-${String(count)}`);
    const a = page("/a");
    const result = await service.saveSitePageChanges(
      { organizationId: org, actor: actorOf(outsider) },
      site,
      { pages: [a], versions: news(a) },
    );
    expect(result.ok).toBe(false);
    expect(await drafted()).toBeUndefined();
  });
});

describe("publishing what changed (T-208a)", () => {
  it("makes all of it live, or none", async () => {
    const [a, b] = [page("/a"), page("/b")];
    ok(await save({ pages: [a], versions: news(a) }));
    ok(await publish());
    ok(
      await save({
        pages: [{ ...a, title: "Newer" }, b],
        versions: { [a.id]: 1, [b.id]: 0 },
      }),
    );
    // The second page is spoiled in the database, past every check.
    await owner.execute(sql`
      UPDATE public.site_page_parts
      SET draft = draft || '{"blocks": [{"type": "script"}]}'::jsonb, version = version + 1
      WHERE site_id = ${site}::uuid AND id = ${b.id}::uuid`);
    expect((await publish()).ok).toBe(false);
    expect((await live()).pages.map((p) => p.title)).toEqual(["At /a"]);
    ok(await save({ pages: [b], versions: { [b.id]: 2 } }));
    ok(await publish());
    expect((await live()).pages.map((p) => p.title)).toEqual(["Newer", "At /b"]);
  });

  it("reads and checks only what changed: a page spoiled elsewhere holds nothing up", async () => {
    const [a, b] = [page("/a"), page("/b")];
    ok(await save({ pages: [a, b], versions: news(a, b) }));
    ok(await publish());
    await tamperPart(owner, site, b.id, "{blocks}", [{ type: "script" }]);
    ok(await save({ pages: [{ ...a, title: "Newer" }], versions: { [a.id]: 1 } }));
    expect(ok(await publish()).published).toEqual(["pages"]);
  });

  it("asks about the warnings of the pages published, not those of every page", async () => {
    const vague = { type: "links", items: [{ label: "Click here", link: { type: "home" } }] };
    const [a, b] = [page("/a", [vague]), page("/b")];
    ok(await save({ pages: [a], versions: news(a) }));
    const asked = await publish();
    expect(codes(asked)).toEqual(["needs_confirmation"]);
    const confirm = issuesOf(asked).map((i) => ({ code: i.path[1], key: i.path[2] }));
    ok(await service.publishSiteDesign(as, site, { confirm }));
    ok(await save({ pages: [b], versions: news(b) }));
    ok(await publish());
    // One that takes another live page's title is asked about, as before.
    const c = { ...page("/c"), title: "AT /B" };
    ok(await save({ pages: [c], versions: news(c) }));
    expect(issuesOf(await publish()).map((i) => i.path[1])).toEqual(["page_title_duplicate"]);
  });

  it("publishes heavy pages together, each held to its own size and not to one for all (T-208d)", async () => {
    // 60 pages of about 48,000 characters: more than one page may ever hold, together.
    const words = "Invented words. ".repeat(300).trim();
    const heavy = Array.from({ length: 60 }, (_, n) =>
      page(
        `/heavy-${String(n)}`,
        Array.from({ length: 10 }, () => text(words)),
      ),
    );
    for (let n = 0; n < heavy.length; n += 20) {
      const some = heavy.slice(n, n + 20);
      ok(await save({ pages: some, versions: news(...some) }));
    }
    ok(await publish());
    expect((await live()).pages).toHaveLength(60);
  });

  it("asks about hundreds of warnings one by one and the rest as one, which is exactly those (T-208d)", async () => {
    const vague = {
      type: "links",
      items: Array.from({ length: 12 }, () => ({ label: "Click here", link: { type: "home" } })),
    };
    const pages = Array.from({ length: 50 }, (_, n) => page(`/v-${String(n)}`, [vague]));
    ok(await save({ pages, versions: news(...pages) }));
    const asked = await publish();
    expect(issuesOf(asked)).toHaveLength(501);
    const last = issuesOf(asked).at(-1);
    expect(last?.path[1]).toBe("more_warnings");
    expect(last?.message).toMatch(/^And \d+ more warnings like these/);
    const confirm = issuesOf(asked).map((i) => ({ code: i.path[1], key: i.path[2] }));
    // Without the last, or once one of those it stands for has changed, it is asked again.
    expect((await service.publishSiteDesign(as, site, { confirm: confirm.slice(0, 500) })).ok).toBe(
      false,
    );
    const changed = { ...pages.at(-1), blocks: [vague, vague] };
    ok(await save({ pages: [changed], versions: { [pages.at(-1)?.id ?? ""]: 1 } }));
    const again = await service.publishSiteDesign(as, site, { confirm });
    expect(issuesOf(again)).toHaveLength(501);
    const now = issuesOf(again).map((i) => ({ code: i.path[1], key: i.path[2] }));
    ok(await service.publishSiteDesign(as, site, { confirm: now }));
  });

  it("leaves pages marked as drafts behind", async () => {
    const [a, b] = [page("/a"), page("/b")];
    ok(await save({ pages: [a, { ...b, draft: true }], versions: news(a, b) }));
    ok(await publish());
    expect((await live()).pages.map((p) => p.id)).toEqual([a.id]);
    // Nothing but drafts left: there is nothing to publish.
    expect(codes(await publish())).toEqual(["nothing_to_publish"]);
    ok(await save({ pages: [b], versions: { [b.id]: 1 } }));
    ok(await publish());
    // A live page made a draft again leaves the site, and what links to it says so first.
    ok(await save({ pages: [{ ...a, blocks: [linkTo(b.id)] }], versions: { [a.id]: 1 } }));
    ok(await publish());
    ok(await save({ pages: [{ ...b, draft: true }], versions: { [b.id]: 2 } }));
    const refused = await publish();
    expect(codes(refused)).toEqual(["links_to_draft"]);
    expect(issuesOf(refused)[0]?.message).toContain('"At /a" links to "At /b"');
  });

  it("takes off a global block with the live page that showed it made a draft again (F44)", async () => {
    const block = { id: randomUUID() as string, name: "Hours", blocks: [text("Open daily.")] };
    const [on, other] = [page("/on", [{ type: "global", globalId: block.id }]), page("/other")];
    ok(await save({ pages: [on, other], globals: [block], versions: news(on, other, block) }));
    ok(await publish());
    // The page goes back to being a draft without the block, which goes.
    const versions = { [on.id]: 1, [block.id]: 1 };
    const without = { ...on, blocks: [text("Being rewritten.")], draft: true };
    ok(await save({ pages: [without], remove: [block.id], versions }));
    ok(await publish());
    const now = await live();
    expect(now.pages.map((p) => p.id)).toEqual([other.id]);
    expect(now.globals ?? []).toEqual([]);
  });

  it("leaves an exhibit's pages marked as drafts behind, and the exhibit until its main page is ready", async () => {
    const [a, b, c] = [page("/a"), page("/a/b"), page("/a/c")];
    const tides = { id: randomUUID(), title: "Tides", coverPageId: a.id, pageIds: [b.id, c.id] };
    const lamps = { ...page("/lamps"), draft: true };
    const oil = page("/lamps/oil");
    const waits = { id: randomUUID(), title: "Lamps", coverPageId: lamps.id, pageIds: [oil.id] };
    ok(
      await save({
        pages: [a, b, { ...c, draft: true }, lamps, oil],
        exhibits: [tides, waits],
        versions: news(a, b, c, lamps, oil, tides, waits),
      }),
    );
    ok(await publishExhibit(tides.id));
    expect((await live()).pages.map((p) => p.id)).toEqual([a.id, b.id]);
    expect((await live()).exhibits).toMatchObject([{ ...tides, pageIds: [b.id] }]);
    expect(codes(await publishExhibit(tides.id))).toEqual(["nothing_to_publish"]);
    // Its main page isn't ready: nothing of it goes live, its other pages neither.
    const early = await publishExhibit(waits.id);
    expect(codes(early)).toEqual(["exhibit_waits"]);
    expect(issuesOf(early)[0]?.message).toContain('"At /lamps", the opening page of "Lamps"');
    // Ready, a page goes live with its place in the exhibit.
    ok(await save({ pages: [c], versions: { [c.id]: 1 } }));
    ok(await publishExhibit(tides.id));
    expect((await live()).exhibits).toMatchObject([tides]);
    // One of its live pages made a draft again leaves the exhibit.
    ok(await save({ pages: [{ ...b, draft: true }], versions: { [b.id]: 1 } }));
    ok(await publishExhibit(tides.id));
    expect((await live()).pages.map((p) => p.id)).toEqual([a.id, c.id]);
    expect((await live()).exhibits).toMatchObject([{ ...tides, pageIds: [c.id] }]);
    // The last one but its main page: it would lead nowhere.
    ok(await save({ pages: [{ ...c, draft: true }], versions: { [c.id]: 2 } }));
    expect(codes(await publishExhibit(tides.id))).toEqual(["exhibit_waits"]);
  });

  it("publishes hundreds of pages in one go, in order, and throws a draft of them away", async () => {
    const pages = Array.from({ length: 230 }, (_, n) => page(`/p-${String(n)}`));
    for (let n = 0; n < pages.length; n += 50) {
      const some = pages.slice(n, n + 50);
      ok(await save({ pages: some, versions: news(...some) }));
    }
    ok(await publish());
    const [row] = await owner.rows<{ n: number; marked: number }>(sql`
      SELECT count(*)::int AS n, count(check_mark)::int AS marked FROM public.site_page_parts
      WHERE site_id = ${site}::uuid AND live IS NOT NULL AND draft IS NULL`);
    expect(row).toEqual({ n: 230, marked: 230 });
    const order = await owner.rows<{ id: string }>(sql`
      SELECT id::text AS id FROM public.site_page_parts WHERE site_id = ${site}::uuid
      ORDER BY live_position`);
    expect(order.map((r) => r.id)).toEqual(pages.map((p) => p.id));
    const first = pages[0];
    const extra = page("/extra");
    if (first === undefined) throw new Error("no pages");
    ok(
      await save({
        pages: [{ ...first, title: "Changed" }, extra],
        remove: [pages[1]?.id],
        versions: { [first.id]: 1, [pages[1]?.id ?? ""]: 1, ...news(extra) },
      }),
    );
    ok(await service.discardSiteDesignDraft(as, site));
    const [left] = await owner.rows<{ n: number; drafted: number }>(sql`
      SELECT count(*)::int AS n,
             count(*) FILTER (WHERE draft IS NOT NULL OR draft_removed)::int AS drafted
      FROM public.site_page_parts WHERE site_id = ${site}::uuid`);
    expect(left).toEqual({ n: 230, drafted: 0 });
    // Whoever read the drafted page finds that it changed.
    expect(
      codes(await save({ pages: [{ ...first, title: "Over" }], versions: { [first.id]: 2 } })),
    ).toEqual(["version_conflict"]);
  });
});
