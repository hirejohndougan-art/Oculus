// The audit trail's lines for page text changes (S-394): which page of which
// record, and what happened. Every name is invented.
import { describe, expect, it } from "vitest";
import { pageTextText } from "./Audit";
import type { AuditEntry } from "./types";

type Line = Extract<AuditEntry, { type: "page_text" }>;

const line = (kind: Line["kind"], extra: Partial<Line> = {}): Line => ({
  type: "page_text",
  at: "2026-12-14T04:00:00.000Z",
  actor: "user:11111111-1111-4111-8111-111111111111",
  actorName: "Invented Cataloger",
  eventId: "7",
  kind,
  recordId: "33333333-3333-4333-8333-333333333333",
  title: "An invented ledger",
  fileId: "44444444-4444-4444-8444-444444444444",
  page: 3,
  source: "person",
  public: false,
  length: 120,
  ...extra,
});

describe("a page text change's line (S-394)", () => {
  it("says what happened to which page of which record", () => {
    expect(pageTextText(line("added", { source: "machine" }))).toBe(
      "Read the text of page 3 of a file on “An invented ledger” by machine",
    );
    expect(pageTextText(line("added"))).toBe(
      "Added the text of page 3 of a file on “An invented ledger”",
    );
    expect(pageTextText(line("replaced"))).toBe(
      "Changed the text of page 3 of a file on “An invented ledger”",
    );
    expect(pageTextText(line("published", { public: true }))).toBe(
      "Published the text of page 3 of a file on “An invented ledger”",
    );
    expect(pageTextText(line("unpublished"))).toBe(
      "Took the text of page 3 of a file on “An invented ledger” off the public site",
    );
    expect(pageTextText(line("removed_with_file", { title: null }))).toContain(
      "Removed the text of page 3, with its file,",
    );
  });
});
