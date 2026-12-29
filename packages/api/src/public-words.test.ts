// Dates and types in words on the public pages (S-187).
import { describe, expect, it } from "vitest";
import { dateWords, typeWords } from "./public-words.js";

describe("dates in words (S-187)", () => {
  it.each([
    ["1949", "1949"],
    ["1949-07", "July 1949"],
    ["1949-07-14", "July 14, 1949"],
    ["1909~", "about 1909"],
    ["1909?", "1909 (uncertain)"],
    ["1909%", "about 1909 (uncertain)"],
    ["188X", "1880s"],
    ["19XX", "1900s"],
    ["1880/1889", "1880 to 1889"],
    ["1909/1990", "1909 to 1990"],
    ["../1919", "1919 or earlier"],
    ["1983-07-06", "July 6, 1983"],
    ["{1910-02-18,1911-02-20}", "February 18, 1910 and February 20, 1911"],
    ["{1898,1938..1988,1998}", "1898, 1938 to 1988 and 1998"],
    ["{1987,1974}", "1987 and 1974"],
    ["[1667,1668]", "1667 or 1668"],
    ["1909/..", "1909 or later"],
    // Seasons, as staff type them, and days not known (S-1580).
    ["1920-22", "summer 1920"],
    ["1920-24~", "about winter 1920"],
    ["1920-21/1920-23", "spring 1920 to autumn 1920"],
    ["1920-26", "summer 1920"],
    ["1920-29", "spring 1920"],
    ["1920-XX", "1920"],
    ["1920-XX-XX", "1920"],
    ["1920-07-XX", "July 1920"],
    // A year 0 is counted, so -0043 is 44 BCE.
    ["-0043", "44 BCE"],
    ["0000", "1 BCE"],
    ["-0043-03-15", "March 15, 44 BCE"],
  ])("%s reads as %s", (edtf, words) => {
    expect(dateWords(edtf)).toBe(words);
  });

  it("shows anything it doesn't know as it is", () => {
    for (const odd of [
      "1949-33",
      "1949-21-05",
      "1949-XX-05",
      "Spring 1949",
      "1949-13-01",
      "{1949",
      "a/b/c",
      "1949-07-14T10:00",
    ]) {
      expect(dateWords(odd)).toBe(odd);
    }
  });
});

describe("types in words (S-187)", () => {
  it("names a DCMI type, and leaves anything else alone", () => {
    expect(typeWords("http://purl.org/dc/dcmitype/PhysicalObject")).toBe("Physical object");
    expect(typeWords("http://purl.org/dc/dcmitype/StillImage")).toBe("Still image");
    expect(typeWords("http://purl.org/dc/dcmitype/Text")).toBe("Text");
    expect(typeWords("Photograph")).toBe("Photograph");
    expect(typeWords("http://purl.org/dc/dcmitype/<x>")).toBe("http://purl.org/dc/dcmitype/<x>");
  });
});
