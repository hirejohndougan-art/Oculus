// The audit trail's lines for held file changes (S-112): what each step
// says, with the file and record named as text. Every name is invented.
import { describe, expect, it } from "vitest";
import { fileHoldText } from "./Audit";
import type { AuditEntry } from "./types";

type Line = Extract<AuditEntry, { type: "file_hold" }>;

const line = (kind: string, change: string, extra: Partial<Line> = {}): Line => ({
  type: "file_hold",
  at: "2026-12-01T04:00:00.000Z",
  actor: "user:11111111-1111-4111-8111-111111111111",
  actorName: "Invented Manager",
  holdId: "22222222-2222-4222-8222-222222222222",
  kind,
  change,
  recordId: "33333333-3333-4333-8333-333333333333",
  title: "An invented letter",
  deleted: false,
  fileId: "44444444-4444-4444-8444-444444444444",
  fileName: "letter.txt",
  reason: null,
  ...extra,
});

describe("a held file change's line (S-112)", () => {
  it("says what was asked and decided, for an upload and a removal", () => {
    expect(fileHoldText(line("asked", "attach"))).toBe(
      "Added “letter.txt” to “An invented letter”, held for approval",
    );
    expect(fileHoldText(line("approved", "attach"))).toBe(
      "Approved adding “letter.txt” to “An invented letter”",
    );
    expect(fileHoldText(line("rejected", "remove"))).toBe(
      "Rejected removing “letter.txt” from “An invented letter”: it stays",
    );
    expect(fileHoldText(line("withdrawn", "remove"))).toBe(
      "Took back removing “letter.txt” from “An invented letter”",
    );
  });

  it("names a file or record that is gone without inventing one", () => {
    expect(
      fileHoldText(
        line("closed", "attach", { fileName: null, title: null, deleted: true, reason: "x" }),
      ),
    ).toBe("Closed the waiting addition of a file: the record was deleted");
    expect(fileHoldText(line("approved", "remove", { fileName: null, title: null }))).toBe(
      "Approved removing a file from a deleted record",
    );
  });
});
