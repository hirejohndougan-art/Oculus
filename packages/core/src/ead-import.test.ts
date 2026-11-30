// Planning an EAD import (T-059c1, D-107, D-141): the drafts and the dry-run
// report, against the DACS preset and the invented sample finding aids.
import { describe, expect, it } from "vitest";
import {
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
    expect(top.level).toBe("collection");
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
    expect(p.report.byLevel).toEqual({ collection: 1, series: 2, file: 1, item: 1 });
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
    expect(top.fields.scope_and_content).toHaveLength(60);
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
});
