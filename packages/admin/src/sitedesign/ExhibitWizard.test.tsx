// @vitest-environment jsdom
// Creating an exhibit, step by step (S-2950; John, 2026-12-27). Every name
// is invented.
import { cleanup, screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { afterEach, expect, it, vi } from "vitest";
import { fakeServer, me, ORG_A, renderAt, SITE_1 } from "../testing.fixtures";
import type { Exhibit } from "./exhibits";
import { pagesStore, type WholePages } from "./pages.fixtures";
import type { SitePage } from "./types";

afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
});

/** Long enough for what saves by itself. */
const LATER = { timeout: 4000 };
const HOME = `/sites/${SITE_1}/design/exhibits`;
const TAKEN = {
  id: "1a2f4c1e-3b5d-4e7f-8a9b-000000000005",
  title: "Older lamps",
  address: "/exhibits/town-lamps",
  blocks: [],
};

function serve(path = "/new", live: WholePages = { pages: [], exhibits: [] }) {
  const store = pagesStore(SITE_1, live);
  const sent = fakeServer({
    "GET /api/me": [
      200,
      me([
        {
          siteId: SITE_1,
          organizationId: ORG_A,
          siteName: "Invented archive site",
          organizationName: "Invented Archive",
          publicOrigin: null,
        },
      ]),
    ],
    "GET /api/working-site": [200, { createKinds: ["object"], review: false, design: true }],
    [`GET /api/sites/${SITE_1}/theme`]: [200, { settings: null }],
    ...store.routes,
    [`GET /api/sites/${SITE_1}/design`]: () => [
      200,
      { draft: { theme: null, pages: store.draftView() } },
    ],
  });
  const { router } = renderAt(`${HOME}${path}`);
  return {
    store,
    router,
    puts: () => sent.filter((s) => s.method === "PUT" && s.path.endsWith("/design/pages")),
    exhibit: () => store.whole().exhibits[0] as unknown as Exhibit,
    page: (n: number) => {
      const { coverPageId, pageIds } = store.whole().exhibits[0] as unknown as Exhibit;
      const id = [coverPageId, ...pageIds][n];
      return store
        .whole()
        .pages.find((p) => (p as { id: string }).id === id) as unknown as SitePage;
    },
  };
}
const press = (name: string | RegExp) => userEvent.click(screen.getByRole("button", { name }));
const asks = (name: string) => screen.findByRole("heading", { level: 1, name });
const type = (name: RegExp, words: string) =>
  userEvent.type(screen.getByRole("textbox", { name }), words);

it("asks for its name first, and makes it with an opening page, a story page and a plain header", async () => {
  const { puts, router, exhibit, page } = serve("/new", { pages: [TAKEN], exhibits: [] });
  await asks("What is your exhibit called?");
  for (const name of ["Next", "Save and finish later"])
    expect(screen.getByRole<HTMLButtonElement>("button", { name }).disabled).toBe(true);
  await type(/Name of the exhibit/, "Town lamps");
  expect(puts()).toHaveLength(0);
  await press("Next");
  await asks("Your opening page");
  expect(puts()).toHaveLength(1);
  const { versions } = puts()[0]?.body as { versions: Record<string, number> };
  expect(Object.values(versions)).toEqual([0, 0, 0]);
  const made = exhibit();
  expect(router.state.location.pathname).toBe(`${HOME}/${made.id}/setup/2`);
  expect([page(0).title, page(0).address]).toEqual(["Town lamps", "/exhibits/town-lamps-2"]);
  expect([page(1).title, page(1).address]).toEqual([
    "First page",
    "/exhibits/town-lamps-2/first-page",
  ]);
  // No header picture is chosen for anyone (John, 2026-12-27).
  expect(made.header).toEqual({ blocks: [], picture: { kind: "none" } });
  expect(made.setup).toBe(2);
  expect(made.menu?.map((m) => m.label)).toEqual(["Start", "First page"]);
});

it("goes through every step, saves each by itself, and opens the builder", async () => {
  const { router, exhibit, page } = serve();
  await asks("What is your exhibit called?");
  await type(/Name of the exhibit/, "Town lamps");
  await press("Next");
  await asks("Your opening page");
  await type(/Introduction/, "Who lit them.");
  expect(await screen.findByText(/^Saved by itself, /, {}, LATER)).toBeTruthy();
  expect(JSON.stringify(page(0))).toContain("Who lit them.");
  await press("Next");
  await asks("What should your first story page look like?");
  expect(screen.getAllByRole("radio")).toHaveLength(6);
  expect(screen.getByRole("radio", { name: /^Cards/ })).toBeTruthy();
  await userEvent.click(screen.getByRole("radio", { name: /One thing up close/ }));
  await press("Next");
  await asks("Choose the header");
  expect([page(1).title, page(1).address]).toEqual([
    "A closer look",
    "/exhibits/town-lamps/a-closer-look",
  ]);
  await userEvent.click(screen.getByRole("radio", { name: "Navy" }));
  await press("Next");
  await asks("When can people see it?");
  expect(exhibit().look?.colors).toMatchObject({ headerBackground: "#042c53" });
  const ready = screen.getByRole("region", { name: "Ready to create" });
  expect(ready.textContent).toContain("Town lamps");
  expect(ready.textContent).toContain("One thing up close");
  expect(ready.textContent).toContain("Plain color: Navy");
  // How far it came is kept too.
  await waitFor(() => {
    expect(exhibit().setup).toBe(5);
  }, LATER);
  await press("Create and start building");
  await waitFor(() => {
    expect(router.state.location.pathname).toBe(
      `/sites/${SITE_1}/design/pages/${exhibit().coverPageId}/builder`,
    );
  });
  // Set up: nothing left to carry on with.
  expect(exhibit()).not.toHaveProperty("setup");
});

it("is saved at any step to finish later, and carried on from there", async () => {
  const { router, exhibit } = serve();
  await asks("What is your exhibit called?");
  await type(/Name of the exhibit/, "Town lamps");
  await press("Save and finish later");
  await waitFor(() => {
    expect(router.state.location.pathname + router.state.location.search).toBe(
      `${HOME}?show=drafts`,
    );
  });
  expect(exhibit().setup).toBe(1);
  await userEvent.click(await screen.findByRole("button", { name: "Keep building: Town lamps" }));
  await asks("What is your exhibit called?");
  expect(screen.getByRole<HTMLInputElement>("textbox", { name: /Name of/ }).value).toBe(
    "Town lamps",
  );
  // Renamed here, its opening page is too.
  await type(/Name of the exhibit/, " lit");
  await press("Next");
  await asks("Your opening page");
  expect(exhibit().title).toBe("Town lamps lit");
  await userEvent.click(
    within(screen.getByRole("navigation", { name: "Create an exhibit" })).getByRole("link", {
      name: /Name/,
    }),
  );
  await asks("What is your exhibit called?");
});

it("leaves what someone wrote in the builder as it is", async () => {
  const { exhibit, page } = serve();
  await asks("What is your exhibit called?");
  await type(/Name of the exhibit/, "Town lamps");
  await press("Next");
  await asks("Your opening page");
  const mine = { ...page(1), title: "The lamplighter" };
  const whole = { pages: [page(0), mine], exhibits: [{ ...exhibit(), setup: 3 }] };
  cleanup();
  vi.unstubAllGlobals();
  const again = serve(`/${exhibit().id}/setup/3`, whole);
  await asks("What should your first story page look like?");
  expect(screen.queryByRole("radio")).toBeNull();
  await press("Next");
  await asks("Choose the header");
  expect(again.page(1).title).toBe("The lamplighter");
});

it("says why when the server refuses it, and makes it once that is put right", async () => {
  const { store, puts } = serve();
  await asks("What is your exhibit called?");
  store.refusals.push([
    422,
    {
      error: "invalid",
      issues: [
        {
          path: ["pages", "exhibits", 0, "title"],
          code: "duplicate_title",
          message: "Another exhibit has this title.",
        },
      ],
    },
  ]);
  await type(/Name of the exhibit/, "Visiting");
  await press("Next");
  expect(await screen.findByText(/Another exhibit has this title\./)).toBeTruthy();
  await type(/Name of the exhibit/, " us");
  await press("Next");
  await asks("Your opening page");
  expect(puts()).toHaveLength(2);
});
