// A heading as a card says it (S-2870): a person's name in the order it is
// said, its dates in words, and anything that isn't that order left alone.
import { describe, expect, it } from "vitest";
import { datesInWords, nameDisplay } from "./name-display.js";

describe("a person's heading as it is said", () => {
  it.each([
    ["Marsh, Ada, 1866-1934", { name: "Ada Marsh", dates: "1866 to 1934" }],
    ["Marsh, Ada", { name: "Ada Marsh" }],
    ["Cadell, T. (Thomas), 1742-1802", { name: "T. (Thomas) Cadell", dates: "1742 to 1802" }],
    ["Haworth, Kent MacLean, 1946-", { name: "Kent MacLean Haworth", dates: "From 1946" }],
    ["Marsh, Amos, Jr., 1901-1980", { name: "Amos Marsh Jr.", dates: "1901 to 1980" }],
    ["Marsh, Amos, Dr.", { name: "Amos Marsh, Dr." }],
    ["Marsh, Ada, active 1890", { name: "Ada Marsh", dates: "active 1890" }],
    ["Plato", { name: "Plato" }],
    ["Invented Ada Teller", { name: "Invented Ada Teller" }],
    ["Marsh, Jr.", { name: "Marsh, Jr." }],
    ["Marsh, A, B, C, D", { name: "Marsh, A, B, C, D" }],
    ["Marsh, ", { name: "Marsh, " }],
  ])("%s", (heading, said) => {
    expect(nameDisplay(heading, "person")).toEqual(said);
  });

  it("leaves a family, an organization and a place as filed", () => {
    expect(nameDisplay("Marsh (Family : 1850-1950)", "family").name).toBe(
      "Marsh (Family : 1850-1950)",
    );
    expect(nameDisplay("Dickinson, City of", "organization").name).toBe("Dickinson, City of");
    expect(nameDisplay("Main Street, Dickinson", null).name).toBe("Main Street, Dickinson");
  });
});

describe("dates in words", () => {
  it.each([
    ["1866/1934", "1866 to 1934"],
    ["1946/..", "From 1946"],
    ["../1934", "Until 1934"],
    ["XXXX", ""],
    ["XXXX/1934", "Until 1934"],
    ["1880/1880", "1880"],
    ["1880-05-02", "1880-05-02"],
    ["about 1900", "about 1900"],
  ])("%s", (from, to) => {
    expect(datesInWords(from)).toBe(to);
  });
});
