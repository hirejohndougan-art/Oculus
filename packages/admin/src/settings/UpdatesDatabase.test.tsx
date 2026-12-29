// @vitest-environment jsdom
// Installing a held database update from the Updates tab (T-126, D-308): the
// form asks for the owner's user name and password, the request goes up with
// the commit shown and the backup choice (the server asks for the person's
// own password and code again first), and the owner's password is then
// offered to the update job with the ticket until the job takes it; it is
// never put in the browser's storage and the field is emptied. A refused
// password asks again; the job's progress and a failure's backup are shown.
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
import { HANDOFF_RETRY_MS } from "./UpdatesDatabase";

afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
  vi.useRealTimers();
});

const A1 = {
  siteId: SITE_1,
  organizationId: ORG_A,
  siteName: "Invented archive site",
  organizationName: "Invented Archive",
};
const A = "a".repeat(40);
const B = "0123456789abcdef0123456789abcdef01234567";
const TICKET = "t".repeat(43);
const PASSWORD = "Invented owner pass 1";

const held = {
  state: "held",
  checkedAt: "2026-12-07T05:00:00Z",
  stale: false,
  branch: "main",
  running: A,
  latest: B,
  migrations: 5,
};

function status(dbUpdate: unknown, git: unknown = held) {
  return { configured: false, runningVersion: "0.1.0", variables: [], gitUpdates: git, dbUpdate };
}

function server(routes: Record<string, Reply | ((s: Sent) => Reply)>): Sent[] {
  return fakeServer({
    "GET /api/me": [200, { ...me([A1]), systemAdmin: true }],
    "GET /api/people": [403, { error: "not_permitted" }],
    "GET /api/audit?limit=1": [403, { error: "not_permitted" }],
    ...routes,
  });
}

/** Install update on the card, then yes to the backup question (S-365). */
async function startInstall(user: ReturnType<typeof userEvent.setup>, backup = true) {
  await user.click(await screen.findByRole("button", { name: "Install update" }));
  const ask = await screen.findByRole("dialog", { name: "Back up the database first?" });
  if (!backup) {
    await user.click(within(ask).getByRole("radio", { name: /No, install without a backup/ }));
    // No backup with database changes: only with the host's own, confirmed.
    expect(within(ask).getByRole("button", { name: "Continue" })).toHaveProperty("disabled", true);
    await user.click(within(ask).getByRole("checkbox"));
  }
  await user.click(within(ask).getByRole("button", { name: "Continue" }));
}

describe("the owner's user name saved on the server (S-263)", () => {
  const route = (dbUpdate: unknown): Record<string, Reply> => ({
    "GET /api/system/update": [200, status(dbUpdate)],
    "POST /api/system/update/git-database": [
      200,
      { ticket: TICKET, at: "2026-12-07T05:01:00Z", expiresAt: "2026-12-07T05:31:00Z" },
    ],
    "POST /api/system/update/git-database/password": [200, { accepted: true }],
  });

  it("fills in the user name, leaves the password empty, and still lets the name be changed", async () => {
    const user = userEvent.setup();
    const sent = server(route({ request: null, progress: null, ownerRole: "saved_owner" }));
    renderAt("/settings/updates");
    await startInstall(user);
    const name = await screen.findByLabelText(/The database owner's user name/);
    expect((name as HTMLInputElement).value).toBe("saved_owner");
    expect(screen.getByLabelText<HTMLInputElement>(/The database owner's password/).value).toBe("");
    await user.clear(name);
    await user.type(name, "other_owner");
    await user.type(screen.getByLabelText(/The database owner's password/), PASSWORD);
    await user.click(screen.getByRole("button", { name: "Update" }));
    await waitFor(() => {
      expect(sent.some((s) => s.path === "/api/system/update/git-database/password")).toBe(true);
    });
    const offer = sent.find((s) => s.path === "/api/system/update/git-database/password");
    expect(offer?.body).toEqual({ ticket: TICKET, owner: "other_owner", password: PASSWORD });
  });

  it("sends the saved name as it stands when it is not changed", async () => {
    const user = userEvent.setup();
    const sent = server(route({ request: null, progress: null, ownerRole: "saved_owner" }));
    renderAt("/settings/updates");
    await startInstall(user);
    await user.type(await screen.findByLabelText(/The database owner's password/), PASSWORD);
    await user.click(screen.getByRole("button", { name: "Update" }));
    await waitFor(() => {
      expect(sent.some((s) => s.path === "/api/system/update/git-database/password")).toBe(true);
    });
    const offer = sent.find((s) => s.path === "/api/system/update/git-database/password");
    expect(offer?.body).toEqual({ ticket: TICKET, owner: "saved_owner", password: PASSWORD });
  });

  it("leaves the user name empty when the server has none", async () => {
    const user = userEvent.setup();
    server(route({ request: null, progress: null, ownerRole: null }));
    renderAt("/settings/updates");
    await startInstall(user);
    const name = await screen.findByLabelText(/The database owner's user name/);
    expect((name as HTMLInputElement).value).toBe("");
    // An older server's status has no such key at all.
    cleanup();
    server(route({ request: null, progress: null }));
    renderAt("/settings/updates");
    await startInstall(user);
    expect(
      (await screen.findByLabelText<HTMLInputElement>(/The database owner's user name/)).value,
    ).toBe("");
  });
});

describe("installing a held database update from the tab (T-126)", () => {
  it("asks, then hands the password to the job once it is ready, and forgets it", async () => {
    const user = userEvent.setup();
    let offers = 0;
    const sent = server({
      "GET /api/system/update": [200, status({ request: null, progress: null })],
      "POST /api/system/update/git-database": [
        200,
        { ticket: TICKET, at: "2026-12-07T05:01:00Z", expiresAt: "2026-12-07T05:31:00Z" },
      ],
      "POST /api/system/update/git-database/password": () => {
        offers += 1;
        return offers === 1
          ? [409, { error: "update_job_not_waiting" }]
          : [200, { accepted: true }];
      },
    });
    renderAt("/settings/updates");
    expect(await screen.findByText(/changes the database \(5 changes\)/)).toBeTruthy();
    await startInstall(user);
    await user.type(screen.getByLabelText(/The database owner's user name/), "oculus_owner");
    await user.type(screen.getByLabelText(/The database owner's password/), PASSWORD);
    await user.click(screen.getByRole("button", { name: "Update" }));
    // No courier on this server (409): the page keeps offering, and says to stay (S-330).
    expect(await screen.findByText(/so keep this page open/)).toBeTruthy();
    const ask = sent.find((s) => s.path === "/api/system/update/git-database");
    expect(ask?.body).toEqual({ commit: B, hostBackupConfirmed: false });
    // The first offer finds no job listening; the next, a few seconds on, is taken.
    await waitFor(
      () => {
        expect(offers).toBe(2);
      },
      { timeout: HANDOFF_RETRY_MS + 2000 },
    );
    const offer = sent.filter((s) => s.path === "/api/system/update/git-database/password")[1];
    expect(offer?.body).toEqual({ ticket: TICKET, owner: "oculus_owner", password: PASSWORD });
    expect(
      await screen.findByText(/The update job has the password and is installing/),
    ).toBeTruthy();
    // Never in the browser's storage.
    const stored = [localStorage, sessionStorage]
      .flatMap((store) => Object.keys(store).map((k) => store.getItem(k) ?? ""))
      .join("\n");
    expect(stored).not.toContain(PASSWORD);
  }, 15_000);

  it("asks for the password again when the database refuses it", async () => {
    const user = userEvent.setup();
    const sent = server({
      "GET /api/system/update": [200, status({ request: null, progress: null })],
      "POST /api/system/update/git-database": [
        200,
        { ticket: TICKET, at: "2026-12-07T05:01:00Z", expiresAt: "2026-12-07T05:31:00Z" },
      ],
      "POST /api/system/update/git-database/password": (s) =>
        (s.body as { password: string }).password === "second try"
          ? [200, { accepted: true }]
          : [422, { error: "owner_password_wrong" }],
    });
    renderAt("/settings/updates");
    await startInstall(user, false);
    await user.type(screen.getByLabelText(/The database owner's user name/), "oculus_owner");
    await user.type(screen.getByLabelText(/The database owner's password/), "first try");
    await user.click(screen.getByRole("button", { name: "Update" }));
    expect(await screen.findByText(/The database refused that password/)).toBeTruthy();
    const again = await screen.findByLabelText(/The database owner's password/);
    expect((again as HTMLInputElement).value).toBe("");
    await user.type(again, "second try");
    await user.click(screen.getByRole("button", { name: "Send" }));
    expect(
      await screen.findByText(/The update job has the password and is installing/),
    ).toBeTruthy();
    expect(sent.find((s) => s.path === "/api/system/update/git-database")?.body).toEqual({
      commit: B,
      hostBackupConfirmed: true,
      skipBackup: true,
    });
  });

  it("shows the job's progress, and a failure names the backup", async () => {
    server({
      "GET /api/system/update": [
        200,
        status({
          request: null,
          progress: {
            at: "2026-12-07T05:10:00Z",
            state: "failed",
            commit: B,
            step: "migrating",
            backup: "/home/u1/oculus-backups/before-01234567-20261207T051000Z.oculus-backup",
          },
        }),
      ],
    });
    renderAt("/settings/updates");
    expect(
      await screen.findByText(/stopped at .* while applying the database changes/),
    ).toBeTruthy();
    expect(
      screen.getByText("/home/u1/oculus-backups/before-01234567-20261207T051000Z.oculus-backup"),
    ).toBeTruthy();
    expect(screen.getByText(/Some of the changes may already be in the database/)).toBeTruthy();
  });

  it("says when another system manager's request waits, and lets it be withdrawn", async () => {
    const user = userEvent.setup();
    const sent = server({
      "GET /api/system/update": [
        200,
        status({
          request: {
            at: "2026-12-07T05:01:00Z",
            expiresAt: "2026-12-07T05:31:00Z",
            commit: B,
            hostBackupConfirmed: false,
            mine: false,
          },
          progress: null,
        }),
      ],
      "DELETE /api/system/update/git-database": [200, { withdrawn: true }],
    });
    renderAt("/settings/updates");
    expect(await screen.findByText(/Another system manager asked for this install/)).toBeTruthy();
    await user.click(screen.getByRole("button", { name: "Withdraw their request" }));
    await waitFor(() => {
      expect(sent.some((s) => s.method === "DELETE")).toBe(true);
    });
  });

  it("after an install, says it went in", async () => {
    server({
      "GET /api/system/update": [
        200,
        status(
          {
            request: null,
            progress: {
              at: "2026-12-07T05:20:00Z",
              state: "updated",
              commit: B,
              step: null,
              backup: null,
            },
          },
          { ...held, state: "updated", running: B, latest: B, migrations: 0 },
        ),
      ],
    });
    renderAt("/settings/updates");
    expect(
      await screen.findByText(/The database update \(commit .*\) was installed at/),
    ).toBeTruthy();
  });

  it("offers the install again after one from the tab failed, or a run died", async () => {
    server({
      "GET /api/system/update": [
        200,
        status(
          {
            request: null,
            progress: {
              at: "2026-12-07T05:10:00Z",
              state: "failed",
              commit: B,
              step: "building",
              backup: null,
            },
          },
          { ...held, state: "failed" },
        ),
      ],
    });
    renderAt("/settings/updates");
    expect(await screen.findByText(/stopped at .* while building the new version/)).toBeTruthy();
    expect(screen.getByRole("button", { name: "Install update" })).toBeTruthy();
    cleanup();
    server({
      "GET /api/system/update": [
        200,
        status({
          request: null,
          progress: {
            at: "2026-12-07T01:10:00Z",
            state: "migrating",
            commit: B,
            step: null,
            backup: null,
            stale: true,
          },
        }),
      ],
    });
    renderAt("/settings/updates");
    expect(await screen.findByText(/stopped without finishing/)).toBeTruthy();
    expect(screen.getByRole("button", { name: "Install update" })).toBeTruthy();
  });

  it("hands the password to the server's courier and says the page may close (S-330)", async () => {
    const user = userEvent.setup();
    let held = false;
    const sent = server({
      "GET /api/system/update": () => [
        200,
        status(
          held
            ? {
                request: {
                  at: "2026-12-07T05:01:00Z",
                  expiresAt: "2026-12-07T05:31:00Z",
                  commit: B,
                  hostBackupConfirmed: false,
                  mine: true,
                },
                progress: null,
                courier: {
                  state: "holding",
                  at: new Date().toISOString(),
                  startedAt: new Date().toISOString(),
                  reason: null,
                  stale: false,
                },
              }
            : { request: null, progress: null, courier: null },
        ),
      ],
      "POST /api/system/update/git-database": [
        200,
        { ticket: TICKET, at: "2026-12-07T05:01:00Z", expiresAt: "2026-12-07T05:31:00Z" },
      ],
      "POST /api/system/update/git-database/password": () => {
        held = true;
        return [202, { accepted: false, held: true }];
      },
    });
    renderAt("/settings/updates");
    await startInstall(user);
    expect(screen.getByText(/You don't need to keep this page open/)).toBeTruthy();
    await user.type(screen.getByLabelText(/The database owner's user name/), "oculus_owner");
    await user.type(screen.getByLabelText(/The database owner's password/), PASSWORD);
    await user.click(screen.getByRole("button", { name: "Update" }));
    expect(await screen.findByText(/The server holds the owner's password in memory/)).toBeTruthy();
    expect(screen.getByText(/You can leave this page/)).toBeTruthy();
    // Sent once, then forgotten: no field holds it, no storage, no more offers.
    const offers = sent.filter((x) => x.path === "/api/system/update/git-database/password");
    expect(offers).toHaveLength(1);
    expect(
      screen.queryAllByDisplayValue(PASSWORD).length +
        [localStorage, sessionStorage]
          .flatMap((store) => Object.keys(store).map((k) => store.getItem(k) ?? ""))
          .filter((v) => v.includes(PASSWORD)).length,
    ).toBe(0);
  });

  describe("an install the server's courier held (S-1863, S-1864)", () => {
    const REQUEST = {
      at: "2026-12-07T05:01:00Z",
      expiresAt: "2099-12-07T05:31:00Z",
      commit: B,
      hostBackupConfirmed: false,
      mine: true,
    };
    const STARTED = "2026-12-07T05:01:05Z";
    const holding = {
      state: "holding",
      at: STARTED,
      startedAt: STARTED,
      reason: null,
      stale: false,
    };
    /** Asks for the install and gives the password, which the courier takes. */
    async function hold(read: () => Reply) {
      const user = userEvent.setup();
      const state = { held: false };
      const sent = server({
        "GET /api/system/update": () =>
          state.held ? read() : [200, status({ request: null, progress: null, courier: null })],
        "POST /api/system/update/git-database": [
          200,
          { ticket: TICKET, at: REQUEST.at, expiresAt: REQUEST.expiresAt },
        ],
        "POST /api/system/update/git-database/password": () => {
          state.held = true;
          return [202, { accepted: false, held: true, courierStartedAt: STARTED }];
        },
        "DELETE /api/system/update/git-database": () => {
          state.held = false;
          return [200, { withdrawn: true }];
        },
      });
      renderAt("/settings/updates");
      await startInstall(user);
      await user.type(screen.getByLabelText(/The database owner's user name/), "oculus_owner");
      await user.type(screen.getByLabelText(/The database owner's password/), PASSWORD);
      await user.click(screen.getByRole("button", { name: "Update" }));
      await screen.findByText(/The server holds the owner's password in memory/);
      return { user, sent };
    }

    it("offers Install again once it is withdrawn", async () => {
      const { user } = await hold(() => [
        200,
        status({ request: REQUEST, progress: null, courier: holding }),
      ]);
      await user.click(screen.getByRole("button", { name: "Withdraw" }));
      expect(await screen.findByRole("button", { name: "Install update" })).toHaveProperty(
        "disabled",
        false,
      );
      // And it opens the form again.
      await startInstall(user);
      expect(await screen.findByLabelText(/The database owner's password/)).toBeTruthy();
    });

    it("offers Install again once it has failed", async () => {
      let reads = 0;
      await hold(() => {
        reads += 1;
        return reads < 2
          ? [200, status({ request: REQUEST, progress: null, courier: holding })]
          : [
              200,
              status(
                {
                  request: null,
                  progress: {
                    at: "2026-12-07T05:09:00Z",
                    state: "failed",
                    commit: B,
                    step: "migrating",
                    backup: null,
                    kind: "database",
                    steps: [],
                  },
                  courier: { ...holding, state: "delivered" },
                },
                { ...held, state: "failed" },
              ),
            ];
      });
      const again = await screen.findByRole(
        "button",
        { name: "Install update" },
        { timeout: 9000 },
      );
      expect(again).toHaveProperty("disabled", false);
      expect(screen.queryByRole("button", { name: "Withdraw" })).toBeNull();
    }, 15_000);

    it("keeps the page as it is when one look at the status fails", async () => {
      let reads = 0;
      await hold(() => {
        reads += 1;
        return reads < 2
          ? [200, status({ request: REQUEST, progress: null, courier: holding })]
          : [400, { error: "bad_request" }];
      });
      await waitFor(
        () => {
          expect(reads).toBeGreaterThan(1);
        },
        { timeout: 9000 },
      );
      await waitFor(() => {
        expect(screen.getByRole("alert")).toBeTruthy();
      });
      expect(screen.getByText(/The server holds the owner's password in memory/)).toBeTruthy();
      expect(screen.getByRole("button", { name: "Withdraw" })).toBeTruthy();
    }, 15_000);
  });

  it("asks about the backup afresh each time Install is pressed (S-1869)", async () => {
    const user = userEvent.setup();
    server({ "GET /api/system/update": [200, status({ request: null, progress: null })] });
    renderAt("/settings/updates");
    await user.click(await screen.findByRole("button", { name: "Install update" }));
    const first = await screen.findByRole("dialog", { name: "Back up the database first?" });
    await user.click(within(first).getByRole("radio", { name: /No, install without a backup/ }));
    await user.click(within(first).getByRole("checkbox"));
    await user.click(within(first).getByRole("button", { name: "Cancel" }));
    await user.click(await screen.findByRole("button", { name: "Install update" }));
    const again = await screen.findByRole("dialog", { name: "Back up the database first?" });
    expect(within(again).getByRole("radio", { name: /Yes, back up first/ })).toHaveProperty(
      "checked",
      true,
    );
    expect(within(again).queryByRole("checkbox")).toBeNull();
  });

  it("says plainly to keep the page open when the server can't hold the password (S-330)", async () => {
    const user = userEvent.setup();
    server({
      "GET /api/system/update": [200, status({ request: null, progress: null, courier: null })],
      "POST /api/system/update/git-database": [
        200,
        { ticket: TICKET, at: "2026-12-07T05:01:00Z", expiresAt: "2026-12-07T05:31:00Z" },
      ],
      "POST /api/system/update/git-database/password": [409, { error: "update_job_not_waiting" }],
    });
    renderAt("/settings/updates");
    await startInstall(user);
    await user.type(screen.getByLabelText(/The database owner's user name/), "oculus_owner");
    await user.type(screen.getByLabelText(/The database owner's password/), PASSWORD);
    await user.click(screen.getByRole("button", { name: "Update" }));
    expect(
      await screen.findByText(
        /couldn't hold the password for the update job, so keep this page open/,
      ),
    ).toBeTruthy();
  });

  it("shows each step, how long it has run and that it is still alive (S-330)", async () => {
    const started = new Date(Date.now() - 125_000).toISOString().replace(/\.\d{3}Z$/, "Z");
    const backing = new Date(Date.now() - 20_000).toISOString().replace(/\.\d{3}Z$/, "Z");
    server({
      "GET /api/system/update": [
        200,
        status({
          request: null,
          courier: null,
          progress: {
            at: backing,
            state: "backing_up",
            commit: B,
            step: "backing_up",
            backup: null,
            startedAt: started,
            kind: "database",
            steps: [
              { step: "building", at: started },
              { step: "backing_up", at: backing },
            ],
            heartbeatAt: new Date().toISOString().replace(/\.\d{3}Z$/, "Z"),
            stale: false,
            quiet: false,
          },
        }),
      ],
    });
    renderAt("/settings/updates");
    // Every step, done, working or next, under a progress bar (S-365).
    const progress = await screen.findByRole("region", { name: "Update progress" });
    const steps = within(progress).getByRole("list");
    const items = within(steps).getAllByRole("listitem");
    expect(items.map((li) => li.textContent)).toEqual([
      expect.stringMatching(/^Getting the new version readyDone/),
      expect.stringMatching(/^Backing up the databaseWorking…/),
      "Applying the database changesNext",
      "Giving the site's database user its rightsNext",
      "Copying the admin's files into placeNext",
      "Switching to the new versionNext",
    ]);
    expect(items[1]?.getAttribute("aria-current")).toBe("step");
    expect(screen.getByRole("progressbar").getAttribute("aria-valuenow")).toBe("17");
    expect(screen.getByText(/You can leave this page/)).toBeTruthy();
    expect(screen.getByText(/2 min \d+ s ago/)).toBeTruthy();
    expect(screen.getByRole("button", { name: "Installing…" })).toHaveProperty("disabled", true);
  });

  it("says the update didn't finish when the job stopped partway (T-125b)", async () => {
    const started = new Date(Date.now() - 900_000).toISOString().replace(/\.\d{3}Z$/, "Z");
    server({
      "GET /api/system/update": [
        200,
        status({
          request: null,
          courier: null,
          progress: {
            at: started,
            state: "backing_up",
            commit: B,
            step: "backing_up",
            backup: null,
            startedAt: started,
            kind: "database",
            steps: [{ step: "backing_up", at: started }],
            heartbeatAt: started,
            stale: false,
            quiet: true,
            stopped: true,
          },
        }),
      ],
    });
    renderAt("/settings/updates");
    expect(await screen.findByText(/The update didn't finish/)).toBeTruthy();
    expect(screen.queryByText(/No sign of life/)).toBeNull();
  });

  it("asks for the password again when the job refuses what the courier carried (S-330)", async () => {
    const user = userEvent.setup();
    const STARTED = "2026-12-07T05:02:00Z";
    let refused = false;
    let offers = 0;
    // The request shows once it is made (S-622: while it waits, Install is hidden).
    let asked = false;
    server({
      "GET /api/system/update": () => [
        200,
        status({
          request: asked
            ? {
                at: "2026-12-07T05:01:00Z",
                expiresAt: "2026-12-07T05:31:00Z",
                commit: B,
                hostBackupConfirmed: false,
                mine: true,
              }
            : null,
          progress: null,
          courier: {
            state: refused ? "refused" : "holding",
            at: STARTED,
            startedAt: STARTED,
            reason: refused ? "wrong_password" : null,
            stale: false,
          },
        }),
      ],
      "POST /api/system/update/git-database": () => {
        asked = true;
        return [
          200,
          { ticket: TICKET, at: "2026-12-07T05:01:00Z", expiresAt: "2026-12-07T05:31:00Z" },
        ];
      },
      "POST /api/system/update/git-database/password": () => {
        offers += 1;
        if (offers === 1) {
          refused = true;
          return [202, { accepted: false, held: true, courierStartedAt: STARTED }];
        }
        return [200, { accepted: true }];
      },
    });
    renderAt("/settings/updates");
    // Another system manager's request isn't this one: the page shows its own.
    await startInstall(user);
    await user.type(screen.getByLabelText(/The database owner's user name/), "oculus_owner");
    await user.type(screen.getByLabelText(/The database owner's password/), "first try");
    await user.click(screen.getByRole("button", { name: "Update" }));
    expect(
      await screen.findByText(/The database refused that password/, {}, { timeout: 8000 }),
    ).toBeTruthy();
    await user.type(screen.getByLabelText(/The database owner's password/), "second try");
    await user.click(screen.getByRole("button", { name: "Send" }));
    await waitFor(() => {
      expect(offers).toBe(2);
    });
  }, 15_000);
});

describe("the owner's sign-in saved on the server, an option (S-598)", () => {
  const SAVED = { owner: "saved_owner", savedAt: "2026-12-15T23:00:00Z", mine: true, opens: true };
  const route = (dbUpdate: unknown): Record<string, Reply> => ({
    "GET /api/system/update": [200, status(dbUpdate)],
    "POST /api/system/update/git-database": [
      200,
      { ticket: TICKET, at: "2026-12-07T05:01:00Z", expiresAt: "2026-12-07T05:31:00Z" },
    ],
    "POST /api/system/update/git-database/password": [200, { accepted: true }],
    "PUT /api/system/update/owner-sign-in": [200, { saved: SAVED }],
    "DELETE /api/system/update/owner-sign-in": [200, { forgotten: true }],
  });

  it("installs with the saved sign-in: no password asked for or sent", async () => {
    const user = userEvent.setup();
    const sent = server(route({ request: null, progress: null, saved: SAVED, canSave: true }));
    renderAt("/settings/updates");
    await startInstall(user);
    expect(await screen.findByText(/saved on this server \(user saved_owner\)/)).toBeTruthy();
    expect(screen.queryByLabelText(/The database owner's password/)).toBeNull();
    await user.click(screen.getByRole("button", { name: "Update" }));
    await waitFor(() => {
      expect(sent.some((s) => s.path === "/api/system/update/git-database")).toBe(true);
    });
    const asked = sent.find((s) => s.path === "/api/system/update/git-database");
    expect(asked?.body).toMatchObject({ commit: B, useSaved: true });
    expect(await screen.findByText(/install it with the saved sign-in/)).toBeTruthy();
    expect(sent.some((s) => s.path === "/api/system/update/git-database/password")).toBe(false);
  });

  it("remembers the sign-in when asked at the install, then installs with it", async () => {
    const user = userEvent.setup();
    const sent = server(
      route({
        request: null,
        progress: null,
        ownerRole: "saved_owner",
        saved: null,
        canSave: true,
      }),
    );
    renderAt("/settings/updates");
    await startInstall(user);
    await user.type(await screen.findByLabelText(/The database owner's password/), PASSWORD);
    await user.click(screen.getByRole("checkbox", { name: /Remember the owner's sign-in/ }));
    await user.click(screen.getByRole("button", { name: "Update" }));
    await waitFor(() => {
      expect(sent.some((s) => s.path === "/api/system/update/git-database")).toBe(true);
    });
    const save = sent.find(
      (s) => s.path === "/api/system/update/owner-sign-in" && s.method === "PUT",
    );
    expect(save?.body).toEqual({ owner: "saved_owner", password: PASSWORD });
    const asked = sent.find((s) => s.path === "/api/system/update/git-database");
    expect(asked?.body).toMatchObject({ useSaved: true });
    expect(sent.some((s) => s.path === "/api/system/update/git-database/password")).toBe(false);
    expect(JSON.stringify(window.localStorage)).not.toContain(PASSWORD);
    expect(JSON.stringify(window.sessionStorage)).not.toContain(PASSWORD);
  });

  it("doesn't offer remembering where the server can't save it", async () => {
    const user = userEvent.setup();
    server(route({ request: null, progress: null, saved: null, canSave: false }));
    renderAt("/settings/updates");
    await startInstall(user);
    await screen.findByLabelText(/The database owner's password/);
    expect(screen.queryByRole("checkbox", { name: /Remember the owner's sign-in/ })).toBeNull();
    expect(screen.queryByRole("region", { name: "Saved database owner sign-in" })).toBeNull();
  });

  it("forgets the saved sign-in after a confirming click", async () => {
    const user = userEvent.setup();
    const sent = server(route({ request: null, progress: null, saved: SAVED, canSave: true }));
    renderAt("/settings/updates");
    const panel = await screen.findByRole("region", { name: "Saved database owner sign-in" });
    expect(within(panel).getByText(/user saved_owner\) is saved on this server/)).toBeTruthy();
    await user.click(within(panel).getByRole("button", { name: "Forget the saved sign-in" }));
    expect(sent.some((s) => s.method === "DELETE")).toBe(false);
    await user.click(within(panel).getByRole("button", { name: "Forget it" }));
    await waitFor(() => {
      expect(
        sent.some((s) => s.path === "/api/system/update/owner-sign-in" && s.method === "DELETE"),
      ).toBe(true);
    });
  });

  it("saves the sign-in from the tab when no update waits, and says when it can't be opened", async () => {
    const user = userEvent.setup();
    const sent = server(
      route({
        request: null,
        progress: null,
        ownerRole: "saved_owner",
        saved: null,
        canSave: true,
      }),
    );
    renderAt("/settings/updates");
    const panel = await screen.findByRole("region", { name: "Saved database owner sign-in" });
    await user.click(within(panel).getByRole("button", { name: "Save the owner's sign-in…" }));
    await user.type(within(panel).getByLabelText(/The database owner's password/), PASSWORD);
    await user.click(within(panel).getByRole("button", { name: "Save" }));
    await waitFor(() => {
      expect(
        sent.some((s) => s.path === "/api/system/update/owner-sign-in" && s.method === "PUT"),
      ).toBe(true);
    });
    cleanup();
    server(
      route({ request: null, progress: null, saved: { ...SAVED, opens: false }, canSave: true }),
    );
    renderAt("/settings/updates");
    expect(await screen.findByText(/can't open it \(its secret key changed\)/)).toBeTruthy();
  });
});

describe("the Updates tab while an install waits for the job (S-622)", () => {
  const SAVED = { owner: "saved_owner", savedAt: "2026-12-15T23:00:00Z", mine: true, opens: true };
  const inMinutes = (m: number) =>
    new Date(Date.now() + m * 60_000).toISOString().replace(/\.\d{3}Z$/, "Z");
  const mine = (expiresAt: string) => ({
    at: "2026-12-07T05:01:00Z",
    expiresAt,
    commit: B,
    hostBackupConfirmed: false,
    mine: true,
  });

  it("keeps a waiting note after a reload: when asked and when it lapses, Withdraw, no Install", async () => {
    const user = userEvent.setup();
    const sent = server({
      "GET /api/system/update": [
        200,
        status({ request: mine(inMinutes(20)), progress: null, saved: SAVED, canSave: true }),
      ],
      "DELETE /api/system/update/git-database": [200, { withdrawn: true }],
    });
    renderAt("/settings/updates");
    expect(await screen.findByText(/the update job takes it within about 5 minutes/)).toBeTruthy();
    expect(screen.getByText(/The request lapses at/)).toBeTruthy();
    expect(screen.getByRole("button", { name: "Installing…" })).toHaveProperty("disabled", true);
    expect(screen.queryByRole("button", { name: "Install update" })).toBeNull();
    expect(screen.queryByRole("button", { name: "Update" })).toBeNull();
    await user.click(screen.getByRole("button", { name: "Withdraw" }));
    await waitFor(() => {
      expect(sent.some((s) => s.method === "DELETE" && s.path.endsWith("git-database"))).toBe(true);
    });
  });

  it("polls while it waits and shows the job's steps once it starts", async () => {
    let reads = 0;
    server({
      "GET /api/system/update": () => {
        reads += 1;
        return [
          200,
          reads < 2
            ? status({ request: mine(inMinutes(20)), progress: null, saved: SAVED, canSave: true })
            : status({
                request: null,
                progress: {
                  at: new Date().toISOString().replace(/\.\d{3}Z$/, "Z"),
                  state: "backing_up",
                  commit: B,
                  step: null,
                  backup: null,
                  kind: "database",
                  steps: [{ step: "backing_up", at: "2026-12-07T05:02:00Z" }],
                },
                saved: SAVED,
                canSave: true,
              }),
        ];
      },
    });
    renderAt("/settings/updates");
    expect(await screen.findByText(/the update job takes it within about 5 minutes/)).toBeTruthy();
    await waitFor(
      () => {
        expect(screen.queryByText(/the update job takes it within about 5 minutes/)).toBeNull();
        expect(screen.getAllByText(/Backing up the database/).length).toBeGreaterThan(0);
      },
      { timeout: 9000 },
    );
  }, 15_000);

  it("says plainly when the job couldn't use the saved sign-in, and offers Install again", async () => {
    server({
      "GET /api/system/update": [
        200,
        status({
          request: null,
          progress: {
            at: "2026-12-07T05:04:00Z",
            state: "saved_refused",
            commit: B,
            step: null,
            backup: null,
          },
          saved: null,
          canSave: true,
        }),
      ],
    });
    renderAt("/settings/updates");
    expect(
      await screen.findByText(/couldn't use the saved owner's sign-in.*nothing changed/),
    ).toBeTruthy();
    expect(screen.getByRole("button", { name: "Install update" })).toHaveProperty(
      "disabled",
      false,
    );
  });

  it("asks with the saved sign-in, then offers Install again when the job refuses it", async () => {
    const user = userEvent.setup();
    let stage: "before" | "asked" | "refused" = "before";
    server({
      "GET /api/system/update": () => [
        200,
        status({
          request: stage === "asked" ? mine(inMinutes(20)) : null,
          progress:
            stage === "refused"
              ? {
                  at: new Date(Date.now() + 1000).toISOString().replace(/\.\d{3}Z$/, "Z"),
                  state: "saved_refused",
                  commit: B,
                  step: null,
                  backup: null,
                }
              : null,
          saved: stage === "refused" ? null : SAVED,
          canSave: true,
        }),
      ],
      "POST /api/system/update/git-database": () => {
        stage = "asked";
        return [
          200,
          {
            ticket: TICKET,
            at: "2026-12-07T05:01:00Z",
            expiresAt: inMinutes(30),
            useSaved: true,
          },
        ];
      },
    });
    renderAt("/settings/updates");
    await startInstall(user);
    await user.click(await screen.findByRole("button", { name: "Update" }));
    expect(await screen.findByText(/the update job takes it within about 5 minutes/)).toBeTruthy();
    expect(screen.getByRole("button", { name: "Installing…" })).toBeTruthy();
    stage = "refused";
    expect(
      await screen.findByText(/couldn't use the saved owner's sign-in/, {}, { timeout: 9000 }),
    ).toBeTruthy();
    await waitFor(() => {
      expect(screen.getByRole("button", { name: "Install update" })).toHaveProperty(
        "disabled",
        false,
      );
    });
  }, 15_000);

  it("says so when the request lapses before the job takes it", async () => {
    let reads = 0;
    const expires = new Date(Date.now() + 1500).toISOString().replace(/\.\d{3}Z$/, "Z");
    server({
      "GET /api/system/update": () => {
        reads += 1;
        return [
          200,
          status({ request: reads < 2 ? mine(expires) : null, progress: null, saved: SAVED }),
        ];
      },
    });
    renderAt("/settings/updates");
    expect(await screen.findByText(/the update job takes it within about 5 minutes/)).toBeTruthy();
    expect(
      await screen.findByText(
        /lapsed at .* before the update job took it/,
        {},
        { timeout: 12_000 },
      ),
    ).toBeTruthy();
    expect(screen.getByRole("button", { name: "Install update" })).toHaveProperty(
      "disabled",
      false,
    );
  }, 20_000);
});
