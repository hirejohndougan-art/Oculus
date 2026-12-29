// @vitest-environment jsdom
// The loan screens (T-076b2, D-191, D-196): the book, one loan with its
// items and history, the overdue list beside the unexplained moves, a
// restricted loan with nothing a reader may not see, the "never sent"
// mark (with a version, after asking), a stale version said in words, and
// the sidebar's links only for people who can read loans. Every person,
// loan and record here is invented.
import { cleanup, screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { afterEach, describe, expect, it, vi } from "vitest";
import { ORG_A, SITE_1, fakeServer, me, renderAt, type Reply } from "../testing.fixtures";
import { statusText } from "./model";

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
const LOAN_1 = "b1111111-1111-4111-8111-111111111111";
const LOAN_2 = "b2222222-2222-4222-8222-222222222222";
const LANTERN = "e1111111-1111-4111-8111-111111111111";
const PRINT = "e2222222-2222-4222-8222-222222222222";
const BORROWER = "e3333333-3333-4333-8333-333333333333";
const MOVE_A = "f1111111-1111-4111-8111-111111111111";
const MOVE_B = "f2222222-2222-4222-8222-222222222222";

function itemState(recordId: string, change: Record<string, unknown> = {}) {
  return {
    recordId,
    started: null,
    ended: null,
    out: false,
    settledBy: null,
    continues: null,
    dueBack: null,
    dueMatchesLoan: true,
    movedSince: false,
    ...change,
  };
}

function loan(id: string, number: string, change: Record<string, unknown> = {}) {
  return {
    id,
    organizationId: ORG_A,
    number,
    direction: "out",
    agentId: BORROWER,
    beginOn: "2026-06-01",
    endOn: "2026-10-31",
    status: "agreed",
    statusOn: "2026-05-20",
    purpose: "Invented exhibition",
    valuation: { amount: "2500.00", currency: "USD" },
    insurance: "Invented Mutual policy 77",
    items: [{ recordId: LANTERN }, { recordId: PRINT }],
    ...change,
  };
}

function view(body: ReturnType<typeof loan>, phase: string, items: unknown[], extra = {}) {
  return {
    loan: body,
    version: 2,
    restricted: false,
    state: { loan: body, phase, items, unsettled: [LANTERN], problems: [], ...extra },
  };
}

const WHOLE = view(loan(LOAN_1, "LO-2026-001"), "part_returned", [
  itemState(LANTERN, {
    started: {
      id: MOVE_A,
      recordId: LANTERN,
      locationId: "x",
      movedOn: "2026-06-03",
      reason: "loan_out",
    },
    out: true,
    dueBack: "2026-10-31",
    dueMatchesLoan: false,
    movedSince: true,
  }),
  itemState(PRINT),
]);

const RESTRICTED_BODY = {
  id: LOAN_2,
  organizationId: ORG_A,
  number: "LO-2026-002",
  direction: "out",
  beginOn: "2026-06-01",
  endOn: "2026-10-31",
  status: "agreed",
  statusOn: "2026-05-20",
  purpose: "Invented loan to a hall",
  items: [{ recordId: PRINT }],
  restricted: true,
};
const RESTRICTED = {
  loan: RESTRICTED_BODY,
  version: 1,
  restricted: true,
  state: {
    loan: RESTRICTED_BODY,
    phase: "agreed",
    items: [itemState(PRINT)],
    unsettled: [PRINT],
    problems: [],
  },
};

function server(routes: Record<string, Reply | ((s: unknown) => Reply)>) {
  return fakeServer({
    "GET /api/me": [200, me([A1])],
    "GET /api/working-site": [200, { createKinds: ["object"], review: false }],
    [`GET /api/records/${LANTERN}`]: [200, { record: { title: "Invented brass lantern" } }],
    [`GET /api/records/${PRINT}`]: [200, { record: { title: "Invented depot print" } }],
    [`GET /api/records/${BORROWER}`]: [200, { record: { title: "Invented Coastal Museum" } }],
    ...(routes as Record<string, Reply>),
  });
}

describe("the loan book", () => {
  it("lists loans with where each stands, items not settled, and a restricted view marked", async () => {
    server({ "GET /api/loans": [200, { loans: [WHOLE, RESTRICTED] }] });
    renderAt("/loans");
    const table = await screen.findByRole("table", { name: "Loans, by number" });
    expect(within(table).getByRole("link", { name: "LO-2026-001" }).getAttribute("href")).toBe(
      `/loans/${LOAN_1}`,
    );
    expect(within(table).getByText("Partly returned: something is still owed")).toBeTruthy();
    expect(within(table).getByText("2 items, 1 not settled")).toBeTruthy();
    expect(within(table).getByText("Restricted view")).toBeTruthy();
    expect(screen.getByText(/only shown to people who may edit every record/)).toBeTruthy();
    // The restricted loan's page shows nothing the server left out.
    expect(screen.queryByText("2500.00 USD")).toBeNull();
  });

  it("filters by words and by where it stands", async () => {
    server({ "GET /api/loans": [200, { loans: [WHOLE, RESTRICTED] }] });
    renderAt("/loans");
    await screen.findByRole("table", { name: "Loans, by number" });
    await userEvent.type(screen.getByRole("textbox", { name: "Number or purpose" }), "hall");
    const table = screen.getByRole("table", { name: "Loans, by number" });
    expect(within(table).queryByText("LO-2026-001")).toBeNull();
    expect(within(table).getByText("LO-2026-002")).toBeTruthy();
  });

  it("says so when there are no loans, and when the person can't see any", async () => {
    server({ "GET /api/loans": [200, { loans: [] }] });
    renderAt("/loans");
    expect(await screen.findByText("No loans yet.")).toBeTruthy();
    cleanup();
    server({ "GET /api/loans": [403, { error: "not_permitted" }] });
    renderAt("/loans");
    expect(await screen.findByText(/You can't see loans/)).toBeTruthy();
    expect(screen.queryByRole("link", { name: "Loans and visitors" })).toBeNull();
  });

  it("gives the loan pages to someone who can read loans", async () => {
    server({ "GET /api/loans": [200, { loans: [] }] });
    renderAt("/loans");
    expect(await screen.findByRole("link", { name: "Loans and visitors" })).toBeTruthy();
    // The one search finds each of the loan pages.
    await userEvent.type(
      screen.getByRole("searchbox", { name: "Search everything" }),
      "unexplained",
    );
    const found = screen.getByRole("list", { name: "Pages" });
    expect(within(found).getByRole("link", { name: /^Unexplained moves/ })).toBeTruthy();
  });
});

describe("one loan", () => {
  it("shows the lender or borrower, valuation, insurance, items, history and what is wrong", async () => {
    server({
      [`GET /api/loans/${LOAN_1}`]: [
        200,
        {
          ...WHOLE,
          fitWarnings: [{ recordId: LANTERN, fit: false, because: "stale", check: null }],
          state: {
            ...WHOLE.state,
            problems: [{ path: ["items", 0], code: "late", message: "A move no longer fits." }],
          },
        },
      ],
      [`GET /api/loans/${LOAN_1}/history`]: [
        200,
        {
          versions: [
            { version: 1, loan: WHOLE.loan, savedBy: "u", savedAt: "2026-05-20T10:00:00.000Z" },
            { version: 2, loan: WHOLE.loan, savedBy: "u", savedAt: "2026-06-03T10:00:00.000Z" },
          ],
        },
      ],
    });
    renderAt(`/loans/${LOAN_1}`);
    expect(await screen.findByRole("heading", { name: "Loan LO-2026-001" })).toBeTruthy();
    expect(await screen.findByText("Invented Coastal Museum")).toBeTruthy();
    expect(screen.getByText("2500.00 USD")).toBeTruthy();
    expect(screen.getByText("Invented Mutual policy 77")).toBeTruthy();
    expect(
      screen.getByText(/no longer fits the move log \(1 problem\): A move no longer fits\./),
    ).toBeTruthy();
    expect(screen.getByText(/last condition check is out of date/)).toBeTruthy();
    const table = screen.getByRole("table", { name: "Items on this loan and how each stands" });
    expect(await within(table).findByText("Invented brass lantern")).toBeTruthy();
    expect(within(table).getByText(/Out with the borrower, due back/)).toBeTruthy();
    expect(within(table).getByText(/moved again after its end move was linked/)).toBeTruthy();
    expect(within(table).getByText(/due date in the move log differs/)).toBeTruthy();
    expect(within(table).getByText("Not sent yet")).toBeTruthy();
    await userEvent.click(screen.getByRole("button", { name: "Show history" }));
    const list = await screen.findByRole("list", { name: "Saved versions, oldest first" });
    expect(within(list).getAllByRole("listitem")).toHaveLength(2);
  });

  it("shows a restricted loan without lender, valuation or insurance, and no actions", async () => {
    server({
      [`GET /api/loans/${LOAN_2}`]: [200, { ...RESTRICTED, fitWarnings: [] }],
    });
    renderAt(`/loans/${LOAN_2}`);
    expect(await screen.findByRole("heading", { name: "Loan LO-2026-002" })).toBeTruthy();
    expect(screen.getByText(/only shown to people who may edit every record/)).toBeTruthy();
    expect(screen.getByText("Invented loan to a hall")).toBeTruthy();
    for (const word of ["Borrower", "Lender", "Valued at", "Insurance", "Terms"]) {
      expect(screen.queryByText(word)).toBeNull();
    }
    expect(screen.queryByRole("columnheader", { name: "Action" })).toBeNull();
    expect(screen.queryByRole("button", { name: /Mark .* as never sent/ })).toBeNull();
  });

  it("marks an item never sent after asking, with the version read and without the loan's own id", async () => {
    let saved: unknown;
    const sent = server({
      [`GET /api/loans/${LOAN_1}`]: [200, { ...WHOLE, fitWarnings: [] }],
      [`PUT /api/loans/${LOAN_1}`]: (s) => {
        saved = (s as { body: unknown }).body;
        return [200, WHOLE];
      },
    });
    renderAt(`/loans/${LOAN_1}`);
    await screen.findByRole("heading", { name: "Loan LO-2026-001" });
    // Only an item that never moved can be marked.
    expect(
      screen.queryByRole("button", { name: "Mark Invented brass lantern as never sent" }),
    ).toBeNull();
    await userEvent.click(
      await screen.findByRole("button", { name: "Mark Invented depot print as never sent" }),
    );
    expect(sent.some((s) => s.method === "PUT")).toBe(false);
    await userEvent.click(
      screen.getByRole("button", { name: "Yes, mark Invented depot print as never sent" }),
    );
    await waitFor(() => {
      expect(sent.some((s) => s.method === "PUT")).toBe(true);
    });
    const put = sent.find((s) => s.method === "PUT");
    expect(put?.headers["if-match"] ?? put?.headers["If-Match"]).toBe('"v2"');
    const body = saved as { loan: Record<string, unknown> };
    expect(Object.hasOwn(body.loan, "id")).toBe(false);
    expect(Object.hasOwn(body.loan, "organizationId")).toBe(false);
    expect(body.loan.items).toEqual([{ recordId: LANTERN }, { recordId: PRINT, notSent: true }]);
  });

  it("says a stale version in words", async () => {
    server({
      [`GET /api/loans/${LOAN_1}`]: [200, { ...WHOLE, fitWarnings: [] }],
      [`PUT /api/loans/${LOAN_1}`]: [412, { error: "version_conflict" }],
    });
    renderAt(`/loans/${LOAN_1}`);
    await userEvent.click(
      await screen.findByRole("button", { name: "Mark Invented depot print as never sent" }),
    );
    await userEvent.click(
      screen.getByRole("button", { name: "Yes, mark Invented depot print as never sent" }),
    );
    expect(await screen.findByText(/Someone saved this loan since you opened it/)).toBeTruthy();
  });

  it("says a missing loan, or one the person can't see, in one sentence", async () => {
    server({ [`GET /api/loans/${LOAN_1}`]: [404, { error: "not_found" }] });
    renderAt(`/loans/${LOAN_1}`);
    expect(
      await screen.findByText(/There is no such loan, or it is one you can't see/),
    ).toBeTruthy();
  });
});

describe("overdue loans and unexplained moves", () => {
  const MOVES = {
    departures: [
      {
        id: MOVE_A,
        recordId: LANTERN,
        locationId: "x",
        movedOn: "2026-09-02",
        reason: "departure",
      },
    ],
    loanOutMoves: [
      { id: MOVE_B, recordId: PRINT, locationId: "y", movedOn: "2026-09-03", reason: "loan_out" },
    ],
    arrivals: [],
  };

  it("lists each overdue loan's unsettled items and problems, with the unexplained count beside it", async () => {
    server({
      "GET /api/loans/overdue": [
        200,
        { loans: [{ ...WHOLE.state, problems: [{ path: [], code: "x", message: "m" }] }] },
      ],
      "GET /api/loans/unexplained-moves": [200, MOVES],
    });
    renderAt("/loans/overdue");
    const table = await screen.findByRole("table", {
      name: "Overdue loans and what is still owed on each",
    });
    expect(within(table).getByRole("link", { name: "LO-2026-001" })).toBeTruthy();
    expect(await within(table).findByText("Invented brass lantern")).toBeTruthy();
    expect(within(table).getByText(/1 problem with its links/)).toBeTruthy();
    expect(within(table).getByText(/moved after its end move was linked/)).toBeTruthy();
    expect(await screen.findByText("2 moves: see Unexplained moves.")).toBeTruthy();
  });

  it("says nothing is overdue", async () => {
    server({
      "GET /api/loans/overdue": [200, { loans: [] }],
      "GET /api/loans/unexplained-moves": [200, { departures: [], loanOutMoves: [], arrivals: [] }],
    });
    renderAt("/loans/overdue");
    expect(await screen.findByText("Nothing is overdue.")).toBeTruthy();
    expect(
      await screen.findByText("Every departure, arrival and loan out has a loan."),
    ).toBeTruthy();
  });

  it("reports the moves no loan explains in three groups", async () => {
    server({ "GET /api/loans/unexplained-moves": [200, MOVES] });
    renderAt("/loans/unexplained");
    const departures = await screen.findByRole("region", { name: "Borrowed records that left" });
    expect(await within(departures).findByText("Invented brass lantern")).toBeTruthy();
    expect(within(departures).getByText("Sent back to the lender")).toBeTruthy();
    const outs = screen.getByRole("region", { name: "Records sent out with no loan" });
    expect(await within(outs).findByText("Invented depot print")).toBeTruthy();
    const arrivals = screen.getByRole("region", { name: "Borrowed records that arrived" });
    expect(within(arrivals).getByText("None.")).toBeTruthy();
  });
});

describe("what the loan screens ask for, and say when it can't be read (S-1802)", () => {
  const move = (id: string, recordId: string) => ({
    id,
    recordId,
    locationId: "x",
    movedOn: "2026-09-02",
    reason: "departure",
  });

  it("asks for a loan's titles at once, and names no move the overdue list only counts", async () => {
    const sent = server({
      [`GET /api/loans/${LOAN_1}`]: [200, { ...WHOLE, fitWarnings: [] }],
      "GET /api/loans/overdue": [200, { loans: [WHOLE.state] }],
      "GET /api/loans/unexplained-moves": [
        200,
        { departures: [move(MOVE_A, LOAN_2)], loanOutMoves: [], arrivals: [] },
      ],
    });
    const { router } = renderAt(`/loans/${LOAN_1}`);
    await screen.findByRole("button", { name: "Mark Invented depot print as never sent" });
    expect(sent.some((s) => s.path.startsWith("/api/records/"))).toBe(false);
    await router.navigate("/loans/overdue");
    await screen.findByText("1 move: see Unexplained moves.");
    await screen.findByText("Invented brass lantern");
    expect(sent.some((s) => s.path.includes(LOAN_2))).toBe(false);
  });

  it("never says there are no unexplained moves when they couldn't be read", async () => {
    server({
      "GET /api/loans/overdue": [200, { loans: [] }],
      "GET /api/loans/unexplained-moves": [422, { error: "invalid" }],
    });
    renderAt("/loans/overdue");
    await screen.findByText("Nothing is overdue.");
    expect(await screen.findByRole("alert")).toBeTruthy();
    expect(screen.queryByText(/moves: see Unexplained/)).toBeNull();
  });
});

describe("a loan's page (S-1808)", () => {
  it("says the loan's status in the person's words", () => {
    expect(statusText("agreed")).toBe("Agreed");
    expect(statusText("requested")).toBe("Requested");
    expect(statusText("closed")).toBe("Closed");
  });

  it("says why an item couldn't be marked, in the server's words", async () => {
    server({
      [`GET /api/loans/${LOAN_1}`]: [200, { ...WHOLE, fitWarnings: [] }],
      [`PUT /api/loans/${LOAN_1}`]: [
        422,
        { error: "invalid", issues: [{ path: [], code: "x", message: "It went out already." }] },
      ],
    });
    renderAt(`/loans/${LOAN_1}`);
    await userEvent.click(
      await screen.findByRole("button", { name: "Mark Invented depot print as never sent" }),
    );
    await userEvent.click(screen.getByRole("button", { name: /^Yes, mark Invented depot/ }));
    expect(await screen.findByText("It went out already.")).toBeTruthy();
  });

  it("keeps an assessment being written while something else on the loan is saved", async () => {
    let version = 2;
    server({
      [`GET /api/loans/${LOAN_1}`]: () => [200, { ...WHOLE, version, fitWarnings: [] }],
      [`PUT /api/loans/${LOAN_1}`]: () => {
        version = 3;
        return [200, { ...WHOLE, version }];
      },
    });
    renderAt(`/loans/${LOAN_1}`);
    await userEvent.click(await screen.findByRole("button", { name: /assess/i }));
    const box = screen.getAllByRole("textbox").find((b) => b.tagName === "TEXTAREA");
    if (box === undefined) throw new Error("no box");
    await userEvent.type(box, "Sound and insured");
    await userEvent.click(
      screen.getByRole("button", { name: "Mark Invented depot print as never sent" }),
    );
    await userEvent.click(screen.getByRole("button", { name: /^Yes, mark Invented depot/ }));
    await screen.findByText(/marked as never sent/i);
    expect(screen.getByDisplayValue("Sound and insured")).toBeTruthy();
  });
});
