// @vitest-environment jsdom
// A gift's thank-you and receipt letter (T-142g1): started from the gift and
// the donor's address, the amount only when the server gives it, printed
// from the browser. Everything is invented.
import { cleanup, screen, within } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";
import { fakeServer, me, renderAt } from "../testing.fixtures";
import { A1 } from "../records/records.fixtures";
import { giftLetter } from "./GiftLetter";

afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
});

const AGENT = "22222222-2222-4222-8222-222222222222";
const GIFT = "33333333-3333-4333-8333-333333333333";

describe("a gift's letter", () => {
  it("thanks the donor for the amount and says it is a receipt", async () => {
    fakeServer({
      "GET /api/me": [200, me([A1])],
      [`GET /api/records/${AGENT}/gifts`]: [
        200,
        {
          gifts: [
            {
              gift: {
                id: GIFT,
                receivedOn: "2026-03-01",
                amount: { amount: "250.00", currency: "USD" },
                method: "cheque",
                chequeNumber: "10423",
              },
            },
          ],
        },
      ],
      [`GET /api/donors/${AGENT}/contact`]: [
        200,
        { contact: { address: "1 Invented Lane\nDickinson TX" }, version: 1 },
      ],
      "GET /api/donors": [200, { donors: [{ agentId: AGENT, label: "Ada Invented" }] }],
    });
    renderAt(`/donors/${AGENT}/gifts/${GIFT}/letter`);
    const sheet = await screen.findByRole("region", { name: "The letter as it prints" });
    expect(await within(sheet).findByText(/gift of 250.00 USD/)).toBeTruthy();
    expect(within(sheet).getByText(/cheque 10423/)).toBeTruthy();
    expect(within(sheet).getByText(/keep this letter as your receipt/)).toBeTruthy();
  });

  const gifts = (extra: Record<string, unknown> = {}) => ({
    [`GET /api/records/${AGENT}/gifts`]: [
      200,
      {
        gifts: [
          {
            gift: {
              id: GIFT,
              receivedOn: "2026-03-01",
              amount: { amount: "250.00", currency: "USD" },
              method: "card",
              ...extra,
            },
          },
        ],
      },
    ] as const,
  });

  it("names someone who has given only money, from their own record (S-1797)", async () => {
    fakeServer({
      "GET /api/me": [200, me([A1])],
      ...gifts(),
      "GET /api/donors": [200, { donors: [], complete: true }],
      [`GET /api/records/${AGENT}`]: [200, { record: { id: AGENT, title: "Bea Invented" } }],
    });
    renderAt(`/donors/${AGENT}/gifts/${GIFT}/letter`);
    const sheet = await screen.findByRole("region", { name: "The letter as it prints" });
    expect(within(sheet).getByText("Dear Bea Invented,")).toBeTruthy();
    expect(within(sheet).queryByText(/friend/i)).toBeNull();
  });

  it("makes no receipt for a voided gift (S-1797)", async () => {
    fakeServer({
      "GET /api/me": [200, me([A1])],
      ...gifts({ voided: true }),
      "GET /api/donors": [200, { donors: [{ agentId: AGENT, label: "Ada Invented" }] }],
    });
    renderAt(`/donors/${AGENT}/gifts/${GIFT}/letter`);
    expect(await screen.findByRole("heading", { name: "No such gift" })).toBeTruthy();
  });

  it("leaves the amount out when the server does", () => {
    const letter = giftLetter({
      gift: { id: GIFT, receivedOn: "2026-03-01", method: "card" },
      donor: "Ada Invented",
      organizationName: "Invented Society",
      signer: "Invented Signer",
      address: undefined,
      dateText: "December 7, 2026",
    });
    expect(letter.body).toContain("thank you for your generous gift, received on");
    expect(letter.body).not.toContain("USD");
    expect(letter.address).toBe("Ada Invented");
  });
});
