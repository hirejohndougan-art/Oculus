// What the "Add an assessment" form sends (T-134, D-405): trimmed, empty
// boxes left out, the percentage only when partly processed, the valuation
// only with an amount, its currency in capitals.
import { describe, expect, it } from "vitest";
import { assessmentBody, assessmentsPath, type AssessmentForm } from "./Assessments";

const FORM: AssessmentForm = {
  on: " 2026-05-01 ",
  by: " Invented Assessor ",
  condition: "fair",
  conditionNote: " ",
  housing: ["mould"],
  processing: "processed",
  processedPercent: "40",
  researchValue: "",
  priority: "high",
  linearFeet: "2.5",
  items: "",
  amount: "",
  currency: "usd",
  valuationNote: "",
  note: "",
};

describe("assessmentBody", () => {
  it("sends only what was filled in", () => {
    expect(assessmentBody(FORM)).toEqual({
      on: "2026-05-01",
      by: "Invented Assessor",
      condition: "fair",
      housing: ["mould"],
      processing: "processed",
      priority: "high",
      linearFeet: 2.5,
    });
  });

  it("sends the percentage when partly processed, and a valuation with an amount", () => {
    const body = assessmentBody({ ...FORM, processing: "partly", amount: "1250.50" });
    expect(body.processedPercent).toBe(40);
    expect(body.valuation).toEqual({ amount: "1250.50", currency: "USD" });
  });

  it("sends a number that doesn't read as one as typed, for the server to refuse", () => {
    expect(assessmentBody({ ...FORM, items: "lots" }).items).toBe("lots");
  });

  it("names the target in the address", () => {
    expect(assessmentsPath({ recordId: "a/b" })).toBe("/api/records/a%2Fb/assessments");
    expect(assessmentsPath({ containerId: "c" })).toBe("/api/storage/locations/c/assessments");
  });
});
