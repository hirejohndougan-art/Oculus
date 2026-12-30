// @vitest-environment jsdom
// Every kind of notification has words (T-202d), whatever the server sends
// with it: no key, no bare brace and no missing name shows on a screen.
import { describe, expect, it } from "vitest";
import {
  NOTIFICATION_GROUPS,
  NOTIFICATION_KINDS,
  isNotificationKind,
  notificationRule,
} from "@oculus/core/notifications";
import { t } from "../i18n";
import { note } from "./fixtures.fixtures";
import { notificationText } from "./words";

const DETAILS: Readonly<Record<string, readonly string[]>> = {
  item_messages: ["urgent"],
  condition_checks_due: ["late"],
  care_due: ["late"],
  rights_ending: ["late"],
  loan_due_soon: ["in", "out"],
  nagpra_due: [
    "summary",
    "summary_late",
    "inventory",
    "inventory_late",
    "notice",
    "notice_late",
  ].concat(["request", "request_late"]),
  change_turned_down: ["rejected", "closed"],
  import_finished: ["ead", "omeka", "newspaper"],
  import_failed: ["ead", "omeka", "newspaper"],
  backup_failed: ["failed", "missed"],
  files_newly_failed: ["no_email"],
  files_short_copies: ["none"],
  update_job_stopped: ["never_run", "unreadable", "stale"],
  sync_trouble: ["conflicts", "failed"],
};

describe("what notifications say", () => {
  it("has words for every kind and detail, for one and for many, with and without a name", () => {
    for (const kind of Object.keys(NOTIFICATION_KINDS)) {
      if (!isNotificationKind(kind)) throw new Error(kind);
      for (const detail of [undefined, ...(DETAILS[kind] ?? [])]) {
        for (const count of [1, 4]) {
          for (const name of [undefined, "Invented lamp"]) {
            const text = notificationText(
              note({
                kind,
                group: notificationRule(kind).group,
                count,
                on: "2026-12-31",
                ...(detail === undefined ? {} : { detail }),
                ...(name === undefined ? {} : { name }),
              }),
            );
            expect(text, kind).not.toMatch(/notifications\.kind|[{}]|undefined/);
            expect(text.trim().length, kind).toBeGreaterThan(10);
          }
        }
      }
    }
    for (const group of NOTIFICATION_GROUPS) {
      expect(t(`notifications.group.${group}`)).not.toContain("notifications.");
    }
  });

  it("reads as it should", () => {
    const say = (over: Parameters<typeof note>[0]) => notificationText(note(over));
    expect(say({ kind: "records_to_review", count: 1 })).toBe("1 record is waiting for review");
    expect(say({ kind: "records_to_review", count: 100, more: true })).toBe(
      "100+ records are waiting for review",
    );
    expect(say({ kind: "record_sent_back", name: "Quilt" })).toBe(
      '"Quilt" was sent back to you to finish',
    );
    expect(say({ kind: "records_published", count: 3 })).toBe(
      "3 records you sent for review were published",
    );
    // As many as are read at once: there may be more (S-1995).
    expect(say({ kind: "records_published", count: 200, more: true })).toBe(
      "200+ records you sent for review were published",
    );
    expect(say({ kind: "text_read", count: 200, more: true })).toBe(
      "The text you asked to be read is ready, for 200+ files",
    );
    expect(say({ kind: "nagpra_due", detail: "notice_late", on: "2026-12-01" })).toBe(
      "A NAGPRA notice is overdue: it was due Dec 1, 2026",
    );
    expect(say({ kind: "text_read", count: 1, name: "Letter" })).toBe(
      'The text you asked to be read is ready: "Letter"',
    );
    expect(say({ kind: "sign_in_alert", count: 1 })).toMatch(/for your account once in the last/);
  });
});
