// S-183 (D-281): Omeka details in staff notes, planned into public fields.
// The attack cases: nothing but the named lines leaves the staff notes, a
// staff-only field never receives a value, and odd input never throws.
import { describe, expect, it } from "vitest";
import {
  OMEKA_DETAIL_FIELDS,
  findOmekaDetailLines,
  omekaDetailFieldDefinition,
  omekaDetailFieldNamed,
  planOmekaDetails,
  type OmekaDetailField,
} from "./omeka-details.js";
import { newOrganizationId } from "./organizations.js";
import { validateTemplate, type FieldDefinition, type FieldTemplate } from "./templates.js";
import type { JsonValue } from "./plain-data.js";

const ORG = newOrganizationId();
function detail(key: string): OmekaDetailField {
  const found = OMEKA_DETAIL_FIELDS.find((f) => f.key === key);
  if (found === undefined) throw new Error(key);
  return found;
}
const IDENTIFIER = omekaDetailFieldDefinition(detail("identifier"));

function field(
  key: string,
  kind: FieldDefinition["kind"],
  visibility: "public" | "staff",
  repeatable = false,
): FieldDefinition {
  return { key, label: key, kind, visibility, repeatable, required: false, inherited: false };
}

const BASE: FieldDefinition[] = [
  field("description", "long_text", "public"),
  field("subject", "text", "public", true),
  field("location", "text", "staff"),
  field("staff_notes", "long_text", "staff"),
];

function template(
  extra: FieldDefinition[] = OMEKA_DETAIL_FIELDS.map(omekaDetailFieldDefinition),
): FieldTemplate {
  const t = {
    key: "item",
    organizationId: ORG,
    label: "Item",
    appliesTo: ["object", "archival_unit", "digital_asset"],
    fields: [...BASE, ...extra],
  };
  const valid = validateTemplate(t);
  if (!valid.ok) throw new Error(JSON.stringify(valid.issues));
  return valid.value;
}

const NOTES = [
  "Copied from Omeka item #979 on 2026-12-04.",
  "Identifier: DS24C41N0116",
  "dcterms:type: Still Image",
  "Format: Photograph",
  "Language: English",
  "- Publisher: Dickinson Historical Society",
  "Spatial Coverage: Dickinson; League City",
  "Temporal: 1940s",
  "Rights: Free Use",
  "Rights holder (dcterms:rightsHolder): Dickinson Historical Society",
  "LCSH: http://id.loc.gov/authorities/subjects/sh85110434 | https://id.loc.gov/authorities/subjects/sh85053123",
  "Donor asked not to be named; call before lending.",
].join("\n");

describe("the detail fields", () => {
  it("are public, repeatable and carry their Dublin Core term", () => {
    const t = template();
    for (const f of OMEKA_DETAIL_FIELDS) {
      const def = t.fields.find((x) => x.key === f.key);
      expect(def?.visibility).toBe("public");
      expect(def?.repeatable).toBe(true);
      expect(def?.standards?.[0]).toMatchObject({ standard: "dcterms", element: f.term });
    }
  });

  it("read the labels a note may use, and not others", () => {
    expect(omekaDetailFieldNamed("Identifier")?.key).toBe("identifier");
    expect(omekaDetailFieldNamed("dcterms:identifier")?.key).toBe("identifier");
    expect(omekaDetailFieldNamed("Omeka identifier")?.key).toBe("identifier");
    expect(omekaDetailFieldNamed("Spatial coverage")?.key).toBe("spatial");
    expect(omekaDetailFieldNamed("Rights_Holder")?.key).toBe("rights_holder");
    expect(omekaDetailFieldNamed("Subject (LCSH)")?.key).toBe("subject_uri");
    expect(omekaDetailFieldNamed("Rights")).toBeUndefined();
    expect(omekaDetailFieldNamed("Omeka ID")).toBeUndefined();
    expect(omekaDetailFieldNamed("Subject")).toBeUndefined();
    expect(omekaDetailFieldNamed("Description")).toBeUndefined();
    expect(omekaDetailFieldNamed("constructor")).toBeUndefined();
    expect(omekaDetailFieldNamed("__proto__")).toBeUndefined();
  });
});

describe("planOmekaDetails", () => {
  it("moves each named line and keeps every other line word for word", () => {
    const plan = planOmekaDetails(
      { description: "A photo.", staff_notes: NOTES },
      template(),
      "staff_notes",
    );
    expect(plan.changed).toBe(true);
    expect(plan.fields.identifier).toEqual(["DS24C41N0116"]);
    expect(plan.fields.resource_type).toEqual(["Still Image"]);
    expect(plan.fields.format).toEqual(["Photograph"]);
    expect(plan.fields.language).toEqual(["English"]);
    expect(plan.fields.publisher).toEqual(["Dickinson Historical Society"]);
    expect(plan.fields.spatial).toEqual(["Dickinson", "League City"]);
    expect(plan.fields.temporal).toEqual(["1940s"]);
    expect(plan.fields.rights_holder).toEqual(["Dickinson Historical Society"]);
    expect(plan.fields.subject_uri).toEqual([
      { url: "http://id.loc.gov/authorities/subjects/sh85110434" },
      { url: "https://id.loc.gov/authorities/subjects/sh85053123" },
    ]);
    expect(plan.fields.staff_notes).toBe(
      [
        "Copied from Omeka item #979 on 2026-12-04.",
        "Rights: Free Use",
        "Donor asked not to be named; call before lending.",
      ].join("\n"),
    );
    expect(plan.fields.description).toBe("A photo.");
    expect(plan.kept).toEqual([]);
    // Nothing from a kept line reached any other field.
    const outside = JSON.stringify(
      Object.entries(plan.fields).filter(([k]) => k !== "staff_notes"),
    );
    expect(outside).not.toMatch(/Donor|Free Use|Copied from/);
  });

  it("keeps a subject heading's label with its address", () => {
    const plan = planOmekaDetails(
      {
        staff_notes:
          "Subject (LCSH): Railroads -- Texas <http://id.loc.gov/authorities/subjects/sh2008110963>",
      },
      template(),
      "staff_notes",
    );
    expect(plan.fields.subject_uri).toEqual([
      { url: "http://id.loc.gov/authorities/subjects/sh2008110963", label: "Railroads -- Texas" },
    ]);
    expect(Object.hasOwn(plan.fields, "staff_notes")).toBe(false);
  });

  it("never writes into a staff-only field, and keeps the line", () => {
    const t = template([{ ...IDENTIFIER, visibility: "staff" }]);
    const plan = planOmekaDetails({ staff_notes: "Identifier: DS1\nSecret" }, t, "staff_notes");
    expect(plan.changed).toBe(false);
    expect(plan.fields.identifier).toBeUndefined();
    expect(plan.fields.staff_notes).toBe("Identifier: DS1\nSecret");
    expect(plan.kept).toEqual([{ line: 0, field: "identifier", reason: "not_public" }]);
  });

  it("keeps lines for fields the template lacks", () => {
    const plan = planOmekaDetails(
      { staff_notes: "Format: Photograph" },
      template([]),
      "staff_notes",
    );
    expect(plan.changed).toBe(false);
    expect(plan.kept).toEqual([{ line: 0, field: "format", reason: "no_field" }]);
  });

  it("only reads notes from a staff-only text field", () => {
    const t = template();
    expect(planOmekaDetails({ description: "Identifier: X" }, t, "description").changed).toBe(
      false,
    );
    expect(
      planOmekaDetails({ staff_notes: ["Identifier: X"] as JsonValue }, t, "staff_notes").changed,
    ).toBe(false);
    expect(planOmekaDetails({ staff_notes: "Identifier: X" }, t, "missing").changed).toBe(false);
  });

  it("keeps a line whose value doesn't fit, whole", () => {
    const long = "x".repeat(1001);
    const plan = planOmekaDetails(
      { staff_notes: `Identifier: ${long}\nLCSH: see the binder; http://id.loc.gov/x` },
      template(),
      "staff_notes",
    );
    expect(plan.changed).toBe(false);
    expect(plan.kept.map((k) => k.reason)).toEqual(["unreadable", "unreadable"]);
  });

  it("doesn't add a value twice, and still takes the line out", () => {
    const plan = planOmekaDetails(
      { identifier: ["DS1"], staff_notes: "Identifier: DS1\nOther" },
      template(),
      "staff_notes",
    );
    expect(plan.changed).toBe(true);
    expect(plan.fields.identifier).toEqual(["DS1"]);
    expect(plan.moves).toEqual([]);
    expect(plan.fields.staff_notes).toBe("Other");
  });

  it("fills a one-value field only when empty or equal", () => {
    const one = template([{ ...IDENTIFIER, repeatable: false }]);
    expect(
      planOmekaDetails({ staff_notes: "Identifier: A" }, one, "staff_notes").fields.identifier,
    ).toBe("A");
    const other = planOmekaDetails(
      { identifier: "B", staff_notes: "Identifier: A" },
      one,
      "staff_notes",
    );
    expect(other.changed).toBe(false);
    expect(other.kept[0]?.reason).toBe("has_value");
    const two = planOmekaDetails({ staff_notes: "Identifier: A; B" }, one, "staff_notes");
    expect(two.kept[0]?.reason).toBe("one_value");
  });

  it("finds nothing in ordinary prose and never throws", () => {
    expect(findOmekaDetailLines("The type of the photo is unclear: maybe a print.")).toEqual([]);
    expect(findOmekaDetailLines("")).toEqual([]);
    const weird = { staff_notes: "Identifier:\nFormat:   \nLanguage: ;;" };
    expect(planOmekaDetails(weird, template(), "staff_notes").changed).toBe(false);
    expect(() => planOmekaDetails(null as never, template(), "staff_notes")).not.toThrow();
  });

  it("refuses control characters through the template's own check", () => {
    const plan = planOmekaDetails({ staff_notes: "Format: a\u0000b" }, template(), "staff_notes");
    expect(plan.changed).toBe(false);
  });

  it("never moves a bracketed label that isn't a term's name, or a line with another label on it", () => {
    expect(omekaDetailFieldNamed("Identifier (internal, do not publish)")).toBeUndefined();
    expect(omekaDetailFieldNamed("Rights holder (dcterms:rightsHolder)")?.key).toBe(
      "rights_holder",
    );
    const plan = planOmekaDetails(
      {
        staff_notes:
          "Identifier (internal, do not publish): X1\nIdentifier: DS24 Rights: In Copyright\nFormat: Photograph",
      },
      template(),
      "staff_notes",
    );
    expect(plan.fields.identifier).toBeUndefined();
    expect(plan.fields.format).toEqual(["Photograph"]);
    expect(plan.fields.staff_notes).toBe(
      "Identifier (internal, do not publish): X1\nIdentifier: DS24 Rights: In Copyright",
    );
  });

  it("never replaces a single value stored where a list belongs", () => {
    const plan = planOmekaDetails(
      { format: "Print", staff_notes: "Format: Photograph" },
      template(),
      "staff_notes",
    );
    expect(plan.changed).toBe(false);
    expect(plan.kept[0]?.reason).toBe("has_value");
  });

  it("reads hostile notes in linear time", () => {
    const hostile = [
      " ".repeat(100_000) + "(",
      "Identifier:" + " ".repeat(90_000) + "x",
      "LCSH: " + " ".repeat(50_000) + ";",
      "(".repeat(50_000),
      "a".repeat(99_000) + ":",
    ];
    const started = Date.now();
    for (const notes of hostile)
      planOmekaDetails({ staff_notes: notes }, template(), "staff_notes");
    expect(Date.now() - started).toBeLessThan(1000);
  });

  it("keeps remarks in a value, and the rest of the note exactly as it was", () => {
    const plan = planOmekaDetails(
      {
        staff_notes: [
          "Identifier: DS24C41N0116 (internal, do not publish)",
          "Publisher: Acme Note:donor wants anonymity",
          "Spatial: Dickinson; League City",
          "  indented line with trailing spaces   ",
          "",
          "",
          "",
          "last",
        ].join("\r\n"),
      },
      template(),
      "staff_notes",
    );
    expect(plan.fields.identifier).toBeUndefined();
    expect(plan.fields.publisher).toBeUndefined();
    expect(plan.fields.spatial).toEqual(["Dickinson", "League City"]);
    expect(plan.fields.staff_notes).toBe(
      [
        "Identifier: DS24C41N0116 (internal, do not publish)",
        "Publisher: Acme Note:donor wants anonymity",
        "  indented line with trailing spaces   ",
        "",
        "",
        "",
        "last",
      ].join("\r\n"),
    );
  });

  it("tidies a hostile note in linear time", () => {
    const started = Date.now();
    planOmekaDetails(
      { staff_notes: "Identifier: X\n" + " ".repeat(99_000) + "x" },
      template(),
      "staff_notes",
    );
    planOmekaDetails(
      { staff_notes: "Format: P\n" + "\n".repeat(99_000) },
      template(),
      "staff_notes",
    );
    expect(Date.now() - started).toBeLessThan(1000);
  });
});
