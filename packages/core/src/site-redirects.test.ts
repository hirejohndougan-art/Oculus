// A site's redirects from old links (T-088a, D-167): the old path as it is
// matched, the target kept to a path on the same site (never an open
// redirect), and the checks on a whole redirect.
import { describe, expect, it } from "vitest";
import {
  MAX_REDIRECT_PATH,
  redirectFromPath,
  redirectTarget,
  validateSiteRedirect,
} from "./site-redirects.js";

describe("the old path", () => {
  it("drops the query, fragment and trailing slash, decodes escapes and keeps case", () => {
    expect(redirectFromPath("/s/Archive/item/123")).toBe("/s/Archive/item/123");
    expect(redirectFromPath("/s/archive/item/123/?page=2#top")).toBe("/s/archive/item/123");
    expect(redirectFromPath("/items/show/12//")).toBe("/items/show/12");
    expect(redirectFromPath("/files/a%20b%C3%A9")).toBe("/files/a bé");
    expect(redirectFromPath("  /x  ")).toBe("/x");
    expect(redirectFromPath("/")).toBe("/");
  });

  it("costs no more for an address of slashes (S-1500)", () => {
    expect(redirectFromPath("/a///")).toBe("/a");
    expect(redirectFromPath("///")).toBe("/");
    const began = performance.now();
    expect(redirectFromPath(`${"/".repeat(100_000)}x`)).toBeUndefined();
    expect(performance.now() - began).toBeLessThan(1_000);
  });

  it("takes a whole old address as its path", () => {
    expect(redirectFromPath("https://old.example.org/s/archive/item/7?x=1")).toBe(
      "/s/archive/item/7",
    );
    expect(redirectFromPath("HTTP://old.example.org")).toBe("/");
  });

  it("refuses what isn't a path", () => {
    for (const bad of [
      "",
      "s/archive",
      "ftp://x/y",
      "/bad%zz",
      "/a%00b",
      "/a\\b",
      "/a%5Cb",
      "/a\nb",
      `/${"a".repeat(MAX_REDIRECT_PATH)}`,
    ]) {
      expect(redirectFromPath(bad), bad).toBeUndefined();
    }
  });
});

describe("the target", () => {
  it("keeps a path on the same site, with its query and fragment", () => {
    expect(redirectTarget("/items/123")).toBe("/items/123");
    expect(redirectTarget("/search?q=mill&page=2#results")).toBe("/search?q=mill&page=2#results");
    expect(redirectTarget(" /pages/about ")).toBe("/pages/about");
  });

  it("percent-escapes letters outside ASCII so the header is plain ASCII", () => {
    expect(redirectTarget("/pages/café")).toBe("/pages/caf%C3%A9");
    expect(redirectTarget("/p/\u{1F600}")).toBe("/p/%F0%9F%98%80");
  });

  it("never lets a browser leave the site", () => {
    for (const bad of [
      "//evil.example",
      "/\\evil.example",
      "/\\/evil.example",
      "https://evil.example/",
      "javascript:alert(1)",
      "evil.example",
      "/a b",
      "/a\tb",
      "/a\r\nSet-Cookie: x=1",
      "/a\\b",
      "",
      "/\ud800",
      `/${"a".repeat(MAX_REDIRECT_PATH)}`,
    ]) {
      expect(redirectTarget(bad), JSON.stringify(bad)).toBeUndefined();
    }
  });
});

describe("a whole redirect", () => {
  it("is checked and normalized", () => {
    const result = validateSiteRedirect({
      from: "https://old.example.org/s/archive/item/12/",
      to: "/items/abc",
    });
    expect(result).toEqual({ ok: true, value: { from: "/s/archive/item/12", to: "/items/abc" } });
  });

  it("names each problem", () => {
    const result = validateSiteRedirect({ from: "nope", to: "//evil.example", extra: 1 });
    expect(result.ok).toBe(false);
    if (result.ok) return;
    expect(result.issues.map((i) => [i.path.join("."), i.code])).toEqual([
      ["extra", "unknown_field"],
      ["from", "invalid_from"],
      ["to", "invalid_to"],
    ]);
    expect(result.issues[2]?.message).toContain("never to a whole web address");
  });

  it("refuses the home page, a loop and what isn't an object", () => {
    const home = validateSiteRedirect({ from: "/", to: "/x" });
    expect(home.ok ? "" : home.issues[0]?.message).toBe("The home page can't be redirected.");
    const loop = validateSiteRedirect({ from: "/a/b/", to: "/a/b?x=1" });
    expect(loop.ok ? "" : loop.issues[0]?.code).toBe("redirect_loop");
    expect(validateSiteRedirect("x").ok).toBe(false);
    expect(validateSiteRedirect({ from: 1, to: null }).ok).toBe(false);
  });
});
