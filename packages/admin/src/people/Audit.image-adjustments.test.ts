// The audit trail's lines for a picture's adjustments (S-437b5): what was
// set, as a short list, or the reset. Every name is invented.
import { describe, expect, it } from "vitest";
import { imageAdjustmentText } from "./Audit";
import type { AuditEntry } from "./types";

type Line = Extract<AuditEntry, { type: "image_adjustment" }>;

const none = {
  turns: 0,
  flip: false,
  brightness: 0,
  contrast: 0,
  invert: false,
  greyscale: false,
};

const line = (extra: Partial<Line> = {}): Line => ({
  type: "image_adjustment",
  at: "2026-12-14T04:00:00.000Z",
  actor: "user:11111111-1111-4111-8111-111111111111",
  actorName: "Invented Cataloger",
  eventId: "22222222-2222-4222-8222-222222222222",
  reset: false,
  recordId: "33333333-3333-4333-8333-333333333333",
  title: "Invented cemetery scans",
  fileId: "44444444-4444-4444-8444-444444444444",
  adjust: { ...none, turns: 2 },
  ...extra,
});

describe("a picture's adjustment line (S-437b5)", () => {
  it("lists what was set", () => {
    expect(imageAdjustmentText(line())).toBe(
      "Adjusted a picture of “Invented cemetery scans”: turned half way",
    );
    expect(
      imageAdjustmentText(
        line({
          adjust: {
            ...none,
            turns: 3,
            flip: true,
            crop: { x: 0, y: 0, width: 1, height: 1 },
            invert: true,
          },
        }),
      ),
    ).toBe(
      "Adjusted a picture of “Invented cemetery scans”: turned a quarter left, flipped, cropped, tone changed",
    );
  });

  it("says a reset, and a recipe it can't read, plainly", () => {
    expect(imageAdjustmentText(line({ reset: true, adjust: null }))).toBe(
      "Put a picture of “Invented cemetery scans” back as uploaded",
    );
    expect(imageAdjustmentText(line({ adjust: null, title: null }))).toMatch(
      /^Adjusted a picture of /,
    );
  });
});
