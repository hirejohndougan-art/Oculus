// A site's own pages as data (T-084d1, D-161): what core accepts and what
// it refuses, every value plain text. Every name here is invented.
import { describe, expect, it } from "vitest";
import { newRecordId } from "./record-id.js";
import {
  EMPTY_PAGES,
  LEGAL_PAGES,
  MAX_PAGES,
  RESERVED_PAGE_SEGMENTS,
  isPageAddress,
  legalPageAt,
  legalPagesAmong,
  pageAt,
  pageMediaIds,
  pageRecordIds,
  validateSitePages,
  type SitePages,
} from "./site-pages.js";

const codes = (input: unknown) => {
  const result = validateSitePages(input);
  return result.ok ? [] : result.issues.map((i) => i.code);
};

const page = (extra: Record<string, unknown> = {}) => ({
  id: newRecordId(),
  title: "About the invented archive",
  address: "/about",
  blocks: [],
  ...extra,
});

describe("a site's pages", () => {
  it("accepts every kind of block, trimming and normalizing text", () => {
    const record = newRecordId();
    const input = {
      pages: [
        page({
          title: "  About us ",
          address: " /About/Our-History ",
          blocks: [
            { type: "heading", level: 2, text: "Our history" },
            { type: "text", paragraphs: ["Founded by invented people.", "Café open daily."] },
            { type: "image", recordId: record, description: "A brass lantern", caption: "c. 1900" },
            {
              type: "links",
              items: [
                { label: "Home", link: { type: "home" } },
                { label: "Visit", link: { type: "url", url: "https://example.org/" } },
              ],
            },
          ],
        }),
      ],
    };
    const result = validateSitePages(input);
    expect(result.ok).toBe(true);
    if (!result.ok) return;
    const [p] = result.value.pages;
    expect(p?.title).toBe("About us");
    expect(p?.address).toBe("/about/our-history");
    expect(p?.blocks[1]).toEqual({
      type: "text",
      paragraphs: ["Founded by invented people.", "Café open daily."],
    });
    expect(Object.isFrozen(p?.blocks)).toBe(true);
    expect(pageRecordIds(result.value)).toEqual([record]);
    expect(pageAt(result.value, "/About/Our-History/")?.title).toBe("About us");
    expect(pageAt(result.value, "/about")).toBeUndefined();
    expect(validateSitePages({})).toEqual({ ok: true, value: EMPTY_PAGES });
  });

  it("keeps addresses off the public site's own paths, and unique", () => {
    for (const bad of ["/records/x", "/search", "/site", "/api/x", "/deed-of-gift", "/oai"]) {
      expect(isPageAddress(bad)).toBe(false);
      expect(codes({ pages: [page({ address: bad })] })).toEqual(["reserved_address"]);
    }
    for (const bad of [
      "about",
      "/",
      "/a//b",
      "/a/b/c/d/e",
      "/café",
      "/a--b",
      "/a_b",
      "/-a",
      "/a/",
    ]) {
      expect(isPageAddress(bad)).toBe(false);
      expect(codes({ pages: [page({ address: bad })] })).toEqual(["invalid_address"]);
    }
    expect(isPageAddress("/visit/hours-and-directions")).toBe(true);
    expect(isPageAddress("/recordsroom")).toBe(true);
    expect(codes({ pages: [page(), page()] })).toEqual(["duplicate_address"]);
    const id = newRecordId();
    expect(codes({ pages: [page({ id }), page({ id, address: "/visit" })] })).toEqual([
      "duplicate_id",
    ]);
  });

  it("refuses markup's ways in: unknown keys and blocks, control characters, bad links", () => {
    expect(codes({ pages: [page({ blocks: [{ type: "html", html: "<script>" }] })] })).toEqual([
      "unknown_block",
    ]);
    expect(codes({ pages: [page({ style: "x" })] })).toEqual(["unknown_key"]);
    expect(
      codes({ pages: [page({ blocks: [{ type: "heading", level: 1, text: "Big" }] })] }),
    ).toEqual(["invalid_level"]);
    expect(
      codes({
        pages: [
          page({
            blocks: [
              {
                type: "links",
                items: [{ label: "x", link: { type: "url", url: "javascript:alert(1)" } }],
              },
            ],
          }),
        ],
      }),
    ).toEqual(["invalid_url"]);
    expect(
      codes({
        pages: [page({ blocks: [{ type: "image", recordId: newRecordId(), description: " " }] })],
      }),
    ).toEqual(["empty"]);
    expect(
      codes({ pages: [page({ blocks: [{ type: "image", recordId: "x", description: "A" }] })] }),
    ).toEqual(["invalid_record"]);
    expect(codes({ pages: [page({ title: "About‮us" })] })).toEqual(["bad_characters"]);
    expect(codes({ pages: [page({ id: "about" })] })).toEqual(["invalid_id"]);
    expect(codes({ pages: [page({ blocks: [{ type: "text", paragraphs: [] }] })] })).toEqual([
      "invalid_paragraphs",
    ]);
    expect(codes({ pages: "no" })).toEqual(["not_a_list"]);
    expect(codes("no")).toEqual(["not_an_object"]);
  });

  it("holds at most 50 pages, and never throws", () => {
    const many: SitePages["pages"] = Array.from({ length: MAX_PAGES + 1 }, (_, i) =>
      page({ address: `/p${String(i)}` }),
    );
    expect(codes({ pages: many })).toEqual(["too_many"]);
    const hostile = new Proxy(
      {},
      {
        get() {
          throw new Error("boom");
        },
        ownKeys() {
          throw new Error("boom");
        },
      },
    );
    expect(validateSitePages(hostile).ok).toBe(false);
  });
});

describe("links between pages (T-084d2)", () => {
  it("lists the pages a links block points at", async () => {
    const { pageLinkIds } = await import("./site-pages.js");
    const target = newRecordId();
    const result = validateSitePages({
      pages: [
        page({
          blocks: [
            { type: "links", items: [{ label: "Visit", link: { type: "page", pageId: target } }] },
          ],
        }),
      ],
    });
    expect(result.ok).toBe(false);
    expect(codes({ pages: [page({ blocks: [] })] })).toEqual([]);
    const both = validateSitePages({
      pages: [
        page({
          blocks: [
            { type: "links", items: [{ label: "Visit", link: { type: "page", pageId: target } }] },
          ],
        }),
        page({ id: target, address: "/visit" }),
      ],
    });
    expect(both.ok && pageLinkIds(both.value)).toEqual([target]);
    expect(
      codes({
        pages: [
          page({
            blocks: [
              { type: "links", items: [{ label: "x", link: { type: "page", pageId: target } }] },
            ],
          }),
        ],
      }),
    ).toEqual(["unknown_page"]);
  });
});

describe("one stored page on its own (T-084d3)", () => {
  it("is checked as in the whole set, its links to other pages left to the reader", async () => {
    const { validateSitePage } = await import("./site-pages.js");
    const target = newRecordId();
    const one = page({
      blocks: [
        { type: "links", items: [{ label: "Visit", link: { type: "page", pageId: target } }] },
      ],
    });
    expect(validateSitePage(one).ok).toBe(true);
    expect(validateSitePage({ ...one, address: "/records" }).ok).toBe(false);
    expect(validateSitePage({ ...one, blocks: [{ type: "html" }] }).ok).toBe(false);
    expect(validateSitePage("no").ok).toBe(false);
  });
});

describe("legal pages' fixed places (T-088d, D-170)", () => {
  it("are page addresses the public pages don't use, each its own", () => {
    expect(LEGAL_PAGES.map((l) => l.kind)).toEqual(["privacy", "terms", "accessibility"]);
    for (const legal of LEGAL_PAGES) {
      expect(isPageAddress(legal.address)).toBe(true);
      expect(RESERVED_PAGE_SEGMENTS.has(legal.address.slice(1))).toBe(false);
      expect(legalPageAt(legal.address)).toBe(legal);
    }
    expect(new Set(LEGAL_PAGES.map((l) => l.address)).size).toBe(3);
    expect(Object.isFrozen(LEGAL_PAGES)).toBe(true);
  });

  it("are found among a site's addresses, in their own order, others ignored", () => {
    expect(legalPagesAmong(["/about", "/accessibility", "/privacy", "/privacy"])).toEqual([
      LEGAL_PAGES[0],
      LEGAL_PAGES[2],
    ]);
    expect(legalPagesAmong([])).toEqual([]);
    // Only the exact stored address counts.
    expect(legalPagesAmong(["/Privacy", "/privacy/", "/terms", "/privacy-notice"])).toEqual([]);
    expect(legalPageAt("/about")).toBeUndefined();
  });

  it("are ordinary pages to the pages' check", () => {
    const pages = {
      pages: LEGAL_PAGES.map((l) => ({
        id: newRecordId(),
        title: l.label,
        address: l.address,
        blocks: [{ type: "text", paragraphs: ["Invented wording."] }],
      })),
    };
    expect(validateSitePages(pages).ok).toBe(true);
  });
});

describe("media blocks (T-088e2, D-171)", () => {
  it("show one of the site's images by ID, with a required description, and are listed", () => {
    const media = newRecordId();
    const result = validateSitePages({
      pages: [
        page({
          blocks: [
            { type: "media", mediaId: media, description: " A harbour banner ", caption: "1909" },
            { type: "media", mediaId: media, description: "Again" },
          ],
        }),
      ],
    });
    if (!result.ok) throw new Error(JSON.stringify(result.issues));
    expect(result.value.pages[0]?.blocks[0]).toEqual({
      type: "media",
      mediaId: media,
      description: "A harbour banner",
      caption: "1909",
    });
    expect(pageMediaIds(result.value)).toEqual([media]);
    expect(pageRecordIds(result.value)).toEqual([]);
  });

  it("refuse a missing or malformed ID, no description, and a record ID in its place", () => {
    const one = (block: Record<string, unknown>) => codes({ pages: [page({ blocks: [block] })] });
    expect(one({ type: "media", description: "x" })).toEqual(["invalid_media"]);
    expect(one({ type: "media", mediaId: "nope", description: "x" })).toEqual(["invalid_media"]);
    expect(one({ type: "media", mediaId: newRecordId() })).toEqual(["not_text"]);
    expect(one({ type: "media", recordId: newRecordId(), description: "x" })).toEqual([
      "unknown_key",
      "invalid_media",
    ]);
  });
});
