// @vitest-environment jsdom
// Recurring care's screens (S-555, D-670): the schedule's due and later
// tasks as text, a task added for a record and for a place, one marked done
// with a condition check at the version read, a stale change explained, the
// reminder and its refusals, a record's panel left out when the server
// doesn't give it, and what is due on a site's first page. Everything is
// invented.
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { cleanup, render, screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import type { ReactNode } from "react";
import { RouterProvider, createMemoryRouter } from "react-router";
import { afterEach, describe, expect, it, vi } from "vitest";
import { ORG_A, SITE_1, fakeServer, me, type Handler, type Reply } from "../testing.fixtures";
import CareDue from "./CareDue";
import CarePanel from "./CarePanel";
import CareSchedule from "./CareSchedule";
import { carePath, doneBody, taskBody, type CareTask } from "./care-words";
import { placeChoices } from "./places";

afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
});

const SADDLE = "11111111-1111-4111-8111-111111111111";
const BOX = "22222222-2222-4222-8222-222222222222";
const ROOM = "33333333-3333-4333-8333-333333333333";
const TASK = "44444444-4444-4444-8444-444444444444";
const LATER = "55555555-5555-4555-8555-555555555555";
const WORKER = "66666666-6666-4666-8666-666666666666";

const task = (extra: Partial<CareTask> = {}): CareTask => ({
  id: TASK,
  recordId: SADDLE,
  locationId: null,
  siteId: SITE_1,
  targetLabel: "Invented <b>saddle</b>",
  what: "Oil the leather",
  instructions: "",
  everyMonths: 6,
  nextDue: "2026-12-20",
  assigneeId: null,
  assigneeName: null,
  stopped: false,
  lastDone: null,
  state: "overdue",
  mine: false,
  mayEdit: true,
  remindedAt: null,
  version: 3,
  ...extra,
});
const list = (tasks: readonly CareTask[], mayAdd = true) => ({
  tasks,
  more: false,
  today: "2026-12-23",
  mayAdd,
});
const later = task({
  id: LATER,
  what: "Change the gel",
  recordId: null,
  locationId: BOX,
  targetLabel: "Vault › Box 7",
  state: "later",
  nextDue: "2027-06-01",
  mayEdit: false,
});
const SITE_LIST = `GET /api/care-tasks?siteId=${SITE_1}`;
const STAFF: Record<string, Reply | Handler> = {
  [`GET /api/care-staff?siteId=${SITE_1}`]: [
    200,
    { people: [{ userId: WORKER, name: "Invented Worker" }] },
  ],
};

function show(element: ReactNode, path = "/", at = "/") {
  const router = createMemoryRouter([{ path, element }], { initialEntries: [at] });
  render(
    <QueryClientProvider
      client={new QueryClient({ defaultOptions: { queries: { retry: false } } })}
    >
      <RouterProvider router={router} />
    </QueryClientProvider>,
  );
}
const schedule = () => {
  show(<CareSchedule />, "/sites/:siteId/care", `/sites/${SITE_1}/care`);
};

describe("the care schedule", () => {
  it("lists what is due first, as text, and hides changes the person may not make", async () => {
    fakeServer({ [SITE_LIST]: [200, list([task({ mine: true }), later])] });
    schedule();
    const due = await screen.findByRole("list", { name: "Overdue and due soon" });
    expect(due.textContent).toContain("Invented <b>saddle</b>");
    expect(due.textContent).toContain("Overdue since 2026-12-20 · every 6 months · Yours");
    const rest = screen.getByRole("list", { name: "Later, and stopped" });
    expect(rest.textContent).toContain("Next due 2027-06-01");
    expect(within(rest).queryByRole("button", { name: /Mark done/ })).toBeNull();
    expect(within(rest).getByRole("link", { name: "Vault › Box 7" }).getAttribute("href")).toBe(
      `/storage/locations/${BOX}`,
    );
  });

  it("marks a task done with a condition check, at the version read", async () => {
    const sent = fakeServer({
      [SITE_LIST]: [200, list([task()])],
      [`POST /api/care-tasks/${TASK}/done`]: [200, task({ version: 4 })],
    });
    schedule();
    await userEvent.click(
      await screen.findByRole("button", { name: "Mark done: Oil the leather" }),
    );
    const day = screen.getByRole<HTMLInputElement>("textbox", { name: /Day it was done/ });
    expect(day.value).toBe("2026-12-23");
    await userEvent.click(screen.getByRole("button", { name: /Also write on the record/ }));
    await userEvent.click(await screen.findByRole("option", { name: "Condition check: fair" }));
    await userEvent.type(screen.getByRole("textbox", { name: "Note (optional)" }), "Dry");
    await userEvent.click(screen.getByRole("button", { name: "Save as done" }));
    await waitFor(() => {
      expect(sent.find((s) => s.path.endsWith("/done"))?.body).toEqual({
        done: { doneOn: "2026-12-23", note: "Dry", condition: "fair" },
        expectedVersion: 3,
      });
    });
  });

  it("explains a stale change and a refusal in words", async () => {
    let status = 412;
    fakeServer({
      [SITE_LIST]: [200, list([task()])],
      ...STAFF,
      [`PUT /api/care-tasks/${TASK}`]: () =>
        status === 412
          ? [412, { error: "version_conflict", issues: [{ code: "version_conflict" }] }]
          : [422, { error: "invalid", issues: [{ message: "Say what is done." }] }],
    });
    schedule();
    await userEvent.click(await screen.findByRole("button", { name: "Change: Oil the leather" }));
    await userEvent.click(screen.getByRole("button", { name: "Stop doing this" }));
    expect(await screen.findByText(/Someone else changed this/)).toBeTruthy();
    status = 422;
    await userEvent.click(screen.getByRole("button", { name: "Save" }));
    expect(await screen.findByText("Say what is done.")).toBeTruthy();
  });

  it("adds a task for a storage place, done by someone chosen", async () => {
    const sent = fakeServer({
      [SITE_LIST]: [200, list([])],
      ...STAFF,
      "GET /api/storage": [
        200,
        {
          levels: { levels: ["Room", "Box"] },
          levelsVersion: 1,
          profiles: [],
          locations: [
            { location: { id: BOX, kind: "storage", name: "Box 7", parentId: ROOM }, version: 1 },
            { location: { id: ROOM, kind: "storage", name: "Vault" }, version: 1 },
          ],
        },
      ],
      "POST /api/care-tasks": [201, later],
    });
    schedule();
    await userEvent.click(await screen.findByRole("button", { name: "Add recurring care" }));
    await userEvent.click(screen.getByRole("button", { name: /What it is for/ }));
    await userEvent.click(await screen.findByRole("option", { name: "A box, shelf or room" }));
    await userEvent.click(screen.getByRole("button", { name: /Choose/ }));
    await userEvent.click(await screen.findByRole("option", { name: "Vault › Box 7" }));
    await userEvent.type(screen.getByRole("textbox", { name: /What is done/ }), "Change the gel");
    await userEvent.click(screen.getByRole("button", { name: /Who does it/ }));
    await userEvent.click(await screen.findByRole("option", { name: "Invented Worker" }));
    await userEvent.click(screen.getByRole("button", { name: "Save" }));
    await waitFor(() => {
      expect(sent.find((s) => s.method === "POST")?.body).toEqual({
        task: {
          what: "Change the gel",
          instructions: "",
          everyMonths: 12,
          nextDue: "2026-12-23",
          assigneeId: WORKER,
          stopped: false,
          locationId: BOX,
          siteId: SITE_1,
        },
      });
    });
    expect(await screen.findByText("Saved.")).toBeTruthy();
  });

  it("emails reminders of what is due, and says when mail isn't set up", async () => {
    let mail = true;
    const sent = fakeServer({
      [SITE_LIST]: [200, list([task(), later])],
      "POST /api/care-reminders": () =>
        mail ? [200, { sent: 2, reminded: 1, skipped: [] }] : [409, { error: "mail_not_set_up" }],
    });
    schedule();
    await userEvent.click(await screen.findByRole("button", { name: "Email reminders" }));
    expect(await screen.findByText("2 people emailed about 1 task; none left out.")).toBeTruthy();
    expect(sent.find((s) => s.method === "POST")?.body).toEqual({ itemIds: [TASK] });
    mail = false;
    await userEvent.click(screen.getByRole("button", { name: "Email reminders" }));
    expect(await screen.findByText("Not sent: Oculus has no email set up.")).toBeTruthy();
  });

  it("says so when the site isn't the person's to read", async () => {
    fakeServer({});
    schedule();
    expect(await screen.findByText(/You can't see this site's care schedule/)).toBeTruthy();
  });
});

describe("care on other pages", () => {
  const ME: Reply = [
    200,
    me([
      {
        siteId: SITE_1,
        organizationId: ORG_A,
        siteName: "Invented archive site",
        organizationName: "Invented Archive",
      },
    ]),
  ];

  it("shows a record's care and its history", async () => {
    fakeServer({
      "GET /api/me": ME,
      [`GET /api/care-tasks?recordId=${SADDLE}`]: [200, list([task()], false)],
      [`GET /api/care-tasks/${TASK}`]: [
        200,
        {
          task: task(),
          done: [
            {
              id: LATER,
              doneOn: "2026-06-20",
              nextDue: "2026-12-20",
              note: "Two coats.",
              conditionCheckId: BOX,
              treatmentId: null,
              recordedBy: "Invented Worker",
            },
          ],
        },
      ],
    });
    show(<CarePanel recordId={SADDLE} siteId={SITE_1} />);
    await userEvent.click(
      await screen.findByRole("button", { name: "Times done: Oil the leather" }),
    );
    expect((await screen.findByRole("list", { name: "Times done" })).textContent).toBe(
      "2026-06-20, Invented Worker · condition check written · Two coats.",
    );
    expect(screen.queryByRole("button", { name: "Add recurring care" })).toBeNull();
  });

  it("is left out when the server doesn't give it, or nothing is due", async () => {
    const sent = fakeServer({
      "GET /api/me": ME,
      [`GET /api/care-tasks?siteId=${SITE_1}&due=true`]: [200, list([])],
      [`GET /api/planned-checks?siteId=${SITE_1}&due=true`]: [200, { checks: [] }],
    });
    show(
      <main>
        <CarePanel locationId={BOX} />
        <CareDue siteId={SITE_1} />
      </main>,
    );
    await waitFor(() => {
      expect(sent.filter((s) => s.path.startsWith("/api/care-tasks"))).toHaveLength(2);
    });
    expect(screen.getByRole("main").textContent).toBe("");
  });

  it("names what is due on every site for the Storage screen", async () => {
    fakeServer({
      "GET /api/care-tasks?due=true": [200, list([task(), { ...later, state: "soon" }])],
      "GET /api/planned-checks?due=true": [
        200,
        {
          checks: [
            {
              recordId: SADDLE,
              title: "Invented plough",
              siteId: SITE_1,
              nextCheckOn: "2026-12-22",
              lastCheckOn: null,
              state: "overdue",
              mayEdit: true,
              remindedAt: null,
            },
          ],
        },
      ],
    });
    show(<CareDue />);
    expect(await screen.findByText("3 care tasks are due, 2 overdue")).toBeTruthy();
    expect(screen.getByText("Condition check: Invented plough (2026-12-22)")).toBeTruthy();
    expect(screen.getByText("Change the gel: Vault › Box 7 (2027-06-01)")).toBeTruthy();
    expect(screen.getAllByRole("link", { name: "Open the care schedule" })).toHaveLength(1);
  });
});

describe("what the forms send", () => {
  it("sends a number typed as one, and anything else as typed", () => {
    const form = {
      what: " Oil ",
      instructions: "",
      everyMonths: "6",
      nextDue: "2026-12-23 ",
      assigneeId: "",
    };
    expect(taskBody(form, false)).toMatchObject({ what: "Oil", everyMonths: 6, assigneeId: null });
    expect(taskBody({ ...form, everyMonths: "six" }, true)).toMatchObject({
      everyMonths: "six",
      stopped: true,
    });
    expect(doneBody({ doneOn: "2026-12-23", note: "", entry: "treatment" })).toEqual({
      doneOn: "2026-12-23",
      note: "",
      treatment: true,
    });
    expect(carePath({})).toBe("/api/care-tasks");
  });

  it("names places from the room down, outside places left out, and survives a loop", () => {
    const view = (locations: Record<string, unknown>[]) =>
      ({ locations: locations.map((location) => ({ location, version: 1 })) }) as never;
    expect(
      placeChoices(
        view([
          { id: BOX, kind: "storage", name: "Box 10", parentId: ROOM },
          { id: LATER, kind: "storage", name: "Box 9", parentId: ROOM },
          { id: ROOM, kind: "storage", name: "Vault" },
          { id: TASK, kind: "external", name: "A lender" },
        ]),
      ).map((p) => p.label),
    ).toEqual(["Vault", "Vault › Box 9", "Vault › Box 10"]);
    expect(
      placeChoices(view([{ id: BOX, kind: "storage", name: "Box", parentId: BOX }])),
    ).toHaveLength(1);
  });
});

describe("reminders past the first hundred (S-1982)", () => {
  it("names a hundred at a time, those not reminded of yet first, and says there are more", async () => {
    const id = (n: number) => `77777777-7777-4777-8777-${String(n).padStart(12, "0")}`;
    const tasks = Array.from({ length: 130 }, (_, n) =>
      task({
        id: id(n),
        what: `Care ${String(n)}`,
        remindedAt: n < 100 ? "2026-12-22T10:00:00.000Z" : null,
      }),
    );
    const sent = fakeServer({
      [SITE_LIST]: [200, list(tasks)],
      "POST /api/care-reminders": [200, { sent: 1, reminded: 100, skipped: [] }],
    });
    schedule();
    expect(await screen.findByText(/At most 100 go at a time.*There are 130/)).toBeTruthy();
    await userEvent.click(screen.getByRole("button", { name: /Send|Email|Remind/ }));
    await waitFor(() => {
      expect(sent.some((s) => s.method === "POST")).toBe(true);
    });
    const { itemIds } = sent.find((s) => s.method === "POST")?.body as { itemIds: string[] };
    expect(itemIds).toHaveLength(100);
    expect(itemIds.slice(0, 30)).toEqual(tasks.slice(100).map((x) => x.id));
  }, 20_000);
});

describe("care that can't be read, or is added for another site (S-1989)", () => {
  it("says so when a task's history or the planned checks can't be read", async () => {
    fakeServer({
      [SITE_LIST]: [200, list([task()])],
      [`GET /api/planned-checks?siteId=${SITE_1}`]: [500, { error: "server_error" }],
      [`GET /api/care-tasks/${TASK}`]: [500, { error: "server_error" }],
    });
    schedule();
    expect(await screen.findByText(/planned condition checks couldn't be read/)).toBeTruthy();
    await userEvent.click(
      await screen.findByRole("button", { name: "Times done: Oil the leather" }),
    );
    await waitFor(() => {
      expect(screen.queryByText("Loading…")).toBeNull();
    });
    expect(screen.getAllByRole("alert").length).toBeGreaterThan(1);
  });

  it("starts on the site last worked in, and keeps what was typed when another is chosen", async () => {
    const second = "99999999-9999-4999-8999-999999999999";
    const site = (siteId: string, siteName: string) => ({
      siteId,
      siteName,
      organizationId: ORG_A,
      organizationName: "Invented Archive",
    });
    const person = me([site(SITE_1, "First site"), site(second, "Second site")]);
    window.localStorage.setItem(`oculus.site.${person.userId}`, second);
    try {
      fakeServer({
        "GET /api/me": [200, person],
        [`GET /api/care-tasks?locationId=${BOX}`]: [200, list([])],
        ...STAFF,
        [`GET /api/care-staff?siteId=${second}`]: [200, { people: [] }],
      });
      show(<CarePanel locationId={BOX} />);
      await userEvent.click(await screen.findByRole("button", { name: "Add recurring care" }));
      const which = await screen.findByRole("button", { name: /Which site looks after it/ });
      expect(which.textContent).toContain("Second site");
      const what = screen.getByRole<HTMLInputElement>("textbox", { name: /What/ });
      await userEvent.type(what, "Change the gel");
      await userEvent.click(which);
      await userEvent.click(await screen.findByRole("option", { name: "First site" }));
      expect(screen.getByRole<HTMLInputElement>("textbox", { name: /What/ }).value).toBe(
        "Change the gel",
      );
    } finally {
      window.localStorage.clear();
    }
  });
});
