// What an item says of itself on a page (S-2750), from its public output
// only. Every name is invented.
import { describe, expect, it } from "vitest";
import { recordSource } from "./record-source.js";

const of = (dublinCore: Record<string, string[]>, site = "DHS Archives") =>
  recordSource({ dublinCore }, site, "en");

describe("an item's caption, source and entry (S-2750)", () => {
  it("are its title and date, and the site with its donor or collection", () => {
    expect(
      of({ title: ["A family harvesting"], date: ["1909"], isPartOf: ["Invented Family Papers"] }),
    ).toEqual({
      caption: "A family harvesting, 1909",
      source: "Source: DHS Archives, Invented Family Papers",
      entry: "A family harvesting, 1909. DHS Archives, Invented Family Papers.",
    });
    expect(
      of({ title: ["A boat"], provenance: ["Gift of Bay Example"], isPartOf: ["Boats"] }),
    ).toEqual({
      caption: "A boat",
      source: "Source: DHS Archives, Gift of Bay Example",
      entry: "A boat. DHS Archives, Gift of Bay Example.",
    });
  });

  it("say a year once, and take no history or address for a name", () => {
    const long = "Kept in the family ".repeat(20);
    expect(
      of({
        title: ["Berries, 1909"],
        date: ["1909"],
        provenance: [long],
        isPartOf: ["https://example.org/c/1"],
      }),
    ).toEqual({
      caption: "Berries, 1909",
      source: "Source: DHS Archives",
      entry: "Berries, 1909. DHS Archives.",
    });
  });

  it("fit what a page keeps", () => {
    const said = of({ title: ["x".repeat(900)] });
    expect(said.caption.length).toBeLessThanOrEqual(500);
    expect(said.entry.length).toBeLessThanOrEqual(500);
  });
});
