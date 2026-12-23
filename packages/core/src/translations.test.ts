import { describe, expect, it } from "vitest";
import { EN } from "./catalogs/en.js";
import { ES } from "./catalogs/es.js";
import {
  translationChanges,
  TRANSLATION_FORMAT,
  TRANSLATION_LIMITS,
  exportTranslations,
  importTranslations,
} from "./translations.js";

const english = Object.freeze({
  "a.hello": "Hello",
  "a.count": "{count, plural, one {# record} other {# records}}",
  "a.name": "Welcome, {name}",
});

const file = (entries: unknown, language: unknown = "fr") =>
  JSON.stringify({ format: TRANSLATION_FORMAT, language, entries });

describe("exporting the message catalog for volunteers (T-139d)", () => {
  it("writes every English message in key order, with the translation so far", () => {
    const out = JSON.parse(exportTranslations("fr", english, { "a.hello": "Bonjour" })) as {
      format: string;
      language: string;
      entries: { key: string; english: string; text: string }[];
    };
    expect(out.format).toBe(TRANSLATION_FORMAT);
    expect(out.language).toBe("fr");
    expect(out.entries.map((e) => e.key)).toEqual(["a.count", "a.hello", "a.name"]);
    expect(out.entries.find((e) => e.key === "a.hello")).toEqual({
      key: "a.hello",
      english: "Hello",
      text: "Bonjour",
    });
    expect(out.entries.find((e) => e.key === "a.name")?.text).toBe("");
  });

  it("refuses English and a language tag that isn't one", () => {
    expect(() => exportTranslations("en", english)).toThrow();
    expect(() => exportTranslations("not a language", english)).toThrow();
  });

  it("round-trips the real catalog: what is exported for Spanish imports back unchanged", () => {
    const back = importTranslations(exportTranslations("es", EN, ES), EN);
    expect(back.ok).toBe(true);
    if (!back.ok) return;
    expect(back.problems).toEqual([]);
    expect(back.catalog).toEqual(ES);
    expect(back.untranslated).toBe(Object.keys(EN).length - Object.keys(ES).length);
  });
});

describe("importing a volunteer's file (T-139d)", () => {
  it("takes the messages that pass and says why it refused the others", () => {
    const result = importTranslations(
      file([
        { key: "a.hello", text: "Bonjour" },
        { key: "a.count", text: "{count, plural, one {# fiche} other {# fiches}}" },
        { key: "a.name", text: "Bienvenue, {nom}" },
        { key: "a.unknown", text: "x" },
        { key: "a.hello", text: "again" },
      ]),
      english,
    );
    expect(result.ok).toBe(true);
    if (!result.ok) return;
    expect(result.language).toBe("fr");
    expect(result.catalog).toEqual({
      "a.hello": "Bonjour",
      "a.count": "{count, plural, one {# fiche} other {# fiches}}",
    });
    expect(result.problems).toHaveLength(3);
    expect(result.problems.join("\n")).toContain("a.name: names {nom} where English names {name}");
    expect(result.problems.join("\n")).toContain("isn't a message of Oculus");
    expect(result.problems.join("\n")).toContain("a.hello: given more than once");
  });

  it("counts empty entries as not translated yet", () => {
    const result = importTranslations(file([{ key: "a.hello", text: "  " }]), english);
    expect(result).toMatchObject({ ok: true, untranslated: 1, catalog: {} });
  });

  it("never takes a key English lacks, whatever it is called", () => {
    const text = file([
      { key: "__proto__", text: "x" },
      { key: "constructor", text: "x" },
      { key: "toString", text: "x" },
    ]);
    const result = importTranslations(text, english);
    expect(result.ok && Object.keys(result.catalog)).toEqual([]);
    expect(Object.getPrototypeOf(result.ok ? result.catalog : {})).toBe(Object.prototype);
    expect(result.problems).toHaveLength(3);
  });

  it("refuses control characters and over-long messages", () => {
    const result = importTranslations(
      file([
        { key: "a.hello", text: "Bon\u0000jour" },
        { key: "a.name", text: `x{name}${"y".repeat(TRANSLATION_LIMITS.textChars)}` },
      ]),
      english,
    );
    expect(result.ok && result.catalog).toEqual({});
    expect(result.problems).toHaveLength(2);
  });

  it("refuses a file that isn't a translations file at all", () => {
    for (const text of [
      "not json",
      "[]",
      "null",
      JSON.stringify({ format: "other", language: "fr", entries: [] }),
      file([], "en"),
      file([], 7),
      file("nope"),
      "x".repeat(TRANSLATION_LIMITS.fileChars + 1),
    ]) {
      const result = importTranslations(text, english);
      expect(result.ok).toBe(false);
      expect(result.problems.length).toBeGreaterThan(0);
    }
  });

  it("copes with entries that aren't objects", () => {
    const result = importTranslations(
      file([null, 3, "x", { key: 4 }, { key: "a.hello" }]),
      english,
    );
    expect(result.ok).toBe(true);
    expect(result.problems).toHaveLength(5);
  });
});

describe("what a proposal would change (T-139d)", () => {
  it("lists new and different translations in key order, and leaves out repeats", () => {
    const english = { "a.one": "One", "b.two": "Two", "c.three": "Three" };
    const current = { "a.one": "Uno", "b.two": "Dos" };
    const proposed = { "c.three": "Tres", "b.two": "Dos", "a.one": "Una", "z.other": "Otro" };
    expect(translationChanges(english, current, proposed)).toEqual([
      { key: "a.one", english: "One", before: "Uno", after: "Una" },
      { key: "c.three", english: "Three", before: undefined, after: "Tres" },
    ]);
    expect(translationChanges(english, current, {})).toEqual([]);
  });

  it("holds the whole of Oculus in one file, whatever the language (S-469)", async () => {
    const { ALL_ENGLISH, loadWholeCatalog } = await import("./all-words.js");
    const spanish = (await loadWholeCatalog("es")) ?? {};
    const file = exportTranslations("es", ALL_ENGLISH, spanish);
    expect(file.length).toBeLessThan(TRANSLATION_LIMITS.fileChars / 2);
    const back = importTranslations(file, ALL_ENGLISH);
    expect(back.ok && [back.problems, back.untranslated]).toEqual([[], 0]);
    expect(back.ok && translationChanges(ALL_ENGLISH, spanish, back.catalog)).toEqual([]);
  });
});
