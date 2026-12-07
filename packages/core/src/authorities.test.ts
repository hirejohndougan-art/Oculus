// T-138a, D-293: the Authorities screen's name key, duplicate suggestions
// and identifier URIs.
import { describe, expect, it } from "vitest";
import {
  AUTHORITY_URI_HOSTS,
  authorityNameKey,
  foldName,
  isAuthorityAttention,
  isAuthorityKind,
  isAuthorityUri,
  likelyDuplicates,
} from "./authorities.js";

describe("authorityNameKey", () => {
  it("makes one key of a name in another order, case, accents and honorifics", () => {
    const key = authorityNameKey("Smith, John");
    expect(key).toBe("john smith");
    expect(authorityNameKey("Dr. John Smith")).toBe(key);
    expect(authorityNameKey("SMITH  JOHN")).toBe(key);
    expect(authorityNameKey("The Reverend John Smith")).toBe(key);
    expect(authorityNameKey("José Ramírez")).toBe(authorityNameKey("Ramirez, Jose"));
    // A composed and a decomposed accent are the same letter here.
    expect(authorityNameKey("José")).toBe(authorityNameKey("José"));
  });

  it("keeps dates and initials, which tell people of one name apart", () => {
    expect(authorityNameKey("Smith, John, 1850-1920")).not.toBe(
      authorityNameKey("Smith, John, 1901-1980"),
    );
    expect(authorityNameKey("Smith, J. A.")).not.toBe(authorityNameKey("Smith, J. B."));
  });

  it("is empty for a name of punctuation or honorifics alone", () => {
    expect(authorityNameKey("—, .")).toBe("");
    expect(authorityNameKey("Mr.")).toBe("");
  });
});

describe("likelyDuplicates", () => {
  it("marks every authority sharing a key with another of its kind", () => {
    const found = likelyDuplicates([
      { id: "a", kind: "agent", title: "Smith, John" },
      { id: "b", kind: "agent", title: "John Smith" },
      { id: "c", kind: "place", title: "John Smith" },
      { id: "d", kind: "agent", title: "Jane Smith" },
      { id: "e", kind: "agent", title: "..." },
      { id: "f", kind: "agent", title: "!!!" },
    ]);
    expect([...found].sort()).toEqual(["a", "b"]);
  });
});

describe("isAuthorityUri", () => {
  it("accepts the authority files' addresses, and hosts under them", () => {
    expect(isAuthorityUri("http://id.loc.gov/authorities/names/n79021164")).toBe(true);
    expect(isAuthorityUri("https://viaf.org/viaf/102333412")).toBe(true);
    expect(isAuthorityUri("https://www.wikidata.org/wiki/Q42")).toBe(true);
    expect(isAuthorityUri("HTTPS://ORCID.ORG/0000-0002-1825-0097")).toBe(true);
    expect(
      isAuthorityUri("https://edits.nationalmap.gov/apps/gaz-domestic/public/summary/1356071"),
    ).toBe(true);
  });

  it("refuses other pages and look-alike hosts", () => {
    expect(isAuthorityUri("https://example.org/john-smith")).toBe(false);
    expect(isAuthorityUri("https://id.loc.gov.example.org/x")).toBe(false);
    expect(isAuthorityUri("https://notviaf.org/viaf/1")).toBe(false);
    expect(isAuthorityUri("ftp://id.loc.gov/x")).toBe(false);
    expect(isAuthorityUri("id.loc.gov/x")).toBe(false);
    expect(isAuthorityUri(42)).toBe(false);
  });

  it("lists lower-case hosts only", () => {
    for (const h of AUTHORITY_URI_HOSTS) expect(h).toBe(h.toLowerCase());
  });
});

describe("the small checks", () => {
  it("names the kinds and filters", () => {
    expect(isAuthorityKind("agent")).toBe(true);
    expect(isAuthorityKind("object")).toBe(false);
    expect(isAuthorityAttention("unused")).toBe(true);
    expect(isAuthorityAttention("everything")).toBe(false);
    expect(foldName("  Ñandú — Río ")).toBe("nandu rio");
  });
});
