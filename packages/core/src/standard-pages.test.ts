// The standard pages a site keeps, and their locked elements (T-205a).
// Every name here is invented.
import { randomUUID } from "node:crypto";
import { describe, expect, it } from "vitest";
import type { PageElement } from "./blueprint/types.js";
import { validateSitePages, type SitePage, type SitePages } from "./site-pages.js";
import {
  HIDEABLE_PAGE_KEYS,
  KEPT_PAGES,
  STANDARD_PAGES,
  hiddenPagesOf,
  isHideablePageKey,
  standardPageIssues,
} from "./standard-pages.js";

const text = (id: string, words: string): PageElement =>
  ({
    id,
    elType: "widget",
    widgetType: "text-editor",
    settings: { editor: [{ type: "paragraph", runs: [{ text: words }] }] },
  }) as unknown as PageElement;
const built = (...widgets: PageElement[]) =>
  ({
    v: 1,
    elements: [{ id: "box1", elType: "container", settings: {}, elements: widgets }],
  }) as unknown as NonNullable<SitePage["blueprint"]>;
const about: SitePage = {
  id: randomUUID(),
  title: "About",
  address: "/about",
  blocks: [],
  blueprint: built(
    text("aaaa1", "Who we are."),
    text("bbbb1", "Our mission."),
    text("cccc1", "Extra."),
  ),
  locks: [
    { id: "aaaa1", name: "About text" },
    { id: "bbbb1", name: "Mission" },
  ],
};
const own: SitePage = { id: randomUUID(), title: "Picnic", address: "/picnic", blocks: [] };
const site = (...pages: SitePage[]): SitePages => ({ pages });
const codes = (before: SitePages | undefined, after: SitePages, draft = false) =>
  standardPageIssues(before, after, { draft }).map((i) => i.code);

describe("standardPageIssues", () => {
  it("lets a page be reworded, rearranged, retitled and added to", () => {
    const after: SitePage = {
      ...about,
      title: "About our society",
      blueprint: built(
        text("dddd1", "New."),
        text("bbbb1", "A new mission."),
        text("aaaa1", "Us."),
      ),
    };
    expect(codes(site(about, own), site(own, after))).toEqual([]);
    expect(validateSitePages(site(after)).ok).toBe(true);
  });

  it("refuses to remove a standard page, move it, or put another in its place", () => {
    expect(codes(site(about), site())).toEqual(["standard_page"]);
    expect(codes(site(about), site({ ...about, address: "/about-us" }))).toEqual(["standard_page"]);
    expect(codes(site(about), site({ ...about, id: randomUUID() }))).toEqual(["standard_page"]);
    expect(KEPT_PAGES.map((p) => p.address)).toContain("/accessibility");
  });

  it("refuses to remove a locked element, or only its lock", () => {
    const gone = { ...about, blueprint: built(text("aaaa1", "Who we are.")) };
    const [issue] = standardPageIssues(site(about), site(gone));
    expect(issue?.code).toBe("locked_element");
    expect(issue?.message).toContain('"Mission" always stays');
    expect(codes(site(about), site({ ...about, locks: about.locks?.slice(0, 1) ?? [] }))).toEqual([
      "locked_element",
    ]);
    const unlocked = Object.fromEntries(
      Object.entries(about).filter(([key]) => key !== "locks"),
    ) as unknown as SitePage;
    expect(codes(site(about), site(unlocked))).toEqual(["locked_element", "locked_element"]);
  });

  it("leaves the site's other pages, and a site that never had one, alone", () => {
    expect(codes(site(about, own), site(about))).toEqual([]);
    expect(codes(site(own), site())).toEqual([]);
    expect(codes(undefined, site())).toEqual([]);
  });

  it("lets a legal page out of a draft that was never public, but not once it is", () => {
    const privacy = { ...own, id: randomUUID(), address: "/privacy" };
    expect(codes(site(privacy), site(), true)).toEqual([]);
    expect(codes(site(privacy), site())).toEqual(["standard_page"]);
    expect(codes(site(about), site(), true)).toEqual(["standard_page"]);
  });
});

describe("a page's locks", () => {
  const check = (locks: unknown, page: object = about) => {
    const result = validateSitePages({ pages: [{ ...page, locks }] });
    return result.ok ? [] : result.issues.map((i) => i.code);
  };
  it("name elements of the page's own, once each", () => {
    expect(check(about.locks)).toEqual([]);
    expect(check([])).toEqual([]);
    expect(check([{ id: "zzzz1", name: "Gone" }])).toEqual(["locked_element"]);
    expect(check([about.locks?.[0], about.locks?.[0]])).toEqual(["locked_element"]);
    expect(check([{ id: "aaaa1", name: "" }])).not.toEqual([]);
    expect(check([{ id: "aaaa1", name: "A", extra: 1 }])).toContain("unknown_key");
    expect(check("all")).toEqual(["invalid_locks"]);
    // A page of plain blocks has no elements to lock.
    expect(check(about.locks, own)).toEqual(["locked_element", "locked_element"]);
  });
});

describe("the standard pages a site hides", () => {
  const check = (hidden: unknown) => validateSitePages({ pages: [], hidden });
  it("are the six that may be hidden, each once", () => {
    const some = check(["deed", "news", "news"]);
    expect(some.ok && some.value.hidden).toEqual(["news", "deed"]);
    const none = check([]);
    expect(none.ok && "hidden" in none.value).toBe(false);
    expect(check([...HIDEABLE_PAGE_KEYS]).ok).toBe(true);
  });
  it("are never one that is always shown, and it says so", () => {
    for (const page of STANDARD_PAGES.filter((p) => !isHideablePageKey(p.key))) {
      const refused = check([page.key]);
      expect(refused.ok ? "" : refused.issues[0]?.message).toContain(
        `"${page.name}" is a standard`,
      );
    }
    expect(check(["elsewhere"]).ok).toBe(false);
    expect(check("news").ok).toBe(false);
  });
  it("are read from what is stored without trusting it", () => {
    expect([...hiddenPagesOf(["news", "browse", 4, null])]).toEqual(["news"]);
    expect(hiddenPagesOf(undefined).size).toBe(0);
  });
});
