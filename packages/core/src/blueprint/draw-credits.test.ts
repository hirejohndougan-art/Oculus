// The credits element (T-207o): roles and names, logos with their text
// descriptions, and links; nothing for an empty one. Every name is invented.
import { describe, expect, it } from "vitest";
import { checkDesignAccessibility } from "../site-accessibility.js";
import { pageLinkIds, validateSitePages, type SitePage } from "../site-pages.js";
import { checkElementsAccessibility } from "./accessibility.js";
import { elementBlocks } from "./blocks.js";
import { drawBlueprint, type DrawSite } from "./draw.js";
import { ALL_WIDGETS, UNNAMED, settingBlock } from "./oculus-widgets.js";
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
const element = (settings: Settings): PageElement => ({
  id: "w1",
  elType: "widget",
  widgetType: "credits",
  settings,
});
const draw = (credits: readonly Settings[], more: Settings = {}, over: Partial<DrawSite> = {}) =>
  drawBlueprint(
    [element({ credits: credits.map((c, i) => ({ _id: `c${String(i)}`, ...c })), ...more })],
    {
      ...site,
      ...over,
    },
  );
const page = (settings: Settings): SitePage =>
  ({
    id: "1a2b3c4d-0000-4000-8000-000000000099",
    title: "Thanks",
    address: "/thanks",
    blocks: [],
    blueprint: {
      v: 1,
      elements: [{ id: "s1", elType: "container", settings: {}, elements: [element(settings)] }],
    },
  }) as unknown as SitePage;
const url = (to: string) => ({ link: { type: "url", url: to } });

describe("the credits element (T-207o)", () => {
  it("lists roles and names, those with the same role under one", () => {
    const html = draw([
      { role: "Curator", name: "Ada Example" },
      { role: "Lender", name: "Invented Library" },
      { role: "Lender", name: "Bay Example" },
      { name: "Everyone who helped" },
    ]);
    expect(html).toContain('<h2 class="bpb-credits__title">Credits</h2>');
    expect(html.match(/<dt/g)).toHaveLength(2);
    expect(html).toMatch(
      /<dt[^>]*>Lender<\/dt><dd[^>]*><span[^>]*><span[^>]*>Invented Library<\/span><\/span><\/dd><dd[^>]*>.*Bay Example/,
    );
    expect(html).toMatch(/<\/dl><ul[^>]*><li[^>]*>.*Everyone who helped/);
    expect(draw([{ role: "Curator", name: "Ada" }], { heading: "" })).not.toContain("<h2");
  });

  it("describes every logo: in its own words, the picture's, or by its role when nothing else says it", () => {
    const logo = { mediaId: LOGO };
    const alt = (credit: Settings) => /alt="([^"]*)"/.exec(draw([credit]))?.[1];
    expect(alt({ role: "Sponsor", name: "Example Bank", logo, alt: "A blue anchor" })).toBe(
      "A blue anchor",
    );
    expect(
      alt({ role: "Sponsor", name: "Example Bank", logo: { ...logo, alt: "An anchor" } }),
    ).toBe("An anchor");
    expect(alt({ role: "Sponsor", name: "Example Bank", logo })).toBe("Its own");
    expect(alt({ role: "Sponsor", logo })).toBe("Sponsor");
    // One not public here isn't shown; the name still is.
    const gone = draw([{ role: "Sponsor", name: "Example Bank", logo: { recordId: HIDDEN } }]);
    expect(gone).not.toContain("<img");
    expect(gone).toContain("Example Bank");
    expect(draw([{ role: "Sponsor", logo: { recordId: HIDDEN } }])).toBe("");
  });

  it("links a credit, only where a link may lead, and escapes everything typed", () => {
    const link = url("https://example.org/");
    expect(draw([{ role: "Sponsor", name: "Example Bank", link }])).toContain(
      '<a href="https://example.org/" class="bpb-credits__link">',
    );
    expect(
      draw([{ name: "Later", link: { link: { type: "page", pageId: HIDDEN } } }]),
    ).not.toContain("<a");
    expect(draw([{ name: "Out", link: { ...link, external: true } }])).toContain("(new tab)");
    const bad = `<img src=x onerror=alert(1)>"'`;
    const html = draw([{ role: bad, name: bad, alt: bad, logo: { mediaId: LOGO } }], {
      heading: bad,
    });
    expect(html).not.toContain("<img src=x");
    expect(html).not.toMatch(/style=|<script/);
    expect(html.match(/&lt;img src=x/g)).toHaveLength(4);
  });

  it("shows nothing with nobody in it, and says so in the editor", () => {
    expect(draw([])).toBe("");
    expect(draw([{ role: "Curator" }])).toBe("");
    // A new one's roles, not filled in yet, are for the editor alone.
    const fresh = [{ role: "Curator", name: UNNAMED }];
    expect(draw(fresh)).toBe("");
    expect(draw(fresh, {}, { editor: true })).toContain("[Name]");
    expect(draw([], {}, { editor: true })).toContain("bpb-empty-widget");
  });

  it("is offered on pages, starts with three roles to fill in, and is checked as other elements are", () => {
    expect(ALL_WIDGETS.credits).toMatchObject({ show: true, categories: ["oculus"] });
    const start = settingBlock("credits")?.controls.find((c) => c.name === "credits")?.default;
    expect((start as { role: string }[]).map((c) => c.role)).toEqual([
      "Curator",
      "Sponsor",
      "Lender",
    ]);
    const settings = {
      heading: "Thanks to",
      credits: [
        {
          _id: "a",
          role: "Sponsor",
          name: "Example Bank",
          logo: { mediaId: LOGO },
          link: { link: { type: "page", pageId: HIDDEN } },
        },
        { _id: "b", role: "Lender", name: "Ada", logo: { recordId: HIDDEN } },
      ],
    };
    const checked = validateSitePages({
      pages: [page(settings), { id: HIDDEN, title: "The bank", address: "/bank", blocks: [] }],
    });
    expect(checked.ok ? [] : checked.issues).toEqual([]);
    // What it names is known, so an unpublished page or record in it is found and left out.
    expect(pageLinkIds({ pages: [page(settings)] })).toContain(HIDDEN);
    expect(elementBlocks([element(settings)]).map((b) => b.path.slice(2).join("."))).toEqual([
      "heading",
      "credits.0.logo",
      "credits.0.link",
      "credits.1.logo",
    ]);
    // A bad link is refused as anywhere else.
    const script = { credits: [{ _id: "a", name: "x", link: url("javascript:alert(1)") }] };
    expect(validateSitePages({ pages: [page(script)] }).ok).toBe(false);
  });

  it("refuses a logo's description that says nothing, and words that can't be read", () => {
    const found = (credit: Settings) =>
      checkDesignAccessibility({
        menus: { main: [], footer: [] },
        pages: { pages: [page({ credits: [{ _id: "a", ...credit }] })] },
        headerFooter: { header: { blocks: [] }, footer: { blocks: [] } },
      }).map((f) => f.code);
    expect(found({ role: "Sponsor", name: "Example Bank", logo: { mediaId: LOGO } })).toEqual([]);
    expect(found({ role: "Sponsor", logo: { recordId: LOGO }, alt: "logo.png" })).toEqual([
      "image_description_unhelpful",
    ]);
    expect(
      checkElementsAccessibility({
        elements: [element({ text_color: "#eeeeee", credits: [{ _id: "a", name: "Ada" }] })],
        colors: {
          page: "#ffffff",
          surface: "#f4f4f4",
          text: "#222222",
          heading: "#111111",
          muted: "#555555",
          link: "#0b5394",
          accent: "#1f4d3f",
          onAccent: "#ffffff",
        },
        baseSize: 16,
      }).map((f) => f.what),
    ).not.toEqual([]);
  });
});
