// A membership renewal reminder (T-142g2): the level and the day it ends,
// the sender's words as plain paragraphs, nothing that could forge a header
// or hide text. Everything is invented.
import { describe, expect, it } from "vitest";
import { MailContentError, renderMembershipReminder } from "./mail-messages.js";

const base = {
  email: "ada@example.org",
  organizationName: "Invented Historical Society",
  levelName: "Family",
  expiresOn: "2026-12-31",
};

describe("renderMembershipReminder", () => {
  it("says which membership ends when, then the sender's paragraphs", () => {
    const mail = renderMembershipReminder({
      ...base,
      note: "Renew at the front desk.\n\nThank you,\n  the membership team",
    });
    expect(mail.kind).toBe("membership_reminder");
    expect(mail.to).toBe("ada@example.org");
    expect(mail.subject).toBe("Your Invented Historical Society membership");
    expect(mail.text).toContain(
      "Your Family membership with Invented Historical Society ends on 2026-12-31.",
    );
    expect(mail.text).toContain("Renew at the front desk.\n\nThank you, the membership team");
    expect(mail.html).not.toContain("<a ");
    expect(mail.secrets).toEqual([]);
  });

  it("escapes markup and refuses control characters, a bad address or day", () => {
    const html = renderMembershipReminder({ ...base, note: "<script>alert(1)</script>" }).html;
    expect(html).not.toContain("<script>");
    expect(() => renderMembershipReminder({ ...base, note: "bad\u0007bell" })).toThrow(
      MailContentError,
    );
    expect(() => renderMembershipReminder({ ...base, email: "Ada@Example.org" })).toThrow(
      MailContentError,
    );
    expect(() => renderMembershipReminder({ ...base, expiresOn: "31/12/2026" })).toThrow(
      MailContentError,
    );
    expect(() => renderMembershipReminder({ ...base, levelName: "Family\r\nBcc: x@y.z" })).toThrow(
      MailContentError,
    );
    expect(() => renderMembershipReminder({ ...base, note: "x".repeat(2001) })).toThrow(
      MailContentError,
    );
  });
});
