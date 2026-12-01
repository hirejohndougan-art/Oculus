// The deed form page's steps and language names (T-067c2b), without a
// database. Every block is invented.
import { describe, expect, it } from "vitest";
import type { DeedBlock } from "@oculus/core";
import { languageName, stepsOf } from "./deed-form-page.js";

const block = (id: string, type: DeedBlock["type"] = "shortAnswer"): DeedBlock => ({
  id,
  type,
  label: id,
});

describe("the form's steps", () => {
  it("makes each section a step, split again at its page breaks, leaving out empty ones", () => {
    const sections = [
      { title: "About you", blocks: [block("a"), block("b")] },
      {
        title: "Your gift",
        blocks: [
          block("break-0", "pageBreak"),
          block("c"),
          block("break-1", "pageBreak"),
          block("hidden"),
          block("break-2", "pageBreak"),
          block("d"),
          block("break-3", "pageBreak"),
        ],
      },
      { title: "Nothing shown", blocks: [block("hidden-too")] },
    ];
    const shown = new Set(["a", "b", "c", "d"]);
    expect(
      stepsOf(sections, shown).map((s) => [s.title, s.first, s.blocks.map((b) => b.id)]),
    ).toEqual([
      ["About you", true, ["a", "b"]],
      ["Your gift", true, ["c"]],
      ["Your gift", false, ["d"]],
    ]);
  });
});

describe("language names", () => {
  it("names a language in itself, capitalized, and falls back to the tag", () => {
    expect(languageName("es")).toBe("Español");
    expect(languageName("en")).toBe("English");
    expect(languageName("vi")).toBe("Tiếng Việt");
    expect(languageName("not a tag")).toBe("not a tag");
  });
});
