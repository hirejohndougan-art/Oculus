// The audit trail's lines for a recording's tracks (S-361), and for changes
// held for approval (S-523). Every name is invented.
import { describe, expect, it } from "vitest";
import { trackText } from "./Audit";
import type { AuditEntry } from "./types";

type Line = Extract<AuditEntry, { type: "track" }>;

const line = (kind: Line["kind"], extra: Partial<Line> = {}): Line => ({
  type: "track",
  at: "2026-12-20T04:00:00.000Z",
  actor: "user:11111111-1111-4111-8111-111111111111",
  actorName: "Invented Cataloger",
  eventId: "7",
  kind,
  recordId: "33333333-3333-4333-8333-333333333333",
  title: "An invented interview",
  fileId: "44444444-4444-4444-8444-444444444444",
  trackId: "55555555-5555-4555-8555-555555555555",
  trackKind: "captions",
  language: "en",
  label: "English",
  ...extra,
});

describe("a track change's line (S-361, S-523)", () => {
  it.each([
    ["added", "Added the captions “English” (en) to a recording on “An invented interview”"],
    [
      "asked_add",
      "Added the captions “English” (en) to a recording on “An invented interview”, held for approval",
    ],
    [
      "asked_remove",
      "Asked to remove the captions “English” (en) of a recording on “An invented interview”, held for approval",
    ],
    [
      "approved",
      "Approved the change of the captions “English” (en) of a recording on “An invented interview”",
    ],
    [
      "rejected",
      "Rejected the change of the captions “English” (en) of a recording on “An invented interview”",
    ],
    [
      "withdrawn",
      "Took back the change of the captions “English” (en) of a recording on “An invented interview”",
    ],
  ] as const)("says what %s means", (kind, words) => {
    expect(trackText(line(kind))).toBe(words);
  });

  it("names a deleted record without inventing one", () => {
    expect(trackText(line("closed", { title: null, language: "", trackKind: "chapters" }))).toBe(
      "Closed the waiting change of the chapters “English”: the recording was taken off a deleted record",
    );
  });
});
