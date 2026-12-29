// @vitest-environment jsdom
// Forms opened on something that is read again meanwhile (S-1980): what is
// saved names the version the form was opened on, so another person's newer
// change is refused as stale and never put over. Everything is invented.
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { cleanup, render, screen, waitFor } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import type { ReactNode } from "react";
import { MemoryRouter, Route, Routes } from "react-router";
import { afterEach, describe, expect, it, vi } from "vitest";
import { RecordTreatments } from "../conservation/Conservation";
import EmergencyPlanScreen from "../emergency/EmergencyPlan";
import IncidentScreen from "../incidents/IncidentScreen";
import EntryTerms from "../movements/EntryTerms";
import { Plans } from "../planning/Plans";
import { StageSets } from "../stages/StageSets";
import { ORG_A, SITE_1, fakeServer, me, type Handler, type Reply } from "../testing.fixtures";
import ConditionPanel from "./ConditionPanel";

afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
});

const REC = "11111111-1111-4111-8111-111111111111";
const ID = "22222222-2222-4222-8222-222222222222";
const PROJECT = "33333333-3333-4333-8333-333333333333";
const ME = "44444444-4444-4444-8444-444444444444";
const OTHER = "55555555-5555-4555-8555-555555555555";
const A1 = {
  siteId: SITE_1,
  organizationId: ORG_A,
  siteName: "Invented site",
  organizationName: "Invented Archive",
};

const needs = (version: number) => ({
  needs: {
    hazards: "",
    handling: version === 1 ? "" : "Two people",
    packing: "",
    storage: "",
    display: "",
    nextCheckOn: null,
  },
  version,
  checkState: null,
  mayEdit: true,
  history: [],
});
const treatment = (version: number) => ({
  treatment: {
    id: ID,
    recordId: REC,
    status: "approved",
    proposedOn: "2026-12-01",
    proposedBy: OTHER,
    proposal: "Clean it",
    ...(version === 1 ? {} : { materials: "Wax" }),
  },
  version,
  costHidden: false,
  savedBy: OTHER,
  savedAt: "2026-12-01T00:00:00.000Z",
});
const project = (version: number) => ({
  id: PROJECT,
  title: "Shelve the rest",
  procedure: "location",
  note: version === 1 ? "" : "Theirs",
  measure: null,
  target: 10,
  doneCount: 0,
  startCount: 0,
  countNow: null,
  percent: null,
  ownerId: null,
  ownerName: null,
  dueOn: null,
  state: "planned",
  version,
});
const plans = (version: number) => ({
  plans: [
    {
      id: ID,
      title: "Backlog",
      objectives: version === 1 ? "" : "Theirs",
      startsOn: "2027-01-01",
      endsOn: null,
      closed: false,
      projects: [project(version)],
      version,
    },
  ],
  backlog: { objects: 0, counts: {} },
  today: "2026-12-23",
  mayEdit: true,
});
const incident = (version: number) => ({
  id: ID,
  siteId: SITE_1,
  incident: {
    kind: "damage",
    status: "open",
    summary: "A leak",
    happenedOn: "2026-12-20",
    reportedBy: "Ada",
    howFound: "",
    objects: [],
    cause: version === 1 ? "" : "Theirs",
    done: "",
    lessons: "",
    told: [],
  },
  version,
  mayEdit: true,
  titles: {},
  reports: [],
  lenders: [],
  history: [],
});
const plan = (version: number) => ({
  plan: {
    steps: version === 1 ? "" : "Theirs",
    contacts: [],
    evacuation: [],
    risks: [],
    assessedOn: null,
    copies: [],
  },
  version,
  mayEdit: true,
  history: [],
  salvage: [],
  more: false,
});
const stages = (version: number) => ({
  sets: [
    {
      id: ID,
      version,
      updatedAt: "2026-12-14T10:00:00.000Z",
      counts: {},
      definition: {
        label: version === 1 ? "Photography" : "Theirs",
        appliesTo: { kind: "object" },
        stages: [{ key: "a", label: "First", movers: [], requiredFields: [], needsImage: false }],
      },
    },
  ],
});

interface Case {
  readonly name: string;
  readonly element: ReactNode;
  readonly read: string;
  readonly reply: (version: number) => unknown;
  readonly put: string;
  readonly open: RegExp;
  readonly field: RegExp;
  readonly save: RegExp;
}

const CASES: readonly Case[] = [
  {
    name: "what a record needs",
    element: <ConditionPanel recordId={REC} />,
    read: `/api/records/${REC}/care-needs`,
    reply: needs,
    put: `/api/records/${REC}/care-needs`,
    open: /^Change what it needs/,
    field: /^Storage/,
    save: /^Save/,
  },
  {
    name: "a treatment's work",
    element: <RecordTreatments recordId={REC} canEdit canPublish userId={ME} />,
    read: `/api/records/${REC}/treatments`,
    reply: (version) => ({ treatments: [treatment(version)] }),
    put: `/api/treatments/${ID}`,
    open: /^Record the work/,
    field: /^Methods/,
    save: /^Save the work/,
  },
  {
    name: "a documentation project",
    element: <Plans siteId={SITE_1} />,
    read: `/api/documentation-plans?siteId=${SITE_1}`,
    reply: plans,
    put: `/api/documentation-projects/${PROJECT}`,
    open: /^Change: Shelve/,
    field: /^Note/,
    save: /^Save$/,
  },
  {
    name: "a documentation plan",
    element: <Plans siteId={SITE_1} />,
    read: `/api/documentation-plans?siteId=${SITE_1}`,
    reply: plans,
    put: `/api/documentation-plans/${ID}`,
    open: /^Change: Backlog/,
    field: /objectives/i,
    save: /^Save$/,
  },
  {
    name: "an incident",
    element: (
      <Routes>
        <Route path="*" element={<IncidentScreen />} />
      </Routes>
    ),
    read: "/api/incidents/",
    reply: incident,
    put: `/api/incidents/${ID}`,
    open: /^Change/,
    field: /learned|lessons/i,
    save: /^Save/,
  },
  {
    name: "an emergency plan",
    element: (
      <Routes>
        <Route path="*" element={<EmergencyPlanScreen />} />
      </Routes>
    ),
    read: "/api/sites//emergency-plan",
    reply: plan,
    put: "/api/sites//emergency-plan",
    open: /^Change/,
    field: /first/i,
    save: /^Save/,
  },
  {
    name: "a site's entry terms",
    element: <EntryTerms />,
    read: `/api/entry-terms?siteId=${SITE_1}`,
    reply: (version) => ({ text: version === 1 ? "Ours" : "Theirs", version, mayEdit: true }),
    put: "/api/entry-terms",
    open: /^Change/,
    field: /./,
    save: /^Save/,
  },
  {
    name: "a stage set",
    element: <StageSets />,
    read: "/api/stage-sets",
    reply: stages,
    put: `/api/stage-sets/${ID}`,
    open: /^Change|^Edit/,
    field: /^Name/,
    save: /^Save$/,
  },
];

describe("a form opened on something read again meanwhile (S-1980)", () => {
  it.each(CASES)("saves $name from the version it was opened on", async (c) => {
    let version = 1;
    const routes: Record<string, Reply | Handler> = {
      "GET /api/me": [200, me([A1])],
      [`GET ${c.read}`]: () => [200, c.reply(version)],
      [`GET /api/records/${REC}/condition-checks`]: [
        200,
        { checks: [], fitToday: { fit: false, because: "unchecked" } },
      ],
      [`GET /api/documentation-staff?siteId=${SITE_1}`]: [200, { people: [] }],
      [`PUT ${c.put}`]: [412, { error: "version_conflict" }],
    };
    const sent = fakeServer(routes);
    const client = new QueryClient({ defaultOptions: { queries: { retry: false } } });
    render(
      <QueryClientProvider client={client}>
        <MemoryRouter>{c.element}</MemoryRouter>
      </QueryClientProvider>,
    );
    await userEvent.click(await screen.findByRole("button", { name: c.open }));
    const [box] = await screen.findAllByRole("textbox", { name: c.field });
    if (box === undefined) throw new Error("no box to type in");
    await userEvent.type(box, " mine");
    version = 2;
    await client.invalidateQueries();
    expect((box as HTMLInputElement).value).toContain("mine");
    const [button] = screen.getAllByRole("button", { name: c.save });
    if (button === undefined) throw new Error("no save button");
    await userEvent.click(button);
    await waitFor(() => {
      expect(sent.some((s) => s.method === "PUT")).toBe(true);
    });
    expect(sent.find((s) => s.method === "PUT")?.body).toMatchObject({ expectedVersion: 1 });
    // The refusal is said, and what was typed is still there.
    expect(await screen.findByText(/Someone else/)).toBeTruthy();
    expect((box as HTMLInputElement).value).toContain("mine");
  });
});
