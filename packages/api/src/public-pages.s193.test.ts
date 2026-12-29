// S-193 (John, 2026-12-04): the browse page's page numbers and the advanced
// search's one search of the index.
import { describe, expect, it } from "vitest";
import { advancedQueryText, pageNumbers, parseBrowsePage } from "./public-pages.js";

describe("page numbers under Browse (S-193)", () => {
  it("show the first and last pages, two either side, and gaps", () => {
    const text = String(pageNumbers(6, 20));
    expect(text).toContain('href="/browse?page=5" rel="prev"');
    expect(text).toContain('href="/browse?page=7" rel="next"');
    expect(text).toContain('aria-current="page">6<');
    for (const n of [1, 4, 5, 7, 8, 20]) expect(text).toContain(`>${String(n)}</a>`);
    expect(text).not.toContain(">3</a>");
    expect(text).not.toContain(">9</a>");
    expect(text.match(/pn-gap/g)).toHaveLength(2);
    // The first page is plain /browse.
    expect(String(pageNumbers(2, 3))).toContain('href="/browse" rel="prev"');
    expect(String(pageNumbers(1, 1))).toBe("");
  });

  it("read a page number from the address strictly", () => {
    expect(parseBrowsePage(undefined)).toBe(1);
    expect(parseBrowsePage("12")).toBe(12);
    for (const bad of ["0", "01", "-1", "1.5", "x", "99999"])
      expect(parseBrowsePage(bad)).toBe("bad");
  });
});

describe("advanced search as one search (S-193)", () => {
  it("joins the parts in web search syntax", () => {
    expect(advancedQueryText({ all: "brass lantern" })).toBe("brass lantern");
    expect(advancedQueryText({ phrase: "gar rodeo" })).toBe('"gar rodeo"');
    expect(advancedQueryText({ any: "depot station" })).toBe("depot or station");
    expect(advancedQueryText({ none: "copy" })).toBe("-copy");
    expect(
      advancedQueryText({
        all: "railroad",
        phrase: "league city",
        any: "depot station",
        none: "map",
      }),
    ).toBe('railroad "league city" depot or station -map');
  });

  it("keeps one part from changing another's meaning", () => {
    expect(advancedQueryText({ all: 'a" -b or c' })).toBe("a b c");
    // Quotes go; "or" is a word of the phrase, which isn't found without it (S-1591).
    expect(advancedQueryText({ phrase: '"x" or "y"' })).toBe('"x or y"');
    expect(advancedQueryText({ phrase: "Now or Never" })).toBe('"Now or Never"');
    expect(advancedQueryText({ none: "-a" })).toBe("-a");
  });
});
