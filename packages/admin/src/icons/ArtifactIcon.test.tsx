// @vitest-environment jsdom
import { act, render } from "@testing-library/react";
import { describe, expect, it } from "vitest";
import { ArtifactIcon } from "./ArtifactIcon";
import {
  artifactIconDataUrl,
  artifactIconDrawingsLoaded,
  loadArtifactIconDrawings,
} from "./artifact-icons";

describe("an artifact icon in the admin (T-124, D-294)", () => {
  it("keeps its size and shows nothing until the drawings arrive, then the drawing", async () => {
    expect(artifactIconDrawingsLoaded()).toBe(false);
    const { container } = render(<ArtifactIcon id="anchor" size={32} />);
    const span = container.querySelector<HTMLElement>("[data-artifact-icon]");
    if (span === null) throw new Error("no icon");
    expect(span.getAttribute("aria-hidden")).toBe("true");
    expect(span.style.width).toBe("32px");
    expect(span.style.backgroundImage).toBe("");
    await act(async () => {
      await loadArtifactIconDrawings();
    });
    expect(artifactIconDrawingsLoaded()).toBe(true);
    expect(span.style.backgroundImage).toContain("data:image/svg+xml,");
  });

  it("draws a replaced variation's old id as the drawing that replaced it", async () => {
    await loadArtifactIconDrawings();
    expect(artifactIconDataUrl("letter-teal")).toBe(artifactIconDataUrl("spinning-wheel"));
    expect(decodeURIComponent(artifactIconDataUrl("anchor"))).toMatch(/<svg [^>]*><circle /);
  });
});
