// A reminder of dates coming up (S-629, D-710): its words by what it is
// about, the outbox's bulk lane, and the same refusals as care's. Invented.
import { describe, expect, it } from "vitest";
import { laneOf } from "./mail-outbox.js";
import { MailContentError, renderDateReminder } from "./mail-messages.js";

const ORIGIN = "https://admin.example.org";
const base = {
  about: "rights" as const,
  email: "rights@example.org",
  organizationName: "Invented Historical Society",
  lines: [{ what: "A license ends: A.", target: "Invented <b>print</b>", dueOn: "2027-01-31" }],
};

describe("renderDateReminder", () => {
  it("says what ends, with a sign-in link and nothing as markup", () => {
    const mail = renderDateReminder({ ...base, note: "Renew it." }, ORIGIN);
    expect(laneOf(mail.kind)).toBe("bulk");
    expect(mail.subject).toBe("Rights or licenses are ending");
    expect(mail.text).toContain("2027-01-31: A license ends: A. (Invented <b>print</b>)");
    expect(mail.text).toContain("Renew it.");
    expect(mail.text).toContain(`${ORIGIN}/sign-in`);
    expect(mail.html).not.toContain("<b>");
  });

  it("refuses an unknown subject, and hidden text", () => {
    for (const bad of [
      { ...base, about: "constructor" as never },
      { ...base, note: "bell\u0007" },
      { ...base, lines: [] },
    ]) {
      expect(() => renderDateReminder(bad, ORIGIN)).toThrow(MailContentError);
    }
  });
});
