/** Blueprint's chart, words on a curve and link back to the top (T-200e): what its own answers can't show. */
import { describe, expect, it } from "vitest";
import { checkElementsAccessibility } from "./accessibility.js";
import { drawBlueprint, type DrawSite } from "./draw.js";
import { blueprintCss } from "./css.js";
import { chartData, ticksOf } from "./draw-chart.js";
import { blueprintBaseCss } from "./site-css.js";
import type { PageElement, Settings } from "./types.js";

const site: DrawSite = {
  editor: false,
  link: (l) => (l.type === "home" ? "/" : undefined),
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

const chart = (settings: Settings, over: Partial<DrawSite> = {}) => draw("chart", settings, over);
const sets = (...values: string[]) =>
  values.map((v, i) => ({ _id: `d${String(i)}`, label: `Set ${String(i + 1)}`, values: v }));
/** The drawing for a wide place alone. */
const wideOf = (html: string) =>
  html.slice(html.indexOf("bpb-chart__wide"), html.indexOf("bpb-chart__narrow"));
const count = (html: string, what: string) => html.split(what).length - 1;

describe("a chart the server draws (T-200e)", () => {
  it("escapes everything typed", () => {
    for (const type of ["bar", "horizontalBar", "line", "pie"]) {
      const html = chart({
        type,
        labels: `${HOSTILE}, B`,
        datasets: [{ _id: "a", label: HOSTILE, values: "1, 2" }],
        title: HOSTILE,
        aria_label: HOSTILE,
        x_title: HOSTILE,
        y_title: HOSTILE,
        value_prefix: HOSTILE,
        show_table: "yes",
      });
      expect(html, type).toContain("&lt;img src=x");
      expect(html, type).not.toContain("<img src=x");
      expect(html, type).not.toMatch(/ style=|<script|NaN|undefined|Infinity/);
    }
  });

  it("reads figures as they are typed, a gap as a gap", () => {
    const { labels, sets: read } = chartData({
      labels: "1900, 1910, 1920, 1930",
      datasets: sets("$1 200, , n/a, -3.5"),
    });
    expect(labels).toHaveLength(4);
    expect(read[0]?.values).toEqual([1200, undefined, undefined, -3.5]);
    const csv = chartData({
      source: "csv",
      csv_text: 'Year;In;Out\n"1900; early";5;2\n1910;7;\n\n',
    });
    expect(csv.labels).toEqual(["1900; early", "1910"]);
    expect(csv.sets.map((s) => [s.label, s.values])).toEqual([
      ["In", [5, 7]],
      ["Out", [2, undefined]],
    ]);
  });

  it("marks an axis with round figures past both ends", () => {
    expect(ticksOf(0, 320)).toEqual([0, 100, 200, 300, 400]);
    expect(ticksOf(-3, 9)).toEqual([-5, 0, 5, 10]);
    // Every figure the same still makes an axis with two ends.
    expect(ticksOf(0, 0).length).toBeGreaterThan(1);
    expect(ticksOf(5, 5).length).toBeGreaterThan(1);
    expect(ticksOf(0, 0.3)).toEqual([0, 0.1, 0.2, 0.3]);
  });

  it("draws a bar for each figure, from zero whatever is asked", () => {
    const html = chart({ labels: "A, B", datasets: sets("10, 20", "30, 40"), begin_zero: "" });
    expect(count(wideOf(html), "bpb-chart__mark ")).toBe(4);
    expect(html).toContain("<title>Set 1, A: 10</title>");
    expect(wideOf(html)).toMatch(/<text[^>]*>0<\/text>/);
    // Which is which is said for two sets, and not for one.
    expect(count(html, "bpb-chart__key ")).toBe(2);
    const one = chart({ labels: "A, B", datasets: sets("10, 20") });
    expect(one).not.toContain("bpb-chart__key");
    expect(wideOf(one)).toMatch(/<text[^>]*>20<\/text>/);
  });

  it("stacks bars to their sum, those below zero downwards", () => {
    const html = wideOf(chart({ labels: "A", datasets: sets("60", "60", "-20"), stacked: "yes" }));
    const figures = [...html.matchAll(/text-anchor="end">([^<]+)</g)].map((m) => m[1]);
    expect(figures).toEqual(["−50", "0", "50", "100", "150"]);
  });

  it("breaks a line where a figure is missing", () => {
    const html = wideOf(chart({ type: "line", labels: "A, B, C, D", datasets: sets("1, 2, , 4") }));
    expect(count(html, "bpb-chart__line ")).toBe(2);
    expect(count(html, "<title>")).toBe(3);
    const area = wideOf(chart({ type: "area", labels: "A, B", datasets: sets("1, 2") }));
    expect(count(area, "bpb-chart__area ")).toBe(1);
  });

  it("cuts a pie by the first set, its smallest parts together", () => {
    const html = chart({
      type: "pie",
      labels: Array.from({ length: 12 }, (_v, i) => `L${String(i)}`).join(","),
      datasets: sets("50, 10, 5, 5, 5, 5, 5, 5, 4, 3, 2, 1"),
    });
    expect(count(html, "bpb-chart__slice ")).toBe(8);
    expect(html).toContain("<title>Other: 15 (15%)</title>");
    // Every figure is still in the table.
    expect(count(html, '<th scope="row">')).toBe(12);
    const whole = chart({ type: "doughnut", labels: "All", datasets: sets("7") });
    expect(whole).toContain("All: 7 (100%)");
    expect(chart({ type: "pie", labels: "A", datasets: sets("0") })).not.toContain("bpb-chart");
  });

  it("says what it shows, and gives every figure in a table", () => {
    const html = chart({
      labels: "1900, 1910",
      datasets: sets("1200.5, "),
      title: "Visitors",
      value_suffix: " people",
    });
    expect(html).toContain('role="img" aria-label="Chart: Visitors"');
    expect(html).toContain("<caption>Visitors</caption>");
    expect(html).toContain('<th scope="row">1900</th><td>1,200.5 people</td>');
    expect(html).toContain('<th scope="row">1910</th><td></td>');
    expect(html).toContain("<summary>The figures</summary>");
    expect(chart({ show_table: "yes" })).not.toContain("<summary>");
  });

  it("shows nothing without figures, and stands long lists", () => {
    expect(chart({ labels: "", datasets: [] })).not.toContain("bpb-chart");
    expect(chart({ labels: "A", datasets: sets("none") })).not.toContain("bpb-chart");
    expect(chart({ labels: "", datasets: [] }, { editor: true })).toContain("No figures");
    const many = Array.from({ length: 500 }, (_v, i) => String(i)).join("\n");
    for (const type of ["bar", "horizontalBar", "line", "area"]) {
      const html = chart({ type, source: "csv", csv_text: `Year,N\n${many.replace(/$/gm, ",3")}` });
      expect(count(html, '<th scope="row">'), type).toBe(200);
      expect(html, type).not.toMatch(/NaN|Infinity|="-\d+[^"]*" height/);
    }
  });

  it("has a colour for every set, one of a person's own first", () => {
    const base = blueprintBaseCss({ asset: (n) => n });
    for (let n = 1; n <= 8; n++)
      expect(base).toContain(`.bpb-chart__c--${String(n)}{--bpb-chart-c:#`);
    const css = blueprintCss(
      [widget("chart", { datasets: [{ _id: "d0", label: "A", values: "1", color: "#123456" }] })],
      { fontStack: () => "serif", pictureUrl: () => undefined, asset: (n) => n },
    );
    expect(css).toContain(".bpb-item-d0{--bpb-chart-c: #123456;}");
  });
});

describe("words on a curve, and the link back to the top (T-200e)", () => {
  it("puts the words on the curve once for eyes and once for screen readers", () => {
    const html = draw("text-path", {
      text: HOSTILE,
      path: "wave",
      link: { link: { type: "home" } },
    });
    expect(html).toContain('href="#bpb-tp-w1"');
    expect(html).toContain('id="bpb-tp-w1"');
    expect(html).toContain('<span class="screen-reader-text">&lt;img src=x');
    expect(html).toContain('<a class="bpb-text-path__link" href="/">');
    expect(html).not.toMatch(/<img src=x| style=|<script/);
    expect(draw("text-path", { text: " " })).not.toContain("bpb-text-path");
  });

  it("squeezes words too long for their curve, and only those", () => {
    const long = "Visit the museum on Saturday and stay all day";
    expect(draw("text-path", { text: long, path: "line" })).toContain('textLength="246"');
    expect(draw("text-path", { text: long, path: "line", fit: "" })).not.toContain("textLength");
    expect(draw("text-path", { text: "Hello", path: "circle" })).not.toContain("textLength");
  });

  it("links to the top of the page, named even when it is only an arrow", () => {
    const html = draw("back-to-top", {});
    expect(html).toContain('href="#top"');
    expect(html).toContain('aria-label="Back to top"');
    expect(html).toContain("bpb-btt--later");
    expect(draw("back-to-top", { show_after: 0 })).toContain("is-visible");
    expect(draw("back-to-top", { content: "both", text: HOSTILE })).toContain("&lt;img src=x");
    const css = (settings: Settings) =>
      blueprintCss([widget("back-to-top", settings)], {
        fontStack: () => "serif",
        pictureUrl: () => undefined,
        asset: (n) => n,
      });
    expect(css({ show_after: 900 })).toContain("animation-range: 0 900px;");
    expect(css({})).not.toContain("animation-range");
  });

  it("checks the colours of their words", () => {
    for (const [name, s] of [
      ["chart", {}],
      ["text-path", { text: "A" }],
      ["back-to-top", {}],
    ] as const)
      expect(found(name, s), name).toEqual([]);
    expect(found("chart", { text_color: "#eeeeee" })).toEqual(["builder_text_contrast: labels"]);
    expect(found("text-path", { text: "A", text_color: "#eeeeee" })).toEqual([
      "builder_text_contrast: words",
    ]);
    expect(found("back-to-top", { color: "#1f4d3f" })).toEqual(["builder_text_contrast: words"]);
  });

  it("reads thousands with commas between them, as a spreadsheet writes them (S-1890)", () => {
    const csv =
      'Year,Visitors,Change\n1900,"12,500",\u2212300\n1910,"1,204,000.5","-1,250"\n1920,"$9,000","1,2"';
    expect(chartData({ source: "csv", csv_text: csv }).sets.map((s) => s.values)).toEqual([
      [12500, 1204000.5, 9000],
      [-300, -1250, undefined],
    ]);
  });
});
