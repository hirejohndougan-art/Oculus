// S-068 (D-184): EAD3 exports are valid against the EAD3 1.1.1 schema. The
// other EAD test files check every EAD3 file they write the same way, by
// importing `writeEad` from `ead.schema.fixtures.ts`.
import { describe, expect, it } from "vitest";
import {
  EAD2002_DTD_SAMPLE,
  EAD2002_SAMPLE,
  EAD3_SAMPLE,
  FULL_MODEL,
  SAMPLE_MODEL,
} from "./ead.fixtures.js";
import { ARCHIVAL_LEVELS, readEad, type EadUnit, type FindingAid } from "./index.js";
import { ead3FilesWritten, ead3SchemaProblems, writeEad } from "./ead.schema.fixtures.js";

const AT = "2026-11-25T10:00:00Z";

function ead3(aid: FindingAid, generatedAt = AT, agent?: string): string {
  const result = writeEad(aid, {
    version: "ead3",
    generatedAt,
    ...(agent === undefined ? {} : { agent }),
  });
  if (!result.ok) throw new Error(JSON.stringify(result.issues));
  return result.value.xml;
}

const BARE: EadUnit = {
  level: "item",
  internal: false,
  identifiers: [],
  dates: [],
  extents: [],
  creators: [],
  languages: [],
  containers: [],
  physicalLocations: [],
  abstracts: [],
  notes: [],
  accessPoints: [],
  links: [],
  children: [],
};

describe("EAD3 exports against the EAD3 1.1.1 schema (S-068)", () => {
  it("passes the full and sample models, and every sample file read and written again", async () => {
    const files = [ead3(FULL_MODEL), ead3(SAMPLE_MODEL)];
    for (const sample of [EAD2002_SAMPLE, EAD2002_DTD_SAMPLE, EAD3_SAMPLE]) {
      const read = readEad(sample);
      if (!read.ok) throw new Error(JSON.stringify(read.issues));
      files.push(ead3(read.value.findingAid));
    }
    expect(await ead3SchemaProblems(files)).toEqual([]);
    expect(ead3FilesWritten()).toBeGreaterThanOrEqual(files.length - 1);
  });

  it("passes a finding aid with nothing in it, and every level", async () => {
    const files = [ead3({ header: { notes: [] }, archdesc: BARE })];
    for (const level of ARCHIVAL_LEVELS) {
      files.push(
        ead3({
          header: { notes: [] },
          archdesc: { ...BARE, level, children: [{ ...BARE, level, internal: true }] },
        }),
      );
    }
    expect(await ead3SchemaProblems(files)).toEqual([]);
  });

  it("passes codes and values with characters the schema's types could refuse", async () => {
    const files: string[] = [];
    for (const code of ["x:y", "é", "en_US", "a.b-c", "ZZ"]) {
      files.push(
        ead3({
          header: { ...SAMPLE_MODEL.header, countryCode: code, agencyCode: code },
          archdesc: {
            ...SAMPLE_MODEL.archdesc,
            languages: [{ label: "A language", code }],
            creators: [
              { element: "persname", label: "A name", source: code, role: code, identifier: code },
            ],
            accessPoints: [{ element: "subject", label: "A term", source: code, identifier: code }],
            containers: [{ type: `Oversize ${code}`, value: "1" }],
            dates: [{ text: "about 1920", normal: "1920~/..", type: "bulk" }],
          },
        }),
      );
    }
    files.push(ead3(SAMPLE_MODEL, AT, "Oculus 1.0_test-run"));
    expect(await ead3SchemaProblems(files)).toEqual([]);
  });

  it("passes every form of generation time the writer takes", async () => {
    const files = [
      "2026-11-30",
      "2024-02-29",
      "2026-11-30T10:00:00Z",
      "2026-11-30T23:59:59.123456789+14:00",
      "2026-11-30T00:00:00-05:30",
      "0001-01-01T00:00:00Z",
      "2098-12-31",
      "2098-12-31T23:59:59.999-14:00",
    ].map((at) => ead3(SAMPLE_MODEL, at));
    expect(await ead3SchemaProblems(files)).toEqual([]);
  });

  // Before S-068 most of these were written into `standarddatetime` and made
  // a file the schema refuses (no seconds, days and times that don't exist,
  // years past 2099). The rest the schema would take and the writer refuses
  // to keep one plain rule: 24:00:00, 2099, and a time with no zone.
  it.each([
    "2026-11-30T10:00Z",
    "2026-13-01",
    "2026-02-30",
    "2025-02-29",
    "2026-11-31T10:00:00Z",
    "2026-11-30T24:00:00Z",
    "2026-11-30T10:60:00Z",
    "2026-11-30T10:00:60Z",
    "2026-11-30T10:00:00+14:01",
    "2026-11-30T10:00:00+05:60",
    "2099-01-01",
    "2099-12-31T23:59:59Z",
    "2100-01-01",
    "2126-06-01T00:00:00Z",
    "0000-01-01",
    "2026-11-30T10:00:00",
  ])("refuses the generation time %s in both versions", (generatedAt) => {
    for (const version of ["ead2002", "ead3"] as const) {
      const result = writeEad(SAMPLE_MODEL, { version, generatedAt });
      expect(result.ok ? [] : result.issues.map((i) => `${i.path.join(".")}:${i.code}`)).toEqual([
        "generatedAt:not_a_date",
      ]);
    }
  });

  it("really checks: the schema's complaints about a broken file come back", async () => {
    const good = ead3(SAMPLE_MODEL);
    const noStatus = good.replace('<maintenancestatus value="new"/>', "");
    const badLevel = good.replace('level="item"', 'level="leaflet"');
    const badTime = good.replace(
      `standarddatetime="${AT}"`,
      'standarddatetime="2026-11-30T10:00Z"',
    );
    const stray = good.replace("<did>", "<did><unittitel>T</unittitel>");
    for (const broken of [noStatus, badLevel, badTime, stray]) expect(broken).not.toBe(good);
    const problems = await ead3SchemaProblems([good, noStatus, badLevel, badTime, stray, "<ead"]);
    expect(problems.filter((p) => p.startsWith("file 1:"))).toEqual([]);
    expect(problems.find((p) => p.startsWith("file 2:"))).toMatch(
      /maintenancestatus|maintenanceagency/,
    );
    expect(problems.find((p) => p.startsWith("file 3:"))).toMatch(/leaflet/);
    expect(problems.find((p) => p.startsWith("file 4:"))).toMatch(/standarddatetime/);
    expect(problems.find((p) => p.startsWith("file 5:"))).toMatch(/unittitel/);
    expect(problems.some((p) => p.startsWith("file 6:"))).toBe(true);
  });
});
