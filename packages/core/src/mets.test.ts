// METS files for bags (S-593, D-773): a record's folder and a whole bag,
// checked against the METS 1.12.1 schema; text from a record never becomes
// markup; and the links a check reads back. And the staff's Dublin Core.
import { readFileSync } from "node:fs";
import { validateXML } from "xmllint-wasm";
import { describe, expect, it } from "vitest";
import {
  BAG_METS_END,
  bagMetsRecord,
  bagMetsStart,
  metsLinks,
  recordMets,
  type RecordMets,
} from "./mets.js";
import { staffDublinCore } from "./staff-dublin-core.js";
import { parseXml } from "./xml-tree.js";

const SCHEMAS = new URL("../../service/vendor/schemas/", import.meta.url);
const schema = (name: string) => readFileSync(new URL(name, SCHEMAS), "utf8");

async function problems(xml: string): Promise<string[]> {
  const found = await validateXML({
    xml: [{ fileName: "mets.xml", contents: xml }],
    schema: [
      {
        fileName: "mets.xsd",
        contents: schema("mets.xsd").replace(
          "http://www.loc.gov/standards/xlink/xlink.xsd",
          "xlink.xsd",
        ),
      },
    ],
    preload: [{ fileName: "xlink.xsd", contents: schema("xlink-attributes.xsd") }],
  });
  return found.errors.map((e) => e.message);
}

const SUM = "ab".repeat(32);
const ID = "0f6b8a52-3c1e-4d7a-9b2f-5e8c1a7d3b91";
const about = (path: string) => ({ path, mediaType: "application/xml", bytes: 10, sha256: SUM });
const RECORD: RecordMets = {
  id: `urn:uuid:${ID}`,
  title: 'A "plain" title & <b>more</b>\u0001\nnext line',
  kind: "digital_asset",
  createdAt: "2026-12-23T16:00:00Z",
  organization: "Invented Society",
  software: "Oculus",
  descriptive: [
    { ...about("dc.xml"), type: "DC" },
    { ...about("ead.xml"), type: "EAD" },
    { ...about("record.json"), type: { other: "Oculus record" } },
  ],
  history: { ...about("premis.xml"), type: "PREMIS" },
  files: [
    { path: "files/one.jpg", mediaType: "image/jpeg", bytes: 5, sha256: "cd".repeat(32) },
    { path: "files/two & three.txt", mediaType: "text/plain", bytes: 0, sha256: SUM },
  ],
};

/** A record with nothing beside its METS file. */
const BARE: RecordMets = {
  id: RECORD.id,
  title: RECORD.title,
  kind: "object",
  createdAt: RECORD.createdAt,
  organization: RECORD.organization,
  software: RECORD.software,
  descriptive: [],
  files: [],
};

describe("recordMets (S-593)", () => {
  it("is valid METS, with files or without, whatever the title holds", async () => {
    expect(await problems(recordMets(RECORD))).toEqual([]);
    expect(await problems(recordMets(BARE))).toEqual([]);
    expect(await problems(recordMets({ ...RECORD, title: "", organization: "" }))).toEqual([]);
    expect(recordMets(RECORD)).toContain(
      'LABEL="A &quot;plain&quot; title &amp; &lt;b&gt;more&lt;/b&gt; next line"',
    );
  });

  it("the schema says when a METS file is wrong", async () => {
    const wrong = recordMets(RECORD).replace("<structMap", "<structMapp");
    expect((await problems(wrong)).length).toBeGreaterThan(0);
  });

  it("refuses a file with no checksum, or a size that isn't one", () => {
    const [file] = RECORD.files;
    if (file === undefined) throw new Error("no file");
    expect(() => recordMets({ ...RECORD, files: [{ ...file, sha256: "x" }] })).toThrow(TypeError);
    expect(() => recordMets({ ...RECORD, files: [{ ...file, bytes: -1 }] })).toThrow(TypeError);
    expect(() => recordMets({ ...RECORD, createdAt: "today" })).toThrow(TypeError);
  });

  it("is read back as the files it names, each with its checksum", () => {
    const parsed = parseXml(recordMets(RECORD));
    if (!parsed.ok) throw new Error("not XML");
    expect(metsLinks(parsed.value)).toEqual([
      { path: "dc.xml", sha256: SUM },
      { path: "ead.xml", sha256: SUM },
      { path: "record.json", sha256: SUM },
      { path: "premis.xml", sha256: SUM },
      { path: "files/one.jpg", sha256: "cd".repeat(32) },
      { path: "files/two & three.txt", sha256: SUM },
    ]);
  });
});

describe("a bag's own METS (S-593)", () => {
  it("is valid METS naming each record's file, and one with no record too", async () => {
    const start = bagMetsStart({
      name: "oculus-bag-20261223T160000Z-0a1b2c3d",
      description: "Every record",
      createdAt: "2026-12-23T16:00:00Z",
      organization: "Invented Society",
      software: "Oculus",
      history: { ...about("premis.xml"), type: "PREMIS" },
    });
    const xml = start + bagMetsRecord(`data/${ID}/mets.xml`, ID) + BAG_METS_END;
    expect(await problems(xml)).toEqual([]);
    expect(await problems(start + BAG_METS_END)).toEqual([]);
    const parsed = parseXml(xml);
    expect(parsed.ok && metsLinks(parsed.value).at(-1)).toEqual({
      path: `data/${ID}/mets.xml`,
      sha256: null,
    });
  });
});

describe("staffDublinCore (S-593)", () => {
  const mapping = {
    entries: [
      { field: "maker", term: "creator" },
      { field: "made", term: "created" },
      { field: "topics", term: "subject" },
      { field: "note", term: "provenance" },
      { field: "size", term: "extent" },
      { field: "gone", term: "source" },
      { field: "bad", term: "not a term" },
      null,
    ],
  };

  it("writes the title, the ID, the kind and each mapped field's text", () => {
    const xml = staffDublinCore(
      {
        id: ID,
        title: "Letter <1928> & reply",
        kind: "archival_unit",
        fields: {
          maker: { uri: "https://example.org/a", label: "Ann Invented" },
          made: "1928-06",
          topics: ["Depots", { label: "Picnics" }],
          note: "no element of the fifteen",
          size: { unit: "cm" },
          bad: "left out",
          unmapped: "left out too",
        },
      },
      mapping,
    );
    expect(xml.match(/<dc:.*/g)).toEqual([
      "<dc:title>Letter &lt;1928&gt; &amp; reply</dc:title>",
      `<dc:identifier>urn:uuid:${ID}</dc:identifier>`,
      "<dc:type>archival unit</dc:type>",
      "<dc:creator>Ann Invented</dc:creator>",
      "<dc:date>1928-06</dc:date>",
      "<dc:subject>Depots</dc:subject>",
      "<dc:subject>Picnics</dc:subject>",
    ]);
    expect(parseXml(xml).ok).toBe(true);
  });

  it("needs no mapping", () => {
    const xml = staffDublinCore({ id: ID, title: "One", kind: "object", fields: {} }, undefined);
    expect(xml.match(/<dc:/g)).toHaveLength(3);
  });
});
