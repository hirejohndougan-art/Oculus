// @vitest-environment jsdom
// System settings in five category tabs with sub-tabs (S-562, D-540): every
// page in exactly one category, every old address still opening its page,
// the ARIA tab pattern with arrow keys, Home, End and Space, and the
// category and page in the browser's title.
import { cleanup, screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { afterEach, describe, expect, it, vi } from "vitest";
import type { RouteObject } from "react-router";
import { ROUTES } from "../App";
import { ORG_A, SITE_1, fakeServer, me, renderAt } from "../testing.fixtures";
import { SETTINGS_CATEGORIES, settingsPlace } from "./settingsPages";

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

function settingsRoutes(routes: readonly RouteObject[]): RouteObject[] {
  for (const r of routes) {
    if (r.path === "settings") return r.children ?? [];
    const inner = settingsRoutes(r.children ?? []);
    if (inner.length > 0) return inner;
  }
  return [];
}

describe("the settings' categories", () => {
  it("are the five of the system, every page in just one", () => {
    expect(SETTINGS_CATEGORIES.map((c) => c.label())).toEqual([
      "People and access",
      "All your sites",
      "Records",
      "Files and safekeeping",
      "System",
    ]);
    const paths = SETTINGS_CATEGORIES.flatMap((c) => c.pages.map((p) => p.path));
    expect(new Set(paths).size).toBe(paths.length);
  });

  it("place every address System settings has in a group (the old addresses unchanged)", () => {
    const children = settingsRoutes(ROUTES);
    expect(children.length).toBeGreaterThan(25);
    for (const child of children) {
      if (child.index === true || child.path === undefined) continue;
      const address = `/settings/${child.path.replace(/:\w+/g, "x")}`;
      expect(settingsPlace(address), address).toBeDefined();
    }
    expect(settingsPlace("/settings/templates/object/dublin-core")?.page.path).toBe("templates");
    expect(settingsPlace("/settings/new-role")?.category.id).toBe("people");
    expect(settingsPlace("/settings/backups")?.category.id).toBe("system");
    expect(settingsPlace("/settings")).toBeUndefined();
  });
});

function server() {
  fakeServer({
    "GET /api/me": [200, { ...me([A1]), systemAdmin: true }],
    "GET /api/audit?limit=1": [403, { error: "not_permitted" }],
  });
}

async function list() {
  return screen.findByRole("navigation", { name: "All settings" });
}

const groups = (nav: HTMLElement) =>
  Array.from(nav.querySelectorAll("button[id]")).map((group) => group.textContent);

describe("the list of settings (T-204h)", () => {
  it("shows the groups with the page open marked, in place of the rows of tabs", async () => {
    server();
    renderAt("/settings/health");
    const nav = await list();
    expect(groups(nav)).toEqual([
      "Your account",
      "People and access",
      "All your sites",
      "Records",
      "Files and safekeeping",
      "System",
    ]);
    const health = within(nav).getByRole("link", { name: "Health" });
    expect(health.getAttribute("href")).toBe("/settings/health");
    expect(health.getAttribute("aria-current")).toBe("page");
    expect(nav.querySelectorAll('[aria-current="page"]')).toHaveLength(1);
    expect(screen.queryAllByRole("tab")).toHaveLength(0);
    // Only the open page's group is open; another opens beside it.
    expect(within(nav).queryByRole("link", { name: "Sites" })).toBeNull();
    await userEvent.click(within(nav).getByRole("button", { name: "All your sites" }));
    expect(within(nav).getByRole("link", { name: "Sites" })).toBeTruthy();
    await userEvent.click(within(nav).getByRole("button", { name: "System" }));
    expect(within(nav).queryByRole("link", { name: "Health" })).toBeNull();
    await waitFor(() => {
      expect(document.title).toBe("Health · System · System settings · Oculus");
    });
  });

  it("finds a setting by its name or its group's", async () => {
    server();
    renderAt("/settings/health");
    const nav = await list();
    const box = within(nav).getByRole("searchbox", { name: "Find a setting" });
    await userEvent.type(box, "back");
    expect(
      within(nav)
        .getAllByRole("link")
        .map((l) => l.textContent),
    ).toEqual(["Backups"]);
    await userEvent.clear(box);
    await userEvent.type(box, "your account");
    expect(
      within(nav)
        .getAllByRole("link")
        .map((l) => l.textContent),
    ).toContain("My public profile");
    await userEvent.clear(box);
    await userEvent.type(box, "zeppelin");
    expect(within(nav).getByText("No setting has that name.")).toBeTruthy();
  });

  it("marks the page an old address belongs to", async () => {
    server();
    renderAt("/settings/new-role");
    const nav = await list();
    expect(
      within(nav).getByRole("link", { name: "Custom roles" }).getAttribute("aria-current"),
    ).toBe("page");
  });

  it("shows someone who isn't a system manager only their own", async () => {
    fakeServer({
      "GET /api/me": [200, { ...me([A1]), systemAdmin: false }],
      "GET /api/audit?limit=1": [403, { error: "not_permitted" }],
    });
    renderAt("/language");
    const nav = await list();
    expect(groups(nav)).toEqual(["Your account"]);
    expect(within(nav).queryByRole("link", { name: "Backups" })).toBeNull();
  });
});
