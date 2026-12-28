// Where a page's pictures and facts came from (S-2750): the line under a
// picture and the page's list of sources, which follows what is on the page
// and never names what a visitor can't see. Every name is invented.
import { describe, expect, it } from "vitest";
import { validateSitePages, type SitePage } from "../site-pages.js";
import { drawBlueprint, type DrawSite } from "./draw.js";
import { elementBlocks } from "./blocks.js";
import type { PageElement, Settings } from "./types.js";

const PUBLIC = "1a2b3c4d-0000-4000-8000-000000000001";
const HIDDEN = "1a2b3c4d-0000-4000-8000-000000000002";
const CITED = "1a2b3c4d-0000-4000-8000-000000000003";
const PLAIN = "1a2b3c4d-0000-4000-8000-000000000004";

const site: DrawSite = {
  editor: false,
  link: (link) =>
    link.type === "record"
      ? link.recordId === PUBLIC
        ? `/records/${PUBLIC}`
        : undefined
      : link.type === "url"
        ? link.url
        : undefined,
  picture: (p) =>
    p.recordId === HIDDEN
      ? undefined
      : p.mediaId === CITED
        ? {
            src: "/cited.png",
            alt: "Crates",
            source: {
              line: "Source: Example State Library",
              entry: "Crates, 1910. Example State Library.",
              href: "https://photos.example.org/item/123",
            },
          }
        : { src: "/p.png", alt: "A picture" },
  recordTitle: (id) => (id === PUBLIC ? "The invented depot" : undefined),
  richText: () => "",
  name: "Example",
  year: 2026,
  search: { action: "/search", name: "q", value: "" },
  own: () => "",
  words: new Proxy({} as DrawSite["words"], { get: (_t, key) => String(key) }),
};

let made = 0;
const widget = (widgetType: string, settings: Settings): PageElement => ({
  id: `w${String(++made)}`,
  elType: "widget",
  widgetType,
  settings,
});
const list = (settings: Settings = {}) => widget("page-sources", settings);
const image = (picture: Settings, more: Settings = {}) =>
  widget("image", { image: picture, ...more });
const draw = (elements: readonly PageElement[], over: Partial<DrawSite> = {}) =>
  drawBlueprint(elements, { ...site, ...over });
const items = (html: string) => [...html.matchAll(/<li>(.*?)<\/li>/g)].map((m) => m[1]);
const fromArchive = {
  recordId: PUBLIC,
  source: "Source: Example Archives",
  entry: "A family, 1909. Example Archives.",
};

describe("where a picture is from (S-2750, S-2760)", () => {
  it("stands under it, linked to its record, with its caption", () => {
    const html = draw([
      image(fromArchive, { caption_source: "custom", caption: "A family, 1909" }),
    ]);
    expect(html).toContain(
      `<figcaption><span class="bpb-caption">A family, 1909</span><span class="bpb-source"><a href="/records/${PUBLIC}">Source: Example Archives</a></span></figcaption>`,
    );
  });

  it("is the site picture's own citation unless the page rewords it", () => {
    expect(draw([image({ mediaId: CITED })])).toContain(
      '<a href="https://photos.example.org/item/123">Source: Example State Library</a>',
    );
    expect(draw([image({ mediaId: CITED, source: "From a friend" })])).toContain(">From a friend<");
    // Nothing said, nothing drawn: a page made before this stays as it was.
    expect(draw([image({ mediaId: PLAIN })])).not.toContain("figcaption");
  });

  it("is escaped, and never leads to an address that runs something", () => {
    const html = draw([image({ mediaId: CITED, source: "<b>x</b>" })], {
      picture: () => ({
        src: "/x.png",
        source: { line: "", entry: "", href: "javascript:alert(1)" },
      }),
    });
    expect(html).toContain("&lt;b&gt;x");
    expect(html).not.toContain("javascript:");
  });
});

describe("the page's sources (S-2750)", () => {
  it("are those typed, then each picture's and record's once, in the page's order", () => {
    const html = draw([
      image(fromArchive),
      widget("gallery", {
        gallery: [
          { _id: "a", image: { mediaId: CITED } },
          { _id: "b", image: fromArchive },
        ],
      }),
      list({
        entries: [
          { _id: "a", text: "Invented Daily News, 1909" },
          {
            _id: "b",
            text: "A book",
            link: { link: { type: "url", url: "https://example.org/" } },
          },
        ],
      }),
    ]);
    expect(items(html.slice(html.indexOf("bpb-sources")))).toEqual([
      "Invented Daily News, 1909",
      '<a href="https://example.org/">A book</a>',
      `<a href="/records/${PUBLIC}">A family, 1909. Example Archives.</a>`,
      '<a href="https://photos.example.org/item/123">Crates, 1910. Example State Library.</a>',
    ]);
  });

  it("go with the picture, and leave out a hidden one and one visitors can't see", () => {
    expect(draw([list()])).not.toContain("bpb-sources");
    const hidden = { recordId: HIDDEN, entry: "A secret name" };
    expect(draw([image(hidden), list()])).not.toContain("secret");
    expect(draw([image(fromArchive, { _draft: "yes" }), list()])).not.toContain("bpb-sources");
  });

  it("name a record put on the page by itself, but not one that isn't public", () => {
    const record = (recordId: string) => ({ link: { type: "record", recordId } });
    const drawn = (recordId: string, more: Settings = {}) =>
      items(draw([widget("featured-record", { record: record(recordId), ...more }), list()]));
    expect(drawn(PUBLIC)).toEqual([`<a href="/records/${PUBLIC}">The invented depot</a>`]);
    expect(drawn(PUBLIC, { entry: "The depot, 1902" })[0]).toContain("The depot, 1902");
    expect(drawn(HIDDEN, { entry: "A secret name" })).toEqual([]);
  });

  it("say in the editor where they will be while there are none", () => {
    expect(draw([list()], { editor: true })).toContain("bpb-empty-widget");
  });

  it("are checked and their links known, as other elements' are", () => {
    const page = (elements: readonly PageElement[]) => ({
      pages: [
        {
          id: PUBLIC,
          title: "Picking day",
          address: "/picking-day",
          blocks: [],
          blueprint: {
            v: 1,
            elements: [{ id: "s1", elType: "container", settings: {}, elements }],
          },
        } as unknown as SitePage,
      ],
    });
    const url = (to: string) => ({ link: { type: "url", url: to } });
    const good = [
      image(fromArchive),
      list({
        heading: "Sources",
        entries: [{ _id: "a", text: "A book", link: url("https://example.org/") }],
      }),
    ];
    const checked = validateSitePages(page(good));
    expect(checked.ok ? [] : checked.issues).toEqual([]);
    expect(
      elementBlocks(good)
        .map((b) => b.path.slice(1).join("."))
        .slice(-2),
    ).toEqual(["settings.heading", "settings.entries.0.link"]);
    expect(validateSitePages(page([image({ ...fromArchive, source: 5 })])).ok).toBe(false);
    expect(
      validateSitePages(
        page([list({ entries: [{ _id: "a", text: "x", link: url("javascript:x") }] })]),
      ).ok,
    ).toBe(false);
  });
});
