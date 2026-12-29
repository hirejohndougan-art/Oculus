// @vitest-environment jsdom
// "Lend an item" (T-184) on the wizard framework (T-179): the borrower from
// the catalog, the purpose, dates, items, value and terms, and a loan
// request saved through the ordinary loan route; "not sure" answers are
// never sent. Every name here is invented.
import { cleanup, fireEvent, screen, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { afterEach, describe, expect, it, vi } from "vitest";
import { SITE_1, fakeServer, me, renderAt } from "../testing.fixtures";
import { A1 } from "../records/records.fixtures";
import { conditionChecks, decodeLoan, loanAnswerText, loanBody, LOAN_STEPS } from "./AddLoan";

afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
});

const BORROWER = "e3333333-3333-4333-8333-333333333333";
const PRINT = "e2222222-2222-4222-8222-222222222222";
const LOAN = "b1111111-1111-4111-8111-111111111111";

describe("Lend an item (T-184)", () => {
  it("asks who, why, when and which, then saves a loan request", async () => {
    const user = userEvent.setup();
    const sent = fakeServer({
      "GET /api/me": () => [200, me([A1])],
      "GET /api/working-site": () => [200, { createKinds: ["object"], review: false }],
      "GET /api/records?q=Invented&limit=25": () => [
        200,
        {
          records: [
            { recordId: BORROWER, title: "Invented Museum", kind: "agent" },
            { recordId: PRINT, title: "Invented print", kind: "object" },
          ],
          next: null,
        },
      ],
      "GET /api/loans": () => [200, { loans: [] }],
      [`POST /api/records/${PRINT}/condition-checks`]: () => [201, { id: "c" }],
      "POST /api/loans": () => [
        201,
        { loan: { id: LOAN, number: "2026-L-1" }, version: 1, state: {}, restricted: false },
      ],
    });
    renderAt(`/sites/${SITE_1}/wizards/add-loan`);
    await screen.findByRole("heading", { name: "Who is borrowing it? (required)" });
    await user.type(screen.getByRole("searchbox", { name: /Find the borrower/ }), "Invented");
    await user.click(screen.getByRole("button", { name: /Search/ }));
    await user.click(await screen.findByRole("button", { name: /Choose/ }));
    await user.click(screen.getByRole("button", { name: "Next" }));
    await screen.findByRole("heading", { name: "Why is it being borrowed?" });
    await user.type(screen.getByRole("textbox", { name: /Purpose/ }), "An exhibit");
    await user.click(screen.getByRole("button", { name: "Next" }));
    await screen.findByRole("heading", { name: "From when until when? (required)" });
    fireEvent.change(screen.getByLabelText("Goes out on"), { target: { value: "2026-06-01" } });
    fireEvent.change(screen.getByLabelText("Due back on"), { target: { value: "2026-09-01" } });
    await user.click(screen.getByRole("button", { name: "Next" }));
    await screen.findByRole("heading", { name: "Which items are going? (required)" });
    await user.type(screen.getByRole("searchbox", { name: /Find an item/ }), "Invented");
    await user.click(screen.getByRole("button", { name: /Search/ }));
    await user.click(await within(screen.getByRole("main")).findByRole("button", { name: /Add/ }));
    await user.click(screen.getByRole("button", { name: "Next" }));
    await screen.findByRole("heading", { name: "What condition is it in before it leaves?" });
    await user.click(screen.getByRole("button", { name: /Condition found/ }));
    await user.click(await screen.findByRole("option", { name: "Good" }));
    await user.type(screen.getByRole("textbox", { name: /Checked by/ }), "Invented Registrar");
    await user.click(screen.getByRole("button", { name: "Next" }));
    await screen.findByRole("heading", { name: "What is it worth, and who insures it?" });
    await user.type(screen.getByRole("textbox", { name: /^Value/ }), "99");
    await user.click(screen.getByRole("button", { name: "Not sure" }));
    await screen.findByRole("heading", { name: "Are there conditions of the loan?" });
    await user.click(screen.getByRole("button", { name: "Not sure" }));
    await screen.findByRole("heading", { name: "What is the loan's number? (required)" });
    await user.type(screen.getByRole("textbox", { name: /Loan number/ }), "2026-L-1");
    await user.click(screen.getByRole("button", { name: "Next" }));
    await screen.findByRole("heading", { name: "Check your answers" });
    await user.click(await screen.findByRole("button", { name: "Save the loan request" }));
    expect(await screen.findByText(/Saved loan 2026-L-1 as a loan request/)).toBeTruthy();
    const post = sent.find((s) => s.method === "POST" && s.path === "/api/loans");
    const loan = (post?.body as { loan: Record<string, unknown> }).loan;
    expect(loan).toMatchObject({
      direction: "out",
      number: "2026-L-1",
      agentId: BORROWER,
      beginOn: "2026-06-01",
      endOn: "2026-09-01",
      status: "requested",
      purpose: "An exhibit",
      items: [{ recordId: PRINT }],
    });
    // The server gives it its ID and organization, and refuses a loan that
    // brings its own (S-472: the wizard's loans were never saved).
    expect(loan).not.toHaveProperty("id");
    expect(loan).not.toHaveProperty("organizationId");
    // The check before it leaves is recorded on the item, for this loan.
    const check = sent.find((s) => s.path === `/api/records/${PRINT}/condition-checks`);
    expect((check?.body as { check: Record<string, unknown> }).check).toMatchObject({
      condition: "good",
      checkedBy: "Invented Registrar",
      reason: "loan_out",
      loanId: LOAN,
    });
    // "Not sure": the value typed first isn't sent.
    expect(loan).not.toHaveProperty("valuation");
  });

  it("builds the loan from the answers and reads back only its own shape", () => {
    const answers = decodeLoan({
      agentId: BORROWER,
      beginOn: "2026-06-01",
      endOn: "2026-09-01",
      number: " N-1 ",
      amount: "10.50",
      currency: "usd",
      items: [{ recordId: PRINT, title: "Print" }],
    });
    if (answers === undefined) throw new Error("expected answers");
    const body = loanBody(answers, [], "2026-05-01");
    expect(body).toMatchObject({
      number: "N-1",
      valuation: { amount: "10.50", currency: "USD" },
      statusOn: "2026-05-01",
    });
    expect(loanBody(answers, ["value"], "2026-05-01")).not.toHaveProperty("valuation");
    expect(decodeLoan({ items: "x" })).toBeUndefined();
    expect(decodeLoan({ number: 3 })).toBeUndefined();
    const dates = LOAN_STEPS.find((s) => s.key === "dates");
    if (dates === undefined) throw new Error("no step");
    expect(loanAnswerText(dates, answers)).toBe("2026-06-01 to 2026-09-01");
  });

  it("says every answer in the review, and sends none of a step answered not sure (S-1809)", () => {
    const answers = decodeLoan({
      amount: "10.50",
      insurance: "Invented Mutual",
      terms: "Keep it dry",
      authorisedBy: "The board",
    });
    if (answers === undefined) throw new Error("expected answers");
    const text = (key: string) => {
      const step = LOAN_STEPS.find((s) => s.key === key);
      if (step === undefined) throw new Error("no step");
      return loanAnswerText(step, answers);
    };
    expect(text("value")).toBe("10.50 USD; Insurance: Invented Mutual");
    expect(text("terms")).toMatch(/^Keep it dry; .*: The board$/);
    expect(loanBody(answers, [], "2026-05-01")).toMatchObject({ authorisedBy: "The board" });
    const unsure = loanBody(answers, ["terms"], "2026-05-01");
    expect(unsure).not.toHaveProperty("terms");
    expect(unsure).not.toHaveProperty("authorisedBy");
  });

  it("makes a loan-out condition check for each item, and none when not sure or unanswered", () => {
    const answers = decodeLoan({
      condition: "fair",
      checkedBy: " Invented Registrar ",
      conditionNote: "A small scratch",
      items: [
        { recordId: PRINT, title: "Print" },
        { recordId: BORROWER, title: "Other" },
      ],
    });
    if (answers === undefined) throw new Error("expected answers");
    const checks = conditionChecks(answers, [], LOAN, "2026-05-01");
    expect(checks.map((c) => c.recordId)).toEqual([PRINT, BORROWER]);
    expect(checks[0]?.check).toEqual({
      checkedOn: "2026-05-01",
      checkedBy: "Invented Registrar",
      condition: "fair",
      reason: "loan_out",
      loanId: LOAN,
      note: "A small scratch",
    });
    expect(conditionChecks(answers, ["condition"], LOAN, "2026-05-01")).toEqual([]);
    expect(conditionChecks({ ...answers, checkedBy: "" }, [], LOAN, "2026-05-01")).toEqual([]);
  });
});
