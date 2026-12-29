import { describe, expect, it } from "vitest";
import { blueprintCss } from "./css.js";
import { drawBlueprint, iconSvg, type DrawSite } from "./draw.js";
import type { PageElement, Settings } from "./types.js";

const RECORD = "0b4d3c1e-5a6f-4e2d-9c8b-7a6f5e4d3c2b";
const home = { link: { type: "home" } };
const hidden = { link: { type: "record", recordId: RECORD } };
const site = (over: Partial<DrawSite> = {}): DrawSite => ({
  editor: false,
  link: (l) => (l.type === "home" ? "/" : l.type === "url" ? l.url : undefined),
  picture: () => ({
    src: "/p.jpg",
    srcset: "/p.jpg 600w",
    width: 600,
    height: 400,
    alt: "Its own words",
    title: "Pier",
  }),
  richText: () => "<p>words</p>",
  name: "Site",
  year: 2026,
  search: { action: "/search", name: "q", value: 'a"b' },
  own: () => undefined,
  words: {
    newTab: "(opens in a new tab)",
    search: "Search",
    link: "Link",
    addButtons: "Add some buttons",
    finished: "Finished:",
    currentStep: "Current step:",
    rated: (rating, most) => `Rated ${rating} out of ${most}`,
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
    widget: (name) => `Empty ${name}`,
  },
  ...over,
});
const widget = (widgetType: string, settings: Settings = {}): PageElement => ({
  id: "w1",
  elType: "widget",
  widgetType,
  settings,
});
const draw = (element: PageElement, over?: Partial<DrawSite>) =>
  drawBlueprint([element], site(over));
const box = (settings: Settings, ...elements: PageElement[]): PageElement =>
  ({ id: "b1", elType: "container", settings, elements }) as PageElement;

describe("drawBlueprint (T-199e)", () => {
  it("escapes every typed word", () => {
    const bad = `<img src=x onerror="a">&'`;
    const good = "&lt;img src=x onerror=&quot;a&quot;&gt;&amp;&#39;";
    const typed: PageElement[] = [
      widget("heading", { title: bad, _badge: bad }),
      widget("button-group", {
        label: bad,
        buttons: [{ _id: "a", text: bad, aria: bad, link: home }],
      }),
      widget("icon-list", { items: [{ _id: "a", text: bad }] }),
      widget("search-form", { label: bad, placeholder: bad, button: "text", button_text: bad }),
      widget("image", { image: { recordId: RECORD, alt: bad } }),
      widget("image", {
        image: { recordId: RECORD },
        alt: bad,
        caption_source: "custom",
        caption: bad,
      }),
      widget("divider", { element: "text", text: bad }),
    ];
    for (const element of typed) {
      const html = draw(element);
      expect(html).toContain(good);
      expect(html).not.toContain("<img src=x");
      expect(html).not.toContain('onerror="');
    }
  });

  it("writes no inline style and no script", () => {
    const html = draw(
      box(
        { background: { color: "#fff" }, _animation: "fadeIn", _animation_duration: "slow" },
        widget("heading", { title_color: "#000" }),
      ),
    );
    expect(html).not.toMatch(/style=|<script|\son/);
    expect(html).toContain("bpb-fade bpb-fade--slow");
  });

  it("hides links to what isn't public, and buttons that would go nowhere", () => {
    expect(draw(widget("heading", { title: "A", link: hidden }))).not.toContain("<a");
    const buttons = { buttons: [{ _id: "a", text: "Go", link: hidden }] };
    expect(draw(widget("button-group", buttons))).toBe("");
    expect(draw(widget("button-group", buttons), { editor: true })).toContain(
      'aria-disabled="true"',
    );
    const list = draw(widget("icon-list", { items: [{ _id: "a", text: "Go", link: hidden }] }));
    expect(list).toContain("Go");
    expect(list).not.toContain("<a");
  });

  it("says when a link opens a new tab", () => {
    const html = draw(widget("heading", { title: "A", link: { ...home, external: true } }));
    expect(html).toContain('target="_blank" rel="noopener"');
    expect(html).toContain('<span class="screen-reader-text"> (opens in a new tab)</span></a>');
  });

  it("makes a whole box a link only when nothing in it is one", () => {
    expect(draw(box({ link: home }, widget("heading", { title: "A" })))).toMatch(
      /^<a class="bpb-el/,
    );
    const linked = draw(box({ link: home }, widget("heading", { title: "A", link: home })));
    expect(linked).toMatch(/^<div /);
    expect(linked.match(/<a /g)).toHaveLength(1);
  });

  it("describes pictures: the page's words, then the picture's own, or none for decoration", () => {
    const image = { recordId: RECORD };
    expect(draw(widget("image", { image }))).toContain('alt="Its own words"');
    expect(draw(widget("image", { image: { ...image, alt: "Here" } }))).toContain('alt="Here"');
    expect(draw(widget("image", { image, alt: "Now" }))).toContain('alt="Now"');
    const decoration = draw(
      widget("image", { image, decorative: "yes", link_to: "custom", link: home }),
    );
    expect(decoration).toContain('alt=""');
    expect(decoration).toContain('aria-label="Pier"');
    expect(draw(widget("image", { image }), { picture: () => undefined })).toBe("");
  });

  it("marks elements for the canvas only, where empty and draft ones show too", () => {
    const heading = widget("heading", { title: "" });
    expect(draw(heading)).toBe("");
    expect(draw(heading, { editor: true })).toContain("Empty heading");
    const draft = widget("heading", { title: "Later", _draft: "yes" });
    expect(draw(draft)).toBe("");
    expect(draw(draft, { editor: true })).toContain('data-bpb-draft="1"');
    expect(draw(widget("spacer"))).not.toContain("data-");
    expect(draw(widget("spacer"), { editor: true })).toContain(
      'data-id="w1" data-type="widget" data-widget="spacer"',
    );
  });

  it("asks the site for its own widgets, and fills in the search a visitor made", () => {
    const own = (element: { widgetType: string }) => `<p>${element.widgetType}</p>`;
    expect(draw(widget("recently-added"), { own })).toContain("<p>recently-added</p>");
    expect(draw(widget("search-form", { prefill: "yes" }))).toContain('name="q" value="a&quot;b"');
    expect(draw(widget("search-form", { prefill: "yes" }), { editor: true })).not.toContain(
      "value=",
    );
  });

  it("draws no icon it doesn't have", () => {
    expect(iconSvg("constructor")).toBe("");
    expect(iconSvg("star")).toContain("<svg");
  });
});

describe("blueprintCss (T-199e)", () => {
  const css = (element: PageElement, url?: string) =>
    blueprintCss([element], {
      fontStack: () => "serif",
      pictureUrl: () => url,
      asset: (name) => `/a/${name}.svg`,
    });
  const picture = widget("heading", { _background: { image: { recordId: RECORD } } });

  it("keeps a picture's address inside its quotes, and leaves out one that can't be shown", () => {
    expect(css(picture, '/p.jpg"); } body{x:"\n')).toContain('url("/p.jpg%22); } body{x:%22%0a")');
    expect(css(picture)).not.toContain("background");
  });

  it("stacks a row of boxes on phones, but not one holding the logo or menu", () => {
    const row = (inside: PageElement) =>
      css(box({ flex_direction: "row" }, box({}), box({}, inside)));
    expect(row(widget("heading"))).toContain("> .bpb-con{flex: 0 0 auto; width: 100%;}");
    expect(row(widget("nav-menu"))).not.toContain("> .bpb-con{");
  });

  it("links no box round what is pressed or played in it (S-1898)", () => {
    const item = { _id: "a", title: "When?", content: [] };
    const opens = draw(box({ link: home }, widget("accordion", { items: [item] })));
    expect(opens).toContain("<summary");
    expect(opens).not.toContain('<a class="bpb-el');
    const frame = { own: () => '<iframe src="/v"></iframe>' };
    expect(draw(box({ link: home }, widget("video")), frame)).not.toContain("<a ");
    expect(draw(box({ link: home }, widget("heading", { title: "Hours" })))).toContain("<a ");
  });

  it("writes no styles for what is hidden on the live site (S-1895)", () => {
    const behind = { background: { type: "classic", image: { recordId: RECORD } } };
    const words = widget("heading", { title: "Soon", title_color: "#123456" });
    const css = (settings: Settings) =>
      blueprintCss([box({ ...behind, ...settings }, words)], {
        fontStack: () => "serif",
        pictureUrl: () => "/soon.jpg",
        asset: () => "",
      });
    expect(css({})).toContain("/soon.jpg");
    expect(css({ _draft: "yes" })).toBe("");
  });

  it("names an icon by its words as typed (S-1899)", () => {
    expect(draw(widget("icon", { icon: "star", label: "US$& more" }))).toContain(
      'role="img" aria-label="US$&amp; more">',
    );
  });
});
