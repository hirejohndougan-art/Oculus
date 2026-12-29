// @vitest-environment jsdom
// Damage and loss's screens (S-628, D-673): the list as text, an incident
// recorded with an object found by words, one changed with the lender put
// on the list, a refusal in words, a condition report with its pictures, the
// description for the police first filled from the record, and the note on a
// record's page. Everything is invented.
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { cleanup, render, screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { RouterProvider, createMemoryRouter } from "react-router";
import type { ReactNode } from "react";
import { afterEach, describe, expect, it, vi } from "vitest";
import { localToday } from "../events/RecordEvents";
import { SITE_1, fakeServer } from "../testing.fixtures";
import IncidentList from "./IncidentList";
import IncidentScreen from "./IncidentScreen";
import RecordIncidents from "./RecordIncidents";
import type { IncidentView } from "./incident-words";

afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
});

const CUP = "11111111-1111-4111-8111-111111111111";
const HIDDEN = "22222222-2222-4222-8222-222222222222";
const LOAN = "33333333-3333-4333-8333-333333333333";
const ID = "44444444-4444-4444-8444-444444444444";
const PHOTO = "55555555-5555-4555-8555-555555555555";
const ONE = `/api/incidents/${ID}`;

const view = (extra: Partial<IncidentView> = {}): IncidentView => ({
  id: ID,
  siteId: SITE_1,
  incident: {
    kind: "theft",
    status: "open",
    summary: "Case <b>forced</b>.",
    happenedOn: "2026-12-20",
    reportedBy: "Invented Guard",
    howFound: "At opening.",
    objects: [
      { recordId: CUP, outcome: "missing", note: "" },
      { recordId: HIDDEN, outcome: "unharmed", note: "" },
    ],
    cause: "",
    done: "",
    lessons: "",
    told: [{ name: "Invented Police", as: "police", loanId: null, toldOn: "2026-12-21", note: "" }],
  },
  version: 2,
  mayEdit: true,
  titles: { [CUP]: "Invented cup" },
  reports: [
    {
      recordId: CUP,
      check: { checkedOn: "2026-12-21", checkedBy: "Ada", condition: "fair", note: "A dent." },
      photos: [{ id: PHOTO, title: "Cup, front" }],
    },
  ],
  lenders: [{ loanId: LOAN, number: "LI-1", lender: "Invented Lender" }],
  history: [{ version: 2, savedBy: "Ada", savedAt: "2026-12-21T00:00:00.000Z" }],
  ...extra,
});
const summary = {
  id: ID,
  siteId: SITE_1,
  kind: "theft",
  status: "open",
  summary: "Case <b>forced</b>.",
  happenedOn: "2026-12-20",
  objects: 2,
  untold: 1,
};

function show(element: ReactNode, path = "/", at = "/") {
  const router = createMemoryRouter(
    [
      { path, element },
      { path: "*", element: <p>elsewhere</p> },
    ],
    { initialEntries: [at] },
  );
  render(
    <QueryClientProvider
      client={new QueryClient({ defaultOptions: { queries: { retry: false } } })}
    >
      <main>
        <RouterProvider router={router} />
      </main>
    </QueryClientProvider>,
  );
  return router;
}
const openList = () =>
  show(<IncidentList />, "/sites/:siteId/incidents", `/sites/${SITE_1}/incidents`);
const openOne = () =>
  show(
    <IncidentScreen />,
    "/sites/:siteId/incidents/:incidentId",
    `/sites/${SITE_1}/incidents/${ID}`,
  );

describe("the list", () => {
  it("shows each incident as text, and records a new one", async () => {
    const sent = fakeServer({
      [`GET /api/incidents?siteId=${SITE_1}`]: [200, { incidents: [summary], mayAdd: true }],
      "GET /api/records?q=cup&*": [
        200,
        { records: [{ recordId: CUP, title: "Invented cup", kind: "object" }] },
      ],
      "POST /api/incidents": [201, view()],
    });
    const router = openList();
    const list = await screen.findByRole("list", { name: "Damage and loss" });
    expect(list.textContent).toBe(
      "Case <b>forced</b>.Theft, 2026-12-20 · Open · 2 objects · 1 still to be told",
    );
    await userEvent.click(screen.getByRole("button", { name: "Record damage or loss" }));
    await userEvent.type(screen.getByRole("textbox", { name: /What happened/ }), "A leak.");
    await userEvent.type(screen.getByRole("textbox", { name: /Reported by/ }), "Ada");
    const objects = screen.getByRole("group", { name: "Objects" });
    await userEvent.type(within(objects).getByRole("textbox"), "cup");
    await userEvent.click(within(objects).getByRole("button", { name: "Search" }));
    await userEvent.click(await within(objects).findByRole("button", { name: /Invented cup/ }));
    await userEvent.click(screen.getByRole("button", { name: "Save the incident" }));
    await waitFor(() => {
      expect(router.state.location.pathname).toBe(`/sites/${SITE_1}/incidents/${ID}`);
    });
    expect(sent.find((s) => s.method === "POST")?.body).toEqual({
      siteId: SITE_1,
      incident: {
        kind: "damage",
        status: "open",
        summary: "A leak.",
        happenedOn: localToday(),
        reportedBy: "Ada",
        howFound: "",
        cause: "",
        done: "",
        lessons: "",
        objects: [{ recordId: CUP, outcome: "damaged", note: "" }],
        told: [],
      },
    });
  });

  it("says so when the site isn't the person's to read", async () => {
    fakeServer({});
    openList();
    expect(await screen.findByText(/You can't see this site's incidents/)).toBeTruthy();
  });
});

describe("one incident", () => {
  it("shows what happened, its reports and who was told, hiding what the reader can't see", async () => {
    fakeServer({ [`GET ${ONE}`]: [200, view({ mayEdit: false, lenders: [] })] });
    openOne();
    const objects = await screen.findByRole("region", { name: "Objects" });
    expect(objects.textContent).toContain("Invented cup · Missing");
    expect(objects.textContent).toContain(
      "Condition report 2026-12-21, Ada: Fair · A dent. · Pictures: Cup, front",
    );
    expect(objects.textContent).toContain("An object you can't see · Unharmed");
    expect(screen.getByRole("region", { name: "Who is told" }).textContent).toContain(
      "Invented Police (Police): told 2026-12-21",
    );
    expect(screen.queryByRole("button", { name: "Change this incident" })).toBeNull();
    expect(screen.queryByRole("button", { name: /Add a condition report/ })).toBeNull();
  });

  it("puts the lender on the list to be told, at the version read", async () => {
    let refuse = true;
    const sent = fakeServer({
      [`GET ${ONE}`]: [200, view()],
      [`PUT ${ONE}`]: () =>
        refuse
          ? [
              422,
              { error: "invalid", issues: [{ message: "Someone listed hasn't been told yet." }] },
            ]
          : [200, view({ version: 3 })],
    });
    openOne();
    expect(await screen.findByText(/the lender isn't on the list to be told/)).toBeTruthy();
    await userEvent.click(screen.getByRole("button", { name: "Change this incident" }));
    await userEvent.click(
      screen.getByRole("button", { name: "Add the lender Invented Lender (loan LI-1)" }),
    );
    await userEvent.click(screen.getByRole("button", { name: "Save the incident" }));
    expect(await screen.findByText("Someone listed hasn't been told yet.")).toBeTruthy();
    refuse = false;
    await userEvent.click(screen.getByRole("button", { name: "Save the incident" }));
    await screen.findByRole("button", { name: "Change this incident" });
    const put = sent.filter((s) => s.method === "PUT").at(-1)?.body as {
      incident: { told: unknown[]; objects: unknown[] };
      expectedVersion: number;
    };
    expect(put.expectedVersion).toBe(2);
    expect(put.incident.told).toEqual([
      { name: "Invented Police", as: "police", loanId: null, toldOn: "2026-12-21", note: "" },
      { name: "Invented Lender", as: "lender", loanId: LOAN, toldOn: null, note: "" },
    ]);
    expect(put.incident.objects).toHaveLength(2);
  });

  it("writes a condition report with pictures chosen from the record's own", async () => {
    const sent = fakeServer({
      [`GET ${ONE}`]: [200, view()],
      [`GET /api/records/${CUP}/scans`]: [
        200,
        {
          scans: [
            { id: PHOTO, title: "Cup, front", mediaType: "image/jpeg" },
            { id: LOAN, title: "A paper", mediaType: "application/pdf" },
          ],
        },
      ],
      [`POST ${ONE}/reports`]: [201, view()],
    });
    openOne();
    await userEvent.click(
      await screen.findByRole("button", { name: "Add a condition report: Invented cup" }),
    );
    await userEvent.click(await screen.findByRole("checkbox", { name: /Cup, front/ }));
    expect(screen.queryByRole("checkbox", { name: /A paper/ })).toBeNull();
    await userEvent.type(screen.getByRole("textbox", { name: /What was found/ }), "Bent.");
    await userEvent.click(screen.getByRole("button", { name: "Save the report" }));
    await waitFor(() => {
      expect(sent.find((s) => s.method === "POST")?.body).toEqual({
        report: {
          recordId: CUP,
          checkedOn: localToday(),
          condition: "needs_conservation",
          note: "Bent.",
          photos: [PHOTO],
        },
      });
    });
  });

  it("starts the police's description from the record and prints what was typed", async () => {
    const fields = Object.fromEntries(
      [
        "type",
        "materials",
        "measurements",
        "inscriptions",
        "distinguishing",
        "title",
        "subject",
        "date",
        "maker",
        "description",
      ].map((k) => [k, k === "materials" ? "Silver" : ""]),
    );
    const path = `${ONE}/objects/${CUP}/description`;
    const sent = fakeServer({
      [`GET ${ONE}`]: [200, view()],
      [`GET ${path}`]: [200, { number: "2026.1", fields }],
    });
    openOne();
    await userEvent.click(
      await screen.findByRole("button", { name: "Description for the police: Invented cup" }),
    );
    const materials = await screen.findByRole<HTMLTextAreaElement>("textbox", {
      name: "Materials and techniques",
    });
    expect(materials.value).toBe("Silver");
    await userEvent.type(
      screen.getByRole("textbox", { name: "Distinguishing features" }),
      "A dent",
    );
    await userEvent.click(screen.getByRole("button", { name: "Download the description (PDF)" }));
    await waitFor(() => {
      expect(sent.find((s) => s.path === `${path}.pdf`)?.body).toEqual({
        fields: { ...fields, distinguishing: "A dent" },
        photos: [],
      });
    });
  });

  it("says when there is no such incident", async () => {
    fakeServer({});
    openOne();
    expect(await screen.findByText("There is no such incident you can see here.")).toBeTruthy();
  });
});

describe("on a record's page", () => {
  it("names the incidents it was part of, and nothing when there are none", async () => {
    fakeServer({ [`GET /api/incidents?recordId=${CUP}`]: [200, { incidents: [summary] }] });
    show(<RecordIncidents recordId={CUP} />);
    expect(
      (await screen.findByRole("link", { name: "Case <b>forced</b>." })).getAttribute("href"),
    ).toBe(`/sites/${SITE_1}/incidents/${ID}`);
    cleanup();
    const sent = fakeServer({ [`GET /api/incidents?recordId=${CUP}`]: [200, { incidents: [] }] });
    show(<RecordIncidents recordId={CUP} />);
    await waitFor(() => {
      expect(sent).toHaveLength(1);
    });
    expect(screen.getByRole("main").textContent).toBe("");
  });
});

describe("pictures for the police (S-1989)", () => {
  it("can't choose more than one PDF draws, and says how many", async () => {
    const path = `${ONE}/objects/${CUP}/description`;
    fakeServer({
      [`GET ${ONE}`]: [200, view()],
      [`GET ${path}`]: [200, { number: "2026.1", fields: {} }],
      [`GET /api/records/${CUP}/scans`]: [
        200,
        {
          scans: Array.from({ length: 12 }, (_, n) => ({
            id: `p${String(n)}`,
            title: `Picture ${String(n + 1)}`,
            mediaType: "image/jpeg",
          })),
        },
      ],
    });
    openOne();
    await userEvent.click(
      await screen.findByRole("button", { name: "Description for the police: Invented cup" }),
    );
    expect(await screen.findByText(/10 at most/)).toBeTruthy();
    for (let n = 1; n <= 10; n += 1) {
      await userEvent.click(screen.getByRole("checkbox", { name: `Picture ${String(n)}` }));
    }
    const eleventh = screen.getByRole<HTMLInputElement>("checkbox", { name: "Picture 11" });
    expect(eleventh.disabled).toBe(true);
    await userEvent.click(screen.getByRole("checkbox", { name: "Picture 1" }));
    expect(eleventh.disabled).toBe(false);
  });

  it("says when a record's pictures couldn't be read, not that it has none", async () => {
    const path = `${ONE}/objects/${CUP}/description`;
    fakeServer({
      [`GET ${ONE}`]: [200, view()],
      [`GET ${path}`]: [200, { number: "2026.1", fields: {} }],
      [`GET /api/records/${CUP}/scans`]: [429, { error: "rate_limited" }],
    });
    openOne();
    await userEvent.click(
      await screen.findByRole("button", { name: "Description for the police: Invented cup" }),
    );
    expect(await screen.findByText(/Too many tries/)).toBeTruthy();
    expect(screen.queryByText(/has no pictures/)).toBeNull();
  });
});
