/** Blueprint's tabs, turning boxes, tooltips, hours, tables and bars with no script (T-200c): what its own answers can't show. */
import { describe, expect, it } from "vitest";
import { checkElementsAccessibility } from "./accessibility.js";
import { elementBlocks } from "./blocks.js";
import { drawBlueprint, type DrawSite } from "./draw.js";
import { csvRows } from "./draw-pressed.js";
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
const home = { link: { type: "home" } };
const away = { link: { type: "url", url: "https://example.org/a" }, external: true };
const hidden = { link: { type: "record", recordId: "0b4d3c1e-5a6f-4e2d-9c8b-7a6f5e4d3c2b" } };
const NAMES = [
  "tabs",
  "flip-box",
  "tooltip",
  "business-hours",
  "data-table",
  "progress-tracker",
  "notification-bar",
] as const;

describe("widgets that are pressed, pointed at and scrolled, with no script (T-200c)", () => {
  it("escapes everything typed, with no inline style or script", () => {
    const all: readonly (readonly [string, Settings])[] = [
      ["tabs", { tabs: [{ _id: "a", title: HOSTILE }] }],
      [
        "flip-box",
        {
          front_title: HOSTILE,
          front_desc: HOSTILE,
          back_title: HOSTILE,
          back_desc: HOSTILE,
          button_text: HOSTILE,
          link: home,
        },
      ],
      ["tooltip", { text: HOSTILE, before: HOSTILE, after: HOSTILE }],
      ["tooltip", { trigger_type: "icon", icon_label: HOSTILE }],
      [
        "business-hours",
        {
          title: HOSTILE,
          closed_text: HOSTILE,
          rows: [
            { _id: "a", day: HOSTILE, hours: HOSTILE },
            { _id: "b", day: "Sunday", closed: "yes" },
          ],
        },
      ],
      [
        "data-table",
        { caption: HOSTILE, header: HOSTILE, rows: [{ _id: "a", cells: `${HOSTILE} www.a.b"c` }] },
      ],
      ["notification-bar", { text: HOSTILE, button_text: HOSTILE, link: home }],
    ];
    for (const [name, settings] of all) {
      const html = draw(name, settings);
      expect(html, name).toContain("&lt;img src=x");
      expect(html, name).not.toContain("<img src=x");
      expect(html, name).not.toMatch(/ style=|<script/);
    }
  });

  it("gives each tab a choice, the first one made, and a panel in the same place", () => {
    const html = draw("tabs", {
      tabs: [
        { _id: "a", title: "One", content: words },
        { _id: "b", title: "", content: words },
      ],
    });
    expect(html.match(/<input type="radio"[^>]* name="bpb-tabs-w1"/g)).toHaveLength(2);
    expect(html.match(/ checked>/g)).toHaveLength(1);
    expect(html.match(/class="bpb-tabs__panel /g)).toHaveLength(2);
    expect(html).toContain('role="radiogroup" aria-label="Tabs"');
    expect(html).toContain(">Item 2</span>");
    const css = blueprintBaseCss({ asset: (n) => n });
    // As many as a list can have entries: none is ever left without its panel.
    expect(css).toContain(">:nth-child(50)>:checked)>.bpb-tabs__panels>:nth-child(50)");
  });

  it("opens a tooltip with the browser's own popover, by its id", () => {
    const html = draw("tooltip", { content: words, placement: "left-end" });
    expect(html).toContain('popovertarget="bpb-tip-w1"');
    expect(html).toContain('id="bpb-tip-w1" popover="auto"><p>1 blocks</p>');
    expect(html).toContain("bpb-tooltip--left-end");
    // What it says to begin with is there too.
    expect(draw("tooltip", {})).toContain("<p>1 blocks</p>");
    expect(draw("tooltip", { trigger_type: "icon", icon_label: "" })).toContain(
      'aria-label="More information"',
    );
    expect(draw("tooltip", { text: " " })).not.toContain("popover");
  });

  it("turns a box from the keyboard, and has no button that leads nowhere", () => {
    expect(draw("flip-box", { link: home })).not.toContain("tabindex");
    const nowhere = draw("flip-box", { link: hidden });
    expect(nowhere).toContain('tabindex="0"');
    expect(nowhere).not.toContain("bpb-button");
    const whole = draw("flip-box", { link: away, link_scope: "box" });
    expect(whole.match(/<a /g)).toHaveLength(1);
    expect(whole).toContain("(new tab)");
    expect(draw("notification-bar", { link: hidden })).not.toContain("bpb-nbar__button");
  });

  it("reads comma-separated values as a spreadsheet writes them", () => {
    expect(csvRows('\uFEFFa,b\r\n"x, y","say ""hi"""\r\n\r\n"two\nlines",', ",")).toEqual([
      ["a", "b"],
      ["x, y", 'say "hi"'],
      ["two\nlines", ""],
    ]);
    expect(csvRows("a;b", ";")).toEqual([["a", "b"]]);
    expect(csvRows("", ",")).toEqual([]);
    expect(csvRows('"never closed, on', ",")).toEqual([["never closed, on"]]);
  });

  it("evens out a table's rows, lines up its figures and links its addresses", () => {
    const table = (s: Settings) => draw("data-table", s);
    const rows = [
      { _id: "a", cells: "Ana (ana@example.org) | $1,200 | extra" },
      { _id: "b", cells: "https://example.org/a?b=1&c=2. | 5%" },
    ];
    const html = table({ header: "Who | Paid", rows, row_headers: "yes" });
    expect(html.match(/<t[dh]/g)).toHaveLength(10); // Three columns of three rows, and <thead>.
    expect(html).toContain('<a href="mailto:ana@example.org">ana@example.org</a>)');
    expect(html).toContain(
      '<a href="https://example.org/a?b=1&amp;c=2">https://example.org/a?b=1&amp;c=2</a>.',
    );
    expect(html).toContain('<td class="bpb-dtable__num">5%</td>');
    expect(html).toContain('<th scope="row">');
    expect(table({ header: "Who", rows, autolink: "" })).not.toContain("<a ");
    expect(table({ rows: [{ _id: "a", cells: "javascript:alert(1)" }] })).not.toContain("<a ");
    const last = table({ header: "", rows, footer_row: "yes" });
    expect(last).toContain("<tfoot>");
    expect(table({ header: "", rows: [] })).not.toContain("<table");
  });

  it("follows the page as it scrolls, and is a still sample in the editor", () => {
    expect(draw("progress-tracker", {})).toContain("bpb-ptrack--top bpb-ptrack--fixed");
    expect(draw("progress-tracker", { position: "inline" })).not.toContain("bpb-ptrack--fixed");
    const sample = draw("progress-tracker", { type: "ring" }, { editor: true });
    expect(sample).toContain("bpb-ptrack--editor bpb-p--45");
    expect(sample).not.toContain("bpb-ptrack--fixed");
  });

  it("writes only whole rules: one that isn't would undo every rule after it", () => {
    const css = blueprintBaseCss({ asset: (n) => n });
    for (const rule of css.split("\n")) {
      const count = (c: string) => rule.split(c).length;
      expect([count("{"), count("(")], rule).toEqual([count("}"), count(")")]);
    }
  });

  it("tells the site's rules which words, headings and links it uses", () => {
    const blocks = (name: string, settings: Settings) =>
      elementBlocks([widget(name, settings)]).map((b) => b.block.type);
    expect(blocks("tabs", { tabs: [{ _id: "a", content: words }] })).toEqual(["richtext"]);
    expect(blocks("flip-box", { link: home })).toEqual(["heading", "heading", "links"]);
    expect(blocks("tooltip", { content: words })).toEqual(["richtext"]);
    expect(blocks("business-hours", { title: "Hours" })).toEqual(["heading"]);
    expect(blocks("notification-bar", { link: home })).toEqual(["links"]);
  });

  it("checks the colours of words, on what they stand on", () => {
    for (const name of NAMES) expect(found(name, { caption: "A" }), name).toEqual([]);
    expect(found("tabs", { tab_bg_active: { color: "#0b5394" } })).toEqual([
      "builder_text_contrast: chosen tab",
    ]);
    expect(found("flip-box", { back_bg: { color: "#eeeeee" } })).toEqual([
      "builder_text_contrast: back's title",
      "builder_text_contrast: back's words",
    ]);
    expect(found("tooltip", { tip_bg: "#eeeeee" })).toEqual(["builder_text_contrast: explanation"]);
    const row = { _id: "a", day: "Monday", hours: "9 to 5" };
    expect(found("business-hours", { rows: [{ ...row, bg: "#111111" }] })).toEqual([
      "builder_text_contrast: days",
      "builder_text_contrast: times",
    ]);
    expect(
      found("business-hours", { rows: [{ ...row, bg: "#111111", color: "#ffffff" }] }),
    ).toEqual([]);
    expect(found("data-table", { hover_bg: "#111111" })).toEqual([
      "builder_text_contrast: cells when pointed at",
    ]);
    expect(found("notification-bar", { bar_bg: { color: "#eeeeee" } })).toEqual([
      "builder_text_contrast: message",
    ]);
  });

  it("keeps an address whole when it ends with a bracket of its own (S-1893)", () => {
    const cell = (words: string) => draw("data-table", { rows: [{ _id: "a", cells: words }] });
    const bay = "https://example.org/wiki/Bay_(Texas)";
    expect(cell(bay)).toContain(`<a href="${bay}">${bay}</a>`);
    expect(cell(`(see ${bay}).`)).toContain(`<a href="${bay}">${bay}</a>).`);
    expect(cell("(https://example.org/a)")).toContain('<a href="https://example.org/a">');
  });

  it("leaves no empty bar for a notice that is only a button leading nowhere (S-1899)", () => {
    expect(draw("notification-bar", { text: "", button_text: "Go", link: hidden })).toBe("");
    expect(draw("notification-bar", { text: "", button_text: "Go", link: home })).toContain("<a ");
  });
});
