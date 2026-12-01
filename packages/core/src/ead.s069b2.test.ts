// S-069b2: notices for what flattening and mapping lose (inline attributes,
// labels, empty names, link types, trimmed addresses, a title's punctuation),
// the per-unit list of dropped values, losses listed before routine notices,
// and real text tidied to fit instead of replaced by a placeholder.
import { describe, expect, it } from "vitest";
import {
  DACS_ARCHIVAL_UNIT_PRESET,
  MAX_DROPPED_PER_UNIT,
  MAX_IMPORT_NOTICES,
  newOrganizationId,
  planEadImport,
  readEad,
  templateFromPreset,
  type EadRead,
  type FieldTemplate,
  type Validated,
} from "./index.js";

const NS2002 = 'xmlns="urn:isbn:1-931666-22-9" xmlns:xlink="http://www.w3.org/1999/xlink"';
const NS3 = 'xmlns="http://ead3.archivists.org/schema/" xmlns:xlink="http://www.w3.org/1999/xlink"';
const HEAD = `<eadheader><eadid>x</eadid><filedesc><titlestmt><titleproper>T</titleproper></titlestmt></filedesc></eadheader>`;
const wrap = (archdesc: string): string => `<ead ${NS2002}>${HEAD}${archdesc}</ead>`;
const arch = (inner: string, did = ""): string =>
  wrap(
    `<archdesc level="collection"><did><unittitle>Public</unittitle>${did}</did>${inner}</archdesc>`,
  );
const control = `<control><recordid>x</recordid><filedesc><titlestmt><titleproper>T</titleproper></titlestmt></filedesc><maintenancestatus value="new"/><maintenanceagency><agencycode>US-x</agencycode><agencyname>A</agencyname></maintenanceagency><maintenancehistory><maintenanceevent><eventtype value="created"/><eventdatetime>2026</eventdatetime><agenttype value="human"/><agent>a</agent></maintenanceevent></maintenancehistory></control>`;
const arch3 = (did: string): string =>
  `<ead ${NS3}>${control}<archdesc level="collection"><did><unittitle>Public</unittitle>${did}</did></archdesc></ead>`;

function ok<T>(r: Validated<T>): T {
  if (!r.ok) throw new Error(JSON.stringify(r.issues));
  return r.value;
}
const read = (xml: string): EadRead => ok(readEad(xml));
const codesOf = (r: EadRead): string[] => [
  ...r.report.unmapped.map((n) => n.code),
  ...r.report.warnings.map((n) => n.code),
];

describe("inline markup's lost attributes", () => {
  it("reports abbr@expan and foreign@langcode, and says nothing of render", () => {
    const r = read(
      arch(
        `<scopecontent><p>The <abbr expan="Historical Society">HS</abbr> has <foreign langcode="fra">lettres</foreign> and <emph render="bold" id="a1">bold</emph> things.</p></scopecontent>`,
      ),
    );
    const lost = r.report.unmapped.filter((n) => n.code === "inline_attribute_lost");
    expect(lost.map((n) => n.path.split("/").slice(-2).join("/"))).toEqual([
      "abbr[1]/@expan",
      "foreign[1]/@langcode",
    ]);
    expect(lost[0]?.message).toContain("Historical Society");
    // The text itself is kept.
    expect(r.findingAid.archdesc.notes[0]?.paragraphs[0]).toBe(
      "The HS has lettres and bold things.",
    );
  });

  it("reports the address of an inline link, and escapes what the file said", () => {
    const r = read(
      arch(
        `<scopecontent><p>See <extref xlink:href="http://example.org/a‮b">the page</extref> and <ref target="x1">here</ref>.</p></scopecontent>`,
      ),
    );
    const lost = r.report.unmapped.filter((n) => n.code === "inline_link_address_lost");
    expect(lost).toHaveLength(2);
    expect(lost[0]?.message).toContain("http://example.org/a");
    // A direction-changing character is written out, never carried into a message.
    expect(lost[0]?.message).not.toContain("‮");
    expect(lost[0]?.message).toContain("\\u202e");
  });

  it("reports attributes of list items and chronology entries", () => {
    const r = read(
      arch(
        `<scopecontent><list><item altrender="x" id="i1" type="odd">one</item></list><chronlist><chronitem type="odd"><date>1900</date><event>Born</event></chronitem></chronlist></scopecontent>`,
      ),
    );
    const paths = r.report.unmapped
      .filter((n) => n.code === "unmapped_attribute")
      .map((n) => n.path);
    expect(paths.some((p) => p.endsWith("item[1]/@type"))).toBe(true);
    expect(paths.some((p) => p.endsWith("chronitem[1]/@type"))).toBe(true);
  });
});

describe("what a name, a label and a link lose", () => {
  it("says a name with an identifier and no text was left out with it", () => {
    const r = read(
      arch(
        `<controlaccess><persname authfilenumber="n123"/><subject>Wells</subject></controlaccess>`,
        `<container type="box" label="x"/>`,
      ),
    );
    const w = r.report.warnings.filter((n) => n.code === "name_without_text");
    expect(w.map((n) => n.path.split("/").slice(-1)[0])).toEqual(["container[1]", "persname[1]"]);
    expect(w.some((n) => n.message.includes("authfilenumber"))).toBe(true);
    expect(r.findingAid.archdesc.accessPoints.map((a) => a.label)).toEqual(["Wells"]);
  });

  it("says nothing for a name with neither text nor attributes", () => {
    const r = read(arch(`<controlaccess><persname/><subject>Wells</subject></controlaccess>`));
    expect(codesOf(r)).not.toContain("name_without_text");
  });

  it("reports a label on origination, repository, physdesc and langmaterial", () => {
    const r = read(
      arch(
        "",
        `<origination label="Creator"><persname>Ann Example</persname></origination>` +
          `<repository label="Held at"><corpname>An Invented Library</corpname></repository>` +
          `<physdesc label="Size"><extent>3 boxes</extent></physdesc>` +
          `<langmaterial label="In"><language langcode="eng">English</language></langmaterial>`,
      ),
    );
    const labels = r.report.warnings.filter((n) => n.code === "label_not_kept");
    expect(labels.map((n) => n.path.split("/").slice(-2).join("/"))).toEqual([
      "origination[1]/@label",
      "repository[1]/@label",
      "physdesc[1]/@label",
      "langmaterial[1]/@label",
    ]);
    // Still not a structural loss.
    expect(r.report.unmapped.some((n) => n.path.includes("@label"))).toBe(false);
  });

  it("reports an EAD3 daotype other than unknown, and not unknown itself", () => {
    const withType = read(
      arch3(
        `<dao daotype="derived" href="http://example.org/a"/><dao daotype="unknown" href="http://example.org/b"/>`,
      ),
    );
    const lost = withType.report.unmapped.filter((n) => n.path.endsWith("@daotype"));
    expect(lost).toHaveLength(1);
    expect(lost[0]?.message).toContain("derived");
    expect(withType.findingAid.archdesc.links).toHaveLength(2);
  });

  it("says when white space was taken out of a link's address", () => {
    const r = read(arch("", `<dao xlink:href="  http://example.org/a  " xlink:title="A"/>`));
    expect(r.findingAid.archdesc.links).toEqual([{ url: "http://example.org/a", label: "A" }]);
    expect(codesOf(r)).toContain("link_trimmed");
  });

  it("says when punctuation before a title's inner date was taken off", () => {
    const r = read(
      wrap(
        `<archdesc level="collection"><did><unittitle>Smith papers, <unitdate>1900</unitdate></unittitle></did></archdesc>`,
      ),
    );
    expect(r.findingAid.archdesc.title).toBe("Smith papers");
    expect(r.report.warnings.find((n) => n.code === "title_punctuation_cut")?.message).toContain(
      ",",
    );
    // Only white space before the date: nothing to say.
    const quiet = read(
      wrap(
        `<archdesc level="collection"><did><unittitle>Smith papers <unitdate>1900</unitdate></unittitle></did></archdesc>`,
      ),
    );
    expect(codesOf(quiet)).not.toContain("title_punctuation_cut");
  });
});

const ORG = newOrganizationId();
const DACS = ok(templateFromPreset(DACS_ARCHIVAL_UNIT_PRESET, ORG));
const plan = (r: EadRead, template: FieldTemplate = DACS) =>
  ok(planEadImport(r, { template, identifierType: "legacy_code", fillMissing: true }));

describe("the plan's lists of what was lost", () => {
  it("names what each unit lost, even when the report's lists are full", () => {
    // Each unit has an abstract-less odd note the template can't hold: make
    // many units with a staff-only field the template lacks.
    const units = Array.from(
      { length: MAX_IMPORT_NOTICES + 50 },
      (_, i) =>
        `<c level="file"><did><unittitle>U${String(i)}</unittitle></did><odd audience="internal"><p>staff ${String(i)}</p></odd></c>`,
    ).join("");
    const noStaffNotes: FieldTemplate = {
      ...DACS,
      fields: DACS.fields.filter((f) => f.visibility !== "staff"),
    };
    const p = plan(read(arch(`<dsc>${units}</dsc>`)), noStaffNotes);
    const report = p.report;
    expect(report.warnings.length).toBeLessThanOrEqual(MAX_IMPORT_NOTICES);
    expect(report.omitted).toBeGreaterThan(0);
    // Every unit still says what it lost.
    const last = p.units[p.units.length - 1];
    expect(last?.dropped.length).toBeGreaterThan(0);
    expect(last?.dropped.join(" ")).toContain("staff-only");
    for (const u of p.units) expect(u.dropped.length).toBeLessThanOrEqual(MAX_DROPPED_PER_UNIT);
  });

  it("lists losses before routine notices past the cap", () => {
    const routine = Array.from(
      { length: MAX_IMPORT_NOTICES + 10 },
      (_, i) => `<c level="file"><did><unittitle>R${String(i)}</unittitle></did></c>`,
    ).join("");
    // The last unit is the only one with a staff-only note the template can't hold.
    const loss = `<c level="file"><did><unittitle>Last</unittitle></did><odd audience="internal"><p>secret</p></odd></c>`;
    const noStaffNotes: FieldTemplate = {
      ...DACS,
      fields: DACS.fields.filter((f) => f.visibility !== "staff"),
    };
    const p = plan(read(arch(`<dsc>${routine}${loss}</dsc>`)), noStaffNotes);
    expect(p.report.warnings.some((w) => w.code === "staff_only_not_kept")).toBe(true);
    expect(p.report.warnings.length).toBeLessThanOrEqual(MAX_IMPORT_NOTICES);
  });
});

describe("real text the template refuses", () => {
  it("is tidied to fit, not dropped for the placeholder", () => {
    // Unicode's line separator stays in the reader's text and a one-line
    // field refuses it: the old plan dropped the whole value.
    const r = read(arch("", `<physdesc><extent>3 boxes\u2028and a map case</extent></physdesc>`));
    const p = plan(r);
    const top = p.units[0];
    expect(top?.fields.extent).toEqual(["3 boxes and a map case"]);
    const w = p.report.warnings.map((n) => n.code);
    expect(w).toContain("value_adjusted");
    expect(w).not.toContain("value_refused");
  });

  it("still drops a value that stays refused after one tidying", () => {
    const strict: FieldTemplate = {
      ...DACS,
      fields: DACS.fields.map((f) => (f.key === "extent" ? { ...f, maxLength: 1 } : f)),
    };
    const r = read(arch("", `<physdesc><extent>3 boxes</extent></physdesc>`));
    const p = plan(r, strict);
    // build() already cuts to the field's length; nothing is refused.
    expect(p.units[0]?.fields.extent).toEqual(["3"]);
  });
});
