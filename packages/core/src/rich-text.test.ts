// Formatted text without HTML (T-131o, D-247): paragraphs and lists of
// runs, bold, italic and the menus' links, stored as data; markup is only
// ever text. Every name here is invented.
import { describe, expect, it } from "vitest";
import type { Issue } from "./issues.js";
import { newRecordId } from "./record-id.js";
import { MAX_RUN_TEXT, checkRichText, richTextLinks, richTextPlain } from "./rich-text.js";
import { pageLinkIds, pageRecordIds, validateSitePages } from "./site-pages.js";

const check = (value: unknown) => {
  const issues: Issue[] = [];
  const content = checkRichText(value, [], issues);
  return { content, codes: issues.map((i) => i.code) };
};

const record = newRecordId();
const sample = [
  {
    type: "paragraph",
    runs: [
      { text: "Open " },
      { text: "Tuesday", bold: true },
      { text: " to " },
      { text: "Saturday", italic: true, bold: true },
      { text: ". " },
      { text: "<script>alert(1)</script>" },
    ],
  },
  {
    type: "list",
    ordered: true,
    items: [
      [{ text: "See the kettle", link: { type: "record", recordId: record } }],
      [{ text: "Search ", link: { type: "search", query: "kettles" } }, { text: "for more" }],
    ],
  },
];

describe("formatted text", () => {
  it("keeps paragraphs, lists, bold, italic and links as data, markup as text", () => {
    const { content, codes } = check(sample);
    expect(codes).toEqual([]);
    expect(Object.isFrozen(content)).toBe(true);
    expect(richTextPlain(content ?? [])).toBe(
      "Open Tuesday to Saturday. <script>alert(1)</script>\nSee the kettle\nSearch for more",
    );
    expect(richTextLinks(content ?? []).map((l) => l.text)).toEqual(["See the kettle", "Search "]);
  });

  it("refuses unknown keys and types, empty or invisible text, bad flags and links", () => {
    for (const [value, code] of [
      [[], "invalid_content"],
      [[{ type: "heading", runs: [{ text: "x" }] }], "unknown_type"],
      [[{ type: "paragraph", runs: [{ text: "x", style: "color:red" }] }], "unknown_key"],
      [[{ type: "paragraph", runs: [{ text: "" }] }], "empty"],
      [[{ type: "paragraph", runs: [{ text: "   " }] }], "empty"],
      [[{ type: "paragraph", runs: [{ text: "a‮b" }] }], "invalid_text"],
      [[{ type: "paragraph", runs: [{ text: "x", bold: "yes" }] }], "invalid_value"],
      [[{ type: "paragraph", runs: [{ text: "x".repeat(MAX_RUN_TEXT + 1) }] }], "too_long"],
      [
        [
          {
            type: "paragraph",
            runs: [{ text: "x", link: { type: "url", url: "javascript:alert(1)" } }],
          },
        ],
        "invalid_url",
      ],
      [[{ type: "paragraph", runs: [{ text: "…", link: { type: "home" } }] }], "link_unnamed"],
      [[{ type: "list", ordered: "yes", items: [[{ text: "x" }]] }], "invalid_value"],
      [[{ type: "list", ordered: false, items: [] }], "invalid_items"],
    ] as const) {
      const got = check(value);
      expect(got.content).toBeUndefined();
      if (code === "invalid_url") expect(got.codes.length).toBeGreaterThan(0);
      else expect(got.codes).toContain(code);
    }
  });

  it("is a block of the site's pages, its links held to the pages' rules", () => {
    const pageId = newRecordId();
    const page = (content: unknown) => ({
      pages: [
        { id: pageId, title: "Hours", address: "/hours", blocks: [{ type: "richtext", content }] },
      ],
    });
    const ok = validateSitePages(page(sample));
    expect(ok.ok).toBe(true);
    if (ok.ok) expect(pageRecordIds(ok.value)).toEqual([record]);
    const self = validateSitePages(
      page([{ type: "paragraph", runs: [{ text: "Here", link: { type: "page", pageId } }] }]),
    );
    expect(self.ok && pageLinkIds(self.value)).toEqual([pageId]);
    const missing = validateSitePages(
      page([
        {
          type: "list",
          ordered: false,
          items: [[{ text: "Gone", link: { type: "page", pageId: newRecordId() } }]],
        },
      ]),
    );
    expect(missing.ok ? [] : missing.issues).toEqual([
      expect.objectContaining({
        code: "unknown_page",
        path: ["pages", 0, "blocks", 0, "content", 0, "items", 0, 0, "link", "pageId"],
      }),
    ]);
  });

  it("reads a link by all its words, whatever is bold in it (S-1896)", () => {
    const link = { type: "home" };
    const runs = [
      { text: "Opening", bold: true, link },
      { text: " ", link },
      { text: "hours", bold: true, link },
      { text: ".", link },
    ];
    const { content, codes } = check([{ type: "paragraph", runs }]);
    expect(codes).toEqual([]);
    expect(richTextLinks(content ?? []).map((l) => l.text)).toEqual(["Opening hours."]);
    const unread = check([{ type: "paragraph", runs: [{ text: "Go " }, { text: ". ", link }] }]);
    expect(unread.codes).toEqual(["link_unnamed"]);
    // Two paragraphs with the same link are two links.
    const twice = [runs, runs].map((own) => ({ type: "paragraph", runs: own }));
    expect(richTextLinks(check(twice).content ?? [])).toHaveLength(2);
  });

  it("keeps the joiners emoji and several scripts are written with (S-1896)", () => {
    const text = "Our \u{1F469}\u200D\u{1F3EB} teaches \u0645\u06CC\u200C\u062E";
    expect(check([{ type: "paragraph", runs: [{ text }] }]).codes).toEqual([]);
    expect(check([{ type: "paragraph", runs: [{ text: "a\u00ADb" }] }]).codes).toEqual([
      "invalid_text",
    ]);
  });
});
