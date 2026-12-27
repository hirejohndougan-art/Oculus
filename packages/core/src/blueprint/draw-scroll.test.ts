/** Blueprint's galleries, carousels and table of contents with no script (T-200c): what its own answers can't show. */
import { describe, expect, it } from "vitest";
import { checkElementsAccessibility } from "./accessibility.js";
import { blueprintCss } from "./css.js";
import { elementBlocks } from "./blocks.js";
import { drawBlueprint, type DrawSite } from "./draw.js";
import { pageHeadings } from "./draw-scroll.js";
import { blueprintBaseCss } from "./site-css.js";
import type { BoxElement, PageElement, Settings, WidgetElement } from "./types.js";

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

const home = { link: { type: "home" } };
const away = { link: { type: "url", url: "https://example.org/a" }, external: true };
const photo = { recordId: "0b4d3c1e-5a6f-4e2d-9c8b-7a6f5e4d3c2b", alt: "A pier" };
const hidden = { link: { type: "record", recordId: "0b4d3c1e-5a6f-4e2d-9c8b-7a6f5e4d3c2b" } };
const NAMES = [
  "gallery",
  "image-carousel",
  "testimonial-carousel",
  "logo-carousel",
  "slides",
  "table-of-contents",
] as const;
const plain = { ...photo, alt: "" };
const heading = (id: string, title: string, tag = "h2"): WidgetElement => ({
  id,
  elType: "widget",
  widgetType: "heading",
  settings: { title, tag },
});
const contents = (settings: Settings = {}): PageElement => ({
  id: "t1",
  elType: "widget",
  widgetType: "table-of-contents",
  settings,
});

describe("galleries, carousels and a table of contents, with no script (T-200c)", () => {
  it("escapes everything typed, with no inline style or script", () => {
    const all: readonly (readonly [string, Settings])[] = [
      ["gallery", { gallery: [{ _id: "a", image: photo, caption: HOSTILE, link: home }] }],
      [
        "image-carousel",
        { carousel_label: HOSTILE, gallery: [{ _id: "a", image: photo, caption: HOSTILE }] },
      ],
      [
        "testimonial-carousel",
        { items: [{ _id: "a", quote: HOSTILE, name: HOSTILE, title: HOSTILE, rating: 4 }] },
      ],
      ["logo-carousel", { logos: [{ _id: "a", name: HOSTILE, link: home }] }],
      [
        "slides",
        {
          slides: [
            {
              _id: "a",
              title: HOSTILE,
              description: HOSTILE,
              button_text: HOSTILE,
              link: away,
              link_whole: "yes",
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
    const page = drawBlueprint([contents({ title: HOSTILE }), heading("h1", HOSTILE)], site);
    expect(page).not.toContain("<img src=x");
  });

  it("scrolls a carousel by keyboard, with a name, and each slide's place", () => {
    const gallery = [1, 2, 3].map((n) => ({ _id: `a${String(n)}`, image: photo }));
    const html = draw("image-carousel", { gallery });
    expect(html).toMatch(/__viewport" role="region" tabindex="0" aria-label="Image carousel"/);
    expect(html).toContain('data-previous="Previous" data-next="Next"');
    expect(html).toContain('data-name="2 of 3"');
    const bare = draw("image-carousel", { gallery, arrows: "", dots: "" });
    expect(bare).not.toMatch(/data-(previous|name)|--arrows|--dots/);
    expect(draw("image-carousel", { gallery: [] })).not.toContain("bpb-carousel");
    // A picture that isn't public leaves no empty slide.
    expect(draw("image-carousel", { gallery }, { picture: () => undefined })).not.toContain(
      "bpb-carousel",
    );
  });

  it("shows fewer slides on smaller screens unless told how many", () => {
    const css = (settings: Settings) =>
      blueprintCss([widget("image-carousel", settings)], {
        fontStack: () => "serif",
        pictureUrl: () => undefined,
        asset: (n) => n,
      }).match(/per-view: \d+/g);
    expect(css({})).toEqual(["per-view: 3", "per-view: 2", "per-view: 1"]);
    expect(css({ slides_per_view: 1 })).toEqual(["per-view: 1", "per-view: 1", "per-view: 1"]);
    expect(css({ slides_per_view: 5, slides_per_view_mobile: 2 })).toEqual([
      "per-view: 5",
      "per-view: 2",
      "per-view: 2",
    ]);
  });

  it("names a link round a picture that has no words", () => {
    const one = (item: Settings) =>
      draw("gallery", { gallery: [{ _id: "a", ...item }] }, { picture: () => ({ src: "/p.jpg" }) });
    expect(one({ image: photo, link: home })).not.toContain("aria-label");
    expect(one({ image: plain, link: home })).toContain('aria-label="Link"');
    expect(one({ image: plain, link: away })).toContain('aria-label="Link (new tab)"');
    expect(one({ image: plain, link: hidden })).not.toContain("<a ");
    expect(one({ image: plain, caption: "A pier" })).toContain("<figcaption");
  });

  it("fills a row by each picture's own shape", () => {
    const row = (width?: number, height?: number) =>
      draw(
        "gallery",
        { layout: "justified", gallery: [{ _id: "a", image: photo }] },
        { picture: () => ({ src: "/p.jpg", ...(width && height ? { width, height } : {}) }) },
      );
    expect(row(600, 400)).toContain("bpb-r--15");
    expect(row(100, 4000)).toContain("bpb-r--2");
    expect(row(9000, 100)).toContain("bpb-r--50");
    expect(row()).toContain("bpb-r--15");
    expect(blueprintBaseCss({ asset: (n) => n })).toContain(".bpb-r--50{--bpb-r:5}");
  });

  it("uses initials for a person with no photo, and a name for a logo with none", () => {
    const card = (name: string) => draw("testimonial-carousel", { items: [{ _id: "a", name }] });
    expect(card("Ana de la Ruiz")).toContain(">AR</span>");
    expect(card("élan")).toContain(">\u00C9</span>");
    expect(draw("logo-carousel", { logos: [{ _id: "a", name: "Museum" }] })).toContain(
      'bpb-logos__wordmark">Museum<',
    );
  });

  it("lists the page's headings by level, linked to where they are", () => {
    const box = (
      elements: readonly (WidgetElement | BoxElement)[],
      settings: Settings = {},
    ): BoxElement => ({
      id: "b1",
      elType: "container",
      settings,
      elements,
    });
    const page = [
      contents(),
      heading("h1", "The town"),
      box([heading("h2", "The depot", "h3"), heading("h3", "Too deep", "h5")]),
      box([heading("h4", "Not yet")], { _draft: "yes" }),
      heading("h5", "Just large", "div"),
      heading("h6", "The people"),
    ];
    const html = drawBlueprint(page, site);
    expect([...html.matchAll(/href="#([^"]+)"/g)].map((m) => m[1])).toEqual([
      "bpb-h-h1",
      "bpb-h-h2",
      "bpb-h-h6",
    ]);
    expect(html).toContain('<h3 id="bpb-h-h2" class="bpb-heading">');
    expect(html).toMatch(/The town<\/span><\/a><ol class="bpb-toc__list"><li/);
    expect(html).toContain("<details open>");
    expect(
      drawBlueprint([contents({ hierarchical: "", minimize: "" }), ...page.slice(1)], site),
    ).not.toMatch(/<\/a><ol|<details/);
    // With no table of contents, headings are left as they were; with no headings, it isn't drawn.
    expect(pageHeadings(page.slice(1))).toEqual([]);
    expect(drawBlueprint(page.slice(1), site)).not.toContain("bpb-h-");
    expect(drawBlueprint([contents()], site)).not.toContain("bpb-toc");
  });

  it("lists the lines a person adds to a table of contents, after the headings or alone (S-2220)", () => {
    const spot = { spot: "map" };
    const own = {
      entries: [
        { _id: "a", text: "The museum", link: home },
        { _id: "b", text: "Its hours", link: away, under: "yes" },
        { _id: "c", text: "Still to come" },
        { _id: "d", text: "A hidden record", link: hidden },
        { _id: "e", text: " ", link: home },
        { _id: "f", text: "The map", link: spot },
      ],
    };
    const words = (html: string) => [...html.matchAll(/bpb-toc__text">([^<]*)</g)].map((m) => m[1]);
    const page = [heading("h1", "The town"), heading("h2", "The  Depot", "h3")];
    const both = drawBlueprint([contents(own), ...page], site);
    const mine = ["The museum", "Its hours", "Still to come", "The map"];
    expect(words(both)).toEqual(["The town", "The Depot", ...mine]);
    const alone = drawBlueprint([contents({ ...own, source: "own" }), ...page], site);
    expect(words(alone)).toEqual(mine);
    expect(alone).toContain('href="https://example.org/a" target="_blank" rel="noopener"');
    // Under the line above it; and words with no link are words.
    expect(alone).toMatch(
      /The museum<\/span><\/a><ol class="bpb-toc__list"><li[^>]*><a[^>]*><span[^>]*>Its hours/,
    );
    expect(alone).toContain(
      '<span class="bpb-toc__link"><span class="bpb-toc__text">Still to come<',
    );
    // A heading left out by its words, however it is spaced or capitalized.
    const without = drawBlueprint([contents({ leave_out: "the depot\nNot here" }), ...page], site);
    expect(words(without)).toEqual(["The town"]);
    expect(elementBlocks([widget("table-of-contents", own)]).map((b) => b.block.type)).toContain(
      "links",
    );
  });

  it("says in the canvas that a table of contents has nothing to list yet, never to visitors (S-2220)", () => {
    expect(drawBlueprint([contents()], { ...site, editor: true })).toContain("No contents");
    expect(drawBlueprint([contents()], site)).not.toContain("No contents");
  });

  it("tells the site's rules which pictures, headings and links it uses", () => {
    const blocks = (name: string, settings: Settings) =>
      elementBlocks([widget(name, settings)]).map((b) => b.block.type);
    const item = { _id: "a", image: photo, link: home, name: "A", title: "B" };
    expect(blocks("gallery", { gallery: [item] })).toEqual(["image", "links"]);
    expect(blocks("image-carousel", { gallery: [item] })).toEqual(["image", "links"]);
    expect(blocks("testimonial-carousel", { items: [item] })).toEqual(["image", "links"]);
    expect(blocks("logo-carousel", { logos: [item] })).toEqual(["image", "links"]);
    expect(blocks("slides", { slides: [item] })).toEqual(["image", "heading", "links"]);
  });

  it("checks the colours of words, on what they stand on", () => {
    for (const name of NAMES) expect(found(name, {}), name).toEqual([]);
    const gallery = [{ _id: "a", image: photo, caption: "A" }];
    expect(found("gallery", { gallery, caption_color: "#eeeeee" })).toEqual([
      "builder_text_contrast: captions",
    ]);
    expect(
      found("gallery", { gallery, caption_color: "#eeeeee", caption_position: "overlay" }),
    ).toEqual([]);
    expect(found("testimonial-carousel", { skin: "bubble", bubble_color: "#111111" })).toEqual([
      "builder_text_contrast: quotes",
    ]);
    expect(found("slides", { slides: [{ _id: "a", title: "A", bg_color: "#eeeeee" }] })).toEqual([
      "builder_text_contrast: titles",
      "builder_text_contrast: descriptions",
    ]);
    expect(found("table-of-contents", { link_bg_hover: "#111111" })).toEqual([
      "builder_text_contrast: links when pointed at",
    ]);
  });
});
