/** Blueprint's timeline, choices, words that open and marks on a picture with no script (T-200c): what its own answers can't show. */
import { describe, expect, it } from "vitest";
import { checkElementsAccessibility } from "./accessibility.js";
import { blueprintCss } from "./css.js";
import { elementBlocks } from "./blocks.js";
import { drawBlueprint, type DrawSite } from "./draw.js";
import { dateKey } from "./draw-chosen.js";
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
const photo = { recordId: "0b4d3c1e-5a6f-4e2d-9c8b-7a6f5e4d3c2b", alt: "A pier" };
const hidden = { link: { type: "record", recordId: "0b4d3c1e-5a6f-4e2d-9c8b-7a6f5e4d3c2b" } };
const NAMES = [
  "timeline",
  "content-toggle",
  "content-reveal",
  "image-accordion",
  "before-after",
  "hotspot",
] as const;
const both = { before_image: photo, after_image: photo };

describe("widgets where what shows is chosen, with no script (T-200c)", () => {
  it("escapes everything typed, with no inline style or script", () => {
    const all: readonly (readonly [string, Settings])[] = [
      [
        "timeline",
        {
          aria_label: HOSTILE,
          items: [{ _id: "a", date: HOSTILE, title: HOSTILE, button_text: HOSTILE, link: home }],
        },
      ],
      [
        "content-toggle",
        {
          label_a: HOSTILE,
          label_b: HOSTILE,
          badge: HOSTILE,
          price_a: HOSTILE,
          period_a: HOSTILE,
          note_a: HOSTILE,
        },
      ],
      ["content-reveal", { content: words, more_text: HOSTILE, less_text: HOSTILE }],
      [
        "image-accordion",
        {
          items: [
            { _id: "a", title: HOSTILE, description: HOSTILE, button_text: HOSTILE, link: home },
          ],
        },
      ],
      [
        "before-after",
        { ...both, before_label: HOSTILE, after_label: HOSTILE, aria_label: HOSTILE },
      ],
      [
        "hotspot",
        {
          image: photo,
          alt: HOSTILE,
          mobile: "list",
          pins: [
            {
              _id: "a",
              title: HOSTILE,
              marker: "text",
              label: HOSTILE,
              link: home,
              link_text: HOSTILE,
            },
          ],
        },
      ],
    ];
    for (const [name, settings] of all) {
      const html = draw(name, settings);
      expect(html, name).toContain("&lt;img src=x");
      expect(html, name).not.toContain("<img src=x");
      expect(html, name).not.toMatch(/ style=|<script/);
    }
  });

  it("sorts events by the dates people type, and keeps those with none", () => {
    expect(dateKey("May 4, 1912")).toBe("1912-05-04");
    expect(dateKey("4 May 1912")).toBe("1912-05-04");
    expect(dateKey("about 1899")).toBe("1899-00-00");
    expect(dateKey("1912-05-04")).toBe("1912-05-04");
    expect(dateKey("$1,200")).toBeUndefined();
    expect(dateKey("long ago")).toBeUndefined();
    const items = [
      { _id: "a", title: "C", date: "1950" },
      { _id: "b", title: "X", date: "long ago" },
      { _id: "c", title: "A", date: "May 1912" },
      { _id: "d", title: "B", date: "June 2, 1912" },
    ];
    const order = (s: Settings) =>
      [...draw("timeline", { items, ...s }).matchAll(/__title">(\w)</g)].map((m) => m[1]).join("");
    expect(order({})).toBe("CXAB");
    expect(order({ sort: "asc" })).toBe("ABCX");
    expect(order({ sort: "desc" })).toBe("CBAX");
    expect(order({ sort: "desc", undated: "hide" })).toBe("CBA");
    expect(order({ undated: "hide" })).toBe("CAB");
  });

  it("lets the switch make the other choice, and says nothing twice", () => {
    const html = draw("content-toggle", { default_panel: "2" });
    expect(html.match(/type="radio"/g)).toHaveLength(2);
    expect(html).toMatch(/id="bpb-ct-w1-2" name="bpb-ct-w1" checked/);
    expect(html).toContain('bpb-ctoggle__switch--on" for="bpb-ct-w1-1" aria-hidden="true"');
    expect(html).toContain('class="bpb-ctoggle__switch" for="bpb-ct-w1-2" aria-hidden="true"');
    expect(draw("content-toggle", { toggle_style: "buttons" })).not.toContain("__switch");
  });

  it("keeps all its words on the page, and draws nothing with none", () => {
    const html = draw("content-reveal", { content: words });
    expect(html).toContain('<div class="bpb-reveal__content"><p>1 blocks</p></div>');
    expect(html).toContain('type="checkbox"');
    expect(draw("content-reveal", { content: [] }, { richText: () => "" })).not.toContain(
      "bpb-reveal",
    );
    // Its sample is three paragraphs.
    expect(draw("content-reveal", {})).toContain("<p>3 blocks</p>");
  });

  it("opens one picture, and puts each in the page's stylesheet", () => {
    const items = [
      { _id: "a", title: "One", image: photo },
      { _id: "b", title: "", button_text: "Go", link: hidden },
    ];
    const html = draw("image-accordion", { items, active_item: 2 });
    expect(html.match(/ checked>/g)).toHaveLength(1);
    expect(html).toContain(">Item 2</span>");
    expect(html).not.toContain("bpb-button");
    expect(html.match(/bpb-iacc__item--no-image/g)).toHaveLength(1);
    const css = blueprintCss([widget("image-accordion", { items })], {
      fontStack: () => "serif",
      pictureUrl: () => 'https://example.org/a".jpg',
      asset: (n) => n,
    });
    expect(css).toContain(
      '.bpb-item-a .bpb-iacc__bg{background-image: url("https://example.org/a%22.jpg")',
    );
    expect(css).not.toContain(".bpb-item-b .bpb-iacc__bg");
  });

  it("moves the line between two pictures by tenths, each step named", () => {
    const html = draw("before-after", { ...both, start: { size: 34, unit: "%" } });
    expect(html.match(/type="radio"/g)).toHaveLength(11);
    expect(html).toContain('aria-label="30% of the before image shown" checked');
    expect(draw("before-after", { before_image: photo })).not.toContain("bpb-ba");
    const css = blueprintBaseCss({ asset: (n) => n });
    expect(css).toContain(">:nth-child(11):checked){--bpb-ba-pos:100%}");
  });

  it("opens a mark's words by its own id, and leaves out a mark that does nothing", () => {
    const html = draw(
      "hotspot",
      {
        image: photo,
        pins: [
          { _id: "a", title: "Depot", content: words, link: away, link_text: "More" },
          { _id: "b", title: "", content: [], link: hidden },
          { _id: "c", title: "", content: [], link: home },
        ],
      },
      { richText: (b) => (b.length > 0 ? "<p>Go</p>" : "") },
    );
    expect(html).toContain('popovertarget="bpb-hs-w1-a"');
    expect(html).toContain('id="bpb-hs-w1-a" popover="auto"');
    expect(html).toContain("(new tab)");
    expect(html).not.toContain("bpb-item-b");
    expect(html).toMatch(/<a class="bpb-hotspot__pin[^>]*href="\/"/);
    expect(html).not.toContain("bpb-hotspot__list");
  });

  it("has a style for each part of what it draws", () => {
    const css = blueprintBaseCss({ asset: (n) => n });
    const samples: readonly (readonly [string, Settings])[] = [
      ["content-toggle", {}],
      ["timeline", { items: [{ _id: "a", date: "1912", title: "A", image: photo }] }],
      ["hotspot", { image: photo, mobile: "list", pins: [{ _id: "a", title: "A" }] }],
      ["before-after", both],
      ["image-accordion", { items: [{ _id: "a", title: "A", description: "B" }] }],
      ["content-reveal", { content: words }],
    ];
    for (const [name, settings] of samples)
      for (const [part] of draw(name, settings).matchAll(/bpb-[a-z]+__[a-z]+(?:-[a-z]+)*/g))
        // These two only mark a place.
        if (!["bpb-widget__inner", "bpb-ctoggle__panels", "bpb-hotspot__list-text"].includes(part))
          expect(css, part).toContain(`.${part}`);
  });

  it("leaves none of the marks Blueprint's scripts put on in its styles", () => {
    const css = blueprintBaseCss({ asset: (n) => n });
    expect(css).not.toMatch(/aria-(selected|expanded|checked)|\.is-(active|open|collapsed)/);
  });

  it("tells the site's rules which pictures, words and links it uses", () => {
    const blocks = (name: string, settings: Settings) =>
      elementBlocks([widget(name, settings)]).map((b) => b.block.type);
    expect(
      blocks("timeline", { items: [{ _id: "a", title: "A", image: photo, content: words }] }),
    ).toEqual(["image", "heading", "richtext"]);
    expect(blocks("content-toggle", { content_a: words })).toEqual([]);
    expect(blocks("content-toggle", { mode: "content", content_b: [] })).toEqual(["richtext"]);
    expect(blocks("content-reveal", { content: words })).toEqual(["richtext"]);
    expect(blocks("before-after", both)).toEqual(["image", "image"]);
    expect(
      blocks("hotspot", { image: photo, pins: [{ _id: "a", content: words, link: home }] }),
    ).toEqual(["image", "richtext", "links"]);
    expect(blocks("image-accordion", { items: [{ _id: "a", title: "A", image: photo }] })).toEqual([
      "image",
      "heading",
    ]);
  });

  it("checks the colours of words, on what they stand on", () => {
    for (const name of NAMES) expect(found(name, {}), name).toEqual([]);
    expect(found("timeline", { card_bg: "#111111" })).toEqual([
      "builder_text_contrast: titles",
      "builder_text_contrast: text",
    ]);
    expect(found("content-toggle", { badge_bg: "#111111" })).toEqual([
      "builder_text_contrast: badge",
    ]);
    expect(
      found("content-toggle", { toggle_style: "buttons", btn_bg_active: { color: "#eeeeee" } }),
    ).toEqual(["builder_text_contrast: choice made"]);
    expect(found("content-reveal", { content_box_bg: { color: "#111111" } })).toContain(
      "builder_text_contrast: text",
    );
    expect(found("before-after", { label_bg: "#eeeeee" })).toEqual([
      "builder_text_contrast: labels",
    ]);
    expect(found("hotspot", { pins: [{ _id: "a", title: "A", color: "#eeeeee" }] })).toEqual([
      "builder_text_contrast: marks",
    ]);
  });

  it("reads a year written close to what is before it (S-1892)", () => {
    expect(dateKey("c.1890")).toBe("1890-00-00");
    expect(dateKey("ca.1890")).toBe("1890-00-00");
    expect(dateKey("4.5.1912")).toBe("1912-00-00");
    expect(dateKey("12345")).toBeUndefined();
  });
});
