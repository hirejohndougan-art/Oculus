// A new site's starter page set through the service (S-195, D-303), over a
// fresh database as the writer role: asked for, the pages, menus and footer
// are saved as the site's design drafts (nothing live), readable in Site
// Design and published like any draft; left out, a site starts empty.
// Every name here is invented.
import { randomUUID } from "node:crypto";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { newOrganizationId, newRecordId, type SitePage, type Validated } from "@oculus/core";
import {
  grantWriterRole,
  insertOrganization,
  migrate,
  openDatabase,
  readSiteMenus,
  readSitePages,
  sql,
  type Database,
  type Queryable,
} from "@oculus/db";
import {
  freshDatabase,
  testServerUrl,
  type TestDatabase,
} from "../../db/src/test-database.fixtures.js";
import { createService, type RecordService, type ServiceResult } from "./service.js";
import { actorOf, people, type People } from "./people.fixtures.js";

interface Setup {
  testDb: TestDatabase;
  owner: Database;
  writer: Database;
  role: string;
}

let setup: Promise<Setup> | undefined;
let s: Setup;
let service: RecordService;
let folks: People;

async function withRole(q: Queryable, statement: string, role: string): Promise<void> {
  await q.rows(sql`SELECT set_config('oculus_test.role', ${role}, true),
                          set_config('oculus_test.statement', ${statement}, true)`);
  await q.execute(sql`DO $$ BEGIN
    EXECUTE format(current_setting('oculus_test.statement'), current_setting('oculus_test.role'));
  END $$`);
}

beforeAll(async () => {
  setup ??= (async () => {
    const testDb = await freshDatabase();
    await migrate({ connectionString: testDb.url });
    const role = `oculus_s195_writer_${newRecordId().slice(0, 8)}`;
    const server = openDatabase(testServerUrl(), { max: 1 });
    try {
      await server.transaction((q) => withRole(q, "CREATE ROLE %I LOGIN", role));
    } finally {
      await server.close();
    }
    const owner = openDatabase(testDb.url, { max: 4 });
    await owner.transaction((q) => grantWriterRole(q, role));
    const u = new URL(testDb.url);
    u.username = role;
    return { testDb, owner, writer: openDatabase(u.toString(), { max: 4 }), role };
  })();
  s = await setup;
  service = createService(s.writer);
  const holding = newOrganizationId();
  ok(await insertOrganization(s.owner, { id: holding, name: "Invented Holding Society" }));
  folks = await people(s.owner, holding);
});

afterAll(async () => {
  const done = await setup?.catch(() => undefined);
  if (!done) return;
  for (const pool of [done.writer, done.owner]) await pool.close();
  await done.testDb.drop();
  const server = openDatabase(testServerUrl(), { max: 1 });
  try {
    await server.transaction((q) => withRole(q, "DROP ROLE IF EXISTS %I", done.role));
  } finally {
    await server.close();
  }
});

function ok<T>(result: Validated<T> | ServiceResult<T> | undefined): T {
  if (result === undefined) throw new Error("not found");
  if (!result.ok) throw new Error(JSON.stringify(result.issues));
  return result.value;
}

async function org() {
  const id = newOrganizationId();
  ok(await insertOrganization(s.owner, { id, name: "Invented Society" }));
  return { id, as: { organizationId: id, actor: actorOf(folks.root) } };
}

/** Publishes, saying yes to the blanks a new site still has (S-3740). */
async function publishAnyway(as: unknown, siteId: unknown) {
  const asked = await service.publishSiteDesign(as, siteId);
  if (asked.ok || !asked.issues.every((i) => i.path[1] === "blank_left")) return asked;
  return service.publishSiteDesign(as, siteId, {
    confirm: asked.issues.map((i) => ({ code: i.path[1], key: i.path[2] })),
  });
}

/** Every text of a page with its square brackets gone, as if the blanks were filled in. */
function filledIn(value: unknown): unknown {
  if (typeof value === "string") return value.replace(/[[\]]/g, "");
  if (Array.isArray(value)) return value.map(filledIn);
  if (typeof value !== "object" || value === null) return value;
  return Object.fromEntries(Object.entries(value).map(([k, v]) => [k, filledIn(v)]));
}

describe("createSite with the starter page set (S-195)", () => {
  it("saves the pages, menus and footer as drafts, nothing live", async () => {
    const o = await org();
    const site = ok(
      await service.createSite(o.as, { name: "Invented archive" }, { starter: true }),
    );
    const draft = ok(await service.readSiteDesignDraft(o.as, site.id));
    expect(draft.pages?.pages.pages.map((p) => p.address)).toEqual([
      "/",
      "/about",
      "/our-collections",
      "/research",
      "/timeline",
      "/archivists",
      "/resources",
      "/donate-materials",
      "/contact",
      "/how-to-read-our-records",
      "/privacy",
      "/terms-of-use",
      "/accessibility",
    ]);
    expect(draft.menus?.menus.main.map((i) => i.label)).toContain("Explore");
    expect(draft.headerFooter?.headerFooter.footer.blocks).toHaveLength(1);
    // Nothing public until a manager publishes.
    expect((await readSitePages(s.owner, o.id, site.id)).version).toBe(0);
    expect((await readSiteMenus(s.owner, o.id, site.id)).version).toBe(0);
  });

  it("warns of the blanks still there before they go public, then allows it (S-3740)", async () => {
    const o = await org();
    const site = ok(await service.createSite(o.as, { name: "Invented depot" }, { starter: true }));
    const asked = await service.publishSiteDesign(o.as, site.id);
    if (asked.ok) throw new Error("it published without asking");
    expect(asked.issues.every((i) => i.code === "needs_confirmation")).toBe(true);
    expect(asked.issues.map((i) => i.message).join("\n")).toMatch(
      /Page "Contact" \(\/contact\).*\[Phone number\][\s\S]*Footer .*\[Your organization's name\]/,
    );
    expect((await readSitePages(s.owner, o.id, site.id)).version).toBe(0);
    expect((await publishAnyway(o.as, site.id)).ok).toBe(true);
    const live = await readSitePages(s.owner, o.id, site.id);
    expect(live.version).toBe(1);
    // Said and accepted: a menu published later doesn't ask about them again.
    const menus = ok(await service.readSiteMenus(o.as, site.id));
    ok(await service.saveSiteMenusDraft(o.as, site.id, menus.menus, { expectedVersion: 0 }));
    expect((await service.publishSiteDesign(o.as, site.id)).ok).toBe(true);
  });

  it("publishes like any other draft", async () => {
    const o = await org();
    const site = ok(await service.createSite(o.as, { name: "Invented museum" }, { starter: true }));
    const published = await publishAnyway(o.as, site.id);
    expect(published.ok, JSON.stringify(published)).toBe(true);
    const live = await readSitePages(s.owner, o.id, site.id);
    expect(live.version).toBe(1);
    expect((await readSiteMenus(s.owner, o.id, site.id)).version).toBe(1);
  });

  it("leaves the unfinished legal pages in the draft when it publishes, until they are ready (T-205b)", async () => {
    const o = await org();
    const site = ok(await service.createSite(o.as, { name: "Invented hall" }, { starter: true }));
    const drafted = async () => ok(await service.readSiteDesignDraft(o.as, site.id)).pages;
    const live = async () => ok(await service.readSitePages(o.as, site.id)).pages.pages;
    const legal = ["/privacy", "/terms-of-use", "/accessibility"];
    expect(ok(await publishAnyway(o.as, site.id)).published).toContain("pages");
    // Live: everything else. In the draft: all of it, over what is live now.
    expect((await live()).some((p) => legal.includes(p.address) || p.draft === true)).toBe(false);
    expect(await live()).toHaveLength(10);
    const waiting = await drafted();
    expect(waiting?.pages.pages).toHaveLength(13);
    expect(waiting?.basedOn).toBe(1);
    // Only drafts are left: publishing again changes nothing, and says why.
    const again = await publishAnyway(o.as, site.id);
    expect(again.ok ? [] : again.issues.map((i) => i.code)).toEqual(["nothing_to_publish"]);
    expect((await drafted())?.version).toBe(waiting?.version);
    // Another part still publishes with them waiting.
    const menus = ok(await service.readSiteMenus(o.as, site.id));
    ok(await service.saveSiteMenusDraft(o.as, site.id, menus.menus, { expectedVersion: 0 }));
    expect(ok(await publishAnyway(o.as, site.id)).published).toEqual(["menus"]);
    expect((await drafted())?.pages.pages).toHaveLength(13);
    // Marked as ready with its blanks left, a legal page is still refused.
    const save = async (change: (page: SitePage) => SitePage) => {
      const now = await drafted();
      const pages = (now?.pages.pages ?? []).map((p) => (p.address === "/privacy" ? change(p) : p));
      ok(
        await service.saveSitePagesDraft(
          o.as,
          site.id,
          { ...now?.pages, pages },
          { expectedVersion: now?.version ?? 0 },
        ),
      );
    };
    const ready = (page: SitePage): SitePage =>
      Object.fromEntries(
        Object.entries(page).filter(([key]) => key !== "draft"),
      ) as unknown as SitePage;
    await save(ready);
    const blanks = await publishAnyway(o.as, site.id);
    expect(blanks.ok).toBe(false);
    expect((await live()).some((p) => p.address === "/privacy")).toBe(false);
    // Filled in, it goes live; the other two wait on.
    await save((page) => filledIn(page) as SitePage);
    ok(await publishAnyway(o.as, site.id));
    expect((await live()).filter((p) => legal.includes(p.address)).map((p) => p.address)).toEqual([
      "/privacy",
    ]);
    expect((await drafted())?.pages.pages.filter((p) => p.draft === true)).toHaveLength(2);
  });

  it("refuses to publish a link to a page that is still a draft, and to draft a live standard page (T-205b)", async () => {
    const o = await org();
    const site = ok(await service.createSite(o.as, { name: "Invented link" }));
    const page = (title: string, extra: object = {}) => ({
      id: newRecordId(),
      title,
      address: `/${title.toLowerCase()}`,
      blocks: [],
      ...extra,
    });
    const visit = page("Visit", { draft: true });
    const about = page("About", {
      blocks: [
        { type: "links", items: [{ label: "Visit", link: { type: "page", pageId: visit.id } }] },
      ],
    });
    const save = async (pages: unknown[]) => {
      const draft = ok(await service.readSiteDesignDraft(o.as, site.id)).pages;
      return service.saveSitePagesDraft(
        o.as,
        site.id,
        { pages },
        { expectedVersion: draft?.version ?? 0 },
      );
    };
    ok(await save([about, visit]));
    const refused = await publishAnyway(o.as, site.id);
    expect(refused.ok ? [] : refused.issues.map((i) => [i.path, i.code])).toEqual([
      [["pages", "pages", 0], "links_to_draft"],
    ]);
    ok(
      await save(
        [about, { ...visit, draft: undefined }].map((p) => JSON.parse(JSON.stringify(p)) as object),
      ),
    );
    ok(await publishAnyway(o.as, site.id));
    const back = await save([
      { ...about, draft: true },
      { ...visit, draft: true },
    ]);
    expect(back.ok ? [] : back.issues.map((i) => i.code)).toEqual(["standard_page"]);
  });

  it("gives each site its own page IDs", async () => {
    const o = await org();
    const a = ok(await service.createSite(o.as, { name: "Invented one" }, { starter: true }));
    const b = ok(await service.createSite(o.as, { name: "Invented two" }, { starter: true }));
    const ids = async (siteId: typeof a.id) =>
      ok(await service.readSiteDesignDraft(o.as, siteId)).pages?.pages.pages.map((p) => p.id) ?? [];
    const first = new Set(await ids(a.id));
    expect((await ids(b.id)).some((id) => first.has(id))).toBe(false);
  });

  it("keeps the standard pages and their locked elements, drafted and live (T-205a)", async () => {
    const o = await org();
    const site = ok(await service.createSite(o.as, { name: "Invented keep" }, { starter: true }));
    const read = async () => {
      const draft = ok(await service.readSiteDesignDraft(o.as, site.id)).pages;
      return draft ?? ok(await service.readSitePages(o.as, site.id));
    };
    interface Doc {
      pages: {
        address: string;
        title: string;
        locks?: { id: string }[];
        blueprint?: { v: 1; elements: { elements: { elements: { id: string }[] }[] }[] };
      }[];
    }
    const change = async (edit: (doc: Doc) => void) => {
      const now = await read();
      const doc = structuredClone(now.pages) as unknown as Doc;
      edit(doc);
      const drafted = ok(await service.readSiteDesignDraft(o.as, site.id)).pages;
      const result = await service.saveSitePagesDraft(o.as, site.id, doc, {
        expectedVersion: drafted?.version ?? 0,
      });
      return result.ok ? [] : result.issues.map((i) => i.code);
    };
    const about = (doc: Doc) => doc.pages.find((p) => p.address === "/about");
    const widgets = (doc: Doc) => about(doc)?.blueprint?.elements[0]?.elements[0]?.elements ?? [];
    const attempts = async () => {
      expect(await change((d) => (d.pages = d.pages.filter((p) => p !== about(d))))).toEqual([
        "standard_page",
      ]);
      expect(await change((d) => Object.assign(about(d) ?? {}, { address: "/us" }))).toEqual([
        "standard_page",
      ]);
      // The element, the element with its lock, and the lock alone.
      expect(await change((d) => widgets(d).splice(2, 1))).toEqual(["locked_element"]);
      expect(
        await change((d) => {
          const [gone] = widgets(d).splice(2, 1);
          const page = about(d);
          if (page !== undefined) page.locks = page.locks?.filter((l) => l.id !== gone?.id) ?? [];
        }),
      ).toEqual(["locked_element"]);
      expect(await change((d) => delete about(d)?.locks)).toHaveLength(3);
    };
    await attempts();
    ok(await publishAnyway(o.as, site.id));
    await attempts();

    // Moved, reworded and added to, and an ordinary page taken away: all fine.
    expect(
      await change((d) => {
        widgets(d).reverse();
        Object.assign(about(d) ?? {}, { title: "About our society" });
      }),
    ).toEqual([]);
    ok(await publishAnyway(o.as, site.id));
    const live = ok(await service.readSitePages(o.as, site.id)).pages;
    expect(live.pages.some((p) => p.title === "About our society" && p.locks?.length === 3)).toBe(
      true,
    );
  });

  it("keeps the contact form of a site's own Contact page, and what a manager marks (S-1030)", async () => {
    const o = await org();
    const site = ok(await service.createSite(o.as, { name: "Invented own contact" }));
    const id = randomUUID();
    const text = (one: string) => ({
      id: one,
      elType: "widget",
      widgetType: "text-editor",
      settings: { editor: [{ type: "paragraph", runs: [{ text: "Invented words." }] }] },
    });
    const form = {
      id: "forma01",
      elType: "widget",
      widgetType: "site-form",
      settings: { kind: "contact" },
    };
    const page = (elements: object[], extra: object = {}) => ({
      id,
      title: "Contact",
      address: "/contact",
      blocks: [],
      blueprint: {
        v: 1,
        elements: [{ id: "box0001", elType: "container", settings: {}, elements }],
      },
      ...extra,
    });
    const save = async (contact: object) => {
      const drafted = ok(await service.readSiteDesignDraft(o.as, site.id)).pages;
      const result = await service.saveSitePagesDraft(
        o.as,
        site.id,
        { pages: [contact] },
        { expectedVersion: drafted?.version ?? 0 },
      );
      return result.ok ? [] : result.issues.map((i) => i.message.split('"')[1]);
    };
    // As a site had it before the standard pages: plain blocks, live, no locks.
    const words = { type: "text", paragraphs: ["Call us."] };
    const old = { id, title: "Contact", address: "/contact" };
    expect(await save({ ...old, blocks: [words, { type: "form", kind: "contact" }] })).toEqual([]);
    ok(await publishAnyway(o.as, site.id));
    const live = ok(await service.readSitePages(o.as, site.id)).pages;
    expect(live.pages[0]).not.toHaveProperty("locks");
    expect(await save({ ...old, blocks: [words] })).toEqual(["Contact form"]);
    // Turned into a builder page, its text gone: only the form is certain.
    expect(await save(page([text("texta01")]))).toEqual(["Contact form"]);
    expect(await save(page([form]))).toEqual([]);
    expect(await save(page([form, text("texta01"), text("textb01")]))).toEqual([]);
    ok(await publishAnyway(o.as, site.id));
    // Marked, taken back while it is a draft, marked again and published: then it stays.
    const locks = [{ id: "texta01", name: "Contact details" }];
    const all = [text("texta01"), form];
    expect(await save(page(all, { locks }))).toEqual([]);
    expect(await save(page([form], { locks }))).toEqual(["Contact details"]);
    expect(await save(page([form]))).toEqual([]);
    expect(await save(page(all, { locks }))).toEqual([]);
    ok(await publishAnyway(o.as, site.id));
    expect(await save(page([form]))).toEqual(["Contact details"]);
    expect(await save(page(all))).toEqual(["Contact details"]);
  });

  it("starts a site empty when not asked for", async () => {
    const o = await org();
    const site = ok(await service.createSite(o.as, { name: "Invented plain site" }));
    const draft = ok(await service.readSiteDesignDraft(o.as, site.id));
    expect(draft.pages).toBeNull();
    expect(draft.menus).toBeNull();
  });
});
