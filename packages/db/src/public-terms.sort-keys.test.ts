// Sort keys for a template's sortable fields (S-214, T-192c, D-377): a date's
// EDTF key, a number to a thousandth, a measurement's largest size in a base
// unit, a duration in seconds; only public, shown, sortable fields.
import { describe, expect, it } from "vitest";
import { newOrganizationId, type FieldTemplate } from "@oculus/core";
import { fieldSortKeys } from "./public-terms.js";

const field = (key: string, kind: string, extra: Record<string, unknown> = {}) => ({
  key,
  label: key,
  kind,
  required: false,
  repeatable: false,
  visibility: "public",
  sortable: true,
  ...extra,
});

const template = (fields: Record<string, unknown>[]) =>
  ({
    key: "t",
    organizationId: newOrganizationId(),
    label: "T",
    appliesTo: ["object"],
    fields,
  }) as unknown as FieldTemplate;

describe("fieldSortKeys", () => {
  const all = template([
    field("made", "date"),
    field("copies", "number"),
    field("size", "measurement"),
    field("length", "duration"),
  ]);
  const shown = new Set(["made", "copies", "size", "length"]);

  it("keys numbers to a thousandth, measurements by their largest size in base units, durations in seconds", () => {
    const keys = fieldSortKeys(all, shown, [
      { key: "made", value: "1950-03" },
      { key: "copies", value: 2.5 },
      { key: "size", value: { dimensions: [8, 10], unit: "in" } },
      { key: "length", value: "PT1H30M5S" },
    ]);
    expect(keys?.copies).toBe(2500);
    expect(keys?.size).toBe(254_000);
    expect(keys?.length).toBe(5405);
    expect(typeof keys?.made).toBe("number");
  });

  it("orders 8 inches before 21 centimetres and keeps the least of a repeated value", () => {
    const a = fieldSortKeys(all, shown, [
      { key: "size", value: { dimensions: [8], unit: "in" } },
      { key: "copies", value: [9, 3, 7] },
    ]);
    const b = fieldSortKeys(all, shown, [{ key: "size", value: { dimensions: [21], unit: "cm" } }]);
    expect(a?.size).toBeLessThan(b?.size ?? 0);
    expect(a?.copies).toBe(3000);
  });

  it("puts nothing for an unreadable value, a staff-only, unshown or unmarked field", () => {
    const t = template([
      field("copies", "number", { visibility: "staff" }),
      field("size", "measurement", { sortable: false }),
      field("length", "duration"),
    ]);
    expect(
      fieldSortKeys(t, new Set(["copies", "size", "length"]), [
        { key: "copies", value: 4 },
        { key: "size", value: { dimensions: [1], unit: "cm" } },
        { key: "length", value: "not a duration" },
      ]),
    ).toBeUndefined();
    expect(fieldSortKeys(all, new Set(["made"]), [{ key: "copies", value: 4 }])).toBeUndefined();
  });
});
