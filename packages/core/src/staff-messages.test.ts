// What one person writes to another (S-3300): words of several lines, cleaned;
// nothing empty; items and files by their IDs, once each.
import { describe, expect, it } from "vitest";
import { MAX_STAFF_MESSAGE, checkConversationName, checkStaffWords } from "./staff-messages.js";

const ID = "11111111-1111-4111-8111-111111111111";
const codes = (input: unknown) => {
  const got = checkStaffWords(input);
  return got.ok ? [] : got.issues.map((i) => i.code);
};

describe("words", () => {
  it("keep their lines and emoji, and lose controls and direction overrides", () => {
    const got = checkStaffWords({ body: " One\r\ntwo\u0007 👩‍🌾\u202e " });
    expect(got.ok && got.value).toEqual({ body: "One\ntwo 👩‍🌾", records: [], files: [] });
  });

  it("may be left out when an item or a file says it", () => {
    const got = checkStaffWords({ body: " ", records: [ID, ID] });
    expect(got.ok && got.value).toEqual({ body: "", records: [ID], files: [] });
    expect(codes({ body: " " })).toEqual(["empty"]);
    expect(codes({ files: [ID] })).toEqual(["not_text"]);
  });

  it("are refused when too long, or with anything else beside them", () => {
    expect(codes({ body: "x".repeat(MAX_STAFF_MESSAGE + 1) })).toEqual(["too_long"]);
    expect(codes({ body: "x", to: [] })).toEqual(["unknown_key"]);
    expect(codes({ body: "x", files: ["../x"] })).toEqual(["invalid_attachment"]);
    expect(codes({ body: "x", records: Array(11).fill(ID) })).toEqual(["invalid_attachment"]);
    expect(codes("x")).toEqual(["not_an_object"]);
  });
});

describe("a group's name", () => {
  it("is one line, or none", () => {
    expect(checkConversationName(undefined)).toEqual({ ok: true, value: "" });
    expect(checkConversationName(" Exhibit helpers ")).toEqual({
      ok: true,
      value: "Exhibit helpers",
    });
    expect(checkConversationName("two\nlines").ok).toBe(false);
    expect(checkConversationName("x".repeat(101)).ok).toBe(false);
  });
});
