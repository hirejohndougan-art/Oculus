// @vitest-environment jsdom
// "Borrow an item" (T-185) on the wizard framework (T-179): the lender from
// the catalog, why, dates, the items with the lender's numbers, condition on
// arrival, insurance, where it is kept, and a loan "in" saved through the
// ordinary loan route; "not sure" answers are never sent. Every name here is
// invented.
import { cleanup, fireEvent, screen, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { afterEach, describe, expect, it, vi } from "vitest";
import { SITE_1, fakeServer, me, renderAt } from "../testing.fixtures";
import { A1 } from "../records/records.fixtures";
import {
  arrivalChecks,
  borrowAnswerText,
  borrowBody,
  borrowNote,
  decodeBorrow,
  BORROW_STEPS,
} from "./AddBorrow";

afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
});

const LENDER = "e3333333-3333-4333-8333-333333333333";
const PRINT = "e2222222-2222-4222-8222-222222222222";
const LOAN = "b1111111-1111-4111-8111-111111111111";

describe("Borrow an item (T-185)", () => {
  it("asks who, why, when, which and what shape, then saves a loan in", async () => {
    const user = userEvent.setup();
    const sent = fakeServer({
      "GET /api/me": () => [200, me([A1])],
      "GET /api/working-site": () => [200, { createKinds: ["object"], review: false }],
      "GET /api/records?q=Invented&limit=25": () => [
        200,
        {
          records: [
            { recordId: LENDER, title: "Invented Museum", kind: "agent" },
            { recordId: PRINT, title: "Invented print", kind: "object" },
          ],
          next: null,
        },
      ],
      "GET /api/loans": () => [200, { loans: [] }],
      [`POST /api/records/${PRINT}/condition-checks`]: () => [201, { id: "c" }],
      "POST /api/loans": () => [
        201,
        { loan: { id: LOAN, number: "2026-B-1" }, version: 1, state: {}, restricted: false },
      ],
    });
    renderAt(`/sites/${SITE_1}/wizards/add-borrow`);
    await screen.findByRole("heading", { name: "Who is lending it? (required)" });
    await user.type(screen.getByRole("searchbox", { name: /Find the lender/ }), "Invented");
    await user.click(screen.getByRole("button", { name: /Search/ }));
    await user.click(await screen.findByRole("button", { name: /Choose/ }));
    await user.click(screen.getByRole("button", { name: "Next" }));
    await screen.findByRole("heading", { name: "Why is it being borrowed?" });
    await user.click(screen.getByRole("button", { name: "Not sure" }));
    await screen.findByRole("heading", { name: "From when until when? (required)" });
    fireEvent.change(screen.getByLabelText("Arrives on"), { target: { value: "2026-06-01" } });
    fireEvent.change(screen.getByLabelText("Goes back on"), { target: { value: "2026-09-01" } });
    await user.click(screen.getByRole("button", { name: "Next" }));
    await screen.findByRole("heading", { name: /Which items are coming/ });
    await user.type(screen.getByRole("searchbox", { name: /Find an item/ }), "Invented");
    await user.click(screen.getByRole("button", { name: /Search/ }));
    await user.click(await within(screen.getByRole("main")).findByRole("button", { name: /Add/ }));
    await user.type(
      await screen.findByRole("textbox", { name: /Lender's number for Invented print/ }),
      "L-77",
    );
    await user.click(screen.getByRole("button", { name: "Next" }));
    await screen.findByRole("heading", { name: "What condition is it in on arrival?" });
    await user.click(screen.getByRole("button", { name: /Condition found/ }));
    await user.click(await screen.findByRole("option", { name: "Fair" }));
    await user.type(screen.getByRole("textbox", { name: /Checked by/ }), "Invented Registrar");
    await user.click(screen.getByRole("button", { name: "Next" }));
    await screen.findByRole("heading", { name: "Who insures it, and for how much?" });
    await user.click(screen.getByRole("button", { name: /Who insures it/ }));
    await user.click(await screen.findByRole("option", { name: /The lender insures it/ }));
    await user.click(screen.getByRole("button", { name: "Next" }));
    await screen.findByRole("heading", { name: "Where will it be kept and shown?" });
    await user.type(screen.getByRole("textbox", { name: /Where it will be kept/ }), "Case 4");
    await user.click(screen.getByRole("button", { name: "Next" }));
    await screen.findByRole("heading", { name: "What is the loan's number? (required)" });
    await user.type(screen.getByRole("textbox", { name: /Loan number/ }), "2026-B-1");
    await user.click(screen.getByRole("button", { name: "Next" }));
    await screen.findByRole("heading", { name: "Check your answers" });
    await user.click(await screen.findByRole("button", { name: "Save the loan request" }));
    expect(await screen.findByText(/Saved loan in 2026-B-1 as a loan request/)).toBeTruthy();
    const post = sent.find((s) => s.method === "POST" && s.path === "/api/loans");
    const loan = (post?.body as { loan: Record<string, unknown> }).loan;
    expect(loan).toMatchObject({
      direction: "in",
      number: "2026-B-1",
      agentId: LENDER,
      beginOn: "2026-06-01",
      endOn: "2026-09-01",
      status: "requested",
      insurance: "Insured by the lender.",
      items: [{ recordId: PRINT }],
    });
    // The server gives it its ID and organization (S-472: these loans were never saved).
    expect(loan).not.toHaveProperty("id");
    expect(loan).not.toHaveProperty("organizationId");
    expect(loan).not.toHaveProperty("purpose");
    expect(String(loan.note)).toContain("Invented print (L-77)");
    expect(String(loan.note)).toContain("Kept and shown: Case 4.");
    const check = sent.find((s) => s.path === `/api/records/${PRINT}/condition-checks`);
    expect((check?.body as { check: Record<string, unknown> }).check).toMatchObject({
      condition: "fair",
      reason: "loan_in",
      loanId: LOAN,
    });
  });

  it("builds the note, the checks and the review lines from the answers", () => {
    const answers = decodeBorrow({
      agentId: LENDER,
      beginOn: "2026-06-01",
      endOn: "2026-09-01",
      number: " B-1 ",
      condition: "good",
      checkedBy: "Invented Registrar",
      keptAt: " Case 4 ",
      amount: "10.50",
      currency: "usd",
      insurer: "us",
      items: [
        { recordId: PRINT, title: "Print", ownerNumber: " L-1 " },
        { recordId: LENDER, title: "Other" },
      ],
    });
    if (answers === undefined) throw new Error("expected answers");
    expect(borrowNote(answers, [])).toBe("Lender's numbers: Print (L-1). Kept and shown: Case 4.");
    expect(borrowNote(answers, ["kept"])).toBe("Lender's numbers: Print (L-1).");
    const body = borrowBody(answers, [], "2026-05-01");
    expect(body).toMatchObject({
      direction: "in",
      number: "B-1",
      valuation: { amount: "10.50", currency: "USD" },
      insurance: "Insured by us while it is here.",
    });
    expect(borrowBody(answers, ["insurance"], "2026-05-01")).not.toHaveProperty("valuation");
    expect(arrivalChecks(answers, [], LOAN, "2026-05-01").map((c) => c.check.reason)).toEqual([
      "loan_in",
      "loan_in",
    ]);
    expect(arrivalChecks(answers, ["condition"], LOAN, "2026-05-01")).toEqual([]);
    const dates = BORROW_STEPS.find((s) => s.key === "dates");
    if (dates === undefined) throw new Error("no step");
    expect(borrowAnswerText(dates, answers)).toBe("2026-06-01 to 2026-09-01");
    expect(borrowAnswerText(dates, { ...answers, endOn: "2026-01-01" })).toBe("");
  });

  it("reads back only its own shape", () => {
    expect(decodeBorrow({ items: "x" })).toBeUndefined();
    expect(decodeBorrow({ number: 3 })).toBeUndefined();
    expect(
      decodeBorrow({ items: [{ recordId: PRINT, title: "P", ownerNumber: 4 }] }),
    ).toBeUndefined();
    expect(decodeBorrow({ items: [{ recordId: PRINT, title: "P" }] })?.items[0]?.ownerNumber).toBe(
      "",
    );
  });
});
