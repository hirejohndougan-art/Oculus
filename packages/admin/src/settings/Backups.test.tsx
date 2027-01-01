// @vitest-environment jsdom
// Settings › Backups (T-130a): a System settings tab; the schedule saved
// with its version, after the password and a code again; "Back up now";
// the latest backups and why one failed, in plain words; what is wrong
// with the setup on this server.
import { cleanup, screen, waitFor, within } from "@testing-library/react";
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

const VIEW = {
  settings: {
    enabled: true,
    frequency: "daily",
    weekday: 0,
    minuteOfDay: 150,
    timeZone: "America/Chicago",
    keep: 7,
    kind: "database",
    requestedAt: null,
    requestedKind: null,
    version: 3,
  },
  next: "2026-12-08T08:30:00.000Z",
  runs: [
    {
      id: "00000000-0000-4000-8000-000000000001",
      kind: "database",
      scheduledFor: "2026-12-07T08:30:00.000Z",
      startedAt: "2026-12-07T08:31:00.000Z",
      finishedAt: "2026-12-07T08:32:00.000Z",
      outcome: "failed",
      fileName: null,
      bytes: null,
      errorCode: "no_tools",
      removedAt: null,
    },
    {
      id: "00000000-0000-4000-8000-000000000002",
      kind: "database",
      scheduledFor: null,
      startedAt: "2026-12-06T08:31:00.000Z",
      finishedAt: "2026-12-06T08:32:00.000Z",
      outcome: "ok",
      fileName: "oculus-database-20261206T083100Z-0a1b2c3d.oculus-backup",
      bytes: 3 * 1024 * 1024,
      errorCode: null,
      removedAt: null,
    },
  ],
  config: { dir: "/home/invented/oculus-backups", folderProblem: null, connection: true },
};

function server(view: unknown, extra: Record<string, Reply | ((s: Sent) => Reply)> = {}): Sent[] {
  return fakeServer({
    "GET /api/me": [200, { ...me([A1]), systemAdmin: true }],
    "GET /api/people": [403, { error: "not_permitted" }],
    "GET /api/audit?limit=1": [403, { error: "not_permitted" }],
    "GET /api/system/backups": [200, view],
    ...extra,
  });
}

describe("Backups", () => {
  it("is a System settings tab with the schedule and the latest backups", async () => {
    server(VIEW);
    renderAt("/settings/backups");
    const tabs = await screen.findByRole("navigation", { name: "All settings" });
    expect(within(tabs).getByRole("link", { name: "Backups" }).getAttribute("href")).toBe(
      "/settings/backups",
    );
    expect(await screen.findByRole("heading", { level: 2, name: "Schedule" })).toBeTruthy();
    expect(screen.getByLabelText("How often")).toHaveProperty("value", "daily");
    expect(screen.getByLabelText("At (America/Chicago)")).toHaveProperty("value", "02:30");
    expect(screen.getByText(/Failed\. This server has no PostgreSQL backup tools/)).toBeTruthy();
    expect(screen.getByText("Made, 3.0 MB")).toBeTruthy();
    expect(screen.getByText(/Backups go to \/home\/invented\/oculus-backups/)).toBeTruthy();
  });

  it("saves the schedule with its version, asking for the password and a code again first", async () => {
    const user = userEvent.setup();
    let puts = 0;
    const sent = server(VIEW, {
      "PUT /api/system/backups": () => {
        puts++;
        return puts === 1
          ? [403, { error: "reauthentication_required" }]
          : [200, { settings: VIEW.settings }];
      },
      "POST /api/reauthenticate": [200, { ok: true }],
    });
    renderAt("/settings/backups");
    await user.selectOptions(await screen.findByLabelText("How often"), "weekly");
    await user.selectOptions(screen.getByLabelText("On"), "3");
    await user.click(screen.getByRole("button", { name: "Save the schedule" }));
    expect(await screen.findByRole("heading", { name: "Confirm it's you" })).toBeTruthy();
    await user.type(screen.getByLabelText("Your password"), "invented password");
    await user.type(screen.getByLabelText("Code from your app, or a recovery code"), "123456");
    await user.click(screen.getByRole("button", { name: "Confirm and continue" }));
    await waitFor(() => {
      expect(puts).toBe(2);
    });
    const put = sent.filter((s) => s.method === "PUT").at(-1);
    expect(put?.headers["if-match"]).toBe('"v3"');
    expect(put?.body).toMatchObject({ frequency: "weekly", weekday: 3, minuteOfDay: 150 });
    expect(await screen.findByText(/Saved\. Backups run on this schedule/)).toBeTruthy();
  });

  it("lets the number of backups to keep be cleared and typed again (S-1865)", async () => {
    const user = userEvent.setup();
    const sent = server(VIEW, {
      "PUT /api/system/backups": [200, { settings: VIEW.settings }],
    });
    renderAt("/settings/backups");
    const keep = await screen.findByLabelText<HTMLInputElement>(/Backups to keep/);
    await user.clear(keep);
    expect(keep.value).toBe("");
    // Nothing to save until there is a number.
    expect(screen.getByRole("button", { name: "Save the schedule" })).toHaveProperty(
      "disabled",
      true,
    );
    await user.type(keep, "12");
    expect(keep.value).toBe("12");
    await user.click(screen.getByRole("button", { name: "Save the schedule" }));
    await waitFor(() => {
      expect(sent.find((s) => s.method === "PUT")?.body).toMatchObject({ keep: 12 });
    });
  });

  it("asks for a backup now and says the background job makes it", async () => {
    const user = userEvent.setup();
    const sent = server(VIEW, {
      "POST /api/system/backups/run": [202, { settings: VIEW.settings }],
    });
    renderAt("/settings/backups");
    await user.click(await screen.findByRole("button", { name: "Back up now" }));
    expect(await screen.findByText(/The background job makes the backup/)).toBeTruthy();
    expect(sent.find((s) => s.path === "/api/system/backups/run")?.body).toEqual({
      kind: "database",
    });
  });

  it("makes a download link after the password and a code, and lists its parts", async () => {
    const user = userEvent.setup();
    let posts = 0;
    server(VIEW, {
      [`POST /api/system/backups/${VIEW.runs[1]?.id ?? ""}/link`]: () => {
        posts++;
        return posts === 1
          ? [403, { error: "reauthentication_required" }]
          : [
              201,
              {
                expiresAt: "2026-12-07T10:15:00.000Z",
                bytes: 3 * 1024 * 1024,
                parts: [
                  {
                    part: 1,
                    url: "/api/system/backups/download/token/1",
                    fileName: "b.oculus-backup.part-001-of-002",
                    bytes: 2 * 1024 * 1024,
                  },
                  {
                    part: 2,
                    url: "/api/system/backups/download/token/2",
                    fileName: "b.oculus-backup.part-002-of-002",
                    bytes: 1024 * 1024,
                  },
                ],
              },
            ];
      },
      "POST /api/reauthenticate": [200, { ok: true }],
    });
    renderAt("/settings/backups");
    await user.click(await screen.findByRole("button", { name: "Download" }));
    expect(await screen.findByRole("heading", { name: "Confirm it's you" })).toBeTruthy();
    await user.type(screen.getByLabelText("Your password"), "invented password");
    await user.type(screen.getByLabelText("Code from your app, or a recovery code"), "123456");
    await user.click(screen.getByRole("button", { name: "Confirm and continue" }));
    const first = await screen.findByRole("link", { name: "b.oculus-backup.part-001-of-002" });
    expect(first.getAttribute("href")).toBe("/api/system/backups/download/token/1");
    expect(screen.getByText(/This backup is in 2 parts/)).toBeTruthy();
    // S-227: one button fetches them all, one after another.
    const saved: string[] = [];
    vi.stubGlobal(
      "URL",
      Object.assign(URL, { createObjectURL: () => "blob:x", revokeObjectURL: () => undefined }),
    );
    const click = vi.spyOn(HTMLAnchorElement.prototype, "click").mockImplementation(function (
      this: HTMLAnchorElement,
    ) {
      saved.push(this.download);
    });
    const realFetch = globalThis.fetch;
    vi.stubGlobal("fetch", (url: string, init?: RequestInit) =>
      url.startsWith("/api/system/backups/download/")
        ? Promise.resolve(
            new Response(new Uint8Array(url.endsWith("/1") ? 2 * 1024 * 1024 : 1024 * 1024)),
          )
        : realFetch(url, init),
    );
    await user.click(screen.getByRole("button", { name: "Download all 2 parts" }));
    expect(await screen.findByText("All 2 parts are saved.")).toBeTruthy();
    expect(saved).toEqual(["b.oculus-backup.part-001-of-002", "b.oculus-backup.part-002-of-002"]);
    click.mockRestore();
  });

  it("says how many parts a backup downloads in before the link is made (S-227)", async () => {
    server({ ...VIEW, partBytes: 1024 * 1024 });
    renderAt("/settings/backups");
    expect(await screen.findByText(/in 3 parts/)).toBeTruthy();
  });

  it("offers a full backup and says its size before it runs", async () => {
    const user = userEvent.setup();
    server(VIEW, {
      "GET /api/system/backups?estimate=full": [
        200,
        { ...VIEW, estimate: { bytes: 5 * 1024 ** 3, files: 1200, freeBytes: 2 * 1024 ** 3 } },
      ],
    });
    renderAt("/settings/backups");
    await user.selectOptions(await screen.findByLabelText("What to back up"), "full");
    await user.click(screen.getByRole("button", { name: "Work out its size now" }));
    expect(
      await screen.findByText(
        /about 5\.0 GB \(1,200 stored files\).*not enough, so it would be refused/,
      ),
    ).toBeTruthy();
  });

  it("says when backups can't run here", async () => {
    server({
      ...VIEW,
      config: {
        dir: "/home/invented/public_html/b",
        folderProblem: "folder_public",
        connection: false,
      },
    });
    renderAt("/settings/backups");
    expect(await screen.findByText(/No connection for backups is set/)).toBeTruthy();
    expect(screen.getByText(/inside a folder the web server serves/)).toBeTruthy();
  });

  it("tells someone who isn't a system manager", async () => {
    server(VIEW, { "GET /api/system/backups": [403, { error: "not_permitted" }] });
    renderAt("/settings/backups");
    expect(await screen.findByText("Only system managers can set up backups.")).toBeTruthy();
  });

  describe("the backup being made (S-3190)", () => {
    const ID = "00000000-0000-4000-8000-000000000009";
    const making = (more: Record<string, unknown> = {}) => ({
      ...VIEW,
      runs: [
        {
          id: ID,
          kind: "full",
          scheduledFor: null,
          startedAt: "2026-12-07T09:00:00.000Z",
          finishedAt: null,
          outcome: null,
          fileName: null,
          bytes: null,
          errorCode: null,
          removedAt: null,
          progress: {
            step: "files",
            filesDone: 1200,
            filesTotal: 4800,
            bytesDone: 256 * 1024 * 1024,
            bytesTotal: 1024 * 1024 * 1024,
          },
          asked: null,
          pausedAt: null,
          ...more,
        },
        ...VIEW.runs,
      ],
    });
    const asked = `POST /api/system/backups/${ID}/ask`;

    it("shows how far it is", async () => {
      server(making());
      renderAt("/settings/backups");
      const bar = await screen.findByRole("progressbar", { name: "How far the backup is" });
      expect(bar).toHaveProperty("value", 25);
      expect(screen.getByText("25% done: 1,200 of 4,800 files, 256.0 MB of 1.0 GB")).toBeTruthy();
      expect(screen.getByText("Copying the photos, scans and other files.")).toBeTruthy();
    });

    it("pauses, and offers to resume a paused one", async () => {
      const user = userEvent.setup();
      const sent = server(making(), { [asked]: [202, { run: {} }] });
      renderAt("/settings/backups");
      await user.click(await screen.findByRole("button", { name: "Pause" }));
      await screen.findByText("Asked to pause.");
      expect(sent.find((s) => s.path.endsWith("/ask"))?.body).toEqual({ action: "pause" });
      cleanup();
      const again = server(making({ pausedAt: "2026-12-07T09:30:00.000Z" }), {
        [asked]: [202, { run: {} }],
      });
      renderAt("/settings/backups");
      await user.click(await screen.findByRole("button", { name: "Resume" }));
      await screen.findByText("Asked to resume.");
      expect(again.find((s) => s.path.endsWith("/ask"))?.body).toEqual({ action: "resume" });
    });

    it("asks before stopping", async () => {
      const user = userEvent.setup();
      const sent = server(making(), { [asked]: [202, { run: {} }] });
      renderAt("/settings/backups");
      await user.click(await screen.findByRole("button", { name: "Stop" }));
      expect(screen.getByText(/What it has made so far is deleted/)).toBeTruthy();
      expect(sent.some((s) => s.path.endsWith("/ask"))).toBe(false);
      await user.click(screen.getByRole("button", { name: "Stop the backup" }));
      await screen.findByText("Asked to stop.");
      expect(sent.find((s) => s.path.endsWith("/ask"))?.body).toEqual({ action: "stop" });
    });

    it("offers no pause for a database backup, and says how much is copied so far", async () => {
      server(
        making({
          kind: "database",
          progress: {
            step: "database",
            filesDone: 0,
            filesTotal: null,
            bytesDone: 5 * 1024 * 1024,
            bytesTotal: null,
          },
        }),
      );
      renderAt("/settings/backups");
      expect(await screen.findByText("5.0 MB so far")).toBeTruthy();
      expect(screen.queryByRole("progressbar")).toBeNull();
      expect(screen.queryByRole("button", { name: "Pause" })).toBeNull();
      expect(screen.getByRole("button", { name: "Stop" })).toBeTruthy();
    });

    it("cancels a backup asked for that hasn't started", async () => {
      const user = userEvent.setup();
      server(
        { ...VIEW, settings: { ...VIEW.settings, requestedAt: "2026-12-07T09:00:00.000Z" } },
        { "DELETE /api/system/backups/run": [200, { withdrawn: true }] },
      );
      renderAt("/settings/backups");
      await user.click(await screen.findByRole("button", { name: "Cancel it" }));
      expect(await screen.findByText(/No backup will be made for that request/)).toBeTruthy();
    });
  });
});

describe("the database password for backups (S-3750)", () => {
  const offered = (owner: Record<string, unknown>) => ({
    ...VIEW,
    config: { ...VIEW.config, connection: false, owner },
  });
  const NONE = { canSave: true, saved: null, opens: false, on: false, shared: false };
  const SAVED = { owner: "invented_owner", savedAt: "2026-12-31T15:58:00Z" };
  const PUT = "PUT /api/system/backups/owner-sign-in";

  it("takes it on the page, and sends it once", async () => {
    const sent = server(offered(NONE), { [PUT]: [200, { owner: NONE }] });
    renderAt("/settings/backups");
    const form = await screen.findByRole("form", { name: "Database password" });
    expect(screen.queryByText(/OCULUS_BACKUP_DATABASE_URL/)).toBeNull();
    await userEvent.type(within(form).getByLabelText(/database owner's user/i), "invented_owner");
    await userEvent.type(within(form).getByLabelText(/database owner's password/i), "invented");
    await userEvent.click(within(form).getByRole("button", { name: "Save and use for backups" }));
    expect(await screen.findByText(/Backups now use the saved password/)).toBeTruthy();
    const put = sent.filter((s) => s.method === "PUT");
    expect(put.map((s) => s.body)).toEqual([{ owner: "invented_owner", password: "invented" }]);
  });

  it("uses one saved for updates with one button, and says what the database refused", async () => {
    const sent = server(offered({ ...NONE, saved: SAVED, opens: true, shared: true }), {
      [PUT]: [409, { error: "owner_sign_in_not_saved" }],
    });
    renderAt("/settings/backups");
    await userEvent.click(
      await screen.findByRole("button", { name: "Use the saved password for backups" }),
    );
    expect(await screen.findByText(/isn't there any more or can't be opened/)).toBeTruthy();
    expect(sent.find((s) => s.method === "PUT")?.body).toEqual({});
  });

  it("stops using it", async () => {
    const view = offered({ ...NONE, saved: SAVED, opens: true, on: true, shared: true });
    const sent = server(
      { ...view, config: { ...view.config, connection: true } },
      { "DELETE /api/system/backups/owner-sign-in": [200, { owner: NONE }] },
    );
    renderAt("/settings/backups");
    await userEvent.click(await screen.findByRole("button", { name: "Stop using it for backups" }));
    expect(await screen.findByText(/no longer use the saved password/)).toBeTruthy();
    expect(sent.some((s) => s.method === "DELETE")).toBe(true);
  });
});
