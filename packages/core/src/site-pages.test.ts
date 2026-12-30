// A site's own pages as data (T-084d1, D-161): what core accepts and what
// it refuses, every value plain text. Every name here is invented.
import { describe, expect, it } from "vitest";
import { newRecordId } from "./record-id.js";
import {
  EMPTY_PAGES,
  LEGAL_PAGES,
  RESERVED_PAGE_SEGMENTS,
  behindOculusPages,
  isPageAddress,
  isSitePageAddress,
  legalPageAt,
  legalPagesAmong,
  pageAt,
  pageMediaIds,
  pageRecordIds,
  validateExhibitWords,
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

  it("names a page put where Oculus always draws one of its own (S-1928)", () => {
    const at = (address: string, id = newRecordId()) => page({ id, address });
    const read = (...list: unknown[]) => {
      const result = validateSitePages({ pages: list });
      if (!result.ok) throw new Error(JSON.stringify(result.issues));
      return result.value;
    };
    const said = (pages: SitePages, ...before: SitePages[]) =>
      behindOculusPages(pages, before).map((i) => [i.path.join("."), i.code]);
    for (const address of ["/books", "/dictionary"])
      expect([address, said(read(at("/about"), at(address)))]).toEqual([
        address,
        [["pages.1.address", "reserved_address"]],
      ]);
    // Oculus draws these only while the site has no page of its own there.
    for (const address of ["/exhibits", "/lessons", "/newspapers", "/books/new", "/our-books"])
      expect([address, said(read(at(address)))]).toEqual([address, []]);
    // One from before this rule can still be changed, and moved.
    const old = newRecordId();
    expect(said(read(at("/books", old)), read(at("/books", old)))).toEqual([]);
    expect(said(read(at("/dictionary", old)), read(at("/books", old)))).toHaveLength(1);
  });

  it("keeps addresses off the public site's own paths, and unique", () => {
    for (const bad of ["/records/x", "/search", "/site", "/api/x", "/deed-of-gift", "/oai"]) {
      expect(isPageAddress(bad)).toBe(false);
      expect(codes({ pages: [page({ address: bad })] })).toEqual(["reserved_address"]);
    }
    for (const bad of ["about", "/a//b", "/a/b/c/d/e", "/café", "/a--b", "/a_b", "/-a", "/a/"]) {
      expect(isPageAddress(bad)).toBe(false);
      expect(codes({ pages: [page({ address: bad })] })).toEqual(["invalid_address"]);
    }
    // `/` alone is the home page (D-222): a page may have it, once, but it
    // is not a page address for exhibits, legal pages or the sitemap.
    expect(isPageAddress("/")).toBe(false);
    expect(isSitePageAddress("/")).toBe(true);
    expect(isSitePageAddress("/about")).toBe(true);
    expect(isSitePageAddress("//")).toBe(false);
    expect(codes({ pages: [page({ address: "/" })] })).toEqual([]);
    expect(codes({ pages: [page({ address: " / " })] })).toEqual([]);
    expect(codes({ pages: [page({ address: "/" }), page({ address: "/" })] })).toEqual([
      "duplicate_address",
    ]);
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

  it("holds as many pages, global blocks and exhibits as wanted, each held to its own size (T-208d)", () => {
    const id = (kind: string, n: number) =>
      `${String(n).padStart(8, "0")}-${kind}-4e7f-8a9b-0c1d2e3f4a5b`;
    const words = "Invented words. ".repeat(300).trim();
    // More text than one page may hold, together: 600 pages of about 4,800 characters.
    const pages = Array.from({ length: 600 }, (_, i) => ({
      ...page({ address: `/p${String(i)}`, blocks: [{ type: "text", paragraphs: [words] }] }),
      id: id("aaaa", i),
    }));
    const globals = Array.from({ length: 120 }, (_, i) => ({
      id: id("bbbb", i),
      name: `Block ${String(i)}`,
      blocks: [{ type: "text", paragraphs: ["Closed on holidays."] }],
    }));
    // One of 400 pages, and forty of three.
    const exhibits = [
      {
        id: id("cccc", 0),
        title: "The long one",
        coverPageId: id("aaaa", 0),
        pageIds: pages.slice(1, 401).map((p) => p.id),
      },
      ...Array.from({ length: 40 }, (_, i) => ({
        id: id("cccc", i + 1),
        title: `Exhibit ${String(i + 1)}`,
        coverPageId: id("aaaa", 401 + i * 3),
        pageIds: [id("aaaa", 402 + i * 3), id("aaaa", 403 + i * 3)],
      })),
    ];
    // The step it is being made in (S-2950) is 1 to 5.
    const [large, ...small] = exhibits;
    const step = (setup: unknown) =>
      validateSitePages({ pages, globals, exhibits: [{ ...large, setup }, ...small] });
    const made = step(3);
    expect(made.ok && made.value.exhibits?.[0]?.setup).toBe(3);
    for (const wrong of [0, 6, "3", null]) {
      const refused = step(wrong);
      expect(refused.ok ? [] : refused.issues.map((i) => i.code)).toEqual(["invalid_step"]);
    }
    const read = validateSitePages({ pages, globals, exhibits });
    expect(read).toMatchObject({ ok: true });
    if (!read.ok) return;
    expect(read.value.pages).toHaveLength(600);
    expect(read.value.globals).toHaveLength(120);
    expect(read.value.exhibits?.map((e) => e.pageIds.length)).toEqual([
      400,
      ...Array.from({ length: 40 }, () => 2),
    ]);
    // One page is not: more text, or more values, than a page may hold, wherever it is.
    for (const heavy of [
      Array.from({ length: 450 }, () => "x".repeat(4900)),
      Array.from({ length: 200_001 }, () => 1),
    ]) {
      const one = { ...page({ address: "/heavy" }), id: id("aaaa", 9999), more: heavy };
      const refused = validateSitePages({ pages: [...pages.slice(0, 5), one] });
      expect(refused.ok).toBe(false);
      if (!refused.ok) expect(refused.issues[0]?.code).toMatch(/^too_/);
    }
  });

  it("stops saying what is wrong after a few hundred problems", () => {
    const read = validateSitePages({ pages: Array.from({ length: 5000 }, () => ({ id: "x" })) });
    expect(read.ok).toBe(false);
    if (!read.ok) expect(read.issues.length).toBeLessThan(300);
  });

  it("never throws", () => {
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

describe("the collection blocks (T-085a)", () => {
  const one = (block: Record<string, unknown>) => ({ pages: [page({ blocks: [block] })] });
  const blockOf = (block: Record<string, unknown>) => {
    const result = validateSitePages(one(block));
    return result.ok ? result.value.pages[0]?.blocks[0] : undefined;
  };

  it("accepts each kind, with its optional parts left out or given", () => {
    const record = newRecordId();
    expect(blockOf({ type: "search" })).toEqual({ type: "search" });
    expect(blockOf({ type: "search", label: " Search the letters " })).toEqual({
      type: "search",
      label: "Search the letters",
    });
    expect(blockOf({ type: "facets" })).toEqual({ type: "facets" });
    expect(blockOf({ type: "facets", heading: "Browse by decade" })).toEqual({
      type: "facets",
      heading: "Browse by decade",
    });
    expect(blockOf({ type: "items", recordId: record, count: 12 })).toEqual({
      type: "items",
      recordId: record,
      count: 12,
    });
    expect(blockOf({ type: "tree", recordId: record })).toEqual({ type: "tree", recordId: record });
    expect(
      blockOf({ type: "featured", recordId: record, description: "A brass lantern", caption: "c" }),
    ).toEqual({ type: "featured", recordId: record, description: "A brass lantern", caption: "c" });
    expect(blockOf({ type: "recent", count: 6 })).toEqual({ type: "recent", count: 6 });
    expect(blockOf({ type: "recent", heading: "New this month", count: 1 })).toEqual({
      type: "recent",
      heading: "New this month",
      count: 1,
    });
  });

  it("refuses bad counts, records, descriptions, labels and extra keys", () => {
    const record = newRecordId();
    expect(codes(one({ type: "items", recordId: record, count: 0 }))).toEqual(["invalid_count"]);
    expect(codes(one({ type: "items", recordId: record, count: 49 }))).toEqual(["invalid_count"]);
    expect(codes(one({ type: "items", recordId: record, count: 2.5 }))).toEqual(["invalid_count"]);
    expect(codes(one({ type: "items", recordId: record }))).toEqual(["invalid_count"]);
    expect(codes(one({ type: "recent", count: 13 }))).toEqual(["invalid_count"]);
    expect(codes(one({ type: "recent", count: "6" }))).toEqual(["invalid_count"]);
    expect(codes(one({ type: "tree", recordId: "not-an-id" }))).toEqual(["invalid_record"]);
    expect(codes(one({ type: "featured", recordId: record }))).not.toEqual([]);
    expect(codes(one({ type: "featured", recordId: record, description: "" }))).not.toEqual([]);
    expect(codes(one({ type: "search", label: "x".repeat(61) }))).not.toEqual([]);
    expect(codes(one({ type: "search", label: "<b>bold</b>\u0007" }))).not.toEqual([]);
    expect(codes(one({ type: "facets", count: 3 }))).toContain("unknown_key");
    expect(codes(one({ type: "search", recordId: record }))).toContain("unknown_key");
    expect(codes(one({ type: "chart" }))).toEqual(["unknown_block"]);
  });

  it("names its records among the pages' records", () => {
    const [a, b, c] = [newRecordId(), newRecordId(), newRecordId()];
    const result = validateSitePages({
      pages: [
        page({
          blocks: [
            { type: "items", recordId: a, count: 3 },
            { type: "tree", recordId: b },
            { type: "featured", recordId: c, description: "A kettle" },
            { type: "recent", count: 3 },
          ],
        }),
      ],
    });
    expect(result.ok).toBe(true);
    if (!result.ok) return;
    expect([...pageRecordIds(result.value)].sort()).toEqual([a, b, c].sort());
  });
});

describe("the theme blocks (T-086a)", () => {
  const one = (block: Record<string, unknown>) => ({ pages: [page({ blocks: [block] })] });
  const blockOf = (block: Record<string, unknown>) => {
    const result = validateSitePages(one(block));
    return result.ok ? result.value.pages[0]?.blocks[0] : undefined;
  };

  it("accepts each kind, with its optional parts left out or given", () => {
    const record = newRecordId();
    expect(blockOf({ type: "decades" })).toEqual({ type: "decades" });
    // S-370: the site's collections as cards.
    expect(blockOf({ type: "collections" })).toEqual({ type: "collections" });
    expect(blockOf({ type: "collections", heading: "Our collections" })).toEqual({
      type: "collections",
      heading: "Our collections",
    });
    expect(blockOf({ type: "decades", heading: "By decade" })).toEqual({
      type: "decades",
      heading: "By decade",
    });
    const other = newRecordId();
    expect(blockOf({ type: "filmstrip", frames: [{ recordId: record }] })).toEqual({
      type: "filmstrip",
      frames: [{ recordId: record }],
    });
    expect(
      blockOf({
        type: "filmstrip",
        heading: "Proofs",
        frames: [{ recordId: record }, { recordId: other }],
      }),
    ).toEqual({
      type: "filmstrip",
      heading: "Proofs",
      frames: [{ recordId: record }, { recordId: other }],
    });
    expect(blockOf({ type: "departures", count: 8 })).toEqual({ type: "departures", count: 8 });
    expect(
      blockOf({
        type: "postcard",
        recordId: record,
        description: "A depot",
        message: " Wish you were here ",
      }),
    ).toEqual({
      type: "postcard",
      recordId: record,
      description: "A depot",
      message: "Wish you were here",
    });
  });

  it("refuses bad counts, records, descriptions, messages and extra keys", () => {
    const record = newRecordId();
    const many = Array.from({ length: 13 }, () => ({ recordId: newRecordId() }));
    expect(codes(one({ type: "filmstrip", frames: many }))).toEqual(["invalid_frames"]);
    expect(codes(one({ type: "filmstrip", frames: [] }))).toEqual(["invalid_frames"]);
    expect(codes(one({ type: "filmstrip", frames: [{ recordId: "x" }] }))).toEqual([
      "invalid_record",
    ]);
    expect(
      codes(one({ type: "filmstrip", frames: [{ recordId: record }, { recordId: record }] })),
    ).toEqual(["duplicate_record"]);
    expect(codes(one({ type: "filmstrip", frames: [{ recordId: record, title: "x" }] }))).toEqual([
      "unknown_key",
    ]);
    expect(codes(one({ type: "departures", count: 0 }))).toEqual(["invalid_count"]);
    expect(codes(one({ type: "decades", count: 3 }))).toContain("unknown_key");
    expect(codes(one({ type: "collections", count: 3 }))).toContain("unknown_key");
    expect(codes(one({ type: "postcard", recordId: record }))).not.toEqual([]);
    expect(
      codes(
        one({ type: "postcard", recordId: record, description: "x", message: "m".repeat(501) }),
      ),
    ).not.toEqual([]);
    expect(
      codes(one({ type: "postcard", recordId: record, description: "x", message: "<p>\u0000" })),
    ).not.toEqual([]);
  });

  it("names its records among the pages' records", () => {
    const [a, b] = [newRecordId(), newRecordId()];
    const result = validateSitePages({
      pages: [
        page({
          blocks: [
            { type: "filmstrip", frames: [{ recordId: a }] },
            { type: "postcard", recordId: b, description: "A depot" },
            { type: "decades" },
            { type: "departures", count: 4 },
          ],
        }),
      ],
    });
    expect(result.ok).toBe(true);
    if (!result.ok) return;
    expect([...pageRecordIds(result.value)].sort()).toEqual([a, b].sort());
  });
});

describe("exhibits (T-088i1)", () => {
  const [cover, one, two, other] = [newRecordId(), newRecordId(), newRecordId(), newRecordId()];
  const pages = [
    page({ id: cover, address: "/depot" }),
    page({ id: one, address: "/depot/arrival" }),
    page({ id: two, address: "/depot/moving-day" }),
    page({ id: other, address: "/visit" }),
  ];
  const exhibit = (extra: Record<string, unknown> = {}) => ({
    id: newRecordId(),
    title: "Saving the invented depot",
    coverPageId: cover,
    pageIds: [one, two],
    ...extra,
  });

  it("accepts an exhibit of the site's pages, with its optional parts, and leaves out none", () => {
    const keys = (input: unknown) => {
      const result = validateSitePages(input);
      return result.ok ? Object.keys(result.value) : [];
    };
    expect(keys({ pages })).toEqual(["pages"]);
    const e = exhibit({
      summary: " A depot saved. ",
      opensOn: "2026-01-01",
      closesOn: "2026-12-31",
    });
    const result = validateSitePages({ pages, exhibits: [e] });
    expect(result.ok).toBe(true);
    if (!result.ok) return;
    expect(result.value.exhibits).toEqual([{ ...e, summary: "A depot saved." }]);
    expect(keys({ pages, exhibits: [] })).toEqual(["pages"]);
  });

  it("refuses pages it doesn't have, a page in two exhibits, bad days and extra keys", () => {
    const stranger = newRecordId();
    expect(codes({ pages, exhibits: [exhibit({ pageIds: [stranger] })] })).toEqual([
      "unknown_page",
    ]);
    expect(codes({ pages, exhibits: [exhibit({ coverPageId: stranger })] })).toEqual([
      "unknown_page",
    ]);
    expect(
      codes({ pages, exhibits: [exhibit(), exhibit({ coverPageId: other, pageIds: [two] })] }),
    ).toEqual(["page_in_two_exhibits"]);
    expect(codes({ pages, exhibits: [exhibit({ pageIds: [one, one] })] })).toEqual([
      "duplicate_page",
    ]);
    expect(codes({ pages, exhibits: [exhibit({ pageIds: [cover] })] })).toEqual(["duplicate_page"]);
    expect(codes({ pages, exhibits: [exhibit({ pageIds: [] })] })).toEqual(["invalid_pages"]);
    expect(codes({ pages, exhibits: [exhibit({ opensOn: "2026-02-30" })] })).toEqual([
      "invalid_day",
    ]);
    expect(
      codes({ pages, exhibits: [exhibit({ opensOn: "2026-05-01", closesOn: "2026-04-30" })] }),
    ).toEqual(["closes_before_opening"]);
    expect(codes({ pages, exhibits: [exhibit({ summary: "<b>\u0000" })] })).not.toEqual([]);
    expect(codes({ pages, exhibits: [exhibit({ style: "x" })] })).toContain("unknown_key");
    const same = exhibit();
    expect(
      codes({ pages, exhibits: [same, { ...same, coverPageId: other, pageIds: [] }] }),
    ).toContain("invalid_pages");
    expect(codes({ pages, exhibits: "x" })).toEqual(["not_a_list"]);
  });

  it("checks one stored exhibit's own words, its pages apart (T-208b)", () => {
    const { coverPageId, pageIds, ...words } = exhibit();
    expect(validateExhibitWords(words)).toEqual({ ok: true, value: words });
    expect(validateExhibitWords({ ...words, id: "x" }).ok).toBe(false);
    expect(validateExhibitWords({ ...words, summary: 7 }).ok).toBe(false);
    expect(validateExhibitWords({ ...words, coverPageId }).ok).toBe(false);
    expect(validateExhibitWords({ ...words, pageIds }).ok).toBe(false);
    expect(validateExhibitWords(null).ok).toBe(false);
  });
});

describe('a "Random items" block (S-189b)', () => {
  const one = (block: unknown) =>
    validateSitePages({
      pages: [{ id: newRecordId(), title: "At random", address: "/random", blocks: [block] }],
    });
  it("takes a count, a heading and a kind of record from a closed list", () => {
    for (const block of [
      { type: "random", count: 4 },
      { type: "random", heading: "From the collection", count: 12, kind: "object" },
      { type: "random", count: 1, kind: "place" },
    ]) {
      const r = one(block);
      expect(r.ok ? r.value.pages[0]?.blocks[0] : r.issues).toEqual(block);
    }
  });
  it("refuses a count out of range, an unknown kind, a record ID and an empty heading", () => {
    for (const block of [
      { type: "random", count: 0 },
      { type: "random", count: 13 },
      { type: "random", count: 4, kind: "digital_asset" },
      { type: "random", count: 4, recordId: "3f1c2b8e-8a4d-4c1e-9b2a-1d2e3f4a5b6c" },
      { type: "random", count: 4, heading: "" },
    ]) {
      expect([block, one(block).ok]).toEqual([block, false]);
    }
  });
});

describe("a record's recordings or files on a page (T-200d3)", () => {
  const one = (block: object) =>
    validateSitePages({
      pages: [{ id: newRecordId(), title: "Hear", address: "/hear", blocks: [block] }],
    });
  const problems = (block: object) => {
    const checked = one(block);
    return checked.ok ? [] : checked.issues.map((i) => i.code);
  };
  const recordId = newRecordId();

  it("takes a record and what to show of it, and nothing else", () => {
    for (const show of ["play", "download"]) {
      expect(problems({ type: "recordfiles", recordId, show })).toEqual([]);
      expect(problems({ type: "recordfiles", recordId, show, heading: "Hear her" })).toEqual([]);
    }
    expect(problems({ type: "recordfiles", recordId })).toEqual(["invalid_choice"]);
    expect(problems({ type: "recordfiles", recordId, show: "stream" })).toEqual(["invalid_choice"]);
    expect(problems({ type: "recordfiles", recordId: "x", show: "play" })).toEqual([
      "invalid_record",
    ]);
    expect(
      problems({ type: "recordfiles", recordId, show: "play", url: "https://example.org" }),
    ).toHaveLength(1);
  });
});

describe("the holding institution block (S-492)", () => {
  const one = (block: Record<string, unknown>) => ({ pages: [page({ blocks: [block] })] });
  const blockOf = (block: Record<string, unknown>) => {
    const result = validateSitePages(one(block));
    return result.ok ? result.value.pages[0]?.blocks[0] : undefined;
  };

  it("takes a record and an optional heading", () => {
    const record = newRecordId();
    expect(blockOf({ type: "institution", recordId: record })).toEqual({
      type: "institution",
      recordId: record,
    });
    expect(blockOf({ type: "institution", recordId: record, heading: "Visit us" })).toEqual({
      type: "institution",
      recordId: record,
      heading: "Visit us",
    });
  });

  it("refuses a missing record and an extra key", () => {
    expect(codes(one({ type: "institution", recordId: "nope" }))).toEqual(["invalid_record"]);
    expect(codes(one({ type: "institution", recordId: newRecordId(), count: 3 }))).toEqual([
      "unknown_key",
    ]);
  });
});

describe("records map blocks (S-494)", () => {
  const one = (block: Record<string, unknown>) => ({ pages: [page({ blocks: [block] })] });
  it("keep a heading and 'Use linked places', and name no records", () => {
    const result = validateSitePages(
      one({ type: "recordmap", heading: "All of it", linkedPlaces: true }),
    );
    expect(result.ok && result.value.pages[0]?.blocks).toEqual([
      { type: "recordmap", heading: "All of it", linkedPlaces: true },
    ]);
    expect(result.ok && pageRecordIds(result.value)).toEqual([]);
    const plain = validateSitePages(one({ type: "recordmap" }));
    expect(plain.ok && plain.value.pages[0]?.blocks).toEqual([{ type: "recordmap" }]);
  });

  it("refuse anything else in 'Use linked places', another key, and a heading not text", () => {
    expect(codes(one({ type: "recordmap", linkedPlaces: false }))).toEqual([
      "invalid_linked_places",
    ]);
    expect(codes(one({ type: "recordmap", places: [] }))).toEqual(["unknown_key"]);
    expect(codes(one({ type: "recordmap", heading: 3 }))).toEqual(["not_text"]);
  });
});
