// What a treatment's next save sends (T-170d1, D-466): the stored treatment
// with the form's work over it, an emptied box removing a value, the cost
// only when the person may see it, an approval only as given.
import { describe, expect, it } from "vitest";
import { nextTreatment, workForm, type Treatment } from "./Conservation";

const STORED: Treatment = {
  id: "11111111-1111-4111-8111-111111111111",
  recordId: "22222222-2222-4222-8222-222222222222",
  status: "approved",
  proposedOn: "2026-11-02",
  proposedBy: "33333333-3333-4333-8333-333333333333",
  proposal: "An invented crack across the base.",
  approval: { by: "44444444-4444-4444-8444-444444444444", on: "2026-11-03" },
  conservator: "Invented Conservator",
  materials: "Invented adhesive",
  beforePhotos: ["55555555-5555-4555-8555-555555555555"],
  cost: { amount: "450", currency: "USD" },
};

describe("nextTreatment", () => {
  it("keeps what the service fixed and sends the form's work, trimmed", () => {
    const form = { ...workForm(STORED), completedOn: " 2026-12-01 ", materials: " " };
    expect(nextTreatment(STORED, form, "completed", { withCost: true })).toEqual({
      recordId: STORED.recordId,
      status: "completed",
      proposedOn: "2026-11-02",
      proposal: STORED.proposal,
      approval: STORED.approval,
      beforePhotos: STORED.beforePhotos,
      conservator: "Invented Conservator",
      completedOn: "2026-12-01",
      cost: { amount: "450", currency: "USD" },
    });
  });

  it("sends the day to look at it again, and takes an emptied one off (S-634)", () => {
    const form = { ...workForm(STORED), recallOn: " 2028-12-01 " };
    expect(nextTreatment(STORED, form, "completed", { withCost: true }).recallOn).toBe(
      "2028-12-01",
    );
    const again = { ...STORED, recallOn: "2028-12-01" };
    expect(workForm(again).recallOn).toBe("2028-12-01");
    expect(
      nextTreatment(again, { ...workForm(again), recallOn: "" }, "approved", { withCost: true }),
    ).not.toHaveProperty("recallOn");
  });

  it("leaves the cost to the server for someone who can't see it", () => {
    const body = nextTreatment(STORED, workForm(STORED), "approved", { withCost: false });
    expect(body.cost).toBeUndefined();
  });

  it("approves in the saver's name, and never sends the proposer or the ID", () => {
    const proposed: Treatment = { ...STORED, status: "proposed" };
    delete (proposed as { approval?: unknown }).approval;
    const approval = { by: "66666666-6666-4666-8666-666666666666", on: "2026-12-14" };
    const body = nextTreatment(proposed, workForm(proposed), "approved", {
      approval,
      withCost: true,
    });
    expect(body.approval).toEqual(approval);
    expect(body).not.toHaveProperty("id");
    expect(body).not.toHaveProperty("proposedBy");
  });

  it("sends the photographs chosen on the form (T-170d3)", () => {
    const after = ["77777777-7777-4777-8777-777777777777"];
    const body = nextTreatment(
      STORED,
      { ...workForm(STORED), beforePhotos: [], afterPhotos: after },
      "approved",
      { withCost: true },
    );
    expect(body.beforePhotos).toBeUndefined();
    expect(body.afterPhotos).toEqual(after);
  });
});
