// A membership renewal reminder (T-142g2): the level and the day it ends,
// the sender's words as plain paragraphs, nothing that could forge a header
// or hide text. Everything is invented.
import { describe, expect, it } from "vitest";
import {
  MailContentError,
  renderMembershipReminder,
  renderPasswordChanged,
} from "./mail-messages.js";
import { MailRefusedError, createOutbox } from "./mail-outbox.js";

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

describe("the outbox's bulk lane (T-142g2's review)", () => {
  it("keeps reminders out of the notices' lane, one an hour per member, sent after anything else", async () => {
    const order: string[] = [];
    let release: () => void = () => undefined;
    const gate = new Promise<void>((resolve) => {
      release = resolve;
    });
    const outbox = createOutbox({
      transport: {
        send: async (mail) => {
          await gate;
          order.push(mail.kind);
        },
      },
      log: () => undefined,
      concurrency: 1,
    });
    const reminder = (email: string) => renderMembershipReminder({ ...base, email });
    // Sends start on a later turn, so everything below is queued first.
    outbox.enqueue(reminder("first@example.org"));
    outbox.enqueue(reminder("second@example.org"));
    const notices = outbox.room("notice");
    expect(() => {
      outbox.enqueue(reminder("second@example.org"));
    }).toThrow(MailRefusedError);
    expect(outbox.room("notice")).toBe(notices);
    expect(outbox.room("bulk")).toBe(198);
    outbox.enqueue(
      renderPasswordChanged(
        { email: "staff@example.org", changedAt: new Date().toISOString() },
        "https://admin.example.org",
      ),
    );
    release();
    await outbox.idle();
    // The notice, queued last, went first.
    expect(order).toEqual(["password_changed", "membership_reminder", "membership_reminder"]);
    await outbox.close();
  });
});
