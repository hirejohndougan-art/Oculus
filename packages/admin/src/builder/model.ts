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
  CUSTOM_BOUNDS,
  CORNERS,
  FONT_ROLES,
  MIN_HEIGHTS,
  SIZE_SCALE,
  SIZE_STEPS,
  SPACE_SCALE,
  MAX_CHILDREN,
  SPACE_STEPS,
  SPAN_TOTAL,
  WEIGHTS,
  WIDGET_TYPES,
  WIDTHS,
  DEVICES,
  canContain,
  checkLayout,
  columnSpan,
  customLengthPx,
  evenSpans,
  findNode,
  insertNode,
  isCustomColor,
  layoutIds,
  moveNode,
  newNodeId,
  resolvedStyle,
  updateNode,
  type BoxNode,
  type ColumnNode,
  type Device,
  type LayoutNode,
  type NodeKind,
  type NodeStyle,
  type PageLayout,
  type Responsive,
  type SectionNode,
  type SizeStep,
  type SpaceStep,
  type StyleKey,
  type StyleValues,
  type TreeEdit,
  type WidgetNode,
  type WidgetType,
} from "@oculus/core/builder";
import type { Issue } from "@oculus/core/builder";
import "./words";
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
 * The widgets the Add panel offers, in its order: the simple editor's
 * blocks (whose Content tab is the Pages tab's own fields), formatted text
 * and a global block (T-131m); the new widgets follow in T-131n.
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
  "random",
  "institution",
  "decades",
  "filmstrip",
  "departures",
  "postcard",
  "map",
  "richtext",
  "global",
  "button",
  "spacer",
  "divider",
  "gallery",
  "video",
  "accordion",
  "tabs",
  "icons",
  "hero",
] as const satisfies readonly WidgetType[]);
export type AddableWidget = (typeof ADDABLE_WIDGETS)[number];

/** What a built header or footer's Add panel offers (T-131p, D-514). */
export const HEADER_FOOTER_WIDGETS = Object.freeze([
  "logo",
  "menu",
  "sitesearch",
  "heading",
  "text",
  "links",
  "richtext",
  "button",
  "spacer",
  "divider",
  "icons",
] as const satisfies readonly WidgetType[]);

/** A widget's name for people. */
export function widgetName(widget: WidgetType): string {
  return t(`builder.widget.${widget}`);
}

/** A new widget's settings: what the simple editor starts a block of that kind with. */
export function newWidgetSettings(widget: WidgetType): Readonly<Record<string, unknown>> {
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
    case "institution":
      return { recordId: "" };
    case "featured":
      return { recordId: "", description: "" };
    case "recent":
    case "departures":
      return { count: 6 };
    case "random":
      return { count: 4 };
    case "filmstrip":
      return { frames: [{ recordId: "" }] };
    case "map":
      return { places: [{ recordId: "" }] };
    case "postcard":
      return { recordId: "", description: "" };
    case "richtext":
      return {
        content: [{ type: "paragraph", runs: [{ text: t("builder.widget_default.richtext") }] }],
      };
    case "global":
      return { globalId: "" };
    default:
      return ownWidgetSettings(widget);
  }
}

export function newWidget(widget: WidgetType, taken: ReadonlySet<string>): WidgetNode {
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
  if (key === "color" || key === "background") return t(`builder.colour.${snakeCase(value)}`);
  if (isCustomColor(value) || customLengthPx(value) !== undefined) {
    return t("builder.style.custom_value", { value });
  }
  const kind = tokenKind(key);
  return t(`builder.token.${snakeCase(kind)}.${value}`);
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
  const last = kept[spans.length - 1];
  if (last !== undefined && last.children.length + extra.length > MAX_CHILDREN) {
    return { ok: false, code: "too_many", message: t("builder.problem.no_room") };
  }
  const columns = spans.map((span, i) => {
    const old = kept[i];
    if (old === undefined) {
      const id = freshId(ids);
      ids.add(id);
      return { id, kind: "column" as const, span: { desktop: span }, children: [] };
    }
    const children = i === spans.length - 1 ? [...old.children, ...extra] : old.children;
    // The tablet's and phone's own widths stay (T-131t review); the desktop's share the row.
    return {
      ...old,
      span: spans.length === 1 ? { desktop: span } : { ...old.span, desktop: span },
      children,
    };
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

// ---------------------------------------------------------------- drag and drop (T-131h)

/** What is being dragged: an element on the page, or a new one from the Add panel. */
export type Dragged =
  | { readonly kind: "node"; readonly id: string }
  | { readonly kind: "widget"; readonly widget: WidgetType }
  | { readonly kind: "section"; readonly columns: number }
  | { readonly kind: "box" };

/** The drag type the builder's drags carry (their text is `dragText`). */
export const DRAG_TYPE = "application/x-oculus-builder";

export function dragText(dragged: Dragged): string {
  switch (dragged.kind) {
    case "node":
      return `node:${dragged.id}`;
    case "widget":
      return `widget:${dragged.widget}`;
    case "section":
      return `section:${String(dragged.columns)}`;
    case "box":
      return "box";
  }
}

/** A drag's text read back; anything this builder didn't write is undefined. */
export function readDrag(text: string): Dragged | undefined {
  if (text === "box") return { kind: "box" };
  const [kind, value = ""] = text.split(":", 2);
  if (kind === "node" && /^[a-z0-9]{6,16}$/.test(value)) return { kind: "node", id: value };
  if (
    kind === "widget" &&
    value !== "global" &&
    (WIDGET_TYPES as readonly string[]).includes(value)
  ) {
    return { kind: "widget", widget: value as WidgetType };
  }
  if (kind === "section" && /^[1-4]$/.test(value))
    return { kind: "section", columns: Number(value) };
  return undefined;
}

export type DropPosition = "before" | "after" | "on";

function draggedKind(layout: PageLayout, dragged: Dragged): NodeKind | undefined {
  if (dragged.kind === "node") return findNode(layout, dragged.id)?.node.kind;
  return dragged.kind === "section" ? "section" : dragged.kind === "box" ? "box" : "widget";
}

/**
 * Where a drop puts an element of kind `kind`: before or after the target
 * among its siblings, or `on` it (at the end of a column or box; a
 * section's first column; after a widget). A section dropped by anything
 * inside another section goes before or after that section. Undefined when
 * the kinds don't fit (a widget beside a section, a column on the page).
 */
export function dropPlace(
  layout: PageLayout,
  kind: NodeKind,
  targetId: string | null,
  position: DropPosition,
): { readonly parentId: string | null; readonly index: number } | undefined {
  if (targetId === null) {
    return kind === "section" ? { parentId: null, index: layout.sections.length } : undefined;
  }
  const target = findNode(layout, targetId);
  if (target === undefined) return undefined;
  const { node } = target;
  if (position === "on") {
    if (node.kind !== "widget" && canContain(node.kind, kind)) {
      return { parentId: node.id, index: node.children.length };
    }
    if (node.kind === "section" && (kind === "widget" || kind === "box")) {
      const column = node.children[0];
      return column === undefined
        ? undefined
        : { parentId: column.id, index: column.children.length };
    }
    if (node.kind === "widget") return dropPlace(layout, kind, targetId, "after");
    if (kind === "section") return dropPlace(layout, kind, targetId, "after");
    return undefined;
  }
  const parentKind: NodeKind | "page" = target.parent?.kind ?? "page";
  if (canContain(parentKind, kind)) {
    return {
      parentId: target.parent?.id ?? null,
      index: target.index + (position === "after" ? 1 : 0),
    };
  }
  if (kind === "section") {
    const sectionId = sectionOf(layout, targetId);
    const at = layout.sections.findIndex((s) => s.id === sectionId);
    if (at < 0) return undefined;
    return { parentId: null, index: at + (position === "after" ? 1 : 0) };
  }
  return undefined;
}

/** A section's columns sharing its row evenly again (after a column came or went). */
function evened(layout: PageLayout, sectionIds: readonly string[]): PageLayout {
  return {
    sections: layout.sections.map((s) => {
      if (!sectionIds.includes(s.id)) return s;
      const spans = evenSpans(s.children.length);
      return {
        ...s,
        children: s.children.map((c, i) => ({
          ...c,
          span: { ...c.span, desktop: spans[i] ?? SPAN_TOTAL },
        })),
      };
    }),
  };
}

/** Applies a drop: an element moved, or a new one put there. */
export function applyDrop(
  layout: PageLayout,
  dragged: Dragged,
  targetId: string | null,
  position: DropPosition,
): Placed {
  const kind = draggedKind(layout, dragged);
  if (kind === undefined) {
    return { ok: false, code: "unknown_node", message: t("builder.problem.gone") };
  }
  // A new widget or box dropped on an empty page: placeChild makes its section.
  if (targetId === null && dragged.kind !== "node" && kind !== "section") {
    return placeChild(layout, undefined, (taken) =>
      dragged.kind === "widget" ? newWidget(dragged.widget, taken) : newBox(taken),
    );
  }
  const place = dropPlace(layout, kind, targetId, position);
  if (place === undefined) {
    return { ok: false, code: "misplaced", message: t("builder.problem.cant_go_there") };
  }
  if (dragged.kind === "node") {
    const from = kind === "column" ? sectionOf(layout, dragged.id) : undefined;
    const moved = moveNode(layout, dragged.id, place.parentId, place.index);
    if (!moved.ok) return moved;
    const to = kind === "column" ? sectionOf(moved.layout, dragged.id) : undefined;
    const next =
      kind === "column" && from !== to
        ? evened(
            moved.layout,
            [from, to].filter((x): x is string => x !== undefined),
          )
        : moved.layout;
    return { ok: true, layout: next, selected: dragged.id };
  }
  const taken = layoutIds(layout);
  const node =
    dragged.kind === "widget"
      ? newWidget(dragged.widget, taken)
      : dragged.kind === "box"
        ? newBox(taken)
        : newSection(dragged.columns, taken);
  const done = insertNode(layout, place.parentId, place.index, node);
  return done.ok ? { ok: true, layout: done.layout, selected: node.id } : done;
}

/**
 * A column made a twelfth wider (`by` 1) or narrower (-1), taken from or
 * given to its neighbour (the next column, or the one before the last), so
 * the row stays at twelve. A column keeps at least one twelfth.
 */
export function resizeColumn(layout: PageLayout, columnId: string, by: number): TreeEdit {
  const found = findNode(layout, columnId);
  if (found?.node.kind !== "column" || found.parent === undefined) {
    return { ok: false, code: "unknown_node", message: t("builder.problem.gone") };
  }
  const columns = found.parent.children as readonly ColumnNode[];
  const neighbour = columns[found.index + 1] ?? columns[found.index - 1];
  if (neighbour === undefined) {
    return { ok: false, code: "one_column", message: t("builder.problem.one_column") };
  }
  const own = found.node.span.desktop + by;
  const other = neighbour.span.desktop - by;
  if (own < 1 || other < 1) {
    return { ok: false, code: "too_narrow", message: t("builder.problem.too_narrow") };
  }
  return {
    ok: true,
    layout: {
      sections: layout.sections.map((s) =>
        s.id !== found.parent?.id
          ? s
          : {
              ...s,
              children: s.children.map((c) =>
                c.id === columnId
                  ? { ...c, span: { ...c.span, desktop: own } }
                  : c.id === neighbour.id
                    ? { ...c, span: { ...c.span, desktop: other } }
                    : c,
              ),
            },
      ),
    },
  };
}

// ---------------------------------------------------------------- history and clipboard (T-131i)

/** How many steps Undo goes back. */
export const MAX_UNDO = 100;

/** The page's layouts before and after the one shown, for Undo and Redo. */
export interface History {
  readonly past: readonly PageLayout[];
  readonly future: readonly PageLayout[];
  /** What the last step was (typing into one widget's field is one step, not one a letter). */
  readonly lastKey: string | undefined;
}

export const EMPTY_HISTORY: History = { past: [], future: [], lastKey: undefined };

/**
 * The history after a change from `before`: a step to undo, unless it
 * continues the last one (the same `key`, such as typing in one field).
 * A change forgets what Redo had.
 */
export function recorded(history: History, before: PageLayout, key?: string): History {
  if (key !== undefined && key === history.lastKey && history.future.length === 0) {
    return history;
  }
  const past = [...history.past, before].slice(-MAX_UNDO);
  return { past, future: [], lastKey: key };
}

export function undone(
  history: History,
  present: PageLayout,
): { history: History; layout: PageLayout } | undefined {
  const layout = history.past.at(-1);
  if (layout === undefined) return undefined;
  return {
    layout,
    history: {
      past: history.past.slice(0, -1),
      future: [present, ...history.future],
      lastKey: undefined,
    },
  };
}

export function redone(
  history: History,
  present: PageLayout,
): { history: History; layout: PageLayout } | undefined {
  const [layout, ...future] = history.future;
  if (layout === undefined) return undefined;
  return {
    layout,
    history: { past: [...history.past, present].slice(-MAX_UNDO), future, lastKey: undefined },
  };
}

/** A copy of an element and everything in it with new IDs (none of `taken`). */
export function withNewIds<T extends LayoutNode>(node: T, taken: Set<string>): T {
  const id = freshId(taken);
  taken.add(id);
  if (node.kind === "widget") return { ...node, id };
  return {
    ...node,
    id,
    children: node.children.map((c) => withNewIds(c, taken)),
  };
}

/** The element duplicated right after itself (a section's only column can't be: its row is full). */
export function duplicateNode(layout: PageLayout, id: string): Placed {
  const found = findNode(layout, id);
  if (found === undefined) {
    return { ok: false, code: "unknown_node", message: t("builder.problem.gone") };
  }
  const copy = withNewIds(found.node, new Set(layoutIds(layout)));
  const done = insertNode(layout, found.parent?.id ?? null, found.index + 1, copy);
  if (!done.ok) return done;
  const next =
    found.node.kind === "column" && found.parent !== undefined
      ? evened(done.layout, [found.parent.id])
      : done.layout;
  return { ok: true, layout: next, selected: copy.id };
}

/**
 * A copied element pasted: after the chosen element where its kind fits
 * there, else into it; with nothing chosen, at the page's end. It gets new
 * IDs, so it can be pasted again.
 */
export function pasteNode(
  layout: PageLayout,
  copied: LayoutNode,
  selected: string | undefined,
): Placed {
  const copy = withNewIds(copied, new Set(layoutIds(layout)));
  const place =
    selected === undefined
      ? copy.kind === "section"
        ? { parentId: null, index: layout.sections.length }
        : undefined
      : (dropPlace(layout, copy.kind, selected, "after") ??
        dropPlace(layout, copy.kind, selected, "on"));
  if (place === undefined) {
    if (selected === undefined && (copy.kind === "widget" || copy.kind === "box")) {
      return placeChild(layout, undefined, () => copy);
    }
    return { ok: false, code: "misplaced", message: t("builder.problem.cant_go_there") };
  }
  const done = insertNode(layout, place.parentId, place.index, copy);
  if (!done.ok) return done;
  const section = copy.kind === "column" && place.parentId !== null ? [place.parentId] : [];
  return { ok: true, layout: evened(done.layout, section), selected: copy.id };
}

/** An element with another's style (or none), its kind and content kept. */
export function withStyle(layout: PageLayout, id: string, style: NodeStyle | undefined): TreeEdit {
  return updateNode(layout, id, (node) => {
    const rest = Object.fromEntries(Object.entries(node).filter(([k]) => k !== "style"));
    return (style === undefined ? rest : { ...rest, style }) as unknown as LayoutNode;
  });
}

/** The keyboard shortcuts, as the help panel lists them (`mod` is Ctrl, or ⌘ on a Mac). */
export const SHORTCUTS: readonly { readonly keys: string; readonly action: string }[] = [
  { keys: "mod+z", action: "undo" },
  { keys: "mod+shift+z", action: "redo" },
  { keys: "mod+y", action: "redo" },
  { keys: "mod+c", action: "copy" },
  { keys: "mod+v", action: "paste" },
  { keys: "mod+d", action: "duplicate" },
  { keys: "mod+alt+c", action: "copy_style" },
  { keys: "mod+alt+v", action: "paste_style" },
  { keys: "delete", action: "remove" },
  { keys: "alt+arrowup", action: "move_up" },
  { keys: "alt+arrowdown", action: "move_down" },
  { keys: "mod+s", action: "save" },
  { keys: "mod+k", action: "palette" },
  { keys: "shift+?", action: "help" },
];

/** A key press as a shortcut's action, or undefined for one the builder doesn't use. */
export function shortcutOf(event: {
  readonly key: string;
  readonly code?: string;
  readonly ctrlKey: boolean;
  readonly metaKey: boolean;
  readonly altKey: boolean;
  readonly shiftKey: boolean;
}): string | undefined {
  // Alt changes the letter a key types on a Mac (Alt+C is "ç"): letters go by the key itself.
  const letter = /^Key([A-Z])$/.exec(event.code ?? "")?.[1]?.toLowerCase();
  const typed = event.key.toLowerCase();
  const key = letter ?? (typed === "backspace" ? "delete" : typed);
  const parts = [
    ...(event.ctrlKey || event.metaKey ? ["mod"] : []),
    ...(event.altKey ? ["alt"] : []),
    ...(event.shiftKey ? ["shift"] : []),
    key,
  ];
  const name = parts.join("+");
  return SHORTCUTS.find((s) => s.keys === name)?.action;
}

/** A shortcut's keys as people read them (`Ctrl+Shift+Z`, or `⌘+Shift+Z` on a Mac). */
export function shortcutKeys(keys: string, mac: boolean): string {
  const names: Readonly<Record<string, string>> = {
    mod: mac ? "⌘" : "Ctrl",
    alt: mac ? "Option" : "Alt",
    shift: "Shift",
    delete: "Delete",
    arrowup: "↑",
    arrowdown: "↓",
  };
  return keys
    .split("+")
    .map((k) => names[k] ?? k.toUpperCase())
    .join("+");
}

/** What the copy and paste actions hold: an element and a style, kept while the admin is open (any page). */
export const clipboard: { node: LayoutNode | undefined; style: NodeStyle | null | undefined } = {
  node: undefined,
  style: undefined,
};

// ---------------------------------------------------------------- devices (T-131j)

/** The device one step wider (the one a device's values fall back to). */
export function widerDevice(device: Device): Device | undefined {
  return device === "phone" ? "tablet" : device === "tablet" ? "desktop" : undefined;
}

/**
 * A column a twelfth wider or narrower on a tablet or phone: only its own
 * span there changes (rows wrap on smaller devices, so they needn't add up
 * to twelve); on the desktop, `resizeColumn`'s neighbour rule.
 */
export function resizeColumnOn(
  layout: PageLayout,
  columnId: string,
  by: number,
  device: Device,
): TreeEdit {
  if (device === "desktop") return resizeColumn(layout, columnId, by);
  const found = findNode(layout, columnId);
  if (found?.node.kind !== "column") {
    return { ok: false, code: "unknown_node", message: t("builder.problem.gone") };
  }
  const column = found.node;
  const span = columnSpan(column, device) + by;
  if (span < 1 || span > SPAN_TOTAL) {
    return { ok: false, code: "too_narrow", message: t("builder.problem.span_range") };
  }
  return updateNode(layout, columnId, () => ({
    ...column,
    span: { ...column.span, [device]: span },
  }));
}

/** A per-device value with `device`'s own set (or taken off when undefined; the desktop's is always kept). */
export function withDeviceValue<T>(
  value: Responsive<T>,
  device: Device,
  next: T | undefined,
): Responsive<T> {
  if (device === "desktop") return next === undefined ? value : { ...value, desktop: next };
  const rest = Object.fromEntries(Object.entries(value).filter(([d]) => d !== device));
  return (next === undefined ? rest : { ...rest, [device]: next }) as Responsive<T>;
}

/** A style with the element hidden (or shown) on a device; never hidden on all three. */
export function withHidden(
  style: NodeStyle | undefined,
  device: Device,
  hidden: boolean,
): NodeStyle | undefined {
  const now = new Set(style?.hide ?? []);
  if (hidden) now.add(device);
  else now.delete(device);
  const hide = DEVICES.filter((d) => now.has(d));
  const rest = Object.fromEntries(Object.entries(style ?? {}).filter(([k]) => k !== "hide"));
  const out = hide.length === 0 ? rest : { ...rest, hide };
  return Object.keys(out).length === 0 ? undefined : out;
}

/** The canvas's width for a device's preview: the public stylesheet's breakpoints (tablet below 64rem, phone below 48rem). */
export const PREVIEW_WIDTH: Readonly<Record<Device, string | undefined>> = {
  desktop: undefined,
  tablet: "768px",
  phone: "375px",
};

// ---------------------------------------------------------------- shorthand (T-131k)

/** At most this many copies of one term (`text*12`) and elements from one shorthand. */
export const MAX_SHORTHAND_COPIES = 12;
export const MAX_SHORTHAND_ELEMENTS = 100;

interface ShorthandTerm {
  readonly name: string;
  readonly arg: number | undefined;
  readonly count: number;
  children: ShorthandTerm[];
}

const TERM = /^([a-z]+)(?::(\d))?(?:\*(\d{1,2}))?$/;
const BOXES: Readonly<Record<string, BoxNode["flow"]["desktop"]>> = {
  box: "row",
  row: "row",
  stack: "column",
  grid: "grid",
};

type Parsed =
  | { readonly ok: true; readonly terms: readonly ShorthandTerm[] }
  | { readonly ok: false; readonly message: string };

/**
 * Reads a structure shorthand: levels split by `>`, each a `+` list of
 * terms, a term a name with an optional `*n` (copies) and, for a grid,
 * `:n` (its columns). Each level goes inside every copy of the level
 * before's last term: `section > heading + text*2`, `section > column*2 > text`,
 * `grid:3 > image*6`. Names: section, column, box or row, stack, grid, and
 * the widgets.
 */
export function parseShorthand(text: string): Parsed {
  const levels = text
    .toLowerCase()
    .split(">")
    .map((level) => level.split("+").map((term) => term.trim()));
  let top: ShorthandTerm[] = [];
  let parents: ShorthandTerm[] | undefined;
  for (const level of levels) {
    const terms: ShorthandTerm[] = [];
    for (const raw of level) {
      const m = TERM.exec(raw);
      if (raw === "" || m === null) {
        return { ok: false, message: t("builder.shorthand.unreadable", { part: raw || "…" }) };
      }
      const [, name = "", arg, count] = m;
      const known =
        name === "section" ||
        name === "column" ||
        Object.hasOwn(BOXES, name) ||
        (ADDABLE_WIDGETS as readonly string[]).includes(name);
      if (!known) return { ok: false, message: t("builder.shorthand.unknown", { name }) };
      const copies = count === undefined ? 1 : Number(count);
      if (copies < 1 || copies > MAX_SHORTHAND_COPIES) {
        return {
          ok: false,
          message: t("builder.shorthand.copies", { max: MAX_SHORTHAND_COPIES }),
        };
      }
      terms.push({
        name,
        arg: arg === undefined ? undefined : Number(arg),
        count: copies,
        children: [],
      });
    }
    if (parents === undefined) top = terms;
    else for (const p of parents) p.children.push(...terms);
    const last = terms.at(-1);
    parents = last === undefined ? [] : [last];
  }
  return { ok: true, terms: top };
}

/** The elements a shorthand makes (new IDs, none of `taken`), or why it can't. */
export function shorthandNodes(
  text: string,
  taken: ReadonlySet<string>,
): { ok: true; nodes: readonly LayoutNode[] } | { ok: false; message: string } {
  const parsed = parseShorthand(text);
  if (!parsed.ok) return parsed;
  const ids = new Set(taken);
  let made = 0;
  const id = () => {
    made += 1;
    const next = freshId(ids);
    ids.add(next);
    return next;
  };
  const fail = (message: string) => {
    throw new ShorthandError(message);
  };
  const build = (term: ShorthandTerm, parent: NodeKind | "page"): LayoutNode[] =>
    Array.from({ length: term.count }, () => {
      if (made > MAX_SHORTHAND_ELEMENTS) {
        fail(t("builder.shorthand.too_many", { max: MAX_SHORTHAND_ELEMENTS }));
      }
      if (term.name === "section") {
        if (parent !== "page") fail(t("builder.shorthand.section_inside"));
        const sectionId = id();
        const allColumns =
          term.children.length > 0 && term.children.every((c) => c.name === "column");
        const columns: ColumnNode[] = allColumns
          ? (term.children.flatMap((c) => build(c, "section")) as ColumnNode[])
          : [
              {
                id: id(),
                kind: "column",
                span: { desktop: SPAN_TOTAL },
                children: term.children.flatMap((c) => build(c, "column")) as (
                  BoxNode | WidgetNode
                )[],
              },
            ];
        if (columns.length > MAX_COLUMNS_SHORTHAND) {
          fail(t("builder.shorthand.columns", { max: MAX_COLUMNS_SHORTHAND }));
        }
        const spans = evenSpans(columns.length);
        return {
          id: sectionId,
          kind: "section",
          children: columns.map((c, i) => ({ ...c, span: { desktop: spans[i] ?? SPAN_TOTAL } })),
        };
      }
      if (term.name === "column") {
        if (parent !== "section") fail(t("builder.shorthand.column_outside"));
        return {
          id: id(),
          kind: "column",
          span: { desktop: SPAN_TOTAL },
          children: term.children.flatMap((c) => build(c, "column")) as (BoxNode | WidgetNode)[],
        };
      }
      const flow = BOXES[term.name];
      if (flow !== undefined) {
        const columns = Math.min(Math.max(term.arg ?? 2, 1), 6);
        return {
          id: id(),
          kind: "box",
          flow: { desktop: flow },
          ...(flow === "grid" ? { gridColumns: { desktop: columns } } : {}),
          gap: "3",
          children: term.children.flatMap((c) => build(c, "box")) as (BoxNode | WidgetNode)[],
        };
      }
      if (term.children.length > 0) fail(t("builder.shorthand.widget_inside", { name: term.name }));
      return {
        id: id(),
        kind: "widget",
        widget: term.name as AddableWidget,
        settings: newWidgetSettings(term.name as AddableWidget),
      };
    });
  try {
    const nodes = parsed.terms.flatMap((term) => build(term, "page"));
    if (made > MAX_SHORTHAND_ELEMENTS) {
      return {
        ok: false,
        message: t("builder.shorthand.too_many", { max: MAX_SHORTHAND_ELEMENTS }),
      };
    }
    return { ok: true, nodes };
  } catch (error) {
    if (error instanceof ShorthandError) return { ok: false, message: error.message };
    throw error;
  }
}

const MAX_COLUMNS_SHORTHAND = 4;

class ShorthandError extends Error {}

/**
 * Builds a shorthand on the page: sections after the chosen element's
 * section (or at the end), anything else after the chosen element as Add
 * would put it. The last element made is chosen.
 */
export function buildShorthand(
  layout: PageLayout,
  text: string,
  selected: string | undefined,
): Placed {
  const made = shorthandNodes(text, layoutIds(layout));
  if (!made.ok) return { ok: false, code: "shorthand", message: made.message };
  let working = layout;
  let at = selected;
  let last: string | undefined;
  for (const node of made.nodes) {
    let placed: Placed;
    if (node.kind === "section") {
      const index =
        at === undefined
          ? working.sections.length
          : working.sections.findIndex((s) => s.id === sectionOf(working, at ?? "")) + 1 ||
            working.sections.length;
      const done = insertNode(working, null, index, node);
      placed = done.ok ? { ok: true, layout: done.layout, selected: node.id } : done;
    } else {
      placed = placeChild(working, at, () => node as WidgetNode | BoxNode);
    }
    if (!placed.ok) return placed;
    working = placed.layout;
    at = placed.selected;
    last = placed.selected;
  }
  return last === undefined
    ? { ok: false, code: "shorthand", message: t("builder.shorthand.empty") }
    : { ok: true, layout: working, selected: last };
}

/** Whether typed words look like a shorthand rather than a search. */
export function looksLikeShorthand(text: string): boolean {
  return /[>+*]/.test(text);
}

/** A command palette entry's words matched against what was typed: every word found, in any order. */
export function matches(text: string, query: string): boolean {
  const words = query
    .toLowerCase()
    .split(/\s+/)
    .filter((w) => w !== "");
  const hay = text.toLowerCase();
  return words.every((w) => hay.includes(w));
}

// ---------------------------------------------------------------- library (T-131l)

/** The starter sections the library offers, in its order. */
export const STARTERS = Object.freeze([
  "hero",
  "about",
  "highlight",
  "visit",
  "contact",
  "donate",
] as const);
export type Starter = (typeof STARTERS)[number];

/**
 * A starter section with new IDs: theme values only (so it passes the
 * accessibility check as the theme does) and words to replace. A record
 * still to choose (an image) is left empty: the save says so on it.
 */
export function starterSection(starter: Starter, taken: ReadonlySet<string>): SectionNode {
  const ids = new Set(taken);
  const id = () => {
    const next = freshId(ids);
    ids.add(next);
    return next;
  };
  const words = (key: string) => t(`builder.starter.${starter}.${key}`);
  const widget = (w: WidgetType, settings: Record<string, unknown>): WidgetNode => ({
    id: id(),
    kind: "widget",
    widget: w,
    settings,
  });
  const heading = (level: 2 | 3, key = "heading") => widget("heading", { level, text: words(key) });
  const text = (key = "text") => widget("text", { paragraphs: [words(key)] });
  const column = (span: number, children: (WidgetNode | BoxNode)[]): ColumnNode => ({
    id: id(),
    kind: "column",
    span: { desktop: span },
    children,
  });
  const section = (columns: ColumnNode[], style?: NodeStyle): SectionNode => ({
    id: id(),
    kind: "section",
    children: columns,
    ...(style === undefined ? {} : { style }),
  });
  const roomy: NodeStyle = { desktop: { paddingTop: "6", paddingBottom: "6" } };
  switch (starter) {
    case "hero":
      return section([column(12, [heading(2), text(), widget("search", {})])], {
        desktop: {
          background: "surface",
          align: "center",
          paddingTop: "7",
          paddingBottom: "7",
        },
      });
    case "about":
      return section(
        [
          column(6, [heading(2), text()]),
          column(6, [widget("image", { recordId: "", description: "" })]),
        ],
        roomy,
      );
    case "highlight":
      return section([column(12, [heading(2), text(), widget("recent", { count: 6 })])], roomy);
    case "visit":
      return section(
        [column(6, [heading(2), text()]), column(6, [heading(3, "hours_heading"), text("hours")])],
        roomy,
      );
    case "contact":
      return section([column(12, [heading(2), text(), widget("form", { kind: "contact" })])], {
        desktop: { width: "text", paddingTop: "6", paddingBottom: "6" },
      });
    case "donate":
      return section(
        [column(12, [heading(2), text(), widget("form", { kind: "donation_offer" })])],
        { desktop: { width: "text", paddingTop: "6", paddingBottom: "6" } },
      );
  }
}

/** Puts sections (a template's or an import's, with new IDs) after the chosen element's section, or at the end. */
export function insertSections(
  layout: PageLayout,
  sections: readonly SectionNode[],
  selected: string | undefined,
): Placed {
  let working = layout;
  let after = selected === undefined ? undefined : sectionOf(layout, selected);
  let last: string | undefined;
  for (const section of sections) {
    const copy = withNewIds(section, new Set(layoutIds(working)));
    const index =
      after === undefined
        ? working.sections.length
        : working.sections.findIndex((s) => s.id === after) + 1;
    const done = insertNode(working, null, index, copy);
    if (!done.ok) return done;
    working = done.layout;
    after = copy.id;
    last = copy.id;
  }
  return last === undefined
    ? { ok: false, code: "empty", message: t("builder.library.empty_template") }
    : { ok: true, layout: working, selected: last };
}

/** What an exported file holds. */
export interface ExportedLayout {
  readonly oculus: "builder-layout";
  readonly version: 1;
  readonly kind: "section" | "page";
  readonly name: string;
  readonly layout: PageLayout;
}

/** A section or the page as an export file's text. */
export function exportText(kind: "section" | "page", name: string, layout: PageLayout): string {
  const file: ExportedLayout = { oculus: "builder-layout", version: 1, kind, name, layout };
  return `${JSON.stringify(file, null, 2)}\n`;
}

/** At most this many bytes of JSON are read from an imported file. */
export const MAX_IMPORT_BYTES = 1024 * 1024;

/**
 * An export file read back: its sections, checked as a layout is (its
 * kinds, tree, limits and style values; a widget's own settings are checked
 * by the server when the page is saved), or why it can't be used.
 */
export function readExport(
  text: string,
): { ok: true; sections: readonly SectionNode[]; name: string } | { ok: false; message: string } {
  const unusable = { ok: false as const, message: t("builder.library.import_unreadable") };
  if (text.length > MAX_IMPORT_BYTES) {
    return { ok: false, message: t("builder.library.import_too_big") };
  }
  let data: unknown;
  try {
    data = JSON.parse(text);
  } catch {
    return unusable;
  }
  if (typeof data !== "object" || data === null || Array.isArray(data)) return unusable;
  const file = data as Record<string, unknown>;
  if (file.oculus !== "builder-layout" || file.version !== 1) return unusable;
  const issues: Issue[] = [];
  const layout = checkLayout(file.layout, ["layout"], issues, (value, path, found) => {
    if (typeof value !== "object" || value === null || Array.isArray(value)) {
      found.push({ path, code: "not_an_object", message: "" });
      return undefined;
    }
    return value as never;
  });
  if (layout === undefined || issues.length > 0 || layout.sections.length === 0) {
    return { ok: false, message: t("builder.library.import_invalid") };
  }
  const name = typeof file.name === "string" ? file.name.slice(0, 80) : "";
  return { ok: true, sections: layout.sections, name };
}

/** A few words saying what a section holds, for the library's lists. */
export function sectionSummary(section: SectionNode): string {
  return section.children
    .map((column) =>
      column.children
        .map((child) => (child.kind === "widget" ? widgetName(child.widget) : nodeLabel(child)))
        .join(", "),
    )
    .join(" | ");
}

/** A camelCase name as a catalog key's part (`paddingTop` → `padding_top`). */
export function snakeCase(name: string): string {
  return name.replace(/[A-Z]/g, (c) => `_${c.toLowerCase()}`);
}

/** A style key's name for people. */
export function styleKeyName(key: StyleKey): string {
  return t(`builder.style.key_${snakeCase(key)}`);
}

// ---------------------------------------------------------------- own widgets (T-131n)

/** The widgets this file edits. */
export const OWN_WIDGETS: ReadonlySet<string> = new Set([
  "button",
  "spacer",
  "divider",
  "gallery",
  "video",
  "accordion",
  "tabs",
  "icons",
  "hero",
]);

/** A new own widget's settings: what it needs to be filled in. */
export function ownWidgetSettings(widget: string): Readonly<Record<string, unknown>> {
  switch (widget) {
    case "button":
      return { label: t("builder.own.button_default"), link: { type: "home" } };
    case "spacer":
      return { size: "4" };
    case "gallery":
      return { items: [{ recordId: "", description: "" }] };
    case "video":
      return { provider: "youtube", videoId: "", title: "" };
    case "accordion":
      return { items: [{ title: "", paragraphs: [""] }] };
    case "tabs":
      return {
        items: [
          { title: "", paragraphs: [""] },
          { title: "", paragraphs: [""] },
        ],
      };
    case "icons":
      return { items: [{ icon: "catalog-card", text: "" }] };
    case "hero":
      return { heading: "", picture: { recordId: "", description: "" } };
    // A built header's or footer's own (T-131p).
    case "menu":
      return { menu: "main" };
    case "logo":
    case "sitesearch":
      return {};
    default:
      return {};
  }
}

/** A YouTube or Vimeo address (or a bare ID) as the provider and ID the widget keeps. */
export function videoOf(
  typed: string,
  provider: "youtube" | "vimeo",
): { provider: "youtube" | "vimeo"; videoId: string } {
  const value = typed.trim();
  const youtube =
    /(?:youtube(?:-nocookie)?\.com\/(?:watch\?(?:.*&)?v=|embed\/|shorts\/)|youtu\.be\/)([A-Za-z0-9_-]{11})/.exec(
      value,
    );
  if (youtube?.[1] !== undefined) return { provider: "youtube", videoId: youtube[1] };
  const vimeo = /vimeo\.com\/(?:video\/)?(\d{1,12})/.exec(value);
  if (vimeo?.[1] !== undefined) return { provider: "vimeo", videoId: vimeo[1] };
  return { provider, videoId: value };
}

// ---------------------------------------------------------------- headers and footers (T-131p)

/**
 * A header's or footer's simple blocks as a built layout that draws as the
 * site does now: one section of one column, the header's logo and name and
 * main menu first, the footer's menu after its blocks (D-514).
 */
export function partLayoutFrom(
  part: "header" | "footer",
  blocks: readonly Readonly<Record<string, unknown>>[],
  taken: ReadonlySet<string> = new Set(),
): PageLayout {
  const ids = new Set(taken);
  const id = () => {
    const next = freshId(ids);
    ids.add(next);
    return next;
  };
  const widget = (type: WidgetType, settings: Readonly<Record<string, unknown>>): WidgetNode => ({
    id: id(),
    kind: "widget",
    widget: type,
    settings,
  });
  const own = blocks.map((b) =>
    widget(
      b.type as WidgetType,
      Object.fromEntries(Object.entries(b).filter(([k]) => k !== "type")),
    ),
  );
  const children =
    part === "header"
      ? [widget("logo", {}), widget("menu", { menu: "main" }), ...own]
      : [...own, widget("menu", { menu: "footer" })];
  return {
    sections: [
      {
        id: id(),
        kind: "section",
        children: [{ id: id(), kind: "column", span: { desktop: SPAN_TOTAL }, children }],
      },
    ],
  };
}

// ---------------------------------------------------------------- Advanced design values (T-131r)

/** What kind of custom value a style key takes with Advanced design on (none for the rest). */
export function customKind(key: StyleKey): "color" | "size" | "space" | "width" | undefined {
  if (key === "color" || key === "background") return "color";
  if (key === "size") return "size";
  if (key === "width") return "width";
  if (key.startsWith("padding") || key.startsWith("margin")) return "space";
  return undefined;
}

/**
 * A custom value as typed, checked as core checks it (D-247): a colour
 * `#rrggbb` (`#RGB` and capitals accepted, stored lower case), a length in
 * whole or decimal pixels within core's bounds; or why not.
 */
export function readCustomValue(
  kind: "color" | "size" | "space" | "width",
  typed: string,
): { ok: true; value: string } | { ok: false; message: string } {
  const text = typed.trim().toLowerCase();
  if (kind === "color") {
    const short = /^#([0-9a-f])([0-9a-f])([0-9a-f])$/.exec(text);
    const value =
      short === null
        ? text
        : `#${short
            .slice(1)
            .map((c) => c + c)
            .join("")}`;
    return isCustomColor(value)
      ? { ok: true, value }
      : { ok: false, message: t("builder.custom.bad_colour") };
  }
  const m = /^(\d{1,4}(?:\.\d{1,3})?)\s*(px)?$/.exec(text);
  const [min, max] = CUSTOM_BOUNDS[kind];
  const px = m === null ? Number.NaN : Number(m[1]);
  if (Number.isNaN(px) || px < min || px > max) {
    return { ok: false, message: t("builder.custom.bad_length", { min, max }) };
  }
  return { ok: true, value: `${String(px)}px` };
}
