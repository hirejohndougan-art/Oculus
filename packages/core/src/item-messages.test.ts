import { describe, expect, it } from "vitest";
import {
  ITEM_MESSAGE_KINDS,
  MAX_ITEM_MESSAGE,
  isItemMessageKind,
  isItemMessageState,
  itemMessageUrgent,
  validateItemMessage,
  validateItemMessageNote,
} from "./item-messages.js";

const good = {
  kind: "know_more",
  name: "Ada Lovelace",
  email: "Ada@Example.org",
  message: "That is my grandmother, second from the left.\r\nTaken about 1950.",
};

describe("validateItemMessage", () => {
  it("keeps a good message, the email lower-cased and line breaks as \\n", () => {
    const checked = validateItemMessage(good);
    expect(checked).toEqual({
      ok: true,
      value: {
        kind: "know_more",
        name: "Ada Lovelace",
        email: "ada@example.org",
        phone: null,
        message: "That is my grandmother, second from the left.\nTaken about 1950.",
        howKnown: null,
      },
    });
  });

  it("keeps a phone number and how they know; empty optional fields are left out", () => {
    const checked = validateItemMessage({
      ...good,
      phone: " +1 (409) 555-0100 ",
      howKnown: " Family album ",
    });
    expect(checked.ok && checked.value.phone).toBe("+1 (409) 555-0100");
    expect(checked.ok && checked.value.howKnown).toBe("Family album");
    const empty = validateItemMessage({ ...good, phone: "", howKnown: "  " });
    expect(empty.ok && [empty.value.phone, empty.value.howKnown]).toEqual([null, null]);
  });

  it("names every problem by its field", () => {
    const checked = validateItemMessage({
      kind: "gossip",
      name: "",
      email: "not an address",
      phone: "call me",
      message: "",
      howKnown: 4,
      extra: 1,
    });
    expect(checked.ok).toBe(false);
    if (checked.ok) return;
    expect(checked.issues.map((i) => i.path.join("."))).toEqual(
      expect.arrayContaining(["kind", "name", "email", "phone", "message", "howKnown", "extra"]),
    );
  });

  it("refuses a message too long, control characters, and a name over two lines", () => {
    expect(validateItemMessage({ ...good, message: "x".repeat(MAX_ITEM_MESSAGE + 1) }).ok).toBe(
      false,
    );
    expect(validateItemMessage({ ...good, message: "bell\u0007" }).ok).toBe(false);
    expect(validateItemMessage({ ...good, name: "Ada\nLovelace" }).ok).toBe(false);
    expect(validateItemMessage("hello").ok).toBe(false);
  });

  it("takes every kind, and only privacy and harmful are urgent", () => {
    for (const kind of ITEM_MESSAGE_KINDS) {
      expect(validateItemMessage({ ...good, kind }).ok).toBe(true);
    }
    expect(ITEM_MESSAGE_KINDS.filter(itemMessageUrgent)).toEqual(["harmful", "privacy"]);
    expect(isItemMessageKind("privacy")).toBe(true);
    expect(isItemMessageKind("toString")).toBe(false);
    expect(isItemMessageState("answered")).toBe(true);
    expect(isItemMessageState("deleted")).toBe(false);
  });
});

describe("validateItemMessageNote", () => {
  it("keeps a note, clears an empty one, refuses a long one", () => {
    expect(validateItemMessageNote(" Called back. ")).toEqual({ ok: true, value: "Called back." });
    expect(validateItemMessageNote("")).toEqual({ ok: true, value: null });
    expect(validateItemMessageNote(null)).toEqual({ ok: true, value: null });
    expect(validateItemMessageNote("x".repeat(2001)).ok).toBe(false);
    expect(validateItemMessageNote(3).ok).toBe(false);
  });
});
