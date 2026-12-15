/**
 * Files only from Omeka S (T-121, D-529): the copied file's title and what
 * it keeps of Omeka's rights, a note by default (Q-29 is John's). Invented
 * data.
 */
import { describe, expect, it } from "vitest";
import { OMEKA_TEST_ITEMS, OMEKA_TEST_MEDIA, OMEKA_TEST_TEMPLATE } from "./omeka.fixtures.js";
import {
  omekaFileCopyable,
  omekaFileRights,
  omekaFileTitle,
  readOmekaFileRights,
} from "./omeka-files.js";
import { parseOmekaItem, parseOmekaMedia, type OmekaMedia } from "./omeka-resources.js";
import type { FieldTemplate } from "./templates.js";

const media = (i: number): OmekaMedia => {
  const m = parseOmekaMedia(OMEKA_TEST_MEDIA[i]);
  if (m === undefined) throw new Error("fixture");
  return m;
};
const item = parseOmekaItem(OMEKA_TEST_ITEMS[0]);

const withRights = (values: unknown[]): OmekaMedia => {
  const m = parseOmekaMedia({ ...(OMEKA_TEST_MEDIA[1] as object), "dcterms:rights": values });
  if (m === undefined) throw new Error("fixture");
  return m;
};
const literal = (text: string) => ({
  type: "literal",
  property_id: 15,
  "@value": text,
  is_public: true,
});
const uri = (id: string) => ({ type: "uri", property_id: 15, "@id": id, is_public: true });

describe("omekaFileTitle and omekaFileCopyable (T-121)", () => {
  it("names the file by its title, else its uploaded name, else its number", () => {
    expect(omekaFileTitle(media(0))).toBe("Back of the postcard");
    expect(omekaFileTitle(media(1))).toBe("main-street-front.jpg");
    const bare = parseOmekaMedia({ "o:id": 99, "o:ingester": "html", "o:is_public": true });
    if (bare === undefined) throw new Error("fixture");
    expect(omekaFileTitle(bare)).toBe("Omeka media 99");
    expect(omekaFileCopyable(media(0))).toBe(true);
    expect(omekaFileCopyable(bare)).toBe(false);
  });
});

describe("omekaFileRights (T-121)", () => {
  it("keeps Omeka's rights words as a note by default, never a statement", () => {
    const kept = omekaFileRights(withRights([literal("Free Use")]), item, OMEKA_TEST_TEMPLATE);
    expect(kept.kept).toBe("note");
    expect(kept.fields.rights).toBeUndefined();
    expect(Object.values(kept.fields)).toEqual([expect.stringContaining("Free Use")]);
    // Even an accepted rights address stays a note unless the setting says otherwise.
    const address = omekaFileRights(
      withRights([uri("http://rightsstatements.org/vocab/NoC-US/1.0/")]),
      item,
      OMEKA_TEST_TEMPLATE,
    );
    expect(address.kept).toBe("note");
    expect(address.fields.rights).toBeUndefined();
  });

  it("with the statement setting, takes an accepted address or a mapped text", () => {
    const setting = readOmekaFileRights({
      mode: "statement",
      statements: { "free use": "http://rightsstatements.org/vocab/NoC-OKLR/1.0/" },
    });
    expect(setting).toBeDefined();
    const address = omekaFileRights(
      withRights([uri("http://rightsstatements.org/vocab/NoC-US/1.0/")]),
      item,
      OMEKA_TEST_TEMPLATE,
      setting,
    );
    expect(address).toEqual({
      fields: { rights: { uri: "http://rightsstatements.org/vocab/NoC-US/1.0/" } },
      kept: "statement",
    });
    const mapped = omekaFileRights(
      withRights([literal("Free Use")]),
      item,
      OMEKA_TEST_TEMPLATE,
      setting,
    );
    expect(mapped.fields.rights).toEqual({
      uri: "http://rightsstatements.org/vocab/NoC-OKLR/1.0/",
      note: "Free Use",
    });
    // Words it doesn't map stay a note.
    expect(
      omekaFileRights(withRights([literal("Ask us")]), item, OMEKA_TEST_TEMPLATE, setting).kept,
    ).toBe("note");
  });

  it("uses the staff notes when the template has no rights note field, and says when neither", () => {
    expect(
      omekaFileRights(withRights([literal("Free Use")]), item, OMEKA_TEST_TEMPLATE).fields,
    ).toEqual({ staff_notes: "Rights (from Omeka): Free Use" });
    const withNote: FieldTemplate = {
      ...OMEKA_TEST_TEMPLATE,
      fields: [
        ...OMEKA_TEST_TEMPLATE.fields,
        {
          key: "omeka_rights",
          label: "Rights (from Omeka)",
          kind: "text",
          visibility: "public",
          required: false,
          repeatable: false,
          inherited: false,
        },
      ],
    };
    expect(omekaFileRights(withRights([literal("Free Use")]), item, withNote).fields).toEqual({
      omeka_rights: "Free Use",
    });
    const bare: FieldTemplate = { ...OMEKA_TEST_TEMPLATE, fields: [] };
    expect(omekaFileRights(withRights([literal("Free Use")]), item, bare)).toEqual({
      fields: {},
      kept: "none",
    });
    expect(omekaFileRights(media(0), undefined, OMEKA_TEST_TEMPLATE).kept).toBe("none");
  });

  it("refuses a setting that isn't one", () => {
    expect(readOmekaFileRights(undefined)).toEqual({ mode: "note" });
    expect(readOmekaFileRights({ mode: "cc0" })).toBeUndefined();
    expect(
      readOmekaFileRights({ mode: "statement", statements: { x: "https://example.org/" } }),
    ).toBeUndefined();
  });
});
