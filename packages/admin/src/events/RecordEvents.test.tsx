// @vitest-environment jsdom
// A record's events on its page (T-159b1, D-331): the list with who did it,
// the outcome and corrections both ways; "Add an event" sending a trimmed
// event (the label only for "other", who in words or as an agent, never
// both); no form for people who can't edit; nothing shown when the server
// refuses; and values shown as text.
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { cleanup, render, screen, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { MemoryRouter } from "react-router";
import { afterEach, describe, expect, it, vi } from "vitest";
import { setCsrfToken } from "../api";
import { CSRF, fakeServer, type Reply } from "../testing.fixtures";
import { RecordEvents, eventBody, eventName } from "./RecordEvents";

afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
});

const REC = "11111111-1111-4111-8111-111111111111";
const AGENT = "22222222-2222-4222-8222-222222222222";
const E1 = "33333333-3333-4333-8333-333333333333";
const E2 = "44444444-4444-4444-8444-444444444444";
const ME = "55555555-5555-4555-8555-555555555555";

const FIRST = {
  event: {
    id: E1,
    recordId: REC,
    type: "rehoused",
    on: "2026-11-02",
    by: "Invented Volunteer <img src=x onerror=alert(1)>",
    outcome: "Moved to 3 acid-free boxes",
  },
  recordedBy: "66666666-6666-4666-8666-666666666666",
  recordedAt: "2026-11-02T15:00:00.000Z",
};
const SECOND = {
  event: {
    id: E2,
    recordId: REC,
    type: "other",
    label: "Pest inspection",
    on: "2026-11-05",
    agentId: AGENT,
    note: "Invented note",
    corrects: E1,
  },
  recordedBy: ME,
  recordedAt: "2026-11-05T15:00:00.000Z",
};

function show(routes: Record<string, Reply>, canAdd = true) {
  const sent = fakeServer({
    [`GET /api/records/${AGENT}`]: [
      200,
      { record: { id: AGENT, title: "Invented Conservator", siteId: "s1" } },
    ],
    ...routes,
  });
  const utils = render(
    <QueryClientProvider client={new QueryClient()}>
      <MemoryRouter>
        <RecordEvents recordId={REC} canAdd={canAdd} userId={ME} />
      </MemoryRouter>
    </QueryClientProvider>,
  );
  return { sent, ...utils };
}

describe("RecordEvents", () => {
  it("lists the events with who, outcome, notes and corrections, as text", async () => {
    const { container } = show({
      [`GET /api/records/${REC}/events`]: [200, { events: [SECOND, FIRST] }],
    });
    const list = await screen.findByRole("list", { name: "Events" });
    const [newest, oldest] = within(list).getAllByRole("listitem");
    expect(newest?.textContent).toContain("Pest inspection, 2026-11-05");
    expect(newest?.textContent).toContain("Puts right: Rehoused, 2026-11-02");
    expect(newest?.textContent).toContain("Invented note");
    expect(newest?.textContent).toContain("by you");
    expect(await within(newest as HTMLElement).findByText("Invented Conservator")).toBeTruthy();
    expect(oldest?.textContent).toContain("Moved to 3 acid-free boxes");
    expect(oldest?.textContent).toContain("(put right by a later event)");
    expect(oldest?.textContent).toContain("Invented Volunteer <img");
    expect(oldest?.textContent).not.toContain("by you");
    expect(container.querySelector("img")).toBeNull();
  });

  it("adds an event, sent trimmed with the record from the address", async () => {
    setCsrfToken(CSRF);
    const sent = show({
      [`GET /api/records/${REC}/events`]: [200, { events: [FIRST] }],
      [`POST /api/records/${REC}/events`]: [201, FIRST],
    }).sent;
    const user = userEvent.setup();
    await user.click(await screen.findByRole("button", { name: "Add an event" }));
    await user.click(screen.getByRole("button", { name: /What happened/ }));
    await user.click(await screen.findByRole("option", { name: "Digitized" }));
    const day = screen.getByRole("textbox", { name: /Day it happened/ });
    await user.clear(day);
    await user.type(day, "2026-11-20");
    await user.type(screen.getByRole("textbox", { name: /Who did it \(in words\)/ }), "  Ann  ");
    await user.type(screen.getByRole("textbox", { name: "Outcome" }), "400 scans ");
    await user.click(screen.getByRole("button", { name: "Add the event" }));
    expect(await screen.findByRole("status")).toBeTruthy();
    const post = sent.find((s) => s.method === "POST");
    expect(post?.path).toBe(`/api/records/${REC}/events`);
    expect(post?.headers["x-oculus-csrf"]).toBe(CSRF);
    expect(post?.body).toEqual({
      event: { type: "digitized", on: "2026-11-20", by: "Ann", outcome: "400 scans" },
    });
  });

  it("shows the server's problem when an event is refused", async () => {
    setCsrfToken(CSRF);
    show({
      [`GET /api/records/${REC}/events`]: [200, { events: [] }],
      [`POST /api/records/${REC}/events`]: [
        422,
        {
          error: "invalid",
          issues: [{ path: ["on"], code: "future", message: "The day can't be after today." }],
        },
      ],
    });
    const user = userEvent.setup();
    expect(await screen.findByText("No events recorded yet.")).toBeTruthy();
    await user.click(screen.getByRole("button", { name: "Add an event" }));
    await user.click(screen.getByRole("button", { name: /What happened/ }));
    await user.click(await screen.findByRole("option", { name: "Cataloged" }));
    await user.click(screen.getByRole("button", { name: "Add the event" }));
    expect(await screen.findByText("The day can't be after today.")).toBeTruthy();
  });

  it("has no form for people who can't edit, and shows nothing when refused", async () => {
    show({ [`GET /api/records/${REC}/events`]: [200, { events: [FIRST] }] }, false);
    expect(await screen.findByRole("heading", { name: "Events" })).toBeTruthy();
    expect(screen.queryByRole("button", { name: "Add an event" })).toBeNull();
    cleanup();
    show({
      [`GET /api/records/${REC}/events`]: [404, { error: "invalid", issues: [] }],
    });
    await new Promise((r) => setTimeout(r, 50));
    expect(screen.queryByRole("heading", { name: "Events" })).toBeNull();
  });
});

describe("eventBody", () => {
  const base = {
    type: "processed",
    label: " left over ",
    on: " 2026-01-02 ",
    agentId: "",
    by: "  ",
    outcome: "",
    note: " n ",
    corrects: "",
  };
  it("trims, leaves empty boxes out and sends the label only for other", () => {
    expect(eventBody(base)).toEqual({ type: "processed", on: "2026-01-02", note: "n" });
    expect(eventBody({ ...base, type: "other" })).toEqual({
      type: "other",
      label: "left over",
      on: "2026-01-02",
      note: "n",
    });
  });
  it("sends an agent or words, never both, and the event it corrects", () => {
    expect(eventBody({ ...base, agentId: AGENT, by: "Ann", corrects: E1 })).toEqual({
      type: "processed",
      on: "2026-01-02",
      agentId: AGENT,
      note: "n",
      corrects: E1,
    });
  });
  it("names an event in words", () => {
    expect(eventName({ type: "restrictions_reviewed" })).toBe("Restrictions reviewed");
    expect(eventName({ type: "other", label: "Pest inspection" })).toBe("Pest inspection");
  });
});
