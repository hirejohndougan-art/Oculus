/** The widgets of words, pictures and links (T-200, group 1): what Blueprint's own answers can't show. */
import { describe, expect, it } from "vitest";
import { checkElementsAccessibility } from "./accessibility.js";
import { elementBlocks } from "./blocks.js";
import { checkBlueprintPage } from "./check.js";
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

describe("words, pictures and links (T-200)", () => {
  it("escapes everything typed", () => {
    const all: readonly (readonly [string, Settings])[] = [
      ["icon", { icon: "star", label: HOSTILE }],
      ["icon-box", { title: HOSTILE, description: HOSTILE }],
      ["image-box", { image: photo, alt: HOSTILE, title: HOSTILE, description: HOSTILE }],
      ["blockquote", { quote: HOSTILE, author: HOSTILE }],
      ["testimonial", { quote: HOSTILE, name: HOSTILE, job: HOSTILE }],
      [
        "team-member",
        {
          name: HOSTILE,
          role: HOSTILE,
          bio: HOSTILE,
          social: [{ _id: "a", icon: "mail", url: away, label: HOSTILE }],
        },
      ],
      ["process-steps", { steps: [{ _id: "a", title: HOSTILE, text: HOSTILE }] }],
      [
        "price-list",
        { items: [{ _id: "a", title: HOSTILE, price: HOSTILE, description: HOSTILE }] },
      ],
    ];
    for (const [name, settings] of all) {
      const html = draw(name, settings);
      expect(html, name).toContain("&lt;img src=x");
      expect(html, name).not.toContain("<img src=x");
      expect(html, name).not.toMatch(/"[^"<>]*"'/);
      expect(html, name).not.toContain(" style=");
    }
  });

  it("draws nothing in place of a link that can't be followed", () => {
    for (const [name, settings] of [
      ["icon", { icon: "star", link: hidden }],
      ["icon-box", { title: "A", link: hidden, link_scope: "box" }],
      ["image-box", { image: photo, title: "A", link: hidden }],
      ["blockquote", { quote: "Q", author: "A", source_url: hidden }],
      ["testimonial", { quote: "Q", name: "A", image: photo, link: hidden }],
      [
        "team-member",
        { name: "A", link: hidden, social: [{ _id: "a", icon: "mail", url: hidden }] },
      ],
      ["process-steps", { steps: [{ _id: "a", title: "A", link: hidden }] }],
      ["price-list", { items: [{ _id: "a", title: "A", price: "$1", link: hidden }] }],
    ] as const) {
      const html = draw(name, settings);
      expect(html, name).not.toContain("<a");
      expect(html, name).toContain("bpb-");
    }
  });

  it("names every link, and says when one opens a new tab", () => {
    expect(draw("icon", { icon: "star", link: away })).toContain('aria-label="Link"');
    expect(draw("icon-box", { title: "A", link: away })).toContain("(new tab)");
    const team = draw("team-member", {
      name: "Ana",
      social: [
        { _id: "a", icon: "facebook", url: away },
        { _id: "b", icon: "mail", url: home },
      ],
    });
    expect(team).toContain('aria-label="Ana on Facebook (new tab)"');
    expect(team).toContain('aria-label="Ana on Email"');
    // The photo's link repeats the name's, so it is left out for keyboards; alone, it has a name.
    const both = draw("team-member", { name: "Ana", image: photo, link: home, social: [] });
    expect(both).toContain('tabindex="-1" aria-hidden="true"');
    const alone = draw("team-member", { name: "", image: photo, link: home, social: [] });
    expect(alone).toContain('aria-label="Link"');
    expect(alone).not.toContain("tabindex");
  });

  it("fills stars by a class there is a rule for", () => {
    const css = blueprintBaseCss({ asset: (n) => n });
    for (const [rating, share] of [
      [0, 0],
      [2.5, 50],
      [4.3, 90],
      [5, 100],
    ] as const) {
      const html = draw("testimonial", { quote: "Q", show_rating: "yes", rating });
      expect(html).toContain(`bpb-stars__row--w${String(share)}"`);
      expect(css).toContain(`.bpb-stars__row--w${String(share)}{width:${String(share)}%}`);
      expect(html).toContain(`aria-label="${String(rating)} of 5"`);
    }
  });

  it("says which steps are done and which is next", () => {
    const html = draw("process-steps", {
      current: 2,
      steps: ["A", "B", "C"].map((title) => ({ _id: title, title })),
    });
    expect(html).toContain("Done: </span>A");
    expect(html).toContain('aria-current="step"');
    expect(html).toContain("Now: </span>B");
    expect(html).toContain("is-upcoming");
  });

  it("tells the site's rules which pictures, headings and links it uses", () => {
    const blocks = elementBlocks([
      widget("image-box", { image: photo, title: "Boats", link: home }),
      { ...widget("team-member", { name: "Ana", image: photo, social: [] }), id: "w2" },
      {
        ...widget("price-list", { items: [{ _id: "a", title: "Copy", image: photo, link: home }] }),
        id: "w3",
      },
    ]);
    expect(blocks.filter((b) => b.block.type === "image")).toHaveLength(3);
    expect(blocks.filter((b) => b.decoration)).toHaveLength(2);
    expect(blocks.filter((b) => b.block.type === "heading")).toHaveLength(2);
    expect(blocks.filter((b) => b.block.type === "links")).toHaveLength(2);
    expect(blocks.at(-1)?.path).toEqual([2, "settings", "items", 0, "link"]);
  });

  it("refuses settings Oculus left out", () => {
    const page = (widgetType: string, settings: Settings) =>
      checkBlueprintPage({
        v: 1,
        elements: [
          { id: "b1", elType: "container", settings: {}, elements: [widget(widgetType, settings)] },
        ],
      }).ok;
    expect(page("blockquote", { quote: "Q", skin: "boxed" })).toBe(true);
    expect(page("blockquote", { share: "yes" })).toBe(false);
    expect(page("icon-box", { title_tag: "h1" })).toBe(false);
    expect(page("testimonial", { image_size: "large" })).toBe(false);
  });

  it("checks the colours of words, on what they stand on", () => {
    const colors = {
      page: "#ffffff",
      surface: "#f4f4f4",
      text: "#222222",
      heading: "#111111",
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
    expect(found("icon-box", {})).toEqual([]);
    expect(found("icon-box", { desc_color: "#aaaaaa" })).toEqual([
      "builder_text_contrast: description",
    ]);
    expect(found("icon-box", { box_bg: { color: "#222222" } })).toContain(
      "builder_text_contrast: title",
    );
    expect(found("icon-box", { box_bg_hover: { color: "#222222" } })).toContain(
      "builder_text_contrast: description when pointed at",
    );
    expect(found("team-member", { role_color: "#cccccc" })).toEqual([
      "builder_text_contrast: role",
    ]);
    expect(found("process-steps", { marker_bg: "#0b5394" })).toEqual([
      "builder_text_contrast: numbers",
    ]);
    expect(found("process-steps", { marker_bg_active: "#ffffff" })).toEqual([]);
    expect(found("process-steps", { marker_bg_active: "#ffffff", current: 1 })).toEqual([
      "builder_text_contrast: current step's number",
    ]);
    expect(found("price-list", { item_bg: { color: "#0b5394" } })).toContain(
      "builder_text_contrast: prices",
    );
  });
});
