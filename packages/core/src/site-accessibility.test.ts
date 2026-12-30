// The accessibility check at publish (T-083, D-027, D-162): what blocks,
// what only warns, and what passes. Every name here is invented.
import { describe, expect, it } from "vitest";
import type { BlueprintPage } from "./blueprint/types.js";
import { newRecordId } from "./record-id.js";
import { checkDesignAccessibility, type DesignForAccessibility } from "./site-accessibility.js";
import { EMPTY_HEADER_FOOTER, type SiteHeaderFooter } from "./site-header-footer.js";
import { EMPTY_MENUS, type MenuItem, type SiteMenus } from "./site-menus.js";
import { EMPTY_PAGES, type PageBlock, type SitePages } from "./site-pages.js";

const design = (extra: Partial<DesignForAccessibility> = {}): DesignForAccessibility => ({
  menus: EMPTY_MENUS,
  pages: EMPTY_PAGES,
  headerFooter: EMPTY_HEADER_FOOTER,
  ...extra,
});

const pageId = "6f1c2a1e-0b7d-4c61-9a52-3f1d9b0e7a11";
const pageWith = (
  blocks: readonly PageBlock[],
  title = "About the invented archive",
): SitePages => ({
  pages: [{ id: pageId, title, address: "/about", blocks }],
});
const menuOf = (main: readonly MenuItem[], footer: readonly MenuItem[] = []): SiteMenus => ({
  main,
  footer,
});
const image = (description: string, caption?: string): PageBlock => ({
  type: "image",
  recordId: newRecordId(),
  description,
  ...(caption === undefined ? {} : { caption }),
});
const url = (label: string, address: string): MenuItem => ({
  label,
  link: { type: "url", url: address },
});

const found = (d: DesignForAccessibility) =>
  checkDesignAccessibility(d).map((f) => `${f.severity}:${f.code}`);

describe("the accessibility check at publish", () => {
  it("passes an empty design and a well-made one", () => {
    expect(checkDesignAccessibility(design())).toEqual([]);
    const good = design({
      logoDescription: "Invented County Historical Society",
      menus: menuOf(
        [
          { label: "Home", link: { type: "home" } },
          { label: "About us", link: { type: "page", pageId } },
          url("Visit the county library", "https://library.invented.org/"),
        ],
        [{ label: "Search the collection", link: { type: "search", query: "lanterns" } }],
      ),
      pages: pageWith([
        { type: "heading", level: 2, text: "Our history" },
        { type: "heading", level: 3, text: "The 1920s" },
        { type: "text", paragraphs: ["Founded by invented people in 1923."] },
        image("Photo 1923 of Main Street, looking north", "Main Street in 1923"),
        image("A brass lantern on a wooden table"),
        {
          type: "links",
          items: [{ label: "Our lanterns", link: { type: "search", query: "lantern" } }],
        },
      ]),
      headerFooter: {
        header: { blocks: [{ type: "heading", level: 3, text: "Open Tuesdays" }] },
        footer: { blocks: [{ type: "text", paragraphs: ["Invented Road 1"] }] },
      },
    });
    expect(checkDesignAccessibility(good)).toEqual([]);
  });

  it.each([
    "IMG_1234.JPG",
    "lantern-final.png",
    "DSC01234",
    "PXL_20240101_120000",
    "scan 003",
    "image",
    "Photo",
    "  picture of ",
    "Alt text",
    "logo",
    "***",
    "🙂",
  ])("blocks an image described only as %j", (description) => {
    const findings = checkDesignAccessibility(design({ pages: pageWith([image(description)]) }));
    expect(findings).toHaveLength(1);
    expect(findings[0]).toMatchObject({
      severity: "serious",
      code: "image_description_unhelpful",
      path: ["pages", 0, "blocks", 0, "description"],
      key: `pages/${pageId}/blocks/0`,
    });
    expect(findings[0]?.message).toContain('Page "About the invented archive", block 1');
  });

  it("checks the global blocks too, where they are kept (T-088f1)", () => {
    const globalId = "0c9a7e52-41d3-4b6f-8a2e-5d7f1c3b9e04";
    const pages: SitePages = {
      pages: [
        { id: pageId, title: "About", address: "/about", blocks: [{ type: "global", globalId }] },
      ],
      globals: [{ id: globalId, name: "Opening hours", blocks: [image("image.jpg")] }],
    };
    const findings = checkDesignAccessibility(design({ pages }));
    expect(findings).toHaveLength(1);
    expect(findings[0]).toMatchObject({
      severity: "serious",
      code: "image_description_unhelpful",
      path: ["pages", "globals", 0, "blocks", 0, "description"],
      key: `globals/${globalId}/blocks/0`,
    });
  });

  it("blocks a logo whose description says nothing, and passes a real one", () => {
    expect(found(design({ logoDescription: "logo.png" }))).toEqual([
      "serious:image_description_unhelpful",
    ]);
    expect(found(design({ logoDescription: "Logo" }))).toEqual([
      "serious:image_description_unhelpful",
    ]);
    expect(found(design({ logoDescription: "Invented Historical Society logo" }))).toEqual([]);
  });

  it("blocks a link label a screen reader can't say, wherever the link is", () => {
    const arrow = { label: "→", link: { type: "home" } } as const;
    expect(found(design({ menus: menuOf([arrow]) }))).toEqual(["serious:link_no_name"]);
    expect(found(design({ menus: menuOf([], [arrow]) }))).toEqual(["serious:link_no_name"]);
    expect(found(design({ pages: pageWith([{ type: "links", items: [arrow] }]) }))).toEqual([
      "serious:link_no_name",
    ]);
    const hf: SiteHeaderFooter = {
      header: { blocks: [] },
      footer: { blocks: [{ type: "links", items: [arrow] }] },
    };
    const findings = checkDesignAccessibility(design({ headerFooter: hf }));
    expect(findings.map((f) => f.code)).toEqual(["link_no_name"]);
    expect(findings[0]?.path).toEqual(["headerFooter", "footer", "blocks", 0, "items", 0, "label"]);
  });

  it("warns about vague link text", () => {
    for (const label of ["Click here", "read more", "More…", "HERE"]) {
      expect(found(design({ menus: menuOf([{ label, link: { type: "home" } }]) }))).toEqual([
        "minor:link_text_vague",
      ]);
    }
    expect(
      found(
        design({ menus: menuOf([{ label: "Read more about lanterns", link: { type: "home" } }]) }),
      ),
    ).toEqual([]);
  });

  it("warns when one label goes to two places, but not when it goes to the same place", () => {
    const twice = menuOf([
      { label: "Collections", link: { type: "home" } },
      { label: "collections", link: { type: "search", query: "x" } },
    ]);
    const findings = checkDesignAccessibility(design({ menus: twice }));
    expect(findings.map((f) => f.code)).toEqual(["link_labels_clash"]);
    expect(findings[0]?.key).toBe("menus/main/1");
    const same = menuOf([
      { label: "Home", link: { type: "home" } },
      { label: "Home", link: { type: "home" } },
    ]);
    expect(found(design({ menus: same }))).toEqual([]);
    // Different menus are different places on the page: no warning.
    const split = menuOf(
      [{ label: "Collections", link: { type: "home" } }],
      [{ label: "Collections", link: { type: "search", query: "x" } }],
    );
    expect(found(design({ menus: split }))).toEqual([]);
  });

  it.each([
    "http://localhost:3000/",
    "https://archive.local/",
    "https://intranet.lan/x",
    "https://www.example.com/",
    "https://site.test/",
    "http://192.168.1.20/",
    "http://10.0.0.5/",
    "https://127.0.0.1/",
    "http://[::1]/",
    "https://[fd00::1]/",
  ])("warns that a link to %s may be broken", (address) => {
    expect(found(design({ menus: menuOf([url("Our catalogue", address)]) }))).toEqual([
      "minor:link_may_be_broken",
    ]);
  });

  it("warns about an http: link to a real host, and passes https:", () => {
    expect(
      found(design({ menus: menuOf([url("County library", "http://library.invented.org/")]) })),
    ).toEqual(["minor:link_not_secure"]);
    expect(found(design({ menus: menuOf([url("County library", "https://8.8.8.8/")]) }))).toEqual(
      [],
    );
  });

  it("warns about a skipped heading level on a page, not in the header or footer", () => {
    expect(
      found(design({ pages: pageWith([{ type: "heading", level: 3, text: "Hours" }]) })),
    ).toEqual(["minor:heading_skipped"]);
    // Once is enough for a page.
    expect(
      found(
        design({
          pages: pageWith([
            { type: "heading", level: 3, text: "Hours" },
            { type: "heading", level: 3, text: "Prices" },
          ]),
        }),
      ),
    ).toEqual(["minor:heading_skipped"]);
  });

  it("warns about a heading with nothing to read", () => {
    expect(
      found(design({ pages: pageWith([{ type: "heading", level: 2, text: "* * *" }]) })),
    ).toEqual(["minor:heading_not_descriptive"]);
  });

  it("warns about a caption that repeats the description", () => {
    expect(
      found(design({ pages: pageWith([image("A brass lantern", "A brass lantern.")]) })),
    ).toEqual(["minor:image_caption_repeats"]);
  });

  it("warns about long text in capitals, not short or mixed text", () => {
    const text = (p: string): PageBlock => ({ type: "text", paragraphs: [p] });
    expect(
      found(design({ pages: pageWith([text("THE MUSEUM IS CLOSED FOR THE HOLIDAYS")]) })),
    ).toEqual(["minor:text_all_capitals"]);
    expect(found(design({ pages: pageWith([text("CLOSED MONDAYS")]) }))).toEqual([]);
    expect(found(design({ pages: pageWith([text("The NAACP and the WPA records")]) }))).toEqual([]);
    expect(found(design({ pages: pageWith([text("1923 — 1931 — 1945 — 1950 — 1962")]) }))).toEqual(
      [],
    );
  });

  it("warns about two pages with the same title", () => {
    const pages: SitePages = {
      pages: [
        { id: pageId, title: "Visit", address: "/visit", blocks: [] },
        {
          id: "0d3f6b9c-7c1e-4b0a-8f45-2b6d1e9c3a77",
          title: "visit!",
          address: "/visit-us",
          blocks: [],
        },
      ],
    };
    const findings = checkDesignAccessibility(design({ pages }));
    expect(findings.map((f) => f.code)).toEqual(["page_title_duplicate"]);
    expect(findings[0]?.key).toBe("pages/0d3f6b9c-7c1e-4b0a-8f45-2b6d1e9c3a77/title");
  });

  it("lists serious findings before minor ones and freezes them", () => {
    const findings = checkDesignAccessibility(
      design({
        menus: menuOf([{ label: "click here", link: { type: "home" } }]),
        pages: pageWith([image("image.jpg")]),
      }),
    );
    expect(findings.map((f) => f.severity)).toEqual(["serious", "minor"]);
    expect(Object.isFrozen(findings)).toBe(true);
    expect(Object.isFrozen(findings[0])).toBe(true);
    expect(Object.isFrozen(findings[0]?.path)).toBe(true);
  });
});

describe("pages of Blueprint's editor at publish (T-199f)", () => {
  const colors = {
    page: "#ffffff",
    text: "#222222",
    heading: "#111111",
    link: "#0b57a4",
    headerBackground: "#222222",
    headerText: "#eeeeee",
    headerTitle: "#ffffff",
  } as unknown as NonNullable<DesignForAccessibility["theme"]>["colors"];
  const faint = (title_color: string) => ({
    v: 1 as const,
    elements: [
      {
        id: "b1",
        elType: "container",
        settings: {},
        elements: [
          {
            id: "h1",
            elType: "widget",
            widgetType: "heading",
            settings: { title: "Hours", title_color },
          },
        ],
      },
    ] as unknown as BlueprintPage["elements"],
  });
  const page = (blueprint: BlueprintPage): SitePages => ({
    pages: [{ id: pageId, title: "Visit", address: "/visit", blocks: [], blueprint }],
  });
  const theme = { colors, baseSize: 16 };

  it("stops words too faint to read, at their element, and only warns with Advanced design", () => {
    const locked = checkDesignAccessibility(design({ theme, pages: page(faint("#dddddd")) }));
    expect(locked).toHaveLength(1);
    expect(locked[0]).toMatchObject({
      severity: "serious",
      code: "builder_text_contrast",
      path: ["pages", 0, "blueprint", "elements", 0, "elements", 0, "settings", "title_color"],
    });
    expect(found(design({ theme, pages: page(faint("#dddddd")), advancedDesign: true }))).toEqual([
      "minor:builder_text_contrast",
    ]);
    expect(found(design({ theme, pages: page(faint("#1d3557")) }))).toEqual([]);
  });

  it("warns of the site's own picture with nothing that says what it shows (S-1899)", () => {
    const own = (settings: object): BlueprintPage => ({
      v: 1,
      elements: [
        {
          ...{ id: "b1", elType: "container", settings: {} },
          elements: [{ id: "w1", elType: "widget", widgetType: "image", settings }],
        },
      ] as unknown as BlueprintPage["elements"],
    });
    const checked = (alt: string, more = {}) =>
      found(design({ theme, pages: page(own({ image: { mediaId: pageId, alt }, ...more })) }));
    expect(checked("IMG_1234.jpg")).toEqual(["minor:image_description_unhelpful"]);
    expect(checked("")).toEqual(["minor:image_description_unhelpful"]);
    expect(checked("", { decorative: "yes" })).toEqual([]);
    expect(checked("The reading room in 1912")).toEqual([]);
  });

  it("waits for what is hidden on the live site until it is shown there (S-1895)", () => {
    const unfinished = (settings: object): BlueprintPage => ({
      v: 1,
      elements: [
        {
          ...{ id: "b1", elType: "container", settings },
          elements: [
            {
              ...{ id: "w1", elType: "widget", widgetType: "image" },
              settings: { image: { mediaId: pageId, alt: "IMG_1234.jpg" } },
            },
          ],
        },
      ] as unknown as BlueprintPage["elements"],
    });
    expect(found(design({ theme, pages: page(unfinished({})) }))).not.toEqual([]);
    expect(found(design({ theme, pages: page(unfinished({ _draft: "yes" })) }))).toEqual([]);
  });

  it("hears a box that is one link by the words in it, and stops one with none (S-1453)", () => {
    const box = (...elements: object[]) => ({
      v: 1 as const,
      elements: [
        {
          ...{ id: "b1", elType: "container" },
          settings: { link: { link: { type: "home" } } },
          elements,
        },
      ] as unknown as BlueprintPage["elements"],
    });
    const widget = (widgetType: string, settings: object) => ({
      ...{ id: widgetType, elType: "widget", widgetType, settings },
    });
    const spacer = widget("spacer", {});
    for (const inside of [
      widget("heading", { title: "Hours" }),
      widget("text-editor", { editor: [{ type: "paragraph", runs: [{ text: "Our hours" }] }] }),
      widget("image", { image: { mediaId: pageId, alt: "The reading room" } }),
      widget("icon-box", { title: "Hours", title_tag: "div" }),
    ]) {
      expect([
        inside.widgetType,
        found(design({ theme, pages: page(box(spacer, inside)) })),
      ]).toEqual([inside.widgetType, []]);
    }
    expect(found(design({ theme, pages: page(box(spacer)) }))).toEqual(["serious:link_no_name"]);
  });

  it("measures a header on the header's own colours", () => {
    const headerFooter = (color: string): SiteHeaderFooter => ({
      ...EMPTY_HEADER_FOOTER,
      header: { blocks: [], blueprint: faint(color) },
    });
    expect(found(design({ theme, headerFooter: headerFooter("#dddddd") }))).toEqual([]);
    expect(found(design({ theme, headerFooter: headerFooter("#1d3557") }))).toEqual([
      "serious:builder_text_contrast",
    ]);
  });
});
