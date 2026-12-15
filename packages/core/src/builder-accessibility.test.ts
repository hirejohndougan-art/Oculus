// The accessibility check of builder pages (T-131e, D-247, D-027): contrast
// on the background a widget really stands on, links and boxes to type in,
// small text, and the widgets' own content checked in reading order.
// Locked to the theme, contrast failures are serious; with Advanced design
// on, the same findings are warnings. Every name here is invented.
import { describe, expect, it } from "vitest";
import { checkLayout, type PageLayout } from "./builder-layout.js";
import { checkLayoutAccessibility } from "./builder-accessibility.js";
import type { Issue } from "./issues.js";
import { newRecordId } from "./record-id.js";
import { checkDesignAccessibility } from "./site-accessibility.js";
import { EMPTY_HEADER_FOOTER } from "./site-header-footer.js";
import { EMPTY_MENUS } from "./site-menus.js";
import { checkBlock, validateSitePages } from "./site-pages.js";
import { STARTER_THEMES } from "./starter-themes.js";

const starter = STARTER_THEMES[0];
if (starter === undefined) throw new Error("no starter theme");
const colors = starter.colors;

function layout(input: unknown): PageLayout {
  const issues: Issue[] = [];
  const out = checkLayout(input, [], issues, checkBlock);
  if (out === undefined) throw new Error(JSON.stringify(issues));
  return out;
}

const one = (widget: unknown, sectionStyle?: unknown) =>
  layout({
    sections: [
      {
        id: "sec001",
        kind: "section",
        ...(sectionStyle === undefined ? {} : { style: sectionStyle }),
        children: [{ id: "col001", kind: "column", span: { desktop: 12 }, children: [widget] }],
      },
    ],
  });

const text = (style?: unknown, w = "text") => ({
  id: "wid001",
  kind: "widget",
  widget: w,
  settings:
    w === "text"
      ? { paragraphs: ["Open on Saturdays."] }
      : w === "search"
        ? {}
        : { items: [{ label: "Hours", link: { type: "home" } }] },
  ...(style === undefined ? {} : { style }),
});

const run = (l: PageLayout, advancedDesign = false) =>
  checkLayoutAccessibility({
    layout: l,
    colors,
    baseSize: 16,
    advancedDesign,
    path: ["pages", 0, "layout"],
    key: "pages/p1/layout",
    where: 'Page "Visit"',
  });

describe("a builder page's own choices", () => {
  it("finds nothing when only the theme's own pairs are used", () => {
    expect(run(one(text()))).toEqual([]);
    expect(run(one(text({ desktop: { color: "text", background: "surface" } })))).toEqual([]);
  });

  it("is serious when words don't stand out from the background they inherit", () => {
    // The section's background is the text's own colour: unreadable.
    const inherited = run(one(text(), { desktop: { background: "text" } }));
    expect(inherited.map((f) => f.code)).toEqual(["builder_text_contrast"]);
    const own = run(one(text({ desktop: { color: "text" } }), { desktop: { background: "text" } }));
    expect(own[0]).toMatchObject({
      severity: "serious",
      code: "builder_text_contrast",
      key: "pages/p1/layout/wid001/desktop/text",
      path: ["pages", 0, "layout", "sections", 0, "children", 0, "children", 0, "style"],
    });
    expect(own[0]?.message).toContain("WCAG 1.4.3");
  });

  it("checks custom colours, and lets large text pass at 3:1", () => {
    const grey = one(text({ desktop: { color: "#777777", background: "#ffffff" } }));
    expect(run(grey).map((f) => f.code)).toEqual(["builder_text_contrast"]);
    const large = one(text({ desktop: { color: "#888888", background: "#ffffff", size: "3xl" } }));
    expect(run(large)).toEqual([]);
  });

  it("checks each device with the values it inherits", () => {
    const phoneOnly = one(
      text({
        desktop: { color: "#111111", background: "#ffffff" },
        phone: { background: "#222222" },
      }),
    );
    expect(run(phoneOnly).map((f) => f.key)).toEqual(["pages/p1/layout/wid001/phone/text"]);
  });

  it("checks links and boxes to type in on a background the theme didn't check", () => {
    const links = run(one(text({ desktop: { background: "link" } }, "links")));
    expect(links.map((f) => f.code)).toContain("builder_link_contrast");
    const search = run(one(text({ desktop: { background: "inputBorder" } }, "search")));
    expect(search.map((f) => f.code)).toContain("builder_control_contrast");
  });

  it("warns about text smaller than 12 pixels", () => {
    expect(run(one(text({ desktop: { size: "10px" } })))).toEqual([
      expect.objectContaining({ severity: "minor", code: "builder_text_small" }),
    ]);
  });

  it("turns serious findings into warnings with Advanced design on", () => {
    const l = one(text({ desktop: { color: "#777777", background: "#ffffff" } }));
    expect(run(l, true).map((f) => f.severity)).toEqual(["minor"]);
  });
});

describe("builder pages in the design's check", () => {
  const design = (pageInput: unknown, advancedDesign = false) => {
    const pages = validateSitePages({ pages: [pageInput] });
    if (!pages.ok) throw new Error(JSON.stringify(pages.issues));
    return checkDesignAccessibility({
      menus: EMPTY_MENUS,
      pages: pages.value,
      headerFooter: EMPTY_HEADER_FOOTER,
      theme: { colors, baseSize: 16 },
      advancedDesign,
    });
  };
  const id = newRecordId();
  const page = (widgets: unknown[], style?: unknown) => ({
    id,
    title: "Visit",
    address: "/visit",
    blocks: [],
    layout: {
      sections: [
        {
          id: "sec001",
          kind: "section",
          children: [
            {
              id: "col001",
              kind: "column",
              span: { desktop: 12 },
              children: widgets,
              ...(style === undefined ? {} : { style }),
            },
          ],
        },
      ],
    },
  });

  it("checks the widgets' headings in reading order and names them by ID", () => {
    const findings = design(
      page([
        { id: "wid001", kind: "widget", widget: "heading", settings: { level: 3, text: "Hours" } },
      ]),
    );
    expect(findings).toEqual([
      expect.objectContaining({
        code: "heading_skipped",
        key: `pages/${id}/layout/wid001`,
        path: [
          "pages",
          0,
          "layout",
          "sections",
          0,
          "children",
          0,
          "children",
          0,
          "settings",
          "level",
        ],
      }),
    ]);
  });

  it("blocks publishing a contrast failure unless Advanced design is on", () => {
    const widgets = [
      {
        id: "wid001",
        kind: "widget",
        widget: "text",
        settings: { paragraphs: ["Open on Saturdays."] },
        style: { desktop: { color: "#999999" } },
      },
    ];
    expect(design(page(widgets)).map((f) => f.severity)).toEqual(["serious"]);
    expect(design(page(widgets), true).map((f) => f.severity)).toEqual(["minor"]);
  });
});
