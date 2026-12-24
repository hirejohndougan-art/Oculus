import { describe, expect, it } from "vitest";
import {
  OMEKA_TEST_ITEMS,
  OMEKA_TEST_ITEM_SETS,
  OMEKA_TEST_MEDIA,
  OMEKA_TEST_PROPERTIES,
  OMEKA_TEST_TEMPLATE,
} from "./omeka.fixtures.js";
import {
  defaultOmekaMapping,
  omekaPropertyUses,
  omekaRightsStatement,
  templateWithOmekaFields,
  unmappedOmekaProperties,
  validateOmekaMapping,
} from "./omeka-mapping.js";
import {
  parseOmekaItem,
  parseOmekaItemSet,
  parseOmekaMedia,
  parseOmekaProperty,
  type OmekaItem,
} from "./omeka-resources.js";
import { validateTemplate } from "./templates.js";

const items = OMEKA_TEST_ITEMS.map(parseOmekaItem).filter((i): i is OmekaItem => i !== undefined);
const labels = new Map(
  OMEKA_TEST_PROPERTIES.map(parseOmekaProperty).flatMap((p) =>
    p === undefined ? [] : [[p.term, p.label] as const],
  ),
);

describe("parsing Omeka resources", () => {
  it("keeps values, languages, addresses, links, privacy and order", () => {
    const item = items[0];
    expect(item).toMatchObject({
      id: 10,
      public: true,
      title: "Main Street, looking north",
      created: "2021-03-04T05:06:07.000Z",
      modified: "2022-01-02T03:04:05.000Z",
      templateId: 1,
      itemSetIds: [2, 3],
      mediaIds: [31, 30],
      siteIds: [1],
      skipped: 0,
    });
    expect(item?.values["dcterms:description"]).toEqual([
      { kind: "literal", text: "A postcard of Main Street.", language: "en", public: true },
    ]);
    expect(item?.values["dcterms:subject"]?.[1]).toEqual({
      kind: "uri",
      uri: "http://id.loc.gov/authorities/subjects/sh00000001",
      label: "Streets--Texas",
      public: true,
    });
    expect(item?.values["dcterms:relation"]).toEqual([
      { kind: "resource", id: 11, title: "Letter", public: true },
    ]);
    expect(item?.values["dcterms:identifier"]?.[1]).toMatchObject({
      text: "old box 4",
      public: false,
    });
    expect(items[1]?.public).toBe(false);
  });

  it("reads media and item sets, HTML as text", () => {
    const media = OMEKA_TEST_MEDIA.map(parseOmekaMedia);
    expect(media[0]).toMatchObject({
      id: 30,
      itemId: 10,
      ingester: "upload",
      filename: "abc123.jpg",
      sha256: "a".repeat(64),
      mediaType: "image/jpeg",
    });
    expect(media[1]?.altText).toBe("A street of shops with a streetcar.");
    expect(media[2]).toMatchObject({
      ingester: "youtube",
      source: "https://www.youtube.com/watch?v=fakevideo1",
    });
    expect(media[3]?.html).toContain("<script>");
    expect(parseOmekaItemSet(OMEKA_TEST_ITEM_SETS[1])).toMatchObject({ id: 3, public: false });
  });

  it("refuses resources without an ID and counts values it can't read", () => {
    expect(parseOmekaItem({ "o:id": 0 })).toBeUndefined();
    expect(parseOmekaItem([])).toBeUndefined();
    expect(parseOmekaMedia({ "o:id": "3" })).toBeUndefined();
    const odd = parseOmekaItem({
      "o:id": 5,
      "dcterms:title": [{ type: "literal" }, "text", { "@value": "Kept" }],
      "o:title": 5,
      "@context": "x",
    });
    expect(odd?.skipped).toBe(2);
    expect(odd?.values["dcterms:title"]).toHaveLength(1);
    expect(odd?.title).toBeUndefined();
  });
});

describe("values Omeka's modules write (T-100)", () => {
  const read = (value: unknown) => parseOmekaItem({ "o:id": 5, "local:x": [value] });

  it("reads numbers, HTML and addresses that aren't web addresses as words", () => {
    for (const [value, text] of [
      [{ type: "numeric:integer", "@value": 0 }, "0"],
      [{ type: "boolean", "@value": true }, "true"],
      [{ type: "html", "@value": "<p>Two <i>words</i></p>" }, "Two words"],
      [{ type: "uri", "@id": "urn:isbn:1", "o:label": "ISBN" }, "ISBN (urn:isbn:1)"],
      [{ type: "literal", "@value": "one\u000btwo\u0007" }, "one\ntwo"],
    ] as const) {
      const item = read(value);
      expect(item?.values["local:x"]).toEqual([{ kind: "literal", text, public: true }]);
      expect(item?.skipped).toBe(0);
    }
  });

  it("writes out what it can't read, and keeps a value's own notes", () => {
    const odd = read({ "@value": { "@latitude": 1 }, is_public: false });
    expect(odd).toMatchObject({
      skipped: 1,
      odd: [{ term: "local:x", text: '{"@latitude":1}', public: false }],
    });
    // Nothing in it: counted, nothing to write out.
    expect(read({ "@value": "" })).toMatchObject({ skipped: 1, odd: [] });
    const noted = read({
      "@value": "Ada",
      "@annotation": { "local:source": [{ "@value": "Directory" }, { "@id": "https://e.org/" }] },
    });
    expect(noted?.values["local:x"]?.[0]?.annotations).toEqual([
      { term: "local:source", text: "Directory" },
      { term: "local:source", text: "https://e.org/" },
    ]);
  });

  it("adds no public field for a property whose every value is private", () => {
    const item = parseOmekaItem({
      "o:id": 5,
      "local:phone": [{ "@value": "555-0100", is_public: false }],
    });
    const only = defaultOmekaMapping(
      omekaPropertyUses(item === undefined ? [] : [item]),
      OMEKA_TEST_TEMPLATE,
    );
    expect(only.properties).toEqual({});
    expect(only.newFields.map((f) => f.key)).toEqual(["omeka_rights", "omeka_media"]);
  });

  it("stays a mapping Oculus takes however many properties there are", () => {
    const uses = Array.from({ length: 150 }, (_, i) => ({
      term: `local:p${String(i)}`,
      label: `P ${String(i)}`,
      resources: 1,
      literals: 1,
      uris: 0,
      links: 0,
    }));
    const many = defaultOmekaMapping(uses, OMEKA_TEST_TEMPLATE);
    expect(many.newFields).toHaveLength(100);
    expect(validateOmekaMapping(many, OMEKA_TEST_TEMPLATE).ok).toBe(true);
  });
});

describe("the default mapping", () => {
  const uses = omekaPropertyUses(items, labels);
  const mapping = defaultOmekaMapping(uses, OMEKA_TEST_TEMPLATE);

  it("counts each property's use", () => {
    expect(uses.find((u) => u.term === "dcterms:subject")).toEqual({
      term: "dcterms:subject",
      label: "Subject",
      resources: 1,
      literals: 1,
      uris: 1,
      links: 0,
    });
    expect(uses.find((u) => u.term === "dcterms:title")?.literals).toBe(3);
  });

  it("sends Dublin Core to the template's fields and the rest to new fields", () => {
    expect(mapping.properties).toEqual({
      "bibo:numPages": { to: "field", field: "omeka_bibo_num_pages" },
      "dcterms:date": { to: "field", field: "date" },
      "dcterms:description": { to: "field", field: "description" },
      "dcterms:identifier": { to: "field", field: "identifier" },
      "dcterms:relation": { to: "field", resourceField: "related_items" },
      "dcterms:rights": { to: "rights" },
      "dcterms:subject": { to: "field", field: "subject", uriField: "subject_uri" },
      "dcterms:title": { to: "title" },
    });
    expect(mapping.newFields).toEqual([
      { key: "omeka_bibo_num_pages", label: "number of pages", visibility: "public" },
      { key: "omeka_rights", label: "Rights (from Omeka)", visibility: "public" },
      { key: "omeka_media", label: "Online media (from Omeka)", visibility: "public" },
    ]);
    expect(mapping.mediaField).toBe("omeka_media");
    expect(mapping.staffNotesField).toBe("staff_notes");
    expect(mapping.rights).toEqual({ noteField: "omeka_rights", statements: {} });
    expect(unmappedOmekaProperties(mapping, uses)).toEqual([]);
  });

  it("adds its new fields to a template that stays valid", () => {
    const template = templateWithOmekaFields(OMEKA_TEST_TEMPLATE, mapping);
    expect(template.fields.slice(-3).map((f) => [f.key, f.kind, f.repeatable])).toEqual([
      ["omeka_bibo_num_pages", "long_text", true],
      ["omeka_rights", "long_text", true],
      ["omeka_media", "long_text", true],
    ]);
    expect(validateTemplate(JSON.parse(JSON.stringify(template))).ok).toBe(true);
    expect(templateWithOmekaFields(template, mapping)).toBe(template);
  });

  it("round-trips through the admin's JSON", () => {
    expect(validateOmekaMapping(JSON.parse(JSON.stringify(mapping)), OMEKA_TEST_TEMPLATE)).toEqual({
      ok: true,
      value: mapping,
    });
  });

  it("takes the admin's changes: a statement for a rights text, a property left out", () => {
    const changed = JSON.parse(JSON.stringify(mapping)) as {
      rights: { statements: Record<string, string> };
      properties: Record<string, unknown>;
    };
    changed.rights.statements["Free Use"] = "https://rightsstatements.org/page/NoC-OKLR/1.0/";
    delete changed.properties["bibo:numPages"];
    const read = validateOmekaMapping(changed, OMEKA_TEST_TEMPLATE);
    expect(read.ok).toBe(true);
    if (!read.ok) return;
    expect(omekaRightsStatement(read.value.rights, "  free use ")).toBe(
      "http://rightsstatements.org/vocab/NoC-OKLR/1.0/",
    );
    expect(omekaRightsStatement(read.value.rights, "All rights reserved")).toBeUndefined();
    expect(unmappedOmekaProperties(read.value, uses).map((u) => u.term)).toEqual(["bibo:numPages"]);
  });

  it("refuses fields that don't exist or can't take the values, clashes and bad statements", () => {
    const codes = (change: (m: Record<string, unknown>) => void): string[] => {
      const copy = JSON.parse(JSON.stringify(mapping)) as Record<string, unknown>;
      change(copy);
      const read = validateOmekaMapping(copy, OMEKA_TEST_TEMPLATE);
      return read.ok ? [] : read.issues.map((i) => i.code);
    };
    const props = (m: Record<string, unknown>): Record<string, unknown> =>
      m.properties as Record<string, unknown>;
    expect(codes((m) => (props(m)["dcterms:date"] = { to: "field", field: "nope" }))).toEqual([
      "unknown_field",
    ]);
    expect(codes((m) => (props(m)["dcterms:date"] = { to: "field", field: "rights" }))).toEqual([
      "wrong_field_kind",
    ]);
    expect(codes((m) => (props(m)["dcterms:date"] = { to: "field", uriField: "subject" }))).toEqual(
      ["wrong_field_kind"],
    );
    expect(codes((m) => (props(m)["dcterms:date"] = { to: "field" }))).toEqual(["no_field"]);
    expect(codes((m) => (props(m)["not a term"] = { to: "title" }))).toEqual(["invalid_term"]);
    expect(codes((m) => (props(m)["dcterms:date"] = { to: "elsewhere" }))).toEqual([
      "invalid_target",
    ]);
    expect(
      codes((m) => {
        (m.newFields as unknown[]).push({ key: "subject", label: "Again", visibility: "public" });
      }),
    ).toEqual(["field_exists"]);
    expect(codes((m) => (m.staffNotesField = "description"))).toEqual(["invalid_staff_notes"]);
    expect(codes((m) => (m.mediaField = "description"))).toEqual(["invalid_media_field"]);
    expect(
      codes((m) => {
        (m.rights as { statements: Record<string, string> }).statements["Free Use"] =
          "https://creativecommons.org/licenses/by/3.0/";
      }),
    ).toEqual(["unsupported_rights"]);
    expect(codes((m) => (m.templateKey = "other"))).toEqual(["other_template"]);
    expect(codes((m) => (m.extra = 1))).toEqual(["unknown_setting"]);
    expect(validateOmekaMapping({ format: "x" }, OMEKA_TEST_TEMPLATE).ok).toBe(false);
  });
});
