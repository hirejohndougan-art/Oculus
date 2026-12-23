// @vitest-environment jsdom
// A record's condition panel (S-632 with T-076b4, D-671): hazards and the
// fit-to-move answer first, what it needs, its checks newest first with a
// loan only when the server names it, a new check and changed needs sent,
// no buttons for a reader, left out when the server doesn't answer; and the
// schedule's planned checks, reminded of by record. Everything is invented.
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { cleanup, render, screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import type { ReactNode } from "react";
import { RouterProvider, createMemoryRouter } from "react-router";
import { afterEach, describe, expect, it, vi } from "vitest";
import { localToday } from "../events/RecordEvents";
import { SITE_1, fakeServer, me } from "../testing.fixtures";
import CareSchedule from "./CareSchedule";
import ConditionPanel from "./ConditionPanel";

afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
});

const HAT = "11111111-1111-4111-8111-111111111111";
const LOAN = "22222222-2222-4222-8222-222222222222";
const needs = {
  hazards: "Arsenic <b>in</b> the feathers.",
  handling: "Nitrile gloves.",
  packing: "",
  storage: "",
  display: "",
  nextCheckOn: "2027-01-01",
};
const view = (extra: Record<string, unknown> = {}) => ({
  needs,
  version: 2,
  checkState: "soon",
  mayEdit: true,
  history: [
    { ...needs, version: 2, savedBy: "Invented Two", savedAt: "2026-12-01T00:00:00.000Z" },
    {
      ...needs,
      hazards: "",
      version: 1,
      savedBy: "Invented One",
      savedAt: "2026-11-01T00:00:00.000Z",
    },
  ],
  ...extra,
});
const checks = {
  checks: [
    {
      id: "a",
      checkedOn: "2026-01-02",
      checkedBy: "Invented One",
      condition: "good",
      reason: "loan_out",
      loanId: LOAN,
    },
    {
      id: "b",
      checkedOn: "2026-06-02",
      checkedBy: "Invented Two",
      condition: "needs_conservation",
      reason: "damage",
      fitToMove: false,
      note: "A plume is loose.",
    },
  ],
  fitToday: { fit: false, because: "unfit" },
};
const NEEDS = `/api/records/${HAT}/care-needs`;
const CHECKS = `/api/records/${HAT}/condition-checks`;

function show(element: ReactNode, path = "/", at = "/") {
  const router = createMemoryRouter([{ path, element }], { initialEntries: [at] });
  render(
    <QueryClientProvider
      client={new QueryClient({ defaultOptions: { queries: { retry: false } } })}
    >
      <main>
        <RouterProvider router={router} />
      </main>
    </QueryClientProvider>,
  );
}

describe("a record's condition", () => {
  it("shows hazards, the fit-to-move warning, needs and checks newest first", async () => {
    fakeServer({
      [`GET ${NEEDS}`]: [200, view({ mayEdit: false })],
      [`GET ${CHECKS}`]: [200, checks],
    });
    show(<ConditionPanel recordId={HAT} />);
    const panel = await screen.findByRole("region", { name: "Condition" });
    expect(panel.textContent).toContain("Hazards: Arsenic <b>in</b> the feathers.");
    expect(panel.textContent).toContain("not fit to move. Ask before you move it.");
    expect(panel.textContent).toContain("A condition check is due on 2027-01-01.");
    const rows = within(screen.getByRole("list", { name: "Condition checks" })).getAllByRole(
      "listitem",
    );
    expect(rows.map((r) => r.textContent)).toEqual([
      "2026-06-02: Needs conservation · Damage · Invented Two · Not fit to move · A plume is loose.",
      "2026-01-02: Good · Before a loan out · Invented One · Its loan",
    ]);
    expect(within(panel).getByRole("link", { name: "Its loan" }).getAttribute("href")).toBe(
      `/loans/${LOAN}`,
    );
    expect(screen.queryByRole("button")).toBeNull();
  });

  it("sends a new check and changed needs", async () => {
    const sent = fakeServer({
      "GET /api/me": [200, me([])],
      [`GET ${NEEDS}`]: [200, view()],
      [`GET ${CHECKS}`]: [200, { checks: [], fitToday: { fit: false, because: "unchecked" } }],
      [`POST ${CHECKS}`]: [201, {}],
      [`PUT ${NEEDS}`]: [200, view({ version: 3 })],
    });
    show(<ConditionPanel recordId={HAT} />);
    await userEvent.click(await screen.findByRole("button", { name: "Add a condition check" }));
    const by = screen.getByRole("textbox", { name: /Who checked it/ });
    await userEvent.clear(by);
    await userEvent.type(by, "Invented Checker");
    await userEvent.click(screen.getByRole("button", { name: /As its condition says/ }));
    await userEvent.click(await screen.findByRole("option", { name: "Not fit to move" }));
    await userEvent.click(screen.getByRole("button", { name: "Save the check" }));
    await waitFor(() => {
      expect(sent.find((s) => s.method === "POST")?.body).toEqual({
        check: {
          checkedOn: localToday(),
          checkedBy: "Invented Checker",
          condition: "good",
          reason: "routine",
          fitToMove: false,
        },
      });
    });
    await userEvent.click(await screen.findByRole("button", { name: "Change what it needs" }));
    await userEvent.clear(screen.getByRole("textbox", { name: "Hazards" }));
    await userEvent.clear(screen.getByRole("textbox", { name: /Next condition check/ }));
    await userEvent.click(screen.getByRole("button", { name: "Save" }));
    await waitFor(() => {
      expect(sent.find((s) => s.method === "PUT")?.body).toEqual({
        needs: { ...needs, hazards: "", nextCheckOn: null },
        expectedVersion: 2,
      });
    });
  });

  it("is left out when the server doesn't give it", async () => {
    const sent = fakeServer({});
    show(<ConditionPanel recordId={HAT} />);
    await waitFor(() => {
      expect(sent).toHaveLength(2);
    });
    expect(screen.getByRole("main").textContent).toBe("");
  });
});

describe("planned checks on the schedule", () => {
  it("are listed with their record and reminded of by it", async () => {
    const check = (extra: Record<string, unknown>) => ({
      recordId: HAT,
      title: "Invented hat",
      siteId: SITE_1,
      nextCheckOn: "2026-12-01",
      lastCheckOn: "2025-01-01",
      state: "overdue",
      mayEdit: true,
      remindedAt: null,
      ...extra,
    });
    const sent = fakeServer({
      [`GET /api/care-tasks?siteId=${SITE_1}`]: [
        200,
        { tasks: [], more: false, today: "2026-12-23", mayAdd: true },
      ],
      [`GET /api/planned-checks?siteId=${SITE_1}`]: [
        200,
        {
          checks: [
            check({}),
            check({
              recordId: LOAN,
              title: "Invented fan",
              state: "later",
              nextCheckOn: "2027-09-01",
            }),
          ],
        },
      ],
      "POST /api/care-reminders": [200, { sent: 1, reminded: 1, skipped: [] }],
    });
    show(<CareSchedule />, "/sites/:siteId/care", `/sites/${SITE_1}/care`);
    const due = await screen.findByRole("list", { name: "Condition checks due" });
    expect(due.textContent).toBe(
      "Invented hat · Overdue since 2026-12-01 · last checked 2025-01-01",
    );
    expect(screen.getByRole("list", { name: "Condition checks planned" }).textContent).toContain(
      "Invented fan",
    );
    await userEvent.click(screen.getByRole("button", { name: "Email reminders" }));
    await waitFor(() => {
      expect(sent.find((s) => s.method === "POST")?.body).toEqual({ itemIds: [HAT] });
    });
  });
});
