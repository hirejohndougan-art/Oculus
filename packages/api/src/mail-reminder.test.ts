// A membership renewal reminder (T-142g2): the level and the day it ends,
// the sender's words as plain paragraphs, nothing that could forge a header
// or hide text. Everything is invented.
import { describe, expect, it } from "vitest";
import {
  MailContentError,
  renderMembershipReminder,
  renderPasswordChanged,
  renderPasswordReset,
  renderVisitorCode,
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

describe("visitors' codes (T-172c)", () => {
  const code = (email: string) =>
    renderVisitorCode({
      email,
      code: "01234567",
      expiresAt: new Date(Date.now() + 600_000).toISOString(),
      siteName: "The Invented Archive",
    });

  it("say what the code is for and hold no link", () => {
    const mail = code("ada@example.org");
    expect(mail.subject).toBe("Your code for The Invented Archive");
    expect(mail.text).toContain("0123 4567");
    expect(mail.text + mail.html).not.toContain("http");
    // The development sender hides both ways it is written.
    expect(mail.secrets).toEqual(["01234567", "0123 4567"]);
    for (const wrong of ["1234", "12345678 ", "abcdefgh"]) {
      expect(() =>
        renderVisitorCode({
          email: "ada@example.org",
          code: wrong,
          expiresAt: mail.text,
          siteName: "x",
        }),
      ).toThrow();
    }
  });

  it("have a lane of their own, so asking for many keeps no staff link from being sent", async () => {
    const outbox = createOutbox({
      transport: { send: () => Promise.resolve() },
      log: () => undefined,
    });
    const links = outbox.room("link");
    for (let n = 0; n < 10; n += 1) outbox.enqueue(code("staff@example.org"));
    expect(() => {
      outbox.enqueue(code("staff@example.org"));
    }).toThrow(MailRefusedError);
    expect(outbox.room("link")).toBe(links);
    outbox.enqueue(
      renderPasswordReset(
        {
          email: "staff@example.org",
          token: "A".repeat(43),
          requestedBy: "self",
          expiresAt: new Date(Date.now() + 600_000).toISOString(),
        },
        "https://admin.example.org",
      ),
    );
    await outbox.idle();
    await outbox.close();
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
