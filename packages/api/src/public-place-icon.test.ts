// The drawing for a place with no photo (S-3140), from its title's words.
import { isArtifactIconId } from "@oculus/core";
import { describe, expect, it } from "vitest";
import { frameHtml } from "./public-name-card.js";
import { placeIconFor } from "./public-place-icon.js";

describe("a place's drawing (S-3140)", () => {
  it.each([
    ["Invented City Railroad Depot (Invented City, Tex.)", "train-depot"],
    ["Invented Station (Interurban stop)", "train-depot"],
    ["Invented High School building, 1914", "school"],
    ["First Invented Church", "church"],
    ["Invented State Bank building", "bank-building"],
    ["Rossi store (Invented, Tex.)", "general-store"],
    ["Invented Ice and Fuel Company plant", "general-store"],
    ["Fern's Café", "general-store"],
    ["Invented Garage", "gas-pump"],
    ["Invented fire station", "fire-station"],
    ["Invented radio station", "map"],
    ["Invented Cemetery", "cemetery-gate"],
    ["Invented Cemetery Road", "map"],
    ["Invented water tower", "water-tower"],
    ["Invented oil field", "oil-derrick"],
    ["Rossi House (hotel : Invented, Tex.)", "house"],
    ["Invented, Texas", "map"],
    ["Invented Bayou, Texas", "map"],
    ["", "map"],
  ])("%s: %s", (title, icon) => {
    expect(placeIconFor(title)).toBe(icon);
    expect(isArtifactIconId(icon)).toBe(true);
  });

  it("says there is no photo in the site's language, and leaves other names' frames empty", () => {
    const place = (language?: string) =>
      String(frameHtml(undefined, { title: "A depot", language }));
    expect(place()).toContain("/site/artifact-icons/train-depot.svg");
    expect(place()).toContain("No photo yet");
    expect(place("es")).toContain("Aún no hay foto");
    expect(String(frameHtml(undefined))).toBe('<div class="name-frame"></div>');
  });
});
