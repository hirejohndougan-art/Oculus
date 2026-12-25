// The approved legal-page starter wording (T-102, D-213): word for word
// docs/LEGAL_PAGES.md, its placeholders the same list core refuses at
// publish, and its "include only if" paragraphs only for the features asked.
import { readFileSync } from "node:fs";
import { LEGAL_STARTER_PLACEHOLDERS } from "@oculus/core/site-accessibility";
import { describe, expect, it } from "vitest";
import {
  LEGAL_FEATURES,
  allStarterBlocks,
  bracketsIn,
  legalStarterBlocks,
  starterFeatures,
  starterPlaceholders,
  type LegalKind,
} from "./legal-starters";
import type { PageBlock } from "@oculus/core";
import { LEGAL_PAGES } from "./types";

const KINDS: readonly LegalKind[] = LEGAL_PAGES.map((l) => l.kind);
const textOf = (blocks: readonly PageBlock[]): string[] =>
  blocks.flatMap((b) =>
    b.type === "heading" ? [b.text] : b.type === "text" ? [...b.paragraphs] : [],
  );

/** LEGAL_PAGES.md as plain words: no bold or italic markers. */
const approved = readFileSync(new URL("../../../../docs/LEGAL_PAGES.md", import.meta.url), "utf8")
  .replaceAll("**", "")
  .replaceAll("*Last updated", "Last updated")
  .replaceAll("[date]*", "[date]");

describe("the legal pages' starter wording", () => {
  it("is LEGAL_PAGES.md's approved wording, word for word", () => {
    for (const kind of KINDS) {
      for (const text of textOf(allStarterBlocks(kind))) {
        expect(approved, text).toContain(text);
      }
    }
  });

  it("has the same placeholders core refuses at publish", () => {
    expect(starterPlaceholders()).toEqual(LEGAL_STARTER_PLACEHOLDERS);
  });

  it("puts in an 'include only if' block only for its feature", () => {
    const none = new Set<never>();
    const all = new Set(LEGAL_FEATURES.map((f) => f.id));
    for (const kind of KINDS) {
      const bare = textOf(legalStarterBlocks(kind, none)).join("\n");
      const full = textOf(legalStarterBlocks(kind, all)).join("\n");
      expect(textOf(legalStarterBlocks(kind, all))).toEqual(textOf(allStarterBlocks(kind)));
      for (const feature of starterFeatures(kind)) {
        const one = textOf(legalStarterBlocks(kind, new Set([feature]))).join("\n");
        expect(one.length).toBeGreaterThan(bare.length);
        expect(full.length).toBeGreaterThan(one.length - 1);
      }
    }
    expect(starterFeatures("privacy")).toEqual(LEGAL_FEATURES.map((f) => f.id));
    expect(textOf(legalStarterBlocks("privacy", none)).join("\n")).not.toContain("cookie so you");
  });

  it("fits a page: headings and text within the server's limits", () => {
    for (const kind of KINDS) {
      const blocks = allStarterBlocks(kind);
      expect(blocks.length).toBeLessThanOrEqual(50);
      for (const b of blocks) {
        if (b.type === "heading") expect(b.text.length).toBeLessThanOrEqual(200);
        if (b.type === "text") {
          expect(b.paragraphs.length).toBeLessThanOrEqual(50);
          for (const p of b.paragraphs) expect(p.length).toBeLessThanOrEqual(5000);
        }
      }
    }
  });

  it("finds bracketed spans, nested ones too, or only the outermost", () => {
    expect(bracketsIn("a [b [c] d] e [f]")).toEqual(["[b [c] d]", "[c]", "[f]"]);
    expect(bracketsIn("a [b [c] d] e [f]", true)).toEqual(["[b [c] d]", "[f]"]);
    expect(bracketsIn("none ] here [")).toEqual([]);
  });
});
