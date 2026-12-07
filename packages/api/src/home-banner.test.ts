import { isArtifactIconId } from "@oculus/core";
import { describe, expect, it } from "vitest";
import { HOME_BANNER_ICONS, homeBannerCss, homeBannerIcons } from "./home-banner.js";
import { DEFAULT_LOOK, defaultHomePage, layout, siteCss, type Look } from "./public-pages.js";
import { html } from "./pages.js";

describe("the home page's banner of falling icons (John, 2026-12-07)", () => {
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

  it("is drawn above the header on the home page only, hidden from screen readers, no inline styles", () => {
    const look: Look = { ...DEFAULT_LOOK, siteName: "Invented Archive", logo: undefined };
    const home = defaultHomePage(look).body;
    const banner = home.indexOf('<div class="home-banner" aria-hidden="true">');
    expect(banner).toBeGreaterThan(0);
    expect(banner).toBeLessThan(home.indexOf('<header class="site-header"'));
    expect((home.match(/<svg /g) ?? []).length).toBeGreaterThanOrEqual(HOME_BANNER_ICONS);
    expect(home).not.toMatch(/\sstyle=/);
    const other = layout(look, { title: "About", main: html`<p>x</p>` }).toString();
    expect(other).not.toContain("home-banner");
    expect(siteCss(look)).toContain(".home-banner{");
  });
});
