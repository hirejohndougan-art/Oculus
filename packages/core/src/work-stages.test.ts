// Custom working stages (T-193, D-470): a set's shape, which set a record
// uses, what a move needs, and which checks a record fails.
import { describe, expect, it } from "vitest";
import {
  planStageMove,
  removedStageKeys,
  stageCheckIssues,
  stageFieldFilled,
  stageSetFor,
  validateStageSet,
  type StageSetDefinition,
} from "./work-stages.js";

const photoSet = {
  label: "Photograph workflow",
  appliesTo: { kind: "object" },
  stages: [
    { key: "needs_photo", label: "Needs photography", movers: ["scanner", "site_manager"] },
    { key: "photographed", label: "Photographed", needsImage: true },
    {
      key: "cataloged",
      label: "Cataloged",
      requiredFields: ["description", "title"],
      note: "Describe what is seen, not what is guessed.",
    },
    { key: "proofread", label: "Proofread", movers: ["reviewer"] },
    { key: "ready", label: "Ready to publish" },
  ],
};

function valid(input: unknown): StageSetDefinition {
  const r = validateStageSet(input);
  if (!r.ok) throw new Error(JSON.stringify(r.issues));
  return r.value;
}

const codes = (input: unknown): string[] => {
  const r = validateStageSet(input);
  return r.ok ? [] : r.issues.map((i) => i.code);
};

describe("stage sets (T-193)", () => {
  it("accepts a set and fills in the defaults", () => {
    const set = valid(photoSet);
    expect(set.label).toBe("Photograph workflow");
    expect(set.appliesTo).toEqual({ kind: "object" });
    expect(set.stages.map((s) => s.key)).toEqual([
      "needs_photo",
      "photographed",
      "cataloged",
      "proofread",
      "ready",
    ]);
    expect(set.stages[1]).toEqual({
      key: "photographed",
      label: "Photographed",
      movers: [],
      requiredFields: [],
      needsImage: true,
    });
    expect(set.stages[2]?.note).toBe("Describe what is seen, not what is guessed.");
    expect(Object.isFrozen(set.stages)).toBe(true);
  });

  it("refuses bad shapes, keys, roles, fields and sizes", () => {
    expect(codes(null)).toEqual(["invalid_stage_set"]);
    expect(codes({ ...photoSet, extra: 1 })).toContain("unknown_property");
    expect(codes({ ...photoSet, label: " " })).toContain("invalid_label");
    expect(codes({ ...photoSet, appliesTo: { kind: "boat" } })).toContain("invalid_kind");
    expect(codes({ ...photoSet, appliesTo: { kind: "object", recordType: "Bad Type" } })).toContain(
      "invalid_record_type",
    );
    expect(codes({ ...photoSet, stages: [] })).toContain("no_stages");
    expect(
      codes({
        ...photoSet,
        stages: Array.from({ length: 21 }, (_, i) => ({ key: `s${String(i)}`, label: "S" })),
      }),
    ).toContain("too_many");
    expect(
      codes({
        ...photoSet,
        stages: [
          { key: "a", label: "A" },
          { key: "a", label: "B" },
        ],
      }),
    ).toContain("duplicate");
    expect(codes({ ...photoSet, stages: [{ key: "A-1", label: "A" }] })).toContain("invalid_key");
    expect(codes({ ...photoSet, stages: [{ key: "a", label: "A", movers: ["Boss!"] }] })).toContain(
      "invalid_item",
    );
    expect(
      codes({ ...photoSet, stages: [{ key: "a", label: "A", requiredFields: ["x", "x"] }] }),
    ).toContain("duplicate");
    expect(codes({ ...photoSet, stages: [{ key: "a", label: "A", needsImage: "yes" }] })).toContain(
      "invalid_flag",
    );
    expect(codes({ ...photoSet, stages: [{ key: "a", label: "A", note: "" }] })).toContain(
      "invalid_note",
    );
    expect(codes({ ...photoSet, stages: [{ key: "a", label: "A", note: "x\u0000" }] })).toContain(
      "invalid_note",
    );
  });

  it("accepts custom role keys beside the built-in roles", () => {
    const set = valid({ ...photoSet, stages: [{ key: "a", label: "A", movers: ["volunteer"] }] });
    expect(set.stages[0]?.movers).toEqual(["volunteer"]);
  });

  it("finds the set for a record type first, then the one for its kind", () => {
    const kindSet = { id: "k", definition: valid(photoSet) };
    const typed = {
      id: "t",
      definition: valid({ ...photoSet, appliesTo: { kind: "object", recordType: "photograph" } }),
    };
    const other = { id: "o", definition: valid({ ...photoSet, appliesTo: { kind: "agent" } }) };
    const sets = [other, kindSet, typed];
    expect(stageSetFor(sets, "object", "photograph")?.id).toBe("t");
    expect(stageSetFor(sets, "object", "textile")?.id).toBe("k");
    expect(stageSetFor(sets, "object", null)?.id).toBe("k");
    expect(stageSetFor(sets, "place", null)).toBeUndefined();
  });

  it("plans moves: checks only on the way forward, of every stage passed", () => {
    const set = valid(photoSet);
    const enter = planStageMove(set, null, "photographed");
    expect(enter.ok && enter.direction).toBe("enter");
    expect(enter.ok && enter.checks).toEqual([]);
    const one = planStageMove(set, "needs_photo", "photographed");
    expect(one.ok && one.from?.key).toBe("needs_photo");
    expect(one.ok && one.checks.map((s) => s.key)).toEqual(["needs_photo"]);
    const skip = planStageMove(set, "photographed", "ready");
    expect(skip.ok && skip.checks.map((s) => s.key)).toEqual([
      "photographed",
      "cataloged",
      "proofread",
    ]);
    const back = planStageMove(set, "proofread", "needs_photo");
    expect(back.ok && back.direction).toBe("back");
    expect(back.ok && back.checks).toEqual([]);
    const leave = planStageMove(set, "ready", null);
    expect(leave.ok && leave.direction).toBe("leave");
    const same = planStageMove(set, "ready", "ready");
    expect(!same.ok && same.issue.code).toBe("no_change");
    const unknown = planStageMove(set, "ready", "nowhere");
    expect(!unknown.ok && unknown.issue.code).toBe("unknown_stage");
    const gone = planStageMove(set, "nowhere", "ready");
    expect(!gone.ok && gone.issue.path).toEqual(["from"]);
  });

  it("says which checks a record fails, never quoting its values", () => {
    const set = valid(photoSet);
    const plan = planStageMove(set, "photographed", "ready");
    if (!plan.ok) throw new Error("plan");
    const failing = stageCheckIssues(plan.checks, {
      title: "Invented lantern",
      fields: { description: "   " },
      hasImage: false,
    });
    expect(failing.map((i) => [i.code, i.path.join(".")])).toEqual([
      ["needs_image", "files"],
      ["missing_field", "fields.description"],
    ]);
    expect(JSON.stringify(failing)).not.toContain("Invented lantern");
    expect(
      stageCheckIssues(plan.checks, {
        title: "Invented lantern",
        fields: { description: "A brass lantern." },
        hasImage: true,
      }),
    ).toEqual([]);
  });

  it("counts a value as filled unless it is blank, empty or all blank inside", () => {
    expect(stageFieldFilled(undefined)).toBe(false);
    expect(stageFieldFilled(null)).toBe(false);
    expect(stageFieldFilled("  ")).toBe(false);
    expect(stageFieldFilled([])).toBe(false);
    expect(stageFieldFilled(["", null])).toBe(false);
    expect(stageFieldFilled({ value: "" })).toBe(false);
    expect(stageFieldFilled({ value: "1890" })).toBe(true);
    expect(stageFieldFilled(0)).toBe(true);
    expect(stageFieldFilled(false)).toBe(true);
    expect(stageFieldFilled(["x"])).toBe(true);
  });

  it("names the stages a new version drops", () => {
    const before = valid(photoSet);
    const after = valid({ ...photoSet, stages: photoSet.stages.slice(0, 3) });
    expect(removedStageKeys(before, after)).toEqual(["proofread", "ready"]);
  });
});
