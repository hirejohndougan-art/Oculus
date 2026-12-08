// Which answers the web server may keep a copy of (S-186a, D-254).
import { describe, expect, it } from "vitest";
import { mkdirSync, mkdtempSync, readdirSync, readFileSync, rmSync, symlinkSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { assetVersion, cardCopiesDir, clearCardCopies, staticMarkOf } from "./static-cache.js";

const CSS = Buffer.from("body{color:red}");
const V = assetVersion(CSS);
const ok = (url: string, extra: Partial<Parameters<typeof staticMarkOf>[0]> = {}) =>
  staticMarkOf({ method: "GET", url, status: 200, headers: {}, body: CSS, ...extra });

describe("staticMarkOf", () => {
  it("is 16 hex digits of the content's SHA-256", () => {
    expect(V).toMatch(/^[0-9a-f]{16}$/);
    expect(assetVersion("body{color:red}")).toBe(V);
  });

  it("marks a versioned address only at its content's own version", () => {
    expect(ok(`/site.css?v=${V}`)).toBe("versioned");
    expect(ok(`/site/zoom.js?v=${V}`)).toBe("versioned");
    expect(ok(`/site/search.js?v=${V}`)).toBe("versioned");
    expect(ok("/site.css")).toBeUndefined();
    expect(ok("/site.css?v=0000000000000000")).toBeUndefined();
    expect(ok(`/site.css?v=${V}&x=1`)).toBeUndefined();
    expect(ok(`/site.css?v=${V.toUpperCase()}`)).toBeUndefined();
    expect(ok(`/other.css?v=${V}`)).toBeUndefined();
  });

  it("marks fixed files asked for without a query", () => {
    for (const path of [
      "/site/fonts/Inter-Regular.woff2",
      "/site/artifact-icons/photograph.svg",
      "/favicon.ico",
      "/oculus-icon.svg",
      "/apple-touch-icon.png",
    ]) {
      expect(ok(path)).toBe("fixed");
      expect(ok(`${path}?a=1`)).toBeUndefined();
    }
    for (const path of [
      "/site/fonts/../x.woff2",
      "/site/fonts/a/b.woff2",
      "/site/logo",
      "/site/media/1",
      "/site/images/a/b",
      "/items/1",
      "/",
      "/site/fonts/.x.woff2",
    ]) {
      expect(ok(path)).toBeUndefined();
    }
  });

  it("never marks anything but a GET's 200 without a cookie and with a body", () => {
    expect(ok("/favicon.ico", { method: "HEAD" })).toBeUndefined();
    expect(ok("/favicon.ico", { method: "POST" })).toBeUndefined();
    expect(ok("/favicon.ico", { status: 304 })).toBeUndefined();
    expect(ok("/favicon.ico", { status: 403 })).toBeUndefined();
    expect(ok("/favicon.ico", { headers: { "Set-Cookie": "a=b" } })).toBeUndefined();
    expect(ok("/favicon.ico", { body: Buffer.alloc(0) })).toBeUndefined();
  });
});

describe("public cards' copies (S-258)", () => {
  const R = "11111111-1111-4111-8111-111111111111";
  const F = "22222222-2222-4222-8222-222222222222";
  const JPEG = new Uint8Array([0xff, 0xd8, 0xff]);
  const marked = { "x-oculus-card-copy": "1" };
  const card = (url: string, headers: Record<string, string> = marked, body = JPEG) =>
    staticMarkOf({ method: "GET", url, status: 200, headers, body });

  it("marks only a card the route offered, at a card's address", () => {
    expect(card(`/site/images/${R}/${F}?size=card`)).toBe("card");
    expect(card(`/site/images/${R}/${F}?size=card`, {})).toBeUndefined();
    expect(card(`/site/images/${R}/${F}?size=card`, { "x-oculus-card-copy": "0" })).toBeUndefined();
    expect(card(`/site/images/${R}/${F}`)).toBeUndefined();
    expect(card(`/site/images/${R}/${F}?size=card&x=1`)).toBeUndefined();
    expect(card(`/site/images/${R}/../${F}?size=card`)).toBeUndefined();
    expect(card(`/records/${R}?size=card`)).toBeUndefined();
    expect(
      card(`/site/images/${R}/${F}?size=card`, { ...marked, "set-cookie": "a=b" }),
    ).toBeUndefined();
    expect(
      staticMarkOf({
        method: "HEAD",
        url: `/site/images/${R}/${F}?size=card`,
        status: 200,
        headers: marked,
        body: JPEG,
      }),
    ).toBeUndefined();
    expect(
      card(`/site/images/${R}/${F}?size=card`, marked, new Uint8Array(4 * 1024 * 1024 + 1)),
    ).toBeUndefined();
  });

  it("copies cards only where Oculus reaches the web folder, unless turned off", () => {
    const web = mkdtempSync(join(tmpdir(), "oculus-s258-"));
    try {
      expect(cardCopiesDir({ OCULUS_WEB_DIR: web })).toBe(web);
      expect(cardCopiesDir({})).toBeUndefined();
      expect(cardCopiesDir({ OCULUS_WEB_DIR: "relative/web" })).toBeUndefined();
      expect(cardCopiesDir({ OCULUS_WEB_DIR: join(web, "missing") })).toBeUndefined();
      expect(cardCopiesDir({ OCULUS_WEB_DIR: web, OCULUS_CARD_COPIES: "off" })).toBeUndefined();
      expect(cardCopiesDir({ OCULUS_WEB_DIR: web, OCULUS_STATIC_CACHE: "off" })).toBeUndefined();
    } finally {
      rmSync(web, { recursive: true, force: true });
    }
  });

  it("takes every site's cards away, a new generation first, never through a link", () => {
    const web = mkdtempSync(join(tmpdir(), "oculus-s258-"));
    try {
      expect(clearCardCopies(web)).toBe(0);
      const root = join(web, "oculus-cache");
      for (const site of ["archives", "library"]) {
        mkdirSync(join(root, site, "card", R), { recursive: true });
      }
      mkdirSync(join(root, "archives", "site", "fonts"), { recursive: true });
      const elsewhere = join(web, "elsewhere");
      mkdirSync(join(elsewhere, "card"), { recursive: true });
      symlinkSync(elsewhere, join(root, "linked"));
      expect(clearCardCopies(web)).toBe(2);
      const gen = readFileSync(join(root, ".cards-gen"), "utf8");
      expect(gen).toMatch(/^[0-9a-f]{16}$/);
      const names = readdirSync(root).sort();
      expect(names.filter((n) => n.startsWith(".old-"))).toHaveLength(2);
      expect(readdirSync(join(root, "archives"))).toEqual(["site"]);
      expect(readdirSync(join(elsewhere))).toEqual(["card"]);
      clearCardCopies(web);
      expect(readFileSync(join(root, ".cards-gen"), "utf8")).not.toBe(gen);
    } finally {
      rmSync(web, { recursive: true, force: true });
    }
  });
});
