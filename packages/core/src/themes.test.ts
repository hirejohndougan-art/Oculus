// Themes are data only (T-077, D-132): the format, the install check and
// the WCAG contrast it runs. Colours from the design notes' Reading Room
// (design/public-site-themes, tools/theme-generator/themes.py).
import { describe, expect, it } from "vitest";
import {
  contrastReport,
  effectiveTheme,
  validateThemeAdjustments,
  MAX_THEME_FILE_LENGTH,
  PAGE_TEMPLATES,
  THEME_COLOR_ROLES,
  THEME_CONTRAST_PAIRS,
  contrastProblems,
  contrastRatio,
  parseTheme,
  relativeLuminance,
  validateTheme,
  type Theme,
} from "./themes.js";
import type { Validated } from "./issues.js";

/** A whole, valid theme; `over` replaces top-level sections. */
function theme(over: Record<string, unknown> = {}): Record<string, unknown> {
  return {
    format: "oculus-theme",
    formatVersion: 1,
    key: "reading-room",
    name: "Reading Room",
    version: "1.0.0",
    description: "The archive's default: calm grey, an orange accent, clear type.",
    license: "MIT",
    colors: {
      page: "#e5e9ef",
      surface: "#ffffff",
      text: "#3a3a3a",
      heading: "#111111",
      muted: "#4a5056",
      accent: "#f0792d",
      onAccent: "#1a1a1a",
      highlight: "#8a4310",
      link: "#1d4f73",
      border: "#d7dce2",
      inputBorder: "#767f88",
      inputBackground: "#ffffff",
      headerBackground: "#3c3c3c",
      headerText: "#ffffff",
      headerTitle: "#ffffff",
      footerBackground: "#3c3c3c",
      footerText: "#c9cdd1",
      placeholderBackground: "#c9d0d8",
      placeholderText: "#3c434b",
    },
    fonts: { heading: "roboto", body: "open-sans", mono: "system-mono" },
    text: { baseSize: 16, headingWeight: 700, headingCase: "none", navigationCase: "none" },
    shape: { corner: 6, borderWidth: 1, shadow: "none", spacing: "regular" },
    header: { style: "bar", rule: "none" },
    footer: { rule: "none" },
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
    ...over,
  };
}

function codes(result: Validated<unknown>): string[] {
  return result.ok ? [] : result.issues.map((i) => `${i.path.join(".")}:${i.code}`);
}

describe("WCAG contrast (2.2, relative luminance)", () => {
  it("matches the definition's known values", () => {
    expect(relativeLuminance("#000000")).toBe(0);
    expect(relativeLuminance("#ffffff")).toBeCloseTo(1, 12);
    expect(contrastRatio("#000000", "#ffffff")).toBeCloseTo(21, 10);
    expect(contrastRatio("#ffffff", "#000000")).toBeCloseTo(21, 10);
    expect(contrastRatio("#777777", "#777777")).toBe(1);
    // Well-known pairs: #767676 is the lightest grey passing 4.5:1 on white.
    expect(contrastRatio("#767676", "#ffffff")).toBeGreaterThanOrEqual(4.5);
    expect(contrastRatio("#777777", "#ffffff")).toBeLessThan(4.5);
    expect(contrastRatio("#0000ff", "#ffffff")).toBeCloseTo(8.59, 2);
  });

  it("refuses anything but #rrggbb", () => {
    for (const bad of ["#fff", "red", "#GGGGGG", "#ffffff00", "rgb(0,0,0)"]) {
      expect(() => relativeLuminance(bad), bad).toThrow(RangeError);
    }
  });
});

describe("validateTheme (T-077, D-132)", () => {
  it("accepts a whole theme and returns a frozen copy, not the caller's object", () => {
    const input = theme();
    const result = validateTheme(input);
    if (!result.ok) throw new Error(JSON.stringify(result.issues));
    const value: Theme = result.value;
    expect(value).toEqual(input);
    expect(value).not.toBe(input);
    expect(Object.isFrozen(value.colors)).toBe(true);
    expect(Object.keys(value.layouts).sort()).toEqual([...PAGE_TEMPLATES].sort());
  });

  it("refuses another kind of file and a newer format with that one reason", () => {
    expect(codes(validateTheme(theme({ format: "something-else" })))).toEqual([
      "format:not_a_theme",
    ]);
    expect(codes(validateTheme(theme({ formatVersion: 2 })))).toEqual([
      "formatVersion:newer_format",
    ]);
    expect(codes(validateTheme(theme({ formatVersion: 0 })))).toEqual([
      "formatVersion:invalid_format_version",
    ]);
    expect(codes(validateTheme([]))).toEqual([":not_an_object"]);
    expect(codes(validateTheme("theme"))).toEqual([":not_an_object"]);
  });

  it("holds nothing that could run or be fetched: no CSS, markup, URLs or font files", () => {
    // Keys it doesn't know are refused, never ignored.
    expect(
      codes(validateTheme(theme({ css: "body { background: url(https://x.example/) }" }))),
    ).toEqual(["css:unknown_key"]);
    expect(codes(validateTheme(theme({ script: "alert(1)" })))).toEqual(["script:unknown_key"]);
    const base = theme();
    const colors = { ...(base.colors as object), page: "url(https://tracker.example/p.png)" };
    expect(codes(validateTheme(theme({ colors })))).toContain("colors.page:invalid_color");
    const injected = { ...(base.colors as object), text: "#000000; background: url(x)" };
    expect(codes(validateTheme(theme({ colors: injected })))).toContain(
      "colors.text:invalid_color",
    );
    expect(
      codes(validateTheme(theme({ colors: { ...(base.colors as object), logo: "#000000" } }))),
    ).toEqual(["colors.logo:unknown_key"]);
    expect(
      codes(
        validateTheme(
          theme({
            fonts: {
              heading: "https://fonts.example/a.woff2",
              body: "open-sans",
              mono: "system-mono",
            },
          }),
        ),
      ),
    ).toEqual(["fonts.heading:not_a_choice"]);
    expect(codes(validateTheme(theme({ name: "<script>alert(1)</script>" })))).toEqual([
      "name:invalid_text",
    ]);
    expect(codes(validateTheme(theme({ description: "Line one‮evil" })))).toEqual([
      "description:bad_characters",
    ]);
    expect(codes(validateTheme(theme({ key: "../etc" })))).toEqual(["key:invalid_key"]);
  });

  it("takes every setting only from its list, and needs every section and colour", () => {
    const base = theme();
    expect(
      codes(
        validateTheme(
          theme({
            text: {
              baseSize: 15,
              headingWeight: 650,
              headingCase: "lower",
              navigationCase: "none",
            },
            shape: { corner: 6.5, borderWidth: 0, shadow: "glow", spacing: "regular" },
            header: { style: "marquee", rule: "none" },
            layouts: { ...(base.layouts as object), item: "carousel" },
            license: "GPL-3.0",
            version: "1.0",
          }),
        ),
      ).sort(),
    ).toEqual(
      [
        "text.baseSize:out_of_range",
        "text.headingWeight:not_a_choice",
        "text.headingCase:not_a_choice",
        "shape.corner:out_of_range",
        "shape.borderWidth:out_of_range",
        "shape.shadow:not_a_choice",
        "header.style:not_a_choice",
        "layouts.item:not_a_choice",
        "license:not_a_choice",
        "version:invalid_version",
      ].sort(),
    );
    const noFooter = theme();
    delete noFooter.footer;
    expect(codes(validateTheme(noFooter))).toEqual(["footer:missing_section"]);
    const noLink: Record<string, string> = { ...(base.colors as Record<string, string>) };
    delete noLink.link;
    expect(codes(validateTheme(theme({ colors: noLink })))).toEqual(["colors.link:invalid_color"]);
    // Uppercase hex is refused rather than changed silently.
    expect(
      codes(validateTheme(theme({ colors: { ...(base.colors as object), surface: "#FFFFFF" } }))),
    ).toEqual(["colors.surface:invalid_color"]);
    expect(THEME_COLOR_ROLES).toHaveLength(19);
  });

  it("refuses text too faint to read on what it's drawn on, naming the pair and the ratio", () => {
    const base = theme().colors as Record<string, string>;
    // The design notes' deliberately failing pale link colour.
    const result = validateTheme(theme({ colors: { ...base, link: "#7fa6c4" } }));
    expect(codes(result)).toEqual(["colors.link:low_contrast", "colors.link:low_contrast"]);
    if (result.ok) throw new Error("accepted");
    expect(result.issues[0]?.message).toMatch(
      /"link" \(#7fa6c4\) on "page" \(#e5e9ef\) has a contrast of 2\.\d\d:1; it needs at least 4\.5:1/,
    );
    // An input border needs only 3:1 (WCAG 1.4.11), on every ground a box is
    // drawn on: the box's own background, a panel and the page itself
    // (T-077a). #a0a7ae (2.43:1 on white) fails on all three.
    expect(codes(validateTheme(theme({ colors: { ...base, inputBorder: "#a0a7ae" } })))).toEqual([
      "colors.inputBorder:low_contrast",
      "colors.inputBorder:low_contrast",
      "colors.inputBorder:low_contrast",
    ]);
    // The design guide's #8b939c passes on white (3.11:1) but not on its own
    // page grey (2.57:1), where a search box stands: refused, naming the pair.
    const guide = validateTheme(theme({ colors: { ...base, inputBorder: "#8b939c" } }));
    expect(codes(guide)).toEqual(["colors.inputBorder:low_contrast"]);
    if (guide.ok) throw new Error("accepted");
    expect(guide.issues[0]?.message).toMatch(
      /"inputBorder" \(#8b939c\) on "page" \(#e5e9ef\) has a contrast of 2\.5\d:1; it needs at least 3:1/,
    );
    // A problem box's edge (the highlight) is checked on the box's own background.
    expect(
      codes(
        validateTheme(theme({ colors: { ...base, inputBackground: "#8a5a3a", text: "#ffffff" } })),
      ),
    ).toContain("colors.highlight:low_contrast");
    // The accent needs no contrast with the page: no ring is drawn in it (T-077a).
    expect(validateTheme(theme({ colors: { ...base, accent: "#f0c05a" } })).ok).toBe(true);
    expect(
      THEME_CONTRAST_PAIRS.filter((p) => p.foreground === "accent" || p.background === "accent"),
    ).toEqual([{ foreground: "onAccent", background: "accent", minimum: 4.5 }]);
    expect(codes(validateTheme(theme({ colors: { ...base, onAccent: "#ffffff" } })))).toEqual([
      "colors.onAccent:low_contrast",
    ]);
    // Every pair just at the line passes: #767676 on white is 4.54:1.
    expect(
      validateTheme(theme({ colors: { ...base, page: "#ffffff", muted: "#767676" } })).ok,
    ).toBe(true);
  });

  it("reads a theme file's JSON text within its size limit", () => {
    expect(parseTheme(JSON.stringify(theme())).ok).toBe(true);
    expect(codes(parseTheme("{"))).toEqual([":not_json"]);
    expect(codes(parseTheme(42))).toEqual([":not_text"]);
    expect(codes(parseTheme(" ".repeat(MAX_THEME_FILE_LENGTH + 1)))).toEqual([":too_large"]);
    // Prototype keys never reach the copy.
    const proto = codes(
      parseTheme(JSON.stringify(theme()).replace('"key":', '"__proto__":{"x":1},"key":')),
    );
    expect(proto.length).toBeGreaterThan(0);
    expect(proto.every((c) => c.startsWith("__proto__:"))).toBe(true);
  });

  it("never throws on hostile input", () => {
    const hostile: unknown[] = [
      null,
      undefined,
      new Proxy(
        {},
        {
          get: () => {
            throw new Error("boom");
          },
          ownKeys: () => {
            throw new Error("boom");
          },
        },
      ),
      Object.create({ format: "oculus-theme" }),
      {
        format: "oculus-theme",
        formatVersion: 1,
        colors: {
          get page() {
            throw new Error("x");
          },
        },
      },
    ];
    for (const value of hostile) expect(() => validateTheme(value)).not.toThrow();
  });
});

describe("a site's adjustments (T-079a, D-135)", () => {
  const base = (): Theme => {
    const result = validateTheme(theme());
    if (!result.ok) throw new Error("fixture");
    return result.value;
  };

  it("take only colours and fonts the format names, each from its list", () => {
    expect(validateThemeAdjustments({}).ok).toBe(true);
    expect(
      validateThemeAdjustments({ colors: { link: "#0b3d5c" }, fonts: { body: "roboto" } }).ok,
    ).toBe(true);
    const bad = validateThemeAdjustments({
      colors: { link: "blue", logo: "#000000" },
      fonts: { body: "https://fonts.example/a.woff2" },
      css: "x",
    });
    expect(codes(bad).sort()).toEqual(
      [
        "colors.link:invalid_color",
        "colors.logo:unknown_key",
        "fonts.body:not_a_choice",
        "css:unknown_key",
      ].sort(),
    );
    expect(codes(validateThemeAdjustments([]))).toEqual([":not_an_object"]);
    expect(codes(validateThemeAdjustments({ colors: [] }))).toEqual(["colors:not_an_object"]);
  });

  it("go over the theme's own, which stays as it is", () => {
    const t = base();
    const effective = effectiveTheme(t, { colors: { link: "#0b3d5c" }, fonts: { mono: "roboto" } });
    expect(effective.colors.link).toBe("#0b3d5c");
    expect(effective.colors.text).toBe(t.colors.text);
    expect(effective.fonts).toEqual({ heading: "roboto", body: "open-sans", mono: "roboto" });
    expect(t.colors.link).toBe("#1d4f73");
  });

  it("may change every colour, font and layout there is at once (S-1920)", () => {
    const { colors, fonts, layouts } = base();
    const all = validateThemeAdjustments({ colors, fonts, layouts });
    expect(codes(all)).toEqual([]);
    expect(all).toEqual({ ok: true, value: { colors, fonts, layouts } });
  });

  it("choose a page template's layout among its choices (T-084e)", () => {
    const t = base();
    expect(validateThemeAdjustments({ layouts: { item: "stack", collection: "grid" } }).ok).toBe(
      true,
    );
    const bad = validateThemeAdjustments({
      layouts: { item: "carousel", password: "fancy", homepage: "side", search: 3 },
    });
    expect(codes(bad).sort()).toEqual(
      [
        "layouts.item:not_a_choice",
        "layouts.password:not_a_choice",
        "layouts.homepage:unknown_key",
        "layouts.search:not_a_choice",
      ].sort(),
    );
    expect(codes(validateThemeAdjustments({ layouts: "grid" }))).toEqual(["layouts:not_an_object"]);
    const effective = effectiveTheme(t, { layouts: { item: "stack" } });
    expect(effective.layouts.item).toBe("stack");
    expect(effective.layouts.collection).toBe(t.layouts.collection);
    expect(t.layouts.item).toBe("side");
  });

  it("are reported as problems under the line and warnings close to it", () => {
    const t = base();
    const fine = contrastReport(t.colors);
    expect(fine.problems).toEqual([]);
    const close = contrastReport(effectiveTheme(t, { colors: { muted: "#686868" } }).colors);
    expect(close.problems).toEqual([]);
    expect(close.warnings.map((f) => `${f.foreground}/${f.background}`)).toContain("muted/page");
    const low = contrastReport(effectiveTheme(t, { colors: { muted: "#9a9a9a" } }).colors);
    expect(low.problems.map((f) => `${f.foreground}/${f.background}`).sort()).toEqual([
      "muted/page",
      "muted/surface",
    ]);
    // An input border between 3:1 and 3.3:1 warns; under 3:1 fails. The
    // design guide's #8b939c warns on white and fails on the page grey (T-077a).
    const border = contrastReport(effectiveTheme(t, { colors: { inputBorder: "#8b939c" } }).colors);
    expect(border.problems.map((f) => `${f.foreground}/${f.background}`)).toEqual([
      "inputBorder/page",
    ]);
    expect(border.warnings.map((f) => `${f.foreground}/${f.background}`)).toContain(
      "inputBorder/surface",
    );
  });
});

describe("review fixes (Stage 2, W9)", () => {
  it("keeps an unknown key out of the message, in the path only", () => {
    const result = validateTheme({ ...theme(), "a\u2028<b>x</b>": 1 });
    expect(result.ok).toBe(false);
    if (result.ok) return;
    const unknown = result.issues.find((i) => i.code === "unknown_key");
    expect(unknown?.path).toEqual(["a\u2028<b>x</b>"]);
    expect(unknown?.message).not.toContain("<b>");
    expect(unknown?.message).not.toContain("\u2028");
  });

  it("calls only a whole, larger formatVersion newer", () => {
    expect(codes(validateTheme({ ...theme(), formatVersion: 2 }))).toEqual([
      "formatVersion:newer_format",
    ]);
    for (const formatVersion of [1.5, 1e300, "2", -1]) {
      expect(codes(validateTheme({ ...theme(), formatVersion }))).toEqual([
        "formatVersion:invalid_format_version",
      ]);
    }
  });

  it("checks the header's text and title on the page's colour only for the plain header (S-117)", () => {
    // White header text on a white page: fine on a bar (its own colour), unreadable with no bar.
    const colors = {
      ...(theme().colors as Record<string, string>),
      page: "#ffffff",
      headerText: "#ffffff",
      headerTitle: "#ffffff",
    };
    expect(validateTheme(theme({ colors })).ok).toBe(true);
    expect(validateTheme(theme({ colors, header: { style: "centered", rule: "none" } })).ok).toBe(
      true,
    );
    expect(validateTheme(theme({ colors, header: { style: "sidebar", rule: "none" } })).ok).toBe(
      true,
    );
    expect(
      codes(validateTheme(theme({ colors, header: { style: "plain", rule: "none" } }))),
    ).toEqual(["colors.headerText:low_contrast", "colors.headerTitle:low_contrast"]);
    // Dark text on the page passes for the plain header.
    expect(
      validateTheme(
        theme({
          colors: { ...colors, headerText: "#1b1b1b", headerTitle: "#1b1b1b" },
          header: { style: "plain", rule: "none" },
        }),
      ).ok,
    ).toBe(true);
    // The report and the problems list take the style the same way.
    const all = colors as unknown as Parameters<typeof contrastReport>[0];
    expect(contrastReport(all).problems).toEqual([]);
    expect(contrastReport(all, "bar").problems).toEqual([]);
    expect(contrastReport(all, "plain").problems.map((p) => p.foreground)).toEqual([
      "headerText",
      "headerTitle",
    ]);
    expect(contrastProblems({ page: "#ffffff", headerText: "#ffffff" }, "plain")).toHaveLength(1);
    expect(contrastProblems({ page: "#ffffff", headerText: "#ffffff" })).toEqual([]);
  });

  it("checks contrast without throwing on colours not yet checked", () => {
    expect(contrastProblems({ text: "#FFF", page: "#ffffff" })).toEqual([]);
    expect(contrastProblems({ text: "#ffffff", page: "#ffffff" }).length).toBeGreaterThan(0);
  });
});
