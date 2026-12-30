import { describe, expect, it } from "vitest";
import {
  applicableFieldDisplay,
  EMPTY_FIELD_DISPLAY,
  fieldDisplayIssues,
  hiddenFieldsFor,
  MAX_FIELD_DISPLAY_TEMPLATES,
  MAX_HIDDEN_FIELDS,
  validateSiteFieldDisplay,
  withoutHiddenFields,
  type SiteFieldDisplay,
} from "./site-field-display.js";
import type { FieldDefinition, FieldTemplate } from "./templates.js";
import type { OrganizationId } from "./organizations.js";

const ORG = "0b5e3c1a-7d2f-4a6b-8c9d-1e2f3a4b5c6d" as OrganizationId;

function field(key: string, visibility: "public" | "staff" = "public"): FieldDefinition {
  return {
    key,
    label: key,
    kind: "text",
    required: false,
    repeatable: false,
    visibility,
    inherited: false,
  };
}

const ITEM: FieldTemplate = {
  key: "item",
  organizationId: ORG,
  label: "Item",
  appliesTo: ["object"],
  fields: [field("description"), field("maker"), field("rights"), field("valuation", "staff")],
};
const PHOTO: FieldTemplate = {
  key: "photo",
  organizationId: ORG,
  label: "Photo",
  appliesTo: ["object"],
  fields: [field("photographer"), field("caption")],
};

function valid(input: unknown): SiteFieldDisplay {
  const result = validateSiteFieldDisplay(input);
  if (!result.ok) throw new Error(JSON.stringify(result.issues));
  return result.value;
}

function codes(input: unknown): string[] {
  const result = validateSiteFieldDisplay(input);
  return result.ok ? [] : result.issues.map((i) => i.code);
}

describe("validateSiteFieldDisplay", () => {
  it("accepts as many templates and fields as it says it does (S-1922)", () => {
    const each = MAX_HIDDEN_FIELDS / MAX_FIELD_DISPLAY_TEMPLATES;
    const fields = Array.from({ length: each }, (_, i) => `field_${String(i)}`);
    const hidden = Object.fromEntries(
      Array.from({ length: MAX_FIELD_DISPLAY_TEMPLATES }, (_, i) => [
        `template_${String(i)}`,
        fields,
      ]),
    );
    expect(codes({ hidden })).toEqual([]);
  });

  it("accepts a document and returns it sorted, empty lists left out, frozen", () => {
    const out = valid({
      hidden: { photo: ["photographer"], item: ["maker", "description"], x: [] },
    });
    expect(out).toEqual({ hidden: { item: ["description", "maker"], photo: ["photographer"] } });
    expect(Object.keys(out.hidden)).toEqual(["item", "photo"]);
    expect(Object.isFrozen(out)).toBe(true);
    expect(Object.isFrozen(out.hidden)).toBe(true);
    expect(Object.isFrozen(out.hidden.item)).toBe(true);
  });

  it("reads an empty object, and no hidden, as nothing hidden", () => {
    expect(valid({})).toEqual(EMPTY_FIELD_DISPLAY);
    expect(valid({ hidden: {} })).toEqual(EMPTY_FIELD_DISPLAY);
  });

  it("refuses unknown keys, a non-object and lists that aren't lists of keys", () => {
    expect(codes({ hidden: {}, shown: { item: ["maker"] } })).toEqual(["unknown_key"]);
    expect(codes([])).toEqual(["not_an_object"]);
    expect(codes("x")).toEqual(["not_an_object"]);
    expect(codes({ hidden: [] })).toEqual(["not_an_object"]);
    expect(codes({ hidden: { item: "maker" } })).toEqual(["not_a_list"]);
    expect(codes({ hidden: { item: [1] } })).toEqual(["invalid_field"]);
    expect(codes({ hidden: { item: ["Has Space"] } })).toEqual(["invalid_field"]);
    expect(codes({ hidden: { "Not A Key": ["maker"] } })).toEqual(["invalid_template"]);
  });

  it("refuses a field named twice", () => {
    expect(codes({ hidden: { item: ["maker", "maker"] } })).toEqual(["duplicate_field"]);
  });

  it("refuses prototype keys rather than reading them", () => {
    const bad = JSON.parse('{"hidden":{"__proto__":["maker"]}}') as unknown;
    expect(validateSiteFieldDisplay(bad).ok).toBe(false);
  });

  it("refuses more templates or fields than the limits", () => {
    const many: Record<string, string[]> = {};
    for (let i = 0; i <= MAX_FIELD_DISPLAY_TEMPLATES; i++) many[`t${String(i)}`] = ["a"];
    expect(validateSiteFieldDisplay({ hidden: many }).ok).toBe(false);
    const wide: Record<string, string[]> = {};
    for (let t = 0; t < 11; t++) {
      wide[`t${String(t)}`] = Array.from(
        { length: Math.ceil(MAX_HIDDEN_FIELDS / 10) },
        (_, i) => `f${String(i)}`,
      );
    }
    expect(validateSiteFieldDisplay({ hidden: wide }).ok).toBe(false);
  });

  it("never throws, whatever it is given", () => {
    const hostile = new Proxy(
      {},
      {
        ownKeys() {
          throw new Error("boom");
        },
      },
    );
    expect(() => validateSiteFieldDisplay(hostile)).not.toThrow();
    expect(validateSiteFieldDisplay(hostile).ok).toBe(false);
  });
});

describe("fieldDisplayIssues (a save)", () => {
  it("accepts public fields of the organization's templates", () => {
    expect(
      fieldDisplayIssues(valid({ hidden: { item: ["maker"], photo: ["caption"] } }), [ITEM, PHOTO]),
    ).toEqual([]);
  });

  it("refuses a template that isn't the organization's, and a field it lacks", () => {
    const issues = fieldDisplayIssues(valid({ hidden: { other: ["maker"], item: ["nope"] } }), [
      ITEM,
    ]);
    expect(issues.map((i) => [i.path, i.code])).toEqual([
      [["hidden", "item", 0], "unknown_field"],
      [["hidden", "other"], "unknown_template"],
    ]);
  });

  it("refuses a staff field: the toggle can't show it, so there is nothing to hide (D-026)", () => {
    const issues = fieldDisplayIssues(valid({ hidden: { item: ["valuation"] } }), [ITEM]);
    expect(issues.map((i) => i.code)).toEqual(["staff_field"]);
  });

  it("refuses hiding the rights statement", () => {
    const issues = fieldDisplayIssues(valid({ hidden: { item: ["rights"] } }), [ITEM]);
    expect(issues.map((i) => i.code)).toEqual(["rights_always_shown"]);
  });
});

describe("applicableFieldDisplay (publishing)", () => {
  it("keeps what applies and drops what no longer does", () => {
    const display = valid({
      hidden: { item: ["maker", "valuation", "rights", "gone"], photo: ["caption"], old: ["x"] },
    });
    expect(applicableFieldDisplay(display, [ITEM])).toEqual({ hidden: { item: ["maker"] } });
    expect(applicableFieldDisplay(display, [])).toEqual(EMPTY_FIELD_DISPLAY);
  });
});

describe("hiddenFieldsFor", () => {
  it("gives a template's hidden fields, or none", () => {
    const display = valid({ hidden: { item: ["maker"] } });
    expect(hiddenFieldsFor(display, "item")).toEqual(["maker"]);
    expect(hiddenFieldsFor(display, "photo")).toEqual([]);
    expect(hiddenFieldsFor(display, "constructor")).toEqual([]);
    expect(hiddenFieldsFor(display, "toString")).toEqual([]);
  });
});

describe("withoutHiddenFields (T-082b)", () => {
  const mapping = {
    template: "item",
    organizationId: ORG,
    entries: [
      { field: "rights", term: "rights" },
      { field: "maker", term: "creator" },
      { field: "description", term: "description" },
      { field: "maker", term: "contributor" },
    ],
  };

  it("takes out every entry of a hidden field and nothing else", () => {
    expect(withoutHiddenFields(mapping, ["maker"])).toEqual({
      ...mapping,
      entries: [
        { field: "rights", term: "rights" },
        { field: "description", term: "description" },
      ],
    });
    // The mapping given is not changed.
    expect(mapping.entries).toHaveLength(4);
  });

  it("never takes out the rights entry", () => {
    expect(withoutHiddenFields(mapping, ["rights", "description"])).toEqual({
      ...mapping,
      entries: [
        { field: "rights", term: "rights" },
        { field: "maker", term: "creator" },
        { field: "maker", term: "contributor" },
      ],
    });
  });

  it("returns what it can't read as it is, for publicOutput's check to refuse", () => {
    expect(withoutHiddenFields(mapping, [])).toBe(mapping);
    for (const odd of [undefined, null, "x", [], { entries: "no" }, { template: "item" }]) {
      expect(withoutHiddenFields(odd, ["maker"])).toBe(odd);
    }
    const strange = { entries: [null, "maker", { field: "maker", term: "creator" }] };
    expect(withoutHiddenFields(strange, ["maker"])).toEqual({ entries: [null, "maker"] });
  });
});
