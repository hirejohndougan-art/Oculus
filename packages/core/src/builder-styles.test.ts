// A builder page's stylesheet (T-131d, D-247): written from checked data
// only, desktop first with the tablet's and phone's values in media
// queries, and hiding per device. Every name here is invented.
import { describe, expect, it } from "vitest";
import { checkLayout, type PageLayout } from "./builder-layout.js";
import { layoutCss, styleDeclarations, type StyleTheme } from "./builder-styles.js";
import type { Issue } from "./issues.js";
import { checkBlock } from "./site-pages.js";
import { STARTER_THEMES } from "./starter-themes.js";

const starter = STARTER_THEMES[0];
if (starter === undefined) throw new Error("no starter theme");
const theme: StyleTheme = {
  colors: starter.colors,
  fontStack: (role) => (role === "mono" ? "ui-monospace, monospace" : '"Lora", Georgia, serif'),
  spacing: 1,
  corner: 6,
  borderWidth: 2,
};

function layout(input: unknown): PageLayout {
  const issues: Issue[] = [];
  const out = checkLayout(input, [], issues, checkBlock);
  if (out === undefined) throw new Error(JSON.stringify(issues));
  return out;
}

const page = layout({
  sections: [
    {
      id: "sec001",
      kind: "section",
      style: { desktop: { background: "surface", paddingTop: "6" }, hide: ["phone"] },
      children: [
        {
          id: "col001",
          kind: "column",
          span: { desktop: 8, tablet: 6 },
          children: [
            {
              id: "box001",
              kind: "box",
              flow: { desktop: "grid", phone: "column" },
              gridColumns: { desktop: 3, tablet: 2 },
              gap: "2",
              justify: "between",
              children: [
                {
                  id: "wid001",
                  kind: "widget",
                  widget: "heading",
                  settings: { level: 2, text: "Hours" },
                  style: {
                    desktop: { color: "accent", size: "2xl", align: "center", width: "text" },
                    phone: { size: "xl", color: "#1f4d3f" },
                  },
                },
              ],
            },
          ],
        },
        { id: "col002", kind: "column", span: { desktop: 4 }, children: [] },
      ],
    },
  ],
});

describe("a builder page's stylesheet", () => {
  const css = layoutCss(page, theme);

  it("draws sections as twelve-column grids and columns by their spans per device", () => {
    expect(css).toContain(".bl-sec001{display:grid;grid-template-columns:repeat(12,minmax(0,1fr))");
    expect(css).toContain(".bl-col001{grid-column:span 8;min-width:0}");
    expect(css).toMatch(/@media \(max-width:63\.99rem\)\{[^@]*\.bl-col001\{grid-column:span 6\}/);
    expect(css).toMatch(/@media \(max-width:47\.99rem\)\{[^@]*\.bl-col001\{grid-column:span 12\}/);
  });

  it("lays boxes out as grids, rows or columns per device", () => {
    expect(css).toContain(
      ".bl-box001{display:grid;grid-template-columns:repeat(3,minmax(0,1fr));gap:0.5rem;justify-content:space-between}",
    );
    expect(css).toMatch(/max-width:63\.99rem\)\{[^@]*\.bl-box001\{grid-template-columns:repeat\(2/);
    expect(css).toMatch(
      /max-width:47\.99rem\)\{[^@]*\.bl-box001\{display:flex;flex-direction:column\}/,
    );
  });

  it("writes the theme's values for tokens and checked custom values as they are", () => {
    expect(css).toContain(
      `.bl-wid001{color:${starter.colors.accent.toLowerCase()};font-size:2rem;text-align:center;max-width:44rem;margin-inline:auto}`,
    );
    expect(css).toContain(".bl-wid001 h2,.bl-wid001 h3{color:");
    expect(css).toMatch(
      /max-width:47\.99rem\)\{[^@]*\.bl-wid001\{color:#1f4d3f;font-size:1\.5rem\}/,
    );
    expect(css).toContain(`.bl-sec001{display:grid`);
    expect(css).toContain(
      `background-color:${starter.colors.surface.toLowerCase()};padding-top:2rem`,
    );
  });

  it("hides a node on the devices it lists, over each device's whole range", () => {
    expect(css).toContain("@media (max-width:47.99rem){.bl-sec001{display:none}}");
  });

  it("writes nothing a person typed, and refuses theme values that aren't what they should be", () => {
    expect(css).not.toContain("Hours");
    expect(() =>
      layoutCss(page, { ...theme, colors: { ...theme.colors, accent: "red;}" } }),
    ).toThrow();
    expect(() =>
      styleDeclarations({ font: "body" }, { ...theme, fontStack: () => "x;}body{" }),
    ).toThrow();
  });

  it("writes every style key", () => {
    expect(
      styleDeclarations(
        {
          font: "mono",
          weight: "bold",
          paddingStart: "3",
          paddingEnd: "12px",
          paddingBottom: "1",
          marginTop: "0",
          marginBottom: "8",
          corner: "theme",
          border: "theme",
          minHeight: "tall",
          width: "full",
        },
        { ...theme, spacing: 0.75 },
      ),
    ).toEqual([
      "font-family:ui-monospace, monospace",
      "font-weight:700",
      "padding-inline-end:12px",
      "padding-bottom:0.188rem",
      "padding-inline-start:0.563rem",
      "margin-top:0rem",
      "margin-bottom:3rem",
      "max-width:none",
      "border-radius:6px",
      `border:2px solid ${starter.colors.border.toLowerCase()}`,
      "min-height:36rem",
    ]);
  });
});
