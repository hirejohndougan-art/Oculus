import { describe, expect, it } from "vitest";
import {
  fieldDraft,
  fieldFromDraft,
  issueLine,
  newFieldDraft,
  newScreenDraft,
  newTemplateDraft,
  templateDraft,
  templateFromDraft,
} from "./templateForm";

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

describe("screens for roles in the template form (T-155e)", () => {
  const stored = {
    key: "objects",
    label: "Objects",
    appliesTo: ["object"],
    fields: [
      { key: "title_note", label: "Title note", kind: "text", required: true },
      { key: "description", label: "Description", kind: "long_text", required: false },
      { key: "condition", label: "Condition", kind: "text", required: false },
    ],
    screens: [
      {
        key: "volunteers",
        label: "Volunteers",
        roles: ["scanner"],
        fields: ["description", "title_note"],
      },
    ],
  };

  it("reads screens and sends them back in the template's field order", () => {
    const d = templateDraft(stored);
    expect(d.screens).toHaveLength(1);
    expect(templateFromDraft(d).screens).toEqual([
      {
        key: "volunteers",
        label: "Volunteers",
        roles: ["scanner"],
        fields: ["title_note", "description"],
      },
    ]);
  });

  it("follows a renamed field, drops a removed one, and keeps required fields on", () => {
    const d = templateDraft(stored);
    const [title, description, condition] = d.fields;
    if (title === undefined || description === undefined || condition === undefined) {
      throw new Error("fields missing");
    }
    const next = {
      ...d,
      fields: [
        { ...title, key: "summary" },
        { ...condition, required: true },
      ],
    };
    expect(templateFromDraft(next).screens).toEqual([
      {
        key: "volunteers",
        label: "Volunteers",
        roles: ["scanner"],
        fields: ["summary", "condition"],
      },
    ]);
  });

  it("sends no screens when the last is removed, and starts new ones with required fields", () => {
    const d = templateDraft(stored);
    expect(templateFromDraft({ ...d, screens: [] })).not.toHaveProperty("screens");
    const added = newScreenDraft(d.screens, d.fields);
    expect(added.key).toBe("screen_2");
    expect(added.fieldUids).toEqual([d.fields[0]?.uid]);
    expect(newTemplateDraft("org").screens).toEqual([]);
  });

  it("names the screen in a problem about it", () => {
    const d = templateDraft(stored);
    expect(
      issueLine(
        { path: ["screens", 0, "fields"], code: "missing_required", message: "Add it." },
        d.fields,
        d.screens,
      ),
    ).toBe("Volunteers: Add it.");
  });
});
