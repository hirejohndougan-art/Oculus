// How the public pages say a catalog's headings (S-2900, S-2920). Every name is invented.
import { describe, expect, it } from "vitest";
import { nameWords, saidName, yearsWords } from "./public-name-words.js";
import { restWords, subjectParts } from "./public-subject-words.js";

describe("a name's heading in words (S-2900)", () => {
  it.each([
    ["Quill, Imogen, 1866-1934", "Quill, Imogen", "1866 to 1934"],
    ["Quill, Imogen, 1907-", "Quill, Imogen", "Born 1907"],
    ["Quill, Imogen, -1934", "Quill, Imogen", "Died 1934"],
    ["Quill, Imogen, b. 1920", "Quill, Imogen", "Born 1920"],
    ["Quill, Imogen (1866–1934)", "Quill, Imogen", "1866 to 1934"],
    ["Quill, Imogen, ca. 1866-1934?", "Quill, Imogen", "ca. 1866 to 1934?"],
    ["Quill, Imogen", "Quill, Imogen", ""],
    ["Class of 1934", "Class of 1934", ""],
    ["Quill family", "Quill family", ""],
    ["1866-1934", "1866-1934", ""],
  ])("reads %s", (title, name, years) => {
    const words = nameWords(title);
    expect(words.name).toBe(name);
    expect(yearsWords(words.years)).toBe(years);
  });
  it.each([
    ["Quill, Imogen May", "Imogen May Quill"],
    ["Quill, Jack, Mrs.", "Mrs. Jack Quill"],
    ["Quill, Jack, Jr.", "Jack Quill Jr."],
    ["Quill", "Quill"],
    ["Quill, Jack, of the Mill", "Quill, Jack, of the Mill"],
  ])("says %s as %s", (heading, said) => {
    expect(saidName(heading)).toBe(said);
  });
});

describe("a subject's heading in words (S-2920)", () => {
  it.each([
    ["Railroad stations--Texas--Dickinson--1960-1970", "Dickinson, 1960 to 1970"],
    ["Railroad stations", "In general"],
    ["Railroad stations--Texas--Galveston County--History", "Galveston County, History"],
    ["Railroad stations--Texas--History", "Texas, History"],
    ["Railroad stations--Texas", "Texas"],
    ["Railroad stations--1950-", "1950 on"],
    ["World War, 1914-1918--Campaigns--France", "Campaigns, France"],
  ])("says what %s adds", (heading, words) => {
    expect(restWords(heading)).toBe(words);
  });
  it("tells a place and years apart from the rest", () => {
    expect(subjectParts("Stations--Texas--Dickinson--1960-1970")).toMatchObject({
      where: "Dickinson",
      when: "1960-1970",
    });
    expect(subjectParts("Stations--History")).toEqual({ rest: ["History"] });
  });
});
