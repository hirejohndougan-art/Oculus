// @vitest-environment jsdom
// Giving setup and totals (T-142f2, D-338): levels, funds and campaigns
// listed with their totals where the server gives them; adding and retiring
// send what the server takes; a refusal is said, and hours by year shown only
// when the server answers. Everything is invented.
import { cleanup, screen, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { afterEach, describe, expect, it, vi } from "vitest";
import { fakeServer, me, renderAt } from "../testing.fixtures";
import { A1 } from "../records/records.fixtures";
import { mailingListCsv } from "./GivingSetup";

afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
});

describe("giving setup", () => {
  it("lists, adds and retires, and shows totals only as given", async () => {
    const sent = fakeServer({
      "GET /api/me": [200, me([A1])],
      "GET /api/membership-levels": [
        200,
        {
          levels: [
            {
              level: { key: "family", label: "Family", organizationId: "o" },
              version: 2,
              updatedAt: "2026-12-01T00:00:00.000Z",
            },
          ],
        },
      ],
      "GET /api/gift-funds": [403, { error: "not_permitted" }],
      "GET /api/gift-campaigns": [
        200,
        {
          campaigns: [
            {
              designation: {
                key: "roof",
                label: "Roof appeal",
                goal: { amount: "5000", currency: "USD" },
              },
              version: 1,
              updatedAt: "2026-12-01T00:00:00.000Z",
              totals: [{ amount: "150.00", currency: "USD" }],
              gifts: 2,
            },
          ],
        },
      ],
      "GET /api/volunteer-hours/by-year": [
        200,
        { years: [{ year: "2026", hours: 12.5, volunteers: 3 }] },
      ],
      "PUT /api/membership-levels/family": [200, {}],
      "POST /api/membership-levels": [403, { error: "not_permitted" }],
    });
    renderAt("/donors/giving");
    expect(
      await screen.findByRole("heading", { level: 1, name: "Giving setup and totals" }),
    ).toBeTruthy();
    const campaigns = screen.getByRole("region", { name: "Campaigns" });
    expect(await within(campaigns).findByText(/goal 5000 USD · given 150.00 USD/)).toBeTruthy();
    const funds = screen.getByRole("region", { name: "Funds" });
    expect(await within(funds).findByText(/aren't yours to see/)).toBeTruthy();
    expect(await screen.findByRole("cell", { name: "12.5" })).toBeTruthy();
    const levels = screen.getByRole("region", { name: "Membership levels" });
    await userEvent.click(await within(levels).findByRole("button", { name: "Retire Family" }));
    expect(await within(levels).findByText("Family is retired.")).toBeTruthy();
    const put = sent.find((s) => s.method === "PUT");
    expect(put?.headers["if-match"]).toBe('"v2"');
    expect(put?.body).toEqual({ level: { label: "Family", retired: true } });
    await userEvent.type(within(levels).getByRole("textbox", { name: /Key/ }), "life");
    await userEvent.type(within(levels).getByRole("textbox", { name: /Name/ }), "Life member");
    await userEvent.click(within(levels).getByRole("button", { name: "Add" }));
    expect(await within(levels).findByText(/your role doesn't include this/)).toBeTruthy();
  });
});

describe("reminders to renew", () => {
  it("shows who was reminded once they are sent (S-1535)", async () => {
    let reminded = false;
    fakeServer({
      "GET /api/me": [200, me([A1])],
      "GET /api/memberships/due?days=30": () => [
        200,
        {
          due: [
            {
              membership: { id: "m1", expiresOn: "2027-01-10" },
              agentTitle: "Invented Ada",
              levelName: "Family",
              hasEmail: true,
              ...(reminded ? { lastRemindedAt: "2026-12-28T10:00:00.000Z" } : {}),
            },
          ],
        },
      ],
      "POST /api/membership-reminders": () => {
        reminded = true;
        return [200, { sent: 1, skipped: [] }];
      },
    });
    renderAt("/donors/giving");
    const due = await screen.findByRole("region", { name: /due to renew/ });
    await userEvent.click(await within(due).findByRole("button", { name: /Send/ }));
    expect(await within(due).findByText(/reminded/)).toBeTruthy();
  });
});

describe("lists cut short (S-1952)", () => {
  it("says so under those due, and once a mailing list is downloaded", async () => {
    fakeServer({
      "GET /api/me": [200, me([A1])],
      "GET /api/memberships/due?days=30": [
        200,
        {
          due: [
            {
              membership: { id: "m1", expiresOn: "2027-01-10" },
              agentTitle: "Invented Ada",
              levelName: "Family",
              hasEmail: true,
            },
          ],
          more: true,
        },
      ],
      "GET /api/mailing-list?who=members": [
        200,
        { people: [{ name: "Ada", level: "", email: "", phone: "", address: "" }], more: true },
      ],
    });
    const address = vi.fn(() => "blob:invented");
    vi.stubGlobal(
      "URL",
      Object.assign(URL, { createObjectURL: address, revokeObjectURL: vi.fn() }),
    );
    renderAt("/donors/giving");
    const due = await screen.findByRole("region", { name: /due to renew/ });
    expect(await within(due).findByText(/More are due than the 1 listed here/)).toBeTruthy();
    const lists = screen.getByRole("region", { name: "Mailing lists" });
    await userEvent.click(within(lists).getByRole("button", { name: /Download members/ }));
    expect(
      await within(lists).findByText(/there are more, and they are not in the file/),
    ).toBeTruthy();
  });
});

describe("the mailing list's CSV (T-142h)", () => {
  it("has a header, one line per person, addresses on one line, formulas made text", () => {
    expect(
      mailingListCsv([
        {
          name: '=HYPERLINK("x")',
          level: "Family",
          email: "ada@example.org",
          phone: "+1 409 555 0100",
          address: "1 Invented Lane\nDickinson, TX",
        },
      ]),
    ).toBe(
      'Name,Level,Email,Phone,Address\r\n"\'=HYPERLINK(""x"")",Family,ada@example.org,\'+1 409 555 0100,"1 Invented Lane, Dickinson, TX"\r\n',
    );
  });
});
