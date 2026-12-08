// S-371b (D-371): the starter item template's record-link fields.
import { describe, expect, it } from "vitest";
import {
  STARTER_LINK_FIELDS,
  STARTER_LINK_TERMS,
  fittingStarterLinks,
  withStarterLinkFields,
} from "./presets.js";
import { validateTemplate, type FieldDefinition, type FieldTemplate } from "./templates.js";
import { newOrganizationId } from "./organizations.js";

const ORG = newOrganizationId();

function field(
  key: string,
  kind: FieldDefinition["kind"],
  visibility: FieldDefinition["visibility"],
  extra: Partial<FieldDefinition> = {},
): FieldDefinition {
  return {
    key,
    label: key,
    kind,
    required: false,
    repeatable: false,
    inherited: false,
    visibility,
    ...extra,
  };
}

function template(fields: FieldDefinition[]): FieldTemplate {
  const r = validateTemplate({
    key: "item",
    organizationId: ORG,
    label: "Item",
    appliesTo: ["object", "archival_unit", "digital_asset"],
    fields,
  });
  if (!r.ok) throw new Error(JSON.stringify(r.issues));
  return r.value;
}

const OLD = [
  field("description", "long_text", "public"),
  field("rights", "rights", "public"),
  field("creator", "text", "public", { repeatable: true }),
  field("location", "text", "staff"),
  field("staff_notes", "long_text", "staff"),
];

describe("the starter link fields", () => {
  it("are public, repeatable record links to agents, places and items, each with a DC term", () => {
    expect(STARTER_LINK_FIELDS.map((f) => [f.key, f.recordKinds])).toEqual([
      ["creator_agent", ["agent"]],
      ["place_link", ["place"]],
      ["related_items", ["object", "archival_unit", "digital_asset"]],
    ]);
    for (const f of STARTER_LINK_FIELDS) {
      expect(f).toMatchObject({ kind: "record_link", visibility: "public", repeatable: true });
      expect(f.help).toMatch(/only while/);
    }
    expect([...STARTER_LINK_TERMS]).toEqual([
      ["creator_agent", "creator"],
      ["place_link", "spatial"],
      ["related_items", "relation"],
    ]);
  });

  it("are added after the last public field, keeping every other field as it was", () => {
    const before = template(OLD);
    const after = withStarterLinkFields(before);
    expect(after.added).toEqual(["creator_agent", "place_link", "related_items"]);
    expect(after.inTheWay).toEqual([]);
    expect(after.template.fields.map((f) => f.key)).toEqual([
      "description",
      "rights",
      "creator",
      "creator_agent",
      "place_link",
      "related_items",
      "location",
      "staff_notes",
    ]);
    for (const f of before.fields) {
      expect(after.template.fields.find((x) => x.key === f.key)).toEqual(f);
    }
    expect(validateTemplate(after.template).ok).toBe(true);
    expect(fittingStarterLinks(after.template)).toEqual([
      "creator_agent",
      "place_link",
      "related_items",
    ]);
  });

  it("skips the keys it is told to (values still held under them)", () => {
    const after = withStarterLinkFields(template(OLD), new Set(["related_items"]));
    expect(after.added).toEqual(["creator_agent", "place_link"]);
  });

  it("adds nothing the second time", () => {
    const once = withStarterLinkFields(template(OLD)).template;
    const twice = withStarterLinkFields(once);
    expect(twice.added).toEqual([]);
    expect(twice.template.fields).toEqual(once.fields);
  });

  it("leaves a field of the same key in another form alone, and never maps it", () => {
    const before = template([
      ...OLD,
      field("place_link", "text", "public", { repeatable: true }),
      field("creator_agent", "record_link", "staff", { repeatable: true, recordKinds: ["agent"] }),
      field("related_items", "record_link", "public", {
        repeatable: true,
        recordKinds: ["object", "event"],
      }),
    ]);
    const after = withStarterLinkFields(before);
    expect(after.added).toEqual([]);
    expect(after.inTheWay).toEqual(["creator_agent", "place_link", "related_items"]);
    expect(after.template.fields).toEqual(before.fields);
    expect(fittingStarterLinks(after.template)).toEqual([]);
  });

  it("counts a public link field to fewer kinds as fitting", () => {
    const before = template([
      ...OLD,
      field("related_items", "record_link", "public", {
        repeatable: true,
        recordKinds: ["object"],
      }),
    ]);
    expect(withStarterLinkFields(before).inTheWay).toEqual([]);
    expect(fittingStarterLinks(before)).toEqual(["related_items"]);
  });
});
