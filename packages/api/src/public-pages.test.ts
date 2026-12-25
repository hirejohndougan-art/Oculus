// The public sites' look and layout (T-080a, D-147): the default look
// passes D-132's contrast check; a stored theme is drawn only when core
// still accepts it and its colours pass; the stylesheet holds checked
// values only; the layout escapes the site's name and the logo's text.
// Every name is invented.
import { describe, expect, it } from "vitest";
import {
  contrastReport,
  starterTheme,
  THEME_COLOR_ROLES,
  THEME_CONTRAST_PAIRS,
} from "@oculus/core";
import type { PublicSiteLook } from "@oculus/db";
import { html } from "./pages.js";
import { FONT_FILE_NAMES } from "./public-fonts.js";
import {
  DEFAULT_LOOK,
  defaultHomePage,
  itemPage,
  layout,
  eventTime,
  newsAddressOf,
  newsDay,
  lookOf,
  searchPage,
  notFoundPage,
  readyLook,
  siteCss,
  type Look,
} from "./public-pages.js";

/** A plain, high-contrast palette (the default look before T-081c). */
const BASE_COLORS = {
  page: "#ffffff",
  surface: "#f6f6f4",
  text: "#1b1b1b",
  heading: "#111111",
  muted: "#555555",
  accent: "#1f4e79",
  onAccent: "#ffffff",
  highlight: "#8a3b00",
  link: "#1f4e79",
  border: "#c8c8c4",
  inputBorder: "#6b6b6b",
  inputBackground: "#ffffff",
  headerBackground: "#1f2a36",
  headerText: "#ffffff",
  headerTitle: "#ffffff",
  footerBackground: "#eeeeea",
  footerText: "#1b1b1b",
  placeholderBackground: "#e4e4df",
  placeholderText: "#333333",
};

const theme = {
  format: "oculus-theme",
  formatVersion: 1,
  key: "invented-harbour",
  name: "Invented Harbour",
  version: "1.0.0",
  license: "MIT",
  colors: { ...BASE_COLORS, accent: "#003a70", link: "#003a70" },
  fonts: { heading: "roboto", body: "open-sans", mono: "system-mono" },
  text: { baseSize: 17, headingWeight: 600, headingCase: "uppercase", navigationCase: "none" },
  shape: { corner: 6, borderWidth: 2, shadow: "soft", spacing: "roomy" },
  header: { style: "centered", rule: "thick" },
  footer: { rule: "double" },
  layouts: {
    item: "side",
    collection: "list",
    findingAid: "tree",
    search: "list",
    entity: "side",
    notFound: "standard",
    restricted: "standard",
    password: "standard",
  },
};

const stored = (extra: Partial<PublicSiteLook> = {}): PublicSiteLook => ({
  siteName: "Invented <Harbour> & Society",
  theme: null,
  adjustments: null,
  logo: null,
  ...extra,
});

const EMPTY_FACETS = { types: [], subjects: [], decades: [] };

describe("the dated notice (T-088b, D-168)", () => {
  const withNotice = stored({
    headerFooter: {
      header: { blocks: [] },
      footer: { blocks: [] },
      notice: {
        text: "Closed <early>",
        startsAt: "2026-12-24T06:00:00.000Z",
        endsAt: "2026-12-25T06:00:00.000Z",
      },
    },
  });
  const start = Date.parse("2026-12-24T06:00:00.000Z");
  const end = Date.parse("2026-12-25T06:00:00.000Z");

  it("is never in a look whose header and footer weren't checked first (S-551)", () => {
    expect(lookOf(stored({ headerFooter: withNotice.headerFooter }), false, start).notice).toBe(
      undefined,
    );
  });

  it("is in the look only while it runs, by the clock given", async () => {
    await readyLook(withNotice);
    expect(lookOf(withNotice, false, start - 1).notice).toBeUndefined();
    expect(lookOf(withNotice, false, start).notice).toBe("Closed <early>");
    expect(lookOf(withNotice, false, end - 1).notice).toBe("Closed <early>");
    expect(lookOf(withNotice, false, end).notice).toBeUndefined();
  });

  it("is drawn as text above the banner, and not at all when there is none", async () => {
    await readyLook(withNotice);
    const page = String(
      layout(lookOf(withNotice, false, start), { title: "Home", main: html`<p>Hi</p>` }),
    );
    expect(page).toContain("<p>Closed &lt;early&gt;</p>");
    expect(page.indexOf("site-notice")).toBeLessThan(page.indexOf('role="banner"'));
    const none = String(layout(lookOf(stored(), false, start), { title: "Home", main: html`` }));
    expect(none).not.toContain("site-notice");
  });

  it("is never drawn from a stored document core refuses", async () => {
    const bad = stored({
      headerFooter: {
        notice: { text: "Closed", startsAt: "2026-12-24T06:00Z", endsAt: "soon" },
      },
    });
    await readyLook(bad);
    expect(lookOf(bad, false, start).notice).toBeUndefined();
  });
});

describe("the look", () => {
  it("defaults to Reading Room, which passes the contrast check (T-081c)", () => {
    expect(DEFAULT_LOOK.colors).toEqual(starterTheme("reading-room")?.colors);
    expect(contrastReport(DEFAULT_LOOK.colors).problems).toEqual([]);
    expect(Object.keys(DEFAULT_LOOK.colors).sort()).toEqual([...THEME_COLOR_ROLES].sort());
  });

  it("draws a stored theme core accepts, with the site's adjustments", () => {
    const look = lookOf(stored({ theme, adjustments: { colors: { link: "#00376b" } } }), false);
    expect(look.colors.accent).toBe("#003a70");
    expect(look.colors.link).toBe("#00376b");
    expect(look.fonts.body).toBe("open-sans");
    expect(look.text.headingCase).toBe("uppercase");
  });

  it("falls back to the default for a theme core refuses or colours that fail", () => {
    for (const bad of [
      { ...theme, colors: { ...theme.colors, text: "red" } },
      { ...theme, extra: "unknown key" },
      "not a theme",
    ]) {
      expect(lookOf(stored({ theme: bad, adjustments: {} }), false).colors).toEqual(
        DEFAULT_LOOK.colors,
      );
    }
    // Adjustments that would fail the contrast check.
    const failing = lookOf(stored({ theme, adjustments: { colors: { text: "#ffffff" } } }), false);
    expect(failing.colors).toEqual(DEFAULT_LOOK.colors);
  });

  it("shows the logo only when it may be shown", () => {
    const logo = {
      sha256: "a".repeat(64),
      size: 10,
      mediaType: "image/png",
      width: 300,
      height: 100,
      description: 'A "lighthouse" <logo>',
      version: 2,
      scan: undefined,
    };
    expect(lookOf(stored({ logo }), false).logo).toBeUndefined();
    expect(lookOf(stored({ logo }), true).logo).toEqual({
      description: 'A "lighthouse" <logo>',
      width: 300,
      height: 100,
      version: 2,
    });
  });
});

describe("the stylesheet", () => {
  it("holds only checked colours, sizes and font stacks", () => {
    const css = siteCss(lookOf(stored({ theme, adjustments: {} }), false));
    expect(css).toContain("background:#ffffff");
    expect(css).toContain("html{font-size:17px}");
    expect(css).toContain("text-transform:uppercase");
    expect(css).not.toMatch(/@import|expression|javascript/i);
    // The only URLs are the bundled fonts' own files on the site (T-081b).
    for (const match of css.matchAll(/url\(([^)]*)\)/g)) {
      expect(match[1]).toMatch(/^"\/site\/fonts\/[a-z-]+-latin-(400|600|700)-normal\.woff2"$/);
      expect(FONT_FILE_NAMES).toContain(match[1]?.slice('"/site/fonts/'.length, -1));
    }
    // Every colour in it is #rrggbb.
    for (const match of css.matchAll(/#[0-9a-zA-Z]+/g)) {
      if (match[0] !== "#main") expect(match[0]).toMatch(/^#[0-9a-f]{6}$/);
    }
  });

  it("declares the bundled fonts the look uses, once each, and none for system fonts (T-081b)", () => {
    const fonts = (heading: string, body: string, mono: string) =>
      siteCss({ ...lookOf(stored(), false), fonts: { heading, body, mono } } as Look);
    const css = fonts("lora", "lora", "ibm-plex-mono");
    expect(css.match(/@font-face\{font-family:"Lora"/g)).toHaveLength(3);
    expect(css.match(/@font-face\{font-family:"IBM Plex Mono"/g)).toHaveLength(3);
    expect(css).toContain("font-display:swap");
    expect(css).toContain("h1,h2,h3{color:");
    expect(css).toContain('font-family:"Lora", Georgia, "Times New Roman", serif');
    expect(css).toContain('code,pre{font-family:"IBM Plex Mono", ui-monospace');
    expect(css).not.toContain("Roboto");
    const system = fonts("system-serif", "system-sans", "system-mono");
    expect(system).not.toContain("@font-face");
    expect(system).not.toContain("url(");
    // Atkinson Hyperlegible has no 600.
    const atkinson = fonts("atkinson-hyperlegible", "system-sans", "system-mono");
    expect(atkinson).toContain("atkinson-hyperlegible-latin-400-normal.woff2");
    expect(atkinson).toContain("atkinson-hyperlegible-latin-700-normal.woff2");
    expect(atkinson).not.toContain("atkinson-hyperlegible-latin-600");
  });

  it("draws the header's and footer's focus rings in a colour checked on that ground (S-113)", () => {
    // A theme whose header is its accent colour: the accent ring would vanish on it.
    const colors = {
      ...DEFAULT_LOOK.colors,
      accent: "#003a70",
      // DEFAULT_LOOK is Reading Room's since T-081c: its text on the accent
      // is dark, so this palette names its own (T-081c's note for the merge).
      onAccent: "#ffffff",
      link: "#003a70",
      headerBackground: "#003a70",
      headerText: "#ffffff",
      headerTitle: "#fff7e0",
      footerBackground: "#003a70",
      footerText: "#f0f0f0",
    };
    expect(contrastReport(colors).problems).toEqual([]);
    const css = siteCss(lookOf(stored({ theme: { ...theme, colors }, adjustments: {} }), false));
    expect(css).toContain(".site-header a:focus-visible{outline-color:#fff7e0}");
    expect(css).toContain(".site-footer a:focus-visible{outline-color:#f0f0f0}");
    // Elsewhere the ring is the text colour (T-077a), never the accent, and
    // the header's and footer's own rules come after it.
    const general = css.indexOf(
      `a:focus-visible,input:focus-visible,button:focus-visible{outline-color:${colors.text}}`,
    );
    expect(general).toBeGreaterThanOrEqual(0);
    expect(css.indexOf(".site-header a:focus-visible")).toBeGreaterThan(general);
    // Every ground a ring in the text colour is drawn on is one the text is checked on.
    for (const ground of ["page", "surface", "inputBackground"] as const) {
      expect(
        THEME_CONTRAST_PAIRS.some((p) => p.foreground === "text" && p.background === ground),
      ).toBe(true);
    }
    // Each ring's colour is one the theme's contrast pairs check on its ground (4.5:1, above the 3:1 a ring needs).
    for (const [ring, ground] of [
      ["headerTitle", "headerBackground"],
      ["footerText", "footerBackground"],
    ] as const) {
      expect(
        THEME_CONTRAST_PAIRS.some((p) => p.foreground === ring && p.background === ground),
      ).toBe(true);
    }
  });

  it("draws the theme's shadow on panels: none, soft or offset, and nothing for a name it doesn't know (S-113)", () => {
    const base = lookOf(stored({ theme, adjustments: {} }), false);
    const withShadow = (shadow: string) =>
      siteCss({ ...base, shape: { ...base.shape, shadow: shadow as never } });
    expect(withShadow("none")).not.toContain("box-shadow");
    expect(withShadow("soft")).toContain(
      ".panel,.contents.grid li{box-shadow:0 1px 3px rgba(0,0,0,0.2)}",
    );
    expect(withShadow("offset")).toContain(
      `.panel,.contents.grid li{box-shadow:4px 4px 0 ${base.colors.border}}`,
    );
    for (const odd of ["constructor", "0 0 0 red;}", ""]) {
      expect(withShadow(odd)).not.toContain("box-shadow");
    }
  });

  it("draws the header styles: bar, plain, centered and sidebar (S-117)", () => {
    const base = lookOf(stored({ theme: null, adjustments: null }), false);
    const withStyle = (style: "bar" | "plain" | "centered" | "sidebar") => ({
      ...base,
      header: { ...base.header, style },
    });
    const bar = siteCss(withStyle("bar"));
    expect(bar).toContain(`.site-header{background:${base.colors.headerBackground};`);
    expect(bar).not.toContain("header-sidebar");
    // Plain: no bar colour, so the header sits on the page's own colour.
    const plain = siteCss(withStyle("plain"));
    expect(plain).toContain(".site-header{background:transparent;");
    expect(plain).not.toContain("header-sidebar");
    expect(siteCss(withStyle("centered"))).toContain("justify-content:center");
    // Sidebar: beside the content only from 48rem up; a bar below that.
    const side = siteCss(withStyle("sidebar"));
    expect(side).toContain(`.site-header{background:${base.colors.headerBackground};`);
    expect(side).toMatch(
      /@media \(min-width:48rem\)\{body\.header-sidebar \.site-shell\{display:grid;/,
    );
    const grid = side.slice(
      side.indexOf("@media (min-width:48rem){body.header-sidebar .site-shell"),
    );
    expect(grid.indexOf("}}")).toBeGreaterThan(0);
    // The page keeps one order (header, main, footer) and carries the style's class.
    for (const style of ["bar", "plain", "centered", "sidebar"] as const) {
      const page = layout(withStyle(style), { title: "T", main: html`<p>x</p>` }).toString();
      expect(page).toContain(`<body class="header-${style}">`);
      expect(page).toContain('<div class="site-shell">');
      expect(page.indexOf("<header")).toBeLessThan(page.indexOf("<main"));
      expect(page.indexOf("<main")).toBeLessThan(page.indexOf("<footer"));
    }
  });

  it("falls back to the default look when a plain header's text would be unreadable on the page (S-117)", () => {
    const colors = {
      ...DEFAULT_LOOK.colors,
      page: "#ffffff",
      headerText: "#ffffff",
      headerTitle: "#ffffff",
    };
    const as = (style: string) =>
      lookOf(
        stored({ theme: { ...theme, colors, header: { style, rule: "none" } }, adjustments: {} }),
        false,
      );
    expect(as("bar").header.style).toBe("bar");
    expect(as("sidebar").header.style).toBe("sidebar");
    // Unreadable with no bar: never drawn, the default look instead.
    expect(as("plain")).toMatchObject({ header: DEFAULT_LOOK.header, colors: DEFAULT_LOOK.colors });
  });

  it("declares the bundled fonts the look uses, once each, and none for system fonts (T-081b)", () => {
    const fonts = (heading: string, body: string, mono: string) =>
      siteCss({ ...lookOf(stored(), false), fonts: { heading, body, mono } } as Look);
    const css = fonts("lora", "lora", "ibm-plex-mono");
    expect(css.match(/@font-face\{font-family:"Lora"/g)).toHaveLength(3);
    expect(css.match(/@font-face\{font-family:"IBM Plex Mono"/g)).toHaveLength(3);
    expect(css).toContain("font-display:swap");
    expect(css).toContain("h1,h2,h3{color:");
    expect(css).toContain('font-family:"Lora", Georgia, "Times New Roman", serif');
    expect(css).toContain('code,pre{font-family:"IBM Plex Mono", ui-monospace');
    expect(css).not.toContain("Roboto");
    const system = fonts("system-serif", "system-sans", "system-mono");
    expect(system).not.toContain("@font-face");
    expect(system).not.toContain("url(");
    // Atkinson Hyperlegible has no 600.
    const atkinson = fonts("atkinson-hyperlegible", "system-sans", "system-mono");
    expect(atkinson).toContain("atkinson-hyperlegible-latin-400-normal.woff2");
    expect(atkinson).toContain("atkinson-hyperlegible-latin-700-normal.woff2");
    expect(atkinson).not.toContain("atkinson-hyperlegible-latin-600");
  });

  it("refuses to write a value that isn't checked", () => {
    const look = { ...lookOf(stored(), false), colors: { ...DEFAULT_LOOK.colors, page: "red;}" } };
    expect(() => siteCss(look)).toThrow();
  });

  it("takes no name from outside its lists, and no font or weight it hasn't checked", () => {
    const base = lookOf(stored(), false);
    // A name every object has (`constructor`) finds no spacing or rule: the default, never code.
    const odd = siteCss({
      ...base,
      shape: { ...base.shape, spacing: "constructor" as never },
      header: { ...base.header, rule: "toString" as never },
      footer: { rule: "__proto__" as never },
    });
    expect(odd).not.toMatch(/function|native code|\[object/);
    expect(odd).toContain("border-bottom:none ");
    expect(odd).toContain("border-top:none ");
    expect(() =>
      siteCss({ ...base, fonts: { ...base.fonts, body: "constructor" as never } }),
    ).toThrow(/not a font/);
    expect(() =>
      siteCss({ ...base, fonts: { ...base.fonts, heading: "x;}body{display:none" as never } }),
    ).toThrow(/not a font/);
    for (const headingWeight of ["700;}*{display:none", 1000, 650.5] as never[]) {
      expect(() => siteCss({ ...base, text: { ...base.text, headingWeight } })).toThrow(
        /not a weight/,
      );
    }
  });
});

describe("the layout", () => {
  it("escapes the site's name and the logo's text, with landmarks and a skip link", () => {
    const look = lookOf(
      stored({
        logo: {
          sha256: "a".repeat(64),
          size: 10,
          mediaType: "image/png",
          width: 300,
          height: 100,
          description: '"><script>alert(1)</script>',
          version: 1,
          scan: undefined,
        },
      }),
      true,
    );
    const page = layout(look, { title: "Page <one>", main: html`<p>Hello</p>` }).toString();
    expect(page.startsWith("<!doctype html>")).toBe(true);
    expect(page).toContain("Invented &lt;Harbour&gt; &amp; Society");
    expect(page).toContain('alt="&quot;&gt;&lt;script&gt;alert(1)&lt;/script&gt;"');
    expect(page).not.toContain("<script");
    expect(page).toContain('<a class="skip" href="#main">');
    expect(page).toContain('<main id="main"');
    expect(page).toContain('role="banner"');
    expect(page).toContain('role="contentinfo"');
    expect(page).toContain("<title>Page &lt;one&gt; · ");
  });

  it("names the site once in the home page's title (S-173)", () => {
    const look = lookOf(stored(), false);
    const home = layout(look, { title: look.siteName, main: html`<p>Hello</p>` }).toString();
    expect(home).toContain("<title>Invented &lt;Harbour&gt; &amp; Society</title>");
    const other = layout(look, { title: "Browse", main: html`<p>Hello</p>` }).toString();
    expect(other).toContain("<title>Browse · Invented &lt;Harbour&gt; &amp; Society</title>");
  });

  it("writes the same page-not-found page every time", () => {
    const look = lookOf(stored(), false);
    const a = notFoundPage(look);
    const b = notFoundPage(look);
    expect(a.status).toBe(404);
    expect(a.body).toBe(b.body);
    expect(a.body).toContain("<h1>Page not found</h1>");
  });

  it("writes a themed home page for a site with no page at / (D-222)", () => {
    const look = lookOf(stored({ siteName: "DHS <Archives>" }), false);
    const page = defaultHomePage(look);
    expect(page.status).toBe(200);
    expect(page.body).toContain('<h1 id="home-title">DHS &lt;Archives&gt;</h1>');
    expect(page.body).toContain('<a href="/search">Search the collection</a>');
    expect(page.body).toContain('role="banner"');
    expect(page.body).toContain('href="/site.css');
    expect(page.body).not.toContain("being built");
    // Only the advanced search's own script (S-196).
    expect(
      page.body.replace(/<script src="\/site\/search\.js\?v=[0-9a-f]{16}"><\/script>/g, ""),
    ).not.toContain("<script");
  });

  it("shows the icon the site chose for a browse category, else the guess from the name (T-124i)", () => {
    const facets = {
      types: [
        { value: "image", count: 12 },
        { value: "letter", count: 2 },
      ],
      subjects: [],
      decades: [],
    };
    const plain = lookOf(stored({ siteName: "DHS Archives" }), false);
    const chosen = {
      ...plain,
      search: { ...plain.search, categoryIcons: { image: "archive-box" } },
    } as typeof plain;
    const body = defaultHomePage(chosen, { recent: [], facets }).body;
    expect(body).toContain("/site/artifact-icons/archive-box.svg");
    const guessed = defaultHomePage(plain, { recent: [], facets }).body;
    expect(guessed).not.toContain("/site/artifact-icons/archive-box.svg");
  });

  it("names the site's own icon in every page's head when one is chosen, else the Oculus icon (S-161)", () => {
    const FAVICON = "55555555-5555-4555-8555-555555555555";
    const plain = lookOf(stored({ siteName: "DHS Archives" }), false);
    const none = defaultHomePage(plain, { recent: [], facets: EMPTY_FACETS }).body;
    expect(none).toContain('href="/favicon.ico"');
    expect(none).toContain("/oculus-icon.svg");
    expect(none).not.toContain("/site/media/");
    const chosen = { ...plain, search: { ...plain.search, favicon: FAVICON } } as typeof plain;
    const own = defaultHomePage(chosen, { recent: [], facets: EMPTY_FACETS }).body;
    expect(own).toContain(`<link rel="icon" href="/site/media/${FAVICON}" />`);
    expect(own).toContain(`<link rel="apple-touch-icon" href="/site/media/${FAVICON}" />`);
    expect(own).not.toContain("/oculus-icon.svg");
    // Anything that isn't an image ID is never put in a page (stored data is checked, but not trusted).
    const odd = { ...plain, search: { ...plain.search, favicon: '"><script>' } } as typeof plain;
    const oddBody = defaultHomePage(odd, { recent: [], facets: EMPTY_FACETS }).body;
    expect(oddBody).not.toContain("<script>");
    expect(oddBody).toContain("/oculus-icon.svg");
  });

  it("lays the home page out like the mockup from what is public: hero, types, picture cards, decades (T-113)", () => {
    const look = lookOf(stored({ siteName: "DHS Archives" }), false);
    const page = defaultHomePage(look, {
      recent: [
        {
          id: "00000000-0000-4000-8000-000000000001",
          title: "Depot <and> park",
          type: "image",
          date: "1909",
          fileId: "00000000-0000-4000-8000-0000000000f1",
        },
        { id: "00000000-0000-4000-8000-000000000002", title: "Bayou survey" },
      ],
      facets: {
        types: [{ value: "image", count: 12 }],
        subjects: [{ value: "Railroads", count: 3 }],
        decades: [{ value: "1900", count: 4 }],
      },
    });
    expect(page.body).toContain(
      '<form class="home-search" action="/search" method="get" role="search">',
    );
    expect(page.body).toContain('<select id="home-type" name="type">');
    expect(page.body).toContain("12 records");
    expect(page.body).toContain("Try:");
    expect(page.body).toContain("Depot &lt;and&gt; park");
    expect(page.body).toContain(
      'src="/site/images/00000000-0000-4000-8000-000000000001/00000000-0000-4000-8000-0000000000f1?size=card"',
    );
    // A record with no image gets a plain tile, not a broken picture.
    expect(page.body).toContain('class="home-card-picture home-card-empty"');
    // It shows the artifact icon for its type, not an empty grey box.
    expect(page.body).toMatch(
      /home-card-empty"[^>]*>\s*<img\s+src="\/site\/artifact-icons\/[a-z0-9-]+\.svg"/,
    );
    expect(page.body).toContain("Browse by decade");
    // With no menu of its own, the header offers Home, Browse and Search.
    expect(page.body).toContain('<a href="/browse">Browse</a>');
    // Only the advanced search's own script (S-196).
    expect(
      page.body.replace(/<script src="\/site\/search\.js\?v=[0-9a-f]{16}"><\/script>/g, ""),
    ).not.toContain("<script");
  });
});

describe("the item page (T-080b)", () => {
  const view = {
    id: "https://archive.example.org/records/r",
    recordId: "00000000-0000-4000-8000-000000000001",
    dublinCore: {
      title: ["An invented quilt"],
      description: ["Pieced <cotton> & wool."],
      relation: ["javascript:alert(1)", "https://example.org/related"],
    },
    files: [],
  };

  it("links only http(s) values, escapes the rest, and says where a shared item comes from", () => {
    const page = itemPage(lookOf(stored(), false), {
      ...view,
      sharedFrom: { site: "Invented <Library>", organization: "Invented Org" },
    }).body;
    expect(page).toContain("Pieced &lt;cotton&gt; &amp; wool.");
    expect(page).toContain('<a href="https://example.org/related">');
    expect(page).not.toContain('href="javascript:');
    expect(page).toContain("javascript:alert(1)");
    expect(page).toContain("Shared from Invented &lt;Library&gt;, Invented Org");
    expect(page).not.toContain("IIIF manifest");
    expect(page).toContain('class="item layout-side"');
  });

  it("puts the description in the About tab, under the picture and title (S-432, S-625)", () => {
    const page = itemPage(lookOf(stored(), false), view).body;
    const head = page.indexOf('class="item-head"');
    const story = page.indexOf('class="item-story"');
    expect(head).toBeGreaterThan(-1);
    expect(story).toBeGreaterThan(head);
    expect(page.indexOf("Pieced &lt;cotton&gt;", head)).toBeGreaterThan(story);
    expect(story).toBeGreaterThan(page.indexOf('id="item-panel-about"'));
    expect(story).toBeLessThan(page.indexOf('data-panel="citations"'));
    expect(page).not.toContain("is-unit");
  });

  it("follows the theme's item layout", () => {
    const look = lookOf(
      stored({
        theme: { ...theme, layouts: { ...theme.layouts, item: "stack" } },
        adjustments: {},
      }),
      false,
    );
    expect(itemPage(look, view).body).toContain('class="item layout-stack"');
  });
});

describe("a site's own pages and menus (T-084d3)", () => {
  it("reads a request's address as pages store theirs, or not at all", async () => {
    const { addressOf } = await import("./public-pages.js");
    expect(addressOf("/About/?x=1")).toBe("/about");
    expect(addressOf("/visit/hours#top")).toBe("/visit/hours");
    expect(addressOf("/records/abc")).toBeUndefined();
    // `/` is the home page's address (D-222).
    expect(addressOf("/")).toBe("/");
    expect(addressOf("/?x=1")).toBe("/");
    expect(addressOf("/%E0%A4%A")).toBeUndefined();
    expect(addressOf("/caf%C3%A9")).toBeUndefined();
    expect(addressOf(undefined)).toBeUndefined();
  });

  it("draws a link only where it may go", async () => {
    const { hrefOf } = await import("./public-pages.js");
    const id = "3f1c2a9e-8b7d-4c6e-9a1b-2d3e4f5a6b7c";
    expect(hrefOf({ type: "record", recordId: id }, new Set(), {})).toBeUndefined();
    expect(hrefOf({ type: "record", recordId: id }, new Set([id]), {})).toBe(`/records/${id}`);
    expect(hrefOf({ type: "page", pageId: id }, new Set(), {})).toBeUndefined();
    expect(hrefOf({ type: "page", pageId: id }, new Set(), { [id]: "/about" })).toBe("/about");
    // A stored address that isn't one is never drawn.
    expect(
      hrefOf({ type: "page", pageId: id }, new Set(), { [id]: "javascript:x" }),
    ).toBeUndefined();
    expect(hrefOf({ type: "page", pageId: "toString" }, new Set(), {})).toBeUndefined();
  });
});

describe("news and events addresses (T-088j2)", () => {
  it("reads the lists, a page of them, a post and an event, and nothing else", () => {
    const id = "3f1c2a9e-8b7d-4c6e-9a1b-2d3e4f5a6b7c";
    expect(newsAddressOf("/news")).toEqual({ kind: "news", page: 1 });
    expect(newsAddressOf("/news/?page=3")).toEqual({ kind: "news", page: 3 });
    expect(newsAddressOf("/news/reading-room-reopens")).toEqual({
      kind: "post",
      slug: "reading-room-reopens",
    });
    expect(newsAddressOf("/events")).toEqual({ kind: "events", page: 1 });
    expect(newsAddressOf(`/events/${id}`)).toEqual({ kind: "event", id });
    for (const bad of [
      "/news?page=0",
      "/news?page=51",
      "/news?page=1&page=2",
      "/news?page=two",
      "/news/a/b",
      "/news/Upper",
      "/news/..%2Fadmin",
      "/news/post?page=2",
      "/events/not-an-id",
      "/newsletter",
      "/about",
      "/%E0%A4%A",
    ]) {
      expect([bad, newsAddressOf(bad)]).toEqual([bad, undefined]);
    }
  });

  it("writes a post's day and an event's time in the organization's zone", () => {
    expect(newsDay("2026-12-01")).toBe("1 December 2026");
    const event = {
      title: "A talk",
      startsAt: "2026-12-10T18:00:00.000Z",
      endsAt: "2026-12-10T19:30:00.000Z",
      paragraphs: [],
    };
    expect(eventTime(event, "America/Chicago")).toBe(
      "Thursday 10 December 2026, 12:00 to 13:30 CST",
    );
    expect(eventTime(event, "Not/AZone")).toBe("Thursday 10 December 2026, 18:00 to 19:30 UTC");
    expect(eventTime({ ...event, endsAt: "2026-12-11T18:00:00.000Z" }, "UTC")).toBe(
      "Thursday 10 December 2026, 18:00 to Friday 11 December 2026, 18:00 UTC",
    );
  });
});

describe('"Powered by Oculus" in the footer (T-108, D-218)', () => {
  const page = (look: Look, words?: string) =>
    String(
      layout(look, {
        title: "Home",
        main: html`<p>Hi</p>`,
        ...(words === undefined ? {} : { poweredBy: words }),
      }),
    );
  const credit = (text: string) =>
    /<p class="powered-by">\s*<a href="([^"]*)" rel="([^"]*)">([^<]*)<\/a>\s*<\/p>/.exec(text);

  it("ends every footer by default, linking exactly to the repository, with no image or script", () => {
    for (const look of [lookOf(stored(), false), lookOf(stored({ theme }), false)]) {
      const text = page(look);
      const found = credit(text);
      expect(found?.slice(1)).toEqual([
        "https://github.com/hirejohndougan-art/Oculus",
        "noopener",
        "Powered by Oculus",
      ]);
      const footer = text.slice(text.indexOf('<footer class="site-footer"'));
      // The last thing in the footer: after the site's blocks, menus and legal links.
      expect(footer.indexOf("powered-by")).toBeGreaterThan(footer.indexOf("</nav>"));
      expect(footer.replace(/\s+/g, "")).toMatch(/<\/a><\/p><\/footer>/);
      expect(footer).not.toMatch(/<img|<script|github\.com\/[^"]*\.(png|svg|js)/);
    }
  });

  it("is left out when the site turned it off, whatever its theme", () => {
    for (const look of [
      lookOf(stored({ footerCredit: false }), false),
      lookOf(stored({ theme, footerCredit: false }), false),
      lookOf(
        stored({ theme, adjustments: { colors: { link: "#00376b" } }, footerCredit: false }),
        false,
      ),
    ]) {
      expect(look.poweredBy).toBe(false);
      expect(page(look)).not.toContain("powered-by");
      expect(page(look)).not.toContain("hirejohndougan-art");
    }
    // Anything but a stored false keeps it on.
    expect(lookOf(stored({ footerCredit: true }), false).poweredBy).toBe(true);
    expect(lookOf(stored(), false).poweredBy).toBe(true);
  });

  it("uses the footer's own colours, and the page's language when given", () => {
    const css = siteCss(lookOf(stored({ theme }), false));
    expect(css).toContain(".site-footer .powered-by{");
    expect(css).toMatch(/\.site-footer a\{color:#[0-9a-f]{6}\}/);
    expect(credit(page(lookOf(stored(), false), "Funciona con Oculus"))?.[3]).toBe(
      "Funciona con Oculus",
    );
    expect(credit(page(lookOf(stored(), false), "<b>x</b>"))?.[3]).toBe("&lt;b&gt;x&lt;/b&gt;");
  });

  it("every public page kind is drawn by the one layout that adds it", async () => {
    // A page with its own footer would skip the line: only layout() draws one.
    const { readdir, readFile } = await import("node:fs/promises");
    const dir = new URL(".", import.meta.url);
    const sources = (await readdir(dir)).filter((n) => n.endsWith(".ts") && !n.includes(".test."));
    const withFooter: string[] = [];
    for (const name of sources) {
      const text = await readFile(new URL(name, dir), "utf8");
      if (text.includes('class="site-footer"')) withFooter.push(name);
    }
    expect(withFooter).toEqual(["public-pages.ts"]);
    const text = await readFile(new URL("public-pages.ts", dir), "utf8");
    expect(text.match(/class="site-footer"/g)).toHaveLength(1);
  });

  it("shows a few records at random, an item with its scan's picture (S-189)", () => {
    const look = lookOf(stored({ siteName: "DHS Archives" }), false);
    expect(defaultHomePage(look).body).not.toContain("From the collection");
    const page = defaultHomePage(look, {
      recent: [],
      random: [
        {
          id: "00000000-0000-4000-8000-000000000003",
          title: "An invented early history",
          date: "1949-07-14",
          fileId: "00000000-0000-4000-8000-0000000000f3",
          pictureOf: "00000000-0000-4000-8000-000000000004",
        },
      ],
    });
    expect(page.body).toContain('<h2 id="home-random">From the collection</h2>');
    expect(page.body).toContain('href="/records/00000000-0000-4000-8000-000000000003"');
    expect(page.body).toContain(
      'src="/site/images/00000000-0000-4000-8000-000000000004/00000000-0000-4000-8000-0000000000f3?size=card"',
    );
    expect(page.body).toContain("July 14, 1949");
  });

  it("folds the advanced search under the home page's search, and opens it on the search page", () => {
    const look = lookOf(stored({ siteName: "DHS Archives" }), false);
    const home = defaultHomePage(look);
    expect(home.body).toContain(
      '<details id="advanced-search" class="advanced-search" aria-label="Advanced search" >',
    );
    expect(home.body).toMatch(/<script src="\/site\/search\.js\?v=[0-9a-f]{16}"><\/script>/);
    expect(home.script).toBe(true);
    const search = searchPage(look, { kind: "form" });
    expect(search.body).toContain(
      '<details id="advanced-search" class="advanced-search" aria-label="Advanced search" open>',
    );
    expect(search.script).toBe(true);
  });

  it("asks for a subject by typing, with the site's subjects suggested (S-196)", () => {
    const look = lookOf(stored({ siteName: "DHS Archives" }), false);
    const body = searchPage(
      look,
      { kind: "form" },
      {
        types: [{ value: "http://purl.org/dc/dcmitype/StillImage", count: 3 }],
        subjects: [{ value: "Railroads", count: 2 }],
        decades: [],
      },
      {},
      [
        { value: "1950", count: 1 },
        { value: "1900", count: 4 },
      ],
    ).body;
    expect(body).toContain('list="adv-subject-list"');
    expect(body).toContain('<option value="Railroads"></option>');
    expect(body).toContain('data-choices="/search/choices"');
    // Decades earliest first.
    expect(body.indexOf("1900s")).toBeLessThan(body.indexOf("1950s"));
    expect(body).toContain("Still image");
  });
});
