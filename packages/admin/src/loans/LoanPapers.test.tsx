// @vitest-environment jsdom
// A loan's papers and reminders on screen (S-472): the agreement filled in
// and ready to sign, the organization's own wording saved over the starter,
// the receipt with each item's condition both ways, the signed agreement and
// the close recorded on the loan, and reminders for loans due back. Every
// person, loan and record here is invented.
import { cleanup, fireEvent, screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { afterEach, describe, expect, it, vi } from "vitest";
import { ORG_A, SITE_1, fakeServer, me, renderAt } from "../testing.fixtures";

afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
});

const A1 = {
  siteId: SITE_1,
  organizationId: ORG_A,
  siteName: "Invented archive site",
  organizationName: "Invented Archive",
};
const LOAN = "b1111111-1111-4111-8111-111111111111";
const OTHER = "b2222222-2222-4222-8222-222222222222";
const LANTERN = "e1111111-1111-4111-8111-111111111111";
const BORROWER = "e3333333-3333-4333-8333-333333333333";

const loanOf = (change: Record<string, unknown> = {}) => ({
  id: LOAN,
  organizationId: ORG_A,
  number: "LO-1",
  direction: "out",
  agentId: BORROWER,
  beginOn: "2026-06-01",
  endOn: "2026-10-31",
  status: "requested",
  statusOn: "2026-05-20",
  items: [{ recordId: LANTERN }],
  ...change,
});
const itemOf = (change: Record<string, unknown> = {}) => ({
  recordId: LANTERN,
  started: null,
  ended: null,
  out: false,
  settledBy: null,
  continues: null,
  dueBack: null,
  dueMatchesLoan: true,
  movedSince: false,
  ...change,
});
const detail = (
  loan: ReturnType<typeof loanOf>,
  item: ReturnType<typeof itemOf>,
  phase: string,
  unsettled: string[] = [LANTERN],
) => ({
  loan,
  version: 4,
  restricted: false,
  state: { loan, phase, items: [item], unsettled, problems: [] },
  fitWarnings: [],
});
const PAPER = {
  loanId: LOAN,
  number: "LO-1",
  direction: "out",
  organizationName: "Invented Archive",
  otherParty: "Invented Coastal Museum",
  wordingVersion: 0,
  paragraphs: ["Invented Archive agrees to lend.", "Return by October 31, 2026."],
  items: [{ recordId: LANTERN, title: "Brass lantern" }],
};

describe("a loan's agreement and receipt (S-472)", () => {
  it("prints the agreement with its items and both signatures", async () => {
    const printed = vi.fn();
    vi.stubGlobal("print", printed);
    fakeServer({
      "GET /api/me": () => [200, me([A1])],
      [`GET /api/loans/${LOAN}/agreement`]: () => [200, PAPER],
    });
    renderAt(`/loans/${LOAN}/agreement`);
    expect(await screen.findByText("Invented Archive agrees to lend.")).toBeTruthy();
    expect(screen.getByRole("cell", { name: "Brass lantern" })).toBeTruthy();
    expect(screen.getByText(/Signed for Invented Coastal Museum/)).toBeTruthy();
    expect(screen.getByText(/starter wording/)).toBeTruthy();
    fireEvent.click(screen.getByRole("button", { name: "Print the agreement" }));
    expect(printed).toHaveBeenCalledOnce();
  });

  it("says who may see it when the server refuses", async () => {
    fakeServer({
      "GET /api/me": () => [200, me([A1])],
      [`GET /api/loans/${LOAN}/agreement`]: () => [403, { error: "not_permitted" }],
    });
    renderAt(`/loans/${LOAN}/agreement`);
    expect(await screen.findByText(/Only people who may edit every record/)).toBeTruthy();
  });

  it("puts each item's condition both ways on the receipt", async () => {
    const check = (reason: string, condition: string, checkedOn: string, loanId = LOAN) => ({
      reason,
      condition,
      checkedOn,
      loanId,
      checkedBy: "Invented Registrar",
      recordedAt: `${checkedOn}T10:00:00.000Z`,
    });
    const moved = (movedOn: string) => ({
      id: "f",
      recordId: LANTERN,
      locationId: "x",
      movedOn,
      reason: "r",
    });
    fakeServer({
      "GET /api/me": () => [200, me([A1])],
      [`GET /api/loans/${LOAN}/agreement`]: () => [200, PAPER],
      [`GET /api/loans/${LOAN}`]: () => [
        200,
        detail(
          loanOf({ status: "agreed" }),
          itemOf({ started: moved("2026-06-02"), ended: moved("2026-10-20") }),
          "returned",
          [],
        ),
      ],
      [`GET /api/records/${LANTERN}/condition-checks`]: () => [
        200,
        {
          checks: [
            check("loan_out", "good", "2026-06-01"),
            check("loan_return", "fair", "2026-10-20"),
            check("loan_out", "needs_conservation", "2026-12-01", OTHER),
          ],
        },
      ],
    });
    renderAt(`/loans/${LOAN}/receipt`);
    const row = (await screen.findByRole("cell", { name: "Brass lantern" })).closest("tr");
    if (row === null) throw new Error("no row");
    await waitFor(() => {
      expect(within(row).getByText(/^Good \(Invented Registrar/)).toBeTruthy();
    });
    expect(within(row).getByText(/^Fair \(Invented Registrar/)).toBeTruthy();
    expect(row.textContent).not.toContain("Needs conservation");
  });
});

describe("a loan's next steps (S-472)", () => {
  it("records the signed agreement on the loan, from the version read", async () => {
    const user = userEvent.setup();
    const v = detail(loanOf(), itemOf(), "requested", []);
    const sent = fakeServer({
      "GET /api/me": () => [200, me([A1])],
      "GET /api/loans": () => [200, { loans: [v] }],
      [`GET /api/loans/${LOAN}`]: () => [200, v],
      [`PUT /api/loans/${LOAN}`]: () => [200, v],
    });
    renderAt(`/loans/${LOAN}`);
    await user.click(await screen.findByRole("button", { name: "Record the signed agreement" }));
    fireEvent.change(screen.getByLabelText("Signed on"), { target: { value: "2026-05-28" } });
    await user.type(screen.getByRole("textbox", { name: "Authorized by" }), "The board");
    // Nothing can leave before it is agreed.
    expect(screen.queryByRole("link", { name: "Send the items out" })).toBeNull();
    await user.click(screen.getByRole("button", { name: "Mark the loan as agreed" }));
    await waitFor(() => {
      expect(sent.some((s) => s.method === "PUT")).toBe(true);
    });
    const put = sent.find((s) => s.method === "PUT");
    expect(put?.headers["if-match"]).toBe('"v4"');
    expect((put?.body as { loan: unknown }).loan).toEqual({
      number: "LO-1",
      direction: "out",
      agentId: BORROWER,
      beginOn: "2026-06-01",
      endOn: "2026-10-31",
      status: "agreed",
      statusOn: "2026-05-28",
      authorisedBy: "The board",
      authorisedOn: "2026-05-28",
      items: [{ recordId: LANTERN }],
    });
  });

  it("offers the move wizards when something can move, and the close when nothing is owed", async () => {
    const user = userEvent.setup();
    const agreed = detail(loanOf({ status: "agreed" }), itemOf(), "agreed");
    fakeServer({
      "GET /api/me": () => [200, me([A1])],
      [`GET /api/loans/${LOAN}`]: () => [200, agreed],
    });
    renderAt(`/loans/${LOAN}`);
    expect(
      (await screen.findByRole("link", { name: "Send the items out" })).getAttribute("href"),
    ).toBe(`/sites/${SITE_1}/wizards/loan-send?loan=${LOAN}`);
    expect(screen.queryByRole("button", { name: "Close the loan" })).toBeNull();
    cleanup();
    const back = detail(
      loanOf({ status: "agreed" }),
      itemOf({ settledBy: "returned" }),
      "returned",
      [],
    );
    const sent = fakeServer({
      "GET /api/me": () => [200, me([A1])],
      [`GET /api/loans/${LOAN}`]: () => [200, back],
      [`PUT /api/loans/${LOAN}`]: () => [412, { error: "version_conflict" }],
    });
    renderAt(`/loans/${LOAN}`);
    await user.click(await screen.findByRole("button", { name: "Close the loan" }));
    expect(await screen.findByText(/Someone saved this loan since/)).toBeTruthy();
    expect(
      (sent.find((s) => s.method === "PUT")?.body as { loan: { status: string } }).loan.status,
    ).toBe("closed");
  });
});

describe("the agreement's wording (S-472)", () => {
  const wordings = (mayChange: boolean, version = 0) => ({
    mayChange,
    blanks: [{ key: "number", means: "The loan's number" }],
    wordings: [
      { direction: "out", version, body: "Lend {{number}}" },
      { direction: "in", version: 2, body: "Borrow {{number}}" },
    ],
  });

  it("saves the first wording as new and a later one from its version", async () => {
    const user = userEvent.setup();
    const sent = fakeServer({
      "GET /api/me": () => [200, me([A1])],
      "GET /api/loan-agreement-wordings": () => [200, wordings(true)],
      "PUT /api/loan-agreement-wordings/out": () => [200, {}],
      "PUT /api/loan-agreement-wordings/in": () => [
        422,
        {
          error: "invalid",
          issues: [
            { path: ["body"], code: "unknown_blank", message: 'There is no blank called "x".' },
          ],
        },
      ],
    });
    renderAt("/loans/agreement-wording");
    const out = await screen.findByRole("textbox", { name: "Loans out: wording" });
    fireEvent.change(out, { target: { value: "Ours {{number}}" } });
    await user.click(screen.getByRole("button", { name: "Save the wording for Loans out" }));
    fireEvent.change(screen.getByRole("textbox", { name: "Loans in: wording" }), {
      target: { value: "{{x}}" },
    });
    await user.click(screen.getByRole("button", { name: "Save the wording for Loans in" }));
    expect(await screen.findByText(/There is no blank called "x"/)).toBeTruthy();
    const puts = sent.filter((s) => s.method === "PUT");
    expect(puts.map((p) => [p.headers["if-none-match"], p.headers["if-match"]])).toEqual([
      ["*", undefined],
      [undefined, '"v2"'],
    ]);
    expect(puts[0]?.body).toEqual({ body: "Ours {{number}}" });
  });

  it("is only read by people who may not change it", async () => {
    fakeServer({
      "GET /api/me": () => [200, me([A1])],
      "GET /api/loan-agreement-wordings": () => [200, wordings(false)],
    });
    renderAt("/loans/agreement-wording");
    expect(await screen.findByText(/Changing it takes a role/)).toBeTruthy();
    expect(screen.queryByRole("button", { name: /Save the wording/ })).toBeNull();
  });
});

describe("loans due back soon (S-472)", () => {
  const due = [
    { loanId: LOAN, number: "LO-1", direction: "out", endOn: "2026-10-31", overdue: true, owed: 2 },
    {
      loanId: OTHER,
      number: "LI-9",
      direction: "in",
      endOn: "2026-12-31",
      overdue: false,
      owed: 1,
    },
  ];

  it("reminds staff about the loans ticked, and says which were left out", async () => {
    const user = userEvent.setup();
    const sent = fakeServer({
      "GET /api/me": () => [200, me([A1])],
      "GET /api/loans": () => [200, { loans: [] }],
      "GET /api/loans/due?withinDays=30": () => [200, { loans: due, canRemind: true }],
      "POST /api/loan-reminders": () => [
        200,
        { sent: 3, reminded: 1, skipped: [{ loanId: OTHER, why: "recently_reminded" }] },
      ],
    });
    renderAt("/loans/due");
    await user.click(await screen.findByRole("checkbox", { name: "Remind staff about LO-1" }));
    await user.click(screen.getByRole("checkbox", { name: "Remind staff about LI-9" }));
    await user.type(screen.getByRole("textbox", { name: /A note to add/ }), "Call the courier");
    await user.click(screen.getByRole("button", { name: "Send reminders for 2 loans" }));
    expect(
      await screen.findByText("1 loan reminded: 3 emails are on the way to staff."),
    ).toBeTruthy();
    expect(screen.getByText("LI-9: a reminder went out in the last 7 days")).toBeTruthy();
    expect(sent.find((s) => s.method === "POST")?.body).toEqual({
      loanIds: [LOAN, OTHER],
      note: "Call the courier",
    });
  });

  it("says email isn't set up instead of offering a button that can't work", async () => {
    fakeServer({
      "GET /api/me": () => [200, me([A1])],
      "GET /api/loans/due?withinDays=30": () => [200, { loans: due, canRemind: false }],
    });
    renderAt("/loans/due");
    expect(await screen.findByText(/until email is set up/)).toBeTruthy();
    expect(screen.queryByRole("button", { name: /Send/ })).toBeNull();
    expect(screen.queryByRole("checkbox", { name: /Remind staff/ })).toBeNull();
  });
});

describe("papers and reminders that say what happened (S-1806, S-1807)", () => {
  it("doesn't offer the receipt to print until the conditions are read", async () => {
    const moved = {
      id: "f",
      recordId: LANTERN,
      locationId: "x",
      movedOn: "2026-06-02",
      reason: "r",
    };
    fakeServer({
      "GET /api/me": () => [200, me([A1])],
      [`GET /api/loans/${LOAN}/agreement`]: () => [200, PAPER],
      [`GET /api/loans/${LOAN}`]: () => [
        200,
        detail(loanOf({ status: "agreed" }), itemOf({ started: moved }), "on_loan"),
      ],
      [`GET /api/records/${LANTERN}/condition-checks`]: () => [200, { checks: [] }],
    });
    const answer = globalThis.fetch;
    let release: () => void = () => undefined;
    const held = new Promise<void>((resolve) => {
      release = resolve;
    });
    let asked = false;
    vi.stubGlobal("fetch", async (input: string, init?: RequestInit) => {
      if (input.endsWith("/condition-checks")) {
        asked = true;
        await held;
      }
      return answer(input, init);
    });
    renderAt(`/loans/${LOAN}/receipt`);
    await waitFor(() => {
      expect(asked).toBe(true);
    });
    expect(screen.queryByRole("button", { name: "Print the receipt" })).toBeNull();
    release();
    expect(await screen.findByRole("button", { name: "Print the receipt" })).toBeTruthy();
  });

  const words = (body: string, version: number) => ({
    mayChange: true,
    blanks: [],
    wordings: [
      { direction: "out", version, body, savedBy: "Ada", savedAt: "2026-06-01T15:00:00Z" },
    ],
  });

  it("says the wording was saved, though its form is drawn again", async () => {
    const user = userEvent.setup();
    let now = words("Lend", 1);
    fakeServer({
      "GET /api/me": () => [200, me([A1])],
      "GET /api/loan-agreement-wordings": () => [200, now],
      "PUT /api/loan-agreement-wordings/out": () => {
        now = words("Ours", 2);
        return [200, {}];
      },
    });
    renderAt("/loans/agreement-wording");
    const box = await screen.findByRole("textbox", { name: "Loans out: wording" });
    fireEvent.change(box, { target: { value: "Ours" } });
    await user.click(screen.getByRole("button", { name: "Save the wording for Loans out" }));
    expect(await screen.findByText("Saved.")).toBeTruthy();
    fireEvent.change(screen.getByRole("textbox", { name: "Loans out: wording" }), {
      target: { value: "Ours, again" },
    });
    expect(screen.queryByText("Saved.")).toBeNull();
  });

  it("says someone else saved the wording, not only to try again", async () => {
    const user = userEvent.setup();
    fakeServer({
      "GET /api/me": () => [200, me([A1])],
      "GET /api/loan-agreement-wordings": () => [200, words("Lend", 1)],
      "PUT /api/loan-agreement-wordings/out": () => [412, { error: "version_conflict" }],
    });
    renderAt("/loans/agreement-wording");
    const box = await screen.findByRole("textbox", { name: "Loans out: wording" });
    fireEvent.change(box, { target: { value: "Ours" } });
    await user.click(screen.getByRole("button", { name: "Save the wording for Loans out" }));
    expect(await screen.findByText(/Someone else saved this wording/)).toBeTruthy();
  });

  const loanDue = (n: number) => ({
    loanId: `b0000000-0000-4000-8000-${String(n).padStart(12, "0")}`,
    number: `LO-${String(n)}`,
    direction: "out",
    endOn: "2026-10-31",
    overdue: true,
    owed: 1,
  });

  it("names a loan left out though it has gone from the list since", async () => {
    const user = userEvent.setup();
    let loans = [loanDue(1), loanDue(2)];
    fakeServer({
      "GET /api/me": () => [200, me([A1])],
      "GET /api/loans/due?withinDays=30": () => [200, { loans, canRemind: true }],
      "POST /api/loan-reminders": () => {
        loans = [loanDue(2)];
        return [
          200,
          { sent: 0, reminded: 0, skipped: [{ loanId: loanDue(1).loanId, why: "not_due" }] },
        ];
      },
    });
    renderAt("/loans/due");
    await user.click(await screen.findByRole("checkbox", { name: "Remind staff about LO-1" }));
    await user.click(screen.getByRole("button", { name: "Send a reminder for 1 loan" }));
    await waitFor(() => {
      expect(screen.queryByRole("checkbox", { name: "Remind staff about LO-1" })).toBeNull();
    });
    expect(
      within(screen.getByRole("list", { name: /left out/i })).getByText(/^LO-1: /),
    ).toBeTruthy();
  });

  it("keeps the loans past the first hundred ticked, and says so", async () => {
    const loans = Array.from({ length: 102 }, (_, i) => loanDue(i + 1));
    const sent = fakeServer({
      "GET /api/me": () => [200, me([A1])],
      "GET /api/loans/due?withinDays=30": () => [200, { loans, canRemind: true }],
      "POST /api/loan-reminders": () => [200, { sent: 1, reminded: 100, skipped: [] }],
    });
    renderAt("/loans/due");
    await screen.findByRole("checkbox", { name: "Remind staff about LO-1" });
    for (const box of screen.getAllByRole("checkbox")) fireEvent.click(box);
    expect(screen.getByText(/At most 100 are sent at once. The other 2 loans stay/)).toBeTruthy();
    fireEvent.click(screen.getByRole("button", { name: "Send reminders for 100 loans" }));
    expect(await screen.findByRole("button", { name: "Send reminders for 2 loans" })).toBeTruthy();
    const post = sent.find((s) => s.method === "POST");
    expect((post?.body as { loanIds: string[] }).loanIds).toHaveLength(100);
  });
});
