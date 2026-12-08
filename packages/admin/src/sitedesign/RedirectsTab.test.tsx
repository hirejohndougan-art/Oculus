// @vitest-environment jsdom
// Design › Redirects (T-088a, D-167): the site's redirects listed and paged;
// one added with POST and the server's reasons shown when it refuses; one
// changed with PUT (its old path kept); one removed with DELETE after
// asking; every value shown as text. Every name here is invented.
import { cleanup, screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { afterEach, describe, expect, it, vi } from "vitest";
import {
  ORG_A,
  SITE_1,
  fakeServer,
  me,
  renderAt,
  type Reply,
  type Sent,
} from "../testing.fixtures";

afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
});

const A1 = {
  siteId: SITE_1,
  organizationId: ORG_A,
  siteName: "Invented archive site",
  organizationName: "Invented Archive",
};

const BASE = `/api/sites/${SITE_1}/redirects`;
const TAB = `/sites/${SITE_1}/design/redirects`;

const redirect = (from: string, to: string) => ({
  from,
  to,
  changedBy: "00000000-0000-4000-8000-0000000000ff",
  changedAt: "2026-11-30T10:00:00.000Z",
});

function server(routes: Record<string, Reply | ((s: Sent) => Reply)>) {
  return fakeServer({
    "GET /api/me": [200, me([A1])],
    "GET /api/working-site": [200, { createKinds: ["object"], review: false }],
    [`GET /api/sites/${SITE_1}/theme`]: [200, { settings: null }],
    [`GET /api/sites/${SITE_1}/design`]: [200, { draft: { theme: null } }],
    ...routes,
  });
}

describe("Design › Redirects", () => {
  it("lists the redirects as text, a page at a time", async () => {
    server({
      [`GET ${BASE}`]: [
        200,
        {
          redirects: [redirect("/s/a/item/<b>1</b>", "/items/1")],
          total: 2,
          next: "/s/a/item/<b>1</b>",
        },
      ],
      [`GET ${BASE}?after=${encodeURIComponent("/s/a/item/<b>1</b>")}`]: [
        200,
        { redirects: [redirect("/s/a/item/2", "/items/2")], total: 2, next: null },
      ],
    });
    renderAt(TAB);
    const table = await screen.findByRole("table", { name: "2 redirects, by old link" });
    expect(within(table).getByRole("rowheader", { name: "/s/a/item/<b>1</b>" })).toBeTruthy();
    expect(table.querySelector("b")).toBeNull();
    await userEvent.click(screen.getByRole("button", { name: "Show more redirects" }));
    expect(await within(table).findByRole("rowheader", { name: "/s/a/item/2" })).toBeTruthy();
    expect(screen.queryByRole("button", { name: "Show more redirects" })).toBeNull();
  });

  it("adds one, and shows the server's reasons when it refuses", async () => {
    let list = [redirect("/old", "/new")];
    const sent = server({
      [`GET ${BASE}`]: () => [200, { redirects: list, total: list.length, next: null }],
      [`POST ${BASE}`]: (s) => {
        const body = s.body as { from: string; to: string };
        if (body.to.startsWith("//")) {
          return [
            422,
            {
              error: "invalid",
              issues: [
                {
                  path: ["to"],
                  code: "invalid_to",
                  message:
                    "A redirect goes to a path on this site, such as /items/123, never to a whole web address.",
                },
              ],
            },
          ];
        }
        list = [...list, redirect(body.from, body.to)];
        return [201, { redirect: redirect(body.from, body.to) }];
      },
    });
    renderAt(TAB);
    await screen.findByRole("table");
    const user = userEvent.setup();
    await user.type(screen.getByRole("textbox", { name: /Old link/ }), "/s/archive/item/12");
    await user.type(screen.getByRole("textbox", { name: /New address/ }), "//evil.example");
    await user.click(screen.getByRole("button", { name: "Add redirect" }));
    expect(await screen.findByText(/never to a whole web address/)).toBeTruthy();

    const target = screen.getByRole("textbox", { name: /New address/ });
    await user.clear(target);
    await user.type(target, "/items/abc");
    await user.click(screen.getByRole("button", { name: "Add redirect" }));
    expect(
      await screen.findByText("Saved: /s/archive/item/12 now goes to /items/abc."),
    ).toBeTruthy();
    const posts = sent.filter((s) => s.method === "POST");
    expect(posts.at(-1)?.body).toEqual({ from: "/s/archive/item/12", to: "/items/abc" });
    expect(posts.at(-1)?.headers["x-oculus-csrf"]).toBeTruthy();
    expect(await screen.findByRole("rowheader", { name: "/s/archive/item/12" })).toBeTruthy();
  });

  it("changes where one goes, keeping its old link", async () => {
    let list = [redirect("/old", "/new")];
    const sent = server({
      [`GET ${BASE}`]: () => [200, { redirects: list, total: 1, next: null }],
      [`PUT ${BASE}`]: (s) => {
        const body = s.body as { from: string; to: string };
        list = [redirect(body.from, body.to)];
        return [200, { redirect: list[0] }];
      },
    });
    renderAt(TAB);
    const user = userEvent.setup();
    await user.click(await screen.findByRole("button", { name: "Change /old" }));
    expect(screen.getByRole("heading", { name: "Change where /old goes" })).toBeTruthy();
    expect(screen.queryByRole("textbox", { name: /Old link/ })).toBeNull();
    const target = screen.getByRole("textbox", { name: /New address/ });
    expect((target as HTMLInputElement).value).toBe("/new");
    await user.clear(target);
    await user.type(target, "/pages/newer");
    await user.click(screen.getByRole("button", { name: "Save change" }));
    expect(await screen.findByText("Changed: /old now goes to /pages/newer.")).toBeTruthy();
    expect(sent.find((s) => s.method === "PUT")?.body).toEqual({
      from: "/old",
      to: "/pages/newer",
    });
    await waitFor(() => {
      expect(screen.getByRole("cell", { name: "/pages/newer" })).toBeTruthy();
    });
  });

  it("removes one only after asking", async () => {
    let list = [redirect("/old path", "/new")];
    const sent = server({
      [`GET ${BASE}`]: () => [200, { redirects: list, total: list.length, next: null }],
      [`DELETE ${BASE}?from=${encodeURIComponent("/old path")}`]: () => {
        list = [];
        return [200, { removed: true }];
      },
    });
    renderAt(TAB);
    const user = userEvent.setup();
    await user.click(await screen.findByRole("button", { name: "Remove /old path" }));
    expect(sent.some((s) => s.method === "DELETE")).toBe(false);
    await user.click(screen.getByRole("button", { name: "Remove redirect" }));
    expect(await screen.findByText("Removed the redirect from /old path.")).toBeTruthy();
    expect(sent.filter((s) => s.method === "DELETE")).toHaveLength(1);
    expect(await screen.findByText("No redirects yet.")).toBeTruthy();
    // The icon group above the message (T-124j), hidden from screen readers.
    expect(
      screen.getByTestId("empty-picture").querySelectorAll("[data-artifact-icon]"),
    ).toHaveLength(3);
  });
});
