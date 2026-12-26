// @vitest-environment jsdom
// Settings › Page text (S-619): a System settings tab that says how many
// files are read, waiting, unread and stopped (and why), how long the rest
// takes, and asks for every unread file, on one site or all. Everything is
// invented.
import { cleanup, screen, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { afterEach, describe, expect, it, vi } from "vitest";
import {
  ORG_A,
  SITE_1,
  fakeServer,
  me,
  renderAt,
  type Reply,
  type Sent,
} from "../testing.fixtures";
import { readingTime } from "./PageText";

afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
});

const SITE_2 = "33333333-3333-4333-8333-333333333333";
const site = (siteId: string, siteName: string) => ({
  siteId,
  organizationId: ORG_A,
  siteName,
  organizationName: "Invented Archive",
});
const BACKLOG = {
  read: 5,
  waiting: 2,
  unread: 400,
  notClean: 1,
  stopped: { too_large: 2 },
  stoppedFiles: [
    {
      recordId: "22222222-2222-4222-8222-222222222222",
      siteId: SITE_1,
      fileName: "map <img src=x>.tif",
      problem: "too_large",
    },
  ],
  pace: { files: 4, minutes: 5 },
};

const SETTINGS = {
  settings: { sessionIdleMinutes: 30, sessionAbsoluteMinutes: 720, deletedRecordDays: 45 },
  version: 3,
};

function server(routes: Record<string, Reply | ((s: Sent) => Reply)>) {
  return fakeServer({
    "GET /api/me": [
      200,
      { ...me([site(SITE_1, "Invented archive"), site(SITE_2, "Second site")]), systemAdmin: true },
    ],
    "GET /api/people": [403, { error: "not_permitted" }],
    "GET /api/audit?limit=1": [403, { error: "not_permitted" }],
    "GET /api/system/page-text": [200, BACKLOG],
    "GET /api/system-settings": [200, SETTINGS],
    ...routes,
  });
}

describe("Settings › Page text", () => {
  it("says how the reading stands, then asks for every unread file, stopped ones when ticked", async () => {
    const sent = server({
      "POST /api/system/page-text/read": [
        202,
        { ...BACKLOG, waiting: 404, unread: 0, stopped: {}, stoppedFiles: [], queued: 402 },
      ],
    });
    const { container } = renderAt("/settings/page-text");
    const list = await screen.findByRole("list", { name: "How far the reading has got" });
    expect(
      within(list)
        .getAllByRole("listitem")
        .map((x) => x.textContent),
    ).toEqual([
      "5 files read",
      "2 files waiting, about 5 minutes at the usual pace",
      "400 files not read yet",
      "1 file can't be read until a virus scan finds it clean",
      "2 files stopped: too large to read by machine",
    ]);
    expect(await screen.findByRole("link", { name: "Page text" })).toBeTruthy();
    // 402 files, four every five minutes: over eight hours.
    expect(screen.getByText(/This asks for 400 files\..*about 8 hours/)).toBeTruthy();
    expect(screen.getByRole("link", { name: "map <img src=x>.tif" })).toBeTruthy();
    expect(container.querySelector("img")).toBeNull();
    await userEvent.click(screen.getByRole("checkbox", { name: /stopped again/ }));
    expect(screen.getByText(/This asks for 402 files\./)).toBeTruthy();
    await userEvent.click(
      screen.getByRole("button", { name: "Read the text of every file not read yet" }),
    );
    expect(await screen.findByText(/^402 files asked for\./)).toBeTruthy();
    expect(sent.find((s) => s.method === "POST")?.body).toEqual({ stopped: true });
  });

  it("asks for one site's, and offers nothing when there is nothing", async () => {
    const sent = server({
      [`GET /api/system/page-text?site=${SITE_2}`]: [
        200,
        { ...BACKLOG, waiting: 0, unread: 0, notClean: 0, stopped: {}, stoppedFiles: [] },
      ],
    });
    renderAt("/settings/page-text");
    await userEvent.click(await screen.findByRole("button", { name: "Every site Site" }));
    await userEvent.click(await screen.findByRole("option", { name: "Second site" }));
    expect(await screen.findByText("No files waiting")).toBeTruthy();
    const button = screen.getByRole("button", { name: "Read the text of every file not read yet" });
    expect(button.hasAttribute("disabled")).toBe(true);
    expect(sent.some((s) => s.path.endsWith(`?site=${SITE_2}`))).toBe(true);
  });

  it("turns the reading off, keeping every other setting (S-1002)", async () => {
    const sent = server({
      "PUT /api/system-settings": [
        200,
        { settings: { ...SETTINGS.settings, readPageText: false }, version: 4 },
      ],
    });
    renderAt("/settings/page-text");
    const box = await screen.findByRole("checkbox", { name: /^Read the words on scanned pages/ });
    expect(box).toHaveProperty("checked", true);
    expect(screen.queryByText(/^Reading is turned off/)).toBeNull();
    await userEvent.click(box);
    await userEvent.click(screen.getByRole("button", { name: "Save" }));
    expect(await screen.findByText("Saved.")).toBeTruthy();
    expect(screen.getByText(/^Reading is turned off, so files wait/)).toBeTruthy();
    expect(
      screen.getByRole("checkbox", { name: /^Read the words on scanned pages/ }),
    ).toHaveProperty("checked", false);
    const put = sent.find((s) => s.method === "PUT");
    expect(put?.body).toEqual({ settings: { ...SETTINGS.settings, readPageText: false } });
    expect(put?.headers["if-match"]).toBe('"v3"');
  });

  it("says when the server itself has reading off (S-1002)", async () => {
    server({ "GET /api/system/page-text": [200, { ...BACKLOG, serverOff: true }] });
    renderAt("/settings/page-text");
    expect(await screen.findByText(/^Reading is turned off on the server itself/)).toBeTruthy();
  });

  it("says who may when the server refuses", async () => {
    server({ "GET /api/system/page-text": [403, { error: "not_permitted" }] });
    renderAt("/settings/page-text");
    expect(await screen.findByText("Only system managers can see this.")).toBeTruthy();
  });

  it("says a time in minutes, hours or days", () => {
    const pace = { files: 4, minutes: 1 };
    expect(readingTime(1, pace)).toBe("about 1 minute");
    expect(readingTime(4 * 120, pace)).toBe("about 2 hours");
    expect(readingTime(4 * 60 * 24 * 3, pace)).toBe("about 3 days");
  });
});
