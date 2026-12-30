// @vitest-environment jsdom
// Messages between the people who sign in (S-3300): the list and its number,
// one opened and marked read, an answer with a file, a new one to a group,
// and an item its reader may not open. Everyone here is invented.
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { cleanup, render, screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { Outlet, RouterProvider, createMemoryRouter } from "react-router";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { EMPTY_STAFF_PROFILE } from "@oculus/core/staff-profile-parts";
import { SITE_1, fakeServer, me } from "../testing.fixtures";
import Messages from "./Messages";
import { lastWords, nameOf, sizeText, type Conversation } from "./model";

beforeEach(() => {
  // jsdom has no layout to scroll.
  Element.prototype.scrollIntoView = () => undefined;
});
afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
});

const ME = "11111111-1111-4111-8111-111111111111";
const VIC = "22222222-2222-4222-8222-222222222222";
const ROSA = "33333333-3333-4333-8333-333333333333";
const TALK = "44444444-4444-4444-8444-444444444444";
const RECORD = "55555555-5555-4555-8555-555555555555";
const PATH = "/api/staff-messages";
const someone = (userId: string, displayName: string, readThrough = 0) => ({
  userId,
  displayName,
  photo: null,
  readThrough,
});
const talk: Conversation = {
  id: TALK,
  name: "",
  people: [someone(ME, "Ada Invented", 1), someone(VIC, "Vic Abbot", 2)],
  lastAt: "2026-12-29T10:00:00.000Z",
  last: { author: VIC, body: "Is this the depot?", attached: 0 },
  unread: 1,
};
const group: Conversation = {
  ...talk,
  id: ROSA,
  name: "Exhibit helpers",
  people: [...talk.people, someone(ROSA, "Rosa Moss")],
  unread: 0,
};
const inbox = { conversations: [talk, group], mail: { messages: true } };
const message = (seq: number, author: string, body: string, extra: object = {}) => ({
  seq,
  author,
  body,
  records: [],
  files: [],
  sentAt: "2026-12-29T10:00:00.000Z",
  ...extra,
});
const opened = {
  conversation: { ...talk, open: true },
  messages: [
    message(1, ME, "Hello"),
    message(2, VIC, "Is this the depot?", {
      records: [{ recordId: RECORD, siteId: SITE_1 }],
      files: [{ id: ROSA, name: "letter.pdf", size: 2048 }],
    }),
  ],
  more: false,
};

function show(at: string) {
  const router = createMemoryRouter(
    [
      {
        element: <Outlet context={{ me: { ...me([]), userId: ME }, lastSite: undefined }} />,
        children: [
          { path: "/messages", element: <Messages /> },
          { path: "/messages/:conversationId", element: <Messages /> },
        ],
      },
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

it("says who is in a conversation and who spoke last", () => {
  expect(nameOf(talk, ME)).toBe("Vic Abbot");
  expect(nameOf(group, ME)).toBe("Exhibit helpers");
  expect(lastWords(talk, ME)).toBe("Is this the depot?");
  expect(lastWords(talk, VIC)).toBe("You: Is this the depot?");
  expect(lastWords(group, ME)).toBe("Vic: Is this the depot?");
  expect(lastWords({ ...talk, last: { author: VIC, body: "", attached: 2 } }, ME)).toBe(
    "2 attachments",
  );
  expect(sizeText(10)).toBe("1 KB");
  expect(sizeText(1_572_864)).toBe("1.5 MB");
});

describe("the messages page", () => {
  it("lists them with what is new, and turns the email off", async () => {
    const server = fakeServer({
      [`GET ${PATH}`]: [200, inbox],
      "PUT /api/staff-mail": [200, { messages: false }],
    });
    show("/messages");
    const row = await screen.findByRole("link", { name: /Vic Abbot/ });
    expect(row.textContent).toContain("1 new");
    expect(row.getAttribute("href")).toBe(`/messages/${TALK}`);
    await userEvent.click(screen.getByRole("checkbox", { name: /^Email me when/ }));
    await waitFor(() => {
      expect(server.find((c) => c.method === "PUT")?.body).toEqual({ messages: false });
    });
  });

  it("opens one, marks it read, and answers with a file", async () => {
    const server = fakeServer({
      [`GET ${PATH}`]: [200, inbox],
      [`GET ${PATH}/${TALK}`]: [200, opened],
      [`PUT ${PATH}/${TALK}/read`]: [200, {}],
      [`POST ${PATH}/${TALK}`]: [201, { seq: 3 }],
      "POST /api/staff-files": [201, { id: RECORD }],
      [`GET /api/record-titles?ids=${RECORD}`]: [200, { titles: {} }],
    });
    show(`/messages/${TALK}`);
    const said = await screen.findByRole("group", { name: "The conversation" });
    expect(within(said).getAllByRole("listitem").length).toBeGreaterThan(1);
    // An item she may not open says so, and names nothing.
    expect(await within(said).findByText("An item you can’t open")).toBeTruthy();
    expect(within(said).getByRole("link", { name: "letter.pdf (2 KB)" }).getAttribute("href")).toBe(
      `/api/staff-files/${ROSA}`,
    );
    await waitFor(() => {
      expect(server.find((c) => c.path.endsWith("/read"))?.body).toEqual({ through: 2 });
    });
    const send = screen.getByRole("button", { name: "Send" });
    expect(send).toHaveProperty("disabled", true);
    await userEvent.type(screen.getByLabelText("Write a message"), "Yes, it is.");
    await userEvent.upload(
      screen.getByLabelText("Add a file", { selector: "input" }),
      new File(["x"], "plan.txt"),
    );
    await screen.findByText("plan.txt (1 KB)");
    await userEvent.click(send);
    await waitFor(() => {
      expect(server.find((c) => c.method === "POST" && c.path === `${PATH}/${TALK}`)?.body).toEqual(
        { body: "Yes, it is.", records: [], files: [RECORD] },
      );
    });
    await waitFor(() => {
      expect(screen.getByLabelText<HTMLTextAreaElement>("Write a message").value).toBe("");
    });
  });

  it("keeps every message in sight when new ones come after older ones were shown", async () => {
    const page = (from: number, to: number, more: boolean) => ({
      conversation: { ...talk, open: true },
      messages: Array.from({ length: to - from + 1 }, (_, i) =>
        message(from + i, ME, `Words ${String(from + i)}`),
      ),
      more,
    });
    const replies: Record<string, [number, object]> = {
      [`GET ${PATH}`]: [200, inbox],
      [`GET ${PATH}/${TALK}`]: [200, page(3, 4, true)],
      [`GET ${PATH}/${TALK}?before=3`]: [200, page(1, 2, false)],
      [`PUT ${PATH}/${TALK}/read`]: [200, {}],
      [`POST ${PATH}/${TALK}`]: [201, { seq: 5 }],
    };
    fakeServer(replies);
    show(`/messages/${TALK}`);
    await userEvent.click(await screen.findByRole("button", { name: "Show earlier messages" }));
    await screen.findByText("Words 1");
    // The server gives only the newest, so the third is no longer among them (S-2045).
    replies[`GET ${PATH}/${TALK}`] = [200, page(4, 5, true)];
    await userEvent.type(screen.getByLabelText("Write a message"), "One more");
    await userEvent.click(screen.getByRole("button", { name: "Send" }));
    await screen.findByText("Words 5");
    for (const n of [1, 2, 3, 4]) expect(screen.getByText(`Words ${String(n)}`)).toBeTruthy();
  });

  it("starts one from a person's page, with others added and a name", async () => {
    const profile = (userId: string, displayName: string) => ({
      userId,
      displayName,
      systemManager: false,
      roles: [],
      photo: null,
      profile: EMPTY_STAFF_PROFILE,
    });
    const server = fakeServer({
      [`GET ${PATH}`]: [200, inbox],
      "GET /api/staff-directory": [
        200,
        {
          people: [profile(ME, "Ada Invented"), profile(VIC, "Vic Abbot"), profile(ROSA, "Rosa")],
          sites: [],
          truncated: false,
        },
      ],
      [`POST ${PATH}`]: [201, { id: TALK }],
      [`GET ${PATH}/${TALK}`]: [200, opened],
      [`PUT ${PATH}/${TALK}/read`]: [200, {}],
      [`GET /api/record-titles?ids=${RECORD}`]: [200, { titles: {} }],
    });
    const router = show(`/messages?to=${VIC}`);
    const vic = await screen.findByRole("checkbox", { name: "Vic Abbot" });
    expect((vic as HTMLInputElement).checked).toBe(true);
    // Not to oneself.
    expect(screen.queryByRole("checkbox", { name: "Ada Invented" })).toBeNull();
    expect(screen.queryByLabelText("Name for the group (optional)")).toBeNull();
    await userEvent.click(screen.getByRole("checkbox", { name: "Rosa" }));
    await userEvent.type(screen.getByLabelText("Name for the group (optional)"), "Helpers");
    await userEvent.type(screen.getByLabelText("Message"), "Hello both");
    await userEvent.click(screen.getByRole("button", { name: "Send" }));
    await waitFor(() => {
      expect(router.state.location.pathname).toBe(`/messages/${TALK}`);
    });
    expect(server.find((c) => c.method === "POST")?.body).toEqual({
      to: [VIC, ROSA],
      name: "Helpers",
      body: "Hello both",
      records: [],
      files: [],
    });
  });

  it("says when there is no such conversation, and when nobody is left in one", async () => {
    fakeServer({ [`GET ${PATH}`]: [200, inbox], [`GET ${PATH}/${TALK}`]: [404, {}] });
    show(`/messages/${TALK}`);
    expect(await screen.findByText(/no such conversation/)).toBeTruthy();
    cleanup();
    fakeServer({
      [`GET ${PATH}`]: [200, inbox],
      [`GET ${PATH}/${TALK}`]: [
        200,
        { ...opened, messages: [], conversation: { ...talk, open: false } },
      ],
    });
    show(`/messages/${TALK}`);
    expect(await screen.findByText(/^Nobody else in this conversation signs in/)).toBeTruthy();
    expect(screen.queryByLabelText("Write a message")).toBeNull();
  });
});
