// A dictionary entry's parts in the public output (T-175b): part of speech
// as its list label, pronunciation, translations and other spellings, only
// from public fields the site doesn't hide, cut to length, and only for a
// record of the dictionary template. Every word is invented.
import { describe, expect, it } from "vitest";
import {
  DICTIONARY_TEMPLATE_KEY,
  MAX_DICTIONARY_CHARS,
  PARTS_OF_SPEECH,
  publicOutput,
  type FieldTemplate,
  type PublicOutput,
  type PublicRecord,
  type Validated,
} from "./index.js";
import {
  accessionsFor,
  BASE,
  CHECKERS,
  CNE,
  FIELDS,
  MAPPING,
  field,
  idsOf,
  nowOf,
  record,
  template,
  viewOf,
} from "./public-output.fixtures.js";

const WORD_FIELDS = [
  ...FIELDS,
  field({ key: "part_of_speech", kind: "list", options: PARTS_OF_SPEECH }),
  field({ key: "pronunciation" }),
  field({ key: "translations", repeatable: true }),
  field({ key: "variants", repeatable: true }),
];
const WORD_TPL: FieldTemplate = template(WORD_FIELDS, DICTIONARY_TEMPLATE_KEY);
const STAFF_TPL: FieldTemplate = template(
  WORD_FIELDS.map((f) => (f.key === "translations" ? { ...f, visibility: "staff" as const } : f)),
  DICTIONARY_TEMPLATE_KEY,
);

function out(
  view: PublicRecord,
  key: string,
  hiddenFields?: readonly string[],
): Validated<PublicOutput> {
  return publicOutput(
    view,
    { ...MAPPING, template: key },
    {
      ...nowOf(view),
      baseUrl: BASE,
      accessions: accessionsFor(view),
      published: [view.id],
      checkers: CHECKERS,
      identifiers: idsOf(view),
      ...(hiddenFields === undefined ? {} : { hiddenFields }),
    },
  );
}

function ok(result: Validated<PublicOutput>): PublicOutput {
  if (!result.ok) throw new Error(JSON.stringify(result.issues));
  return result.value;
}

const fields = {
  rights: { uri: CNE },
  part_of_speech: "noun",
  pronunciation: "ˈa.bu.la",
  translations: ["English: grandmother", "Spanish: abuela"],
  variants: ["abula", "abwela"],
};
const word = (key: string, values: Record<string, unknown> = fields) =>
  record("archival_unit", "abuela", values as never, { templateKey: key });

describe("dictionaryEntry", () => {
  it("gives the part of speech's label, the pronunciation, translations and spellings", () => {
    const w = word(DICTIONARY_TEMPLATE_KEY);
    const o = ok(out(viewOf([w], w.id, WORD_TPL), DICTIONARY_TEMPLATE_KEY));
    expect(o.dictionaryEntry).toEqual({
      partOfSpeech: "Noun",
      pronunciation: "ˈa.bu.la",
      translations: ["English: grandmother", "Spanish: abuela"],
      variants: ["abula", "abwela"],
    });
  });

  it("leaves out staff fields and those the site hides", () => {
    const w = word(DICTIONARY_TEMPLATE_KEY);
    const staff = ok(out(viewOf([w], w.id, STAFF_TPL), DICTIONARY_TEMPLATE_KEY));
    expect(staff.dictionaryEntry?.translations).toBeUndefined();
    expect(JSON.stringify(staff)).not.toContain("grandmother");
    const hidden = ok(
      out(viewOf([w], w.id, WORD_TPL), DICTIONARY_TEMPLATE_KEY, ["variants", "pronunciation"]),
    );
    expect(hidden.dictionaryEntry).toEqual({
      partOfSpeech: "Noun",
      translations: ["English: grandmother", "Spanish: abuela"],
    });
  });

  it("is absent for another template, or with nothing to give", () => {
    const other = word("out");
    const plain = ok(out(viewOf([other], other.id, template(WORD_FIELDS)), "out"));
    expect("dictionaryEntry" in plain).toBe(false);
    const empty = word(DICTIONARY_TEMPLATE_KEY, { rights: { uri: CNE } });
    expect(
      "dictionaryEntry" in ok(out(viewOf([empty], empty.id, WORD_TPL), DICTIONARY_TEMPLATE_KEY)),
    ).toBe(false);
  });

  it("cuts a long value", () => {
    const w = word(DICTIONARY_TEMPLATE_KEY, {
      rights: { uri: CNE },
      pronunciation: `a b ${"x".repeat(MAX_DICTIONARY_CHARS)}`,
    });
    const o = ok(out(viewOf([w], w.id, WORD_TPL), DICTIONARY_TEMPLATE_KEY));
    expect(o.dictionaryEntry?.pronunciation).toHaveLength(MAX_DICTIONARY_CHARS);
    expect(o.dictionaryEntry?.pronunciation?.startsWith("a b ")).toBe(true);
  });
});
