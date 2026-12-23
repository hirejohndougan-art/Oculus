/**
 * The accessibility check of a builder page's own choices (T-131e, D-247,
 * D-027): what the simple editor's blocks can't do and the theme's own
 * contrast check (D-132) doesn't cover. Each widget's words are checked on
 * the background they really stand on (the nearest background set on the
 * widget or anything around it, else the page's), in the colour they are
 * really drawn in (the nearest colour set, else the theme's for that
 * kind of text), on every device; links and the edges of boxes to type in
 * likewise; and text drawn smaller than 12 pixels.
 *
 * The widgets' own content (headings in order, image descriptions, link
 * names) is checked by the design's check (site-accessibility.ts), which
 * reads a builder page's widgets as blocks in reading order.
 *
 * Locked to the theme (the default), contrast below the line is serious:
 * publishing waits for it (D-027). With Advanced design on, the same
 * findings are warnings: shown when the choice is made, listed at publish,
 * and published once confirmed (John's decision 3).
 *
 * Pure and total: never throws, never reads anything but its input.
 */
import {
  DEVICES,
  resolvedStyle,
  sizePx,
  type Device,
  type LayoutNode,
  type PageLayout,
  type StyleValues,
  type WidgetType,
} from "./builder-layout.js";
import { MIN_TEXT_CONTRAST, MIN_UI_CONTRAST, contrastRatio } from "./contrast.js";
import { THEME_COLOR_ROLES, type ThemeColorRole } from "./theme-color-roles.js";
import type { AccessibilityFinding, AccessibilitySeverity } from "./site-accessibility.js";

/** WCAG's large text: 24 px, or 18.66 px in bold (1.4.3). */
const LARGE_TEXT_PX = 24;
const LARGE_BOLD_TEXT_PX = 18.66;
/** Text drawn smaller than this is reported (a warning: WCAG sets no least size). */
export const MIN_READABLE_TEXT_PX = 12;

/** Widgets whose words are headings (drawn in the theme's heading colour). */
const HEADING_WIDGETS: ReadonlySet<WidgetType> = new Set(["heading"]);
/** Widgets that draw links (in the theme's link colour). */
const LINK_WIDGETS: ReadonlySet<WidgetType> = new Set([
  "links",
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
  "institution",
  "personnel",
  "recordfiles",
  // Links in formatted text, a video's transcript link and a menu (T-131t review).
  "richtext",
  "video",
  "menu",
]);
/** Widgets that draw a box to type in. */
const INPUT_WIDGETS: ReadonlySet<WidgetType> = new Set(["search", "form", "sitesearch"]);

export interface LayoutForAccessibility {
  readonly layout: PageLayout;
  /** The site's effective colours (its theme with its own adjustments). */
  readonly colors: Readonly<Record<ThemeColorRole, string>>;
  /** The theme's body text size in CSS pixels. */
  readonly baseSize: number;
  /** Whether the site has Advanced design on: then serious findings are warnings. */
  readonly advancedDesign: boolean;
  /** Where the layout is, e.g. `["pages", 2, "layout"]`, and its key, e.g. `pages/<id>/layout`. */
  readonly path: readonly (string | number)[];
  readonly key: string;
  /** Names the page in messages, e.g. `Page "Visit"`. */
  readonly where: string;
  /**
   * The colours the layout stands on when it sets none: the page's (`page`
   * and `text`, headings `heading`) by default; a built header or footer
   * stands on its own (T-131t review).
   */
  readonly ground?: {
    readonly background: ThemeColorRole;
    readonly text: ThemeColorRole;
    readonly heading: ThemeColorRole;
  };
}

/** How a finding names the device it is on: nothing for the desktop (it holds on smaller ones unless they change it). */
const DEVICE_NAMES: Readonly<Record<Device, string>> = {
  desktop: "",
  tablet: " on a tablet",
  phone: " on a phone",
};

function colorValue(
  value: string | undefined,
  colors: Readonly<Record<ThemeColorRole, string>>,
): string | undefined {
  if (value === undefined) return undefined;
  if ((THEME_COLOR_ROLES as readonly string[]).includes(value)) {
    return colors[value as ThemeColorRole];
  }
  return /^#[0-9a-f]{6}$/i.test(value) ? value : undefined;
}

function ratio(a: string, b: string): number {
  try {
    const r = contrastRatio(a, b);
    return Number.isFinite(r) ? r : 1;
  } catch {
    return 1;
  }
}

function shown(r: number): string {
  return `${(Math.floor(r * 100) / 100).toFixed(2)}:1`;
}

/**
 * The findings for one builder page's layout, serious ones first (or, with
 * Advanced design on, all as warnings), each naming the element, the rule
 * and how to fix it. Frozen.
 */
export function checkLayoutAccessibility(
  input: LayoutForAccessibility,
): readonly AccessibilityFinding[] {
  const out: AccessibilityFinding[] = [];
  const seen = new Set<string>();
  const add = (
    severity: AccessibilitySeverity,
    code: string,
    path: readonly (string | number)[],
    key: string,
    message: string,
  ): void => {
    const k = `${code}\u0000${key}`;
    if (seen.has(k)) return;
    seen.add(k);
    out.push(
      Object.freeze({
        severity: input.advancedDesign && severity === "serious" ? "minor" : severity,
        code,
        path: Object.freeze([...path]),
        key,
        message,
      }),
    );
  };
  try {
    const { colors } = input;
    const visit = (
      node: LayoutNode,
      path: (string | number)[],
      ancestors: readonly LayoutNode[],
      label: string,
    ): void => {
      if (node.kind !== "widget") {
        const kind = node.kind;
        node.children.forEach((child, i) => {
          visit(
            child,
            [...path, "children", i],
            [...ancestors, node],
            `${label}, ${kind} ${String(i + 1)}`,
          );
        });
        return;
      }
      const chain = [...ancestors, node];
      let wider = "";
      for (const device of DEVICES) {
        // The nearest value set, from the widget outwards; each node's on this device.
        const nearest = (key: "color" | "background" | "size" | "weight"): string | undefined => {
          for (let i = chain.length - 1; i >= 0; i -= 1) {
            const values: StyleValues = resolvedStyle(chain[i]?.style, device);
            const v = values[key];
            if (v !== undefined) return v;
          }
          return undefined;
        };
        const ownBackground = nearest("background");
        const ownColor = nearest("color");
        const ground = input.ground ?? { background: "page", text: "text", heading: "heading" };
        const background = colorValue(ownBackground, colors) ?? colors[ground.background];
        const fallbackRole: ThemeColorRole = HEADING_WIDGETS.has(node.widget)
          ? ground.heading
          : ground.text;
        const color = colorValue(ownColor, colors) ?? colors[fallbackRole];
        const size = sizePx(nearest("size") ?? "md", input.baseSize) ?? input.baseSize;
        const bold = nearest("weight") === "bold" || HEADING_WIDGETS.has(node.widget);
        const large = size >= LARGE_TEXT_PX || (bold && size >= LARGE_BOLD_TEXT_PX);
        // A smaller device that draws the widget just as the wider one adds nothing new.
        const drawn = `${color}|${background}|${String(size)}|${String(bold)}|${String(ownColor !== undefined || ownBackground !== undefined)}`;
        if (drawn === wider) continue;
        wider = drawn;
        const element = `${input.where}, ${label}, ${node.widget} widget`;
        const keyOf = (what: string) => `${input.key}/${node.id}/${device}/${what}`;
        const at = [...path, "style"];
        const changed = ownBackground !== undefined || ownColor !== undefined;
        // The theme's own pairs (D-132) already hold on the page and on panels.
        if (changed) {
          const need = large ? 3 : MIN_TEXT_CONTRAST;
          const r = ratio(color, background);
          if (r < need) {
            add(
              "serious",
              "builder_text_contrast",
              at,
              keyOf("text"),
              `${element}: its words have a contrast of ${shown(r)} with what they stand on${DEVICE_NAMES[device]}; WCAG 1.4.3 needs ${String(need)}:1${large ? " for large text" : ""}. Choose a darker or lighter text colour or background from the theme.`,
            );
          }
          if (LINK_WIDGETS.has(node.widget) && ownBackground !== undefined) {
            const linkColor = colors.link;
            const lr = ratio(linkColor, background);
            if (lr < MIN_TEXT_CONTRAST) {
              add(
                "serious",
                "builder_link_contrast",
                at,
                keyOf("link"),
                `${element}: its links have a contrast of ${shown(lr)} with the background${DEVICE_NAMES[device]}; WCAG 1.4.3 needs ${String(MIN_TEXT_CONTRAST)}:1. Choose a background the theme's link colour reads on (the page's or a panel's).`,
              );
            }
          }
          if (INPUT_WIDGETS.has(node.widget) && ownBackground !== undefined) {
            const ir = ratio(colors.inputBorder, background);
            if (ir < MIN_UI_CONTRAST) {
              add(
                "serious",
                "builder_control_contrast",
                at,
                keyOf("control"),
                `${element}: the edge of its box to type in has a contrast of ${shown(ir)} with the background${DEVICE_NAMES[device]}; WCAG 1.4.11 needs ${String(MIN_UI_CONTRAST)}:1. Choose the page's or a panel's background.`,
              );
            }
          }
        }
        if (size < MIN_READABLE_TEXT_PX) {
          add(
            "minor",
            "builder_text_small",
            at,
            keyOf("size"),
            `${element}: its words are drawn ${String(Math.round(size * 10) / 10)} pixels tall${DEVICE_NAMES[device]}, hard to read for many people. Use a size of at least ${String(MIN_READABLE_TEXT_PX)} pixels (the theme's sizes are).`,
          );
        }
      }
    };
    input.layout.sections.forEach((section, i) => {
      visit(section, [...input.path, "sections", i], [], `section ${String(i + 1)}`);
    });
  } catch {
    // A layout core accepted can't get here; if one does, the check reports what it found.
  }
  const serious = out.filter((f) => f.severity === "serious");
  const minor = out.filter((f) => f.severity === "minor");
  return Object.freeze([...serious, ...minor]);
}
