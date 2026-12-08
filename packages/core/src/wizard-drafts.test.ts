import { describe, expect, it } from "vitest";
import {
  MAX_WIZARD_CONTENTS,
  isWizardKey,
  validateWizardDraftContents,
  wizardDraftLabel,
} from "./wizard-drafts.js";

describe("wizard drafts (T-179)", () => {
  it("names wizards by lowercase keys", () => {
    expect(isWizardKey("add-person")).toBe(true);
    expect(isWizardKey("Add-Person")).toBe(false);
    expect(isWizardKey("")).toBe(false);
    expect(isWizardKey("a".repeat(41))).toBe(false);
    expect(isWizardKey(3)).toBe(false);
  });

  it("keeps a label of one line", () => {
    expect(wizardDraftLabel("  Mary \n Smith ")).toBe("Mary Smith");
    expect(wizardDraftLabel("")).toBeUndefined();
    expect(wizardDraftLabel("x".repeat(201))).toBeUndefined();
    expect(wizardDraftLabel("a\u0000b")).toBeUndefined();
  });

  it("accepts step, answers and not-sure keys", () => {
    const result = validateWizardDraftContents({
      step: "dates",
      answers: { title: "Smith, Mary", fields: { dates: "1880-1950" } },
      notSure: ["occupation"],
    });
    expect(result.ok).toBe(true);
    if (result.ok) expect(result.value.notSure).toEqual(["occupation"]);
  });

  it("refuses what isn't a draft", () => {
    expect(validateWizardDraftContents(null).ok).toBe(false);
    expect(validateWizardDraftContents([]).ok).toBe(false);
    expect(validateWizardDraftContents({ step: "a", answers: {}, notSure: [], x: 1 }).ok).toBe(
      false,
    );
    expect(validateWizardDraftContents({ step: "A B", answers: {}, notSure: [] }).ok).toBe(false);
    expect(validateWizardDraftContents({ step: "a", answers: [], notSure: [] }).ok).toBe(false);
    expect(validateWizardDraftContents({ step: "a", answers: {}, notSure: ["a", "a"] }).ok).toBe(
      false,
    );
    expect(validateWizardDraftContents({ step: "a", answers: {}, notSure: [3] }).ok).toBe(false);
  });

  it("refuses a draft too large to keep", () => {
    const big = { step: "a", answers: { t: "x".repeat(MAX_WIZARD_CONTENTS) }, notSure: [] };
    const result = validateWizardDraftContents(big);
    expect(result.ok).toBe(false);
    if (!result.ok) expect(result.issues[0]?.code).toBe("too_large");
  });

  it("keeps a copy without prototypes from the input", () => {
    const answers = JSON.parse('{"__proto__": {"polluted": true}, "title": "x"}') as object;
    const result = validateWizardDraftContents({ step: "a", answers, notSure: [] });
    expect(result.ok).toBe(true);
    expect(({} as Record<string, unknown>).polluted).toBeUndefined();
  });

  it("refuses text jsonb can't keep, and counts bytes", () => {
    const at = (answers: object) =>
      validateWizardDraftContents({ step: "a", answers, notSure: [] });
    expect(at({ t: "a\u0000b" }).ok).toBe(false);
    expect(at({ t: "\ud800" }).ok).toBe(false);
    expect(at({ ["k\u0000"]: "x" }).ok).toBe(false);
    expect(at({ t: "😀" }).ok).toBe(true);
    expect(at({ t: "é".repeat(MAX_WIZARD_CONTENTS / 2) }).ok).toBe(false);
  });
});
