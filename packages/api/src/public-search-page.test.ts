// The search page's pure parts (S-203, D-268): reading an address, writing
// one back, chips and Undo, the CSV's cells, the spelling suggestion and the
// small cache. Every value is invented.
import { describe, expect, it } from "vitest";
import type { SortableField } from "@oculus/db";
import { html } from "./pages.js";
import {
  SearchCache,
  chipsOf,
  csvCell,
  helpNote,
  parseSearchState,
  plainWords,
  resultHref,
  resultsCsv,
  searchResultsPage,
  searchWordsOf,
  spellingSuggestion,
  stateBefore,
  stateHref,
  switchHref,
  tidyLimits,
  type SearchDrawing,
  type SearchResults,
} from "./public-search-page.js";

const parse = (query: Record<string, unknown>) => {
  const q = typeof query.q === "string" ? query.q : "";
  const state = parseSearchState(query, q, 51);
  if (state === "bad") throw new Error("bad");
  return state;
};

describe("a search address (S-203)", () => {
  it("reads back to the same address, in a fixed order", () => {
    const href =
      "/search?q=depot&view=research&in=title&exact=1&o1=or&c1=station&type=Image&decade=1910&place=Dickinson&collection=Rail&image=1&from=1900&to=1950&sort=date&page=2&did=cond";
    const state = parse(Object.fromEntries(new URL(href, "http://x").searchParams));
    expect(stateHref(state)).toBe(href);
  });

  it("turns conditions into plain words joined in order, and an exact phrase into one", () => {
    const state = parse({ q: 'train "depot"', exact: "1", o1: "not", c1: '-"ledger" or' });
    expect(searchWordsOf(state)).toEqual({
      words: "train  depot",
      exact: true,
      conditions: [{ op: "not", words: "ledger" }],
    });
    expect(plainWords('a "b" -c OR d')).toBe("a b c d");
  });

  it("refuses what no page of ours makes", () => {
    for (const bad of [
      { view: "grid" },
      { in: "staff" },
      { exact: "true" },
      { sort: "id" },
      { o1: "xor", c1: "a" },
      { c5: "a" },
      { c10: "a" },
      { from: "-1" },
      { from: "01" },
      { from: "1950", to: "1900" },
      { decade: "1955" },
      { image: "yes" },
      { page: "0" },
      { page: "52" },
      { did: "sort" },
      { type: ["a", "b"] },
      { place: "a\u0001" },
      { place: "x".repeat(201) },
    ]) {
      expect(parseSearchState(bad, "a", 51), JSON.stringify(bad)).toBe("bad");
    }
  });

  it("names every limit as a chip, each removing only itself", () => {
    const state = parse({
      q: "depot",
      type: "Image",
      from: "1900",
      in: "title",
      o1: "or",
      c1: "x",
    });
    const chips = chipsOf(state);
    expect(chips.map((c) => c.label)).toEqual([
      "Type: Image",
      "Dates: from 1900",
      "Look in: Title",
      "OR x",
    ]);
    expect(stateHref(chips[0]?.without ?? state)).toBe(
      "/search?q=depot&in=title&o1=or&c1=x&from=1900",
    );
    expect(stateHref(chips[3]?.without ?? state)).toBe(
      "/search?q=depot&in=title&type=Image&from=1900",
    );
  });

  it("undoes the last change only", () => {
    const before = stateBefore(parse({ q: "a b", in: "title", did: "in" }));
    expect(before === undefined ? undefined : stateHref(before)).toBe("/search?q=a%20b");
    expect(stateBefore(parse({ q: "a b", in: "title" }))).toBeUndefined();
  });

  it("switches views through the address that keeps the choice, back to this search", () => {
    expect(switchHref(parse({ q: "a&b" }), "research")).toBe(
      `/site/search-view?view=research&return=${encodeURIComponent("/search?q=a%26b")}`,
    );
  });
});

describe("the CSV and the help notes (S-203)", () => {
  it("quotes every cell and makes a formula text", () => {
    expect(csvCell('say "hi"')).toBe('"say ""hi"""');
    for (const start of ["=", "+", "-", "@", "\t"]) {
      expect(csvCell(`${start}1+1`)).toBe(`"'${start}1+1"`);
    }
    expect(csvCell("a\nb")).toBe('"a b"');
    const csv = resultsCsv("https://x.example", [
      { id: "0b0e0c4a-1111-4222-8333-444455556666", title: "=cmd", date: "1912" },
    ]);
    // The mark first, so Excel reads its letters as they are (S-1582).
    expect(csv).toBe(
      '\uFEFF"Title","Type","Date","Place","Identifier","Collection","Address"\r\n"\'=cmd","","1912","","","","https://x.example/records/0b0e0c4a-1111-4222-8333-444455556666"\r\n',
    );
  });

  it("are disclosures named for screen readers, escaped", () => {
    const note = helpNote("x", "Look <in>", "Plain words.").toString();
    expect(note).toContain('<details class="help" id="help-x">');
    expect(note).toContain('aria-label="Help: Look &lt;in&gt;"');
    expect(note).toContain('role="note"');
  });
});

describe("the spelling suggestion (S-203)", () => {
  const words = [
    { value: "depot", count: 9 },
    { value: "station", count: 4 },
    { value: "dickinson", count: 3 },
  ];
  it("replaces a word the site doesn't hold with its closest public word", () => {
    expect(spellingSuggestion("depto statoin", words)).toBe("depot station");
    expect(spellingSuggestion("Dikinson", words)).toBe("dickinson");
    expect(spellingSuggestion("depot", words)).toBeUndefined();
    expect(spellingSuggestion("zebra", words)).toBeUndefined();
    expect(spellingSuggestion("ab", words)).toBeUndefined();
    // An accent isn't a mistake: the search doesn't mind it (S-1433).
    expect(spellingSuggestion("dépôt", words)).toBeUndefined();
  });
});

describe("what the full review found (S-1581, S-1582)", () => {
  const drawing: SearchDrawing = {
    layout: (page) => html`<!doctype html>${page.main}`,
    cards: () => html``,
    pageNumbers: () => html``,
    scriptSrc: "/site/search.js",
  };
  const page = (
    query: Record<string, string>,
    results: Partial<SearchResults> = {},
    view: "browse" | "research" = "research",
  ) => {
    const { query: tidy, leftOut } = tidyLimits(query);
    const state = parse(tidy as Record<string, string>);
    return String(
      searchResultsPage({ ...drawing, leftOut }, state, view, {
        state,
        view,
        entries: [],
        more: false,
        total: 0,
        ...results,
      }).body,
    );
  };

  it("turns round a From after its To", () => {
    const state = parse(
      tidyLimits({
        q: "x",
        from: "1950",
        to: "1940",
        "num.copies.min": "9",
        "num.copies.max": "2.5",
      }).query as Record<string, string>,
    );
    expect([state.filters.from, state.filters.to]).toEqual([1940, 1950]);
    expect(state.filters.ranges).toEqual({ copies: { unit: "number", min: 2500, max: 9000 } });
  });

  it("leaves out a date that isn't a year, says so, and escapes it", () => {
    const { query, leftOut } = tidyLimits({
      q: "x",
      from: "1950s",
      to: " 1960 ",
      "yr.made.min": "<b>",
    });
    expect(leftOut).toEqual(["1950s", "<b>"]);
    const state = parse(query as Record<string, string>);
    expect(state.filters).toEqual({ to: 1960 });
    const out = page({ q: "x", from: "1950s", "yr.made.min": "<b>" });
    expect(out).toContain("Left out: “1950s”, “&lt;b&gt;”.");
    expect(page({ q: "x", from: "1950" })).not.toContain("Left out");
  });

  it("still refuses what no box sends", () => {
    for (const bad of [{ from: ["1", "2"] }, { from: "1950\n" }, { "num.a.min": ["1"] }]) {
      expect(parseSearchState(tidyLimits(bad).query, "x", 51)).toBe("bad");
    }
  });

  it("offers no fourth limit of a kind that takes three", () => {
    const sortFields = ["a", "b", "c", "d"].map((key) => ({ key, label: key, kind: "number" }));
    const fields = sortFields as unknown as readonly SortableField[];
    expect(page({ q: "x", "num.a.min": "1" }, { sortFields: fields })).toContain('id="range-d"');
    const full = page(
      { q: "x", "num.a.min": "1", "num.b.min": "1", "num.c.min": "1" },
      { sortFields: fields },
    );
    expect(full).toContain('id="range-c"');
    expect(full).not.toContain('id="range-d"');
  });

  it("opens the citations from a result's Cite", () => {
    const id = "6a2f4c1e-3b5d-4e7f-8a9b-0c1d2e3f4a5b";
    const out = page({ q: "x" }, { entries: [{ id, title: "A depot" }], total: 1 });
    expect(out).toContain(`href="/records/${id}?tab=citations#item-panel-citations"`);
  });

  it("offers the words alone only when there are words", () => {
    expect(page({ q: "x", type: "Image" })).toContain("Search the words alone");
    expect(page({ type: "Image" })).not.toContain("Search the words alone");
  });

  it("keeps every word of a long search when it suggests a spelling", () => {
    const rest = Array.from({ length: 13 }, (_, i) => `w${String(i)}`).join(" ");
    expect(spellingSuggestion(`depto ${rest}`, [{ value: "depot", count: 9 }])).toBe(
      `depot ${rest}`,
    );
  });
});

describe("the search cache (S-203)", () => {
  it("keeps a read for its time, drops a failed one, and holds at most its size", async () => {
    let now = 0;
    const cache = new SearchCache(() => now, 1000, 2);
    let reads = 0;
    const load = () => Promise.resolve(++reads);
    expect(await cache.get("a", load)).toBe(1);
    expect(await cache.get("a", load)).toBe(1);
    now = 1000;
    expect(await cache.get("a", load)).toBe(2);
    await expect(cache.get("b", () => Promise.reject(new Error("x")))).rejects.toThrow("x");
    expect(await cache.get("b", load)).toBe(3);
    await cache.get("c", load);
    await cache.get("d", load);
    expect(await cache.get("a", load)).toBe(6);
  });
});

describe("range filters on sortable fields (T-192c)", () => {
  it("reads numbers to a thousandth, seconds and years into sort-key units and writes them back", () => {
    const href =
      "/search?q=x&num.copies.min=1.5&num.copies.max=20&yr.made.min=1900&yr.made.max=1950&dur.runtime.max=3600";
    const state = parse(Object.fromEntries(new URL(href, "http://x").searchParams));
    expect(state.filters.ranges).toEqual({
      copies: { unit: "number", min: 1500, max: 20000 },
      made: { unit: "date", min: 19000000, max: 19509999 },
      runtime: { unit: "duration", max: 3600 },
    });
    expect(stateHref(state)).toBe(
      "/search?q=x&num.copies.min=1.5&num.copies.max=20&yr.made.min=1900&yr.made.max=1950&dur.runtime.max=3600",
    );
  });

  it("makes one chip a field that drops only that field", () => {
    const state = parse({ q: "x", "num.copies.min": "2", "dur.runtime.max": "60" });
    const chips = chipsOf(state, { copies: "Copies" });
    expect(chips.map((c) => c.label)).toEqual(["Copies: 2 or more", "runtime: 60 or less"]);
    expect(stateHref(chips[0]?.without ?? state)).toBe("/search?q=x&dur.runtime.max=60");
  });

  it("counts as a limit when nothing else is typed", () => {
    const state = parse({ "num.copies.min": "2" });
    expect(Object.keys(state.filters)).toEqual(["ranges"]);
  });

  it("refuses what no page of ours makes", () => {
    for (const bad of [
      { "num.copies.min": "abc" },
      { "num.copies.min": "1.2345" },
      { "num.copies.min": "1e5" },
      { "num.copies.min": "1234567890123" },
      { "num.copies.min": "5", "num.copies.max": "4" },
      { "num.copies.min": "5", "dur.copies.max": "9" },
      { "yr.made.min": "10000" },
      { "dur.runtime.min": "1.5" },
      { "num.a.min": "1", "num.b.min": "1", "num.c.min": "1", "num.d.min": "1" },
      { "num.copies.min": ["1", "2"] },
      { "num.copies.min": "1\n" },
    ]) {
      expect(parseSearchState({ q: "x", ...bad }, "x", 51), JSON.stringify(bad)).toBe("bad");
    }
  });

  it("ignores an empty box and a name that is not a range", () => {
    const state = parse({ q: "x", "num.copies.min": "", "num.Copies.min": undefined });
    expect(state.filters.ranges).toBeUndefined();
  });
});

describe("a result found by its pages' text (S-454)", () => {
  const id = "6a2f4c1e-3b5d-4e7f-8a9b-0c1d2e3f4a5b";
  it("links to its item page with the words, opening the book at the first place found", () => {
    expect(resultHref({ id })).toBe(`/records/${id}`);
    expect(resultHref({ id, findWords: "ferry ledger & co" })).toBe(
      `/records/${id}?q=ferry%20ledger%20%26%20co&book=found`,
    );
  });
});
