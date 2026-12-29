// Staff MODS (S-491b): a record as Dublin Core for the staff download, and a
// MODS file read into a draft by the template's MODS citations. Every
// record here is invented.
import { describe, expect, it } from "vitest";
import { newOrganizationId, templateFromPreset, type FieldTemplate } from "./index.js";
import { MODS_ITEM_PRESET } from "./presets.js";
import { modsFromDublinCore, modsToDraft, readMods, staffDublinCore } from "./mods.js";

const ORG = newOrganizationId();
const template = (() => {
  const made = templateFromPreset(MODS_ITEM_PRESET, ORG);
  if (!made.ok) throw new Error(JSON.stringify(made.issues));
  return made.value;
})();

const NS = "http://www.loc.gov/mods/v3";
const FILE = `<?xml version="1.0" encoding="UTF-8"?>
<mods xmlns="${NS}" version="3.8">
  <titleInfo><nonSort>The</nonSort><title>Invented creek survey</title><subTitle>a field book</subTitle></titleInfo>
  <titleInfo type="alternative"><title>Creek book</title></titleInfo>
  <name><namePart>Example, Ann</namePart><role><roleTerm type="text">creator</roleTerm></role></name>
  <typeOfResource>text</typeOfResource>
  <originInfo><publisher>Invented Press</publisher><dateIssued>1923</dateIssued><dateIssued>sometime</dateIssued></originInfo>
  <physicalDescription><extent>40 pages</extent><internetMediaType>application/pdf</internetMediaType></physicalDescription>
  <abstract>Notes on an invented creek.</abstract>
  <note>First note.</note>
  <note>Second note.</note>
  <subject><topic>Creeks</topic></subject>
  <subject><topic>Surveys</topic></subject>
  <relatedItem type="host"><titleInfo><title>Invented papers</title></titleInfo></relatedItem>
  <tableOfContents>Part one</tableOfContents>
  <recordInfo><recordContentSource>Elsewhere</recordContentSource></recordInfo>
</mods>`;

describe("readMods", () => {
  it("reads the title and each element's values by the paths templates cite", () => {
    const read = readMods(FILE);
    expect(read.ok).toBe(true);
    if (!read.ok) return;
    expect(read.value.title).toBe("The Invented creek survey: a field book");
    expect(read.value.mediaType).toBe("application/pdf");
    expect(read.value.values.get("name")).toEqual(["Example, Ann"]);
    expect(read.value.values.get("originInfo/dateIssued")).toEqual(["1923", "sometime"]);
    expect(read.value.values.get("subject/topic")).toEqual(["Creeks", "Surveys"]);
    expect(read.value.values.get('relatedItem type="host"')).toEqual(["Invented papers"]);
  });

  it("takes the first record of a collection, saying so", () => {
    const two = `<modsCollection xmlns="${NS}"><mods><titleInfo><title>One</title></titleInfo></mods><mods><titleInfo><title>Two</title></titleInfo></mods></modsCollection>`;
    const read = readMods(two);
    expect(read.ok && read.value.title).toBe("One");
    expect(read.ok && read.value.notices.map((n) => n.code)).toEqual(["more_records"]);
  });

  it("refuses files that aren't MODS, hostile XML and oversized files", () => {
    expect(readMods("<ead/>").ok).toBe(false);
    expect(readMods(`<modsCollection xmlns="${NS}"/>`).ok).toBe(false);
    const xxe = `<?xml version="1.0"?><!DOCTYPE mods [<!ENTITY x SYSTEM "file:///etc/passwd">]><mods xmlns="${NS}">&x;</mods>`;
    expect(readMods(xxe).ok).toBe(false);
    expect(readMods(Buffer.alloc(5 * 1024 * 1024 + 1, 32)).ok).toBe(false);
  });
});

describe("modsToDraft", () => {
  it("fills the template's fields by their MODS citations and says what it left out", () => {
    const read = readMods(FILE);
    if (!read.ok) throw new Error("read");
    const draft = modsToDraft(read.value, template, "digital_asset");
    expect(draft.title).toBe("The Invented creek survey: a field book");
    expect(draft.mediaType).toBe("application/pdf");
    expect(draft.fields).toMatchObject({
      type_of_resource: "Text",
      names: [{ label: "Example, Ann" }],
      publisher: "Invented Press",
      date_issued: "1923",
      extent: "40 pages",
      abstract: "Notes on an invented creek.",
      general_description: ["First note.", "Second note."],
      subjects: [{ label: "Creeks" }, { label: "Surveys" }],
      part_of: "Invented papers",
    });
    const codes = draft.notices.map((n) => `${n.code} ${n.message}`);
    expect(codes.some((c) => c.startsWith("date_not_edtf") && c.includes("sometime"))).toBe(true);
    expect(codes.some((c) => c.startsWith("no_field tableOfContents"))).toBe(true);
    // The description's own control data and the title aren't fields to fill.
    expect(codes.some((c) => c.includes("recordInfo") || c.includes("titleInfo"))).toBe(false);
  });

  it("gives an archival unit its level and leaves out a value its field refuses", () => {
    const read = readMods(
      FILE.replace(
        "<typeOfResource>text</typeOfResource>",
        "<typeOfResource>nonsense</typeOfResource>",
      ),
    );
    if (!read.ok) throw new Error("read");
    const draft = modsToDraft(
      read.value,
      { ...template, appliesTo: ["archival_unit"] },
      "archival_unit",
    );
    expect(draft.level).toBe("item");
    expect(draft.fields.type_of_resource).toBeUndefined();
    expect(draft.notices.some((n) => n.code === "no_choice")).toBe(true);
  });
});

describe("staffDublinCore", () => {
  it("reads mapped fields and fields citing a Dublin Core term, staff ones included, for MODS", () => {
    const staffTemplate: FieldTemplate = {
      ...template,
      fields: [
        ...template.fields,
        {
          key: "staff_note",
          label: "Staff note",
          kind: "long_text",
          required: false,
          repeatable: false,
          visibility: "staff",
          inherited: false,
          standards: [{ standard: "dcterms", element: "description" }],
        },
      ],
    };
    const values = staffDublinCore(
      {
        title: "Invented ledger",
        fields: {
          names: [{ label: "Example, Ann" }],
          subjects: [{ label: "Creeks" }],
          staff_note: "Kept in the vault.",
        },
      },
      staffTemplate,
      [{ field: "names", term: "creator" }],
    );
    expect(values.title).toEqual(["Invented ledger"]);
    expect(values.creator).toEqual(["Example, Ann"]);
    expect(values.subject).toEqual(["Creeks"]);
    expect(values.description).toEqual(["Kept in the vault."]);
    const xml = modsFromDublinCore(values);
    expect(xml.ok && xml.value).toContain("<note>Kept in the vault.</note>");
  });
});

describe("a part of a larger work (S-1814)", () => {
  it("keeps its number and name in the title, so two volumes aren't one", () => {
    const read = readMods(
      `<mods xmlns="${NS}"><titleInfo><title>Invented annual report</title><subTitle>the town</subTitle><partNumber>Part 2</partNumber><partName>Streets</partName></titleInfo></mods>`,
    );
    expect(read.ok && read.value.title).toBe("Invented annual report: the town. Part 2, Streets");
  });
});
