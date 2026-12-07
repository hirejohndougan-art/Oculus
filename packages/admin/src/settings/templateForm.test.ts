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
