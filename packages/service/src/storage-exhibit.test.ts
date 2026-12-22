// T-166: exhibit labels read the maker and the date through the template's
// Dublin Core mapping, then by the usual keys. Pure: no database.
import { describe, expect, it } from "vitest";
import {
  EXHIBIT_DATE_KEYS,
  EXHIBIT_MAKER_KEYS,
  exhibitKeysFor,
  firstFieldLine,
} from "./storage.js";

describe("exhibitKeysFor", () => {
  const mapping = {
    template: "painting",
    entries: [
      { field: "painted_by", term: "creator" },
      { field: "title", term: "title" },
      { field: "year_painted", term: "created" },
      { field: "studio", term: "creator" },
    ],
  };

  it("puts the mapping's fields first, in its order, then the usual keys", () => {
    expect(exhibitKeysFor(mapping, ["creator"], EXHIBIT_MAKER_KEYS)).toEqual([
      "painted_by",
      "studio",
      "creator",
      "maker",
      "artist",
    ]);
    expect(exhibitKeysFor(mapping, ["date", "created"], EXHIBIT_DATE_KEYS)).toEqual([
      "year_painted",
      "date",
      "date_made",
      "date_created",
    ]);
  });

  it("reads a record's painter through the mapping when its keys aren't the usual ones", () => {
    const fields = { painted_by: "An Invented Painter", maker: "Not this one" };
    expect(firstFieldLine(fields, exhibitKeysFor(mapping, ["creator"], EXHIBIT_MAKER_KEYS))).toBe(
      "An Invented Painter",
    );
  });

  it("names each field once, and passes over what isn't an entry", () => {
    const odd = {
      entries: [
        { field: "creator", term: "creator" },
        null,
        "creator",
        { field: 3, term: "creator" },
        { field: "x" },
      ],
    };
    expect(exhibitKeysFor(odd, ["creator"], EXHIBIT_MAKER_KEYS)).toEqual(EXHIBIT_MAKER_KEYS);
  });

  it("falls back to the usual keys with no mapping", () => {
    expect(exhibitKeysFor(undefined, ["creator"], EXHIBIT_MAKER_KEYS)).toEqual(EXHIBIT_MAKER_KEYS);
    expect(exhibitKeysFor([], ["creator"], EXHIBIT_MAKER_KEYS)).toEqual(EXHIBIT_MAKER_KEYS);
  });
});
