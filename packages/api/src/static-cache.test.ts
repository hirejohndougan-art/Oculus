// Which answers the web server may keep a copy of (S-186a, D-254).
import { describe, expect, it } from "vitest";
import {
  existsSync,
  mkdirSync,
  mkdtempSync,
  readdirSync,
  readFileSync,
  rmSync,
  symlinkSync,
  utimesSync,
  writeFileSync,
} from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import {
  assetVersion,
  cardCopiesDir,
  clearCardCopies,
  removeOldCardCopies,
  staticMarkOf,
} from "./static-cache.js";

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

  it("marks the page builder's stylesheet only where its site may have copies (S-1290)", () => {
    const at = `/site/blueprint.css?v=${V}`;
    const headers = { "x-oculus-card-copy": "1" };
    expect(ok(at, { headers })).toBe("style");
    expect(ok(at)).toBeUndefined();
    expect(ok("/site/blueprint.css?v=0000000000000000", { headers })).toBeUndefined();
    expect(ok("/site/blueprint.css", { headers })).toBeUndefined();
    expect(ok(at, { headers: { ...headers, "set-cookie": "a=b" } })).toBeUndefined();
    for (const name of ["tags.js", "insights.js", "in-person.css"]) {
      expect(ok(`/site/${name}?v=${V}`)).toBe("versioned");
    }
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

  it("marks a site's own picture the route offered, only at a version (S-996)", () => {
    expect(card(`/site/media/${R}?v=3`)).toBe("media");
    expect(card(`/site/media/${R}?v=3`, {})).toBeUndefined();
    expect(card(`/site/media/${R}?v=3`, { ...marked, "set-cookie": "a=b" })).toBeUndefined();
    for (const url of [
      `/site/media/${R}`,
      `/site/media/${R}?v=0`,
      `/site/media/${R}?v=3&x=1`,
      `/site/media/${R}/x?v=3`,
      `/preview/x/site/media/${R}?v=3`,
      `/exhibits/open/touch/site/media/${R}?v=3`,
    ]) {
      expect(card(url), url).toBeUndefined();
    }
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
      // Renamed away in one step; deleted later (index.php, the cron run).
      expect(readdirSync(root).filter((n) => n.startsWith(".old-"))).toHaveLength(2);
      expect(readdirSync(join(root, "archives"))).toEqual(["site"]);
      expect(readdirSync(join(elsewhere))).toEqual(["card"]);
      clearCardCopies(web);
      expect(readFileSync(join(root, ".cards-gen"), "utf8")).not.toBe(gen);
    } finally {
      rmSync(web, { recursive: true, force: true });
    }
  });

  it("takes them away even when a new generation can't be written (S-1004's second check)", () => {
    const web = mkdtempSync(join(tmpdir(), "oculus-s1004-"));
    try {
      const root = join(web, "oculus-cache");
      mkdirSync(join(root, "archives", "card", R), { recursive: true });
      // A full disk's stand-in: nothing can be written over it.
      mkdirSync(join(root, ".cards-gen", "full"), { recursive: true });
      expect(clearCardCopies(web)).toBe(1);
      expect(existsSync(join(root, "archives", "card"))).toBe(false);
      expect(readdirSync(root).filter((n) => n.endsWith(".tmp"))).toEqual([]);
    } finally {
      rmSync(web, { recursive: true, force: true });
    }
  });

  it("deletes copies older than an hour in the cron run, and leftovers of a clear", () => {
    const web = mkdtempSync(join(tmpdir(), "oculus-s258-"));
    try {
      const root = join(web, "oculus-cache");
      const folder = join(root, "archives", "card", R);
      mkdirSync(folder, { recursive: true });
      const old = join(folder, `${F}.jpg`);
      const fresh = join(folder, "fresh.jpg");
      writeFileSync(old, "x");
      writeFileSync(fresh, "x");
      const hourAgo = (Date.now() - 2 * 60 * 60 * 1000) / 1000;
      utimesSync(old, hourAgo, hourAgo);
      mkdirSync(join(root, ".old-0123456789abcdef", R), { recursive: true });
      const outside = join(web, "outside.jpg");
      writeFileSync(outside, "x");
      utimesSync(outside, hourAgo, hourAgo);
      symlinkSync(outside, join(folder, "linked.jpg"));
      expect(removeOldCardCopies(web)).toBe(1);
      expect(existsSync(old)).toBe(false);
      expect(existsSync(fresh)).toBe(true);
      expect(existsSync(outside)).toBe(true);
      expect(existsSync(join(root, ".old-0123456789abcdef"))).toBe(false);
    } finally {
      rmSync(web, { recursive: true, force: true });
    }
  });
});

describe("a path site's sitemap kept with the cards (S-440b)", () => {
  const marked = { "x-oculus-card-copy": "1" };
  it("marks only the sitemap the route offered, at its own address", () => {
    expect(ok("/sitemap.txt", { headers: marked })).toBe("sitemap");
    expect(ok("/sitemap.txt")).toBeUndefined();
    expect(ok("/sitemap.txt?x=1", { headers: marked })).toBeUndefined();
    expect(ok("/robots.txt", { headers: marked })).toBeUndefined();
    expect(ok("/sitemap.txt", { headers: marked, status: 503 })).toBeUndefined();
    expect(ok("/sitemap.txt", { headers: { ...marked, "set-cookie": "a=b" } })).toBeUndefined();
  });

  it("marks the XML sitemap the same way (S-440d)", () => {
    expect(ok("/sitemap.xml", { headers: marked })).toBe("sitemap");
    expect(ok("/sitemap.xml")).toBeUndefined();
    expect(ok("/sitemap.xml?x=1", { headers: marked })).toBeUndefined();
    expect(ok("/sitemap.json", { headers: marked })).toBeUndefined();
  });

  it("marks a part of a big site's by its number only (S-440c)", () => {
    expect(ok("/sitemap.xml?part=2", { headers: marked })).toBe("sitemap");
    expect(ok("/sitemap.xml?part=2")).toBeUndefined();
    for (const url of [
      "/sitemap.xml?part=0",
      "/sitemap.xml?part=10000",
      "/sitemap.xml?part=2&x=1",
      "/sitemap.xml?part=../2",
      "/sitemap.txt?part=2",
    ]) {
      expect(ok(url, { headers: marked }), url).toBeUndefined();
    }
  });

  it("deletes a part's old copy in the cron run, and nothing else's (S-440c)", () => {
    const web = mkdtempSync(join(tmpdir(), "oculus-sitemap-part-"));
    try {
      const card = join(web, "oculus-cache", "archives", "card");
      mkdirSync(card, { recursive: true });
      const hourAgo = new Date(Date.now() - 2 * 60 * 60 * 1000);
      for (const name of ["sitemap-2.xml", "sitemap-13.xml", "sitemap-x.xml", "other.txt"]) {
        writeFileSync(join(card, name), "x");
        utimesSync(join(card, name), hourAgo, hourAgo);
      }
      expect(removeOldCardCopies(web)).toBe(2);
      expect(readdirSync(card).sort()).toEqual(["other.txt", "sitemap-x.xml"]);
    } finally {
      rmSync(web, { recursive: true, force: true });
    }
  });

  it("deletes an old XML sitemap in the cron run too (S-440d)", () => {
    const web = mkdtempSync(join(tmpdir(), "oculus-s440d-"));
    try {
      const card = join(web, "oculus-cache", "archives", "card");
      mkdirSync(card, { recursive: true });
      const sitemap = join(card, "sitemap.xml");
      writeFileSync(sitemap, "<urlset/>\n");
      expect(removeOldCardCopies(web)).toBe(0);
      const hourAgo = (Date.now() - 2 * 60 * 60 * 1000) / 1000;
      utimesSync(sitemap, hourAgo, hourAgo);
      expect(removeOldCardCopies(web)).toBe(1);
      expect(existsSync(sitemap)).toBe(false);
    } finally {
      rmSync(web, { recursive: true, force: true });
    }
  });

  it("is deleted with the old cards in the cron run, and taken away with every card", () => {
    const web = mkdtempSync(join(tmpdir(), "oculus-s440b-"));
    try {
      const card = join(web, "oculus-cache", "archives", "card");
      mkdirSync(card, { recursive: true });
      const sitemap = join(card, "sitemap.txt");
      writeFileSync(sitemap, "https://example.invalid/archives/\n");
      expect(removeOldCardCopies(web)).toBe(0);
      const hourAgo = (Date.now() - 2 * 60 * 60 * 1000) / 1000;
      utimesSync(sitemap, hourAgo, hourAgo);
      expect(removeOldCardCopies(web)).toBe(1);
      expect(existsSync(sitemap)).toBe(false);
      writeFileSync(sitemap, "x");
      expect(clearCardCopies(web)).toBe(1);
      expect(existsSync(sitemap)).toBe(false);
    } finally {
      rmSync(web, { recursive: true, force: true });
    }
  });
});
