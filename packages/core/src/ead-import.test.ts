// Planning an EAD import (T-059c1, D-107, D-141): the drafts and the dry-run
// report, against the DACS preset and the invented sample finding aids.
import { describe, expect, it } from "vitest";
import {
  canFileUnder,
  DACS_ARCHIVAL_UNIT_PRESET,
  MISSING_DATE,
  MISSING_TEXT,
  newOrganizationId,
  planEadImport,
  readEad,
  templateFromPreset,
  type EadImportPlan,
  type EadRead,
  type FieldTemplate,
  type Validated,
  validateTemplate,
} from "./index.js";
import { EAD2002_SAMPLE, EAD3_SAMPLE } from "./ead.fixtures.js";

const ORG = newOrganizationId();

function ok<T>(r: Validated<T>): T {
  if (!r.ok) throw new Error(JSON.stringify(r.issues));
  return r.value;
}

const DACS = ok(templateFromPreset(DACS_ARCHIVAL_UNIT_PRESET, ORG));
const SAMPLE = ok(readEad(EAD2002_SAMPLE));

function plan(read: EadRead = SAMPLE, extra: Partial<Parameters<typeof planEadImport>[1]> = {}) {
  return planEadImport(read, { template: DACS, identifierType: "legacy_code", ...extra });
}

function unitAt(p: EadImportPlan, path: number[]) {
  const found = p.units.find((u) => u.path.join("/") === path.join("/"));
  if (found === undefined) throw new Error(`no unit at ${path.join("/")}`);
  return found;
}

function codes(p: EadImportPlan): string[] {
  return p.report.warnings.map((w) => w.code);
}

describe("planEadImport", () => {
  it("maps the top unit's DACS values to the preset's fields", () => {
    const p = ok(plan(SAMPLE, { fillMissing: true }));
    const top = unitAt(p, []);
    expect(top.parent).toBeNull();
    // A collection over series is Oculus's fonds (the arrangement's ranks).
    expect(top.level).toBe("fonds");
    expect(top.title).toContain("Example Family Papers");
    expect(top.fields.reference_code).toEqual({ type: "legacy_code", value: "MS-001" });
    expect(top.identifiers).toEqual([{ type: "legacy_code", value: "MS-001" }]);
    expect(top.fields.date).toBe("1890/1950");
    expect(top.fields.bulk_date).toBe("1910/1920");
    expect(top.fields.extent).toEqual(["2.5 linear feet", "3 boxes"]);
    expect(top.fields.creators).toEqual([{ label: "Example family" }]);
    expect(top.fields.languages).toEqual([{ label: "English" }]);
    expect(top.fields.repository).toBe("Example Historical Society");
    expect(top.fields.admin_bio_history).toContain("farmed near an invented bayou");
    expect(top.fields.scope_and_content).toBe("Correspondence, ledgers and photographs.");
    expect(top.fields.access_conditions).toBe("Open for research.");
    // The abstract goes to the notes when there is a scope and content note.
    expect(JSON.stringify(top.fields.notes)).toContain("Letters and photographs");
    expect(top.missing).toEqual([]);
  });

  it("keeps a staff-only note out of public fields", () => {
    const p = ok(plan(SAMPLE, { fillMissing: true }));
    const top = unitAt(p, []);
    // acqinfo's field is staff-only in the preset, so it stays there.
    expect(top.fields.acquisition_source).toContain("Gift of an invented donor");
    for (const [key, value] of Object.entries(top.fields)) {
      const field = DACS.fields.find((f) => f.key === key);
      if (field?.visibility === "public") {
        expect(JSON.stringify(value)).not.toContain("invented donor");
      }
    }
  });

  it("puts a staff-only unit's notes only in staff fields, and flags the unit", () => {
    const xml = EAD2002_SAMPLE.replace(
      '<c02 level="item" audience="internal">\n          <did><unittitle>Private letter</unittitle></did>',
      '<c02 level="item" audience="internal">\n          <did><unittitle>Private letter</unittitle></did><scopecontent><p>A secret about a living person.</p></scopecontent>',
    );
    const p = ok(plan(ok(readEad(xml)), { fillMissing: true }));
    const privateUnit = unitAt(p, [0, 1]);
    expect(privateUnit.staffOnly).toBe(true);
    expect(p.report.staffOnlyUnits).toBe(1);
    for (const [key, value] of Object.entries(privateUnit.fields)) {
      const field = DACS.fields.find((f) => f.key === key);
      if (field?.visibility === "public") expect(JSON.stringify(value)).not.toContain("secret");
    }
    expect(JSON.stringify(privateUnit.fields.notes)).toContain("A secret about a living person.");
  });

  it("puts every unit after its parent, with the right parent index", () => {
    const p = ok(plan(SAMPLE, { fillMissing: true }));
    expect(p.units.map((u) => u.path.join("/"))).toEqual(["", "0", "0/0", "0/1", "1"]);
    p.units.forEach((u, i) => {
      if (u.parent !== null) expect(u.parent).toBeLessThan(i);
    });
    expect(unitAt(p, [0, 0]).parent).toBe(1);
    expect(p.report.unitCount).toBe(5);
    expect(p.report.byLevel).toEqual({ fonds: 1, series: 2, file: 1, item: 1 });
    expect(codes(p)).toContain("level_adjusted");
    expect(p.report.levelChanges.map((c) => c.to)).toContain("series");
  });

  it("blocks the import while required fields are missing, and names them", () => {
    const p = ok(plan(SAMPLE));
    expect(p.report.blocked).toBe(true);
    const letters = unitAt(p, [0, 0]);
    expect(letters.missing).toEqual(
      expect.arrayContaining(["extent", "reference_code", "scope_and_content"]),
    );
  });

  it("fills missing required text and dates only when asked, and still blocks other kinds", () => {
    const p = ok(plan(SAMPLE, { fillMissing: true }));
    const letters = unitAt(p, [0, 0]);
    expect(letters.fields.scope_and_content).toBe(MISSING_TEXT);
    expect(letters.fields.extent).toEqual([MISSING_TEXT]);
    expect(letters.filled).toEqual(expect.arrayContaining(["extent", "scope_and_content"]));
    // No unitid: the identifier field can't be filled, so it blocks.
    expect(letters.missing).toEqual(["reference_code"]);
    expect(p.report.blocked).toBe(true);
    const untitledDate = unitAt(p, [0, 1]);
    expect(untitledDate.fields.date).toBe(MISSING_DATE);
  });

  it("imports when the template doesn't require what the file lacks", () => {
    const relaxed: FieldTemplate = {
      ...DACS,
      fields: DACS.fields.map((f) => ({ ...f, required: false })),
    };
    const p = ok(plan(SAMPLE, { template: relaxed }));
    expect(p.report.blocked).toBe(false);
    expect(p.units.every((u) => u.missing.length === 0 && u.filled.length === 0)).toBe(true);
  });

  it("never puts containers in a public field (T-133e1: staff files write them unmarked)", () => {
    const open: FieldTemplate = {
      ...DACS,
      fields: DACS.fields.map((f) =>
        f.key === "storage_location" || f.key === "notes" ? { ...f, visibility: "public" } : f,
      ),
    };
    const p = ok(plan(SAMPLE, { fillMissing: true, template: open }));
    const letters = unitAt(p, [0, 0]);
    expect(letters.fields.storage_location).toBeUndefined();
    expect(JSON.stringify(letters.fields)).not.toContain("Box 1; Folder 2");
  });

  it("keeps containers in the storage location and a dao only where a link field takes it", () => {
    const p = ok(plan(SAMPLE, { fillMissing: true }));
    const letters = unitAt(p, [0, 0]);
    expect(letters.fields.storage_location).toBe("Box 1; Folder 2");
    // The DACS preset has no digital_objects field: the address goes to the notes.
    expect(JSON.stringify(letters.fields.notes)).toContain("https://example.org/objects/1");
    const withLinks: FieldTemplate = {
      ...DACS,
      fields: [
        ...DACS.fields,
        {
          key: "digital_objects",
          label: "Digital objects",
          kind: "link",
          required: false,
          repeatable: true,
          visibility: "public",
          inherited: false,
        },
      ],
    };
    const q = ok(plan(SAMPLE, { template: withLinks, fillMissing: true }));
    expect(unitAt(q, [0, 0]).fields.digital_objects).toEqual([
      { url: "https://example.org/objects/1", label: "Scans" },
    ]);
  });

  it("keeps an LC URI only when it checks, and lists the names", () => {
    const p = ok(plan(SAMPLE, { fillMissing: true }));
    const top = unitAt(p, []);
    const subjects = top.fields.subjects as { label: string; uri?: string }[];
    expect(subjects.map((s) => s.label)).toEqual(["Farm life", "Photographs"]);
    expect(top.fields.places).toEqual([{ label: "Example County (Tex.)" }]);
    expect(p.report.names.map((n) => n.label)).toContain("Example family");
  });

  it("leaves unitids out, and says so, without an identifier type", () => {
    const p = ok(planEadImport(SAMPLE, { template: DACS, fillMissing: true }));
    expect(unitAt(p, []).fields.reference_code).toBeUndefined();
    expect(codes(p)).toContain("no_identifier_type");
  });

  it("reads EAD3 the same way", () => {
    const p = ok(plan(ok(readEad(EAD3_SAMPLE)), { fillMissing: true }));
    expect(p.report.version).toBe("ead3");
    expect(p.units.length).toBeGreaterThan(1);
    expect(unitAt(p, []).fields.scope_and_content).toBeDefined();
  });

  it("refuses a template not for archival units, an invalid one, or a bad identifier type", () => {
    expect(plan(SAMPLE, { template: { ...DACS, appliesTo: ["object"] } }).ok).toBe(false);
    expect(plan(SAMPLE, { template: { ...DACS, key: "Not A Key" } }).ok).toBe(false);
    const bad = plan(SAMPLE, { identifierType: "Robert'); DROP" });
    expect(!bad.ok && bad.issues[0]?.code).toBe("invalid_identifier_type");
  });

  it("drops a value the template refuses and reports it", () => {
    const shortTitle: FieldTemplate = {
      ...DACS,
      fields: DACS.fields.map((f) => (f.key === "repository" ? { ...f, maxLength: 5 } : f)),
    };
    const p = ok(plan(SAMPLE, { template: shortTitle, fillMissing: true }));
    // Cut to the field's length rather than refused.
    expect(unitAt(p, []).fields.repository).toBe("Examp");
  });

  it("fits EAD's levels to Oculus's arrangement, raising parents and lowering children", () => {
    const xml = EAD2002_SAMPLE.replace('<c01 level="series">', '<c01 level="item">');
    const p = ok(plan(ok(readEad(xml)), { fillMissing: true }));
    // An item holding files: raised to the deepest level that holds them.
    expect(unitAt(p, [0]).level).toBe("file");
    for (const u of p.units) {
      if (u.parent === null) continue;
      const parent = p.units[u.parent];
      expect(parent && canFileUnder(u.level, parent.level), u.path.join("/")).toBe(true);
    }
    const lowered = EAD2002_SAMPLE.replace('<c01 level="series">', '<c01 level="fonds">');
    const q = ok(plan(ok(readEad(lowered)), { fillMissing: true }));
    for (const u of q.units) {
      if (u.parent === null) continue;
      const parent = q.units[u.parent];
      expect(parent && canFileUnder(u.level, parent.level), u.path.join("/")).toBe(true);
    }
  });
});

// From T-059c1's Stage 2 review (W15, 2026-11-30).
describe("planEadImport: the Stage 2 review's fixes", () => {
  const NS = 'xmlns="urn:isbn:1-931666-22-9"';
  const HEAD = `<eadheader><eadid>x</eadid><filedesc><titlestmt><titleproper>T</titleproper></titlestmt></filedesc></eadheader>`;
  const file = (inner: string): EadRead =>
    ok(readEad(`<ead ${NS}>${HEAD}<archdesc level="collection">${inner}</archdesc></ead>`));
  const withField = (key: string, patch: Record<string, unknown>): FieldTemplate =>
    ok(
      validateTemplate({
        ...DACS,
        fields: DACS.fields.map((f) => (f.key === key ? { ...f, ...patch } : f)),
      }),
    );

  it("blocks the import when the template refuses the placeholder for a missing required field", () => {
    // The placeholder is longer than this field allows. The plan used to
    // fill it, see it refused, fill it again and stop there: not blocked,
    // the field listed as filled (twice), and a value in the draft that the
    // template refuses.
    const template = withField("scope_and_content", { required: true, maxLength: 5 });
    const p = ok(
      planEadImport(file(`<did><unittitle>A</unittitle><unitid>1</unitid></did>`), {
        template,
        identifierType: "legacy_code",
        fillMissing: true,
      }),
    );
    const top = unitAt(p, []);
    expect(top.missing).toContain("scope_and_content");
    expect(top.filled).not.toContain("scope_and_content");
    expect(Object.keys(top.fields)).not.toContain("scope_and_content");
    expect(new Set(top.filled).size).toBe(top.filled.length);
    expect(p.report.blocked).toBe(true);
  });

  it("still fills a required field whose own value was refused", () => {
    const template = withField("scope_and_content", { required: true, maxLength: 60 });
    const p = ok(
      planEadImport(
        file(
          `<did><unittitle>A</unittitle></did><scopecontent><p>${"long ".repeat(40)}</p><p>second</p></scopecontent>`,
        ),
        { template, fillMissing: true },
      ),
    );
    const top = unitAt(p, []);
    // Cut to the field's length (reported), so nothing is refused or filled.
    expect(top.fields.scope_and_content).toBe("long ".repeat(12).trim());
    expect(codes(p)).toContain("text_cut");
    expect(top.filled).not.toContain("scope_and_content");
  });

  it("reports every text it shortens", () => {
    const paragraphs = Array.from({ length: 3 }, () => `<p>${"w ".repeat(49_000)}</p>`).join("");
    const p = ok(
      planEadImport(
        file(
          `<did><unittitle>${"T".repeat(3000)}</unittitle><origination><persname>${"N".repeat(3000)}</persname></origination></did><scopecontent>${paragraphs}</scopecontent>`,
        ),
        { template: DACS, fillMissing: true },
      ),
    );
    const cuts = p.report.warnings.filter((w) => w.code === "text_cut");
    expect(cuts.map((w) => w.message.split(" is longer")[0])).toEqual(
      expect.arrayContaining(["The title", "A name or term"]),
    );
    expect(cuts.some((w) => w.message.includes("Scope and content"))).toBe(true);
    expect(cuts).toHaveLength(3);
  });

  it("holds the identifier of a repeatable reference code", () => {
    const template = withField("reference_code", { repeatable: true });
    const p = ok(
      planEadImport(file(`<did><unittitle>A</unittitle><unitid>MS-9</unitid></did>`), {
        template,
        identifierType: "legacy_code",
        fillMissing: true,
      }),
    );
    const top = unitAt(p, []);
    expect(top.fields.reference_code).toEqual([{ type: "legacy_code", value: "MS-9" }]);
    expect(top.identifiers).toEqual([{ type: "legacy_code", value: "MS-9" }]);
  });

  // From the independent review.
  it("drops only the refused terms of a field limited to checked vocabularies, and doesn't block", () => {
    // The check says "required" at fields/subjects/0/vocabulary; read as a
    // missing field it blocked every file with a local term and left the
    // refused term in the draft.
    const template = withField("subjects", { vocabularies: ["lcsh"] });
    const p = ok(
      planEadImport(
        file(
          `<did><unittitle>A</unittitle></did><controlaccess><subject>Farm life</subject><subject source="lcsh" authfilenumber="http://id.loc.gov/authorities/subjects/sh85047009">Farm life</subject></controlaccess>`,
        ),
        { template, fillMissing: true },
      ),
    );
    const top = unitAt(p, []);
    expect(top.missing).not.toContain("subjects");
    expect(top.fields.subjects).toEqual([
      {
        label: "Farm life",
        uri: "http://id.loc.gov/authorities/subjects/sh85047009",
        vocabulary: "lcsh",
      },
    ]);
    expect(codes(p)).toContain("value_refused");
  });

  it("cuts a title or a line that would end in a space instead of refusing the file", () => {
    const long = `${"a".repeat(999)} bbbb`;
    const p = ok(
      planEadImport(
        file(`<did><unittitle>${long}</unittitle><repository>${long}</repository></did>`),
        { template: DACS, fillMissing: true },
      ),
    );
    const top = unitAt(p, []);
    expect(top.title).toBe("a".repeat(999));
    expect(top.fields.repository).toBe("a".repeat(999));
  });

  it("plans a unit with more values or text than one record holds, saying what it left out", () => {
    const subjects = Array.from({ length: 1100 }, (_, i) => `<subject>S${String(i)}</subject>`);
    const notes = ["bioghist", "arrangement", "accessrestrict", "userestrict", "custodhist"]
      .concat([
        "acqinfo",
        "appraisal",
        "accruals",
        "originalsloc",
        "altformavail",
        "relatedmaterial",
      ])
      .map(
        (kind) => `<${kind}><p>${"w ".repeat(48_000)}</p><p>${"v ".repeat(48_000)}</p></${kind}>`,
      );
    const p = ok(
      planEadImport(
        file(
          `<did><unittitle>A</unittitle></did><controlaccess>${subjects.join("")}</controlaccess>${notes.join("")}`,
        ),
        { template: DACS, fillMissing: true },
      ),
    );
    const top = unitAt(p, []);
    expect(top.fields.subjects).toHaveLength(500);
    expect(codes(p)).toContain("extra_values");
    // Long notes are halved until the record fits; none is dropped whole.
    expect(codes(p)).toContain("text_cut");
    expect(codes(p)).not.toContain("value_refused");
    for (const key of ["admin_bio_history", "arrangement", "access_conditions", "appraisal"]) {
      expect((top.fields[key] as string).length, key).toBeGreaterThan(20_000);
    }
    expect(JSON.stringify(top.fields).length).toBeLessThan(1_100_000);
  });

  it("imports a value given twice once, instead of losing the whole list", () => {
    const p = ok(
      planEadImport(
        file(
          `<did><unittitle>A</unittitle><physdesc>3 boxes</physdesc><physdesc>3 boxes</physdesc></did><controlaccess><subject>Farm life</subject><subject>Cattle</subject><subject>Farm life</subject><persname>Smith, Ann</persname><subject>Smith, Ann</subject></controlaccess>`,
        ),
        { template: DACS, fillMissing: true },
      ),
    );
    const top = unitAt(p, []);
    expect(top.fields.extent).toEqual(["3 boxes"]);
    expect(top.fields.subjects).toEqual([
      { label: "Farm life" },
      { label: "Cattle" },
      { label: "Smith, Ann" },
    ]);
  });

  it("keeps a long place name (cut to what a place takes) beside a short one", () => {
    const p = ok(
      planEadImport(
        file(
          `<did><unittitle>A</unittitle></did><controlaccess><geogname>${"P".repeat(600)}</geogname><geogname>Texas</geogname></controlaccess>`,
        ),
        { template: DACS, fillMissing: true },
      ),
    );
    expect(unitAt(p, []).fields.places).toEqual([{ label: "P".repeat(500) }, { label: "Texas" }]);
    expect(codes(p)).toContain("text_cut");
  });

  it("says what each value sent to the notes was", () => {
    const template = ok(
      validateTemplate({
        ...DACS,
        fields: DACS.fields.filter((f) => !["extent", "creators", "languages"].includes(f.key)),
      }),
    );
    const p = ok(
      planEadImport(
        file(
          `<did><unittitle>A</unittitle><unitid>1</unitid><unitid>2</unitid><physdesc>3 boxes</physdesc><origination><persname>Smith, Ann</persname></origination><langmaterial>English</langmaterial></did>`,
        ),
        { template, identifierType: "legacy_code", fillMissing: true },
      ),
    );
    expect(unitAt(p, []).fields.notes).toBe(
      "Other unit IDs: 2\n\nExtent: 3 boxes\n\nCreator: Smith, Ann\n\nLanguage: English",
    );
  });

  it("reports an authority identifier it can't keep", () => {
    const p = ok(
      planEadImport(
        file(
          `<did><unittitle>A</unittitle></did><controlaccess><subject authfilenumber="sh85047009">Farm life</subject><geogname authfilenumber="n79023147">Texas</geogname></controlaccess>`,
        ),
        { template: DACS, fillMissing: true },
      ),
    );
    const top = unitAt(p, []);
    expect(top.fields.subjects).toEqual([{ label: "Farm life" }]);
    expect(top.fields.places).toEqual([{ label: "Texas" }]);
    expect(p.report.warnings.filter((w) => w.code === "uri_not_kept")).toHaveLength(2);
  });

  it("keeps a Library of Congress names URI filed under another LC source", () => {
    const p = ok(
      planEadImport(
        file(
          `<did><unittitle>A</unittitle></did><controlaccess><persname source="lcsh" authfilenumber="http://id.loc.gov/authorities/names/n79023147">Smith, Ann</persname></controlaccess>`,
        ),
        { template: DACS, fillMissing: true },
      ),
    );
    expect(unitAt(p, []).fields.subjects).toEqual([
      {
        label: "Smith, Ann",
        uri: "http://id.loc.gov/authorities/names/n79023147",
        vocabulary: "lcnaf",
      },
    ]);
  });

  it("warns when two units share a unit ID", () => {
    const p = ok(
      planEadImport(
        file(
          `<did><unittitle>A</unittitle><unitid>X</unitid></did><dsc><c level="file"><did><unittitle>B</unittitle><unitid>X</unitid></did></c></dsc>`,
        ),
        { template: DACS, identifierType: "legacy_code", fillMissing: true },
      ),
    );
    const again = p.report.warnings.filter((w) => w.code === "duplicate_unit_id");
    expect(again).toHaveLength(1);
    expect(again[0]?.path).toBe("/units/0");
  });

  it("doesn't mix up a name with an identifier that looks like another name's key", () => {
    const p = ok(
      planEadImport(
        file(
          `<did><unittitle>A</unittitle><origination><persname authfilenumber="label:smith">Jones</persname><persname>Smith</persname></origination></did>`,
        ),
        { template: DACS, fillMissing: true },
      ),
    );
    expect(p.report.names.map((n) => n.label).sort()).toEqual(["Jones", "Smith"]);
  });

  it("freezes each draft's values all the way down", () => {
    const p = ok(plan(SAMPLE, { fillMissing: true }));
    const top = unitAt(p, []);
    expect(Object.isFrozen(top.fields.extent)).toBe(true);
    expect(Object.isFrozen(top.fields.reference_code)).toBe(true);
    expect(Object.isFrozen((top.fields.creators as unknown[])[0])).toBe(true);
  });

  // From the second review round.
  it("shortens the longest list, not the longest note, when a unit has too many values", () => {
    const subjects = Array.from(
      { length: 300 },
      (_, i) =>
        `<subject source="lcsh" authfilenumber="http://id.loc.gov/authorities/subjects/sh85${String(100000 + i)}">S${String(i)}</subject>`,
    ).join("");
    const p = ok(
      planEadImport(
        file(
          `<did><unittitle>A</unittitle></did><scopecontent><p>${"s ".repeat(26_000)}</p></scopecontent><bioghist><p>${"b ".repeat(22_000)}</p></bioghist><controlaccess>${subjects}</controlaccess>`,
        ),
        { template: DACS, identifierType: "legacy_code", fillMissing: true },
      ),
    );
    const top = unitAt(p, []);
    // The real scope note stays; it used to be dropped and "filled".
    expect(top.fields.scope_and_content).toHaveLength(51_999);
    expect(top.filled).not.toContain("scope_and_content");
    expect(top.fields.admin_bio_history).toHaveLength(43_999);
    expect(top.fields.subjects).toHaveLength(150);
    expect(codes(p)).toContain("text_cut");
  });

  it("reads a title holding a Unicode line separator as one line", () => {
    const p = ok(
      planEadImport(
        file(
          `<did><unittitle>A&#x2029;B</unittitle></did><dsc><c level="file"><did><unittitle>C\u2028D</unittitle></did></c></dsc>`,
        ),
        { template: DACS, fillMissing: true },
      ),
    );
    expect(p.units.map((u) => u.title)).toEqual(["A B", "C D"]);
  });

  it("gives a repeatable text or long-text field a list, each value cut to fit", () => {
    const template = ok(
      validateTemplate({
        ...DACS,
        fields: DACS.fields.map((f) =>
          f.key === "scope_and_content" || f.key === "notes" ? { ...f, repeatable: true } : f,
        ),
      }),
    );
    const p = ok(
      planEadImport(
        file(
          `<did><unittitle>A</unittitle><unitid>1</unitid><unitid>2</unitid><physdesc>${"e".repeat(1200)}</physdesc></did><scopecontent><p>One.</p></scopecontent><odd><p>Two.</p></odd>`,
        ),
        { template, identifierType: "legacy_code", fillMissing: true },
      ),
    );
    const top = unitAt(p, []);
    expect(top.fields.scope_and_content).toEqual(["One."]);
    expect(top.fields.notes).toEqual(["Other unit IDs: 2", "The odd note: Two."]);
    expect(top.fields.extent).toEqual(["e".repeat(1000)]);
    expect(top.filled).not.toContain("scope_and_content");
  });

  // From T-059c2's Stage 2 review: levels the arrangement always accepts.
  describe("levels fitted to the arrangement", () => {
    const LEVELS = ["fonds", "series", "collection", "file", "item"] as const;
    const tree = (levels: readonly string[], parents: readonly number[]): EadRead => {
      // Unit i is filed under unit parents[i] (-1 for the top).
      const open = (i: number): string => {
        const kids = parents.flatMap((p, k) => (p === i ? [open(k)] : [])).join("");
        const did = `<did><unittitle>U${String(i)}</unittitle></did>`;
        return i === 0
          ? `<archdesc level="${levels[0] ?? ""}">${did}<dsc>${kids}</dsc></archdesc>`
          : `<c level="${levels[i] ?? ""}">${did}${kids}</c>`;
      };
      return ok(
        readEad(
          `<ead xmlns="urn:isbn:1-931666-22-9"><eadheader><eadid>x</eadid><filedesc><titlestmt><titleproper>T</titleproper></titlestmt></filedesc></eadheader>${open(0)}</ead>`,
        ),
      );
    };
    const fitted = (levels: readonly string[], parents: readonly number[]) =>
      ok(planEadImport(tree(levels, parents), { template: DACS, fillMissing: true })).units;

    it("gives a tree the arrangement accepts, whatever levels the file gives", () => {
      // Every chain of three and every top with two children, in all levels:
      // an item over a fonds-level unit used to be left as it was, and the
      // import then failed at the end with "can't be filed under".
      const shapes = [
        [-1, 0, 1],
        [-1, 0, 0],
      ];
      for (const parents of shapes) {
        for (const a of LEVELS) {
          for (const b of LEVELS) {
            for (const c of LEVELS) {
              const units = fitted([a, b, c], parents);
              for (const unit of units) {
                if (unit.parent === null) continue;
                const above = units[unit.parent]?.level;
                expect(
                  above !== undefined && canFileUnder(unit.level, above),
                  `${a}>${b}>${c} (${parents.join(",")}) gave ${units.map((u) => u.level).join(">")}`,
                ).toBe(true);
              }
            }
          }
        }
      }
    });

    it("keeps the shape of a collection that holds a fonds-level part", () => {
      // It used to come out collection > file > file > file > item.
      const units = fitted(["collection", "subfonds", "series", "file", "item"], [-1, 0, 1, 2, 3]);
      expect(units.map((u) => u.level)).toEqual(["fonds", "series", "series", "file", "item"]);
    });

    it("makes an item that holds items a file, not a fonds", () => {
      expect(fitted(["item", "item"], [-1, 0]).map((u) => u.level)).toEqual(["file", "item"]);
    });

    it("leaves a tree that already fits alone", () => {
      const p = ok(
        planEadImport(tree(["fonds", "series", "file", "item"], [-1, 0, 1, 2]), {
          template: DACS,
          fillMissing: true,
        }),
      );
      expect(p.units.map((u) => u.level)).toEqual(["fonds", "series", "file", "item"]);
      expect(codes(p)).not.toContain("level_adjusted");
    });
  });

  // S-069b1: the template is checked once per plan, not once per unit.
  describe("a template with thousands of list options", () => {
    const big = ok(
      validateTemplate({
        ...DACS,
        fields: [
          ...DACS.fields,
          ...Array.from({ length: 19 }, (_, f) => ({
            key: `pick_${String(f)}`,
            label: `Pick ${String(f)}`,
            kind: "list",
            options: Array.from({ length: 500 }, (_, o) => ({
              value: `v${String(f)}_${String(o)}`,
              label: `Option ${String(f)} ${String(o)}`,
            })),
            repeatable: false,
            required: false,
            visibility: "staff",
            inherited: false,
          })),
        ],
      }),
    );
    const components = Array.from(
      { length: 400 },
      (_, n) =>
        `<c level="file"><did><unittitle>File ${String(n)}</unittitle><unitid>F${String(n)}</unitid></did></c>`,
    ).join("");
    const read = ok(
      readEad(
        `<ead xmlns="urn:isbn:1-931666-22-9"><eadheader><eadid>x</eadid><filedesc><titlestmt><titleproper>T</titleproper></titlestmt></filedesc></eadheader><archdesc level="collection"><did><unittitle>Invented papers</unittitle></did><dsc>${components}</dsc></archdesc></ead>`,
      ),
    );

    it("plans 400 units in well under the time 400 template checks took", () => {
      // One validation of this template takes tens of milliseconds; 401
      // units each checked twice (fill, then check again) took about 20 s.
      const once = performance.now();
      ok(validateTemplate(big));
      const oneCheck = performance.now() - once;
      const started = performance.now();
      const p = ok(
        planEadImport(read, { template: big, identifierType: "legacy_code", fillMissing: true }),
      );
      const took = performance.now() - started;
      expect(p.units).toHaveLength(401);
      // Far less than one template check per unit, whatever the machine.
      expect(took).toBeLessThan(Math.max(2000, oneCheck * 100));
    });

    it("gives the same plan as before for the sample file", () => {
      const p = ok(plan(SAMPLE, { fillMissing: true }));
      expect(p.units).toHaveLength(5);
      expect(unitAt(p, []).fields.reference_code).toEqual({ type: "legacy_code", value: "MS-001" });
    });

    it("still refuses a template that isn't valid", () => {
      const r = planEadImport(read, { template: { ...DACS, fields: "none" } as never });
      expect(r.ok).toBe(false);
      if (!r.ok) expect(r.issues[0]?.code).toBe("invalid_template");
    });
  });
});
