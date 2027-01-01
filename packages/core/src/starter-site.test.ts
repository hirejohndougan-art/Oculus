import { randomUUID } from "node:crypto";
import { describe, expect, it } from "vitest";
import {
  drawBlueprint,
  pageElements,
  type DrawSite,
  type WidgetElement,
} from "./blueprint/index.js";
import { validateSiteHeaderFooter } from "./site-header-footer.js";
import {
  MENU_STANDARD_PAGES,
  menuItemLinks,
  menuPageIds,
  validateSiteMenus,
} from "./site-menus.js";
import { legalPlaceholdersLeft } from "./legal-starters.js";
import { pageBlocks, pageLinkIds, validateSitePages } from "./site-pages.js";
import { keptPageAt } from "./standard-page-list.js";
import { standardPageIssues } from "./standard-pages.js";
import { STARTER_PAGE_KEYS, missingStandardPages, starterSite } from "./starter-site.js";

describe("starterSite (S-195)", () => {
  const site = starterSite(randomUUID);

  it("passes the same checks a manager's own draft does", () => {
    const pages = validateSitePages(site.pages);
    expect(pages.ok, JSON.stringify(pages)).toBe(true);
    const menus = validateSiteMenus(site.menus);
    expect(menus.ok, JSON.stringify(menus)).toBe(true);
    const hf = validateSiteHeaderFooter(site.headerFooter);
    expect(hf.ok, JSON.stringify(hf)).toBe(true);
  });

  it("has a home page of its own and the archive site's pages", () => {
    expect(site.pages.pages.map((p) => p.title)).toEqual([
      "Home",
      "About",
      "Collections",
      "Research",
      "Timeline",
      "Archivists",
      "Resources",
      "Donate Materials",
      "Contact",
      "How to read our records",
      "Privacy notice",
      "Terms of use",
      "Accessibility statement",
    ]);
    // Every standard page of a site's own, and only the unfinished legal ones as drafts (T-205b).
    expect(missingStandardPages(site.pages, randomUUID)).toEqual([]);
    expect(site.pages.pages.filter((p) => p.draft === true).map((p) => p.address)).toEqual([
      "/privacy",
      "/terms-of-use",
      "/accessibility",
    ]);
    expect(site.pages.pages).toHaveLength(STARTER_PAGE_KEYS.length + 1);
    expect(site.pages.pages[0]?.address).toBe("/");
  });

  it("starts its home page with each part, those with nothing yet hidden (S-3720)", () => {
    const home = site.pages.pages[0]?.blueprint;
    if (home === undefined) throw new Error("no home page");
    const all = [...pageElements(home.elements)];
    const widgets = all.flatMap((e) => (e.elType === "widget" ? [e.widgetType] : []));
    for (const kind of [
      "site-search",
      "icon-box",
      "exhibit-card",
      "random-items",
      "recently-added",
      "button-group",
    ]) {
      expect(widgets, kind).toContain(kind);
    }
    expect(new Set(all.map((e) => e.id)).size).toBe(all.length);
    // Browse is a page Oculus makes, so its card goes there as a menu's link does.
    expect(
      all.flatMap((e) => (e.settings.link as { link?: { type: string } } | undefined)?.link ?? []),
    ).toContainEqual({ type: "standard", page: "browse" });
    // Nothing published and no mission written: the search, where to start and the invitation.
    const drawn = drawBlueprint(home.elements, {
      editor: false,
      link: () => "/somewhere",
      picture: () => undefined,
      richText: (parts: unknown) => JSON.stringify(parts).replace(/^\[|"runs":\[/gu, ""),
      name: "An invented archive",
      year: 2027,
      search: { action: "/search", name: "q", value: "" },
      own: (e: WidgetElement) => (e.widgetType === "site-search" ? "<form></form>" : ""),
      words: { newTab: "", link: "", widget: () => "" },
    } as unknown as DrawSite);
    expect(drawn).toContain("Explore the collection");
    expect(drawn).toContain("Start exploring");
    expect(drawn).toContain("Offer materials");
    expect(drawn).not.toMatch(/Online exhibits|Our mission|Our vision|\[/u);
  });

  it("links its menus only to its own pages", () => {
    const ids = new Set(site.pages.pages.map((p) => p.id));
    for (const id of menuPageIds(site.menus)) expect(ids.has(id)).toBe(true);
    expect(site.menus.main[0]).toEqual({ label: "Home", link: { type: "home" } });
  });

  it("starts with the standard main menu, which holds every standard page (T-205c)", () => {
    expect(site.menus.main.map((i) => [i.label, i.children?.map((c) => c.label)])).toEqual([
      ["Home", undefined],
      ["Browse", undefined],
      ["Search", undefined],
      [
        "Explore",
        [
          "Collections",
          "Exhibits",
          "Subjects",
          "People",
          "Places",
          "Map",
          "Books",
          "Newspapers",
          "Dictionary",
          "Lessons",
          "Research",
          "Timeline",
        ],
      ],
      ["News & Events", ["News", "Events"]],
      [
        "About",
        [
          "About us",
          "Contact",
          "How to read our records",
          "Deed of gift",
          "Privacy",
          "Terms of use",
          "Accessibility",
          "Archivists",
          "Resources",
          "Donate Materials",
        ],
      ],
    ]);
    const linked = menuItemLinks(site.menus.main).flatMap(({ item }) =>
      item.link.type === "standard" ? [item.link.page] : [],
    );
    // All but the partners' page, which isn't there until staff turn a partner on (T-216).
    expect([...linked, "partners"].sort()).toEqual(MENU_STANDARD_PAGES.map((p) => p.key).sort());
  });

  it("locks what each standard page always keeps (T-205a)", () => {
    const locked = Object.fromEntries(
      site.pages.pages
        .filter((p) => keptPageAt(p.address) !== undefined)
        .map((p) => [p.title, (p.locks ?? []).map((l) => l.name)]),
    );
    expect(locked.About).toEqual(["About text", "Mission", "Visit details"]);
    expect(locked.Collections).toEqual(["Introduction", "Collection cards"]);
    expect(locked.Contact).toEqual(["Contact details", "Contact form"]);
    expect(locked["How to read our records"]).toHaveLength(9);
    expect(site.pages.pages.find((p) => p.title === "Research")?.locks).toBeUndefined();
    // The starter itself keeps every rule.
    expect(standardPageIssues(site.pages, site.pages)).toEqual([]);
  });

  it("locks a legal page's text as one box, whose paragraphs can still go (T-205b)", () => {
    const privacy = site.pages.pages.find((p) => p.address === "/privacy");
    if (privacy === undefined) throw new Error("no privacy page");
    expect(privacy.locks?.map((l) => l.name)).toEqual(["Legal text"]);
    expect(legalPlaceholdersLeft(privacy).length).toBeGreaterThan(0);
    interface Box {
      elements: Box[];
    }
    const change = (edit: (box: Box) => void) => {
      const next = structuredClone(site.pages) as unknown as { pages: typeof site.pages.pages };
      const page = next.pages.find((p) => p.address === "/privacy") as unknown as {
        blueprint: Box;
      };
      const box = page.blueprint.elements[0]?.elements[0];
      if (box === undefined) throw new Error("no box");
      edit(box);
      return standardPageIssues(site.pages, next).map((i) => i.code);
    };
    expect(change((box) => box.elements.splice(1, 5))).toEqual([]);
    expect(change((box) => box.elements.splice(0))).toEqual(["locked_element"]);
  });

  it("gives an existing site only the standard pages it lacks, as drafts (T-205b)", () => {
    const own = { id: randomUUID(), title: "Our story", address: "/about", blocks: [] };
    const contact = { id: randomUUID(), title: "Write to us", address: "/contact", blocks: [] };
    const missing = missingStandardPages({ pages: [own, contact] }, randomUUID);
    expect(missing.map((p) => p.address)).toEqual([
      "/our-collections",
      "/how-to-read-our-records",
      "/privacy",
      "/terms-of-use",
      "/accessibility",
    ]);
    expect(missing.every((p) => p.draft === true && (p.locks ?? []).length > 0)).toBe(true);
    const all = validateSitePages({ pages: [own, contact, ...missing] });
    expect(all.ok, JSON.stringify(all)).toBe(true);
    // Its About page links to the pages the site has, and to none it hasn't.
    const [about, ...rest] = missingStandardPages({ pages: [contact] }, randomUUID);
    expect(pageLinkIds({ pages: about === undefined ? [] : [about] })).toEqual([contact.id]);
    expect(rest.length).toBe(5);
    expect(validateSitePages({ pages: missingStandardPages({ pages: [] }, randomUUID) }).ok).toBe(
      true,
    );
  });

  it("gives each new site fresh page IDs", () => {
    const other = starterSite(randomUUID);
    const a = new Set(site.pages.pages.map((p) => p.id));
    expect(other.pages.pages.some((p) => a.has(p.id))).toBe(false);
  });

  it("names no organization, place or record: placeholders only", () => {
    // Elements' IDs are random letters, which can spell anything.
    const text = JSON.stringify(site, (key, value: unknown) => (key === "id" ? "" : value));
    expect(text).not.toMatch(/Dickinson|Texas|Galveston|DHS/iu);
    expect(text).not.toMatch(/recordId|mediaId/u);
    expect(text).toContain("[Your organization's name]");
  });

  it("offers each of the three forms once", () => {
    const kinds = site.pages.pages.flatMap((p) =>
      pageBlocks(p).flatMap((b) => (b.type === "form" ? [b.kind] : [])),
    );
    expect(kinds.sort()).toEqual(["contact", "donation_offer", "research_request"]);
  });
});
