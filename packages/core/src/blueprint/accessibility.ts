/**
 * Colours and text sizes of a page of Blueprint's editor (T-199f, D-634),
 * checked against WCAG 2.2 AA as today's builder checks its own
 * (builder-accessibility.ts, whose codes these are): words, links, buttons
 * and boxes to type in, each on the background it really stands on. Serious
 * findings stop a publish while the site's ADA lock is on, and are warnings
 * with Advanced design. The editor runs the same check as people work.
 *
 * A colour set only for pointing at a button is checked too. What stands on
 * a picture can't be measured; the picture's own colour behind it is.
 */
import { MIN_TEXT_CONTRAST, MIN_UI_CONTRAST } from "../contrast.js";
import type { ThemeColorRole } from "../theme-color-roles.js";
import { filled, widgetNameOf } from "./settings.js";
import { ALL_WIDGETS } from "./oculus-widgets.js";
import type { PageElement, Settings } from "./types.js";

/** WCAG's large text: 24 px, or 18.66 px in bold (1.4.3). */
const LARGE_PX = 24;
const LARGE_BOLD_PX = 18.66;
/** Text drawn smaller than this is reported (a warning: WCAG sets no least size). */
const MIN_PX = 12;
/** What a browser draws headings at, for a text size of 1. */
const HEADING_SIZES: Readonly<Record<string, number>> = {
  h1: 2,
  h2: 1.5,
  h3: 1.17,
  h4: 1,
  h5: 0.83,
  h6: 0.67,
};
const BUTTON_PX = 15;

/** What a header and footer stand on when they set no colours of their own. */
export const PART_GROUNDS = {
  header: {
    background: "headerBackground",
    text: "headerText",
    heading: "headerTitle",
    link: "headerTitle",
  },
  footer: {
    background: "footerBackground",
    text: "footerText",
    heading: "footerText",
    link: "footerText",
  },
} as const;

export interface ElementFinding {
  readonly severity: "serious" | "minor";
  readonly code: string;
  readonly elementId: string;
  /** Where the setting is, from the page's `elements`. */
  readonly path: readonly (string | number)[];
  readonly what: string;
  readonly message: string;
}

export interface ElementsForAccessibility {
  readonly elements: readonly PageElement[];
  readonly colors: Readonly<Record<string, string>>;
  /** The theme's body text size in CSS pixels. */
  readonly baseSize: number;
  /** What the elements stand on when they set no colours: the page's by default. */
  readonly ground?: {
    readonly background: ThemeColorRole;
    readonly text: ThemeColorRole;
    readonly heading: ThemeColorRole;
    readonly link: ThemeColorRole;
  };
}

type Rgb = readonly [number, number, number];
type Rgba = readonly [number, number, number, number];

const text = (v: unknown): string => (typeof v === "string" ? v.trim() : "");
const isObj = (v: unknown): v is Settings =>
  typeof v === "object" && v !== null && !Array.isArray(v);

/** A stored colour as numbers; undefined when there is none, or none that can be read. */
function rgba(value: unknown, colors: Readonly<Record<string, string>>): Rgba | undefined {
  const v = text(value).toLowerCase();
  if (v.startsWith("globals/")) {
    const role = Object.keys(colors).find((k) => k.toLowerCase() === v.slice(8));
    return role === undefined ? undefined : rgba(colors[role], {});
  }
  const hex = /^#([0-9a-f]{3,8})$/.exec(v)?.[1];
  if (hex !== undefined && [3, 4, 6, 8].includes(hex.length)) {
    const wide = hex.length < 6 ? hex.replace(/./g, "$&$&") : hex;
    const at = (i: number) => Number.parseInt(wide.slice(i, i + 2), 16);
    return [at(0), at(2), at(4), wide.length === 8 ? at(6) / 255 : 1];
  }
  const parts =
    /^rgba?\(([^)]*)\)$/
      .exec(v)?.[1]
      ?.split(/[\s,/]+/)
      .filter(Boolean) ?? [];
  const [r, g, b, a = "1"] = parts;
  if (r === undefined || g === undefined || b === undefined) return undefined;
  const alpha = a.endsWith("%") ? Number.parseFloat(a) / 100 : Number(a);
  const all = [Number(r), Number(g), Number(b), alpha] as const;
  return all.every(Number.isFinite) ? all : undefined;
}

const over = ([r, g, b, a]: Rgba, under: Rgb): Rgb => [
  r * a + under[0] * (1 - a),
  g * a + under[1] * (1 - a),
  b * a + under[2] * (1 - a),
];

function luminance([r, g, b]: Rgb): number {
  const line = (v: number) => {
    const c = v / 255;
    return c <= 0.04045 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4;
  };
  return 0.2126 * line(r) + 0.7152 * line(g) + 0.0722 * line(b);
}

function ratio(a: Rgb, b: Rgb): number {
  const [x, y] = [luminance(a), luminance(b)];
  return (Math.max(x, y) + 0.05) / (Math.min(x, y) + 0.05);
}

const shown = (r: number): string => `${(Math.floor(r * 100) / 100).toFixed(2)}:1`;

/** A typography's sizes in pixels, one a device; the default where it sets none. */
function sizes(typography: unknown, usual: number, base: number): readonly number[] {
  const t = isObj(typography) ? typography : {};
  let wider = usual;
  return ["size", "size_tablet", "size_mobile"].map((key) => {
    const v = isObj(t[key]) ? t[key] : {};
    if (typeof v.size === "number") {
      const unit = text(v.unit) || "px";
      if (unit === "px") wider = v.size;
      else if (unit === "em" || unit === "rem") wider = v.size * base;
    }
    return wider;
  });
}

const isBold = (typography: unknown, usual: boolean): boolean => {
  const weight = isObj(typography) ? Number(typography.weight) : Number.NaN;
  return Number.isFinite(weight) && weight > 0 ? weight >= 700 : usual;
};

/** Some of a widget's words: where their colour and size are set, and what they are otherwise. */
interface Words {
  readonly what: string;
  /** The setting (or a list's entries' setting) that says them: none typed, nothing to check. */
  readonly said: string;
  readonly color: string;
  readonly hover?: string;
  readonly type?: string;
  /** Their size, against the text's (up to 5) or in pixels. */
  readonly size: number;
  readonly bold?: true | undefined;
  /** The setting for the tag they are drawn in, with the usual one: a heading takes headings' colour. */
  readonly tag?: readonly [string, string];
  /** The theme's colour they always have, whatever is round them. */
  readonly always?: string;
  /** What they stand on besides `faces`: a setting, or the theme's colour. */
  readonly on?: readonly [setting: string, usual: string];
  readonly when?: (s: Settings) => boolean;
  /** Another setting for the same colour, used when its own is empty. */
  readonly also?: string;
  /** What they stand on when pointed at. */
  readonly onHover?: string;
  /** A list whose entries can each have a colour for them, and perhaps a background: the entries' settings. */
  readonly each?: readonly [list: string, setting: string, back?: string];
}

/** A panel's own colours, whatever is round it: its back and its words. */
type Panel = readonly [back: string, words: string];

const BUTTON: Words = {
  what: "button's words",
  said: "button_text",
  color: "btn_text_color",
  hover: "btn_hover_color",
  type: "btn_text_typography",
  size: BUTTON_PX,
  always: "onAccent",
  on: ["btn_bg", "accent"],
  onHover: "btn_hover_bg",
};
/** Button words when pointed at, on Blueprint's round buttons: the theme's pair unless changed. */
const POINTED: Words = {
  what: "button's words when pointed at",
  said: "button_text",
  color: "btn_hover_color",
  type: "btn_text_typography",
  size: 1,
  always: "onAccent",
  on: ["btn_hover_bg", "accent"],
};
const RIBBON: Words = {
  what: "ribbon's words",
  said: "ribbon_text",
  color: "ribbon_color",
  type: "ribbon_typography",
  size: 12,
  bold: true,
  always: "onAccent",
  on: ["ribbon_bg", "accent"],
  when: (s) => s.ribbon_show === "yes",
};

const LINKED = /https?:\/\/|www\.|@/;
/** Each kind of message's own colours: its title (and a bar of that kind) and its panel. */
const MESSAGES: Readonly<Record<string, readonly [accent: string, back: string]>> = {
  info: ["#2563a8", "#eef5fc"],
  success: ["#1f7a45", "#edf8f1"],
  warning: ["#a15c00", "#fdf6e7"],
  danger: ["#b32d2e", "#fcefef"],
};
/** Pictures' captions, unless they stand on the pictures. */
const CAPTIONS: readonly Words[] = [
  line("captions", "caption", 14, {
    said: "gallery",
    on: ["caption_bg", ""],
    when: (s) => s.caption === "caption" && s.caption_position === "below",
  }),
];
/** Questions and answers that open. */
const QUESTIONS: readonly Words[] = [
  line("titles", "title", 1, {
    said: "items",
    hover: "title_color_hover",
    tag: ["title_tag", "div"],
    on: ["title_bg", ""],
    onHover: "title_bg_hover",
  }),
  ...(["title_bg_open", "title_bg"] as const).map((back) =>
    line("open item's title", "title", 1, {
      said: "items",
      color: "title_color_open",
      also: "title_color",
      tag: ["title_tag", "div"],
      on: [back, ""],
      when: (s) => Boolean(s.title_bg_open) === (back === "title_bg_open"),
    }),
  ),
  line("text", "content", 1, { said: "items", on: ["content_bg", ""] }),
  line("links", "content_link", 1, {
    said: "items",
    type: "content_typography",
    always: "link",
    on: ["content_bg", ""],
    when: (s) => JSON.stringify(s.items ?? "").includes('"link"'),
  }),
];

/** The widgets of words and pictures (T-200). `faces` are their backgrounds, the outermost first. */
const WORDS: Readonly<
  Record<
    string,
    {
      readonly faces: readonly string[];
      readonly pointed?: string;
      /** Its own panel, or "picture": words on a picture can't be measured. */
      readonly panel?: (s: Settings) => Panel | "picture" | undefined;
      readonly words: readonly Words[];
    }
  >
> = {
  "icon-box": { faces: ["box_bg"], pointed: "box_bg_hover", words: boxWords() },
  "image-box": { faces: ["box_bg"], pointed: "box_bg_hover", words: boxWords() },
  blockquote: {
    faces: ["box_bg"],
    panel: (s) => (s.skin === "boxed" ? ["surface", "text"] : undefined),
    pointed: "box_bg_hover",
    words: [
      line("quote", "quote", 1.3, { hover: "quote_color_hover" }),
      line("author", "author", 0.95, { hover: "author_color_hover" }),
    ],
  },
  testimonial: {
    faces: ["box_bg"],
    pointed: "box_bg_hover",
    words: [
      line("quote", "quote", 18),
      line("name", "name", 16, { bold: true, hover: "name_color_hover" }),
      line("title or company", "job", 14),
    ],
  },
  "team-member": {
    faces: ["box_bg"],
    pointed: "box_bg_hover",
    words: [
      line("name", "name", 1.25, {
        bold: true,
        hover: "name_color_hover",
        tag: ["name_tag", "h3"],
      }),
      line("role", "role", 0.82, { hover: "role_color_hover", always: "link" }),
      line("bio", "bio", 0.95, { hover: "bio_color_hover" }),
    ],
  },
  "process-steps": {
    faces: ["item_bg"],
    words: [
      line("titles", "title", 18, {
        said: "steps",
        hover: "title_color_hover",
        tag: ["title_tag", "h3"],
      }),
      line("text", "text", 15, { said: "steps" }),
      line("current step's title", "title", 18, {
        said: "steps",
        color: "title_active",
        always: "link",
        on: ["item_bg_active", ""],
        when: tracked,
      }),
      line("numbers", "marker", 18, { said: "steps", always: "link", on: ["marker_bg", "page"] }),
      ...(["active", "done"] as const).map((state) =>
        line(
          state === "active" ? "current step's number" : "finished steps' numbers",
          "marker",
          18,
          {
            said: "steps",
            color: `marker_color_${state}`,
            always: "onAccent",
            on: [`marker_bg_${state}`, "accent"] as const,
            when: tracked,
          },
        ),
      ),
    ],
  },
  "dual-heading": {
    faces: [],
    words: [
      ...(["before", "after"] as const).map((part) =>
        line(`words ${part}`, part, 40, {
          bold: true,
          also: "heading_color",
          type: "heading_typography",
          tag: ["tag", "h2"],
          hover: `${part}_color_hover`,
          on: [`${part}_bg`, ""],
        }),
      ),
      line("highlighted words", "hl", 40, {
        said: "highlight",
        bold: true,
        type: "heading_typography",
        always: "heading",
        on: ["hl_accent", ""],
        when: (s) => s.hl_style === "marker",
      }),
      line("highlighted words", "hl", 40, {
        said: "highlight",
        bold: true,
        type: "heading_typography",
        always: "onAccent",
        on: ["hl_accent", "accent"],
        when: (s) => s.hl_style === "background",
      }),
      line("highlighted words", "hl", 40, {
        said: "highlight",
        bold: true,
        type: "heading_typography",
        always: "link",
        when: (s) => s.hl_style !== "background" && s.hl_style !== "marker",
      }),
    ],
  },
  rating: {
    faces: [],
    words: [line("title", "title", 1), line("number", "value", 0.95, { said: "show_value" })],
  },
  "price-table": {
    faces: ["box_bg"],
    pointed: "box_bg_hover",
    panel: () => ["page", "text"],
    words: [
      line("plan name", "title", 1.3, {
        bold: true,
        tag: ["title_tag", "h3"],
        hover: "title_color_hover",
        on: ["header_bg", ""],
      }),
      line("description", "desc", 0.95, {
        said: "description",
        hover: "desc_color_hover",
        on: ["header_bg", ""],
      }),
      line("price", "price", 54, {
        bold: true,
        hover: "price_color_hover",
        on: ["pricing_bg", ""],
      }),
      line("original price", "original", 20, {
        said: "original_price",
        always: "muted",
        on: ["pricing_bg", ""],
        when: (s) => s.sale === "yes",
      }),
      line("period", "period", 15, { on: ["pricing_bg", ""] }),
      line("features", "feature", 1, {
        said: "features",
        hover: "feature_color_hover",
        on: ["features_bg", ""],
      }),
      line("features left out", "excluded", 1, {
        said: "features",
        type: "feature_typography",
        always: "muted",
        on: ["features_bg", ""],
        when: (s) =>
          Array.isArray(s.features) && s.features.some((f: Settings) => f.excluded === "yes"),
      }),
      BUTTON,
      line("note", "info", 13, { said: "footer_info", on: ["footer_bg", ""] }),
      RIBBON,
    ],
  },
  "call-to-action": {
    faces: ["box_bg", "content_bg"],
    pointed: "content_bg_hover",
    panel: (s) =>
      s.skin === "classic" ? ["surface", "text"] : s.bg_image ? "picture" : ["accent", "onAccent"],
    words: [
      line("title", "title", 24, {
        bold: true,
        hover: "title_color_hover",
        tag: ["title_tag", "h2"],
        when: (s) => s.skin === "classic",
      }),
      line("title", "title", 24, {
        bold: true,
        hover: "title_color_hover",
        when: (s) => s.skin !== "classic",
      }),
      line("description", "desc", 1.05, { said: "description", hover: "desc_color_hover" }),
      // On a cover the button is always dark on white unless both of its colours are set.
      { ...BUTTON, when: (s) => s.skin === "classic" || Boolean(s.btn_text_color && s.btn_bg) },
      RIBBON,
    ],
  },
  "review-box": {
    faces: ["box_bg"],
    panel: () => ["page", "text"],
    words: [
      line("heading", "title", 1.35, { bold: true, tag: ["title_tag", "h3"] }),
      line("name", "item", 0.82, { said: "item_name", bold: true, always: "link" }),
      line("summary", "summary", 1),
      line("score", "score", 27, {
        said: "score_style",
        bold: true,
        on: ["score_bg", ""],
        when: (s) => s.score_style !== "box",
      }),
      ...accented("score", "score", 27, "score_bg", {
        said: "score_style",
        bold: true,
        when: (s) => s.score_style === "box",
      }),
      line("score's label", "score_label", 0.78, {
        said: "total_label",
        bold: true,
        always: "link",
      }),
      line("criteria", "crit", 0.92, { said: "criteria" }),
      line("pros and cons headings", "pc_title", 1, {
        said: "pros",
        bold: true,
        always: "text",
        on: ["pc_bg", "surface"],
      }),
      line("pros and cons", "pc_text", 1, {
        said: "pros",
        always: "text",
        on: ["pc_bg", "surface"],
      }),
      line("verdict", "verdict", 1, { always: "text", on: ["verdict_bg", "surface"] }),
      ...accented("button's words", "btn_text", 1, "btn_bg", { said: "button_text" }),
      POINTED,
    ],
  },
  "comparison-table": {
    faces: ["table_bg"],
    panel: () => ["page", "text"],
    words: [
      line("column names", "plan", 1.1, { said: "plans", bold: true, on: ["head_bg", ""] }),
      line("prices", "price", 1.7, { said: "plans", bold: true, on: ["head_bg", ""] }),
      line("periods", "period", 0.85, {
        said: "plans",
        type: "price_typography",
        on: ["head_bg", ""],
      }),
      line("descriptions", "desc", 0.85, { said: "plans", on: ["head_bg", ""] }),
      line("highlighted column's name", "plan", 1.1, {
        said: "plans",
        bold: true,
        color: "feat_head_color",
        also: "plan_color",
        on: ["feat_head_bg", ""],
        when: hasFeatured,
      }),
      line("badge", "badge", 12, {
        said: "plans",
        bold: true,
        always: "onAccent",
        on: ["badge_bg", "accent"],
        when: hasFeatured,
      }),
      line("features", "feature", 1, { said: "rows" }),
      line("features on striped rows", "feature", 1, {
        said: "rows",
        on: ["stripe_bg", "surface"],
        when: (s) => s.stripes === "yes",
      }),
      line("notes", "note", 0.82, { said: "rows", type: "feature_typography" }),
      line("group headings", "group", 0.78, { said: "rows", bold: true, on: ["group_bg", ""] }),
      line("values", "value", 1, { said: "rows" }),
      line("values in the highlighted column", "value", 1, {
        said: "rows",
        on: ["feat_bg", ""],
        when: hasFeatured,
      }),
      line("buttons' words", "btn_text", 1, { said: "plans", always: "link", on: ["btn_bg", ""] }),
      { ...POINTED, said: "plans" },
      line("highlighted button's words", "btn_text", 1, {
        said: "plans",
        color: "btn_feat_color",
        always: "onAccent",
        on: ["btn_feat_bg", "accent"],
        when: hasFeatured,
      }),
    ],
  },
  "how-to": {
    faces: ["box_bg"],
    words: [
      line("title", "title", 1.5, { bold: true, tag: ["title_tag", "h2"] }),
      line("description", "desc", 1.05, { said: "description" }),
      line("time and cost", "meta", 0.9, {
        said: "cost",
        always: "text",
        on: ["meta_bg", "surface"],
      }),
      line("list headings", "list_title", 0.78, {
        said: "supplies",
        bold: true,
        always: "link",
        on: ["list_bg", "surface"],
      }),
      line("lists", "list", 1, { said: "supplies", always: "text", on: ["list_bg", "surface"] }),
      ...accented("numbers", "num", 1, "num_bg", { said: "steps", bold: true }),
      line("step names", "step_title", 1.08, { said: "steps", bold: true }),
      line("steps", "step_text", 1, { said: "steps" }),
    ],
  },
  copyright: {
    faces: [],
    words: [
      line("words", "text", 14, { said: "text" }),
      line("link", "text", 14, {
        said: "link_site",
        color: "link_color",
        also: "text_color",
        hover: "link_color_hover",
      }),
    ],
  },
  "image-swap": {
    faces: ["caption_bg"],
    panel: (s) => (s.caption_position === "overlay" ? "picture" : undefined),
    words: [
      line("caption", "caption", 15, { always: "text", hover: "caption_color_hover" }),
      line("caption when pointed at", "caption", 15, {
        always: "text",
        on: ["caption_bg_hover", ""],
      }),
    ],
  },
  accordion: { faces: ["item_bg"], words: QUESTIONS },
  toggle: { faces: ["item_bg"], panel: () => ["page", "text"], words: QUESTIONS },
  alert: {
    faces: [],
    words: Object.entries(MESSAGES).flatMap(([type, [accent, back]]) =>
      (["bg_color", "box_bg"] as const).flatMap((own) => {
        const when = (s: Settings) => s.type === type && Boolean(s.box_bg) === (own === "box_bg");
        return [
          line("title", "title", 1.05, {
            bold: true,
            also: "accent_color",
            always: accent,
            on: [own, back],
            when,
          }),
          line("description", "desc", 1, {
            said: "description",
            always: "#1c2321",
            on: [own, back],
            when,
          }),
        ];
      }),
    ),
  },
  "progress-bar": {
    faces: [],
    words: [
      line("title", "title", 16, { tag: ["title_tag", "span"] }),
      line("percentage", "outside_percent", 1, {
        said: "show_percent",
        when: (s) => s.percent_position === "title",
      }),
      ...["", ...Object.keys(MESSAGES)].flatMap((type) =>
        (["bar_color", "bar_bg"] as const).map((own) =>
          line("words on the bar", "inner", 13, {
            said: "title_tag",
            always: type ? "#ffffff" : "onAccent",
            on: [own, MESSAGES[type]?.[0] ?? "accent"],
            when: (s) => text(s.type) === type && Boolean(s.bar_bg) === (own === "bar_bg"),
          }),
        ),
      ),
    ],
  },
  "progress-ring": {
    faces: ["box_bg"],
    words: [
      line("words in the middle", "center", 36, {
        said: "center",
        bold: true,
        hover: "center_color_hover",
      }),
      line("small text", "sub", 12.6, { said: "sublabel" }),
      line("title", "title", 18, { tag: ["title_tag", "h3"], hover: "title_color_hover" }),
      line("description", "desc", 15, { said: "description" }),
    ],
  },
  counter: {
    faces: ["box_bg"],
    words: [
      line("number", "number", 56, {
        said: "title_position",
        bold: true,
        always: "link",
        hover: "number_color_hover",
      }),
      line("title", "title", 18, { tag: ["title_tag", "div"] }),
    ],
  },
  "stats-grid": {
    faces: ["card_bg"],
    pointed: "card_bg_hover",
    words: [
      line("numbers", "number", 28, {
        said: "items",
        bold: true,
        always: "link",
        hover: "number_color_hover",
        each: ["items", "color"],
      }),
      line("labels", "label", 16, {
        said: "items",
        hover: "label_color_hover",
        tag: ["label_tag", "div"],
      }),
      line("descriptions", "desc", 14.5, { said: "items" }),
    ],
  },
  tabs: {
    faces: [],
    words: [
      line("tabs", "tab", 1, {
        said: "tabs",
        hover: "tab_color_hover",
        on: ["tab_bg", ""],
        onHover: "tab_bg_hover",
      }),
      line("chosen tab", "tab", 1, {
        said: "tabs",
        color: "tab_color_active",
        always: "link",
        on: ["tab_bg_active", ""],
        when: (s) => Boolean(s.tab_bg_active) || !s.tab_bg,
      }),
      line("chosen tab", "tab", 1, {
        said: "tabs",
        color: "tab_color_active",
        always: "link",
        on: ["tab_bg", ""],
        when: (s) => !s.tab_bg_active && Boolean(s.tab_bg),
      }),
      line("text", "content", 1, { said: "tabs", on: ["content_bg", ""] }),
      line("links", "content_link", 1, {
        said: "tabs",
        type: "content_typography",
        always: "link",
        on: ["content_bg", ""],
        when: (s) => JSON.stringify(s.tabs ?? "").includes('"link"'),
      }),
    ],
  },
  "flip-box": {
    faces: [],
    words: [
      ...(
        [
          ["front", "onAccent", "accent"],
          ["back", "#ffffff", "#24302c"],
        ] as const
      ).flatMap(([side, always, back]) => [
        line(`${side}'s title`, `${side}_title`, 1.35, {
          bold: true,
          always,
          on: [`${side}_bg`, back],
        }),
        line(`${side}'s words`, `${side}_desc`, 0.97, { always, on: [`${side}_bg`, back] }),
      ]),
      { ...BUTTON, always: "#1c2321", on: ["btn_bg", "#ffffff"] },
    ],
  },
  tooltip: {
    faces: [],
    words: [
      line("words", "surround", 1, { said: "trigger_type" }),
      line("word to press", "trig", 1, {
        said: "text",
        always: "link",
        hover: "trig_color_hover",
        on: ["trig_bg", ""],
        when: (s) => s.trigger_type === "text",
      }),
      line("button's words", "trig", BUTTON_PX, {
        said: "text",
        always: "onAccent",
        hover: "trig_color_hover",
        on: ["trig_bg", "accent"],
        when: (s) => s.trigger_type === "button",
      }),
      line("explanation", "tip", 14, {
        said: "trigger_type",
        always: "#ffffff",
        on: ["tip_bg", "#1d2127"],
      }),
    ],
  },
  "business-hours": {
    faces: ["box_bg"],
    words: [
      line("title", "title", 1.25, { bold: true, tag: ["title_tag", "h3"] }),
      ...(["day", "time"] as const).flatMap((part) => [
        line(`${part}s`, part, 1, {
          said: "rows",
          on: ["row_bg", ""],
          onHover: "row_bg_hover",
          each: ["rows", "color", "bg"],
        }),
        line(`${part}s on striped rows`, part, 1, {
          said: "rows",
          on: ["stripe_bg", "surface"],
          when: (s) => s.striped === "yes",
        }),
      ]),
      line("closed days", "closed", 1, {
        said: "rows",
        also: "time_color",
        type: "time_typography",
        on: ["row_bg", ""],
        when: (s) => Array.isArray(s.rows) && s.rows.some((r: Settings) => r.closed === "yes"),
      }),
    ],
  },
  "data-table": {
    faces: [],
    panel: () => ["page", "text"],
    words: [
      line("caption", "caption", 14),
      line("column names", "head", 13, {
        said: "source",
        bold: true,
        always: "text",
        on: ["head_bg", "surface"],
      }),
      line("cells", "body", 15, { said: "source", on: ["body_bg", ""] }),
      line("cells on striped rows", "body", 15, {
        said: "source",
        on: ["stripe_bg", "surface"],
        when: (s) => s.striped === "yes",
      }),
      line("cells when pointed at", "body", 15, {
        said: "source",
        color: "body_color_hover",
        also: "body_color",
        on: ["hover_bg", "surface"],
        when: (s) => s.hover_rows === "yes",
      }),
      line("rows' names", "row_head", 15, {
        said: "source",
        also: "body_color",
        type: "body_typography",
        on: ["body_bg", ""],
        when: (s) => s.row_headers === "yes",
      }),
      line("links", "link", 15, {
        said: "source",
        type: "body_typography",
        always: "link",
        on: ["body_bg", ""],
        when: (s) => s.autolink === "yes" && LINKED.test(JSON.stringify(s)),
      }),
      line("last row", "foot", 15, {
        said: "source",
        bold: true,
        always: "text",
        on: ["foot_bg", "surface"],
        when: (s) => s.footer_row === "yes",
      }),
    ],
  },
  "notification-bar": {
    faces: ["bar_bg"],
    panel: () => ["accent", "onAccent"],
    words: [
      line("message", "text", 15),
      {
        ...BUTTON,
        always: "accent",
        on: ["btn_bg", "onAccent"],
        when: (s) => s.button_style !== "link",
      },
      { ...BUTTON, always: "onAccent", on: ["btn_bg", ""], when: (s) => s.button_style === "link" },
    ],
  },
  timeline: {
    faces: [],
    words: [
      line("dates", "date", 1, {
        said: "items",
        bold: true,
        always: "link",
        on: ["date_bg", ""],
        when: (s) => s.date_position !== "inside",
      }),
      line("dates", "date", 1, {
        said: "items",
        bold: true,
        always: "link",
        on: ["card_bg", "page"],
        when: (s) => s.date_position === "inside" && !s.date_bg,
      }),
      line("titles", "title", 1.2, {
        said: "items",
        bold: true,
        always: "heading",
        hover: "title_color_hover",
        on: ["card_bg", "page"],
        onHover: "card_bg_hover",
      }),
      line("text", "content", 1, {
        said: "items",
        always: "text",
        on: ["card_bg", "page"],
        onHover: "card_bg_hover",
      }),
      { ...BUTTON, said: "items" },
      line("numbers", "marker", 20, {
        said: "items",
        bold: true,
        color: "marker_fg",
        always: "onAccent",
        on: ["marker_bg", "accent"],
        when: (s) => s.marker === "number",
      }),
    ],
  },
  "content-toggle": {
    faces: ["panel_bg"],
    words: [
      line("price", "price", 48, { said: "price_a", bold: true, when: priced }),
      line("period", "period", 16, { said: "period_a", when: priced }),
      line("note", "note", 14, { said: "note_a", when: priced }),
      line("text", "panel", 1, { said: "mode", when: (s) => s.mode === "content" }),
      line("badge", "badge", 12, {
        said: "badge",
        bold: true,
        always: "text",
        on: ["badge_bg", "surface"],
      }),
      ...(["btn_bg", "controls_bg"] as const).map((own) =>
        line("choices", "btn", 1, {
          said: "mode",
          always: "text",
          on: [own, "surface"],
          when: (s) => s.toggle_style === "buttons" && Boolean(s.btn_bg) === (own === "btn_bg"),
        }),
      ),
      line("choice made", "btn", 1, {
        said: "mode",
        color: "btn_color_active",
        always: "onAccent",
        on: ["btn_bg_active", "accent"],
        when: (s) => s.toggle_style === "buttons",
      }),
    ],
  },
  "content-reveal": {
    faces: ["content_box_bg"],
    words: [
      line("text", "content", 1, { said: "collapse_by" }),
      line("links", "link", 1, {
        said: "collapse_by",
        type: "content_typography",
        always: "link",
        when: (s) => JSON.stringify(s.content ?? "").includes('"link"'),
      }),
      { ...BUTTON, said: "collapse_by", when: (s) => s.button_style === "button" },
      {
        ...BUTTON,
        said: "collapse_by",
        size: 1,
        always: "link",
        on: ["btn_bg", ""],
        when: (s) => s.button_style !== "button",
      },
    ],
  },
  "image-accordion": { faces: [], panel: () => "picture", words: [] },
  "before-after": {
    faces: [],
    words: [
      line("labels", "label", 13, {
        said: "labels",
        always: "#ffffff",
        on: ["label_bg", "#000000"],
      }),
    ],
  },
  hotspot: {
    faces: [],
    words: [
      line("marks", "pin", 14, {
        said: "pins",
        bold: true,
        always: "onAccent",
        hover: "pin_color_hover",
        on: ["pin_bg", "accent"],
        onHover: "pin_bg_hover",
        each: ["pins", "text_color", "color"],
      }),
      line("explanations", "tip", 14, { said: "pins", always: "text", on: ["tip_bg", "page"] }),
      line("explanations' titles", "tip_title", 15, {
        said: "pins",
        bold: true,
        also: "tip_color",
        always: "text",
        on: ["tip_bg", "page"],
      }),
      line("links", "tip_link", 14, { said: "pins", always: "link", on: ["tip_bg", "page"] }),
      ...(["list_title", "list_text"] as const).map((part) =>
        line(part === "list_title" ? "list's titles" : "list's text", part, 14, {
          said: "pins",
          always: "text",
          on: ["list_item_bg", "surface"],
          when: (s) => s.mobile === "list",
        }),
      ),
    ],
  },
  gallery: { faces: [], words: CAPTIONS },
  "image-carousel": { faces: [], words: CAPTIONS },
  "testimonial-carousel": {
    faces: ["card_bg"],
    pointed: "card_bg_hover",
    panel: (s) => (s.skin === "bubble" ? undefined : ["page", "text"]),
    words: [
      line("quotes", "quote", 17, {
        said: "items",
        hover: "quote_color_hover",
        when: (s) => s.skin !== "bubble",
      }),
      line("quotes", "quote", 17, {
        said: "items",
        always: "text",
        on: ["bubble_color", "page"],
        when: (s) => s.skin === "bubble",
      }),
      line("names", "name", 16, { said: "items", bold: true, hover: "name_color_hover" }),
      line("titles or companies", "job", 14, { said: "items" }),
      line("initials", "initials", 18, {
        said: "items",
        bold: true,
        always: "onAccent",
        on: ["initials_bg", "accent"],
        when: (s) => s.show_initials === "yes",
      }),
    ],
  },
  "logo-carousel": {
    faces: [],
    words: [
      line("names", "name", 13, { said: "logos", when: (s) => s.show_names === "yes" }),
      line("names shown as logos", "wordmark", 20, {
        said: "logos",
        bold: true,
        always: "text",
        on: ["box_bg", "page"],
        when: (s) => s.boxes === "yes",
      }),
      line("names shown as logos", "wordmark", 20, {
        said: "logos",
        bold: true,
        always: "text",
        when: (s) => s.boxes !== "yes",
      }),
    ],
  },
  slides: {
    faces: [],
    words: [
      ...(["title", "desc"] as const).map((part) =>
        line(part === "title" ? "titles" : "descriptions", part, part === "title" ? 28 : 16, {
          said: "slides",
          bold: part === "title" ? true : undefined,
          always: "#ffffff",
          on: ["content_bg", "#1f4d3f"],
          each: ["slides", "text_color", "bg_color"],
        }),
      ),
      { ...BUTTON, said: "slides", always: "#1d2127", on: ["btn_bg", "#ffffff"] },
    ],
  },
  "table-of-contents": {
    faces: ["box_bg"],
    panel: () => ["page", "text"],
    words: [
      line("title", "title", 17, { bold: true, on: ["header_bg", ""] }),
      line("links", "link", 15, {
        said: "marker",
        type: "list_typography",
        hover: "link_color_hover",
      }),
      line("links when pointed at", "link", 15, {
        said: "marker",
        type: "list_typography",
        color: "link_color_hover",
        also: "link_color",
        on: ["link_bg_hover", "surface"],
      }),
      line("numbers", "marker", 13, {
        said: "marker",
        always: "muted",
        when: (s) => s.marker === "numbers",
      }),
    ],
  },
  chart: {
    faces: ["box_bg"],
    words: [
      line("title", "title", 18, { bold: true }),
      line("labels", "text", 12, { said: "type" }),
      line("table's words", "table", 14, {
        said: "type",
        when: (s) => s.show_table === "yes",
      }),
    ],
  },
  "text-path": {
    faces: [],
    words: [line("words", "text", 20, { bold: true, type: "typography" })],
  },
  "back-to-top": {
    faces: [],
    words: [
      line("words", "btt", 14, {
        said: "content",
        color: "color",
        type: "typography",
        bold: true,
        always: "onAccent",
        on: ["bg", "accent"],
        hover: "color_hover",
        onHover: "bg_hover",
      }),
    ],
  },
  "site-title": {
    faces: [],
    words: [
      line("site's name", "title", 24, {
        said: "tag",
        bold: true,
        when: (s) => !isObj(s.gradient_text),
      }),
    ],
  },
  breadcrumbs: {
    faces: ["box_bg"],
    words: [
      line("links", "link", 14, {
        said: "separator_type",
        type: "typography",
        always: "link",
        on: ["item_bg", ""],
        hover: "link_color_hover",
        onHover: "item_bg_hover",
      }),
      line("current page", "current", 14, {
        said: "show_current",
        type: "typography",
        also: "text_color",
        on: ["current_bg", ""],
      }),
    ],
  },
  sitemap: {
    faces: [],
    words: [
      line("titles", "title", 17, { said: "title_tag", bold: true, tag: ["title_tag", "h3"] }),
      line("links", "link", 15, { said: "title_tag", always: "link", hover: "link_color_hover" }),
    ],
  },
  "share-buttons": {
    faces: [],
    words: [
      line("words", "share", 14, {
        said: "skin",
        color: "secondary_color",
        type: "typography",
        bold: true,
        always: "onAccent",
        on: ["primary_color", "accent"],
        hover: "secondary_hover",
        onHover: "primary_hover",
        when: (s) => s.color_source === "custom" && (s.skin === "gradient" || s.skin === "flat"),
      }),
      line("words", "text", 14, {
        said: "skin",
        type: "typography",
        bold: true,
        hover: "text_color_hover",
        when: (s) => s.skin === "minimal",
      }),
      line("words", "text", 14, {
        said: "skin",
        type: "typography",
        bold: true,
        always: "text",
        on: ["", "page"],
        hover: "text_color_hover",
        when: (s) => s.skin === "boxed",
      }),
    ],
  },
  "scrolling-image": {
    faces: [],
    words: [
      line("caption", "caption", 14),
      line("badge", "badge", 12, {
        bold: true,
        always: "#ffffff",
        on: ["badge_bg", "#0f141a"],
        when: (s) => s.trigger === "hover",
      }),
    ],
  },
  "hover-card": { faces: [], panel: () => "picture", words: [] },
  "price-list": {
    faces: ["list_bg", "item_bg"],
    pointed: "item_bg_hover",
    words: [
      line("titles", "title", 1.1, {
        said: "items",
        bold: true,
        hover: "title_color_hover",
        tag: ["title_tag", "span"],
      }),
      line("prices", "price", 1.1, {
        said: "items",
        bold: true,
        hover: "price_color_hover",
        always: "link",
      }),
      line("descriptions", "desc", 0.95, { said: "items", hover: "desc_color_hover" }),
    ],
  },
};

function line(what: string, name: string, size: number, more: Partial<Words> = {}): Words {
  return {
    what,
    said: name,
    color: `${name}_color`,
    type: `${name}_typography`,
    size,
    ...more,
  };
}
function boxWords(): readonly Words[] {
  return [
    line("title", "title", 1.25, {
      bold: true,
      hover: "title_color_hover",
      tag: ["title_tag", "h3"],
    }),
    line("description", "desc", 1, { said: "description", hover: "desc_color_hover" }),
  ];
}
/** Words on the widget's accent, unless they have a background (`back`) of their own. */
function accented(
  what: string,
  name: string,
  size: number,
  back: string,
  more: Partial<Words>,
): readonly Words[] {
  const base = line(what, name, size, { ...more, always: "onAccent" });
  const wanted = (s: Settings) => more.when?.(s) !== false;
  return [
    { ...base, on: [back, "accent"], when: (s) => wanted(s) && (Boolean(s[back]) || !s.accent) },
    { ...base, on: ["accent", "accent"], when: (s) => wanted(s) && !s[back] && Boolean(s.accent) },
  ];
}
function hasFeatured(s: Settings): boolean {
  return Array.isArray(s.plans) && s.plans.some((p: Settings) => p.featured === "yes");
}
function priced(s: Settings): boolean {
  return s.mode !== "content";
}
function tracked(s: Settings): boolean {
  return typeof s.current === "number" && s.current > 0;
}

interface Around {
  /** Every colour the element may stand on: a gradient has two. */
  readonly behind: readonly Rgb[];
  readonly words: unknown;
  readonly headings: unknown;
  readonly links: unknown;
  /** Whether any of these is the page's own choice, not the theme's (whose pairs already hold). */
  readonly changed: boolean;
}

/** The background `value` over what is behind it. */
function onBackground(
  value: unknown,
  around: Around,
  colors: ElementsForAccessibility["colors"],
  /** How much of it shows: 1 is all of it. */
  opacity = 1,
): Around {
  if (!isObj(value)) return around;
  const gradient = value.type === "gradient";
  const names = gradient ? ["grad_color", "grad_color_b"] : ["color"];
  const own = names.flatMap((n) => {
    const c = rgba(value[n], colors);
    return c === undefined ? [] : [c];
  });
  if (own.length === 0) return around;
  // A gradient with one colour fades to nothing: words at that end stand on what is behind.
  if (own.length < names.length) own.push([0, 0, 0, 0]);
  return {
    ...around,
    behind: own.flatMap((c) =>
      around.behind.map((b) => over([c[0], c[1], c[2], c[3] * opacity], b)),
    ),
    changed: true,
  };
}

/**
 * The colour laid over a section's, column's or box's background, under its
 * words, as see-through as it is set. One that is a picture, or is mixed
 * with what is under it, can't be measured.
 */
function underOverlay(s: Settings, around: Around, colors: ElementsForAccessibility["colors"]) {
  const { overlay } = s;
  const blend = text(s.overlay_blend);
  if (!isObj(overlay) || isObj(overlay.image) || (blend !== "" && blend !== "normal"))
    return around;
  const size = isObj(s.overlay_opacity) ? s.overlay_opacity.size : undefined;
  const opacity = typeof size === "number" ? Math.max(0, Math.min(1, size)) : 1;
  return onBackground(overlay, around, colors, opacity);
}

export function checkElementsAccessibility(
  input: ElementsForAccessibility,
): readonly ElementFinding[] {
  const { colors, baseSize } = input;
  const ground = input.ground ?? {
    background: "page",
    text: "text",
    heading: "heading",
    link: "link",
  };
  const out: ElementFinding[] = [];
  const role = (name: string): Rgba => rgba(colors[name] ?? name, {}) ?? [0, 0, 0, 1];
  const page = role(ground.background);

  const visit = (
    element: PageElement,
    path: readonly (string | number)[],
    outside: Around,
  ): void => {
    // Hidden on the live site: checked when it is shown there.
    if (element.settings._draft === "yes") return;
    const s = filled(element);
    const name = widgetNameOf(element);
    const called = ALL_WIDGETS[name]?.title ?? name;
    const found = new Set<string>();
    const add = (
      severity: ElementFinding["severity"],
      code: string,
      setting: string,
      what: string,
      message: string,
    ) => {
      if (found.has(`${code}/${what}`)) return;
      found.add(`${code}/${what}`);
      out.push({
        severity,
        code,
        elementId: element.id,
        path: [...path, "settings", setting],
        what,
        message: `${called}: ${message}`,
      });
    };

    /** Words of a colour on each background behind them. */
    const readable = (
      what: string,
      setting: string,
      color: Rgba,
      behind: readonly Rgb[],
      px: number,
      bold: boolean,
    ) => {
      const large = px >= LARGE_PX || (bold && px >= LARGE_BOLD_PX);
      const need = large ? 3 : MIN_TEXT_CONTRAST;
      const worst = Math.min(...behind.map((b) => ratio(over(color, b), b)));
      if (worst < need) {
        add(
          "serious",
          what === "links" ? "builder_link_contrast" : "builder_text_contrast",
          setting,
          what,
          `its ${what} have a contrast of ${shown(worst)} with what they stand on; WCAG 1.4.3 needs ${String(need)}:1${large ? " for large text" : ""}. Choose a darker or lighter colour or background.`,
        );
      }
    };
    const smallest = (what: string, setting: string, list: readonly number[]) => {
      const least = Math.min(...list);
      if (least < MIN_PX) {
        add(
          "minor",
          "builder_text_small",
          setting,
          what,
          `its ${what} are drawn ${String(Math.round(least * 10) / 10)} pixels tall, hard to read for many people. Use at least ${String(MIN_PX)} pixels.`,
        );
      }
    };

    if (element.elType !== "widget") {
      const here = underOverlay(s, onBackground(s.background, outside, colors), colors);
      const inside: Around = {
        ...here,
        words: text(s.text_color) || here.words,
        headings: text(s.heading_color) || here.headings,
        links: text(s.link_color) || here.links,
        changed:
          here.changed ||
          Boolean(text(s.text_color) || text(s.heading_color) || text(s.link_color)),
      };
      element.elements.forEach((e, i) => {
        visit(e, [...path, "elements", i], inside);
      });
      return;
    }

    const around = onBackground(s._background, outside, colors);
    const behind = around.behind;
    /** The first colour that is set and can be read, from the element outwards. */
    const color = (fallback: string, ...values: readonly unknown[]): Rgba =>
      values.map((v) => rgba(v, colors)).find((c) => c !== undefined) ?? role(fallback);
    const set = (...values: readonly unknown[]) =>
      around.changed || values.some((v) => text(v) !== "");

    const spec = Object.hasOwn(WORDS, name) ? WORDS[name] : undefined;
    if (spec) {
      const face = (value: unknown, on: Around): Around =>
        onBackground(typeof value === "string" ? { color: value } : value, on, colors);
      let here = around;
      const flat = (color: string): readonly Rgb[] => [
        over(role(color), over(page, [255, 255, 255])),
      ];
      const panel = spec.panel?.(s);
      if (panel === "picture") return;
      // A panel's back and words are a pair the theme already checks.
      if (panel) here = { ...here, behind: flat(panel[0]), changed: false };
      for (const setting of spec.faces) here = face(s[setting], here);
      const pointedAt = spec.pointed === undefined ? here : face(s[spec.pointed], here);
      for (const w of spec.words) {
        const said = s[w.said];
        if ((Array.isArray(said) ? said.length === 0 : text(said) === "") || w.when?.(s) === false)
          continue;
        const usual = w.size > 5 ? w.size : baseSize * w.size;
        const type = w.type === undefined ? undefined : s[w.type];
        const px = sizes(type, usual, baseSize);
        const bold = isBold(type, w.bold === true);
        const isHeading = w.tag !== undefined && (text(s[w.tag[0]]) || w.tag[1]) in HEADING_SIZES;
        const usualRole =
          w.always ??
          (panel ? (isHeading ? "heading" : panel[1]) : isHeading ? ground.heading : ground.text);
        const round =
          w.always !== undefined || panel ? "" : isHeading ? around.headings : around.words;
        const under = (on: Around): Around => {
          if (w.on === undefined) return on;
          const own = face(s[w.on[0]], on);
          if (own !== on || w.on[1] === "") return own;
          return { ...on, behind: flat(w.on[1]) };
        };
        const at = under(here);
        const words = color(usualRole, s[w.color], w.also && s[w.also], round);
        // On the theme's own pair nothing has changed, whatever is round it.
        const themed = w.on !== undefined && w.on[1] !== "" && face(s[w.on[0]], here) === here;
        const chosen = text(s[w.color]) !== "" || (w.also !== undefined && text(s[w.also]) !== "");
        if (chosen || (at.changed && !themed))
          readable(w.what, w.color, words, at.behind, Math.min(...px), bold);
        const list = w.each ? s[w.each[0]] : undefined;
        for (const e of Array.isArray(list) ? (list as readonly Settings[]) : []) {
          if (!w.each) break;
          const own = text(e[w.each[1]]);
          const back = w.each[2] === undefined ? "" : text(e[w.each[2]]);
          if (own === "" && back === "") continue;
          // The widget's own colour for these words, when set, is the one they take.
          const seen = chosen || own === "" ? words : color(usualRole, own);
          const stood = back === "" ? at : face(back, at);
          readable(w.what, w.each[0], seen, stood.behind, Math.min(...px), bold);
        }
        const hover = w.hover === undefined ? "" : text(s[w.hover]);
        const pointedBack = under(pointedAt);
        const pointedOn = w.onHover === undefined ? pointedBack : face(s[w.onHover], pointedBack);
        if (hover !== "" || pointedOn !== pointedBack || (pointedAt !== here && !themed))
          readable(
            `${w.what} when pointed at`,
            hover === "" ? (spec.pointed ?? w.color) : (w.hover ?? w.color),
            hover === "" ? words : color(usualRole, hover),
            pointedOn.behind,
            Math.min(...px),
            bold,
          );
        smallest(w.what, w.type ?? w.color, px);
      }
      return;
    }

    switch (name) {
      case "heading": {
        const usual = baseSize * (HEADING_SIZES[text(s.tag) || "h2"] ?? 1);
        const px = sizes(s.title_typography, usual, baseSize);
        const isHeading = text(s.tag) in HEADING_SIZES || text(s.tag) === "";
        const bold = isBold(s.title_typography, isHeading);
        const inherited = isHeading ? around.headings : around.words;
        const usualColor = isHeading ? ground.heading : ground.text;
        if (set(s.title_color)) {
          readable(
            "words",
            "title_color",
            color(usualColor, s.title_color, inherited),
            behind,
            Math.min(...px),
            bold,
          );
        }
        if (text(s.title_color_hover) !== "") {
          readable(
            "words when pointed at",
            "title_color_hover",
            color(usualColor, s.title_color_hover),
            behind,
            Math.min(...px),
            bold,
          );
        }
        smallest("words", "title_typography", px);
        return;
      }
      case "text-editor": {
        const px = sizes(s.text_typography, baseSize, baseSize);
        const bold = isBold(s.text_typography, false);
        if (set(s.text_color)) {
          readable(
            "words",
            "text_color",
            color(ground.text, s.text_color, around.words),
            behind,
            Math.min(...px),
            bold,
          );
        }
        if (JSON.stringify(s.editor ?? "").includes('"link"') && set(s.link_color)) {
          readable(
            "links",
            "link_color",
            color(ground.link, s.link_color, around.links),
            behind,
            Math.min(...px),
            bold,
          );
        }
        smallest("words", "text_typography", px);
        return;
      }
      case "icon-list": {
        const px = sizes(s.text_typography, baseSize, baseSize);
        const items = Array.isArray(s.items) ? (s.items as readonly Settings[]) : [];
        for (const item of items) {
          if (set(s.text_color, item.text_color)) {
            readable(
              "words",
              "text_color",
              color(ground.text, item.text_color, s.text_color, around.words),
              behind,
              Math.min(...px),
              isBold(s.text_typography, false),
            );
          }
        }
        smallest("words", "text_typography", px);
        return;
      }
      case "button-group": {
        const buttons = Array.isArray(s.buttons) ? (s.buttons as readonly Settings[]) : [];
        const shared = isObj(s.btn_bg) ? s.btn_bg : {};
        const hoverShared = isObj(s.btn_hover_bg) ? s.btn_hover_bg : {};
        for (const button of buttons) {
          const style = text(button.variant) || "primary";
          const type = s[`${style}_typography`] ?? s.btn_text_typography;
          const px = sizes(type, BUTTON_PX, baseSize);
          const [usualWords, usualBehind]: readonly [string, string | undefined] =
            style === "secondary"
              ? ["link", "surface"]
              : style === "primary"
                ? ["onAccent", "accent"]
                : [ground.link, undefined];
          const custom = [
            button.o_color,
            button.o_bg,
            s[`${style}_color`],
            s[`${style}_bg`],
            s.btn_text_color,
            shared.color,
          ];
          const face = (...values: readonly unknown[]): readonly Rgb[] => {
            const own =
              values.map((v) => rgba(v, colors)).find((c) => c !== undefined) ??
              (usualBehind === undefined ? undefined : role(usualBehind));
            return own === undefined ? behind : behind.map((b) => over(own, b));
          };
          const words = color(usualWords, button.o_color, s[`${style}_color`], s.btn_text_color);
          const back = face(button.o_bg, s[`${style}_bg`], shared.color);
          if (custom.some((v) => text(v) !== "") || (usualBehind === undefined && around.changed)) {
            readable("words", `${style}_color`, words, back, Math.min(...px), isBold(type, false));
          }
          const hover = [
            button.o_color_hover,
            button.o_bg_hover,
            s[`${style}_color_hover`],
            s[`${style}_bg_hover`],
            s.btn_hover_color,
            hoverShared.color,
          ];
          if (hover.some((v) => text(v) !== "")) {
            const pointed = [button.o_color_hover, s[`${style}_color_hover`], s.btn_hover_color]
              .map((v) => rgba(v, colors))
              .find((c) => c !== undefined);
            const backs = [button.o_bg_hover, s[`${style}_bg_hover`], hoverShared.color]
              .map((v) => rgba(v, colors))
              .find((c) => c !== undefined);
            readable(
              "words when pointed at",
              `${style}_color_hover`,
              pointed ?? words,
              backs === undefined ? back : behind.map((b) => over(backs, b)),
              Math.min(...px),
              isBold(type, false),
            );
          }
          smallest("words", "btn_text_typography", px);
        }
        return;
      }
      case "search-form": {
        if (text(s.label_color) !== "" || around.changed) {
          readable(
            "label",
            "label_color",
            color(ground.text, s.label_color, around.words),
            behind,
            Math.min(...sizes(s.label_typography, baseSize, baseSize)),
            true,
          );
        }
        const box = rgba(s.input_bg, colors);
        const inside =
          box === undefined
            ? [over(role("inputBackground"), over(page, [255, 255, 255]))]
            : behind.map((b) => over(box, b));
        if (box !== undefined || text(s.input_color) !== "") {
          readable(
            "typed words",
            "input_color",
            color("text", s.input_color),
            inside,
            Math.min(...sizes(s.input_typography, baseSize, baseSize)),
            false,
          );
        }
        smallest("typed words", "input_typography", sizes(s.input_typography, baseSize, baseSize));
        return;
      }
      default: {
        if (ALL_WIDGETS[name]?.categories.includes("oculus") !== true || !set(s.text_color)) return;
        // Oculus's own: words, links in the theme's colour, and a form's boxes.
        readable(
          "words",
          "text_color",
          color(ground.text, s.text_color, around.words),
          behind,
          baseSize,
          false,
        );
        if (name !== "site-form" && name !== "site-logo") {
          readable(
            "links",
            "_background",
            color(ground.link, around.links),
            behind,
            baseSize,
            false,
          );
        } else if (name === "site-form") {
          const worst = Math.min(...behind.map((b) => ratio(over(role("inputBorder"), b), b)));
          if (worst < MIN_UI_CONTRAST) {
            add(
              "serious",
              "builder_control_contrast",
              "_background",
              "boxes",
              `the edges of its boxes to type in have a contrast of ${shown(worst)} with the background; WCAG 1.4.11 needs ${String(MIN_UI_CONTRAST)}:1. Choose the page's or a panel's background.`,
            );
          }
        }
      }
    }
  };

  const start: Around = {
    behind: [over(page, [255, 255, 255])],
    words: "",
    headings: "",
    links: "",
    changed: false,
  };
  input.elements.forEach((e, i) => {
    visit(e, [i], start);
  });
  return out;
}
