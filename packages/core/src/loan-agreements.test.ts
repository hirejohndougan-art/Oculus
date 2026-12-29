// Loan agreements from a template (S-472, D-690): the starters use only
// known blanks, a loan's facts fill them, a missing one prints as a line to
// write on, and nothing filled in is read for blanks again.
import { describe, expect, it } from "vitest";
import {
  BLANK_LINE,
  LOAN_AGREEMENT_BLANKS,
  LOAN_AGREEMENT_STARTERS,
  MAX_AGREEMENT_LENGTH,
  fillLoanAgreement,
  isAgreementDirection,
  validateLoanAgreementWording,
} from "./loan-agreements.js";

const codes = (input: unknown): string[] => {
  const r = validateLoanAgreementWording(input);
  return r.ok ? [] : r.issues.map((i) => i.code);
};

describe("loan agreement wording", () => {
  it("has a starter each way that passes its own check and names both parties, the dates and the terms", () => {
    for (const body of Object.values(LOAN_AGREEMENT_STARTERS)) {
      expect(validateLoanAgreementWording(body)).toEqual({ ok: true, value: body });
      for (const b of LOAN_AGREEMENT_BLANKS) expect(body).toContain(`{{${b.key}}}`);
    }
  });

  it("refuses empty, long, unprintable and unknown-blank wording, and tidies line ends", () => {
    expect(codes(3)).toEqual(["invalid_type"]);
    expect(codes("  \n ")).toEqual(["required"]);
    expect(codes("x".repeat(MAX_AGREEMENT_LENGTH + 1))).toEqual(["too_long"]);
    expect(codes("a\u0007b")).toEqual(["control_character"]);
    expect(codes("{{number}} {{price}} {{price}}")).toEqual(["unknown_blank"]);
    expect(validateLoanAgreementWording(" One\r\n\r\nTwo \r")).toEqual({
      ok: true,
      value: "One\n\nTwo",
    });
  });

  it("fills the blanks, with a line to write on where the loan says nothing", () => {
    expect(
      fillLoanAgreement("Loan {{number}} to {{ other_party }}.\n\n\nValue: {{value}}", {
        number: "LO-1",
        other_party: "Invented Museum",
        value: "  ",
      }),
    ).toEqual(["Loan LO-1 to Invented Museum.", `Value: ${BLANK_LINE}`]);
  });

  it("reads a wording in one pass, whatever is left open in it (S-1783)", () => {
    // Took time that grows with the cube of the spaces: 2,000 were seconds.
    const open = `{{${" ".repeat(2_000)}x`;
    const started = process.cpuUsage().user;
    expect(validateLoanAgreementWording(open)).toEqual({ ok: true, value: open });
    expect(fillLoanAgreement(open, {})).toEqual([open]);
    expect((process.cpuUsage().user - started) / 1000).toBeLessThan(500);
    expect(codes(`{{ number\t}} {{ no such }}`)).toEqual(["unknown_blank"]);
  });

  it("never reads a filled-in value for blanks, nor for replacement patterns", () => {
    expect(
      fillLoanAgreement("{{purpose}} / {{terms}}", { purpose: "{{terms}} $& $1", terms: "none" }),
    ).toEqual(["{{terms}} $& $1 / none"]);
  });

  it("knows the two directions only", () => {
    expect([
      isAgreementDirection("in"),
      isAgreementDirection("out"),
      isAgreementDirection("up"),
    ]).toEqual([true, true, false]);
  });
});
