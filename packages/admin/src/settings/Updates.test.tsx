// @vitest-environment jsdom
// The Updates screen (T-060): set-up help when updates aren't configured,
// refusal for people who aren't system managers, the upload in parts of the
// size the server names (base64, in order, then finish), the waiting
// package's details as plain text, an in-page confirmation before
// installing, the re-entry form when the server asks for it, a rollback
// only when allowed, and the sidebar link only when the server answers.
import { cleanup, screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { afterEach, describe, expect, it, vi } from "vitest";
import { updateTiming } from "./Updates";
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

const BASE = {
  configured: true,
  runningVersion: "0.1.0",
  runningFromCurrent: true,
  startCommand: "node /srv/oculus/current/packages/api/dist/admin-cli.js",
  restart: "none",
  backups: true,
  migrationsFromWeb: true,
  partBytes: 4,
  maxPackageBytes: 1000,
  upload: null,
  pending: null,
  job: null,
  restartNeeded: false,
  rollback: null,
  history: [],
};

const PENDING = {
  version: "0.2.0",
  builtAt: "2026-11-24T12:00:00.000Z",
  notes: "<b>Invented</b> fixes.",
  keyId: "0123456789abcdef",
  files: 4003,
  bytes: 6_500_000,
  newMigrations: ["0021_more.sql"],
};

function server(status: unknown, extra: Record<string, Reply | ((s: Sent) => Reply)> = {}): Sent[] {
  return fakeServer({
    "GET /api/me": [200, { ...me([A1]), systemAdmin: true }],
    "GET /api/people": [403, { error: "not_permitted" }],
    "GET /api/audit?limit=1": [403, { error: "not_permitted" }],
    "GET /api/system/update": [200, status],
    ...extra,
  });
}

describe("the Updates screen", () => {
  it("explains the set-up when updates aren't configured", async () => {
    server({
      configured: false,
      runningVersion: null,
      variables: ["OCULUS_UPDATE_DIR", "OCULUS_UPDATE_KEYS"],
    });
    renderAt("/settings/updates");
    expect(await screen.findByText(/Updates aren't set up on this server yet/)).toBeTruthy();
    expect(screen.getByText(/OCULUS_UPDATE_DIR, OCULUS_UPDATE_KEYS/)).toBeTruthy();
    expect(screen.getByText(/a development build/)).toBeTruthy();
  });

  describe("updates by git pull on shared hosting (D-229)", () => {
    const A = "a".repeat(40);
    const B = "0123456789abcdef0123456789abcdef01234567";
    const status = (git: unknown) => ({
      configured: false,
      runningVersion: "0.1.0",
      variables: ["OCULUS_UPDATE_DIR"],
      gitUpdates: git,
    });
    const checked = {
      checkedAt: "2026-12-02T05:00:00Z",
      stale: false,
      branch: "main",
      running: A,
      latest: A,
      migrations: 0,
    };

    const VERSIONS = {
      at: "2026-12-07T22:00:00Z",
      running: { commit: A, version: "2026.12.07.1620", database: 351 },
      latest: { commit: B, version: "2026.12.07.2205", database: 351 },
      databaseChanges: 0,
      changes: ["One", "Two", "Three", "Four", "Five", "Six"].map((title, i) => ({
        id: `S-${String(i + 1)}`,
        title: `${title} is better.`,
      })),
      more: 3,
    };
    const routes = {
      "GET /api/me": [200, { ...me([A1]), systemAdmin: true }],
      "GET /api/people": [403, { error: "not_permitted" }],
      "GET /api/audit?limit=1": [403, { error: "not_permitted" }],
    } as const satisfies Record<string, Reply>;

    it("says it is up to date in one short card, the rest folded away (S-3130)", async () => {
      server({
        ...status({ ...checked, state: "up_to_date" }),
        gitVersions: { ...VERSIONS, latest: VERSIONS.running, changes: [], more: 0 },
        gitAutomatic: true,
      });
      renderAt("/settings/updates");
      expect(await screen.findByRole("heading", { name: "Oculus is up to date" })).toBeTruthy();
      expect(screen.getByText(/Version 2026\.12\.07\.1620 · checked/)).toBeTruthy();
      expect(screen.getAllByRole("button", { name: /Check for updates|Ask GitHub/ })).toHaveLength(
        1,
      );
      const more = screen.getByText("Update settings").closest("details");
      // Near the top: before the card (John, 2026-12-29).
      const heading = screen.getByRole("heading", { name: "Oculus is up to date" });
      expect(more?.compareDocumentPosition(heading)).toBe(Node.DOCUMENT_POSITION_FOLLOWING);
      expect(more?.open).toBe(false);
      expect(within(more as HTMLElement).getByText("aaaaaaaa")).toBeTruthy();
      expect(document.body.textContent).not.toMatch(/SiteGround/i);
    });

    it("checks without installing, and says so while it does (S-3130)", async () => {
      const user = userEvent.setup();
      let asked = false;
      const sent = fakeServer({
        ...routes,
        "GET /api/system/update": () => [
          200,
          {
            ...status({ ...checked, state: "up_to_date" }),
            gitCheckRequestedAt: asked ? "2026-12-03T20:40:00Z" : null,
            gitCheckOnly: asked,
          },
        ],
        "POST /api/system/update/git-check": () => {
          asked = true;
          return [200, { gitCheckRequestedAt: "2026-12-03T20:40:00Z", startedNow: true }];
        },
      });
      renderAt("/settings/updates");
      await user.click(await screen.findByRole("button", { name: "Check for updates" }));
      expect(await screen.findByRole("button", { name: "Checking…" })).toHaveProperty(
        "disabled",
        true,
      );
      expect(sent.find((x) => x.path === "/api/system/update/git-check")?.body).toEqual({
        check: true,
      });
      expect(screen.queryByText(/Starting the update/)).toBeNull();
    });

    it("warns when the job hasn't run, can't be read, failed, or GitHub was out of reach", async () => {
      const cases: [unknown, RegExp][] = [
        [{ state: "never_run" }, /The update job hasn't run yet/],
        [{ state: "unreadable" }, /status can't be read/],
        [{ ...checked, state: "failed", latest: B }, /failed, so the site stays on its version/],
        [{ ...checked, state: "unreachable" }, /GitHub couldn't be reached/],
        [{ ...checked, state: "not_fast_forward", latest: B }, /history was rewritten/],
        [{ ...checked, state: "up_to_date", stale: true }, /The update job has stopped/],
      ];
      for (const [git, text] of cases) {
        server(status(git));
        renderAt("/settings/updates");
        expect(await screen.findByText(text), String(text)).toBeTruthy();
        cleanup();
      }
    });

    it("says an update is ready, what it brings, and installs it with one Update button (S-3130)", async () => {
      const user = userEvent.setup();
      let asked = false;
      const sent = fakeServer({
        ...routes,
        "GET /api/system/update": () => [
          200,
          {
            ...status({ ...checked, state: "held", latest: B }),
            gitCheckRequestedAt: asked ? "2026-12-07T22:40:00Z" : null,
            gitVersions: VERSIONS,
          },
        ],
        "POST /api/system/update/git-check": () => {
          asked = true;
          return [200, { gitCheckRequestedAt: "2026-12-07T22:40:00Z" }];
        },
      });
      renderAt("/settings/updates");
      expect(await screen.findByRole("heading", { name: "An update is ready" })).toBeTruthy();
      expect(screen.getByText(/Version 2026\.12\.07\.2205/)).toBeTruthy();
      expect(screen.getByText("Five is better.")).toBeTruthy();
      expect(screen.queryByText("Six is better.")).toBeNull();
      await user.click(screen.getByRole("button", { name: "See all 9 changes" }));
      const news = await screen.findByRole("dialog", { name: "What this update brings" });
      expect(within(news).getByText("Six is better.")).toBeTruthy();
      expect(within(news).getByText(/And 3 more/)).toBeTruthy();
      const close = within(news).getAllByRole("button", { name: "Close" }).at(-1);
      if (close === undefined) throw new Error("no Close button");
      await user.click(close);
      await waitFor(() => {
        expect(screen.queryByRole("dialog")).toBeNull();
      });
      // Update asks about a backup first; yes is chosen already.
      await user.click(screen.getByRole("button", { name: "Update" }));
      const ask = await screen.findByRole("dialog", { name: "Back up the database first?" });
      // What it brings can be read here too, before saying yes (S-3640).
      expect(within(ask).getByText("One is better.")).toBeTruthy();
      expect(
        within(ask).getByRole<HTMLInputElement>("radio", { name: /Yes, back up first/ }).checked,
      ).toBe(true);
      await user.click(within(ask).getByRole("button", { name: "Update now" }));
      expect(await screen.findByText(/Starting the update/)).toBeTruthy();
      expect(sent.find((x) => x.path === "/api/system/update/git-check")?.body).toEqual({
        backup: true,
      });
      expect(screen.getByRole("button", { name: "Updating…" })).toBeTruthy();
    });

    it("says it is still reading what an update brings, then that it couldn't (S-3640)", async () => {
      vi.useFakeTimers({ shouldAdvanceTime: true });
      try {
        server({ ...status({ ...checked, state: "held", latest: B }), gitVersions: null });
        renderAt("/settings/updates");
        expect(await screen.findByText("Reading what this update brings…")).toBeTruthy();
        await vi.advanceTimersByTimeAsync(61_000);
        expect(await screen.findByText(/couldn't be read/)).toBeTruthy();
      } finally {
        vi.useRealTimers();
      }
    });

    it("installs without a backup when asked not to (S-365)", async () => {
      const user = userEvent.setup();
      const sent = fakeServer({
        ...routes,
        "GET /api/system/update": [
          200,
          status({ ...checked, state: "waiting_for_build", latest: B }),
        ],
        "POST /api/system/update/git-check": [200, { gitCheckRequestedAt: "2026-12-07T22:40:00Z" }],
      });
      renderAt("/settings/updates");
      await user.click(await screen.findByRole("button", { name: "Update" }));
      const ask = await screen.findByRole("dialog", { name: "Back up the database first?" });
      await user.click(within(ask).getByRole("radio", { name: /No, update without a backup/ }));
      await user.click(within(ask).getByRole("button", { name: "Update now" }));
      await waitFor(() => {
        expect(sent.find((x) => x.path === "/api/system/update/git-check")?.body).toEqual({
          backup: false,
        });
      });
    });

    it("shows an update that started by itself while the page is open (S-3130)", async () => {
      vi.useFakeTimers({ shouldAdvanceTime: true });
      try {
        let began = false;
        fakeServer({
          ...routes,
          "GET /api/system/update": () => [
            200,
            {
              ...status({ ...checked, state: "up_to_date" }),
              dbUpdate: {
                request: null,
                progress: began
                  ? {
                      at: "2026-12-29T20:25:12Z",
                      state: "switching",
                      commit: B,
                      step: "placing",
                      backup: null,
                      kind: "code",
                      startedAt: "2026-12-29T20:25:02Z",
                      steps: [
                        { step: "building", at: "2026-12-29T20:25:02Z" },
                        { step: "placing", at: "2026-12-29T20:25:12Z" },
                      ],
                    }
                  : null,
              },
            },
          ],
        });
        renderAt("/settings/updates");
        expect(await screen.findByRole("heading", { name: "Oculus is up to date" })).toBeTruthy();
        began = true;
        await vi.advanceTimersByTimeAsync(5500);
        const live = await screen.findByRole("region", { name: "Update progress" });
        expect(within(live).getAllByRole("listitem")).toHaveLength(2);
        expect(within(live).getByText("Switching to the new version")).toBeTruthy();
        expect(screen.queryByRole("heading", { name: "Oculus is up to date" })).toBeNull();
      } finally {
        vi.useRealTimers();
      }
    });

    it("lists the last updates and what each brought (S-3130)", async () => {
      const user = userEvent.setup();
      const past = Array.from({ length: 6 }, (_, i) => ({
        at: `2026-12-2${String(9 - i)}T19:25:14Z`,
        version: "2026.12.29.1858",
        commit: B,
        changes: i === 0 ? [{ id: "S-1", title: "Dates read right." }] : [],
        more: 0,
      }));
      server({ ...status({ ...checked, state: "up_to_date" }), gitHistory: past });
      renderAt("/settings/updates");
      const list = await screen.findByRole("region", { name: "Recent updates" });
      expect(within(list).getByText("1 change")).toBeTruthy();
      expect(within(list).getByText("Dates read right.")).toBeTruthy();
      expect(within(list).getAllByRole("group")).toHaveLength(4);
      await user.click(within(list).getByRole("button", { name: "Show older updates" }));
      expect(within(list).getAllByRole("group")).toHaveLength(6);
    });

    it("turns installing by itself off and on, asking for the password when the server does (S-3130)", async () => {
      const user = userEvent.setup();
      const sent = server(
        { ...status({ ...checked, state: "up_to_date" }), gitAutomatic: true },
        {
          "PUT /api/system/update/git-automatic": [403, { error: "reauthentication_required" }],
          "GET /api/reauthenticate/provider": [200, { provider: null }],
        },
      );
      renderAt("/settings/updates");
      await user.click(await screen.findByText("Update settings"));
      await user.click(screen.getByRole("checkbox", { name: "Install updates automatically" }));
      expect(await screen.findByLabelText(/Your password|Password/)).toBeTruthy();
      expect(sent.find((x) => x.path === "/api/system/update/git-automatic")?.body).toEqual({
        enabled: false,
      });
    });

    it("keeps the set-up message where the server isn't told about the script", async () => {
      server({ ...status(null) });
      renderAt("/settings/updates");
      expect(await screen.findByText(/Updates aren't set up on this server yet/)).toBeTruthy();
    });
  });

  it("reads the status as background, so its polling never holds off the idle sign-out (T-062)", async () => {
    const sent = server({
      configured: false,
      runningVersion: null,
      variables: ["OCULUS_UPDATE_DIR", "OCULUS_UPDATE_KEYS"],
    });
    renderAt("/settings/updates");
    await screen.findByText(/Updates aren't set up on this server yet/);
    const reads = sent.filter((s) => s.path === "/api/system/update");
    expect(reads.length).toBeGreaterThan(0);
    for (const read of reads) expect(read.headers["x-oculus-background"]).toBe("1");
  });

  it("is a tab of System settings, which people who aren't system managers don't see", async () => {
    fakeServer({
      "GET /api/me": [200, me([A1])],
      "GET /api/system/update": [403, { error: "not_permitted" }],
    });
    renderAt("/settings/updates");
    expect(
      await screen.findByText(/Only system managers can see or change System settings/),
    ).toBeTruthy();
    expect(screen.queryByLabelText("Update package (.zip)")).toBeNull();
  });

  it("answers a refusal from the server even inside the tab", async () => {
    fakeServer({
      "GET /api/me": [200, { ...me([A1]), systemAdmin: true }],
      "GET /api/system/update": [403, { error: "not_permitted" }],
    });
    renderAt("/settings/updates");
    expect(await screen.findByText("Only system managers can update Oculus.")).toBeTruthy();
  });

  it("is reached from the System settings tabs", async () => {
    server(BASE);
    renderAt("/settings/updates");
    const tabs = await screen.findByRole("navigation", { name: "All settings" });
    expect(within(tabs).getByRole("link", { name: "Updates" }).getAttribute("href")).toBe(
      "/settings/updates",
    );
    expect(await screen.findByRole("heading", { level: 2, name: "Updates" })).toBeTruthy();
  });

  it("warns when Oculus isn't running from the updates folder", async () => {
    server({ ...BASE, runningFromCurrent: false });
    renderAt("/settings/updates");
    expect(await screen.findByText(/isn't running from its updates folder/)).toBeTruthy();
    expect(screen.getByText(BASE.startCommand)).toBeTruthy();
  });

  it("uploads in ordered parts of the server's size, then asks for the check", async () => {
    const user = userEvent.setup();
    const id = "a".repeat(32);
    const sent = server(BASE, {
      "POST /api/system/update/uploads": [201, { uploadId: id, partBytes: 4 }],
      [`PUT /api/system/update/uploads/${id}/parts/0`]: [200, { received: 4 }],
      [`PUT /api/system/update/uploads/${id}/parts/1`]: [200, { received: 6 }],
      [`POST /api/system/update/uploads/${id}/finish`]: [202, BASE],
    });
    renderAt("/settings/updates");
    const input = await screen.findByLabelText("Update package (.zip)");
    await user.upload(
      input,
      new File([new Uint8Array([1, 2, 3, 4, 5, 6])], "oculus-0.2.0.zip", {
        type: "application/zip",
      }),
    );
    await user.click(screen.getByRole("button", { name: "Upload and check" }));
    await waitFor(() => {
      expect(sent.some((s) => s.path.endsWith("/finish"))).toBe(true);
    });
    const posted = sent.filter((s) => s.method !== "GET");
    expect(posted.map((s) => `${s.method} ${s.path}`)).toEqual([
      "POST /api/system/update/uploads",
      `PUT /api/system/update/uploads/${id}/parts/0`,
      `PUT /api/system/update/uploads/${id}/parts/1`,
      `POST /api/system/update/uploads/${id}/finish`,
    ]);
    expect(posted[0]?.body).toEqual({ size: 6 });
    expect(posted[1]?.body).toEqual({ data: Buffer.from([1, 2, 3, 4]).toString("base64") });
    expect(posted[2]?.body).toEqual({ data: Buffer.from([5, 6]).toString("base64") });
  });

  it("waits and sends a part again when the server says to slow down", async () => {
    updateTiming.retryMs = 1;
    const user = userEvent.setup();
    const id = "c".repeat(32);
    let tries = 0;
    const sent = server(BASE, {
      "POST /api/system/update/uploads": [201, { uploadId: id, partBytes: 4 }],
      [`PUT /api/system/update/uploads/${id}/parts/0`]: () => {
        tries++;
        return tries < 3 ? [429, { error: "rate_limited" }] : [200, { received: 2 }];
      },
      [`POST /api/system/update/uploads/${id}/finish`]: [202, BASE],
    });
    renderAt("/settings/updates");
    const input = await screen.findByLabelText("Update package (.zip)");
    await user.upload(input, new File([new Uint8Array([1, 2])], "small.zip"));
    await user.click(screen.getByRole("button", { name: "Upload and check" }));
    await waitFor(() => {
      expect(sent.some((s) => s.path.endsWith("/finish"))).toBe(true);
    });
    expect(tries).toBe(3);
  });

  it("warns when a database-changing update can't be installed from here", async () => {
    server({ ...BASE, migrationsFromWeb: false, pending: PENDING });
    renderAt("/settings/updates");
    expect(await screen.findByText(/isn't set up to change its database from here/)).toBeTruthy();
  });

  it("refuses a file larger than the server takes, before sending anything", async () => {
    const user = userEvent.setup();
    const sent = server({ ...BASE, maxPackageBytes: 3 });
    renderAt("/settings/updates");
    const input = await screen.findByLabelText("Update package (.zip)");
    await user.upload(input, new File([new Uint8Array(10)], "big.zip"));
    await user.click(screen.getByRole("button", { name: "Upload and check" }));
    expect(await screen.findByText(/larger than Oculus accepts/)).toBeTruthy();
    expect(sent.filter((s) => s.method !== "GET")).toEqual([]);
  });

  it("shows a refused package's reason", async () => {
    server({
      ...BASE,
      job: {
        kind: "verify",
        state: "failed",
        step: "failed",
        error: "unknown_key",
        message: "The package wasn't signed by a key this server trusts.",
      },
    });
    renderAt("/settings/updates");
    expect(await screen.findByRole("alert")).toHaveProperty(
      "textContent",
      "The package wasn't signed by a key this server trusts.",
    );
  });

  it("shows the waiting package as text, confirms in the page, and asks for the password again", async () => {
    const user = userEvent.setup();
    let installs = 0;
    const sent = server(
      { ...BASE, pending: PENDING },
      {
        "POST /api/system/update/install": () => {
          installs++;
          return installs === 1
            ? [403, { error: "reauthentication_required" }]
            : [202, { ...BASE, job: { kind: "install", state: "running", step: "migrating" } }];
        },
        "POST /api/reauthenticate": [200, { ok: true }],
      },
    );
    renderAt("/settings/updates");
    expect(
      await screen.findByRole("heading", { name: "Ready to install: Oculus 0.2.0" }),
    ).toBeTruthy();
    expect(screen.getByText("<b>Invented</b> fixes.")).toBeTruthy();
    expect(document.querySelector("b")).toBeNull();
    expect(screen.getByText(/The database is backed up first/)).toBeTruthy();
    await user.click(screen.getByRole("button", { name: "Install…" }));
    await user.click(screen.getByRole("button", { name: "Install Oculus 0.2.0" }));
    expect(await screen.findByRole("heading", { name: "Confirm it's you" })).toBeTruthy();
    await user.type(screen.getByLabelText("Your password"), "invented password");
    await user.type(screen.getByLabelText("Code from your app, or a recovery code"), "123456");
    await user.click(screen.getByRole("button", { name: "Confirm and continue" }));
    await waitFor(() => {
      expect(installs).toBe(2);
    });
    const install = sent.filter((s) => s.path === "/api/system/update/install");
    expect(install.map((s) => s.body)).toEqual([{ version: "0.2.0" }, { version: "0.2.0" }]);
  });

  it("can remove the waiting package", async () => {
    const user = userEvent.setup();
    const sent = server(
      { ...BASE, pending: PENDING },
      { "DELETE /api/system/update/pending": [200, BASE] },
    );
    renderAt("/settings/updates");
    await user.click(await screen.findByRole("button", { name: "Remove this package" }));
    await waitFor(() => {
      expect(sent.some((s) => s.method === "DELETE")).toBe(true);
    });
  });

  it("offers going back only when the server allows it", async () => {
    const user = userEvent.setup();
    const sent = server(
      {
        ...BASE,
        rollback: { version: "0.1.0", allowed: true },
        history: [
          { kind: "install", version: "0.2.0", from: "0.1.0", at: "2026-11-24T12:00:00.000Z" },
        ],
      },
      { "POST /api/system/update/rollback": [202, BASE] },
    );
    renderAt("/settings/updates");
    await user.click(await screen.findByRole("button", { name: "Go back…" }));
    await user.click(screen.getByRole("button", { name: "Go back to 0.1.0" }));
    await waitFor(() => {
      expect(sent.find((s) => s.path === "/api/system/update/rollback")?.body).toEqual({
        version: "0.1.0",
      });
    });
    expect(screen.getByText("Installed 0.2.0 (from 0.1.0)")).toBeTruthy();
  });

  it("explains when going back isn't possible", async () => {
    server({ ...BASE, rollback: { version: "0.1.0", allowed: false } });
    renderAt("/settings/updates");
    expect(await screen.findByText(/restore the backup taken before that update/)).toBeTruthy();
    expect(screen.queryByRole("button", { name: "Go back…" })).toBeNull();
  });

  it("says a restart is needed after an install", async () => {
    server({ ...BASE, restartNeeded: true });
    renderAt("/settings/updates");
    expect(
      await screen.findByText(/Restart Oculus from your host's control panel to finish/),
    ).toBeTruthy();
  });
});
