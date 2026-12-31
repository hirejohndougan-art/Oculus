// @vitest-environment jsdom
// The page of every notification (T-202c): groups that open and shut,
// filters, search, several at once, undo, and the person's own choices.
import { cleanup, screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { afterEach, describe, expect, it, vi } from "vitest";
import type { StaffNotification } from "@oculus/core/notifications";
import { ORG_A, SITE_1, SITE_2, fakeServer, me, renderAt } from "../testing.fixtures";
import { ALERT, LOAN, SECOND_SITE, listOf, note } from "./fixtures.fixtures";
import { PAGE } from "./Page";

afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
});

const SITES = [
  [SITE_1, "Invented archive site"],
  [SITE_2, "Invented second site"],
].map(([siteId = "", siteName = ""]) => ({
  siteId,
  siteName,
  organizationId: ORG_A,
  organizationName: "Invented Archive",
}));
const CLEARED = note({
  key: "loan_overdue:l2",
  kind: "loan_overdue",
  group: "due",
  name: "LO-2026-009",
  on: "2026-11-01",
  cleared: true,
  read: true,
});
const SNOOZED = note({
  key: "loan_overdue:l3",
  kind: "loan_overdue",
  group: "due",
  name: "LO-2026-010",
  on: "2026-11-02",
  snoozedUntil: "2026-12-30T14:00:00.000Z",
});

function open(notifications: readonly StaffNotification[], path = "/notifications") {
  let muted: string[] = [];
  const sent = fakeServer({
    "GET /api/me": [200, me(SITES)],
    "GET /api/notifications/count": [200, { unread: 1, urgent: [] }],
    "GET /api/notifications": () => [200, listOf(notifications, muted)],
    "POST /api/notifications/changes": [200, { undo: [{ key: "was" }] }],
    "PUT /api/notifications/choices": (request) => {
      ({ muted } = request.body as { muted: string[] });
      return [200, { muted }];
    },
  });
  renderAt(path);
  return { sent, changes: () => sent.filter((r) => r.path === "/api/notifications/changes") };
}
const main = () => within(screen.getByRole("main"));
const rows = () =>
  main()
    .queryAllByRole("listitem")
    .filter((r) => r.querySelector("a") !== null);

describe("the notifications page", () => {
  it("is where View all goes, and shows its groups open, then shut", async () => {
    open([ALERT, note(), SECOND_SITE, LOAN, CLEARED, SNOOZED], `/sites/${SITE_1}`);
    await userEvent.click(await screen.findByRole("button", { name: /^Notifications/ }));
    await userEvent.click(await screen.findByRole("link", { name: "View all" }));
    await screen.findByRole("heading", { level: 1, name: "Notifications" });
    const review = await screen.findByRole("button", { name: /^Needs your review/ });
    expect(review.getAttribute("aria-expanded")).toBe("true");
    expect(main().getAllByRole("link", { name: /3 new messages|1 new message/ })).toHaveLength(2);
    expect(main().queryByRole("link", { name: /LO-2026-009|LO-2026-010/ })).toBeNull();
    await userEvent.click(review);
    expect(review.getAttribute("aria-expanded")).toBe("false");
    expect(main().queryByRole("link", { name: /3 new messages/ })).toBeNull();
  });

  it("filters by what it is, group and site, and searches the words", async () => {
    open([ALERT, note(), SECOND_SITE, LOAN, CLEARED, SNOOZED]);
    const show = await screen.findByLabelText("Show");
    await screen.findByRole("link", { name: /LO-2026-003/ });
    await userEvent.selectOptions(show, "Dismissed");
    expect(main().getByRole("link", { name: /LO-2026-009/ })).toBeTruthy();
    expect(main().getByRole("button", { name: /^Bring back: Loan LO-2026-009/ })).toBeTruthy();
    await userEvent.selectOptions(show, "Snoozed");
    expect(main().getByText(/Snoozed until/)).toBeTruthy();
    await userEvent.selectOptions(show, "Unread");
    expect(main().queryByRole("link", { name: /LO-2026-003/ })).toBeNull();
    await userEvent.selectOptions(show, "In the bell now");
    await userEvent.selectOptions(screen.getByLabelText("Group"), "Needs your review");
    expect(rows()).toHaveLength(2);
    await userEvent.selectOptions(main().getByLabelText("Site"), "Invented second site");
    expect(rows()).toHaveLength(1);
    await userEvent.type(screen.getByLabelText("Search"), "loan");
    expect(main().getByText("No notifications match.")).toBeTruthy();
    await userEvent.selectOptions(main().getByLabelText("Site"), "Every site");
    await userEvent.selectOptions(screen.getByLabelText("Group"), "Every group");
    expect(rows()).toHaveLength(1);
  });

  it("opens on the group its address names", async () => {
    open([note(), LOAN], "/notifications?group=due");
    await screen.findByRole("link", { name: /LO-2026-003/ });
    expect(rows()).toHaveLength(1);
  });

  it("dismisses all that is selected, an urgent one too, and undoes it", async () => {
    const { changes } = open([ALERT, note(), LOAN]);
    await userEvent.click(await screen.findByLabelText("Select all shown"));
    expect(screen.getByText("3 selected")).toBeTruthy();
    expect(screen.getByText(/^Dismissing an urgent one doesn't fix it/)).toBeTruthy();
    await userEvent.click(main().getByRole("button", { name: "Dismiss" }));
    await screen.findByText("3 dismissed.");
    expect(changes()[0]?.body).toEqual({
      action: "clear",
      items: [
        { key: "sign_in_alert:own", level: 10 },
        { key: `public_submissions:${SITE_1}`, level: 10 },
        { key: "loan_overdue:l1", level: 10 },
      ],
    });
    expect(screen.getByText("None selected")).toBeTruthy();
    await userEvent.click(main().getByRole("button", { name: "Undo" }));
    await screen.findByText("Put back as it was.");
    expect(changes()[1]?.body).toEqual({ action: "undo", undo: [{ key: "was" }] });
  });

  it("snoozes and brings back what is selected, only what is on the screen", async () => {
    const { changes } = open([note(), LOAN, CLEARED]);
    await userEvent.click(await screen.findByLabelText(/^Select: Loan LO-2026-003/));
    await userEvent.click(screen.getByLabelText(/^Select: 3 new messages/));
    // Filtered out of sight: it isn't touched.
    await userEvent.selectOptions(screen.getByLabelText("Group"), "Due and overdue");
    expect(screen.getByText("1 selected")).toBeTruthy();
    await userEvent.click(main().getByRole("button", { name: "Snooze" }));
    await userEvent.click(main().getByRole("button", { name: /^Next week/ }));
    await waitFor(() => {
      expect(changes()[0]?.body).toMatchObject({
        action: "snooze",
        until: "next_week",
        items: [{ key: "loan_overdue:l1" }],
      });
    });
    await userEvent.selectOptions(screen.getByLabelText("Show"), "Dismissed");
    await userEvent.click(screen.getByLabelText(/^Select: Loan LO-2026-009/));
    await userEvent.click(main().getByRole("button", { name: "Bring back" }));
    await waitFor(() => {
      expect(changes()[1]?.body).toMatchObject({
        action: "restore",
        items: [{ key: "loan_overdue:l2" }],
      });
    });
  });

  it("keeps what is ticked when it can't be done, and reads the list again (S-2005)", async () => {
    const { sent } = open([note(), SECOND_SITE]);
    const answer = globalThis.fetch;
    let down = true;
    vi.stubGlobal("fetch", (input: string, init: RequestInit = {}) =>
      down && input === "/api/notifications/changes"
        ? Promise.reject(new TypeError("down"))
        : answer(input, init),
    );
    await userEvent.click(await screen.findByRole("checkbox", { name: /Select all/ }));
    // The first is the one for all that is ticked.
    const clear = async () => {
      const [all] = main().getAllByRole("button", { name: "Dismiss" });
      if (all === undefined) throw new Error("no Clear");
      await userEvent.click(all);
    };
    const reads = () => sent.filter((r) => r.path === "/api/notifications").length;
    const before = reads();
    await clear();
    // A part of it may have been done.
    await waitFor(() => {
      expect(reads()).toBe(before + 1);
    });
    expect(await screen.findByText("2 selected")).toBeTruthy();
    down = false;
    await clear();
    expect(await screen.findByText("None selected")).toBeTruthy();
    // An undo that fails can be asked for again.
    down = true;
    await userEvent.click(await main().findByRole("button", { name: "Undo" }));
    await waitFor(() => {
      expect(reads()).toBe(before + 3);
    });
    expect(main().getByRole("button", { name: "Undo" })).toBeTruthy();
  });

  it("shows a long group a part at a time", async () => {
    open(
      Array.from({ length: PAGE + 7 }, (_, i) =>
        note({ ...LOAN, key: `loan_overdue:x${String(i)}`, name: `X-${String(i)}` }),
      ),
    );
    const more = await screen.findByRole("button", { name: "Show more (7 left)" });
    expect(rows()).toHaveLength(PAGE);
    await userEvent.click(more);
    expect(rows()).toHaveLength(PAGE + 7);
  });

  it("turns a group off and on for this person", async () => {
    const { sent } = open([note()]);
    const box = await screen.findByLabelText("Due and overdue");
    expect(box).toHaveProperty("checked", true);
    await userEvent.click(box);
    await screen.findByText("Saved.");
    expect(sent.find((r) => r.path === "/api/notifications/choices")?.body).toEqual({
      muted: ["due"],
    });
    await waitFor(() => {
      expect(screen.getByLabelText("Due and overdue")).toHaveProperty("checked", false);
    });
    await userEvent.click(screen.getByLabelText("Due and overdue"));
    await waitFor(() => {
      expect(sent.filter((r) => r.path === "/api/notifications/choices").at(-1)?.body).toEqual({
        muted: [],
      });
    });
  });

  it("says when the list can't be read, and when a part of it is missing", async () => {
    fakeServer({
      "GET /api/me": [200, me(SITES)],
      "GET /api/notifications": [200, { ...listOf([]), missing: ["due"] }],
    });
    renderAt("/notifications");
    await screen.findByText(/some may be missing: Due and overdue/);
    cleanup();
    fakeServer({
      "GET /api/me": [200, me(SITES)],
      "GET /api/notifications": [403, { error: "not_permitted" }],
    });
    renderAt("/notifications");
    await screen.findByRole("alert");
  });
});
