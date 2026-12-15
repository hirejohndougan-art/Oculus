// The page builder screen's logic (T-131g, D-510).
import {
  ALIGNS,
  BORDERS,
  CORNERS,
  FONT_ROLES,
  MIN_HEIGHTS,
  SIZE_STEPS,
  SPACE_STEPS,
  WEIGHTS,
  WIDGET_TYPES,
  WIDTHS,
  checkLayout,
  customValuePaths,
  layoutIds,
  type LayoutNode,
  type PageLayout,
  type SectionNode,
} from "@oculus/core/builder";
import { EN_BUILDER } from "@oculus/core/builder-words";
import { EN as CORE_EN } from "@oculus/core/i18n";
import { describe, expect, it } from "vitest";
import { COLOR_ROLES } from "../sitedesign/types";
import {
  ADDABLE_WIDGETS,
  EMPTY_HISTORY,
  MAX_UNDO,
  SHORTCUTS,
  STYLE_GROUPS,
  MAX_IMPORT_BYTES,
  OWN_WIDGETS,
  STARTERS,
  ownWidgetSettings,
  videoOf,
  buildShorthand,
  customKind,
  duplicateNode,
  readCustomValue,
  exportText,
  insertSections,
  readExport,
  sectionSummary,
  starterSection,
  looksLikeShorthand,
  matches,
  pasteNode,
  shorthandNodes,
  resizeColumnOn,
  widerDevice,
  withDeviceValue,
  withHidden,
  recorded,
  redone,
  shortcutKeys,
  shortcutOf,
  snakeCase,
  undone,
  withStyle,
  applyDrop,
  dragText,
  dropPlace,
  readDrag,
  resizeColumn,
  canvasStyle,
  freshId,
  newSection,
  newWidget,
  nodeLabel,
  nodePath,
  placeChild,
  placeSection,
  sectionOf,
  tokenChoices,
  widgetSummary,
  withColumnCount,
  withPageLayout,
} from "./model";

const ok = (edit: { ok: boolean; layout?: PageLayout }): PageLayout => {
  if (!edit.ok || edit.layout === undefined) throw new Error("The edit was refused.");
  return edit.layout;
};

/** A block check that takes any object (the server checks blocks for real). */
const anyBlock = (value: unknown) => value as never;

const LAYOUT: PageLayout = {
  sections: [
    {
      id: "sectiona01",
      kind: "section",
      children: [
        {
          id: "columna001",
          kind: "column",
          span: { desktop: 6 },
          children: [
            {
              id: "widgeta001",
              kind: "widget",
              widget: "heading",
              settings: { level: 2, text: "Who we are" },
            },
          ],
        },
        { id: "columnb001", kind: "column", span: { desktop: 6 }, children: [] },
      ],
    },
  ],
};

/** Every English word the builder can show: the shared catalog and its own (D-515). */
const EN = { ...CORE_EN, ...EN_BUILDER };

describe("new elements", () => {
  it("makes IDs core accepts, never one already on the page", () => {
    // A source that gives the same ID twice: the second time, a taken one is skipped.
    let n = 0;
    const random = () => (n++ < 20 ? 0.1 : 0.9);
    const first = freshId(new Set(), () => 0.1);
    expect(freshId(new Set([first]), random)).not.toBe(first);
    const fresh = freshId(new Set());
    expect(fresh).toMatch(/^[a-z0-9]{10}$/);
    expect(freshId(new Set([fresh]))).not.toBe(fresh);
  });

  it("starts every widget the Add panel offers with settings of the right shape", () => {
    for (const widget of ADDABLE_WIDGETS) {
      expect(WIDGET_TYPES).toContain(widget);
      const node = newWidget(widget, new Set());
      expect(node.widget).toBe(widget);
      expect(typeof node.settings).toBe("object");
    }
  });

  it("shares a new section's row evenly", () => {
    const section = newSection(3, new Set());
    expect(section.children.map((c) => c.span.desktop)).toEqual([4, 4, 4]);
    expect(new Set([section.id, ...section.children.map((c) => c.id)]).size).toBe(4);
  });
});

describe("where a new element goes", () => {
  it("gives an empty page a section first", () => {
    const placed = placeChild({ sections: [] }, undefined, (taken) => newWidget("text", taken));
    const layout = ok(placed);
    expect(layout.sections).toHaveLength(1);
    expect(layout.sections[0]?.children[0]?.children[0]?.kind).toBe("widget");
    expect(placed.ok && placed.selected).toBe(layout.sections[0]?.children[0]?.children[0]?.id);
    const issues: never[] = [];
    expect(checkLayout(layout, [], issues, anyBlock)).toBeDefined();
  });

  it("puts a widget after the chosen widget, at the end of a chosen column, or in a chosen section's first column", () => {
    const after = ok(placeChild(LAYOUT, "widgeta001", (t) => newWidget("text", t)));
    expect(after.sections[0]?.children[0]?.children.map((c) => c.id)[0]).toBe("widgeta001");
    expect(after.sections[0]?.children[0]?.children).toHaveLength(2);
    const inColumn = ok(placeChild(LAYOUT, "columnb001", (t) => newWidget("text", t)));
    expect(inColumn.sections[0]?.children[1]?.children).toHaveLength(1);
    const inSection = ok(placeChild(LAYOUT, "sectiona01", (t) => newWidget("text", t)));
    expect(inSection.sections[0]?.children[0]?.children).toHaveLength(2);
    const nothing = ok(placeChild(LAYOUT, undefined, (t) => newWidget("text", t)));
    expect(nothing.sections[0]?.children[0]?.children).toHaveLength(2);
  });

  it("puts a section after the chosen element's section", () => {
    const two = ok(placeSection(LAYOUT, undefined, 2));
    const three = ok(placeSection(two, "widgeta001", 1));
    expect(three.sections).toHaveLength(3);
    expect(three.sections[0]?.id).toBe("sectiona01");
    expect(three.sections[1]?.children).toHaveLength(1);
    expect(sectionOf(three, "widgeta001")).toBe("sectiona01");
  });

  it("says why when there is no room", () => {
    const full: PageLayout = {
      sections: Array.from({ length: 40 }, (_, i) => newSection(1, new Set([String(i)]))),
    };
    const placed = placeSection(full, undefined, 1);
    expect(placed.ok).toBe(false);
  });
});

describe("columns", () => {
  it("keeps what was in a removed column in the last one kept", () => {
    const one = ok(withColumnCount(LAYOUT, "sectiona01", 1));
    expect(one.sections[0]?.children.map((c) => c.span.desktop)).toEqual([12]);
    expect(one.sections[0]?.children[0]?.children.map((c) => c.id)).toEqual(["widgeta001"]);
    const four = ok(withColumnCount(one, "sectiona01", 4));
    expect(four.sections[0]?.children.map((c) => c.span.desktop)).toEqual([3, 3, 3, 3]);
    expect(layoutIds(four).size).toBe(6);
    expect(withColumnCount(LAYOUT, "nosuchsect", 2).ok).toBe(false);
  });

  it("refuses a merge past a column's limit, and keeps the tablet's and phone's widths", () => {
    const filled = (prefix: string) =>
      Array.from({ length: 30 }, (_, i) => ({
        id: `${prefix}${String(i).padStart(4, "0")}`,
        kind: "widget" as const,
        widget: "text" as const,
        settings: { text: "x" },
      }));
    const two: PageLayout = {
      sections: [
        {
          id: "sectionz01",
          kind: "section",
          children: [
            {
              id: "columnz001",
              kind: "column",
              span: { desktop: 6, tablet: 12 },
              children: filled("wa"),
            },
            {
              id: "columnz002",
              kind: "column",
              span: { desktop: 6, phone: 12 },
              children: filled("wb"),
            },
          ],
        },
      ],
    };
    expect(withColumnCount(two, "sectionz01", 1).ok).toBe(false);
    const three = ok(withColumnCount(two, "sectionz01", 3));
    expect(three.sections[0]?.children.map((c) => c.span)).toEqual([
      { desktop: 4, tablet: 12 },
      { desktop: 4, phone: 12 },
      { desktop: 4 },
    ]);
  });
});

describe("names and paths", () => {
  it("names elements by kind and their first words", () => {
    expect(nodeLabel(LAYOUT.sections[0] as never)).toBe("Section (2 columns)");
    expect(nodeLabel(LAYOUT.sections[0]?.children[0] as never)).toBe("Column (6 of 12)");
    const widget = LAYOUT.sections[0]?.children[0]?.children[0];
    expect(nodeLabel(widget as never)).toBe("Heading: Who we are");
    expect(
      widgetSummary({
        id: "x00000",
        kind: "widget",
        widget: "text",
        settings: { paragraphs: ["word ".repeat(30)] },
      }),
    ).toHaveLength(40);
  });

  it("finds an element's path as the server's problems name it", () => {
    expect(nodePath(LAYOUT, "widgeta001")).toEqual(["sections", 0, "children", 0, "children", 0]);
    expect(nodePath(LAYOUT, "columnb001")).toEqual(["sections", 0, "children", 1]);
    expect(nodePath(LAYOUT, "nothere000")).toBeUndefined();
  });

  it("changes only one page's layout, and empties its blocks", () => {
    const pages = {
      pages: [
        { id: "a", title: "A", address: "/a", blocks: [{ type: "heading", level: 2, text: "x" }] },
        { id: "b", title: "B", address: "/b", blocks: [] },
      ],
      globals: [],
    } as never;
    const changed = withPageLayout(pages, "a", LAYOUT);
    expect(changed.pages[0]).toEqual({
      id: "a",
      title: "A",
      address: "/a",
      blocks: [],
      layout: LAYOUT,
    });
    expect(changed.pages[1]).toBe((pages as { pages: unknown[] }).pages[1]);
    expect(changed.globals).toEqual([]);
  });
});

describe("style", () => {
  it("offers only the theme's values for every key", () => {
    const allowed: Record<string, readonly string[]> = {
      color: COLOR_ROLES,
      background: COLOR_ROLES,
      font: FONT_ROLES,
      size: SIZE_STEPS,
      weight: WEIGHTS,
      align: ALIGNS,
      width: WIDTHS,
      corner: CORNERS,
      border: BORDERS,
      minHeight: MIN_HEIGHTS,
    };
    for (const group of STYLE_GROUPS) {
      for (const key of group.keys) {
        expect(tokenChoices(key)).toEqual(allowed[key] ?? SPACE_STEPS);
      }
    }
  });

  it("has words for every widget, colour and step it names", () => {
    const keys = [
      ...WIDGET_TYPES.map((w) => `builder.widget.${w}`),
      ...COLOR_ROLES.map((c) => `builder.colour.${snakeCase(c)}`),
      ...STYLE_GROUPS.flatMap((g) => [
        `builder.style.group_${g.id}`,
        ...g.keys.map((k) => `builder.style.key_${snakeCase(k)}`),
        ...g.keys
          .filter((k) => k !== "color" && k !== "background")
          .flatMap((k) =>
            tokenChoices(k).map(
              (v) =>
                `builder.token.${k.startsWith("padding") || k.startsWith("margin") ? "space" : snakeCase(k)}.${v}`,
            ),
          ),
      ]),
      ...["row", "column", "grid"].flatMap((f) => [
        `builder.box.flow_${f}`,
        `builder.node.box_${f}`,
      ]),
    ];
    for (const key of keys) expect(Object.hasOwn(EN, key), key).toBe(true);
  });

  it("draws checked values only, from the theme's colours", () => {
    const theme = { colors: { text: "#222222", surface: "#fafafa", border: "#cccccc" } };
    expect(
      canvasStyle(
        {
          color: "text",
          background: "surface",
          size: "lg",
          align: "center",
          paddingTop: "4",
          width: "text",
          border: "theme",
        },
        theme,
      ),
    ).toEqual({
      color: "#222222",
      backgroundColor: "#fafafa",
      fontSize: "1.25rem",
      textAlign: "center",
      paddingTop: "1rem",
      maxWidth: "44rem",
      marginInline: "auto",
      border: "1px solid #cccccc",
    });
    // A custom value (Advanced design) is drawn; anything else is left out.
    expect(canvasStyle({ color: "#123456", size: "20px", paddingTop: "8px" }, theme)).toEqual({
      color: "#123456",
      fontSize: "20px",
      paddingTop: "8px",
    });
    expect(canvasStyle({ color: "url(x)", background: "nope", align: "justify" }, theme)).toEqual(
      {},
    );
  });
});

describe("drag and drop (T-131h)", () => {
  const TWO: PageLayout = {
    sections: [
      ...LAYOUT.sections,
      {
        id: "sectionb01",
        kind: "section",
        children: [
          {
            id: "columnc001",
            kind: "column",
            span: { desktop: 12 },
            children: [
              {
                id: "boxa000001",
                kind: "box",
                flow: { desktop: "row" },
                children: [
                  {
                    id: "widgetb001",
                    kind: "widget",
                    widget: "text",
                    settings: { paragraphs: ["Hours"] },
                  },
                ],
              },
            ],
          },
        ],
      },
    ],
  };

  it("writes and reads back only its own drags", () => {
    for (const dragged of [
      { kind: "node", id: "widgeta001" },
      { kind: "widget", widget: "map" },
      { kind: "section", columns: 3 },
      { kind: "box" },
    ] as const) {
      expect(readDrag(dragText(dragged))).toEqual(dragged);
    }
    for (const text of ["", "node:../x", "widget:script", "section:9", "global:x", "boxes"]) {
      expect(readDrag(text), text).toBeUndefined();
    }
  });

  it("places by kind: beside siblings of its kind, into containers, a section beside a section", () => {
    expect(dropPlace(TWO, "widget", "widgeta001", "before")).toEqual({
      parentId: "columna001",
      index: 0,
    });
    expect(dropPlace(TWO, "widget", "boxa000001", "on")).toEqual({
      parentId: "boxa000001",
      index: 1,
    });
    expect(dropPlace(TWO, "widget", "sectionb01", "on")).toEqual({
      parentId: "columnc001",
      index: 1,
    });
    expect(dropPlace(TWO, "widget", "widgetb001", "on")).toEqual({
      parentId: "boxa000001",
      index: 1,
    });
    expect(dropPlace(TWO, "section", "widgetb001", "before")).toEqual({ parentId: null, index: 1 });
    expect(dropPlace(TWO, "section", "sectiona01", "after")).toEqual({ parentId: null, index: 1 });
    expect(dropPlace(TWO, "column", "sectionb01", "on")).toEqual({
      parentId: "sectionb01",
      index: 1,
    });
    // A widget can't sit beside a section, nor a column beside a widget.
    expect(dropPlace(TWO, "widget", "sectiona01", "before")).toBeUndefined();
    expect(dropPlace(TWO, "column", "widgeta001", "after")).toBeUndefined();
    expect(dropPlace(TWO, "widget", null, "on")).toBeUndefined();
    expect(dropPlace(TWO, "section", null, "on")).toEqual({ parentId: null, index: 2 });
    expect(dropPlace(TWO, "widget", "notonpage", "on")).toBeUndefined();
  });

  it("moves an element into a box in another section", () => {
    const moved = ok(applyDrop(TWO, { kind: "node", id: "widgeta001" }, "boxa000001", "on"));
    expect(nodePath(moved, "widgeta001")).toEqual([
      "sections",
      1,
      "children",
      0,
      "children",
      0,
      "children",
      1,
    ]);
    expect(layoutIds(moved).size).toBe(layoutIds(TWO).size);
  });

  it("shares both rows evenly when a column moves to another section", () => {
    const moved = ok(applyDrop(TWO, { kind: "node", id: "columnb001" }, "columnc001", "after"));
    expect(moved.sections[0]?.children.map((c) => c.span.desktop)).toEqual([12]);
    expect(moved.sections[1]?.children.map((c) => [c.id, c.span.desktop])).toEqual([
      ["columnc001", 6],
      ["columnb001", 6],
    ]);
    const issues: never[] = [];
    expect(checkLayout(moved, [], issues, anyBlock)).toBeDefined();
  });

  it("puts a new widget, box or section where it is dropped", () => {
    const widget = applyDrop(TWO, { kind: "widget", widget: "map" }, "widgeta001", "before");
    const layout = ok(widget);
    expect(layout.sections[0]?.children[0]?.children[0]?.kind).toBe("widget");
    expect(widget.ok && findNodeKind(layout, widget.selected)).toBe("widget");
    const section = ok(applyDrop(TWO, { kind: "section", columns: 2 }, "widgetb001", "after"));
    expect(section.sections).toHaveLength(3);
    expect(section.sections[2]?.children).toHaveLength(2);
    const onEmpty = ok(applyDrop({ sections: [] }, { kind: "box" }, null, "on"));
    expect(onEmpty.sections[0]?.children[0]?.children[0]?.kind).toBe("box");
  });

  it("refuses a drop that doesn't fit, or into itself", () => {
    expect(applyDrop(TWO, { kind: "widget", widget: "map" }, "sectiona01", "before").ok).toBe(
      false,
    );
    expect(applyDrop(TWO, { kind: "node", id: "boxa000001" }, "boxa000001", "on").ok).toBe(false);
    expect(applyDrop(TWO, { kind: "node", id: "gone000000" }, "boxa000001", "on").ok).toBe(false);
    // A section's last column can't leave it.
    expect(applyDrop(TWO, { kind: "node", id: "columnc001" }, "columna001", "after").ok).toBe(
      false,
    );
  });

  it("resizes a column a twelfth at a time against its neighbour", () => {
    const wider = ok(resizeColumn(LAYOUT, "columna001", 1));
    expect(wider.sections[0]?.children.map((c) => c.span.desktop)).toEqual([7, 5]);
    const last = ok(resizeColumn(LAYOUT, "columnb001", 2));
    expect(last.sections[0]?.children.map((c) => c.span.desktop)).toEqual([4, 8]);
    expect(resizeColumn(LAYOUT, "columna001", 6).ok).toBe(false);
    expect(resizeColumn(LAYOUT, "columna001", -6).ok).toBe(false);
    expect(resizeColumn(TWO, "columnc001", 1).ok).toBe(false);
    expect(resizeColumn(LAYOUT, "widgeta001", 1).ok).toBe(false);
  });
});

function findNodeKind(layout: PageLayout, id: string): string | undefined {
  let kind: string | undefined;
  const visit = (node: { id: string; kind: string; children?: readonly unknown[] }) => {
    if (node.id === id) kind = node.kind;
    for (const c of node.children ?? []) visit(c as never);
  };
  for (const s of layout.sections) visit(s);
  return kind;
}

describe("undo, copy and paste (T-131i)", () => {
  const A: PageLayout = { sections: [] };
  const B = LAYOUT;

  it("keeps steps to undo and redo, one step for typing in one field", () => {
    let h = recorded(EMPTY_HISTORY, A, "content:x");
    h = recorded(h, B, "content:x");
    expect(h.past).toEqual([A]);
    h = recorded(h, B);
    expect(h.past).toEqual([A, B]);
    const back = undone(h, LAYOUT);
    expect(back?.layout).toBe(B);
    expect(back?.history.future).toEqual([LAYOUT]);
    const forward = back === undefined ? undefined : redone(back.history, back.layout);
    expect(forward?.layout).toBe(LAYOUT);
    expect(undone(EMPTY_HISTORY, A)).toBeUndefined();
    expect(redone(EMPTY_HISTORY, A)).toBeUndefined();
    // A new change forgets what Redo had.
    expect(back === undefined ? undefined : recorded(back.history, B).future).toEqual([]);
  });

  it("forgets the oldest step past the limit", () => {
    let h = EMPTY_HISTORY;
    for (let i = 0; i < MAX_UNDO + 5; i += 1) h = recorded(h, { sections: [] });
    expect(h.past).toHaveLength(MAX_UNDO);
  });

  it("duplicates an element with new IDs right after it", () => {
    const placed = duplicateNode(LAYOUT, "columna001");
    const layout = ok(placed);
    const columns = layout.sections[0]?.children ?? [];
    expect(columns).toHaveLength(3);
    expect(columns.map((c) => c.span.desktop)).toEqual([4, 4, 4]);
    expect(columns[1]?.children[0]?.id).not.toBe("widgeta001");
    expect(layoutIds(layout).size).toBe(layoutIds(LAYOUT).size + 2);
    expect(duplicateNode(LAYOUT, "gone000000").ok).toBe(false);
  });

  it("pastes after the chosen element where it fits, else into it, every time with new IDs", () => {
    const widget = LAYOUT.sections[0]?.children[0]?.children[0];
    if (widget === undefined) throw new Error("No widget.");
    const once = ok(pasteNode(LAYOUT, widget, "widgeta001"));
    const twice = ok(pasteNode(once, widget, "columnb001"));
    expect(twice.sections[0]?.children[0]?.children).toHaveLength(2);
    expect(twice.sections[0]?.children[1]?.children).toHaveLength(1);
    expect(layoutIds(twice).size).toBe(layoutIds(LAYOUT).size + 2);
    const section = LAYOUT.sections[0];
    if (section === undefined) throw new Error("No section.");
    expect(ok(pasteNode(LAYOUT, section, undefined)).sections).toHaveLength(2);
    expect(
      ok(pasteNode(LAYOUT, widget, undefined)).sections[0]?.children[0]?.children,
    ).toHaveLength(2);
    expect(pasteNode(LAYOUT, section.children[0] as never, "widgeta001").ok).toBe(false);
  });

  it("puts one element's style on another, or takes it off", () => {
    const style = { desktop: { background: "surface" } } as const;
    const styled = ok(withStyle(LAYOUT, "columnb001", style));
    expect(styled.sections[0]?.children[1]?.style).toEqual(style);
    const plain = ok(withStyle(styled, "columnb001", undefined));
    expect(plain.sections[0]?.children[1]).not.toHaveProperty("style");
  });

  it("reads key presses as shortcuts, by the key itself when Alt changes the letter", () => {
    const press = (key: string, more: Partial<Record<string, unknown>> = {}) =>
      shortcutOf({ key, ctrlKey: false, metaKey: false, altKey: false, shiftKey: false, ...more });
    expect(press("z", { ctrlKey: true })).toBe("undo");
    expect(press("Z", { metaKey: true, shiftKey: true })).toBe("redo");
    expect(press("ç", { code: "KeyC", metaKey: true, altKey: true })).toBe("copy_style");
    expect(press("Backspace")).toBe("remove");
    expect(press("ArrowUp", { altKey: true })).toBe("move_up");
    expect(press("?", { shiftKey: true })).toBe("help");
    expect(press("x", { ctrlKey: true })).toBeUndefined();
    expect(press("a")).toBeUndefined();
    expect(shortcutKeys("mod+shift+z", false)).toBe("Ctrl+Shift+Z");
    expect(shortcutKeys("mod+alt+v", true)).toBe("⌘+Option+V");
  });

  it("has words for every action", () => {
    for (const s of SHORTCUTS) expect(Object.hasOwn(EN, `builder.action.${s.action}`)).toBe(true);
  });
});

describe("devices (T-131j)", () => {
  it("resizes a column on a smaller device by its own span only", () => {
    const tablet = ok(resizeColumnOn(LAYOUT, "columna001", -2, "tablet"));
    expect(tablet.sections[0]?.children.map((c) => c.span)).toEqual([
      { desktop: 6, tablet: 4 },
      { desktop: 6 },
    ]);
    // A phone's column starts at the full row.
    const phone = ok(resizeColumnOn(LAYOUT, "columnb001", -6, "phone"));
    expect(phone.sections[0]?.children[1]?.span).toEqual({ desktop: 6, phone: 6 });
    expect(resizeColumnOn(LAYOUT, "columnb001", 1, "phone").ok).toBe(false);
    expect(resizeColumnOn(LAYOUT, "widgeta001", 1, "tablet").ok).toBe(false);
    expect(
      ok(resizeColumnOn(LAYOUT, "columna001", 1, "desktop")).sections[0]?.children[0]?.span,
    ).toEqual({ desktop: 7 });
  });

  it("sets or takes off one device's value, never the desktop's", () => {
    expect(withDeviceValue({ desktop: "row" }, "phone", "column")).toEqual({
      desktop: "row",
      phone: "column",
    });
    expect(withDeviceValue({ desktop: "row", phone: "column" }, "phone", undefined)).toEqual({
      desktop: "row",
    });
    expect(withDeviceValue({ desktop: "row" }, "desktop", undefined)).toEqual({ desktop: "row" });
    expect(widerDevice("phone")).toBe("tablet");
    expect(widerDevice("desktop")).toBeUndefined();
  });

  it("hides on a device, and shows again", () => {
    const hidden = withHidden({ desktop: { color: "text" } }, "phone", true);
    expect(hidden).toEqual({ desktop: { color: "text" }, hide: ["phone"] });
    expect(withHidden(hidden, "phone", false)).toEqual({ desktop: { color: "text" } });
    expect(withHidden(undefined, "tablet", false)).toBeUndefined();
    expect(withHidden({ hide: ["phone"] }, "desktop", true)).toEqual({
      hide: ["desktop", "phone"],
    });
  });
});

describe("structure shorthand (T-131k)", () => {
  const kinds = (nodes: readonly LayoutNode[]): unknown =>
    nodes.map((n) =>
      n.kind === "widget"
        ? n.widget
        : { [n.kind === "box" ? `box:${n.flow.desktop}` : n.kind]: kinds(n.children) },
    );

  it("reads levels, side by side parts and copies", () => {
    const made = shorthandNodes("section > heading + text*2", new Set());
    expect(made.ok && kinds(made.nodes)).toEqual([
      { section: [{ column: ["heading", "text", "text"] }] },
    ]);
    const columns = shorthandNodes("section > column*2 > text", new Set());
    expect(columns.ok && kinds(columns.nodes)).toEqual([
      { section: [{ column: ["text"] }, { column: ["text"] }] },
    ]);
    const spans = columns.ok ? (columns.nodes[0] as SectionNode).children.map((c) => c.span) : [];
    expect(spans).toEqual([{ desktop: 6 }, { desktop: 6 }]);
    const grid = shorthandNodes("grid:3 > image*6", new Set());
    expect(grid.ok && grid.nodes[0]).toMatchObject({
      kind: "box",
      flow: { desktop: "grid" },
      gridColumns: { desktop: 3 },
    });
    expect(shorthandNodes("heading + row > search + links", new Set()).ok).toBe(true);
  });

  it("says what it can't read", () => {
    const why = (text: string) => {
      const made = shorthandNodes(text, new Set());
      return made.ok ? "" : made.message;
    };
    expect(why("section > carousel*2")).toBe("“carousel” isn't something the builder has.");
    expect(why("section >")).toMatch(/can't be read/);
    expect(why("text*13")).toBe("A part can be made at most 12 times.");
    expect(why("box > section")).toBe("A section goes only at the page's top level.");
    expect(why("box > column")).toBe("A column goes only inside a section.");
    expect(why("text > heading")).toBe("Nothing goes inside a text.");
    expect(why("section > column*5")).toBe("A section has at most 4 columns.");
    expect(why("section*12 > box*12 > text")).toMatch(/at most 100 elements/);
    expect(why("<script>")).toMatch(/can't be read/);
  });

  it("builds on the page after the chosen element, with IDs core accepts", () => {
    const built = ok(buildShorthand(LAYOUT, "section > heading + text", "widgeta001"));
    expect(built.sections).toHaveLength(2);
    expect(built.sections[1]?.children[0]?.children.map((c) => c.kind)).toEqual([
      "widget",
      "widget",
    ]);
    const issues: never[] = [];
    expect(checkLayout(built, [], issues, anyBlock)).toBeDefined();
    const widgets = ok(buildShorthand(LAYOUT, "text + map", "widgeta001"));
    expect(widgets.sections[0]?.children[0]?.children.map((c) => c.id)[0]).toBe("widgeta001");
    expect(widgets.sections[0]?.children[0]?.children).toHaveLength(3);
    expect(buildShorthand(LAYOUT, "nonsense", undefined).ok).toBe(false);
    expect(looksLikeShorthand("section > text")).toBe(true);
    expect(looksLikeShorthand("undo")).toBe(false);
    expect(matches("Add Film strip", "film add")).toBe(true);
    expect(matches("Add Film strip", "map")).toBe(false);
  });
});

describe("the library (T-131l)", () => {
  it("makes every starter section in the theme's values, with words and IDs core accepts", () => {
    for (const starter of STARTERS) {
      const section = starterSection(starter, new Set());
      const issues: never[] = [];
      const layout = checkLayout({ sections: [section] }, [], issues, anyBlock);
      expect(layout, starter).toBeDefined();
      expect(customValuePaths({ sections: [section] }), starter).toEqual([]);
      expect(Object.hasOwn(EN, `builder.starter.${starter}.name`), starter).toBe(true);
      expect(sectionSummary(section), starter).not.toBe("");
    }
    const contact = starterSection("contact", new Set());
    const widgets = contact.children[0]?.children.map((c) => (c.kind === "widget" ? c.widget : ""));
    expect(widgets).toEqual(["heading", "text", "form"]);
  });

  it("inserts sections after the chosen element's section, with new IDs every time", () => {
    const section = starterSection("about", new Set());
    const once = ok(insertSections(LAYOUT, [section], "widgeta001"));
    const twice = ok(insertSections(once, [section], undefined));
    expect(twice.sections).toHaveLength(3);
    expect(layoutIds(twice).size).toBe(
      layoutIds(LAYOUT).size + 2 * layoutIds({ sections: [section] }).size,
    );
    expect(insertSections(LAYOUT, [], undefined).ok).toBe(false);
  });

  it("exports a layout and reads it back, refusing anything else", () => {
    const text = exportText("page", "Visit", LAYOUT);
    const read = readExport(text);
    expect(read.ok && read.sections).toEqual(LAYOUT.sections);
    expect(read.ok && read.name).toBe("Visit");
    const wrong = (value: unknown) => readExport(JSON.stringify(value)).ok;
    expect(wrong({ oculus: "builder-layout", version: 2, layout: LAYOUT })).toBe(false);
    expect(wrong({ layout: LAYOUT })).toBe(false);
    expect(wrong({ oculus: "builder-layout", version: 1, layout: { sections: [] } })).toBe(false);
    const styled = JSON.parse(text) as { layout: { sections: Record<string, unknown>[] } };
    if (styled.layout.sections[0] !== undefined) {
      styled.layout.sections[0].style = { desktop: { css: "url(x)" } };
    }
    expect(readExport(JSON.stringify(styled)).ok).toBe(false);
    expect(readExport("{not json").ok).toBe(false);
    expect(readExport(" ".repeat(MAX_IMPORT_BYTES + 1)).ok).toBe(false);
  });
});

describe("the builder's own widgets (T-131n)", () => {
  it("reads a pasted video address as its provider and ID", () => {
    expect(videoOf("https://www.youtube.com/watch?v=dQw4w9WgXcQ&t=10", "vimeo")).toEqual({
      provider: "youtube",
      videoId: "dQw4w9WgXcQ",
    });
    expect(videoOf("https://youtu.be/dQw4w9WgXcQ", "vimeo")).toEqual({
      provider: "youtube",
      videoId: "dQw4w9WgXcQ",
    });
    expect(videoOf("https://vimeo.com/76979871", "youtube")).toEqual({
      provider: "vimeo",
      videoId: "76979871",
    });
    expect(videoOf(" 76979871 ", "vimeo")).toEqual({ provider: "vimeo", videoId: "76979871" });
  });

  it("starts each own widget with settings of its shape, and names it", () => {
    for (const widget of OWN_WIDGETS) {
      expect(ADDABLE_WIDGETS as readonly string[]).toContain(widget);
      expect(typeof ownWidgetSettings(widget)).toBe("object");
    }
    expect(ownWidgetSettings("tabs").items).toHaveLength(2);
    expect(newWidget("spacer", new Set()).settings).toEqual({ size: "4" });
  });
});

describe("Advanced design values (T-131r)", () => {
  it("knows which keys take a custom value", () => {
    expect(customKind("background")).toBe("color");
    expect(customKind("size")).toBe("size");
    expect(customKind("marginTop")).toBe("space");
    expect(customKind("width")).toBe("width");
    expect(customKind("align")).toBeUndefined();
  });

  it("reads typed colours and lengths as core accepts them, or says why not", () => {
    expect(readCustomValue("color", " #1D4F73 ")).toEqual({ ok: true, value: "#1d4f73" });
    expect(readCustomValue("color", "#abc")).toEqual({ ok: true, value: "#aabbcc" });
    expect(readCustomValue("color", "red").ok).toBe(false);
    expect(readCustomValue("color", "url(x)").ok).toBe(false);
    expect(readCustomValue("size", "18")).toEqual({ ok: true, value: "18px" });
    expect(readCustomValue("space", "12.5px")).toEqual({ ok: true, value: "12.5px" });
    expect(readCustomValue("size", "9").ok).toBe(false);
    expect(readCustomValue("width", "3000").ok).toBe(false);
    expect(readCustomValue("size", "1e3").ok).toBe(false);
  });
});
