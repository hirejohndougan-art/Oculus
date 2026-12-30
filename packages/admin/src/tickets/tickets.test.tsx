// @vitest-environment jsdom
// Tickets (S-3310): the list by where they stand, ideas wanted too, a new one
// with those like it, and one opened by its sender and by a system manager,
// who sees the notes, changes it and passes it on. Everyone here is invented.
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { act, cleanup, render, screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import type { ReactNode } from "react";
import { Outlet, RouterProvider, createMemoryRouter } from "react-router";
import { afterEach, describe, expect, it, vi } from "vitest";
import { fakeServer, me } from "../testing.fixtures";
import NewTicket from "./NewTicket";
import Ticket from "./Ticket";
import Tickets from "./Tickets";
import { issueLink, type Opened, type Ticket as TicketView } from "./model";

afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
});

const TOM = { userId: "22222222-2222-4222-8222-222222222222", displayName: "Tom B", photo: null };
const MARIA = {
  userId: "33333333-3333-4333-8333-333333333333",
  displayName: "Maria K",
  photo: null,
};
const PATH = "/api/staff-tickets";
const ticket = (over: Partial<TicketView> = {}): TicketView => ({
  number: 24,
  kind: "broken",
  title: "Labels are cut",
  state: "new",
  weight: "slows",
  place: "Labels",
  technical: "Firefox",
  reporter: TOM,
  handler: null,
  changedAt: "2026-12-29T10:00:00.000Z",
  joined: [],
  mine: false,
  wanted: false,
  ...over,
});
const post = (seq: number, kind: Opened["posts"][number]["kind"], over: object = {}) => ({
  seq,
  author: MARIA,
  kind,
  body: "",
  records: [],
  files: [],
  value: "",
  postedAt: "2026-12-29T10:00:00.000Z",
  ...over,
});
const opened = (over: Partial<Opened> = {}): Opened => ({
  ticket: ticket(),
  posts: [
    post(1, "words", { author: TOM, body: "The last column is cut." }),
    post(2, "note", { body: "Same on my printer." }),
    post(3, "state", { value: "looking" }),
  ],
  manager: true,
  mayAnswer: true,
  mayJoin: true,
  handlers: [MARIA],
  ...over,
});
const mail = {
  "GET /api/staff-messages": [200, { conversations: [], mail: { messages: true, tickets: true } }],
} as const;

function show(element: ReactNode, path: string, at: string | object, systemAdmin = false) {
  const router = createMemoryRouter(
    [
      {
        element: <Outlet context={{ me: { ...me([]), systemAdmin }, lastSite: undefined }} />,
        children: [
          { path, element },
          { path: "*", element: <p>Elsewhere</p> },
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

describe("the list", () => {
  it("is everyone's for a system manager, by where they stand", async () => {
    fakeServer({
      ...mail,
      [`GET ${PATH}?view=everyone`]: [
        200,
        {
          tickets: [
            ticket({ weight: "stops" }),
            ticket({ number: 9, title: "Old one", state: "done" }),
          ],
        },
      ],
    });
    show(<Tickets />, "/tickets", "/tickets", true);
    const row = (await screen.findByRole("link", { name: "Labels are cut" })).closest("tr");
    expect(row?.textContent).toContain("Ticket 24 · Something is broken");
    expect(row?.textContent).toContain("Stops their work");
    expect(row?.textContent).toContain("Nobody yet");
    expect(screen.queryByText("Old one")).toBeNull();
    await userEvent.click(screen.getByRole("radio", { name: "Finished" }));
    expect(screen.getByRole("link", { name: "Old one" })).toBeTruthy();
    expect(screen.queryByText("Labels are cut")).toBeNull();
  });

  it("offers others only their own and the ideas, which they can want too", async () => {
    const server = fakeServer({
      ...mail,
      [`GET ${PATH}?view=ideas`]: [
        200,
        { tickets: [ticket({ kind: "idea", title: "Bigger text", joined: [MARIA] })] },
      ],
      [`PUT ${PATH}/24/joined`]: [200, {}],
    });
    show(<Tickets />, "/tickets", "/tickets?view=ideas");
    await userEvent.click(
      await screen.findByRole("button", { name: "I want this too: Bigger text" }),
    );
    expect(screen.getByText("From Tom B. 1 other person wants it.")).toBeTruthy();
    expect(screen.queryByRole("link", { name: "Everyone’s" })).toBeNull();
    expect(server.find((c) => c.method === "PUT")?.body).toEqual({ joined: true });
  });
});

describe("a new one", () => {
  it("opens with where they were, offers those like it, and is sent", async () => {
    const server = fakeServer({
      "GET /api/similar-tickets?words=Labels%20cut": [
        200,
        { tickets: [{ number: 24, title: "Labels are cut" }] },
      ],
      [`POST ${PATH}`]: [201, { number: 25 }],
    });
    const router = show(<NewTicket />, "/tickets/new", {
      pathname: "/tickets/new",
      state: { place: "Print labels", body: "" },
    });
    expect(screen.getByLabelText<HTMLInputElement>("Where in Oculus").value).toBe("Print labels");
    await userEvent.type(screen.getByLabelText(/^In a few words/), "Labels cut");
    expect(await screen.findByRole("button", { name: "Me too: Labels are cut" })).toBeTruthy();
    await userEvent.type(
      screen.getByLabelText("What happened, and what did you expect?"),
      "Half a column",
    );
    await userEvent.click(screen.getByRole("button", { name: "Send" }));
    await waitFor(() => {
      expect(router.state.location.pathname).toBe("/tickets/25");
    });
    const body = server.find((c) => c.method === "POST")?.body as Record<string, unknown>;
    expect(body).toMatchObject({
      kind: "broken",
      title: "Labels cut",
      weight: "slows",
      place: "Print labels",
      body: "Half a column",
    });
    expect(String(body.technical)).toContain(" x ");
  });

  it("sends no technical details when they are left out", async () => {
    const server = fakeServer({
      "GET /api/similar-tickets?words=Labels%20cut": [200, { tickets: [] }],
      [`POST ${PATH}`]: [201, { number: 25 }],
    });
    show(<NewTicket />, "/tickets/new", "/tickets/new");
    await userEvent.type(screen.getByLabelText(/^In a few words/), "Labels cut");
    await userEvent.type(
      screen.getByLabelText("What happened, and what did you expect?"),
      "Half a column",
    );
    await userEvent.click(screen.getByRole("checkbox", { name: "Send technical details too" }));
    await userEvent.click(screen.getByRole("button", { name: "Send" }));
    await screen.findByText("Elsewhere");
    expect(server.find((c) => c.method === "POST")?.body).not.toHaveProperty("technical");
  });
});

describe("one ticket", () => {
  it("lets a system manager write a note, change it and pass it on", async () => {
    const server = fakeServer({
      [`GET ${PATH}/24`]: [200, opened()],
      [`POST ${PATH}/24/posts`]: [201, opened()],
      [`PUT ${PATH}/24`]: [200, opened()],
    });
    show(<Ticket />, "/tickets/:number", "/tickets/24", true);
    expect(await screen.findByText("Same on my printer.")).toBeTruthy();
    expect(screen.getByText("Only system managers see this")).toBeTruthy();
    expect(screen.getByText(/^Maria K set it to “Looking into it”/)).toBeTruthy();
    await userEvent.type(screen.getByLabelText("Reply"), "Check the driver");
    await userEvent.click(screen.getByRole("button", { name: "Save as a private note" }));
    await waitFor(() => {
      expect(server.find((c) => c.method === "POST")?.body).toEqual({
        body: "Check the driver",
        records: [],
        files: [],
        note: true,
      });
    });
    await userEvent.click(screen.getByRole("button", { name: "Pass it on" }));
    const pass = screen.getByRole("region", { name: "Pass it to the people who make Oculus" });
    // What goes is the sender's words and the technical details, never a note or a name.
    const words = within(pass).getByLabelText<HTMLTextAreaElement>("What to tell them").value;
    expect(words).toBe("The last column is cut.\n\nFirefox");
    expect(server.some((c) => c.method === "PUT")).toBe(false);
  });

  it("takes no words from one ticket to the next", async () => {
    fakeServer({
      [`GET ${PATH}/24`]: [200, opened()],
      [`GET ${PATH}/25`]: [200, opened({ ticket: ticket({ number: 25, title: "Slow search" }) })],
    });
    const router = show(<Ticket />, "/tickets/:number", "/tickets/24", true);
    await userEvent.type(await screen.findByLabelText("Reply"), "Only for 24");
    await userEvent.click(screen.getByRole("button", { name: "Pass it on" }));
    // From the bell, say, straight to another one (S-2044).
    await act(() => router.navigate("/tickets/25"));
    expect(await screen.findByRole("heading", { name: /Slow search/ })).toBeTruthy();
    expect(screen.getByLabelText<HTMLTextAreaElement>("Reply").value).toBe("");
    expect(
      screen.queryByRole("region", { name: "Pass it to the people who make Oculus" }),
    ).toBeNull();
  });

  it("shows its reader no controls but wanting it too", async () => {
    const server = fakeServer({
      [`GET ${PATH}/24`]: [
        200,
        opened({ manager: false, mayAnswer: false, handlers: [], posts: [] }),
      ],
      [`PUT ${PATH}/24/joined`]: [200, opened({ manager: false, posts: [] })],
    });
    show(<Ticket />, "/tickets/:number", "/tickets/24");
    await userEvent.click(await screen.findByRole("button", { name: "Me too" }));
    expect(server.find((c) => c.method === "PUT")?.body).toEqual({ joined: true });
    expect(screen.queryByRole("button", { name: "Pass it on" })).toBeNull();
  });

  it("says when it isn't there, or isn't theirs", async () => {
    fakeServer({ [`GET ${PATH}/7`]: [404, {}] });
    show(<Ticket />, "/tickets/:number", "/tickets/7");
    expect(await screen.findByText(/^There is no such ticket/)).toBeTruthy();
  });

  it("makes a link with the words as they were left", () => {
    const url = new URL(issueLink("A & B", "One\ntwo"));
    expect(url.origin + url.pathname).toBe(
      "https://github.com/hirejohndougan-art/Oculus/issues/new",
    );
    expect(url.searchParams.get("title")).toBe("A & B");
    expect(url.searchParams.get("body")).toBe("One\ntwo");
  });
});
