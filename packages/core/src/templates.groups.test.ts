// Repeating groups of fields (T-155d1, D-318): a `group` field's subfields
// in the template, its values checked part by part, and public output
// writing one value as "Label: value; Label: value".
import { describe, expect, it } from "vitest";
import {
  checkRecordAgainstTemplate,
  effectiveRecord,
  findingAidFromUnits,
  publicOutput,
  publicView,
  templateChanges,
  validateTemplate,
  type FieldDefinition,
  type Validated,
} from "./index.js";
import {
  CHECKERS,
  CNE,
  ORG,
  accessionsFor,
  field,
  nowOf,
  record,
  template,
} from "./public-output.fixtures.js";
import { registryOf } from "./template-registry.fixtures.js";

function ok<T>(result: Validated<T>): T {
  if (!result.ok) throw new Error(JSON.stringify(result.issues));
  return result.value;
}

const MEASUREMENT: FieldDefinition = field({
  key: "measurements",
  label: "Measurements",
  kind: "group",
  repeatable: true,
  subfields: [
    {
      key: "dimension",
      label: "Dimension",
      kind: "list",
      required: true,
      options: [
        { value: "height", label: "Height" },
        { value: "width", label: "Width" },
      ],
    },
    { key: "value", label: "Value", kind: "text", required: true, maxLength: 20 },
    { key: "note", label: "Note", kind: "long_text" },
  ],
});
const TPL = template([field({ key: "rights", kind: "rights" }), MEASUREMENT], "groups");

describe("a group field in a template", () => {
  it("is accepted with plain subfields", () => {
    expect(ok(validateTemplate(TPL)).fields[1]?.subfields?.length).toBe(3);
  });

  it("refuses bad subfields", () => {
    const codes = (subfields: unknown) => {
      const r = validateTemplate(
        template([
          field({ key: "rights", kind: "rights" }),
          { ...MEASUREMENT, subfields } as never,
        ]),
      );
      return r.ok ? [] : r.issues.map((i) => i.code);
    };
    expect(codes([])).toEqual(["invalid_subfields"]);
    expect(codes([{ key: "a", label: "A", kind: "record_link" }])).toEqual(["invalid_kind"]);
    expect(codes([{ key: "a", label: "A", kind: "group" }])).toEqual(["invalid_kind"]);
    expect(
      codes([
        { key: "a", label: "A", kind: "text" },
        { key: "a", label: "B", kind: "text" },
      ]),
    ).toEqual(["duplicate_key"]);
    expect(codes([{ key: "a", label: "A", kind: "list" }])).toEqual(["required"]);
    expect(codes([{ key: "a", label: "A", kind: "text", secret: true }])).toEqual([
      "unknown_property",
    ]);
    const onText = validateTemplate(
      template([
        field({ key: "rights", kind: "rights" }),
        field({
          key: "t",
          kind: "text",
          subfields: [{ key: "a", label: "A", kind: "text" }],
        } as never),
      ]),
    );
    expect(onText.ok ? [] : onText.issues.map((i) => i.code)).toEqual(["not_for_kind"]);
  });
});

describe("a group's values", () => {
  const withValues = (measurements: unknown) => ({
    ...record("object", "Invented chair", { rights: { uri: CNE }, measurements } as never),
    templateKey: "groups",
  });
  const codes = (measurements: unknown) =>
    checkRecordAgainstTemplate(withValues(measurements), TPL, { checkers: CHECKERS }).map(
      (i) => i.code,
    );

  it("are checked part by part", () => {
    expect(codes([{ dimension: "height", value: "30 in" }])).toEqual([]);
    expect(codes([{ dimension: "depth", value: "3" }])).toEqual(["not_an_option"]);
    expect(codes([{ dimension: "height" }])).toEqual(["required"]);
    expect(codes([{ dimension: "height", value: "x".repeat(21) }])).toEqual(["invalid_text"]);
    expect(codes([{ dimension: "height", value: "3", colour: "red" }])).toEqual([
      "unknown_property",
    ]);
    expect(codes([{}])).toEqual(["required", "required", "empty_group"]);
  });

  it("are written to public output as one line each", () => {
    const r = withValues([
      { dimension: "height", value: "30 in", note: "Without the base." },
      { dimension: "width", value: "18 in" },
    ]);
    const effective = ok(effectiveRecord(r.id, [r], registryOf(TPL), { checkers: CHECKERS }));
    const view = publicView(effective);
    if (view === undefined) throw new Error("no view");
    const o = ok(
      publicOutput(
        view,
        {
          organizationId: ORG,
          template: "groups",
          entries: [
            { field: "rights", term: "rights" },
            { field: "measurements", term: "extent" },
          ],
        },
        {
          ...nowOf(view),
          baseUrl: "https://example.org/",
          accessions: accessionsFor(view),
          published: [r.id],
          checkers: CHECKERS,
        },
      ),
    );
    expect(o.dublinCore.extent).toEqual([
      "Dimension: Height; Value: 30 in; Note: Without the base.",
      "Dimension: Width; Value: 18 in",
    ]);
  });

  it("are written to a staff finding aid as one line each", () => {
    const made = ok(
      findingAidFromUnits(
        r0,
        [
          {
            id: r0,
            level: "fonds",
            title: "Invented papers",
            fields: [
              {
                key: "measurements",
                label: "Measurements",
                kind: "group",
                value: [{ dimension: "width", value: "18 in" }],
                staffOnly: false,
                subfields: MEASUREMENT.subfields ?? [],
              },
            ],
          },
        ],
        { audience: "staff" },
      ),
    );
    expect(JSON.stringify(made.findingAid)).toContain("Dimension: Width; Value: 18 in");
  });
});

const r0 = "11111111-1111-4111-8111-111111111111" as never;

describe("changing a group's parts (T-155d1)", () => {
  it("asks first when stored values may stop fitting", () => {
    const narrowed = {
      ...TPL,
      fields: TPL.fields.map((f) =>
        f.key === "measurements"
          ? {
              ...f,
              subfields: (f.subfields ?? []).map((sub) =>
                sub.key === "dimension" ? { ...sub, options: sub.options?.slice(0, 1) } : sub,
              ),
            }
          : f,
      ),
    };
    const changes = ok(templateChanges(TPL, narrowed));
    expect(changes.changes.map((c) => c.code)).toContain("kind_changed");
    expect(changes.needsConfirmation).toBe(true);
    const widened = {
      ...TPL,
      fields: TPL.fields.map((f) =>
        f.key === "measurements"
          ? {
              ...f,
              subfields: [
                ...(f.subfields ?? []),
                { key: "unit", label: "Unit", kind: "text" as const },
              ],
            }
          : f,
      ),
    };
    expect(ok(templateChanges(TPL, widened)).changes.map((c) => c.code)).not.toContain(
      "kind_changed",
    );
  });
});
