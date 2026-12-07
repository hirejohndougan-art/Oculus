import { STARTER_THEMES, THEME_HEADER_STYLES } from "@oculus/core";
import { describe, expect, it } from "vitest";
import { themePreviewSvg } from "./theme-preview.js";

describe("a theme's preview picture (John, 2026-12-07)", () => {
  const base = STARTER_THEMES[0];
  if (base === undefined) throw new Error("no starter themes");

  it("draws a page in the theme's own colours, for every starter", () => {
    for (const theme of STARTER_THEMES) {
      const svg = themePreviewSvg(theme);
      expect(svg.startsWith("<svg ")).toBe(true);
      expect(svg).toContain(`fill="${theme.colors.page}"`);
      expect(svg).toContain(`fill="${theme.colors.accent}"`);
      expect(svg).toContain(`fill="${theme.colors.footerBackground}"`);
      // Nothing that runs or loads anything.
      expect(svg).not.toMatch(/<script|<image|<foreignObject|href=|url\(|on[a-z]+=/i);
    }
  });

  it("follows the header style", () => {
    const header = (style: (typeof THEME_HEADER_STYLES)[number]) =>
      themePreviewSvg({ ...base, header: { ...base.header, style } });
    const fill = `fill="${base.colors.headerBackground}"`;
    expect(header("bar")).toContain(`<rect x="0" y="0" width="320" height="32" rx="0" ${fill}/>`);
    expect(header("centered")).toContain(
      `<rect x="0" y="0" width="320" height="50" rx="0" ${fill}/>`,
    );
    expect(header("sidebar")).toContain(
      `<rect x="0" y="0" width="78" height="200" rx="0" ${fill}/>`,
    );
    expect(header("plain")).not.toContain(`<rect x="0" y="0" width="320" height="32"`);
  });

  it("writes font names as escaped attribute values", () => {
    const svg = themePreviewSvg(base);
    expect(svg).not.toMatch(/font-family="[^"]*"[^ />]/);
    expect(svg).toContain("&quot;");
  });
});
