// @vitest-environment jsdom
// The notification bell and its panel (T-202b): there for everyone, its
// count in words, the list read only when it is opened; groups, links,
// snooze, clear, mark read and undo; Escape and the focus coming back.
import { act, cleanup, screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { afterEach, describe, expect, it, vi } from "vitest";
import type { StaffNotification } from "@oculus/core/notifications";
import { ORG_A, SITE_1, SITE_2, fakeServer, me, renderAt } from "../testing.fixtures";
import { ALERT, LOAN, SECOND_SITE, listOf, note } from "./fixtures.fixtures";

afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
});

const site = (siteId: string, siteName: string) => ({
  siteId,
  organizationId: ORG_A,
  siteName,
  organizationName: "Invented Archive",
});
const SITES = [site(SITE_1, "Invented archive site"), site(SITE_2, "Invented second site")];

/** A server that keeps these notifications and does what it is asked. */
function server(start: readonly StaffNotification[]) {
  let now = [...start];
  let before = now;
  return fakeServer({
    "GET /api/me": [200, me(SITES)],
    "GET /api/notifications/count": () => {
      const { unread, urgent } = listOf(now);
      return [200, { unread, urgent }];
    },
    "GET /api/notifications": () => [200, listOf(now)],
    "POST /api/notifications/changes": (request) => {
      const body = request.body as { action: string; items?: { key: string }[] };
      if (body.action === "undo") now = before;
      else {
        before = now;
        const keys = (body.items ?? []).map((i) => i.key);
        now = now.map((n) =>
          !keys.includes(n.key)
            ? n
            : body.action === "read"
              ? { ...n, read: true }
              : body.action === "clear"
                ? { ...n, cleared: true, read: true }
                : { ...n, snoozedUntil: "2026-12-30T14:00:00.000Z" },
        );
      }
      return [200, { undo: [{ key: "k" }] }];
    },
  });
}

async function openBell() {
  await userEvent.click(await screen.findByRole("button", { name: /^Notifications/ }));
  const panel = await screen.findByRole("dialog", { name: "Notifications" });
  await within(panel).findByRole("button", { name: "Mark all read" });
  return panel;
}

describe("the bell", () => {
  it("is there without a settings cog, says its count in words, and reads the list only when opened", async () => {
    const sent = server([note(), LOAN]);
    renderAt(`/sites/${SITE_1}`);
    const bell = await screen.findByRole("button", { name: "Notifications, 1 unread" });
    expect(screen.queryByRole("link", { name: "Settings" })).toBeNull();
    const asked = (path: string) => sent.filter((r) => r.path === path);
    expect(asked("/api/notifications/count")).toHaveLength(1);
    expect(asked("/api/notifications/count")[0]?.headers["x-oculus-background"]).toBe("1");
    expect(asked("/api/notifications")).toHaveLength(0);
    await userEvent.click(bell);
    await screen.findByText(/3 new messages from the public site's forms/);
    expect(asked("/api/notifications")).toHaveLength(1);
  });

  it("says so when there is nothing", async () => {
    server([]);
    renderAt(`/sites/${SITE_1}`);
    await screen.findByRole("button", { name: "Notifications, none unread" });
    const panel = await openBell();
    await within(panel).findByText("Nothing needs you right now.");
    expect(within(panel).getByRole("button", { name: "Mark all read" })).toHaveProperty(
      "disabled",
      true,
    );
  });

  it("shows each group with its links, sites and times, and an urgent one's own way to dismiss it", async () => {
    server([ALERT, note(), SECOND_SITE, LOAN]);
    renderAt(`/sites/${SITE_1}`);
    const panel = await openBell();
    const review = await within(panel).findByRole("region", { name: "Needs your review" });
    // The group with something urgent comes first.
    expect(within(panel).getAllByRole("heading", { level: 3 })[0]?.textContent).toBe("Security");
    expect(within(review).getAllByRole("listitem")).toHaveLength(2);
    expect(within(review).getByText(/Invented second site/)).toBeTruthy();
    const link = within(panel).getByRole("link", { name: /Loan LO-2026-003 is overdue/ });
    expect(link.getAttribute("href")).toBe("/loans/l1");
    expect(link.textContent).toContain("Dec 1, 2026");
    const security = within(panel).getByRole("region", { name: "Security" });
    expect(within(security).queryByRole("button", { name: /^Dismiss: / })).toBeNull();
    expect(within(security).getByRole("button", { name: /^That was me/ })).toBeTruthy();
    expect(within(security).getByRole("button", { name: /^Snooze/ })).toBeTruthy();
  });

  it("dismisses one, takes it back with Undo, and dismisses a whole group", async () => {
    const sent = server([note(), SECOND_SITE, LOAN]);
    renderAt(`/sites/${SITE_1}`);
    const panel = await openBell();
    await userEvent.click(
      await within(panel).findByRole("button", { name: /^Dismiss: Loan LO-2026-003/ }),
    );
    await waitFor(() => {
      expect(within(panel).queryByRole("region", { name: "Due and overdue" })).toBeNull();
    });
    expect(within(panel).getByRole("status").textContent).toContain("Dismissed.");
    // The button went with its row: the keyboard is still in the panel.
    expect(panel.contains(document.activeElement)).toBe(true);
    await userEvent.click(within(panel).getByRole("button", { name: "Undo" }));
    await within(panel).findByRole("region", { name: "Due and overdue" });
    await userEvent.click(
      within(panel).getByRole("button", { name: "Dismiss group: Needs your review" }),
    );
    await screen.findByRole("button", { name: "Notifications, none unread", hidden: true });
    const last = sent.filter((r) => r.path === "/api/notifications/changes").at(-1);
    expect(last?.body).toEqual({
      action: "clear",
      items: [
        { key: `public_submissions:${SITE_1}`, level: 10 },
        { key: `public_submissions:${SITE_2}`, level: 10 },
      ],
    });
  });

  it("snoozes until a choice or a day, in the browser's time zone", async () => {
    const sent = server([note(), LOAN]);
    renderAt(`/sites/${SITE_1}`);
    const panel = await openBell();
    const loan = () => within(panel).findByRole("button", { name: /^Snooze: Loan/ });
    await userEvent.click(await loan());
    // Escape shuts the choices, not the panel, and goes back to Snooze.
    within(panel)
      .getByRole("button", { name: /^Tomorrow/ })
      .focus();
    await userEvent.keyboard("{Escape}");
    expect(within(panel).queryByRole("button", { name: /^Tomorrow/ })).toBeNull();
    expect(document.activeElement).toBe(await loan());
    await userEvent.click(await loan());
    await userEvent.click(within(panel).getByRole("button", { name: /^Tomorrow/ }));
    await waitFor(() => {
      expect(within(panel).queryByRole("region", { name: "Due and overdue" })).toBeNull();
    });
    expect(sent.filter((r) => r.path === "/api/notifications/changes").at(-1)?.body).toEqual({
      action: "snooze",
      items: [{ key: "loan_overdue:l1", level: 10 }],
      until: "tomorrow",
      timeZone: Intl.DateTimeFormat().resolvedOptions().timeZone,
    });
    await userEvent.click(within(panel).getByRole("button", { name: /^Snooze: / }));
    const choices = within(panel).getByRole("group", { name: "Snooze until" });
    const set = within(choices).getByRole("button", { name: "Snooze" });
    expect(set).toHaveProperty("disabled", true);
    const day = new Date(Date.now() + 9 * 86_400_000).toISOString().slice(0, 10);
    await userEvent.type(within(choices).getByLabelText("Pick a date"), day);
    await userEvent.click(set);
    await waitFor(() => {
      expect(
        sent.filter((r) => r.path === "/api/notifications/changes").at(-1)?.body,
      ).toMatchObject({ until: day });
    });
  });

  it("closes on Escape with the focus back on the bell, and when a link is followed", async () => {
    const sent = server([note(), LOAN]);
    const { router } = renderAt(`/sites/${SITE_1}`);
    await openBell();
    await userEvent.keyboard("{Escape}");
    await waitFor(() => {
      expect(screen.queryByRole("dialog")).toBeNull();
    });
    await waitFor(() => {
      expect(document.activeElement).toBe(
        screen.getByRole("button", { name: "Notifications, 1 unread" }),
      );
    });
    const panel = await openBell();
    await userEvent.click(await within(panel).findByRole("link", { name: /3 new messages/ }));
    expect(router.state.location.pathname).toBe(`/sites/${SITE_1}/submissions`);
    await waitFor(() => {
      expect(screen.queryByRole("dialog")).toBeNull();
    });
    // Following it reads it.
    await screen.findByRole("button", { name: "Notifications, none unread" });
    expect(sent.some((r) => (r.body as { action?: string } | undefined)?.action === "read")).toBe(
      true,
    );
  });

  it("pulses for what is new, red on every screen for what is urgent, until it is opened (S-3400)", async () => {
    server([note(), LOAN]);
    const first = renderAt(`/sites/${SITE_1}`);
    await screen.findByRole("button", { name: "Notifications, 1 unread" });
    const ring = await screen.findByTestId("bell-pulse");
    expect(ring.dataset.urgent).toBe("false");
    // Only once for what isn't urgent: another screen doesn't start it again.
    await act(() => first.router.navigate("/notifications"));
    expect(screen.getByTestId("bell-pulse")).toBe(ring);
    cleanup();

    // Read or not, an urgent one is on the bell until it is dealt with.
    server([{ ...ALERT, read: true }]);
    const { router } = renderAt(`/sites/${SITE_1}`);
    const bell = await screen.findByRole("button", {
      name: "Notifications, none unread, 1 urgent",
    });
    expect(bell.textContent).toBe("!");
    const red = await screen.findByTestId("bell-pulse");
    expect(red.dataset.urgent).toBe("true");
    await act(() => router.navigate("/notifications"));
    expect(screen.getByTestId("bell-pulse")).not.toBe(red);
    await openBell();
    expect(screen.queryByTestId("bell-pulse")).toBeNull();
    await userEvent.keyboard("{Escape}");
    await act(() => router.navigate(`/sites/${SITE_1}`));
    expect(screen.queryByTestId("bell-pulse")).toBeNull();
  });

  it("doesn't pulse when there is nothing", async () => {
    server([{ ...LOAN, read: true }]);
    renderAt(`/sites/${SITE_1}`);
    await screen.findByRole("button", { name: "Notifications, none unread" });
    expect(screen.queryByTestId("bell-pulse")).toBeNull();
  });

  it("marks everything read, and says when that failed", async () => {
    server([note(), ALERT]);
    renderAt(`/sites/${SITE_1}`);
    const panel = await openBell();
    await within(panel).findByRole("region", { name: "Security" });
    await userEvent.click(within(panel).getByRole("button", { name: "Mark all read" }));
    await within(panel).findByText("2 marked read.");
    cleanup();
    fakeServer({
      "GET /api/me": [200, me(SITES)],
      "GET /api/notifications/count": [200, { unread: 1, urgent: [] }],
      "GET /api/notifications": [200, listOf([note()])],
      "POST /api/notifications/changes": [503, { error: "unavailable" }],
    });
    renderAt(`/sites/${SITE_1}`);
    const again = await openBell();
    await userEvent.click(await within(again).findByRole("button", { name: "Mark all read" }));
    await waitFor(() => {
      expect(within(again).getByRole("status").textContent).not.toBe("");
    });
    expect(within(again).getByText(/3 new messages/)).toBeTruthy();
  });

  it("still shows a bell when its count can't be read", async () => {
    fakeServer({ "GET /api/me": [200, me(SITES)] });
    renderAt(`/sites/${SITE_1}`);
    await screen.findByRole("button", { name: "Notifications" });
  });
});
