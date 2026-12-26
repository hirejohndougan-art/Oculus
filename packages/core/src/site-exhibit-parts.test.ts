// An exhibit's own header and menus (T-207c, D-1052). Every name is invented.
import { describe, expect, it } from "vitest";
import { hasMainMenu, isSiteLink, withSiteLink } from "./blueprint/main-menu.js";
import type { BlueprintPage } from "./blueprint/types.js";
import { pageElements } from "./blueprint/walk.js";
import {
  exhibitLinks,
  exhibitPictures,
  keptExhibitHeader,
  startingExhibitHeader,
  startingExhibitMenu,
} from "./site-exhibit-parts.js";
import { validateSiteHeaderFooter } from "./site-header-footer.js";
import { validateExhibitWords, validateSitePages, type Exhibit } from "./site-pages.js";

const id = (n: number) => `${String(n).padStart(8, "0")}-1111-4111-8111-111111111111`;
const page = (n: number) => ({
  id: id(n),
  title: `Page ${String(n)}`,
  address: `/p${String(n)}`,
  blocks: [],
});
const toPage = (n: number, label = "Go") => ({ label, link: { type: "page", pageId: id(n) } });
const EXHIBIT = { id: id(9), title: "Rails", coverPageId: id(1), pageIds: [id(2)] };
const widget = (name: string, widgetType: string, settings: object = {}) => ({
  id: name,
  elType: "widget",
  widgetType,
  settings,
});
const built = (...elements: object[]) =>
  ({
    v: 1,
    elements: [{ id: "box", elType: "container", settings: {}, elements }],
  }) as unknown as BlueprintPage;
const check = (more: object, known?: { pageIds: Set<string>; globalIds: Set<string> }) =>
  validateSitePages({ pages: [page(1), page(2)], exhibits: [{ ...EXHIBIT, ...more }] }, known);
const codes = (more: object) => {
  const read = check(more);
  return read.ok ? [] : read.issues.map((i) => [i.path.slice(2).join("."), i.code]);
};
const types = (header: BlueprintPage | undefined) =>
  [...pageElements(header?.elements ?? [])].flatMap((e) =>
    e.elType === "widget" ? [e.widgetType] : [],
  );

describe("an exhibit's header and menus", () => {
  it("are kept with it, by the rules of a site's", () => {
    const own = {
      header: {
        blocks: [{ type: "heading", level: 2, text: "Trains" }],
        picture: { kind: "color", color: "accent" },
        back: "Back to the museum",
      },
      menu: [toPage(1, "Start"), { label: "More", children: [toPage(2)] }],
      more: [{ id: "mabcdefgh", name: "Sources", items: [toPage(2)] }],
    };
    const read = check(own);
    expect(read).toMatchObject({ ok: true, value: { exhibits: [{ ...EXHIBIT, ...own }] } });
    // Its row, which the public pages read, holds the same without its pages.
    const words: object = { id: EXHIBIT.id, title: EXHIBIT.title, ...own };
    expect(validateExhibitWords(words)).toEqual({ ok: true, value: words });
    // And one without any is as it was.
    expect(check({})).toMatchObject({ ok: true, value: { exhibits: [EXHIBIT] } });
  });

  it("say what is wrong where it is", () => {
    expect(codes({ menu: [toPage(1)] })).toEqual([["menu", "header_needed"]]);
    expect(codes({ header: { blocks: [], layout: { sections: [] } } })).toEqual([
      ["header.layout", "unknown_key"],
    ]);
    expect(codes({ header: "site" })).toEqual([["header", "not_an_object"]]);
    expect(codes({ header: { blocks: [], back: " " } })).toEqual([["header.back", "empty"]]);
    expect(
      codes({ header: { blocks: [] }, menu: [{ label: "", link: { type: "home" } }] }),
    ).toEqual([["menu.0.label", "empty"]]);
    expect(
      codes({
        header: { blocks: [{ type: "links", items: [toPage(7)] }] },
        menu: [toPage(8)],
        more: [{ id: "mabcdefgh", name: "Sources", items: [toPage(6)] }],
      }),
    ).toEqual([
      ["menu.0.link.pageId", "unknown_page"],
      ["more.0.items.0.link.pageId", "unknown_page"],
      ["header.blocks.0.items.0.link.pageId", "unknown_page"],
    ]);
  });

  it("alone may hold the link back to the main site", () => {
    const withLink = built(widget("a", "site-link", { label: "Home" }), widget("b", "nav-menu"));
    expect(check({ header: { blocks: [], blueprint: withLink } }).ok).toBe(true);
    const site = validateSiteHeaderFooter({ header: { blocks: [], blueprint: withLink } });
    expect(site.ok ? [] : site.issues.map((i) => i.message)).toEqual([
      "Only an exhibit's header has a link back to the main site.",
    ]);
    const onPage = validateSitePages({ pages: [{ ...page(1), blueprint: withLink }] });
    expect(onPage.ok).toBe(false);
  });

  it("always has its menu and the link back, wherever they are put", () => {
    const bare = built(widget("a", "heading", { title: "Trains" }));
    const kept = keptExhibitHeader({ blocks: [], blueprint: bare }).blueprint;
    expect(types(kept)).toEqual(["site-link", "nav-menu", "heading"]);
    expect(kept === undefined ? false : hasMainMenu(kept)).toBe(true);
    // Moved and reworded, both stay as they are.
    const moved = {
      blocks: [],
      blueprint: built(
        widget("a", "nav-menu", { menu: "main" }),
        widget("b", "site-link", { label: "Out" }),
      ),
    };
    expect(keptExhibitHeader(moved)).toBe(moved);
    // One hidden from everyone is as good as gone.
    const hidden = built(
      widget("sitelink", "site-link", {
        _hide_desktop: "yes",
        _hide_tablet: "yes",
        _hide_mobile: "yes",
      }),
    );
    const links = [...pageElements(withSiteLink(hidden).elements)].filter(isSiteLink);
    expect(links).toHaveLength(2);
    expect(new Set(links.map((l) => l.id)).size).toBe(2);
    // Every copy is one the check accepts.
    for (const blueprint of [kept, withSiteLink(hidden)])
      expect(check({ header: { blocks: [], blueprint } }).ok).toBe(true);
  });

  it("start as the site's, without the site's own secondary menus", () => {
    const site = validateSiteHeaderFooter({
      header: {
        blocks: [],
        blueprint: built(
          widget("a", "site-logo"),
          widget("b", "nav-menu", { menu: "main" }),
          widget("c", "nav-menu", { menu: "mabcdefgh" }),
          widget("d", "nav-menu", { menu: "footer" }),
        ),
        picture: { kind: "none" },
        homePicture: { kind: "icons", height: 300 },
        sticky: true,
      },
    });
    if (!site.ok) throw new Error("not a header");
    const start = startingExhibitHeader(site.value);
    expect(types(start.blueprint)).toEqual(["site-link", "site-logo", "nav-menu", "nav-menu"]);
    // With its picture, the home page's own and its menu that stays (T-209a).
    expect(start).toMatchObject({
      picture: { kind: "none" },
      homePicture: { kind: "icons", height: 300 },
      sticky: true,
    });
    const menu = startingExhibitMenu([
      { id: id(1), title: "Rails" },
      { id: id(2), title: "x".repeat(100) },
    ]);
    expect(menu.map((m) => m.label.length)).toEqual([5, 60]);
    expect(check({ header: start, menu })).toMatchObject({
      ok: true,
      value: { exhibits: [{ header: { homePicture: { height: 300 }, sticky: true } }] },
    });
    // A site's plain header is an exhibit's plain header.
    expect(startingExhibitHeader({ header: { blocks: [] }, footer: { blocks: [] } })).toEqual({
      blocks: [],
    });
  });

  it("name every link and picture of theirs", () => {
    const own = {
      header: {
        blocks: [],
        blueprint: built(
          widget("a", "image", { image: { mediaId: id(5), alt: "A train" } }),
          widget("b", "nav-menu"),
          widget("c", "site-link"),
        ),
        picture: { kind: "image", mediaId: id(6), decorative: true },
        homePicture: { kind: "image", mediaId: id(7), decorative: true },
      },
      menu: [{ label: "Item", link: { type: "record", recordId: id(4) } }, toPage(1)],
    } as unknown as Exhibit;
    expect(exhibitPictures(own)).toEqual({ mediaIds: [id(6), id(7), id(5)], recordIds: [] });
    expect(exhibitLinks(own).map((l) => l.link.type)).toEqual(["record", "page"]);
  });
});
