/** Reviews, comparisons, instructions, the copyright line and swapped pictures (T-200, group 3): what Blueprint's own answers can't show. */
import { describe, expect, it } from "vitest";
import { checkHeaderFooterBlueprint } from "../site-header-footer.js";
import { checkElementsAccessibility } from "./accessibility.js";
import { elementBlocks } from "./blocks.js";
import { drawBlueprint, type DrawSite } from "./draw.js";
import { blueprintBaseCss } from "./site-css.js";
import type { PageElement, Settings } from "./types.js";

const RECORD = "0b4d3c1e-5a6f-4e2d-9c8b-7a6f5e4d3c2b";
const home = { link: { type: "home" } };
const away = { link: { type: "url", url: "https://example.org/a" }, external: true };
const hidden = { link: { type: "record", recordId: RECORD } };
const photo = { recordId: RECORD, alt: "A pier" };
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

describe("reviews, comparisons and instructions (T-200)", () => {
  it("escapes everything typed, with no inline style or script", () => {
    const all: readonly (readonly [string, Settings])[] = [
      [
        "review-box",
        {
          title: HOSTILE,
          item_name: HOSTILE,
          summary: HOSTILE,
          total_label: HOSTILE,
          criteria: [{ _id: "a", label: HOSTILE, score: 5 }],
          pros: HOSTILE,
          pros_title: HOSTILE,
          cons: HOSTILE,
          cons_title: HOSTILE,
          verdict: HOSTILE,
          button_text: HOSTILE,
          link: home,
        },
      ],
      [
        "comparison-table",
        {
          mobile: "cards",
          caption: HOSTILE,
          corner_text: HOSTILE,
          buttons_top: "yes",
          plans: [
            {
              _id: "a",
              title: HOSTILE,
              price: HOSTILE,
              period: HOSTILE,
              description: HOSTILE,
              badge: HOSTILE,
              button_text: HOSTILE,
              link: home,
            },
          ],
          rows: [
            { _id: "a", label: HOSTILE, note: HOSTILE, values: HOSTILE },
            { _id: "b", label: HOSTILE, heading: "yes" },
          ],
        },
      ],
      [
        "how-to",
        {
          title: HOSTILE,
          description: HOSTILE,
          cost: HOSTILE,
          supplies: HOSTILE,
          supplies_title: HOSTILE,
          tools: HOSTILE,
          tools_title: HOSTILE,
          step_label: HOSTILE,
          steps: [{ _id: "a", title: HOSTILE }],
        },
      ],
      ["copyright", { text: `${HOSTILE} {site}` }],
      ["image-swap", { image: photo, hover_image: photo, caption: HOSTILE, link: home }],
    ];
    for (const [name, settings] of all) {
      const html = draw(name, settings, { name: HOSTILE });
      expect(html, name).toContain("&lt;img src=x");
      expect(html, name).not.toContain("<img src=x");
      expect(html, name).not.toMatch(/ style=|<script/);
    }
  });

  it("works out a score, keeps it in range and shows its share", () => {
    const review = (s: Settings) => draw("review-box", s);
    const criteria = [
      { _id: "a", label: "Guide", score: 9 },
      { _id: "b", label: "Price", score: 6 },
      { _id: "c", label: "", score: 1 },
      { _id: "d", label: "Too much", score: 99 },
    ];
    expect(review({ criteria })).toContain('aria-label="8.3 out of 10"');
    expect(review({ criteria })).toContain("bpb-review__bar-fill bpb-p--100");
    expect(review({ criteria: [] })).toContain("bpb-p--0");
    expect(review({ total_mode: "manual", total: 73, scale: "100" })).toContain(">73%<");
    const css = blueprintBaseCss({ asset: (n) => n });
    expect(css).toContain(".bpb-p--83{--bpb-p:83}");
  });

  it("fills a comparison's missing cells, and never more than there are columns", () => {
    const html = draw("comparison-table", {
      plans: [
        { _id: "a", title: "One", button_text: "Join", link: away },
        { _id: "b", title: "Two", button_text: "Join", link: hidden },
      ],
      rows: [
        { _id: "a", label: "Visits", values: "yes" },
        { _id: "b", label: "Talks", values: "no | 6 | extra" },
      ],
    });
    expect(/<tbody>.*<\/tbody>/s.exec(html)?.[0].match(/<td/g)).toHaveLength(4);
    expect(html).not.toContain("extra");
    expect(html).toContain("Not included");
    // A button that leads nowhere isn't shown.
    expect(html.match(/bpb-cmp__btn"/g)).toHaveLength(1);
    expect(html).toContain('aria-label="Join: One (new tab)"');
  });

  it("writes this year, a range of years and the site's name", () => {
    expect(draw("copyright", {})).toContain("&copy; 2026 Site. All rights reserved.");
    expect(draw("copyright", { start_year: 1998 })).toContain("1998–2026");
    expect(draw("copyright", { start_year: 2030 })).toContain("&copy; 2026 ");
    expect(draw("copyright", { link_site: "yes" })).toContain('<a href="/" rel="home">Site</a>');
    expect(draw("copyright", { text: "{privacy} {year}" })).toContain("{privacy} 2026");
  });

  it("lets a footer hold a copyright line and social icons, but not a review", () => {
    const issues = (name: string) => {
      const found: Parameters<typeof checkHeaderFooterBlueprint>[3] = [];
      checkHeaderFooterBlueprint(
        {
          v: 1,
          elements: [{ id: "b1", elType: "container", settings: {}, elements: [widget(name, {})] }],
        },
        [],
        "footer",
        found,
      );
      return found.length;
    };
    expect(issues("copyright")).toBe(0);
    expect(issues("social-icons")).toBe(0);
    expect(issues("review-box")).toBeGreaterThan(0);
  });

  it("tells the site's rules which pictures, words and links it uses", () => {
    const blocks = (name: string, settings: Settings) =>
      elementBlocks([widget(name, settings)]).map((b) => b.block.type);
    const words = [{ type: "paragraph", runs: [{ text: "Go" }] }];
    expect(
      blocks("how-to", { image: photo, steps: [{ _id: "a", text: words, image: photo }] }),
    ).toEqual(["image", "heading", "image", "richtext"]);
    expect(blocks("image-swap", { image: photo, hover_image: photo, link: home })).toEqual([
      "image",
      "image",
      "links",
    ]);
    expect(blocks("review-box", { image: photo, link: home })).toEqual([
      "image",
      "heading",
      "links",
    ]);
  });

  it("checks the colours of words, on what they stand on", () => {
    for (const name of ["review-box", "comparison-table", "how-to", "copyright", "image-swap"])
      expect(found(name, { caption: "A pier", link_site: "yes" }), name).toEqual([]);
    expect(found("review-box", { accent: "#eeeeee" })).toEqual([
      "builder_text_contrast: button's words",
    ]);
    expect(found("review-box", { accent: "#eeeeee", score_style: "box" })).toContain(
      "builder_text_contrast: score",
    );
    expect(found("how-to", { accent: "#eeeeee" })).toEqual(["builder_text_contrast: numbers"]);
    expect(found("how-to", { list_bg: "#0b5394" })).toContain(
      "builder_text_contrast: list headings",
    );
    expect(found("comparison-table", { feat_head_bg: { color: "#111111" } })).toEqual([
      "builder_text_contrast: highlighted column's name",
    ]);
    expect(found("comparison-table", { btn_hover_bg: { color: "#eeeeee" } })).toEqual([
      "builder_text_contrast: button's words when pointed at",
    ]);
    expect(found("copyright", { text_color: "#cccccc" })).toEqual(["builder_text_contrast: words"]);
  });
});
