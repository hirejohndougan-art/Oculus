// @vitest-environment jsdom
// Smart forms in the admin (T-194b, D-612): the record editor asks only for
// fields their rules show, keeps a hidden field's stored value (staff only,
// with why) and sends that value back, and shows a calculated field read
// only as worked out; the admin's rules agree with core's; the template
// form sends rules with values typed as the other field's kind. Every
// record here is invented.
import { cleanup, screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { afterEach, describe, expect, it, vi } from "vitest";
import {
  calculatedValue,
  hiddenFields,
  validateTemplate,
  newOrganizationId,
  type FieldTemplate as CoreTemplate,
} from "@oculus/core";
import { SITE_1, fakeServer, me, renderAt } from "../testing.fixtures";
import { A1, RECORD_ID, TYPES_REPLY, recordReply, TEMPLATE } from "./records.fixtures";
import { forgetLists } from "./listMemory";
import type { FieldDefinition, FieldTemplate } from "./model";
import { calculated, hiddenKeys, smartRecord } from "./smartFields";
import {
  fieldDraft,
  fieldFromDraft,
  templateDraft,
  templateFromDraft,
} from "../settings/templateForm";

afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
  forgetLists();
});

const plain = (key: string, label: string, kind: string, extra: Partial<FieldDefinition> = {}) =>
  ({
    key,
    label,
    kind,
    required: false,
    repeatable: false,
    visibility: "public",
    inherited: false,
    ...extra,
  }) as FieldDefinition;

const SMART: FieldTemplate = {
  ...TEMPLATE,
  fields: [
    ...TEMPLATE.fields,
    plain("acquisition", "Acquisition type", "list", {
      options: [
        { value: "gift", label: "Gift" },
        { value: "loan", label: "Loan" },
      ],
    }),
    plain("loan_return", "Loan return date", "date", {
      required: true,
      showWhen: { field: "acquisition", test: "equals", value: "loan" },
    }),
    plain("boxes_a", "Boxes A", "number"),
    plain("boxes_b", "Boxes B", "number"),
    plain("boxes_total", "Total boxes", "number", {
      calculate: { kind: "sum", fields: ["boxes_a", "boxes_b"] },
    }),
    plain("born", "Born", "date"),
    plain("died", "Died", "date"),
    plain("age", "Age", "number", {
      calculate: { kind: "years_between", fields: ["born", "died"] },
    }),
    plain("maker", "Maker", "text"),
    plain("display", "Display title", "text", {
      calculate: { kind: "join", fields: ["maker", "acquisition"], separator: ", " },
    }),
  ],
};

describe("the admin's rules agree with core's (T-194b)", () => {
  const core = validateTemplate({ ...SMART, organizationId: newOrganizationId() });
  if (!core.ok) throw new Error(JSON.stringify(core.issues));
  const coreTemplate: CoreTemplate = core.value;
  const cases: Record<string, unknown>[] = [
    {},
    { acquisition: "gift", loan_return: "2027-01-01" },
    { acquisition: "loan" },
    { boxes_a: 0.1, boxes_b: 0.2 },
    { born: "1900-06-15", died: "1950-06-14", maker: " Stickley ", acquisition: "gift" },
    { born: "1900", died: "1950" },
  ];
  it("hides the same fields and works out the same values", () => {
    for (const values of cases) {
      expect([...hiddenKeys(SMART, values)]).toEqual([
        ...hiddenFields(coreTemplate, values as never),
      ]);
      for (const f of SMART.fields.filter((d) => d.calculate !== undefined)) {
        const mine = calculated(f, SMART, values);
        const theirs = calculatedValue(
          coreTemplate.fields.find((d) => d.key === f.key) as never,
          coreTemplate,
          values as never,
        );
        expect(mine, `${f.key} ${JSON.stringify(values)}`).toEqual(theirs);
      }
    }
  });

  it("sends a hidden field's stored value and a calculated field's worked-out one", () => {
    const record = {
      fields: { acquisition: "gift", loan_return: "2028-02-02", boxes_a: 2, boxes_total: 9 },
    };
    expect(smartRecord(record, SMART, { loan_return: "2027-01-01" }).fields).toEqual({
      acquisition: "gift",
      loan_return: "2027-01-01",
      boxes_a: 2,
      boxes_total: 2,
      display: "Gift",
    });
    expect(smartRecord(record, SMART, {}).fields).not.toHaveProperty("loan_return");
  });
});

describe("rules in the template form (T-194b)", () => {
  it("reads and sends a field's rules, the value typed as the other field's kind", () => {
    const draft = templateDraft({
      key: "t",
      label: "T",
      appliesTo: ["object"],
      fields: [
        plain("count", "Count", "number"),
        plain("flag", "Flag", "yes_no"),
        plain("a", "A", "text", { showWhen: { field: "count", test: "equals", value: 3 } }),
        plain("b", "B", "text", { showWhen: { field: "flag", test: "not_equals", value: false } }),
        plain("c", "C", "number", { calculate: { kind: "sum", fields: ["count", "count2"] } }),
      ],
    });
    expect(draft.fields[2]?.showWhen).toMatchObject({ field: "count", test: "equals", value: "3" });
    const back = templateFromDraft(draft).fields as Record<string, unknown>[];
    expect(back[2]?.showWhen).toEqual({ field: "count", test: "equals", value: 3 });
    expect(back[3]?.showWhen).toEqual({ field: "flag", test: "not_equals", value: false });
    expect(back[4]?.calculate).toEqual({ kind: "sum", fields: ["count", "count2"] });
    // Always shown and typed by hand: no rule sent.
    expect(fieldFromDraft(fieldDraft(plain("d", "D", "text")))).not.toHaveProperty("showWhen");
    expect(
      fieldFromDraft({
        ...fieldDraft(plain("e", "E", "text")),
        showWhen: { field: "a", test: "one_of", value: "", values: "x\n\n y \n" },
        calculate: { kind: "join", fields: ["a", "b"], separator: " – " },
      }),
    ).toMatchObject({
      showWhen: { field: "a", test: "one_of", values: ["x", "y"] },
      calculate: { kind: "join", fields: ["a", "b"], separator: " – " },
    });
  });
});

const PATH = `/sites/${SITE_1}/records/${RECORD_ID}`;
const API = `/api/records/${RECORD_ID}`;

describe("the record editor with smart rules (T-194b)", () => {
  it("asks only for shown fields, keeps a hidden one's value, and shows calculated ones", async () => {
    const sent = fakeServer({
      "GET /api/me": [200, me([A1])],
      "GET /api/working-site": [200, { createKinds: ["object"], review: true }],
      "GET /api/record-types": [200, TYPES_REPLY],
      "GET /api/templates": [
        200,
        { templates: [{ key: "t-object", version: 1, template: SMART }] },
      ],
      "GET /api/records?limit=25": [200, { records: [], next: null }],
      [`GET ${API}`]: [
        200,
        recordReply({
          record: {
            fields: {
              note: "Tin.",
              acquisition: "gift",
              loan_return: "2027-01-01",
              boxes_a: 2,
              boxes_b: 3,
            },
          },
        }),
      ],
      [`GET ${API}/shares`]: [200, { shares: [] }],
      "POST /api/records/check": [200, { issues: [] }],
      [`PUT ${API}`]: [200, { record: {}, version: 4, changed: true }],
    });
    renderAt(PATH);
    await screen.findByRole("heading", { level: 1, name: "An invented lantern" });
    // A gift: the loan's return date isn't asked, its value kept for staff, with why.
    expect(screen.queryByLabelText(/^Loan return date/)).toBeNull();
    expect(
      screen.getByText(/Loan return date is hidden, and its value is kept for staff only/),
    ).toBeTruthy();
    expect(screen.getByText(/asked only when Acquisition type is Loan/)).toBeTruthy();
    // The total fills itself, read only.
    const total = screen.getByLabelText<HTMLInputElement>(/^Total boxes/);
    expect(total.value).toBe("5");
    expect(total.readOnly).toBe(true);
    await userEvent.clear(screen.getByLabelText(/^Boxes B/));
    await userEvent.type(screen.getByLabelText(/^Boxes B/), "10");
    expect(screen.getByLabelText<HTMLInputElement>(/^Total boxes/).value).toBe("12");
    await userEvent.click(screen.getByRole("button", { name: "Save changes" }));
    expect(await screen.findByText("Saved.")).toBeTruthy();
    const put = sent.find((s) => s.method === "PUT");
    const fields = (put?.body as { record: { fields: Record<string, unknown> } }).record.fields;
    expect(fields.loan_return).toBe("2027-01-01");
    expect(fields.boxes_total).toBe(12);
  });
});
