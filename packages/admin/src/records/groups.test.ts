// Groups in the admin (T-155d2): a group's stored values as form parts and
// back, and the template editor's parts as the API takes them.
import { describe, expect, it } from "vitest";
import { emptyPart, formValueOf, storedValueOf, type FieldDefinition } from "./model";
import { fieldDraft, fieldFromDraft } from "../settings/templateForm";

const GROUP: FieldDefinition = {
  key: "measurements",
  label: "Measurements",
  kind: "group",
  required: false,
  repeatable: true,
  visibility: "public",
  inherited: false,
  subfields: [
    {
      key: "dimension",
      label: "Dimension",
      kind: "list",
      required: true,
      options: [{ value: "height", label: "Height" }],
    },
    { key: "value", label: "Value", kind: "text", required: true },
  ],
};

describe("a group in the record form", () => {
  it("holds each value as its parts and stores them back, empty parts left out", () => {
    const form = formValueOf(GROUP, [{ dimension: "height", value: "30 in" }]);
    expect(form).toEqual([{ dimension: "height", value: "30 in" }]);
    expect(emptyPart(GROUP)).toEqual({ dimension: "", value: "" });
    expect(storedValueOf(GROUP, [{ dimension: "height", value: " " }, emptyPart(GROUP)])).toEqual([
      { dimension: "height" },
    ]);
  });
});

describe("a group in the template editor", () => {
  it("keeps its parts, and writes list choices from 'stored | shown' lines", () => {
    const draft = fieldDraft(GROUP);
    expect(draft.kind).toBe("group");
    expect(draft.subfields[0]?.choices).toBe("height | Height");
    const back = fieldFromDraft({
      ...draft,
      subfields: [
        ...draft.subfields,
        { key: "unit", label: "Unit", kind: "list", required: false, choices: "in | Inches\ncm" },
      ],
    });
    expect(back.subfields).toEqual([
      {
        key: "dimension",
        label: "Dimension",
        kind: "list",
        required: true,
        options: [{ value: "height", label: "Height" }],
      },
      { key: "value", label: "Value", kind: "text", required: true },
      {
        key: "unit",
        label: "Unit",
        kind: "list",
        options: [
          { value: "in", label: "Inches" },
          { value: "cm", label: "cm" },
        ],
      },
    ]);
    // Another kind drops the parts.
    expect(fieldFromDraft({ ...draft, kind: "text" }).subfields).toBeUndefined();
  });
});
