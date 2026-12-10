import { isArtifactIconId, loadArtifactIconDrawings } from "@oculus/core";
import { beforeAll, describe, expect, it } from "vitest";
import {
  DEFAULT_LOOK,
  HOME_BANNER_ICONS,
  defaultHomePage,
  homeBannerCss,
  homeBannerIcons,
  layout,
  siteCss,
  type Look,
} from "./public-pages.js";
import { html } from "./pages.js";

describe("the home page's banner of falling icons (John, 2026-12-07)", () => {
  beforeAll(async () => {
    // The home page's handler loads the drawings (S-243); these tests call the page directly.
    await loadArtifactIconDrawings();
  });

  it("chooses real drawings, a different set from day to day", () => {
    const today = homeBannerIcons(20_000);
    expect(today).toHaveLength(HOME_BANNER_ICONS);
    expect(today.every(isArtifactIconId)).toBe(true);
    expect(homeBannerIcons(20_001)).not.toEqual(today);
  });

  it("places every icon in the stylesheet, and stays still with reduce motion", () => {
    const css = homeBannerCss();
    expect(css).toContain(`.home-banner>span:nth-child(${String(HOME_BANNER_ICONS)}){`);
    expect(css).toContain("@media (prefers-reduced-motion:reduce)");
    expect(css).toContain("@keyframes home-fall");
  });

  it("is drawn above the header on every page, hidden from screen readers, no inline styles", () => {
    const look: Look = { ...DEFAULT_LOOK, siteName: "Invented Archive", logo: undefined };
    const home = defaultHomePage(look).body;
    const banner = home.indexOf('<div class="home-banner" aria-hidden="true">');
    expect(banner).toBeGreaterThan(0);
    expect(banner).toBeLessThan(home.indexOf('<header class="site-header"'));
    expect((home.match(/<svg /g) ?? []).length).toBeGreaterThanOrEqual(HOME_BANNER_ICONS);
    expect(home).not.toMatch(/\sstyle=/);
    const other = layout(look, { title: "About", main: html`<p>x</p>` }).toString();
    // Every page since 2026-12-10 (John), unless a page asks for none.
    expect(other).toContain('<div class="home-banner" aria-hidden="true">');
    expect(
      layout(look, { title: "About", main: html`<p>x</p>`, banner: false }).toString(),
    ).not.toContain("home-banner");
    expect(siteCss(look)).toContain(".home-banner{");
  });

  it("has a phone menu: a Menu button before the main menu, folded below 48rem (S-437)", () => {
    const look: Look = { ...DEFAULT_LOOK, siteName: "Invented Archive", logo: undefined };
    const page = layout(look, { title: "About", main: html`<p>x</p>` }).toString();
    const toggle = page.indexOf('<input type="checkbox" id="menu-toggle" class="menu-toggle" />');
    expect(toggle).toBeGreaterThan(0);
    expect(page.indexOf('for="menu-toggle"')).toBeGreaterThan(toggle);
    expect(page.indexOf('aria-label="Main"')).toBeGreaterThan(toggle);
    expect(page).toContain("<span>Menu</span>");
    const css = siteCss(look);
    expect(css).toContain(".menu-toggle:checked~.site-nav{display:block}");
    expect(css).toContain(".menu-toggle,.menu-button{display:none}");
  });
});
