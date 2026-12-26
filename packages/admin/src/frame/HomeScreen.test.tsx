// @vitest-environment jsdom
// A site's home (T-204f): the bell's things that need the person, put off
// from here; what they left unfinished; what changed last; nothing the server
// refuses.
import { cleanup, screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { afterEach, describe, expect, it, vi } from "vitest";
import type { StaffNotification } from "@oculus/core/notifications";
import { ALERT, LOAN, SECOND_SITE, listOf } from "../notifications/fixtures.fixtures";
import { ORG_A, SITE_1, fakeServer, me, renderAt } from "../testing.fixtures";

afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
  window.localStorage.clear();
});

const SITE = {
  siteId: SITE_1,
  organizationId: ORG_A,
  siteName: "Invented archive site",
  organizationName: "Invented Archive",
};
const ID = "00000000-0000-4000-8000-0000000000c1";
const record = (n: number, state = "published") => ({
  recordId: ID.replace(/1$/, String(n)),
  title: `Invented <b>thing</b> ${String(n)}`,
  kind: "agent",
  recordTypeKey: null,
  siteId: SITE_1,
  state,
  version: 1,
  updatedAt: "2026-12-20T10:00:00.000Z",
});

function open(
  notifications: readonly StaffNotification[],
  records: readonly unknown[] = [],
  drafts: readonly unknown[] = [],
) {
  const sent = fakeServer({
    "GET /api/me": [200, me([SITE])],
    "GET /api/notifications/count": [200, { unread: 0, urgent: [] }],
    "GET /api/notifications": [200, listOf(notifications)],
    "POST /api/notifications/changes": [200, { undo: [{ key: "was" }] }],
    "GET /api/records?limit=25": [200, { records, next: null }],
    "GET /api/records?state=draft&limit=25": [200, { records: drafts, next: null }],
    "GET /api/wizard-drafts": [
      200,
      {
        drafts:
          drafts.length === 0
            ? []
            : [
                {
                  id: "d1",
                  wizard: "add-donation",
                  label: "Invented trunk",
                  version: 1,
                  createdAt: "2026-12-20T10:00:00.000Z",
                  updatedAt: "2026-12-20T10:00:00.000Z",
                },
              ],
      },
    ],
  });
  return { sent, ...renderAt("/") };
}

describe("a site's home", () => {
  it("is where signing in leads, with this site's things that need the person", async () => {
    const { router } = open([LOAN, ALERT, SECOND_SITE]);
    const heading = await screen.findByRole("heading", { level: 1, name: "What needs you today" });
    expect(router.state.location.pathname).toBe(`/sites/${SITE_1}/home`);
    const part = heading.closest("section");
    if (part === null) throw new Error("the section");
    // One of the three: another is the second site's, and the urgent one is
    // in the frame's own note above.
    await waitFor(() => {
      expect(
        within(part)
          .getAllByRole("link")
          .map((l) => l.getAttribute("href")),
      ).toEqual([LOAN.link]);
    });
    const nav = screen.getByRole("navigation", { name: "Oculus" });
    expect(within(nav).getByRole("link", { name: "Home" }).getAttribute("href")).toBe(
      `/sites/${SITE_1}/home`,
    );
  });

  it("puts one off until tomorrow, and brings it back", async () => {
    const { sent } = open([LOAN]);
    await userEvent.click(await screen.findByRole("button", { name: /^Not today: / }));
    await waitFor(() => {
      expect(sent.find((s) => s.method === "POST")?.body).toMatchObject({
        action: "snooze",
        until: "tomorrow",
        items: [{ key: LOAN.key }],
      });
    });
    await userEvent.click(await screen.findByRole("button", { name: "Undo" }));
    await waitFor(() => {
      expect(sent.filter((s) => s.method === "POST").at(-1)?.body).toMatchObject({
        action: "undo",
      });
    });
  });

  it("shows unfinished forms, drafts and the last four changed, titles as text", async () => {
    const all = [1, 2, 3, 4, 5].map((n) => record(n));
    const { container } = open([], all, [record(6, "draft")]);
    expect(await screen.findByText("Nothing needs you right now.")).toBeTruthy();
    const unfinished = await screen.findByRole("region", { name: "Finish what you started" });
    expect(within(unfinished).getByRole("link", { name: /Invented trunk/ })).toBeTruthy();
    expect(
      await within(unfinished).findByRole("link", { name: "Invented <b>thing</b> 6" }),
    ).toBeTruthy();
    const recent = screen.getByRole("region", { name: "Changed last" });
    expect(within(recent).getAllByRole("listitem")).toHaveLength(4);
    expect(container.querySelector("b")).toBeNull();
  });

  it("says there is nothing else when only something urgent is open", async () => {
    open([ALERT]);
    expect(await screen.findByText("Nothing else needs you right now.")).toBeTruthy();
  });

  it("leaves out what there is none of", async () => {
    open([]);
    expect(await screen.findByText("Nothing needs you right now.")).toBeTruthy();
    expect(screen.queryByRole("region", { name: "Finish what you started" })).toBeNull();
  });
});
