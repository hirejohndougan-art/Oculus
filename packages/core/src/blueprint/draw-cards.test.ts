// An exhibit's cards (S-3800): one photo and its story each, drawn as a plain
// list with the buttons its script shows. Every name is invented.
import { describe, expect, it } from "vitest";
import { validateSitePages } from "../site-pages.js";
import { elementBlocks } from "./blocks.js";
import { drawBlueprint, type DrawSite } from "./draw.js";
import { ALL_WIDGETS, settingBlock } from "./oculus-widgets.js";
import type { PageElement, Settings } from "./types.js";

const HIDDEN = "1a2b3c4d-0000-4000-8000-000000000001";
const LOGO = "1a2b3c4d-0000-4000-8000-000000000002";
const site: DrawSite = {
  editor: false,
  link: (l) => (l.type === "home" ? "/" : l.type === "url" ? l.url : undefined),
  picture: (p) =>
    p.recordId === HIDDEN ? undefined : { src: `/${p.mediaId ?? p.recordId}.png`, alt: "Its own" },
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

const cards = (list: readonly Settings[], more: Settings = {}): PageElement =>
  ({
    id: "deck1",
    elType: "widget",
    widgetType: "story-cards",
    settings: { cards: list, ...more },
  }) as unknown as PageElement;
const draw = (list: readonly Settings[], over: Partial<DrawSite> = {}, more: Settings = {}) =>
  drawBlueprint([cards(list, more)], { ...site, ...over });
const words = [{ type: "paragraph", runs: [{ text: "It burned." }] }];
const fire = {
  _id: "a",
  image: { mediaId: LOGO },
  date: "1900",
  title: "The fire",
  content: words,
};
const depot = { _id: "b", date: "1902", title: "A new depot" };

describe("an exhibit's cards (S-3800)", () => {
  it("are a list of a photo, a date, a title and a story, each with an address that stays with it", () => {
    const html = draw([fire, depot]);
    expect(html).toContain('<li id="card-deck1-a" class="bpb-cards__card">');
    expect(html).toContain(`src="/${LOGO}.png"`);
    expect(html).toContain(
      '<p class="bpb-cards__date">1900</p><h2 class="bpb-cards__title">The fire</h2>',
    );
    expect(draw([depot, fire])).toContain('<li id="card-deck1-a"');
    // Every button waits for the script: without it there is nothing that does nothing.
    const buttons = html.match(/<button[^>]*>/g) ?? [];
    expect(buttons.length).toBeGreaterThan(6);
    expect(buttons.every((b) => b.endsWith(" hidden>"))).toBe(true);
    expect(html).toContain('aria-label="2 of 2: A new depot"');
    expect(html).toContain(" data-cards>");
  });

  it("say where a photo is from, under it, and lead to more when there is somewhere to go", () => {
    const html = draw([
      {
        ...fire,
        caption: "The ruins",
        image: { mediaId: LOGO, source: "Source: Invented Archives" },
        link_text: "More about it",
        link: { link: { type: "home" } },
      },
      { ...depot, link_text: "Nowhere", link: { link: { type: "page", pageId: HIDDEN } } },
    ]);
    expect(html).toContain('<span class="bpb-caption">The ruins</span><span class="bpb-source">');
    expect(html).toContain('<p class="bpb-cards__more"><a href="/">More about it</a></p>');
    expect(html).not.toContain("Nowhere");
  });

  it("leave out one with nothing in it, and a photo visitors can't see", () => {
    expect(draw([{ _id: "a" }, { _id: "b" }])).toBe("");
    const html = draw([{ _id: "a", image: { recordId: HIDDEN } }, depot]);
    expect(html.match(/<li/g)).toHaveLength(1);
    // One card has nowhere to go, so it gets no deck.
    expect(html).not.toContain("data-cards>");
    expect(draw([{ _id: "a", image: { recordId: HIDDEN }, title: "Kept" }, depot])).not.toContain(
      HIDDEN,
    );
  });

  it("escape what was typed", () => {
    const html = draw([{ _id: "a", title: "<b>x</b>", date: '"1900"' }, depot]);
    expect(html).not.toContain("<b>x");
    expect(html).toContain("&lt;b&gt;x");
  });

  it("stand one under another in the builder, with a place for each photo", () => {
    const html = draw([{ _id: "a" }, { _id: "b" }], { editor: true });
    expect(html.match(/bpb-empty-widget/g)).toHaveLength(2);
    expect(html).not.toContain("data-cards>");
  });

  it("are checked as any page's words and pictures are", () => {
    const blocks = elementBlocks([cards([{ ...fire, alt: "A burned building" }])]);
    expect(blocks.map((b) => b.block.type)).toEqual(["media", "heading", "richtext"]);
    const section = {
      id: "s1",
      elType: "container",
      settings: {},
      elements: [cards([fire, depot])],
    };
    const checked = validateSitePages({
      pages: [
        {
          id: "1a2b3c4d-0000-4000-8000-000000000099",
          title: "The story",
          address: "/story",
          blocks: [],
          blueprint: { v: 1, elements: [section] },
        },
      ],
    });
    expect(checked.ok ? [] : checked.issues).toEqual([]);
    expect(ALL_WIDGETS["story-cards"]?.show).toBe(true);
    expect(settingBlock("story-cards")?.controls[0]?.fields?.map((f) => f.name)).toContain("image");
  });
});
