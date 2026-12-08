// Look-ups in outside authority files (T-138f1, D-299): the addresses asked
// and how their answers are read, as untrusted data.
import { describe, expect, it } from "vitest";
import {
  LOOKUP_HOSTS,
  MAX_LOOKUP_RESULTS,
  MAX_LOOKUP_WORDS,
  isLookupSource,
  lookupResults,
  lookupUrl,
  lookupWords,
  validateControlledTerm,
} from "./index.js";

describe("lookupUrl and lookupWords", () => {
  it("asks one fixed HTTPS address per source, with the words in one parameter", () => {
    const lc = lookupUrl("lcnaf", "Smith, John");
    expect(lc.href).toBe("https://id.loc.gov/authorities/names/suggest2?q=Smith%2C+John&count=20");
    expect(lookupUrl("lcsh", "Railroads").pathname).toBe("/authorities/subjects/suggest2");
    expect(lookupUrl("lcgft", "Diaries").pathname).toBe("/authorities/genreForms/suggest2");
    const wd = lookupUrl("wikidata", "Dickinson & Co");
    expect(wd.host).toBe("www.wikidata.org");
    expect(wd.searchParams.get("search")).toBe("Dickinson & Co");
    expect(wd.searchParams.get("action")).toBe("wbsearchentities");
    for (const u of [lc, wd]) {
      expect(u.protocol).toBe("https:");
      expect(LOOKUP_HOSTS).toContain(u.hostname);
    }
  });

  it("VIAF and GNIS: one fixed HTTPS address each, the words in one parameter (S-250)", () => {
    const v = lookupUrl("viaf", "Twain, Mark");
    expect(v.href).toBe("https://viaf.org/viaf/AutoSuggest?query=Twain%2C+Mark");
    const g = lookupUrl("gnis", "Dickinson Bayou&layers=0#x");
    expect(g.host).toBe("carto.nationalmap.gov");
    expect(g.pathname).toBe("/arcgis/rest/services/geonames/MapServer/find");
    expect(g.searchParams.get("searchText")).toBe("Dickinson Bayou&layers=0#x");
    expect(g.searchParams.get("layers")).toBe("1,2,3,5,6,7,10,12,13,14");
    expect(g.searchParams.get("contains")).toBe("false");
    expect(g.hash).toBe("");
    expect(LOOKUP_HOSTS).toEqual(expect.arrayContaining(["viaf.org", "carto.nationalmap.gov"]));
  });

  it("words can't change the address", () => {
    const u = lookupUrl("lcnaf", "x&count=999#frag/../../evil?a=b");
    expect(u.host).toBe("id.loc.gov");
    expect(u.pathname).toBe("/authorities/names/suggest2");
    expect(u.searchParams.get("count")).toBe("20");
    expect(u.searchParams.get("q")).toBe("x&count=999#frag/../../evil?a=b");
    expect(u.hash).toBe("");
  });

  it("only known sources and plain words of a sensible length", () => {
    expect(isLookupSource("lcnaf")).toBe(true);
    expect(isLookupSource("viaf")).toBe(true);
    expect(isLookupSource("gnis")).toBe(true);
    for (const bad of ["viafx", "LCNAF", "__proto__", "", 1, null])
      expect(isLookupSource(bad)).toBe(false);
    expect(lookupWords("  Smith,   John \n")).toBe("Smith, John");
    for (const bad of ["", "   ", "x".repeat(MAX_LOOKUP_WORDS + 1), "a\u0000b", "a‮b", 5, null]) {
      expect(lookupWords(bad)).toBeUndefined();
    }
  });
});

describe("lookupResults", () => {
  it("reads id.loc.gov's suggest2 hits: the authorized form and the URI", () => {
    const answer = {
      q: "smith",
      hits: [
        {
          suggestLabel: "Smith, John, 1580-1631",
          aLabel: "Smith, John, 1580-1631",
          uri: "http://id.loc.gov/authorities/names/n78086005",
          token: "n78086005",
        },
        { suggestLabel: "Smith only", uri: "https://id.loc.gov/authorities/names/no2001012345" },
      ],
    };
    expect(lookupResults("lcnaf", answer)).toEqual([
      { label: "Smith, John, 1580-1631", uri: "http://id.loc.gov/authorities/names/n78086005" },
      { label: "Smith only", uri: "http://id.loc.gov/authorities/names/no2001012345" },
    ]);
  });

  it("reads Wikidata's search: label, description and the entity URI", () => {
    const answer = {
      search: [
        {
          id: "Q1",
          label: "Dickinson",
          description: "city in Texas",
          concepturi: "http://www.wikidata.org/entity/Q1180290",
        },
      ],
    };
    expect(lookupResults("wikidata", answer)).toEqual([
      {
        label: "Dickinson",
        uri: "http://www.wikidata.org/entity/Q1180290",
        description: "city in Texas",
      },
    ]);
  });

  it("reads VIAF's AutoSuggest: heading, name type and the cluster URI", () => {
    const answer = {
      query: "twain",
      result: [
        { term: "Twain, Mark, 1835-1910", nametype: "personal", viafid: "50566653", score: "9" },
        { term: "dup", viafid: "50566653" },
        { term: "no id", nametype: "personal" },
        { term: "bad id", viafid: "../evil" },
        { term: "num", viafid: 12345 },
      ],
    };
    expect(lookupResults("viaf", answer)).toEqual([
      {
        label: "Twain, Mark, 1835-1910",
        uri: "http://viaf.org/viaf/50566653",
        description: "personal",
      },
      { label: "num", uri: "http://viaf.org/viaf/12345" },
    ]);
  });

  it("reads GNIS's find answer: name, feature id as USGS's summary page, class and place", () => {
    const answer = {
      results: [
        {
          layerId: 6,
          attributes: {
            gaz_id: 1331468,
            gaz_name: "Dickinson Bayou",
            gaz_featureclass: "Stream",
            county_name: "Galveston",
            state_alpha: "TX",
          },
        },
        { attributes: { GAZ_ID: "2", GAZ_NAME: "Dickinson" } },
        { attributes: { gaz_id: "x1", gaz_name: "bad id" } },
        { attributes: { gaz_id: 123456789, gaz_name: "too long id" } },
        { attributes: { gaz_id: 5, gaz_name: "bad‮label" } },
        { attributes: { gaz_id: 1331468, gaz_name: "dup" } },
      ],
    };
    const out = lookupResults("gnis", answer);
    expect(out).toEqual([
      {
        label: "Dickinson Bayou",
        uri: "https://edits.nationalmap.gov/apps/gaz-domestic/public/summary/1331468",
        description: "Stream, Galveston County, TX",
      },
      {
        label: "Dickinson",
        uri: "https://edits.nationalmap.gov/apps/gaz-domestic/public/summary/2",
      },
    ]);
    const [first] = out;
    const checked = validateControlledTerm({
      label: first?.label,
      uri: first?.uri,
      vocabulary: "gnis",
    });
    expect(checked.ok ? [] : checked.issues).toEqual([]);
  });

  it("VIAF and GNIS answers of the wrong shape give nothing", () => {
    for (const bad of [
      null,
      "x",
      1,
      [],
      {},
      { result: "x" },
      { results: {} },
      { result: [null, 1] },
      { results: [{ attributes: null }] },
    ]) {
      expect(lookupResults("viaf", bad)).toEqual([]);
      expect(lookupResults("gnis", bad)).toEqual([]);
    }
  });

  it("drops results whose URI isn't in the source's own namespace", () => {
    const lc = {
      hits: [
        { aLabel: "a", uri: "javascript:alert(1)" },
        { aLabel: "b", uri: "http://evil.example/authorities/names/n1" },
        { aLabel: "c", uri: "http://id.loc.gov/authorities/subjects/sh1" },
        { aLabel: "d", uri: "http://id.loc.gov.evil.example/authorities/names/n1" },
        { aLabel: "e", uri: "http://id.loc.gov/authorities/names/n1?x=<script>" },
        { aLabel: "f", uri: "http://id.loc.gov/authorities/names/../../x" },
        { aLabel: "g", uri: "http://id.loc.gov/authorities/names/sh85000001" },
      ],
    };
    expect(lookupResults("lcnaf", lc)).toEqual([]);
    const wd = {
      search: [
        { label: "x", concepturi: "https://www.wikidata.org/wiki/Q1" },
        { label: "y", concepturi: "http://www.wikidata.org/entity/P31" },
      ],
    };
    expect(lookupResults("wikidata", wd)).toEqual([]);
  });

  it("drops labels with control or direction-changing characters, or too long; dedupes; caps", () => {
    const hits = [
      { aLabel: "bad‮one", uri: "http://id.loc.gov/authorities/names/n1" },
      { aLabel: "x".repeat(600), uri: "http://id.loc.gov/authorities/names/n2" },
      { aLabel: "ok", uri: "http://id.loc.gov/authorities/names/n3" },
      { aLabel: "again", uri: "https://id.loc.gov/authorities/names/n3" },
      ...Array.from({ length: 40 }, (_, i) => ({
        aLabel: `n${String(i)}`,
        uri: `http://id.loc.gov/authorities/names/n${String(100 + i)}`,
      })),
    ];
    const out = lookupResults("lcnaf", { hits });
    expect(out[0]).toEqual({ label: "ok", uri: "http://id.loc.gov/authorities/names/n3" });
    expect(out).toHaveLength(MAX_LOOKUP_RESULTS);
  });

  it("gives nothing for answers of the wrong shape, and runs no getters", () => {
    for (const bad of [
      null,
      "x",
      1,
      [],
      {},
      { hits: "x" },
      { hits: [null, 1, "x"] },
      { search: {} },
    ]) {
      expect(lookupResults("lcnaf", bad)).toEqual([]);
      expect(lookupResults("wikidata", bad)).toEqual([]);
    }
    let ran = false;
    const hit = { aLabel: "x" } as Record<string, unknown>;
    Object.defineProperty(hit, "uri", {
      enumerable: true,
      get() {
        ran = true;
        return "http://id.loc.gov/authorities/names/n1";
      },
    });
    expect(lookupResults("lcnaf", { hits: [hit] })).toEqual([]);
    expect(ran).toBe(false);
  });
});

describe("results fit the record's term check", () => {
  it.each([
    ["lcnaf", "http://id.loc.gov/authorities/names/n78086005"],
    ["lcsh", "https://id.loc.gov/authorities/subjects/sh85111262"],
    ["lcgft", "http://id.loc.gov/authorities/genreForms/gf2014026639"],
  ] as const)("a %s result is a valid %s term", (source, uri) => {
    const [result] = lookupResults(source, { hits: [{ aLabel: "A term", uri }] });
    expect(result).toBeDefined();
    const checked = validateControlledTerm({
      label: result?.label,
      uri: result?.uri,
      vocabulary: source,
    });
    expect(checked.ok ? [] : checked.issues).toEqual([]);
  });
});
