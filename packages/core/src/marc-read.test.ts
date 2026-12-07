// T-135b (D-325): reading MARC 21 for the EAD import. Every record is invented.
import { describe, expect, it } from "vitest";
import { FULL_MODEL } from "./ead.fixtures.js";
import { readEad } from "./ead-read.js";
import type { EadUnit } from "./ead-model.js";
import { marcFromFindingAid, writeMarc, type MarcRecord } from "./marc-export.js";
import { findingAidFromMarc, marcToEad, readMarcRecord } from "./marc-read.js";

const ID = "0b7c3c1e-2f4a-4c55-9d3e-1a2b3c4d5e6f";
const AT = "2026-12-07T15:04:05Z";

function exported(format: "marcxml" | "mrc", unit: EadUnit = FULL_MODEL.archdesc): Uint8Array {
  const made = marcFromFindingAid(
    { header: { notes: [] }, archdesc: unit },
    { audience: "staff", recordId: ID, generatedAt: AT },
  );
  if (!made.ok) throw new Error(JSON.stringify(made.issues));
  const written = writeMarc(made.value.record, format);
  if (!written.ok) throw new Error(JSON.stringify(written.issues));
  return written.value.bytes;
}

function read(bytes: Uint8Array) {
  const record = readMarcRecord(bytes);
  if (!record.ok) throw new Error(JSON.stringify(record.issues));
  const aid = findingAidFromMarc(record.value);
  if (!aid.ok) throw new Error(JSON.stringify(aid.issues));
  return aid.value;
}

const enc = (s: string) => new TextEncoder().encode(s);

describe("readMarcRecord and findingAidFromMarc (T-135b)", () => {
  it("reads back what T-135a writes, in both formats, the same", () => {
    const xml = read(exported("marcxml"));
    const mrc = read(exported("mrc"));
    expect(mrc.findingAid).toEqual(xml.findingAid);
    const unit = xml.findingAid.archdesc;
    expect(unit.title).toBe("Full fonds");
    expect(unit.level).toBe("collection");
    expect(unit.identifiers).toEqual(["F-1"]);
    expect(unit.dates).toContainEqual({
      text: "1900-1950",
      normal: "1900/1950",
      type: "inclusive",
    });
    expect(unit.dates).toContainEqual({ text: "1920-1925", normal: "1920/1925", type: "bulk" });
    expect(unit.extents).toContainEqual({ text: "3 linear feet" });
    expect(unit.creators[0]).toMatchObject({
      element: "persname",
      label: "Creator 0",
      identifier: "http://id.loc.gov/authorities/names/n00000000",
      source: "lcnaf",
      role: "creator",
    });
    expect(unit.languages).toContainEqual({ label: "English", code: "eng" });
    expect(unit.abstracts).toEqual(["An abstract with a < and a >."]);
    expect(unit.notes.find((n) => n.kind === "scopecontent")?.paragraphs.length).toBeGreaterThan(0);
    expect(unit.accessPoints.find((a) => a.element === "subject")).toMatchObject({
      label: "Term 0",
      source: "local",
    });
    expect(unit.links.map((l) => l.url)).toContain("https://example.org/a?x=1&y=2");
    // Staff-only values (590) come back staff-only.
    const staff = unit.notes.filter((n) => n.internal);
    expect(staff.length).toBeGreaterThan(0);
    expect(staff.some((n) => n.head === "Location" && n.paragraphs[0] === "Room 2")).toBe(true);
  });

  it("keeps a field with no place of its own as a note headed with its tag", () => {
    const xml = `<?xml version="1.0"?>
<record xmlns="http://www.loc.gov/MARC21/slim">
  <leader>00000npcaa2200000 c 4500</leader>
  <datafield tag="245" ind1="0" ind2="0"><subfield code="a">Invented papers /</subfield></datafield>
  <datafield tag="024" ind1="7" ind2=" "><subfield code="a">ark:/99999/fk4</subfield><subfield code="2">ark</subfield></datafield>
</record>`;
    const got = read(enc(xml));
    expect(got.findingAid.archdesc.title).toBe("Invented papers");
    expect(got.findingAid.archdesc.notes).toContainEqual({
      kind: "odd",
      head: "MARC 024",
      paragraphs: ["ark:/99999/fk4 ark"],
      internal: false,
    });
    expect(got.notices.map((n) => n.code)).toEqual(["kept_as_note"]);
  });

  it("refuses what isn't one MARC record", () => {
    const one = exported("mrc");
    const two = new Uint8Array([...one, ...one]);
    const cases: [Uint8Array, string][] = [
      [new Uint8Array(), "not_marc"],
      [enc("hello"), "not_marc"],
      [two, "one_record_only"],
      [one.slice(0, one.byteLength - 10), "not_marc"],
      [enc("<collection xmlns='http://www.loc.gov/MARC21/slim'/>"), "not_marc"],
      [
        enc(
          "<collection xmlns='http://www.loc.gov/MARC21/slim'><record><leader/></record><record><leader/></record></collection>",
        ),
        "one_record_only",
      ],
      [enc("<html><body>not marc</body></html>"), "not_marc"],
      [new Uint8Array(5 * 2 ** 20).fill(0x41), "file_too_large"],
    ];
    for (const [bytes, code] of cases) {
      const r = readMarcRecord(bytes);
      expect([r.ok, r.ok ? "" : r.issues[0]?.code]).toEqual([false, code]);
    }
  });

  it("refuses a directory that points outside the record", () => {
    const bytes = exported("mrc");
    // The first directory entry's length made huge.
    const bad = new Uint8Array(bytes);
    bad.set(enc("9999"), 24 + 3);
    expect(readMarcRecord(bad).ok).toBe(false);
  });

  it("refuses MARC-8 beyond ASCII, and XML with a DTD's entities", () => {
    const bytes = new Uint8Array(exported("mrc"));
    bytes[9] = 0x20; // leader 09: MARC-8
    // Plain ASCII reads the same either way.
    expect(readMarcRecord(bytes).ok).toBe(true);
    const withAccent = new Uint8Array(
      exported("mrc", { ...FULL_MODEL.archdesc, title: "Café records", children: [] }),
    );
    withAccent[9] = 0x20;
    const r = readMarcRecord(withAccent);
    expect([r.ok, r.ok ? "" : r.issues[0]?.code]).toEqual([false, "marc8_not_read"]);
    const xxe = `<?xml version="1.0"?><!DOCTYPE r [<!ENTITY x SYSTEM "file:///etc/passwd">]>
<record xmlns="http://www.loc.gov/MARC21/slim"><leader>00000npcaa2200000 c 4500</leader>
<datafield tag="245" ind1="0" ind2="0"><subfield code="a">&x;</subfield></datafield></record>`;
    expect(readMarcRecord(enc(xxe)).ok).toBe(false);
  });

  it("needs a title", () => {
    const record: MarcRecord = {
      leader: "00000npcaa2200000 c 4500",
      controlFields: [],
      dataFields: [{ tag: "520", ind1: "2", ind2: " ", subfields: [{ code: "a", value: "x" }] }],
    };
    const r = findingAidFromMarc(record);
    expect([r.ok, r.ok ? "" : r.issues[0]?.code]).toEqual([false, "no_title"]);
  });
});

describe("marcToEad (T-135b)", () => {
  it("writes EAD 2002 the EAD reader reads, the same bytes each time", () => {
    const bytes = exported("marcxml");
    const a = marcToEad(bytes);
    const b = marcToEad(bytes);
    if (!a.ok || !b.ok) throw new Error("not converted");
    expect(a.value.xml).toBe(b.value.xml);
    const back = readEad(a.value.xml);
    if (!back.ok) throw new Error(JSON.stringify(back.issues));
    expect(back.value.findingAid.archdesc.title).toBe("Full fonds");
    // Staff-only notes stay marked so in the EAD the import reads.
    expect(a.value.xml).toContain('audience="internal"');
  });
});

describe("the review's cases (T-135b)", () => {
  const rec = (fields: string) =>
    enc(`<record xmlns="http://www.loc.gov/MARC21/slim"><leader>00000npcaa2200000 c 4500</leader>
<datafield tag="245" ind1="0" ind2="0"><subfield code="a">Invented papers</subfield><subfield code="f">March 3, 1901</subfield><subfield code="c">kept</subfield></datafield>${fields}</record>`);

  it("keeps MARC's private notes, purchase prices and nonpublic notes staff-only", () => {
    const got = read(
      rec(`<datafield tag="541" ind1="0" ind2=" "><subfield code="a">Invented Donor</subfield><subfield code="h">$5000</subfield></datafield>
<datafield tag="583" ind1="1" ind2=" "><subfield code="a">appraised</subfield><subfield code="x">Nonpublic: invented</subfield></datafield>
<datafield tag="852" ind1=" " ind2=" "><subfield code="a">Invented Society</subfield><subfield code="x">shelf 9, nonpublic</subfield></datafield>`),
    );
    const notes = got.findingAid.archdesc.notes;
    expect(notes.find((n) => n.paragraphs[0] === "Invented Donor")?.internal).toBe(true);
    expect(notes.find((n) => n.paragraphs[0] === "$5000")?.internal).toBe(true);
    expect(notes.find((n) => n.paragraphs[0] === "appraised")?.internal).toBe(false);
    expect(notes.find((n) => n.paragraphs[0] === "Nonpublic: invented")?.internal).toBe(true);
    expect(notes.find((n) => n.paragraphs[0] === "shelf 9, nonpublic")?.internal).toBe(true);
    // Nothing private in a public note.
    for (const n of notes.filter((x) => !x.internal)) {
      expect(n.paragraphs.join(" ")).not.toMatch(/\$5000|Nonpublic|shelf 9/);
    }
  });

  it("keeps a date with a comma whole, and subfields with no place as notes", () => {
    const got = read(rec(""));
    expect(got.findingAid.archdesc.dates).toEqual([{ text: "March 3, 1901", type: "inclusive" }]);
    expect(got.findingAid.archdesc.notes).toContainEqual({
      kind: "odd",
      head: "MARC 245 c",
      paragraphs: ["kept"],
      internal: false,
    });
  });

  it("refuses a directory that points two fields at the same bytes", () => {
    const bytes = exported("mrc");
    const base = Number(new TextDecoder().decode(bytes.slice(12, 17)));
    const dir = new TextDecoder().decode(bytes.slice(24, base - 1));
    // The second entry pointed at the first entry's bytes.
    const first = dir.slice(0, 12);
    const second = dir.slice(12, 24);
    const forged = dir.replace(second, second.slice(0, 3) + first.slice(3));
    const bad = new Uint8Array(bytes);
    bad.set(enc(forged), 24);
    const r = readMarcRecord(bad);
    expect(r.ok).toBe(false);
  });
});
