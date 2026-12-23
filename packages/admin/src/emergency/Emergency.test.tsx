// @vitest-environment jsdom
// Emergency planning's screens (S-627, D-672): the plan and the salvage list
// by place shown as text, the plan changed and sent at the version read
// with empty rows left out, a refusal in words, the PDF asked for, a site
// the person can't read explained; and a record's salvage priority set and
// taken away. Everything is invented.
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { cleanup, render, screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import type { ReactNode } from "react";
import { RouterProvider, createMemoryRouter } from "react-router";
import { afterEach, describe, expect, it, vi } from "vitest";
import { SITE_1, fakeServer } from "../testing.fixtures";
import EmergencyPlanScreen from "./EmergencyPlan";
import SalvagePanel from "./SalvagePanel";
import { emptyRow, planBody, type EmergencyView } from "./plan-words";

afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
});

const QUILT = "11111111-1111-4111-8111-111111111111";
const VAULT = "22222222-2222-4222-8222-222222222222";
const PLAN = `/api/sites/${SITE_1}/emergency-plan`;

const view = (extra: Partial<EmergencyView> = {}): EmergencyView => ({
  plan: {
    steps: "Call 911.\nCall Ada.",
    contacts: [{ name: "Ada <b>Invented</b>", role: "Registrar", phone: "555-0100", note: "" }],
    evacuation: [],
    risks: [{ risk: "Hurricane", likelihood: "high", effect: "low", action: "Board up." }],
    assessedOn: "2026-06-01",
    copies: [],
  },
  version: 4,
  mayEdit: true,
  history: [{ version: 4, savedBy: "Ada", savedAt: "2026-06-02T00:00:00.000Z" }],
  salvage: [
    {
      placeId: VAULT,
      label: "Vault",
      outside: false,
      priority: 2,
      note: "Key by the door.",
      items: [
        {
          recordId: QUILT,
          title: "Invented quilt",
          number: "2026.1",
          priority: 1,
          note: "Two people.",
          hazards: "Pins.",
          handling: "",
        },
      ],
    },
  ],
  more: false,
  ...extra,
});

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
const open = () => {
  show(<EmergencyPlanScreen />, "/sites/:siteId/emergency", `/sites/${SITE_1}/emergency`);
};

describe("the emergency plan", () => {
  it("shows whom to call and what to save, by place, as text", async () => {
    fakeServer({ [`GET ${PLAN}`]: [200, view({ mayEdit: false })] });
    open();
    const calls = await screen.findByRole("region", { name: "Whom to call" });
    expect(calls.textContent).toContain("Ada <b>Invented</b>: 555-0100");
    expect(screen.getByRole("region", { name: "What to save, by place" }).textContent).toContain(
      "Save second: everything in it. Key by the door.",
    );
    expect(screen.getByRole("list", { name: "Vault" }).textContent).toBe(
      "Save first: Invented quilt (2026.1) · Hazards: Pins. · Two people.",
    );
    expect(screen.getByRole("region", { name: "Risks" }).textContent).toContain(
      "How likely: High. How bad: Low.",
    );
    expect(screen.queryByRole("button", { name: "Change the plan" })).toBeNull();
  });

  it("is changed at the version read, and a refusal shown in words", async () => {
    let refuse = true;
    const sent = fakeServer({
      [`GET ${PLAN}`]: [200, view()],
      [`PUT ${PLAN}`]: () =>
        refuse
          ? [422, { error: "invalid", issues: [{ message: "Say what each risk is." }] }]
          : [200, view({ version: 5 })],
    });
    open();
    await userEvent.click(await screen.findByRole("button", { name: "Change the plan" }));
    const places = screen.getByRole("group", { name: "Where objects go" });
    await userEvent.click(within(places).getByRole("button", { name: "Add a place" }));
    await userEvent.type(within(places).getByRole("textbox", { name: "Place" }), "Church hall");
    await userEvent.click(within(places).getByRole("button", { name: "Add a place" }));
    await userEvent.click(screen.getByRole("button", { name: "Save the plan" }));
    expect(await screen.findByText("Say what each risk is.")).toBeTruthy();
    refuse = false;
    await userEvent.click(screen.getByRole("button", { name: "Save the plan" }));
    expect(await screen.findByText("Saved.")).toBeTruthy();
    expect(sent.filter((s) => s.method === "PUT").at(-1)?.body).toEqual({
      plan: { ...view().plan, evacuation: [{ name: "Church hall", note: "" }] },
      expectedVersion: 4,
    });
  });

  it("asks for the PDF, and says when the site isn't the person's to read", async () => {
    const sent = fakeServer({ [`GET ${PLAN}`]: [200, view()] });
    open();
    await userEvent.click(await screen.findByRole("button", { name: /^Download the plan/ }));
    await waitFor(() => {
      expect(sent.map((s) => s.path)).toContain(`${PLAN}.pdf`);
    });
    cleanup();
    fakeServer({});
    open();
    expect(await screen.findByText(/You can't see this site's emergency plan/)).toBeTruthy();
  });

  it("sends no empty rows, and no day when none is given", () => {
    const form = {
      steps: "",
      assessedOn: " ",
      contacts: [emptyRow("contacts")],
      evacuation: [],
      risks: [emptyRow("risks"), { ...emptyRow("risks"), risk: "Fire" }],
      copies: [],
    };
    expect(planBody(form)).toEqual({
      steps: "",
      assessedOn: null,
      contacts: [],
      evacuation: [],
      risks: [{ risk: "Fire", likelihood: "medium", effect: "medium", action: "" }],
      copies: [],
    });
  });
});

describe("a salvage priority", () => {
  const READ = `GET /api/salvage-priority?recordId=${QUILT}`;
  it("is set with a note, then taken away", async () => {
    const sent = fakeServer({
      [READ]: [200, { priority: null, note: "", mayEdit: true }],
      "PUT /api/salvage-priority": (s) => [
        200,
        { note: "", ...(s.body as Record<string, unknown>), mayEdit: true },
      ],
    });
    show(<SalvagePanel recordId={QUILT} />);
    await userEvent.click(
      await screen.findByRole("button", { name: "Change the salvage priority" }),
    );
    await userEvent.click(screen.getByRole("button", { name: /Salvage priority/ }));
    await userEvent.click(await screen.findByRole("option", { name: "Save first" }));
    await userEvent.type(screen.getByRole("textbox", { name: /For whoever/ }), "Two people.");
    await userEvent.click(screen.getByRole("button", { name: "Save" }));
    expect(await screen.findByText("Save first · Two people.")).toBeTruthy();
    await userEvent.click(screen.getByRole("button", { name: "Change the salvage priority" }));
    await userEvent.click(screen.getByRole("button", { name: /Salvage priority/ }));
    await userEvent.click(await screen.findByRole("option", { name: "No salvage priority" }));
    await userEvent.click(screen.getByRole("button", { name: "Save" }));
    expect(await screen.findByText("No salvage priority")).toBeTruthy();
    expect(sent.filter((s) => s.method === "PUT").map((s) => s.body)).toEqual([
      { recordId: QUILT, priority: 1, note: "Two people." },
      { recordId: QUILT, priority: null },
    ]);
  });

  it("is left out for a reader when none is set", async () => {
    const sent = fakeServer({ [READ]: [200, { priority: null, note: "", mayEdit: false }] });
    show(<SalvagePanel recordId={QUILT} />);
    await waitFor(() => {
      expect(sent).toHaveLength(1);
    });
    expect(screen.getByRole("main").textContent).toBe("");
  });
});
