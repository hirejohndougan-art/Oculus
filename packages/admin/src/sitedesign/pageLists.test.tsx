// @vitest-environment jsdom
// Design with long lists (T-208c, D-1032): pages and exhibits come a
// screenful at a time, found, filtered and sorted by the server; a page is
// read whole only when it is opened, and a save sends only what changed.
// Every name is invented.
import { cleanup, screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { afterEach, describe, expect, it, vi } from "vitest";
import { fakeServer, me, ORG_A, renderAt, SITE_1, type Sent } from "../testing.fixtures";
import { pagesStore, type WholePages } from "./pages.fixtures";

afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
});

const DESIGN = `/sites/${SITE_1}/design`;
const id = (kind: string, n: number) =>
  `${kind}a2f4c1e-3b5d-4e7f-8a9b-${String(n).padStart(12, "0")}`;
const page = (n: number) => ({
  id: id("1", n),
  title: `Page ${String(n).padStart(3, "0")}`,
  address: `/page-${String(n)}`,
  blocks: [],
  blueprint: { v: 1, elements: [] },
});
const PAGES = Array.from({ length: 120 }, (_, i) => page(i + 1));
const exhibit = (n: number, pageIds: readonly string[]) => ({
  id: id("2", n),
  title: `Exhibit ${String(n).padStart(3, "0")}`,
  coverPageId: pageIds[0] ?? "",
  pageIds: pageIds.slice(1),
});

function serve(live: WholePages) {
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
        },
      ]),
    ],
    "GET /api/working-site": [200, { createKinds: ["object"], review: false, design: true }],
    "GET /api/themes": [200, { themes: [] }],
    [`GET /api/sites/${SITE_1}/theme`]: [200, { settings: null }],
    [`GET /api/sites/${SITE_1}/logo`]: [404, { error: "not_found" }],
    [`GET /api/sites/${SITE_1}/menus`]: [200, { menus: { main: [], footer: [] }, version: 0 }],
    ...store.routes,
  });
  return { sent, store };
}

const added = () => screen.getByRole("region", { name: "Pages you write" });
/** Opens a page's name, address and settings, which are under its More (S-2840). */
async function settingsOf(page: HTMLElement) {
  await userEvent.click(within(page).getByRole("button", { name: /^More for / }));
  await userEvent.click(within(page).getByRole("button", { name: "Name, address and settings" }));
}
/** The added ones: those Oculus or a new site starts with are listed with them. */
const shownPages = () =>
  within(added())
    .getAllByRole("group", { name: /^Page: / })
    .map((g) => (g.getAttribute("aria-label") ?? "").replace("Page: ", ""))
    .filter((name) => /^Page \d/.test(name));
const wholeReads = (sent: readonly Sent[]) =>
  sent.filter((x) => x.method === "GET" && /\/pages\/[^?]+$/.test(x.path));

describe("a site with many pages (T-208c)", () => {
  it("shows a screenful, then more, and reads a page whole only to edit it", async () => {
    const { sent, store } = serve({ pages: PAGES });
    renderAt(`${DESIGN}/pages`);
    await screen.findByRole("group", { name: "Page: Page 001" });
    expect(shownPages()).toHaveLength(50);
    expect(within(added()).getByText("Showing 50 of 120")).toBeTruthy();
    await userEvent.click(within(added()).getByRole("button", { name: "Show more" }));
    await screen.findByRole("group", { name: "Page: Page 100" });
    await userEvent.click(within(added()).getByRole("button", { name: "Show more" }));
    await screen.findByRole("group", { name: "Page: Page 120" });
    expect(within(added()).queryByRole("button", { name: "Show more" })).toBeNull();
    expect(wholeReads(sent)).toEqual([]);
    // No list was asked for whole.
    for (const { path } of sent.filter((x) => x.path.includes("/pages?"))) {
      expect(Number(new URL(path, "https://x.invalid").searchParams.get("limit"))).toBeLessThan(
        101,
      );
    }

    const last = screen.getByRole("group", { name: "Page: Page 120" });
    await settingsOf(last);
    await userEvent.type(await screen.findByRole("textbox", { name: /Title/ }), "!");
    await userEvent.click(screen.getByRole("button", { name: "Save pages" }));
    await screen.findByText("Pages saved in the draft. Publish to show them.");
    expect(sent.find((x) => x.method === "PUT")?.body).toEqual({
      pages: [{ ...PAGES[119], title: "Page 120!" }],
      versions: { [id("1", 120)]: 1 },
    });
    expect(wholeReads(sent)).toHaveLength(1);
    expect(store.whole().pages).toHaveLength(120);
  });

  it("finds, sorts and filters on the server, by exhibit too", async () => {
    const EXHIBIT = exhibit(1, [id("1", 7), id("1", 90)]);
    const { sent } = serve({ pages: [...PAGES].reverse(), exhibits: [EXHIBIT] });
    renderAt(`${DESIGN}/pages`);
    await screen.findByRole("group", { name: "Page: Page 120" });
    await userEvent.type(screen.getByRole("textbox", { name: "Find a page" }), "page 09");
    await waitFor(() => {
      expect(shownPages()).toHaveLength(10);
    });
    await userEvent.click(screen.getByRole("button", { name: /Order/ }));
    await userEvent.click(await screen.findByRole("option", { name: "By name" }));
    await waitFor(() => {
      expect(shownPages()[0]).toBe("Page 090");
    });
    await userEvent.clear(screen.getByRole("textbox", { name: "Find a page" }));

    await userEvent.click(screen.getByRole("button", { name: /Belongs to/ }));
    await userEvent.click(await screen.findByRole("option", { name: "One exhibit" }));
    await userEvent.type(screen.getByRole("combobox", { name: "Which exhibit" }), "exhi");
    await userEvent.click(await screen.findByRole("option", { name: "Exhibit 001" }));
    await waitFor(() => {
      expect(shownPages()).toEqual(["Page 007", "Page 090"]);
    });
    expect(within(added()).getByText("/page-90 · in Exhibit 001")).toBeTruthy();
    expect(screen.queryByRole("group", { name: "Page: Contact" })).toBeNull();
    expect(wholeReads(sent)).toEqual([]);
  });

  it("won't save over a page someone else changed since it was opened", async () => {
    const { store } = serve({ pages: PAGES });
    renderAt(`${DESIGN}/pages`);
    const first = await screen.findByRole("group", { name: "Page: Page 001" });
    await settingsOf(first);
    await userEvent.type(await screen.findByRole("textbox", { name: /Title/ }), " mine");
    const save = store.routes[`PUT /api/sites/${SITE_1}/design/pages`];
    save?.({
      method: "PUT",
      path: "",
      headers: {},
      body: {
        pages: [{ ...PAGES[0], title: "Theirs" }],
        versions: { [id("1", 1)]: 1 },
      },
    });
    await userEvent.click(screen.getByRole("button", { name: "Save pages" }));
    expect(await screen.findByText(/Someone else changed this while you had it open/)).toBeTruthy();
    expect(store.whole().pages[0]).toMatchObject({ title: "Theirs" });
    expect(screen.getByRole<HTMLInputElement>("textbox", { name: /Title/ }).value).toBe(
      "Page 001 mine",
    );
    // Theirs is loaded in its place; what is typed on another page meanwhile stays.
    const second = screen.getByRole("group", { name: "Page: Page 002" });
    await settingsOf(second);
    await waitFor(() => {
      expect(screen.getByRole<HTMLInputElement>("textbox", { name: /Title/ }).value).toBe(
        "Page 002",
      );
    });
    await userEvent.type(screen.getByRole("textbox", { name: /Title/ }), " kept");
    await userEvent.click(screen.getByRole("button", { name: "Load their version" }));
    expect(await screen.findByRole("group", { name: "Page: Theirs" })).toBeTruthy();
    await userEvent.click(screen.getByRole("button", { name: "Save pages" }));
    await screen.findByText("Pages saved in the draft. Publish to show them.");
    expect(store.whole().pages.slice(0, 2)).toMatchObject([
      { title: "Theirs" },
      { title: "Page 002 kept" },
    ]);
  });

  it("offers a menu link's page by typing, from a few at a time", async () => {
    const { sent } = serve({ pages: PAGES });
    renderAt(`${DESIGN}/menus`);
    await userEvent.click(await screen.findByRole("button", { name: "Parts of the archive" }));
    await userEvent.click(screen.getByRole("button", { name: "Add Home" }));
    await userEvent.click(screen.getByRole("button", { name: "Edit Home" }));
    await userEvent.click(screen.getByRole("button", { name: "Change where it goes" }));
    await userEvent.click(screen.getByRole("button", { name: /Goes to/ }));
    await userEvent.click(await screen.findByRole("option", { name: "One of the site's pages" }));
    const field = screen.getByRole<HTMLInputElement>("combobox", { name: /The page/ });
    await userEvent.click(field);
    expect(await screen.findByText("100 more. Type to find it.")).toBeTruthy();
    expect(screen.getAllByRole("option")).toHaveLength(20);
    await userEvent.type(field, "page 11");
    await userEvent.click(await screen.findByRole("option", { name: "Page 117 (/page-117)" }));
    expect(field.value).toBe("Page 117 (/page-117)");
    // Before the server has answered the new words, nothing that doesn't match them can be chosen.
    await userEvent.clear(field);
    await userEvent.type(field, "page 03{ArrowDown}{Enter}");
    // What was chosen before stays, or one that matches is chosen, as the answer comes in time or not.
    expect(field.value).toMatch(/^(page 03$|Page 03\d |Page 117 )/);
    await userEvent.clear(field);
    await userEvent.type(field, "page 117");
    await userEvent.click(await screen.findByRole("option", { name: "Page 117 (/page-117)" }));
    // Words that choose nothing leave the choice as it is.
    await userEvent.type(field, "zzz");
    expect(await screen.findByText("Nothing matches. Try another word.")).toBeTruthy();
    await userEvent.tab();
    expect(field.value).toBe("Page 117 (/page-117)");
    expect(sent.some((x) => x.path.endsWith("/pages"))).toBe(false);
  });
});

describe("a site with many exhibits (T-208c)", () => {
  it("lists and finds them a screenful at a time, and one with many pages too", async () => {
    const exhibits = [
      exhibit(
        1,
        PAGES.slice(0, 80).map((p) => p.id),
      ),
      ...Array.from({ length: 70 }, (_, i) => exhibit(i + 2, [])),
    ];
    const { store, sent } = serve({ pages: PAGES, exhibits });
    renderAt(`${DESIGN}/exhibits`);
    const rows = () => screen.getAllByRole("heading", { level: 2 });
    await screen.findByRole("heading", { level: 2, name: "Exhibit 001" });
    expect(rows()).toHaveLength(50);
    expect(screen.getByText("Showing 50 of 71")).toBeTruthy();
    await userEvent.type(screen.getByRole("textbox", { name: /Find an exhibit/ }), "t 001");
    await waitFor(() => {
      expect(rows()).toHaveLength(1);
    });
    expect(screen.getByText("80 pages, always on view")).toBeTruthy();
    // It opens in the builder (S-3240); its list of pages keeps its address.
    expect(screen.getByRole("link", { name: "Exhibit 001" }).getAttribute("href")).toBe(
      `${DESIGN}/exhibits/${id("2", 1)}`,
    );
    cleanup();
    renderAt(`${DESIGN}/exhibits/${id("2", 1)}/pages`);
    await screen.findByRole("button", { name: "Remove Page 051" });
    const pages = screen.getByRole("list", { name: "Other pages, in order" });
    expect(within(pages).getAllByRole("listitem")).toHaveLength(50);
    await userEvent.click(screen.getByRole("button", { name: "Show more" }));
    await userEvent.click(await screen.findByRole("button", { name: "Remove Page 080" }));
    await userEvent.click(screen.getByRole("button", { name: "Remove it" }));
    await userEvent.click(screen.getByRole("button", { name: "Save pages" }));
    await screen.findByText("Saved in the exhibit's draft. Publish it to show it.");
    expect(store.whole().exhibits).toHaveLength(71);
    expect(sent.find((x) => x.method === "PUT")?.body).toMatchObject({
      versions: { [id("2", 1)]: 1 },
    });
    expect(store.whole().exhibits[0]).toMatchObject({
      pageIds: PAGES.slice(1, 79).map((p) => p.id),
    });
  });

  it("offers the pages that are left to add when an exhibit has hundreds (T-208d)", async () => {
    const pages = Array.from({ length: 330 }, (_, i) => page(i + 1));
    const long = exhibit(
      1,
      pages.slice(0, 327).map((p) => p.id),
    );
    const { store } = serve({ pages, exhibits: [long] });
    renderAt(`${DESIGN}/exhibits/${long.id}/pages`);
    const field = await screen.findByRole("combobox", { name: /Or a page the site has/ });
    await userEvent.click(field);
    await userEvent.click(
      await screen.findByRole("option", { name: "Page 330 (/page-330)" }, { timeout: 5000 }),
    );
    expect(screen.queryByText("Nothing matches. Try another word.")).toBeNull();
    await userEvent.click(screen.getByRole("button", { name: "Put it in the exhibit" }));
    await userEvent.click(screen.getByRole("button", { name: "Save pages" }));
    await screen.findByText("Saved in the exhibit's draft. Publish it to show it.");
    const saved = store.whole().exhibits[0] as unknown as { pageIds: string[] };
    expect(saved.pageIds).toHaveLength(327);
  });
});
