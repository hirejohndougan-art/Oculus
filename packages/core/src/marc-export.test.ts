// T-135a (D-291): MARC 21 for a collection-level record.
import { describe, expect, it } from "vitest";
import { FULL_MODEL, SAMPLE_MODEL } from "./ead.fixtures.js";
import type { EadUnit, FindingAid } from "./ead-model.js";
import { findingAidFromUnits, type EadExportUnit } from "./ead-export.js";
import {
  marcFromFindingAid,
  marcText,
  writeMarc,
  writeMarc21,
  writeMarcXml,
  type MarcExportOptions,
  type MarcRecord,
} from "./marc-export.js";
import { marcXmlSchemaProblems } from "./marc.schema.fixtures.js";
import type { RecordId } from "./record-id.js";

const AT = "2026-12-07T15:04:05Z";
const ID = "0b7c3c1e-2f4a-4c55-9d3e-1a2b3c4d5e6f";

function staffOptions(extra: Partial<MarcExportOptions> = {}): MarcExportOptions {
  return { audience: "staff", recordId: ID, generatedAt: AT, ...extra };
}

function record(aid: FindingAid, options: MarcExportOptions = staffOptions()): MarcRecord {
  const made = marcFromFindingAid(aid, options);
  if (!made.ok) throw new Error(JSON.stringify(made.issues));
  return made.value.record;
}

function xml(rec: MarcRecord): string {
  const written = writeMarc(rec, "marcxml");
  if (!written.ok) throw new Error(JSON.stringify(written.issues));
  return new TextDecoder().decode(written.value.bytes);
}

function tags(rec: MarcRecord, tag: string) {
  return rec.dataFields.filter((f) => f.tag === tag);
}

function sub(rec: MarcRecord, tag: string, code: string): string[] {
  return tags(rec, tag).flatMap((f) =>
    f.subfields.filter((s) => s.code === code).map((s) => s.value),
  );
}

/** A unit with nothing staff-only, as the public reader gives. */
function publicUnit(unit: EadUnit): EadUnit {
  return {
    ...unit,
    internal: false,
    notes: unit.notes.filter((n) => !n.internal),
    physicalLocations: [],
    containers: [],
    children: [],
  };
}

describe("marcFromFindingAid (T-135a)", () => {
  it("maps the DACS elements to their MARC fields", () => {
    const rec = record(FULL_MODEL, staffOptions({ agencyCode: "US-ZZ" }));
    expect(rec.leader.slice(5, 10)).toBe("npcaa");
    expect(rec.controlFields.map((c) => c.tag)).toEqual(["001", "003", "005", "008"]);
    expect(rec.controlFields[1]?.value).toBe("ZZ");
    expect(rec.controlFields[2]?.value).toBe("20261207150405.0");
    const f008 = rec.controlFields[3]?.value ?? "";
    expect(f008).toHaveLength(40);
    expect(f008.slice(0, 15)).toBe("261207i19001950");
    expect(f008.slice(35, 38)).toBe("eng");
    expect(sub(rec, "245", "a")).toEqual(["Full fonds"]);
    expect(sub(rec, "245", "f")).toEqual(["1900-1950, undated"]);
    expect(sub(rec, "245", "g")).toEqual(["bulk 1920-1925"]);
    expect(tags(rec, "245")[0]?.ind1).toBe("1");
    expect(sub(rec, "300", "a")).toEqual([
      "3 linear feet",
      "2.5 cubic feet",
      "4 boxes",
      "100 photographs",
    ]);
    expect(sub(rec, "100", "a")).toEqual(["Creator 0"]);
    expect(sub(rec, "100", "0")).toEqual(["http://id.loc.gov/authorities/names/n00000000"]);
    expect(sub(rec, "110", "a")).toEqual([]);
    expect(sub(rec, "710", "a")).toEqual(["Creator 1"]);
    expect(sub(rec, "700", "a")).toEqual(["Creator 2", "Creator 3"]);
    expect(sub(rec, "720", "a")).toEqual([]);
    expect(sub(rec, "041", "a")).toEqual(["eng", "cze"]);
    expect(sub(rec, "546", "a")).toEqual(["English, Czech."]);
    expect(sub(rec, "099", "a")).toEqual(["F-1"]);
    expect(sub(rec, "040", "e")).toEqual(["dacs"]);
    expect(sub(rec, "520", "a")).toContain("An abstract with a < and a >.");
    // Public notes go to their own fields; scope and content is 520 2.
    expect(tags(rec, "520").some((f) => f.ind1 === "2")).toBe(true);
    expect(sub(rec, "351", "b").length).toBeGreaterThan(0);
    expect(sub(rec, "856", "u")).toEqual(["https://example.org/a?x=1&y=2", "http://example.org/b"]);
    // Subjects: a local vocabulary is 7 with $2, none is 4.
    const subj = tags(rec, "650")[0];
    expect(subj?.ind2).toBe("7");
    expect(subj?.subfields.find((s) => s.code === "2")?.value).toBe("local");
    expect(tags(rec, "600").some((f) => f.ind2 === "4")).toBe(true);
    expect(tags(rec, "655")[0]?.ind2).toBe("7");
    // Fields are in tag order.
    const order = rec.dataFields.map((f) => f.tag);
    expect([...order].sort()).toEqual(order);
  });

  it("writes staff-only values only as 590 local notes in a staff export", () => {
    const rec = record(FULL_MODEL);
    const local = sub(rec, "590", "a");
    expect(local.some((t) => t.startsWith("Staff only (Head of accessrestrict): "))).toBe(true);
    expect(local).toContain("Staff only (Location): Room 2");
    // The repository is the organization's public name: 852, not a staff note.
    expect(sub(rec, "852", "a")).toEqual(["Invented Society"]);
    expect(local.some((t) => t.includes("Repository"))).toBe(false);
    expect(local).toContain("Staff only (Container): Box 1");
    // The staff-only accessrestrict paragraph never reaches 506.
    expect(sub(rec, "506", "a").join(" ")).not.toContain("Paragraph of accessrestrict.");
  });

  it("refuses a public export given a staff-only value", () => {
    const made = marcFromFindingAid(FULL_MODEL, { ...staffOptions(), audience: "public" });
    expect(made.ok).toBe(false);
    if (!made.ok) expect(made.issues[0]?.code).toBe("staff_value_in_public");
    const unit: EadUnit = { ...publicUnit(FULL_MODEL.archdesc), internal: true };
    const again = marcFromFindingAid(
      { header: FULL_MODEL.header, archdesc: unit },
      { ...staffOptions(), audience: "public" },
    );
    expect(again.ok).toBe(false);
  });

  it("never writes locations, containers or 590 in a public export", () => {
    const unit: EadUnit = {
      ...publicUnit(FULL_MODEL.archdesc),
      physicalLocations: ["Vault 9 shelf 3"],
      containers: [{ type: "Box", value: "77" }],
    };
    const made = marcFromFindingAid(
      { header: FULL_MODEL.header, archdesc: unit },
      {
        audience: "public",
        recordId: ID,
        generatedAt: AT,
        findingAidUrl: "https://example.org/records/x",
      },
    );
    if (!made.ok) throw new Error(JSON.stringify(made.issues));
    const text = xml(made.value.record);
    expect(text).not.toContain("Vault 9");
    expect(text).not.toContain("Box 77");
    expect(text).not.toContain('tag="590"');
    expect(made.value.notices.map((n) => n.code)).toContain("location_left_out");
    expect(sub(made.value.record, "555", "u")).toEqual(["https://example.org/records/x"]);
    expect(tags(made.value.record, "856").some((f) => f.ind2 === "2")).toBe(true);
  });

  it("keeps staff-only fields out of a public export made through findingAidFromUnits", () => {
    const units: EadExportUnit[] = [
      {
        id: ID as RecordId,
        level: "collection",
        title: "Invented papers",
        fields: [
          {
            key: "scope_and_content",
            label: "Scope",
            kind: "long_text",
            value: "Letters.",
            staffOnly: false,
          },
          { key: "extent", label: "Extent", kind: "text", value: "2 boxes", staffOnly: false },
        ],
      },
    ];
    const aid = findingAidFromUnits(ID as RecordId, units, { audience: "public", fileId: ID });
    if (!aid.ok) throw new Error(JSON.stringify(aid.issues));
    const rec = record(aid.value.findingAid, { audience: "public", recordId: ID, generatedAt: AT });
    expect(sub(rec, "520", "a")).toEqual(["Letters."]);
    expect(sub(rec, "300", "a")).toEqual(["2 boxes"]);
    // A staff-only value given to a public export is refused before MARC is made.
    const leaked = findingAidFromUnits(
      ID as RecordId,
      [
        {
          id: ID as RecordId,
          level: "collection",
          title: "Invented papers",
          fields: [
            { key: "appraisal", label: "Value", kind: "text", value: "$5,000", staffOnly: true },
          ],
        },
      ],
      { audience: "public", fileId: ID },
    );
    expect(leaked.ok).toBe(false);
  });

  it("titles an untitled unit and leaves out a bad agency code", () => {
    const rec = record(
      {
        header: { notes: [] },
        archdesc: {
          ...publicUnit(SAMPLE_MODEL.archdesc),
          title: undefined,
          identifiers: [],
        } as unknown as EadUnit,
      },
      staffOptions({ agencyCode: "bad code<>" }),
    );
    expect(sub(rec, "245", "a")).toEqual(["Untitled"]);
    expect(rec.controlFields.some((c) => c.tag === "003")).toBe(false);
  });
});

describe("the writers (T-135a)", () => {
  it("writes MARCXML that passes the MARC 21 slim rules", async () => {
    const files = [
      xml(record(FULL_MODEL)),
      xml(record(SAMPLE_MODEL)),
      xml(record({ header: { notes: [] }, archdesc: publicUnit(FULL_MODEL.archdesc) })),
    ];
    expect(await marcXmlSchemaProblems(files)).toEqual([]);
    // The check itself catches a bad file.
    const broken = (files[0] ?? "").replace('tag="245"', 'tag="24"');
    expect((await marcXmlSchemaProblems([broken])).length).toBeGreaterThan(0);
  });

  it("escapes text and strips MARC's delimiters and control characters", () => {
    const unit: EadUnit = {
      ...publicUnit(SAMPLE_MODEL.archdesc),
      title: 'A <b>"title"</b> & \u001fa\u001e\u001d\u0007 more',
    };
    const rec = record({ header: { notes: [] }, archdesc: unit });
    const text = xml(rec);
    expect(text).toContain("A &lt;b&gt;&quot;title&quot;&lt;/b&gt; &amp; a more");
    const bin = writeMarc21(rec);
    if (!bin.ok) throw new Error("not written");
    const body = new TextDecoder().decode(bin.value);
    // The delimiters appear only as delimiters: one record end, at the end.
    expect(body.indexOf("\u001d")).toBe(body.length - 1);
    expect(marcText("x\u0000y\ud800z")).toBe("x yz");
  });

  it("writes ISO 2709 whose leader and directory match the bytes", () => {
    const rec = record(FULL_MODEL);
    const bin = writeMarc21(rec);
    if (!bin.ok) throw new Error(JSON.stringify(bin.issues));
    const bytes = bin.value;
    const ascii = new TextDecoder().decode(bytes.slice(0, 24));
    expect(Number(ascii.slice(0, 5))).toBe(bytes.byteLength);
    const base = Number(ascii.slice(12, 17));
    expect(bytes[base - 1]).toBe(0x1e);
    const directory = new TextDecoder().decode(bytes.slice(24, base - 1));
    expect(directory.length % 12).toBe(0);
    const entries = directory.match(/.{12}/g) ?? [];
    expect(entries.length).toBe(rec.controlFields.length + rec.dataFields.length);
    for (const entry of entries) {
      const length = Number(entry.slice(3, 7));
      const start = Number(entry.slice(7, 12));
      expect(bytes[base + start + length - 1]).toBe(0x1e);
    }
    const title = entries.find((e) => e.startsWith("245")) ?? "";
    const start = Number(title.slice(7, 12));
    const length = Number(title.slice(3, 7));
    const field = new TextDecoder().decode(bytes.slice(base + start, base + start + length));
    expect(field).toBe("10\u001faFull fonds\u001ff1900-1950, undated\u001fgbulk 1920-1925\u001e");
    // MARCXML's leader carries the same lengths.
    expect(xml(rec)).toContain(`<leader>${ascii}</leader>`);
  });

  it("cuts a long note into fields MARC can hold, and refuses a record too big for one", () => {
    const long = "word ".repeat(5_000).trim();
    const unit: EadUnit = {
      ...publicUnit(SAMPLE_MODEL.archdesc),
      notes: [{ kind: "scopecontent", paragraphs: [long], internal: false }],
    };
    const rec = record({ header: { notes: [] }, archdesc: unit });
    expect(tags(rec, "520").filter((f) => f.ind1 === "2").length).toBeGreaterThan(2);
    expect(writeMarc21(rec).ok).toBe(true);
    const huge: EadUnit = {
      ...unit,
      notes: Array.from({ length: 30 }, () => ({
        kind: "scopecontent" as const,
        paragraphs: [long],
        internal: false,
      })),
    };
    const big = writeMarc21(record({ header: { notes: [] }, archdesc: huge }));
    expect(big.ok).toBe(false);
    if (!big.ok) expect(big.issues[0]?.code).toBe("too_large");
    // MARCXML has no such limit.
    expect(writeMarc(record({ header: { notes: [] }, archdesc: huge }), "marcxml").ok).toBe(true);
  });

  it("refuses a record with a bad tag or indicator", () => {
    const bad: MarcRecord = {
      leader: "00000npcaa2200000 c 4500",
      controlFields: [],
      dataFields: [{ tag: "24", ind1: "x", ind2: "0", subfields: [{ code: "a", value: "t" }] }],
    };
    expect(writeMarcXml(bad).ok).toBe(false);
    expect(writeMarc21(bad).ok).toBe(false);
  });
});

describe("records as findingAidFromUnits makes them (T-135a review)", () => {
  function fromFields(level: "collection" | "item", fields: EadExportUnit["fields"]): MarcRecord {
    const aid = findingAidFromUnits(
      ID as RecordId,
      [{ id: ID as RecordId, level, title: "Invented papers", fields }],
      { audience: "public", fileId: ID },
    );
    if (!aid.ok) throw new Error(JSON.stringify(aid.issues));
    return record(aid.value.findingAid, { audience: "public", recordId: ID, generatedAt: AT });
  }

  it("writes creators as 1XX and 7XX with their authority URI", () => {
    const rec = fromFields("collection", [
      {
        key: "creators",
        label: "Creators",
        kind: "controlled_term",
        value: [
          {
            label: "Invented, Ada, 1880-1950",
            uri: "http://id.loc.gov/authorities/names/n00000001",
            vocabulary: "lcnaf",
          },
          { label: "Invented Historical Society" },
          { label: "Invented family" },
        ],
        staffOnly: false,
      },
    ]);
    expect(sub(rec, "100", "a")).toEqual(["Invented, Ada, 1880-1950"]);
    expect(sub(rec, "100", "0")).toEqual(["http://id.loc.gov/authorities/names/n00000001"]);
    expect(tags(rec, "245")[0]?.ind1).toBe("1");
    expect(sub(rec, "710", "a")).toEqual(["Invented Historical Society"]);
    expect(tags(rec, "700")[0]?.ind1).toBe("3");
    expect(tags(rec, "720")).toEqual([]);
  });

  it("takes the kind of a creator linked as an agent record from the record, not the words (S-238)", () => {
    const rec = fromFields("collection", [
      {
        key: "creator_agent",
        label: "Creator (linked record)",
        kind: "record_link",
        // "Smith Brothers" has none of the words that mark an organization, and
        // "Church of the Brethren" has one but is named as the record says.
        value: [{ label: "Smith Brothers" }, { label: "Invented Row" }, { label: "Lee, Ann" }],
        staffOnly: false,
        agentLinks: [
          { label: "Smith Brothers", agentType: "organization" },
          { label: "Invented Row", agentType: "family" },
          { label: "Lee, Ann", agentType: "person" },
        ],
      },
    ]);
    expect(sub(rec, "110", "a")).toEqual(["Smith Brothers"]);
    expect(tags(rec, "110")[0]?.ind1).toBe("2");
    expect(sub(rec, "700", "a")).toEqual(["Invented Row", "Lee, Ann"]);
    expect(tags(rec, "700").map((f) => f.ind1)).toEqual(["3", "1"]);
  });

  it("never writes an agent link nobody vouched for (S-238)", () => {
    const plain = fromFields("collection", [
      {
        key: "creator_agent",
        label: "Creator (linked record)",
        kind: "record_link",
        value: [{ label: "Unvouched Person" }],
        staffOnly: false,
      },
    ]);
    expect(JSON.stringify(plain)).not.toContain("Unvouched Person");
  });

  it("finds language codes from labels for 041 and 008", () => {
    const rec = fromFields("collection", [
      {
        key: "languages",
        label: "Languages",
        kind: "controlled_term",
        value: [{ label: "Spanish" }, { label: "English" }, { label: "Klingon" }],
        staffOnly: false,
      },
    ]);
    expect(sub(rec, "041", "a")).toEqual(["spa", "eng"]);
    expect(sub(rec, "546", "a")).toEqual(["Spanish, English, Klingon."]);
    expect(rec.controlFields.find((c) => c.tag === "008")?.value.slice(35, 38)).toBe("spa");
  });

  it("keeps 008 at 40 characters in both written formats", () => {
    const rec = fromFields("item", [
      { key: "date", label: "Date", kind: "date", value: "1920/1935", staffOnly: false },
    ]);
    expect(rec.leader.slice(7, 8)).toBe("d");
    const text = xml(rec);
    const f008 = /<controlfield tag="008">([^<]*)<\/controlfield>/.exec(text)?.[1] ?? "";
    expect(f008).toHaveLength(40);
    expect(f008.slice(35, 38)).toBe("und");
    const bin = writeMarc21(rec);
    if (!bin.ok) throw new Error("not written");
    const body = new TextDecoder().decode(bin.value);
    expect(body).toContain(f008 + "\u001e");
  });

  it("reads EDTF dates into 008 and 245 (second review)", () => {
    const f008 = (value: string): string => {
      const rec = fromFields("collection", [
        { key: "date", label: "Date", kind: "date", value, staffOnly: false },
      ]);
      return rec.controlFields.find((c) => c.tag === "008")?.value.slice(6, 15) ?? "";
    };
    expect(f008("1900/1950")).toBe("i19001950");
    expect(f008("1909~")).toBe("q19091909");
    expect(f008("195X")).toBe("q195u195u");
    expect(f008("1920/..")).toBe("i1920uuuu");
    expect(f008("1920")).toBe("s1920    ");
    expect(f008("not a date")).toBe("nuuuuuuuu");
    const rec = fromFields("collection", [
      { key: "date", label: "Date", kind: "date", value: "1900/1950", staffOnly: false },
    ]);
    expect(sub(rec, "245", "f")).toEqual(["1900-1950"]);
  });

  it("writes an inverted personal name as one, whatever the surname (second review)", () => {
    const rec = fromFields("collection", [
      {
        key: "creators",
        label: "Creators",
        kind: "controlled_term",
        value: [
          { label: "Church, Frederic Edwin, 1826-1900" },
          { label: "Family Service Association" },
        ],
        staffOnly: false,
      },
    ]);
    expect(sub(rec, "100", "a")).toEqual(["Church, Frederic Edwin, 1826-1900"]);
    expect(sub(rec, "710", "a")).toEqual(["Family Service Association"]);
  });
});

it("marks every 590 field staff-only (second review)", () => {
  const unit: EadUnit = {
    ...publicUnit(SAMPLE_MODEL.archdesc),
    notes: [{ kind: "appraisal", head: "Value", paragraphs: ["One.", "Two."], internal: true }],
  };
  const rec = record({ header: { notes: [] }, archdesc: unit });
  expect(sub(rec, "590", "a")).toEqual(["Staff only (Value): One.", "Staff only (Value): Two."]);
});

it("writes a railroad or a firm named for places as an organization, not a person (S-1818)", () => {
  const tagOf = (label: string) =>
    record({
      header: { notes: [] },
      archdesc: { ...publicUnit(SAMPLE_MODEL.archdesc), creators: [{ element: "name", label }] },
    }).dataFields.find((f) => ["100", "110"].includes(f.tag))?.tag;
  expect(tagOf("Galveston, Houston and Henderson Railroad")).toBe("110");
  expect(tagOf("Galveston, Harrisburg & San Antonio Railway Company")).toBe("110");
  expect(tagOf("Dickinson, City of")).toBe("110");
  expect(tagOf("Church, Frederic Edwin, 1826-1900")).toBe("100");
  expect(tagOf("Invented, Ada Post, 1900-1950")).toBe("100");
});
