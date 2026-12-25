// @vitest-environment jsdom
// System settings › Health's "Saved pages" (S-1004): how many are kept, the
// switch and the clear button, and nothing where no front keeps any.
import { cleanup, screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { afterEach, describe, expect, it, vi } from "vitest";
import { ORG_A, SITE_1, fakeServer, me, renderAt, type Reply } from "../testing.fixtures";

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
const CHECK = {
  feature: "files",
  label: "Files folder",
  status: "ok",
  using: "the files folder",
  detail: "Writable.",
  checkedAt: "2026-12-03T18:00:00.000Z",
  version: "1.4.0",
};
const state = (on: boolean, pages: number, serverOff = false): Reply => [
  200,
  { savedPages: { on, serverOff, pages } },
];

const server = (routes: Record<string, Reply>) =>
  fakeServer({
    "GET /api/me": [200, { ...me([A1]), systemAdmin: true }],
    "GET /api/people": [403, { error: "not_permitted" }],
    "GET /api/audit?limit=1": [403, { error: "not_permitted" }],
    "GET /api/system/health": [200, { checks: [CHECK] }],
    ...routes,
  });

describe("System settings › Health › Saved pages", () => {
  it("clears them, and turns them off and on", async () => {
    const sent = server({
      "GET /api/system/saved-pages": state(true, 12),
      "POST /api/system/saved-pages/clear": state(true, 0),
      "PUT /api/system/saved-pages": state(false, 0),
    });
    renderAt("/settings/health");
    expect(await screen.findByText("12 pages are saved now.")).toBeTruthy();
    await userEvent.click(screen.getByRole("button", { name: "Clear saved pages" }));
    expect(await screen.findByText(/^Cleared\./)).toBeTruthy();
    expect(screen.getByText("No page is saved now.")).toBeTruthy();
    await userEvent.click(screen.getByRole("button", { name: "Turn off" }));
    expect(await screen.findByRole("button", { name: "Turn on" })).toBeTruthy();
    expect(screen.queryByRole("button", { name: "Clear saved pages" })).toBeNull();
    expect(sent.find((s) => s.method === "PUT")?.body).toEqual({ on: false });
  });

  it("says when the server itself has them off", async () => {
    server({ "GET /api/system/saved-pages": state(true, 0, true) });
    renderAt("/settings/health");
    expect(await screen.findByText(/^Saved pages are turned off on the server/)).toBeTruthy();
    expect(screen.getByRole("button", { name: "Turn off" })).toHaveProperty("disabled", true);
  });

  it("is left out where no front keeps any", async () => {
    server({ "GET /api/system/saved-pages": [200, { savedPages: null }] });
    renderAt("/settings/health");
    expect(await screen.findByText("Files folder")).toBeTruthy();
    expect(screen.queryByText("Saved pages")).toBeNull();
  });
});
