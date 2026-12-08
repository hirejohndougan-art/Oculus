// Deaccessions in core (T-146a, D-339): the shape, what each status needs,
// and the steps a save may take. Every value is invented.
import { describe, expect, it } from "vitest";
import {
  deaccessionChange,
  deaccessionNumberKey,
  newDeaccessionId,
  validateDeaccession,
  type Deaccession,
} from "./deaccessions.js";
import { newOrganizationId } from "./organizations.js";
import { newRecordId } from "./record-id.js";

const proposer = newRecordId();
const second = newRecordId();
const base = {
  id: newDeaccessionId(),
  organizationId: newOrganizationId(),
  number: "D-2026-1",
  status: "proposed",
  recordIds: [newRecordId()],
  reason: "duplicate",
  proposedBy: proposer,
  proposedOn: "2026-12-01",
  donorNotice: "not_needed",
};
const approval = { kind: "person", by: second, approvedOn: "2026-12-07" };
const disposal = {
  method: "transfer",
  recipient: "Invented County Museum",
  disposedOn: "2026-12-07",
};

function codes(input: unknown): string[] {
  const r = validateDeaccession(input);
  return r.ok ? [] : r.issues.map((i) => i.code);
}

function valid(input: unknown): Deaccession {
  const r = validateDeaccession(input);
  if (!r.ok) throw new Error(JSON.stringify(r.issues));
  return r.value;
}

describe("validateDeaccession (T-146a)", () => {
  it("takes a proposal, an approval, and a completion with its disposal", () => {
    expect(codes(base)).toEqual([]);
    expect(codes({ ...base, status: "approved", approval })).toEqual([]);
    expect(
      codes({ ...base, status: "completed", approval, disposal, completedOn: "2026-12-07" }),
    ).toEqual([]);
    expect(
      codes({
        ...base,
        status: "approved",
        approval: { kind: "board", by: second, decidedOn: "2026-12-01", minute: "Item 4" },
      }),
    ).toEqual([]);
  });

  it("refuses what a status lacks or mustn't have", () => {
    expect(codes({ ...base, status: "approved" })).toContain("required");
    expect(codes({ ...base, approval })).toContain("not_approved");
    expect(codes({ ...base, disposal })).toContain("not_approved");
    expect(codes({ ...base, status: "completed", approval, completedOn: "2026-12-07" })).toContain(
      "required",
    );
    expect(
      codes({
        ...base,
        status: "completed",
        approval,
        disposal: { method: "sale", disposedOn: "2026-12-07" },
        completedOn: "2026-12-07",
      }),
    ).toContain("required");
    expect(
      codes({
        ...base,
        donorNotice: "to_notify",
        status: "completed",
        approval,
        disposal,
        completedOn: "2026-12-07",
      }),
    ).toContain("donor_not_told");
    expect(codes({ ...base, reason: "other" })).toContain("required");
    expect(codes({ ...base, recordIds: [] })).toContain("required");
    expect(codes({ ...base, recordIds: [base.recordIds[0], base.recordIds[0]] })).toContain(
      "duplicate",
    );
    expect(codes({ ...base, donorNotice: "notified" })).toContain("required");
    expect(codes({ ...base, secret: 1 })).toContain("unknown_property");
    expect(
      codes({ ...base, status: "approved", approval: { ...approval, kind: "vote" } }),
    ).toContain("invalid_kind");
  });

  it("takes proceeds only from a sale or an exchange, as a plain amount with a currency", () => {
    const at = (d: Record<string, unknown>) =>
      codes({ ...base, status: "approved", approval, disposal: { method: "sale", ...d } });
    expect(at({ proceeds: "1250.00", currency: "USD", proceedsFund: "Collections care" })).toEqual(
      [],
    );
    expect(at({ proceeds: "$1,250", currency: "USD" })).toContain("invalid_amount");
    expect(at({ proceeds: "10", currency: "usd" })).toContain("invalid_currency");
    expect(
      codes({
        ...base,
        status: "approved",
        approval,
        disposal: { method: "destruction", proceeds: "10", currency: "USD" },
      }),
    ).toContain("no_proceeds");
  });

  it("folds numbers for uniqueness", () => {
    expect(deaccessionNumberKey("D-2026-1")).toBe(deaccessionNumberKey("d-2026-1"));
  });
});

describe("deaccessionChange (T-146a)", () => {
  const proposed = valid(base);
  const approved = valid({ ...base, status: "approved", approval });
  it("moves one step at a time", () => {
    expect(deaccessionChange(proposed, approved)).toEqual([]);
    expect(deaccessionChange(proposed, valid({ ...base, status: "rejected" }))).toEqual([]);
    const completed = valid({
      ...base,
      status: "completed",
      approval,
      disposal,
      completedOn: "2026-12-07",
    });
    expect(deaccessionChange(approved, completed)).toEqual([]);
    expect(deaccessionChange(proposed, completed).map((i) => i.code)).toContain("wrong_step");
    expect(deaccessionChange(completed, completed).map((i) => i.code)).toContain("final");
    expect(deaccessionChange(approved, proposed).map((i) => i.code)).toContain("wrong_step");
  });

  it("keeps what was approved, and who proposed it", () => {
    expect(
      deaccessionChange(
        approved,
        valid({ ...base, status: "approved", approval, recordIds: [newRecordId()] }),
      ).map((i) => i.code),
    ).toContain("fixed");
    expect(
      deaccessionChange(proposed, valid({ ...base, proposedBy: second })).map((i) => i.code),
    ).toContain("fixed");
    // Its approval as stored (keys reordered) is the same approval.
    expect(
      deaccessionChange(
        approved,
        valid({
          ...base,
          status: "approved",
          approval: { approvedOn: approval.approvedOn, by: second, kind: "person" },
          disposal,
        }),
      ),
    ).toEqual([]);
  });
});
