// MODS 3.8 from a public record's Dublin Core values (T-160a, D-483). Every
// record is checked against the Library of Congress's own schema. Invented.
import { describe, expect, it } from "vitest";
import { modsFromDublinCore, MAX_MODS_CHARS } from "./mods.js";
import { modsSchemaProblems } from "./mods.schema.fixtures.js";
import type { DublinCoreValues } from "./public-output.js";

const FULL: DublinCoreValues = {
  title: ["Invented depot photograph", "Depot, about 1910"],
  alternative: ["The old depot"],
  creator: ["Invented, Ada, 1880-1950"],
  contributor: ["Invented Historical Society"],
  publisher: ["Invented Press"],
  date: ["1912"],
  created: ["1910"],
  description: ["A photograph of the depot platform."],
  abstract: ["The platform in summer."],
  type: ["StillImage", "Photographs"],
  format: ["image/jpeg", "gelatin silver print"],
  extent: ["1 photograph"],
  medium: ["paper"],
  identifier: ["2026.1.1"],
  language: ["English"],
  isPartOf: ["Invented depot collection"],
  source: ["Original print, Invented Archive"],
  spatial: ["Invented Junction"],
  temporal: ["1900-1920"],
  subject: ["Railroads", "Stations"],
  rights: ["http://rightsstatements.org/vocab/NoC-US/1.0/"],
  accessRights: ["Open"],
  provenance: ["Gift of an invented family, 1990."],
  bibliographicCitation: ["Invented depot photograph. Invented Archive."],
};

function mods(values: DublinCoreValues, options = {}): string {
  const made = modsFromDublinCore(values, options);
  if (!made.ok) throw new Error(JSON.stringify(made.issues));
  return made.value;
}

describe("MODS from Dublin Core", () => {
  it("writes a record the Library of Congress's schema accepts", async () => {
    const files = [
      mods(FULL, {
        url: "https://invented.example.org/records/1",
        source: "Invented Archive",
        recordedAt: "2026-12-15T10:00:00Z",
      }),
      mods({ title: ["Only a title"] }),
      mods({ title: ["A collection"], type: ["Collection"] }),
      mods({ title: ['Odd <&> "text"'], type: ["Interactive widgets"], format: ["text/html"] }),
    ];
    expect(await modsSchemaProblems(files)).toEqual([]);
  });

  it("maps the terms to the elements named in the header", () => {
    const xml = mods(FULL, { url: "https://invented.example.org/records/1" });
    expect(xml).toContain('<mods xmlns="http://www.loc.gov/mods/v3"');
    expect(xml).toContain("<titleInfo><title>Invented depot photograph</title></titleInfo>");
    expect(xml).toContain('<titleInfo type="alternative"><title>Depot, about 1910</title>');
    expect(xml).toContain('<roleTerm type="text">creator</roleTerm>');
    expect(xml).toContain("<typeOfResource>still image</typeOfResource>");
    expect(xml).toContain("<genre>Photographs</genre>");
    expect(xml).toContain("<dateIssued>1912</dateIssued>");
    expect(xml).toContain("<dateCreated>1910</dateCreated>");
    expect(xml).toContain("<internetMediaType>image/jpeg</internetMediaType>");
    expect(xml).toContain("<form>gelatin silver print</form>");
    expect(xml).toContain("<abstract>The platform in summer.</abstract>");
    expect(xml).toContain("<subject><topic>Railroads</topic></subject>");
    expect(xml).toContain("<subject><geographic>Invented Junction</geographic></subject>");
    expect(xml).toContain('<relatedItem type="host"><titleInfo><title>Invented depot collection');
    expect(xml).toContain(
      '<accessCondition type="use and reproduction">http://rightsstatements.org',
    );
    expect(xml).toContain('<accessCondition type="restriction on access">Open</accessCondition>');
    expect(xml).toContain('<note type="ownership">Gift of an invented family, 1990.</note>');
    expect(xml).toContain(
      '<url usage="primary display">https://invented.example.org/records/1</url>',
    );
  });

  it("marks a collection and escapes what it writes", () => {
    const xml = mods({ title: ["A <b>& c"], type: ["Collection"] });
    expect(xml).toContain('<typeOfResource collection="yes">mixed material</typeOfResource>');
    expect(xml).toContain("A &lt;b&gt;&amp; c");
    expect(xml).not.toContain("<b>");
  });

  it("leaves out characters XML cannot hold, and blank values", () => {
    const xml = mods({ title: ["Bell\u0007 ringer"], creator: ["  ", ""] });
    expect(xml).toContain("Bell ringer");
    expect(xml).not.toContain("<name>");
  });

  it("refuses a record with no title, and one that would be too large", () => {
    const none = modsFromDublinCore({ creator: ["Someone"] });
    expect(none.ok).toBe(false);
    expect(none.ok ? [] : none.issues.map((i) => i.code)).toEqual(["no_title"]);
    const big = modsFromDublinCore({
      title: ["x"],
      description: ["y".repeat(MAX_MODS_CHARS)],
    });
    expect(big.ok ? "ok" : big.issues[0]?.code).toBe("too_large");
  });

  it("reads nothing but the terms it knows, and survives odd input", () => {
    expect(modsFromDublinCore(null as unknown as DublinCoreValues).ok).toBe(false);
    const xml = mods({ title: ["T"], constructor: ["x"], __proto__: ["y"] } as never);
    expect(xml).not.toContain(">x<");
  });
});

it("keeps letters outside the basic plane (S-1814)", () => {
  const made = modsFromDublinCore({ title: ["Osage 𐓏𐓘𐓻𐓘𐓻𐓟 \ud800 word"] });
  expect(made.ok && made.value).toContain("<title>Osage 𐓏𐓘𐓻𐓘𐓻𐓟  word</title>");
});
