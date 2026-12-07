// @vitest-environment jsdom
// A donor's giving (T-142f1, D-338): memberships, gifts, pledges and
// volunteering listed as the server gives them; an amount the server left
// out shows as hidden, never guessed; a section the person may not read says
// so; recording a gift posts it with its amount. Everything is invented.
import { cleanup, render, screen, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { QueryClientProvider } from "@tanstack/react-query";
import { afterEach, describe, expect, it, vi } from "vitest";
import { makeQueryClient } from "../App";
import { fakeServer } from "../testing.fixtures";
import { Giving } from "./Giving";

afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
});

const AGENT = "22222222-2222-4222-8222-222222222222";

function show() {
  return render(
    <QueryClientProvider client={makeQueryClient()}>
      <Giving agentId={AGENT} />
    </QueryClientProvider>,
  );
}

describe("a donor's giving", () => {
  it("lists what the server gives, amounts hidden when it leaves them out", async () => {
    fakeServer({
      [`GET /api/records/${AGENT}/memberships`]: [
        200,
        {
          memberships: [
            {
              membership: {
                id: "m1",
                levelKey: "family",
                joinedOn: "2026-03-01",
                expiresOn: "2027-02-28",
                status: "active",
              },
              version: 1,
            },
          ],
        },
      ],
      "GET /api/membership-levels": [
        200,
        { levels: [{ level: { key: "family", label: "Family" } }] },
      ],
      [`GET /api/records/${AGENT}/gifts`]: [
        200,
        { gifts: [{ gift: { id: "g1", receivedOn: "2026-03-01", method: "cheque" } }] },
      ],
      "GET /api/gift-funds": [200, { funds: [] }],
      [`GET /api/records/${AGENT}/pledges`]: [403, { error: "not_permitted" }],
      [`GET /api/records/${AGENT}/volunteer`]: [200, { hours: [], totalHours: 0 }],
    });
    show();
    const memberships = await screen.findByRole("region", { name: "Memberships" });
    expect(await within(memberships).findByText(/Family · joined/)).toBeTruthy();
    const gifts = screen.getByRole("region", { name: "Gifts" });
    expect(await within(gifts).findByText(/Amount hidden/)).toBeTruthy();
    const pledges = screen.getByRole("region", { name: "Pledges" });
    expect(await within(pledges).findByText(/aren't yours to see/)).toBeTruthy();
    expect(await screen.findByText(/Not recorded as a volunteer/)).toBeTruthy();
  });

  it("records a gift with its amount", async () => {
    const sent = fakeServer({
      [`GET /api/records/${AGENT}/memberships`]: [200, { memberships: [] }],
      "GET /api/membership-levels": [200, { levels: [] }],
      [`GET /api/records/${AGENT}/gifts`]: [200, { gifts: [] }],
      "GET /api/gift-funds": [200, { funds: [] }],
      [`GET /api/records/${AGENT}/pledges`]: [200, { pledges: [] }],
      [`GET /api/records/${AGENT}/volunteer`]: [200, { hours: [], totalHours: 0 }],
      "POST /api/gifts": [201, { gift: { id: "g2" }, version: 1 }],
    });
    show();
    const form = await screen.findByRole("form", { name: "Record a gift" });
    await userEvent.type(within(form).getByRole("textbox", { name: /Received/ }), "2026-12-01");
    await userEvent.type(within(form).getByRole("textbox", { name: /^Amount/ }), "25.50");
    await userEvent.click(within(form).getByRole("button", { name: "Record gift" }));
    expect(await within(form).findByText("The gift is recorded.")).toBeTruthy();
    const post = sent.find((s) => s.method === "POST");
    expect(post?.body).toEqual({
      gift: {
        agentId: AGENT,
        receivedOn: "2026-12-01",
        amount: { amount: "25.50", currency: "USD" },
        method: "cheque",
      },
    });
  });
});
