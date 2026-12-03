import { describe, expect, it } from "vitest";
import {
  MAX_STEM_LENGTH,
  fileNameMatchers,
  fileNameStem,
  identifierCandidates,
  newOrganizationId,
  titleFromFileName,
  type IdentifierType,
} from "./index.js";

const ORG = newOrganizationId();

const ARCHIVE: IdentifierType = {
  organizationId: ORG,
  key: "archive_number",
  label: "Society archive number",
  pattern: "DS5C74####",
  uniqueness: "current",
  public: true,
};
const ACCESSION: IdentifierType = {
  organizationId: ORG,
  key: "accession_number",
  label: "Accession number",
  uniqueness: "current",
  autoNumber: { style: "year", separator: ".", digits: 3 },
};
const LIBRARY: IdentifierType = {
  organizationId: ORG,
  key: "library_number",
  label: "Library number",
  uniqueness: "current",
  autoNumber: { style: "prefix", prefix: "DPL", digits: 1 },
};
const BOX: IdentifierType = {
  organizationId: ORG,
  key: "box_label",
  label: "Box label",
  uniqueness: "none",
};

const all = fileNameMatchers([ARCHIVE, ACCESSION, LIBRARY, BOX]);
const values = (name: string) => identifierCandidates(name, all).map((c) => c.value);

describe("fileNameStem", () => {
  it("drops folders and the last extension only", () => {
    expect(fileNameStem("photos/2026/DS5C740014.back.jpg")).toBe("DS5C740014.back");
    expect(fileNameStem("C:\\scans\\DS5C740014.tif")).toBe("DS5C740014");
    expect(fileNameStem(".hidden")).toBe(".hidden");
    expect(fileNameStem("noext")).toBe("noext");
  });

  it("cuts long names", () => {
    expect(Array.from(fileNameStem(`${"x".repeat(500)}.jpg`))).toHaveLength(MAX_STEM_LENGTH);
  });
});

describe("identifierCandidates", () => {
  it("finds a number by its format, with the usual suffixes", () => {
    for (const name of [
      "DS5C740014.jpg",
      "DS5C740014_back.tif",
      "DS5C740014-2.tif",
      "DS5C740014 (2).jpg",
      "scan_DS5C740014.png",
      "folder/DS5C740014.jpg",
    ]) {
      expect(values(name), name).toEqual(["DS5C740014"]);
    }
  });

  it("reads lower-case letters as the format's capitals, keeping what was written", () => {
    expect(identifierCandidates("ds5c740014.jpg", all)).toEqual([
      { typeKey: "archive_number", value: "ds5c740014" },
    ]);
  });

  it("never takes part of a longer word or number", () => {
    expect(values("DS5C7400141.jpg")).toEqual([]);
    expect(values("xDS5C740014.jpg")).toEqual([]);
    expect(values("DS5C740014a.jpg")).toEqual([]);
  });

  it("finds automatic numbers without a format: prefix and year styles", () => {
    expect(identifierCandidates("DPL12 cover.jpg", all)).toEqual([
      { typeKey: "library_number", value: "DPL12" },
    ]);
    expect(values("dpl3.jpg")).toEqual(["dpl3"]);
    expect(identifierCandidates("2026.014 deed.pdf", all)).toEqual([
      { typeKey: "accession_number", value: "2026.014" },
    ]);
    expect(values("2026.01.pdf")).toEqual([]); // too few digits after the year
    expect(values("12026.014.pdf")).toEqual([]); // not a four-digit year
    expect(values("DPL.jpg")).toEqual([]); // no digits
  });

  it("lists every number in the order written", () => {
    expect(values("2026.014_DS5C740014_DPL3.tif")).toEqual(["2026.014", "DS5C740014", "DPL3"]);
  });

  it("gives each number once", () => {
    expect(values("DS5C740014_DS5C740014.tif")).toEqual(["DS5C740014"]);
  });

  it("finds nothing for names without numbers, and skips types it can't recognise", () => {
    expect(values("IMG_4471.JPG")).toEqual([]);
    expect(values("")).toEqual([]);
    expect(fileNameMatchers([BOX]).matchers).toEqual([]);
  });

  it("skips a format that no longer parses", () => {
    const broken = { ...ARCHIVE, pattern: "#{" };
    expect(fileNameMatchers([broken]).matchers).toEqual([]);
  });

  it("stays fast on a hostile name", () => {
    const wide = fileNameMatchers([{ ...ARCHIVE, pattern: "*{1,100}" }]);
    const name = `${"a-".repeat(200)}.jpg`;
    const started = performance.now();
    identifierCandidates(name, wide);
    expect(performance.now() - started).toBeLessThan(500);
  });
});

describe("titleFromFileName", () => {
  it("makes a readable title", () => {
    expect(titleFromFileName("Loading_Strawberries__1925.tif")).toBe("Loading Strawberries 1925");
    expect(titleFromFileName("photos/Depot move.jpg")).toBe("Depot move");
    expect(titleFromFileName(".jpg")).toBe(".jpg");
    expect(titleFromFileName("")).toBe("Untitled file");
  });
});
