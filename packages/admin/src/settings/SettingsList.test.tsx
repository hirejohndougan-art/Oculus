// @vitest-environment jsdom
// Settings as two rows of tabs (S-3080): every page in exactly one group,
// every old address still opening its page, only what the person may open,
// and the group and page in the browser's title.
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
  it("are the six of the system, every page in just one", () => {
    expect(SETTINGS_CATEGORIES.map((c) => c.label())).toEqual([
      "People and access",
      "All your sites",
      "Records",
      "Files and safekeeping",
      "Updates",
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

function server(update: unknown = { gitUpdates: { state: "up_to_date" } }) {
  fakeServer({
    "GET /api/system/update": [200, update],
    "GET /api/me": [200, { ...me([A1]), systemAdmin: true }],
    "GET /api/audit?limit=1": [403, { error: "not_permitted" }],
  });
}

async function list() {
  return screen.findByRole("navigation", { name: "All settings" });
}

const row = (nav: HTMLElement, name: "groups" | "pages") =>
  Array.from(nav.querySelectorAll(`[data-${name}] a`)).map((tab) => tab.textContent);

describe("settings' tabs (S-3080)", () => {
  it("shows a row of groups and the open group's pages under it, each marked", async () => {
    server();
    renderAt("/settings/health");
    const nav = await list();
    expect(row(nav, "groups")).toEqual([
      "Updates",
      "Your account",
      "People and access",
      "All your sites",
      "Records",
      "Files and safekeeping",
      "System",
    ]);
    expect(row(nav, "pages")).toContain("Backups");
    expect(row(nav, "pages")).not.toContain("Sites");
    expect(
      Array.from(nav.querySelectorAll("[aria-current]")).map((tab) => tab.textContent),
    ).toEqual(["System", "Health"]);
    await waitFor(() => {
      expect(document.title).toBe("Health · System · System settings · Oculus");
    });
  });

  it("has Updates in the first row, with a mark when one is ready (S-3640)", async () => {
    server({ gitUpdates: { state: "held" } });
    renderAt("/settings/health");
    const nav = await list();
    const tab = await within(nav).findByRole("link", { name: "Updates (an update is ready)" });
    expect(tab.getAttribute("href")).toBe("/settings/updates");
    expect(row(nav, "pages")).not.toContain("Updates");
  });

  it("opens a group's first page from its tab", async () => {
    server();
    const { router } = renderAt("/settings/health");
    await userEvent.click(within(await list()).getByRole("link", { name: "Records" }));
    await waitFor(() => {
      expect(router.state.location.pathname).toBe("/settings/templates");
    });
    expect(row(await list(), "pages")).toContain("Record types");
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
    expect(row(nav, "groups")).toEqual(["Your account"]);
    expect(within(nav).queryByRole("link", { name: "Backups" })).toBeNull();
  });
});
