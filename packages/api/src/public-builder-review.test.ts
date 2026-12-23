// Fixes from the page builder's review (T-131t) on the public pages: the
// phone's Menu button is drawn once, in the header; a menu with no button of
// its own stays shown on phones.
import { describe, expect, it } from "vitest";
import { validateSiteHeaderFooter } from "@oculus/core/site-checks";
import { html } from "./pages.js";
import { DEFAULT_LOOK, layout, siteCss, type Look, loadLayoutEngine } from "./public-pages.js";

// Loaded with a site's first built page (S-551); drawn here without one.
await loadLayoutEngine();

const builtWith = (id: string, ...widgets: Record<string, unknown>[]) => ({
  sections: [
    {
      id: `sec${id}`,
      kind: "section",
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
    siteName: "Invented Archive",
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
        addresses: {},
      },
    },
  };
}

const draw = (look: Look) => layout(look, { title: "Home", main: html`<p>Welcome</p>` }).toString();
const count = (text: string, part: string) => text.split(part).length - 1;

describe("menus in a built header and footer", () => {
  it("draws the Menu button once, in the header the site keeps, when only the footer is built", () => {
    const page = draw(
      lookWith({
        header: { blocks: [] },
        footer: { blocks: [], layout: builtWith("001", { type: "menu", menu: "main" }) },
      }),
    );
    expect(count(page, 'id="menu-toggle"')).toBe(1);
    expect(page).toContain('<div class="nav-always">');
  });

  it("keeps a built header's second menu shown on phones", () => {
    const look = lookWith({
      header: {
        blocks: [],
        layout: builtWith("002", { type: "menu", menu: "main" }, { type: "menu", menu: "footer" }),
      },
      footer: { blocks: [] },
    });
    const page = draw(look);
    expect(count(page, 'id="menu-toggle"')).toBe(1);
    expect(count(page, '<div class="nav-always">')).toBe(1);
    expect(siteCss(look)).toContain(".site-header .nav-always .site-nav{display:block}");
  });
});
