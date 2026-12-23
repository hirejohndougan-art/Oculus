// @vitest-environment jsdom
// Settings › Preservation settings (S-597, D-784): the schedule saved with
// the version it read, the cron lines with whether each runs, where copies
// go, and the formats' classes, on one page. Everything is invented.
import { cleanup, fireEvent, screen, within } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";
import { ORG_A, SITE_1, fakeServer, me, renderAt } from "../testing.fixtures";

afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
});

const A1 = {
  siteId: SITE_1,
  organizationId: ORG_A,
  siteName: "Invented archive site",
  organizationName: "Invented Archive",
  publicOrigin: "https://invented.example.org",
};
const LINE = "cd ~/oculus-app && node invented-line";
const VIEW = {
  schedule: { fixityDays: 90, backfillPace: "normal", copyPace: "normal", version: 0 },
  jobs: {
    mode: "cron",
    lines: [
      {
        id: "jobs",
        line: LINE,
        everyMinutes: 5,
        state: "ok",
        lastAt: "2026-12-23T12:00:00.000Z",
      },
      { id: "updates", line: "bash invented", everyMinutes: 5, state: "never", lastAt: null },
    ],
  },
  secondLocation: false,
  offsite: { enabled: true, problem: null },
};
const PATH = "/api/system/preservation/settings";

function server(
  view: Parameters<typeof fakeServer>[0][string],
  extra: Parameters<typeof fakeServer>[0] = {},
) {
  return fakeServer({
    "GET /api/me": [200, { ...me([A1]), systemAdmin: true }],
    "GET /api/people": [403, { error: "not_permitted" }],
    "GET /api/audit?limit=1": [403, { error: "not_permitted" }],
    [`GET ${PATH}`]: view,
    "GET /api/system/preservation/formats/registry": [200, { formats: [], programs: {} }],
    ...extra,
  });
}

describe("Settings › Preservation settings", () => {
  it("shows the cron lines and whether each runs, where copies go and the formats", async () => {
    server([200, VIEW]);
    renderAt("/settings/preservation-settings");
    const jobs = await screen.findByRole("region", { name: "The background job" });
    expect(within(jobs).getByText(LINE)).toBeTruthy();
    expect(within(jobs).getByText(/Running\. It last started/)).toBeTruthy();
    expect(within(jobs).getByText("It has never run. Add the line below.")).toBeTruthy();
    expect(within(jobs).getByText(/Site Tools › Devs › Cron Jobs/)).toBeTruthy();
    const places = screen.getByRole("region", { name: "Where copies are kept" });
    expect(within(places).getByText(/no second storage location/)).toBeTruthy();
    expect(within(places).getByText(/Off-site copies are on\./)).toBeTruthy();
    expect(within(places).getByRole("link", { name: "Off-site copies" }).getAttribute("href")).toBe(
      "/settings/offsite",
    );
    expect(await screen.findByRole("heading", { name: "What each format counts as" })).toBeTruthy();
  });

  it("saves the schedule with the version it read, and says so", async () => {
    let schedule = VIEW.schedule;
    const sent = server(() => [200, { ...VIEW, schedule }], {
      [`PUT ${PATH}`]: () => {
        schedule = { ...schedule, fixityDays: 60, version: 1 };
        return [200, schedule];
      },
    });
    renderAt("/settings/preservation-settings");
    const days = await screen.findByLabelText<HTMLInputElement>(/Check every stored file/);
    fireEvent.change(days, { target: { value: "10" } });
    fireEvent.submit(screen.getByRole("form", { name: "Schedule" }));
    expect(await screen.findByText("Enter a whole number of days from 30 to 365.")).toBeTruthy();
    expect(sent.some((r) => r.method === "PUT")).toBe(false);
    fireEvent.change(days, { target: { value: "60" } });
    fireEvent.submit(screen.getByRole("form", { name: "Schedule" }));
    expect(await screen.findByText(/Saved\. The next run/)).toBeTruthy();
    expect(sent.find((r) => r.method === "PUT")?.body).toEqual({
      fixityDays: 60,
      backfillPace: "normal",
      copyPace: "normal",
      version: 0,
    });
  });

  it("asks for nothing from the host of a server that stays running", async () => {
    server([200, { ...VIEW, jobs: { mode: "running", lines: [] } }]);
    renderAt("/settings/preservation-settings");
    expect(await screen.findByText(/Your host needs no cron lines/)).toBeTruthy();
  });

  it("tells people who aren't system managers in plain words", async () => {
    server([403, { error: "not_permitted" }]);
    renderAt("/settings/preservation-settings");
    expect(
      await screen.findByText("Only system managers can see preservation settings."),
    ).toBeTruthy();
  });
});
