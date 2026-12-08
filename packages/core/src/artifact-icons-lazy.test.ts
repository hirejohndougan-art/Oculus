import { describe, expect, it, vi } from "vitest";

describe("the artifact icons' drawings load when asked for (S-243)", () => {
  it("names and chooses icons without the drawings, and draws them once loaded", async () => {
    vi.resetModules();
    const icons = await import("./artifact-icons.js");
    expect(icons.artifactIconFor("Letters")).toBe("letter");
    expect(icons.isArtifactIconId("letter")).toBe(true);
    expect(icons.artifactIconDrawingsLoaded()).toBe(false);
    // Before the drawings are in, an icon is an empty, decorative svg.
    expect(icons.artifactIconSvg("letter")).toMatch(/focusable="false"><\/svg>$/);
    await icons.loadArtifactIconDrawings();
    expect(icons.artifactIconDrawingsLoaded()).toBe(true);
    expect(icons.artifactIconSvg("letter")).toContain("<rect");
  });
});
