// Intake in core (T-168a, D-351): the shape, what each status needs, the
// records it names and the overdue mark. Every value is invented.
import { describe, expect, it } from "vitest";
import {
  intakeOverdue,
  intakeRecords,
  newIntakeId,
  validateIntake,
  type Intake,
} from "./intakes.js";
import { newOrganizationId, newSiteId } from "./organizations.js";
import { newRecordId } from "./record-id.js";

const agent = newRecordId();
const object = newRecordId();
const base = {
  id: newIntakeId(),
  organizationId: newOrganizationId(),
  siteId: newSiteId(),
  number: "E-1",
  status: "open",
  enteredOn: "2026-11-01",
  reason: "identification",
  owner: { recordId: agent },
  depositor: { name: "Invented Neighbour" },
  objects: [
    { description: "A tin lantern" },
    { description: "A ledger", recordId: object, count: 1 },
  ],
  returnBy: "2026-12-01",
};
const codes = (input: unknown): string[] => {
  const r = validateIntake(input);
  return r.ok ? [] : r.issues.map((i) => i.code);
};

describe("validateIntake (T-168a)", () => {
  it("takes an intake and what each status needs", () => {
    expect(codes(base)).toEqual([]);
    expect(codes({ ...base, status: "returned", returnedOn: "2026-11-20" })).toEqual([]);
    expect(codes({ ...base, status: "returned" })).toContain("required");
    expect(codes({ ...base, returnedOn: "2026-11-20" })).toContain("not_returned");
    expect(codes({ ...base, status: "returned", returnedOn: "2026-10-01" })).toContain(
      "before_entry",
    );
    expect(codes({ ...base, status: "closed" })).toContain("required");
    expect(codes({ ...base, status: "closed", notes: "Owner never came back." })).toEqual([]);
  });

  it("refuses what isn't an intake", () => {
    expect(codes({ ...base, objects: [] })).toContain("required");
    expect(codes({ ...base, objects: [{ description: "" }] })).toContain("required");
    expect(codes({ ...base, objects: [{ description: "x", count: 0 }] })).toContain(
      "invalid_count",
    );
    expect(
      codes({
        ...base,
        objects: [
          { description: "x", recordId: object },
          { description: "y", recordId: object },
        ],
      }),
    ).toContain("duplicate");
    expect(codes({ ...base, owner: {} })).toContain("required");
    expect(codes({ ...base, reason: "theft" })).toContain("invalid_reason");
    expect(codes({ ...base, method: "drone" })).toContain("invalid_method");
    expect(codes({ ...base, siteId: "x" })).toContain("invalid_site");
    expect(codes({ ...base, secret: 1 })).toContain("unknown_property");
    expect(codes({ ...base, number: "a\nb" })).toContain("line_break");
  });

  it("names its records and knows when it is overdue", () => {
    const r = validateIntake(base);
    if (!r.ok) throw new Error("not valid");
    const intake: Intake = r.value;
    expect(intakeRecords(intake)).toEqual({ agents: [agent], objects: [object] });
    expect(intakeOverdue(intake, "2026-12-02")).toBe(true);
    expect(intakeOverdue(intake, "2026-12-01")).toBe(false);
  });
});
