/**
 * The page builder's layout document (T-131b, D-247): a builder page's
 * sections, columns, boxes and widgets as checked data, with the style
 * values each may carry, and the tree operations the editor uses. Pure: the
 * pages document (site-pages.ts) holds a layout on a page, the service
 * drafts and publishes it with the rest of the design (D-149), and the
 * public host draws it (T-131d).
 *
 * Written fresh in TypeScript to D-247 (Blueprint's repository wasn't
 * attached to the run that wrote it; see D-247).
 *
 * The tree:
 * - a layout is `{ sections }`, at most `MAX_SECTIONS`;
 * - a `section` holds 1 to `MAX_COLUMNS` `column`s, whose desktop spans
 *   (twelfths) add up to 12;
 * - a `column` holds `box`es and `widget`s;
 * - a `box` holds boxes and widgets, laid out as a row, a column or a grid,
 *   nested at most `MAX_BOX_DEPTH` deep;
 * - a `widget` is one of `WIDGET_TYPES` with its settings: a block's
 *   settings are the block's own fields, checked by the simple editor's
 *   block check (passed in, so this module doesn't import site-pages.ts).
 *
 * Every node has an `id` (6 to 16 lower-case letters and digits, unique on
 * the page) and may have a `style` (`checkStyle`). Unknown keys, kinds,
 * widgets and style keys are refused; nothing here is ever markup.
 */
import { isPlainObject, issue, type Issue } from "./issues.js";

/** A problem found by a check, for callers in the browser (`@oculus/core/builder`). */
export type { Issue } from "./issues.js";
import { isRecordId } from "./record-id-pattern.js";
import type { PageBlock, SitePageBlock } from "./site-pages.js";
import { THEME_COLOR_ROLES, type ThemeColorRole } from "./theme-color-roles.js";

export const MAX_SECTIONS = 40;
export const MAX_COLUMNS = 4;
/** As many as a simple page's blocks (`MAX_PAGE_BLOCKS`), so any simple page converts. */
export const MAX_CHILDREN = 50;
export const MAX_BOX_DEPTH = 3;
export const MAX_LAYOUT_NODES = 300;
export const MAX_GRID_COLUMNS = 6;
export const SPAN_TOTAL = 12;

export const DEVICES = Object.freeze(["desktop", "tablet", "phone"] as const);
export type Device = (typeof DEVICES)[number];

/**
 * The widgets the builder knows. All but the last are the simple editor's
 * blocks (site-pages.ts `PAGE_BLOCK_TYPES`; a test keeps the two lists in
 * step); `global` places one of the site's global blocks.
 */
export const WIDGET_TYPES = Object.freeze([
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
  "decades",
  "filmstrip",
  "departures",
  "postcard",
  "map",
  "recordmap",
  "collections",
  "random",
  "richtext",
  "institution",
  "personnel",
  "recordfiles",
  // The builder's own widgets (T-131n, D-513): builder-blocks.ts.
  "button",
  "spacer",
  "divider",
  "gallery",
  "video",
  "accordion",
  "tabs",
  "icons",
  "hero",
  // A built header's or footer's own (T-131p, D-514): site-header-footer.ts.
  "logo",
  "menu",
  "sitesearch",
  "global",
] as const);
export type WidgetType = (typeof WIDGET_TYPES)[number];

// ---------------------------------------------------------------- style

export const SIZE_STEPS = Object.freeze(["xs", "sm", "md", "lg", "xl", "2xl", "3xl"] as const);
export type SizeStep = (typeof SIZE_STEPS)[number];
export const SPACE_STEPS = Object.freeze(["0", "1", "2", "3", "4", "5", "6", "7", "8"] as const);
export type SpaceStep = (typeof SPACE_STEPS)[number];
export const FONT_ROLES = Object.freeze(["heading", "body", "mono"] as const);
export const WEIGHTS = Object.freeze(["regular", "bold"] as const);
export const ALIGNS = Object.freeze(["start", "center", "end"] as const);
export const WIDTHS = Object.freeze(["narrow", "text", "wide", "full"] as const);
export const CORNERS = Object.freeze(["none", "theme", "round"] as const);
export const BORDERS = Object.freeze(["none", "theme"] as const);
export const MIN_HEIGHTS = Object.freeze(["none", "short", "medium", "tall"] as const);

/** What kind of value each style key takes. */
type StyleKind =
  | "color"
  | "font"
  | "size"
  | "weight"
  | "align"
  | "space"
  | "width"
  | "corner"
  | "border"
  | "minHeight";

export const STYLE_KEYS: Readonly<Record<string, StyleKind>> = Object.freeze({
  color: "color",
  background: "color",
  font: "font",
  size: "size",
  weight: "weight",
  align: "align",
  paddingTop: "space",
  paddingBottom: "space",
  paddingStart: "space",
  paddingEnd: "space",
  marginTop: "space",
  marginBottom: "space",
  width: "width",
  corner: "corner",
  border: "border",
  minHeight: "minHeight",
});
export type StyleKey =
  | "color"
  | "background"
  | "font"
  | "size"
  | "weight"
  | "align"
  | "paddingTop"
  | "paddingBottom"
  | "paddingStart"
  | "paddingEnd"
  | "marginTop"
  | "marginBottom"
  | "width"
  | "corner"
  | "border"
  | "minHeight";

/** One device's style values: tokens, or (Advanced design, D-247) checked custom values. */
export type StyleValues = Readonly<Partial<Record<StyleKey, string>>>;

export interface NodeStyle {
  readonly desktop?: StyleValues;
  readonly tablet?: StyleValues;
  readonly phone?: StyleValues;
  /** Devices the node is hidden on. */
  readonly hide?: readonly Device[];
}

/** Bounds of the custom values Advanced design allows, in CSS pixels (a rem is 16). */
export const CUSTOM_BOUNDS: Readonly<
  Record<"size" | "space" | "width", readonly [number, number]>
> = Object.freeze({
  size: [10, 120] as const,
  space: [0, 400] as const,
  width: [200, 2000] as const,
});

const HEX = /^#[0-9a-f]{6}$/;
const LENGTH = /^(\d{1,4}(?:\.\d{1,3})?)(px|rem)$/;

/** A custom length in CSS pixels (`24px`, `1.5rem`), or undefined when it isn't one. */
export function customLengthPx(value: string): number | undefined {
  const m = LENGTH.exec(value);
  if (m === null) return undefined;
  const n = Number(m[1]);
  return m[2] === "rem" ? n * 16 : n;
}

/** True for a custom colour (`#rrggbb`, lower case). */
export function isCustomColor(value: string): boolean {
  return HEX.test(value);
}

function tokensFor(kind: StyleKind): readonly string[] {
  switch (kind) {
    case "color":
      return THEME_COLOR_ROLES;
    case "font":
      return FONT_ROLES;
    case "size":
      return SIZE_STEPS;
    case "weight":
      return WEIGHTS;
    case "align":
      return ALIGNS;
    case "space":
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

/** Whether `value` is a custom (Advanced design) value a key of this kind may take. */
function isCustomFor(kind: StyleKind, value: string): boolean {
  if (kind === "color") return isCustomColor(value);
  if (kind === "size" || kind === "space" || kind === "width") {
    const px = customLengthPx(value);
    if (px === undefined) return false;
    const [min, max] = CUSTOM_BOUNDS[kind];
    return px >= min && px <= max;
  }
  return false;
}

/** True when `value` is one of the theme's tokens for `key` (not a custom value). */
export function isStyleToken(key: StyleKey, value: string): boolean {
  return tokensFor(STYLE_KEYS[key] ?? "align").includes(value);
}

function checkStyleValues(
  value: unknown,
  path: (string | number)[],
  issues: Issue[],
): StyleValues | undefined {
  if (!isPlainObject(value)) {
    issues.push(issue(path, "not_an_object", "A device's style is { key: value }."));
    return undefined;
  }
  const out: Partial<Record<StyleKey, string>> = {};
  let bad = false;
  for (const [key, v] of Object.entries(value)) {
    const kind = Object.hasOwn(STYLE_KEYS, key) ? STYLE_KEYS[key] : undefined;
    if (kind === undefined) {
      issues.push(issue([...path, key], "unknown_key", `"${key}" isn't a style the builder has.`));
      bad = true;
      continue;
    }
    if (typeof v !== "string" || (!tokensFor(kind).includes(v) && !isCustomFor(kind, v))) {
      issues.push(
        issue(
          [...path, key],
          "invalid_style",
          kind === "color"
            ? "A colour is one of the theme's colours, or (Advanced design) #rrggbb."
            : kind === "size" || kind === "space" || kind === "width"
              ? `A ${kind} is one of the theme's steps, or (Advanced design) a number of px or rem within ${String(CUSTOM_BOUNDS[kind][0])} to ${String(CUSTOM_BOUNDS[kind][1])} px.`
              : `"${key}" is one of: ${tokensFor(kind).join(", ")}.`,
        ),
      );
      bad = true;
      continue;
    }
    out[key as StyleKey] = v;
  }
  return bad ? undefined : Object.freeze(out);
}

/** A node's `style` `{ desktop?, tablet?, phone?, hide? }`, checked. */
export function checkStyle(
  value: unknown,
  path: (string | number)[],
  issues: Issue[],
): NodeStyle | undefined {
  if (!isPlainObject(value)) {
    issues.push(issue(path, "not_an_object", "A style is { desktop, tablet, phone, hide }."));
    return undefined;
  }
  const out: { -readonly [K in keyof NodeStyle]: NodeStyle[K] } = {};
  let bad = false;
  for (const key of Object.keys(value)) {
    if (key === "hide") continue;
    if (!(DEVICES as readonly string[]).includes(key)) {
      issues.push(issue([...path, key], "unknown_key", `"${key}" isn't part of a style.`));
      bad = true;
      continue;
    }
    const values = checkStyleValues(value[key], [...path, key], issues);
    if (values === undefined) bad = true;
    else out[key as Device] = values;
  }
  if (value.hide !== undefined) {
    const hide = value.hide;
    if (
      !Array.isArray(hide) ||
      hide.some((d) => !(DEVICES as readonly unknown[]).includes(d)) ||
      new Set(hide).size !== hide.length
    ) {
      issues.push(
        issue([...path, "hide"], "invalid_hide", "Hide lists devices: desktop, tablet, phone."),
      );
      bad = true;
    } else if (hide.length === DEVICES.length) {
      issues.push(
        issue(
          [...path, "hide"],
          "hidden_everywhere",
          "An element can't be hidden on every device.",
        ),
      );
      bad = true;
    } else if (hide.length > 0) {
      out.hide = Object.freeze([...(hide as Device[])]);
    }
  }
  return bad ? undefined : Object.freeze(out);
}

// ---------------------------------------------------------------- tree

export type Responsive<T> = Readonly<{ desktop: T; tablet?: T; phone?: T }>;

export interface WidgetNode {
  readonly id: string;
  readonly kind: "widget";
  readonly widget: WidgetType;
  /** The widget's own settings (for a block, the block's fields without `type`). */
  readonly settings: Readonly<Record<string, unknown>>;
  readonly style?: NodeStyle;
}

export const BOX_FLOWS = Object.freeze(["row", "column", "grid"] as const);
export type BoxFlow = (typeof BOX_FLOWS)[number];
export const BOX_ALIGNS = Object.freeze(["start", "center", "end", "stretch"] as const);
export const BOX_JUSTIFIES = Object.freeze(["start", "center", "end", "between"] as const);

export interface BoxNode {
  readonly id: string;
  readonly kind: "box";
  readonly flow: Responsive<BoxFlow>;
  /** Grid columns, 1 to 6, when a device's flow is `grid`. */
  readonly gridColumns?: Responsive<number>;
  readonly gap?: SpaceStep;
  readonly align?: (typeof BOX_ALIGNS)[number];
  readonly justify?: (typeof BOX_JUSTIFIES)[number];
  readonly wrap?: boolean;
  readonly children: readonly (BoxNode | WidgetNode)[];
  readonly style?: NodeStyle;
}

export interface ColumnNode {
  readonly id: string;
  readonly kind: "column";
  /** Width in twelfths per device; phone is 12 when left out. */
  readonly span: Responsive<number>;
  readonly children: readonly (BoxNode | WidgetNode)[];
  readonly style?: NodeStyle;
}

export interface SectionNode {
  readonly id: string;
  readonly kind: "section";
  readonly children: readonly ColumnNode[];
  readonly style?: NodeStyle;
}

export type LayoutNode = SectionNode | ColumnNode | BoxNode | WidgetNode;
/** A node that holds others. */
export type ContainerNode = SectionNode | ColumnNode | BoxNode;
export type NodeKind = LayoutNode["kind"];

export interface PageLayout {
  readonly sections: readonly SectionNode[];
}

export const EMPTY_LAYOUT: PageLayout = Object.freeze({ sections: Object.freeze([]) });

const NODE_ID = /^[a-z0-9]{6,16}$/;

/** True for a node ID: 6 to 16 lower-case letters and digits. */
export function isNodeId(value: unknown): value is string {
  return typeof value === "string" && NODE_ID.test(value);
}

/**
 * A new node ID of 10 characters, not among `taken`. `random` gives
 * numbers in [0, 1) (the admin passes one built on crypto.getRandomValues).
 */
export function newNodeId(random: () => number, taken: ReadonlySet<string> = new Set()): string {
  const letters = "abcdefghijklmnopqrstuvwxyz0123456789";
  for (;;) {
    let id = "";
    for (let i = 0; i < 10; i += 1) {
      id += letters.charAt(Math.floor(random() * letters.length) % letters.length);
    }
    if (!taken.has(id)) return id;
  }
}

/** The simple editor's block check, passed in by site-pages.ts. */
export type BlockCheck = (
  value: unknown,
  path: (string | number)[],
  issues: Issue[],
) => PageBlock | undefined;

interface Walk {
  readonly checkBlock: BlockCheck;
  /** Whether global widgets may be placed (a page's layout; not a header's or footer's). */
  readonly globals: boolean;
  readonly ids: Set<string>;
  nodes: number;
  overflow: boolean;
}

function checkId(
  value: Record<string, unknown>,
  path: (string | number)[],
  walk: Walk,
  issues: Issue[],
): string | undefined {
  const id = value.id;
  if (!isNodeId(id)) {
    issues.push(
      issue(
        [...path, "id"],
        "invalid_id",
        "An element's ID is 6 to 16 lower-case letters and digits.",
      ),
    );
    return undefined;
  }
  if (walk.ids.has(id)) {
    issues.push(
      issue([...path, "id"], "duplicate_id", "Two elements on a page can't share an ID."),
    );
    return undefined;
  }
  walk.ids.add(id);
  return id;
}

function countNode(path: (string | number)[], walk: Walk, issues: Issue[]): boolean {
  walk.nodes += 1;
  if (walk.nodes > MAX_LAYOUT_NODES) {
    if (!walk.overflow) {
      issues.push(
        issue(
          path,
          "too_many_elements",
          `A page holds at most ${String(MAX_LAYOUT_NODES)} sections, columns, boxes and widgets.`,
        ),
      );
    }
    walk.overflow = true;
    return false;
  }
  return true;
}

function only(
  value: Record<string, unknown>,
  allowed: readonly string[],
  path: (string | number)[],
  issues: Issue[],
  what: string,
): void {
  for (const key of Object.keys(value)) {
    if (!allowed.includes(key)) {
      issues.push(issue([...path, key], "unknown_key", `"${key}" isn't part of a ${what}.`));
    }
  }
}

function checkResponsive<T>(
  value: unknown,
  path: (string | number)[],
  issues: Issue[],
  ok: (v: unknown) => v is T,
  what: string,
): Responsive<T> | undefined {
  if (!isPlainObject(value)) {
    issues.push(issue(path, "not_an_object", `${what} is { desktop, tablet?, phone? }.`));
    return undefined;
  }
  let bad = false;
  for (const key of Object.keys(value)) {
    if (!(DEVICES as readonly string[]).includes(key)) {
      issues.push(issue([...path, key], "unknown_key", `"${key}" isn't a device.`));
      bad = true;
    } else if (!ok(value[key])) {
      issues.push(issue([...path, key], "invalid_value", `${what} on ${key} isn't allowed.`));
      bad = true;
    }
  }
  if (value.desktop === undefined) {
    issues.push(issue([...path, "desktop"], "required", `${what} needs a desktop value.`));
    bad = true;
  }
  if (bad) return undefined;
  return Object.freeze({ ...(value as { desktop: T; tablet?: T; phone?: T }) });
}

const isSpan = (v: unknown): v is number =>
  typeof v === "number" && Number.isInteger(v) && v >= 1 && v <= SPAN_TOTAL;
const isGridColumns = (v: unknown): v is number =>
  typeof v === "number" && Number.isInteger(v) && v >= 1 && v <= MAX_GRID_COLUMNS;
const isFlow = (v: unknown): v is BoxFlow => (BOX_FLOWS as readonly unknown[]).includes(v);

function checkStyleOf(
  value: Record<string, unknown>,
  path: (string | number)[],
  issues: Issue[],
): { ok: boolean; style?: NodeStyle } {
  if (value.style === undefined) return { ok: true };
  const style = checkStyle(value.style, [...path, "style"], issues);
  return style === undefined ? { ok: false } : { ok: true, style };
}

function checkWidget(
  value: Record<string, unknown>,
  path: (string | number)[],
  walk: Walk,
  issues: Issue[],
): WidgetNode | undefined {
  only(value, ["id", "kind", "widget", "settings", "style"], path, issues, "widget");
  const id = checkId(value, path, walk, issues);
  const style = checkStyleOf(value, path, issues);
  const widget = value.widget;
  if (typeof widget !== "string" || !(WIDGET_TYPES as readonly string[]).includes(widget)) {
    issues.push(issue([...path, "widget"], "unknown_widget", "The builder has no such widget."));
    return undefined;
  }
  const settings = value.settings;
  if (!isPlainObject(settings)) {
    issues.push(issue([...path, "settings"], "not_an_object", "A widget's settings are { … }."));
    return undefined;
  }
  let checked: Readonly<Record<string, unknown>> | undefined;
  if (widget === "global" && !walk.globals) {
    issues.push(issue([...path, "widget"], "not_here", "A global block can't be placed here."));
    return undefined;
  }
  if (widget === "global") {
    only(settings, ["globalId"], [...path, "settings"], issues, "global widget");
    if (!isRecordId(settings.globalId)) {
      issues.push(
        issue(
          [...path, "settings", "globalId"],
          "invalid_global",
          "A global widget places one of the site's global blocks, by its ID.",
        ),
      );
    } else if (Object.keys(settings).length === 1) {
      checked = Object.freeze({ globalId: settings.globalId });
    }
  } else {
    if (Object.hasOwn(settings, "type")) {
      issues.push(
        issue([...path, "settings", "type"], "unknown_key", "A widget's kind is its `widget`."),
      );
      return undefined;
    }
    const block = walk.checkBlock({ ...settings, type: widget }, [...path, "settings"], issues);
    if (block !== undefined) {
      const rest: Record<string, unknown> = { ...block };
      delete rest.type;
      checked = Object.freeze(rest);
    }
  }
  if (id === undefined || !style.ok || checked === undefined) return undefined;
  return Object.freeze({
    id,
    kind: "widget",
    widget: widget as WidgetType,
    settings: checked,
    ...(style.style === undefined ? {} : { style: style.style }),
  });
}

function checkChildren(
  value: unknown,
  path: (string | number)[],
  walk: Walk,
  issues: Issue[],
  boxDepth: number,
): (BoxNode | WidgetNode)[] | undefined {
  if (!Array.isArray(value) || value.length > MAX_CHILDREN) {
    issues.push(
      issue(
        path,
        "invalid_children",
        `A column or box holds a list of at most ${String(MAX_CHILDREN)} elements.`,
      ),
    );
    return undefined;
  }
  const out: (BoxNode | WidgetNode)[] = [];
  value.forEach((child: unknown, i) => {
    const at = [...path, i];
    if (!isPlainObject(child)) {
      issues.push(issue(at, "not_an_object", "An element is { id, kind, … }."));
      return;
    }
    if (!countNode(at, walk, issues)) return;
    if (child.kind === "widget") {
      const w = checkWidget(child, at, walk, issues);
      if (w !== undefined) out.push(w);
    } else if (child.kind === "box") {
      if (boxDepth >= MAX_BOX_DEPTH) {
        issues.push(
          issue([...at, "kind"], "too_deep", `Boxes nest at most ${String(MAX_BOX_DEPTH)} deep.`),
        );
        return;
      }
      const b = checkBox(child, at, walk, issues, boxDepth + 1);
      if (b !== undefined) out.push(b);
    } else {
      issues.push(
        issue([...at, "kind"], "misplaced", "A column or box holds only boxes and widgets."),
      );
    }
  });
  return out.length === value.length ? out : undefined;
}

function checkBox(
  value: Record<string, unknown>,
  path: (string | number)[],
  walk: Walk,
  issues: Issue[],
  depth: number,
): BoxNode | undefined {
  only(
    value,
    ["id", "kind", "flow", "gridColumns", "gap", "align", "justify", "wrap", "children", "style"],
    path,
    issues,
    "box",
  );
  const id = checkId(value, path, walk, issues);
  const style = checkStyleOf(value, path, issues);
  const flow = checkResponsive(value.flow, [...path, "flow"], issues, isFlow, "A box's flow");
  const gridColumns =
    value.gridColumns === undefined
      ? undefined
      : checkResponsive(
          value.gridColumns,
          [...path, "gridColumns"],
          issues,
          isGridColumns,
          "Grid columns",
        );
  let bad = value.gridColumns !== undefined && gridColumns === undefined;
  const pick = <T extends string>(key: string, list: readonly T[]): T | undefined => {
    const v = value[key];
    if (v === undefined) return undefined;
    if (typeof v !== "string" || !(list as readonly string[]).includes(v)) {
      issues.push(
        issue([...path, key], "invalid_value", `"${key}" is one of: ${list.join(", ")}.`),
      );
      bad = true;
      return undefined;
    }
    return v as T;
  };
  const gap = pick("gap", SPACE_STEPS);
  const align = pick("align", BOX_ALIGNS);
  const justify = pick("justify", BOX_JUSTIFIES);
  if (value.wrap !== undefined && typeof value.wrap !== "boolean") {
    issues.push(issue([...path, "wrap"], "invalid_value", "Wrap is true or false."));
    bad = true;
  }
  const children = checkChildren(value.children, [...path, "children"], walk, issues, depth);
  if (id === undefined || !style.ok || flow === undefined || children === undefined || bad) {
    return undefined;
  }
  return Object.freeze({
    id,
    kind: "box",
    flow,
    ...(gridColumns === undefined ? {} : { gridColumns }),
    ...(gap === undefined ? {} : { gap }),
    ...(align === undefined ? {} : { align }),
    ...(justify === undefined ? {} : { justify }),
    ...(value.wrap === undefined ? {} : { wrap: value.wrap as boolean }),
    children: Object.freeze(children),
    ...(style.style === undefined ? {} : { style: style.style }),
  });
}

function checkColumn(
  value: unknown,
  path: (string | number)[],
  walk: Walk,
  issues: Issue[],
): ColumnNode | undefined {
  if (!isPlainObject(value)) {
    issues.push(issue(path, "not_an_object", "A column is { id, kind, span, children }."));
    return undefined;
  }
  if (value.kind !== "column") {
    issues.push(issue([...path, "kind"], "misplaced", "A section holds only columns."));
    return undefined;
  }
  only(value, ["id", "kind", "span", "children", "style"], path, issues, "column");
  const id = checkId(value, path, walk, issues);
  const style = checkStyleOf(value, path, issues);
  const span = checkResponsive(value.span, [...path, "span"], issues, isSpan, "A column's span");
  const children = checkChildren(value.children, [...path, "children"], walk, issues, 0);
  if (id === undefined || !style.ok || span === undefined || children === undefined) {
    return undefined;
  }
  return Object.freeze({
    id,
    kind: "column",
    span,
    children: Object.freeze(children),
    ...(style.style === undefined ? {} : { style: style.style }),
  });
}

function checkSection(
  value: unknown,
  path: (string | number)[],
  walk: Walk,
  issues: Issue[],
): SectionNode | undefined {
  if (!isPlainObject(value)) {
    issues.push(issue(path, "not_an_object", "A section is { id, kind, children }."));
    return undefined;
  }
  if (value.kind !== "section") {
    issues.push(issue([...path, "kind"], "misplaced", "A page holds only sections at its top."));
    return undefined;
  }
  only(value, ["id", "kind", "children", "style"], path, issues, "section");
  const id = checkId(value, path, walk, issues);
  const style = checkStyleOf(value, path, issues);
  const list = value.children;
  if (!Array.isArray(list) || list.length === 0 || list.length > MAX_COLUMNS) {
    issues.push(
      issue(
        [...path, "children"],
        "invalid_columns",
        `A section holds 1 to ${String(MAX_COLUMNS)} columns.`,
      ),
    );
    return undefined;
  }
  const columns: ColumnNode[] = [];
  list.forEach((c: unknown, i) => {
    const at = [...path, "children", i];
    if (!countNode(at, walk, issues)) return;
    const column = checkColumn(c, at, walk, issues);
    if (column !== undefined) columns.push(column);
  });
  if (columns.length !== list.length || id === undefined || !style.ok) return undefined;
  const total = columns.reduce((sum, c) => sum + c.span.desktop, 0);
  if (total !== SPAN_TOTAL) {
    issues.push(
      issue(
        [...path, "children"],
        "spans_not_twelve",
        `A section's columns are ${String(SPAN_TOTAL)} twelfths wide on a desktop together (these are ${String(total)}).`,
      ),
    );
    return undefined;
  }
  return Object.freeze({
    id,
    kind: "section",
    children: Object.freeze(columns),
    ...(style.style === undefined ? {} : { style: style.style }),
  });
}

/**
 * Checks a layout (already read as plain data) and returns a frozen copy,
 * adding every problem to `issues`. site-pages.ts calls it for a page's
 * `layout` with its own block check.
 */
export function checkLayout(
  value: unknown,
  path: (string | number)[],
  issues: Issue[],
  checkBlock: BlockCheck,
  options: { readonly globals?: boolean } = {},
): PageLayout | undefined {
  if (!isPlainObject(value)) {
    issues.push(issue(path, "not_an_object", "A layout is { sections }."));
    return undefined;
  }
  only(value, ["sections"], path, issues, "layout");
  const list = value.sections;
  if (!Array.isArray(list) || list.length > MAX_SECTIONS) {
    issues.push(
      issue(
        [...path, "sections"],
        "invalid_sections",
        `A page holds a list of at most ${String(MAX_SECTIONS)} sections.`,
      ),
    );
    return undefined;
  }
  const walk: Walk = {
    checkBlock,
    globals: options.globals ?? true,
    ids: new Set(),
    nodes: 0,
    overflow: false,
  };
  const before = issues.length;
  const sections: SectionNode[] = [];
  list.forEach((s: unknown, i) => {
    const at = [...path, "sections", i];
    if (!countNode(at, walk, issues)) return;
    const section = checkSection(s, at, walk, issues);
    if (section !== undefined) sections.push(section);
  });
  if (issues.length > before || sections.length !== list.length) return undefined;
  return Object.freeze({ sections: Object.freeze(sections) });
}

// ---------------------------------------------------------------- reading the tree

/** Every node in reading order (depth first), with its path of IDs from the top. */
export function walkLayout(
  layout: PageLayout,
  visit: (node: LayoutNode, parent: ContainerNode | undefined, depth: number) => void,
): void {
  const go = (node: LayoutNode, parent: ContainerNode | undefined, depth: number): void => {
    visit(node, parent, depth);
    if (node.kind !== "widget") for (const child of node.children) go(child, node, depth + 1);
  };
  for (const section of layout.sections) go(section, undefined, 0);
}

/** Each widget's path in the layout (as `checkLayout` reports it), in reading order. */
export function widgetPaths(layout: PageLayout): readonly (readonly (string | number)[])[] {
  const out: (string | number)[][] = [];
  const visit = (node: LayoutNode, path: (string | number)[]): void => {
    if (node.kind === "widget") out.push(path);
    else
      node.children.forEach((c, i) => {
        visit(c, [...path, "children", i]);
      });
  };
  layout.sections.forEach((s, i) => {
    visit(s, ["sections", i]);
  });
  return out;
}

/** The widgets in reading order. */
export function layoutWidgets(layout: PageLayout): readonly WidgetNode[] {
  const out: WidgetNode[] = [];
  walkLayout(layout, (node) => {
    if (node.kind === "widget") out.push(node);
  });
  return out;
}

/**
 * The layout's widgets as the simple editor's blocks, in reading order: what
 * the pages' cross-checks (records, media, page links, global blocks, the one
 * form) look at, so a builder page is held to the same rules as a simple one.
 */
export function layoutBlocks(layout: PageLayout): readonly SitePageBlock[] {
  return layoutWidgets(layout).map(
    (w) => ({ ...w.settings, type: w.widget }) as unknown as SitePageBlock,
  );
}

/** The node with this ID, its parent (undefined for a section) and its index there. */
export function findNode(
  layout: PageLayout,
  id: string,
): { node: LayoutNode; parent: ContainerNode | undefined; index: number } | undefined {
  let found: { node: LayoutNode; parent: ContainerNode | undefined; index: number } | undefined;
  walkLayout(layout, (node, parent) => {
    if (found !== undefined || node.id !== id) return;
    const siblings: readonly LayoutNode[] =
      parent === undefined ? layout.sections : parent.children;
    found = { node, parent, index: siblings.indexOf(node) };
  });
  return found;
}

/** Every node ID on the page. */
export function layoutIds(layout: PageLayout): ReadonlySet<string> {
  const ids = new Set<string>();
  walkLayout(layout, (node) => ids.add(node.id));
  return ids;
}

/** The paths (as `checkLayout` reports them) of every custom (Advanced design) style value. */
export function customValuePaths(layout: PageLayout): readonly (readonly (string | number)[])[] {
  const out: (string | number)[][] = [];
  const visit = (node: LayoutNode, path: (string | number)[]): void => {
    if (node.style !== undefined) {
      for (const device of DEVICES) {
        const values = node.style[device];
        if (values === undefined) continue;
        for (const [key, value] of Object.entries(values)) {
          if (!isStyleToken(key as StyleKey, value)) out.push([...path, "style", device, key]);
        }
      }
    }
    if (node.kind !== "widget") {
      node.children.forEach((child, i) => {
        visit(child, [...path, "children", i]);
      });
    }
  };
  layout.sections.forEach((s, i) => {
    visit(s, ["sections", i]);
  });
  return out;
}

// ---------------------------------------------------------------- devices

/** A node's style values on `device`: the desktop's, then the tablet's, then the phone's over them. */
export function resolvedStyle(style: NodeStyle | undefined, device: Device): StyleValues {
  if (style === undefined) return {};
  const order = DEVICES.slice(0, DEVICES.indexOf(device) + 1);
  return Object.freeze(Object.assign({}, ...order.map((d) => style[d] ?? {})) as StyleValues);
}

/** The keys whose value on `device` differs from the next wider device's. */
export function deviceOverrides(style: NodeStyle | undefined, device: Device): readonly StyleKey[] {
  if (style === undefined || device === "desktop") return [];
  const wider: Device = device === "phone" ? "tablet" : "desktop";
  const here = resolvedStyle(style, device);
  const there = resolvedStyle(style, wider);
  return (Object.keys(here) as StyleKey[]).filter((k) => here[k] !== there[k]);
}

/**
 * `style` with `key` set to `value` on `device` (or taken off when
 * `value` is undefined); empty devices and an empty style are left out.
 */
export function withStyleValue(
  style: NodeStyle | undefined,
  device: Device,
  key: StyleKey,
  value: string | undefined,
): NodeStyle | undefined {
  const values = Object.fromEntries(
    Object.entries(style?.[device] ?? {}).filter(([k]) => k !== key),
  ) as Partial<Record<StyleKey, string>>;
  if (value !== undefined) values[key] = value;
  const out = Object.fromEntries(Object.entries(style ?? {}).filter(([d]) => d !== device)) as {
    -readonly [K in keyof NodeStyle]: NodeStyle[K];
  };
  if (Object.keys(values).length > 0) out[device] = Object.freeze(values);
  return Object.keys(out).length === 0 ? undefined : Object.freeze(out);
}

/** A responsive value on `device`: the device's own, else the next wider one's. */
export function onDevice<T>(value: Responsive<T>, device: Device): T {
  if (device === "phone") return value.phone ?? value.tablet ?? value.desktop;
  if (device === "tablet") return value.tablet ?? value.desktop;
  return value.desktop;
}

/** A column's span on `device`: its own, the tablet's on a phone only when given; phone defaults to 12. */
export function columnSpan(column: ColumnNode, device: Device): number {
  if (device === "phone") return column.span.phone ?? SPAN_TOTAL;
  if (device === "tablet") return column.span.tablet ?? column.span.desktop;
  return column.span.desktop;
}

// ---------------------------------------------------------------- units

/** Size steps as multiples of the theme's base text size. */
export const SIZE_SCALE: Readonly<Record<SizeStep, number>> = Object.freeze({
  xs: 0.75,
  sm: 0.875,
  md: 1,
  lg: 1.25,
  xl: 1.5,
  "2xl": 2,
  "3xl": 2.5,
});

/** Spacing steps in rem before the theme's spacing (compact, regular, roomy) scales them. */
export const SPACE_SCALE: Readonly<Record<SpaceStep, number>> = Object.freeze({
  "0": 0,
  "1": 0.25,
  "2": 0.5,
  "3": 0.75,
  "4": 1,
  "5": 1.5,
  "6": 2,
  "7": 3,
  "8": 4,
});

/** A size step in CSS pixels for a theme whose base text size is `baseSize`. */
export function sizeStepPx(step: SizeStep, baseSize: number): number {
  return Math.round(SIZE_SCALE[step] * baseSize * 100) / 100;
}

/** The text size a `size` value gives, in CSS pixels (a custom value, or a step). */
export function sizePx(value: string, baseSize: number): number | undefined {
  if ((SIZE_STEPS as readonly string[]).includes(value)) {
    return sizeStepPx(value as SizeStep, baseSize);
  }
  return customLengthPx(value);
}

/** The nearest theme size step to a custom size (for "replace with a theme value"). */
export function nearestSizeStep(px: number, baseSize: number): SizeStep {
  let best: SizeStep = "md";
  for (const step of SIZE_STEPS) {
    if (Math.abs(sizeStepPx(step, baseSize) - px) < Math.abs(sizeStepPx(best, baseSize) - px)) {
      best = step;
    }
  }
  return best;
}

/** The nearest spacing step to a custom space in pixels (at a 16-pixel rem). */
export function nearestSpaceStep(px: number): SpaceStep {
  let best: SpaceStep = "0";
  for (const step of SPACE_STEPS) {
    if (Math.abs(SPACE_SCALE[step] * 16 - px) < Math.abs(SPACE_SCALE[best] * 16 - px)) best = step;
  }
  return best;
}

/** A colour role, for callers that hold a string. */
export function isColorRole(value: string): value is ThemeColorRole {
  return (THEME_COLOR_ROLES as readonly string[]).includes(value);
}

// ---------------------------------------------------------------- moves

/** What each kind may hold. */
export function canContain(parent: NodeKind | "page", child: NodeKind): boolean {
  switch (parent) {
    case "page":
      return child === "section";
    case "section":
      return child === "column";
    case "column":
    case "box":
      return child === "box" || child === "widget";
    case "widget":
      return false;
  }
}

export type TreeEdit =
  | { readonly ok: true; readonly layout: PageLayout }
  | { readonly ok: false; readonly code: string; readonly message: string };

function refuse(code: string, message: string): TreeEdit {
  return { ok: false, code, message };
}

function replaceChildren(
  layout: PageLayout,
  parentId: string | null,
  change: (children: readonly LayoutNode[]) => readonly LayoutNode[],
): PageLayout {
  if (parentId === null) {
    return Object.freeze({
      sections: Object.freeze(change(layout.sections) as SectionNode[]),
    });
  }
  const rebuild = (node: LayoutNode): LayoutNode => {
    if (node.kind === "widget") return node;
    const children =
      node.id === parentId ? change(node.children) : node.children.map((c) => rebuild(c));
    return Object.freeze({ ...node, children: Object.freeze(children) }) as LayoutNode;
  };
  return Object.freeze({
    sections: Object.freeze(layout.sections.map((s) => rebuild(s) as SectionNode)),
  });
}

function boxDepthOf(layout: PageLayout, id: string): number {
  // How many boxes enclose (or are) the node with this ID.
  let depth = -1;
  const go = (node: LayoutNode, boxes: number): void => {
    const here = node.kind === "box" ? boxes + 1 : boxes;
    if (node.id === id) depth = here;
    if (node.kind !== "widget") for (const c of node.children) go(c, here);
  };
  for (const s of layout.sections) go(s, 0);
  return depth;
}

function subtreeBoxHeight(node: LayoutNode): number {
  if (node.kind === "widget") return 0;
  const below = Math.max(0, ...node.children.map((c) => subtreeBoxHeight(c)));
  return node.kind === "box" ? below + 1 : below;
}

function countNodes(node: LayoutNode): number {
  return node.kind === "widget" ? 1 : 1 + node.children.reduce((sum, c) => sum + countNodes(c), 0);
}

function containsId(node: LayoutNode, id: string): boolean {
  if (node.id === id) return true;
  return node.kind !== "widget" && node.children.some((c) => containsId(c, id));
}

/** Checks the kind, room and depth rules for putting `node` under `parentId` (null: the page). */
function placementProblem(
  layout: PageLayout,
  parentId: string | null,
  node: LayoutNode,
  extraNodes: number,
): TreeEdit | undefined {
  const parent = parentId === null ? undefined : findNode(layout, parentId)?.node;
  if (parentId !== null && parent === undefined) {
    return refuse("unknown_parent", "There is no such element on the page.");
  }
  const parentKind: NodeKind | "page" = parent === undefined ? "page" : parent.kind;
  if (!canContain(parentKind, node.kind)) {
    return refuse("misplaced", `A ${node.kind} can't go in a ${parentKind}.`);
  }
  const siblings =
    parent === undefined ? layout.sections.length : (parent as SectionNode).children.length;
  const room =
    parentKind === "page" ? MAX_SECTIONS : parentKind === "section" ? MAX_COLUMNS : MAX_CHILDREN;
  if (siblings >= room) return refuse("full", "There is no room for another element there.");
  const total = layoutIds(layout).size + extraNodes;
  if (total > MAX_LAYOUT_NODES) {
    return refuse(
      "too_many_elements",
      `A page holds at most ${String(MAX_LAYOUT_NODES)} elements.`,
    );
  }
  if (parent !== undefined && (parent.kind === "box" || parent.kind === "column")) {
    const above = boxDepthOf(layout, parent.id);
    if (above + subtreeBoxHeight(node) > MAX_BOX_DEPTH) {
      return refuse("too_deep", `Boxes nest at most ${String(MAX_BOX_DEPTH)} deep.`);
    }
  }
  return undefined;
}

/**
 * Puts `node` (already checked, with IDs not on the page) under `parentId`
 * (null for a section at the page's top) at `index` (clamped). Column spans
 * are the caller's to keep at twelve (`evenSpans`).
 */
export function insertNode(
  layout: PageLayout,
  parentId: string | null,
  index: number,
  node: LayoutNode,
): TreeEdit {
  if (containsAny(node, layoutIds(layout))) {
    return refuse("duplicate_id", "Two elements on a page can't share an ID.");
  }
  const problem = placementProblem(layout, parentId, node, countNodes(node));
  if (problem !== undefined) return problem;
  return {
    ok: true,
    layout: replaceChildren(layout, parentId, (children) => {
      const at = Math.max(0, Math.min(index, children.length));
      return [...children.slice(0, at), node, ...children.slice(at)];
    }),
  };
}

function containsAny(node: LayoutNode, ids: ReadonlySet<string>): boolean {
  if (ids.has(node.id)) return true;
  return node.kind !== "widget" && node.children.some((c) => containsAny(c, ids));
}

/** Takes the node with this ID (and everything in it) off the page. */
export function removeNode(layout: PageLayout, id: string): TreeEdit {
  const found = findNode(layout, id);
  if (found === undefined) return refuse("unknown_node", "There is no such element on the page.");
  if (
    found.node.kind === "column" &&
    found.parent?.kind === "section" &&
    found.parent.children.length === 1
  ) {
    return refuse(
      "last_column",
      "A section keeps at least one column: remove the section instead.",
    );
  }
  return {
    ok: true,
    layout: replaceChildren(layout, found.parent?.id ?? null, (children) =>
      children.filter((c) => c.id !== id),
    ),
  };
}

/**
 * Moves the node with this ID under `parentId` (null: the page's top) at
 * `index`, counted in the new parent's children before the move takes the
 * node out (so dropping "after item 3" is index 4 wherever it came from).
 */
export function moveNode(
  layout: PageLayout,
  id: string,
  parentId: string | null,
  index: number,
): TreeEdit {
  const found = findNode(layout, id);
  if (found === undefined) return refuse("unknown_node", "There is no such element on the page.");
  if (parentId !== null && containsId(found.node, parentId)) {
    return refuse("into_itself", "An element can't go inside itself.");
  }
  const fromParent = found.parent?.id ?? null;
  let at = index;
  if (fromParent === parentId && found.index < index) at -= 1;
  if (fromParent === parentId && found.index === at) return { ok: true, layout };
  const removed = removeNode(layout, id);
  if (!removed.ok) return removed;
  const placed = insertNode(removed.layout, parentId, at, found.node);
  return placed;
}

/** Moves a node one place up (-1) or down (+1) among its siblings: the keyboard's Move up and Move down. */
export function moveBy(layout: PageLayout, id: string, by: -1 | 1): TreeEdit {
  const found = findNode(layout, id);
  if (found === undefined) return refuse("unknown_node", "There is no such element on the page.");
  const siblings = found.parent === undefined ? layout.sections : found.parent.children;
  const to = found.index + by;
  if (to < 0 || to >= siblings.length) return refuse("at_end", "It is already at the end.");
  return moveNode(layout, id, found.parent?.id ?? null, by === 1 ? to + 1 : to);
}

/** Spans in twelfths that share a row evenly among `count` columns (`[4, 4, 4]`, `[3, 3, 3, 3]`, `[6, 6]`). */
export function evenSpans(count: number): readonly number[] {
  const n = Math.max(1, Math.min(MAX_COLUMNS, Math.floor(count)));
  const base = Math.floor(SPAN_TOTAL / n);
  return Array.from({ length: n }, (_, i) => base + (i < SPAN_TOTAL - base * n ? 1 : 0));
}

/** Replaces the node with this ID by `change(node)` (its ID and kind must stay the same). */
export function updateNode(
  layout: PageLayout,
  id: string,
  change: (node: LayoutNode) => LayoutNode,
): TreeEdit {
  const found = findNode(layout, id);
  if (found === undefined) return refuse("unknown_node", "There is no such element on the page.");
  const next = change(found.node);
  if (next.id !== id || next.kind !== found.node.kind) {
    return refuse("invalid_change", "A change keeps the element's ID and kind.");
  }
  return {
    ok: true,
    layout: replaceChildren(layout, found.parent?.id ?? null, (children) =>
      children.map((c) => (c.id === id ? next : c)),
    ),
  };
}

// ---------------------------------------------------------------- switching

/**
 * A simple-editor page's blocks as a layout that draws the same: one section
 * of one full-width column, one widget per block (D-247). `makeId` gives
 * fresh node IDs.
 */
export function layoutFromBlocks(
  blocks: readonly SitePageBlock[],
  makeId: (taken: ReadonlySet<string>) => string,
): PageLayout {
  const taken = new Set<string>();
  const next = (): string => {
    const id = makeId(taken);
    taken.add(id);
    return id;
  };
  if (blocks.length === 0) return EMPTY_LAYOUT;
  const sectionId = next();
  const columnId = next();
  const widgets: WidgetNode[] = blocks.map((block) => {
    const { type, ...settings } = block as SitePageBlock & Record<string, unknown>;
    return Object.freeze({
      id: next(),
      kind: "widget",
      widget: type,
      settings: Object.freeze(settings),
    });
  });
  return Object.freeze({
    sections: Object.freeze([
      Object.freeze({
        id: sectionId,
        kind: "section",
        children: Object.freeze([
          Object.freeze({
            id: columnId,
            kind: "column",
            span: Object.freeze({ desktop: SPAN_TOTAL }),
            children: Object.freeze(widgets),
          }),
        ]),
      }),
    ]),
  });
}

/**
 * The layout as simple-editor blocks, when it is still that shape (one
 * full-width column per section, no boxes, no styles, only widgets that are
 * blocks or global placements); otherwise why not.
 */
export function blocksFromLayout(
  layout: PageLayout,
):
  | { readonly ok: true; readonly blocks: readonly SitePageBlock[] }
  | { readonly ok: false; readonly code: string; readonly message: string } {
  const blocks: SitePageBlock[] = [];
  for (const section of layout.sections) {
    if (section.style !== undefined) {
      return { ok: false, code: "styled", message: "A section has its own style." };
    }
    if (section.children.length !== 1) {
      return { ok: false, code: "columns", message: "A section has more than one column." };
    }
    const [column] = section.children;
    if (column === undefined) continue;
    if (column.style !== undefined) {
      return { ok: false, code: "styled", message: "A column has its own style." };
    }
    for (const child of column.children) {
      if (child.kind === "box") {
        return { ok: false, code: "boxes", message: "The page uses boxes." };
      }
      if (child.style !== undefined) {
        return { ok: false, code: "styled", message: "A widget has its own style." };
      }
      blocks.push({ ...child.settings, type: child.widget } as unknown as SitePageBlock);
    }
  }
  return { ok: true, blocks };
}
