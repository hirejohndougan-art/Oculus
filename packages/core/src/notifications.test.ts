// The registry's rules, a person's marks, and when a snooze ends (T-202a, D-820).
import { describe, expect, it } from "vitest";
import {
  NOTIFICATION_GROUPS,
  NOTIFICATION_KINDS,
  NO_MARKS,
  isTimeZone,
  kindOfKey,
  markedNotification,
  notificationKey,
  snoozeUntil,
  type NotificationFact,
} from "./notifications.js";

const at = (iso: string) => new Date(iso);
const iso = (d: Date | undefined) => d?.toISOString();

describe("the registry", () => {
  it("puts every kind in a known group, with a key that names it", () => {
    for (const [kind, rule] of Object.entries(NOTIFICATION_KINDS)) {
      expect(NOTIFICATION_GROUPS).toContain(rule.group);
      expect(kindOfKey(`${kind}:x`)).toBe(kind);
    }
    for (const bad of ["loan_overdue", "loan_overdue:", "nope:x", "loan_overdue:a b", 7, null]) {
      expect(kindOfKey(bad)).toBeUndefined();
    }
  });
});

describe("a person's marks", () => {
  const now = at("2026-12-23T15:00:00Z");
  const fact: NotificationFact = {
    kind: "public_submissions",
    id: "s1",
    level: 10,
    at: null,
    link: "/",
  };
  const mark = (marks: object, f = fact) => markedNotification(f, { ...NO_MARKS, ...marks }, now);

  it("hold for the level they were made at, so it shows again once worse", () => {
    expect(mark({ readLevel: 10, clearedLevel: 10 })).toMatchObject({ read: true, cleared: true });
    const worse = { ...fact, level: 11 };
    expect(mark({ readLevel: 10, clearedLevel: 10 }, worse)).toMatchObject({
      read: false,
      cleared: false,
    });
    expect(mark({ clearedLevel: 10 }, { ...fact, level: 9 }).cleared).toBe(true);
    expect(notificationKey(fact)).toBe(mark({}).key);
  });

  it("snooze until the time, not after", () => {
    expect(mark({ snoozedUntil: "2026-12-23T15:00:01.000Z" }).snoozedUntil).not.toBeNull();
    expect(mark({ snoozedUntil: "2026-12-23T15:00:00.000Z" }).snoozedUntil).toBeNull();
  });

  it("clear an urgent one too, until it happens again (S-3400)", () => {
    const urgent: NotificationFact = { ...fact, kind: "backup_failed" };
    expect(mark({ clearedLevel: 10 }, urgent)).toMatchObject({ urgent: true, cleared: true });
    expect(mark({ clearedLevel: 10 }, { ...urgent, level: 11 }).cleared).toBe(false);
  });

  it("clear a wrong-codes alert the person answers for, until there is a newer one (S-2200)", () => {
    const alert: NotificationFact = { ...fact, kind: "sign_in_alert", level: 5 };
    expect(mark({ clearedLevel: 5 }, alert)).toMatchObject({ urgent: true, cleared: true });
    expect(mark({ clearedLevel: 5 }, { ...alert, level: 6 }).cleared).toBe(false);
  });
});

describe("when a snooze ends", () => {
  // Wednesday, December 23, 2026, 9:10 AM Central.
  const now = at("2026-12-23T15:10:00Z");

  it("is on the person's own clock", () => {
    const zone = "America/Chicago";
    expect(iso(snoozeUntil("later_today", now, zone))).toBe("2026-12-23T19:00:00.000Z");
    expect(iso(snoozeUntil("tomorrow", now, zone))).toBe("2026-12-24T14:00:00.000Z");
    expect(iso(snoozeUntil("next_week", now, zone))).toBe("2026-12-28T14:00:00.000Z");
    expect(iso(snoozeUntil("2027-01-04", now, zone))).toBe("2027-01-04T14:00:00.000Z");
    // The same moment is already Thursday in Tokyo, and a half-hour zone keeps its half hour.
    expect(iso(snoozeUntil("tomorrow", now, "Asia/Tokyo"))).toBe("2026-12-24T23:00:00.000Z");
    expect(iso(snoozeUntil("tomorrow", now, "Asia/Kolkata"))).toBe("2026-12-24T02:30:00.000Z");
    expect(iso(snoozeUntil("tomorrow", now, "UTC"))).toBe("2026-12-24T08:00:00.000Z");
  });

  it("stays at 8:00 across a clock change", () => {
    // Clocks go forward in Chicago on March 14, 2027, and back on November 7.
    const zone = "America/Chicago";
    expect(iso(snoozeUntil("tomorrow", at("2027-03-13T18:00:00Z"), zone))).toBe(
      "2027-03-14T13:00:00.000Z",
    );
    expect(iso(snoozeUntil("tomorrow", at("2027-11-06T18:00:00Z"), zone))).toBe(
      "2027-11-07T14:00:00.000Z",
    );
  });

  it("goes to the coming Monday, a week on from a Monday", () => {
    expect(iso(snoozeUntil("next_week", at("2026-12-27T12:00:00Z"), "UTC"))).toBe(
      "2026-12-28T08:00:00.000Z",
    );
    expect(iso(snoozeUntil("next_week", at("2026-12-28T12:00:00Z"), "UTC"))).toBe(
      "2027-01-04T08:00:00.000Z",
    );
  });

  it("refuses what isn't still to come today, or isn't a day", () => {
    expect(snoozeUntil("later_today", at("2026-12-23T21:30:00Z"), "UTC")).toBeUndefined();
    for (const bad of ["2026-12-23", "2026-12-01", "2028-06-01", "2027-02-30", "soon", 5, null]) {
      expect(snoozeUntil(bad, now, "America/Chicago")).toBeUndefined();
    }
    expect(isTimeZone("America/Chicago")).toBe(true);
    for (const bad of ["Mars/Base", "", "../x", 3]) expect(isTimeZone(bad)).toBe(false);
  });
});
