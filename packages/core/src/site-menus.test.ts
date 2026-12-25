// A site's menus (T-084c, site-menus.ts): links to home, records, searches
// and http(s) web addresses only, plain-text labels, at most 30 a menu,
// nothing unknown. Every name and address is invented (example.org is
// reserved, RFC 2606).
import { describe, expect, it } from "vitest";
import {
  EMPTY_MENUS,
  isMenuUrl,
  menuRecordIds,
  validateSiteMenus,
  type SiteMenus,
} from "./site-menus.js";
import type { Validated } from "./issues.js";
import { validateSitePages } from "./site-pages.js";

const RECORD = "3f1c2a9e-8b7d-4c6e-9a1b-2d3e4f5a6b7c";

function codes(result: Validated<unknown>): string[] {
  return result.ok ? [] : result.issues.map((i) => `${i.path.join(".")}:${i.code}`);
}

describe("validateSiteMenus", () => {
  it("accepts the four kinds of link and keeps their order", () => {
    const r = validateSiteMenus({
      main: [
        { label: " Home ", link: { type: "home" } },
        { label: "The lantern collection", link: { type: "record", recordId: RECORD } },
        { label: "Postcards", link: { type: "search", query: "postcards 1909" } },
        { label: "Donate", link: { type: "url", url: "https://example.org/give?x=1" } },
      ],
    });
    expect(r.ok).toBe(true);
    const menus = (r as { value: SiteMenus }).value;
    expect(menus.main.map((i) => i.label)).toEqual([
      "Home",
      "The lantern collection",
      "Postcards",
      "Donate",
    ]);
    expect(menus.footer).toEqual([]);
    expect(Object.isFrozen(menus.main[0])).toBe(true);
    expect(menuRecordIds(menus)).toEqual([RECORD]);
    expect(validateSiteMenus({})).toEqual({ ok: true, value: EMPTY_MENUS });
  });

  it.each([
    ["javascript:", "javascript:alert(1)"],
    ["data:", "data:text/html,<b>x</b>"],
    ["a relative path", "/records/x"],
    ["no scheme", "example.org"],
    ["a user name", "https://someone@example.org/"],
    ["a password", "https://a:b@example.org/"],
    ["a space", "https://example.org/a b"],
    ["a newline", "https://example.org/\nx"],
    ["a backslash", "https:\\\\example.org"],
    ["ftp:", "ftp://example.org/"],
    ["too long", `https://example.org/${"a".repeat(2000)}`],
  ])("refuses a web address with %s", (_name, url) => {
    expect(isMenuUrl(url)).toBe(false);
    // Past the length limit, the plain-data reader refuses it first.
    expect(
      codes(validateSiteMenus({ main: [{ label: "X", link: { type: "url", url } }] })),
    ).toEqual([url.length > 2000 ? "main.0.link.url:too_long" : "main.0.link.url:invalid_url"]);
  });

  it("refuses bad labels, links, kinds and shapes, saying where", () => {
    const r = validateSiteMenus({
      main: [
        { label: "", link: { type: "home" } },
        { label: "x".repeat(61), link: { type: "home" } },
        { label: "   ", link: { type: "home" } },
        { label: "Fine", link: { type: "record", recordId: "not-a-record" } },
        { label: "Fine", link: { type: "script", code: "x" } },
        { label: "Fine", link: { type: "home", extra: 1 } },
        { label: "Fine", link: "home" },
        "not an item",
      ],
      sidebar: [],
    });
    expect(codes(r).sort()).toEqual(
      [
        "main.0.label:empty",
        "main.1.label:too_long",
        "main.2.label:empty",
        "main.3.link.recordId:invalid_record",
        "main.4.link.type:unknown_link",
        "main.5.link.extra:unknown_key",
        "main.6.link:not_an_object",
        "main.7:not_an_object",
        "sidebar:unknown_key",
      ].sort(),
    );
    expect(codes(validateSiteMenus({ main: "x" }))).toEqual(["main:not_a_list"]);
    // A direction override is refused by the plain-data reader, before anything else.
    expect(validateSiteMenus({ main: [{ label: "a\u202eb", link: { type: "home" } }] }).ok).toBe(
      false,
    );
    expect(codes(validateSiteMenus([]))).toEqual([":not_an_object"]);
    const many = Array.from({ length: 31 }, () => ({ label: "x", link: { type: "home" } }));
    expect(codes(validateSiteMenus({ footer: many }))).toEqual(["footer:too_many"]);
  });

  it("never throws, even for a hostile object", () => {
    const hostile = new Proxy(
      {},
      {
        get() {
          throw new Error("no");
        },
        ownKeys() {
          throw new Error("no");
        },
      },
    );
    expect(validateSiteMenus(hostile).ok).toBe(false);
  });
});

describe("links to the site's own pages (T-084d2)", () => {
  it("take a page by its ID, listed for the service to check", async () => {
    const { menuPageIds } = await import("./site-menus.js");
    const r = validateSiteMenus({
      main: [{ label: "About", link: { type: "page", pageId: RECORD } }],
      footer: [{ label: "About again", link: { type: "page", pageId: RECORD } }],
    });
    expect(r.ok).toBe(true);
    expect(menuPageIds((r as { value: SiteMenus }).value)).toEqual([RECORD]);
    expect(
      codes(
        validateSiteMenus({ main: [{ label: "x", link: { type: "page", pageId: "/about" } }] }),
      ),
    ).toEqual(["main.0.link.pageId:invalid_page"]);
  });
});

describe("links to the standard pages (T-205c)", () => {
  const link = (page: unknown, extra: object = {}) => ({
    label: "x",
    link: { type: "standard", page, ...extra },
  });
  it("take a page that has an address, at the top or in a drop-down", () => {
    const r = validateSiteMenus({
      main: [link("browse"), { label: "More", children: [link("privacy"), link("deed")] }],
      footer: [link("contact")],
    });
    expect(codes(r)).toEqual([]);
  });
  it("refuse any other key, and more than the key", () => {
    for (const bad of ["home", "item", "password", "elsewhere", "__proto__", 3, null]) {
      expect(codes(validateSiteMenus({ main: [link(bad)] }))).toEqual([
        "main.0.link.page:invalid_standard_page",
      ]);
    }
    expect(codes(validateSiteMenus({ main: [link("news", { url: "/x" })] }))).toEqual([
      "main.0.link.url:unknown_key",
    ]);
  });
  it("are a menu's alone: a page's own links refuse them", () => {
    const page = {
      id: RECORD,
      title: "Visit",
      address: "/visit",
      blocks: [{ type: "links", items: [link("news")] }],
    };
    const r = validateSitePages({ pages: [page] });
    expect(r.ok ? [] : r.issues.map((i) => i.code)).toEqual(["unknown_link"]);
  });
});
