// T-170a (D-466): conservation treatments in core. Every name is invented.
import { describe, expect, it } from "vitest";
import { newOrganizationId } from "./organizations.js";
import { newRecordId } from "./record-id.js";
import {
  MAX_TREATMENT_PHOTOS,
  newTreatmentId,
  newPolicyId,
  newValuationId,
  treatmentChange,
  validateInsurancePolicy,
  sumAmounts,
  validateObjectValuation,
  validateTreatment,
  withoutCost,
  type Treatment,
} from "./treatments.js";

const TODAY = "2026-12-14";
const proposer = "11111111-1111-4111-8111-111111111111";
const approver = "22222222-2222-4222-8222-222222222222";

const base = {
  id: newTreatmentId(),
  organizationId: newOrganizationId(),
  recordId: newRecordId(),
  status: "proposed",
  proposedOn: "2026-11-02",
  proposedBy: proposer,
  proposal: "Tears along the fold; propose a Japanese tissue repair.",
};

function without(input: Record<string, unknown>, key: string): Record<string, unknown> {
  return Object.fromEntries(Object.entries(input).filter(([k]) => k !== key));
}

function codes(input: unknown): string[] {
  const v = validateTreatment(input, TODAY);
  return v.ok ? [] : v.issues.map((i) => i.code);
}

function ok(input: unknown): Treatment {
  const v = validateTreatment(input, TODAY);
  if (!v.ok) throw new Error(JSON.stringify(v.issues));
  return v.value;
}

const approved = {
  ...base,
  status: "approved",
  approval: { by: approver, on: "2026-11-05" },
};
const completed = {
  ...approved,
  status: "completed",
  conservator: "Invented Paper Conservation",
  startedOn: "2026-11-10",
  completedOn: "2026-11-20",
  materials: "Wheat starch paste, Japanese tissue",
  methods: "Humidified, flattened, repaired from the back.",
  beforePhotos: [newRecordId()],
  afterPhotos: [newRecordId(), newRecordId()],
  cost: { amount: "450.75", currency: "USD" },
  recommendations: "Store flat in a folder; light below 50 lux.",
};

describe("validateTreatment (T-170a)", () => {
  it("accepts a proposal, an approval and a completed treatment", () => {
    expect(codes(base)).toEqual([]);
    expect(codes(approved)).toEqual([]);
    expect(codes(completed)).toEqual([]);
    expect(Object.isFrozen(ok(completed))).toBe(true);
  });

  it("needs a proposal, an approval once approved and the day completed", () => {
    expect(codes(without(base, "proposal"))).toEqual(["required"]);
    expect(codes(without(approved, "approval"))).toEqual(["required"]);
    expect(codes({ ...base, approval: { by: approver, on: "2026-11-05" } })).toEqual([
      "not_allowed",
    ]);
    expect(codes(without(completed, "completedOn"))).toEqual(["required"]);
    expect(codes({ ...approved, completedOn: "2026-11-20" })).toEqual(["not_allowed"]);
  });

  it("refuses days in the future or out of order", () => {
    expect(codes({ ...base, proposedOn: "2027-01-01" })).toEqual(["future_date"]);
    expect(codes({ ...completed, completedOn: "2026-11-09" })).toEqual(["before_start"]);
    expect(codes({ ...approved, approval: { by: approver, on: "2026-11-01" } })).toEqual([
      "before_proposed",
    ]);
    expect(codes({ ...base, proposedOn: "2026-02-30" })).toEqual(["invalid_date"]);
  });

  it("checks photographs, the cost and unknown keys", () => {
    const id = newRecordId();
    expect(codes({ ...base, beforePhotos: [id, id] })).toEqual(["duplicate"]);
    expect(codes({ ...base, beforePhotos: [] })).toEqual(["invalid_photos"]);
    expect(
      codes({
        ...base,
        afterPhotos: Array.from({ length: MAX_TREATMENT_PHOTOS + 1 }, () => newRecordId()),
      }),
    ).toContain("invalid_photos");
    expect(codes({ ...base, cost: { amount: 450.75, currency: "USD" } })).toEqual([
      "invalid_amount",
    ]);
    expect(codes({ ...base, cost: { amount: "1.234", currency: "usd" } })).toEqual([
      "invalid_amount",
      "invalid_currency",
    ]);
    expect(codes({ ...base, valuation: "x" })).toEqual(["unknown_property"]);
    expect(codes({ ...base, conservator: "Two\nlines" })).toEqual(["line_break"]);
  });

  it("leaves the cost out for people who may not see money", () => {
    const t = withoutCost(ok(completed));
    expect(t.cost).toBeUndefined();
    expect(JSON.stringify(t)).not.toContain("450.75");
    expect(withoutCost(ok(base))).toEqual(ok(base));
  });
});

describe("treatmentChange (T-170a)", () => {
  it("takes the steps in order, and a finished treatment never changes", () => {
    const step = (a: unknown, b: unknown) => treatmentChange(ok(a), ok(b)).map((i) => i.code);
    expect(step(base, approved)).toEqual([]);
    expect(step(approved, completed)).toEqual([]);
    expect(step(base, { ...base, status: "cancelled" })).toEqual([]);
    expect(step(base, completed)).toEqual(["invalid_step"]);
    expect(step(completed, completed)).toEqual(["finished"]);
    expect(step({ ...approved, status: "cancelled" }, approved)).toEqual(["finished"]);
  });

  it("keeps what was treated, who proposed it and the approval as given", () => {
    const step = (a: unknown, b: unknown) => treatmentChange(ok(a), ok(b)).map((i) => i.code);
    expect(step(base, { ...base, recordId: newRecordId() })).toEqual(["fixed"]);
    expect(step(base, { ...base, proposedBy: approver })).toEqual(["fixed"]);
    expect(step(approved, { ...approved, approval: { by: proposer, on: "2026-11-05" } })).toEqual([
      "fixed",
    ]);
  });
});

describe("validateObjectValuation (T-170b)", () => {
  const valuation = {
    id: newValuationId(),
    organizationId: base.organizationId,
    recordId: base.recordId,
    valuedOn: "2026-10-01",
    valuer: "Invented Appraisals",
    amount: "12500.00",
    currency: "USD",
    purpose: "insurance",
  };
  const valuationCodes = (input: unknown) => {
    const v = validateObjectValuation(input, TODAY);
    return v.ok ? [] : v.issues.map((i) => i.code);
  };

  it("accepts a valuation and refuses a float, a bad currency or purpose, a future day", () => {
    expect(valuationCodes(valuation)).toEqual([]);
    expect(valuationCodes({ ...valuation, amount: 12500 })).toEqual(["invalid_amount"]);
    expect(valuationCodes({ ...valuation, currency: "usd" })).toEqual(["invalid_currency"]);
    expect(valuationCodes({ ...valuation, purpose: "whim" })).toEqual(["invalid_choice"]);
    expect(valuationCodes({ ...valuation, valuedOn: "2027-01-01" })).toEqual(["future_date"]);
    expect(valuationCodes(without(valuation, "valuer"))).toEqual(["required"]);
    expect(valuationCodes({ ...valuation, insurer: "x" })).toEqual(["unknown_property"]);
  });
});

describe("validateInsurancePolicy (T-170c1)", () => {
  const policy = {
    id: newPolicyId(),
    organizationId: base.organizationId,
    kind: "insurance",
    insurer: "Invented Mutual",
    policyNumber: "FA-0001",
    beginsOn: "2026-01-01",
    endsOn: "2027-12-31",
    cover: { amount: "250000", currency: "USD" },
    recordIds: [base.recordId],
  };
  const policyCodes = (input: unknown) => {
    const v = validateInsurancePolicy(input);
    return v.ok ? [] : v.issues.map((i) => i.code);
  };

  it("accepts a policy running into the future, and refuses bad days, records and cover", () => {
    expect(policyCodes(policy)).toEqual([]);
    expect(policyCodes({ ...policy, endsOn: "2025-12-31" })).toEqual(["before_start"]);
    expect(policyCodes({ ...policy, recordIds: [] })).toEqual(["invalid_records"]);
    // T-170c2a: a policy may name loans, and then needs no record of its own.
    const loanId = newPolicyId();
    expect(policyCodes({ ...policy, recordIds: [], loanIds: [loanId] })).toEqual([]);
    expect(policyCodes({ ...policy, loanIds: [loanId, loanId] })).toEqual(["duplicate"]);
    expect(policyCodes({ ...policy, loanIds: "all" })).toEqual(["invalid_loans"]);
    expect(policyCodes({ ...policy, recordIds: [], loanIds: [] })).toEqual(["invalid_records"]);
    expect(policyCodes({ ...policy, recordIds: [base.recordId, base.recordId] })).toEqual([
      "duplicate",
    ]);
    expect(policyCodes({ ...policy, cover: { amount: "1e5", currency: "USD" } })).toEqual([
      "invalid_amount",
    ]);
    expect(policyCodes({ ...policy, kind: "warranty" })).toEqual(["invalid_choice"]);
    expect(policyCodes(without(policy, "insurer"))).toEqual(["required"]);
  });
});

describe("sumAmounts (T-170c2a)", () => {
  it("adds decimal text exactly, per currency, and counts what it can't read", () => {
    expect(
      sumAmounts([
        { amount: "0.10", currency: "USD" },
        { amount: "0.2", currency: "USD" },
        { amount: "1999999999999.99", currency: "USD" },
        { amount: "5", currency: "EUR" },
        { amount: "1e3", currency: "USD" },
        { amount: 7, currency: "USD" },
      ]),
    ).toEqual({ totals: { EUR: "5.00", USD: "2000000000000.29" }, skipped: 2 });
    expect(sumAmounts([])).toEqual({ totals: {}, skipped: 0 });
  });
});

describe("the day to look again, and to value again (S-634)", () => {
  it("may be still to come, but not before the treatment was proposed", () => {
    expect(ok({ ...completed, recallOn: "2028-11-20" }).recallOn).toBe("2028-11-20");
    expect(codes({ ...base, recallOn: "2026-11-01" })).toEqual(["before_start"]);
    expect(codes({ ...base, recallOn: "in two years" })).toEqual(["invalid_date"]);
  });

  it("is kept on a valuation, on or after the day it was valued", () => {
    const valuation = {
      id: newValuationId(),
      organizationId: base.organizationId,
      recordId: base.recordId,
      valuedOn: "2026-10-01",
      valuer: "Invented Appraisals",
      amount: "1250",
      currency: "USD",
      purpose: "insurance",
      revalueOn: "2031-10-01",
    };
    const check = (over: Record<string, unknown>) => {
      const v = validateObjectValuation({ ...valuation, ...over }, TODAY);
      return v.ok ? [] : v.issues.map((i) => i.code);
    };
    expect(check({})).toEqual([]);
    expect(check({ revalueOn: "2026-09-30" })).toEqual(["before_start"]);
    expect(check({ revalueOn: "soon" })).toEqual(["invalid_date"]);
  });
});

describe("a care task's mark (S-634)", () => {
  it("is a care task's ID, and never changes", () => {
    const taskId = newTreatmentId();
    expect(ok({ ...base, careTaskId: taskId }).careTaskId).toBe(taskId);
    expect(codes({ ...base, careTaskId: "care" })).toEqual(["invalid_id"]);
    const before = ok({ ...base, careTaskId: taskId });
    expect(treatmentChange(before, ok({ ...base })).map((i) => i.code)).toEqual(["fixed"]);
  });
});
