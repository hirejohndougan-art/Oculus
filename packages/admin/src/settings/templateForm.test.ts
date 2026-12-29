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
  it("sends it for a public number, measurement or duration field (T-192c)", () => {
    const base = { ...newFieldDraft(), key: "size_of", label: "Size", sortable: true };
    for (const kind of ["number", "measurement", "duration"] as const) {
      expect(fieldFromDraft({ ...base, kind, visibility: "public" }).sortable, kind).toBe(true);
    }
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

describe("the template form's new kinds (T-192b, D-335)", () => {
  const base = { ...newFieldDraft(), key: "count", label: "Count" };

  it("sends a number field's smallest and largest values, and only for a number field", () => {
    const out = fieldFromDraft({ ...base, kind: "number", min: "0", max: "1,000" });
    expect(out).toMatchObject({ min: 0, max: 1000 });
    // "1,5" isn't fifteen: the server says it isn't a number (S-1692).
    expect(fieldFromDraft({ ...base, kind: "number", min: "1,5", max: "" })).toMatchObject({
      min: "1,5",
    });
    expect(fieldFromDraft({ ...base, kind: "number", min: "none", max: "" })).toMatchObject({
      min: "none",
    });
    expect(fieldFromDraft({ ...base, kind: "text", min: "0", max: "9" })).not.toHaveProperty("min");
    const read = fieldDraft({ ...out, required: false, repeatable: false, inherited: false });
    expect([read.min, read.max]).toEqual(["0", "1000"]);
    // A kind changed away from number drops a stored range.
    expect(fieldFromDraft({ ...read, kind: "text" })).not.toHaveProperty("max");
  });

  it("makes money, email or phone public only when the field opts in (S-296)", () => {
    for (const kind of ["money", "email", "phone"] as const) {
      expect(fieldFromDraft({ ...base, kind, visibility: "public" }).visibility).toBe("staff");
      expect(fieldFromDraft({ ...base, kind, visibility: "public" })).not.toHaveProperty(
        "publicOptIn",
      );
      const opted = fieldFromDraft({ ...base, kind, visibility: "public", publicOptIn: true });
      expect(opted).toMatchObject({ visibility: "public", publicOptIn: true });
      expect(fieldDraft({ ...opted, required: false, repeatable: false }).publicOptIn).toBe(true);
    }
    // Never sent for another kind, and dropped when the kind changes.
    expect(
      fieldFromDraft({ ...base, kind: "text", visibility: "public", publicOptIn: true }),
    ).not.toHaveProperty("publicOptIn");
    expect(
      fieldFromDraft({
        ...base,
        kind: "text",
        base: { publicOptIn: true },
      }),
    ).not.toHaveProperty("publicOptIn");
    expect(fieldFromDraft({ ...base, kind: "yes_no", visibility: "public" }).visibility).toBe(
      "public",
    );
  });
});

describe("a group's parts, sent back (S-2020)", () => {
  const group = (sub: Record<string, unknown>) =>
    fieldDraft({
      key: "marks",
      label: "Marks",
      kind: "group",
      required: false,
      repeatable: false,
      visibility: "staff",
      inherited: false,
      subfields: [sub],
    });
  const sentBack = (sub: Record<string, unknown>) =>
    (fieldFromDraft(group(sub)).subfields as unknown[])[0];

  it("keeps the length limit the editor doesn't show, until the part is another kind", () => {
    const sub = { key: "words", label: "Words", kind: "text", maxLength: 40 };
    expect(sentBack(sub)).toEqual(sub);
    const d = group(sub);
    const changed = d.subfields.map((s) => ({ ...s, kind: "date" as const }));
    expect((fieldFromDraft({ ...d, subfields: changed }).subfields as unknown[])[0]).toEqual({
      key: "words",
      label: "Words",
      kind: "date",
    });
  });

  it("sends choices with a bar in them back as they were", () => {
    const sub = {
      key: "side",
      label: "Side",
      kind: "list",
      options: [
        { value: "front", label: "Front | recto" },
        { value: "a|b", label: "Both" },
      ],
    };
    expect(sentBack(sub)).toEqual(sub);
  });

  it("reads a typed choice at its first bar", () => {
    const d = group({ key: "side", label: "Side", kind: "list", options: [] });
    const typed = d.subfields.map((s) => ({ ...s, choices: "back | Back | verso\nplain" }));
    expect(fieldFromDraft({ ...d, subfields: typed }).subfields).toEqual([
      {
        key: "side",
        label: "Side",
        kind: "list",
        options: [
          { value: "back", label: "Back | verso" },
          { value: "plain", label: "plain" },
        ],
      },
    ]);
  });
});

describe("a calculation and the field's kind (S-2021)", () => {
  it("goes when the field is changed to a kind that can't make it, and only then", () => {
    const d = {
      ...newFieldDraft(),
      key: "total",
      label: "Total",
      kind: "number" as const,
      calculate: { kind: "sum", fields: ["a", "b"], separator: "" },
    };
    expect(fieldFromDraft(d).calculate).toEqual({ kind: "sum", fields: ["a", "b"] });
    expect(fieldFromDraft({ ...d, kind: "date" })).not.toHaveProperty("calculate");
  });
});
