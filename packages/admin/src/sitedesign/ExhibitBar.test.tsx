// @vitest-environment jsdom
// Each exhibit is published, taken down and thrown away by itself (T-207b,
// D-1051), on its workspace's Publish tab, and from the list. Every name is invented.
import { cleanup, screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { afterEach, describe, expect, it, vi } from "vitest";
import { fakeServer, me, ORG_A, renderAt, SITE_1 } from "../testing.fixtures";
import { pagesStore, type WholePages } from "./pages.fixtures";

afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
});

const id = (n: number) => `1a2f4c1e-3b5d-4e7f-8a9b-${String(n).padStart(12, "0")}`;
const page = (n: number, address: string, more: object = {}) => ({
  id: id(n),
  title: `Page ${String(n)}`,
  address,
  blocks: [],
  ...more,
});
const RAILS = { id: id(90), title: "Rails", coverPageId: id(1), pageIds: [id(2)] };
const TIDES = { id: id(91), title: "Tides", coverPageId: id(3), pageIds: [id(4)] };
const PAGES = [
  page(1, "/rails"),
  page(2, "/rails/depot"),
  page(3, "/tides"),
  page(4, "/tides/low"),
];
const LIVE: WholePages = { pages: PAGES, exhibits: [RAILS, TIDES] };

function serve(live: WholePages, draft?: WholePages, path = "/exhibits") {
  const store = pagesStore(SITE_1, live, draft);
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
    "GET /api/working-site": [200, { createKinds: ["object"], review: false, design: true }],
    [`GET /api/sites/${SITE_1}/theme`]: [200, { settings: null }],
    ...store.routes,
  });
  const { router } = renderAt(`/sites/${SITE_1}/design${path}`);
  return { sent, store, router };
}

const row = async (name: string) => {
  const heading = await screen.findByRole("heading", { level: 2, name });
  return heading.closest("li") as HTMLElement;
};
const PUBLISH = `/exhibits/${RAILS.id}/publish`;
const press = (name: string) => userEvent.click(screen.getByRole("button", { name }));

describe("an exhibit's own draft (T-207b)", () => {
  it("is published by itself, naming the draft it shows", async () => {
    const { sent, router } = serve(LIVE, {
      ...LIVE,
      pages: PAGES.map((p) => (p.id === id(2) ? { ...p, title: "Newer" } : p)),
    });
    expect((await row("Rails")).textContent).toContain("Has changes to publish");
    expect((await row("Tides")).textContent).not.toContain("Has changes");
    await router.navigate(`/sites/${SITE_1}/design${PUBLISH}`);
    await screen.findByText(/1 change to this exhibit isn't published yet/);
    // What of it waits, by name.
    expect(await screen.findByText("Newer")).toBeTruthy();
    await press("Publish the exhibit");
    await screen.findByText("Published. Visitors see the exhibit as it is here.");
    const [published] = sent.filter((s) => s.method === "POST");
    expect(published?.path).toBe(`/api/sites/${SITE_1}/exhibits/${RAILS.id}/publish`);
    expect(published?.headers["if-match"]).toBe('"d-exhibit.1"');
    await waitFor(() => {
      expect(screen.queryByText("Newer")).toBeNull();
    });
    await router.navigate(`/sites/${SITE_1}/design/exhibits`);
    await waitFor(async () => {
      expect((await row("Rails")).textContent).not.toContain("Has changes");
    });
  });

  it("shows the accessibility check's warnings, and publishes only once they are confirmed", async () => {
    const { sent, store, router } = serve({ pages: [] }, LIVE);
    store.refusals.push([
      409,
      {
        error: "confirmation_required",
        issues: [
          {
            path: ["confirm", "vague_link", "a"],
            code: "needs_confirmation",
            message: "A link says only Click here.",
          },
        ],
      },
    ]);
    await userEvent.click(await screen.findByRole("link", { name: /^Drafts/ }));
    expect((await row("Rails")).textContent).toContain("Last saved");
    await router.navigate(`/sites/${SITE_1}/design${PUBLISH}`);
    await screen.findByText("This exhibit isn't published yet.");
    await press("Publish the exhibit");
    await screen.findByText("A link says only Click here.");
    await press("Publish anyway");
    await screen.findByText("Published. Visitors see the exhibit as it is here.");
    expect(sent.filter((s) => s.method === "POST").at(-1)?.body).toEqual({
      confirm: [{ code: "vague_link", key: "a" }],
    });
  });

  it("is taken down after asking, and one never published is thrown away with its pages", async () => {
    const { store, router } = serve(LIVE, LIVE, PUBLISH);
    await screen.findByText("Visitors see this exhibit as it is here.");
    await press("Take it down");
    await screen.findByText(/Visitors will no longer find this exhibit/);
    await press("Take it down now");
    await screen.findByText("This exhibit isn't published yet.");
    expect(store.live().map((p) => p.id)).not.toContain(id(1));
    await press("Move to the Trash");
    await screen.findByText(/This exhibit isn't on the site. Move the whole of it to the Trash/);
    await press("Move it to the Trash");
    await waitFor(() => {
      expect(store.whole().exhibits.map((e) => e.id)).toEqual([TIDES.id]);
    });
    // Nothing is left to show here: back to the list.
    await row("Tides");
    expect(router.state.location.pathname).toBe(`/sites/${SITE_1}/design/exhibits`);
  });

  it("says which are coming off the site, until that is published", async () => {
    const { store } = serve(LIVE, { pages: PAGES, exhibits: [TIDES] });
    const leaving = await screen.findByRole("region", { name: "Coming off the site" });
    await within(leaving).findByText("This exhibit comes off the site once this is published.");
    await userEvent.click(within(leaving).getByRole("button", { name: "Publish the exhibit" }));
    await waitFor(() => {
      expect(screen.queryByRole("region", { name: "Coming off the site" })).toBeNull();
    });
    expect(store.live().map((p) => p.id)).not.toContain(RAILS.id);
  });
});
