// Drop-down menus on the public pages (T-131v, D-516): a main-menu item with
// links under it is drawn as a `details` with no script, the heading's own
// link first; links to records or pages not public are dropped, and a
// drop-down left with none becomes its own link, or nothing.
import { describe, expect, it } from "vitest";
import { newRecordId, validateSiteMenus } from "@oculus/core";
import { html } from "./pages.js";
import { DEFAULT_LOOK, drawnMenu, layout, siteCss, type Look } from "./public-pages.js";

const PAGE = newRecordId();
const SHOWN = newRecordId();
const HIDDEN = newRecordId();

const menus = validateSiteMenus({
  main: [
    { label: "Home", link: { type: "home" } },
    {
      label: "About <us>",
      children: [
        { label: "Our story", link: { type: "page", pageId: PAGE } },
        { label: "A lantern", link: { type: "record", recordId: SHOWN } },
        { label: "Not yet public", link: { type: "record", recordId: HIDDEN } },
      ],
    },
    {
      label: "Visit",
      link: { type: "page", pageId: PAGE },
      children: [{ label: "Secret", link: { type: "record", recordId: HIDDEN } }],
    },
    {
      label: "Nothing left",
      children: [{ label: "Hidden", link: { type: "record", recordId: HIDDEN } }],
    },
  ],
  footer: [{ label: "Contact", link: { type: "search", query: "contact" } }],
});
if (!menus.ok) throw new Error(JSON.stringify(menus.issues));

const records = new Set([SHOWN]);
const addresses = { [PAGE]: "/our-story" };

describe("drop-down menus on the public pages", () => {
  const main = drawnMenu(menus.value.main, records, addresses);

  it("keeps the links that may be shown and drops empty drop-downs", () => {
    expect(main.map((m) => m.label)).toEqual(["Home", "About <us>", "Visit"]);
    const about = main[1];
    expect(
      about !== undefined && "children" in about ? about.children.map((c) => c.label) : [],
    ).toEqual(["Our story", "A lantern"]);
    // A drop-down whose links are all hidden is drawn as its own link.
    expect(main[2]).toEqual({ label: "Visit", href: "/our-story" });
  });

  const look: Look = {
    ...DEFAULT_LOOK,
    siteName: "Invented Archive",
    logo: undefined,
    menus: { main, footer: [] },
  };
  const page = layout(look, { title: "Home", main: html`<p>Welcome</p>` }).toString();

  it("draws a drop-down as a details with escaped words and no script", () => {
    expect(page).toContain('<li class="has-sub">');
    expect(page).toContain("<summary>About &lt;us&gt;</summary>");
    expect(page).toContain('<ul class="sub-menu">');
    expect(page).toContain(`<a href="/our-story">Our story</a>`);
    expect(page).not.toContain("Not yet public");
    expect(page).not.toContain("<script");
  });

  it("puts the heading's own link first", () => {
    const withLink = drawnMenu(
      [
        {
          label: "Visit",
          link: { type: "page", pageId: PAGE },
          children: [{ label: "A lantern", link: { type: "record", recordId: SHOWN } }],
        },
      ],
      records,
      addresses,
    );
    const drawn = layout(
      { ...look, menus: { main: withLink, footer: [] } },
      { title: "Home", main: html`<p>Welcome</p>` },
    ).toString();
    const sub = drawn.slice(drawn.indexOf('<ul class="sub-menu">'));
    expect(sub.indexOf(">Visit</a>")).toBeGreaterThan(-1);
    expect(sub.indexOf(">Visit</a>")).toBeLessThan(sub.indexOf(">A lantern</a>"));
  });

  it("styles drop-downs in the site's stylesheet", () => {
    const css = siteCss(look);
    expect(css).toContain(".sub-menu");
    expect(css).toContain(".has-sub");
  });

  it("opens to the left at the screen's right edge, where the browser can (S-2600)", () => {
    const css = siteCss(look);
    const rule = /@supports \(anchor-scope:--a\)[^@]*@media \(min-width:48rem\)\{(.*?)\}\}\}/.exec(
      css,
    )?.[1];
    expect(rule).toContain("position-try-fallbacks:flip-inline");
    // A menu the builder scales, and one in a side header, keep opening under their heading.
    expect(rule).toContain(":where(:not(.bpb-has-transform *))");
    const side = siteCss({ ...look, header: { ...look.header, style: "sidebar" } });
    expect(side).not.toContain("position-try-fallbacks");
  });

  it("draws no triangle on a drop-down, or on anything else that opens (S-983)", () => {
    const css = siteCss(look);
    expect(css).toContain("summary{list-style:none}");
    expect(css).toContain("summary::-webkit-details-marker{display:none}");
    expect(css).toContain('summary::marker{content:""}');
    // Its words still look like something to press.
    expect(css).toMatch(/\.site-nav summary\{[^}]*text-decoration:underline/);
    expect(css).toMatch(/\.advanced-search[^{]*summary,\.fa-title\{text-decoration:underline/);
  });
});
