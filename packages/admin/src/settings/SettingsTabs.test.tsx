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
import { SETTINGS_CATEGORIES, settingsPlace } from "./SettingsTabs";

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
  it("are five, each with four to seven pages, and every page in just one", () => {
    expect(SETTINGS_CATEGORIES.map((c) => c.label())).toEqual([
      "Sites and records",
      "People and access",
      "Public sites",
      "Files and preservation",
      "System",
    ]);
    const paths = SETTINGS_CATEGORIES.flatMap((c) => c.pages.map((p) => p.path));
    expect(new Set(paths).size).toBe(paths.length);
    for (const c of SETTINGS_CATEGORIES) {
      expect(c.pages.length).toBeGreaterThanOrEqual(4);
      expect(c.pages.length).toBeLessThanOrEqual(7);
    }
  });

  it("place every address System settings has under a tab (the old addresses unchanged)", () => {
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

describe("System settings' tabs", () => {
  it("show the page's category and its pages as tabs, the page as their panel", async () => {
    server();
    renderAt("/settings/health");
    const nav = await screen.findByRole("navigation", { name: "System settings" });
    const [categories, pages] = within(nav).getAllByRole("tablist");
    if (categories === undefined || pages === undefined) throw new Error("two rows of tabs");
    expect(categories.getAttribute("aria-label")).toBe("Kinds of setting");
    const top = within(categories).getAllByRole("tab");
    expect(top.map((tab) => tab.textContent)).toEqual([
      "Sites and records",
      "People and access",
      "Public sites",
      "Files and preservation",
      "System",
    ]);
    const system = within(categories).getByRole("tab", { name: "System" });
    expect(system.getAttribute("aria-selected")).toBe("true");
    expect(system.getAttribute("tabindex")).toBe("0");
    expect(top.filter((tab) => tab.getAttribute("tabindex") === "0")).toHaveLength(1);
    expect(within(categories).getByRole("tab", { name: "Public sites" }).getAttribute("href")).toBe(
      "/settings/publishing",
    );
    expect(pages.getAttribute("aria-label")).toBe("System");
    const health = within(pages).getByRole("tab", { name: "Health" });
    expect(health.getAttribute("aria-selected")).toBe("true");
    expect(health.getAttribute("href")).toBe("/settings/health");
    expect(
      within(pages)
        .getAllByRole("tab")
        .map((tab) => tab.textContent),
    ).toEqual([
      "Check my setup",
      "Health",
      "Problems",
      "Updates",
      "Backups",
      "Time zone",
      "Fonts for printed forms",
    ]);
    // The sub-tabs sit in the category's panel; the page in the page tab's.
    const categoryPanel = pages.closest('[role="tabpanel"]');
    expect(categoryPanel?.getAttribute("aria-labelledby")).toBe(system.id);
    const pagePanel = screen
      .getAllByRole("tabpanel")
      .find((p) => p.getAttribute("aria-labelledby") === health.id);
    expect(pagePanel).toBeDefined();
    expect(health.getAttribute("aria-controls")).toBe(pagePanel?.id);
    await waitFor(() => {
      expect(document.title).toBe("Health · System · System settings · Oculus");
    });
  });

  it("move along a row with the arrow keys, Home and End, and open a tab with Space", async () => {
    server();
    const { router } = renderAt("/settings/health");
    const nav = await screen.findByRole("navigation", { name: "System settings" });
    const [, pages] = within(nav).getAllByRole("tablist");
    if (pages === undefined) throw new Error("the page tabs");
    within(pages).getByRole("tab", { name: "Health" }).focus();
    await userEvent.keyboard("{ArrowRight}");
    expect(document.activeElement?.textContent).toBe("Problems");
    await userEvent.keyboard("{ArrowLeft}{ArrowLeft}{ArrowLeft}");
    // Round from the first to the last.
    expect(document.activeElement?.textContent).toBe("Fonts for printed forms");
    await userEvent.keyboard("{Home}");
    expect(document.activeElement?.textContent).toBe("Check my setup");
    await userEvent.keyboard("{End}");
    expect(document.activeElement?.textContent).toBe("Fonts for printed forms");
    await userEvent.keyboard("{ArrowLeft}");
    expect(document.activeElement?.textContent).toBe("Time zone");
    await userEvent.keyboard(" ");
    await waitFor(() => {
      expect(router.state.location.pathname).toBe("/settings/time-zone");
    });
    // The top row: from System to the first category, which opens its first page.
    const [categories] = within(nav).getAllByRole("tablist");
    if (categories === undefined) throw new Error("the category tabs");
    within(categories).getByRole("tab", { name: "System" }).focus();
    await userEvent.keyboard("{ArrowRight}");
    expect(document.activeElement?.textContent).toBe("Sites and records");
    await userEvent.keyboard("{Enter}");
    await waitFor(() => {
      expect(router.state.location.pathname).toBe("/settings/sites");
    });
    await waitFor(() => {
      expect(within(nav).getByRole("tab", { name: "Sites" }).getAttribute("aria-selected")).toBe(
        "true",
      );
    });
    expect(document.title).toBe("Sites · Sites and records · System settings · Oculus");
  });

  it("keep a page's own address: an old link opens the same page in its category", async () => {
    server();
    renderAt("/settings/new-role");
    const nav = await screen.findByRole("navigation", { name: "System settings" });
    expect(
      within(nav).getByRole("tab", { name: "People and access" }).getAttribute("aria-selected"),
    ).toBe("true");
    expect(
      within(nav).getByRole("tab", { name: "Custom roles" }).getAttribute("aria-selected"),
    ).toBe("true");
  });
});
