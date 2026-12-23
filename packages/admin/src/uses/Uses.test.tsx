// @vitest-environment jsdom
// Use of collections (S-616): the month's calendar and list as text, a use
// recorded with people found by words and sent to the server, a change sent
// with the version read and a stale one explained, the yearly counts, the
// note for a site the person can't read, and a research request booked as a
// visit from Public submissions. Every name is invented.
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { cleanup, render, screen, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { RouterProvider, createMemoryRouter } from "react-router";
import { afterEach, describe, expect, it, vi } from "vitest";
import { SITE_1, fakeServer, type Reply } from "../testing.fixtures";
import BookVisit from "./BookVisit";
import { CollectionUses } from "./Uses";

afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
  vi.useRealTimers();
});

const PERSON = "11111111-1111-4111-8111-111111111111";
const LEDGER = "22222222-2222-4222-8222-222222222222";
const USE = "33333333-3333-4333-8333-333333333333";
const REQUEST = "44444444-4444-4444-8444-444444444444";

const view = {
  use: {
    id: USE,
    kind: "group-visit",
    status: "booked",
    date: "2026-04-10",
    summary: "A class of <b>invented</b> pupils.",
    peopleIds: [PERSON],
    objectIds: [LEDGER],
    visitors: 24,
    rulesAccepted: false,
  },
  siteId: SITE_1,
  version: 2,
  titles: { [PERSON]: "Invented School", [LEDGER]: "Invented 1920 ledger" },
  recordedBy: "u",
  recordedAt: "2026-04-01T10:00:00.000Z",
  changedBy: "u",
  changedAt: "2026-04-01T10:00:00.000Z",
};

const april = (mayEdit: boolean) => ({
  uses: [view],
  calendar: [{ date: "2026-04-10", uses: [view.use] }],
  more: false,
  mayEdit,
});

const COUNTS = {
  counts: [{ year: 2025, kind: "research-visit", uses: 3, visitors: 4, objects: 7 }],
};

function show(routes: Record<string, Reply | ((s: { body: unknown }) => Reply)>) {
  const sent = fakeServer(routes);
  const router = createMemoryRouter([{ path: "sites/:siteId/uses", element: <CollectionUses /> }], {
    initialEntries: [`/sites/${SITE_1}/uses`],
  });
  render(
    <QueryClientProvider
      client={new QueryClient({ defaultOptions: { queries: { retry: false } } })}
    >
      <RouterProvider router={router} />
    </QueryClientProvider>,
  );
  return sent;
}

function inApril() {
  vi.useFakeTimers({ toFake: ["Date"] });
  vi.setSystemTime(new Date("2026-04-15T12:00:00"));
}

describe("Use of collections (S-616)", () => {
  it("shows the month's calendar, its uses and the yearly counts as text", async () => {
    inApril();
    show({
      "GET /api/collection-uses?month=2026-04": [200, april(false)],
      "GET /api/collection-uses/counts": [200, COUNTS],
    });
    expect(await screen.findByRole("heading", { name: "Uses in April 2026" })).toBeTruthy();
    const calendar = screen.getByRole("table", { name: "Calendar of April 2026" });
    expect(within(calendar).getByText("Class or group visit · Booked")).toBeTruthy();
    expect(screen.getByText("A class of <b>invented</b> pupils.")).toBeTruthy();
    expect(screen.getByText("Invented School")).toBeTruthy();
    expect(screen.getByText("Invented 1920 ledger")).toBeTruthy();
    // A reader can't record or change uses.
    expect(screen.queryByRole("button", { name: "Record a use" })).toBeNull();
    expect(screen.queryByRole("button", { name: /Change the/ })).toBeNull();
    expect(await screen.findByRole("rowheader", { name: "2025" })).toBeTruthy();
    expect(screen.getByRole("button", { name: "Download the counts as CSV" })).toBeTruthy();
  });

  it("moves to the month before", async () => {
    inApril();
    const sent = show({
      "GET /api/collection-uses?month=2026-04": [200, april(false)],
      "GET /api/collection-uses?month=2026-03": [
        200,
        { uses: [], calendar: [], more: false, mayEdit: false },
      ],
      "GET /api/collection-uses/counts": [200, { counts: [] }],
    });
    await screen.findByRole("heading", { name: "Uses in April 2026" });
    await userEvent.click(screen.getByRole("button", { name: "Previous month" }));
    expect(
      await screen.findByText("No uses of the collection booked or recorded in March 2026."),
    ).toBeTruthy();
    expect(screen.getByText("No finished uses yet.")).toBeTruthy();
    expect(sent.some((s) => s.headers["x-oculus-site"] === SITE_1)).toBe(true);
  });

  it("records a use with a person found by words", async () => {
    inApril();
    const sent = show({
      "GET /api/collection-uses?month=2026-04": [200, april(true)],
      "GET /api/collection-uses/counts": [200, COUNTS],
      "GET /api/authorities?kind=agent&q=reader&limit=10": [
        200,
        { authorities: [{ recordId: PERSON, title: "Invented Reader", kind: "agent" }] },
      ],
      "POST /api/collection-uses": [201, view],
    });
    await userEvent.click(await screen.findByRole("button", { name: "Record a use" }));
    const form = screen.getByRole("group", { name: "Record a use of the collection" });
    await userEvent.type(
      within(form).getByRole("textbox", { name: /What was asked for or done/ }),
      "Looking at wages",
    );
    const people = within(form).getByRole("group", {
      name: "Find a person, family or organization",
    });
    await userEvent.type(within(people).getByRole("textbox"), "reader");
    await userEvent.click(within(people).getByRole("button", { name: "Search" }));
    await userEvent.click(await within(form).findByRole("button", { name: /Choose: Invented/ }));
    await userEvent.click(within(form).getByRole("checkbox", { name: /rules were accepted/ }));
    await userEvent.click(within(form).getByRole("button", { name: "Save" }));
    expect(await screen.findByText("Saved.")).toBeTruthy();
    const post = sent.find((s) => s.method === "POST");
    expect(post?.body).toEqual({
      use: {
        kind: "research-visit",
        status: "booked",
        date: "2026-04-01",
        summary: "Looking at wages",
        peopleIds: [PERSON],
        objectIds: [],
        visitors: 1,
        rulesAccepted: true,
      },
    });
  });

  it("sends a change with the version read, and explains a stale one", async () => {
    inApril();
    const sent = show({
      "GET /api/collection-uses?month=2026-04": [200, april(true)],
      "GET /api/collection-uses/counts": [200, COUNTS],
      [`PUT /api/collection-uses/${USE}`]: [
        412,
        { error: "version_conflict", issues: [{ path: [], code: "version_conflict" }] },
      ],
    });
    await userEvent.click(
      await screen.findByRole("button", { name: "Change the Class or group visit on 2026-04-10" }),
    );
    const form = screen.getByRole("group", { name: "Change this use" });
    // No reading-room rules for a group visit.
    expect(within(form).queryByRole("checkbox")).toBeNull();
    await userEvent.click(within(form).getByRole("button", { name: "Save" }));
    expect(await screen.findByText(/Someone else changed this use/)).toBeTruthy();
    const put = sent.find((s) => s.method === "PUT");
    expect((put?.body as { expectedVersion: number }).expectedVersion).toBe(2);
    expect((put?.body as { use: { visitors: number } }).use.visitors).toBe(24);
  });

  it("says plainly when the person can't read this site's uses", async () => {
    inApril();
    show({
      "GET /api/collection-uses?month=2026-04": [404, { error: "not_found" }],
      "GET /api/collection-uses/counts": [404, { error: "not_found" }],
    });
    expect(
      await screen.findByText(/Only people who may view this site's whole catalog/),
    ).toBeTruthy();
  });
});

describe("Book a visit from a research request (S-616)", () => {
  function book(routes: Record<string, Reply>) {
    const sent = fakeServer(routes);
    const done = vi.fn();
    const router = createMemoryRouter(
      [
        {
          path: "*",
          element: <BookVisit siteId={SITE_1} submissionId={REQUEST} onDone={done} />,
        },
      ],
      { initialEntries: ["/"] },
    );
    render(
      <QueryClientProvider
        client={new QueryClient({ defaultOptions: { queries: { retry: false } } })}
      >
        <RouterProvider router={router} />
      </QueryClientProvider>,
    );
    return { sent, done };
  }

  it("books the visit for the person chosen and says so", async () => {
    const { sent, done } = book({
      [`GET /api/collection-uses/from-request/${REQUEST}`]: [200, { useId: null }],
      "GET /api/authorities?kind=agent&q=reader&limit=10": [
        200,
        { authorities: [{ recordId: PERSON, title: "Invented Reader", kind: "agent" }] },
      ],
      "POST /api/collection-uses/from-request": [
        201,
        { ...view, use: { ...view.use, kind: "research-visit", date: "2026-05-02" } },
      ],
    });
    const day = await screen.findByRole("textbox", { name: /Day/ });
    await userEvent.clear(day);
    await userEvent.type(day, "2026-05-02");
    const person = screen.getByRole("group", { name: "The person's record" });
    await userEvent.type(within(person).getByRole("textbox"), "reader");
    await userEvent.click(within(person).getByRole("button", { name: "Search" }));
    await userEvent.click(await screen.findByRole("button", { name: /Choose: Invented Reader/ }));
    await userEvent.click(screen.getByRole("button", { name: "Book the visit" }));
    await vi.waitFor(() => {
      expect(done).toHaveBeenCalledWith("Booked as a research visit on 2026-05-02.");
    });
    expect(sent.find((s) => s.method === "POST")?.body).toEqual({
      submissionId: REQUEST,
      date: "2026-05-02",
      personId: PERSON,
      objectIds: [],
    });
  });

  it("says when the request is already a booked visit", async () => {
    book({ [`GET /api/collection-uses/from-request/${REQUEST}`]: [200, { useId: USE }] });
    expect(await screen.findByText("This request is already a booked visit.")).toBeTruthy();
    expect(screen.getByRole("link", { name: "Open Use of collections" }).getAttribute("href")).toBe(
      `/sites/${SITE_1}/uses`,
    );
  });
});
