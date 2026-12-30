// @vitest-environment jsdom
// An exhibit's own forms in the builder (S-3240). Every name is invented.
import { cleanup, render, screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { MemoryRouter } from "react-router";
import { afterEach, expect, it, vi } from "vitest";
import type { ExhibitWindow } from "../builder/blueprint/adapter/config";
import { pieceOf } from "../builder/blueprint/plain-parts";
import { fakeServer, SITE_1 } from "../testing.fixtures";
import { ExhibitWindows } from "./ExhibitWindows";
import type { Exhibit } from "./exhibits";
import { pagesStore } from "./pages.fixtures";

afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
  document.body.replaceChildren();
});

const id = (n: number) => `1a2f4c1e-3b5d-4e7f-8a9b-${String(n).padStart(12, "0")}`;
const page = (n: number, title: string, elements: readonly unknown[] = []) => ({
  id: id(n),
  title,
  address: `/page-${String(n)}`,
  blocks: [],
  blueprint: { elements },
});
const RAILS = {
  id: id(90),
  title: "Saving the depot",
  coverPageId: id(1),
  pageIds: [id(2)],
};

function show(window: ExhibitWindow | undefined, exhibitOnly = false) {
  // Never published: all of it is in the draft.
  const store = pagesStore(
    SITE_1,
    {},
    {
      pages: [page(1, "The depot"), page(2, "Arrival", [pieceOf("words")])],
      exhibits: [RAILS],
    },
  );
  const sent = fakeServer({
    "GET /api/working-site": [200, { createKinds: [], review: false, design: true }],
    [`GET /api/sites/${SITE_1}/theme`]: [200, { settings: null }],
    [`GET /api/sites/${SITE_1}/menus`]: [200, { menus: { main: [], footer: [] }, version: 1 }],
    [`GET /api/sites/${SITE_1}/design`]: () => [
      200,
      { draft: { theme: null, pages: store.draftView() } },
    ],
    ...store.routes,
  });
  const details = document.createElement("div");
  document.body.append(details);
  const onClose = vi.fn();
  const onNamed = vi.fn();
  render(
    <QueryClientProvider client={new QueryClient({ defaultOptions: { queries: { retry: false } } })}>
      <MemoryRouter>
        <ExhibitWindows
          siteId={SITE_1}
          exhibitId={RAILS.id}
          exhibitOnly={exhibitOnly}
          details={window === undefined ? details : undefined}
          window={window}
          onClose={onClose}
          onNamed={onNamed}
          onGone={vi.fn()}
        />
      </MemoryRouter>
    </QueryClientProvider>,
  );
  const kept = () => store.whole().exhibits[0] as unknown as Exhibit;
  return { details, onClose, onNamed, kept, sent };
}

it("puts the name, the words and the days in the builder's panel, and says a new name at once", async () => {
  const { details, onNamed, kept } = show(undefined);
  const name = await within(details).findByRole("textbox", { name: /Name|Title/ });
  expect((name as HTMLInputElement).value).toBe("Saving the depot");
  expect(onNamed).toHaveBeenLastCalledWith("Saving the depot");
  await userEvent.clear(name);
  await userEvent.type(name, "The depot, saved");
  await waitFor(
    () => {
      expect(kept().title).toBe("The depot, saved");
      expect(onNamed).toHaveBeenLastCalledWith("The depot, saved");
    },
    { timeout: 4000 },
  );
  expect(screen.queryByRole("dialog")).toBeNull();
});

it("names the pages that still have words to write, before publishing", async () => {
  const { onClose } = show("publish");
  const asks = await screen.findByRole("dialog", { name: "Publish this exhibit" });
  const still = await within(asks).findByText(/Still has words in \[square brackets\]/);
  const names = within(still.closest("p, div") as HTMLElement).getAllByRole("listitem");
  expect(names.map((n) => n.textContent)).toEqual(["Arrival"]);
  expect(await within(asks).findByRole("button", { name: /^Publish/ })).toBeTruthy();
  await userEvent.click(within(asks).getByRole("button", { name: /Close/ }));
  // Nothing was changed there, so the builder has nothing to read again.
  expect(onClose).toHaveBeenCalledWith(false, expect.objectContaining({ id: RAILS.id }));
});

it("asks someone who may only edit this exhibit to send it for review", async () => {
  show("publish", true);
  const asks = await screen.findByRole("dialog", { name: "Send this exhibit for review" });
  expect(within(asks).queryByRole("button", { name: /^Publish/ })).toBeNull();
});
