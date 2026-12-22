import { describe, expect, it } from "vitest";
import { blueprintCss, blueprintCssParts } from "./css.js";
import { BLUEPRINT_ASSETS, blueprintBaseCss, blueprintThemeCss } from "./site-css.js";
import type { PageElement } from "./types.js";

const css = blueprintBaseCss({ asset: (name) => `/x/${name}.svg` });

describe("the stylesheets every builder page shares (T-199c)", () => {
  it("name only pictures there are, and nothing from another address", () => {
    const urls = [...css.matchAll(/url\("?([^")]+)"?\)/g)].map((m) => m[1] ?? "");
    expect(urls.length).toBeGreaterThan(10);
    for (const url of urls)
      expect(Object.hasOwn(BLUEPRINT_ASSETS, url.replace(/^\/x\/|\.svg$/g, ""))).toBe(true);
    expect(css).not.toMatch(/\{\{|data:|https?:|--bpb-c-primary/);
    for (const svg of Object.values(BLUEPRINT_ASSETS)) expect(svg).toMatch(/^<svg [\s\S]*<\/svg>$/);
  });

  it("balances every rule, and keeps the widgets' own", () => {
    expect(css.split("{").length).toBe(css.split("}").length);
    for (const c of ["bpb-heading", "bpb-bgroup__btn--outline", "bpb-icon-list", "bpb-search__row"])
      expect(css).toContain(`.${c}`);
  });

  it("fades only where motion is welcome, and hides by device only for visitors", () => {
    expect(css).toMatch(/prefers-reduced-motion:no-preference\)\{\.bpb-fade/);
    expect(css).toContain(".bpb-hidden-mobile{display:none!important}");
    expect(blueprintBaseCss({ asset: () => "", editor: true })).not.toContain("display:none!");
  });

  it("gives the theme as variables", () => {
    const fonts = { heading: "serif", body: "sans-serif", mono: "monospace" };
    const theme = blueprintThemeCss({
      colors: { accent: "#123456" },
      fonts,
      contentWidth: "62rem",
    });
    expect(theme).toContain("--bpb-c-accent:#123456;--bpb-f-heading-family:serif");
    expect(theme).toContain("--bpb-content-width:62rem");
  });

  it("gives the same rules element by element", () => {
    const site = { fontStack: () => "serif", pictureUrl: () => undefined, asset: () => "" };
    const heading = {
      id: "h1",
      elType: "widget",
      widgetType: "heading",
      settings: { align: "center", align_mobile: "left" },
    } as PageElement;
    const box = { id: "b1", elType: "container", settings: {}, elements: [heading] } as PageElement;
    const parts = blueprintCssParts([box], site);
    expect(parts.order).toEqual(["b1", "h1"]);
    expect(parts.els.h1?.mobile).toContain("text-align: left");
    expect(blueprintCss([box], site)).toContain(parts.els.h1?.desktop ?? "none");
  });
});
