// @vitest-environment jsdom
// Plans, reviews and audits (S-633, D-680): the backlog and a project's
// progress in words, a project saved at the version read, a review's result
// scored on its criteria, an audit's own-work refusal said in the server's
// words, a discrepancy marked fixed, and the reports' cells made safe.
// Everything is invented.
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { cleanup, render, screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { RouterProvider, createMemoryRouter } from "react-router";
import { afterEach, describe, expect, it, vi } from "vitest";
import { SITE_1, fakeServer, type Sent } from "../testing.fixtures";
import { auditCsv } from "./Audits";
import Planning from "./Planning";
import { reviewCsv } from "./Reviews";
import {
  criteriaOf,
  criteriaText,
  numberOf,
  projectBody,
  projectValues,
  type AuditView,
  type PlanList,
  type Project,
  type ReviewView,
} from "./model";

afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
});

const PLAN = "11111111-1111-4111-8111-111111111111";
const PROJECT = "22222222-2222-4222-8222-222222222222";
const REVIEW = "33333333-3333-4333-8333-333333333333";
const AUDIT = "44444444-4444-4444-8444-444444444444";
const LAMP = "55555555-5555-4555-8555-555555555555";
const WORKER = "66666666-6666-4666-8666-666666666666";

const project: Project = {
  id: PROJECT,
  title: "Shelve <b>the rest</b>",
  procedure: "location",
  note: "",
  measure: "no_place",
  target: 10,
  doneCount: 0,
  startCount: 110,
  countNow: 60,
  percent: 50,
  ownerId: WORKER,
  ownerName: "Invented Worker",
  dueOn: "2027-06-30",
  state: "under_way",
  version: 3,
};
const plans = (mayEdit = true): PlanList => ({
  plans: [
    {
      id: PLAN,
      title: "Backlog 2027",
      objectives: "Find a place for everything",
      startsOn: "2027-01-01",
      endsOn: null,
      closed: false,
      projects: [project],
      version: 1,
    },
  ],
  backlog: { objects: 200, counts: { no_place: 60 } },
  today: "2026-12-23",
  mayEdit,
});
const review: ReviewView = {
  review: {
    id: REVIEW,
    title: "Metalwork",
    method: "Two people score each.",
    criteria: [
      { label: "Relevance", max: 5 },
      { label: "Condition", max: 3 },
    ],
    startsOn: "2026-12-01",
    recommendations: "",
    finishedOn: null,
    keep: 0,
    conserve: 1,
    deaccession: 0,
    version: 2,
  },
  results: [
    {
      id: PLAN,
      recordId: LAMP,
      title: "=Lamp",
      scores: [4, 1],
      recommendation: "conserve",
      note: "Rusty",
      reviewedOn: "2026-12-02",
      recordedBy: "Invented Worker",
    },
  ],
  today: "2026-12-23",
  mayEdit: true,
};
const audit = (outcome: "pending" | "discrepancy"): AuditView => ({
  audit: {
    id: AUDIT,
    title: "Room check",
    area: "location",
    scope: "The room",
    sample: "random",
    sampledFrom: 40,
    findings: "",
    finishedOn: outcome === "pending" ? null : "2026-12-20",
    startedBy: "Invented Worker",
    pending: outcome === "pending" ? 1 : 0,
    right: 0,
    discrepancies: outcome === "pending" ? 0 : 1,
    open: outcome === "pending" ? 0 : 1,
    version: 1,
  },
  checks: [
    {
      recordId: LAMP,
      title: "Lamp",
      outcome,
      finding: outcome === "pending" ? "" : "=Wrong shelf",
      checkedBy: outcome === "pending" ? null : "Invented Worker",
      checkedAt: outcome === "pending" ? null : "2026-12-19T10:00:00.000Z",
      fix: "",
      fixedOn: null,
      fixedBy: null,
    },
  ],
  today: "2026-12-23",
  mayEdit: true,
});

const LISTS = {
  [`GET /api/documentation-plans?siteId=${SITE_1}`]: [200, plans()] as const,
  [`GET /api/documentation-staff?siteId=${SITE_1}`]: [
    200,
    { people: [{ userId: WORKER, name: "Invented Worker" }] },
  ] as const,
  [`GET /api/collection-reviews?siteId=${SITE_1}`]: [
    200,
    { reviews: [review.review], today: review.today, mayEdit: true },
  ] as const,
  [`GET /api/collection-reviews/${REVIEW}`]: [200, review] as const,
};
const auditList = (a: AuditView) => [200, { ...a, audits: [a.audit] }] as const;

function show() {
  const router = createMemoryRouter([{ path: "/sites/:siteId/planning", element: <Planning /> }], {
    initialEntries: [`/sites/${SITE_1}/planning`],
  });
  render(
    <QueryClientProvider
      client={new QueryClient({ defaultOptions: { queries: { retry: false } } })}
    >
      <RouterProvider router={router} />
    </QueryClientProvider>,
  );
}
const bodyOf = (sent: readonly Sent[], method: string) =>
  sent.find((s) => s.method === method)?.body;

describe("documentation plans", () => {
  it("show the backlog and each project's progress, as text", async () => {
    fakeServer({
      ...LISTS,
      [`GET /api/documentation-plans?siteId=${SITE_1}`]: [200, plans(false)],
    });
    show();
    const row = await screen.findByRole("row", { name: /No storage place recorded/ });
    expect(within(row).getByText("60")).toBeTruthy();
    const list = screen.getByRole("list", { name: "Projects of Backlog 2027" });
    expect(list.textContent).toContain("Shelve <b>the rest</b>");
    expect(list.textContent).toContain(
      "Under way · 50% · 60 left, from 110, aiming for 10 · Invented Worker · due 2027-06-30",
    );
    expect(screen.queryByRole("button", { name: /Change|Add/ })).toBeNull();
  });

  it("save a changed project at the version read, and explain a stale one", async () => {
    let status = 412;
    const sent = fakeServer({
      ...LISTS,
      [`PUT /api/documentation-projects/${PROJECT}`]: () =>
        status === 412 ? [412, { error: "version_conflict" }] : [200, plans().plans[0]],
    });
    show();
    await userEvent.click(await screen.findByRole("button", { name: /^Change: Shelve/ }));
    const target = screen.getByRole("textbox", { name: /Target/ });
    await userEvent.clear(target);
    await userEvent.type(target, "0");
    await userEvent.click(screen.getByRole("button", { name: "Save" }));
    expect(await screen.findByText(/Someone else changed this/)).toBeTruthy();
    status = 200;
    await userEvent.click(screen.getByRole("button", { name: "Save" }));
    expect(await screen.findByText("Saved.")).toBeTruthy();
    expect(bodyOf(sent, "PUT")).toEqual({
      project: {
        title: project.title,
        procedure: "location",
        note: "",
        measure: "no_place",
        target: 0,
        doneCount: 0,
        ownerId: WORKER,
        dueOn: "2027-06-30",
        state: "under_way",
      },
      expectedVersion: 3,
    });
  });

  it("say so when the site isn't theirs to see", async () => {
    fakeServer({});
    show();
    expect(await screen.findByText(/You can't see this site's plans/)).toBeTruthy();
  });

  it("send a hand count only without a counted backlog, and a bad number as typed", () => {
    const v = { ...projectValues(project), doneCount: "7" };
    expect(projectBody(v)).toMatchObject({ doneCount: 0 });
    expect(projectBody({ ...v, measure: "" })).toMatchObject({ doneCount: 7, measure: null });
    expect(numberOf(" 12 ")).toBe(12);
    expect(numberOf("a few")).toBe("a few");
  });
});

describe("collections reviews", () => {
  it("score a record on each criterion", async () => {
    const sent = fakeServer({
      ...LISTS,
      [`GET /api/records?q=lamp&*`]: [
        200,
        { records: [{ recordId: LAMP, title: "Lamp", kind: "object" }] },
      ],
      [`POST /api/collection-reviews/${REVIEW}/results`]: [201, review],
    });
    show();
    await userEvent.click(await screen.findByRole("button", { name: "Collections reviews" }));
    await userEvent.click(await screen.findByRole("button", { name: "Metalwork" }));
    expect((await screen.findByRole("table")).textContent).toContain("5 of 8");
    await userEvent.type(screen.getByRole("textbox", { name: /The object or unit/ }), "lamp");
    await userEvent.click(screen.getByRole("button", { name: /Find|Search/ }));
    await userEvent.click(await screen.findByRole("button", { name: /Lamp/ }));
    await userEvent.type(screen.getByRole("textbox", { name: /Relevance/ }), "5");
    await userEvent.type(screen.getByRole("textbox", { name: /Condition \(0 to 3\)/ }), "2");
    await userEvent.click(screen.getByRole("button", { name: "Save the result" }));
    await waitFor(() => {
      expect(bodyOf(sent, "POST")).toEqual({
        result: {
          recordId: LAMP,
          scores: [5, 2],
          recommendation: "keep",
          note: "",
          reviewedOn: "2026-12-23",
        },
      });
    });
  });

  it("read criteria typed one a line, and make a report's cells safe to open", () => {
    expect(criteriaOf("Relevance = 5\n\n Rarity\n")).toEqual([
      { label: "Relevance", max: 5 },
      { label: "Rarity", max: 5 },
    ]);
    expect(criteriaText(review.review.criteria)).toBe("Relevance = 5\nCondition = 3");
    const [head, row] = reviewCsv(review).split("\r\n");
    expect(head).toBe(
      "Title,Record ID,Relevance (5),Condition (3),Total,Recommendation,Note,Day reviewed,Recorded by",
    );
    expect(row).toBe(`'=Lamp,${LAMP},4,1,5,Conserve,Rusty,2026-12-02,Invented Worker`);
  });
});

describe("audits", () => {
  it("say in the server's words that nobody checks their own work", async () => {
    fakeServer({
      ...LISTS,
      [`GET /api/collection-audits?siteId=${SITE_1}`]: auditList(audit("pending")),
      [`GET /api/collection-audits/${AUDIT}`]: [200, audit("pending")],
      [`POST /api/collection-audits/${AUDIT}/records/${LAMP}/check`]: [
        422,
        { error: "invalid", issues: [{ message: "This is your own work." }] },
      ],
    });
    show();
    await userEvent.click(await screen.findByRole("button", { name: "Audits" }));
    await userEvent.click(await screen.findByRole("button", { name: "Room check" }));
    expect(await screen.findByText(/1 drawn at random from 40/)).toBeTruthy();
    expect(screen.queryByRole("button", { name: "Finish the audit" })).toBeNull();
    await userEvent.click(screen.getByRole("button", { name: "Lamp is right" }));
    expect(await screen.findByText("This is your own work.")).toBeTruthy();
  });

  it("follow a discrepancy to fixed after the audit is finished", async () => {
    const sent = fakeServer({
      ...LISTS,
      [`GET /api/collection-audits?siteId=${SITE_1}`]: auditList(audit("discrepancy")),
      [`GET /api/collection-audits/${AUDIT}`]: [200, audit("discrepancy")],
      [`POST /api/collection-audits/${AUDIT}/records/${LAMP}/fix`]: [200, audit("discrepancy")],
    });
    show();
    await userEvent.click(await screen.findByRole("button", { name: "Audits" }));
    await userEvent.click(await screen.findByRole("button", { name: "Room check" }));
    expect(screen.queryByRole("button", { name: /Take back/ })).toBeNull();
    await userEvent.click(await screen.findByRole("button", { name: "Mark fixed: Lamp" }));
    await userEvent.type(screen.getByRole("textbox", { name: /What was done/ }), "Moved");
    await userEvent.click(screen.getByRole("button", { name: "Save" }));
    await waitFor(() => {
      expect(bodyOf(sent, "POST")).toEqual({ fixedOn: "2026-12-23", fix: "Moved" });
    });
  });

  it("make a report's cells safe to open", () => {
    expect(auditCsv(audit("discrepancy")).split("\r\n")[1]).toBe(
      `Lamp,${LAMP},Wrong,'=Wrong shelf,Invented Worker,,`,
    );
  });
});

describe("a review being changed while results are added (S-1986)", () => {
  it("keeps what was typed when a result is saved", async () => {
    fakeServer({
      ...LISTS,
      [`GET /api/records?q=lamp&*`]: [
        200,
        { records: [{ recordId: LAMP, title: "Lamp", kind: "object" }] },
      ],
      [`POST /api/collection-reviews/${REVIEW}/results`]: [201, review],
    });
    show();
    await userEvent.click(await screen.findByRole("button", { name: "Collections reviews" }));
    await userEvent.click(await screen.findByRole("button", { name: "Metalwork" }));
    await userEvent.click(await screen.findByRole("button", { name: /Change|finish/ }));
    const advice = screen.getByRole<HTMLTextAreaElement>("textbox", {
      name: /recommendations/i,
    });
    await userEvent.type(advice, "Rehouse the silver");
    await userEvent.type(screen.getByRole("textbox", { name: /The object or unit/ }), "lamp");
    await userEvent.click(screen.getByRole("button", { name: /Find|Search/ }));
    await userEvent.click(await screen.findByRole("button", { name: /Lamp$/ }));
    await userEvent.type(screen.getByRole("textbox", { name: /Relevance/ }), "5");
    await userEvent.type(screen.getByRole("textbox", { name: /Condition \(0 to 3\)/ }), "2");
    await userEvent.click(screen.getByRole("button", { name: "Save the result" }));
    expect(await screen.findByText("Saved.")).toBeTruthy();
    expect(
      screen.getByRole<HTMLTextAreaElement>("textbox", { name: /recommendations/i }).value,
    ).toBe("Rehouse the silver");
  });
});
