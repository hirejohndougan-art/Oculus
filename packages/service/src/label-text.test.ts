// The words an exhibit label reads from a record's fields (T-166, D-498).
// Every value is invented.
import { describe, expect, it } from "vitest";
import {
  EXHIBIT_CREDIT_KEYS,
  EXHIBIT_DATE_KEYS,
  EXHIBIT_MAKER_KEYS,
  fieldLine,
  firstFieldLine,
} from "./label-text.js";

describe("fieldLine", () => {
  it("reads text, a list's values, and a term's label, as one line", () => {
    expect(fieldLine("  Tin\n  lantern ")).toBe("Tin lantern");
    expect(fieldLine(["A. Maker", "", "B. Maker"])).toBe("A. Maker; B. Maker");
    expect(fieldLine({ label: "Lanterns", uri: "https://example.org/x" })).toBe("Lanterns");
    expect(fieldLine([{ label: "One" }, { label: "Two" }])).toBe("One; Two");
  });

  it("reads nothing from what has no words", () => {
    for (const value of [undefined, null, 5, true, {}, { uri: "https://example.org" }, []]) {
      expect(fieldLine(value)).toBe("");
    }
  });
});

describe("firstFieldLine", () => {
  const fields = {
    maker: "Invented Foundry",
    date: "1890/1910",
    credit_line: "Gift of the Invented family",
  };

  it("takes the first key a record has, in order", () => {
    expect(firstFieldLine(fields, EXHIBIT_MAKER_KEYS)).toBe("Invented Foundry");
    expect(firstFieldLine({ creator: "A", maker: "B" }, EXHIBIT_MAKER_KEYS)).toBe("A");
    expect(firstFieldLine({ creator: "", maker: "B" }, EXHIBIT_MAKER_KEYS)).toBe("B");
    expect(firstFieldLine(fields, EXHIBIT_DATE_KEYS)).toBe("1890/1910");
    expect(firstFieldLine(fields, EXHIBIT_CREDIT_KEYS)).toBe("Gift of the Invented family");
  });

  it("is empty when the record has none of the keys or no fields", () => {
    expect(firstFieldLine({ note: "x" }, EXHIBIT_MAKER_KEYS)).toBe("");
    expect(firstFieldLine(null, EXHIBIT_MAKER_KEYS)).toBe("");
    expect(firstFieldLine("text", EXHIBIT_MAKER_KEYS)).toBe("");
  });

  it("doesn't read keys it only inherits", () => {
    expect(
      firstFieldLine(Object.create({ maker: "Inherited" }) as object, EXHIBIT_MAKER_KEYS),
    ).toBe("");
  });
});
