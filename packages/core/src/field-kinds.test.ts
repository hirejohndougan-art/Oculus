import { describe, expect, it } from "vitest";
import {
  IssueList,
  checkRecordAgainstTemplate,
  durationParts,
  newKindText,
  checkedKindText,
  reportCellText,
  newOrganizationId,
  publicOutput,
  templateChanges,
  validateTemplate,
  type CatalogRecord,
  type FieldTemplate,
  type RecordId,
  type JsonValue,
  type NewFieldKind,
  type Validated,
} from "./index.js";
import { checkNewKindValue } from "./field-kinds.js";
import {
  CNE,
  BASE,
  ORG,
  RIGHTS_ENTRY,
  accessionsFor,
  field,
  idsOf,
  nowOf,
  record,
  template,
  viewOf,
  CHECKERS,
} from "./public-output.fixtures.js";

function problems(kind: NewFieldKind, value: unknown, limits: { min?: number; max?: number } = {}) {
  const issues = new IssueList();
  checkNewKindValue(kind, value as JsonValue, limits, ["v"], "Value", issues);
  return issues.items.map((i) => i.code);
}

describe("checkNewKindValue", () => {
  it("accepts good values of each kind", () => {
    const good: [NewFieldKind, unknown][] = [
      ["number", 0],
      ["number", -12.5],
      ["measurement", { dimensions: [8, 10], unit: "in" }],
      ["measurement", { dimensions: [3.5, 2, 1], unit: "cm" }],
      ["money", { amount: 125.5, currency: "USD" }],
      ["money", { amount: 0, currency: "EUR" }],
      ["yes_no", true],
      ["yes_no", false],
      ["duration", "PT1H30M"],
      ["duration", "PT45S"],
      ["duration", "PT0S"],
      ["coordinates", { lat: 29.46, lon: -95.05 }],
      ["coordinates", { lat: -90, lon: 180 }],
      ["email", "archives@example.org"],
      ["phone", "+1 (281) 555-0100"],
      ["phone", "281.555.0100 ext. 12"],
    ];
    for (const [kind, value] of good) expect([kind, problems(kind, value)]).toEqual([kind, []]);
  });

  it("refuses wrong shapes", () => {
    const bad: [NewFieldKind, unknown, string][] = [
      ["number", "12", "invalid_number"],
      ["number", Number.NaN, "invalid_number"],
      ["number", 1e13, "invalid_number"],
      ["measurement", { dimensions: [], unit: "in" }, "invalid_measurement"],
      ["measurement", { dimensions: [1, 2, 3, 4], unit: "in" }, "invalid_measurement"],
      ["measurement", { dimensions: [0], unit: "in" }, "invalid_measurement"],
      ["measurement", { dimensions: [-1], unit: "in" }, "invalid_measurement"],
      ["measurement", { dimensions: [1], unit: "furlong" }, "invalid_unit"],
      ["measurement", { dimensions: [1], unit: "in", note: "x" }, "invalid_measurement"],
      ["measurement", [1, 2], "invalid_measurement"],
      ["money", { amount: 1.005, currency: "USD" }, "invalid_money"],
      ["money", { amount: -1, currency: "USD" }, "invalid_money"],
      ["money", { amount: 1, currency: "usd" }, "invalid_currency"],
      ["money", { amount: 1 }, "invalid_currency"],
      ["yes_no", "yes", "invalid_yes_no"],
      ["yes_no", 1, "invalid_yes_no"],
      ["duration", "PT", "invalid_duration"],
      ["duration", "1:30", "invalid_duration"],
      ["duration", "PT90M", "invalid_duration"],
      ["duration", "PT1000H", "invalid_duration"],
      ["duration", "P1D", "invalid_duration"],
      ["coordinates", { lat: 91, lon: 0 }, "invalid_coordinates"],
      ["coordinates", { lat: 0, lon: -181 }, "invalid_coordinates"],
      ["coordinates", { lat: "29", lon: 0 }, "invalid_coordinates"],
      ["coordinates", { lat: 0 }, "invalid_coordinates"],
      ["email", "not an email", "invalid_email"],
      ["email", "a@b", "invalid_email"],
      ["email", "a@example.org\nBcc: x@example.org", "invalid_email"],
      ["email", `${"a".repeat(250)}@example.org`, "invalid_email"],
      ["phone", "call me", "invalid_phone"],
      ["phone", "123", "invalid_phone"],
      ["phone", "1".repeat(21), "invalid_phone"],
      ["phone", "555-0100\n<script>", "invalid_phone"],
    ];
    for (const [kind, value, code] of bad) {
      expect([kind, value, problems(kind, value)]).toEqual([kind, value, [code]]);
    }
  });

  it("holds a number to the field's min and max", () => {
    expect(problems("number", 5, { min: 1, max: 10 })).toEqual([]);
    expect(problems("number", 0, { min: 1 })).toEqual(["too_small"]);
    expect(problems("number", 11, { max: 10 })).toEqual(["too_large"]);
  });
});

describe("newKindText", () => {
  it("writes each kind as a person reads it", () => {
    expect(newKindText("number", 1234567)).toBe("1,234,567");
    expect(newKindText("number", 2.5)).toBe("2.5");
    expect(newKindText("measurement", { dimensions: [8, 10], unit: "in" })).toBe(
      "8 × 10 in. (20.3 × 25.4 cm)",
    );
    expect(newKindText("money", { amount: 1250, currency: "USD" })).toBe("1,250.00 USD");
    expect(newKindText("yes_no", true)).toBe("Yes");
    expect(newKindText("yes_no", false)).toBe("No");
    expect(newKindText("duration", "PT1H30M")).toBe("1 h 30 min");
    expect(newKindText("duration", "PT0S")).toBe("0 s");
    expect(newKindText("coordinates", { lat: 29.46, lon: -95.05 })).toBe("29.46, -95.05");
    expect(newKindText("email", "a@example.org")).toBe("a@example.org");
    expect(newKindText("number", "12")).toBeUndefined();
    expect(newKindText("measurement", { dimensions: [1], unit: "furlong" })).toBeUndefined();
  });

  it("reads duration parts", () => {
    expect(durationParts("PT2H5M9S")).toEqual({ h: 2, m: 5, s: 9 });
    expect(durationParts("PT60S")).toBeUndefined();
  });
});

const ORG2 = newOrganizationId();

function tpl(...fields: Record<string, unknown>[]): unknown {
  return { key: "t", label: "T", organizationId: ORG2, appliesTo: ["object"], fields };
}

function f(extra: Record<string, unknown>): Record<string, unknown> {
  return {
    key: "count",
    label: "Count",
    kind: "number",
    required: false,
    repeatable: false,
    visibility: "public",
    inherited: false,
    ...extra,
  };
}

function issueCodes(list: readonly { code: string }[]): string[] {
  return list.map((i) => i.code);
}

function codes(result: Validated<unknown>): string[] {
  return result.ok ? [] : result.issues.map((i) => i.code);
}

describe("templates with the new kinds", () => {
  it("accepts a field of every new kind, and min and max on numbers only", () => {
    const kinds = [
      "number",
      "measurement",
      "money",
      "yes_no",
      "duration",
      "coordinates",
      "email",
      "phone",
    ];
    const staffOnly = ["money", "email", "phone"];
    const fields = kinds.map((kind) =>
      f({
        key: kind,
        label: kind,
        kind,
        visibility: staffOnly.includes(kind) ? "staff" : "public",
      }),
    );
    expect(codes(validateTemplate(tpl(...fields)))).toEqual([]);
    expect(codes(validateTemplate(tpl(f({ min: 0, max: 100 }))))).toEqual([]);
    for (const kind of staffOnly) {
      expect(codes(validateTemplate(tpl(f({ kind }))))).toEqual(["kind_staff_only"]);
      expect(codes(validateTemplate(tpl(f({ kind, publicOptIn: false }))))).toEqual([
        "kind_staff_only",
      ]);
      // S-296 (D-463): a field that opts in may be public, or stay staff.
      expect(codes(validateTemplate(tpl(f({ kind, publicOptIn: true }))))).toEqual([]);
      expect(
        codes(validateTemplate(tpl(f({ kind, visibility: "staff", publicOptIn: true })))),
      ).toEqual([]);
      expect(codes(validateTemplate(tpl(f({ kind, publicOptIn: "yes" }))))).toEqual([
        "required",
        "kind_staff_only",
      ]);
    }
    // Only money, email and phone fields opt in.
    expect(codes(validateTemplate(tpl(f({ publicOptIn: true }))))).toEqual(["not_for_kind"]);
    expect(codes(validateTemplate(tpl(f({ kind: "money", visibility: "staff", min: 0 }))))).toEqual(
      ["not_for_kind"],
    );
    expect(codes(validateTemplate(tpl(f({ min: 5, max: 1 }))))).toEqual(["min_above_max"]);
    expect(codes(validateTemplate(tpl(f({ min: "1" }))))).toEqual(["invalid_number"]);
    expect(codes(validateTemplate(tpl(f({ max: 1e13 }))))).toEqual(["invalid_number"]);
  });

  it("checks record values against the field", () => {
    const t = validateTemplate(tpl(f({ min: 0, max: 10, repeatable: true })));
    if (!t.ok) throw new Error("template");
    const rec = (fields: Record<string, unknown>): CatalogRecord => ({
      kind: "object",
      id: "3f1c2a9e-8b7d-4c6e-9a1b-2d3e4f5a6b7c" as RecordId,
      title: "Box",
      organizationId: ORG2,
      templateKey: "t",
      createdAt: "2026-11-20T16:05:00.000Z",
      updatedAt: "2026-11-20T16:05:00.000Z",
      fields: fields as CatalogRecord["fields"],
    });
    expect(issueCodes(checkRecordAgainstTemplate(rec({ count: [1, 2] }), t.value))).toEqual([]);
    expect(issueCodes(checkRecordAgainstTemplate(rec({ count: [1, 20] }), t.value))).toEqual([
      "too_large",
    ]);
    expect(issueCodes(checkRecordAgainstTemplate(rec({ count: ["1"] }), t.value))).toEqual([
      "invalid_number",
    ]);
  });

  it("reports a narrower number range with the records it strands", () => {
    const A = "3f1c2a9e-8b7d-4c6e-9a1b-2d3e4f5a6b7c";
    const B = "4a2b3c4d-5e6f-4a7b-8c9d-0e1f2a3b4c5d";
    const rec = (id: string, count: number) => ({
      kind: "object",
      id,
      title: "Box",
      organizationId: ORG2,
      templateKey: "t",
      createdAt: "2026-11-20T16:05:00.000Z",
      updatedAt: "2026-11-20T16:05:00.000Z",
      fields: { count },
    });
    const r = templateChanges(tpl(f({})), tpl(f({ max: 10 })), [rec(A, 50), rec(B, 5)]);
    if (!r.ok) throw new Error(JSON.stringify(r.issues));
    expect(r.value.changes.map((c) => [c.code, c.needsConfirmation, c.recordIds])).toEqual([
      ["number_range_narrowed", true, [A]],
    ]);
    const wider = templateChanges(tpl(f({ max: 10 })), tpl(f({ max: 20 })), [rec(A, 5)]);
    expect(wider.ok && wider.value.changes).toEqual([]);
  });
});

describe("public output of the new kinds", () => {
  const T2: FieldTemplate = template([
    field({ key: "rights", kind: "rights" }),
    field({ key: "size", kind: "measurement" }),
    field({ key: "length", kind: "duration" }),
    field({ key: "count", kind: "number", max: 10 }),
  ]);
  const mapping = {
    organizationId: ORG,
    template: "out",
    entries: [
      RIGHTS_ENTRY,
      { field: "size", term: "extent" },
      { field: "length", term: "extent" },
      { field: "count", term: "description" },
    ],
  };
  function out(fields: Record<string, JsonValue>) {
    const item = record("object", "Print", { rights: { uri: CNE }, ...fields });
    const view = viewOf([item], item.id, T2, CHECKERS);
    return publicOutput(view, mapping, {
      ...nowOf(view),
      baseUrl: BASE,
      accessions: accessionsFor(view),
      published: [view.id],
      checkers: CHECKERS,
      identifiers: idsOf(view),
    });
  }

  it("writes the words a person reads", () => {
    const o = out({ size: { dimensions: [8, 10], unit: "in" }, length: "PT1H5M", count: 3 });
    if (!o.ok) throw new Error(JSON.stringify(o.issues));
    expect(o.value.dublinCore.extent).toEqual(["8 × 10 in. (20.3 × 25.4 cm)", "1 h 5 min"]);
    expect(o.value.dublinCore.description).toEqual(["3"]);
  });

  it("puts out money, email and phone only for a field that opts in (S-296, D-463)", () => {
    const T3: FieldTemplate = template([
      field({ key: "rights", kind: "rights" }),
      field({ key: "price", kind: "money", publicOptIn: true }),
      field({ key: "contact", kind: "email", publicOptIn: true }),
      field({ key: "line", kind: "phone", publicOptIn: true }),
      // Opted in but kept staff: never put out.
      field({ key: "cost", kind: "money", publicOptIn: true, visibility: "staff" }),
      field({ key: "mail", kind: "email", visibility: "staff" }),
      field({ key: "tel", kind: "phone", visibility: "staff" }),
    ]);
    const map = {
      organizationId: ORG,
      template: "out",
      entries: [
        RIGHTS_ENTRY,
        ...["price", "contact", "line"].map((f) => ({
          field: f,
          term: "description",
        })),
      ],
    };
    const item = record("object", "Print", {
      rights: { uri: CNE },
      price: { amount: 1250, currency: "USD" },
      contact: "desk@example.org",
      line: "+1 555 0100 123",
      cost: { amount: 99, currency: "USD" },
      mail: "someone@example.org",
      tel: "+1 555 0199 999",
    });
    const view = viewOf([item], item.id, T3, CHECKERS);
    const o = publicOutput(view, map, {
      ...nowOf(view),
      baseUrl: BASE,
      accessions: accessionsFor(view),
      published: [view.id],
      checkers: CHECKERS,
      identifiers: idsOf(view),
    });
    if (!o.ok) throw new Error(JSON.stringify(o.issues));
    expect(o.value.dublinCore.description).toEqual([
      "1,250.00 USD",
      "desk@example.org",
      "+1 555 0100 123",
    ]);
    const all = JSON.stringify(o.value);
    for (const hidden of ["99.00", "someone@", "0199"]) expect(all).not.toContain(hidden);
  });

  it("refuses to publish a value the field doesn't accept", () => {
    expect(out({ count: 30 }).ok).toBe(false);
    expect(out({ size: { dimensions: [8], unit: "furlong" } }).ok).toBe(false);
    expect(out({ length: "an hour" }).ok).toBe(false);
  });
});

describe("review fixes", () => {
  it("writes small, large and negative-zero numbers plainly", () => {
    expect(newKindText("coordinates", { lat: 1e-7, lon: -0 })).toBe("0.0000001, 0");
    expect(newKindText("number", 123456.125)).toBe("123,456.125");
    expect(newKindText("money", { amount: -0, currency: "USD" })).toBe("0.00 USD");
    expect(newKindText("measurement", { dimensions: [1e-7], unit: "mm" })).toBe(
      "0.0000001 mm (0.0000000039 in.)",
    );
  });

  it("never reads an inherited name as a unit", () => {
    for (const unit of ["constructor", "__proto__", "toString"]) {
      expect(newKindText("measurement", { dimensions: [1], unit })).toBeUndefined();
    }
    expect(newKindText("measurement", { dimensions: [1, "x"], unit: "in" })).toBeUndefined();
  });

  it("checks before writing words for exports, and refuses getters and odd objects", () => {
    expect(checkedKindText("measurement", { dimensions: [8, 10], unit: "in" })).toBe(
      "8 × 10 in. (20.3 × 25.4 cm)",
    );
    expect(checkedKindText("money", { amount: 1.005, currency: "USD" })).toBeUndefined();
    let reads = 0;
    const tricky = {
      get lat() {
        reads += 1;
        return reads === 1 ? 10 : 999;
      },
      lon: 0,
    };
    expect(checkedKindText("coordinates", tricky)).toBeUndefined();
    expect(checkedKindText("coordinates", new Proxy({ lat: 1, lon: 1 }, {}))).toBeUndefined();
    class Point {
      lat = 1;
      lon = 1;
    }
    expect(checkedKindText("coordinates", new Point())).toBeUndefined();
    // eslint-disable-next-line no-sparse-arrays
    expect(checkedKindText("measurement", { dimensions: [1, , 2], unit: "in" })).toBeUndefined();
  });

  it("refuses punctuation-only phones and malformed email local parts", () => {
    expect(problems("phone", "-------1234567")).toEqual(["invalid_phone"]);
    expect(problems("phone", "((((((((1234567")).toEqual(["invalid_phone"]);
    expect(problems("email", ".a@example.org")).toEqual(["invalid_email"]);
    expect(problems("email", "a..b@example.org")).toEqual(["invalid_email"]);
    expect(problems("email", "a.@example.org")).toEqual(["invalid_email"]);
  });

  it("puts measurements and money in report cells as words", () => {
    const size = { key: "size", label: "Size", kind: "measurement" } as const;
    expect(reportCellText(size, { dimensions: [8, 10], unit: "in" })).toBe(
      "8 × 10 in. (20.3 × 25.4 cm)",
    );
    const ok = { key: "ok", label: "OK", kind: "yes_no" } as const;
    expect(reportCellText(ok, [true, false])).toBe("Yes; No");
  });
});
