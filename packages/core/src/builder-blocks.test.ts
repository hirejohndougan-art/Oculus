// The page builder's own widgets (T-131n, D-513): checked as data, only on
// builder pages, their records, pictures and links counted by the pages'
// rules, and the accessibility check's findings.
import { describe, expect, it } from "vitest";
import { checkBuilderBlock } from "./builder-block-check.js";
import { videoEmbedUrl } from "./builder-blocks.js";
import type { Issue } from "./issues.js";
import { newRecordId } from "./record-id.js";
import { checkDesignAccessibility } from "./site-accessibility.js";
import { EMPTY_MENUS } from "./site-menus.js";
import {
  pageLinkIds,
  pageMediaIds,
  pageRecordIds,
  validateSitePages,
  type SitePages,
} from "./site-pages.js";

const RECORD = newRecordId();
const MEDIA = newRecordId();
const PAGE = newRecordId();
const OTHER = newRecordId();

function check(value: Record<string, unknown>) {
  const issues: Issue[] = [];
  const block = checkBuilderBlock(value, ["block"], issues);
  return { block, codes: issues.map((i) => i.code) };
}

const panel = (title: string) => ({ title, paragraphs: [`About ${title}.`] });

describe("the builder's own widgets", () => {
  it("accepts each widget as data", () => {
    const good: Record<string, unknown>[] = [
      {
        type: "button",
        label: "Visit us",
        link: { type: "page", pageId: PAGE },
        look: "secondary",
      },
      { type: "spacer", size: "4" },
      { type: "divider" },
      {
        type: "gallery",
        heading: "Lanterns",
        items: [
          { recordId: RECORD, description: "A brass lantern", caption: "About 1900" },
          { mediaId: MEDIA, description: "The reading room" },
        ],
      },
      {
        type: "video",
        provider: "youtube",
        videoId: "dQw4w9WgXcQ",
        title: "A walk through the archive",
        transcript: { type: "page", pageId: PAGE },
      },
      { type: "video", provider: "vimeo", videoId: "76979871", title: "An interview" },
      { type: "accordion", items: [panel("Hours")] },
      { type: "tabs", items: [panel("Hours"), panel("Prices")] },
      { type: "icons", items: [{ icon: "catalog-card", text: "Card catalogues" }] },
      {
        type: "hero",
        heading: "Welcome",
        text: "Our collections",
        picture: { recordId: RECORD, description: "The museum's front door" },
        button: { label: "Search", link: { type: "search", query: "maps" } },
      },
    ];
    for (const value of good) {
      const { block, codes } = check(value);
      expect([value.type, codes]).toEqual([value.type, []]);
      expect(block).toEqual(value);
    }
  });

  it("refuses what isn't its data", () => {
    const codes = (value: Record<string, unknown>) => check(value).codes;
    expect(codes({ type: "button", label: "", link: { type: "home" } })).toContain("empty");
    expect(
      codes({ type: "button", label: "Go", link: { type: "url", url: "javascript:alert(1)" } }),
    ).not.toEqual([]);
    expect(codes({ type: "button", label: "Go", link: { type: "home" }, look: "red" })).toEqual([
      "invalid_look",
    ]);
    expect(codes({ type: "spacer", size: "9" })).toEqual(["invalid_size"]);
    expect(codes({ type: "spacer", size: "4px" })).toEqual(["invalid_size"]);
    expect(codes({ type: "divider", style: "x" })).toEqual(["unknown_key"]);
    expect(codes({ type: "gallery", items: [] })).toEqual(["invalid_items"]);
    expect(
      codes({ type: "gallery", items: [{ recordId: RECORD, mediaId: MEDIA, description: "x" }] }),
    ).toEqual(["invalid_picture"]);
    expect(codes({ type: "gallery", items: [{ recordId: RECORD, description: "" }] })).not.toEqual(
      [],
    );
    expect(
      codes({ type: "video", provider: "youtube", videoId: 'x"><script>', title: "T" }),
    ).toEqual(["invalid_video"]);
    expect(codes({ type: "video", provider: "vimeo", videoId: "abc", title: "T" })).toEqual([
      "invalid_video",
    ]);
    expect(codes({ type: "video", provider: "dailymotion", videoId: "1", title: "T" })).toEqual([
      "invalid_provider",
    ]);
    expect(codes({ type: "tabs", items: [panel("One")] })).toEqual(["invalid_items"]);
    expect(codes({ type: "icons", items: [{ icon: "../../etc/passwd", text: "x" }] })).toEqual([
      "invalid_icon",
    ]);
    expect(codes({ type: "hero", heading: "Hi", picture: { description: "x" } })).toEqual([
      "invalid_picture",
    ]);
  });

  it("plays videos from the providers' privacy-enhanced addresses only", () => {
    expect(videoEmbedUrl({ provider: "youtube", videoId: "dQw4w9WgXcQ" })).toBe(
      "https://www.youtube-nocookie.com/embed/dQw4w9WgXcQ",
    );
    expect(videoEmbedUrl({ provider: "vimeo", videoId: "76979871" })).toBe(
      "https://player.vimeo.com/video/76979871?dnt=1",
    );
  });
});

const layoutWith = (...widgets: Record<string, unknown>[]) => ({
  sections: [
    {
      id: "sec001",
      kind: "section",
      children: [
        {
          id: "col001",
          kind: "column",
          span: { desktop: 12 },
          children: widgets.map((w, i) => ({
            id: `wid00${String(i)}`,
            kind: "widget",
            widget: w.type,
            settings: Object.fromEntries(Object.entries(w).filter(([k]) => k !== "type")),
          })),
        },
      ],
    },
  ],
});

describe("on a site's pages", () => {
  const pages = (layout: unknown, blocks: unknown[] = []) => ({
    pages: [
      {
        id: PAGE,
        title: "Visit",
        address: "/visit",
        blocks,
        ...(layout === undefined ? {} : { layout }),
      },
      { id: OTHER, title: "Hours", address: "/hours", blocks: [] },
    ],
  });

  it("go only on builder pages, never a simple page or a global block", () => {
    const simple = validateSitePages(pages(undefined, [{ type: "divider" }]));
    expect(simple.ok ? [] : simple.issues.map((i) => i.code)).toEqual(["builder_only"]);
    const global = validateSitePages({
      ...pages(undefined),
      globals: [{ id: newRecordId(), name: "Hours", blocks: [{ type: "divider" }] }],
    });
    expect(global.ok ? [] : global.issues.map((i) => i.code)).toEqual(["builder_only"]);
    expect(validateSitePages(pages(layoutWith({ type: "divider" }))).ok).toBe(true);
  });

  it("count their records, the site's images and page links, and refuse a page that isn't there", () => {
    const read = validateSitePages(
      pages(
        layoutWith(
          { type: "button", label: "Hours", link: { type: "page", pageId: OTHER } },
          { type: "gallery", items: [{ mediaId: MEDIA, description: "The reading room" }] },
          {
            type: "hero",
            heading: "Welcome",
            picture: { recordId: RECORD, description: "The front door" },
            button: { label: "A lantern", link: { type: "record", recordId: OTHER } },
          },
        ),
      ),
    );
    if (!read.ok) throw new Error(JSON.stringify(read.issues));
    const value: SitePages = read.value;
    expect([...pageRecordIds(value)].sort()).toEqual([RECORD, OTHER].sort());
    expect(pageMediaIds(value)).toEqual([MEDIA]);
    expect(pageLinkIds(value)).toEqual([OTHER]);
    const missing = validateSitePages(
      pages(
        layoutWith({
          type: "button",
          label: "Gone",
          link: { type: "page", pageId: newRecordId() },
        }),
      ),
    );
    expect(missing.ok ? [] : missing.issues.map((i) => [i.code, i.path.slice(-2)])).toEqual([
      ["unknown_page", ["link", "pageId"]],
    ]);
  });

  it("are checked for accessibility: link words, picture descriptions, a video's transcript", () => {
    const read = validateSitePages(
      pages(
        layoutWith(
          { type: "button", label: "click here", link: { type: "home" } },
          { type: "gallery", items: [{ recordId: RECORD, description: "image" }] },
          { type: "video", provider: "youtube", videoId: "dQw4w9WgXcQ", title: "A walk" },
        ),
      ),
    );
    if (!read.ok) throw new Error(JSON.stringify(read.issues));
    const found = checkDesignAccessibility({
      menus: EMPTY_MENUS,
      pages: read.value,
      headerFooter: { header: { blocks: [] }, footer: { blocks: [] } },
    });
    const codes = found.map((f) => f.code);
    expect(codes).toContain("link_text_vague");
    expect(codes).toContain("image_description_unhelpful");
    expect(codes).toContain("video_no_transcript");
  });
});
