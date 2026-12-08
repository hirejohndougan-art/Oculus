// The wizard framework's pure parts (T-179, D-385): steps from a template,
// moving between them, "not sure", what is still needed, and the review.
import { describe, expect, it } from "vitest";
import type { FieldDefinition, FieldTemplate } from "../records/model";
import {
  REVIEW_STEP,
  fieldStepKey,
  markNotSure,
  nextStep,
  previousStep,
  progressOf,
  resumeStep,
  reviewAnswer,
  stepsFromTemplate,
  stillNeeded,
} from "./model";

const field = (key: string, extra: Partial<FieldDefinition> = {}): FieldDefinition => ({
  key,
  label: key.toUpperCase(),
  kind: "text",
  required: false,
  repeatable: false,
  visibility: "public",
  inherited: false,
  ...extra,
});

const TEMPLATE: FieldTemplate = {
  key: "letter",
  label: "Letter",
  appliesTo: ["archival_unit"],
  fields: [
    field("date", { kind: "date" }),
    field("sender", { required: true, help: "Who wrote it." }),
    field("box", { inherited: true }),
    field("parts", { kind: "group" }),
    field("object_number"),
  ],
};

describe("wizard steps (T-179)", () => {
  it("are one per field the template asks, in its order, with why it is asked", () => {
    const steps = stepsFromTemplate(TEMPLATE);
    expect(steps.map((s) => s.fieldKey)).toEqual(["date", "sender", "object_number"]);
    expect(steps[0]?.why).toContain("period");
    expect(steps[1]).toMatchObject({ required: true, allowNotSure: false, why: "Who wrote it." });
    expect(steps[2]).toMatchObject({ required: false, allowNotSure: true });
  });

  it("differ by template, and a standard can require a step", () => {
    const steps = stepsFromTemplate(TEMPLATE, {
      requiredBy: { object_number: "Spectrum 5.1 minimum" },
      skip: new Set(["date"]),
    });
    expect(steps.map((s) => s.fieldKey)).toEqual(["sender", "object_number"]);
    expect(steps[1]).toMatchObject({
      required: true,
      allowNotSure: false,
      standard: "Spectrum 5.1 minimum",
    });
    expect(stepsFromTemplate(TEMPLATE, { only: (f) => f.kind === "date" })).toHaveLength(1);
  });

  it("move forward to the review and back, and resume where they were", () => {
    const steps = stepsFromTemplate(TEMPLATE);
    const [a, b, c] = steps.map((s) => s.key);
    expect(nextStep(steps, a ?? "")).toBe(b);
    expect(nextStep(steps, c ?? "")).toBe(REVIEW_STEP);
    expect(previousStep(steps, REVIEW_STEP)).toBe(c);
    expect(previousStep(steps, a ?? "")).toBeUndefined();
    expect(progressOf(steps, b ?? "")).toEqual({ number: 2, total: 4 });
    expect(progressOf(steps, REVIEW_STEP)).toEqual({ number: 4, total: 4 });
    expect(resumeStep(steps, "gone")).toBe(a);
    expect(resumeStep(steps, REVIEW_STEP)).toBe(REVIEW_STEP);
    expect(fieldStepKey("Odd Key!")).toBe("field-odd-key-");
  });

  it("never dead-end on not sure; a required step left open is listed, not blocking the way", () => {
    const steps = stepsFromTemplate(TEMPLATE);
    let position = { step: steps[0]?.key ?? "", notSure: [] as readonly string[] };
    position = markNotSure(position, "field-date", true);
    expect(position.notSure).toEqual(["field-date"]);
    expect(markNotSure(position, "field-date", false).notSure).toEqual([]);
    const needed = stillNeeded(steps, position, () => false);
    expect(needed.map((s) => s.fieldKey)).toEqual(["sender"]);
    expect(stillNeeded(steps, position, () => true)).toEqual([]);
    expect(reviewAnswer(steps[0] as never, position, "1901")).toEqual({ kind: "not_sure" });
    expect(reviewAnswer(steps[2] as never, position, " ")).toEqual({ kind: "unanswered" });
    expect(reviewAnswer(steps[2] as never, position, "A1")).toEqual({ kind: "answer", text: "A1" });
  });
});

describe("the full form from a wizard (T-179)", () => {
  it("takes only a draft's shape from the router's state", async () => {
    const { fromWizard } = await import("../records/RecordEditor");
    const draft = {
      kind: "agent",
      title: "Invented Ada",
      templateKey: "t",
      recordTypeKey: "",
      level: "",
      parentId: "",
      mediaType: "",
      represents: "",
      agentType: "person",
      lat: "",
      lng: "",
      fields: { note: "x" },
    };
    expect(fromWizard({ fromWizard: draft })).toEqual(draft);
    expect(fromWizard(null)).toBeUndefined();
    expect(fromWizard({ fromWizard: { ...draft, title: 3 } })).toBeUndefined();
    expect(fromWizard({ fromWizard: { ...draft, fields: [] } })).toBeUndefined();
  });
});
