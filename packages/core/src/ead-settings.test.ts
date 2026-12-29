// S-071b: an organization's EAD settings: checked by the code shapes the
// writer uses, written into the header of both versions with the creation
// statement, and read back. The EAD3 written here is checked against the
// schema by `ead.schema.fixtures.ts`.
import { describe, expect, it } from "vitest";
import { SAMPLE_MODEL } from "./ead.fixtures.js";
import {
  eadCreationStatement,
  readEad,
  validateEadSettings,
  withEadSettings,
  type EadSettings,
} from "./index.js";
import { writeEad } from "./ead.schema.fixtures.js";

const AT = "2026-11-30T18:55:00Z";
const FULL: EadSettings = {
  agencyCode: "US-TxAuHRH",
  countryCode: "US",
  agencyName: "Invented Historical Society",
  descriptionLanguage: { label: "English", code: "eng", scriptCode: "Latn" },
};

const codes = (input: unknown): string[] => {
  const r = validateEadSettings(input);
  return r.ok ? [] : r.issues.map((i) => `${i.path.join(".")}:${i.code}`);
};

describe("EAD settings: the rules", () => {
  it("takes every setting, tidied, and none at all", () => {
    expect(validateEadSettings(FULL)).toEqual({ ok: true, value: FULL });
    expect(validateEadSettings({})).toEqual({ ok: true, value: {} });
    expect(
      validateEadSettings({
        agencyCode: " US-TxAuHRH ",
        countryCode: "US ",
        agencyName: "  Invented Historical Society ",
        descriptionLanguage: { label: " Spanish ", code: "spa" },
      }),
    ).toEqual({
      ok: true,
      value: {
        agencyCode: "US-TxAuHRH",
        countryCode: "US",
        agencyName: "Invented Historical Society",
        descriptionLanguage: { label: "Spanish", code: "spa" },
      },
    });
  });

  it("clears a setting sent as null, as nothing or left out", () => {
    for (const empty of [null, "", undefined]) {
      expect(
        validateEadSettings({
          agencyCode: empty,
          countryCode: empty,
          agencyName: empty,
          descriptionLanguage: empty,
        }),
      ).toEqual({ ok: true, value: {} });
    }
    expect(
      validateEadSettings({ descriptionLanguage: { label: "", code: null, scriptCode: "" } }),
    ).toEqual({ ok: true, value: {} });
  });

  it("refuses codes the files couldn't carry, each by its field", () => {
    // A slash fits ISO 15511 but not an XML name token, so no file could carry it.
    for (const bad of [
      "US",
      "us-abc",
      "US-",
      "US-ABCDEFGHIJKL",
      "US TxAuHRH",
      "US-Tx AuHRH",
      "US-Tx/AuHRH",
      7,
    ]) {
      expect([bad, codes({ agencyCode: bad })]).toEqual([bad, ["agencyCode:invalid_agency_code"]]);
    }
    for (const bad of ["us", "USA", "U", "U1", 7, "U S"]) {
      expect([bad, codes({ countryCode: bad })]).toEqual([
        bad,
        ["countryCode:invalid_country_code"],
      ]);
    }
    for (const bad of ["x".repeat(201), "two\nlines", "bell\u0007", "turned\u202eround", 7, {}]) {
      expect([bad, codes({ agencyName: bad })]).toEqual([bad, ["agencyName:invalid_agency_name"]]);
    }
    expect(codes({ agencyName: "   " })).toEqual(["agencyName:invalid_agency_name"]);
    expect(codes({ descriptionLanguage: "English" })).toEqual([
      "descriptionLanguage:invalid_language",
    ]);
    expect(codes({ descriptionLanguage: { code: "eng" } })).toEqual([
      "descriptionLanguage.label:required",
    ]);
    expect(
      codes({ descriptionLanguage: { label: "English", code: "en", scriptCode: "latn" } }),
    ).toEqual([
      "descriptionLanguage.code:invalid_language_code",
      "descriptionLanguage.scriptCode:invalid_script_code",
    ]);
    expect(codes({ descriptionLanguage: { label: "x".repeat(201) } })).toEqual([
      "descriptionLanguage.label:invalid_language_name",
    ]);
  });

  it("refuses anything but the settings it knows", () => {
    for (const bad of [null, "US", 7, [], [FULL]]) {
      expect([bad, codes(bad)]).toEqual([bad, [":invalid_settings"]]);
    }
    expect(codes({ ...FULL, organizationId: "x" })).toEqual(["organizationId:unknown_setting"]);
    expect(codes({ descriptionLanguage: { label: "English", name: "x" } })).toEqual([
      "descriptionLanguage.name:unknown_setting",
    ]);
    // A key of Object's own is no setting.
    expect(codes(JSON.parse('{"__proto__": {"agencyCode": "US-x"}}'))).toEqual([
      "__proto__:unknown_setting",
    ]);
  });
});

describe("EAD settings: in the header of every file", () => {
  const write = (settings: EadSettings, version: "ead2002" | "ead3"): string => {
    const w = writeEad(withEadSettings(SAMPLE_MODEL, settings, AT), { version, generatedAt: AT });
    if (!w.ok) throw new Error(JSON.stringify(w.issues));
    expect(w.value.warnings).toEqual([]);
    // One line, as the header tests compare it.
    return w.value.xml.replace(/\n\s*/g, "");
  };

  it("writes the codes, the name, the language and how the file was made (EAD 2002)", () => {
    const xml = write(FULL, "ead2002");
    expect(xml).toMatch(/<eadid[^>]* countrycode="US"[^>]* mainagencycode="US-TxAuHRH"/);
    expect(xml).toContain("<publisher>Invented Historical Society</publisher>");
    expect(xml).toContain(
      `<profiledesc><creation>This finding aid was produced by Oculus on ${AT}.</creation><langusage><language langcode="eng" scriptcode="Latn">English</language></langusage></profiledesc>`,
    );
  });

  it("writes them in EAD3's maintenance agency, language declaration and created event", () => {
    const xml = write(FULL, "ead3");
    expect(xml).toContain(
      '<maintenanceagency countrycode="US"><agencycode>US-TxAuHRH</agencycode><agencyname>Invented Historical Society</agencyname></maintenanceagency>',
    );
    expect(xml).toContain('<language langcode="eng">English</language>');
    expect(xml).toContain('<script scriptcode="Latn">Latn</script>');
    expect(xml).toContain(`<eventdescription>${eadCreationStatement(AT)}</eventdescription>`);
    expect(xml).not.toContain("<agencyname>Unknown</agencyname>");
  });

  it("reads back what it wrote, in both versions", () => {
    for (const version of ["ead2002", "ead3"] as const) {
      const read = readEad(write(FULL, version));
      if (!read.ok) throw new Error(JSON.stringify(read.issues));
      const h = read.value.findingAid.header;
      expect([version, h.agencyCode, h.countryCode, h.publisher, h.creation]).toEqual([
        version,
        "US-TxAuHRH",
        "US",
        "Invented Historical Society",
        eadCreationStatement(AT),
      ]);
      expect(h.descriptionLanguage).toEqual(FULL.descriptionLanguage);
    }
  });

  it("with no settings, keeps the header it had and still says how the file was made", () => {
    const plain = withEadSettings(SAMPLE_MODEL, {}, AT);
    expect(plain.header).toEqual({ ...SAMPLE_MODEL.header, creation: eadCreationStatement(AT) });
    expect(plain.archdesc).toBe(SAMPLE_MODEL.archdesc);
    for (const version of ["ead2002", "ead3"] as const) {
      expect(write({}, version)).toContain(eadCreationStatement(AT));
    }
    // The agency's name takes the publisher's place; the rest of the header stays.
    const named = withEadSettings(SAMPLE_MODEL, { agencyName: "Invented Society" }, AT).header;
    expect(named.publisher).toBe("Invented Society");
    expect(named.title).toBe(SAMPLE_MODEL.header.title);
    expect(named.notes).toEqual(SAMPLE_MODEL.header.notes);
  });

  it("every saved setting is one the writer keeps: no warning for any shape the rules take", () => {
    for (const agencyCode of ["US-TxAuHRH", "a-1", "OCLC-ABC:1-2-3", "ZZ-12345678901"]) {
      const checked = validateEadSettings({ agencyCode, countryCode: "GB" });
      if (!checked.ok) throw new Error(agencyCode);
      expect(write(checked.value, "ead2002")).toContain(`mainagencycode="${agencyCode}"`);
    }
  });
});

describe("a name typed with extra spaces (S-1812)", () => {
  it("is saved with single ones, and one saved before still makes a file", () => {
    const typed = {
      agencyName: "Invented  Historical   Society",
      descriptionLanguage: { label: "Mexican  Spanish" },
    };
    const tidy = {
      agencyName: "Invented Historical Society",
      descriptionLanguage: { label: "Mexican Spanish" },
    };
    expect(validateEadSettings(typed)).toEqual({ ok: true, value: tidy });
    for (const version of ["ead2002", "ead3"] as const) {
      const written = writeEad(withEadSettings(SAMPLE_MODEL, typed, AT), {
        version,
        generatedAt: AT,
      });
      expect(written.ok && written.value.xml).toContain("Invented Historical Society");
    }
  });
});
