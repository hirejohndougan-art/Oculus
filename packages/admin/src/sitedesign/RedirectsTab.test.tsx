// @vitest-environment jsdom
// Design › Old links (T-088a, D-167; S-2860): those working now listed and paged;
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
    [`GET /api/sites/${SITE_1}/missed-addresses`]: [200, { addresses: [] }],
    [`GET /api/sites/${SITE_1}/design`]: [200, { draft: { theme: null } }],
    ...routes,
  });
}

describe("Design › Old links", () => {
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
    const list = await screen.findByRole("list", { name: "Working now" });
    expect(screen.getByText("2 old addresses")).toBeTruthy();
    expect(within(list).getByText("/s/a/item/<b>1</b>")).toBeTruthy();
    expect(list.querySelector("b")).toBeNull();
    await userEvent.click(screen.getByRole("button", { name: "Show more old links" }));
    expect(await within(list).findByText("/s/a/item/2")).toBeTruthy();
    expect(screen.queryByRole("button", { name: "Show more old links" })).toBeNull();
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
    await screen.findByRole("list", { name: "Working now" });
    const user = userEvent.setup();
    const form = screen.getByRole("form", { name: "Add one" });
    await user.type(
      screen.getByRole("textbox", { name: /When someone opens this old address/ }),
      "/s/archive/item/12",
    );
    await user.type(screen.getByRole("textbox", { name: /Send them to/ }), "//evil.example");
    await user.click(within(form).getByRole("button", { name: "Add" }));
    expect(await screen.findByText(/never to a whole web address/)).toBeTruthy();

    const target = screen.getByRole("textbox", { name: /Send them to/ });
    await user.clear(target);
    await user.type(target, "/items/abc");
    await user.click(within(form).getByRole("button", { name: "Add" }));
    expect(
      await screen.findByText("Saved: /s/archive/item/12 now goes to /items/abc."),
    ).toBeTruthy();
    const posts = sent.filter((s) => s.method === "POST");
    expect(posts.at(-1)?.body).toEqual({ from: "/s/archive/item/12", to: "/items/abc" });
    expect(posts.at(-1)?.headers["x-oculus-csrf"]).toBeTruthy();
    expect(await screen.findByText("/s/archive/item/12")).toBeTruthy();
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
    const form = screen.getByRole("form", { name: "Change where /old goes" });
    expect(within(form).getAllByRole("textbox")).toHaveLength(1);
    const target = within(form).getByRole("textbox", { name: /Send them to/ });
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
      expect(screen.getByText("/pages/newer")).toBeTruthy();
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
    await user.click(screen.getByRole("button", { name: "Remove it" }));
    expect(await screen.findByText("Removed the redirect from /old path.")).toBeTruthy();
    expect(sent.filter((s) => s.method === "DELETE")).toHaveLength(1);
    expect(await screen.findByText("No old links yet.")).toBeTruthy();
    // The icon group above the message (T-124j), hidden from screen readers.
    expect(
      screen.getByTestId("empty-picture").querySelectorAll("[data-artifact-icon]"),
    ).toHaveLength(3);
  });

  it("names the page an old address goes to, and offers pages by name (S-2860)", async () => {
    const page = (name: string, address: string) => ({
      id: "6a2f4c1e-3b5d-4e7f-8a9b-0c1d2e3f4a5b",
      kind: "page",
      name,
      address,
    });
    const PAGES = `GET /api/sites/${SITE_1}/pages?`;
    const sent = server({
      [`GET ${BASE}`]: [
        200,
        {
          redirects: [
            redirect("/s/a/page/about", "/about"),
            redirect("/s/a/find", "/browse"),
            redirect("/s/a/item/1", "/records/1"),
          ],
          total: 3,
          next: null,
        },
      ],
      [`${PAGES}addresses=${encodeURIComponent("/about,/browse")}&limit=100`]: [
        200,
        { parts: [page("About the Archives", "/about")], total: 1, offset: 0 },
      ],
      [`GET /api/sites/${SITE_1}/page-summary`]: [
        200,
        { summary: { hidden: ["news"], standard: [] } },
      ],
      [`${PAGES}kind=page&words=ne&state=live&limit=5`]: [
        200,
        { parts: [page("New hours", "/hours")], total: 1, offset: 0 },
      ],
      [`${PAGES}kind=page&words=brow&state=live&limit=5`]: [
        200,
        { parts: [], total: 0, offset: 0 },
      ],
      [`POST ${BASE}`]: (s) => [201, { redirect: s.body as object }],
    });
    renderAt(TAB);
    const list = await screen.findByRole("list", { name: "Working now" });
    expect(await within(list).findByText("About the Archives")).toBeTruthy();
    expect(within(list).getByText("Browse")).toBeTruthy();
    expect(within(list).getByText("/records/1")).toBeTruthy();

    const user = userEvent.setup();
    const form = screen.getByRole("form", { name: "Add one" });
    const from = within(form).getByRole("textbox", { name: /When someone opens/ });
    const to = within(form).getByRole("textbox", { name: /Send them to/ });
    await user.type(from, "/old-hours");
    await user.type(to, "ne");
    // News is hidden on this site, so it isn't offered.
    const offered = await within(form).findByRole("list", { name: "Pages with that name" });
    await waitFor(() => {
      expect(
        within(offered)
          .getAllByRole("button")
          .map((b) => b.textContent),
      ).toEqual(["Newspapers", "Partner collections", "New hours"]);
    });
    await user.click(within(offered).getByRole("button", { name: "New hours" }));
    await user.click(within(form).getByRole("button", { name: "Add" }));
    await screen.findByText("Saved: /old-hours now goes to /hours.");
    await user.type(from, "/find");
    await user.type(to, "brow");
    await user.click(await within(form).findByRole("button", { name: "Browse" }));
    await user.click(within(form).getByRole("button", { name: "Add" }));
    await screen.findByText("Saved: /find now goes to /browse.");
    expect(sent.filter((s) => s.method === "POST").map((s) => s.body)).toEqual([
      { from: "/old-hours", to: "/hours" },
      { from: "/find", to: "/browse" },
    ]);
  });

  it("lists what people tried in vain: sent somewhere, or ignored and put back (S-2860)", async () => {
    const MISSED = `/api/sites/${SITE_1}/missed-addresses`;
    const all = [
      { address: "/exhibit/<b>depot</b>", count: 1400 },
      { address: "/s/archive/item-set/12", count: 1 },
    ];
    let left = all;
    const sent = server({
      [`GET ${BASE}`]: [200, { redirects: [], total: 0, next: null }],
      [`GET ${MISSED}`]: () => [200, { addresses: left }],
      [`POST ${MISSED}/ignore`]: (s) => {
        const body = s.body as { address: string; ignore: boolean };
        left = body.ignore ? all.filter((a) => a.address !== body.address) : all;
        return [200, { addresses: left }];
      },
      [`POST ${BASE}`]: (s) => {
        left = [];
        return [201, { redirect: s.body as object }];
      },
    });
    renderAt(TAB);
    const missed = await screen.findByRole("region", {
      name: "People tried these and found nothing",
    });
    expect(await within(missed).findByText("/exhibit/<b>depot</b>")).toBeTruthy();
    expect(within(missed).getByText("1,400 times in the last 30 days")).toBeTruthy();
    expect(within(missed).getByText("1 time in the last 30 days")).toBeTruthy();
    const user = userEvent.setup();
    await user.click(
      within(missed).getByRole("button", { name: "Ignore: /s/archive/item-set/12" }),
    );
    await user.click(await within(missed).findByRole("button", { name: "Undo" }));
    expect(
      await within(missed).findByRole("button", { name: "Ignore: /s/archive/item-set/12" }),
    ).toBeTruthy();
    await user.click(
      within(missed).getByRole("button", { name: "Send them somewhere: /exhibit/<b>depot</b>" }),
    );
    const form = within(missed).getByRole("form");
    expect(document.activeElement).toBe(within(form).getByRole("textbox"));
    await user.type(within(form).getByRole("textbox"), "/exhibits/depot");
    await user.click(within(form).getByRole("button", { name: "Add" }));
    expect(await within(missed).findByText("None in the last 30 days.")).toBeTruthy();
    expect(sent.filter((s) => s.method === "POST").map((s) => s.body)).toEqual([
      { address: "/s/archive/item-set/12", ignore: true },
      { address: "/s/archive/item-set/12", ignore: false },
      { from: "/exhibit/<b>depot</b>", to: "/exhibits/depot" },
    ]);
  });
});
