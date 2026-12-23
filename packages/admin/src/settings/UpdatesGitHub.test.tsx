// @vitest-environment jsdom
// Updates from GitHub in the admin (T-106c, D-207 to D-209): the notice
// above every screen for system managers only, its release notes as plain
// text (HTML in them stays text), hiding it for that version; the Updates
// tab's GitHub section (the last check, "Check now", "Download and check")
// and automatic updates, saved only after the password and a code again.
import { cleanup, screen, waitFor } from "@testing-library/react";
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

const HOSTILE = "Fixes. <img src=x onerror=alert(1)><script>alert(2)</script>";

const NOTICE = {
  version: "0.2.0",
  builtAt: "2026-11-24T12:00:00.000Z",
  publishedAt: "2026-11-30T12:00:00.000Z",
  notes: HOSTILE,
  changesDatabase: true,
  downloaded: false,
  automatic: null,
};

const BASE = {
  configured: true,
  runningVersion: "0.1.0",
  runningFromCurrent: true,
  startCommand: "node /srv/oculus/current/packages/api/dist/admin-cli.js",
  restart: "none",
  backups: true,
  migrationsFromWeb: false,
  partBytes: 4,
  maxPackageBytes: 1000,
  upload: null,
  pending: null,
  job: null,
  restartNeeded: false,
  rollback: null,
  history: [],
  github: {
    source: "hirejohndougan-art/Oculus",
    intervalHours: 24,
    prereleases: false,
    runningVersion: "0.1.0",
    lastCheckedAt: "2026-12-01T08:00:00.000Z",
    lastError: null,
    checking: false,
    available: {
      version: "0.2.0",
      builtAt: "2026-11-24T12:00:00.000Z",
      notes: HOSTILE,
      publishedAt: null,
      changesDatabase: false,
    },
  },
  automatic: {
    enabled: false,
    windowStart: 2,
    windowEnd: 5,
    timeZone: "America/Chicago",
    changedAt: null,
    last: null,
  },
};

function server(
  systemAdmin: boolean,
  extra: Record<string, Reply | ((s: Sent) => Reply)> = {},
): Sent[] {
  return fakeServer({
    "GET /api/me": [200, { ...me([A1]), systemAdmin }],
    "GET /api/people": [403, { error: "not_permitted" }],
    "GET /api/audit?limit=1": [403, { error: "not_permitted" }],
    "GET /api/system/update/notice": [200, { notice: NOTICE }],
    "GET /api/system/update": [200, BASE],
    ...extra,
  });
}

describe("the update notice", () => {
  it("shows a system manager the newer release, its notes as plain text", async () => {
    server(true);
    renderAt(`/sites/${SITE_1}`);
    expect(await screen.findByRole("heading", { name: "Oculus 0.2.0 is available." })).toBeTruthy();
    expect(screen.getByText(HOSTILE)).toBeTruthy();
    expect(document.querySelector("img")).toBeNull();
    expect(document.querySelector("main script")).toBeNull();
    expect(
      screen.getByText(/It changes the database, so it is never installed automatically/),
    ).toBeTruthy();
    expect(screen.getByRole("link", { name: "Go to Updates" }).getAttribute("href")).toBe(
      "/settings/updates",
    );
  });

  it("is never asked for by anyone else", async () => {
    const sent = server(false);
    renderAt(`/sites/${SITE_1}`);
    await screen.findByRole("main");
    await new Promise((done) => setTimeout(done, 50));
    expect(sent.some((s) => s.path === "/api/system/update/notice")).toBe(false);
    expect(screen.queryByText(/is available/)).toBeNull();
  });

  it("says above every screen that the update job has stopped, with the fix (T-127)", async () => {
    let stopped = true;
    server(true, {
      "GET /api/system/update/notice": () => [
        200,
        {
          notice: null,
          ...(stopped ? { jobStopped: { reason: "stale", lastRun: "2026-12-02T05:00:00Z" } } : {}),
        },
      ],
    });
    renderAt(`/sites/${SITE_1}`);
    const alert = await screen.findByRole("alert", { name: "Oculus has stopped updating itself" });
    expect(alert.textContent).toContain("hasn't run since");
    expect(alert.textContent).toContain("Cron Jobs");
    expect(alert.textContent).toContain("oculus-update.log");
    expect(alert.querySelector('a[href="/settings/problems"]')).toBeTruthy();
    // It can't be hidden: it goes when the job runs again.
    expect(alert.querySelector("button")).toBeNull();
    cleanup();
    stopped = false;
    renderAt(`/sites/${SITE_1}`);
    await screen.findByRole("main");
    expect(screen.queryByText("Oculus has stopped updating itself")).toBeNull();
  });

  it("tells a system manager the next time they sign in how an update from the tab ended, until they close it (S-330)", async () => {
    const user = userEvent.setup();
    let seen = false;
    const install = {
      state: "failed",
      kind: "database",
      commit: "0123456789abcdef0123456789abcdef01234567",
      at: "2026-12-07T22:10:00Z",
      step: "backing_up",
      backup: null,
      version: "2026.12.07.2205",
    };
    const sent = server(true, {
      "GET /api/system/update/notice": () => [
        200,
        { notice: null, install: seen ? null : install },
      ],
      "POST /api/system/update/notice/install-seen": () => {
        seen = true;
        return [200, { seen: true }];
      },
    });
    renderAt(`/sites/${SITE_1}`);
    expect(
      await screen.findByRole("heading", {
        name: "The update to version 2026.12.07.2205 didn't finish.",
      }),
    ).toBeTruthy();
    expect(
      screen.getByText(/while backing up the database, so the site stays on its version/),
    ).toBeTruthy();
    await user.click(screen.getByRole("button", { name: "Close this notice" }));
    await waitFor(() => {
      expect(screen.queryByText(/didn't finish/)).toBeNull();
    });
    expect(sent.find((x) => x.path === "/api/system/update/notice/install-seen")?.body).toEqual({
      at: "2026-12-07T22:10:00Z",
    });
  });

  it("is hidden for that version on request", async () => {
    const user = userEvent.setup();
    let hidden = false;
    const sent = server(true, {
      "GET /api/system/update/notice": () => [200, { notice: hidden ? null : NOTICE }],
      "POST /api/system/update/notice/dismiss": () => {
        hidden = true;
        return [200, { dismissed: true }];
      },
    });
    renderAt(`/sites/${SITE_1}`);
    await user.click(await screen.findByRole("button", { name: "Hide this notice" }));
    await waitFor(() => {
      expect(screen.queryByRole("heading", { name: "Oculus 0.2.0 is available." })).toBeNull();
    });
    expect(sent.find((s) => s.path === "/api/system/update/notice/dismiss")?.body).toEqual({
      version: "0.2.0",
    });
  });

  it("says when an automatic update failed, and when a download waits for the command", async () => {
    server(true, {
      "GET /api/system/update/notice": [
        200,
        {
          notice: {
            ...NOTICE,
            downloaded: true,
            automatic: { outcome: "failed", message: "GitHub pointed Oculus outside GitHub." },
          },
        },
      ],
    });
    renderAt(`/sites/${SITE_1}`);
    expect(
      await screen.findByText(
        "An automatic update to this version failed: GitHub pointed Oculus outside GitHub.",
      ),
    ).toBeTruthy();
    expect(screen.getByText(/ready to install with npm run release -- install/)).toBeTruthy();
  });
});

describe("the Updates tab", () => {
  it("shows the last check, checks now and downloads the available release", async () => {
    const user = userEvent.setup();
    const sent = server(true, {
      "POST /api/system/update/check": [200, { github: BASE.github }],
      "POST /api/system/update/download": [
        202,
        { ...BASE, job: { kind: "download", state: "running", step: "downloading" } },
      ],
    });
    renderAt("/settings/updates");
    expect(await screen.findByRole("heading", { name: "Updates from GitHub" })).toBeTruthy();
    expect(screen.getAllByText(HOSTILE).length).toBeGreaterThan(0);
    expect(document.querySelector("img")).toBeNull();
    await user.click(screen.getByRole("button", { name: "Check now" }));
    await user.click(screen.getByRole("button", { name: "Download and check 0.2.0" }));
    await waitFor(() => {
      expect(sent.some((s) => s.path === "/api/system/update/download")).toBe(true);
    });
    expect(sent.find((s) => s.path === "/api/system/update/download")?.body).toEqual({
      version: "0.2.0",
    });
    expect(sent.some((s) => s.path === "/api/system/update/check" && s.method === "POST")).toBe(
      true,
    );
  });

  it("says why the last check failed", async () => {
    server(true, {
      "GET /api/system/update": [
        200,
        { ...BASE, github: { ...BASE.github, available: null, lastError: "unknown_key" } },
      ],
    });
    renderAt("/settings/updates");
    expect(
      await screen.findByText("The newest release isn't signed by a key this server trusts."),
    ).toBeTruthy();
    expect(screen.getByText("No newer release is available.")).toBeTruthy();
  });

  it("turns automatic updates on only after the password and a code again", async () => {
    const user = userEvent.setup();
    let puts = 0;
    const sent = server(true, {
      "PUT /api/system/update/automatic": () => {
        puts++;
        return puts === 1
          ? [403, { error: "reauthentication_required" }]
          : [200, { automatic: { ...BASE.automatic, enabled: true } }];
      },
      "POST /api/reauthenticate": [200, { ok: true }],
    });
    renderAt("/settings/updates");
    expect(await screen.findByRole("heading", { name: "Automatic updates" })).toBeTruthy();
    expect(screen.getAllByText(/never installed automatically/).length).toBeGreaterThan(0);
    const save = screen.getByRole("button", { name: "Save" });
    expect(save.getAttribute("disabled") ?? save.getAttribute("aria-disabled")).not.toBeNull();
    await user.click(screen.getByRole("checkbox", { name: "Install updates automatically" }));
    await user.selectOptions(screen.getByLabelText("From (America/Chicago)"), "1");
    await user.click(screen.getByRole("button", { name: "Save" }));
    expect(await screen.findByRole("heading", { name: "Confirm it's you" })).toBeTruthy();
    await user.type(screen.getByLabelText("Your password"), "invented password");
    await user.type(screen.getByLabelText("Code from your app, or a recovery code"), "123456");
    await user.click(screen.getByRole("button", { name: "Confirm and continue" }));
    await waitFor(() => {
      expect(puts).toBe(2);
    });
    expect(
      sent.filter((s) => s.path === "/api/system/update/automatic").map((s) => s.body),
    ).toEqual([
      { enabled: true, windowStart: 1, windowEnd: 5 },
      { enabled: true, windowStart: 1, windowEnd: 5 },
    ]);
  });
});
