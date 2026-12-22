// Spreadsheet import filling records' own positions on a map (S-493b): the
// latitude, longitude and precision columns, the mapping's pair rule, the
// row problems in plain words, and the suggested mapping. Everything is
// invented.
import { describe, expect, it } from "vitest";
import {
  newOrganizationId,
  validateTemplate,
  type FieldTemplate,
  type Validated,
} from "./index.js";
import {
  SHEET_POSITION_TARGETS as P,
  parseCsv,
  planSpreadsheetImport,
  suggestSheetMapping,
} from "./spreadsheet-import.js";

const ORG = newOrganizationId();

function ok<T>(r: Validated<T>): T {
  if (!r.ok) throw new Error(JSON.stringify(r.issues));
  return r.value;
}

const TEMPLATE: FieldTemplate = ok(
  validateTemplate({
    key: "thing",
    organizationId: ORG,
    label: "Thing",
    appliesTo: ["object"],
    fields: [
      {
        key: "note",
        label: "Note",
        kind: "text",
        required: false,
        repeatable: false,
        visibility: "public",
        inherited: false,
      },
    ],
  }),
);

function plan(csv: string, mapping: Record<string, string>) {
  return planSpreadsheetImport(ok(parseCsv(csv)), {
    organizationId: ORG,
    template: TEMPLATE,
    kind: "object",
    mapping,
    now: "2026-12-22T12:00:00.000Z",
  });
}

const MAPPING = { Title: "title", Lat: P.latitude, Lng: P.longitude, How: P.precision };

describe("positions from a spreadsheet (S-493b)", () => {
  it("reads latitude, longitude and precision into each row's position, exact by default", () => {
    const got = ok(
      plan(
        "Title,Lat,Lng,How\nInvented anchor,29.46,-95.05,\nInvented bell,-33.5,151.25,Blurred\nInvented cup,,,\n",
        MAPPING,
      ),
    );
    expect(got.wouldCreate).toBe(3);
    expect(got.rows.map((r) => r.position)).toEqual([
      { latitude: 29.46, longitude: -95.05, precision: "exact" },
      { latitude: -33.5, longitude: 151.25, precision: "blurred" },
      undefined,
    ]);
    // Never a field of the record.
    expect(got.rows[0]?.record?.fields).toEqual({});
  });

  it("refuses a row with half a position, numbers out of range or an unknown precision", () => {
    const got = ok(
      plan(
        "Title,Lat,Lng,How\nA,29.46,,\nB,91,0,\nC,0,=1+2,\nD,1,2,fuzzy\nE,,,hidden\nF,1e2,3,\n",
        MAPPING,
      ),
    );
    expect(got.wouldCreate).toBe(0);
    expect(got.rows.map((r) => r.problems)).toEqual([
      ["Give both the latitude and the longitude, or neither."],
      ['The latitude "91" isn\'t a number from -90 to 90, such as 29.46.'],
      ['The longitude "=1+2" isn\'t a number from -180 to 180, such as -95.05.'],
      ['The precision "fuzzy" isn\'t one of exact, blurred or hidden.'],
      ["The precision is given without a latitude and longitude."],
      ['The latitude "1e2" isn\'t a number from -90 to 90, such as 29.46.'],
    ]);
    expect(got.rows.every((r) => r.position === undefined && r.record === undefined)).toBe(true);
  });

  it("needs both a latitude and a longitude column, or neither", () => {
    const csv = "Title,Lat,Lng\nA,1,2\n";
    for (const mapping of [
      { Title: "title", Lat: P.latitude },
      { Title: "title", Lng: P.longitude },
      { Title: "title", Lat: P.precision },
    ]) {
      const got = plan(csv, mapping);
      expect(got.ok ? [] : got.issues.map((i) => i.code)).toEqual(["position_pair"]);
    }
    const twice = plan(csv, { Title: "title", Lat: P.latitude, Lng: P.latitude });
    expect(twice.ok ? [] : twice.issues.map((i) => i.code)).toContain("target_twice");
  });

  it("suggests Latitude and Longitude columns, but never one without the other", () => {
    expect(suggestSheetMapping(["Title", "Latitude", "Longitude", "Note"], TEMPLATE)).toEqual({
      Title: "title",
      Latitude: P.latitude,
      Longitude: P.longitude,
      Note: "note",
    });
    expect(suggestSheetMapping(["Title", "lat", "LNG"], TEMPLATE)).toEqual({
      Title: "title",
      lat: P.latitude,
      LNG: P.longitude,
    });
    expect(suggestSheetMapping(["Title", "Latitude"], TEMPLATE)).toEqual({ Title: "title" });
  });
});
