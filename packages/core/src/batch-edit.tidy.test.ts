/** What a batch's replace leaves behind must be savable (full review F15, S-1640). */
import { describe, expect, it } from "vitest";
import { MAX_REPLACED_CHARS, applyBatchEdits, validateBatchEdits } from "./batch-edit.js";
import type { JsonValue } from "./plain-data.js";

function replaced(value: JsonValue, edit: object) {
  const read = validateBatchEdits([{ field: "f", op: "replace", ...edit }]);
  if (!read.ok) throw new Error(JSON.stringify(read.issues));
  return applyBatchEdits({ f: value }, read.value);
}

describe("what a replace leaves", () => {
  it("takes out a list's value it empties, and the field when none is left", () => {
    expect(replaced(["Draft", "Boats"], { find: "Draft", value: "" }).fields).toEqual({
      f: ["Boats"],
    });
    expect(replaced(["Draft"], { find: "Draft", value: "" }).fields).toEqual({});
    expect(replaced(["(draft) "], { find: "(draft)", value: "" }).fields).toEqual({});
  });

  it("leaves no space hanging where a word was taken out", () => {
    expect(replaced("Smith, Jane (dec.)", { find: "(dec.)", value: "" }).fields).toEqual({
      f: "Smith, Jane",
    });
    expect(
      replaced(["Old barn", "Barn"], { find: "old", value: "", matchCase: false }).fields,
    ).toEqual({ f: ["barn", "Barn"] });
    // An end that had its spaces before keeps them, and so does a text it doesn't touch.
    expect(replaced("  a b\n", { find: "a", value: "c" }).fields).toEqual({ f: "  c b\n" });
    expect(replaced([" a", "b"], { find: "b", value: "c" }).fields).toEqual({ f: [" a", "c"] });
  });

  it("keeps one of two values it makes the same, and every one it doesn't change", () => {
    const names = ["Dickenson", "Dickinson", "Galveston"];
    expect(replaced(names, { find: "Dickenson", value: "Dickinson" }).fields).toEqual({
      f: ["Dickinson", "Galveston"],
    });
    expect(replaced(["a1", "a2", "b", "b"], { find: "a1", value: "a2" }).fields).toEqual({
      f: ["a2", "b", "b"],
    });
  });

  it("counts an accent as part of its word, however it is stored", () => {
    const cafe = "Cafe\u0301 of the cafe";
    expect(replaced(cafe, { find: "Cafe", value: "Inn", wholeWords: true }).changes).toEqual([]);
    expect(replaced(cafe, { find: "cafe", value: "inn", wholeWords: true }).fields).toEqual({
      f: "Cafe\u0301 of the inn",
    });
  });

  it("doesn't refuse a long text it leaves as it is or makes shorter", () => {
    const long = ["ab".repeat(50_000), "ab".repeat(50_000), "ab".repeat(50_000)];
    const untouched = replaced(long, { find: "z", value: "zz" });
    expect([untouched.notices, untouched.changes]).toEqual([[], []]);
    const shorter = replaced([...long, "x"], { find: "a", value: "" });
    expect(shorter.notices).toEqual([]);
    expect(shorter.fields).toEqual({ f: ["b".repeat(50_000), "x"] });
    expect(replaced(long, { find: "a", value: "aa" }).notices.map((n) => n.code)).toEqual([
      "too_long",
    ]);
    expect(long.join("").length).toBeGreaterThan(MAX_REPLACED_CHARS);
  });
});
