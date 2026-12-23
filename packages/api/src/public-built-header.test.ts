// A header and footer built in the page builder on the public pages (T-131p,
// D-514): the site's name and logo, its menus (the phone's Menu button with
// the first main menu only), a search box and the plain widgets, each from
// the server's own markup with every word escaped, styled by the site's
// stylesheet; a site without one keeps its header as it was.
import { describe, expect, it } from "vitest";
import { newRecordId } from "@oculus/core";
import { validateSiteHeaderFooter } from "@oculus/core/site-checks";
import { html } from "./pages.js";
import { DEFAULT_LOOK, layout, siteCss, type Look, loadLayoutEngine } from "./public-pages.js";

// Loaded with a site's first built page (S-551); drawn here without one.
await loadLayoutEngine();

const PAGE = newRecordId();
const hidden = newRecordId();

const layoutWith = (id: string, ...widgets: Record<string, unknown>[]) => ({
  sections: [
    {
      id: `sec${id}`,
      kind: "section",
      style: { desktop: { background: "surface" } },
      children: [
        {
          id: `col${id}`,
          kind: "column",
          span: { desktop: 12 },
          children: widgets.map((w, i) => ({
            id: `wid${id}${String(i)}`,
            kind: "widget",
            widget: w.type,
            settings: Object.fromEntries(Object.entries(w).filter(([k]) => k !== "type")),
          })),
        },
      ],
    },
  ],
});

function lookWith(input: unknown): Look {
  const read = validateSiteHeaderFooter(input);
  if (!read.ok) throw new Error(JSON.stringify(read.issues));
  return {
    ...DEFAULT_LOOK,
    siteName: "Invented <Archive>",
    logo: undefined,
    menus: {
      main: [{ label: "Visit", href: "/visit" }],
      footer: [{ label: "Hours", href: "/hours" }],
    },
    headerFooter: {
      header: [],
      footer: [],
      built: {
        ...(read.value.header.layout === undefined ? {} : { header: read.value.header.layout }),
        ...(read.value.footer.layout === undefined ? {} : { footer: read.value.footer.layout }),
        records: new Set(),
        addresses: { [PAGE]: "/visit" },
      },
    },
  };
}

const draw = (look: Look) => layout(look, { title: "Home", main: html`<p>Welcome</p>` }).toString();

describe("a built header and footer on the public pages", () => {
  const look = lookWith({
    header: {
      blocks: [],
      layout: layoutWith(
        "001",
        { type: "logo" },
        { type: "menu", menu: "main" },
        { type: "menu", menu: "main" },
        { type: "sitesearch" },
        { type: "button", label: "Plan a visit", link: { type: "page", pageId: PAGE } },
        { type: "button", label: "Hidden", link: { type: "record", recordId: hidden } },
      ),
    },
    footer: {
      blocks: [],
      layout: layoutWith("002", { type: "menu", menu: "footer" }, { type: "divider" }),
    },
  });
  const out = draw(look);

  it("draws the site's name, menus, search box and buttons in the layout", () => {
    expect(out).toContain('<header class="site-header site-header-built" role="banner">');
    expect(out).toContain('<a href="/">Invented &lt;Archive&gt;</a>');
    // One Menu button, for the first main menu.
    expect(out.match(/id="menu-toggle"/g)).toHaveLength(1);
    expect(out.match(/aria-label="Main"/g)).toHaveLength(2);
    expect(out).toContain('<form class="site-search" action="/search" method="get" role="search">');
    expect(out).toContain('href="/visit" class="button">Plan a visit</a>');
    expect(out).not.toContain("Hidden</a>");
    expect(out).toMatch(
      /<footer class="site-footer" role="contentinfo">\s*<div class="site-footer-built">/,
    );
    expect(out).toContain('aria-label="Footer"');
    expect(out).toMatch(/class="bl bl-wid0010"/);
    expect(out).not.toContain("style=");
  });

  it("styles them in the site's stylesheet, and leaves a site without one as it was", () => {
    const css = siteCss(look);
    expect(css).toContain(".bl-sec001");
    expect(css).toContain(".bl-sec002");
    const plain = draw({ ...DEFAULT_LOOK, siteName: "Plain", logo: undefined });
    expect(plain).toContain('<header class="site-header" role="banner">');
    expect(plain).toMatch(/<span class="site-brand"><a href="\/">Plain<\/a><\/span/);
    expect(plain).not.toContain("site-footer-built");
    expect(siteCss({ ...DEFAULT_LOOK, siteName: "Plain", logo: undefined })).not.toContain(".bl-");
  });
});
