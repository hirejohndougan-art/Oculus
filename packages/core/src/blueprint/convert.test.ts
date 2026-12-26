import { describe, expect, it } from "vitest";
import { isBuilderPage, type PageLayout, type SitePageBlock, type SitePages } from "../index.js";
import {
  WIDGET_TYPES,
  layoutFromBlocks,
  validateBlueprint,
  validatePageLayout,
  validateSiteHeaderFooter,
  validateSitePages,
  pageBlocks,
  pageLinkIds,
  pageMediaIds,
  pageRecordIds,
  placedGlobalIds,
  headerFooterLinks,
} from "../site-checks.js";
import { blueprintHeaderFooter, blueprintSitePages } from "./move.js";
import { checkDesignAccessibility } from "../site-accessibility.js";
import { customElementPaths } from "./lock.js";
import { changedBuilderPages, withRestoredLayout } from "../builder-revisions.js";
import { convertLayout } from "./convert.js";
import { blueprintCss } from "./css.js";

const id = (n: number) => `0b4d3c1e-5a6f-4e2d-9c8b-${String(n).padStart(12, "0")}`;
const RECORD = id(1);
const MEDIA = id(2);
const PAGE = id(3);
const GLOBAL = id(4);
const theme = { spacing: 1, corner: 6, borderWidth: 2 };
let made = 0;
const makeId = () => `n${String((made += 1)).padStart(8, "0")}`;

const BLOCKS: readonly SitePageBlock[] = [
  { type: "heading", level: 3, text: "Hours" },
  { type: "text", paragraphs: ["One", "Two"] },
  {
    type: "richtext",
    content: [
      {
        type: "paragraph",
        runs: [{ text: "See", bold: true, link: { type: "page", pageId: PAGE } }],
      },
    ],
  },
  { type: "image", recordId: RECORD, description: "A pier", caption: "1910" },
  { type: "media", mediaId: MEDIA, description: "A map" },
  {
    type: "links",
    items: [
      { label: "Home", link: { type: "home" } },
      { label: "Pier", link: { type: "record", recordId: RECORD } },
    ],
  },
  { type: "form", kind: "donation_offer", intro: "Thank you" },
  { type: "search", label: "Look" },
  { type: "recent", heading: "New", count: 4 },
  { type: "decades" },
  { type: "collections", heading: "Ours" },
  { type: "tree", recordId: RECORD },
  { type: "map", places: [{ recordId: RECORD }] },
  { type: "global", globalId: GLOBAL },
];
const pagesOf = (page: object): SitePages => {
  const read = validateSitePages({
    pages: [{ id: PAGE, title: "Visit", address: "/visit", blocks: [], ...page }],
    globals: [
      { id: GLOBAL, name: "Hours", blocks: [{ type: "heading", level: 2, text: "Hours" }] },
    ],
  });
  if (!read.ok) throw new Error(JSON.stringify(read.issues));
  return read.value;
};
const moved = (pages: SitePages) => blueprintSitePages(pages, theme, makeId);

describe("moving a page to Blueprint's format (T-199d)", () => {
  it("keeps every block's words, links, pictures and records", () => {
    const before = pagesOf({ blocks: BLOCKS });
    const after = moved(before);
    expect(after).toMatchObject({ switched: [PAGE], kept: [] });
    const page = after.pages.pages[0];
    if (!page) throw new Error("no page");
    expect([isBuilderPage(page), page.blocks, page.layout]).toEqual([true, [], undefined]);
    for (const ids of [pageRecordIds, pageMediaIds, pageLinkIds])
      expect([...ids(after.pages)].sort()).toEqual([...ids(before)].sort());
    expect(placedGlobalIds(page)).toEqual([GLOBAL]);
    const shown = pageBlocks(page);
    const same = ["heading", "richtext", "form", "recent", "decades", "collections", "tree", "map"];
    for (const type of same)
      expect(shown).toContainEqual(BLOCKS.filter((b) => b.type === type).at(-1));
    expect(JSON.stringify(shown)).toContain('"One"');
    expect(JSON.stringify(shown)).toContain('"A pier"');
    // It reads back as saved, and moving it again changes nothing.
    expect(validateSitePages(JSON.parse(JSON.stringify(after.pages)))).toEqual({
      ok: true,
      value: after.pages,
    });
    expect(moved(after.pages)).toMatchObject({ switched: [], kept: [], pages: after.pages });
  });

  it("has a place for every widget today's builder has", () => {
    const settings: Record<string, object> = {
      heading: { level: 2, text: "A" },
      text: { paragraphs: ["A"] },
      image: { recordId: RECORD, description: "A" },
      media: { mediaId: MEDIA, description: "A" },
      links: { items: [{ label: "A", link: { type: "home" } }] },
      form: { kind: "contact" },
      items: { recordId: RECORD, count: 3 },
      tree: { recordId: RECORD },
      featured: { recordId: RECORD, description: "A" },
      recent: { count: 3 },
      filmstrip: { frames: [{ recordId: RECORD }] },
      departures: { count: 3 },
      postcard: { recordId: RECORD, description: "A" },
      map: { places: [{ recordId: RECORD }] },
      random: { count: 3 },
      richtext: { content: [{ type: "paragraph", runs: [{ text: "A" }] }] },
      institution: { recordId: RECORD },
      recordfiles: { recordId: RECORD, show: "download" },
      button: { label: "Go", link: { type: "home" }, look: "secondary" },
      spacer: { size: "5" },
      gallery: { items: [{ recordId: RECORD, description: "A" }] },
      video: { provider: "vimeo", videoId: "123", title: "A" },
      accordion: { items: [{ title: "A", paragraphs: ["B"] }] },
      tabs: {
        items: [
          { title: "A", paragraphs: ["B"] },
          { title: "C", paragraphs: ["D"] },
        ],
      },
      icons: { items: [{ icon: "photograph", text: "A" }] },
      hero: { heading: "A", picture: { recordId: RECORD, description: "A" } },
      menu: { menu: "footer" },
      global: { globalId: GLOBAL },
    };
    const header = new Set(["logo", "menu", "sitesearch"]);
    for (const widget of WIDGET_TYPES) {
      const layout = {
        sections: [
          {
            id: "sec001",
            kind: "section",
            children: [
              {
                id: "col001",
                kind: "column",
                span: { desktop: 12 },
                children: [
                  { id: "wid001", kind: "widget", widget, settings: settings[widget] ?? {} },
                ],
              },
            ],
          },
        ],
      } as unknown as PageLayout;
      const blueprint = convertLayout(layout, theme);
      if (header.has(widget)) {
        const read = validateSiteHeaderFooter({ header: { blocks: [], blueprint } });
        expect([widget, read.ok]).toEqual([widget, true]);
        // A search box may be on a page, and since T-206c a menu too.
        if (widget === "logo") expect(validateBlueprint(blueprint).ok).toBe(false);
        continue;
      }
      if (widget === "icons") {
        const read = validatePageLayout(layout);
        // Only a real icon: the check is the block's own.
        expect(validateBlueprint(blueprint).ok).toBe(read.ok);
        continue;
      }
      expect([widget, validateBlueprint(blueprint)]).toMatchObject([widget, { ok: true }]);
    }
  });

  it("moves questions, tabs, galleries, icon lists and banners into the builder's own widgets (S-727)", () => {
    const widgets = [
      { widget: "accordion", settings: { items: [{ title: "Q", paragraphs: ["A", "B"] }] } },
      {
        widget: "tabs",
        settings: {
          items: [
            { title: "One", paragraphs: ["1"] },
            { title: "Two", paragraphs: ["2"] },
          ],
        },
      },
      {
        widget: "gallery",
        settings: {
          heading: "Pictures",
          items: [
            { recordId: RECORD, description: "A pier", caption: "1910" },
            { mediaId: MEDIA, description: "A map" },
          ],
        },
        style: { desktop: { background: "surface" } },
      },
      { widget: "icons", settings: { items: [{ icon: "book", text: "Books" }] } },
      {
        widget: "hero",
        settings: {
          heading: "Welcome",
          text: "Come in.",
          picture: { recordId: RECORD, description: "The hall" },
          button: { label: "Visit", link: { type: "page", pageId: PAGE } },
        },
      },
    ];
    const layout = {
      sections: [
        {
          id: "sec001",
          kind: "section",
          children: [
            {
              id: "col001",
              kind: "column",
              span: { desktop: 12 },
              children: widgets.map((w, i) => ({ id: `wid00${String(i)}`, kind: "widget", ...w })),
            },
          ],
        },
      ],
    } as unknown as PageLayout;
    expect(validatePageLayout(layout).ok).toBe(true);
    const before = pagesOf({ layout });
    const after = moved(before);
    expect(after).toMatchObject({ switched: [PAGE], kept: [] });
    for (const ids of [pageRecordIds, pageMediaIds, pageLinkIds])
      expect([...ids(after.pages)].sort()).toEqual([...ids(before)].sort());
    const elements = convertLayout(layout, theme).elements;
    const column = elements[0]?.elType === "section" ? elements[0].elements[0] : undefined;
    const kinds = (column?.elements ?? []).map((e) =>
      e.elType === "widget"
        ? e.widgetType
        : e.elements.map((c) => c.elType === "widget" && c.widgetType),
    );
    expect(kinds).toEqual([
      "accordion",
      "tabs",
      ["heading", "gallery"],
      "icon-list",
      "call-to-action",
    ]);
    const words = JSON.stringify(elements);
    for (const word of ["Q", "Pictures", "1910", "A pier", "Books", "Welcome", "Come in.", "Visit"])
      expect(words).toContain(`"${word}"`);
    // The gallery's style is its Box's.
    expect(words).toContain('"background":{"type":"classic","color":"globals/surface"}');
  });

  it("keeps styles on every device", () => {
    const layout = {
      sections: [
        {
          id: "sec001",
          kind: "section",
          style: {
            desktop: { background: "surface", width: "wide", paddingTop: "6", minHeight: "medium" },
            phone: { paddingTop: "2" },
            hide: ["tablet"],
          },
          children: [
            {
              id: "col001",
              kind: "column",
              span: { desktop: 8, tablet: 6 },
              children: [
                {
                  id: "wid001",
                  kind: "widget",
                  widget: "heading",
                  settings: { level: 2, text: "A" },
                  style: {
                    desktop: {
                      color: "accent",
                      font: "heading",
                      size: "2xl",
                      weight: "bold",
                      align: "center",
                      width: "text",
                      border: "theme",
                      corner: "round",
                    },
                    tablet: { size: "24px" },
                  },
                },
                {
                  id: "box001",
                  kind: "box",
                  flow: { desktop: "grid", phone: "column" },
                  gridColumns: { desktop: 3 },
                  gap: "2",
                  children: [],
                },
              ],
            },
            { id: "col002", kind: "column", span: { desktop: 4, tablet: 6 }, children: [] },
          ],
        },
      ],
    } as unknown as PageLayout;
    expect(validatePageLayout(layout).ok).toBe(true);
    const blueprint = convertLayout(layout, theme);
    expect(validateBlueprint(blueprint).ok).toBe(true);
    const css = blueprintCss(blueprint.elements, {
      fontStack: () => "serif",
      pictureUrl: () => undefined,
      asset: (name) => `/${name}.svg`,
    });
    for (const rule of [
      ".bpb .bpb-el-sec001{--bpb-col-gap: 0.75rem;background-color: var(--bpb-c-surface);",
      "max-width: 992px;",
      "min-height: 384px;",
      "padding: 32px 20px 32px 20px;",
      "width: 66.667%;",
      "color: var(--bpb-c-accent);",
      "font-family: var(--bpb-f-heading-family)",
      "font-weight: 700;font-size: 2rem;",
      "border-style: solid;border-width: 2px 2px 2px 2px;border-color: var(--bpb-c-border);",
      "border-radius: 24px 24px 24px 24px; overflow: hidden;",
      "width: 44rem; max-width: 100%;align-self: center;",
      "grid-template-columns: repeat(3, minmax(0, 1fr));gap: 0.5rem;display: grid;",
    ])
      expect(css).toContain(rule);
    const tablet = css.slice(css.indexOf("@media (max-width:63.99rem)"));
    expect(tablet).toContain("font-size: 24px;");
    expect(tablet).toContain("repeat(3, minmax(0, 1fr))");
    const phone = css.slice(css.indexOf("@media (max-width:47.99rem)"));
    expect(phone).toContain("padding: 8px 20px 32px 20px;");
    expect(phone).toContain("repeat(1, minmax(0, 1fr))");
    expect(JSON.stringify(blueprint)).toContain('"_hide_tablet":"yes"');
  });

  it("leaves a page as it was, by name, when it wouldn't pass its check", () => {
    const before = pagesOf({ blocks: BLOCKS });
    const spoiled = {
      ...before,
      pages: before.pages.map((p) => ({ ...p, blocks: [{ type: "nonsense" }] })),
    } as unknown as SitePages;
    expect(moved(spoiled)).toMatchObject({ switched: [], kept: [PAGE], pages: spoiled });
  });
});

describe("pages that hold Blueprint's format (T-199d)", () => {
  const widget = (widgetType: string, settings: object) => ({
    blueprint: {
      v: 1,
      elements: [
        {
          id: "s1",
          elType: "container",
          settings: {},
          elements: [{ id: "w1", elType: "widget", widgetType, settings }],
        },
      ],
    },
  });
  const wrong = (page: object) => {
    const read = validateSitePages({
      pages: [{ id: PAGE, title: "Visit", address: "/visit", blocks: [], ...page }],
    });
    return read.ok ? [] : read.issues.map((i) => `${i.code} ${i.path.join(".")}`);
  };
  const at = "pages.0.blueprint.elements.0.elements.0";

  it("are held to the same rules as any page", () => {
    const form = { id: "w2", elType: "widget", widgetType: "site-form", settings: {} };
    const two = widget("site-form", {});
    two.blueprint.elements[0]?.elements.push(form);
    expect(wrong(two)).toEqual(["one_form pages.0.blocks"]);
    expect(wrong({ ...widget("spacer", {}), blocks: [{ type: "decades" }] })).toEqual([
      "blocks_with_layout pages.0.blueprint",
    ]);
    expect(wrong({ ...widget("spacer", {}), layout: { sections: [] } })).toEqual([
      "blocks_with_layout pages.0.blueprint",
    ]);
    expect(wrong(widget("site-logo", {}))).toEqual([`not_here ${at}.widgetType`]);
    expect(wrong(widget("oculus-block", { block: { type: "global", globalId: GLOBAL } }))).toEqual([
      `unknown_global ${at}.settings.block.globalId`,
    ]);
    expect(wrong(widget("oculus-block", { block: { type: "nonsense" } }))).toEqual([
      `unknown_block ${at}.settings.block.type`,
    ]);
    const link = { link: { type: "page", pageId: id(9) } };
    expect(wrong(widget("heading", { title: "A", link }))).toEqual([
      `unknown_page ${at}.settings.link.items.0.link.pageId`,
    ]);
  });

  it("are kept as revisions, and put back over either format", () => {
    const old = pagesOf({ layout: layoutFromBlocks(BLOCKS, makeId) });
    const next = moved(old).pages;
    expect(changedBuilderPages(old, next).map((p) => p.id)).toEqual([PAGE]);
    expect(changedBuilderPages(next, next)).toEqual([]);
    const layout = old.pages[0]?.layout;
    const blueprint = next.pages[0]?.blueprint;
    if (!layout || !blueprint) throw new Error("no page");
    expect(withRestoredLayout(next, PAGE, layout)).toEqual(old);
    expect(withRestoredLayout(old, PAGE, blueprint)).toEqual(next);
  });

  it("are checked for accessibility, but not the pictures that are decoration", () => {
    const find = (page: object) =>
      checkDesignAccessibility({
        menus: { main: [], footer: [] },
        pages: pagesOf(page),
        headerFooter: { header: { blocks: [] }, footer: { blocks: [] } },
      }).map((f) => f.code);
    const image = { recordId: RECORD };
    expect(find(widget("image", { image }))).toContain("image_description_unhelpful");
    expect(find(widget("image", { image, decorative: "yes" }))).toEqual([]);
    expect(find(widget("spacer", { _background: { image } }))).toEqual([]);
  });

  it("say where they step outside the theme", () => {
    const page = widget("button-group", {
      buttons: [{ _id: "a", text: "Go" }],
      btn_text_color: "#ff0000",
      primary_color: "globals/accent",
      btn_text_typography: { family: "inter" },
      btn_bg: { color: "globals/accent" },
      btn_border: { style: "solid", color: "#000" },
    });
    const read = validateBlueprint(page.blueprint);
    if (!read.ok) throw new Error(JSON.stringify(read.issues));
    expect(customElementPaths(read.value.elements).map((p) => p.slice(4).join("."))).toEqual([
      "btn_text_color",
      "btn_text_typography.family",
      "btn_border.color",
    ]);
  });
});

describe("a header and footer in Blueprint's format (T-199d)", () => {
  const layout = layoutFromBlocks(
    [
      { type: "logo" },
      { type: "menu", menu: "main" },
      { type: "links", items: [{ label: "Visit", link: { type: "page", pageId: PAGE } }] },
    ] as unknown as SitePageBlock[],
    makeId,
  );

  it("moves a built one, keeps the links it is checked by, and leaves a plain one", () => {
    const read = validateSiteHeaderFooter({
      header: { blocks: [], layout },
      footer: { blocks: [{ type: "heading", level: 2, text: "Visit" }] },
    });
    if (!read.ok) throw new Error(JSON.stringify(read.issues));
    const after = blueprintHeaderFooter(read.value, theme);
    expect(after).toMatchObject({ switched: ["header"], kept: [] });
    expect(after.headerFooter.footer).toEqual(read.value.footer);
    expect(headerFooterLinks(after.headerFooter).map((l) => l.link)).toEqual([
      { type: "page", pageId: PAGE },
    ]);
    expect(validateSiteHeaderFooter(JSON.parse(JSON.stringify(after.headerFooter)))).toEqual({
      ok: true,
      value: after.headerFooter,
    });
    expect(blueprintHeaderFooter(after.headerFooter, theme).switched).toEqual([]);
  });

  it("refuses what doesn't go there", () => {
    const wrong = (widgetType: string, settings: object, box: object = {}) => {
      const blueprint = {
        v: 1,
        elements: [
          {
            id: "s1",
            elType: "container",
            settings: box,
            elements: [{ id: "w1", elType: "widget", widgetType, settings }],
          },
        ],
      };
      const read = validateSiteHeaderFooter({ footer: { blocks: [], blueprint } });
      return read.ok ? [] : read.issues.map((i) => i.code);
    };
    expect(wrong("nav-menu", { menu: "footer" })).toEqual([]);
    expect(wrong("site-form", {})).toEqual(["not_here"]);
    expect(wrong("image", {})).toEqual(["not_here"]);
    expect(wrong("oculus-block", { block: { type: "decades" } })).toEqual(["not_here"]);
    expect(wrong("spacer", {}, { background: { image: { recordId: RECORD } } })).toEqual([
      "not_here",
    ]);
  });
});
