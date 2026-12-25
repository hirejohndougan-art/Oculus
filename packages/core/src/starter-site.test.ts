import { randomUUID } from "node:crypto";
import { describe, expect, it } from "vitest";
import { validateSiteHeaderFooter } from "./site-header-footer.js";
import { menuPageIds, validateSiteMenus } from "./site-menus.js";
import { pageBlocks, validateSitePages } from "./site-pages.js";
import { keptPageAt, standardPageIssues } from "./standard-pages.js";
import { STARTER_PAGE_KEYS, starterSite } from "./starter-site.js";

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

  it("has the archive site's pages and no home page of its own", () => {
    expect(site.pages.pages.map((p) => p.title)).toEqual([
      "About",
      "Collections",
      "Research",
      "Timeline",
      "Archivists",
      "Resources",
      "Donate Materials",
      "Contact",
      "How to read our records",
    ]);
    expect(site.pages.pages).toHaveLength(STARTER_PAGE_KEYS.length);
    expect(site.pages.pages.some((p) => p.address === "/")).toBe(false);
  });

  it("links its menus only to its own pages", () => {
    const ids = new Set(site.pages.pages.map((p) => p.id));
    for (const id of menuPageIds(site.menus)) expect(ids.has(id)).toBe(true);
    expect(site.menus.main[0]).toEqual({ label: "Home", link: { type: "home" } });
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

  it("gives each new site fresh page IDs", () => {
    const other = starterSite(randomUUID);
    const a = new Set(site.pages.pages.map((p) => p.id));
    expect(other.pages.pages.some((p) => a.has(p.id))).toBe(false);
  });

  it("names no organization, place or record: placeholders only", () => {
    const text = JSON.stringify(site);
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
