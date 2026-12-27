// Which places a record's words name, and what its links need (T-210d).
import { describe, expect, it } from "vitest";
import {
  comparable,
  placeLinkGroup,
  placeNames,
  placesNamed,
  type NamedPlace,
} from "./place-links.js";

const place = (id: string, title: string, others: string[] = []): NamedPlace => ({
  id,
  title,
  names: placeNames(title, others),
  area: false,
});

describe("place names in a record's words", () => {
  const places = [
    place("cafe", "Fern's Café (Inventedville, Tex.)", ["Fern's Place"]),
    place("bank", "Invented State Bank (Inventedville, Tex.)"),
    place("first", "First Invented State Bank (Inventedville, Tex.)"),
    place("town", "Inventedville, Texas"),
    place("short", "Hut (Inventedville, Tex.)"),
  ];

  it("compares whole words without capitals, accents or marks", () => {
    expect(comparable("[Fern’s  CAFÉ, 1949]")).toBe("ferns cafe 1949");
    expect([...placesNamed("[Customers inside Ferns Cafe, 1949]", places)]).toEqual(["cafe"]);
    expect([...placesNamed("Outside Fern's place", places)]).toEqual(["cafe"]);
    expect([...placesNamed("Fern's Cafeteria", places)]).toEqual([]);
  });

  it("counts only the longer of two names that share words", () => {
    expect([...placesNamed("The First Invented State Bank", places)]).toEqual(["first"]);
    expect(
      [...placesNamed("Invented State Bank, later First Invented State Bank", places)].sort(),
    ).toEqual(["bank", "first"]);
  });

  it("needs a town's whole title, and leaves very short names out", () => {
    expect([...placesNamed("A street in Inventedville", places)]).toEqual([]);
    expect([...placesNamed("Inventedville, Texas", places)]).toEqual(["town"]);
    expect([...placesNamed("The hut", places)]).toEqual([]);
  });
});

describe("what a record's links need", () => {
  const spot = (named: boolean) => ({ recordId: "a", title: "A", named, area: false });
  const town = { recordId: "t", title: "T", named: true, area: true };

  it("says so in one word", () => {
    expect(placeLinkGroup([spot(true)], [{}])).toBe("unlinked");
    expect(placeLinkGroup([town, spot(false)], [])).toBe("unsure");
    expect(placeLinkGroup([town, spot(true)], [])).toBe("ready");
    expect(placeLinkGroup([town], [])).toBe("broad");
    expect(placeLinkGroup([], [])).toBe("none");
  });
});
