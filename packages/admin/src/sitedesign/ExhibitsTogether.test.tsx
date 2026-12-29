// @vitest-environment jsdom
// Several exhibits at once in the Exhibits list, and emptying the Trash
// (S-3180). Every name is invented.
import { cleanup, screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { afterEach, describe, expect, it, vi } from "vitest";
import { fakeServer, me, ORG_A, renderAt, SITE_1 } from "../testing.fixtures";
import { pagesStore } from "./pages.fixtures";

afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
});

const id = (n: number) => `1a2f4c1e-3b5d-4e7f-8a9b-${String(n).padStart(12, "0")}`;
const one = (n: number, title: string) => ({
  exhibit: { id: id(90 + n), title, coverPageId: id(n), pageIds: [] },
  page: { id: id(n), title, address: `/${title.toLowerCase()}`, blocks: [] },
});
const ALL = [one(1, "Rails"), one(2, "Tides"), one(3, "Kites")];
const [RAILS, TIDES, KITES] = ALL.map((a) => a.exhibit.id) as [string, string, string];

function serve(place: "site" | "past" | "trash" = "site", all = ALL) {
  const store = pagesStore(SITE_1, {
    pages: all.map((a) => a.page),
    exhibits: all.map((a) => a.exhibit),
  });
  if (place !== "site") for (const a of all) store.away.set(a.exhibit.id, place);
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
  const show = place === "site" ? "" : `?show=${place}`;
  renderAt(`/sites/${SITE_1}/design/exhibits${show}`);
  const moved = () =>
    sent
      .filter((s) => s.method === "POST" || s.method === "DELETE")
      .map((s) => s.path.replace(`/api/sites/${SITE_1}/`, ""));
  return { sent, store, moved };
}
const tick = async (name: string) =>
  userEvent.click(await screen.findByRole("checkbox", { name: `Select ${name}` }));
const press = (name: string) => userEvent.click(screen.getByRole("button", { name }));
const names = () => screen.queryAllByRole("heading", { level: 2 }).map((h) => h.textContent);

describe("several exhibits at once (S-3180)", () => {
  it("offers what to do only once some are ticked, asks by name, and moves only those", async () => {
    const { moved } = serve();
    await screen.findByRole("checkbox", { name: "Select all 3" });
    const bar = screen.getByRole("group", { name: "Several exhibits at once" });
    expect(within(bar).queryAllByRole("button")).toEqual([]);
    await tick("Rails");
    await tick("Kites");
    expect(within(bar).getByText("2 selected")).toBeTruthy();
    await press("Move to past");
    const asked = screen.getByRole("group", { name: "Move 2 exhibits to Past exhibits?" });
    expect(
      within(asked)
        .getAllByRole("listitem")
        .map((l) => l.textContent),
    ).toEqual(["Rails", "Kites"]);
    expect(moved()).toEqual([]);
    await press("Leave them as they are");
    expect(moved()).toEqual([]);

    await press("Delete");
    await press("Delete them");
    await screen.findByText("2 exhibits were deleted.");
    expect(moved()).toEqual([`exhibits/${RAILS}/trash`, `exhibits/${KITES}/trash`]);
    await waitFor(() => {
      expect(names()).toEqual(["Tides"]);
    });
    expect(screen.queryByText("2 selected")).toBeNull();
  });

  it("goes on past one that is refused, and leaves it ticked with why", async () => {
    const { store } = serve();
    store.refusals.push([
      422,
      { error: "invalid", issues: [{ path: ["exhibitId"], code: "x", message: "Not this one." }] },
    ]);
    await userEvent.click(await screen.findByRole("checkbox", { name: "Select all 3" }));
    await press("Delete");
    await press("Delete them");
    await screen.findByText("2 exhibits were deleted.");
    expect(screen.getByRole("alert").textContent).toBe(
      "1 exhibit wasn't changed:Rails: Not this one.",
    );
    await waitFor(() => {
      expect(names()).toEqual(["Rails"]);
    });
    expect(screen.getByRole<HTMLInputElement>("checkbox", { name: "Select Rails" }).checked).toBe(
      true,
    );
  });

  it("stops where every other would fail too, and says none of the rest was done", async () => {
    const { store, moved } = serve();
    store.refusals.push([429, { error: "rate_limited" }]);
    await userEvent.click(await screen.findByRole("checkbox", { name: "Select all 3" }));
    await press("Delete");
    await press("Delete them");
    expect(within(await screen.findByRole("alert")).getAllByRole("listitem")).toHaveLength(3);
    expect(moved()).toEqual([`exhibits/${RAILS}/trash`]);
  });

  it("puts past ones back, and asks again about one the accessibility check found things in", async () => {
    const { store, sent } = serve("past");
    const message = "A link says only Click here.";
    store.refusals.push([
      409,
      {
        error: "confirmation_required",
        issues: [{ path: ["confirm", "vague_link", "a"], code: "needs_confirmation", message }],
      },
    ]);
    await tick("Rails");
    await tick("Tides");
    await press("Put back on the site");
    await press("Put them back");
    await screen.findByText("1 exhibit is on the site again.");
    expect(screen.getByRole("alert").textContent).toContain(`Rails: ${message}`);
    await press("Put them back anyway");
    await waitFor(() => {
      expect(names()).toEqual(["Kites"]);
    });
    const last = sent.filter((s) => s.method === "POST").at(-1);
    expect([last?.path.includes(RAILS), last?.body]).toEqual([
      true,
      { confirm: [{ code: "vague_link", key: "a" }] },
    ]);
  });

  it("restores and erases those ticked in the Trash, erasing only once asked", async () => {
    const { sent, moved } = serve("trash");
    await tick("Rails");
    await press("Put back");
    await screen.findByText(/^1 exhibit is out of the Trash/);
    await tick("Tides");
    await press("Delete forever now");
    expect(moved()).toEqual([`exhibits/${RAILS}/put-back`]);
    await press("Erase them for good");
    await screen.findByText("1 exhibit was erased for good.");
    expect(sent.filter((s) => s.method === "POST").at(-1)?.body).toEqual({ exhibitIds: [TIDES] });
    await waitFor(() => {
      expect(names()).toEqual(["Kites"]);
    });
  });
});

describe("emptying the Trash (S-3180)", () => {
  it("erases all of it, more than the list shows and whatever is being looked for", async () => {
    const many = Array.from({ length: 130 }, (_, n) => one(n + 100, `Show${String(n)}`));
    const { sent, store } = serve("trash", many);
    await userEvent.type(await screen.findByRole("textbox", { name: /Find an exhibit/ }), "none");
    await screen.findByText("No exhibit matches. Try another word.");
    await press("Empty the Trash");
    await screen.findByText("Empty the Trash? 130 exhibits will be erased for good.");
    expect(store.whole().exhibits).toHaveLength(130);
    await press("Erase everything in the Trash");
    await screen.findByText("130 exhibits were erased for good.");
    expect(store.whole().exhibits).toEqual([]);
    const asked = sent.filter((s) => s.method === "POST").map((s) => s.body);
    expect(asked.map((b) => (b as { exhibitIds: string[] }).exhibitIds.length)).toEqual([100, 30]);
    await waitFor(() => {
      expect(screen.queryByRole("button", { name: "Empty the Trash" })).toBeNull();
    });
  });

  it("says which stay because something still links to them", async () => {
    const { store } = serve("trash");
    store.linked.add(KITES);
    await screen.findByRole("checkbox", { name: "Select Kites" });
    await press("Empty the Trash");
    await press("Erase everything in the Trash");
    await screen.findByText("2 exhibits were erased for good.");
    expect(screen.getByRole("alert").textContent).toContain("Kites: A page still links to it.");
    expect(store.whole().exhibits).toHaveLength(1);
  });

  it("is only in the Trash, and only while something is in it", async () => {
    serve();
    await screen.findByRole("checkbox", { name: "Select Rails" });
    expect(screen.queryByRole("button", { name: "Empty the Trash" })).toBeNull();
    await userEvent.click(screen.getByRole("link", { name: "Trash (0)" }));
    await screen.findByText("The Trash is empty.");
    expect(screen.queryByRole("button", { name: "Empty the Trash" })).toBeNull();
  });
});
