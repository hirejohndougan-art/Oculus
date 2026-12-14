/**
 * The page builder screen's own logic (T-131g, D-247, D-510), kept apart
 * from the screen so it is tested without a browser: where a new widget or
 * section goes, what each element is called in the structure navigator,
 * the style choices each key offers (the theme's only, unless T-131r's
 * Advanced design values), how the canvas draws a node's style, and the
 * pages document with one page's layout changed.
 *
 * The layout document, its checks and its tree moves are core's
 * (builder-layout.ts, `@oculus/core/builder`); the server checks the whole
 * pages document again on every save (core's `validateSitePages`). Written
 * fresh for Oculus (D-247 says why Blueprint's App.jsx wasn't ported).
 */
import type { CSSProperties } from "react";
import {
  ALIGNS,
  BORDERS,
  CORNERS,
  FONT_ROLES,
  MIN_HEIGHTS,
  SIZE_SCALE,
  SIZE_STEPS,
  SPACE_SCALE,
  SPACE_STEPS,
  WEIGHTS,
  WIDTHS,
  customLengthPx,
  evenSpans,
  findNode,
  insertNode,
  isCustomColor,
  layoutIds,
  newNodeId,
  resolvedStyle,
  type BoxNode,
  type Device,
  type LayoutNode,
  type PageLayout,
  type SectionNode,
  type SizeStep,
  type SpaceStep,
  type StyleKey,
  type StyleValues,
  type TreeEdit,
  type WidgetNode,
  type WidgetType,
} from "@oculus/core/builder";
import { t } from "../i18n";
import { COLOR_ROLES, type SitePage, type SitePages } from "../sitedesign/types";

/** Random numbers for new element IDs, from the browser's crypto (never Math.random). */
export function cryptoRandom(): number {
  const one = new Uint32Array(1);
  crypto.getRandomValues(one);
  return (one[0] ?? 0) / 2 ** 32;
}

/** A new element ID not on the page. */
export function freshId(taken: ReadonlySet<string>, random: () => number = cryptoRandom): string {
  return newNodeId(random, taken);
}

/**
 * The widgets the Add panel offers in this part, in its order: the simple
 * editor's blocks (whose Content tab is the Pages tab's own fields). The
 * formatted text, global block and the new widgets follow in T-131m and
 * T-131n.
 */
export const ADDABLE_WIDGETS = Object.freeze([
  "heading",
  "text",
  "image",
  "media",
  "links",
  "form",
  "search",
  "facets",
  "items",
  "tree",
  "featured",
  "recent",
  "collections",
  "decades",
  "filmstrip",
  "departures",
  "postcard",
  "map",
] as const satisfies readonly WidgetType[]);
export type AddableWidget = (typeof ADDABLE_WIDGETS)[number];

/** A widget's name for people. */
export function widgetName(widget: WidgetType): string {
  return t(`builder.widget.${widget}`);
}

/** A new widget's settings: what the simple editor starts a block of that kind with. */
export function newWidgetSettings(widget: AddableWidget): Readonly<Record<string, unknown>> {
  switch (widget) {
    case "heading":
      return { level: 2, text: "" };
    case "text":
      return { paragraphs: [""] };
    case "image":
      return { recordId: "", description: "" };
    case "media":
      return { mediaId: "", description: "" };
    case "links":
      return { items: [{ label: "", link: { type: "home" } }] };
    case "form":
      return { kind: "contact" };
    case "search":
    case "facets":
    case "decades":
    case "collections":
      return {};
    case "items":
      return { recordId: "", count: 12 };
    case "tree":
      return { recordId: "" };
    case "featured":
      return { recordId: "", description: "" };
    case "recent":
    case "departures":
      return { count: 6 };
    case "filmstrip":
      return { frames: [{ recordId: "" }] };
    case "map":
      return { places: [{ recordId: "" }] };
    case "postcard":
      return { recordId: "", description: "" };
  }
}

export function newWidget(widget: AddableWidget, taken: ReadonlySet<string>): WidgetNode {
  return { id: freshId(taken), kind: "widget", widget, settings: newWidgetSettings(widget) };
}

/** A new section of `columns` columns sharing the row evenly. */
export function newSection(columns: number, taken: ReadonlySet<string>): SectionNode {
  const ids = new Set(taken);
  const id = freshId(ids);
  ids.add(id);
  return {
    id,
    kind: "section",
    children: evenSpans(columns).map((span) => {
      const columnId = freshId(ids);
      ids.add(columnId);
      return { id: columnId, kind: "column", span: { desktop: span }, children: [] };
    }),
  };
}

/** A new box (a row by default). */
export function newBox(taken: ReadonlySet<string>): BoxNode {
  return { id: freshId(taken), kind: "box", flow: { desktop: "row" }, gap: "3", children: [] };
}

/** An edit and the element it selects afterwards. */
export type Placed =
  | { readonly ok: true; readonly layout: PageLayout; readonly selected: string }
  | (TreeEdit & { readonly ok: false });

/**
 * Puts a new widget or box where the selection says: after a selected
 * widget or box (in its parent), at the end of a selected column or box,
 * at the end of a selected section's first column; with nothing selected,
 * at the end of the last section's first column. A page with no sections
 * gets one first.
 */
export function placeChild(
  layout: PageLayout,
  selected: string | undefined,
  make: (taken: ReadonlySet<string>) => WidgetNode | BoxNode,
): Placed {
  let working = layout;
  if (working.sections.length === 0) {
    const added = insertNode(working, null, 0, newSection(1, layoutIds(working)));
    if (!added.ok) return added;
    working = added.layout;
  }
  const node = make(layoutIds(working));
  const where = selected === undefined ? undefined : findNode(working, selected);
  let parentId: string;
  let index: number;
  if (where === undefined) {
    const last = working.sections[working.sections.length - 1];
    const column = last?.children[0];
    if (column === undefined) return { ok: false, code: "no_column", message: "" };
    parentId = column.id;
    index = column.children.length;
  } else if (where.node.kind === "section") {
    const column = where.node.children[0];
    if (column === undefined) return { ok: false, code: "no_column", message: "" };
    parentId = column.id;
    index = column.children.length;
  } else if (
    where.node.kind === "column" ||
    (where.node.kind === "box" && node.kind === "widget")
  ) {
    parentId = where.node.id;
    index = where.node.children.length;
  } else {
    if (where.parent === undefined) return { ok: false, code: "no_parent", message: "" };
    parentId = where.parent.id;
    index = where.index + 1;
  }
  const done = insertNode(working, parentId, index, node);
  return done.ok ? { ok: true, layout: done.layout, selected: node.id } : done;
}

/** Puts a new section after the selected element's section, or at the page's end. */
export function placeSection(
  layout: PageLayout,
  selected: string | undefined,
  columns: number,
): Placed {
  const section = newSection(columns, layoutIds(layout));
  const index =
    selected === undefined
      ? layout.sections.length
      : layout.sections.findIndex((s) => s.id === sectionOf(layout, selected)) + 1 ||
        layout.sections.length;
  const done = insertNode(layout, null, index, section);
  return done.ok ? { ok: true, layout: done.layout, selected: section.id } : done;
}

/** The ID of the section an element is in (its own, for a section). */
export function sectionOf(layout: PageLayout, id: string): string | undefined {
  for (const section of layout.sections) {
    if (section.id === id) return id;
    const inside = (node: LayoutNode): boolean =>
      node.id === id || (node.kind !== "widget" && node.children.some(inside));
    if (section.children.some(inside)) return section.id;
  }
  return undefined;
}

/** The first words a widget shows, for its name in the navigator (plain text, cut short). */
export function widgetSummary(node: WidgetNode): string {
  const s = node.settings;
  const text =
    typeof s.text === "string"
      ? s.text
      : Array.isArray(s.paragraphs) && typeof s.paragraphs[0] === "string"
        ? s.paragraphs[0]
        : typeof s.heading === "string"
          ? s.heading
          : typeof s.description === "string"
            ? s.description
            : "";
  const one = text.replace(/\s+/g, " ").trim();
  return one.length > 40 ? `${one.slice(0, 39)}…` : one;
}

/** An element's name in the navigator and on the canvas. */
export function nodeLabel(node: LayoutNode): string {
  switch (node.kind) {
    case "section":
      return t("builder.node.section", { count: node.children.length });
    case "column":
      return t("builder.node.column", { span: node.span.desktop });
    case "box":
      return t(`builder.node.box_${node.flow.desktop}`);
    case "widget": {
      const summary = widgetSummary(node);
      return summary === ""
        ? widgetName(node.widget)
        : t("builder.node.widget", { name: widgetName(node.widget), summary });
    }
  }
}

/** The pages document with page `pageId`'s layout replaced (its blocks empty, as a builder page keeps them). */
export function withPageLayout(pages: SitePages, pageId: string, layout: PageLayout): SitePages {
  return {
    ...pages,
    pages: pages.pages.map((p): SitePage => (p.id === pageId ? { ...p, blocks: [], layout } : p)),
  };
}

// ---------------------------------------------------------------- style choices

/** The style keys the Style tab offers, grouped as it shows them. */
export const STYLE_GROUPS: readonly { readonly id: string; readonly keys: readonly StyleKey[] }[] =
  [
    { id: "colours", keys: ["color", "background"] },
    { id: "text", keys: ["font", "size", "weight", "align"] },
    {
      id: "spacing",
      keys: [
        "paddingTop",
        "paddingBottom",
        "paddingStart",
        "paddingEnd",
        "marginTop",
        "marginBottom",
      ],
    },
    { id: "shape", keys: ["width", "minHeight", "corner", "border"] },
  ];

/** The theme's values a key offers (never a custom value: that is T-131r's, with Advanced design on). */
export function tokenChoices(key: StyleKey): readonly string[] {
  switch (key) {
    case "color":
    case "background":
      return COLOR_ROLES;
    case "font":
      return FONT_ROLES;
    case "size":
      return SIZE_STEPS;
    case "weight":
      return WEIGHTS;
    case "align":
      return ALIGNS;
    case "paddingTop":
    case "paddingBottom":
    case "paddingStart":
    case "paddingEnd":
    case "marginTop":
    case "marginBottom":
      return SPACE_STEPS;
    case "width":
      return WIDTHS;
    case "corner":
      return CORNERS;
    case "border":
      return BORDERS;
    case "minHeight":
      return MIN_HEIGHTS;
  }
}

/** A style value's name for people: a colour by its role's name, a step by its name. */
export function tokenLabel(key: StyleKey, value: string): string {
  if (key === "color" || key === "background") return t(`builder.colour.${value}`);
  if (isCustomColor(value) || customLengthPx(value) !== undefined) {
    return t("builder.style.custom_value", { value });
  }
  const kind = tokenKind(key);
  return t(`builder.token.${kind}.${value}`);
}

function tokenKind(key: StyleKey): string {
  if (key.startsWith("padding") || key.startsWith("margin")) return "space";
  return key;
}

// ---------------------------------------------------------------- canvas

/** The theme values the canvas draws with. */
export interface CanvasTheme {
  readonly colors: Readonly<Record<string, string>>;
}

const remOf = (n: number) => `${String(Math.round(n * 1000) / 1000)}rem`;

function spaceOf(value: string | undefined): string | undefined {
  if (value === undefined) return undefined;
  if ((SPACE_STEPS as readonly string[]).includes(value)) {
    return remOf(SPACE_SCALE[value as SpaceStep]);
  }
  const px = customLengthPx(value);
  return px === undefined ? undefined : `${String(px)}px`;
}

function colourOf(value: string | undefined, theme: CanvasTheme): string | undefined {
  if (value === undefined) return undefined;
  if (isCustomColor(value)) return value;
  const hex = theme.colors[value];
  return hex !== undefined && /^#[0-9a-f]{6}$/i.test(hex) ? hex : undefined;
}

const WIDTH_REM: Readonly<Record<string, number>> = { narrow: 36, text: 44, wide: 62 };
const MIN_HEIGHT_REM: Readonly<Record<string, number>> = {
  none: 0,
  short: 12,
  medium: 24,
  tall: 36,
};

/**
 * How the canvas draws a node's style on a device: the same values the
 * public stylesheet writes (core's builder-styles.ts), as React style
 * properties (set through the DOM, which the admin's CSP allows). Only
 * checked values reach it; anything else is left out.
 */
export function canvasStyle(values: StyleValues, theme: CanvasTheme): CSSProperties {
  const out: CSSProperties = {};
  const color = colourOf(values.color, theme);
  if (color !== undefined) out.color = color;
  const background = colourOf(values.background, theme);
  if (background !== undefined) out.backgroundColor = background;
  if (values.font !== undefined) {
    out.fontFamily =
      values.font === "mono"
        ? "monospace"
        : values.font === "heading"
          ? "var(--font-heading)"
          : "var(--font-body)";
  }
  if (values.size !== undefined) {
    const px = customLengthPx(values.size);
    if ((SIZE_STEPS as readonly string[]).includes(values.size)) {
      out.fontSize = remOf(SIZE_SCALE[values.size as SizeStep]);
    } else if (px !== undefined) {
      out.fontSize = `${String(px)}px`;
    }
  }
  if (values.weight !== undefined) out.fontWeight = values.weight === "bold" ? 700 : 400;
  if (values.align === "start" || values.align === "center" || values.align === "end") {
    out.textAlign = values.align;
  }
  const sides: readonly [StyleKey, keyof CSSProperties][] = [
    ["paddingTop", "paddingTop"],
    ["paddingBottom", "paddingBottom"],
    ["paddingStart", "paddingInlineStart"],
    ["paddingEnd", "paddingInlineEnd"],
    ["marginTop", "marginTop"],
    ["marginBottom", "marginBottom"],
  ];
  for (const [key, property] of sides) {
    const v = spaceOf(values[key]);
    if (v !== undefined) (out as Record<string, string>)[property] = v;
  }
  if (values.width !== undefined) {
    const rem = WIDTH_REM[values.width];
    const px = customLengthPx(values.width);
    if (rem !== undefined) out.maxWidth = remOf(rem);
    else if (px !== undefined) out.maxWidth = `${String(px)}px`;
    if (values.width !== "full") out.marginInline = "auto";
  }
  if (values.minHeight !== undefined) {
    const rem = MIN_HEIGHT_REM[values.minHeight];
    if (rem !== undefined && rem > 0) out.minHeight = remOf(rem);
  }
  if (values.corner === "round") out.borderRadius = "1rem";
  else if (values.corner === "theme") out.borderRadius = "0.375rem";
  if (values.border === "theme") {
    out.border = `1px solid ${colourOf("border", theme) ?? "currentColor"}`;
  }
  return out;
}

/** A node's style on a device, for the canvas. */
export function nodeCanvasStyle(
  node: LayoutNode,
  device: Device,
  theme: CanvasTheme,
): CSSProperties {
  return canvasStyle(resolvedStyle(node.style, device), theme);
}

/** Whether a node is hidden on a device (drawn faded on the canvas, so it can still be chosen). */
export function hiddenOn(node: LayoutNode, device: Device): boolean {
  return node.style?.hide?.includes(device) ?? false;
}

// ---------------------------------------------------------------- paths and columns

/** Where an element sits in the layout, as the server's problems name it (`["sections", 0, "children", 1]`). */
export function nodePath(layout: PageLayout, id: string): readonly (string | number)[] | undefined {
  const go = (
    node: LayoutNode,
    path: readonly (string | number)[],
  ): readonly (string | number)[] | undefined => {
    if (node.id === id) return path;
    if (node.kind === "widget") return undefined;
    for (const [i, child] of node.children.entries()) {
      const found = go(child, [...path, "children", i]);
      if (found !== undefined) return found;
    }
    return undefined;
  };
  for (const [i, section] of layout.sections.entries()) {
    const found = go(section, ["sections", i]);
    if (found !== undefined) return found;
  }
  return undefined;
}

/**
 * A section with `count` columns sharing the row evenly: columns past the
 * new count give their elements to the last one kept, so nothing is lost.
 */
export function withColumnCount(layout: PageLayout, sectionId: string, count: number): TreeEdit {
  const section = layout.sections.find((s) => s.id === sectionId);
  if (section === undefined) {
    return { ok: false, code: "unknown_node", message: t("builder.problem.gone") };
  }
  const spans = evenSpans(count);
  const ids = new Set(layoutIds(layout));
  const kept = section.children.slice(0, spans.length);
  const extra = section.children.slice(spans.length).flatMap((c) => c.children);
  const columns = spans.map((span, i) => {
    const old = kept[i];
    if (old === undefined) {
      const id = freshId(ids);
      ids.add(id);
      return { id, kind: "column" as const, span: { desktop: span }, children: [] };
    }
    const children = i === spans.length - 1 ? [...old.children, ...extra] : old.children;
    return { ...old, span: { desktop: span }, children };
  });
  return {
    ok: true,
    layout: {
      sections: layout.sections.map((s) => (s.id === sectionId ? { ...s, children: columns } : s)),
    },
  };
}

/** The twelfths a section's columns take on the desktop (12 when they fill the row). */
export function spanTotal(section: SectionNode): number {
  return section.children.reduce((sum, c) => sum + c.span.desktop, 0);
}
