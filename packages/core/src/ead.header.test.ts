// S-071a: how the file was made and the language of the description, in the
// header of both versions (EAD 2002 `profiledesc`; EAD3 `languagedeclaration`
// and the words with Oculus's own "created" event). The EAD3 written here is
// checked against the schema by `ead.schema.fixtures.ts`.
import { describe, expect, it } from "vitest";
import { SAMPLE_MODEL } from "./ead.fixtures.js";
import {
  EAD_VERSIONS,
  readEad,
  validateFindingAid,
  type EadRead,
  type FindingAid,
} from "./index.js";
import { writeEad } from "./ead.schema.fixtures.js";

const AT = "2026-11-30T17:45:00Z";
const NS2002 = 'xmlns="urn:isbn:1-931666-22-9"';
const NS3 = 'xmlns="http://ead3.archivists.org/schema/"';

function withHeader(over: Partial<FindingAid["header"]>): FindingAid {
  return { ...SAMPLE_MODEL, header: { ...SAMPLE_MODEL.header, ...over } };
}

function write(aid: FindingAid, version: "ead2002" | "ead3"): string {
  const w = writeEad(aid, { version, generatedAt: AT });
  if (!w.ok) throw new Error(JSON.stringify(w.issues));
  expect(w.value.warnings).toEqual([]);
  return w.value.xml;
}

function read(xml: string): EadRead {
  const r = readEad(xml);
  if (!r.ok) throw new Error(JSON.stringify(r.issues));
  return r.value;
}

/** What the read reported about the header. */
const notices = (r: EadRead): string[] =>
  [...r.report.unmapped, ...r.report.warnings]
    .map((n) => `${n.code} ${n.path}`)
    // The sample's units have notices of their own; these tests are about the header.
    .filter((n) => !n.includes("/archdesc"));

const ead2002 = (header: string): string =>
  `<ead ${NS2002}><eadheader><eadid>x</eadid><filedesc><titlestmt><titleproper>T</titleproper></titlestmt></filedesc>${header}</eadheader><archdesc level="fonds"><did><unittitle>U</unittitle></did></archdesc></ead>`;
const ead3 = (control: string, history = "<maintenancehistory/>"): string =>
  `<ead ${NS3}><control><recordid>x</recordid><filedesc><titlestmt><titleproper>T</titleproper></titlestmt></filedesc><maintenancestatus value="new"/><maintenanceagency><agencyname>Unknown</agencyname></maintenanceagency>${control}${history}</control><archdesc level="fonds"><did><unittitle>U</unittitle></did></archdesc></ead>`;

describe("EAD header: creation and the description's language (S-071a)", () => {
  const CASES: Partial<FindingAid["header"]>[] = [
    { creation: "Exported from Oculus." },
    { descriptionLanguage: { label: "English", code: "eng", scriptCode: "Latn" } },
    { descriptionLanguage: { label: "English", code: "eng" } },
    { descriptionLanguage: { label: "Spanish" } },
    {
      creation: 'Made by "Oculus" & <checked>.',
      descriptionLanguage: { label: "Czech", code: "cze", scriptCode: "Latn" },
    },
  ];

  for (const version of EAD_VERSIONS) {
    it(`${version}: writes them and reads back the same model, with nothing reported`, () => {
      for (const header of CASES) {
        const aid = withHeader(header);
        const back = read(write(aid, version));
        expect(back.findingAid).toEqual(aid);
        expect(notices(back)).toEqual([]);
        // And across: read in one version, written in the other.
        const other = version === "ead3" ? "ead2002" : "ead3";
        expect(read(write(back.findingAid, other)).findingAid).toEqual(aid);
      }
    });
  }

  it("writes EAD 2002's profiledesc after filedesc, creation first", () => {
    const xml = write(
      withHeader({
        creation: "Exported from Oculus.",
        descriptionLanguage: { label: "English", code: "eng", scriptCode: "Latn" },
      }),
      "ead2002",
    );
    expect(xml.replace(/\n\s*/g, "")).toContain(
      '</filedesc><profiledesc><creation>Exported from Oculus.</creation><langusage><language langcode="eng" scriptcode="Latn">English</language></langusage></profiledesc></eadheader>',
    );
    expect(write(SAMPLE_MODEL, "ead2002")).not.toContain("profiledesc");
  });

  it("writes EAD3's language declaration before the history, and the creation with the event", () => {
    const xml = write(
      withHeader({
        creation: "Exported from Oculus.",
        descriptionLanguage: { label: "English", code: "eng", scriptCode: "Latn" },
      }),
      "ead3",
    ).replace(/\n\s*/g, "");
    expect(xml).toContain(
      '</maintenanceagency><languagedeclaration><language langcode="eng">English</language><script scriptcode="Latn">Latn</script></languagedeclaration><maintenancehistory>',
    );
    expect(xml).toContain(
      "<agent>Oculus</agent><eventdescription>Exported from Oculus.</eventdescription></maintenanceevent>",
    );
    const plain = write(SAMPLE_MODEL, "ead3");
    expect(plain).not.toContain("languagedeclaration");
    expect(plain).not.toContain("eventdescription");
  });

  it("writes an empty script in EAD3 when none is known (the schema wants the element)", () => {
    const xml = write(
      withHeader({ descriptionLanguage: { label: "English", code: "eng" } }),
      "ead3",
    );
    expect(xml.replace(/\n\s*/g, "")).toContain(
      '<languagedeclaration><language langcode="eng">English</language><script/></languagedeclaration>',
    );
  });

  it("leaves codes EAD 2002 can't hold out of profiledesc, with warnings", () => {
    const aid = withHeader({
      descriptionLanguage: { label: "English", code: "en", scriptCode: "latin" },
    });
    const w = writeEad(aid, { version: "ead2002", generatedAt: AT });
    expect(w.ok && w.value.xml).toContain("<language>English</language>");
    expect(w.ok && w.value.warnings.map((i) => `${i.path.join(".")}:${i.code}`)).toEqual([
      "header.descriptionLanguage.code:code_left_out",
      "header.descriptionLanguage.scriptCode:code_left_out",
    ]);
    const w3 = writeEad(aid, { version: "ead3", generatedAt: AT });
    expect(w3.ok && w3.value.warnings).toEqual([]);
  });

  it("refuses values the model can't hold", () => {
    const codes = (header: unknown): string[] => {
      const v = validateFindingAid({ ...SAMPLE_MODEL, header });
      return v.ok ? [] : v.issues.map((i) => `${i.path.join(".")}:${i.code}`);
    };
    const h = SAMPLE_MODEL.header;
    expect(codes({ ...h, creation: "" })).toEqual(["header.creation:empty"]);
    expect(codes({ ...h, creation: 7 })).toEqual(["header.creation:not_text"]);
    expect(codes({ ...h, descriptionLanguage: "English" })).not.toEqual([]);
    expect(codes({ ...h, descriptionLanguage: {} })).toEqual([
      "header.descriptionLanguage.label:required",
    ]);
    expect(
      codes({ ...h, descriptionLanguage: { label: "English", code: "en us", scriptCode: "<x>" } }),
    ).toEqual([
      "header.descriptionLanguage.code:not_a_code",
      "header.descriptionLanguage.scriptCode:not_a_code",
    ]);
    expect(codes({ ...h, descriptionLanguage: { label: "English", script: "Latn" } })).toEqual([
      "header.descriptionLanguage.script:unknown_property",
    ]);
  });

  it("reads other tools' EAD 2002 profiledesc: inline dates, plain-text language, and what it can't keep", () => {
    const r = read(
      ead2002(
        '<profiledesc><creation>Encoded by A. Person, <date normal="2019">2019</date></creation><langusage>Finding aid written in <language langcode="eng" scriptcode="Latn">English</language>.</langusage><descrules>DACS</descrules></profiledesc>',
      ),
    );
    expect(r.findingAid.header.creation).toBe("Encoded by A. Person, 2019");
    expect(r.findingAid.header.descriptionLanguage).toEqual({
      label: "English",
      code: "eng",
      scriptCode: "Latn",
    });
    const codes = r.report.unmapped.map((n) => n.code);
    expect(codes).toContain("unmapped_text");
    expect(r.report.unmapped.some((n) => n.message.includes("descrules"))).toBe(true);

    const plain = read(ead2002("<profiledesc><langusage>English</langusage></profiledesc>"));
    expect(plain.findingAid.header.descriptionLanguage).toEqual({ label: "English" });

    const two = read(
      ead2002(
        '<profiledesc><langusage><language langcode="eng"/><language langcode="spa">Spanish</language></langusage></profiledesc><profiledesc><creation>Second</creation></profiledesc>',
      ),
    );
    expect(two.findingAid.header.descriptionLanguage).toEqual({ label: "eng", code: "eng" });
    expect(two.findingAid.header.creation).toBeUndefined();
    expect(two.report.unmapped.filter((n) => n.code === "unmapped_element")).toHaveLength(2);
  });

  it("reads EAD3's language declaration, reporting a script's name and bad codes", () => {
    const r = read(
      ead3(
        '<languagedeclaration><language langcode="eng">English</language><script scriptcode="Latn">Latin</script><descriptivenote><p>n</p></descriptivenote></languagedeclaration><languagedeclaration><language langcode="spa">Spanish</language><script scriptcode="Latn"/></languagedeclaration>',
      ),
    );
    expect(r.findingAid.header.descriptionLanguage).toEqual({
      label: "English",
      code: "eng",
      scriptCode: "Latn",
    });
    expect(r.report.unmapped.some((n) => n.message.includes("Latin"))).toBe(true);
    expect(r.report.unmapped.some((n) => n.message.includes("descriptivenote"))).toBe(true);
    expect(r.report.unmapped.some((n) => n.message.includes("languagedeclaration"))).toBe(true);

    const bad = read(
      ead3(
        '<languagedeclaration><language langcode="en us">English</language><script scriptcode="L a"/></languagedeclaration>',
      ),
    );
    expect(bad.findingAid.header.descriptionLanguage).toEqual({ label: "English" });
    expect(bad.report.warnings.filter((n) => n.code === "code_left_out")).toHaveLength(2);
  });

  it("takes a creation only from Oculus's own single event; anyone else's history is reported whole", () => {
    const event = (agent: string, extra: string): string =>
      `<maintenanceevent><eventtype value="created"/><eventdatetime standarddatetime="${AT}">${AT}</eventdatetime><agenttype value="machine"/><agent>${agent}</agent>${extra}</maintenanceevent>`;
    const own = read(
      ead3(
        "",
        `<maintenancehistory>${event("Oculus", "<eventdescription>Said</eventdescription>")}</maintenancehistory>`,
      ),
    );
    expect(own.findingAid.header.creation).toBe("Said");
    expect(notices(own)).toEqual([]);

    for (const history of [
      // Someone else's event.
      event("ArchivesSpace", "<eventdescription>Said</eventdescription>"),
      // Two events, one with words: not what Oculus writes.
      event("Oculus", "<eventdescription>Said</eventdescription>") + event("Oculus", ""),
      // Words with an attribute, markup, or twice.
      event("Oculus", '<eventdescription localtype="x">Said</eventdescription>'),
      event("Oculus", "<eventdescription>Said <emph>so</emph></eventdescription>"),
      event(
        "Oculus",
        "<eventdescription>A</eventdescription><eventdescription>B</eventdescription>",
      ),
    ]) {
      const r = read(ead3("", `<maintenancehistory>${history}</maintenancehistory>`));
      expect(r.findingAid.header.creation).toBeUndefined();
      expect(r.report.unmapped.some((n) => n.path.includes("maintenancehistory"))).toBe(true);
    }
  });

  it("keeps neither from a staff-only header or a staff-only part", () => {
    const internal = read(
      ead2002(
        "<profiledesc><creation>Secret</creation><langusage><language>English</language></langusage></profiledesc>",
      ).replace("<eadheader>", '<eadheader audience="internal">'),
    );
    expect(internal.findingAid.header.creation).toBeUndefined();
    expect(internal.findingAid.header.descriptionLanguage).toBeUndefined();

    for (const part of [
      '<profiledesc audience="internal"><creation>Secret</creation></profiledesc>',
      '<profiledesc><creation audience="internal">Secret</creation></profiledesc>',
      '<profiledesc><langusage audience="internal"><language>Secret</language></langusage></profiledesc>',
      '<profiledesc><langusage><language audience="internal">Secret</language></langusage></profiledesc>',
    ]) {
      const r = read(ead2002(part));
      expect(JSON.stringify(r.findingAid)).not.toContain("Secret");
      expect(r.report.warnings.some((n) => n.code === "internal_left_out")).toBe(true);
    }
    const r3 = read(
      ead3(
        '<languagedeclaration audience="internal"><language>Secret</language><script/></languagedeclaration>',
      ),
    );
    expect(JSON.stringify(r3.findingAid)).not.toContain("Secret");
  });
});
