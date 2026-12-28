// A site's search and sharing settings on its pages (T-088c2, D-169): the
// robots, description and Open Graph tags in every page's head, escaped;
// an item's own address and description; `robots.txt` for each setting;
// descriptions as one line within the limit. Every value is invented.
import { describe, expect, it } from "vitest";
import {
  DEFAULT_LOOK,
  MAX_SITEMAP_URLS,
  descriptionText,
  itemPage,
  notFoundPage,
  robotsTxt,
  sitemapIndexXml,
  sitemapParts,
  sitemapText,
  sitemapXml,
} from "./public-pages.js";
import { isFileReply, sitemapXmlReply } from "./file-replies.js";

const look = (search?: { indexing: "allow" | "ask_not"; description: string }) => ({
  ...DEFAULT_LOOK,
  siteName: "Invented <Harbour> & Society",
  logo: undefined,
  ...(search === undefined ? {} : { search }),
});

const head = (body: string): string => body.slice(body.indexOf("<head>"), body.indexOf("</head>"));

/** What a site that wants to be found still keeps robots out of (S-1427). */
const NOT_FOR_ROBOTS =
  "Disallow: /records/*?\nDisallow: /records/*/mods\nDisallow: /records/*/ead\nDisallow: /records/*/marc\nDisallow: /records/*/eac-cpf\nDisallow: /iiif/\nDisallow: /search?\nDisallow: /people?\nDisallow: /subjects?\nDisallow: /collections?\nDisallow: /site/messages/\nDisallow: /site/transcribe/\nDisallow: /site/account\n";

describe("the page head (T-088c2)", () => {
  it("names the site and page for sharing, and gives no description or noindex by default", () => {
    const h = head(notFoundPage(look()).body);
    expect(h).toContain(
      '<meta property="og:site_name" content="Invented &lt;Harbour&gt; &amp; Society" />',
    );
    expect(h).toContain('<meta property="og:title" content="Page not found" />');
    expect(h).toContain('<meta property="og:type" content="website" />');
    expect(h).not.toContain('name="robots"');
    expect(h).not.toContain('name="description"');
  });

  it("asks not to be indexed and gives the site's description, escaped", () => {
    const h = head(
      notFoundPage(look({ indexing: "ask_not", description: 'An "invented" <b>archive</b>' })).body,
    );
    expect(h).toContain('<meta name="robots" content="noindex" />');
    expect(h).toContain(
      '<meta name="description" content="An &quot;invented&quot; &lt;b&gt;archive&lt;/b&gt;" />',
    );
    expect(h).toContain(
      '<meta property="og:description" content="An &quot;invented&quot; &lt;b&gt;archive&lt;/b&gt;" />',
    );
    expect(h).not.toContain("<b>");
  });

  it("shares an item by its own address and description", () => {
    const id = "http://127.0.0.1/records/0b0e0c4a-1111-4222-8333-444455556666";
    const body = itemPage(look({ indexing: "allow", description: "The site's description." }), {
      id,
      recordId: "0b0e0c4a-1111-4222-8333-444455556666",
      dublinCore: { title: ["An invented lantern"], description: ["  ", "A tin\nlantern."] },
      files: [],
    }).body;
    const h = head(body);
    expect(h).toContain(`<link rel="canonical" href="${id}" />`);
    expect(h).toContain(`<meta property="og:url" content="${id}" />`);
    expect(h).toContain('<meta name="description" content="A tin lantern." />');
    expect(h).toContain('<meta property="og:title" content="An invented lantern" />');
    // Without a description of its own, the site's.
    const plain = itemPage(look({ indexing: "allow", description: "The site's description." }), {
      id,
      recordId: "0b0e0c4a-1111-4222-8333-444455556666",
      dublinCore: { title: ["An invented lantern"] },
      files: [],
    }).body;
    expect(head(plain)).toContain(
      '<meta name="description" content="The site&#39;s description." />',
    );
  });
});

describe("descriptionText", () => {
  it("makes one line within 300 characters, cut at a word", () => {
    expect(descriptionText("  One\n\ttwo  three ")).toBe("One two three");
    const long = "word ".repeat(100);
    const cut = descriptionText(long);
    expect(Array.from(cut).length).toBeLessThanOrEqual(300);
    expect(cut.endsWith("word…")).toBe(true);
    expect(Array.from(descriptionText("🚢".repeat(400))).length).toBe(300);
  });
});

describe("robots.txt (T-088c2)", () => {
  it("allows everything by default", () => {
    expect(robotsTxt({ indexing: "allow", description: "" })).toBe(
      `User-agent: *\nAllow: /\nDisallow: /browse?*&\n${NOT_FOR_ROBOTS}`,
    );
  });

  it("keeps robots out of Browse's mixes of filters, never Browse, one filter or a later page", () => {
    for (const indexing of ["allow", "ask_not"] as const) {
      const text = robotsTxt({ indexing, description: "" });
      const rules = [...text.matchAll(/^Disallow: (\S+)$/gm)].map(
        ([, rule = ""]) =>
          new RegExp(`^${rule.replace(/[.?+^$()|[\]{}]/g, "\\$&").replace(/\*/g, ".*")}`),
      );
      const kept = (url: string) => rules.some((rule) => rule.test(url));
      expect(kept("/browse?type=Image&subject=Trains")).toBe(true);
      expect(kept("/browse?decade=1950&page=3")).toBe(true);
      for (const url of [
        "/browse",
        "/browse?page=2",
        "/browse?type=Image",
        "/people",
        "/subjects",
      ]) {
        expect(kept(url)).toBe(false);
      }
    }
  });

  it("keeps robots from each record's other forms, forms and searches, never its page, pictures or files", () => {
    const text = robotsTxt({ indexing: "allow", description: "" });
    const rules = [...text.matchAll(/^Disallow: (\S+)$/gm)].map(
      ([, rule = ""]) =>
        new RegExp(`^${rule.replace(/[.?+^$()|[\]{}]/g, "\\$&").replace(/\*/g, ".*")}`),
    );
    const kept = (url: string) => rules.some((rule) => rule.test(url));
    for (const url of [
      "/records/a?tab=citations",
      "/records/a?format=json",
      "/records/a/mods",
      "/records/a/ead?version=ead3",
      "/iiif/a/manifest",
      "/search?subject=Trains",
      "/site/messages/a",
      "/site/transcribe/a?file=b&page=1",
      "/site/account/save/a",
    ]) {
      expect([url, kept(url)]).toEqual([url, true]);
    }
    for (const url of [
      "/",
      "/records/a",
      "/records/a/files/b",
      "/records/a/finding-aid.pdf",
      "/site/images/a/b?size=card",
      "/site.css?v=1",
      "/search",
      "/exhibits/one",
      "/sitemap.xml?part=2",
    ]) {
      expect([url, kept(url)]).toEqual([url, false]);
    }
  });

  it("asked not to index, leaves pages open to see their noindex and closes files and images", () => {
    const text = robotsTxt({ indexing: "ask_not", description: "" });
    expect(text).toContain("User-agent: *\n");
    expect(text).toContain("Disallow: /records/*/files/\n");
    expect(text).toContain("Disallow: /iiif/\n");
    expect(text).not.toMatch(/^Disallow: \/$/m);
  });
});

describe("a big site's sitemap in parts (S-440c)", () => {
  it("cuts every possible ID into neighbouring parts, none past the size, none missed", () => {
    const counts = new Map(
      Array.from({ length: 4096 }, (_, n) => [n.toString(16).padStart(3, "0"), n % 7] as const),
    );
    const parts = sitemapParts(counts, 500);
    expect(parts[0]?.from).toBe("000");
    expect(parts.at(-1)?.to).toBe("fff");
    const at = (id: string) => Number.parseInt(id, 16);
    let sum = 0;
    for (const [n, part] of parts.entries()) {
      const next = parts[n + 1];
      if (next !== undefined) expect(at(next.from)).toBe(at(part.to) + 1);
      const held = [...counts].filter(([id]) => id >= part.from && id <= part.to);
      const total = held.reduce((all, [, more]) => all + more, 0);
      expect(total).toBeLessThanOrEqual(500);
      sum += total;
    }
    expect(sum).toBe([...counts.values()].reduce((all, n) => all + n, 0));
    expect(sitemapParts(new Map(), 500)).toEqual([{ from: "000", to: "fff" }]);
    // More than a part in one group: a part of its own, never lost.
    expect(sitemapParts(new Map([["00a", 9]]), 5).length).toBe(1);
  });

  it("names its parts in sitemaps.org's index, sent only through the checked maker", () => {
    const xml = sitemapIndexXml("https://a.example/x&y", 2);
    expect(xml).toBe(
      '<?xml version="1.0" encoding="UTF-8"?>\n<sitemapindex xmlns="http://www.sitemaps.org/schemas/sitemap/0.9">\n' +
        "<sitemap><loc>https://a.example/x&amp;y/sitemap.xml?part=1</loc></sitemap>\n" +
        "<sitemap><loc>https://a.example/x&amp;y/sitemap.xml?part=2</loc></sitemap>\n</sitemapindex>\n",
    );
    expect(isFileReply(sitemapXmlReply(xml))).toBe(true);
    expect(() => sitemapXmlReply(xml.replace("</sitemapindex>", "</urlset>"))).toThrow();
    expect(() => sitemapXmlReply(xml.replace("<sitemap>", "<!DOCTYPE x><sitemap>"))).toThrow();
  });
});

describe("the sitemap (T-088c4a)", () => {
  const ORIGIN = "https://archive.invented.example";
  const RECORD = "0b0e0c4a-1111-4222-8333-444455556666";

  it("lists the home page, the site's pages and its public records, and nothing malformed", () => {
    const text = sitemapText(
      ORIGIN,
      ["/visit", "/about", "/about", "not-an-address", "/a<b"],
      [RECORD, "not-a-record"],
    );
    expect(text).toBe(
      `${ORIGIN}/\n${ORIGIN}/about\n${ORIGIN}/visit\n${ORIGIN}/records/${RECORD}\n`,
    );
  });

  it("holds at most 50,000 addresses", () => {
    const many = Array.from(
      { length: MAX_SITEMAP_URLS + 10 },
      (_, n) => `0b0e0c4a-1111-4222-8333-${n.toString(16).padStart(12, "0")}`,
    );
    expect(sitemapText(ORIGIN, [], many).trimEnd().split("\n")).toHaveLength(MAX_SITEMAP_URLS);
  });

  it("as XML, carries each address's stored day, day only, and nothing malformed (S-440d)", () => {
    const xml = sitemapXml(
      ORIGIN,
      [
        { address: "/visit", day: "2026-12-14" },
        { address: "/about" },
        { address: "/about", day: "2026-01-01" },
        { address: "not-an-address", day: "2026-12-14" },
        { address: "/old", day: "2026-02-30" },
      ],
      [
        { id: RECORD, day: "2026-12-15" },
        { id: "not-a-record", day: "2026-12-15" },
        { id: "0b0e0c4a-1111-4222-8333-444455556667", day: null },
        { id: "0b0e0c4a-1111-4222-8333-444455556668", day: "2026-12-15T10:00:00Z" },
      ],
    );
    expect(xml).toBe(
      [
        '<?xml version="1.0" encoding="UTF-8"?>',
        '<urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9">',
        `<url><loc>${ORIGIN}/</loc></url>`,
        `<url><loc>${ORIGIN}/about</loc></url>`,
        `<url><loc>${ORIGIN}/old</loc></url>`,
        `<url><loc>${ORIGIN}/visit</loc><lastmod>2026-12-14</lastmod></url>`,
        `<url><loc>${ORIGIN}/records/${RECORD}</loc><lastmod>2026-12-15</lastmod></url>`,
        `<url><loc>${ORIGIN}/records/0b0e0c4a-1111-4222-8333-444455556667</loc></url>`,
        `<url><loc>${ORIGIN}/records/0b0e0c4a-1111-4222-8333-444455556668</loc></url>`,
        "</urlset>",
        "",
      ].join("\n"),
    );
    // Escaped, and through the checked maker only: XML, sandboxed, nosniff.
    expect(sitemapXml("https://a.example/x&y", [], [])).toContain(
      "<loc>https://a.example/x&amp;y/</loc>",
    );
    const reply = sitemapXmlReply(xml, { cardCopy: true });
    expect(isFileReply(reply)).toBe(true);
    expect(reply.headers["content-type"]).toBe("application/xml; charset=utf-8");
    expect(reply.headers["x-oculus-card-copy"]).toBe("1");
    expect(sitemapXmlReply(xml).headers["x-oculus-card-copy"]).toBeUndefined();
    expect(() => sitemapXmlReply("<html></html>")).toThrow();
    expect(() =>
      sitemapXmlReply(xml.replace("<url>", '<?xml-stylesheet href="x"?><url>')),
    ).toThrow();
    expect(() => sitemapXmlReply(xml.replace("<url>", "<!DOCTYPE x><url>"))).toThrow();
    expect(() => sitemapXmlReply(xml.replace("</urlset>\n", ""))).toThrow();
  });

  it("as XML, holds at most 50,000 addresses (S-440d)", () => {
    const many = Array.from({ length: MAX_SITEMAP_URLS + 10 }, (_, n) => ({
      id: `0b0e0c4a-1111-4222-8333-${n.toString(16).padStart(12, "0")}`,
      day: "2026-12-15",
    }));
    expect(sitemapXml(ORIGIN, [], many).match(/<url>/g)).toHaveLength(MAX_SITEMAP_URLS);
  });

  it("is named in robots.txt only while the site may be indexed", () => {
    expect(robotsTxt({ indexing: "allow", description: "" }, ORIGIN)).toBe(
      `User-agent: *\nAllow: /\nDisallow: /browse?*&\n${NOT_FOR_ROBOTS}\nSitemap: ${ORIGIN}/sitemap.xml\n`,
    );
    expect(robotsTxt({ indexing: "ask_not", description: "" }, ORIGIN)).not.toContain("Sitemap");
  });
});
