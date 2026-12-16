// The first-time path's rules (S-543, D-579): which plain words a field
// gets, which fields wait for experienced archivists, where the path starts
// on, and every entry's words in the catalog, none of them saying the same
// thing twice.
import { describe, expect, it } from "vitest";
import type { FieldDefinition } from "../records/model";
import { t } from "../i18n";
import {
  EXPERT_STEP,
  PLAIN_KEYS,
  firstTimeSteps,
  isExpertField,
  plainKeyOf,
  plainWords,
  repeatedText,
  startsFirstTime,
} from "./plain";
import { stepsFromTemplate } from "./model";

const f = (key: string, label: string, extra: Partial<FieldDefinition> = {}): FieldDefinition => ({
  key,
  label,
  kind: "text",
  required: false,
  repeatable: false,
  visibility: "public",
  inherited: false,
  ...extra,
});

describe("the first-time path's words (S-543)", () => {
  it("gives a template field the plain words its kind and name call for", () => {
    expect(
      plainKeyOf(f("subject_uri", "Subject heading (LCSH)", { kind: "controlled_term" })),
    ).toBe("subject");
    expect(plainKeyOf(f("description", "Description", { kind: "long_text" }))).toBe("description");
    expect(plainKeyOf(f("date", "Date", { kind: "date" }))).toBe("date");
    expect(plainKeyOf(f("storage_location", "Storage location"))).toBe("storage");
    expect(plainKeyOf(f("r", "Rights", { kind: "rights" }))).toBe("rights");
    expect(plainKeyOf(f("acquisition_note", "Acquisition note"))).toBe("source");
    expect(plainKeyOf(f("date_note", "Date note"))).toBe("notes");
    expect(plainKeyOf(f("local_number", "Identifier", { kind: "identifier" }))).toBe("identifier");
    expect(plainKeyOf(f("x", "Something else"))).toBeUndefined();
  });

  it("keeps identifiers, authority addresses and description rules for experienced archivists", () => {
    expect(isExpertField(f("id", "Identifier", { kind: "identifier" }))).toBe(true);
    expect(isExpertField(f("authority_uri", "Authority URI"))).toBe(true);
    expect(isExpertField(f("level", "Level of description"))).toBe(true);
    expect(isExpertField(f("rules", "Rules or conventions"))).toBe(true);
    expect(isExpertField(f("description", "Description"))).toBe(false);
    // A required field is never put out of the way.
    const steps = stepsFromTemplate({
      key: "t",
      label: "T",
      appliesTo: ["object"],
      fields: [
        f("a", "Identifier", { kind: "identifier", required: true }),
        f("b", "Identifier 2", { kind: "identifier" }),
      ],
    });
    expect(steps.map((s) => s.expert === true)).toEqual([false, true]);
  });

  it("puts the expert steps behind one optional step, off until it is turned on", () => {
    const gate = { key: EXPERT_STEP };
    const steps = [{ key: "a" }, { key: "x", expert: true }, { key: "b" }];
    expect(firstTimeSteps(steps, false, gate).map((s) => s.key)).toEqual(["a", "b", EXPERT_STEP]);
    expect(firstTimeSteps(steps, true, gate).map((s) => s.key)).toEqual([
      "a",
      "b",
      EXPERT_STEP,
      "x",
    ]);
    expect(firstTimeSteps([{ key: "a" }], false, gate).map((s) => s.key)).toEqual(["a"]);
  });

  it("starts on for people without an experienced role, and keeps their own choice", () => {
    expect(startsFirstTime(undefined, ["cataloger"])).toBe(true);
    expect(startsFirstTime(undefined, ["cataloger", "reviewer"])).toBe(false);
    expect(startsFirstTime(undefined, ["site_manager"])).toBe(false);
    expect(startsFirstTime(undefined, undefined)).toBe(false);
    expect(startsFirstTime(false, ["cataloger"])).toBe(false);
    expect(startsFirstTime(true, ["site_manager"])).toBe(true);
  });

  it("has every entry's words in the catalog, none saying the same thing twice", () => {
    for (const key of PLAIN_KEYS) {
      const words = plainWords(key);
      expect(words, key).toBeDefined();
      if (words === undefined) continue;
      expect(words.example, key).not.toBe("");
      // The archival name a template would give it is never the plain question.
      expect(repeatedText(key.replace(/_/g, " "), words), key).toEqual([]);
      // Nothing too long to read on a phone in one go.
      expect(words.explain.length, key).toBeLessThan(260);
    }
    expect(plainWords("no-such-entry")).toBeUndefined();
    expect(t("wizard.first_time.toggle")).not.toBe("wizard.first_time.toggle");
  });

  it("finds a step that would say the same thing twice", () => {
    expect(
      repeatedText("Topics", { question: "Topics", why: "a", explain: "b", example: "c" }),
    ).toEqual(["question"]);
    expect(
      repeatedText("Topics", { question: "Q", why: "same", explain: "Same", example: "" }),
    ).toEqual(["why"]);
  });
});
