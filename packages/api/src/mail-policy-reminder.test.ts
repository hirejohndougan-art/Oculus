// An insurance policy renewal reminder to staff (T-170c2b, D-469): each
// policy's insurer, number and end day, the sender's words as plain
// paragraphs, a link to sign in; nothing that could forge a header or hide
// text, and the outbox's bulk lane. Everything is invented.
import { describe, expect, it } from "vitest";
import { laneOf } from "./mail-outbox.js";
import {
  MAX_POLICY_REMINDER_LINES,
  MailContentError,
  renderPolicyReminder,
} from "./mail-messages.js";

const ORIGIN = "https://admin.example.org";
const line = { insurer: "Invented Mutual", policyNumber: "FA-0001", endsOn: "2027-01-31" };
const base = {
  email: "treasurer@example.org",
  organizationName: "Invented Historical Society",
  policies: [line],
};

describe("renderPolicyReminder", () => {
  it("lists each policy's insurer, number and end day, then the note and a sign-in link", () => {
    const mail = renderPolicyReminder(
      {
        ...base,
        policies: [line, { ...line, policyNumber: "FA-0002", endsOn: "2027-02-28" }],
        note: "The broker has the papers.\n\nThank you,\n  the registrar",
      },
      ORIGIN,
    );
    expect(mail.kind).toBe("policy_reminder");
    expect(laneOf(mail.kind)).toBe("bulk");
    expect(mail.to).toBe("treasurer@example.org");
    expect(mail.subject).toBe("Insurance policies are due for renewal");
    expect(mail.text).toContain(
      "These insurance policies of Invented Historical Society are due for renewal:",
    );
    expect(mail.text).toContain("Invented Mutual, policy FA-0001: ends on 2027-01-31.");
    expect(mail.text).toContain("Invented Mutual, policy FA-0002: ends on 2027-02-28.");
    expect(mail.text).toContain("The broker has the papers.\n\nThank you, the registrar");
    expect(mail.text).toContain(`${ORIGIN}/sign-in`);
    expect(mail.secrets).toEqual([]);
    expect(renderPolicyReminder(base, ORIGIN).subject).toBe(
      "An insurance policy is due for renewal",
    );
  });

  it("escapes markup and refuses control characters, a bad address, day or list", () => {
    const html = renderPolicyReminder(
      { ...base, policies: [{ ...line, insurer: "<b>Mutual</b>" }] },
      ORIGIN,
    ).html;
    expect(html).not.toContain("<b>");
    const bad = [
      { ...base, note: "bad\u0007bell" },
      { ...base, email: "Treasurer@Example.org" },
      { ...base, policies: [{ ...line, endsOn: "31/01/2027" }] },
      { ...base, policies: [{ ...line, policyNumber: "FA\r\nBcc: x@y.z" }] },
      { ...base, policies: [] },
      { ...base, policies: Array.from({ length: MAX_POLICY_REMINDER_LINES + 1 }, () => line) },
      { ...base, note: "x".repeat(2001) },
    ];
    for (const input of bad) {
      expect(() => renderPolicyReminder(input, ORIGIN)).toThrow(MailContentError);
    }
  });
});
