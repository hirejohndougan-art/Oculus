import { beforeAll, describe, expect, it } from "vitest";
import {
  ARTIFACT_ICONS,
  FALLBACK_ARTIFACT_ICON,
  artifactIcon,
  artifactIconDataUrl,
  artifactIconFor,
  artifactIconSvg,
  isArtifactIconId,
  loadArtifactIconDrawings,
} from "./artifact-icons.js";
import { ARTIFACT_ICON_ALIASES } from "./artifact-icons-data.js";
import { ARTIFACT_ICON_DRAWINGS } from "./artifact-icon-drawings.js";

describe("artifact icons (T-124)", () => {
  beforeAll(async () => {
    await loadArtifactIconDrawings();
  });

  it("has 1,100 icons with unique ids, all drawings: the first 321 and the nightly batches' 779", () => {
    expect(ARTIFACT_ICONS).toHaveLength(1100);
    expect(new Set(ARTIFACT_ICONS.map((icon) => icon.id)).size).toBe(1100);
    const drawn = ARTIFACT_ICONS.filter((icon) => icon.palette === "");
    expect(drawn).toHaveLength(1100);
    expect(Object.keys(ARTIFACT_ICON_DRAWINGS)).toHaveLength(drawn.length);
    expect(Object.keys(ARTIFACT_ICON_ALIASES)).toHaveLength(drawn.length - 321);
  });

  it("keeps every id the first 1,100 had: a replaced variation's id gives the drawing that replaced it (D-294)", () => {
    const first = ARTIFACT_ICONS.slice(0, 321).map((icon) => icon.id);
    const original = [
      ...first,
      ...["teal", "brick", "plum"].flatMap((palette) => first.map((id) => `${id}-${palette}`)),
    ].slice(0, 1100);
    for (const id of original) expect(isArtifactIconId(id), id).toBe(true);
    expect(artifactIcon("letter-teal").id).toBe("spinning-wheel");
    expect(artifactIconSvg("letter-teal")).toBe(artifactIconSvg("spinning-wheel"));
    for (const [old, now] of Object.entries(ARTIFACT_ICON_ALIASES)) {
      expect(
        ARTIFACT_ICONS.some((icon) => icon.id === old),
        old,
      ).toBe(false);
      expect(artifactIcon(old).id, old).toBe(now);
      expect(artifactIcon(now).palette, now).toBe("");
    }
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

  it("is all drawings now: no icon is a recoloured copy, and no two drawings are the same (T-124h)", () => {
    expect(ARTIFACT_ICONS.filter((icon) => icon.palette !== "")).toEqual([]);
    for (const icon of ARTIFACT_ICONS) expect(icon.drawing, icon.id).toBe(icon.id);
    const markups = Object.values(ARTIFACT_ICON_DRAWINGS);
    expect(new Set(markups).size).toBe(markups.length);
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
