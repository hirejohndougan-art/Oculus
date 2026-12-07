// The one-line outcome of an automatic event (T-159b2): cut between whole
// characters, never half a surrogate pair, so a long place path with an
// emoji can't make a move or merge fail.
import { MAX_EVENT_LINE } from "@oculus/core";
import { describe, expect, it } from "vitest";
import { eventLine } from "./collection-events.js";

describe("eventLine", () => {
  it("keeps a short line, flattening line breaks", () => {
    expect(eventLine("  Rehoused in\nBox 1 ")).toBe("Rehoused in Box 1");
  });

  it("cuts a long line between whole characters, with an ellipsis", () => {
    for (let pad = 0; pad < 4; pad += 1) {
      const text = `${"x".repeat(MAX_EVENT_LINE - 3 + pad)}📦📦📦 and more`;
      const line = eventLine(text);
      expect(line.length).toBeLessThanOrEqual(MAX_EVENT_LINE);
      expect(line.endsWith("…")).toBe(true);
      // No lone surrogate anywhere.
      expect(
        /[\uD800-\uDBFF](?![\uDC00-\uDFFF])|(?<![\uD800-\uDBFF])[\uDC00-\uDFFF]/.test(line),
      ).toBe(false);
    }
  });
});
