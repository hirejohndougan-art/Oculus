// A saved set's name and contents in core (T-147a, D-353).
import { describe, expect, it } from "vitest";
import { newRecordId } from "./record-id.js";
import { MAX_SET_RECORDS, recordSetName, validateRecordSetContents } from "./record-sets.js";

const codes = (r: { ok: boolean; issues?: readonly { code: string }[] }) =>
  r.ok ? [] : (r.issues ?? []).map((i) => i.code);

describe("saved sets", () => {
  it("fold a name to one line, and refuse an empty or long one", () => {
    expect(recordSetName("  Railroad\n photos ")).toBe("Railroad photos");
    expect(recordSetName(" ")).toBeUndefined();
    expect(recordSetName("x".repeat(201))).toBeUndefined();
  });

  it("hold each record once, at most 5,000, with a one-line search", () => {
    const id = newRecordId();
    expect(
      codes(validateRecordSetContents({ recordIds: [id], query: "lantern", description: "Ours." })),
    ).toEqual([]);
    expect(codes(validateRecordSetContents({ recordIds: [id, id] }))).toEqual(["duplicate"]);
    expect(codes(validateRecordSetContents({ recordIds: ["x"] }))).toEqual(["invalid_id"]);
    expect(codes(validateRecordSetContents({ recordIds: [], query: "a\nb" }))).toEqual([
      "invalid_query",
    ]);
    expect(codes(validateRecordSetContents({ recordIds: [], owner: "me" }))).toEqual([
      "unknown_property",
    ]);
    expect(
      codes(
        validateRecordSetContents({
          recordIds: Array.from({ length: MAX_SET_RECORDS + 1 }, () => newRecordId()),
        }),
      ),
    ).toEqual(["too_many"]);
  });
});
