/** A record field with a value per language (S-468, D-792). */
import { describe, expect, it } from "vitest";
import {
  RECORD_TITLE,
  checkRecordAgainstTemplate,
  effectiveRecord,
  indexTemplates,
  publicOutput,
  publicOutputIn,
  publicView,
  validateTemplate,
  type CatalogRecord,
  type FieldDefinition,
  type PublicOutput,
  type PublishOptions,
} from "./index.js";
import { languageTag } from "./languages.js";
import {
  BASE,
  CHECKERS,
  CNE,
  FIELDS,
  MAPPING,
  accessionsFor,
  effectiveOf,
  field,
  idsOf,
  nowOf,
  record,
  template,
  viewOf,
} from "./public-output.fixtures.js";

const es = (of: string, more: Partial<FieldDefinition> = {}, language = "es") =>
  field({
    key: `${of.replace("@", "")}_${language}`,
    translationOf: { field: of, language },
    ...more,
  });
const LONG = { kind: "long_text" } as const;
const TRANSLATED = template([
  ...FIELDS,
  es(RECORD_TITLE),
  es("description", LONG),
  es("description", LONG, "fr"),
  es("creator", { inherited: true }),
]);

function codes(...extra: FieldDefinition[]): string[] {
  const checked = validateTemplate(template([...FIELDS, ...extra]));
  return checked.ok ? [] : checked.issues.map((i) => i.code);
}

function outOf(
  records: readonly CatalogRecord[],
  one: CatalogRecord,
  tpl = TRANSLATED,
  more: Partial<PublishOptions> = {},
  mapping: unknown = MAPPING,
): PublicOutput {
  const view = viewOf(records, one.id, tpl);
  const made = publicOutput(view, mapping, {
    ...nowOf(view),
    baseUrl: BASE,
    accessions: accessionsFor(view),
    published: [view.id],
    checkers: CHECKERS,
    identifiers: idsOf(view),
    ...more,
  });
  if (!made.ok) throw new Error(JSON.stringify(made.issues));
  return made.value;
}
const only = (fields: Record<string, unknown>) =>
  record("object", "Depot", { rights: { uri: CNE }, ...fields });

describe("a template's translations", () => {
  it("lets a text, a long text and the title have a value in another language", () => {
    expect(codes(es("description", LONG), es("description", LONG, "fr"), es(RECORD_TITLE))).toEqual(
      [],
    );
    expect(codes(es("donor_note", { visibility: "staff" }))).toEqual([]);
  });

  it("refuses one that names nothing, itself, or another translation", () => {
    expect(codes(es("nothing"))).toEqual(["unknown_original"]);
    expect(codes(field({ key: "a", translationOf: { field: "a", language: "es" } }))).toEqual([
      "unknown_original",
    ]);
    expect(codes(es("holder"), es("holder_es", {}, "fr"))).toEqual(["unknown_original"]);
  });

  it("refuses two in one language, and a tag that isn't one", () => {
    expect(codes(es("holder"), es("holder", { key: "again" }))).toEqual(["duplicate_translation"]);
    for (const tag of ["ES", "Spanish", "", "es_MX", "@title"]) {
      expect(codes(es("holder", { key: "x" }, tag))).toEqual(["invalid_language"]);
    }
  });

  it("keeps the same tags as the site's languages do", () => {
    for (const tag of ["es", "es-mx", "zh-hant-tw", "e", "es-", "es-m", "a-b-c", "spa"]) {
      const taken = codes(es("holder", { key: "x" }, tag)).length === 0;
      expect([tag, taken]).toEqual([tag, languageTag(tag) === tag]);
    }
  });

  it("refuses one that isn't its original's kind, or that others could see when the original is staff only", () => {
    expect(codes(es("description"))).toEqual(["not_translatable"]);
    expect(codes(es(RECORD_TITLE, LONG))).toEqual(["not_translatable"]);
    expect(codes(es("holder", { repeatable: true }))).toEqual(["not_translatable"]);
    expect(codes(es("donor_note"))).toEqual(["differs_from_original"]);
    expect(codes(es("creator"))).toEqual(["differs_from_original"]);
    expect(codes(es("date", { kind: "date" }))).toEqual(["not_for_kind"]);
  });

  it("refuses one with a rule, a standard or a must of its own", () => {
    expect(codes(es("holder", { required: true }))).toEqual(["follows_original"]);
    expect(codes(es("holder", { showWhen: { field: "extent", test: "filled" } }))).toEqual([
      "follows_original",
    ]);
  });
});

describe("a record's public output in several languages", () => {
  const one = only({
    description: "A photograph",
    description_es: "Una fotografía",
    description_fr: "Une photographie",
    title_es: "Estación",
  });

  it("keeps the Dublin Core as it was, and gives each value's translations beside it", () => {
    const out = outOf([one], one);
    expect(out.dublinCore.title).toEqual(["Depot"]);
    expect(out.dublinCore.description).toEqual(["A photograph"]);
    expect(out.translations).toEqual([
      { term: "title", index: 0, language: "es", text: "Estación" },
      { term: "description", index: 0, language: "es", text: "Una fotografía" },
      { term: "description", index: 0, language: "fr", text: "Une photographie" },
    ]);
  });

  it("marks each language in the JSON-LD and the OAI-PMH record", () => {
    const out = outOf([one], one);
    expect(out.jsonLd["dcterms:title"]).toEqual([
      "Depot",
      { "@value": "Estación", "@language": "es" },
    ]);
    expect(out.oaiDcXml).toContain(
      '<dc:title>Depot</dc:title>\n  <dc:title xml:lang="es">Estación</dc:title>',
    );
    expect(out.oaiDcXml).toContain('<dc:description xml:lang="fr">Une photographie');
    const named = only({ holder: "The town", holder_es: "El pueblo" });
    const tpl = template([...FIELDS, es("holder")]);
    expect(outOf([named], named, tpl).jsonLd["dcterms:rightsHolder"]).toEqual({
      "rdfs:label": ["The town", { "@value": "El pueblo", "@language": "es" }],
    });
  });

  it("shows a reader's language, then the site's, then what there is", () => {
    const out = outOf([one], one);
    const shown = (...languages: string[]) => {
      const { title, description } = publicOutputIn(out, languages).dublinCore;
      return [title?.[0], description?.[0]];
    };
    expect(shown("es", "en")).toEqual(["Estación", "Una fotografía"]);
    expect(shown("es-MX", "en")).toEqual(["Estación", "Una fotografía"]);
    expect(shown("fr", "es")).toEqual(["Estación", "Une photographie"]);
    expect(shown("en")).toEqual(["Depot", "A photograph"]);
    expect(shown("de")).toEqual(["Depot", "A photograph"]);
  });

  it("gives any language when the original is empty, marked as what it is", () => {
    const bare = only({ description_es: "Una fotografía", description_fr: "Une photographie" });
    const out = outOf([bare], bare);
    expect(out.dublinCore.description).toEqual(["Una fotografía"]);
    expect(out.jsonLd["dcterms:description"]).toEqual([
      { "@value": "Una fotografía", "@language": "es" },
      { "@value": "Une photographie", "@language": "fr" },
    ]);
    expect(out.oaiDcXml).not.toContain("<dc:description>");
    expect(out.oaiDcXml.match(/Una fotografía/g)).toHaveLength(1);
    expect(publicOutputIn(out, ["fr"]).dublinCore.description).toEqual(["Une photographie"]);
  });

  it("changes nothing for a record with none", () => {
    const plain = only({ description: "A photograph" });
    const out = outOf([plain], plain);
    expect(out).toEqual(outOf([plain], plain, template()));
    expect(publicOutputIn(out, ["es"])).toBe(out);
  });

  it("never puts out a translation the mapping, the site or its original holds back", () => {
    const unmapped = { ...MAPPING, entries: [{ field: "rights", term: "rights" }] };
    expect(outOf([one], one, TRANSLATED, {}, unmapped).translations).toHaveLength(1);
    const hidden = outOf([one], one, TRANSLATED, { hiddenFields: ["description_es", "title_es"] });
    expect(hidden.translations?.map((t) => t.language)).toEqual(["fr"]);
    // Mapped by itself, it still goes out only with its original.
    const alone = {
      ...MAPPING,
      entries: [
        { field: "rights", term: "rights" },
        { field: "description_es", term: "description" },
      ],
    };
    expect(JSON.stringify(outOf([one], one, TRANSLATED, {}, alone))).not.toContain("Una foto");
    const staff = template([...FIELDS, es("donor_note", { visibility: "staff" })]);
    const secret = only({ donor_note: "From Ann", donor_note_es: "De Ann" });
    expect(JSON.stringify(outOf([secret], secret, staff))).not.toContain("De Ann");
  });

  it("hides a translation while a rule hides its original", () => {
    const tpl = template([
      ...FIELDS,
      field({ key: "note", showWhen: { field: "extent", test: "filled" } }),
      es("note"),
    ]);
    const mapping = {
      ...MAPPING,
      entries: [...MAPPING.entries, { field: "note", term: "abstract" }],
    };
    const shut = only({ note: "Hush", note_es: "Silencio" });
    expect(JSON.stringify(outOf([shut], shut, tpl, {}, mapping))).not.toMatch(/Hush|Silencio/);
    expect(checkRecordAgainstTemplate(shut, tpl).map((i) => i.path[1])).toEqual([
      "note",
      "note_es",
    ]);
    const open = only({ note: "Hush", note_es: "Silencio", extent: "1" });
    expect(outOf([open], open, tpl, {}, mapping).translations).toHaveLength(1);
  });

  it("inherits a translation only with the text it translates", () => {
    const parent = record(
      "archival_unit",
      "Fonds",
      { rights: { uri: CNE }, creator: "Railroad", creator_es: "Ferrocarril" },
      { level: "fonds" },
    );
    const child = (fields: Record<string, string>) =>
      record("archival_unit", "Item", { rights: { uri: CNE }, ...fields }, { parentId: parent.id });
    const same = child({});
    expect(outOf([parent, same], same).translations?.[0]?.text).toBe("Ferrocarril");
    const own = child({ creator: "The town" });
    expect(effectiveOf([parent, own], own.id, TRANSLATED).fields).not.toHaveProperty("creator_es");
    expect(outOf([parent, own], own).translations).toBeUndefined();
  });

  it("passes no translation down through a unit that stops or hides its original (S-1643)", () => {
    // The unit between has the text on its form, but no Spanish field for it.
    const between = (creator: Partial<FieldDefinition>) =>
      template(
        FIELDS.map((f) => (f.key === "creator" ? { ...f, ...creator } : f)),
        "between",
      );
    const shownBelow = (creator: Partial<FieldDefinition>, top: Record<string, string>) => {
      const fonds = record(
        "archival_unit",
        "Fonds",
        { rights: { uri: CNE }, creator_es: "Ferrocarril", ...top },
        { level: "fonds" },
      );
      const series = record(
        "archival_unit",
        "Series",
        { rights: { uri: CNE } },
        { level: "series", parentId: fonds.id, templateKey: "between" },
      );
      const item = record(
        "archival_unit",
        "Item",
        { rights: { uri: CNE } },
        { parentId: series.id },
      );
      const registry = indexTemplates([TRANSLATED, between(creator)]);
      if (!registry.ok) throw new Error(JSON.stringify(registry.issues));
      const made = effectiveRecord(item.id, [fonds, series, item], registry.value, {
        checkers: CHECKERS,
      });
      if (!made.ok) throw new Error(JSON.stringify(made.issues));
      const view = publicView(made.value);
      return [view?.fields.creator, view?.fields.creator_es];
    };
    expect(shownBelow({}, { creator: "Railroad" })).toEqual(["Railroad", "Ferrocarril"]);
    expect(shownBelow({}, {})).toEqual([undefined, "Ferrocarril"]);
    const nothing = [undefined, undefined];
    expect(shownBelow({ inherited: false }, { creator: "Railroad" })).toEqual(nothing);
    expect(shownBelow({ inherited: false }, {})).toEqual(nothing);
    expect(shownBelow({ visibility: "staff" }, { creator: "Railroad" })).toEqual(nothing);
    expect(shownBelow({ visibility: "staff" }, {})).toEqual(nothing);
  });
});
