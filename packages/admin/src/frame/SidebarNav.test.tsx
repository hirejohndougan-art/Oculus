// @vitest-environment jsdom
// The sidebar in folding groups (S-561, D-540): the seven headings in order
// with their counts, only the current page's group open, the open and shut
// groups remembered per person, abilities still deciding which links show,
// and "Find a page" filtering every link with arrows and Enter.
import { cleanup, screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { ORG_A, SITE_1, fakeServer, me, renderAt } from "../testing.fixtures";
import { findLinks, foldForSearch, groupOfPath, isPinnedPath, type NavGroup } from "./SidebarNav";

const A1 = {
  siteId: SITE_1,
  organizationId: ORG_A,
  siteName: "Invented archive site",
  organizationName: "Invented Archive",
};
const PERSON = "00000000-0000-4000-8000-0000000000ff";
const STORE = `oculus.sidebar.groups.${PERSON}`;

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
    id: "collection",
    label: "Collection",
    links: [
      { to: "/sites/s", label: "Item records", icon: "x", end: true },
      { to: "/sites/s/collections", label: "Collections", icon: "x" },
    ],
  },
  {
    id: "visitors",
    label: "Loans and visitors",
    links: [
      { to: "/loans", label: "Loan book", icon: "x", end: true },
      { to: "/loans/overdue", label: "Overdue", icon: "x" },
      { to: "/researchers", label: "Researchers", icon: "x" },
    ],
  },
];

describe("the sidebar's groups, worked out", () => {
  it("finds the group holding a page, by the closest link", () => {
    expect(groupOfPath(GROUPS, "/sites/s")).toBe("collection");
    expect(groupOfPath(GROUPS, "/sites/s/collections/abc")).toBe("collection");
    expect(groupOfPath(GROUPS, "/loans/overdue")).toBe("visitors");
    expect(groupOfPath(GROUPS, "/loans")).toBe("visitors");
    expect(groupOfPath(GROUPS, "/nowhere")).toBeUndefined();
    // "end" links match only their own address.
    expect(groupOfPath(GROUPS.slice(0, 1), "/sites/s/records/1")).toBeUndefined();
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

const heading = (nav: HTMLElement, name: RegExp) => within(nav).getByRole("button", { name });

describe("the sidebar in folding groups", () => {
  it("opens only the current page's group, each heading with its count", async () => {
    server();
    renderAt(`/sites/${SITE_1}`);
    const nav = await screen.findByRole("navigation", { name: "Oculus" });
    await waitFor(() => {
      expect(heading(nav, /Loans and visitors/)).toBeTruthy();
      expect(heading(nav, /Review and public site/)).toBeTruthy();
      expect(heading(nav, /Administration/)).toBeTruthy();
    });
    const collection = heading(nav, /^Collection/);
    expect(collection.getAttribute("aria-expanded")).toBe("true");
    expect(collection.textContent).toContain("10 pages");
    expect(
      within(nav).getByRole("link", { name: "Item records" }).getAttribute("aria-current"),
    ).toBe("page");
    const visitors = heading(nav, /Loans and visitors/);
    expect(visitors.getAttribute("aria-expanded")).toBe("false");
    // Its loans (Due back soon among them, S-472), reading room and exhibitions links, Use of
    // collections (S-616) and Requests for copies (S-630).
    expect(visitors.textContent).toContain("6 pages");
    expect(within(nav).queryByRole("link", { name: "Overdue" })).toBeNull();
    // Abilities still decide: no design right, so no Design link anywhere.
    expect(within(nav).queryByRole("link", { name: "Design", hidden: true })).toBeNull();
    // The headings in the sidebar's order; Donors has no link for this person.
    const groups = Array.from(nav.querySelectorAll("[data-group]")).map((g) =>
      g.getAttribute("data-group"),
    );
    expect(groups).toEqual([
      "collection",
      "add",
      "review",
      "visitors",
      "storage",
      "administration",
    ]);
  });

  it("opens and shuts a group, and remembers it for the person", async () => {
    server();
    renderAt(`/sites/${SITE_1}`);
    const nav = await screen.findByRole("navigation", { name: "Oculus" });
    await waitFor(() => {
      expect(heading(nav, /Loans and visitors/)).toBeTruthy();
    });
    const visitors = heading(nav, /Loans and visitors/);
    expect(visitors.getAttribute("aria-controls")).toBeTruthy();
    await userEvent.click(visitors);
    expect(visitors.getAttribute("aria-expanded")).toBe("true");
    expect(within(nav).getByRole("link", { name: "Overdue" }).getAttribute("href")).toBe(
      "/loans/overdue",
    );
    await userEvent.click(heading(nav, /^Collection/));
    expect(within(nav).queryByRole("link", { name: "Item records" })).toBeNull();
    expect(JSON.parse(window.localStorage.getItem(STORE) ?? "{}")).toEqual({
      visitors: true,
      collection: false,
    });
    // Next time (another page load), as left.
    cleanup();
    vi.unstubAllGlobals();
    server();
    renderAt(`/sites/${SITE_1}/collections`);
    const again = await screen.findByRole("navigation", { name: "Oculus" });
    await waitFor(() => {
      expect(heading(again, /Loans and visitors/).getAttribute("aria-expanded")).toBe("true");
    });
    // Arriving at a page opens its group even if it was left shut.
    expect(heading(again, /^Collection/).getAttribute("aria-expanded")).toBe("true");
  });

  it("opens the group of the page arrived at", async () => {
    server({ "GET /api/loans/overdue": [200, { loans: [] }] });
    renderAt("/loans/overdue");
    const nav = await screen.findByRole("navigation", { name: "Oculus" });
    await waitFor(() => {
      expect(heading(nav, /Loans and visitors/).getAttribute("aria-expanded")).toBe("true");
    });
    expect(within(nav).getByRole("link", { name: "Overdue" }).getAttribute("aria-current")).toBe(
      "page",
    );
  });

  it("finds a page as the person types, with arrows and Enter", async () => {
    server({ "GET /api/loans/overdue": [200, { loans: [] }] });
    const { router } = renderAt(`/sites/${SITE_1}`);
    const nav = await screen.findByRole("navigation", { name: "Oculus" });
    await waitFor(() => {
      expect(heading(nav, /Loans and visitors/)).toBeTruthy();
    });
    const box = within(nav).getByRole("searchbox", { name: "Find a page" });
    // The count, read out as it changes and given as the box's description.
    const count = () => {
      const element = document.getElementById(box.getAttribute("aria-describedby") ?? "");
      if (element === null) throw new Error("the count");
      return element;
    };
    await userEvent.type(box, "overdue");
    // Links in shut groups are found too; the groups give way to the results.
    const results = within(nav).getByRole("list", { name: "Pages found" });
    expect(
      within(results)
        .getAllByRole("link")
        .map((l) => l.textContent),
    ).toEqual(["OverdueLoans and visitors"]);
    expect(count().textContent).toBe("1 page found");
    expect(within(nav).queryByRole("button", { name: /^Collection/ })).toBeNull();
    await userEvent.keyboard("{Enter}");
    await waitFor(() => {
      expect(router.state.location.pathname).toBe("/loans/overdue");
    });
    // A new page clears the box and brings the groups back.
    expect((box as HTMLInputElement).value).toBe("");
    expect(heading(nav, /Loans and visitors/).getAttribute("aria-expanded")).toBe("true");

    await userEvent.type(box, "loan");
    await userEvent.keyboard("{ArrowDown}");
    const found = within(within(nav).getByRole("list", { name: "Pages found" })).getAllByRole(
      "link",
    );
    expect(document.activeElement).toBe(found[0]);
    await userEvent.keyboard("{ArrowDown}");
    expect(document.activeElement).toBe(found[1]);
    await userEvent.keyboard("{ArrowUp}{ArrowUp}");
    expect(document.activeElement).toBe(box);
    await userEvent.type(box, " nothing here");
    expect(count().textContent).toBe("No page matches");
    await userEvent.keyboard("{Escape}");
    expect((box as HTMLInputElement).value).toBe("");
  });

  it("shows no group the person has no link in", async () => {
    fakeServer({
      "GET /api/me": [200, me([A1])],
      "GET /api/working-site": [200, { createKinds: [], review: false, design: false, view: true }],
    });
    renderAt(`/sites/${SITE_1}`);
    const nav = await screen.findByRole("navigation", { name: "Oculus" });
    await waitFor(() => {
      expect(heading(nav, /^Collection/)).toBeTruthy();
    });
    // A viewer's links there: Use of collections (S-616) and Requests for copies (S-630).
    expect(heading(nav, /Loans and visitors/).textContent).toContain("2 pages");
    expect(within(nav).queryByRole("button", { name: /Administration/ })).toBeNull();
    expect(within(nav).queryByRole("button", { name: /Review and public site/ })).toBeNull();
  });

  it("puts Design on its own below the site selector, out of the groups, and finds it (S-636)", async () => {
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
    // Not in any group, and before Find a page and the groups.
    expect(design.closest("[data-group]")).toBeNull();
    expect(design.closest("[data-pinned]")).not.toBeNull();
    const box = within(nav).getByRole("searchbox", { name: "Find a page" });
    expect(design.compareDocumentPosition(box) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();
    // The Review and public site group no longer holds it.
    await userEvent.click(heading(nav, /Review and public site/));
    const review = within(nav).getByRole("list", { name: "Review and public site" });
    expect(within(review).queryByRole("link", { name: "Design" })).toBeNull();
    // Find a page still finds it.
    await userEvent.type(box, "design");
    const results = within(nav).getByRole("list", { name: "Pages found" });
    expect(
      within(results)
        .getAllByRole("link")
        .map((l) => l.textContent),
    ).toEqual(["Design"]);
  });
});
