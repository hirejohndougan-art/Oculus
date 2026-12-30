/**
 * Test helpers for the admin's screens: the real routes in a memory router
 * with a fresh Query client, and a fake `fetch` answering from a table of
 * replies, recording every request (method, path, headers, body).
 */
import { keepEveryFieldOpen } from "./records/FieldLines";
import { fireEvent, render, screen, within } from "@testing-library/react";
import { QueryClientProvider } from "@tanstack/react-query";
import { RouterProvider, createMemoryRouter } from "react-router";
import { vi } from "vitest";
import { makeQueryClient, ROUTES } from "./App";
import { setCsrfToken } from "./api";

export interface Sent {
  readonly method: string;
  readonly path: string;
  readonly headers: Readonly<Record<string, string>>;
  readonly body: unknown;
}

export type Reply = readonly [status: number, body: unknown];
export type Handler = (sent: Sent) => Reply;

/**
 * Replaces `fetch` with one answering `routes["METHOD /path"]`; one ending in
 * `*` answers every address starting so. Unknown routes get 404.
 */
export function fakeServer(routes: Record<string, Reply | Handler>): Sent[] {
  const sent: Sent[] = [];
  setCsrfToken(null);
  vi.stubGlobal(
    "fetch",
    vi.fn((input: string, init: RequestInit = {}) => {
      const headers = (init.headers ?? {}) as Record<string, string>;
      const body = typeof init.body === "string" ? (JSON.parse(init.body) as unknown) : undefined;
      const request: Sent = { method: init.method ?? "GET", path: input, headers, body };
      const asked = `${request.method} ${input}`;
      const starts = Object.keys(routes).find(
        (key) => key.endsWith("*") && asked.startsWith(key.slice(0, -1)),
      );
      const route = routes[asked] ?? (starts === undefined ? undefined : routes[starts]);
      // The sign-in screens' pictures (T-124k2): a decoration every sign-in
      // screen asks for. Unless a test answers it, none, and not counted
      // among the requests a screen's own steps send.
      if (route === undefined && request.method === "GET" && input === "/api/sign-in-pictures") {
        return Promise.resolve(
          new Response(JSON.stringify({ pictures: [] }), {
            status: 200,
            headers: { "content-type": "application/json" },
          }),
        );
      }
      // Single sign-on providers (T-156b): the sign-in screen's buttons and
      // the Sign-in rules' list. Unless a test answers them, none, not counted.
      if (
        route === undefined &&
        request.method === "GET" &&
        (input === "/api/sign-in/providers" || input === "/api/system/sign-in-providers")
      ) {
        return Promise.resolve(
          new Response(JSON.stringify({ providers: [], max: 20 }), {
            status: 200,
            headers: { "content-type": "application/json" },
          }),
        );
      }
      sent.push(request);
      // What records are called (S-1802): unless a test answers it, the titles
      // of the records the test's own table answers one by one.
      if (route === undefined && asked.startsWith("GET /api/record-titles?ids=")) {
        const titles: Record<string, string> = {};
        for (const id of input.slice(input.indexOf("=") + 1).split(",")) {
          const one = routes[`GET /api/records/${id}`];
          const [found, record] =
            typeof one === "function"
              ? one({ ...request, path: `/api/records/${id}` })
              : (one ?? []);
          const title = (record as { record?: { title?: string } } | undefined)?.record?.title;
          if (found === 200 && title !== undefined) titles[id] = title;
        }
        return Promise.resolve(
          new Response(JSON.stringify({ titles }), {
            status: 200,
            headers: { "content-type": "application/json" },
          }),
        );
      }
      const [status, reply] =
        route === undefined
          ? ([404, { error: "not_found" }] as const)
          : typeof route === "function"
            ? route(request)
            : route;
      return Promise.resolve(
        new Response(reply === undefined ? "" : JSON.stringify(reply), {
          status,
          headers: { "content-type": "application/json" },
        }),
      );
    }),
  );
  return sent;
}

/** Renders the app's real routes at `path`. Returns the router for its location. */
/**
 * The app at an address. A record's fields are all open, as a person can
 * choose (T-204c), unless `lines` asks for the lines everyone starts with.
 */
export function renderAt(path: string, how: { readonly lines?: boolean } = {}) {
  keepEveryFieldOpen(how.lines !== true);
  const router = createMemoryRouter(ROUTES, { initialEntries: [path] });
  const queries = makeQueryClient();
  const utils = render(
    <QueryClientProvider client={queries}>
      <RouterProvider router={router} />
    </QueryClientProvider>,
  );
  return { router, queries, ...utils };
}

export const CSRF = "c".repeat(43);
export const PENDING = {
  expiresAt: "2026-11-24T18:00:00.000Z",
  next: "code",
  setUpLinkRequired: false,
  csrfToken: CSRF,
};

export const ORG_A = "00000000-0000-4000-8000-00000000000a";
export const ORG_B = "00000000-0000-4000-8000-00000000000b";
export const SITE_1 = "00000000-0000-4000-8000-000000000001";
export const SITE_2 = "00000000-0000-4000-8000-000000000002";
export const SITE_3 = "00000000-0000-4000-8000-000000000003";

/** A `GET /api/me` reply for an invented person with the given sites. */
export function me(
  sites: {
    siteId: string;
    organizationId: string;
    siteName: string;
    organizationName: string;
    publicOrigin?: string | null;
  }[],
) {
  return {
    userId: "00000000-0000-4000-8000-0000000000ff",
    organizationId: ORG_A,
    organizationName: "Invented Archive",
    systemAdmin: false,
    displayName: "Ada Invented",
    email: "ada@example.org",
    expiresAt: "2026-11-24T23:00:00.000Z",
    idleExpiresAt: "2026-11-24T19:00:00.000Z",
    csrfToken: "f".repeat(43),
    sites,
  };
}

/**
 * Opens one of the sidebar's areas (T-204a) by its link, as a person would,
 * and returns the tabs across the top of its pages.
 */
export async function openArea(name: string): Promise<HTMLElement> {
  const nav = await screen.findByRole("navigation", { name: "Oculus" });
  fireEvent.click(await within(nav).findByRole("link", { name }));
  return screen.findByRole("navigation", { name });
}

/** Opens a record's More menu (T-204e) and chooses from it. */
export async function chooseFromMore(name: string): Promise<void> {
  fireEvent.click(await screen.findByRole("button", { name: "More" }));
  fireEvent.click(await screen.findByRole("menuitem", { name }));
}

/** Opens the top bar's Add menu (T-204a) and returns it. */
export async function openAddMenu(): Promise<HTMLElement> {
  fireEvent.click(await screen.findByRole("button", { name: "Add" }));
  return screen.findByRole("menu", { name: "Add" });
}

/** Answers "Catalog an item"'s first question, "What do you have?" (S-931d), and goes on. */
export async function answerWhatYouHave(name = "A photo"): Promise<void> {
  await screen.findByRole("heading", { name: "What do you have? (required)" });
  fireEvent.click(screen.getByRole("radio", { name }));
  fireEvent.click(screen.getByRole("button", { name: "Next" }));
}

/**
 * Holds the answers to requests whose address contains `part`, after
 * `fakeServer`, until the function it gives is called: what a screen does
 * while it waits.
 */
export function holdAnswers(part: string): () => void {
  const answer = globalThis.fetch;
  let release: () => void = () => undefined;
  const held = new Promise<void>((resolve) => {
    release = resolve;
  });
  vi.stubGlobal(
    "fetch",
    vi.fn(async (input: string, init?: RequestInit) => {
      const reply = await answer(input, init);
      if (input.includes(part)) await held;
      return reply;
    }),
  );
  return release;
}
