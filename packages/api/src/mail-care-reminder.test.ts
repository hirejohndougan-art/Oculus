// A reminder that recurring care is due (S-555, D-670): what, on what and
// when, the sender's words, a link to sign in; nothing that could forge a
// header or hide text, and the outbox's bulk lane. Everything is invented.
import { describe, expect, it } from "vitest";
import { laneOf } from "./mail-outbox.js";
import { MAX_CARE_REMINDER_LINES, MailContentError, renderCareReminder } from "./mail-messages.js";

const ORIGIN = "https://admin.example.org";
const line = { what: "Oil the leather", target: "Invented saddle", dueOn: "2027-01-31" };
const base = {
  email: "care@example.org",
  organizationName: "Invented Historical Society",
  lines: [line],
};

describe("renderCareReminder", () => {
  it("lists what is due, then the note and a sign-in link", () => {
    const mail = renderCareReminder({ ...base, note: "Oil is\n  in the cupboard." }, ORIGIN);
    expect(laneOf(mail.kind)).toBe("bulk");
    expect(mail.subject).toBe("Collections care is due");
    expect(mail.text).toContain("Collections care of Invented Historical Society is due:");
    expect(mail.text).toContain("2027-01-31: Oil the leather (Invented saddle)");
    expect(mail.text).toContain("Oil is in the cupboard.");
    expect(mail.text).toContain(`${ORIGIN}/sign-in`);
    expect(mail.secrets).toEqual([]);
  });

  it("shortens a long title, escapes markup, and refuses hidden text, bad days and lists", () => {
    const long = renderCareReminder(
      { ...base, lines: [{ ...line, target: "x".repeat(500) }] },
      ORIGIN,
    );
    expect(long.text).toContain("x".repeat(199) + "…");
    const html = renderCareReminder({ ...base, lines: [{ ...line, what: "<b>Oil</b>" }] }, ORIGIN);
    expect(html.html).not.toContain("<b>");
    for (const bad of [
      { ...base, email: "Care@Example.org" },
      { ...base, note: "bell\u0007" },
      { ...base, lines: [] },
      { ...base, lines: [{ ...line, dueOn: "31/01/2027" }] },
      { ...base, lines: [{ ...line, what: "a\u0000b" }] },
      { ...base, lines: Array.from({ length: MAX_CARE_REMINDER_LINES + 1 }, () => line) },
    ]) {
      expect(() => renderCareReminder(bad, ORIGIN)).toThrow(MailContentError);
    }
  });
});
