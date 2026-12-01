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
  sitemapText,
} from "./public-pages.js";

const look = (search?: { indexing: "allow" | "ask_not"; description: string }) => ({
  ...DEFAULT_LOOK,
  siteName: "Invented <Harbour> & Society",
  logo: undefined,
  ...(search === undefined ? {} : { search }),
});

const head = (body: string): string => body.slice(body.indexOf("<head>"), body.indexOf("</head>"));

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
    expect(robotsTxt({ indexing: "allow", description: "" })).toBe("User-agent: *\nAllow: /\n");
  });

  it("asked not to index, leaves pages open to see their noindex and closes files and images", () => {
    const text = robotsTxt({ indexing: "ask_not", description: "" });
    expect(text).toContain("User-agent: *\n");
    expect(text).toContain("Disallow: /records/*/files/\n");
    expect(text).toContain("Disallow: /iiif/\n");
    expect(text).not.toMatch(/^Disallow: \/$/m);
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

  it("is named in robots.txt only while the site may be indexed", () => {
    expect(robotsTxt({ indexing: "allow", description: "" }, ORIGIN)).toBe(
      `User-agent: *\nAllow: /\n\nSitemap: ${ORIGIN}/sitemap.txt\n`,
    );
    expect(robotsTxt({ indexing: "ask_not", description: "" }, ORIGIN)).not.toContain("Sitemap");
  });
});
