// The header's picture on the public pages (T-206b): the falling icons, as
// before, for a site that chose nothing; else what it chose, sized and
// placed by the stylesheet, with nothing inline.
import { loadArtifactIconDrawings, type HeaderPicture } from "@oculus/core";
import { HEADER_PICTURE_HEIGHTS } from "@oculus/core/site-checks";
import { beforeAll, describe, expect, it } from "vitest";
import { html } from "./pages.js";
import { DEFAULT_LOOK, HEADER_BAND_HEIGHTS, layout, siteCss, type Look } from "./public-pages.js";

const MEDIA = "0b6e4a8e-6f1d-4c3a-9b2e-1d5f7a9c3e21";
const plain: Look = { ...DEFAULT_LOOK, siteName: "Invented Archive", logo: undefined };
const lookWith = (picture: HeaderPicture, served = true): Look => ({
  ...plain,
  headerFooter: {
    header: [],
    footer: [],
    picture,
    ...(served
      ? {
          pictures: {
            images: new Map(),
            media: new Map([[MEDIA, { mediaId: MEDIA, version: 3, width: 1200, height: 300 }]]),
          },
        }
      : {}),
  },
});
const draw = (look: Look) => layout(look, { title: "About", main: html`<p>x</p>` }).toString();
const band = (out: string) => out.indexOf('<div class="home-banner');

describe("the header's picture on the public pages (T-206b)", () => {
  beforeAll(async () => {
    await loadArtifactIconDrawings();
  });

  it("stays the falling icons, page and stylesheet alike, until a site chooses", () => {
    const chosen = lookWith({ kind: "icons" });
    expect(draw({ ...plain, headerFooter: { header: [], footer: [] } })).toBe(draw(plain));
    expect(siteCss({ ...plain, headerFooter: { header: [], footer: [] } })).toBe(siteCss(plain));
    expect(draw(chosen).replace(/site\.css\?v=\w+/, "")).toBe(
      draw(plain).replace(/site\.css\?v=\w+/, ""),
    );
    const { usual, phone } = HEADER_PICTURE_HEIGHTS;
    expect(HEADER_BAND_HEIGHTS).toEqual({ usual, phone });
  });

  it("is sized for computers and phones, and still stands still with reduced motion", () => {
    const css = siteCss(lookWith({ kind: "icons", height: 240, phoneHeight: 60, width: "page" }));
    expect(css).toContain(
      ".home-banner{height:240px;max-width:62rem;margin-left:auto;margin-right:auto}",
    );
    expect(css).toContain("@media (max-width:47.99rem){.home-banner{height:60px}}");
    expect(css).toContain("@media (prefers-reduced-motion:reduce)");
  });

  it("can be a color of the theme, or nothing", () => {
    const color = lookWith({ kind: "color", color: "accent" });
    expect(draw(color)).toContain('<div class="home-banner" aria-hidden="true"></div>');
    expect(siteCss(color)).toContain(`;background:${plain.colors.accent}`);
    expect(band(draw(lookWith({ kind: "none" })))).toBe(-1);
  });

  it("can be one of the site's images, described or decoration, and is left out while it can't be served", () => {
    const described = { kind: "image", mediaId: MEDIA, description: 'The "depot" <1910>' } as const;
    const out = draw(lookWith(described));
    expect(out).toContain(`src="/site/media/${MEDIA}?v=3"`);
    expect(out).toContain('alt="The &quot;depot&quot; &lt;1910&gt;"');
    expect(out).not.toMatch(/\sstyle=/);
    const decoration = draw(lookWith({ kind: "image", mediaId: MEDIA, decorative: true }));
    expect(decoration).toMatch(/src="\/site\/media\/[^"]+"\s+alt=""/);
    expect(band(draw(lookWith(described, false)))).toBe(-1);
  });

  it("goes above, below or behind the header, whose words keep the header's own ground", () => {
    const header = (out: string) => out.indexOf('<header class="site-header"');
    const above = draw(lookWith({ kind: "icons", place: "above" }));
    expect(band(above)).toBeLessThan(header(above));
    const below = draw(lookWith({ kind: "icons", place: "below" }));
    expect(band(below)).toBeGreaterThan(header(below));
    expect(band(below)).toBeLessThan(below.indexOf('<main id="main"'));
    const behind = lookWith({ kind: "icons", place: "behind", height: 200 });
    expect(draw(behind)).toMatch(/<body class="header-\w+ picture-behind">/);
    expect(siteCss(behind)).toContain(`>:not(.menu-toggle,.bpb),`);
    // Beside a sidebar header there is only above.
    const side = { ...behind, header: { ...behind.header, style: "sidebar" as const } };
    expect(draw(side)).toContain('<body class="header-sidebar">');
  });
});

describe("the home page's own picture (T-209a)", () => {
  const tall = { kind: "color", color: "accent", height: 320, place: "behind" } as const;
  const look: Look = {
    ...plain,
    headerFooter: { header: [], footer: [], picture: { kind: "none" }, homePicture: tall },
  };
  const home: Look = { ...look, onHome: true };

  it("is there alone, and every other page has the header's usual one", () => {
    expect(band(draw(look))).toBe(-1);
    expect(draw(look)).not.toMatch(/on-home|picture-behind/);
    expect(draw(home)).toContain('<div class="home-banner" aria-hidden="true"></div>');
    expect(draw(home)).toMatch(/<body class="header-\w+ picture-behind on-home">/);
    // The menu is in both.
    for (const each of [look, home]) expect(draw(each)).toContain('class="menu-toggle"');
  });

  it("is sized for itself, in the one stylesheet every page has", () => {
    const css = siteCss(look);
    expect(siteCss(home)).toBe(css);
    expect(css).toContain("body.on-home .home-banner{height:320px");
    expect(css).toContain("body.on-home.picture-behind .site-header{background:none");
    const both = siteCss({
      ...look,
      headerFooter: { ...look.headerFooter, picture: { kind: "icons", height: 60 } } as never,
    });
    expect(both).toContain("body:not(.on-home) .home-banner{height:60px}");
  });

  it("changes nothing on a home page of a site that has none of its own", () => {
    const usual = lookWith({ kind: "color", color: "accent" });
    expect(draw({ ...usual, onHome: true })).toBe(draw(usual));
    expect(siteCss(usual)).not.toContain("on-home");
  });
});

describe("a menu that stays in view (T-209a)", () => {
  const blocks = [{ type: "text", paragraphs: ["Since 1909"] }] as const;
  const look = (sticky: boolean): Look => ({
    ...plain,
    headerFooter: { header: blocks, footer: [], ...(sticky ? { sticky: true as const } : {}) },
  });

  it("is a part of its own in the header, with the name; the rest scrolls away", () => {
    const out = draw(look(true));
    const bar = out.indexOf('<div class="site-header stay-bar">');
    expect(out.indexOf('<header class="header-stays" role="banner">')).toBeLessThan(bar);
    expect(bar).toBeGreaterThan(0);
    expect(bar).toBeLessThan(out.indexOf('id="menu-toggle"'));
    expect(out.indexOf("Since 1909")).toBeGreaterThan(out.indexOf("</nav>"));
    expect(out.match(/id="menu-toggle"/g)).toHaveLength(1);
    expect(out.match(/role="banner"/g)).toHaveLength(1);
    expect(out).not.toMatch(/<script|\sstyle=/);
    expect(draw(look(false))).not.toMatch(/stay/);
  });

  it("leaves room for what has the focus, and stays only where there is room to read", () => {
    const css = siteCss(look(true));
    expect(css).toContain("html{scroll-padding-top:10rem}");
    expect(css).toContain("@media screen and (min-height:30rem)");
    // On a phone the bar is never higher than what is kept clear for it.
    expect(css).toContain("html{scroll-padding-top:40vh}");
    expect(css).toMatch(/\.stay-bar\{max-height:40vh;overflow-y:auto\}/);
    // `:has` is in rules of its own, so a browser without it still has the usual bar.
    expect(css).not.toMatch(/stay-bar,[^{]*:has\(/);
    expect(siteCss(look(false))).not.toMatch(/scroll-padding|stay-bar/);
    // A picture behind a header built in rows shows around all but the menu's row.
    expect(css).toContain(":where(body:not(.picture-behind) :is(.header-stays>.bpb>*,");
  });
});
