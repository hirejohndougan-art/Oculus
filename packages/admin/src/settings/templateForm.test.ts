import { describe, expect, it } from "vitest";
import { fieldDraft, fieldFromDraft, newFieldDraft } from "./templateForm";

describe("the template form's sortable mark (S-214)", () => {
  it("reads and sends it back for a public date field", () => {
    const d = fieldDraft({
      key: "made_on",
      label: "Made on",
      kind: "date",
      required: false,
      repeatable: false,
      visibility: "public",
      inherited: false,
      sortable: true,
    });
    expect(d.sortable).toBe(true);
    expect(fieldFromDraft(d).sortable).toBe(true);
  });
  it("never sends it for a staff-only field or another kind", () => {
    const base = { ...newFieldDraft(), key: "made_on", label: "Made on", sortable: true };
    expect(fieldFromDraft({ ...base, kind: "date", visibility: "staff" })).not.toHaveProperty(
      "sortable",
    );
    expect(fieldFromDraft({ ...base, kind: "text", visibility: "public" })).not.toHaveProperty(
      "sortable",
    );
  });
  it("drops a stored mark when it is turned off", () => {
    const d = fieldDraft({
      key: "made_on",
      label: "Made on",
      kind: "date",
      required: false,
      repeatable: false,
      visibility: "public",
      inherited: false,
      sortable: true,
    });
    expect(fieldFromDraft({ ...d, sortable: false })).not.toHaveProperty("sortable");
  });
});

describe("the template form's new kinds (T-192b, D-335)", () => {
  const base = { ...newFieldDraft(), key: "count", label: "Count" };

  it("sends a number field's smallest and largest values, and only for a number field", () => {
    const out = fieldFromDraft({ ...base, kind: "number", min: "0", max: "1,000" });
    expect(out).toMatchObject({ min: 0, max: 1000 });
    expect(fieldFromDraft({ ...base, kind: "number", min: "none", max: "" })).toMatchObject({
      min: "none",
    });
    expect(fieldFromDraft({ ...base, kind: "text", min: "0", max: "9" })).not.toHaveProperty("min");
    const read = fieldDraft({ ...out, required: false, repeatable: false, inherited: false });
    expect([read.min, read.max]).toEqual(["0", "1000"]);
    // A kind changed away from number drops a stored range.
    expect(fieldFromDraft({ ...read, kind: "text" })).not.toHaveProperty("max");
  });

  it("never makes money, email or phone public", () => {
    for (const kind of ["money", "email", "phone"] as const) {
      expect(fieldFromDraft({ ...base, kind, visibility: "public" }).visibility).toBe("staff");
    }
    expect(fieldFromDraft({ ...base, kind: "yes_no", visibility: "public" }).visibility).toBe(
      "public",
    );
  });
});
