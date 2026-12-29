// @vitest-environment jsdom
// One exhibit to edit and nothing else (T-207f, D-1061): who a site manager
// gives it to, what those people are shown, and its review. Every name is
// invented; what the server refuses is tested with the API.
import { cleanup, screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { afterEach, describe, expect, it, vi } from "vitest";
import { fakeServer, me, ORG_A, renderAt, SITE_1, type Reply } from "../testing.fixtures";
import { pagesStore } from "./pages.fixtures";

afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
});

const id = (n: number) => `1a2f4c1e-3b5d-4e7f-8a9b-${String(n).padStart(12, "0")}`;
const page = (n: number, title: string, address: string) => ({
  id: id(n),
  title,
  address,
  blocks: [],
});
const RAILS = {
  id: id(90),
  title: "Rails",
  coverPageId: id(1),
  pageIds: [id(2)],
  header: { blocks: [] },
  menu: [],
};
const AT = `/api/sites/${SITE_1}/exhibits/${RAILS.id}`;
const VOLUNTEER = { userId: id(70), displayName: "Invented Volunteer" };
const NOBODY = { createKinds: [], edit: false, review: false, view: false, roles: [] };

function serve(tab: string, may: "manager" | "editor", more: Record<string, unknown> = {}) {
  const store = pagesStore(SITE_1, {
    pages: [page(1, "Rails", "/rails"), page(2, "Depot", "/rails/depot")],
    exhibits: [RAILS],
  });
  const view = {
    id: RAILS.id,
    exhibit: RAILS,
    version: 1,
    address: "/rails",
    live: true,
    removed: false,
    waiting: 0,
    changed: 1,
    nothing: false,
    tag: "d-exhibit.7",
  };
  let review = more.review;
  const sent = fakeServer({
    "GET /api/me": [
      200,
      me([
        {
          siteId: SITE_1,
          organizationId: ORG_A,
          siteName: "Invented archive site",
          organizationName: "Invented Archive",
        },
      ]),
    ],
    "GET /api/working-site": [
      200,
      may === "manager"
        ? { createKinds: ["object"], review: false, design: true, exhibits: false }
        : { ...NOBODY, design: false, exhibits: true },
    ],
    [`GET /api/sites/${SITE_1}/theme`]: may === "manager" ? [200, { settings: null }] : [403, {}],
    [`GET /api/sites/${SITE_1}/menus`]: [200, { menus: { main: [], footer: [] }, version: 1 }],
    [`GET /api/sites/${SITE_1}/design`]: [200, { draft: { theme: null } }],
    ...store.routes,
    [`GET ${AT}`]: (): Reply => [
      200,
      { exhibit: { ...view, ...(review === undefined ? {} : { review }) } },
    ],
    [`POST ${AT}/review`]: (request): Reply => {
      review = { state: "sent", by: "Invented Volunteer", at: "2026-12-26T06:00:00.000Z" };
      review = { ...(review as object), ...(request.body as object), changedSince: false };
      return [200, { exhibit: { ...view, review } }];
    },
    [`POST ${AT}/return`]: (request): Reply => {
      review = { state: "returned", by: "Invented Manager", at: "2026-12-26T07:00:00.000Z" };
      review = { ...(review as object), ...(request.body as object), changedSince: false };
      return [200, { exhibit: { ...view, review } }];
    },
    [`GET ${AT}/editors`]: [200, { editors: [] }],
    "GET /api/people": [200, { people: [VOLUNTEER], truncated: false, rights: {} }],
    [`POST ${AT}/editors`]: [200, { editors: [VOLUNTEER] }],
    [`DELETE ${AT}/editors/${VOLUNTEER.userId}`]: [200, { editors: [] }],
    [`GET ${AT}/gone-items`]: [200, { items: more.gone ?? [] }],
    [`POST /api/sites/${SITE_1}/pages/${id(2)}/copy`]: [
      201,
      { copy: { id: id(3), title: "Copy of Depot", address: "/rails/depot-copy", pages: 1 } },
    ],
  });
  const place = tab === "" ? "" : `/${RAILS.id}/${tab}`;
  const { router } = renderAt(`/sites/${SITE_1}/design/exhibits${place}`);
  const posts = (path: string) => sent.filter((s) => s.method === "POST" && s.path === path);
  return { sent, posts, router };
}

const press = (name: string | RegExp) => userEvent.click(screen.getByRole("button", { name }));

describe("who can edit only this exhibit", () => {
  it("is chosen among the people of the organization, and taken back", async () => {
    const { posts, sent } = serve("editors", "manager");
    const card = await screen.findByRole("region", { name: "Who can edit only this exhibit" });
    await within(card).findByText("Nobody. The site's managers can always edit it.");
    await userEvent.click(await within(card).findByRole("button", { name: /Person/ }));
    await userEvent.click(await screen.findByRole("option", { name: VOLUNTEER.displayName }));
    await press("Let them edit it");
    await within(card).findByText(
      "Invented Volunteer can edit this exhibit and nothing else of the site.",
    );
    expect(posts(`${AT}/editors`)[0]?.body).toEqual({ userId: VOLUNTEER.userId });
    expect(within(card).getByText("There is nobody else you can give it to.")).toBeTruthy();
    await press("Take it back from Invented Volunteer");
    await within(card).findByText("Invented Volunteer can no longer edit it.");
    expect(sent.some((s) => s.method === "DELETE")).toBe(true);
  });
});

describe("someone who may edit only an exhibit", () => {
  it("has their exhibits in place of the site's Design, and nothing else in the menu", async () => {
    const { sent, router } = serve("", "editor");
    await screen.findByRole("heading", { level: 1, name: "Your exhibits" });
    const nav = screen.getByRole("navigation", { name: "Oculus" });
    expect(
      within(nav)
        .getAllByRole("link")
        .map((a) => a.textContent),
    ).toContain("Your exhibits");
    for (const name of ["Design", "Items", "Home", "Reports"])
      expect(within(nav).queryByRole("link", { name })).toBeNull();
    // The way in leads there too.
    await router.navigate(`/sites/${SITE_1}/home`);
    await waitFor(() => {
      expect(router.state.location.pathname).toBe(`/sites/${SITE_1}/design/exhibits`);
    });
    expect(sent.some((s) => s.path.endsWith("/page-summary"))).toBe(false);
  });

  it("is offered none of what only a site manager may do", async () => {
    serve("pages", "editor");
    await screen.findByRole("heading", { level: 2, name: "Pages" });
    expect(screen.queryByRole("combobox")).toBeNull();
    await press(/Remove/);
    await press("Delete it");
    await screen.findByText("Depot will be deleted when you save.");
    expect(screen.queryByRole("checkbox")).toBeNull();
  });

  it("may copy its pages, and is told of its items that went (S-1090)", async () => {
    const { posts, router } = serve("pages", "editor", {
      gone: [
        {
          recordId: id(80),
          title: null,
          deleted: false,
          at: "2026-12-26T06:00:00.000Z",
          place: { kind: "page", id: id(2), name: "Depot" },
        },
      ],
    });
    await userEvent.click(await screen.findByRole("button", { name: "Copy Depot" }));
    await screen.findByText(/Copied as a draft: "Copy of Depot"/);
    expect(posts(`/api/sites/${SITE_1}/pages/${id(2)}/copy`)[0]?.body).toEqual({
      title: "Copy of Depot",
    });
    await router.navigate(`/sites/${SITE_1}/design/exhibits/${RAILS.id}/overview`);
    await screen.findByText("Visitors no longer see 1 item of this exhibit:");
    expect(screen.getByRole("link", { name: "Depot" }).getAttribute("href")).toBe(
      `/sites/${SITE_1}/design/pages/${id(2)}/builder`,
    );
    // The exhibit itself is a site manager's to copy.
    await router.navigate(`/sites/${SITE_1}/design/exhibits`);
    await screen.findByRole("heading", { level: 1, name: "Your exhibits" });
    await screen.findByText("Rails");
    expect(screen.queryByRole("button", { name: /Copy/ })).toBeNull();
  });

  it("isn't offered earlier headers or pictures of the site's Media, which would be refused", async () => {
    const { sent, router } = serve("pages", "editor");
    await screen.findByRole("heading", { level: 2, name: "Pages" });
    await router.navigate(`/sites/${SITE_1}/design/exhibits/${RAILS.id}/header`);
    await screen.findByText(
      "A site manager chooses the picture at the top of the exhibit's pages.",
    );
    // One picture's place, not two, and the part that is theirs to choose.
    expect(screen.queryByRole("checkbox", { name: /has its own header/ })).toBeNull();
    expect(screen.getByRole("checkbox", { name: "The menu stays in view" })).toBeTruthy();
    expect(screen.queryByRole("heading", { name: /Earlier versions/ })).toBeNull();
    await router.navigate(`/sites/${SITE_1}/design/exhibits/${RAILS.id}/menus`);
    await screen.findByRole("heading", { level: 2, name: "Menus" });
    expect(screen.queryByRole("link", { name: /Earlier versions/ })).toBeNull();
    // Its touch screen and signs are of what is published, so they are theirs too.
    await router.navigate(`/sites/${SITE_1}/design/exhibits/${RAILS.id}/overview`);
    await screen.findByRole("heading", { name: "Touch screen in the museum" });
    expect(screen.getByRole("heading", { name: "Signs and display cases" })).toBeTruthy();
    expect(sent.filter((s) => /header-versions|other-sites|copy/.test(s.path))).toEqual([]);
  });

  it("sends it for review with a note, in place of publishing it", async () => {
    const { posts } = serve("publish", "editor");
    await userEvent.type(
      await screen.findByRole("textbox", { name: /Note to the site manager/ }),
      "Is it too long?",
    );
    expect(screen.queryByRole("button", { name: /Publish|Take it down|Discard/ })).toBeNull();
    await press("Send it for review");
    await screen.findByText(/Sent for review by Invented Volunteer/);
    expect(posts(`${AT}/review`)[0]?.body).toEqual({ note: "Is it too long?" });
    expect(screen.queryByRole("button", { name: "Send it for review" })).toBeNull();
  });
});

describe("an exhibit that waits for a site manager", () => {
  it("says who sent it and that it changed since, and goes back only with a reason", async () => {
    const { posts } = serve("publish", "manager", {
      review: {
        state: "sent",
        by: "Invented Volunteer",
        at: "2026-12-26T06:00:00.000Z",
        note: "Ready",
        changedSince: true,
      },
    });
    await screen.findByText(/Invented Volunteer sent it to be published/);
    expect(screen.getByText(/It was changed since\./)).toBeTruthy();
    expect(screen.getByText("Ready")).toBeTruthy();
    await press("Send it back");
    const send = screen.getByRole("button", { name: "Send it back" });
    expect(send.hasAttribute("disabled")).toBe(true);
    await userEvent.type(screen.getByRole("textbox", { name: /What to change/ }), "Say more.");
    await userEvent.click(send);
    await screen.findByText(/Invented Manager sent it back/);
    expect(posts(`${AT}/return`)[0]?.body).toEqual({ note: "Say more." });
  });
});
