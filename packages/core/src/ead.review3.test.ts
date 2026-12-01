// Tests from T-059a's Stage 2 review (W15, 2026-11-30): a long run of commas
// in a title read in linear time, a report that can't outgrow its file,
// AUDIENCE in any case read as the staff-only mark, joined and cut values
// that still pass validateFindingAid, a unit that fits EAD 2002's attribute,
// a writer that refuses instead of throwing, a language given as plain text
// in EAD3, no false notice on a plain physdesc, and short parser messages.
import { describe, expect, it } from "vitest";
import { MAX_EAD_PATH_LENGTH } from "./ead-read.js";
import {
  MAX_XML_NAME_LENGTH,
  parseXml,
  readEad,
  validateFindingAid,
  type EadRead,
} from "./index.js";
import { writeEad } from "./ead.schema.fixtures.js";

const NS2002 = 'xmlns="urn:isbn:1-931666-22-9"';
const NS3 = 'xmlns="http://ead3.archivists.org/schema/"';
const HEAD = `<eadheader><eadid>x</eadid><filedesc><titlestmt><titleproper>T</titleproper></titlestmt></filedesc></eadheader>`;
const wrap = (archdesc: string): string => `<ead ${NS2002}>${HEAD}${archdesc}</ead>`;
const arch = (inner: string, did = ""): string =>
  wrap(
    `<archdesc level="collection"><did><unittitle>Public</unittitle>${did}</did>${inner}</archdesc>`,
  );
const control = (agency = "US-x"): string =>
  `<control><recordid>x</recordid><filedesc><titlestmt><titleproper>T</titleproper></titlestmt></filedesc><maintenancestatus value="new"/><maintenanceagency><agencycode>${agency}</agencycode><agencyname>A</agencyname></maintenanceagency><maintenancehistory><maintenanceevent><eventtype value="created"/><eventdatetime>2026</eventdatetime><agenttype value="human"/><agent>a</agent></maintenanceevent></maintenancehistory></control>`;
const arch3 = (did: string, agency?: string): string =>
  `<ead ${NS3}>${control(agency)}<archdesc level="collection"><did><unittitle>Public</unittitle>${did}</did></archdesc></ead>`;

function read(xml: string): EadRead {
  const result = readEad(xml);
  if (!result.ok) throw new Error(JSON.stringify(result.issues));
  return result.value;
}

describe("a title with a long run of commas before its date (review 3, item 1)", () => {
  it("is read in linear time", () => {
    // The old /[\s,;:]+$/ took about 3.5 s for 80,000 commas and four times
    // that for twice as many; ten such titles held the thread for a minute.
    const title = `<unittitle>${",".repeat(90_000)}x<unitdate>1900</unitdate></unittitle>`;
    const parts = Array.from({ length: 10 }, () => `<c><did>${title}</did></c>`).join("");
    const started = performance.now();
    const { findingAid } = read(arch(`<dsc>${parts}</dsc>`));
    expect(performance.now() - started).toBeLessThan(5000);
    expect(findingAid.archdesc.children).toHaveLength(10);
  });

  it("still takes the comma that belonged to the date", () => {
    const { findingAid } = read(
      wrap(
        `<archdesc level="collection"><did><unittitle>Smith papers, <unitdate>1900</unitdate></unittitle></did></archdesc>`,
      ),
    );
    expect(findingAid.archdesc.title).toBe("Smith papers");
    expect(findingAid.archdesc.dates).toEqual([{ text: "1900" }]);
  });
});

describe("a report can't outgrow its file (review 3, item 2)", () => {
  it("refuses an element with a very long name", () => {
    const name = "n".repeat(MAX_XML_NAME_LENGTH + 1);
    const result = parseXml(`<ead><${name}/></ead>`);
    expect(result.ok).toBe(false);
    if (!result.ok) expect(result.issues[0]?.code).toBe("name_too_long");
    expect(parseXml(`<ead><${"n".repeat(MAX_XML_NAME_LENGTH)}/></ead>`).ok).toBe(true);
  });

  it("shortens long paths in notices", () => {
    // 100 nested elements with the longest names allowed, then 2,000 unknown
    // elements under them: every notice would carry a path of 25,000
    // characters (and of megabytes with foreign namespaces).
    const names = Array.from({ length: 100 }, (_, i) => `e${String(i)}`.padEnd(250, "n"));
    const open = names.map((n) => `<${n}>`).join("");
    const close = [...names]
      .reverse()
      .map((n) => `</${n}>`)
      .join("");
    const { report } = read(
      arch(`<scopecontent><p>${open}${"<x/>".repeat(2000)}${close}</p></scopecontent>`),
    );
    const notices = [...report.unmapped, ...report.warnings];
    expect(notices.length).toBeGreaterThan(1000);
    for (const n of notices) expect(n.path.length).toBeLessThanOrEqual(MAX_EAD_PATH_LENGTH);
    expect(JSON.stringify(report).length).toBeLessThan(5_000_000);
  });

  it("shortens the path of a level change and of a foreign element's notice", () => {
    const ns = `urn:${"f".repeat(9000)}`;
    const { report } = read(arch(`<x:a xmlns:x="${ns}"><x:b/></x:a>`));
    expect(report.unmapped.length).toBeGreaterThan(0);
    for (const n of report.unmapped) expect(n.path.length).toBeLessThanOrEqual(MAX_EAD_PATH_LENGTH);
  });
});

describe("AUDIENCE in any case is the staff-only mark (review 3, item 3)", () => {
  it("leaves a title and a paragraph marked AUDIENCE=internal out of public text", () => {
    const { findingAid, report } = read(
      wrap(
        `<archdesc level="collection"><did><unittitle AUDIENCE="internal">SECRET1</unittitle><unitid Audience="Internal">SECRET2</unitid></did><scopecontent><p AUDIENCE="internal">SECRET3</p><p>Open <emph AuDiEnCe="internal">SECRET4</emph></p></scopecontent></archdesc>`,
      ),
    );
    expect(JSON.stringify(findingAid)).not.toContain("SECRET");
    expect(report.warnings.filter((w) => w.code === "internal_left_out")).toHaveLength(4);
  });

  it("keeps a note marked AUDIENCE=internal as a staff-only note", () => {
    const { findingAid } = read(arch(`<scopecontent AUDIENCE="internal"><p>S</p></scopecontent>`));
    expect(findingAid.archdesc.notes[0]?.internal).toBe(true);
    for (const version of ["ead2002", "ead3"] as const) {
      const written = writeEad(findingAid, { version, generatedAt: "2026-11-30" });
      expect(written.ok && written.value.xml).toContain('<scopecontent audience="internal">');
    }
  });

  it("makes a component marked AUDIENCE=internal staff-only", () => {
    const { findingAid } = read(
      arch(`<dsc><c AUDIENCE="internal"><did><unittitle>S</unittitle></did></c></dsc>`),
    );
    expect(findingAid.archdesc.children[0]?.internal).toBe(true);
  });
});

describe("what the reader returns always passes validateFindingAid (review 3, item 4)", () => {
  const valid = (xml: string): EadRead => {
    const result = read(xml);
    const checked = validateFindingAid(result.findingAid);
    expect(checked.ok ? [] : checked.issues).toEqual([]);
    return result;
  };

  it("doesn't cut a title through the middle of a character", () => {
    const { findingAid, report } = valid(
      wrap(
        `<archdesc level="collection"><did><unittitle>${"x".repeat(99_999)}😀tail</unittitle></did></archdesc>`,
      ),
    );
    expect(findingAid.archdesc.title).toBe("x".repeat(99_999));
    expect(report.warnings.map((w) => w.code)).toContain("text_cut");
  });

  it("cuts an extent joined with its unit", () => {
    const { findingAid, report } = valid(
      arch(
        "",
        `<physdesc><extent unit="${"u".repeat(9000)}">${"t".repeat(99_000)}</extent></physdesc>`,
      ),
    );
    expect(findingAid.archdesc.extents).toHaveLength(1);
    expect(report.warnings.map((w) => w.code)).toContain("text_cut");
  });

  it("cuts an EAD3 name joined from long parts", () => {
    const { findingAid } = valid(
      arch3(
        `<origination><persname><part>${"a".repeat(90_000)}</part><part>${"b".repeat(90_000)}</part></persname></origination>`,
      ),
    );
    expect(findingAid.archdesc.creators[0]?.label).toHaveLength(100_000);
  });

  it("leaves out normal dates too long to share an attribute", () => {
    const { findingAid, report } = valid(
      arch3(
        `<unitdatestructured><daterange><fromdate standarddate="${"1".repeat(9000)}">1900</fromdate><todate standarddate="${"2".repeat(9000)}">1910</todate></daterange></unitdatestructured>`,
      ),
    );
    expect(findingAid.archdesc.dates).toEqual([{ text: "1900-1910" }]);
    expect(report.warnings.filter((w) => w.code === "normal_left_out")).toHaveLength(2);
  });

  it("leaves out an agency code too long for an attribute", () => {
    const { findingAid, report } = valid(arch3("", "c".repeat(20_000)));
    expect(findingAid.header.agencyCode).toBeUndefined();
    expect(report.warnings.map((w) => w.code)).toContain("code_left_out");
  });

  it("cuts joined list and chronology entries", () => {
    const long = "w".repeat(70_000);
    valid(
      arch(
        `<bioghist><list><defitem><label>${long}</label><item>${long}</item></defitem></list><chronlist><chronitem><date>${long}</date><event>${long}</event></chronitem></chronlist></bioghist>`,
      ),
    );
  });
});

describe("a unit that fits EAD 2002's attribute (review 3, item 5)", () => {
  it("keeps a counted extent with a very long unit as text, so both versions read back", () => {
    const { findingAid } = read(
      arch3(
        `<physdescstructured physdescstructuredtype="spaceoccupied" coverage="whole"><quantity>3</quantity><unittype>${"b".repeat(20_000)}</unittype></physdescstructured>`,
      ),
    );
    expect(findingAid.archdesc.extents).toEqual([{ text: `3 ${"b".repeat(20_000)}` }]);
    for (const version of ["ead2002", "ead3"] as const) {
      const written = writeEad(findingAid, { version, generatedAt: "2026-11-30" });
      if (!written.ok) throw new Error(JSON.stringify(written.issues));
      expect(readEad(written.value.xml).ok).toBe(true);
    }
  });

  it("refuses a model whose counted extent has a unit longer than an attribute", () => {
    const { findingAid } = read(arch(""));
    const model = {
      ...findingAid,
      archdesc: { ...findingAid.archdesc, extents: [{ quantity: "3", unit: "b".repeat(10_001) }] },
    };
    const written = writeEad(model, { version: "ead2002", generatedAt: "2026-11-30" });
    expect(written.ok).toBe(false);
    if (!written.ok) expect(written.issues[0]?.code).toBe("too_long");
  });
});

describe("the writer never throws (review 3, item 6)", () => {
  it("refuses missing options", () => {
    const { findingAid } = read(arch(""));
    for (const options of [undefined, null, "ead3"]) {
      const written = writeEad(findingAid, options as never);
      expect(written.ok).toBe(false);
    }
  });
});

describe("languages given as plain text (review 3, item 7)", () => {
  it("keeps the text of an EAD3 langmaterial as a language", () => {
    const { findingAid } = read(arch3(`<langmaterial>English and French</langmaterial>`));
    expect(findingAid.archdesc.languages).toEqual([{ label: "English and French" }]);
  });

  it("reports text beside an EAD3 language", () => {
    const { findingAid, report } = read(
      arch3(`<langmaterial>Mostly <language langcode="eng">English</language></langmaterial>`),
    );
    expect(findingAid.archdesc.languages).toEqual([{ label: "English", code: "eng" }]);
    expect(report.unmapped.map((n) => n.code)).toContain("unmapped_text");
  });
});

describe("a plain physdesc (review 3, item 8)", () => {
  it("is kept as an extent with no notice that its text was lost", () => {
    const { findingAid, report } = read(arch("", `<physdesc>5 boxes</physdesc>`));
    expect(findingAid.archdesc.extents).toEqual([{ text: "5 boxes" }]);
    expect(report.unmapped.filter((n) => n.code === "unmapped_text")).toEqual([]);
  });

  it("still reports text beside an extent", () => {
    const { report } = read(arch("", `<physdesc>about <extent>5 boxes</extent></physdesc>`));
    expect(report.unmapped.map((n) => n.code)).toContain("unmapped_text");
  });
});

describe("parser messages (review 3, item 9)", () => {
  it("are short and hold nothing invisible, whatever the file says", () => {
    for (const xml of [
      `<ead><${"p".repeat(200)}‮${"q".repeat(100_000)}:x/></ead>`,
      `<ead>&${"e".repeat(100_000)};</ead>`,
      `<ead><a></${"b".repeat(100_000)}></ead>`,
    ]) {
      const result = parseXml(xml);
      expect(result.ok).toBe(false);
      if (result.ok) continue;
      const message = result.issues[0]?.message ?? "";
      expect(message.length).toBeLessThan(400);
      expect(message).not.toContain("‮");
    }
  });
});

describe("staff-only elements named like notes and components, where any name is read as text (review 3, W15's own check)", () => {
  // children() leaves the elements that carry a mark (notes, components,
  // dsc, the header) to its caller; list and chronology entries read every
  // child as text, so a marked note or component there came out as public.
  const NAMES = ["scopecontent", "bioghist", "odd", "c", "c01", "dsc", "archdesc", "eadheader"];

  it("leaves them out of a public note's list and chronology entries", () => {
    for (const name of NAMES) {
      const secret = `<${name} audience="internal"><p>SECRET</p>SECRET</${name}>`;
      const { findingAid, report } = read(
        arch(
          `<bioghist><list><defitem><label>L</label>${secret}</defitem></list><chronlist><chronitem><date>1900</date>${secret}<eventgrp><event>E</event>${secret}</eventgrp></chronitem></chronlist></bioghist>`,
        ),
      );
      expect(JSON.stringify(findingAid), name).not.toContain("SECRET");
      expect(
        report.warnings.filter((w) => w.code === "internal_left_out"),
        name,
      ).toHaveLength(3);
    }
  });

  it("keeps them inside a staff-only note, under the note's mark", () => {
    const { findingAid } = read(
      arch(
        `<bioghist audience="internal"><chronlist><chronitem><date>1900</date><odd audience="internal">KEPT</odd></chronitem></chronlist></bioghist>`,
      ),
    );
    expect(findingAid.archdesc.notes[0]?.internal).toBe(true);
    expect(JSON.stringify(findingAid.archdesc.notes[0])).toContain("KEPT");
  });
});
