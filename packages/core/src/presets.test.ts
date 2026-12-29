import { describe, expect, it } from "vitest";
import {
  makeRecordLinkChecker,
  DACS_ARCHIVAL_UNIT_PRESET,
  DCTERMS_NAMESPACE,
  DIGITAL_ASSET_PRESET,
  EAD_DACS_FIELDS,
  ISADG_ARCHIVAL_UNIT_PRESET,
  ISAAR_CPF_AGENT_PRESET,
  NEWSPAPER_ISSUE_DATE_FIELD,
  NEWSPAPER_ISSUE_PRESET,
  DICTIONARY_ENTRY_PRESET,
  PARTS_OF_SPEECH,
  NEWSPAPER_TITLE_PRESET,
  PLACE_CERTAINTY_KEY,
  PLACE_HISTORY_FIELDS,
  PLACE_PRESET,
  RAD_ARCHIVAL_UNIT_PRESET,
  RIGHTS_FIELD_KEY,
  SPECTRUM_OBJECT_PRESET,
  STANDARD_PRESETS,
  checkRecordAgainstTemplate,
  isDublinCoreTerm,
  makeIdentifierChecker,
  standardPreset,
  templateFromPreset,
  validateRecord,
  validateTemplate,
  withPlaceHistoryFields,
  type CatalogRecord,
  type FieldTemplate,
  type TemplatePreset,
  type TemplateCheckOptions,
  newOrganizationId,
  mappingFromPreset,
  presetDublinCoreMapping,
} from "./index.js";

const ORG = newOrganizationId();
/** A preset as this organization's template. */
function own(preset: TemplatePreset): FieldTemplate {
  return { ...preset, organizationId: ORG };
}

function codesOf(r: { ok: boolean; issues?: readonly { code: string }[] }): string[] {
  return r.ok ? [] : (r.issues ?? []).map((i) => i.code);
}

const ID = "3f1c2a9e-8b7d-4c6e-9a1b-2d3e4f5a6b7c";
const T = "2026-11-20T16:05:00.000Z";

function isDeepFrozen(value: unknown): boolean {
  if (typeof value !== "object" || value === null) return true;
  return Object.isFrozen(value) && Object.values(value).every(isDeepFrozen);
}

function fieldOf(preset: TemplatePreset, key: string) {
  const f = preset.fields.find((x) => x.key === key);
  if (f === undefined) throw new Error(`no field ${key}`);
  return f;
}

function record(kind: string, fields: Record<string, unknown>, templateKey: string): CatalogRecord {
  const r = validateRecord({
    kind,
    id: ID,
    title: "Dickinson Station and Park",
    organizationId: ORG,
    templateKey,
    createdAt: T,
    updatedAt: T,
    fields,
    ...(kind === "archival_unit" ? { level: "item" } : {}),
    ...(kind === "digital_asset" ? { mediaType: "image/tiff" } : {}),
  });
  if (!r.ok) throw new Error(JSON.stringify(r.issues));
  return r.value;
}

/** The everyday forms (S-3160). */
const EVERYDAY = [
  "historic-building",
  "historic-event",
  "photograph",
  "document",
  "oral-history",
  "recording",
  "map-or-plan",
  "clothing-textile",
  "grave-marker",
];

const RIGHTS = { uri: "http://rightsstatements.org/vocab/NoC-US/1.0/" };

describe("standard presets", () => {
  // T-118 (D-444) added the newspaper title and issue presets after the library book;
  // T-177 (D-481) the ISDIAH, fine art, anthropology, natural history and MODS ones.
  // S-490 (D-633) the ISDF function preset after ISDIAH.
  // S-3160 the nine everyday forms: building, event, photograph, document, oral history,
  // recording, map, clothing and grave.
  it("lists the twenty-six presets, DACS first", () => {
    expect(STANDARD_PRESETS.map((p) => p.key)).toEqual([
      "dacs-archival-unit",
      "isadg-archival-unit",
      "rad-archival-unit",
      "isaar-cpf-agent",
      "isdiah-institution",
      "isdf-function",
      "place-authority",
      "historic-building",
      "historic-event",
      "photograph",
      "document",
      "oral-history",
      "recording",
      "map-or-plan",
      "spectrum-object",
      "clothing-textile",
      "grave-marker",
      "fine-art-object",
      "anthropology-object",
      "natural-history-specimen",
      "mods-item",
      "library-book",
      "newspaper-title",
      "newspaper-issue",
      "dictionary-entry",
      "dublin-core-digital-asset",
    ]);
  });

  it.each(STANDARD_PRESETS.map((p) => [p.key, p] as const))(
    "%s becomes a valid template of an organization unchanged",
    (_key, preset) => {
      const result = templateFromPreset(preset, ORG);
      expect(result.ok ? [] : result.issues).toEqual([]);
      if (result.ok) expect(result.value).toEqual({ ...preset, organizationId: ORG });
    },
  );

  it.each(STANDARD_PRESETS.map((p) => [p.key, p] as const))(
    "%s has no organization, so it can't be used as a template itself",
    (_key, preset) => {
      expect(Object.hasOwn(preset, "organizationId")).toBe(false);
      const result = validateTemplate(preset);
      expect(result.ok ? [] : result.issues.map((i) => i.code)).toEqual(["invalid_organization"]);
    },
  );

  it.each(STANDARD_PRESETS.map((p) => [p.key, p] as const))(
    "%s is deeply frozen",
    (_key, preset) => {
      expect(isDeepFrozen(preset)).toBe(true);
      expect(isDeepFrozen(STANDARD_PRESETS)).toBe(true);
    },
  );

  it("a copied and edited preset is still a valid template", () => {
    const copy = JSON.parse(JSON.stringify(SPECTRUM_OBJECT_PRESET)) as {
      key: string;
      fields: Record<string, unknown>[];
    };
    copy.key = "my-objects";
    copy.fields.push({
      key: "gallery",
      label: "Gallery",
      kind: "text",
      required: false,
      repeatable: false,
      visibility: "public",
      inherited: false,
    });
    expect(templateFromPreset(copy, ORG).ok).toBe(true);
  });

  it("templateFromPreset needs a real organization ID", () => {
    for (const bad of [undefined, "", "org", ORG.toUpperCase(), 1, null]) {
      const r = templateFromPreset(DACS_ARCHIVAL_UNIT_PRESET, bad);
      expect(r.ok ? [] : r.issues.map((i) => i.code)).toEqual(["invalid_organization"]);
    }
  });

  it("templateFromPreset refuses a template that already names an organization", () => {
    const mine = templateFromPreset(DACS_ARCHIVAL_UNIT_PRESET, ORG);
    if (!mine.ok) throw new Error("bad fixture");
    const r = templateFromPreset(mine.value, newOrganizationId());
    expect(r.ok ? [] : r.issues.map((i) => i.code)).toEqual(["has_organization"]);
  });

  it("templateFromPreset runs no getters and refuses Proxies and non-objects", () => {
    let ran = false;
    const sneaky = { ...DACS_ARCHIVAL_UNIT_PRESET };
    Object.defineProperty(sneaky, "label", {
      get: () => {
        ran = true;
        return "Label";
      },
      enumerable: true,
    });
    const r = templateFromPreset(sneaky, ORG);
    expect(r.ok ? [] : r.issues.map((i) => i.code)).toEqual(["not_plain_data"]);
    expect(ran).toBe(false);
    expect(codesOf(templateFromPreset(new Proxy(DACS_ARCHIVAL_UNIT_PRESET, {}), ORG))).toEqual([
      "not_an_object",
    ]);
    expect(codesOf(templateFromPreset([DACS_ARCHIVAL_UNIT_PRESET], ORG))).toEqual([
      "not_an_object",
    ]);
    expect(codesOf(templateFromPreset("dacs-archival-unit", ORG))).toEqual(["not_an_object"]);
  });

  it("templateFromPreset copies, so later changes to the preset object aren't seen", () => {
    const source = JSON.parse(JSON.stringify(DACS_ARCHIVAL_UNIT_PRESET)) as { label: string };
    const r = templateFromPreset(source, ORG);
    source.label = "Changed";
    expect(r.ok && r.value.label).toBe(DACS_ARCHIVAL_UNIT_PRESET.label);
    expect(r.ok && Object.isFrozen(r.value)).toBe(true);
  });

  it("each describes the right record kind", () => {
    expect(DACS_ARCHIVAL_UNIT_PRESET.appliesTo).toEqual(["archival_unit"]);
    expect(SPECTRUM_OBJECT_PRESET.appliesTo).toEqual(["object"]);
    expect(DIGITAL_ASSET_PRESET.appliesTo).toEqual(["digital_asset"]);
  });

  // T-137a changed this test: the ISAD(G) and RAD presets are a choice
  // beside DACS for archival units, so kinds are no longer one per preset.
  it("can be used side by side by one organization (distinct keys; one preset per kind but archival units)", () => {
    const keys = new Set(STANDARD_PRESETS.map((p) => p.key));
    expect(keys.size).toBe(STANDARD_PRESETS.length);
    // T-149 (D-472): the library book is a second choice for objects, beside Spectrum.
    // T-177 (D-481): so are the fine art, anthropology and natural history forms.
    const alternatives = new Set([
      "library-book",
      "fine-art-object",
      "anthropology-object",
      "natural-history-specimen",
      "mods-item",
      "isdiah-institution",
      // S-3160: the everyday forms are choices beside the standards' own.
      ...EVERYDAY,
    ]);
    const kinds = STANDARD_PRESETS.filter((p) => !alternatives.has(p.key))
      .flatMap((p) => p.appliesTo)
      .filter((k) => k !== "archival_unit");
    expect(new Set(kinds).size).toBe(kinds.length);
    expect(ISADG_ARCHIVAL_UNIT_PRESET.appliesTo).toEqual(["archival_unit"]);
    expect(RAD_ARCHIVAL_UNIT_PRESET.appliesTo).toEqual(["archival_unit"]);
  });

  it("no preset is for one organization", () => {
    const text = JSON.stringify(STANDARD_PRESETS).toLowerCase();
    expect(text).not.toContain("dickinson");
    expect(text).not.toContain("dhs");
  });

  it("standardPreset finds presets by key and nothing else", () => {
    expect(standardPreset("dacs-archival-unit")).toBe(DACS_ARCHIVAL_UNIT_PRESET);
    expect(standardPreset("spectrum-object")).toBe(SPECTRUM_OBJECT_PRESET);
    expect(standardPreset("dublin-core-digital-asset")).toBe(DIGITAL_ASSET_PRESET);
    expect(standardPreset("isadg-archival-unit")).toBe(ISADG_ARCHIVAL_UNIT_PRESET);
    expect(standardPreset("rad-archival-unit")).toBe(RAD_ARCHIVAL_UNIT_PRESET);
    for (const key of ["constructor", "__proto__", "toString", "DACS-archival-unit", "", 1, null]) {
      expect(standardPreset(key)).toBeUndefined();
    }
  });
});

describe("the everyday forms (S-3160)", () => {
  const forms = EVERYDAY.map((key) => {
    const preset = standardPreset(key);
    if (preset === undefined) throw new Error(`no ${key}`);
    return [key, preset] as const;
  });

  it("are for items, but the building is a place's form and the event an event's", () => {
    for (const [key, preset] of forms) {
      const kind =
        key === "historic-building" ? "place" : key === "historic-event" ? "event" : "object";
      expect(preset.appliesTo, key).toEqual([kind]);
    }
  });

  it.each(forms)("%s asks for no more than a description, so a beginner can save it", (key, p) => {
    const required = p.fields.filter((f) => f.required).map((f) => f.key);
    // Clothing is the Spectrum form with more fields: it asks what Spectrum does.
    expect(required).toEqual(
      key === "clothing-textile"
        ? ["object_number", "object_name", "brief_description"]
        : key.startsWith("historic-")
          ? []
          : ["brief_description"],
    );
  });

  it.each(forms)("%s publishes every public field that has something to say", (key, preset) => {
    const mapped = new Set(presetDublinCoreMapping(key)?.entries.map((e) => e.field));
    const unmapped = preset.fields
      .filter((f) => f.visibility === "public" && !mapped.has(f.key))
      .map((f) => f.key);
    // As the Spectrum and Place forms leave out: details that have no Dublin Core term.
    const left: Record<string, string[]> = {
      photograph: ["color"],
      "clothing-textile": SPECTRUM_OBJECT_PRESET.fields
        .filter((f) => f.visibility === "public")
        .map((f) => f.key)
        .filter(
          (k) => !presetDublinCoreMapping("spectrum-object")?.entries.some((e) => e.field === k),
        ),
      "historic-building": ["opened", "closed", "standing", "moved"],
    };
    expect(unmapped).toEqual(left[key] ?? []);
  });

  it("keep names typed as text, and anything a stone says, staff only; linked records are public", () => {
    for (const [key, preset] of forms) {
      for (const f of preset.fields) {
        if (/^(people_named|recipients)$/.test(f.key)) expect(f.visibility, key).toBe("staff");
      }
    }
    const grave = forms.find(([key]) => key === "grave-marker")?.[1];
    for (const key of ["people_named", "birth_date", "inscriptions", "plot"]) {
      expect(grave?.fields.find((f) => f.key === key)?.visibility, key).toBe("staff");
    }
    expect(grave?.fields.find((f) => f.key === "people")).toMatchObject({
      kind: "record_link",
      visibility: "public",
    });
  });

  it("the building keeps every field a place has, so the maps read it as one", () => {
    const building = forms.find(([key]) => key === "historic-building")?.[1];
    const keys = building?.fields.map((f) => f.key);
    for (const f of PLACE_PRESET.fields) expect(keys).toContain(f.key);
    expect(keys).toContain(PLACE_CERTAINTY_KEY);
  });

  it("a photograph and an interview with a few details pass their forms", () => {
    const check = (key: string, fields: Record<string, unknown>) => {
      const preset = standardPreset(key);
      if (preset === undefined) throw new Error(key);
      return checkRecordAgainstTemplate(record("object", fields, key), own(preset));
    };
    expect(
      check("photograph", {
        brief_description: "An invented depot with a crowd on the platform.",
        photograph_type: "glass_plate",
        production_date: "1909~",
        people_named: ["Jane Example"],
        [RIGHTS_FIELD_KEY]: RIGHTS,
      }),
    ).toEqual([]);
    expect(
      check("oral-history", {
        brief_description: "An invented interview about shrimping.",
        production_date: "1998-05-02",
        release_status: "not_signed",
      }),
    ).toEqual([]);
    expect(check("photograph", {}).map((i) => i.code)).toContain("required");
  });
});

describe("every preset is ready to publish", () => {
  it.each(STANDARD_PRESETS.map((p) => [p.key, p] as const))(
    "%s comes with a Dublin Core mapping that fits it",
    (key, preset) => {
      const made = mappingFromPreset(presetDublinCoreMapping(key), own(preset));
      expect(made.ok ? [] : made.issues).toEqual([]);
    },
  );
});

describe("standards citations", () => {
  it.each(STANDARD_PRESETS.map((p) => [p.key, p] as const))(
    "every field in %s cites a standard element, except staff fields of the Dublin Core preset",
    (_key, preset) => {
      for (const f of preset.fields) {
        if (preset === DIGITAL_ASSET_PRESET && f.visibility === "staff") {
          expect(f.standards, f.key).toBeUndefined();
        } else {
          expect(f.standards?.length ?? 0, f.key).toBeGreaterThan(0);
        }
      }
    },
  );

  it("no staff field carries a Dublin Core cite", () => {
    for (const preset of STANDARD_PRESETS) {
      for (const f of preset.fields.filter((x) => x.visibility === "staff")) {
        for (const s of f.standards ?? []) expect(s.standard, f.key).not.toBe("dcterms");
      }
    }
  });

  it("DACS fields cite DACS element numbers and names", () => {
    const elements = DACS_ARCHIVAL_UNIT_PRESET.fields
      .flatMap((f) => f.standards ?? [])
      .filter((s) => s.standard === "dacs")
      .map((s) => s.element);
    for (const e of elements) expect(e).toMatch(/^([2-8]\.\d \S.*|Access points)$/);
    expect(fieldOf(DACS_ARCHIVAL_UNIT_PRESET, "reference_code").standards).toEqual([
      { standard: "dacs", element: "2.1 Reference Code" },
    ]);
    expect(fieldOf(DACS_ARCHIVAL_UNIT_PRESET, "date").standards).toEqual([
      { standard: "dacs", element: "2.4 Date" },
    ]);
    expect(fieldOf(DACS_ARCHIVAL_UNIT_PRESET, "extent").standards).toEqual([
      { standard: "dacs", element: "2.5 Extent" },
    ]);
    expect(fieldOf(DACS_ARCHIVAL_UNIT_PRESET, "reproduction_and_use").standards).toEqual([
      { standard: "dacs", element: "4.4 Conditions Governing Reproduction and Use" },
    ]);
  });

  it("DACS required elements are required fields", () => {
    for (const key of [
      "reference_code",
      "repository",
      "date",
      "extent",
      "scope_and_content",
      "access_conditions",
      "languages",
    ]) {
      expect(fieldOf(DACS_ARCHIVAL_UNIT_PRESET, key).required, key).toBe(true);
    }
  });

  it("the title is the record's own title, not a template field", () => {
    for (const preset of STANDARD_PRESETS) {
      expect(preset.fields.some((f) => f.key === "title")).toBe(false);
    }
  });

  it("Spectrum fields cite Spectrum units of information, or a group marked as one", () => {
    expect(fieldOf(SPECTRUM_OBJECT_PRESET, "object_number").standards).toEqual([
      { standard: "spectrum", element: "Object number" },
    ]);
    expect(fieldOf(SPECTRUM_OBJECT_PRESET, "object_name").standards).toEqual([
      { standard: "spectrum", element: "Object name" },
    ]);
    for (const f of SPECTRUM_OBJECT_PRESET.fields) {
      for (const s of f.standards ?? []) expect(s.standard).toBe("spectrum");
    }
    // Only the group names for rights and valuation could be confirmed.
    expect(fieldOf(SPECTRUM_OBJECT_PRESET, RIGHTS_FIELD_KEY).standards).toEqual([
      { standard: "spectrum", element: "Rights information (information group)" },
    ]);
    expect(fieldOf(SPECTRUM_OBJECT_PRESET, "valuation").standards).toEqual([
      { standard: "spectrum", element: "Object valuation information (information group)" },
    ]);
    const elements = SPECTRUM_OBJECT_PRESET.fields.flatMap((f) =>
      (f.standards ?? []).map((s) => s.element),
    );
    for (const e of elements.filter((x) => / information\b/i.test(x))) {
      expect(e).toMatch(/ \(information group\)$/);
    }
  });

  it("Dublin Core citations use real term URIs", () => {
    const all = STANDARD_PRESETS.flatMap((p) => p.fields.flatMap((f) => f.standards ?? []));
    const dc = all.filter((s) => s.standard === "dcterms");
    expect(dc.length).toBeGreaterThan(0);
    for (const s of dc) {
      expect(isDublinCoreTerm(s.element), s.element).toBe(true);
      expect(s.uri).toBe(`${DCTERMS_NAMESPACE}${s.element}`);
    }
    for (const s of all.filter((x) => x.standard !== "dcterms")) expect(s.uri).toBeUndefined();
  });
});

describe("visibility", () => {
  it.each(STANDARD_PRESETS.map((p) => [p.key, p] as const))(
    "%s has the rights field, public",
    (_key, preset) => {
      const f = fieldOf(preset, RIGHTS_FIELD_KEY);
      expect(f.kind).toBe("rights");
      expect(f.visibility).toBe("public");
      expect(f.repeatable).toBe(false);
    },
  );

  it("staff-only fields are exactly the ones chosen", () => {
    const staff = (p: TemplatePreset) =>
      p.fields.filter((f) => f.visibility === "staff").map((f) => f.key);
    expect(staff(DACS_ARCHIVAL_UNIT_PRESET)).toEqual([
      "custodial_history",
      "acquisition_source",
      "appraisal",
      "originals_location",
      "copies_location",
      "notes",
      "description_control",
      "storage_location",
    ]);
    expect(staff(SPECTRUM_OBJECT_PRESET)).toEqual([
      "other_numbers",
      "object_history",
      "acquisition_method",
      "acquisition_source",
      "acquisition_date",
      "acquisition_note",
      "credit_line",
      "current_location",
      "valuation",
      "comments",
    ]);
    expect(staff(DIGITAL_ASSET_PRESET)).toEqual(["source", "rights_holder", "digitization_notes"]);
    expect(staff(PLACE_PRESET)).toEqual([
      "address",
      "move_notes",
      "date_source",
      "location_certainty",
    ]);
    expect(staff(ISADG_ARCHIVAL_UNIT_PRESET)).toEqual([
      "custodial_history",
      "acquisition_source",
      "appraisal",
      "originals_location",
      "copies_location",
      "notes",
      "description_control",
      "description_rules",
      "description_dates",
      "storage_location",
    ]);
    expect(staff(RAD_ARCHIVAL_UNIT_PRESET)).toEqual([
      "custodial_history",
      "acquisition_source",
      "originals_location",
      "copies_location",
      "notes",
      "description_control",
      "storage_location",
    ]);
  });

  it("anything about provenance, custody, owners, sources, donors, location, valuation or notes is staff", () => {
    const sensitive =
      /provenance|custod|owner|holder|(?:^|[\s_])source|donor|acqui|apprais|storage|location|valuation|insurance|internal|comment|credit|processing|digitization|object.history|notes/i;
    // Public on purpose: researchers need the access conditions (the help
    // text forbids personal reasons), the repository is the organization's
    // own name and address, and rights must be published (D-011).
    // An organization's mandates or "sources of authority" (ISAAR 5.2.6,
    // T-138b1) are the law or charter it acts under, not a source of
    // information: public, as researchers need them.
    // A library book's shelf location is where a reader finds it on the open
    // shelves, which the public pages show by design (T-149, D-472).
    // A holding institution's own address is the point of describing it (ISDIAH
    // 5.2.1, T-160b); the place template's address stays staff only.
    const allowed = new Set([
      "access_conditions",
      "repository",
      "institution_address",
      RIGHTS_FIELD_KEY,
      "mandates",
      "shelf_location",
    ]);
    let checked = 0;
    for (const preset of STANDARD_PRESETS) {
      for (const f of preset.fields) {
        const text = `${f.key} ${f.label} ${f.standards?.map((s) => s.element).join(" ") ?? ""}`;
        if (!sensitive.test(text) || allowed.has(f.key)) continue;
        checked++;
        expect(f.visibility, f.key).toBe("staff");
      }
    }
    expect(checked).toBeGreaterThanOrEqual(20);
  });

  it("the access conditions help says it is published and forbids confidential reasons", () => {
    const f = fieldOf(DACS_ARCHIVAL_UNIT_PRESET, "access_conditions");
    expect(f.visibility).toBe("public");
    expect(f.help).toMatch(/^Published\./);
    expect(f.help).toMatch(/personal or donor-confidential reasons/);
  });

  it("every visibility is stated, never left to a default", () => {
    for (const preset of STANDARD_PRESETS) {
      for (const f of preset.fields) expect(Object.hasOwn(f, "visibility")).toBe(true);
    }
  });
});

describe("records checked against the presets", () => {
  // Identifier values need the organization's types to be checked (D-015).
  // Invented sample types for the identifier fields the presets use.
  const made = makeIdentifierChecker(
    [
      // Call and accession numbers are usually published with the record, so
      // these are marked public; types are staff only by default (D-022).
      {
        key: "call_number",
        label: "Call number",
        pattern: "MS-####.#",
        organizationId: ORG,
        uniqueness: "current",
        public: true,
      },
      {
        key: "accession_number",
        label: "Accession number",
        organizationId: ORG,
        uniqueness: "all_time",
        public: true,
      },
    ],
    ORG,
  );
  if (!made.ok) throw new Error(JSON.stringify(made.issues));
  const withIds: TemplateCheckOptions = { checkers: { identifier: made.value } };

  it("a complete DACS item passes, and missing required elements are reported", () => {
    const fields = {
      reference_code: { type: "call_number", value: "MS-0001.1" },
      repository: "An invented historical society, Example Town",
      date: "1909",
      extent: ["1 photograph"],
      scope_and_content: "A photograph of the station and park.",
      access_conditions: "Open to researchers.",
      languages: [{ label: "English" }],
      [RIGHTS_FIELD_KEY]: RIGHTS,
      acquisition_source: "Invented donor, 2001.",
    };
    expect(
      checkRecordAgainstTemplate(
        record("archival_unit", fields, DACS_ARCHIVAL_UNIT_PRESET.key),
        own(DACS_ARCHIVAL_UNIT_PRESET),
        withIds,
      ),
    ).toEqual([]);
    const issues = checkRecordAgainstTemplate(
      record("archival_unit", { date: "1909" }, DACS_ARCHIVAL_UNIT_PRESET.key),
      own(DACS_ARCHIVAL_UNIT_PRESET),
    );
    expect(issues.map((i) => i.path.join("."))).toContain("fields.reference_code");
    // Inherited elements may come from a unit higher up.
    const saving = checkRecordAgainstTemplate(
      record("archival_unit", { date: "1909" }, DACS_ARCHIVAL_UNIT_PRESET.key),
      own(DACS_ARCHIVAL_UNIT_PRESET),
      { allowMissingInherited: true },
    );
    expect(saving.map((i) => i.path.join("."))).not.toContain("fields.repository");
  });

  it("a Spectrum object passes", () => {
    const fields = {
      object_number: { type: "accession_number", value: "2026.015" },
      object_name: { label: "chair" },
      brief_description: "A wooden kitchen chair.",
      acquisition_method: "gift",
      [RIGHTS_FIELD_KEY]: RIGHTS,
    };
    expect(
      checkRecordAgainstTemplate(
        record("object", fields, SPECTRUM_OBJECT_PRESET.key),
        own(SPECTRUM_OBJECT_PRESET),
        withIds,
      ),
    ).toEqual([]);
    expect(
      checkRecordAgainstTemplate(
        record("object", { ...fields, acquisition_method: "stolen" }, SPECTRUM_OBJECT_PRESET.key),
        own(SPECTRUM_OBJECT_PRESET),
        withIds,
      ).map((i) => i.code),
    ).toEqual(["not_an_option"]);
  });

  it("a digital asset passes, and the preset is only for digital assets", () => {
    const fields = {
      resource_type: "StillImage",
      date_created: "1909~",
      [RIGHTS_FIELD_KEY]: RIGHTS,
    };
    expect(
      checkRecordAgainstTemplate(
        record("digital_asset", fields, DIGITAL_ASSET_PRESET.key),
        own(DIGITAL_ASSET_PRESET),
      ),
    ).toEqual([]);
    expect(
      checkRecordAgainstTemplate(
        record("object", {}, DIGITAL_ASSET_PRESET.key),
        own(DIGITAL_ASSET_PRESET),
      ).map((i) => i.code),
    ).toEqual(["wrong_template"]);
  });
});

describe("ISAD(G) and RAD presets (T-137a, D-292)", () => {
  const dacs = new Map(DACS_ARCHIVAL_UNIT_PRESET.fields.map((f) => [f.key, f]));

  it("cites all 26 ISAD(G) elements by number, the title and level being the record's own", () => {
    const cited = new Set(
      ISADG_ARCHIVAL_UNIT_PRESET.fields
        .flatMap((f) => f.standards ?? [])
        .filter((s) => s.standard === "isadg")
        .map((s) => /^(3\.\d\.\d) /.exec(s.element)?.[1])
        .filter((n): n is string => n !== undefined),
    );
    const all = [
      ["3.1", 5],
      ["3.2", 4],
      ["3.3", 4],
      ["3.4", 5],
      ["3.5", 4],
      ["3.6", 1],
      ["3.7", 3],
    ].flatMap(([area, n]) =>
      Array.from({ length: n as number }, (_, i) => `${area as string}.${String(i + 1)}`),
    );
    expect(all).toHaveLength(26);
    // 3.1.2 Title and 3.1.4 Level of description are the record's title and level.
    expect(all.filter((n) => !cited.has(n))).toEqual(["3.1.2", "3.1.4"]);
  });

  it("RAD fields cite chapter 1 rules, or ISAD(G) where RAD has no rule", () => {
    for (const f of RAD_ARCHIVAL_UNIT_PRESET.fields) {
      for (const s of f.standards ?? []) {
        if (s.standard === "rad")
          expect(s.element, f.key).toMatch(/^(1\.\d+[A-Z]\d*[a-z]? \S.*|Access points)$/);
        else expect(["isadg", "spectrum"], f.key).toContain(s.standard);
      }
    }
    expect(fieldOf(RAD_ARCHIVAL_UNIT_PRESET, "scope_and_content").standards).toEqual([
      { standard: "rad", element: "1.7D Scope and content" },
    ]);
  });

  it.each([ISADG_ARCHIVAL_UNIT_PRESET, RAD_ARCHIVAL_UNIT_PRESET].map((p) => [p.key, p] as const))(
    "%s keeps DACS's key, kind, repetition and inheritance for every element they share",
    (_key, preset) => {
      for (const f of preset.fields) {
        const d = dacs.get(f.key);
        if (d === undefined) continue;
        expect([f.kind, f.repeatable, f.inherited, f.visibility], f.key).toEqual([
          d.kind,
          d.repeatable,
          d.inherited,
          d.visibility,
        ]);
      }
    },
  );

  it.each([ISADG_ARCHIVAL_UNIT_PRESET, RAD_ARCHIVAL_UNIT_PRESET].map((p) => [p.key, p] as const))(
    "%s fields reach EAD through the same keys DACS uses",
    (_key, preset) => {
      const keys = new Set(preset.fields.map((f) => f.key));
      const mapped = EAD_DACS_FIELDS.filter((m) => keys.has(m.field)).map((m) => m.field);
      for (const k of [
        "reference_code",
        "date",
        "extent",
        "creators",
        "admin_bio_history",
        "custodial_history",
        "scope_and_content",
        "arrangement",
        "access_conditions",
        "reproduction_and_use",
        "languages",
        "acquisition_source",
        "originals_location",
        "copies_location",
        "related_materials",
        "accruals",
        "notes",
        "subjects",
        "places",
        "description_control",
      ]) {
        expect(mapped, k).toContain(k);
      }
    },
  );

  it("only ISAD(G)'s two description control elements are new keys", () => {
    const fresh = (p: TemplatePreset) => p.fields.map((f) => f.key).filter((k) => !dacs.has(k));
    expect(fresh(ISADG_ARCHIVAL_UNIT_PRESET)).toEqual(["description_rules", "description_dates"]);
    expect(fresh(RAD_ARCHIVAL_UNIT_PRESET)).toEqual([]);
  });

  it("a DACS record passes the ISAD(G) and RAD templates unchanged", () => {
    const made = makeIdentifierChecker(
      [
        {
          key: "call_number",
          label: "Call number",
          organizationId: ORG,
          uniqueness: "current",
          public: true,
        },
      ],
      ORG,
    );
    if (!made.ok) throw new Error(JSON.stringify(made.issues));
    const fields = {
      reference_code: { type: "call_number", value: "MS-0001.1" },
      repository: "An invented historical society, Example Town",
      date: "1909",
      extent: ["1 photograph"],
      scope_and_content: "A photograph of the station and park.",
      access_conditions: "Open to researchers.",
      languages: [{ label: "English" }],
      [RIGHTS_FIELD_KEY]: RIGHTS,
      acquisition_source: "Invented donor, 2001.",
    };
    for (const preset of [ISADG_ARCHIVAL_UNIT_PRESET, RAD_ARCHIVAL_UNIT_PRESET]) {
      expect(
        checkRecordAgainstTemplate(record("archival_unit", fields, preset.key), own(preset), {
          checkers: { identifier: made.value },
        }),
        preset.key,
      ).toEqual([]);
      const missing = checkRecordAgainstTemplate(
        record("archival_unit", { scope_and_content: "Only this." }, preset.key),
        own(preset),
      );
      expect(missing.map((i) => i.path.join(".")).sort(), preset.key).toEqual([
        "fields.date",
        "fields.extent",
        "fields.reference_code",
      ]);
    }
  });
});

describe("the place preset (S-371a, D-370)", () => {
  it("is for place records, links only to places, and cites Dublin Core and EAD", () => {
    expect(PLACE_PRESET.appliesTo).toEqual(["place"]);
    expect(standardPreset("place-authority")).toBe(PLACE_PRESET);
    expect(fieldOf(PLACE_PRESET, "parent_place")).toMatchObject({
      kind: "record_link",
      recordKinds: ["place"],
      repeatable: false,
    });
    for (const f of PLACE_PRESET.fields) {
      for (const s of f.standards ?? []) expect(["dcterms", "ead"], f.key).toContain(s.standard);
    }
    const ead = PLACE_PRESET.fields.flatMap((f) =>
      (f.standards ?? []).filter((s) => s.standard === "ead").map((s) => s.element),
    );
    expect(ead).toContain("geogname");
  });

  it("a place record with a map position and a parent place passes it", () => {
    const r = validateRecord({
      kind: "place",
      id: ID,
      title: "Example Depot",
      organizationId: ORG,
      templateKey: PLACE_PRESET.key,
      createdAt: T,
      updatedAt: T,
      coordinates: { lat: 29.46, lng: -95.05 },
      fields: {
        alternate_names: ["Old Depot"],
        address: "100 Example Street",
        description: "An invented railway depot.",
        parent_place: { recordId: "4f1c2a9e-8b7d-4c6e-9a1b-2d3e4f5a6b7c", label: "Example Town" },
      },
    });
    if (!r.ok) throw new Error(JSON.stringify(r.issues));
    const town = validateRecord({
      kind: "place",
      id: "4f1c2a9e-8b7d-4c6e-9a1b-2d3e4f5a6b7c",
      title: "Example Town",
      organizationId: ORG,
      templateKey: PLACE_PRESET.key,
      createdAt: T,
      updatedAt: T,
      fields: {},
    });
    if (!town.ok) throw new Error(JSON.stringify(town.issues));
    const links = makeRecordLinkChecker([town.value, r.value], ORG);
    if (!links.ok) throw new Error(JSON.stringify(links.issues));
    expect(
      checkRecordAgainstTemplate(r.value, own(PLACE_PRESET), {
        checkers: { record_link: links.value },
      }),
    ).toEqual([]);
  });
});

describe("the ISAAR(CPF) agent preset (T-138b1, D-295)", () => {
  it("is for agent records and cites ISAAR(CPF) 5.x.y elements and DACS Part II rules", () => {
    expect(ISAAR_CPF_AGENT_PRESET.appliesTo).toEqual(["agent"]);
    for (const f of ISAAR_CPF_AGENT_PRESET.fields) {
      for (const s of f.standards ?? []) {
        if (s.standard === "isaar-cpf") expect(s.element, f.key).toMatch(/^5\.[1-4]\.\d \S/);
        else if (s.standard === "dacs") expect(s.element, f.key).toMatch(/^1[0-3]\.\d+ \S/);
        else throw new Error(`${f.key} cites ${s.standard}`);
      }
    }
  });

  it("covers ISAAR's identity, description and control elements but the title, type and record ID", () => {
    const cited = new Set(
      ISAAR_CPF_AGENT_PRESET.fields
        .flatMap((f) => f.standards ?? [])
        .filter((s) => s.standard === "isaar-cpf")
        .map((s) => s.element.split(" ")[0]),
    );
    const expected = [
      ["5.1", 6],
      ["5.2", 8],
      ["5.4", 9],
    ].flatMap(([area, n]) =>
      Array.from({ length: n as number }, (_, i) => `${area as string}.${String(i + 1)}`),
    );
    // 5.1.1 type of entity: agentType; 5.1.2 authorized form: the title;
    // 5.4.1 identifier: the record's ID; 5.4.2 institution: the organization.
    expect(expected.filter((n) => !cited.has(n))).toEqual(["5.1.1", "5.1.2", "5.4.1", "5.4.2"]);
  });

  it("dates of existence are required (DACS 11.1), and private details start staff-only", () => {
    expect(fieldOf(ISAAR_CPF_AGENT_PRESET, "dates_of_existence").required).toBe(true);
    const staff = ISAAR_CPF_AGENT_PRESET.fields
      .filter((f) => f.visibility === "staff")
      .map((f) => f.key);
    expect(staff).toEqual([
      "variant_names",
      "dates_of_existence",
      "places",
      "internal_structure",
      "parents",
      "children",
      "spouses",
      "siblings",
      "member_of",
      "members",
      "related_agents",
      "description_rules",
      "description_status",
      "level_of_detail",
      "description_dates",
      "description_languages",
      "sources",
      "maintenance_notes",
    ]);
  });

  it("an agent record passes it", () => {
    const r = validateRecord({
      kind: "agent",
      agentType: "person",
      id: ID,
      title: "Example, Jane, 1880-1950",
      organizationId: ORG,
      templateKey: ISAAR_CPF_AGENT_PRESET.key,
      createdAt: T,
      updatedAt: T,
      fields: {
        dates_of_existence: "1880/1950",
        variant_names: ["Jane Q. Example"],
        description_status: "draft",
      },
    });
    if (!r.ok) throw new Error(JSON.stringify(r.issues));
    expect(checkRecordAgainstTemplate(r.value, own(ISAAR_CPF_AGENT_PRESET))).toEqual([]);
    const bad = checkRecordAgainstTemplate(
      { ...r.value, fields: { description_status: "done" } },
      own(ISAAR_CPF_AGENT_PRESET),
    );
    expect(bad.map((i) => i.path.join(".")).sort()).toEqual([
      "fields.dates_of_existence",
      "fields.description_status",
    ]);
  });
});

describe("newspaper presets (T-118, D-444)", () => {
  it("are both for archival units, found by key", () => {
    expect(NEWSPAPER_TITLE_PRESET.appliesTo).toEqual(["archival_unit"]);
    expect(NEWSPAPER_ISSUE_PRESET.appliesTo).toEqual(["archival_unit"]);
    expect(standardPreset("newspaper-title")).toBe(NEWSPAPER_TITLE_PRESET);
    expect(standardPreset("newspaper-issue")).toBe(NEWSPAPER_ISSUE_PRESET);
  });

  it("an issue's date is a required, public, sortable date (what the title's page lists by)", () => {
    const f = fieldOf(NEWSPAPER_ISSUE_PRESET, NEWSPAPER_ISSUE_DATE_FIELD);
    expect(f).toMatchObject({ kind: "date", required: true, visibility: "public", sortable: true });
  });

  it("only the staff notes are staff-only", () => {
    for (const preset of [NEWSPAPER_TITLE_PRESET, NEWSPAPER_ISSUE_PRESET]) {
      expect(preset.fields.filter((f) => f.visibility === "staff").map((f) => f.key)).toEqual([
        "staff_notes",
      ]);
    }
  });

  it("an issue checks against its template with a day as its date, and not without one", () => {
    const template = own(NEWSPAPER_ISSUE_PRESET);
    const rights = { [RIGHTS_FIELD_KEY]: { uri: "http://rightsstatements.org/vocab/NoC-US/1.0/" } };
    const good = record(
      "archival_unit",
      { [NEWSPAPER_ISSUE_DATE_FIELD]: "1925-03-14", volume: "Vol. 12", ...rights },
      "newspaper-issue",
    );
    expect(checkRecordAgainstTemplate(good, template)).toEqual([]);
    const undated = record("archival_unit", { volume: "Vol. 12", ...rights }, "newspaper-issue");
    expect(checkRecordAgainstTemplate(undated, template).map((i) => i.code)).toContain("required");
  });
});

describe("the dictionary entry (T-175, D-556)", () => {
  it("is an archival unit's form, with a language and a word's own fields", () => {
    expect(DICTIONARY_ENTRY_PRESET.appliesTo).toEqual(["archival_unit"]);
    expect(DICTIONARY_ENTRY_PRESET.fields.map((f) => f.key)).toEqual([
      "language",
      "variants",
      "pronunciation",
      "part_of_speech",
      "translations",
      "definition",
      "examples",
      "speakers",
      "recordings",
      "appears_in",
      "related_words",
      "sources",
      "staff_notes",
      RIGHTS_FIELD_KEY,
    ]);
    const field = (key: string) => DICTIONARY_ENTRY_PRESET.fields.find((f) => f.key === key);
    expect(field("language")).toMatchObject({ kind: "controlled_term", required: true });
    expect(field("speakers")).toMatchObject({ kind: "record_link", recordKinds: ["agent"] });
    expect(field("recordings")).toMatchObject({ recordKinds: ["digital_asset"] });
    expect(field("part_of_speech")?.options).toBe(PARTS_OF_SPEECH);
    // Where a word comes from can name living speakers: staff only to begin with.
    expect(
      DICTIONARY_ENTRY_PRESET.fields.filter((f) => f.visibility === "staff").map((f) => f.key),
    ).toEqual(["sources", "staff_notes"]);
  });

  it("checks a word against its template, and asks for its language", () => {
    const template = own(DICTIONARY_ENTRY_PRESET);
    const rights = { [RIGHTS_FIELD_KEY]: { uri: "http://rightsstatements.org/vocab/InC/1.0/" } };
    const good = record(
      "archival_unit",
      {
        language: { label: "German" },
        variants: ["Grossmutter"],
        part_of_speech: "noun",
        translations: ["English: grandmother"],
        definition: "The mother of one's father or mother.",
        examples: [
          "Meine Großmutter kam 1882 nach Galveston. (My grandmother came to Galveston in 1882.)",
        ],
        ...rights,
      },
      "dictionary-entry",
    );
    expect(checkRecordAgainstTemplate(good, template)).toEqual([]);
    const noLanguage = record(
      "archival_unit",
      { part_of_speech: "noun", ...rights },
      "dictionary-entry",
    );
    expect(checkRecordAgainstTemplate(noLanguage, template).map((i) => i.code)).toContain(
      "required",
    );
    const badPart = record(
      "archival_unit",
      { language: { label: "Czech" }, part_of_speech: "gerund", ...rights },
      "dictionary-entry",
    );
    expect(checkRecordAgainstTemplate(badPart, template)).not.toEqual([]);
  });
});

describe("the ISDF function preset (S-490, D-633)", () => {
  const preset = standardPreset("isdf-function");
  it("is for event records, cites ISDF by element number, and keeps the control area staff only", () => {
    expect(preset?.appliesTo).toEqual(["event"]);
    const byKey = new Map(preset?.fields.map((f) => [f.key, f]));
    expect(byKey.get("function_type")?.standards?.[0]).toEqual({
      standard: "isdf",
      element: "5.1.1 Type",
    });
    expect(byKey.get("carried_out_by")?.recordKinds).toEqual(["agent"]);
    expect(byKey.get("broader_functions")?.recordKinds).toEqual(["event"]);
    for (const f of preset?.fields ?? []) {
      const element = f.standards?.find((s) => s.standard === "isdf")?.element ?? "";
      if (element.startsWith("5.4.")) expect(f.visibility, f.key).toBe("staff");
    }
  });

  it("makes an organization's template, with its Dublin Core mapping", () => {
    const org = newOrganizationId();
    const template = templateFromPreset(preset, org);
    expect(template.ok).toBe(true);
    if (!template.ok) return;
    expect(mappingFromPreset(presetDublinCoreMapping("isdf-function"), template.value).ok).toBe(
      true,
    );
  });
});

describe("a place's dates and certainty fields (T-210e)", () => {
  const organizationId = newOrganizationId();
  const place = (fields: readonly object[]) =>
    ({
      key: "place",
      label: "Place",
      organizationId,
      appliesTo: ["place"],
      fields,
    }) as unknown as FieldTemplate;
  const plain = (key: string, visibility: string) => ({
    key,
    label: key,
    kind: "text",
    required: false,
    repeatable: false,
    visibility,
    inherited: false,
  });

  it("are in the Place preset, with no Dublin Core term, so nothing of them is public", () => {
    const keys = PLACE_HISTORY_FIELDS.map((f) => f.key);
    expect(keys).toContain(PLACE_CERTAINTY_KEY);
    expect(PLACE_PRESET.fields.map((f) => f.key)).toEqual(expect.arrayContaining(keys));
    const preset = presetDublinCoreMapping(PLACE_PRESET.key)?.entries.map((e) => e.field);
    for (const key of keys) expect(preset).not.toContain(key);
  });

  it("go after a template's public fields and its staff ones, leaving its own alone", () => {
    const before = place([plain("moved", "public"), plain("notes", "staff")]);
    const { template, added } = withPlaceHistoryFields(before, new Set(["closed"]));
    expect(added).not.toContain("moved");
    expect(added).not.toContain("closed");
    expect(template.fields[0]).toBe(before.fields[0]);
    expect(template.fields.map((f) => f.key)).toEqual([
      "moved",
      "opened",
      "standing",
      "notes",
      "move_notes",
      "date_source",
      PLACE_CERTAINTY_KEY,
    ]);
    expect(validateTemplate(template).ok).toBe(true);
    expect(withPlaceHistoryFields(template, new Set(["closed"])).added).toEqual([]);
  });
});
