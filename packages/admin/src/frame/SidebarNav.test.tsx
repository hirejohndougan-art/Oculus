// @vitest-environment jsdom
// The short menu (T-204a, D-980): one link per area in order, the area's pages
// as tabs, the Add menu, abilities still deciding what shows.
import { act, cleanup, screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { ORG_A, SITE_1, fakeServer, me, renderAt } from "../testing.fixtures";
import {
  areaTabsOf,
  findLinks,
  foldForSearch,
  groupOfPath,
  isPinnedPath,
  type NavGroup,
} from "./SidebarNav";

const A1 = {
  siteId: SITE_1,
  organizationId: ORG_A,
  siteName: "Invented archive site",
  organizationName: "Invented Archive",
};
const PERSON = "00000000-0000-4000-8000-0000000000ff";

beforeEach(() => {
  window.localStorage.clear();
});
afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
  window.localStorage.clear();
});

const GROUPS: NavGroup[] = [
  {
    id: "items",
    label: "Items",
    icon: "x",
    links: [
      { to: "/sites/s", label: "Item records", icon: "x", end: true },
      { to: "/sites/s/sets", label: "Sets", icon: "x" },
    ],
  },
  {
    id: "collections",
    label: "Collections",
    icon: "x",
    links: [{ to: "/sites/s/collections", label: "Collections", icon: "x" }],
  },
  {
    id: "visitors",
    label: "Loans and visitors",
    icon: "x",
    links: [
      { to: "/loans", label: "Loan book", icon: "x", end: true },
      { to: "/loans/overdue", label: "Overdue", icon: "x" },
      { to: "/researchers", label: "Researchers", icon: "x" },
    ],
  },
];

describe("the sidebar's areas, worked out", () => {
  it("finds the area holding a page, by the closest link", () => {
    expect(groupOfPath(GROUPS, "/sites/s")).toBe("items");
    expect(groupOfPath(GROUPS, "/sites/s/collections/abc")).toBe("collections");
    expect(groupOfPath(GROUPS, "/loans/overdue")).toBe("visitors");
    expect(groupOfPath(GROUPS, "/loans")).toBe("visitors");
    expect(groupOfPath(GROUPS, "/nowhere")).toBeUndefined();
    // A page further in, with no link of its own, belongs to the area it is under.
    expect(groupOfPath(GROUPS, "/sites/s/records/1")).toBe("items");
    expect(groupOfPath(GROUPS, "/loans/1")).toBe("visitors");
  });

  it("counts the pages a link keeps or holds as its area's (S-3700)", () => {
    const groups: NavGroup[] = [
      ...GROUPS,
      {
        id: "settings",
        label: "Settings",
        icon: "x",
        links: [
          {
            to: "/people",
            label: "People",
            icon: "x",
            holds: ["/sites/s/wizards/add-team-member"],
          },
        ],
      },
      {
        id: "storage",
        label: "Storage",
        icon: "x",
        links: [
          {
            to: "/storage",
            label: "Rooms",
            icon: "x",
            end: true,
            keeps: ["/storage/locations/:id"],
          },
        ],
      },
    ];
    expect(groupOfPath(groups, "/sites/s/wizards/add-team-member")).toBe("settings");
    expect(groupOfPath(groups, "/sites/s/wizards/add-item")).toBe("items");
    expect(groupOfPath(groups, "/storage/locations/1")).toBe("storage");
  });

  it("gives pages with a row of their own one tab, opening the first of them", () => {
    const tabs = areaTabsOf([
      { to: "/loans", label: "Loan book", icon: "x", tab: "Loans" },
      { to: "/loans/overdue", label: "Overdue", icon: "x", tab: "Loans" },
      { to: "/exhibitions", label: "Exhibitions", icon: "x" },
    ]);
    expect(tabs.map((tab) => [tab.label, tab.to, tab.links.length])).toEqual([
      ["Loans", "/loans", 2],
      ["Exhibitions", "/exhibitions", 1],
    ]);
  });

  it("filters every link by every word typed, without case or accents", () => {
    expect(foldForSearch("  Café ÉTÉ ")).toBe("cafe ete");
    expect(findLinks(GROUPS, "over").map((l) => l.to)).toEqual(["/loans/overdue"]);
    expect(findLinks(GROUPS, "LOAN").map((l) => l.to)).toEqual([
      "/loans",
      "/loans/overdue",
      "/researchers",
    ]);
    expect(findLinks(GROUPS, "loan book").map((l) => l.label)).toEqual(["Loan book"]);
    expect(findLinks(GROUPS, "rèsearch")[0]?.group).toBe("Loans and visitors");
    expect(findLinks(GROUPS, "   ")).toEqual([]);
    expect(findLinks(GROUPS, "nothing like it")).toEqual([]);
  });

  it("finds a pinned link first, with no group, and knows its pages (S-636)", () => {
    const pinned = [{ to: "/sites/s/design", label: "Design", icon: "x" }];
    expect(findLinks(GROUPS, "desi", pinned)).toEqual([{ ...pinned[0], group: "" }]);
    expect(findLinks(GROUPS, "overdue", pinned).map((l) => l.to)).toEqual(["/loans/overdue"]);
    expect(isPinnedPath(pinned, "/sites/s/design")).toBe(true);
    expect(isPinnedPath(pinned, "/sites/s/design/themes")).toBe(true);
    expect(isPinnedPath(pinned, "/sites/s/collections")).toBe(false);
    expect(isPinnedPath([], "/sites/s/design")).toBe(false);
  });
});

function server(extra: Record<string, readonly [number, unknown]> = {}) {
  fakeServer({
    "GET /api/me": [200, me([A1])],
    "GET /api/working-site": [
      200,
      { createKinds: ["object"], review: true, design: false, view: true },
    ],
    "GET /api/loans": [200, { loans: [] }],
    "GET /api/people": [200, { people: [], invitations: [] }],
    ...extra,
  });
}

const sidebar = () => screen.findByRole("navigation", { name: "Oculus" });
const areas = (nav: HTMLElement) =>
  Array.from(nav.querySelectorAll("[data-area]")).map((area) => area.getAttribute("data-area"));
const tabsOf = (nav: HTMLElement) =>
  within(nav)
    .getAllByRole("link")
    .map((link) => link.textContent);

describe("the short menu and its areas' tabs (T-204a)", () => {
  it("has one link per area, in order, and marks the current one", async () => {
    server();
    renderAt(`/sites/${SITE_1}`);
    const nav = await sidebar();
    await waitFor(() => {
      // Gifts and donors has no page for this person.
      expect(areas(nav)).toEqual([
        "home",
        "items",
        "collections",
        "names",
        "visitors",
        "storage",
        "public",
        "reports",
      ]);
    });
    expect(within(nav).getByRole("link", { name: "Items" }).getAttribute("aria-current")).toBe(
      "page",
    );
    expect(
      within(nav).getByRole("link", { name: "Loans and visitors" }).hasAttribute("aria-current"),
    ).toBe(false);
    // Abilities still decide: no design right, so no Design link anywhere.
    expect(within(nav).queryByRole("link", { name: "Design" })).toBeNull();
  });

  it("shows an area's pages as tabs, the open one marked", async () => {
    server({ "GET /api/loans/overdue": [200, { loans: [] }] });
    const { router } = renderAt(`/sites/${SITE_1}`);
    const items = await screen.findByRole("navigation", { name: "Items" });
    await waitFor(() => {
      expect(tabsOf(items)).toEqual([
        "Item records",
        "Sets",
        "Waiting for review",
        "Photo tagging",
        "Wizards",
      ]);
    });
    const nav = await sidebar();
    await userEvent.click(await within(nav).findByRole("link", { name: "Loans and visitors" }));
    const loans = await screen.findByRole("navigation", { name: "Loans and visitors" });
    expect(screen.queryByRole("navigation", { name: "Items" })).toBeNull();
    // The loan pages share one tab; their own row is on the page.
    expect(within(loans).queryByRole("link", { name: "Overdue" })).toBeNull();
    await userEvent.click(await screen.findByRole("link", { name: "Overdue" }));
    await waitFor(() => {
      expect(router.state.location.pathname).toBe("/loans/overdue");
    });
    expect(within(loans).getByRole("link", { name: "Loans" }).getAttribute("aria-current")).toBe(
      "page",
    );
    expect(
      within(loans)
        .getByRole("link", { name: /^Requests for/ })
        .hasAttribute("aria-current"),
    ).toBe(false);
  });

  it("shows no tabs for an area with one page, nor on a page further in", async () => {
    server();
    renderAt(`/sites/${SITE_1}/collections`);
    const nav = await sidebar();
    await waitFor(() => {
      expect(
        within(nav).getByRole("link", { name: "Collections" }).getAttribute("aria-current"),
      ).toBe("page");
    });
    expect(screen.queryByRole("navigation", { name: "Collections" })).toBeNull();
    cleanup();
    renderAt(`/sites/${SITE_1}/records/00000000-0000-4000-8000-00000000abcd`);
    await waitFor(() => {
      expect(screen.getByRole("link", { name: "Items" }).getAttribute("aria-current")).toBe("page");
    });
    expect(screen.queryByRole("navigation", { name: "Items" })).toBeNull();
  });

  it("keeps the tabs on a loan's own page, a new exhibition and a storage place (S-3700)", async () => {
    server({
      "GET /api/exhibitions": [200, { exhibitions: [] }],
      "GET /api/storage": [200, { levels: [], locations: [], profiles: [] }],
    });
    for (const [path, area, tab] of [
      ["/loans/00000000-0000-4000-8000-0000000000aa", "Loans and visitors", "Loans"],
      ["/exhibitions/new", "Loans and visitors", "Exhibitions"],
      ["/storage/locations/00000000-0000-4000-8000-0000000000ab", "Storage and care", undefined],
    ] as const) {
      window.localStorage.setItem(`oculus.site.${PERSON}`, SITE_1);
      renderAt(path);
      const tabs = await screen.findByRole("navigation", { name: area });
      await waitFor(() => {
        const open = tabs.querySelector('[aria-current="page"]');
        expect(open).not.toBeNull();
        if (tab !== undefined) expect(open?.textContent).toBe(tab);
      });
      cleanup();
    }
  });

  it("marks the area a page works for: capture, cleaning names, a loan's wizard (S-3700)", async () => {
    for (const [path, area] of [
      ["capture", "Items"],
      ["data-cleaning", "Names and places"],
      ["wizards/add-person", "Names and places"],
      ["wizards/add-loan", "Loans and visitors"],
    ] as const) {
      server();
      renderAt(`/sites/${SITE_1}/${path}`);
      const nav = await sidebar();
      await waitFor(() => {
        expect(within(nav).getByRole("link", { name: area }).getAttribute("aria-current")).toBe(
          "page",
        );
      });
      cleanup();
    }
  });

  it("offers in Add only what the person may add, on every page", async () => {
    server();
    // A page with no site of its own: the site last worked in is the one added to.
    window.localStorage.setItem(`oculus.site.${PERSON}`, SITE_1);
    const { router } = renderAt("/language");
    await userEvent.click(await screen.findByRole("button", { name: "Add" }));
    const menu = await screen.findByRole("menu", { name: "Add" });
    expect(
      within(menu)
        .getAllByRole("menuitem")
        .map((item) => item.textContent),
    ).toEqual([
      "Catalog an item",
      "Add many files",
      "Quick capture",
      "Import a spreadsheet",
      "Import books (MARC)",
    ]);
    await userEvent.click(within(menu).getByRole("menuitem", { name: "Quick capture" }));
    await waitFor(() => {
      expect(router.state.location.pathname).toBe(`/sites/${SITE_1}/capture`);
    });
  });

  it("shows no area the person has no page in", async () => {
    fakeServer({
      "GET /api/me": [200, me([A1])],
      "GET /api/working-site": [200, { createKinds: [], review: false, design: false, view: true }],
    });
    renderAt(`/sites/${SITE_1}`);
    const nav = await sidebar();
    await waitFor(() => {
      expect(areas(nav)).toEqual([
        "home",
        "items",
        "collections",
        "names",
        "visitors",
        "storage",
        "public",
        "reports",
      ]);
    });
    // A viewer's pages there: Use of collections (S-616) and Requests for copies (S-630).
    await userEvent.click(within(nav).getByRole("link", { name: "Loans and visitors" }));
    expect(tabsOf(await screen.findByRole("navigation", { name: "Loans and visitors" }))).toEqual([
      "Use of collections",
      "Requests for copies",
    ]);
  });

  it("puts Design on its own below the site selector, out of the areas, and finds it (S-636)", async () => {
    server({
      "GET /api/working-site": [
        200,
        { createKinds: ["object"], review: true, design: true, view: true },
      ],
    });
    renderAt(`/sites/${SITE_1}`);
    const nav = await screen.findByRole("navigation", { name: "Oculus" });
    const design = await within(nav).findByRole("link", { name: "Design" });
    expect(design.getAttribute("href")).toBe(`/sites/${SITE_1}/design`);
    // Not in any area, and before the areas.
    expect(design.closest("[data-area]")).toBeNull();
    expect(design.closest("[data-pinned]")).not.toBeNull();
    // The one search finds it too.
    await userEvent.type(screen.getByRole("searchbox", { name: "Search everything" }), "design");
    const results = screen.getByRole("list", { name: "Pages" });
    expect(
      within(results)
        .getAllByRole("link")
        .map((l) => l.textContent),
    ).toEqual(["Design"]);
  });

  it("has Exhibits right below Design, and only the one you are in is current (S-2240)", async () => {
    server({
      "GET /api/working-site": [
        200,
        { createKinds: ["object"], review: true, design: true, view: true },
      ],
      [`GET /api/sites/${SITE_1}/theme`]: [200, { settings: null }],
    });
    const { router } = renderAt(`/sites/${SITE_1}/design/exhibits`);
    const nav = await screen.findByRole("navigation", { name: "Oculus" });
    const exhibits = await within(nav).findByRole("link", { name: "Exhibits" });
    const pinned = [...nav.querySelectorAll("[data-pinned] a")];
    expect(pinned.map((a) => a.textContent)).toEqual(["Design", "Exhibits"]);
    expect(exhibits.getAttribute("href")).toBe(`/sites/${SITE_1}/design/exhibits`);
    const current = () =>
      [...nav.querySelectorAll('[aria-current="page"]')].map((a) => a.textContent);
    expect(current()).toEqual(["Exhibits"]);
    // The screen is its own: named for the exhibits, without Design's tabs.
    expect(await screen.findByRole("heading", { level: 1, name: /^Exhibits of/ })).toBeTruthy();
    expect(screen.queryByRole("navigation", { name: "Design" })).toBeNull();
    await act(() => router.navigate(`/sites/${SITE_1}/design/exhibits/e1/pages`));
    expect(current()).toEqual(["Exhibits"]);
    await act(() => router.navigate(`/sites/${SITE_1}/design/menus`));
    expect(current()).toEqual(["Design"]);
  });
});
