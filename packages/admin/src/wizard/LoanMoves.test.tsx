// @vitest-environment jsdom
// "Send out a loan" and "Return a loan" (S-472): started from a loan's page,
// each item moved through the loan's own route with the version the last one
// gave, a condition check for each item that moved, what was found before
// shown beside the return's, and a refusal in the server's words. Every
// name here is invented.
import { cleanup, screen, waitFor } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { afterEach, describe, expect, it, vi } from "vitest";
import { ORG_A, SITE_1, fakeServer, me, renderAt } from "../testing.fixtures";
import { A1 } from "../records/records.fixtures";
import {
  EMPTY_MOVE,
  carryOutLoanMove,
  checkForLoan,
  decodeLoanMove,
  goesToOther,
  isWorse,
  movableItems,
  moveChecks,
  type LoanMoveAnswers,
} from "./loanMoveRules";
import { todayText } from "./AddLoan";

afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
});

const LOAN = "b1111111-1111-4111-8111-111111111111";
const LANTERN = "e1111111-1111-4111-8111-111111111111";
const PRINT = "e2222222-2222-4222-8222-222222222222";
const BORROWER = "e3333333-3333-4333-8333-333333333333";
const HALL = "d1111111-1111-4111-8111-111111111111";
const SHELF = "d2222222-2222-4222-8222-222222222222";

const move = (recordId: string, movedOn: string) => ({
  id: `f${recordId.slice(1)}`,
  recordId,
  locationId: HALL,
  movedOn,
  reason: "loan_out",
});

function item(recordId: string, change: Record<string, unknown> = {}) {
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

function view(items: unknown[], version: number, phase: string, change = {}) {
  const loan = {
    id: LOAN,
    organizationId: ORG_A,
    number: "LO-1",
    direction: "out",
    agentId: BORROWER,
    beginOn: "2026-06-01",
    endOn: "2026-10-31",
    status: "agreed",
    statusOn: "2026-05-20",
    items: [{ recordId: LANTERN }, { recordId: PRINT }],
    ...change,
  };
  return {
    loan,
    version,
    restricted: false,
    state: { loan, phase, items, unsettled: [], problems: [] },
    fitWarnings: [],
  };
}

const PAPER = {
  loanId: LOAN,
  number: "LO-1",
  direction: "out",
  organizationName: "Invented Archive",
  otherParty: "Invented Coastal Museum",
  wordingVersion: 0,
  paragraphs: [],
  items: [
    { recordId: LANTERN, title: "Brass lantern" },
    { recordId: PRINT, title: "Depot print" },
  ],
};
const STORAGE = {
  levels: { levels: ["Room", "Shelf"] },
  levelsVersion: 0,
  profiles: [],
  locations: [
    { version: 1, location: { id: SHELF, kind: "storage", name: "Vault", level: 0 } },
    { version: 1, location: { id: HALL, kind: "external", name: "Main hall", agentId: BORROWER } },
    {
      version: 1,
      location: { id: "x", kind: "external", name: "Someone else's hall", agentId: LANTERN },
    },
  ],
};

const base = (v: unknown) => ({
  "GET /api/me": () => [200, me([A1])] as const,
  "GET /api/loans": () => [200, { loans: [v] }] as const,
  "GET /api/storage": () => [200, STORAGE] as const,
  [`GET /api/loans/${LOAN}`]: () => [200, v] as const,
  [`GET /api/loans/${LOAN}/agreement`]: () => [200, PAPER] as const,
});

describe("Send out a loan (S-472)", () => {
  it("moves each chosen item to a place of the borrower's, with a check for each", async () => {
    const user = userEvent.setup();
    const v = view([item(LANTERN), item(PRINT)], 3, "agreed");
    let version = 3;
    const sent = fakeServer({
      ...base(v),
      [`POST /api/loans/${LOAN}/moves`]: () => {
        version += 1;
        return [201, { loan: { ...v, version }, move: {}, fitWarning: null }];
      },
      [`POST /api/records/${LANTERN}/condition-checks`]: () => [201, { id: "c" }],
    });
    renderAt(`/sites/${SITE_1}/wizards/loan-send?loan=${LOAN}`);
    await screen.findByRole("heading", { name: "Which loan is leaving? (required)" });
    expect(screen.getByText("LO-1, Invented Coastal Museum")).toBeTruthy();
    const next = () => user.click(screen.getByRole("button", { name: "Next" }));
    await next();
    await screen.findByRole("heading", { name: "Which items are going now? (required)" });
    expect(screen.getByRole<HTMLInputElement>("checkbox", { name: "Depot print" }).checked).toBe(
      true,
    );
    await next();
    await screen.findByRole("heading", { name: "What condition is each item in as it leaves?" });
    await user.type(screen.getByRole("textbox", { name: "Checked by" }), "Invented Registrar");
    await user.click(screen.getByRole("button", { name: /Condition of Brass lantern/ }));
    await user.click(await screen.findByRole("option", { name: "Fair" }));
    await next();
    await screen.findByRole("heading", { name: "Where at the borrower's is it going? (required)" });
    expect(screen.queryByRole("button", { name: "Someone else's hall" })).toBeNull();
    await user.click(screen.getByRole("button", { name: "Main hall" }));
    await next();
    await screen.findByRole("heading", { name: "What day does it leave? (required)" });
    await next();
    await screen.findByRole("heading", { name: "How is it going?" });
    await user.type(screen.getByRole("textbox", { name: "How it travels" }), "Crate 2");
    await next();
    await user.click(await screen.findByRole("button", { name: "Record the items leaving" }));
    expect(await screen.findByText(/Saved loan LO-1 as sent out: 2 items/)).toBeTruthy();
    const moves = sent.filter((s) => s.path.endsWith("/moves"));
    expect(moves.map((m) => m.headers["if-match"])).toEqual(['"v3"', '"v4"']);
    expect(moves[0]?.body).toEqual({
      move: { recordId: LANTERN, locationId: HALL, movedOn: todayText(), note: "Crate 2" },
    });
    const checks = sent.filter((s) => s.path.endsWith("/condition-checks"));
    expect(checks).toHaveLength(1);
    expect((checks[0]?.body as { check: unknown }).check).toMatchObject({
      condition: "fair",
      reason: "loan_out",
      loanId: LOAN,
      checkedOn: todayText(),
    });
    expect(screen.getByRole("link", { name: /receipt/i }).getAttribute("href")).toBe(
      `/loans/${LOAN}/receipt`,
    );
  });

  it("says why nothing moved, in the server's words, and stays open", async () => {
    const user = userEvent.setup();
    const v = view([item(LANTERN)], 1, "agreed");
    const sent = fakeServer({
      ...base(v),
      "POST /api/storage/locations": () => [201, { location: { id: HALL }, version: 1 }],
      [`POST /api/loans/${LOAN}/moves`]: () => [
        422,
        {
          error: "invalid",
          issues: [{ path: ["movedOn"], code: "after_loan_end", message: "The loan has ended." }],
        },
      ],
    });
    renderAt(`/sites/${SITE_1}/wizards/loan-send`);
    await user.click(await screen.findByRole("button", { name: "Choose LO-1" }));
    await screen.findByText("LO-1, Invented Coastal Museum");
    const next = () => user.click(screen.getByRole("button", { name: "Next" }));
    await next();
    await next();
    await user.click(await screen.findByRole("button", { name: "Not sure" }));
    await user.type(
      await screen.findByRole("textbox", { name: "Another place at Invented Coastal Museum" }),
      "North gallery",
    );
    await next();
    await next();
    await user.click(await screen.findByRole("button", { name: "Not sure" }));
    await user.click(await screen.findByRole("button", { name: "Record the items leaving" }));
    expect(await screen.findByText(/Nothing was moved\. .*The loan has ended/)).toBeTruthy();
    expect(sent.find((s) => s.path === "/api/storage/locations")?.body).toEqual({
      location: { kind: "external", name: "North gallery", agentId: BORROWER },
    });
    expect(sent.some((s) => s.path.endsWith("/condition-checks") && s.method === "POST")).toBe(
      false,
    );
  });
});

describe("Return a loan (S-472)", () => {
  it("shows what was found before, warns when it is worse, and records the return", async () => {
    const user = userEvent.setup();
    const out = view(
      [item(LANTERN, { started: move(LANTERN, "2026-06-02"), out: true }), item(PRINT)],
      5,
      "on_loan",
    );
    const sent = fakeServer({
      ...base(out),
      [`GET /api/records/${LANTERN}/condition-checks`]: () => [
        200,
        {
          checks: [
            {
              checkedOn: "2026-06-01",
              checkedBy: "Invented Registrar",
              condition: "good",
              reason: "loan_out",
              loanId: LOAN,
              note: "No scratches",
              recordedAt: "2026-06-01T10:00:00.000Z",
            },
          ],
        },
      ],
      [`POST /api/loans/${LOAN}/moves`]: () => [
        201,
        { loan: view([], 6, "returned"), move: {}, fitWarning: null },
      ],
      [`POST /api/records/${LANTERN}/condition-checks`]: () => [500, { error: "internal" }],
    });
    renderAt(`/sites/${SITE_1}/wizards/loan-return?loan=${LOAN}`);
    await screen.findByText("LO-1, Invented Coastal Museum");
    const next = () => user.click(screen.getByRole("button", { name: "Next" }));
    await next();
    // Only what is out can come back.
    expect(screen.queryByRole("checkbox", { name: "Depot print" })).toBeNull();
    await next();
    expect(
      await screen.findByText(
        "Before: Good, checked by Invented Registrar on 2026-06-01. No scratches",
      ),
    ).toBeTruthy();
    await user.type(screen.getByRole("textbox", { name: "Checked by" }), "Invented Registrar");
    await user.click(screen.getByRole("button", { name: /Condition of Brass lantern/ }));
    await user.click(await screen.findByRole("option", { name: /Needs conservation/ }));
    expect(screen.getByText(/This is worse than before/)).toBeTruthy();
    await next();
    await user.type(await screen.findByRole("textbox", { name: /Find the place/ }), "vau");
    await user.click(screen.getByRole("button", { name: "Vault" }));
    await next();
    await next();
    await user.click(await screen.findByRole("button", { name: "Not sure" }));
    await user.click(await screen.findByRole("button", { name: "Record the items going back" }));
    expect(await screen.findByText(/Saved loan LO-1 as gone back: 1 item/)).toBeTruthy();
    // The item came back though its check wasn't saved: said, not moved twice.
    expect(screen.getByText(/condition check wasn't saved: Brass lantern/)).toBeTruthy();
    expect(screen.getByText(/Everything on this loan is back/)).toBeTruthy();
    expect(sent.filter((s) => s.path.endsWith("/moves"))).toHaveLength(1);
    expect(
      (sent.find((s) => s.path.endsWith("/moves"))?.body as { move: { locationId: string } }).move
        .locationId,
    ).toBe(SHELF);
  });
});

describe("Receive borrowed items (S-474)", () => {
  const LENDER_PAPER = {
    ...PAPER,
    direction: "in",
    items: [
      { recordId: LANTERN, title: "Brass lantern", lenderNumber: "L-9" },
      { recordId: PRINT, title: "Depot print" },
    ],
  };
  const INTAKE = "c1111111-1111-4111-8111-111111111111";

  it("houses what came, checks it, and makes an intake for the lender", async () => {
    const user = userEvent.setup();
    const v = view([item(LANTERN), item(PRINT)], 2, "agreed", { direction: "in", number: "LI-1" });
    const sent = fakeServer({
      ...base(v),
      [`GET /api/loans/${LOAN}/agreement`]: () => [200, LENDER_PAPER],
      [`POST /api/loans/${LOAN}/moves`]: () => [201, { loan: { ...v, version: 3 }, move: {} }],
      [`POST /api/records/${LANTERN}/condition-checks`]: () => [201, { id: "c" }],
      "POST /api/intakes": () => [201, { intake: { id: INTAKE, number: "E-7" }, version: 1 }],
    });
    renderAt(`/sites/${SITE_1}/wizards/loan-receive?loan=${LOAN}`);
    await screen.findByText("LI-1, Invented Coastal Museum");
    const next = () => user.click(screen.getByRole("button", { name: "Next" }));
    await next();
    expect(await screen.findByRole("checkbox", { name: "Brass lantern (L-9)" })).toBeTruthy();
    await user.click(screen.getByRole("checkbox", { name: "Depot print" }));
    await next();
    await user.type(await screen.findByRole("textbox", { name: "Checked by" }), "R");
    await user.click(screen.getByRole("button", { name: /Condition of Brass lantern/ }));
    await user.click(await screen.findByRole("option", { name: "Fair" }));
    await next();
    // Into our own places, not the lender's.
    await user.type(await screen.findByRole("textbox", { name: /Find the place/ }), "hall");
    expect(screen.queryByRole("button", { name: "Main hall" })).toBeNull();
    await user.clear(screen.getByRole("textbox", { name: /Find the place/ }));
    await user.type(screen.getByRole("textbox", { name: /Find the place/ }), "vault");
    await user.click(screen.getByRole("button", { name: "Vault" }));
    await next();
    await next();
    await screen.findByRole("heading", { name: /What is the entry number/ });
    await user.type(screen.getByRole("textbox"), "E-7");
    await next();
    await user.click(await screen.findByRole("button", { name: "Not sure" }));
    await user.click(await screen.findByRole("button", { name: "Record the arrival" }));
    expect(await screen.findByText(/Saved loan LI-1 as arrived: 1 item/)).toBeTruthy();
    expect(sent.find((s) => s.method === "POST" && s.path === "/api/intakes")?.body).toEqual({
      intake: {
        siteId: SITE_1,
        number: "E-7",
        status: "open",
        enteredOn: todayText(),
        reason: "loan_in",
        owner: { recordId: BORROWER, name: "Invented Coastal Museum" },
        objects: [{ description: "Brass lantern (L-9)", recordId: LANTERN, condition: "Fair" }],
        returnBy: "2026-10-31",
        loanId: LOAN,
      },
    });
    expect(
      (
        sent.find((s) => s.method === "POST" && s.path.endsWith("/condition-checks"))?.body as {
          check: { reason: string };
        }
      ).check.reason,
    ).toBe("loan_in");
    expect(
      screen.getByRole("link", { name: "Print the receipt for entry E-7" }).getAttribute("href"),
    ).toBe(`/intakes/${INTAKE}/receipt`);
  });

  it("sends borrowed items back to their lender and marks their intake returned", async () => {
    const answers: LoanMoveAnswers = {
      ...EMPTY_MOVE,
      loanId: LOAN,
      loanNumber: "LI-1",
      direction: "in",
      agentId: BORROWER,
      placeId: HALL,
      movedOn: "2026-10-30",
      items: [{ recordId: LANTERN, title: "A", going: "yes", condition: "", note: "" }],
    };
    const before = view([item(LANTERN, { out: true })], 4, "on_loan", { direction: "in" });
    const after = view([item(LANTERN, { settledBy: "departed" })], 5, "returned", {
      direction: "in",
    });
    const intakeOf = (id: string, change: Record<string, unknown> = {}) => ({
      version: 2,
      intake: {
        id,
        organizationId: ORG_A,
        siteId: SITE_1,
        number: id,
        status: "open",
        reason: "loan_in",
        loanId: LOAN,
        objects: [{ description: "A", recordId: LANTERN }],
        ...change,
      },
    });
    const sent = fakeServer({
      [`GET /api/loans/${LOAN}`]: () => [200, before],
      [`POST /api/loans/${LOAN}/moves`]: () => [201, { loan: after, move: {} }],
      "GET /api/intakes": () => [
        200,
        {
          intakes: [
            intakeOf("mine"),
            intakeOf("not-ours", { loanId: PRINT }),
            intakeOf("more-here", {
              objects: [{ recordId: LANTERN }, { description: "Its crate" }],
            }),
          ],
        },
      ],
      "PUT /api/intakes/mine": () => [200, intakeOf("mine")],
    });
    const outcome = await carryOutLoanMove(answers, [], "return", SITE_1);
    expect(outcome).toMatchObject({ phase: "returned", openIntakes: [], refused: [] });
    const puts = sent.filter((s) => s.method === "PUT");
    expect(puts.map((p) => p.path)).toEqual(["/api/intakes/mine"]);
    expect(puts[0]?.headers["if-match"]).toBe('"v2"');
    expect(puts[0]?.body).toEqual({
      intake: {
        siteId: SITE_1,
        number: "mine",
        status: "returned",
        returnedOn: "2026-10-30",
        reason: "loan_in",
        loanId: LOAN,
        objects: [{ description: "A", recordId: LANTERN }],
      },
    });
    // A borrowed thing goes back to its lender's place; ours come home.
    expect([
      goesToOther("return", "in"),
      goesToOther("return", "out"),
      goesToOther("receive", "in"),
      goesToOther("send", "out"),
    ]).toEqual([true, false, false, true]);
  });
});

describe("the loan move rules (S-472)", () => {
  const answers: LoanMoveAnswers = {
    ...EMPTY_MOVE,
    loanId: LOAN,
    checkedBy: "R",
    movedOn: "2026-06-02",
    items: [
      { recordId: LANTERN, title: "A", going: "yes", condition: "good", note: " ok " },
      { recordId: PRINT, title: "B", going: "", condition: "good", note: "" },
    ],
  };

  it("moves only an agreed loan's items, never a restricted one's", () => {
    const v = view([item(LANTERN), item(PRINT, { settledBy: "not_sent" })], 1, "agreed");
    const ids = (x: unknown, stage: "send" | "return") =>
      movableItems(x as never, stage).map((i) => i.recordId);
    expect(ids(v, "send")).toEqual([LANTERN]);
    expect(ids(v, "return")).toEqual([]);
    expect(ids({ ...v, restricted: true }, "send")).toEqual([]);
    expect(ids(view([item(LANTERN)], 1, "requested", { status: "requested" }), "send")).toEqual([]);
    expect(ids(view([item(LANTERN)], 1, "agreed", { direction: "in" }), "send")).toEqual([]);
  });

  it("checks only the items that go, and none when no one is named or it is not sure", () => {
    expect(moveChecks(answers, [], "return")).toEqual([
      {
        recordId: LANTERN,
        check: {
          checkedOn: "2026-06-02",
          checkedBy: "R",
          condition: "good",
          reason: "loan_return",
          loanId: LOAN,
          note: "ok",
        },
      },
    ]);
    expect(moveChecks(answers, ["condition"], "send")).toEqual([]);
    expect(moveChecks({ ...answers, checkedBy: " " }, [], "send")).toEqual([]);
  });

  it("reads back only its own shape, and picks the newest check for the loan", () => {
    expect(decodeLoanMove(JSON.parse(JSON.stringify(answers)))).toEqual(answers);
    expect(decodeLoanMove({ items: [3] })).toBeUndefined();
    expect(decodeLoanMove({ loanId: 3 })).toBeUndefined();
    const check = (checkedOn: string, loanId: string, reason = "loan_out") => ({
      checkedOn,
      checkedBy: "R",
      condition: "good",
      reason,
      loanId,
      recordedAt: `${checkedOn}T00:00:00.000Z`,
    });
    const list = [
      check("2026-01-01", LOAN),
      check("2026-03-01", PRINT),
      check("2026-02-01", LOAN),
      check("2026-04-01", LOAN, "loan_return"),
    ];
    expect(checkForLoan(list, LOAN, ["loan_out"])?.checkedOn).toBe("2026-02-01");
    expect(isWorse("good", "fair")).toBe(true);
    expect(isWorse("fair", "good")).toBe(false);
    expect(isWorse(undefined, "fair")).toBe(false);
  });
});

describe("the next loan after one was moved (S-1801)", () => {
  it("starts blank, and offers only what can still move", async () => {
    const user = userEvent.setup();
    const before = view([item(LANTERN)], 3, "agreed");
    const after = view(
      [item(LANTERN, { started: move(LANTERN, "2026-06-02"), out: true })],
      4,
      "on_loan",
    );
    let now: unknown = before;
    fakeServer({
      ...base(before),
      "GET /api/loans": () => [200, { loans: [now] }],
      [`POST /api/loans/${LOAN}/moves`]: () => {
        now = after;
        return [201, { loan: after, move: {}, fitWarning: null }];
      },
    });
    renderAt(`/sites/${SITE_1}/wizards/loan-send?loan=${LOAN}`);
    await screen.findByText("LO-1, Invented Coastal Museum");
    const next = () => user.click(screen.getByRole("button", { name: "Next" }));
    await next();
    await next();
    await user.click(await screen.findByRole("button", { name: "Not sure" }));
    await user.click(await screen.findByRole("button", { name: "Main hall" }));
    await next();
    await next();
    await user.click(await screen.findByRole("button", { name: "Not sure" }));
    await user.click(await screen.findByRole("button", { name: "Record the items leaving" }));
    await screen.findByText(/Saved loan LO-1 as sent out: 1 item/);
    await user.click(screen.getByRole("button", { name: "Start another" }));
    await screen.findByRole("heading", { name: "Which loan is leaving? (required)" });
    expect(screen.queryByText("LO-1, Invented Coastal Museum")).toBeNull();
    await waitFor(() => {
      expect(screen.queryByRole("button", { name: "Choose LO-1" })).toBeNull();
    });
  });
});
