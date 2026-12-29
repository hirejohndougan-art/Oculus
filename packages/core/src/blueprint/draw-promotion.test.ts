/** Panels, prices, ratings and network links (T-200, group 2): what Blueprint's own answers can't show. */
import { describe, expect, it } from "vitest";
import { contrastRatio } from "../contrast.js";
import { STARTER_THEMES } from "../starter-themes.js";
import { checkElementsAccessibility } from "./accessibility.js";
import { elementBlocks } from "./blocks.js";
import { blueprintCss } from "./css.js";
import { drawBlueprint, type DrawSite } from "./draw.js";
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
  richText: () => "",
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

describe("panels, prices, ratings and networks (T-200)", () => {
  it("escapes everything typed, with no inline style", () => {
    const all: readonly (readonly [string, Settings])[] = [
      ["dual-heading", { before: HOSTILE, highlight: HOSTILE, after: HOSTILE }],
      ["rating", { title: HOSTILE, label: HOSTILE, show_value: "yes" }],
      ["social-icons", { items: [{ _id: "a", network: "facebook", link: away, label: HOSTILE }] }],
      [
        "price-table",
        {
          title: HOSTILE,
          description: HOSTILE,
          currency: "custom",
          currency_custom: HOSTILE,
          price: HOSTILE,
          sale: "yes",
          original_price: HOSTILE,
          period: HOSTILE,
          features: [{ _id: "a", text: HOSTILE }],
          button_text: HOSTILE,
          link: home,
          footer_info: HOSTILE,
          ribbon_show: "yes",
          ribbon_text: HOSTILE,
        },
      ],
      [
        "call-to-action",
        {
          title: HOSTILE,
          description: HOSTILE,
          button_text: HOSTILE,
          link: home,
          bg_image: { recordId: RECORD, alt: HOSTILE },
        },
      ],
      [
        "hover-card",
        { tag: HOSTILE, title: HOSTILE, text: HOSTILE, link_text: HOSTILE, link: home },
      ],
    ];
    for (const [name, settings] of all) {
      const html = draw(name, settings);
      expect(html, name).toContain("&lt;img src=x");
      expect(html, name).not.toContain("<img src=x");
      expect(html, name).not.toContain(" style=");
    }
  });

  it("puts a panel's picture in the stylesheet, where its address can't end the rule", () => {
    const css = (url: string | undefined) =>
      blueprintCss([widget("call-to-action", { bg_image: photo })], {
        fontStack: () => "",
        pictureUrl: () => url,
        asset: (n) => n,
      });
    expect(css("/p.jpg")).toContain('.bpb-cta__bg{background-image: url("/p.jpg")');
    expect(css('/p.jpg"); } body { color: red')).not.toContain('jpg");');
    expect(css(undefined)).not.toContain("background-image: url(");
    // A picture that isn't public leaves the panel without one.
    const html = draw("call-to-action", { bg_image: photo }, { picture: () => undefined });
    expect(html).toContain("bpb-cta--no-image");
  });

  it("leaves out buttons and icons that lead nowhere, but keeps them in the editor", () => {
    for (const [name, settings] of [
      ["social-icons", { items: [{ _id: "a", network: "facebook", link: hidden }] }],
      ["price-table", { title: "A", link: hidden, button_text: "Go" }],
      ["call-to-action", { title: "A", link: hidden, button_text: "Go" }],
      ["hover-card", { title: "A", link: hidden }],
    ] as const) {
      expect(draw(name, settings as Settings), name).not.toMatch(/<a |bpb-button/);
      expect(draw(name, settings as Settings, { editor: true }), name).toContain("bpb-");
    }
    expect(draw("price-table", { link: hidden }, { editor: true })).toContain("aria-disabled");
  });

  it("says prices and ratings in words", () => {
    const html = draw("price-table", {
      price: "39.99",
      currency: "euro",
      currency_position: "after",
      sale: "yes",
      original_price: "59",
      period: "/year",
      features: [{ _id: "a", text: "Copies", excluded: "yes" }],
    });
    expect(html).toContain("Sale price: 39.99€ /year");
    expect(html).toContain("Original price: </span>59€");
    expect(html).toContain("(not included)");
    const stars = draw("rating", { value: 3.24, scale: 5 });
    expect(stars).toContain('aria-label="3.24 of 5"');
    expect(stars.match(/--f\d+/g)).toEqual(["--f100", "--f100", "--f100", "--f20", "--f0"]);
  });

  it("says when a link opens a new tab, once", () => {
    for (const [name, settings] of [
      ["social-icons", { items: [{ _id: "a", network: "mail", link: away }] }],
      ["price-table", { title: "A", button_text: "Go", link: away }],
      ["call-to-action", { button_text: "Go", link: away }],
      ["call-to-action", { button_text: "Go", link: away, link_scope: "box" }],
      ["hover-card", { title: "A", link: away }],
      ["dual-heading", { link: away }],
    ] as const)
      expect(draw(name, settings as Settings).split("(new tab)"), name).toHaveLength(2);
  });

  it("tells the site's rules which pictures, headings and links it uses", () => {
    const types = (name: string, settings: Settings) =>
      elementBlocks([widget(name, settings)]).map((b) => b.block.type);
    expect(types("dual-heading", { link: home })).toEqual(["heading", "links"]);
    expect(types("call-to-action", { bg_image: photo, link: home })).toEqual([
      "image",
      "heading",
      "links",
    ]);
    expect(types("hover-card", { image: photo, link: home })).toEqual([
      "image",
      "heading",
      "links",
    ]);
    expect(types("price-table", { box_bg: { image: photo }, link: home })).toEqual([
      "image",
      "heading",
      "links",
    ]);
  });

  it("checks the colours of words, on what they stand on", () => {
    for (const name of ["dual-heading", "rating", "price-table", "call-to-action", "hover-card"])
      expect(found(name, { ribbon_show: "yes", show_value: "yes" }), name).toEqual([]);
    expect(found("call-to-action", { skin: "classic", desc_color: "#bbbbbb" })).toEqual([
      "builder_text_contrast: description",
    ]);
    expect(found("call-to-action", { desc_color: "#1f4d3f" })).toEqual([
      "builder_text_contrast: description",
    ]);
    expect(found("price-table", { btn_bg: { color: "#eeeeee" } })).toContain(
      "builder_text_contrast: button's words",
    );
    expect(found("price-table", { btn_hover_bg: { color: "#eeeeee" } })).toEqual([
      "builder_text_contrast: button's words when pointed at",
    ]);
    expect(found("price-table", { features_bg: { color: "#111111" } })).toContain(
      "builder_text_contrast: features",
    );
    expect(found("dual-heading", { hl_style: "background", hl_accent: "#ffffff" })).toEqual([
      "builder_text_contrast: highlighted words",
    ]);
    expect(found("dual-heading", { heading_color: "#eeeeee" })).toEqual([
      "builder_text_contrast: words before",
      "builder_text_contrast: words after",
    ]);
  });

  it("keeps marked words readable in every starter theme", () => {
    const mix = (a: string, b: string, share: number) =>
      `#${[1, 3, 5]
        .map((i) =>
          Math.round(
            Number.parseInt(a.slice(i, i + 2), 16) * share +
              Number.parseInt(b.slice(i, i + 2), 16) * (1 - share),
          )
            .toString(16)
            .padStart(2, "0"),
        )
        .join("")}`;
    for (const theme of STARTER_THEMES) {
      const { heading, highlight, page } = theme.colors;
      expect(contrastRatio(heading, mix(highlight, page, 0.24)), theme.name).toBeGreaterThan(4.5);
    }
  });

  it("raises cents, never the thousands of a price (S-1891)", () => {
    const price = (typed: string) => draw("price-table", { price: typed, currency: "dollar" });
    expect(price("39.99")).toContain('__fraction">99<');
    expect(price("1,200")).toContain('__integer">1,200<');
    expect(price("1,200")).not.toContain("__fraction");
    expect(price("1,200.50")).toContain(
      '__integer">1,200</span><span class="bpb-price-table__fraction">50<',
    );
  });
});
