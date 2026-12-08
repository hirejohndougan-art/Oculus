import { describe, expect, it } from "vitest";
import {
  MAX_BATCH_EDITS,
  MAX_REPLACED_CHARS,
  applyBatchEdits,
  validateBatchEdits,
} from "./batch-edit.js";

function edits(input: unknown) {
  const r = validateBatchEdits(input);
  if (!r.ok) throw new Error(JSON.stringify(r.issues));
  return r.value;
}

function codes(input: unknown): string[] {
  const r = validateBatchEdits(input);
  return r.ok ? [] : r.issues.map((i) => i.code);
}

describe("validateBatchEdits (T-147b)", () => {
  it("takes set, clear, add and replace", () => {
    expect(
      edits([
        { field: "date", op: "set", value: "1923" },
        { field: "notes", op: "clear" },
        { field: "subjects", op: "add", value: "Oil" },
        { field: "description", op: "replace", find: "Dickenson", value: "Dickinson" },
      ]),
    ).toHaveLength(4);
  });

  it("refuses what isn't an edit", () => {
    expect(codes([])).toEqual(["invalid_edits"]);
    expect(codes("set")).toEqual(["invalid_edits"]);
    expect(codes(Array.from({ length: MAX_BATCH_EDITS + 1 }, () => ({})))).toEqual([
      "invalid_edits",
    ]);
    expect(codes([{ field: "Date", op: "set", value: "x" }])).toEqual(["invalid_field"]);
    expect(codes([{ field: "__proto__", op: "set", value: "x" }])).toEqual(["invalid_field"]);
    expect(codes([{ field: "date", op: "delete" }])).toEqual(["invalid_op"]);
    expect(codes([{ field: "date", op: "set" }])).toEqual(["value_required"]);
    expect(codes([{ field: "date", op: "set", value: "" }])).toEqual(["empty_value"]);
    expect(codes([{ field: "date", op: "add", value: [] }])).toEqual(["empty_value"]);
    expect(codes([{ field: "date", op: "clear", value: "x" }])).toEqual(["invalid_edit"]);
    expect(codes([{ field: "date", op: "set", value: "x", find: "y" }])).toEqual(["invalid_edit"]);
    expect(codes([{ field: "date", op: "replace", find: "", value: "x" }])).toEqual([
      "invalid_find",
    ]);
    expect(codes([{ field: "date", op: "replace", find: "a", value: 3 }])).toEqual([
      "invalid_value",
    ]);
    expect(codes([{ field: "date", op: "set", value: "x", extra: 1 }])).toContain(
      "unknown_property",
    );
    expect(
      codes([
        { field: "date", op: "set", value: "x" },
        { field: "date", op: "clear" },
      ]),
    ).toEqual(["field_twice"]);
  });

  it("refuses a value too deep or too large to be a field's", () => {
    let deep: unknown = "x";
    for (let i = 0; i < 12; i += 1) deep = [deep];
    expect(codes([{ field: "date", op: "set", value: deep }]).length).toBeGreaterThan(0);
    const many = Array.from({ length: 600 }, (_, i) => String(i));
    expect(codes([{ field: "date", op: "set", value: many }]).length).toBeGreaterThan(0);
  });
});

describe("applyBatchEdits (T-147b)", () => {
  const fields = Object.freeze({
    date: "1923",
    subjects: ["Oil", "Railroads"],
    description: "Made in Dickenson. Dickenson, Texas.",
  });

  it("sets, clears, adds once and replaces every match, and reports each change", () => {
    const out = applyBatchEdits(
      fields,
      edits([
        { field: "date", op: "set", value: "1924" },
        { field: "subjects", op: "add", value: "Fishing" },
        { field: "description", op: "replace", find: "Dickenson", value: "Dickinson" },
        { field: "place", op: "clear" },
      ]),
    );
    expect(out.fields).toEqual({
      date: "1924",
      subjects: ["Oil", "Railroads", "Fishing"],
      description: "Made in Dickinson. Dickinson, Texas.",
    });
    expect(out.changes.map((c) => c.field)).toEqual(["date", "subjects", "description"]);
    expect(out.changes[0]).toEqual({ field: "date", before: "1923", after: "1924" });
    expect(fields.date).toBe("1923");
  });

  it("returns the record's own fields when nothing changes", () => {
    const out = applyBatchEdits(
      fields,
      edits([
        { field: "subjects", op: "add", value: "Oil" },
        { field: "date", op: "set", value: "1923" },
        { field: "description", op: "replace", find: "Houston", value: "Galveston" },
      ]),
    );
    expect(out.fields).toBe(fields);
    expect(out.changes).toEqual([]);
  });

  it("adds to an empty field as a list, and leaves a one-value field alone with a notice", () => {
    const out = applyBatchEdits(
      fields,
      edits([
        { field: "keywords", op: "add", value: "Boats" },
        { field: "date", op: "add", value: "1925" },
      ]),
    );
    expect(out.fields.keywords).toEqual(["Boats"]);
    expect(out.fields.date).toBe("1923");
    expect(out.notices.map((n) => n.code)).toEqual(["not_a_list"]);
  });

  it("clears a field that replace empties, and replaces in a list's text only", () => {
    const out = applyBatchEdits(
      { title_note: "draft", parts: ["a-b", 3, { x: "a" }] },
      edits([
        { field: "title_note", op: "replace", find: "draft", value: "" },
        { field: "parts", op: "replace", find: "a", value: "z" },
      ]),
    );
    expect(out.fields).toEqual({ parts: ["z-b", 3, { x: "a" }] });
    expect(out.changes[0]).toEqual({ field: "title_note", before: "draft", after: null });
  });

  it("treats a replacement text with $ patterns literally", () => {
    const out = applyBatchEdits(
      { d: "cost: 5" },
      edits([{ field: "d", op: "replace", find: "5", value: "$& $1 $$" }]),
    );
    expect(out.fields.d).toBe("cost: $& $1 $$");
  });

  it("compares objects whatever their key order when adding", () => {
    const out = applyBatchEdits(
      { dims: [{ h: 1, w: 2 }] },
      edits([{ field: "dims", op: "add", value: { w: 2, h: 1 } }]),
    );
    expect(out.changes).toEqual([]);
  });

  it("refuses a replace that would blow the field's text up, building none of it (review)", () => {
    const big = "a".repeat(1_000);
    const out = applyBatchEdits(
      { note: big, parts: [big, big] },
      edits([
        { field: "note", op: "replace", find: "a", value: "b".repeat(1_000) },
        { field: "parts", op: "replace", find: "a", value: "b".repeat(200) },
      ]),
    );
    expect(out.changes).toEqual([]);
    expect(out.notices.map((n) => n.code)).toEqual(["too_long", "too_long"]);
    const fits = applyBatchEdits(
      { note: "a".repeat(200) },
      edits([{ field: "note", op: "replace", find: "a", value: "b".repeat(1_000) }]),
    );
    expect((fits.fields.note as string).length).toBe(MAX_REPLACED_CHARS);
    expect(fits.notices).toEqual([]);
  });
});

describe("remove (T-147c2a)", () => {
  const station = {
    label: "Railroad stations",
    uri: "http://id.loc.gov/authorities/subjects/sh85111042",
  };
  const fields = Object.freeze({
    subjects: ["Oil", station, { label: "Depot Park", vocabulary: "local" }],
    place: [{ label: "Dickinson, Texas", recordId: "11111111-1111-4111-8111-111111111111" }],
    medium: "Oil",
  });

  it("is taken as an edit, with a value", () => {
    expect(edits([{ field: "subjects", op: "remove", value: "Oil" }])).toEqual([
      { field: "subjects", op: "remove", value: "Oil" },
    ]);
    expect(codes([{ field: "subjects", op: "remove" }])).toEqual(["value_required"]);
    expect(codes([{ field: "subjects", op: "remove", value: "" }])).toEqual(["empty_value"]);
    expect(codes([{ field: "subjects", op: "remove", value: "x", find: "x" }])).toEqual([
      "invalid_edit",
    ]);
  });

  it("takes a value out of a list, and empties a field holding it alone", () => {
    const out = applyBatchEdits(
      fields,
      edits([
        { field: "subjects", op: "remove", value: "Oil" },
        { field: "medium", op: "remove", value: "Oil" },
      ]),
    );
    expect(out.fields.subjects).toEqual([station, { label: "Depot Park", vocabulary: "local" }]);
    expect(out.fields).not.toHaveProperty("medium");
    expect(out.changes.map((c) => c.field)).toEqual(["subjects", "medium"]);
    expect(fields.subjects).toHaveLength(3);
  });

  it("matches a term by its URI and a link by its record, whatever the label", () => {
    const out = applyBatchEdits(
      fields,
      edits([
        { field: "subjects", op: "remove", value: { label: "Stations", uri: station.uri } },
        {
          field: "place",
          op: "remove",
          value: { recordId: "11111111-1111-4111-8111-111111111111" },
        },
      ]),
    );
    expect(out.fields.subjects).toEqual(["Oil", { label: "Depot Park", vocabulary: "local" }]);
    expect(out.fields).not.toHaveProperty("place");
  });

  it("matches a value with no URI or link only exactly, and changes nothing when absent", () => {
    const out = applyBatchEdits(
      fields,
      edits([
        { field: "subjects", op: "remove", value: { label: "Depot Park" } },
        { field: "notes", op: "remove", value: "x" },
        { field: "medium", op: "remove", value: "oil" },
      ]),
    );
    expect(out.changes).toEqual([]);
    expect(out.fields).toBe(fields);
  });

  it("refuses a value carrying __proto__, so nothing matches through an inherited property", () => {
    expect(
      codes([
        {
          field: "subjects",
          op: "remove",
          value: JSON.parse('{"__proto__": {"uri": "u"}}') as unknown,
        },
      ]),
    ).not.toEqual([]);
  });
});
