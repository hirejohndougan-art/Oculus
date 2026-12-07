// Screens per role (T-155e, D-318): a template's simpler record forms, each
// for some roles and showing some fields, checked when the template is saved,
// and the one screen a person's roles choose.
import { describe, expect, it } from "vitest";
import {
  MAX_TEMPLATE_SCREENS,
  screenFor,
  validateTemplate,
  type FieldTemplate,
  type Validated,
} from "./index.js";
import { ORG, field } from "./public-output.fixtures.js";

function ok<T>(result: Validated<T>): T {
  if (!result.ok) throw new Error(JSON.stringify(result.issues));
  return result.value;
}

function codes(result: Validated<unknown>): string[] {
  return result.ok ? [] : result.issues.map((i) => i.code);
}

const FIELDS = [
  field({ key: "title", label: "Title", kind: "text", required: true }),
  field({ key: "description", label: "Description", kind: "long_text" }),
  field({ key: "condition_notes", label: "Condition notes", kind: "long_text" }),
];

function withScreens(screens: unknown): unknown {
  return {
    key: "objects",
    label: "Objects",
    organizationId: ORG,
    appliesTo: ["object"],
    fields: FIELDS,
    ...(screens === undefined ? {} : { screens }),
  };
}

const VOLUNTEERS = {
  key: "volunteers",
  label: "Volunteer entry",
  roles: ["scanner", "volunteer"],
  fields: ["title", "description"],
};

describe("template screens (T-155e)", () => {
  it("accepts a template with screens and keeps them", () => {
    const t = ok(validateTemplate(withScreens([VOLUNTEERS])));
    expect(t.screens).toEqual([VOLUNTEERS]);
    expect(Object.isFrozen(t.screens)).toBe(true);
  });

  it("accepts a template without screens, as before", () => {
    expect(validateTemplate(withScreens(undefined)).ok).toBe(true);
  });

  it("refuses a screen that leaves out a required field", () => {
    const result = validateTemplate(withScreens([{ ...VOLUNTEERS, fields: ["description"] }]));
    expect(codes(result)).toContain("missing_required");
  });

  it("refuses unknown and repeated fields", () => {
    expect(
      codes(validateTemplate(withScreens([{ ...VOLUNTEERS, fields: ["title", "nope"] }]))),
    ).toContain("unknown_field");
    expect(
      codes(validateTemplate(withScreens([{ ...VOLUNTEERS, fields: ["title", "title"] }]))),
    ).toContain("duplicate");
    expect(codes(validateTemplate(withScreens([{ ...VOLUNTEERS, fields: [] }])))).toContain(
      "required",
    );
  });

  it("refuses a role in two screens, and a role listed twice", () => {
    const second = { ...VOLUNTEERS, key: "scanning", roles: ["scanner"] };
    expect(codes(validateTemplate(withScreens([VOLUNTEERS, second])))).toContain(
      "role_in_two_screens",
    );
    expect(
      codes(validateTemplate(withScreens([{ ...VOLUNTEERS, roles: ["scanner", "scanner"] }]))),
    ).toContain("duplicate");
  });

  it("refuses bad keys, labels, roles and extra properties", () => {
    expect(codes(validateTemplate(withScreens([{ ...VOLUNTEERS, key: "Bad Key" }])))).toContain(
      "invalid_key",
    );
    expect(
      codes(validateTemplate(withScreens([VOLUNTEERS, { ...VOLUNTEERS, roles: ["other"] }]))),
    ).toContain("duplicate_key");
    expect(codes(validateTemplate(withScreens([{ ...VOLUNTEERS, label: "" }])))).toContain(
      "invalid_label",
    );
    for (const role of ["Site_Manager", "__proto__", "", 7, "a-b"]) {
      expect(codes(validateTemplate(withScreens([{ ...VOLUNTEERS, roles: [role] }])))).toContain(
        "invalid_role",
      );
    }
    expect(codes(validateTemplate(withScreens([{ ...VOLUNTEERS, roles: [] }])))).toContain(
      "required",
    );
    expect(codes(validateTemplate(withScreens([{ ...VOLUNTEERS, extra: 1 }])))).not.toEqual([]);
    expect(codes(validateTemplate(withScreens("screens")))).toContain("not_a_list");
    expect(codes(validateTemplate(withScreens([null])))).toContain("not_an_object");
  });

  it("caps the number of screens", () => {
    const many = Array.from({ length: MAX_TEMPLATE_SCREENS + 1 }, (_, i) => ({
      ...VOLUNTEERS,
      key: `s${String(i)}`,
      roles: [`r${"x".repeat(i + 1)}`],
    }));
    expect(codes(validateTemplate(withScreens(many)))).toContain("too_many");
    expect(validateTemplate(withScreens(many.slice(0, MAX_TEMPLATE_SCREENS))).ok).toBe(true);
  });
});

describe("screenFor (T-155e)", () => {
  const SCANNING = { key: "scanning", label: "Scanning", roles: ["intern"], fields: ["title"] };
  const t: FieldTemplate = ok(validateTemplate(withScreens([VOLUNTEERS, SCANNING])));

  it("chooses the screen listing every role the person holds", () => {
    expect(screenFor(t, ["scanner"])?.key).toBe("volunteers");
    expect(screenFor(t, ["scanner", "volunteer"])?.key).toBe("volunteers");
    expect(screenFor(t, ["intern"])?.key).toBe("scanning");
  });

  it("gives the full form for any role no screen lists, roles of two screens, or no roles", () => {
    expect(screenFor(t, ["scanner", "cataloger"])).toBeUndefined();
    expect(screenFor(t, ["scanner", "intern"])).toBeUndefined();
    expect(screenFor(t, [])).toBeUndefined();
    const plain = ok(validateTemplate(withScreens(undefined)));
    expect(screenFor(plain, ["scanner"])).toBeUndefined();
  });
});
