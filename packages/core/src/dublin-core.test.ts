import { describe, expect, it } from "vitest";
import {
  DACS_ARCHIVAL_UNIT_PRESET,
  DACS_DUBLIN_CORE,
  ISADG_DUBLIN_CORE,
  AGENT_DUBLIN_CORE,
  ISAAR_CPF_AGENT_PRESET,
  RAD_DUBLIN_CORE,
  ISADG_ARCHIVAL_UNIT_PRESET,
  RAD_ARCHIVAL_UNIT_PRESET,
  DIGITAL_ASSET_DUBLIN_CORE,
  DIGITAL_ASSET_PRESET,
  DUBLIN_CORE_TERMS,
  MAX_DUBLIN_CORE_ENTRIES,
  NEWSPAPER_ISSUE_DUBLIN_CORE,
  NEWSPAPER_ISSUE_PRESET,
  NEWSPAPER_TITLE_DUBLIN_CORE,
  NEWSPAPER_TITLE_PRESET,
  RIGHTS_FIELD_KEY,
  SPECTRUM_DUBLIN_CORE,
  SPECTRUM_OBJECT_PRESET,
  STANDARD_PRESETS,
  dublinCoreTermUri,
  isDublinCoreTerm,
  mappingForTemplate,
  mappingFromPreset,
  newOrganizationId,
  presetDublinCoreMapping,
  templateFromPreset,
  validateDublinCoreMapping,
  type DublinCoreMappingPreset,
  type FieldTemplate,
  type TemplatePreset,
  type Validated,
} from "./index.js";

function codes(result: Validated<unknown>): string[] {
  return result.ok ? [] : result.issues.map((i) => i.code);
}

const PAIRS: readonly (readonly [DublinCoreMappingPreset, TemplatePreset])[] = [
  [DACS_DUBLIN_CORE, DACS_ARCHIVAL_UNIT_PRESET],
  [ISADG_DUBLIN_CORE, ISADG_ARCHIVAL_UNIT_PRESET],
  [RAD_DUBLIN_CORE, RAD_ARCHIVAL_UNIT_PRESET],
  [AGENT_DUBLIN_CORE, ISAAR_CPF_AGENT_PRESET],
  [SPECTRUM_DUBLIN_CORE, SPECTRUM_OBJECT_PRESET],
  [DIGITAL_ASSET_DUBLIN_CORE, DIGITAL_ASSET_PRESET],
  [NEWSPAPER_TITLE_DUBLIN_CORE, NEWSPAPER_TITLE_PRESET],
  [NEWSPAPER_ISSUE_DUBLIN_CORE, NEWSPAPER_ISSUE_PRESET],
];

const ORG = newOrganizationId();

/** The organization's own copy of a preset template. */
function own(preset: TemplatePreset): FieldTemplate {
  const made = templateFromPreset(preset, ORG);
  if (!made.ok) throw new Error("preset template is invalid");
  return made.value;
}

const DACS_T = own(DACS_ARCHIVAL_UNIT_PRESET);
const SPECTRUM_T = own(SPECTRUM_OBJECT_PRESET);
const DACS_M = { ...DACS_DUBLIN_CORE, organizationId: ORG };
const SPECTRUM_M = { ...SPECTRUM_DUBLIN_CORE, organizationId: ORG };

function withEntries(entries: unknown): Record<string, unknown> {
  return { organizationId: ORG, template: "dacs-archival-unit", entries };
}

describe("Dublin Core terms", () => {
  it("are unique and resolve to dcterms URIs", () => {
    expect(new Set(DUBLIN_CORE_TERMS).size).toBe(DUBLIN_CORE_TERMS.length);
    expect(dublinCoreTermUri("created")).toBe("http://purl.org/dc/terms/created");
    expect(dublinCoreTermUri("rightsHolder")).toBe("http://purl.org/dc/terms/rightsHolder");
  });

  it("isDublinCoreTerm accepts listed terms only, case-sensitively", () => {
    expect(isDublinCoreTerm("title")).toBe(true);
    expect(isDublinCoreTerm("accessRights")).toBe(true);
    for (const bad of ["Title", "accessrights", "constructor", "__proto__", "toString", "", 1]) {
      expect(isDublinCoreTerm(bad)).toBe(false);
    }
  });
});

describe("preset mappings", () => {
  it("gives an agent's predecessors and successors a term each (S-284)", () => {
    const term = (field: string) => AGENT_DUBLIN_CORE.entries.find((e) => e.field === field)?.term;
    expect(term("predecessors")).toBe("replaces");
    expect(term("successors")).toBe("isReplacedBy");
    const terms = AGENT_DUBLIN_CORE.entries.map((e) => e.term);
    expect(terms.filter((t) => t === "replaces" || t === "isReplacedBy")).toHaveLength(2);
    expect(dublinCoreTermUri("isReplacedBy")).toBe("http://purl.org/dc/terms/isReplacedBy");
  });

  it.each(PAIRS.map(([m, t]) => [t.key, m, t] as const))(
    "%s mapping is valid for an organization's copy of its preset",
    (_key, mapping, template) => {
      const result = mappingFromPreset(mapping, own(template));
      expect(codes(result)).toEqual([]);
      if (result.ok) expect(result.value).toEqual({ ...mapping, organizationId: ORG });
    },
  );

  it.each(PAIRS.map(([m, t]) => [t.key, m, t] as const))(
    "%s maps only public fields",
    (_key, mapping, template) => {
      for (const entry of mapping.entries) {
        const field = template.fields.find((f) => f.key === entry.field);
        expect(field?.visibility, entry.field).toBe("public");
      }
    },
  );

  it.each(PAIRS.map(([m, t]) => [t.key, m, t] as const))(
    "%s publishes the rights field as dcterms rights",
    (_key, mapping) => {
      expect(mapping.entries).toContainEqual({ field: RIGHTS_FIELD_KEY, term: "rights" });
    },
  );

  it("each mapping is deeply frozen", () => {
    for (const [m] of PAIRS) {
      expect(Object.isFrozen(m)).toBe(true);
      expect(Object.isFrozen(m.entries)).toBe(true);
      for (const e of m.entries) expect(Object.isFrozen(e)).toBe(true);
    }
  });

  it("presetDublinCoreMapping looks up by template key and nothing else", () => {
    for (const preset of STANDARD_PRESETS) {
      expect(presetDublinCoreMapping(preset.key)?.template).toBe(preset.key);
    }
    for (const key of ["constructor", "__proto__", "nope", 3, undefined]) {
      expect(presetDublinCoreMapping(key)).toBeUndefined();
    }
  });

  it("a mapping a preset passes fails once the template makes that field staff-only", () => {
    const edited = JSON.parse(JSON.stringify(DACS_T)) as {
      fields: { key: string; visibility: string }[];
    };
    for (const f of edited.fields) if (f.key === "scope_and_content") f.visibility = "staff";
    const result = validateDublinCoreMapping(DACS_M, edited);
    expect(codes(result)).toEqual(["staff_field"]);
  });
});

describe("validateDublinCoreMapping", () => {
  it("the preset mappings leave out the fields that start as staff-only", () => {
    const mapped = [DACS_M, SPECTRUM_M, DIGITAL_ASSET_DUBLIN_CORE].flatMap((m) =>
      m.entries.map((e) => e.field),
    );
    for (const field of [
      "custodial_history",
      "originals_location",
      "copies_location",
      "notes",
      "object_history",
      "source",
      "rights_holder",
    ]) {
      expect(mapped).not.toContain(field);
    }
  });

  it("refuses staff-only fields", () => {
    for (const field of [
      "acquisition_source",
      "appraisal",
      "storage_location",
      "custodial_history",
      "notes",
    ]) {
      const result = validateDublinCoreMapping(
        withEntries([{ field, term: "description" }]),
        DACS_T,
      );
      expect(codes(result)).toEqual(["staff_field"]);
    }
    const spectrum = validateDublinCoreMapping(
      {
        organizationId: ORG,
        template: "spectrum-object",
        entries: [
          { field: "valuation", term: "description" },
          { field: "credit_line", term: "contributor" },
        ],
      },
      SPECTRUM_T,
    );
    expect(codes(spectrum)).toEqual(["staff_field", "staff_field"]);
  });

  it("refuses fields the template doesn't have, and bad keys", () => {
    expect(
      codes(validateDublinCoreMapping(withEntries([{ field: "nope", term: "title" }]), DACS_T)),
    ).toEqual(["unknown_field"]);
    expect(
      codes(validateDublinCoreMapping(withEntries([{ field: "Bad Key", term: "title" }]), DACS_T)),
    ).toEqual(["invalid_field_key"]);
    expect(
      codes(
        validateDublinCoreMapping(withEntries([{ field: "constructor", term: "title" }]), DACS_T),
      ),
    ).toEqual(["invalid_field_key"]);
  });

  it("refuses terms that aren't listed", () => {
    for (const term of ["Title", "dc:title", "http://purl.org/dc/terms/title", "toString", 5]) {
      expect(
        codes(validateDublinCoreMapping(withEntries([{ field: "date", term }]), DACS_T)),
      ).toEqual(["unknown_term"]);
    }
  });

  it("refuses a mapping for another template", () => {
    expect(codes(validateDublinCoreMapping(SPECTRUM_M, DACS_T))).toContain("wrong_template");
  });

  it("refuses duplicate entries but allows two fields on one term", () => {
    const dup = withEntries([
      { field: "date", term: "date" },
      { field: "date", term: "date" },
    ]);
    expect(codes(validateDublinCoreMapping(dup, DACS_T))).toEqual(["duplicate"]);
    const two = withEntries([
      { field: "date", term: "date" },
      { field: "bulk_date", term: "date" },
    ]);
    expect(validateDublinCoreMapping(two, DACS_T).ok).toBe(true);
  });

  it("refuses unknown properties and wrong shapes", () => {
    expect(codes(validateDublinCoreMapping({ ...DACS_M, extra: 1 }, DACS_T))).toEqual([
      "unknown_property",
    ]);
    expect(
      codes(
        validateDublinCoreMapping(withEntries([{ field: "date", term: "date", uri: "x" }]), DACS_T),
      ),
    ).toEqual(["unknown_property"]);
    expect(codes(validateDublinCoreMapping(withEntries("date"), DACS_T))).toEqual(["required"]);
    expect(codes(validateDublinCoreMapping(withEntries(["date"]), DACS_T))).toEqual([
      "not_an_object",
    ]);
    for (const bad of [null, "x", [], 1]) {
      expect(codes(validateDublinCoreMapping(bad, DACS_T))).toEqual(["not_an_object"]);
    }
  });

  it("allows an empty mapping (nothing published as Dublin Core)", () => {
    expect(validateDublinCoreMapping(withEntries([]), DACS_T).ok).toBe(true);
  });

  it("limits the number of entries", () => {
    const many = Array.from({ length: MAX_DUBLIN_CORE_ENTRIES + 1 }, () => ({
      field: "date",
      term: "date",
    }));
    expect(codes(validateDublinCoreMapping(withEntries(many), DACS_T))).toEqual(["too_many"]);
  });

  it("fails closed on an invalid template", () => {
    for (const template of [null, {}, { ...DACS_T, fields: [] }]) {
      expect(codes(validateDublinCoreMapping(DACS_M, template))).toEqual(["invalid_template"]);
    }
    const noVisibility = JSON.parse(JSON.stringify(DACS_T)) as {
      fields: Record<string, unknown>[];
    };
    for (const f of noVisibility.fields) delete f.visibility;
    expect(codes(validateDublinCoreMapping(DACS_M, noVisibility))).toEqual(["invalid_template"]);
  });

  it("returns a frozen copy, not the caller's object", () => {
    const input = withEntries([{ field: "date", term: "date" }]);
    const result = validateDublinCoreMapping(input, DACS_T);
    expect(result.ok).toBe(true);
    if (!result.ok) return;
    expect(result.value).not.toBe(input);
    expect(Object.isFrozen(result.value)).toBe(true);
    expect(Object.isFrozen(result.value.entries[0])).toBe(true);
  });
});

describe("mappingForTemplate", () => {
  function copyOf(preset: FieldTemplate, key: string) {
    const copy = JSON.parse(JSON.stringify(preset)) as {
      key: string;
      fields: { key: string; visibility: string }[];
    };
    copy.key = key;
    return copy;
  }

  it("a preset mapping fails for a copy with a new key, and works once re-targeted", () => {
    const copy = copyOf(SPECTRUM_T, "my-objects");
    expect(codes(validateDublinCoreMapping(SPECTRUM_M, copy))).toEqual(["wrong_template"]);
    const result = mappingForTemplate(SPECTRUM_M, copy);
    expect(codes(result)).toEqual([]);
    if (!result.ok) return;
    expect(result.value.template).toBe("my-objects");
    expect(result.value.entries).toEqual(SPECTRUM_M.entries);
    expect(Object.isFrozen(result.value)).toBe(true);
  });

  it("still refuses fields the copy made staff-only or removed", () => {
    const copy = copyOf(SPECTRUM_T, "my-objects");
    for (const f of copy.fields) if (f.key === "materials") f.visibility = "staff";
    copy.fields = copy.fields.filter((f) => f.key !== "makers");
    expect(codes(mappingForTemplate(SPECTRUM_M, copy)).sort()).toEqual([
      "staff_field",
      "unknown_field",
    ]);
  });

  it("still reports unknown properties, and fails closed on bad input", () => {
    const copy = copyOf(DACS_T, "my-units");
    expect(codes(mappingForTemplate({ ...DACS_M, extra: 1 }, copy))).toEqual(["unknown_property"]);
    expect(codes(mappingForTemplate(DACS_M, { ...copy, fields: [] }))).toEqual([
      "invalid_template",
    ]);
    for (const bad of [null, [], "x", new Proxy({ entries: [] }, {})]) {
      expect(codes(mappingForTemplate(bad, copy))).toEqual(["not_an_object"]);
    }
    const getter = {
      template: "x",
      get entries(): unknown {
        throw new Error("boom");
      },
    };
    expect(codes(mappingForTemplate(getter, copy))).toEqual(["unreadable"]);
    const hidden = { template: "x" };
    Object.defineProperty(hidden, "entries", { value: [], enumerable: false });
    expect(codes(mappingForTemplate(hidden, copy))).toEqual(["unreadable"]);
    expect(codes(mappingForTemplate({ entries: [], [Symbol("s")]: 1 }, copy))).toEqual([
      "unreadable",
    ]);
  });

  it("ignores entries on a polluted Object.prototype", () => {
    const copy = copyOf(DACS_T, "my-units");
    (Object.prototype as Record<string, unknown>).entries = [
      { field: "acquisition_source", term: "description" },
    ];
    try {
      expect(codes(mappingForTemplate({ organizationId: ORG, template: "x" }, copy))).toEqual([
        "required",
      ]);
    } finally {
      delete (Object.prototype as Record<string, unknown>).entries;
    }
  });
});

describe("preset mappings and rights (T-137b)", () => {
  // Making a template from a preset saves its mapping without the manual
  // save's rights_not_mapped check: every built-in mapping must map rights.
  it.each(PAIRS.map(([m]) => [m.template, m] as const))(
    "%s maps the rights field to rights",
    (_k, m) => {
      expect(m.entries.some((e) => e.field === RIGHTS_FIELD_KEY && e.term === "rights")).toBe(true);
    },
  );
  it("every built-in preset has a mapping", () => {
    for (const preset of STANDARD_PRESETS) {
      expect(presetDublinCoreMapping(preset.key), preset.key).toBeDefined();
    }
  });
});
