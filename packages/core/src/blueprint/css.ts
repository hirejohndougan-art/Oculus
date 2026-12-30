/**
 * The CSS of a page built with Blueprint's editor (T-199e, D-634): Blueprint's
 * class-css-generator.php in TypeScript, rule for rule and in its order, at
 * Oculus's widths. It writes only from checked values (check.ts): numbers,
 * listed choices, theme colours and checked colours, never typed words.
 * css.test.ts compares it with Blueprint's own answers.
 */
import {
  DEVICES,
  conditionMet,
  conditionMetOn,
  describe,
  deviceKey,
  filled,
  widgetNameOf,
  widgetSettings,
  type BlueprintDevice,
} from "./settings.js";
import { pageElements } from "./walk.js";
import type { PageElement, PictureValue, Setting, Settings } from "./types.js";

/** Where a rule applies: a device and below, or one of two ranges. */
type RuleDevice = BlueprintDevice | "desktop_up" | "tablet_only";

/** In the order their rules are written ("" for everywhere). */
export const DEVICE_QUERIES: Readonly<Record<RuleDevice, string>> = Object.freeze({
  desktop: "",
  desktop_up: "@media (min-width:48rem)",
  tablet_only: "@media (min-width:48rem) and (max-width:63.99rem)",
  tablet: "@media (max-width:63.99rem)",
  mobile: "@media (max-width:47.99rem)",
});

const QUERY_ORDER = Object.keys(DEVICE_QUERIES) as readonly RuleDevice[];

/** What the stylesheet needs to know about the site it's for. */
export interface CssSite {
  /** A theme font's CSS font stack. */
  readonly fontStack: (font: string) => string;
  /** A picture's own address, or undefined when it can't be shown (deleted, or not public). */
  readonly pictureUrl: (picture: PictureValue) => string | undefined;
  /** A shape mask's address, by its name in `BLUEPRINT_ASSETS`. */
  readonly asset: (name: string) => string;
}

type Rules = Map<RuleDevice, Map<string, string[]>>;
type Obj = Readonly<Record<string, unknown>>;

const isObj = (v: unknown): v is Obj => typeof v === "object" && v !== null && !Array.isArray(v);
export const isNum = (v: unknown): v is number => typeof v === "number" && Number.isFinite(v);
const obj = (v: unknown): Obj => (isObj(v) ? v : {});
export const text = (v: unknown): string =>
  typeof v === "string" || typeof v === "number" ? String(v) : "";

export function colorCss(value: unknown): string {
  const v = text(value);
  return v.startsWith("globals/")
    ? `var(--bpb-c-${v.slice(8)})`
    : v.startsWith("#")
      ? v.toLowerCase()
      : v;
}

/** `{ size: 20, unit: "px" }` as `20px`, or undefined when there's no size. */
function sizeCss(value: unknown, unit = "px"): string | undefined {
  const v = obj(value);
  return isNum(v.size) ? `${String(v.size)}${text(v.unit ?? unit)}` : undefined;
}

/** Splits a selector list on its own commas, not those inside `:is()`. */
function splitSelector(list: string): readonly string[] {
  const parts: string[] = [];
  let depth = 0;
  let from = 0;
  for (let i = 0; i < list.length; i += 1) {
    const c = list[i];
    if (c === "(") depth += 1;
    else if (c === ")") depth -= 1;
    else if (c === "," && depth === 0) {
      parts.push(list.slice(from, i));
      from = i + 1;
    }
  }
  parts.push(list.slice(from));
  return parts;
}

export function wrapperOf(id: string): string {
  return `.bpb .bpb-el-${id}`;
}

/** Slides shown at once on computers, tablets and phones. */
const SLIDES_SHOWN: Readonly<Record<string, readonly number[]>> = {
  "image-carousel": [3, 2, 1],
  "testimonial-carousel": [3, 2, 1],
  "logo-carousel": [5, 3, 2],
  slides: [1, 1, 1],
};

class Sheet {
  private readonly rules: Rules = new Map();

  constructor(private readonly site: CssSite) {}

  add(device: RuleDevice, selector: string, declaration: string): void {
    const css = declaration.trim();
    if (css === "") return;
    let on = this.rules.get(device);
    if (!on) this.rules.set(device, (on = new Map<string, string[]>()));
    let list = on.get(selector);
    if (!list) on.set(selector, (list = []));
    const line = css.endsWith(";") ? css : `${css};`;
    if (!list.includes(line)) list.push(line);
  }

  /** Each device's rules, without their query. */
  blocks(): Partial<Record<RuleDevice, string>> {
    const out: Partial<Record<RuleDevice, string>> = {};
    for (const device of QUERY_ORDER) {
      const on = this.rules.get(device);
      if (!on) continue;
      let block = "";
      for (const [selector, lines] of on) block += `${selector}{${lines.join("")}}`;
      out[device] = block;
    }
    return out;
  }

  toString(): string {
    const blocks = this.blocks();
    return QUERY_ORDER.map((device) => {
      const block = blocks[device];
      if (!block) return "";
      return DEVICE_QUERIES[device] ? `${DEVICE_QUERIES[device]}{${block}}` : block;
    }).join("");
  }

  element(element: PageElement): void {
    const settings = filled(element);
    const wrapper = wrapperOf(element.id);
    for (const setting of widgetSettings(widgetNameOf(element))?.list ?? []) {
      const met = conditionMet(setting.condition, settings);
      // A responsive setting can apply on one device only ("Custom" width chosen for phones).
      if (!met && (!setting.responsive || setting.type === "repeater")) continue;
      if (setting.type === "repeater") this.entries(setting, settings[setting.name], wrapper);
      else this.setting(setting, settings, wrapper, "");
    }
    this.extra(element, settings, wrapper);
  }

  private entries(setting: Setting, value: unknown, wrapper: string): void {
    if (!Array.isArray(value)) return;
    const fields = describe(setting.fields ?? []).list;
    for (const entry of value as readonly Settings[]) {
      if (!entry._id) continue;
      for (const field of fields)
        if (conditionMet(field.condition, entry))
          this.setting(field, entry, wrapper, `.bpb-item-${text(entry._id)}`);
    }
  }

  private setting(setting: Setting, all: Settings, wrapper: string, entry: string): void {
    const devices: readonly BlueprintDevice[] = setting.responsive ? DEVICES : ["desktop"];
    const settings = setting.steps && setting.responsive ? stepped(setting, all) : all;
    for (const device of devices) {
      const value = settings[deviceKey(setting.name, device)];
      if (value === undefined) continue;
      if (setting.responsive && !conditionMetOn(setting.condition, settings, device)) continue;
      if (setting.selector !== undefined) {
        if (isObj(value))
          this.group(setting.type, value, selectorFor(setting.selector, wrapper, entry));
        continue;
      }
      if (!setting.selectors) continue;
      const tokens = this.tokens(setting, value);
      if (!tokens) continue;
      for (const [selector, template] of Object.entries(setting.selectors)) {
        let css = template.replace(
          /\{\{([A-Z]+)\}\}/g,
          (all_, token: string) => tokens[token] ?? all_,
        );
        css = css.replace(/\{\{ASSETS\}\}([a-z-]+)\.svg/g, (_all, name: string) =>
          this.site.asset(name),
        );
        if (css.includes("{{")) continue;
        // "vh" counts the screen without the browser's bars; browsers that know svh use it.
        if (tokens.UNIT === "vh")
          css += `${css.trimEnd().endsWith(";") ? "" : ";"}${css.replace(/(\d)vh\b/g, "$1svh")}`;
        this.add(device, selectorFor(selector, wrapper, entry), css);
      }
    }
  }

  private tokens(setting: Setting, value: unknown): Record<string, string> | undefined {
    const listed = setting.selectors_dictionary;
    switch (setting.type) {
      case "color": {
        const css = colorCss(value);
        return css === "" ? undefined : { VALUE: css };
      }
      case "slider": {
        const v = obj(value);
        return isNum(v.size) ? { SIZE: String(v.size), UNIT: text(v.unit ?? "px") } : undefined;
      }
      case "dimensions": {
        const v = obj(value);
        const sides = [v.top, v.right, v.bottom, v.left];
        if (!sides.some(isNum)) return undefined;
        const [TOP, RIGHT, BOTTOM, LEFT] = sides.map((s) => (isNum(s) ? String(s) : "0")) as [
          string,
          string,
          string,
          string,
        ];
        return { TOP, RIGHT, BOTTOM, LEFT, UNIT: text(v.unit ?? "px") };
      }
      case "number":
        return isNum(value) ? { VALUE: String(value) } : undefined;
      case "switch":
        return value === "yes" ? { VALUE: listed?.yes ?? "yes" } : undefined;
      default: {
        const v = text(value);
        if (v === "") return undefined;
        return { VALUE: listed && Object.hasOwn(listed, v) ? (listed[v] ?? "") : v };
      }
    }
  }

  private group(type: string, v: Obj, selector: string): void {
    switch (type) {
      case "typography": {
        this.typography(v, selector);
        return;
      }
      case "background": {
        this.background(v, selector);
        return;
      }
      case "border": {
        this.border(v, selector);
        return;
      }
      case "box_shadow":
      case "text_shadow": {
        const css = shadowCss(v, type === "box_shadow");
        if (css) this.add("desktop", selector, `${type.replace("_", "-")}: ${css}`);
        return;
      }
      case "css_filters": {
        const css = filtersCss(v);
        if (css) this.add("desktop", selector, `filter: ${css}`);
      }
    }
  }

  private typography(v: Obj, selector: string): void {
    const global = text(v.global);
    if (global)
      this.add(
        "desktop",
        selector,
        `font-family: var(--bpb-f-${global}-family); font-weight: var(--bpb-f-${global}-weight);`,
      );
    const family = text(v.family);
    if (family) this.add("desktop", selector, `font-family: ${this.site.fontStack(family)}`);
    for (const [key, property] of [
      ["weight", "font-weight"],
      ["transform", "text-transform"],
      ["style", "font-style"],
      ["decoration", "text-decoration"],
    ] as const)
      if (text(v[key])) this.add("desktop", selector, `${property}: ${text(v[key])}`);
    for (const [key, property] of [
      ["size", "font-size"],
      ["line_height", "line-height"],
      ["letter_spacing", "letter-spacing"],
      ["word_spacing", "word-spacing"],
    ] as const)
      for (const device of DEVICES) {
        const size = sizeCss(v[deviceKey(key, device)]);
        if (size !== undefined) this.add(device, selector, `${property}: ${size}`);
      }
  }

  private background(v: Obj, selector: string): void {
    if (v.type === "gradient") {
      const stop = (n: unknown, otherwise: number) => String(isNum(n) ? n : otherwise);
      const from = `${colorCss(v.grad_color) || "transparent"} ${stop(v.grad_stop, 0)}%`;
      const to = `${colorCss(v.grad_color_b) || "transparent"} ${stop(v.grad_stop_b, 100)}%`;
      const image =
        v.grad_type === "radial"
          ? `radial-gradient(at ${text(v.grad_position) || "center center"}, ${from}, ${to})`
          : `linear-gradient(${stop(v.grad_angle, 180)}deg, ${from}, ${to})`;
      this.add("desktop", selector, `background-color: transparent; background-image: ${image}`);
      return;
    }
    const color = colorCss(v.color);
    if (color) this.add("desktop", selector, `background-color: ${color}`);
    const url = isObj(v.image)
      ? this.site.pictureUrl(v.image as unknown as PictureValue)
      : undefined;
    if (url === undefined) return;
    this.add("desktop", selector, `background-image: url("${cssUrl(url)}")`);
    for (const key of ["position", "repeat"])
      for (const device of DEVICES) {
        const value = text(v[deviceKey(key, device)]);
        if (value) this.add(device, selector, `background-${key}: ${value}`);
      }
    for (const device of DEVICES) {
      const size = text(v[deviceKey("size", device)]);
      if (size === "custom") {
        const width = sizeCss(v[deviceKey("size_width", device)], "%");
        if (width !== undefined) this.add(device, selector, `background-size: ${width} auto`);
      } else if (size) this.add(device, selector, `background-size: ${size}`);
    }
    if (!text(v.size)) this.add("desktop", selector, "background-size: cover");
    if (!text(v.position)) this.add("desktop", selector, "background-position: center center");
  }

  private border(v: Obj, selector: string): void {
    const style = text(v.style);
    if (!style) return;
    this.add("desktop", selector, `border-style: ${style}`);
    if (style === "none") return;
    for (const device of DEVICES) {
      const width = v[deviceKey("width", device)];
      if (!isObj(width) || Object.keys(width).length === 0) {
        if (device === "desktop") this.add("desktop", selector, "border-width: 1px");
        continue;
      }
      const unit = text(width.unit ?? "px");
      const sides = [width.top, width.right, width.bottom, width.left];
      this.add(
        device,
        selector,
        `border-width: ${sides.map((s) => `${String(isNum(s) ? s : 0)}${unit}`).join(" ")}`,
      );
    }
    const color = colorCss(v.color);
    if (color) this.add("desktop", selector, `border-color: ${color}`);
  }

  /** What settings alone can't say. */
  /** How many of a carousel's slides show at once on each device, unless other numbers were chosen. */
  private carousel(widget: string, s: Settings, wrapper: string): void {
    if (widget === "logo-carousel" && s.layout !== "carousel") {
      const columns = isNum(s.columns) ? Math.max(1, Math.trunc(s.columns)) : 6;
      const root = `${wrapper} .bpb-logos`;
      if (!isNum(s.columns_tablet) && columns > 4) this.add("tablet", root, "--bpb-logos-cols: 4;");
      if (!isNum(s.columns_mobile) && !isNum(s.columns_tablet) && columns > 2)
        this.add("mobile", root, "--bpb-logos-cols: 2;");
      return;
    }
    const usual = Object.hasOwn(SLIDES_SHOWN, widget) ? SLIDES_SHOWN[widget] : undefined;
    if (!usual) return;
    let shown = 100;
    ["desktop" as const, "tablet" as const, "mobile" as const].forEach((device, i) => {
      const own = s[i === 0 ? "slides_per_view" : `slides_per_view_${device}`];
      shown = isNum(own) ? Math.max(1, Math.trunc(own)) : Math.min(shown, usual[i] ?? 1);
      this.add(device, `${wrapper} .bpb-carousel`, `--bpb-per-view: ${String(shown)};`);
    });
  }

  private extra(element: PageElement, s: Settings, wrapper: string): void {
    if (element.elType === "section" && text(s.sticky)) {
      const side = s.sticky === "bottom" ? "bottom" : "top";
      const offset = isNum(s.sticky_offset) ? Math.trunc(s.sticky_offset) : 0;
      this.add("desktop", wrapper, `position: sticky; ${side}: ${String(offset)}px; z-index: 50;`);
    }
    if (element.elType === "column") {
      const width = (v: unknown) =>
        isNum(v)
          ? `width: ${String(Math.round(Math.min(100, Math.max(1, v)) * 1000) / 1000)}%;`
          : "";
      this.add(
        "desktop_up",
        wrapper,
        width(s._inline_size) || width(s._column_size) || "width: 100%;",
      );
      this.add("tablet_only", wrapper, width(s._inline_size_tablet));
      this.add("mobile", wrapper, width(s._inline_size_mobile));
    }
    // How far down the page the link back to the top shows itself.
    if (element.elType === "widget" && element.widgetType === "back-to-top") {
      const after = isNum(s.show_after) ? Math.trunc(s.show_after) : 400;
      if (after > 0 && after !== 400)
        this.add("desktop", `${wrapper} .bpb-btt--later`, `animation-range: 0 ${String(after)}px;`);
    }
    if (element.elType === "widget" && element.widgetType === "sitemap") {
      const columns = Number(s.columns ?? 3);
      const fewer = (n: number) => `--bpb-sitemap-cols: ${String(n)};`;
      if (!text(s.columns_tablet) && columns > 2)
        this.add("tablet", `${wrapper} .bpb-sitemap`, fewer(2));
      if (!text(s.columns_mobile) && columns > 1)
        this.add("mobile", `${wrapper} .bpb-sitemap`, fewer(1));
    }
    if (
      element.elType === "widget" &&
      element.widgetType === "process-steps" &&
      s.direction !== "vertical" &&
      !text(s.direction_mobile) &&
      !text(s.direction_tablet)
    ) {
      // Steps side by side go down the page on phones unless one was chosen.
      this.add(
        "mobile",
        `${wrapper} .bpb-steps`,
        "--bpb-steps-flow: column; --bpb-steps-item: row; --bpb-steps-h: 0; --bpb-steps-v: 1; --bpb-steps-item-align: flex-start; --bpb-steps-text: left;",
      );
    }
    if (
      element.elType === "widget" &&
      element.widgetType === "team-member" &&
      !text(s.layout_mobile) &&
      (text(s.layout_tablet) || s.layout) !== "top"
    ) {
      // A photo at the side goes on top on phones unless a place was chosen.
      this.add(
        "mobile",
        `${wrapper} .bpb-team`,
        "flex-direction: column; align-items: var(--bpb-team-align, center); --bpb-team-textalign: center; --bpb-team-justify: center;",
      );
    }
    if (
      element.elType === "widget" &&
      element.widgetType === "copyright" &&
      s.link_decoration === "hover"
    )
      this.add(
        "desktop",
        `${wrapper} .bpb-copyright a:hover, ${wrapper} .bpb-copyright a:focus-visible`,
        "text-decoration: underline;",
      );
    if (
      element.elType === "widget" &&
      element.widgetType === "price-table" &&
      s.featured === "yes"
    ) {
      const own = s.featured_scale_mobile as { size?: unknown } | undefined;
      if (!isNum(own?.size)) this.add("mobile", `${wrapper} .bpb-price-table`, "--bpb-pt-scale: 1");
    }
    if (element.elType === "widget" && element.widgetType === "call-to-action") {
      const url = s.bg_image ? this.site.pictureUrl(s.bg_image as PictureValue) : undefined;
      if (url)
        this.add(
          "desktop",
          `${wrapper} .bpb-cta__bg`,
          `background-image: url("${url.replace(/["\\\n]/g, encodeURIComponent)}")`,
        );
      const place = text(s.image_position_tablet) || text(s.image_position) || "left";
      if (s.skin === "classic" && !text(s.image_position_mobile) && place !== "above")
        // A picture at the side goes above the words on phones unless a place was chosen.
        this.add(
          "mobile",
          `${wrapper} .bpb-cta--classic`,
          "flex-direction: column; --bpb-cta-img-w: auto; --bpb-cta-img-h: var(--bpb-cta-img-height, 240px);",
        );
    }
    if (
      element.elType === "widget" &&
      element.widgetType === "tabs" &&
      s.nav_scroll === "yes" &&
      s.direction !== "vertical"
    ) {
      const nav = `${wrapper} > .bpb-widget__inner > .bpb-tabs > .bpb-tabs__nav`;
      this.add(
        "mobile",
        nav,
        "flex-wrap: nowrap; justify-content: flex-start; overflow-x: auto; overflow-y: hidden; overscroll-behavior-x: contain; -webkit-overflow-scrolling: touch; scrollbar-width: thin; scroll-padding-inline: 12px",
      );
      this.add(
        "mobile",
        `${nav} > .bpb-tabs__tab`,
        "flex: 0 0 auto; white-space: nowrap; margin-bottom: 0; margin-top: 0; outline-offset: -2px",
      );
    }
    if (element.elType === "widget" && element.widgetType === "image-accordion") {
      const root = `${wrapper} .bpb-iacc`;
      const device = s.stack_on === "tablet" || s.stack_on === "mobile" ? s.stack_on : undefined;
      if (device) {
        this.add(device, root, "flex-direction: column; height: auto");
        this.add(
          device,
          `${root} > .bpb-iacc__item`,
          "flex: none; height: var(--bpb-iacc-stack-h, 88px); transition-property: height",
        );
        this.add(
          device,
          `${root} > .bpb-iacc__item:has(> .bpb-iacc__toggle > :checked)`,
          "height: var(--bpb-iacc-stack-open, 320px)",
        );
        this.add(
          device,
          `${root} .bpb-iacc__label`,
          "writing-mode: horizontal-tb; transform: none; top: 50%; bottom: auto; left: 20px; right: 20px; translate: 0 -50%",
        );
      }
      for (const item of Array.isArray(s.items) ? (s.items as readonly Settings[]) : []) {
        const url = item.image ? this.site.pictureUrl(item.image as PictureValue) : undefined;
        if (url)
          this.add(
            "desktop",
            `${wrapper} .bpb-item-${text(item._id)} .bpb-iacc__bg`,
            `background-image: url("${url.replace(/["\\\n]/g, encodeURIComponent)}")`,
          );
      }
    }
    if (element.elType === "widget") this.carousel(element.widgetType, s, wrapper);
    if (element.elType === "widget" && element.widgetType === "stats-grid") {
      // Two columns on tablets and phones unless another number was chosen.
      const columns = isNum(s.columns) ? Math.max(1, Math.trunc(s.columns)) : 4;
      const tablet = isNum(s.columns_tablet) ? s.columns_tablet : Math.min(columns, 2);
      const two = "--bpb-stats-cols: 2;";
      if (!isNum(s.columns_tablet) && columns > 2) this.add("tablet", `${wrapper} .bpb-stats`, two);
      if (!isNum(s.columns_mobile) && tablet > 2) this.add("mobile", `${wrapper} .bpb-stats`, two);
    }
    if (element.elType !== "container") return;
    const inner = `${wrapper} > .bpb-con__inner`;
    if (s.display === "grid") {
      this.add("desktop", inner, "display: grid;");
      return;
    }
    // A row of Boxes stacks on phones unless a phone direction was chosen.
    if (
      text(s.flex_direction).startsWith("row") &&
      !text(s.flex_direction_mobile) &&
      rowOfBoxes(element.elements)
    ) {
      this.add("mobile", inner, "flex-direction: column; --bpb-con-dir: column;");
      this.add("mobile", `${inner} > .bpb-con`, "flex: 0 0 auto; width: 100%;");
    }
  }
}

/** Boxes side by side, none holding a logo or menu (a header's row stays a row). */
function rowOfBoxes(elements: readonly PageElement[]): boolean {
  if (elements.length < 2 || !elements.every((e) => e.elType === "container")) return false;
  for (const e of pageElements(elements))
    if (e.elType === "widget" && ["site-logo", "nav-menu"].includes(e.widgetType)) return false;
  return true;
}

/** Fills in smaller devices' caps (four columns become two on tablets, one on phones). */
function stepped(setting: Setting, settings: Settings): Settings {
  const out: Record<string, unknown> = { ...settings };
  let last = settings[setting.name];
  for (const device of ["tablet", "mobile"]) {
    const key = deviceKey(setting.name, device);
    const cap = setting.steps?.[device];
    if (out[key] !== undefined && out[key] !== "") last = out[key];
    else if (cap !== undefined && Number(text(last)) > cap) last = out[key] = cap;
  }
  return out;
}

function selectorFor(template: string, wrapper: string, entry: string): string {
  return splitSelector(template)
    .map((part) => {
      const own = part.trim().replaceAll("{{CURRENT_ITEM}}", entry);
      return own.includes("{{WRAPPER}}")
        ? own.replaceAll("{{WRAPPER}}", wrapper)
        : `${wrapper} ${own}`;
    })
    .join(", ");
}

/** An address inside `url("…")`: nothing in it can end the string or the line. */
function cssUrl(url: string): string {
  return url.replace(/["\\\n\r\f<>]/g, (c) => `%${c.charCodeAt(0).toString(16).padStart(2, "0")}`);
}

function shadowCss(v: Obj, box: boolean): string {
  const color = colorCss(v.color);
  if (!color) return "";
  const px = (n: unknown, otherwise: number) => `${String(isNum(n) ? n : otherwise)}px`;
  const parts = [px(v.h, 0), px(v.v, 0), px(v.blur, 10)];
  if (box) parts.push(px(v.spread, 0));
  parts.push(color);
  if (box && v.inset) parts.unshift("inset");
  return parts.join(" ");
}

const FILTERS: readonly (readonly [string, string, string, number])[] = [
  ["blur", "blur", "px", 0],
  ["brightness", "brightness", "%", 100],
  ["contrast", "contrast", "%", 100],
  ["saturate", "saturate", "%", 100],
  ["hue", "hue-rotate", "deg", 0],
  ["grayscale", "grayscale", "%", 0],
  ["sepia", "sepia", "%", 0],
  ["invert", "invert", "%", 0],
];

function filtersCss(v: Obj): string {
  return FILTERS.flatMap(([key, name, unit, plain]) => {
    const n = v[key];
    return isNum(n) && n !== plain ? [`${name}(${String(n)}${unit})`] : [];
  }).join(" ");
}

/**
 * The CSS of these elements and everything in them, for visitors: nothing of
 * one hidden on the live site, whose pictures' addresses it would give away.
 */
export function blueprintCss(elements: readonly PageElement[], site: CssSite): string {
  const sheet = new Sheet(site);
  const walk = (list: readonly PageElement[]): void => {
    for (const element of list) {
      if (element.settings._draft === "yes") continue;
      sheet.element(element);
      if (element.elType !== "widget") walk(element.elements);
    }
  };
  walk(elements);
  return sheet.toString();
}

/** The fonts a page's own text styles name, for the stylesheet that declares them. */
export function blueprintFonts(elements: readonly PageElement[]): ReadonlySet<string> {
  const found = new Set<string>();
  const look = (value: unknown): void => {
    if (Array.isArray(value)) value.forEach(look);
    else if (isObj(value)) {
      if (typeof value.family === "string" && value.family !== "") found.add(value.family);
      Object.values(value).forEach(look);
    }
  };
  look(elements);
  return found;
}

/** The same, element by element: the editor's canvas swaps one element's rules as it changes. */
export interface CssParts {
  readonly order: readonly string[];
  readonly els: Readonly<Record<string, Partial<Record<RuleDevice, string>>>>;
  readonly queries: readonly (readonly [RuleDevice, string])[];
}

export function blueprintCssParts(elements: readonly PageElement[], site: CssSite): CssParts {
  const order: string[] = [];
  const els: Record<string, Partial<Record<RuleDevice, string>>> = {};
  for (const element of pageElements(elements)) {
    const sheet = new Sheet(site);
    sheet.element(element);
    order.push(element.id);
    els[element.id] = sheet.blocks();
  }
  return { order, els, queries: QUERY_ORDER.map((d) => [d, DEVICE_QUERIES[d]]) };
}
