// The audit trail's lines for a record's TK and BC Labels (S-509): how many
// the record carries after the change, or that every one was taken off.
// Every name is invented.
import { describe, expect, it } from "vitest";
import { recordLabelsText } from "./Audit";
import type { AuditEntry } from "./types";

type Line = Extract<AuditEntry, { type: "record_labels" }>;

const line = (count: number, title: string | null = "An invented basket"): Line => ({
  type: "record_labels",
  at: "2026-12-15T04:00:00.000Z",
  actor: "user:11111111-1111-4111-8111-111111111111",
  actorName: "Invented Cataloger",
  eventId: "55555555-5555-4555-8555-555555555555",
  recordId: "33333333-3333-4333-8333-333333333333",
  title,
  count,
});

describe("a record's TK and BC Labels line (S-509)", () => {
  it("says how many the record carries now, or that none is left", () => {
    expect(recordLabelsText(line(1))).toBe(
      "Set the TK and BC Labels on “An invented basket”: 1 Label or Notice now",
    );
    expect(recordLabelsText(line(3))).toBe(
      "Set the TK and BC Labels on “An invented basket”: 3 Labels and Notices now",
    );
    expect(recordLabelsText(line(0))).toBe(
      "Took every TK and BC Label and Notice off “An invented basket”",
    );
    expect(recordLabelsText(line(0, null))).toBe(
      "Took every TK and BC Label and Notice off a deleted record",
    );
  });
});
