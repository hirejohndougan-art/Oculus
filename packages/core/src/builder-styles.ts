/**
 * A builder page's stylesheet (T-131d, D-247): the CSS the public host
 * serves from 'self' for one page's layout, written from checked data only.
 * Every node is drawn with the class `bl-<id>` (an ID is lower-case letters
 * and digits), and every value written comes from a closed list, a theme
 * value the caller passes in (checked again here), or an Advanced design
 * custom value core has already checked (`#rrggbb`, a bounded number of px
 * or rem). Nothing a person typed reaches the CSS as text.
 *
 * Desktop first: the desktop's values are the plain rules; the tablet's are
 * inside `@media (max-width:63.99rem)` and the phone's inside
 * `@media (max-width:47.99rem)` (the public pages' own phone width).
 */
import {
  DEVICES,
  SIZE_SCALE,
  SPACE_SCALE,
  SPAN_TOTAL,
  customLengthPx,
  isColorRole,
  isNodeId,
  onDevice,
  walkLayout,
  type BoxNode,
  type Device,
  type LayoutNode,
  type PageLayout,
  type SizeStep,
  type SpaceStep,
  type StyleKey,
  type StyleValues,
} from "./builder-layout.js";
import type { ThemeColorRole } from "./themes.js";

/** Where each device's rules start to apply (the widest first). */
export const DEVICE_MEDIA: Readonly<Record<Device, string | undefined>> = Object.freeze({
  desktop: undefined,
  tablet: "(max-width:63.99rem)",
  phone: "(max-width:47.99rem)",
});

/** Hiding on a device needs the device's whole range, not "this width and below". */
const DEVICE_ONLY: Readonly<Record<Device, string>> = Object.freeze({
  desktop: "(min-width:64rem)",
  tablet: "(min-width:48rem) and (max-width:63.99rem)",
  phone: "(max-width:47.99rem)",
});

/** The theme values a stylesheet is written with (from the site's effective theme). */
export interface StyleTheme {
  readonly colors: Readonly<Record<ThemeColorRole, string>>;
  /** A font role's CSS font stack (the public host's own, from its closed list). */
  readonly fontStack: (role: "heading" | "body" | "mono") => string;
  /** The theme's spacing as a factor (compact, regular, roomy). */
  readonly spacing: number;
  /** Corner radius and border width in CSS pixels. */
  readonly corner: number;
  readonly borderWidth: number;
}

const HEX = /^#[0-9a-f]{6}$/i;
const FONT_STACK = /^[A-Za-z0-9 ,"'-]+$/;

function hex(value: string): string {
  if (!HEX.test(value)) throw new Error("not a colour");
  return value.toLowerCase();
}

function rem(n: number): string {
  return `${String(Math.round(n * 1000) / 1000)}rem`;
}

function lengthOf(value: string, scale: (step: string) => number | undefined): string | undefined {
  const step = scale(value);
  if (step !== undefined) return rem(step);
  const px = customLengthPx(value);
  return px === undefined ? undefined : `${String(px)}px`;
}

const WIDTH_REM: Readonly<Record<string, number | undefined>> = Object.freeze({
  narrow: 36,
  text: 44,
  wide: 62,
});
const MIN_HEIGHT_REM: Readonly<Record<string, number | undefined>> = Object.freeze({
  none: 0,
  short: 12,
  medium: 24,
  tall: 36,
});

/** One device's style values as CSS declarations, in a fixed order. */
export function styleDeclarations(values: StyleValues, theme: StyleTheme): readonly string[] {
  const out: string[] = [];
  const colorOf = (v: string): string | undefined =>
    isColorRole(v) ? hex(theme.colors[v]) : HEX.test(v) ? hex(v) : undefined;
  const space = (v: string) =>
    lengthOf(v, (s) =>
      Object.hasOwn(SPACE_SCALE, s) ? SPACE_SCALE[s as SpaceStep] * theme.spacing : undefined,
    );
  const each: readonly [StyleKey, (v: string) => string | undefined][] = [
    ["color", (v) => colorOf(v) && `color:${colorOf(v) ?? ""}`],
    ["background", (v) => colorOf(v) && `background-color:${colorOf(v) ?? ""}`],
    [
      "font",
      (v) => {
        if (v !== "heading" && v !== "body" && v !== "mono") return undefined;
        const stack = theme.fontStack(v);
        if (!FONT_STACK.test(stack)) throw new Error("not a font stack");
        return `font-family:${stack}`;
      },
    ],
    [
      "size",
      (v) => {
        const size = lengthOf(v, (s) =>
          Object.hasOwn(SIZE_SCALE, s) ? SIZE_SCALE[s as SizeStep] : undefined,
        );
        return size && `font-size:${size}`;
      },
    ],
    [
      "weight",
      (v) => (v === "bold" ? "font-weight:700" : v === "regular" ? "font-weight:400" : undefined),
    ],
    [
      "align",
      (v) => (v === "start" || v === "center" || v === "end" ? `text-align:${v}` : undefined),
    ],
    ["paddingTop", (v) => space(v) && `padding-top:${space(v) ?? ""}`],
    ["paddingEnd", (v) => space(v) && `padding-inline-end:${space(v) ?? ""}`],
    ["paddingBottom", (v) => space(v) && `padding-bottom:${space(v) ?? ""}`],
    ["paddingStart", (v) => space(v) && `padding-inline-start:${space(v) ?? ""}`],
    ["marginTop", (v) => space(v) && `margin-top:${space(v) ?? ""}`],
    ["marginBottom", (v) => space(v) && `margin-bottom:${space(v) ?? ""}`],
    [
      "width",
      (v) => {
        if (v === "full") return "max-width:none";
        const token = Object.hasOwn(WIDTH_REM, v) ? WIDTH_REM[v] : undefined;
        const width = token === undefined ? lengthOf(v, () => undefined) : rem(token);
        return width && `max-width:${width};margin-inline:auto`;
      },
    ],
    [
      "corner",
      (v) =>
        v === "none"
          ? "border-radius:0"
          : v === "theme"
            ? `border-radius:${String(Math.max(0, Math.min(12, theme.corner)))}px`
            : v === "round"
              ? "border-radius:1.5rem"
              : undefined,
    ],
    [
      "border",
      (v) =>
        v === "none"
          ? "border:0"
          : v === "theme"
            ? `border:${String(Math.max(1, Math.min(4, theme.borderWidth)))}px solid ${hex(theme.colors.border)}`
            : undefined,
    ],
    [
      "minHeight",
      (v) => {
        const h = Object.hasOwn(MIN_HEIGHT_REM, v) ? MIN_HEIGHT_REM[v] : undefined;
        return h === undefined ? undefined : `min-height:${h === 0 ? "0" : rem(h)}`;
      },
    ],
  ];
  for (const [key, write] of each) {
    const value = values[key];
    if (value === undefined) continue;
    const declaration = write(value);
    if (declaration !== undefined && declaration !== "") out.push(declaration);
  }
  return out;
}

function boxDeclarations(box: BoxNode, device: Device, theme: StyleTheme): readonly string[] {
  const flow = onDevice(box.flow, device);
  const out: string[] = [];
  if (flow === "grid") {
    const n = box.gridColumns === undefined ? 2 : onDevice(box.gridColumns, device);
    out.push("display:grid", `grid-template-columns:repeat(${String(n)},minmax(0,1fr))`);
  } else {
    out.push("display:flex", `flex-direction:${flow}`);
    if (device === "desktop" && box.wrap === true) out.push("flex-wrap:wrap");
  }
  if (device === "desktop") {
    const gap = SPACE_SCALE[box.gap ?? "4"] * theme.spacing;
    out.push(`gap:${rem(gap)}`);
    if (box.align !== undefined) {
      out.push(
        `align-items:${box.align === "start" || box.align === "end" ? `flex-${box.align}` : box.align}`,
      );
    }
    if (box.justify !== undefined) {
      out.push(
        `justify-content:${box.justify === "between" ? "space-between" : box.justify === "center" ? "center" : `flex-${box.justify}`}`,
      );
    }
  }
  return out;
}

/** The rules a node needs on one device (beyond its style values). */
function structureDeclarations(
  node: LayoutNode,
  device: Device,
  theme: StyleTheme,
): readonly string[] {
  switch (node.kind) {
    case "section":
      return device === "desktop"
        ? [
            "display:grid",
            `grid-template-columns:repeat(${String(SPAN_TOTAL)},minmax(0,1fr))`,
            `column-gap:${rem(1.5 * theme.spacing)}`,
            `row-gap:${rem(1 * theme.spacing)}`,
          ]
        : [];
    case "column": {
      const span =
        device === "phone"
          ? (node.span.phone ?? SPAN_TOTAL)
          : device === "tablet"
            ? (node.span.tablet ?? node.span.desktop)
            : node.span.desktop;
      return [`grid-column:span ${String(span)}`, ...(device === "desktop" ? ["min-width:0"] : [])];
    }
    case "box": {
      const wider = device === "phone" ? "tablet" : "desktop";
      const here = boxDeclarations(node, device, theme);
      if (device === "desktop") return here;
      const there = new Set(boxDeclarations(node, wider, theme));
      return here.filter((d) => !there.has(d));
    }
    case "widget":
      return [];
  }
}

/**
 * The stylesheet for one builder page: its sections' grids, columns' spans,
 * boxes' flows and every node's style values per device, then the hiding
 * rules. Throws only when a theme value it is given isn't what the public
 * host checked it to be (a colour, a font stack), as `siteCss` does.
 */
export function layoutCss(layout: PageLayout, theme: StyleTheme): string {
  const rules = new Map<Device, string[]>(DEVICES.map((d) => [d, []]));
  const hidden = new Map<Device, string[]>(DEVICES.map((d) => [d, []]));
  walkLayout(layout, (node) => {
    if (!isNodeId(node.id)) throw new Error("not a node ID");
    const selector = `.bl-${node.id}`;
    for (const device of DEVICES) {
      const declarations = [
        ...structureDeclarations(node, device, theme),
        ...(node.style?.[device] === undefined ? [] : styleDeclarations(node.style[device], theme)),
      ];
      if (declarations.length === 0) continue;
      const list = rules.get(device) ?? [];
      list.push(`${selector}{${declarations.join(";")}}`);
      // A colour reaches the widget's headings too (they have the theme's own).
      const color = declarations.find((d) => d.startsWith("color:"));
      if (color !== undefined) list.push(`${selector} h2,${selector} h3{${color}}`);
    }
    for (const device of node.style?.hide ?? []) hidden.get(device)?.push(selector);
  });
  const out: string[] = [];
  for (const device of DEVICES) {
    const list = rules.get(device) ?? [];
    if (list.length === 0) continue;
    const media = DEVICE_MEDIA[device];
    out.push(media === undefined ? list.join("") : `@media ${media}{${list.join("")}}`);
  }
  for (const device of DEVICES) {
    const list = hidden.get(device) ?? [];
    if (list.length > 0) out.push(`@media ${DEVICE_ONLY[device]}{${list.join(",")}{display:none}}`);
  }
  return out.join("\n");
}
