// EAD import into the ISAD(G) and RAD presets (T-137a, D-292): they share
// DACS's field keys, so a finding aid lands in the same fields it does under
// DACS, and what a preset has no field for is reported, never dropped quietly.
import { describe, expect, it } from "vitest";
import {
  DACS_ARCHIVAL_UNIT_PRESET,
  MISSING_DATE,
  MISSING_TEXT,
  ISADG_ARCHIVAL_UNIT_PRESET,
  RAD_ARCHIVAL_UNIT_PRESET,
  newOrganizationId,
  planEadImport,
  readEad,
  templateFromPreset,
  type TemplatePreset,
  type Validated,
} from "./index.js";
import { EAD2002_SAMPLE, EAD3_SAMPLE } from "./ead.fixtures.js";

const ORG = newOrganizationId();

function ok<T>(r: Validated<T>): T {
  if (!r.ok) throw new Error(JSON.stringify(r.issues));
  return r.value;
}

function planWith(preset: TemplatePreset, sample: string) {
  return ok(
    planEadImport(ok(readEad(sample)), {
      template: ok(templateFromPreset(preset, ORG)),
      identifierType: "legacy_code",
      fillMissing: true,
    }),
  );
}

describe.each([
  ["EAD 2002", EAD2002_SAMPLE],
  ["EAD3", EAD3_SAMPLE],
])("an %s finding aid", (_name, sample) => {
  const dacs = planWith(DACS_ARCHIVAL_UNIT_PRESET, sample);

  it.each([ISADG_ARCHIVAL_UNIT_PRESET, RAD_ARCHIVAL_UNIT_PRESET].map((p) => [p.key, p] as const))(
    "imports into %s exactly as into DACS, field for field",
    (_key, preset) => {
      const p = planWith(preset, sample);
      const keys = new Set(preset.fields.map((f) => f.key));
      expect(p.units.map((u) => u.path.join("/"))).toEqual(dacs.units.map((u) => u.path.join("/")));
      for (const [i, unit] of p.units.entries()) {
        const other = dacs.units[i];
        if (other === undefined) throw new Error("unit count");
        expect(unit.title).toBe(other.title);
        expect(unit.level).toBe(other.level);
        for (const [key, value] of Object.entries(other.fields)) {
          // DACS fills its own required fields (scope and content, access,
          // languages) that ISAD(G) and RAD don't require; RAD has no bulk
          // date field, so the words of that date go to its notes, reported.
          if (value === MISSING_TEXT || value === MISSING_DATE) continue;
          if (key === "notes" && !keys.has("bulk_date")) continue;
          if (keys.has(key))
            expect(unit.fields[key], `${unit.path.join("/")} ${key}`).toEqual(value);
        }
        for (const key of Object.keys(unit.fields)) expect(keys.has(key), key).toBe(true);
      }
      expect(p.units[0]?.fields.reference_code).toEqual(dacs.units[0]?.fields.reference_code);
      if (!keys.has("bulk_date") && dacs.units[0]?.fields.bulk_date === "1910/1920") {
        expect(JSON.stringify(p.units[0]?.fields.notes ?? "")).toContain("bulk 1910-1920");
      }
    },
  );

  it("keeps staff-only notes out of the presets' public fields", () => {
    for (const preset of [ISADG_ARCHIVAL_UNIT_PRESET, RAD_ARCHIVAL_UNIT_PRESET]) {
      const p = planWith(preset, sample);
      for (const unit of p.units) {
        for (const [key, value] of Object.entries(unit.fields)) {
          const field = preset.fields.find((f) => f.key === key);
          if (field?.visibility === "public") {
            expect(JSON.stringify(value), `${preset.key} ${key}`).not.toContain("invented donor");
          }
        }
      }
    }
  });
});
