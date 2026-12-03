import { describe, expect, it } from "vitest";
import {
  ARTIFACT_ICONS,
  FALLBACK_ARTIFACT_ICON,
  artifactIcon,
  artifactIconDataUrl,
  artifactIconFor,
  artifactIconSvg,
  isArtifactIconId,
} from "./artifact-icons.js";
import { ARTIFACT_ICON_DRAWINGS } from "./artifact-icons-data.js";

describe("artifact icons (T-119)", () => {
  it("has 1,100 icons with unique ids, 321 of them drawings of their own", () => {
    expect(ARTIFACT_ICONS).toHaveLength(1100);
    expect(new Set(ARTIFACT_ICONS.map((icon) => icon.id)).size).toBe(1100);
    expect(ARTIFACT_ICONS.filter((icon) => icon.palette === "")).toHaveLength(321);
    expect(Object.keys(ARTIFACT_ICON_DRAWINGS)).toHaveLength(321);
  });

  it("points every variation at a drawing that exists", () => {
    for (const icon of ARTIFACT_ICONS) {
      expect(ARTIFACT_ICON_DRAWINGS[icon.drawing], icon.id).toBeTypeOf("string");
    }
  });

  it("holds only shapes and colours: no scripts, links, styles, text or event handlers", () => {
    for (const [id, markup] of Object.entries(ARTIFACT_ICON_DRAWINGS)) {
      expect(markup, id).not.toMatch(/<\s*(script|style|a|text|foreignObject|image|use)\b/i);
      expect(markup, id).not.toMatch(/\son[a-z]+\s*=/i);
      expect(markup, id).not.toMatch(/href|url\(|javascript:/i);
      expect(markup, id).toMatch(/^<(rect|circle|path|line|polygon|g)\b/);
    }
  });

  it("draws a whole, hidden-from-screen-readers svg of the asked size", () => {
    const svg = artifactIconSvg("letter", 32);
    expect(svg).toMatch(
      /^<svg [^>]*viewBox="0 0 64 64" width="32" height="32" aria-hidden="true" focusable="false">/,
    );
    expect(svg.endsWith("</svg>")).toBe(true);
  });

  it("keeps a nonsense size within bounds", () => {
    expect(artifactIconSvg("letter", Number.NaN)).toContain('width="48"');
    expect(artifactIconSvg("letter", -4)).toContain('width="48"');
    expect(artifactIconSvg("letter", 100000)).toContain('width="48"');
  });

  it("paints a variation in its palette's colours", () => {
    const own = artifactIconSvg("letter");
    const teal = artifactIconSvg("letter-teal");
    expect(own).toContain("#1d3461");
    expect(teal).not.toContain("#1d3461");
    expect(teal).toContain("#1f4e4a");
  });

  it("falls back to the catalog card for an unknown id", () => {
    expect(isArtifactIconId("no-such-icon")).toBe(false);
    expect(artifactIcon("no-such-icon").id).toBe(FALLBACK_ARTIFACT_ICON);
    expect(artifactIconSvg("<script>")).toBe(artifactIconSvg(FALLBACK_ARTIFACT_ICON));
  });

  it("makes a data URL an img can show", () => {
    expect(artifactIconDataUrl("map")).toMatch(/^data:image\/svg\+xml,%3Csvg/);
  });

  it("finds an icon for everyday type and category names", () => {
    expect(artifactIconFor("Letters")).toBe("letter");
    expect(artifactIconFor("Photographs")).toBe("photograph");
    expect(artifactIconFor("Photo albums")).toBe("photo-album");
    expect(artifactIconFor("Oral histories")).toBe("cassette-tape");
    expect(artifactIconFor("Maps and plats")).toBe("survey-plat");
    expect(artifactIconFor("Glass plate negatives")).toBe("glass-plate-negative");
    expect(artifactIconFor("Newspapers")).toBe("newspaper");
    expect(artifactIconFor("archival_unit")).toBe("folder");
    expect(artifactIconFor("digital_asset")).toBe("usb-drive");
    expect(artifactIconFor("Cotton bales")).toBe("cotton-bale");
    expect(artifactIconFor("Fotografías")).toBe("catalog-card");
    expect(artifactIconFor("")).toBe(FALLBACK_ARTIFACT_ICON);
  });

  it("handles a very long name without trouble", () => {
    expect(artifactIconFor("x".repeat(100000))).toBe(FALLBACK_ARTIFACT_ICON);
  });
});
