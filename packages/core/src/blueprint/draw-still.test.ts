/** Blueprint's widgets that need a script there and none here (T-200c): what its own answers can't show. */
import { describe, expect, it } from "vitest";
import { checkElementsAccessibility } from "./accessibility.js";
import { elementBlocks } from "./blocks.js";
import { checkBlueprintPage } from "./check.js";
import { drawBlueprint, type DrawSite } from "./draw.js";
import { figure } from "./draw-still.js";
import { blueprintBaseCss } from "./site-css.js";
import type { PageElement, Settings } from "./types.js";

const site: DrawSite = {
  editor: false,
  link: (l) => (l.type === "home" ? "/" : l.type === "url" ? l.url : undefined),
  picture: () => ({ src: "/p.jpg", alt: "Its own words" }),
  richText: (blocks) => `<p>${String(blocks.length)} blocks</p>`,
  name: "Site",
  year: 2026,
  search: { action: "/search", name: "q", value: "" },
  own: () => undefined,
  words: {
    newTab: "(new tab)",
    search: "Search",
    link: "Link",
    addButtons: "",
    finished: "Done:",
    currentStep: "Now:",
    rated: (rating, most) => `${rating} of ${most}`,
    onNetwork: (name, network) => `${name} on ${network}`,
    email: "Email",
    phone: "Phone",
    website: "Website",
    originalPrice: "Original price:",
    salePrice: "Sale price:",
    notIncluded: "(not included)",
    included: "Included",
    leftOut: "Not included",
    comparison: "Comparison table",
    outOf: (score, most) => `${score} out of ${most}`,
    time: "Time",
    cost: "Cost",
    hours: (count) => `${count} hr`,
    minutes: (count) => `${count} min`,
    progress: "Progress",
    ofMost: (most) => `of ${most}`,
    valueOf: (value, most, percent) => `${value} of ${most} (${percent}%)`,
    item: (number) => `Item ${number}`,
    tabs: "Tabs",
    table: "Table",
    announcement: "Announcement",
    moreInformation: "More information",
    timeline: "Timeline",
    choose: "Choose what to show",
    readMore: "Read more",
    readLess: "Read less",
    compare: "Compare before and after images",
    beforeShown: (percent) => `${percent}% of the before image shown`,
    previous: "Previous",
    pause: "Pause",
    play: "Play",
    next: "Next",
    slideOf: (number, total) => `${number} of ${total}`,
    slides: "Slides",
    contents: "Table of Contents",
    shareOn: (network) => `Share on ${network}`,
    picture: "Picture",
    home: "Home",
    breadcrumbs: "Breadcrumbs",
    siteName: "Site name",
    thisPage: "This page",
    noPages: "No pages",
    noContents: "No contents",
    noFigures: "No figures",
    chart: (what) => `Chart: ${what}`,
    figures: "The figures",
    other: "Other",
    backToTop: "Back to top",
    widget: (name) => name,
  },
};
const widget = (widgetType: string, settings: Settings): PageElement => ({
  id: "w1",
  elType: "widget",
  widgetType,
  settings,
});
const draw = (widgetType: string, settings: Settings, over: Partial<DrawSite> = {}) =>
  drawBlueprint([widget(widgetType, settings)], { ...site, ...over });
const HOSTILE = `<img src=x onerror=alert(1)>"'`;

const colors = {
  page: "#ffffff",
  surface: "#f4f4f4",
  text: "#222222",
  heading: "#111111",
  muted: "#555555",
  link: "#0b5394",
  accent: "#1f4d3f",
  onAccent: "#ffffff",
};
const found = (widgetType: string, settings: Settings) =>
  checkElementsAccessibility({
    elements: [widget(widgetType, settings)],
    colors,
    baseSize: 16,
  }).map((f) => `${f.code}: ${f.what}`);

const words = [{ type: "paragraph", runs: [{ text: "Go" }] }];
const NAMES = [
  "accordion",
  "toggle",
  "alert",
  "progress-bar",
  "progress-ring",
  "counter",
  "stats-grid",
] as const;

describe("widgets that open, count and fill, with no script (T-200c)", () => {
  it("escapes everything typed, with no inline style or script", () => {
    const all: Readonly<Record<(typeof NAMES)[number], Settings>> = {
      accordion: { items: [{ _id: "a", title: HOSTILE }] },
      toggle: { items: [{ _id: "a", title: HOSTILE }] },
      alert: { title: HOSTILE, description: HOSTILE },
      "progress-bar": { title: HOSTILE, inner_text: HOSTILE, label: HOSTILE },
      "progress-ring": {
        title: HOSTILE,
        center: "value",
        prefix: HOSTILE,
        suffix: HOSTILE,
        sublabel: HOSTILE,
        description: HOSTILE,
      },
      counter: { title: HOSTILE, prefix: HOSTILE, suffix: HOSTILE },
      "stats-grid": {
        items: [
          { _id: "a", label: HOSTILE, description: HOSTILE, prefix: HOSTILE, suffix: HOSTILE },
        ],
      },
    };
    for (const name of NAMES) {
      const html = draw(name, all[name]);
      expect(html, name).toContain("&lt;img src=x");
      expect(html, name).not.toContain("<img src=x");
      expect(html, name).not.toMatch(/ style=|<script|<button/);
    }
  });

  it("opens one answer at a time unless many may be open", () => {
    const items = [
      { _id: "a", title: "When?", content: words },
      { _id: "b", title: "", content: words },
    ];
    const one = draw("accordion", { items });
    expect(one.match(/<details[^>]* name="bpb-acc-w1"/g)).toHaveLength(2);
    expect(one.match(/<details[^>]* open>/g)).toHaveLength(1);
    expect(one).toContain(">Item 2</div>");
    const many = draw("toggle", { items });
    expect(many).not.toMatch(/ name=| open>/);
    expect(draw("accordion", { items: [] })).not.toContain("bpb-accordion");
  });

  it("writes numbers with their thousands apart, rounded as they read", () => {
    expect(figure(1234567.891, 2)).toBe("1,234,567.89");
    expect(figure(1234.5, 1, "dot")).toBe("1.234,5");
    expect(figure(1.005, 2)).toBe("1.01");
    expect(figure(-0.4, 0)).toBe("0");
    expect(figure(-1234, 0, "apostrophe")).toBe("-1'234");
    expect(figure(999, 0)).toBe("999");
    expect(figure(1e21, 2)).not.toContain("NaN");
  });

  it("takes a figure in the millions, but no size that large", () => {
    const issues = (name: string, settings: Settings) => {
      const checked = checkBlueprintPage({
        v: 1,
        elements: [
          { id: "b1", elType: "container", settings: {}, elements: [widget(name, settings)] },
        ],
      });
      return checked.ok ? 0 : checked.issues.length;
    };
    expect(issues("counter", { end: 48_000_000 })).toBe(0);
    expect(issues("progress-ring", { value: 250_000, max: 1_000_000 })).toBe(0);
    expect(issues("stats-grid", { items: [{ _id: "a", number: 48_000 }] })).toBe(0);
    expect(issues("counter", { end: 1e13 })).toBe(1);
    expect(issues("counter", { _z_index: 48_000_000 })).toBe(1);
  });

  it("keeps a bar and a ring between nothing and full, and says how full", () => {
    const bar = draw("progress-bar", { title: "", percent: { size: 250, unit: "%" } });
    expect(bar).toContain("bpb-p--100");
    expect(bar).toContain('aria-valuenow="100"');
    expect(bar).toContain('aria-label="Progress"');
    const ring = draw("progress-ring", { value: 3600, max: 5000, center: "value", prefix: "$" });
    expect(ring).toContain("bpb-p--72");
    expect(ring).toContain('aria-valuetext="3,600 of 5,000 (72%)"');
    expect(ring).toContain("of $5,000");
    expect(draw("progress-ring", { value: 0 })).toContain('visibility="hidden"');
    expect(draw("progress-ring", { value: 5, max: 0 })).toContain("bpb-p--5");
    expect(draw("progress-ring", { title: "" })).toContain('aria-label="Progress"');
  });

  it("says a message's title is its name, and draws none with nothing to say", () => {
    expect(draw("alert", { title: "Closed", description: "" })).toMatch(
      /role="region" aria-labelledby="bpb-alert-w1-title"/,
    );
    expect(draw("alert", { title: "Closed", aria_role: "alert" })).toContain('role="alert"');
    expect(draw("alert", { title: " ", description: "Back soon" })).not.toContain("role=");
    expect(draw("alert", { title: "", description: "" })).not.toContain("bpb-alert");
  });

  it("tells the site's rules which words and headings it uses", () => {
    const blocks = (name: string, settings: Settings) =>
      elementBlocks([widget(name, settings)]).map((b) => b.block.type);
    const items = [{ _id: "a", title: "When?", content: words }];
    expect(blocks("accordion", { items })).toEqual(["richtext"]);
    expect(blocks("toggle", { items, title_tag: "h3" })).toEqual(["heading", "richtext"]);
    expect(blocks("alert", { title_tag: "h2" })).toEqual(["heading"]);
    expect(blocks("progress-ring", {})).toEqual(["heading"]);
    expect(blocks("counter", {})).toEqual([]);
  });

  it("checks the colours of words, on what they stand on", () => {
    for (const name of NAMES) expect(found(name, {}), name).toEqual([]);
    for (const type of ["info", "success", "warning", "danger"]) {
      // Set, so checked: each kind's own pair can be read.
      expect(found("alert", { type, desc_color: "#1c2321", title_color: "#1c2321" })).toEqual([]);
      expect(found("progress-bar", { type, inner_color: "#ffffff" }), type).toEqual([]);
    }
    expect(found("alert", { bg_color: "#111111" })).toEqual([
      "builder_text_contrast: title",
      "builder_text_contrast: description",
    ]);
    expect(found("accordion", { title_bg_open: { color: "#111111" } })).toEqual([
      "builder_text_contrast: open item's title",
    ]);
    expect(found("progress-bar", { bar_color: "#eeeeee" })).toEqual([
      "builder_text_contrast: words on the bar",
    ]);
    expect(found("stats-grid", { items: [{ _id: "a", number: 5, color: "#eeeeee" }] })).toEqual([
      "builder_text_contrast: numbers",
    ]);
    expect(found("counter", { box_bg: { color: "#0b5394" } })).toContain(
      "builder_text_contrast: number",
    );
  });

  it("has a style for every class it draws", () => {
    const css = blueprintBaseCss({ asset: (n) => n });
    const ring = draw("progress-ring", {
      center: "value",
      sublabel: "of goal",
      description: "One",
    });
    for (const [, name = ""] of ring.matchAll(/class="(bpb-ring[a-z_-]*)/g))
      if (name !== "bpb-ring__num") expect(css, name).toContain(`.${name}{`);
  });

  it("has a readable pair for every kind of message and bar", () => {
    const css = blueprintBaseCss({ asset: (n) => n });
    expect(css).toContain(".bpb-progress{--bpb-progress:calc(var(--bpb-p)*1%)");
    for (const color of ["#2563a8", "#1f7a45", "#a15c00", "#b32d2e"])
      expect(css).toContain(`--bpb-progress-color:${color}`);
  });
});
