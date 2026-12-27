/** Blueprint's share links, pictures in a device or a frame, and anchors (T-200b3): what its own answers can't show. */
import { describe, expect, it } from "vitest";
import { checkElementsAccessibility } from "./accessibility.js";
import { elementBlocks } from "./blocks.js";
import { drawBlueprint, type DrawSite } from "./draw.js";
import { checkBlueprintPage } from "./check.js";
import { spotName } from "./draw-parts.js";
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

const home = { link: { type: "home" } };
const away = { link: { type: "url", url: "https://example.org/a" }, external: true };
const photo = { recordId: "0b4d3c1e-5a6f-4e2d-9c8b-7a6f5e4d3c2b", alt: "A pier" };
const page = { url: "https://archive.example.org/a?b=1&c=2", title: `Pier & "bay"` };
const networks = [
  "facebook",
  "x",
  "linkedin",
  "pinterest",
  "reddit",
  "threads",
  "tumblr",
  "telegram",
  "whatsapp",
  "email",
].map((network, i) => ({ _id: `n${String(i)}`, network }));

describe("share links, pictures in frames and anchors (T-200b3)", () => {
  it("shares the page's own address with each network, only when pressed", () => {
    const html = draw("share-buttons", { networks }, { page });
    const links = [...html.matchAll(/href="([^"]+)"/g)].map((m) => m[1] ?? "");
    expect(links).toHaveLength(10);
    for (const link of links) {
      const plain = link.replaceAll("&amp;", "&");
      expect(plain).toContain(encodeURIComponent(page.url));
      expect(() => new URL(plain)).not.toThrow();
    }
    expect(html).toContain('aria-label="Share on Facebook (new tab)"');
    expect(html.match(/rel="noopener noreferrer nofollow"/g)).toHaveLength(9);
    // Nothing is loaded from a network: no picture, script or frame.
    expect(html).not.toMatch(/<img|<script|<iframe| src=/);
    // Without an address there is nothing to share; the editor shows a sample.
    expect(draw("share-buttons", { networks })).not.toContain("bpb-share");
    expect(draw("share-buttons", { networks }, { editor: true })).toContain("bpb-share__btn");
  });

  it("escapes everything typed", () => {
    const all: readonly (readonly [string, Settings])[] = [
      ["share-buttons", { networks: [{ _id: "a", network: "x", label: HOSTILE }] }],
      ["device-mockup", { image: photo, alt: HOSTILE, link: home }],
      ["scrolling-image", { image: photo, alt: HOSTILE, badge: HOSTILE, caption: HOSTILE }],
    ];
    for (const [name, settings] of all) {
      const html = draw(name, settings, { page: { url: HOSTILE, title: HOSTILE } });
      expect(html, name).toContain("&lt;img src=x");
      expect(html, name).not.toContain("<img src=x");
      expect(html, name).not.toMatch(/ style=|<script/);
    }
    expect(draw("menu-anchor", { anchor: HOSTILE })).toContain('id="go-img-src-x-onerror-alert-1"');
  });

  it("links to an anchor on the same page", () => {
    expect(spotName("  Our Hours! ")).toBe("our-hours");
    expect(spotName("Año 1910")).toBe("ano-1910");
    expect(spotName("—")).toBe("");
    expect(spotName("a".repeat(90))).toHaveLength(60);
    expect(draw("menu-anchor", { anchor: "Our Hours" })).toContain('id="go-our-hours"');
    expect(draw("menu-anchor", { anchor: "" })).not.toContain("id=");
    const button = draw("button-group", {
      buttons: [{ _id: "a", text: "Hours", link: { spot: "our-hours" } }],
    });
    expect(button).toContain('href="#go-our-hours"');
    expect(button).not.toContain("_blank");
  });

  it("takes an anchor's name as a link, and nothing that isn't one", () => {
    const issues = (link: unknown) => {
      const checked = checkBlueprintPage({
        v: 1,
        elements: [
          {
            id: "b1",
            elType: "container",
            settings: {},
            elements: [widget("heading", { title: "A", link })],
          },
        ],
      });
      return checked.ok ? 0 : checked.issues.length;
    };
    expect(issues({ spot: "our-hours" })).toBe(0);
    for (const spot of ["", "Our", "a b", "-a", 'a"', 5, "a".repeat(61)])
      expect(issues({ spot }), String(spot)).toBeGreaterThan(0);
    expect(issues({ spot: "a", link: { type: "home" } })).toBeGreaterThan(0);
    expect(issues({ spot: "a", external: true })).toBeGreaterThan(0);
    expect(issues({})).toBeGreaterThan(0);
  });

  it("reaches a picture that moves with the keyboard, and names what has no words", () => {
    const bare = { ...photo, alt: "" };
    const none = { picture: () => ({ src: "/p.jpg" }) };
    expect(draw("scrolling-image", { image: bare }, none)).toMatch(
      /tabindex="0" role="region" aria-label="Picture"/,
    );
    expect(draw("scrolling-image", { image: photo, trigger: "scroll" })).not.toContain("tabindex");
    expect(draw("scrolling-image", { image: bare, link: away }, none)).toContain(
      'aria-label="Link (new tab)"',
    );
    expect(draw("device-mockup", { image: photo, scroll: "manual", link: home })).not.toContain(
      "<a ",
    );
    expect(draw("device-mockup", { image: photo, link: away })).toContain("(new tab)");
    expect(draw("device-mockup", {})).not.toContain("bpb-device");
  });

  it("tells the site's rules which pictures and links it uses", () => {
    const blocks = (name: string, settings: Settings) =>
      elementBlocks([widget(name, settings)]).map((b) => b.block.type);
    expect(blocks("device-mockup", { image: photo, link: home })).toEqual(["image", "links"]);
    expect(blocks("scrolling-image", { image: photo })).toEqual(["image"]);
    expect(blocks("scrolling-image", { image: photo, link: { spot: "a" } })).toEqual(["image"]);
  });

  it("checks the colours of words, and each network's own", () => {
    for (const name of ["share-buttons", "device-mockup", "scrolling-image", "menu-anchor"])
      expect(found(name, {}), name).toEqual([]);
    expect(found("share-buttons", { color_source: "custom", primary_color: "#eeeeee" })).toEqual([
      "builder_text_contrast: words",
    ]);
    expect(found("scrolling-image", { badge_bg: "#eeeeee", badge: "Look" })).toEqual([
      "builder_text_contrast: badge",
    ]);
    // White on every network's colour, as it's drawn last, is 4.5:1 or more.
    const css = blueprintBaseCss({ asset: (n) => n });
    for (const { network } of networks) {
      const all = [
        ...css.matchAll(
          new RegExp(`btn--${network}\\)?\\{--bpb-share-brand: ?(#[0-9a-f]{6})`, "g"),
        ),
      ];
      const color = all.at(-1)?.[1] ?? "";
      expect(color, network).toMatch(/^#/);
      expect(
        found("scrolling-image", { badge: "Look", badge_bg: color, badge_color: "#ffffff" }),
        network,
      ).toEqual([]);
    }
  });
});
