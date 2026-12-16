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
  profileOfTemplate,
  repeatedText,
  TEMPLATE_PROFILES,
  startsFirstTime,
} from "./plain";
import { COLLECTION_PROFILES, DEFAULT_PROFILE_KEY } from "@oculus/core/profiles";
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

describe("examples from the right kind of site (S-577)", () => {
  it("knows exactly the templates core's profiles give one kind of site other than local history", () => {
    const only: Record<string, string> = {};
    for (const profile of COLLECTION_PROFILES) {
      for (const key of profile.templates) {
        const holders = COLLECTION_PROFILES.filter((p) => p.templates.includes(key));
        if (holders.length === 1 && profile.key !== DEFAULT_PROFILE_KEY) only[key] = profile.key;
      }
    }
    expect({ ...TEMPLATE_PROFILES }).toEqual(only);
  });

  it("finds the kind of site a template belongs to, when only one profile lists it", () => {
    expect(profileOfTemplate("fine-art-object")).toBe("fine-art");
    expect(profileOfTemplate("library-book")).toBe("small-library");
    expect(profileOfTemplate("natural-history-specimen")).toBe("natural-history");
    expect(profileOfTemplate("anthropology-object")).toBe("anthropology-archaeology");
    expect(profileOfTemplate("dictionary-entry")).toBe("language-materials");
    // No language examples in the catalog yet: the local-history ones.
    expect(plainWords("item_title", "language-materials")?.example).toBe(
      plainWords("item_title")?.example,
    );
    // Local history keeps the examples everyone starts with; shared templates too.
    expect(profileOfTemplate("spectrum-object")).toBeUndefined();
    expect(profileOfTemplate("isaar-cpf-agent")).toBeUndefined();
    expect(profileOfTemplate("a-template-of-our-own")).toBeUndefined();
    expect(profileOfTemplate(undefined)).toBeUndefined();
  });

  it("gives the kind of site's example where the catalog has one, else the local-history one", () => {
    expect(plainWords("material", "fine-art")?.example).toBe(
      t("wizard.plain.material.example.fine_art"),
    );
    expect(plainWords("material", "fine-art")?.example).not.toBe(plainWords("material")?.example);
    // No library example for storage: the local-history one.
    expect(plainWords("storage", "small-library")?.example).toBe(plainWords("storage")?.example);
    expect(plainWords("material", "no-such-kind")?.example).toBe(plainWords("material")?.example);
  });

  it("marks a template's steps with its kind of site", () => {
    const steps = stepsFromTemplate({
      key: "fine-art-object",
      label: "Work of art",
      appliesTo: ["object"],
      fields: [f("medium", "Medium")],
    });
    expect(steps[0]?.plainProfile).toBe("fine-art");
    const plain = stepsFromTemplate({
      key: "spectrum-object",
      label: "Object",
      appliesTo: ["object"],
      fields: [f("medium", "Medium")],
    });
    expect(plain[0]?.plainProfile).toBeUndefined();
  });

  it("has an example for every kind of site's main questions, none repeating its own words", () => {
    for (const profile of [
      "fine-art",
      "anthropology-archaeology",
      "natural-history",
      "small-library",
    ]) {
      for (const key of [
        "item_title",
        "description",
        "creator",
        "material",
        "extent",
        "date",
        "subject",
        "place",
      ]) {
        const words = plainWords(key, profile);
        expect(words?.example, `${key} ${profile}`).toBe(
          t(`wizard.plain.${key}.example.${profile.replace(/-/g, "_")}`),
        );
        if (words !== undefined) expect(repeatedText("", words)).toEqual([]);
      }
    }
  });
});
