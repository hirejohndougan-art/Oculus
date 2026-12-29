// @vitest-environment jsdom
// Insurance and value at risk (T-170d2; D-468, D-469): the totals by place,
// the policies the server lets the person read, and a new policy sent with
// its loans; every value shown as text.
import { cleanup, screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { afterEach, describe, expect, it, vi } from "vitest";
import { fakeServer, me, renderAt } from "../testing.fixtures";
import { A1 } from "../records/records.fixtures";
import { moneyLine, policyBody, policyForm } from "./Insurance";

afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
});

const LOAN = "77777777-7777-4777-8777-777777777777";
const POLICY = {
  id: "88888888-8888-4888-8888-888888888888",
  kind: "insurance",
  insurer: "Invented <b>Mutual</b>",
  policyNumber: "FA-0001",
  beginsOn: "2026-01-01",
  endsOn: "2026-12-31",
  cover: { amount: "250000", currency: "USD" },
  recordIds: ["99999999-9999-4999-8999-999999999999"],
};

describe("policyBody", () => {
  it("sends what was filled in, the cover with an amount, loans when named", () => {
    const form = {
      ...policyForm(),
      insurer: " Invented Mutual ",
      policyNumber: "FA-1",
      beginsOn: "2026-01-01",
      endsOn: "2026-12-31",
      currency: "usd",
      loanIds: [LOAN],
    };
    expect(policyBody(form)).toEqual({
      kind: "insurance",
      insurer: "Invented Mutual",
      policyNumber: "FA-1",
      beginsOn: "2026-01-01",
      endsOn: "2026-12-31",
      recordIds: [],
      loanIds: [LOAN],
    });
    expect(policyBody({ ...form, amount: "10" }).cover).toEqual({ amount: "10", currency: "USD" });
    expect(moneyLine({ EUR: "5.00", USD: "1.10" })).toBe("5.00 EUR · 1.10 USD");
  });
});

describe("the insurance screen", () => {
  it("shows value at risk and policies as text, and adds a policy naming a loan", async () => {
    const sent = fakeServer({
      "GET /api/me": [200, me([A1])],
      "GET /api/value-at-risk?by=location": [
        200,
        {
          by: "location",
          groups: [
            { label: "Archive room › Shelf A", records: 2, totals: { USD: "300.00" } },
            { label: "", records: 1, totals: { USD: "50.00" } },
          ],
          totals: { USD: "350.00" },
          sitesCounted: 1,
          more: false,
        },
      ],
      "GET /api/insurance-policies": [200, { policies: [{ policy: POLICY, version: 1 }] }],
      "GET /api/loans": [
        200,
        {
          loans: [
            {
              loan: { id: LOAN, number: "LO-2026-001", direction: "out" },
              version: 1,
              state: {},
              restricted: false,
            },
          ],
        },
      ],
      "POST /api/insurance-policies": [201, { policy: POLICY, version: 1 }],
    });
    const user = userEvent.setup();
    const { container } = renderAt("/donors/insurance");
    expect(
      await screen.findByRole("heading", { level: 1, name: "Insurance and value at risk" }),
    ).toBeTruthy();
    expect(await screen.findByText("Archive room › Shelf A")).toBeTruthy();
    expect(screen.getByText("Not yet placed")).toBeTruthy();
    expect(await screen.findByText(/Invented <b>Mutual<\/b>/)).toBeTruthy();
    expect(container.querySelector("b")).toBeNull();
    await user.click(screen.getByRole("button", { name: "Add a policy" }));
    await user.type(screen.getByRole("textbox", { name: "Insurer or indemnifying body" }), "X Co");
    await user.type(screen.getByRole("textbox", { name: "Policy number" }), "GI-1");
    await user.type(screen.getByRole("textbox", { name: "Begins (YYYY-MM-DD)" }), "2026-06-01");
    await user.type(screen.getByRole("textbox", { name: "Ends (YYYY-MM-DD)" }), "2026-10-31");
    await user.click(await screen.findByRole("button", { name: /Add a loan/ }));
    await user.click(await screen.findByRole("option", { name: "LO-2026-001" }));
    expect(screen.getByRole("button", { name: "Remove LO-2026-001" })).toBeTruthy();
    await user.click(screen.getByRole("button", { name: "Save the policy" }));
    await vi.waitFor(() => {
      expect(sent.some((s) => s.method === "POST")).toBe(true);
    });
    expect(sent.find((s) => s.method === "POST")?.body).toEqual({
      policy: {
        kind: "insurance",
        insurer: "X Co",
        policyNumber: "GI-1",
        beginsOn: "2026-06-01",
        endsOn: "2026-10-31",
        recordIds: [],
        loanIds: [LOAN],
      },
    });
  });
});

describe("changing a policy (S-1989)", () => {
  it("names the records it covers, never by their IDs", async () => {
    const REC = "77777777-7777-4777-8777-777777777777";
    fakeServer({
      "GET /api/me": [200, me([A1])],
      "GET /api/value-at-risk?by=location": [
        200,
        { by: "location", groups: [], totals: {}, sitesCounted: 1, more: false },
      ],
      "GET /api/insurance-policies": [
        200,
        { policies: [{ policy: { ...POLICY, recordIds: [REC] }, version: 1 }] },
      ],
      "GET /api/loans": [200, { loans: [] }],
      [`GET /api/record-titles?ids=${REC}`]: [200, { titles: { [REC]: "Invented lantern" } }],
    });
    const user = userEvent.setup();
    renderAt("/donors/insurance");
    await user.click(await screen.findByRole("button", { name: /^Change/ }));
    expect(await screen.findByRole("button", { name: "Remove Invented lantern" })).toBeTruthy();
    expect(screen.queryByText(new RegExp(REC))).toBeNull();
  });
});
