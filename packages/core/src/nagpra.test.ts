// The NAGPRA mark (T-171b1, D-602): its categories and checks, and the
// NAGPRA permissions held by no built-in role. Everything here is invented.
import { describe, expect, it } from "vitest";
import {
  NAGPRA_PERMISSIONS,
  ROLE_PERMISSIONS,
  newOrganizationId,
  validateCustomRole,
} from "./index.js";
import { NAGPRA_CATEGORIES, validateNagpraMark } from "./nagpra.js";

const codes = (r: { ok: boolean; issues?: readonly { code: string }[] }) =>
  r.ok ? [] : (r.issues ?? []).map((i) => i.code);

describe("validateNagpraMark", () => {
  it("takes a category with an optional note and handling, trimmed", () => {
    expect(NAGPRA_CATEGORIES).toHaveLength(6);
    const r = validateNagpraMark({ category: "human_remains", handling: "  Keep\r\ncovered. " });
    expect(r).toEqual({
      ok: true,
      value: { category: "human_remains", note: "", handling: "Keep\ncovered." },
    });
  });

  it("refuses an unknown category, field, control characters and long text", () => {
    expect(codes(validateNagpraMark({ category: "pottery" }))).toEqual(["invalid_category"]);
    expect(codes(validateNagpraMark({ category: "undetermined", x: 1 }))).toEqual([
      "unknown_field",
    ]);
    expect(codes(validateNagpraMark({ category: "undetermined", note: "a\u0007" }))).toEqual([
      "invalid_text",
    ]);
    expect(
      codes(validateNagpraMark({ category: "undetermined", handling: "x".repeat(4001) })),
    ).toEqual(["too_long"]);
    expect(codes(validateNagpraMark(null))).toEqual(["invalid_mark"]);
  });
});

describe("the NAGPRA permissions", () => {
  it("are held by no built-in role", () => {
    for (const permissions of Object.values(ROLE_PERMISSIONS)) {
      expect(permissions.some((p) => NAGPRA_PERMISSIONS.has(p))).toBe(false);
    }
  });

  it("are a custom role's, editing only with seeing", () => {
    const role = (permissions: string[]) =>
      validateCustomRole({
        organizationId: newOrganizationId(),
        key: "nagpra_officer",
        label: "NAGPRA officer",
        permissions,
      });
    expect(role(["records.view", "nagpra.view", "nagpra.edit"]).ok).toBe(true);
    expect(codes(role(["records.view", "nagpra.edit"]))).toEqual(["view_permission_required"]);
  });
});
