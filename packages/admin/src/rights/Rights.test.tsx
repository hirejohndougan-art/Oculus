// @vitest-environment jsdom
// The rights records' screens (S-629, D-710): what is ending set apart with
// its reminder, a permission recorded with a fee, a holder not found with a
// search, a change at the version read, a refusal in words, and the panel on
// a record's page. Everything is invented.
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { act, cleanup, render, screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { RouterProvider, createMemoryRouter } from "react-router";
import type { ReactNode } from "react";
import { afterEach, describe, expect, it, vi } from "vitest";
import { localToday } from "../events/RecordEvents";
import { SITE_1, fakeServer } from "../testing.fixtures";
import RecordRights from "./RecordRights";
import RightsDue from "./RightsDue";
import RightsList from "./RightsList";
import RightsScreen from "./RightsScreen";
import {
  RIGHTS_KEY,
  emptyRights,
  rightsBody,
  type RightsSummary,
  type RightsView,
} from "./rights-words";

afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
});

const PRINT = "11111111-1111-4111-8111-111111111111";
const HIDDEN = "22222222-2222-4222-8222-222222222222";
const ID = "44444444-4444-4444-8444-444444444444";
const OTHER = "55555555-5555-4555-8555-555555555555";
const LIST = `GET /api/rights-records?siteId=${SITE_1}`;
const ONE = `/api/rights-records/${ID}`;

const summary = (extra: Partial<RightsSummary> = {}): RightsSummary => ({
  id: ID,
  siteId: SITE_1,
  kind: "granted",
  type: "copyright",
  status: "active",
  holder: "known",
  state: "ending",
  party: "Invented <b>Press</b>",
  reference: "L-1",
  endsOn: "2027-01-31",
  objects: 2,
  remindedAt: null,
  mayEdit: true,
  ...extra,
});
const view = (extra: Partial<RightsView> = {}): RightsView => ({
  id: ID,
  siteId: SITE_1,
  rights: {
    kind: "right",
    status: "active",
    type: "copyright",
    holder: "unknown",
    party: "",
    partyId: null,
    searches: [],
    startsOn: null,
    endsOn: null,
    territory: "",
    covers: "",
    terms: "",
    reference: "",
    fee: null,
    feePaidOn: null,
    credit: "",
    note: "",
    remindDays: 60,
    objects: [PRINT, HIDDEN],
  },
  state: "in_force",
  version: 3,
  mayEdit: true,
  titles: { [PRINT]: "Invented print" },
  remindedAt: null,
  history: [{ version: 3, savedBy: "Ada", savedAt: "2026-12-21T00:00:00.000Z" }],
  ...extra,
});

function show(element: ReactNode, path = "/", at = "/") {
  const router = createMemoryRouter(
    [
      { path, element },
      { path: "*", element: <p>elsewhere</p> },
    ],
    { initialEntries: [at] },
  );
  const queries = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  render(
    <QueryClientProvider client={queries}>
      <main>
        <RouterProvider router={router} />
      </main>
    </QueryClientProvider>,
  );
  return Object.assign(router, { queries });
}
const openList = () => show(<RightsList />, "/sites/:siteId/rights", `/sites/${SITE_1}/rights`);
const openOne = () =>
  show(<RightsScreen />, "/sites/:siteId/rights/:rightsId", `/sites/${SITE_1}/rights/${ID}`);

describe("the list", () => {
  it("sets what is ending apart, as text, and emails its reminders", async () => {
    const sent = fakeServer({
      [LIST]: [
        200,
        {
          rights: [
            summary(),
            summary({ id: OTHER, state: "closed", status: "refused", kind: "received" }),
          ],
          mayAdd: false,
        },
      ],
      "POST /api/rights-reminders": [200, { sent: 2, reminded: 1, skipped: [] }],
    });
    openList();
    const due = await screen.findByRole("list", { name: "Ending soon, or ended" });
    expect(due.textContent).toBe(
      "License you gave: Invented <b>Press</b>Copyright · Ends 2027-01-31 · 2 records · L-1",
    );
    expect(screen.getByRole("list", { name: "Refused or ended" }).textContent).toContain("Refused");
    expect(screen.queryByRole("button", { name: "Record a right or license" })).toBeNull();
    await userEvent.type(screen.getByRole("textbox", { name: /A note for the reminder/ }), "Now.");
    await userEvent.click(screen.getByRole("button", { name: "Email reminders" }));
    expect(
      await screen.findByText("2 people emailed about 1 rights record; none left out."),
    ).toBeTruthy();
    expect(sent.find((s) => s.method === "POST")?.body).toEqual({ itemIds: [ID], note: "Now." });
  });

  it("records a permission with its fee, then opens it", async () => {
    const sent = fakeServer({
      [LIST]: [200, { rights: [], mayAdd: true }],
      "GET /api/records?q=print&limit=25": [
        200,
        { records: [{ recordId: PRINT, title: "Invented print", kind: "object" }] },
      ],
      "POST /api/rights-records": [201, view()],
    });
    const router = openList();
    await userEvent.click(await screen.findByRole("button", { name: "Record a right or license" }));
    await userEvent.click(screen.getByRole("button", { name: /What it is/ }));
    await userEvent.click(await screen.findByRole("option", { name: "Permission given to you" }));
    await userEvent.type(
      screen.getByRole("textbox", { name: /Who gives the permission/ }),
      "A. B.",
    );
    await userEvent.type(screen.getByRole("textbox", { name: "Fee" }), "25.00");
    await userEvent.type(screen.getByRole("textbox", { name: /^Last day/ }), "2027-06-30");
    const objects = screen.getByRole("group", { name: "Records it is about" });
    await userEvent.type(within(objects).getByRole("textbox"), "print");
    await userEvent.click(within(objects).getByRole("button", { name: "Search" }));
    await userEvent.click(await within(objects).findByRole("button", { name: /Invented print/ }));
    await userEvent.click(screen.getByRole("button", { name: "Save the rights record" }));
    await waitFor(() => {
      expect(router.state.location.pathname).toBe(`/sites/${SITE_1}/rights/${ID}`);
    });
    expect(sent.find((s) => s.method === "POST")?.body).toEqual({
      siteId: SITE_1,
      rights: {
        kind: "received",
        status: "active",
        type: "copyright",
        holder: "known",
        party: "A. B.",
        partyId: null,
        searches: [],
        startsOn: null,
        endsOn: "2027-06-30",
        territory: "",
        covers: "",
        terms: "",
        reference: "",
        fee: { amount: "25.00", currency: "USD" },
        feePaidOn: null,
        credit: "",
        note: "",
        remindDays: 60,
        objects: [PRINT],
      },
    });
  });

  it("says so when the site isn't the person's to read", async () => {
    fakeServer({});
    openList();
    expect(await screen.findByText(/You can't see this site's rights records/)).toBeTruthy();
  });
});

describe("one rights record", () => {
  it("is changed at the version read, with a search for a holder not found", async () => {
    let refuse = true;
    const sent = fakeServer({
      [`GET ${ONE}`]: [200, view()],
      [`PUT ${ONE}`]: () =>
        refuse
          ? [422, { error: "invalid", issues: [{ message: "Record at least one search." }] }]
          : [200, view({ version: 4 })],
    });
    openOne();
    expect(
      await screen.findByRole("heading", { name: "Right someone holds: Not known yet" }),
    ).toBeTruthy();
    expect(screen.getByRole("region", { name: "Records it is about" }).textContent).toContain(
      "A record you can't see",
    );
    await userEvent.click(screen.getByRole("button", { name: "Change this rights record" }));
    await userEvent.click(screen.getByRole("button", { name: /Who holds it/ }));
    await userEvent.click(await screen.findByRole("option", { name: "Looked for and not found" }));
    await userEvent.click(screen.getByRole("button", { name: "Save the rights record" }));
    expect(await screen.findByText("Record at least one search.")).toBeTruthy();
    refuse = false;
    await userEvent.click(screen.getByRole("button", { name: "Add a search" }));
    await userEvent.type(
      screen.getByRole("textbox", { name: "Where you looked, or whom you asked" }),
      "Invented registry",
    );
    await userEvent.click(screen.getByRole("button", { name: "Save the rights record" }));
    await screen.findByRole("button", { name: "Change this rights record" });
    expect(sent.filter((s) => s.method === "PUT").at(-1)?.body).toMatchObject({
      expectedVersion: 3,
      rights: {
        holder: "not_found",
        party: "",
        searches: [{ on: localToday(), where: "Invented registry", result: "" }],
        objects: [PRINT, HIDDEN],
      },
    });
  });

  it("is saved from the version its form was filled from, whatever is read meanwhile (S-1778)", async () => {
    let version = 3;
    const sent = fakeServer({
      [`GET ${ONE}`]: () => [200, view({ version })],
      [`PUT ${ONE}`]: [412, { error: "version_conflict" }],
    });
    const { queries } = openOne();
    await userEvent.click(await screen.findByRole("button", { name: "Change this rights record" }));
    version = 4;
    await act(() => queries.refetchQueries({ queryKey: RIGHTS_KEY }));
    await userEvent.click(screen.getByRole("button", { name: "Save the rights record" }));
    await waitFor(() => {
      expect(sent.find((s) => s.method === "PUT")?.body).toMatchObject({ expectedVersion: 3 });
    });
  });

  it("sends no day paid once its fee is emptied (S-1776)", () => {
    const form = { ...emptyRights(), kind: "received", feePaidOn: "2026-12-01" };
    expect(rightsBody({ ...form, amount: "" })).toMatchObject({ fee: null, feePaidOn: null });
    expect(rightsBody({ ...form, amount: "5" })).toMatchObject({ feePaidOn: "2026-12-01" });
  });

  it("says when there is none, and can't be changed by a reader", async () => {
    fakeServer({});
    openOne();
    expect(
      await screen.findByText("There is no such rights record you can see here."),
    ).toBeTruthy();
    cleanup();
    fakeServer({ [`GET ${ONE}`]: [200, view({ mayEdit: false })] });
    openOne();
    await screen.findByRole("heading", { name: /Right someone holds/ });
    expect(screen.queryByRole("button", { name: "Change this rights record" })).toBeNull();
  });
});

describe("on other pages", () => {
  it("a record's panel lists its rights and starts a new one with the record named", async () => {
    fakeServer({
      [`GET /api/rights-records?recordId=${PRINT}`]: [
        200,
        { rights: [summary({ state: "in_force" })], mayAdd: true },
      ],
    });
    show(<RecordRights recordId={PRINT} title="Invented print" siteId={SITE_1} canEdit />);
    const panel = await screen.findByRole("region", { name: "Rights and licenses" });
    expect(panel.textContent).toContain("In force · until 2027-01-31");
    await userEvent.click(screen.getByRole("button", { name: "Record a right or license" }));
    expect(screen.getByRole("button", { name: "Take off Invented print" })).toBeTruthy();
  });

  it("offers no new one to someone who edits the record but not the site's rights (S-1776)", async () => {
    fakeServer({
      [`GET /api/rights-records?recordId=${PRINT}`]: [200, { rights: [], mayAdd: false }],
    });
    show(<RecordRights recordId={PRINT} title="Invented print" siteId={SITE_1} canEdit />);
    await screen.findByRole("region", { name: "Rights and licenses" });
    expect(screen.queryByRole("button", { name: "Record a right or license" })).toBeNull();
  });

  it("the site's first page says how many end soon, and nothing when none do", async () => {
    fakeServer({
      [`${LIST}&due=true`]: [200, { rights: [summary(), summary({ id: OTHER })], mayAdd: true }],
    });
    show(<RightsDue siteId={SITE_1} />);
    expect(await screen.findByText(/2 rights or licenses ending soon, or ended\./)).toBeTruthy();
  });
});
