// A site's search and sharing settings (T-088c1, D-169): both keys
// required, nothing else; the description one trimmed line of plain text
// within its limit. Every value is invented.
import { describe, expect, it } from "vitest";
import {
  DEFAULT_SITE_SEARCH,
  MAX_EMBED_ORIGINS,
  MAX_SITE_DESCRIPTION,
  embedOriginOf,
  faviconProblem,
  validateSiteSearchSettings,
} from "./site-search.js";

const codes = (input: unknown): string[] => {
  const r = validateSiteSearchSettings(input);
  return r.ok ? [] : r.issues.map((i) => i.code);
};

describe("validateSiteSearchSettings", () => {
  it("takes both settings, trims the description and freezes the copy", () => {
    const r = validateSiteSearchSettings({
      indexing: "ask_not",
      description: "  Photographs of an invented harbour town, 1890–1950.  ",
    });
    expect(r).toEqual({
      ok: true,
      value: {
        indexing: "ask_not",
        description: "Photographs of an invented harbour town, 1890–1950.",
      },
    });
    expect(r.ok && Object.isFrozen(r.value)).toBe(true);
    expect(validateSiteSearchSettings(DEFAULT_SITE_SEARCH)).toEqual({
      ok: true,
      value: { indexing: "allow", description: "" },
    });
  });

  it("keeps markup as text: the public host escapes it", () => {
    const r = validateSiteSearchSettings({ indexing: "allow", description: "<b>Bold</b> & co" });
    expect(r.ok && r.value.description).toBe("<b>Bold</b> & co");
  });

  it("refuses other shapes, values and keys", () => {
    expect(codes(null)).toEqual(["not_an_object"]);
    expect(codes([])).toEqual(["not_an_object"]);
    expect(codes({ description: "" })).toEqual(["invalid_indexing"]);
    expect(codes({ indexing: "never", description: "" })).toEqual(["invalid_indexing"]);
    expect(codes({ indexing: "allow" })).toEqual(["not_text"]);
    expect(codes({ indexing: "allow", description: 3 })).toEqual(["not_text"]);
    expect(codes({ indexing: "allow", description: "", image: "x" })).toEqual(["unknown_key"]);
    expect(codes({ indexing: "allow", description: "", __proto__: { a: 1 } })).toEqual([
      "not_an_object",
    ]);
  });

  it("refuses line breaks, control characters and broken text, but not long words in other scripts", () => {
    for (const bad of [
      "One\nTwo",
      "One\rTwo",
      "Tab\there",
      "Null\u0000",
      "Sep\u2028x",
      "Bom\ufeffx",
      "Half \ud800 pair",
    ]) {
      expect([bad, codes({ indexing: "allow", description: bad })]).toEqual([
        bad,
        ["not_one_line"],
      ]);
    }
    expect(codes({ indexing: "allow", description: "Fotografías del puerto 🚢 舊照片" })).toEqual(
      [],
    );
  });

  it("counts characters, not UTF-16 units, up to the limit", () => {
    const ok = "🚢".repeat(MAX_SITE_DESCRIPTION);
    expect(codes({ indexing: "allow", description: ok })).toEqual([]);
    expect(codes({ indexing: "allow", description: ok + "x" })).toEqual(["too_long"]);
  });
});

describe("categoryIcons (T-124i)", () => {
  const base = { indexing: "allow", description: "" };

  it("keeps a record type's chosen artifact icon, and leaves the key out when none", () => {
    const r = validateSiteSearchSettings({ ...base, categoryIcons: { image: "photograph" } });
    expect(r.ok && r.value.categoryIcons).toEqual({ image: "photograph" });
    const none = validateSiteSearchSettings({ ...base, categoryIcons: {} });
    expect(none.ok && "categoryIcons" in none.value).toBe(false);
    expect(validateSiteSearchSettings(base).ok).toBe(true);
  });

  it("refuses unknown icons, keys that aren't record type keys and too many", () => {
    expect(codes({ ...base, categoryIcons: { image: "no-such-icon" } })).toEqual(["unknown_icon"]);
    expect(codes({ ...base, categoryIcons: { "Not A Key": "photograph" } })).toEqual([
      "invalid_category",
    ]);
    expect(codes({ ...base, categoryIcons: "photograph" })).toEqual(["invalid_category_icons"]);
    const many = Object.fromEntries(
      Array.from({ length: 101 }, (_, i) => [`type${String(i)}`, "photograph"]),
    );
    expect(codes({ ...base, categoryIcons: many })).toEqual(["invalid_category_icons"]);
  });
});

describe("a site's own icon (S-161, D-499)", () => {
  const ID = "aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa";
  const base = { indexing: "allow", description: "" };

  it("is one image ID, kept in the settings, or none", () => {
    const r = validateSiteSearchSettings({ ...base, favicon: ID });
    expect(r.ok && r.value.favicon).toBe(ID);
    const none = validateSiteSearchSettings(base);
    expect(none.ok && none.value.favicon).toBeUndefined();
    for (const bad of ["logo.png", "", 5, null, ID.toUpperCase(), `${ID} `]) {
      const refused = validateSiteSearchSettings({ ...base, favicon: bad });
      expect([bad, refused.ok]).toEqual([bad, false]);
    }
  });

  it("fits only when square, 32 to 512 pixels on a side and at most 256 KB", () => {
    expect(faviconProblem({ width: 64, height: 64, size: 1000 })).toBeUndefined();
    expect(faviconProblem({ width: 32, height: 32, size: 262144 })).toBeUndefined();
    expect(faviconProblem({ width: 512, height: 512, size: 10 })).toBeUndefined();
    expect(faviconProblem({ width: 64, height: 32, size: 10 })).toMatch(/square.*64 by 32/);
    expect(faviconProblem({ width: 16, height: 16, size: 10 })).toMatch(/32 to 512/);
    expect(faviconProblem({ width: 1024, height: 1024, size: 10 })).toMatch(/32 to 512/);
    expect(faviconProblem({ width: 64, height: 64, size: 262145 })).toMatch(/256 KB/);
  });
});

describe("showing exhibition history (S-274)", () => {
  it("keeps true, leaves false out, and refuses anything else", () => {
    const base = { indexing: "allow", description: "" };
    const on = validateSiteSearchSettings({ ...base, exhibitionHistory: true });
    expect(on.ok ? on.value : on.issues).toEqual({ ...base, exhibitionHistory: true });
    const off = validateSiteSearchSettings({ ...base, exhibitionHistory: false });
    expect(off.ok ? off.value : off.issues).toEqual(base);
    expect(validateSiteSearchSettings({ ...base, exhibitionHistory: "yes" }).ok).toBe(false);
  });
});

describe("the websites that may embed the site (T-167, D-493)", () => {
  const base = { indexing: "allow", description: "" };

  it("reads an origin from a website's address, and nothing else", () => {
    expect(embedOriginOf("https://Example.org/")).toBe("https://example.org");
    expect(embedOriginOf("  https://www.example.org  ")).toBe("https://www.example.org");
    expect(embedOriginOf("https://example.org:8443")).toBe("https://example.org:8443");
    expect(embedOriginOf("https://example.org:443")).toBe("https://example.org");
    for (const bad of [
      "http://example.org",
      "https://example.org/page",
      "https://user@example.org",
      "https://localhost",
      "https://[::1]",
      "https://example.org:0",
      "https://example.org:70000",
      "https://-bad.example.org",
      "https://example.org?x=1",
      "javascript:alert(1)",
      "*",
      "https://*.example.org",
      "'self'",
      "https://example.org https://other.example",
      "",
      42,
    ]) {
      expect(embedOriginOf(bad), String(bad)).toBeUndefined();
    }
  });

  it("keeps each origin once, sorted, and leaves an empty list out", () => {
    const r = validateSiteSearchSettings({
      ...base,
      embedOrigins: ["https://b.example.org/", "https://a.example.org", "https://B.example.org"],
    });
    expect(r.ok ? r.value : r.issues).toEqual({
      ...base,
      embedOrigins: ["https://a.example.org", "https://b.example.org"],
    });
    expect(r.ok && Object.isFrozen(r.value.embedOrigins)).toBe(true);
    const none = validateSiteSearchSettings({ ...base, embedOrigins: [] });
    expect(none.ok ? none.value : none.issues).toEqual(base);
  });

  it("refuses a bad origin by its place, a list too long, or anything not a list", () => {
    expect(
      codes({ ...base, embedOrigins: ["https://ok.example.org", "http://no.example"] }),
    ).toEqual(["invalid_embed_origin"]);
    const bad = validateSiteSearchSettings({ ...base, embedOrigins: ["ftp://x"] });
    expect(bad.ok ? [] : bad.issues.map((i) => i.path)).toEqual([["embedOrigins", 0]]);
    const many = Array.from(
      { length: MAX_EMBED_ORIGINS + 1 },
      (_, i) => `https://s${String(i)}.example.org`,
    );
    expect(codes({ ...base, embedOrigins: many })).toEqual(["invalid_embed_origins"]);
    expect(codes({ ...base, embedOrigins: "https://example.org" })).toEqual([
      "invalid_embed_origins",
    ]);
  });
});
