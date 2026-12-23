// Loans due back, to staff (S-472, D-690): each loan's number, way, end day
// and how many items are owed, the sender's words as plain paragraphs, a
// link to sign in; nothing that could forge a header or hide text, and the
// outbox's bulk lane. Everything is invented.
import { describe, expect, it } from "vitest";
import { laneOf } from "./mail-outbox.js";
import { MAX_LOAN_REMINDER_LINES, MailContentError, renderLoanReminder } from "./mail-messages.js";

const ORIGIN = "https://admin.example.org";
const line = { number: "LO-1", direction: "out" as const, endOn: "2027-01-31", owed: 1 };
const base = {
  email: "registrar@example.org",
  organizationName: "Invented Historical Society",
  loans: [line],
};

describe("renderLoanReminder", () => {
  it("lists each loan, then the note and a sign-in link", () => {
    const mail = renderLoanReminder(
      {
        ...base,
        loans: [line, { ...line, number: "LI-2", direction: "in", owed: 3 }],
        note: "A\n\nB  c",
      },
      ORIGIN,
    );
    expect(mail.kind).toBe("loan_reminder");
    expect(laneOf(mail.kind)).toBe("bulk");
    expect(mail.subject).toBe("Loans are due back");
    expect(mail.text).toContain("Loan out LO-1: 1 item due back here by 2027-01-31.");
    expect(mail.text).toContain("Loan in LI-2: 3 items due back to the lender by 2027-01-31.");
    expect(mail.text).toContain("A\n\nB c");
    expect(mail.text).toContain(`${ORIGIN}/sign-in`);
    expect(renderLoanReminder(base, ORIGIN).subject).toBe("A loan is due back");
  });

  it("escapes markup and refuses control characters, a bad address, day, count or list", () => {
    expect(
      renderLoanReminder({ ...base, loans: [{ ...line, number: "<b>1</b>" }] }, ORIGIN).html,
    ).not.toContain("<b>");
    for (const bad of [
      { ...base, note: "bad\u0007bell" },
      { ...base, email: "Registrar@Example.org" },
      { ...base, loans: [{ ...line, endOn: "31/01/2027" }] },
      { ...base, loans: [{ ...line, owed: 0 }] },
      { ...base, loans: [{ ...line, number: "LO\r\nBcc: x@y.z" }] },
      { ...base, loans: [] },
      { ...base, loans: Array.from({ length: MAX_LOAN_REMINDER_LINES + 1 }, () => line) },
    ]) {
      expect(() => renderLoanReminder(bad, ORIGIN)).toThrow(MailContentError);
    }
  });
});
