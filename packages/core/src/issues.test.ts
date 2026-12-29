/** Showing a value in a message never fails, whatever was sent (full review F15, S-1644). */
import { describe, expect, it } from "vitest";
import { checkNewIdentifier, newRecordId } from "./index.js";
import { shown } from "./issues.js";

describe("shown", () => {
  it("shows a value that can't be made into text as what it is", () => {
    const group = JSON.parse('{"toString": 1, "valueOf": 2}') as unknown;
    expect(shown(group)).toBe('"a group"');
    expect(shown(Object.create(null))).toBe('"a group"');
    expect(shown([group])).toBe('"a list"');
    expect(shown({})).toBe('"[object Object]"');
    expect(shown(undefined)).toBe('"undefined"');
    expect(shown("a\u202eb")).toBe('"a\\u202eb"');
  });

  it("so a check still says what is wrong with it", () => {
    const type = JSON.parse('{"toString": 1}') as unknown;
    const found = checkNewIdentifier({ type, value: "1" }, newRecordId(), [], []);
    expect(found.map((i) => i.code)).toEqual(["unknown_type"]);
  });
});
