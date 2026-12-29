// @vitest-environment jsdom
// What can be done from a loan's own page (T-076b2b): an item's next move
// through the loan's move wizard with only that item ticked, a borrowed item
// kept by an accession that lists it (for people with Donor relations), and
// a loan in renewed for what is still here. Every person, loan and record
// here is invented.
import { cleanup, fireEvent, screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { afterEach, describe, expect, it, vi } from "vitest";
import { ORG_A, SITE_1, SITE_2, fakeServer, me, renderAt, type Reply } from "../testing.fixtures";
import { dayAfterText, renewalBody, renewalStart } from "./LoanRenewal";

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
const NEXT = "b2222222-2222-4222-8222-222222222222";
const LANTERN = "e1111111-1111-4111-8111-111111111111";
const PRINT = "e2222222-2222-4222-8222-222222222222";
const LENDER = "e3333333-3333-4333-8333-333333333333";
const ACCESSION = "a1111111-1111-4111-8111-111111111111";

const LOAN_IN = {
  id: LOAN,
  organizationId: ORG_A,
  number: "LI-1",
  direction: "in" as const,
  agentId: LENDER,
  beginOn: "2026-06-01",
  endOn: "2026-12-31",
  status: "agreed",
  statusOn: "2026-05-20",
  insurance: "Invented Mutual 77",
  terms: "Keep it dry",
  valuation: { amount: "250.00", currency: "USD" },
  items: [{ recordId: LANTERN, arrivalMoveId: "m1", lenderNumber: "L-9" }, { recordId: PRINT }],
};
const state = (recordId: string, change: Record<string, unknown> = {}) => ({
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
});
const HERE = {
  started: {
    id: "m1",
    recordId: LANTERN,
    locationId: "x",
    movedOn: "2026-06-03",
    reason: "placement",
  },
  out: true,
};
function detail(
  loan: Record<string, unknown> = LOAN_IN,
  items: unknown[] = [state(LANTERN, HERE), state(PRINT)],
  extra: Record<string, unknown> = {},
) {
  return {
    loan,
    version: 4,
    restricted: false,
    state: { loan, phase: "on_loan", items, unsettled: [LANTERN], problems: [] },
    fitWarnings: [],
    ...extra,
  };
}

function server(routes: Record<string, () => Reply>, donorRelations = true) {
  return fakeServer({
    "GET /api/me": () => [200, me([A1])],
    [`GET /api/records/${LANTERN}`]: () => [200, { record: { title: "Brass lantern" } }],
    [`GET /api/records/${PRINT}`]: () => [200, { record: { title: "Depot print" } }],
    [`GET /api/records/${LENDER}`]: () => [200, { record: { title: "Invented Club" } }],
    "GET /api/accessions": () =>
      donorRelations ? [200, { accessions: [], next: null }] : [403, { error: "not_permitted" }],
    [`GET /api/loans/${LOAN}`]: () => [200, detail()],
    ...routes,
  });
}

describe("an item's next move, from its row (T-076b2b)", () => {
  it("links to the loan's move wizard for that item alone, by where it stands", async () => {
    server({});
    renderAt(`/loans/${LOAN}`);
    const back = await screen.findByRole("link", { name: "Record Brass lantern going back" });
    expect(back.getAttribute("href")).toBe(
      `/sites/${SITE_1}/wizards/loan-return?loan=${LOAN}&item=${LANTERN}`,
    );
    expect(
      screen.getByRole("link", { name: "Record Depot print arriving" }).getAttribute("href"),
    ).toBe(`/sites/${SITE_1}/wizards/loan-receive?loan=${LOAN}&item=${PRINT}`);
    expect(screen.queryByRole("link", { name: /Send out/ })).toBeNull();
  });

  it("opens the wizard with only that item ticked", async () => {
    const user = userEvent.setup();
    const out = {
      ...LOAN_IN,
      direction: "out",
      number: "LO-1",
      items: [{ recordId: LANTERN }, { recordId: PRINT }],
    };
    const v = detail(out, [state(LANTERN), state(PRINT)]);
    server({
      [`GET /api/loans/${LOAN}`]: () => [200, v],
      "GET /api/loans": () => [200, { loans: [v] }],
      "GET /api/storage": () => [
        200,
        { levels: [], levelsVersion: 0, locations: [], profiles: [] },
      ],
      [`GET /api/loans/${LOAN}/agreement`]: () => [
        200,
        {
          loanId: LOAN,
          number: "LO-1",
          direction: "out",
          organizationName: "Invented Archive",
          otherParty: "Invented Club",
          wordingVersion: 0,
          paragraphs: [],
          items: [
            { recordId: LANTERN, title: "Brass lantern" },
            { recordId: PRINT, title: "Depot print" },
          ],
        },
      ],
    });
    renderAt(`/sites/${SITE_1}/wizards/loan-send?loan=${LOAN}&item=${PRINT}`);
    await screen.findByText("LO-1, Invented Club");
    await user.click(screen.getByRole("button", { name: "Next" }));
    expect(
      (await screen.findByRole<HTMLInputElement>("checkbox", { name: "Depot print" })).checked,
    ).toBe(true);
    expect(screen.getByRole<HTMLInputElement>("checkbox", { name: "Brass lantern" }).checked).toBe(
      false,
    );
  });

  it("offers nothing on a restricted loan, and never marks a renewed item as never received", async () => {
    const hidden = Object.fromEntries(
      Object.entries({ ...LOAN_IN, restricted: true }).filter(([key]) => key !== "agentId"),
    );
    server({
      [`GET /api/loans/${LOAN}`]: () => [200, detail(hidden, undefined, { restricted: true })],
    });
    renderAt(`/loans/${LOAN}`);
    await screen.findByRole("heading", { name: "Loan LI-1" });
    expect(screen.queryByRole("link", { name: /going back|arriving/ })).toBeNull();
    expect(screen.queryByRole("button", { name: /Keep|Renew/ })).toBeNull();
    cleanup();
    server({
      [`GET /api/loans/${LOAN}`]: () => [
        200,
        detail({ ...LOAN_IN, items: [{ recordId: LANTERN, continuesLoanId: NEXT }] }, [
          state(LANTERN, { out: true, continues: NEXT }),
        ]),
      ],
    });
    renderAt(`/loans/${LOAN}`);
    // The earlier loan isn't in this person's book: said, not linked.
    expect(await screen.findByText("Carried on from an earlier loan")).toBeTruthy();
    expect(
      await screen.findByRole("link", { name: "Record Brass lantern going back" }),
    ).toBeTruthy();
    expect(screen.queryByRole("button", { name: /never received/ })).toBeNull();
  });
});

describe("the loans before and after a renewed one (T-076b2b)", () => {
  it("links each by its number, from the person's own loan book", async () => {
    const later = {
      ...LOAN_IN,
      id: NEXT,
      number: "LI-2",
      items: [{ recordId: LANTERN, continuesLoanId: LOAN }],
    };
    const old = detail(LOAN_IN, [state(LANTERN, { settledBy: "renewed" })]);
    const now = detail(later, [state(LANTERN, { out: true, continues: LOAN })]);
    server({
      "GET /api/loans": () => [200, { loans: [old, now] }],
      [`GET /api/loans/${LOAN}`]: () => [200, old],
      [`GET /api/loans/${NEXT}`]: () => [200, now],
    });
    renderAt(`/loans/${LOAN}`);
    expect(
      (await screen.findByRole("link", { name: "Continued by loan LI-2" })).getAttribute("href"),
    ).toBe(`/loans/${NEXT}`);
    cleanup();
    renderAt(`/loans/${NEXT}`);
    expect(
      (await screen.findByRole("link", { name: "Carried on from loan LI-1" })).getAttribute("href"),
    ).toBe(`/loans/${LOAN}`);
  });
});

describe("keeping a borrowed item (T-076b2b)", () => {
  const KEEP = `GET /api/loans/${LOAN}/items/${LANTERN}/accessions`;

  it("marks it kept by the accession chosen, from the version read", async () => {
    const user = userEvent.setup();
    const sent = server({
      [KEEP]: () => [
        200,
        {
          accessions: [{ accessionId: ACCESSION, number: "2026.001", receivedOn: "2026-09-01" }],
        },
      ],
      [`PUT /api/loans/${LOAN}`]: () => [200, detail()],
    });
    renderAt(`/loans/${LOAN}`);
    await user.click(await screen.findByRole("button", { name: "Keep Brass lantern for good" }));
    // Only what is here can be kept.
    expect(screen.queryByRole("button", { name: "Keep Depot print for good" })).toBeNull();
    const save = await screen.findByRole("button", { name: "Mark Brass lantern as kept" });
    expect(save.hasAttribute("disabled")).toBe(true);
    await user.click(screen.getByRole("button", { name: /Which accession is it kept by/ }));
    await user.click(await screen.findByRole("option", { name: /^2026\.001, received/ }));
    await user.click(save);
    await waitFor(() => {
      expect(sent.some((s) => s.method === "PUT")).toBe(true);
    });
    const put = sent.find((s) => s.method === "PUT");
    expect(put?.headers["if-match"]).toBe('"v4"');
    expect((put?.body as { loan: { items: unknown } }).loan.items).toEqual([
      {
        recordId: LANTERN,
        arrivalMoveId: "m1",
        lenderNumber: "L-9",
        keptByAccessionId: ACCESSION,
      },
      { recordId: PRINT },
    ]);
  });

  it("says to log the accession first when none lists it", async () => {
    server({ [KEEP]: () => [200, { accessions: [] }] });
    renderAt(`/loans/${LOAN}`);
    await userEvent.click(
      await screen.findByRole("button", { name: "Keep Brass lantern for good" }),
    );
    expect(await screen.findByText(/No accession lists this item yet/)).toBeTruthy();
    expect(screen.getByRole("link", { name: "Go to Accessions" })).toBeTruthy();
    expect(screen.queryByRole("button", { name: /as kept/ })).toBeNull();
  });

  it("isn't offered without Donor relations", async () => {
    const sent = server({}, false);
    renderAt(`/loans/${LOAN}`);
    await screen.findByRole("link", { name: "Record Brass lantern going back" });
    expect(screen.queryByRole("button", { name: /for good/ })).toBeNull();
    expect(sent.some((s) => s.path.endsWith(`${LANTERN}/accessions`))).toBe(false);
  });
});

describe("renewing a loan in (T-076b2b)", () => {
  it("sends what changed from the version read, and opens the new loan", async () => {
    const user = userEvent.setup();
    const renewed = { ...LOAN_IN, id: NEXT, number: "LI-2" };
    const sent = server({
      [`POST /api/loans/${LOAN}/renewals`]: () => [201, detail(renewed)],
      [`GET /api/loans/${NEXT}`]: () => [200, detail(renewed)],
    });
    renderAt(`/loans/${LOAN}`);
    await user.click(await screen.findByRole("button", { name: "Renew this loan" }));
    const form = screen.getByRole("region", { name: "Renew this loan" });
    // Only what is here goes on.
    expect(within(form).getAllByRole("checkbox")).toHaveLength(1);
    expect(screen.getByLabelText<HTMLInputElement>("The new loan begins").value).toBe("2027-01-01");
    const save = screen.getByRole("button", { name: "Renew the loan" });
    expect(save.hasAttribute("disabled")).toBe(true);
    await user.type(screen.getByRole("textbox", { name: "The new loan's number" }), "LI-2");
    fireEvent.change(screen.getByLabelText("The new loan ends"), {
      target: { value: "2027-12-31" },
    });
    fireEvent.change(screen.getByLabelText("Agreed on"), { target: { value: "2026-12-20" } });
    await user.clear(screen.getByRole("textbox", { name: "Terms" }));
    await user.click(save);
    expect(await screen.findByRole("heading", { name: "Loan LI-2" })).toBeTruthy();
    const post = sent.find((s) => s.method === "POST");
    expect(post?.headers["if-match"]).toBe('"v4"');
    expect(post?.body).toEqual({
      renewal: {
        number: "LI-2",
        beginOn: "2027-01-01",
        endOn: "2027-12-31",
        agreedOn: "2026-12-20",
        valuation: { amount: "250.00", currency: "USD" },
        insurance: "Invented Mutual 77",
        terms: null,
        recordIds: [LANTERN],
      },
    });
  });

  it("says why it was refused, in the server's words", async () => {
    const user = userEvent.setup();
    server({
      [`POST /api/loans/${LOAN}/renewals`]: () => [
        422,
        {
          error: "invalid",
          issues: [
            {
              path: ["renewal", "endOn"],
              code: "not_later",
              message: "A renewal ends later than the loan it continues.",
            },
          ],
        },
      ],
    });
    renderAt(`/loans/${LOAN}`);
    await user.click(await screen.findByRole("button", { name: "Renew this loan" }));
    await user.type(screen.getByRole("textbox", { name: "The new loan's number" }), "LI-2");
    fireEvent.change(screen.getByLabelText("The new loan ends"), {
      target: { value: "2026-12-01" },
    });
    await user.click(screen.getByRole("button", { name: "Renew the loan" }));
    expect(await screen.findByText(/ends later than the loan it continues/)).toBeTruthy();
  });

  it("starts the day after the old loan ends, and drops what is emptied", () => {
    expect(dayAfterText("2028-02-28")).toBe("2028-02-29");
    const start = renewalStart(LOAN_IN, [LANTERN], "2026-12-20");
    expect(renewalBody({ ...start, amount: "", insurance: " " })).toMatchObject({
      valuation: null,
      insurance: null,
      terms: "Keep it dry",
    });
  });
});

describe("a loan out's extension and renewal (T-076b3)", () => {
  const LOAN_OUT = {
    ...LOAN_IN,
    direction: "out",
    number: "LO-1",
    items: [{ recordId: LANTERN, loanOutMoveId: "m1" }, { recordId: PRINT }],
  };
  const away = (change: Record<string, unknown> = {}) =>
    detail(LOAN_OUT, [state(LANTERN, { ...HERE, dueBack: "2026-12-31", ...change }), state(PRINT)]);

  it("extends it from the version read", async () => {
    const user = userEvent.setup();
    const sent = server({
      [`GET /api/loans/${LOAN}`]: () => [200, away()],
      [`POST /api/loans/${LOAN}/extensions`]: () => [201, { loan: away(), moves: [] }],
    });
    renderAt(`/loans/${LOAN}`);
    await user.click(await screen.findByRole("button", { name: "Extend this loan" }));
    const save = screen.getByRole("button", { name: "Extend the loan" });
    expect(save.hasAttribute("disabled")).toBe(true);
    fireEvent.change(screen.getByLabelText("The loan now ends"), {
      target: { value: "2027-03-31" },
    });
    fireEvent.change(screen.getByLabelText("Agreed on"), { target: { value: "2026-12-20" } });
    await user.type(screen.getByRole("textbox", { name: "Why, and who asked" }), "By letter");
    await user.click(save);
    await waitFor(() => {
      expect(screen.queryByRole("region", { name: "Extend this loan" })).toBeNull();
    });
    const post = sent.find((s) => s.method === "POST");
    expect(post?.headers["if-match"]).toBe('"v4"');
    expect(post?.body).toEqual({
      extension: { endOn: "2027-03-31", agreedOn: "2026-12-20", note: "By letter" },
    });
  });

  it("offers the loan's own end when only the move log is behind, and says a refusal in words", async () => {
    const user = userEvent.setup();
    server({
      [`GET /api/loans/${LOAN}`]: () => [200, away({ dueMatchesLoan: false })],
      [`POST /api/loans/${LOAN}/extensions`]: () => [412, { error: "version_conflict" }],
    });
    renderAt(`/loans/${LOAN}`);
    await user.click(await screen.findByRole("button", { name: "Extend this loan" }));
    expect(screen.getByLabelText<HTMLInputElement>("The loan now ends").value).toBe("2026-12-31");
    await user.click(screen.getByRole("button", { name: "Extend the loan" }));
    expect(await screen.findByText(/Someone saved this loan since you opened it/)).toBeTruthy();
  });

  it("renews it to the same borrower, and a loan in or a settled loan can't be extended", async () => {
    const user = userEvent.setup();
    server({ [`GET /api/loans/${LOAN}`]: () => [200, away()] });
    renderAt(`/loans/${LOAN}`);
    await user.click(await screen.findByRole("button", { name: "Renew this loan" }));
    expect(screen.getByText(/new agreed loan to the same borrower/)).toBeTruthy();
    expect(screen.getByText(/No two loans out share a number/)).toBeTruthy();
    cleanup();
    server({});
    renderAt(`/loans/${LOAN}`);
    await screen.findByRole("button", { name: "Renew this loan" });
    expect(screen.queryByRole("button", { name: "Extend this loan" })).toBeNull();
    cleanup();
    const over = away({ settledBy: "renewed", out: false });
    server({
      [`GET /api/loans/${LOAN}`]: () => [200, { ...over, state: { ...over.state, unsettled: [] } }],
    });
    renderAt(`/loans/${LOAN}`);
    await screen.findByRole("button", { name: "Close the loan" });
    expect(screen.queryByRole("button", { name: /Extend|Renew/ })).toBeNull();
  });

  it("puts a renewed item that came home on the receipt", async () => {
    const back = {
      id: "m9",
      recordId: LANTERN,
      locationId: "x",
      movedOn: "2027-02-01",
      reason: "return",
    };
    server({
      [`GET /api/loans/${LOAN}`]: () => [
        200,
        detail(LOAN_OUT, [
          state(LANTERN, { continues: NEXT, ended: back, settledBy: "returned" }),
          state(PRINT),
        ]),
      ],
      [`GET /api/loans/${LOAN}/agreement`]: () => [
        200,
        {
          loanId: LOAN,
          number: "LO-1",
          direction: "out",
          organizationName: "Invented Archive",
          otherParty: "Invented Club",
          wordingVersion: 0,
          paragraphs: [],
          items: [
            { recordId: LANTERN, title: "Brass lantern" },
            { recordId: PRINT, title: "Depot print" },
          ],
        },
      ],
      [`GET /api/records/${LANTERN}/condition-checks`]: () => [200, { checks: [] }],
      [`GET /api/records/${PRINT}/condition-checks`]: () => [200, { checks: [] }],
    });
    renderAt(`/loans/${LOAN}/receipt`);
    const row = (await screen.findByRole("cell", { name: "Brass lantern" })).closest("tr");
    expect(row?.textContent).toContain("On an earlier loan");
    expect(screen.queryByRole("cell", { name: "Depot print" })).toBeNull();
  });
});

describe("the focus on a loan's page (S-129)", () => {
  it("goes into a form as it opens, back to its button on Cancel, and to what was saved", async () => {
    const user = userEvent.setup();
    let version = 4;
    const LOAN_OUT = { ...LOAN_IN, direction: "out", number: "LO-1" };
    const now = () => ({
      ...detail(LOAN_OUT, [state(LANTERN, { ...HERE, dueBack: "2026-12-31" }), state(PRINT)]),
      version,
    });
    server({
      [`GET /api/loans/${LOAN}`]: () => [200, now()],
      [`POST /api/loans/${LOAN}/extensions`]: () => {
        version = 5;
        return [201, { loan: now(), moves: [] }];
      },
    });
    renderAt(`/loans/${LOAN}`);
    const status = () => document.activeElement?.getAttribute("role");
    await user.click(await screen.findByRole("button", { name: "Extend this loan" }));
    expect(document.activeElement?.textContent).toBe("Extend this loan");
    expect(document.activeElement?.tagName).toBe("H3");
    await user.click(screen.getByRole("button", { name: "Cancel" }));
    expect(document.activeElement).toBe(screen.getByRole("button", { name: "Extend this loan" }));
    // Asking before a mark swaps its button for the answers.
    await user.click(screen.getByRole("button", { name: "Mark Depot print as never sent" }));
    expect(document.activeElement?.textContent).toBe("Yes, mark Depot print as never sent");
    await user.click(screen.getByRole("button", { name: "Cancel" }));
    expect(document.activeElement?.textContent).toBe("Mark Depot print as never sent");
    await user.click(screen.getByRole("button", { name: "Extend this loan" }));
    fireEvent.change(screen.getByLabelText("The loan now ends"), {
      target: { value: "2027-03-31" },
    });
    await user.click(screen.getByRole("button", { name: "Extend the loan" }));
    expect(await screen.findByText(/^Saved: this loan now ends/)).toBeTruthy();
    await waitFor(() => {
      expect(status()).toBe("status");
    });
  });

  it("goes into the list of accessions, and back when it is closed", async () => {
    const user = userEvent.setup();
    server({
      [`GET /api/loans/${LOAN}/items/${LANTERN}/accessions`]: () => [200, { accessions: [] }],
    });
    renderAt(`/loans/${LOAN}`);
    await user.click(await screen.findByRole("button", { name: "Keep Brass lantern for good" }));
    expect(document.activeElement?.tagName).toBe("LEGEND");
    await user.click(screen.getByRole("button", { name: "Cancel" }));
    expect(document.activeElement).toBe(
      screen.getByRole("button", { name: "Keep Brass lantern for good" }),
    );
  });
});

describe("where a loan's wizards open (S-1801)", () => {
  it("is the site last worked in, not whichever is listed first", async () => {
    const other = { ...A1, siteId: SITE_2, siteName: "Invented museum site" };
    window.sessionStorage.setItem("oculus.site.00000000-0000-4000-8000-0000000000ff", SITE_2);
    try {
      server({ "GET /api/me": () => [200, me([A1, other])] });
      renderAt(`/loans/${LOAN}`);
      const arrive = await screen.findByRole("link", { name: "Record Depot print arriving" });
      expect(arrive.getAttribute("href")).toContain(`/sites/${SITE_2}/wizards/loan-receive`);
      expect(
        screen.getByRole("link", { name: "Record the items arriving" }).getAttribute("href"),
      ).toContain(`/sites/${SITE_2}/`);
    } finally {
      window.localStorage.clear();
      window.sessionStorage.clear();
    }
  });
});
