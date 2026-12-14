// The page builder's layout document (T-131b, D-247): what core accepts and
// refuses, the tree moves the editor makes, per-device values, units, and
// switching a page between the simple editor and the builder. Every name
// here is invented.
import { describe, expect, it } from "vitest";
import {
  MAX_BOX_DEPTH,
  MAX_LAYOUT_NODES,
  WIDGET_TYPES,
  blocksFromLayout,
  checkLayout,
  checkStyle,
  columnSpan,
  customLengthPx,
  customValuePaths,
  deviceOverrides,
  evenSpans,
  findNode,
  insertNode,
  isNodeId,
  layoutFromBlocks,
  layoutWidgets,
  moveBy,
  moveNode,
  nearestSizeStep,
  nearestSpaceStep,
  newNodeId,
  onDevice,
  removeNode,
  resolvedStyle,
  sizeStepPx,
  updateNode,
  withStyleValue,
  type LayoutNode,
  type PageLayout,
} from "./builder-layout.js";
import type { Issue } from "./issues.js";
import { newRecordId } from "./record-id.js";
import {
  PAGE_BLOCK_TYPES,
  checkBlock,
  pageBlocks,
  pageForm,
  pageRecordIds,
  validateSitePage,
  validateSitePages,
  type SitePageBlock,
} from "./site-pages.js";

const check = (input: unknown) => {
  const issues: Issue[] = [];
  const layout = checkLayout(input, [], issues, checkBlock);
  return { layout, codes: issues.map((i) => i.code), issues };
};

const widget = (id: string, w: string, settings: Record<string, unknown>, extra = {}) => ({
  id,
  kind: "widget",
  widget: w,
  settings,
  ...extra,
});
const heading = (id: string, text = "Visit the reading room") =>
  widget(id, "heading", { level: 2, text });
const column = (id: string, children: unknown[], desktop = 12, extra = {}) => ({
  id,
  kind: "column",
  span: { desktop },
  children,
  ...extra,
});
const section = (id: string, columns: unknown[], extra = {}) => ({
  id,
  kind: "section",
  children: columns,
  ...extra,
});
const box = (id: string, children: unknown[], extra = {}) => ({
  id,
  kind: "box",
  flow: { desktop: "row", phone: "column" },
  children,
  ...extra,
});

const twoColumns = {
  sections: [
    section("sec001", [
      column("col001", [heading("wid001")], 6),
      column("col002", [widget("wid002", "text", { paragraphs: ["Open Tuesdays."] })], 6),
    ]),
  ],
};

/** The value, failing the test when it is missing. */
function must<T>(value: T | undefined): T {
  if (value === undefined) throw new Error("missing value");
  return value;
}

let counter = 0;
const makeId = () => `n${String((counter += 1)).padStart(6, "0")}`;

describe("the layout document", () => {
  it("has every simple-editor block as a widget, and the global placement", () => {
    for (const type of PAGE_BLOCK_TYPES) expect(WIDGET_TYPES).toContain(type);
    expect(WIDGET_TYPES).toContain("global");
  });

  it("accepts sections of columns, boxes and widgets, and returns a frozen copy", () => {
    const input = {
      sections: [
        section(
          "sec001",
          [
            column("col001", [box("box001", [heading("wid001", "  The depot  ")])], 8, {
              span: { desktop: 8, tablet: 6, phone: 12 },
            }),
            column("col002", [], 4),
          ],
          { style: { desktop: { background: "surface", paddingTop: "6" }, hide: ["phone"] } },
        ),
      ],
    };
    const { layout, codes } = check(input);
    expect(codes).toEqual([]);
    expect(layout).toBeDefined();
    expect(Object.isFrozen(layout)).toBe(true);
    const w = must(layoutWidgets(must(layout))[0]);
    expect(w.settings).toEqual({ level: 2, text: "The depot" });
    expect(must(must(layout).sections[0]).style).toEqual({
      desktop: { background: "surface", paddingTop: "6" },
      hide: ["phone"],
    });
  });

  it("refuses columns that aren't twelve twelfths wide together on a desktop", () => {
    const { codes } = check({
      sections: [section("sec001", [column("col001", [], 6), column("col002", [], 4)])],
    });
    expect(codes).toContain("spans_not_twelve");
  });

  it("refuses misplaced kinds, unknown keys, widgets and duplicate IDs", () => {
    expect(check({ sections: [column("col001", [])] }).codes).toContain("misplaced");
    expect(check({ sections: [section("sec001", [heading("wid001")])] }).codes).toContain(
      "misplaced",
    );
    expect(
      check({ sections: [section("sec001", [column("col001", [section("sec002", [])])])] }).codes,
    ).toContain("misplaced");
    expect(check({ sections: [], extra: 1 }).codes).toContain("unknown_key");
    expect(
      check({ sections: [section("sec001", [column("col001", [widget("wid001", "script", {})])])] })
        .codes,
    ).toContain("unknown_widget");
    expect(
      check({
        sections: [section("sec001", [column("col001", [heading("same01"), heading("same01")])])],
      }).codes,
    ).toContain("duplicate_id");
    expect(check({ sections: [section("BAD ID", [column("col001", [])])] }).codes).toContain(
      "invalid_id",
    );
  });

  it("checks a widget's settings with the block's own check", () => {
    const bad = check({
      sections: [
        section("sec001", [
          column("col001", [widget("wid001", "heading", { level: 4, text: "Too deep" })]),
        ]),
      ],
    });
    expect(bad.layout).toBeUndefined();
    expect(bad.issues.some((i) => i.path.join("/").startsWith("sections/0/children/0"))).toBe(true);
    expect(
      check({
        sections: [
          section("sec001", [
            column("col001", [widget("wid001", "heading", { type: "text", level: 2, text: "x" })]),
          ]),
        ],
      }).codes,
    ).toContain("unknown_key");
    expect(
      check({
        sections: [
          section("sec001", [column("col001", [widget("wid001", "global", { globalId: "x" })])]),
        ],
      }).codes,
    ).toContain("invalid_global");
  });

  it("nests boxes at most three deep", () => {
    let inner: unknown = heading("wid001");
    for (let i = 0; i <= MAX_BOX_DEPTH; i += 1) inner = box(`box00${String(i)}`, [inner]);
    expect(check({ sections: [section("sec001", [column("col001", [inner])])] }).codes).toContain(
      "too_deep",
    );
    let ok: unknown = heading("wid001");
    for (let i = 0; i < MAX_BOX_DEPTH; i += 1) ok = box(`box00${String(i)}`, [ok]);
    expect(check({ sections: [section("sec001", [column("col001", [ok])])] }).codes).toEqual([]);
  });

  it("holds at most 300 elements a page", () => {
    const sections = Array.from({ length: 10 }, (_, s) =>
      section(`sec${String(s).padStart(3, "0")}`, [
        column(
          `col${String(s).padStart(3, "0")}`,
          Array.from({ length: 40 }, (_, w) =>
            heading(`w${String(s)}x${String(w).padStart(4, "0")}`),
          ),
        ),
      ]),
    );
    expect(10 * 42).toBeGreaterThan(MAX_LAYOUT_NODES);
    const { codes } = check({ sections });
    expect(codes.filter((c) => c === "too_many_elements")).toHaveLength(1);
  });

  it("checks grid columns, gaps and the other box settings", () => {
    const ok = check({
      sections: [
        section("sec001", [
          column("col001", [
            box("box001", [], {
              flow: { desktop: "grid", phone: "column" },
              gridColumns: { desktop: 3, tablet: 2 },
              gap: "4",
              align: "center",
              justify: "between",
              wrap: true,
            }),
          ]),
        ]),
      ],
    });
    expect(ok.codes).toEqual([]);
    const bad = check({
      sections: [
        section("sec001", [
          column("col001", [
            box("box001", [], { gridColumns: { desktop: 7 }, gap: "9", wrap: "yes" }),
          ]),
        ]),
      ],
    });
    expect(bad.codes).toEqual(expect.arrayContaining(["invalid_value"]));
    expect(
      check({
        sections: [
          section("sec001", [column("col001", [box("box001", [], { flow: { tablet: "row" } })])]),
        ],
      }).codes,
    ).toContain("required");
  });
});

describe("style values", () => {
  const style = (desktop: Record<string, unknown>) => {
    const issues: Issue[] = [];
    return { style: checkStyle({ desktop }, [], issues), codes: issues.map((i) => i.code) };
  };

  it("takes the theme's tokens", () => {
    expect(
      style({ color: "heading", background: "accent", size: "2xl", font: "body", width: "text" })
        .codes,
    ).toEqual([]);
  });

  it("takes checked custom values (Advanced design) and lists them", () => {
    expect(
      style({ color: "#1f4d3f", size: "28px", paddingTop: "1.5rem", width: "960px" }).codes,
    ).toEqual([]);
    const { layout } = check({
      sections: [
        section("sec001", [column("col001", [heading("wid001")])], {
          style: { desktop: { background: "#1f4d3f", paddingTop: "4" }, phone: { size: "18px" } },
        }),
      ],
    });
    expect(customValuePaths(must(layout))).toEqual([
      ["sections", 0, "style", "desktop", "background"],
      ["sections", 0, "style", "phone", "size"],
    ]);
  });

  it("refuses free text, CSS, out-of-bounds values and unknown keys", () => {
    for (const bad of [
      { color: "red" },
      { color: "#FFF" },
      { color: "url(javascript:alert(1))" },
      { background: "var(--x)" },
      { size: "200px" },
      { size: "5px" },
      { size: "-1px" },
      { paddingTop: "1e3px" },
      { width: "50%" },
      { width: "100px" },
      { font: "comic-sans" },
      { align: "#000000" },
      { position: "fixed" },
      { constructor: "x" },
    ]) {
      expect(style(bad).style).toBeUndefined();
    }
    const issues: Issue[] = [];
    expect(checkStyle({ wide: {} }, [], issues)).toBeUndefined();
    expect(checkStyle({ hide: ["desktop", "tablet", "phone"] }, [], issues)).toBeUndefined();
    expect(checkStyle({ hide: ["phone", "phone"] }, [], issues)).toBeUndefined();
    expect(issues.map((i) => i.code)).toEqual(["unknown_key", "hidden_everywhere", "invalid_hide"]);
  });
});

describe("devices", () => {
  const s = {
    desktop: { size: "xl", align: "start" },
    tablet: { size: "lg" },
    phone: { align: "center" },
  } as const;

  it("lets each device's values override the wider device's", () => {
    expect(resolvedStyle(s, "desktop")).toEqual({ size: "xl", align: "start" });
    expect(resolvedStyle(s, "tablet")).toEqual({ size: "lg", align: "start" });
    expect(resolvedStyle(s, "phone")).toEqual({ size: "lg", align: "center" });
    expect(deviceOverrides(s, "tablet")).toEqual(["size"]);
    expect(deviceOverrides(s, "phone")).toEqual(["align"]);
    expect(deviceOverrides(s, "desktop")).toEqual([]);
  });

  it("sets and clears one value, leaving empty devices out", () => {
    const one = withStyleValue(undefined, "phone", "size", "sm");
    expect(one).toEqual({ phone: { size: "sm" } });
    expect(withStyleValue(one, "phone", "size", undefined)).toBeUndefined();
    expect(withStyleValue(s, "tablet", "size", undefined)).toEqual({
      desktop: s.desktop,
      phone: s.phone,
    });
  });

  it("reads responsive values and column spans per device", () => {
    expect(onDevice({ desktop: "row", tablet: "grid" }, "phone")).toBe("grid");
    expect(onDevice({ desktop: "row" }, "tablet")).toBe("row");
    const c = { id: "col001", kind: "column", span: { desktop: 4 }, children: [] } as const;
    expect(columnSpan(c, "desktop")).toBe(4);
    expect(columnSpan(c, "tablet")).toBe(4);
    expect(columnSpan(c, "phone")).toBe(12);
  });
});

describe("units", () => {
  it("computes steps from the theme's base size and finds the nearest step", () => {
    expect(sizeStepPx("2xl", 18)).toBe(36);
    expect(nearestSizeStep(35, 18)).toBe("2xl");
    expect(nearestSpaceStep(30)).toBe("6");
    expect(customLengthPx("1.5rem")).toBe(24);
    expect(customLengthPx("12pt")).toBeUndefined();
    expect(evenSpans(3)).toEqual([4, 4, 4]);
    expect(evenSpans(4)).toEqual([3, 3, 3, 3]);
    expect(evenSpans(9)).toEqual([3, 3, 3, 3]);
  });

  it("makes node IDs that aren't taken", () => {
    let n = 0;
    const id = newNodeId(() => ((n += 7) % 36) / 36);
    expect(isNodeId(id)).toBe(true);
    const fixed = () => 0;
    expect(newNodeId(fixed)).toBe("aaaaaaaaaa");
    let calls = 0;
    expect(newNodeId(() => (calls++ < 10 ? 0 : 0.99), new Set(["aaaaaaaaaa"]))).toBe("9999999999");
  });
});

describe("tree moves", () => {
  const base = must(check(twoColumns).layout);

  it("inserts, refusing wrong kinds, full containers and IDs already used", () => {
    const added = insertNode(base, "col001", 1, heading("wid009") as LayoutNode);
    expect(added.ok).toBe(true);
    if (added.ok) {
      expect(findNode(added.layout, "wid009")).toMatchObject({ index: 1 });
      expect(findNode(added.layout, "wid009")?.parent?.id).toBe("col001");
    }
    expect(insertNode(base, null, 0, heading("wid009") as LayoutNode)).toMatchObject({
      ok: false,
      code: "misplaced",
    });
    expect(insertNode(base, "col001", 0, heading("wid001") as LayoutNode)).toMatchObject({
      code: "duplicate_id",
    });
    expect(insertNode(base, "nowhere1", 0, heading("wid009") as LayoutNode)).toMatchObject({
      code: "unknown_parent",
    });
    let full: PageLayout = base;
    for (let i = 0; i < 2; i += 1) {
      const r = insertNode(full, "sec001", 9, column(`colx0${String(i)}`, [], 3) as LayoutNode);
      if (r.ok) full = r.layout;
    }
    expect(insertNode(full, "sec001", 0, column("coly00", [], 3) as LayoutNode)).toMatchObject({
      code: "full",
    });
  });

  it("refuses an insert that would nest boxes too deep", () => {
    let deep: unknown = heading("wid009");
    for (let i = 0; i < MAX_BOX_DEPTH; i += 1) deep = box(`boxd0${String(i)}`, [deep]);
    const placed = insertNode(base, "col001", 0, deep as LayoutNode);
    expect(placed.ok).toBe(true);
    if (!placed.ok) return;
    expect(insertNode(placed.layout, "boxd00", 0, box("boxe00", []) as LayoutNode)).toMatchObject({
      code: "too_deep",
    });
  });

  it("removes, keeping a section's last column", () => {
    const removed = removeNode(base, "wid002");
    expect(removed.ok && layoutWidgets(removed.layout).map((w) => w.id)).toEqual(["wid001"]);
    const one = removeNode(base, "col002");
    expect(one.ok).toBe(true);
    if (one.ok) expect(removeNode(one.layout, "col001")).toMatchObject({ code: "last_column" });
    expect(removeNode(base, "nothing1")).toMatchObject({ code: "unknown_node" });
  });

  it("moves between containers and within one, never into itself", () => {
    const across = moveNode(base, "wid002", "col001", 0);
    expect(across.ok && layoutWidgets(across.layout).map((w) => w.id)).toEqual([
      "wid002",
      "wid001",
    ]);
    const withThree = insertNode(base, "col001", 1, heading("wid003") as LayoutNode);
    if (!withThree.ok) throw new Error("insert");
    // Drop wid001 "after wid003" (index 2 in the list before the move).
    const within = moveNode(withThree.layout, "wid001", "col001", 2);
    expect(within.ok && layoutWidgets(within.layout).map((w) => w.id)).toEqual([
      "wid003",
      "wid001",
      "wid002",
    ]);
    expect(moveNode(base, "sec001", "col001", 0)).toMatchObject({ code: "into_itself" });
    const down = moveBy(withThree.layout, "wid001", 1);
    expect(down.ok && layoutWidgets(down.layout).map((w) => w.id)).toEqual([
      "wid003",
      "wid001",
      "wid002",
    ]);
    const up = moveBy(withThree.layout, "wid003", -1);
    expect(up.ok && layoutWidgets(up.layout).map((w) => w.id)).toEqual([
      "wid003",
      "wid001",
      "wid002",
    ]);
    expect(moveBy(base, "wid001", -1)).toMatchObject({ code: "at_end" });
  });

  it("updates a node in place, keeping its ID and kind", () => {
    const changed = updateNode(
      base,
      "wid001",
      (n) =>
        ({
          ...n,
          settings: { level: 3, text: "Hours" },
        }) as LayoutNode,
    );
    expect(changed.ok && findNode(changed.layout, "wid001")?.node).toMatchObject({
      settings: { level: 3 },
    });
    expect(updateNode(base, "wid001", (n) => ({ ...n, id: "other1" }))).toMatchObject({
      code: "invalid_change",
    });
    expect(Object.isFrozen(base.sections[0])).toBe(true);
  });
});

describe("switching a page", () => {
  const blocks: SitePageBlock[] = [
    { type: "heading", level: 2, text: "Our history" },
    { type: "text", paragraphs: ["Founded by volunteers."] },
    { type: "search" },
  ];

  it("turns blocks into one full-width column that converts back the same", () => {
    const layout = layoutFromBlocks(blocks, makeId);
    expect(layout.sections).toHaveLength(1);
    expect(must(layout.sections[0]).children).toHaveLength(1);
    expect(check(layout).codes).toEqual([]);
    const back = blocksFromLayout(layout);
    expect(back).toEqual({ ok: true, blocks });
    expect(layoutFromBlocks([], makeId).sections).toEqual([]);
  });

  it("refuses to go back once the page uses builder-only things", () => {
    expect(blocksFromLayout(must(check(twoColumns).layout))).toMatchObject({ code: "columns" });
    const withBox = must(
      check({
        sections: [section("sec001", [column("col001", [box("box001", [])])])],
      }).layout,
    );
    expect(blocksFromLayout(withBox)).toMatchObject({ code: "boxes" });
    const styled = must(
      check({
        sections: [
          section("sec001", [column("col001", [heading("wid001")])], {
            style: { desktop: { align: "center" } },
          }),
        ],
      }).layout,
    );
    expect(blocksFromLayout(styled)).toMatchObject({ code: "styled" });
  });
});

describe("builder pages in the site's pages", () => {
  const page = (extra: Record<string, unknown>) => ({
    id: newRecordId(),
    title: "Visit",
    address: "/visit",
    blocks: [],
    ...extra,
  });

  it("accepts a page with a layout and an empty blocks list", () => {
    const record = newRecordId();
    const input = page({
      layout: {
        sections: [
          section("sec001", [
            column("col001", [
              widget("wid001", "featured", { recordId: record, description: "A depot photo" }),
              widget("wid002", "form", { kind: "contact" }),
            ]),
          ]),
        ],
      },
    });
    const result = validateSitePages({ pages: [input] });
    expect(result.ok).toBe(true);
    if (!result.ok) return;
    const stored = must(result.value.pages[0]);
    expect(stored.blocks).toEqual([]);
    expect(pageBlocks(stored).map((b) => b.type)).toEqual(["featured", "form"]);
    expect(pageForm(stored)?.kind).toBe("contact");
    expect(pageRecordIds(result.value)).toEqual([record]);
    expect(validateSitePage(input).ok).toBe(true);
  });

  it("refuses blocks beside a layout, two forms, and links to missing pages", () => {
    const blocksToo = validateSitePages({
      pages: [page({ blocks: [{ type: "search" }], layout: { sections: [] } })],
    });
    expect(blocksToo.ok ? [] : blocksToo.issues.map((i) => i.code)).toContain("blocks_with_layout");
    const twoForms = validateSitePages({
      pages: [
        page({
          layout: {
            sections: [
              section("sec001", [
                column("col001", [
                  widget("wid001", "form", { kind: "contact" }),
                  widget("wid002", "form", { kind: "donation_offer" }),
                ]),
              ]),
            ],
          },
        }),
      ],
    });
    expect(twoForms.ok ? [] : twoForms.issues.map((i) => i.code)).toContain("one_form");
    const missing = validateSitePages({
      pages: [
        page({
          layout: {
            sections: [
              section("sec001", [
                column("col001", [
                  widget("wid001", "links", {
                    items: [{ label: "Elsewhere", link: { type: "page", pageId: newRecordId() } }],
                  }),
                ]),
              ]),
            ],
          },
        }),
      ],
    });
    expect(missing.ok).toBe(false);
    if (!missing.ok) {
      expect(missing.issues[0]).toMatchObject({
        code: "unknown_page",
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
          "items",
          0,
          "link",
          "pageId",
        ],
      });
    }
  });

  it("converts any simple page, up to its fifty blocks", () => {
    const many: SitePageBlock[] = Array.from({ length: 50 }, (_, i) => ({
      type: "heading",
      level: 2,
      text: `Part ${String(i + 1)}`,
    }));
    const layout = layoutFromBlocks(many, makeId);
    expect(validateSitePages({ pages: [page({ layout })] }).ok).toBe(true);
  });
});
