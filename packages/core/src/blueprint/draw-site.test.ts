/** Blueprint's site title, breadcrumbs and sitemap (T-200d2): what its own answers can't show. */
import { describe, expect, it } from "vitest";
import { checkElementsAccessibility } from "./accessibility.js";
import { elementBlocks } from "./blocks.js";
import { drawBlueprint, type DrawSite } from "./draw.js";
import { blueprintCss } from "./css.js";
import { blueprintBaseCss } from "./site-css.js";
import type { PageElement, Settings } from "./types.js";

const VISIT = "1a2b3c4d-0000-4000-8000-000000000001";
const GONE = "1a2b3c4d-0000-4000-8000-000000000002";

const site: DrawSite = {
  editor: false,
  link: (l) =>
    l.type === "page"
      ? l.pageId === VISIT
        ? "/visit"
        : undefined
      : l.type === "home"
        ? "/"
        : undefined,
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

const pages = [
  { title: "Home", address: "/" },
  { title: "Visit", address: "/visit" },
  { title: HOSTILE, address: "/visit/hours" },
  { title: "Holidays", address: "/visit/hours/holidays" },
  { title: "Visitors' book", address: "/visitors" },
  { title: "Deep", address: "/about/people/ana" },
  { title: "About", address: "/about" },
];
const at = (address: string, title = "Here"): Partial<DrawSite> => ({
  pages,
  here: { title, address },
});
const plain = (html: string) =>
  html
    .replace(/<svg[\s\S]*?<\/svg>/g, ">")
    .replace(/<[^>]+>/g, "|")
    .replace(/\|+/g, "|");
const all = { _id: "a", title: "Pages", orderby: "menu_order", hierarchical: "yes" };

describe("the site's name, a page's place in it and its pages (T-200d2)", () => {
  it("escapes everything typed", () => {
    for (const html of [
      draw("site-title", {}, { name: HOSTILE }),
      draw(
        "breadcrumbs",
        { home_label: HOSTILE, separator_type: "text", separator_text: HOSTILE },
        at("/visit/hours/holidays", HOSTILE),
      ),
      draw("sitemap", { sections: [{ ...all, title: HOSTILE }] }, { pages }),
    ]) {
      expect(html).toContain("&lt;img src=x");
      expect(html).not.toContain("<img src=x");
      expect(html).not.toMatch(/ style=|<script/);
    }
  });

  it("draws the site's name, a link to the home page unless turned off", () => {
    expect(draw("site-title", {})).toContain('<a href="/" rel="home">Site</a>');
    expect(draw("site-title", { link_home: "", tag: "h1" })).toContain(
      '<p class="bpb-site-title__name">Site</p>',
    );
    expect(draw("site-title", {}, { name: "" })).not.toContain("bpb-site-title");
    expect(draw("site-title", {}, { name: "", editor: true })).toContain("Site name");
  });

  it("goes from the home page down to this one, by address, leaving out what isn't there", () => {
    const html = draw("breadcrumbs", {}, at("/visit/hours/holidays", "Holidays"));
    expect([...html.matchAll(/<a [^>]*href="([^"]+)"/g)].map((m) => m[1])).toEqual([
      "/",
      "/visit",
      "/visit/hours",
    ]);
    expect(html).toMatch(/aria-current="page">Holidays</);
    expect(html).toContain('<nav class="bpb-breadcrumbs" aria-label="Breadcrumbs">');
    // /about/people isn't a page.
    expect(plain(draw("breadcrumbs", {}, at("/about/people/ana", "Ana")))).toContain(
      "|Home|>|About|>|Ana|",
    );
    expect(draw("breadcrumbs", {}, at("/", "Home"))).not.toContain("bpb-breadcrumbs");
    expect(draw("breadcrumbs", {})).not.toContain("bpb-breadcrumbs");
    expect(draw("breadcrumbs", {}, { editor: true })).toContain("This page");
  });

  it("follows its settings", () => {
    const html = draw(
      "breadcrumbs",
      {
        home_display: "icon",
        home_icon: "home",
        show_current: "",
        separator_type: "text",
        separator_text: "::",
      },
      at("/visit/hours", "Hours"),
    );
    expect(html).toContain('class="screen-reader-text">Home<');
    expect(html).toContain("bpb-breadcrumbs__home-icon");
    expect(html).toContain(">::<");
    expect(html).not.toContain("aria-current");
    expect(draw("breadcrumbs", { current_length: 3 }, at("/visit", "𝒜𝒷𝒸𝒹"))).toContain(">𝒜𝒷𝒸…<");
    expect(draw("breadcrumbs", { show_home: "" }, at("/visit", "Visit"))).not.toContain("<a ");
  });

  it("lists the pages under the pages above them, once each", () => {
    const html = draw("sitemap", { sections: [all] }, { pages });
    expect(plain(html)).toContain("|Pages|Home|Visit|&lt;img");
    expect([...html.matchAll(/href="([^"]+)"/g)].map((m) => m[1]).sort()).toEqual(
      pages.map((p) => p.address).sort(),
    );
    expect(html.match(/bpb-sitemap__list--sub/g)).toHaveLength(3);
    expect(html).toContain('aria-labelledby="bpb-sitemap-w1-a"');
    const flat = draw(
      "sitemap",
      { sections: [{ ...all, hierarchical: "", orderby: "title" }] },
      { pages },
    );
    expect(flat).not.toContain("--sub");
    expect([...flat.matchAll(/href="([^"]+)"/g)].map((m) => m[1]).slice(-6)).toEqual([
      "/about",
      "/about/people/ana",
      "/visit/hours/holidays",
      "/",
      "/visit",
      "/visitors",
    ]);
    const two = draw("sitemap", { sections: [{ ...all, depth: 2 }] }, { pages });
    expect(two).toContain("/visit/hours");
    expect(two).not.toContain("holidays");
    expect(
      draw("sitemap", { sections: [{ ...all, limit: 2 }] }, { pages }).match(/<li/g),
    ).toHaveLength(2);
  });

  it("lists only the pages under a chosen one, and nothing when it is gone", () => {
    const under = (pageId: string) =>
      draw(
        "sitemap",
        { sections: [{ ...all, under: { link: { type: "page", pageId } } }] },
        { pages },
      );
    expect([...under(VISIT).matchAll(/href="([^"]+)"/g)].map((m) => m[1])).toEqual([
      "/visit/hours",
      "/visit/hours/holidays",
    ]);
    expect(under(GONE)).not.toContain("bpb-sitemap");
    expect(draw("sitemap", {})).not.toContain("bpb-sitemap");
    expect(draw("sitemap", {}, { editor: true })).toContain("No pages");
    // The site's rules see the link and the title, so a page that goes away is named.
    expect(
      elementBlocks([
        widget("sitemap", {
          sections: [{ ...all, under: { link: { type: "page", pageId: VISIT } } }],
        }),
      ]).map((b) => b.block.type),
    ).toEqual(["heading", "links"]);
  });

  it("uses fewer columns on smaller screens unless told otherwise", () => {
    const css = (settings: Settings) =>
      blueprintCss([widget("sitemap", settings)], {
        fontStack: () => "serif",
        pictureUrl: () => undefined,
        asset: (n) => n,
      });
    expect(css({})).toMatch(/63\.99rem[\s\S]*cols: 2;[\s\S]*47\.99rem[\s\S]*cols: 1;/);
    expect(css({ columns: "1" })).not.toMatch(/cols: 2/);
    expect(css({ columns_mobile: "2" })).not.toMatch(/47\.99rem[\s\S]*cols: 1;/);
  });

  it("checks the colours of their words", () => {
    // The name's own colour, not the links': the setting is on the words round the link.
    expect(blueprintBaseCss({ asset: (n) => n })).toContain(
      ".bpb .bpb-site-title__name a{color:inherit}",
    );
    for (const name of ["site-title", "breadcrumbs", "sitemap"])
      expect(found(name, {}), name).toEqual([]);
    expect(found("site-title", { title_color: "#eeeeee" })).toEqual([
      "builder_text_contrast: site's name",
    ]);
    expect(found("breadcrumbs", { link_color: "#eeeeee" })).toEqual([
      "builder_link_contrast: links",
    ]);
    expect(found("breadcrumbs", { text_color: "#eeeeee" })).toEqual([
      "builder_text_contrast: current page",
    ]);
    expect(found("sitemap", { title_color: "#eeeeee" })).toEqual(["builder_text_contrast: titles"]);
  });
});
