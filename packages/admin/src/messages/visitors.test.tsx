// @vitest-environment jsdom
// What visitors sent about items, in Messages (S-3360): the tabs for those who
// read them, one opened and marked read, answered by email, passed to a
// coworker without the sender's details, and Junk with why. Everyone here is
// invented.
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { cleanup, render, screen, waitFor } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { Outlet, RouterProvider, createMemoryRouter, useLocation } from "react-router";
import { afterEach, describe, expect, it, vi } from "vitest";
import { SITE_1, fakeServer, me } from "../testing.fixtures";
import Messages from "./Messages";
import Visitors from "./Visitors";

afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
});

const ID = "44444444-4444-4444-8444-444444444444";
const RECORD = "55555555-5555-4555-8555-555555555555";
const LIST = "/api/item-messages";
const ONE = `/api/sites/${SITE_1}/item-messages/${ID}`;
const message = {
  id: ID,
  siteId: SITE_1,
  recordId: RECORD,
  recordTitle: "Invented picnic",
  kind: "privacy",
  urgent: true,
  senderName: "Vera Visitor",
  senderEmail: "vera@example.org",
  senderPhone: null,
  message: "That is me. Please take it down.",
  howKnown: null,
  receivedAt: "2026-12-29T10:00:00.000000Z",
  state: "new",
  stateChangedAt: null,
  note: null,
  noteAt: null,
  confirmedAt: null,
  junk: null,
  file: null,
  replies: [],
};
const inbox = (over: object = {}) => ({
  sites: [{ siteId: SITE_1, manage: true }],
  messages: [message],
  next: null,
  unread: 1,
  junk: 2,
  urgentJunk: 1,
  mail: true,
  ...over,
});

function Handed() {
  return <pre>{JSON.stringify(useLocation().state)}</pre>;
}

function show(at: string) {
  const router = createMemoryRouter(
    [
      {
        element: <Outlet context={{ me: me([]), lastSite: undefined }} />,
        children: [
          { path: "/messages", element: at === "/messages" ? <Messages /> : <Handed /> },
          { path: "/messages/visitors", element: <Visitors box="visitors" /> },
          { path: "/messages/visitors/:siteId/:messageId", element: <Visitors box="visitors" /> },
          { path: "/messages/junk", element: <Visitors box="junk" /> },
          { path: "/messages/junk/:siteId/:messageId", element: <Visitors box="junk" /> },
        ],
      },
    ],
    { initialEntries: [at] },
  );
  render(
    <QueryClientProvider
      client={new QueryClient({ defaultOptions: { queries: { retry: false } } })}
    >
      <RouterProvider router={router} />
    </QueryClientProvider>,
  );
  return router;
}

describe("visitors' messages", () => {
  it("shows the tabs only to someone who reads a site's visitors", async () => {
    const staff = { conversations: [], mail: { messages: true, tickets: true } };
    fakeServer({ "GET /api/staff-messages": [200, staff], [`GET ${LIST}*`]: [200, inbox()] });
    show("/messages");
    expect(await screen.findByRole("link", { name: "Visitors (1)" })).toBeTruthy();
    expect(screen.getByRole("link", { name: "Junk (2)" })).toBeTruthy();
    cleanup();
    fakeServer({
      "GET /api/staff-messages": [200, staff],
      [`GET ${LIST}*`]: [200, inbox({ sites: [], messages: [] })],
    });
    show("/messages");
    expect(await screen.findByText("No messages yet.")).toBeTruthy();
    expect(screen.queryByRole("link", { name: /^Junk/ })).toBeNull();
  });

  it("opens one, marks it read, and answers it by email", async () => {
    const user = userEvent.setup();
    let failing = true;
    const sent = fakeServer({
      [`GET ${LIST}*`]: [200, inbox()],
      [`GET ${ONE}`]: [200, { message }],
      [`PUT ${ONE}`]: [200, { message: { ...message, state: "read" } }],
      [`POST ${ONE}/replies`]: () =>
        failing ? [502, { error: "mail_failed" }] : [201, { message }],
    });
    show(`/messages/visitors/${SITE_1}/${ID}`);
    expect(await screen.findByText("That is me. Please take it down.")).toBeTruthy();
    expect(screen.getByText("Urgent: Invented picnic")).toBeTruthy();
    await waitFor(() => {
      expect(sent.find((r) => r.method === "PUT")?.body).toEqual({ state: "read" });
    });
    await user.type(screen.getByLabelText(/Write back to Vera Visitor/), "We took it down.");
    await user.click(screen.getByRole("button", { name: "Send by email" }));
    expect(await screen.findByText(/nothing was kept/)).toBeTruthy();
    // What was typed stays for another try.
    failing = false;
    await user.click(screen.getByRole("button", { name: "Send by email" }));
    expect(await screen.findByText("Your reply is on its way to vera@example.org.")).toBeTruthy();
    expect(sent.filter((r) => r.method === "POST").at(-1)?.body).toEqual({
      body: "We took it down.",
    });
  });

  it("asks a coworker with the words and the item, never how to reach the sender", async () => {
    const user = userEvent.setup();
    fakeServer({
      [`GET ${LIST}*`]: [200, inbox({ mail: false })],
      [`GET ${ONE}`]: [200, { message: { ...message, state: "read" } }],
    });
    const router = show(`/messages/visitors/${SITE_1}/${ID}`);
    expect(await screen.findByText(/no email set up/)).toBeTruthy();
    await user.click(await screen.findByRole("button", { name: "Ask a coworker" }));
    expect(router.state.location.search).toBe("?new");
    const words = document.querySelector("pre")?.textContent ?? "";
    expect(words).toContain("Please take it down.");
    expect(words).toContain(RECORD);
    expect(words).not.toContain("vera@example.org");
  });

  it("says why one is in Junk, and takes it out", async () => {
    const user = userEvent.setup();
    const sent = fakeServer({
      [`GET ${LIST}*`]: [200, inbox({ sites: [{ siteId: SITE_1, manage: false }] })],
      [`GET ${ONE}`]: [200, { message: { ...message, junk: "link" } }],
      [`PUT ${ONE}`]: [200, { message }],
    });
    show(`/messages/junk/${SITE_1}/${ID}`);
    expect(await screen.findByText(/never confirmed their email/)).toBeTruthy();
    expect(screen.getByText(/1 message here says it is urgent/)).toBeTruthy();
    // Opening it marks nothing, it can't be answered, and only managers delete.
    expect(sent.some((r) => r.method === "PUT")).toBe(false);
    expect(screen.queryByRole("button", { name: "Send by email" })).toBeNull();
    expect(screen.queryByRole("button", { name: "Delete" })).toBeNull();
    await user.click(screen.getByRole("button", { name: "Not junk" }));
    expect(await screen.findByText("Moved to Visitors.")).toBeTruthy();
    expect(sent.find((r) => r.method === "PUT")?.body).toEqual({ junk: false });
  });
});
