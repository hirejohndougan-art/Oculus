// Smart forms (T-194, D-612): fields shown only when another field passes a
// test, and fields that fill themselves. The rules are checked when the
// template is saved, worked out by the same functions everywhere, and
// enforced by the record check: a hidden field never takes a new value and
// is never required, a calculated field holds only what it works out, and
// a value kept in a hidden field is staff only in the effective record.
import { describe, expect, it } from "vitest";
import {
  calculatedValue,
  checkRecordAgainstTemplate,
  fillCalculatedFields,
  hiddenFields,
  validateTemplate,
  type FieldTemplate,
  type Validated,
} from "./index.js";
import { ORG, effectiveOf, field, record } from "./public-output.fixtures.js";

function ok<T>(result: Validated<T>): T {
  if (!result.ok) throw new Error(JSON.stringify(result.issues));
  return result.value;
}

function codes(result: Validated<unknown>): string[] {
  return result.ok ? [] : result.issues.map((i) => i.code);
}

const ACQUISITION = field({
  key: "acquisition",
  label: "Acquisition type",
  kind: "list",
  options: [
    { value: "gift", label: "Gift" },
    { value: "loan", label: "Loan" },
    { value: "purchase", label: "Purchase" },
  ],
});

function tpl(fields: readonly unknown[], key = "out"): unknown {
  return { key, label: "Objects", organizationId: ORG, appliesTo: ["object"], fields };
}

const SMART: FieldTemplate = ok(
  validateTemplate(
    tpl([
      field({ key: "rights", label: "Rights", kind: "rights" }),
      ACQUISITION,
      field({
        key: "loan_return",
        label: "Loan return date",
        kind: "date",
        required: true,
        showWhen: { field: "acquisition", test: "equals", value: "loan" },
      }),
      field({
        key: "lender_note",
        label: "Lender note",
        kind: "long_text",
        showWhen: { field: "loan_return", test: "filled" },
      }),
      field({ key: "boxes_a", label: "Boxes A", kind: "number" }),
      field({ key: "boxes_b", label: "Boxes B", kind: "number" }),
      field({
        key: "boxes_total",
        label: "Total boxes",
        kind: "number",
        calculate: { kind: "sum", fields: ["boxes_a", "boxes_b"] },
      }),
      field({ key: "born", label: "Born", kind: "date" }),
      field({ key: "died", label: "Died", kind: "date" }),
      field({
        key: "age",
        label: "Age",
        kind: "number",
        calculate: { kind: "years_between", fields: ["born", "died"] },
      }),
      field({
        key: "days",
        label: "Days",
        kind: "number",
        visibility: "staff",
        calculate: { kind: "days_between", fields: ["born", "died"] },
      }),
      field({ key: "maker", label: "Maker", kind: "text" }),
      field({
        key: "display_title",
        label: "Display title",
        kind: "text",
        calculate: { kind: "join", fields: ["maker", "acquisition"], separator: ", " },
      }),
    ]),
  ),
);

function check(
  fields: Record<string, unknown>,
  options: Parameters<typeof checkRecordAgainstTemplate>[2] = {},
): string[] {
  return checkRecordAgainstTemplate(
    record("object", "A chair", fields as never),
    SMART,
    options,
  ).map((i) => `${String(i.path[1])}:${i.code}`);
}

describe("smart rules in a template (T-194)", () => {
  it("accepts show-when rules and calculations, and keeps them", () => {
    const loan = SMART.fields.find((f) => f.key === "loan_return");
    expect(loan?.showWhen).toEqual({ field: "acquisition", test: "equals", value: "loan" });
    expect(Object.isFrozen(loan?.showWhen)).toBe(true);
  });

  const base = [ACQUISITION, field({ key: "n", kind: "number" }), field({ key: "t" })];
  const refused = (extra: Record<string, unknown>): string[] =>
    codes(validateTemplate(tpl([...base, { ...field({ key: "x" }), ...extra }])));

  it("refuses a rule naming no other field of the template", () => {
    expect(refused({ showWhen: { field: "nowhere", test: "filled" } })).toContain("unknown_field");
    expect(refused({ showWhen: { field: "x", test: "filled" } })).toContain("unknown_field");
  });

  it("refuses an unknown test, a value of the wrong kind and an option the list lacks", () => {
    expect(refused({ showWhen: { field: "t", test: "maybe" } })).toContain("invalid_test");
    expect(refused({ showWhen: { field: "n", test: "equals", value: "3" } })).toContain(
      "invalid_value",
    );
    expect(
      refused({ showWhen: { field: "acquisition", test: "equals", value: "theft" } }),
    ).toContain("invalid_value");
    expect(refused({ showWhen: { field: "acquisition", test: "one_of", values: [] } })).toContain(
      "invalid_values",
    );
    expect(refused({ showWhen: { field: "n", test: "one_of", values: ["1"] } })).toContain(
      "not_for_kind",
    );
    expect(refused({ showWhen: { field: "t", test: "filled", value: "a" } })).toContain(
      "not_for_test",
    );
    expect(refused({ showWhen: { field: "t", test: "filled", extra: 1 } })).toContain(
      "unknown_property",
    );
  });

  it("refuses a show-when loop", () => {
    const result = validateTemplate(
      tpl([
        field({ key: "a", showWhen: { field: "b", test: "filled" } }),
        field({ key: "b", showWhen: { field: "a", test: "filled" } }),
      ]),
    );
    expect(codes(result)).toContain("rule_loop");
  });

  it("refuses a show-when rule on the rights field", () => {
    const result = validateTemplate(
      tpl([
        field({ key: "rights", kind: "rights", showWhen: { field: "t", test: "filled" } }),
        field({ key: "t" }),
      ]),
    );
    expect(codes(result)).toContain("not_for_rights");
  });

  it("refuses calculations of the wrong kind, size or shape", () => {
    expect(refused({ kind: "text", calculate: { kind: "sum", fields: ["n", "n2"] } })).toContain(
      "not_for_kind",
    );
    expect(refused({ kind: "number", calculate: { kind: "sum", fields: ["n"] } })).toContain(
      "invalid_fields",
    );
    expect(refused({ kind: "number", calculate: { kind: "sum", fields: ["n", "t"] } })).toContain(
      "not_for_kind",
    );
    expect(
      refused({ kind: "number", repeatable: true, calculate: { kind: "sum", fields: ["n", "n"] } }),
    ).toEqual(expect.arrayContaining(["calculated_one_value", "duplicate"]));
    expect(
      refused({ kind: "number", calculate: { kind: "sum", fields: ["n", "t"], separator: "-" } }),
    ).toContain("not_for_calculation");
    expect(refused({ calculate: { kind: "join", fields: ["n", "t"], separator: "\n" } })).toContain(
      "invalid_separator",
    );
    expect(
      refused({ kind: "number", calculate: { kind: "average", fields: ["n", "t"] } }),
    ).toContain("invalid_calculation");
  });

  it("refuses a calculation that reads another calculated field", () => {
    const result = validateTemplate(
      tpl([
        field({ key: "a", kind: "number" }),
        field({ key: "b", kind: "number" }),
        field({ key: "s", kind: "number", calculate: { kind: "sum", fields: ["a", "b"] } }),
        field({ key: "s2", kind: "number", calculate: { kind: "sum", fields: ["a", "s"] } }),
      ]),
    );
    expect(codes(result)).toContain("calculated_source");
  });
});

describe("which fields are hidden (T-194)", () => {
  it("hides a field while its test fails, and anything that reads a hidden field", () => {
    expect([...hiddenFields(SMART, { acquisition: "gift", loan_return: "2027-01-01" })]).toEqual([
      "loan_return",
      "lender_note",
    ]);
    expect(hiddenFields(SMART, { acquisition: "loan", loan_return: "2027-01-01" }).size).toBe(0);
    expect([...hiddenFields(SMART, { acquisition: "loan" })]).toEqual(["lender_note"]);
  });
});

describe("calculated values (T-194)", () => {
  const value = (key: string, fields: Record<string, unknown>): unknown => {
    const f = SMART.fields.find((d) => d.key === key);
    if (f === undefined) throw new Error(key);
    return calculatedValue(f, SMART, fields as never);
  };

  it("adds up numbers, without float noise, and gives nothing with no value", () => {
    expect(value("boxes_total", { boxes_a: 0.1, boxes_b: 0.2 })).toBe(0.3);
    expect(value("boxes_total", { boxes_a: 4 })).toBe(4);
    expect(value("boxes_total", {})).toBeUndefined();
  });

  it("works out whole years and days between day-precise dates only", () => {
    expect(value("age", { born: "1900-06-15", died: "1950-06-14" })).toBe(49);
    expect(value("age", { born: "1900-06-15", died: "1950-06-15" })).toBe(50);
    expect(value("days", { born: "2024-02-28", died: "2024-03-01" })).toBe(2);
    expect(value("age", { born: "1900", died: "1950" })).toBeUndefined();
    expect(value("age", { born: "1900-02-30", died: "1950-01-01" })).toBeUndefined();
    expect(value("age", { born: "1950-01-01", died: "1900-01-01" })).toBeUndefined();
  });

  it("joins parts with list labels, skipping the empty ones", () => {
    expect(value("display_title", { maker: " Stickley ", acquisition: "gift" })).toBe(
      "Stickley, Gift",
    );
    expect(value("display_title", { acquisition: "gift" })).toBe("Gift");
    expect(value("display_title", {})).toBeUndefined();
  });

  it("fills shown calculated fields and drops stale ones, and leaves a template without any alone", () => {
    const filled = fillCalculatedFields(SMART, { boxes_a: 2, boxes_b: 3, age: 7 });
    expect(filled).toEqual({ boxes_a: 2, boxes_b: 3, boxes_total: 5 });
    const plain = ok(validateTemplate(tpl([field({ key: "t" })])));
    const fields = { t: "x" };
    expect(fillCalculatedFields(plain, fields)).toBe(fields);
  });
});

describe("the record check with smart rules (T-194)", () => {
  it("doesn't require a hidden required field", () => {
    expect(check({ acquisition: "gift" })).toEqual(["display_title:calculated_mismatch"]);
    expect(check({ acquisition: "gift", display_title: "Gift" })).toEqual([]);
    expect(check({ acquisition: "loan", display_title: "Loan" })).toEqual(["loan_return:required"]);
  });

  it("refuses a new value in a hidden field, but keeps the one it had", () => {
    const fields = { acquisition: "gift", display_title: "Gift", loan_return: "2027-01-01" };
    expect(check(fields)).toEqual(["loan_return:hidden_field"]);
    expect(check(fields, { previousFields: { loan_return: "2027-01-01" } })).toEqual([]);
    expect(check(fields, { previousFields: { loan_return: "2026-01-01" } })).toEqual([
      "loan_return:hidden_field",
    ]);
  });

  it("refuses a calculated value that isn't what it works out, or one with nothing to work from", () => {
    expect(check({ boxes_a: 1, boxes_b: 2, boxes_total: 4 })).toContain(
      "boxes_total:calculated_mismatch",
    );
    expect(check({ boxes_a: 1, boxes_b: 2, boxes_total: 3 })).toEqual([]);
    expect(check({ boxes_total: 3 })).toEqual(["boxes_total:calculated_mismatch"]);
  });

  it("checks no smart rule when asked not to (a partial set of values)", () => {
    expect(
      check(
        { boxes_total: 3, acquisition: "gift", loan_return: "2027-01-01" },
        { smartRules: false },
      ),
    ).toEqual([]);
  });

  it("makes a value kept in a hidden field staff only in the effective record", () => {
    const r = record("object", "A chair", {
      rights: { statement: "http://rightsstatements.org/vocab/CNE/1.0/" },
      acquisition: "gift",
      loan_return: "2027-01-01",
    });
    const effective = effectiveOf([r], r.id, SMART);
    const entry = effective.entries.find((e) => e.key === "loan_return");
    expect(entry?.visibility).toBe("staff");
    expect(effective.entries.find((e) => e.key === "acquisition")?.visibility).toBe("public");
  });
});
