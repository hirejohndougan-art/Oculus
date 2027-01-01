// @vitest-environment jsdom
// The people screens (T-048): the list with names as text, actions shown
// only where the rights allow, in-page confirmations, D-078's warning before
// a reset link to an account with no second factor in use, the re-entry form
// when the server asks for it, the invitation form (no token anywhere) and
// the audit trail's filters and paging.
import { cleanup, screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { afterEach, describe, expect, it, vi } from "vitest";
import { EMPTY_STAFF_PROFILE } from "@oculus/core/staff-profile-parts";
import { ORG_A, SITE_1, SITE_2, fakeServer, me, renderAt, type Sent } from "../testing.fixtures";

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
const A2 = { ...A1, siteId: SITE_2, siteName: "Invented second site" };
const PERSON = "00000000-0000-4000-8000-0000000000aa";
const GRANT = "00000000-0000-4000-8000-0000000000bb";

const SYSTEM = {
  systemManager: true,
  manageSites: [SITE_1, SITE_2],
  manageAccounts: true,
  inviteSites: [SITE_1, SITE_2],
};
const SITE_MANAGER = {
  systemManager: false,
  manageSites: [SITE_1],
  manageAccounts: false,
  inviteSites: [SITE_1],
};
/** Someone whose own role manages people without being a site manager's. */
const PEOPLE_ROLE = { ...SITE_MANAGER, inviteSites: [] };

function person(extra: Record<string, unknown> = {}) {
  return {
    userId: PERSON,
    displayName: "<b>Bea</b> Invented",
    email: "bea@example.org",
    disabled: false,
    lastSignInAt: null,
    addedAt: "2026-11-01T10:00:00.000Z",
    roles: [
      {
        id: GRANT,
        role: "cataloger",
        siteId: SITE_1,
        scope: null,
        grantedAt: "2026-11-01T10:00:00.000Z",
      },
    ],
    ...extra,
  };
}

const ROLES = {
  roles: [
    {
      role: "site_manager",
      label: "Site manager",
      permissions: ["records.view"],
      grantable: false,
    },
    { role: "cataloger", label: "Cataloger", permissions: ["records.view"], grantable: true },
  ],
};

function server(rights: typeof SYSTEM, detail: Record<string, unknown>, more = {}): Sent[] {
  return fakeServer({
    "GET /api/me": [200, { ...me([A1, A2]), systemAdmin: rights.systemManager }],
    "GET /api/people": [200, { people: [person()], truncated: false, rights }],
    "GET /api/audit?limit=1": [200, { entries: [], next: null }],
    "GET /api/roles": [200, ROLES],
    "GET /api/invitations": [200, { invitations: [] }],
    // The person's page: their profile, then what is managed (S-3330).
    [`GET /api/staff-directory/${PERSON}`]: [
      200,
      {
        person: {
          userId: PERSON,
          displayName: "<b>Bea</b> Invented",
          systemManager: false,
          roles: [],
          profile: EMPTY_STAFF_PROFILE,
          photo: null,
        },
        sites: [],
      },
    ],
    [`GET /api/people/${PERSON}`]: [200, { person: person(), rights, ...detail }],
    ...more,
  });
}

describe("the people list", () => {
  it("shows names as text, links to each person, and offers inviting to system managers", async () => {
    server(SYSTEM, {});
    renderAt("/people");
    const link = await screen.findByRole("link", { name: "<b>Bea</b> Invented" });
    expect(link.getAttribute("href")).toBe(`/directory/${PERSON}`);
    expect(document.querySelector("b")).toBeNull();
    expect(screen.getByText("Cataloger on Invented archive site")).toBeTruthy();
    // No wizard here (nothing said what they may do on a site): the invitation form.
    expect(
      (await screen.findByRole("link", { name: "+ Add a team member" })).getAttribute("href"),
    ).toBe("/people/invite");
    const nav = await screen.findByRole("navigation", { name: "All settings" });
    expect(
      within(nav)
        .getAllByRole("link")
        .map((l) => l.textContent),
      // A system manager also has the Deleted list (S-556b).
    ).toEqual(
      expect.arrayContaining(["People", "Roles", "Audit trail", "Deleted records", "Custom roles"]),
    );
  });

  it("says an email and last sign-in are not shown for someone seen by name only", async () => {
    const nameOnly = { userId: PERSON, displayName: "Lone Invented", roles: [], nameOnly: true };
    server(
      SITE_MANAGER,
      {},
      {
        "GET /api/people": [200, { people: [nameOnly], truncated: false, rights: SITE_MANAGER }],
      },
    );
    renderAt("/people");
    await screen.findByRole("link", { name: "Lone Invented" });
    expect(screen.getAllByText("Not shown")).toHaveLength(2);
    expect(screen.queryByText("never")).toBeNull();
  });

  it("offers no inviting to someone who manages people through another role", async () => {
    server(PEOPLE_ROLE, {});
    renderAt("/people");
    await screen.findByRole("link", { name: "<b>Bea</b> Invented" });
    expect(screen.queryByRole("link", { name: /Add a team member/ })).toBeNull();
    expect(document.querySelector('a[href="/people/invite"]')).toBeNull();
  });

  it("hides the administration links from people the server refuses", async () => {
    fakeServer({
      "GET /api/me": [200, me([A1])],
      "GET /api/people": [403, { error: "not_permitted" }],
      "GET /api/audit?limit=1": [403, { error: "not_permitted" }],
    });
    renderAt(`/sites/${SITE_1}`);
    await screen.findByRole("heading", { level: 1, name: "Items" });
    await waitFor(() => {
      expect(
        within(screen.getByRole("navigation", { name: "Oculus" })).queryByRole("link", {
          name: "Settings",
        }),
      ).toBeNull();
    });
  });
});

describe("a person's page", () => {
  it("shows a site manager only the role actions they may take", async () => {
    server(SITE_MANAGER, {});
    renderAt(`/people/${PERSON}`);
    await screen.findByRole("heading", { level: 1, name: "<b>Bea</b> Invented" });
    expect(await screen.findByRole("button", { name: "Remove…" })).toBeTruthy();
    for (const name of [
      /Disable the account/,
      /Reset two-step/,
      /password reset link/,
      /Sign them out/,
    ]) {
      expect(screen.queryByRole("button", { name })).toBeNull();
    }
  });

  it("shows someone with no role by name only, with no way to give them a role (John, Q-10)", async () => {
    const nameOnly = { userId: PERSON, displayName: "Lone Invented", roles: [], nameOnly: true };
    server(
      SITE_MANAGER,
      {},
      {
        "GET /api/people": [200, { people: [nameOnly], truncated: false, rights: SITE_MANAGER }],
        [`GET /api/people/${PERSON}`]: [200, { person: nameOnly, rights: SITE_MANAGER }],
      },
    );
    renderAt(`/people/${PERSON}`);
    expect(
      await screen.findByText(/A system manager gives a person their first role/),
    ).toBeTruthy();
    expect(screen.queryByRole("form", { name: "Give a role" })).toBeNull();
    expect(screen.queryByText(/Member since/)).toBeNull();
    expect(screen.queryByText(/never/)).toBeNull();
  });

  it("confirms in the page before removing a role, and sends the DELETE only then", async () => {
    const sent = server(
      SITE_MANAGER,
      {},
      {
        [`DELETE /api/role-assignments/${GRANT}`]: [200, { revoked: GRANT }],
      },
    );
    renderAt(`/people/${PERSON}`);
    await userEvent.click(await screen.findByRole("button", { name: "Remove…" }));
    const confirm = screen.getByRole("region", { name: /Remove Cataloger/ });
    expect(document.activeElement).toBe(confirm);
    expect(sent.some((s) => s.method === "DELETE")).toBe(false);
    await userEvent.click(within(confirm).getByRole("button", { name: "Remove the role" }));
    expect(await screen.findByText("The role was removed.")).toBeTruthy();
    expect(sent.filter((s) => s.method === "DELETE")).toHaveLength(1);
  });

  it("warns before a reset link when no second factor is in use (D-078)", async () => {
    const sent = server(
      SYSTEM,
      {
        sessions: [],
        secondStep: { inUse: false, enrolledAt: null, recentAlerts: 0, lastAlertAt: null },
      },
      { [`POST /api/people/${PERSON}/password-reset`]: [200, { expiresAt: "x" }] },
    );
    renderAt(`/people/${PERSON}`);
    await userEvent.click(
      await screen.findByRole("button", { name: "Send a password reset link…" }),
    );
    const confirm = screen.getByRole("region", { name: "Send them a password reset link?" });
    expect(within(confirm).getByText(/take over the account/)).toBeTruthy();
    const send = within(confirm).getByRole("button", { name: "Send the link" });
    expect(send.hasAttribute("disabled")).toBe(true);
    await userEvent.click(
      within(confirm).getByLabelText("I have confirmed who they are another way"),
    );
    await userEvent.click(send);
    await screen.findByText(/reset link is on its way/);
    const post = sent.find((s) => s.path.endsWith("/password-reset"));
    expect(post?.body).toEqual({ confirmMailboxOnly: true });
  });

  it("sends no warning or confirmation flag when a second factor is in use", async () => {
    const sent = server(
      SYSTEM,
      {
        sessions: [],
        secondStep: {
          inUse: true,
          method: "email",
          enrolledAt: "2026-11-01T10:00:00.000Z",
          recentAlerts: 2,
          lastAlertAt: "2026-11-20T10:00:00.000Z",
          alerts: [
            { at: "2026-11-20T10:00:00.000Z", failures: 15, notice: "covered" },
            { at: "2026-11-20T09:00:00.000Z", failures: 5, notice: "emailed" },
          ],
        },
      },
      { [`POST /api/people/${PERSON}/password-reset`]: [200, { expiresAt: "x" }] },
    );
    renderAt(`/people/${PERSON}`);
    expect(await screen.findByText(/typed wrong codes for this account 2 times/)).toBeTruthy();
    // T-104c: how the person's two-step sign-in works.
    expect(screen.getByText(/with codes sent by email\./)).toBeTruthy();
    const listed = screen.getByRole("list", { name: "Recent wrong-code alerts" });
    expect(listed.textContent).toContain("15 wrong codes, covered by an earlier email");
    expect(listed.textContent).toContain("5 wrong codes, emailed to them and the system managers");
    await userEvent.click(screen.getByRole("button", { name: "Send a password reset link…" }));
    expect(screen.queryByText(/take over the account/)).toBeNull();
    await userEvent.click(screen.getByRole("button", { name: "Send the link" }));
    await screen.findByText(/reset link is on its way/);
    expect(sent.find((s) => s.path.endsWith("/password-reset"))?.body).toEqual({});
  });

  it("warns on a system manager's page while they use emailed codes, and not otherwise (S-163)", async () => {
    const step = (method: string) => ({
      inUse: true,
      method,
      enrolledAt: "2026-11-01T10:00:00.000Z",
      recentAlerts: 0,
      lastAlertAt: null,
    });
    server(SYSTEM, {
      person: { ...person(), systemAdmin: true },
      sessions: [],
      secondStep: step("email"),
    });
    renderAt(`/people/${PERSON}`);
    const note = await screen.findByText(/This system manager signs in with emailed codes/);
    expect(note.textContent).toContain("less secure than an authenticator app");
    expect(note.textContent).toContain("can't reset other people's authenticator apps");
    expect(note.textContent).toContain("recommended, not required");
    cleanup();
    server(SYSTEM, {
      person: { ...person(), systemAdmin: true },
      sessions: [],
      secondStep: step("authenticator"),
    });
    renderAt(`/people/${PERSON}`);
    await screen.findByText(/with an authenticator app\./);
    expect(screen.queryByText(/This system manager signs in with emailed codes/)).toBeNull();
    cleanup();
    server(SYSTEM, { sessions: [], secondStep: step("email") });
    renderAt(`/people/${PERSON}`);
    await screen.findByText(/with codes sent by email\./);
    expect(screen.queryByText(/This system manager signs in with emailed codes/)).toBeNull();
  });

  it("asks for the password and a code again when the server wants it, then retries", async () => {
    let calls = 0;
    const sent = server(
      SYSTEM,
      {
        sessions: [],
        secondStep: { inUse: true, enrolledAt: null, recentAlerts: 0, lastAlertAt: null },
      },
      {
        [`POST /api/people/${PERSON}/disable`]: () => {
          calls += 1;
          return calls === 1
            ? [403, { error: "reauthentication_required" }]
            : [200, { changed: true }];
        },
        "POST /api/reauthenticate": [200, { session: { csrfToken: "n".repeat(43) } }],
      },
    );
    renderAt(`/people/${PERSON}`);
    await userEvent.click(await screen.findByRole("button", { name: "Disable the account…" }));
    await userEvent.click(screen.getByRole("button", { name: "Disable the account" }));
    const form = await screen.findByRole("form", { name: "Confirm it's you" });
    await userEvent.type(within(form).getByLabelText("Your password"), "Invented password 1");
    await userEvent.type(
      within(form).getByLabelText("Code from your app, or a recovery code"),
      "123456",
    );
    await userEvent.click(within(form).getByRole("button", { name: "Confirm and continue" }));
    expect(await screen.findByText(/account is disabled and signed out/)).toBeTruthy();
    expect(sent.find((s) => s.path === "/api/reauthenticate")?.body).toEqual({
      password: "Invented password 1",
      code: "123456",
    });
    expect(calls).toBe(2);
  });

  it("confirms with the provider the person signed in with, in a new tab, then their code (S-442)", async () => {
    const replace = vi.fn();
    const tab = { opener: window as unknown, location: { replace }, close: vi.fn() };
    const open = vi.spyOn(window, "open").mockReturnValue(tab as unknown as Window);
    let calls = 0;
    const sent = server(
      SYSTEM,
      {},
      {
        [`POST /api/people/${PERSON}/disable`]: () => {
          calls += 1;
          return calls === 1
            ? [403, { error: "reauthentication_required" }]
            : [200, { changed: true }];
        },
        "GET /api/reauthenticate/provider": [200, { provider: { id: "p", label: "Workspace" } }],
        "POST /api/reauthenticate/provider/start": [200, { url: "https://idp.example.org/a" }],
        "POST /api/reauthenticate": [200, { session: { csrfToken: "n".repeat(43) } }],
      },
    );
    renderAt(`/people/${PERSON}`);
    await userEvent.click(await screen.findByRole("button", { name: "Disable the account…" }));
    await userEvent.click(screen.getByRole("button", { name: "Disable the account" }));
    const form = await screen.findByRole("form", { name: "Confirm it's you" });
    await userEvent.click(
      await within(form).findByRole("button", { name: "Confirm with Workspace instead" }),
    );
    expect(await within(form).findByText(/Sign in with Workspace in the new tab/)).toBeTruthy();
    expect(replace).toHaveBeenCalledWith("https://idp.example.org/a");
    expect(tab.opener).toBeNull();
    expect(within(form).queryByLabelText("Your password")).toBeNull();
    await userEvent.type(
      within(form).getByLabelText("Code from your app, or a recovery code"),
      "123456",
    );
    await userEvent.click(within(form).getByRole("button", { name: "Confirm and continue" }));
    expect(await screen.findByText(/account is disabled and signed out/)).toBeTruthy();
    expect(sent.find((s) => s.path === "/api/reauthenticate")?.body).toEqual({
      with: "provider",
      code: "123456",
    });
    open.mockRestore();
  });

  it("shows a person's organization account and unties it after a confirmation (S-444)", async () => {
    let tied = true;
    const sent = server(
      SYSTEM,
      {},
      {
        [`GET /api/people/${PERSON}/sign-in-accounts`]: () => [
          200,
          {
            accounts: tied
              ? [
                  {
                    providerId: "p-1",
                    label: "Workspace",
                    enabled: true,
                    linkedAt: "2026-12-01T10:00:00Z",
                  },
                ]
              : [],
          },
        ],
        [`POST /api/people/${PERSON}/sign-in-accounts/p-1/untie`]: () => {
          tied = false;
          return [200, { ended: 1 }];
        },
      },
    );
    renderAt(`/people/${PERSON}`);
    expect(await screen.findByRole("heading", { name: "Organization accounts" })).toBeTruthy();
    await userEvent.click(screen.getByRole("button", { name: "Untie" }));
    expect(sent.some((s) => s.path.endsWith("/untie"))).toBe(false);
    await userEvent.click(screen.getByRole("button", { name: "Untie the account" }));
    expect(await screen.findByText(/Untied\. They can sign in with Workspace again/)).toBeTruthy();
    await waitFor(() => {
      expect(screen.queryByRole("heading", { name: "Organization accounts" })).toBeNull();
    });
  });

  it("resets two-step sign-in with the admin's own code, typed in the confirmation", async () => {
    const sent = server(
      SYSTEM,
      {
        sessions: [],
        secondStep: { inUse: true, enrolledAt: null, recentAlerts: 0, lastAlertAt: null },
      },
      {
        [`POST /api/people/${PERSON}/reset-two-step`]: [
          200,
          { hadFactor: true, ended: 1, delivered: true },
        ],
      },
    );
    renderAt(`/people/${PERSON}`);
    await userEvent.click(await screen.findByRole("button", { name: "Reset two-step sign-in…" }));
    const confirm = screen.getByRole("region", { name: "Reset their two-step sign-in?" });
    await userEvent.type(
      within(confirm).getByLabelText(/Your own code/),
      "ABCD-EFGH-JKMN-PQRS-TVWX-YZ01",
    );
    await userEvent.click(within(confirm).getByRole("button", { name: "Reset two-step sign-in" }));
    await screen.findByText(/set-up code is on its way/);
    expect(sent.find((s) => s.path.endsWith("/reset-two-step"))?.body).toEqual({
      recoveryCode: "ABCD-EFGH-JKMN-PQRS-TVWX-YZ01",
    });
  });

  it("resets without a code for a system manager on the password alone, never an authenticator (S-309)", async () => {
    const passwordOnlyMe = {
      "GET /api/me": [200, { ...me([A1, A2]), systemAdmin: true, passwordOnly: true }],
    };
    const sent = server(
      SYSTEM,
      {
        sessions: [],
        secondStep: {
          inUse: true,
          method: "email",
          enrolledAt: null,
          recentAlerts: 0,
          lastAlertAt: null,
        },
      },
      {
        ...passwordOnlyMe,
        [`POST /api/people/${PERSON}/reset-two-step`]: [
          200,
          { hadFactor: true, ended: 1, delivered: true },
        ],
      },
    );
    renderAt(`/people/${PERSON}`);
    await userEvent.click(await screen.findByRole("button", { name: "Reset two-step sign-in…" }));
    const confirm = screen.getByRole("region", { name: "Reset their two-step sign-in?" });
    expect(within(confirm).queryByLabelText(/Your own code/)).toBeNull();
    await userEvent.click(within(confirm).getByRole("button", { name: "Reset two-step sign-in" }));
    await screen.findByText(/set-up code is on its way/);
    expect(sent.find((s) => s.path.endsWith("/reset-two-step"))?.body).toEqual({});
    cleanup();

    server(
      SYSTEM,
      {
        sessions: [],
        secondStep: {
          inUse: true,
          method: "authenticator",
          enrolledAt: null,
          recentAlerts: 0,
          lastAlertAt: null,
        },
      },
      passwordOnlyMe,
    );
    renderAt(`/people/${PERSON}`);
    await userEvent.click(await screen.findByRole("button", { name: "Reset two-step sign-in…" }));
    const again = screen.getByRole("region", { name: "Reset their two-step sign-in?" });
    expect(within(again).getByText(/you can.t reset someone.s\s+authenticator app/)).toBeTruthy();
    expect(
      within(again)
        .getByRole("button", { name: "Reset two-step sign-in" })
        .hasAttribute("disabled"),
    ).toBe(true);
  });
});

describe("system managers on a person's page (T-150d)", () => {
  const REMOVAL = "00000000-0000-4000-8000-0000000000cc";
  const OTHER = "00000000-0000-4000-8000-0000000000dd";
  const removal = (requestedBy: string) => ({
    id: REMOVAL,
    userId: PERSON,
    userName: "Bea Invented",
    userEmail: "bea@example.org",
    action: "disable",
    requestedBy,
    requestedByName: "Other <i>Invented</i>",
    requestedAt: "2026-12-07T10:00:00.000Z",
    expiresAt: "2026-12-14T10:00:00.000Z",
  });

  it("makes a system manager with the manager's own code", async () => {
    const sent = server(
      SYSTEM,
      { sessions: [] },
      {
        "GET /api/system-manager-removals": [200, { removals: [] }],
        [`POST /api/people/${PERSON}/system-manager`]: [200, { userId: PERSON }],
      },
    );
    renderAt(`/people/${PERSON}`);
    await userEvent.click(await screen.findByRole("button", { name: "Make a system manager…" }));
    const confirm = screen.getByRole("region", { name: "Make them a system manager?" });
    await userEvent.type(within(confirm).getByLabelText(/Your own code/), "123456");
    await userEvent.click(within(confirm).getByRole("button", { name: "Make a system manager" }));
    await screen.findByText(/They are a system manager now/);
    expect(sent.find((s) => s.path.endsWith("/system-manager"))?.body).toEqual({
      confirm: true,
      code: "123456",
    });
  });

  it("asks to make a system manager while there are two, and confirms another's request (S-290)", async () => {
    const sent = server(
      SYSTEM,
      { sessions: [] },
      {
        "GET /api/system-manager-removals": [200, { removals: [] }],
        "GET /api/system-manager-requests": [200, { requests: [], secondNeeded: true }],
        [`POST /api/people/${PERSON}/system-manager-request`]: [201, { requestId: REMOVAL }],
      },
    );
    renderAt(`/people/${PERSON}`);
    await userEvent.click(
      await screen.findByRole("button", { name: "Ask to make a system manager…" }),
    );
    expect(screen.queryByRole("button", { name: "Make a system manager…" })).toBeNull();
    const confirm = screen.getByRole("region", { name: "Ask another system manager to confirm?" });
    await userEvent.click(within(confirm).getByRole("button", { name: "Ask" }));
    await screen.findByText(/every system manager is told by email/);
    expect(sent.find((s) => s.path.endsWith("/system-manager-request"))?.body).toEqual({
      confirm: true,
    });
    cleanup();

    server(
      SYSTEM,
      { sessions: [] },
      {
        "GET /api/system-manager-removals": [200, { removals: [] }],
        "GET /api/system-manager-requests": [
          200,
          {
            secondNeeded: true,
            requests: [
              {
                id: REMOVAL,
                userId: PERSON,
                requestedBy: OTHER,
                requestedByName: "Other <i>Invented</i>",
                requestedAt: "2026-12-07T10:00:00.000Z",
                expiresAt: "2026-12-14T10:00:00.000Z",
              },
            ],
          },
        ],
      },
    );
    renderAt(`/people/${PERSON}`);
    expect(await screen.findByText(/Other <i>Invented<\/i> asked/)).toBeTruthy();
    await userEvent.click(screen.getByRole("button", { name: "Confirm…" }));
    expect(screen.getByRole("region", { name: "Make them a system manager?" })).toBeTruthy();
    expect(screen.getByRole("button", { name: "Cancel the request…" })).toBeTruthy();
  });

  it("asks to disable a system manager, and offers no one-step disabling", async () => {
    const sent = server(
      SYSTEM,
      { person: person({ systemAdmin: true }), sessions: [] },
      {
        "GET /api/system-manager-removals": [200, { removals: [] }],
        [`POST /api/people/${PERSON}/system-manager-removal`]: [201, { removalId: REMOVAL }],
      },
    );
    renderAt(`/people/${PERSON}`);
    await userEvent.click(await screen.findByRole("button", { name: "Ask to demote or disable…" }));
    expect(screen.queryByRole("button", { name: "Disable the account…" })).toBeNull();
    const confirm = screen.getByRole("region", { name: "Ask another system manager to confirm?" });
    await userEvent.click(within(confirm).getByRole("radio", { name: /account is disabled/ }));
    await userEvent.click(within(confirm).getByRole("button", { name: "Ask" }));
    await screen.findByText(/Another system manager confirms it/);
    expect(sent.find((s) => s.path.endsWith("/system-manager-removal"))?.body).toEqual({
      action: "disable",
      confirm: true,
    });
  });

  it("confirms another manager's request with a code, showing names as text", async () => {
    const sent = server(
      SYSTEM,
      { person: person({ systemAdmin: true }), sessions: [] },
      {
        "GET /api/system-manager-removals": [200, { removals: [removal(OTHER)] }],
        [`POST /api/system-manager-removals/${REMOVAL}/confirm`]: [
          200,
          { removalId: REMOVAL, userId: PERSON, action: "disable" },
        ],
      },
    );
    const { container } = renderAt(`/people/${PERSON}`);
    expect(await screen.findByText(/Other <i>Invented<\/i> asked/)).toBeTruthy();
    expect(container.querySelector("i")).toBeNull();
    await userEvent.click(screen.getByRole("button", { name: "Confirm…" }));
    const confirm = screen.getByRole("region", {
      name: "Confirm: disable this system manager's account?",
    });
    await userEvent.type(within(confirm).getByLabelText(/Your own code/), "654321");
    await userEvent.click(within(confirm).getByRole("button", { name: "Confirm" }));
    await screen.findByText(/their account is disabled/);
    expect(sent.find((s) => s.path.endsWith("/confirm"))?.body).toEqual({ code: "654321" });
  });

  it("offers no confirming of one's own request, only cancelling it", async () => {
    const mine = me([A1, A2]).userId;
    const sent = server(
      SYSTEM,
      { person: person({ systemAdmin: true }), sessions: [] },
      {
        "GET /api/system-manager-removals": [200, { removals: [removal(mine)] }],
        [`POST /api/system-manager-removals/${REMOVAL}/cancel`]: [200, { cancelled: true }],
      },
    );
    renderAt(`/people/${PERSON}`);
    await userEvent.click(await screen.findByRole("button", { name: "Cancel the request…" }));
    expect(screen.queryByRole("button", { name: "Confirm…" })).toBeNull();
    const confirm = screen.getByRole("region", { name: "Cancel this request?" });
    await userEvent.click(within(confirm).getByRole("button", { name: "Cancel the request" }));
    await screen.findByText(/The request is canceled/);
    expect(sent.some((s) => s.path.endsWith("/cancel"))).toBe(true);
  });
});

describe("inviting", () => {
  it("sends the address and the life, and shows no link", async () => {
    const sent = server(
      SYSTEM,
      {},
      {
        "POST /api/invitations": [
          201,
          { invitationId: GRANT, email: "new@example.org", expiresAt: "2026-12-01T10:00:00.000Z" },
        ],
      },
    );
    renderAt("/people/invite");
    await userEvent.type(await screen.findByLabelText(/Their email address/), "new@example.org");
    await userEvent.click(screen.getByRole("button", { name: "Send the invitation" }));
    expect(await screen.findByText(/invitation is on its way to new@example.org/)).toBeTruthy();
    expect(sent.find((s) => s.path === "/api/invitations")?.body).toEqual({
      email: "new@example.org",
      expiresInDays: 7,
    });
  });
});

describe("inviting to one's own site (S-3330)", () => {
  it("asks a site manager for the role, on the site they manage, and sends both", async () => {
    const user = userEvent.setup();
    const sent = server(
      SITE_MANAGER,
      {},
      {
        "POST /api/invitations": [
          201,
          { invitationId: GRANT, email: "new@example.org", expiresAt: "2026-12-01T10:00:00.000Z" },
        ],
      },
    );
    renderAt("/people/invite");
    await user.type(await screen.findByLabelText(/Their email address/), "new@example.org");
    const send = screen.getByRole("button", { name: "Send the invitation" });
    expect(send.hasAttribute("disabled")).toBe(true);
    const site = screen.getByLabelText<HTMLSelectElement>("Site", { selector: "#invite-site" });
    expect(
      within(site)
        .getAllByRole("option")
        .map((o) => o.textContent),
    ).toEqual(["Choose a site", "Invented archive site"]);
    await user.selectOptions(await screen.findByLabelText("Role"), "Cataloger");
    await user.click(send);
    expect(await screen.findByText(/invitation is on its way to new@example.org/)).toBeTruthy();
    expect(sent.find((s) => s.method === "POST")?.body).toEqual({
      email: "new@example.org",
      expiresInDays: 7,
      grant: { role: "cataloger", siteId: SITE_1, scope: null },
    });
  });

  it("lists who hasn't come yet, sends again and withdraws", async () => {
    const user = userEvent.setup();
    const grant = { role: "cataloger", siteId: SITE_1, scope: null };
    const waiting = {
      invitationId: GRANT,
      email: "late@example.org",
      grant,
      invitedBy: "Rosa Invented",
      expiresAt: "2026-12-01T10:00:00.000Z",
    };
    const sent = server(
      SITE_MANAGER,
      {},
      {
        "GET /api/invitations": [200, { invitations: [waiting] }],
        "POST /api/invitations": [201, { ...waiting }],
        [`DELETE /api/invitations/${GRANT}`]: [200, { withdrawn: true }],
      },
    );
    renderAt("/people");
    const box = await screen.findByRole("region", { name: "Invited, not here yet" });
    expect(within(box).getByText(/Cataloger on Invented archive site/)).toBeTruthy();
    await user.click(within(box).getByRole("button", { name: "Send again to late@example.org" }));
    expect(await within(box).findByText(/The link before it no longer works/)).toBeTruthy();
    expect(sent.find((s) => s.method === "POST")?.body).toEqual({
      email: "late@example.org",
      expiresInDays: 7,
      grant,
    });
    await user.click(
      within(box).getByRole("button", { name: "Withdraw it: the invitation to late@example.org" }),
    );
    expect(sent.some((s) => s.method === "DELETE")).toBe(false);
    await user.click(
      within(
        within(box).getByRole("region", { name: "Withdraw the invitation to late@example.org?" }),
      ).getByRole("button", { name: "Withdraw it" }),
    );
    expect(await within(box).findByText(/was withdrawn/)).toBeTruthy();
    expect(sent.some((s) => s.method === "DELETE")).toBe(true);
  });

  it("finds someone by a word, and links the two views of People", async () => {
    const user = userEvent.setup();
    server(SITE_MANAGER, {});
    renderAt("/people");
    await screen.findByRole("link", { name: "<b>Bea</b> Invented" });
    const views = screen.getByRole("navigation", { name: "Views of People" });
    expect(within(views).getByRole("link", { name: "Manage" }).getAttribute("aria-current")).toBe(
      "page",
    );
    await user.type(screen.getByLabelText("Name, email or role"), "nobody");
    expect(screen.queryByRole("link", { name: "<b>Bea</b> Invented" })).toBeNull();
    expect(screen.getByText("0 people")).toBeTruthy();
  });

  it("leaves passwords and accounts to system managers", async () => {
    server(SITE_MANAGER, {});
    renderAt(`/directory/${PERSON}`);
    expect(await screen.findByRole("form", { name: "Give a role" })).toBeTruthy();
    expect(screen.getByText(/are for system managers/)).toBeTruthy();
    expect(screen.queryByRole("button", { name: /password reset|two-step|Disable/ })).toBeNull();
  });
});

describe("the audit trail", () => {
  it("lists changes, filters by person and dates, and pages", async () => {
    const page1 = {
      entries: [
        {
          type: "people",
          at: "2026-11-20T10:00:00.000Z",
          actor: "user:x",
          actorName: "<i>Root</i>",
          eventId: GRANT,
          kind: "role_granted",
          subjectId: PERSON,
          subjectName: "Bea Invented",
          role: "cataloger",
          siteId: SITE_1,
          scope: null,
          invitedEmail: null,
        },
      ],
      next: "2026-11-20T10:00:00.000000_e" + GRANT,
    };
    const page2 = {
      entries: [
        {
          type: "record",
          at: "2026-11-19T10:00:00.000Z",
          actor: "system:import",
          actorName: null,
          recordId: PERSON,
          version: 2,
          action: "delete",
          title: "An invented cup",
          kind: "object",
          changedFields: ["date_made", "makers_mark"],
          reason: null,
          deleted: true,
        },
      ],
      next: null,
    };
    const sent = fakeServer({
      "GET /api/me": [200, me([A1])],
      "GET /api/people": [200, { people: [person()], truncated: false, rights: SYSTEM }],
      "GET /api/audit?limit=1": [200, { entries: [], next: null }],
      "GET /api/audit?limit=50": [200, page1],
      "GET /api/templates": [
        200,
        {
          templates: [
            {
              key: "dc-item",
              version: 1,
              template: { fields: [{ key: "date_made", label: "When it was made" }] },
            },
          ],
        },
      ],
      [`GET /api/audit?after=${encodeURIComponent(page1.next)}&limit=50`]: [200, page2],
      [`GET /api/audit?person=${PERSON}&*`]: [200, page2],
    });
    renderAt("/audit");
    expect(
      await screen.findByText("Gave a role to Bea Invented: Cataloger on Invented archive site"),
    ).toBeTruthy();
    expect(screen.getByText("<i>Root</i>")).toBeTruthy();
    expect(document.querySelector("i")).toBeNull();
    await userEvent.click(screen.getByRole("button", { name: "Show older changes" }));
    expect(
      await screen.findByText(/Deleted “An invented cup” \(version 2, since deleted\)/),
    ).toBeTruthy();
    // By its label, or in words when no template has it (S-3710): never the key.
    expect(await screen.findByText(/When it was made, Makers mark/)).toBeTruthy();
    await userEvent.selectOptions(screen.getByLabelText("Person"), PERSON);
    await userEvent.type(screen.getByLabelText("From"), "2026-11-01");
    await userEvent.type(screen.getByLabelText("To"), "2026-11-20");
    await userEvent.click(screen.getByRole("button", { name: "Show" }));
    await waitFor(() => {
      expect(sent.some((s) => s.path.startsWith(`/api/audit?person=${PERSON}&from=`))).toBe(true);
    });
  });

  it("shows a site's password being set and a wrong one typed, naming the site (T-019d3)", async () => {
    fakeServer({
      "GET /api/me": [200, { ...me([A1]), systemAdmin: true }],
      "GET /api/people": [200, { people: [person()], truncated: false, rights: SYSTEM }],
      "GET /api/audit?limit=1": [200, { entries: [], next: null }],
      "GET /api/audit?limit=50": [
        200,
        {
          entries: [
            {
              type: "site_password",
              at: "2026-11-30T10:00:00.000Z",
              actor: "user:x",
              actorName: "Bea Invented",
              eventId: GRANT,
              kind: "unlock_failed",
              siteId: SITE_1,
              version: 1,
            },
            {
              type: "site_password",
              at: "2026-11-30T09:00:00.000Z",
              actor: "user:y",
              actorName: "Root Invented",
              eventId: PERSON,
              kind: "password_set",
              siteId: SITE_1,
              version: 1,
            },
            {
              type: "site_password",
              at: "2026-11-30T08:00:00.000Z",
              actor: "user:x",
              actorName: "Bea Invented",
              eventId: SITE_1,
              kind: "unlocked",
              siteId: SITE_1,
              version: 1,
            },
          ],
          next: null,
        },
      ],
    });
    renderAt("/audit");
    expect(
      await screen.findByText("Typed a wrong password for Invented archive site"),
    ).toBeTruthy();
    expect(screen.getByText("Set the password of Invented archive site")).toBeTruthy();
    expect(screen.getByText("Entered the password of Invented archive site")).toBeTruthy();
  });

  it("says in words when a custom role was made, changed or deleted (T-041g2)", async () => {
    const role = {
      type: "custom_role",
      actor: "user:y",
      actorName: "Root Invented",
      roleKey: "describer",
    };
    fakeServer({
      "GET /api/me": [200, { ...me([A1]), systemAdmin: true }],
      "GET /api/people": [200, { people: [person()], truncated: false, rights: SYSTEM }],
      "GET /api/audit?limit=1": [200, { entries: [], next: null }],
      "GET /api/audit?limit=50": [
        200,
        {
          entries: [
            {
              ...role,
              at: "2026-11-30T12:00:00.000Z",
              eventId: GRANT,
              kind: "role_deleted",
              label: "Describer, senior",
              permissions: ["records.view", "records.edit"],
              grants: 2,
              movedTo: "cataloger",
            },
            {
              ...role,
              at: "2026-11-30T11:00:00.000Z",
              eventId: PERSON,
              kind: "role_changed",
              label: "Describer, senior",
              permissions: ["records.view", "records.edit"],
              grants: 1,
              movedTo: null,
            },
            {
              ...role,
              at: "2026-11-30T10:00:00.000Z",
              eventId: SITE_1,
              kind: "role_created",
              label: "Describer",
              permissions: ["records.view"],
              grants: 0,
              movedTo: null,
            },
          ],
          next: null,
        },
      ],
    });
    renderAt("/audit");
    expect(
      await screen.findByText(
        "Deleted the role “Describer, senior”; moved 2 grants of it to the role Cataloger",
      ),
    ).toBeTruthy();
    expect(
      screen.getByText("Changed the role “Describer, senior” (held through 1 grant)"),
    ).toBeTruthy();
    expect(screen.getByText("Made the role “Describer” (nobody held it)")).toBeTruthy();
    // The permissions in the admin's own words, never their codes.
    expect(screen.getByText("It allows: See records")).toBeTruthy();
    expect(screen.getAllByText(/^It allow(s|ed): See records, /)).toHaveLength(2);
    expect(screen.queryByText(/records\.view/)).toBeNull();
  });

  it("shows installs and rollbacks of Oculus and purge steps, from the admin and the command line", async () => {
    fakeServer({
      "GET /api/me": [200, { ...me([A1]), systemAdmin: true }],
      "GET /api/people": [200, { people: [person()], truncated: false, rights: SYSTEM }],
      "GET /api/audit?limit=1": [200, { entries: [], next: null }],
      "GET /api/audit?limit=50": [
        200,
        {
          entries: [
            {
              type: "system",
              at: "2026-11-25T10:00:00.000Z",
              actor: "command_line",
              actorName: null,
              eventId: GRANT,
              kind: "update_installed",
              version: "1.3.0",
              fromVersion: null,
            },
            {
              type: "system",
              at: "2026-11-24T10:00:00.000Z",
              actor: "user:x",
              actorName: "Root Invented",
              eventId: PERSON,
              kind: "update_rolled_back",
              version: "1.1.0",
              fromVersion: "1.2.0",
            },
            {
              type: "system",
              at: "2026-11-23T10:00:00.000Z",
              actor: "timer",
              actorName: null,
              eventId: "00000000-0000-4000-8000-0000000000f1",
              kind: "files_trashed",
              version: "",
              fromVersion: null,
              files: 3,
              bytes: 3 * 1024 * 1024,
            },
            {
              type: "system",
              at: "2026-11-23T09:00:00.000Z",
              actor: "command_line",
              actorName: null,
              eventId: "00000000-0000-4000-8000-0000000000f2",
              kind: "second_factors_key_lost",
              version: "",
              fromVersion: null,
              files: null,
              bytes: null,
              factors: 1,
            },
            // Automatic updates (T-106b, D-208).
            {
              type: "system",
              at: "2026-11-23T08:00:00.000Z",
              actor: "automatic",
              actorName: null,
              eventId: "00000000-0000-4000-8000-0000000000f3",
              kind: "update_downloaded",
              version: "1.4.0",
              fromVersion: "1.3.0",
            },
            {
              type: "system",
              at: "2026-11-23T07:00:00.000Z",
              actor: "automatic",
              actorName: null,
              eventId: "00000000-0000-4000-8000-0000000000f4",
              kind: "update_failed",
              version: "1.3.1",
              fromVersion: "1.3.0",
            },
            {
              type: "system",
              at: "2026-11-23T06:00:00.000Z",
              actor: "user:x",
              actorName: "Another Invented Manager",
              eventId: "00000000-0000-4000-8000-0000000000f5",
              kind: "automatic_updates_on",
              version: "",
              fromVersion: null,
            },
            {
              type: "system",
              at: "2026-11-23T05:30:00.000Z",
              actor: "user:x",
              actorName: "Another Invented Manager",
              eventId: "00000000-0000-4000-8000-0000000000f6",
              kind: "owner_sign_in_saved",
              version: "",
              fromVersion: null,
            },
            {
              type: "system",
              at: "2026-11-23T05:00:00.000Z",
              actor: "automatic",
              actorName: null,
              eventId: "00000000-0000-4000-8000-0000000000f7",
              kind: "owner_sign_in_forgotten",
              version: "",
              fromVersion: null,
            },
          ],
          next: null,
        },
      ],
    });
    renderAt("/audit");
    expect(
      await screen.findByText("Installed Oculus 1.3.0 (from a development build)"),
    ).toBeTruthy();
    // The install and the lost-key reset below.
    expect(screen.getAllByText("The server's command line")).toHaveLength(2);
    expect(screen.getByText("Went back to Oculus 1.1.0 (from 1.2.0)")).toBeTruthy();
    // The saved database owner's sign-in (S-599).
    expect(
      screen.getByText("Saved the database owner's sign-in on the server, for updates"),
    ).toBeTruthy();
    expect(
      screen.getByText("Forgot the saved database owner's sign-in, since the database refused it"),
    ).toBeTruthy();
    expect(
      screen.getByText(
        "Downloaded and checked Oculus 1.4.0, which changes the database: it waits for the command on the server",
      ),
    ).toBeTruthy();
    expect(screen.getByText("An automatic update to Oculus 1.3.1 failed")).toBeTruthy();
    expect(screen.getByText("Turned automatic updates on")).toBeTruthy();
    expect(screen.getAllByText("Oculus (automatically)")).toHaveLength(3);
    // A purge step (S-052).
    expect(screen.getByText("Moved removed files to the trash: 3 files (3.0 MB)")).toBeTruthy();
    // A lost-key reset (S-034g).
    expect(
      screen.getByText(
        "Reset two-step sign-in for everyone after the secret key was lost: 1 set-up revoked",
      ),
    ).toBeTruthy();
    expect(screen.getByText("Root Invented")).toBeTruthy();
    expect(screen.getByText("Oculus's daily clean-up")).toBeTruthy();
  });

  it("shows definitions, files, moves, accessions and share steps (S-064)", async () => {
    const id = (n: number) => `00000000-0000-4000-8000-0000000000${String(n).padStart(2, "0")}`;
    const by = { actor: "user:x", actorName: "Root Invented" };
    fakeServer({
      "GET /api/me": [200, me([A1])],
      "GET /api/people": [200, { people: [person()], truncated: false, rights: SYSTEM }],
      "GET /api/audit?limit=1": [200, { entries: [], next: null }],
      "GET /api/audit?limit=50": [
        200,
        {
          entries: [
            {
              type: "definition",
              at: "2026-11-25T10:00:00.000Z",
              ...by,
              eventId: id(1),
              subject: "identifier_type",
              key: "object_number",
              action: "changed",
              name: "Object no.",
              changes: ["label", "uniqueness"],
            },
            {
              type: "definition",
              at: "2026-11-25T09:00:00.000Z",
              actor: "command_line",
              actorName: null,
              eventId: id(2),
              subject: "site",
              key: A1,
              action: "created",
              name: "Invented Archives",
              changes: [],
            },
            {
              type: "file",
              at: "2026-11-25T08:00:00.000Z",
              ...by,
              eventId: id(3),
              kind: "removed",
              recordId: id(10),
              title: "Invented quilt",
              fileId: id(11),
              bytes: 2048,
            },
            {
              type: "move",
              at: "2026-11-25T07:00:00.000Z",
              ...by,
              eventId: id(4),
              recordId: id(10),
              title: "Invented quilt",
              locationId: id(12),
              locationName: "Shelf A",
            },
            {
              type: "accession",
              at: "2026-11-25T06:00:00.000Z",
              ...by,
              accessionId: id(5),
              version: 2,
              number: "2026.014",
            },
            {
              type: "deed_scan",
              at: "2026-11-25T05:30:00.000Z",
              ...by,
              eventId: id(13),
              kind: "removed",
              accessionId: id(5),
              number: "2026.014",
              fileId: id(14),
              bytes: 20480,
            },
            {
              type: "deed",
              at: "2026-11-25T05:28:00.000Z",
              ...by,
              eventId: id(21),
              accessionId: id(5),
              version: 3,
              number: "2026.014",
              from: "sent",
              to: "signed",
              signedOn: "2026-11-20",
            },
            {
              type: "deed",
              at: "2026-11-25T05:26:00.000Z",
              ...by,
              eventId: id(22),
              accessionId: id(5),
              version: 4,
              number: "2026.014",
              from: "signed",
              to: "signed",
              signedOn: "2026-11-21",
            },
            {
              type: "deed",
              at: "2026-11-25T05:24:00.000Z",
              ...by,
              eventId: id(23),
              accessionId: id(5),
              version: 1,
              number: null,
              from: null,
              to: "not_needed",
              signedOn: null,
            },
            {
              type: "deed_scan",
              at: "2026-11-25T05:20:00.000Z",
              ...by,
              eventId: id(15),
              kind: "attached",
              accessionId: id(16),
              number: null,
              fileId: id(17),
              bytes: 100,
            },
            {
              type: "share",
              at: "2026-11-25T05:00:00.000Z",
              actor: "automatic",
              actorName: null,
              shareId: id(6),
              kind: "deleted",
              recordId: id(13),
              title: null,
              deleted: true,
              targetSiteId: null,
            },
            {
              type: "share",
              at: "2026-11-25T04:00:00.000Z",
              actor: "other_organization",
              actorName: null,
              shareId: id(7),
              kind: "accepted",
              recordId: id(14),
              title: "Invented lamp",
              deleted: false,
              targetSiteId: null,
            },
            {
              type: "share",
              at: "2026-11-25T03:00:00.000Z",
              actor: "other_site",
              actorName: null,
              shareId: id(8),
              kind: "offered",
              recordId: id(15),
              title: null,
              deleted: false,
              targetSiteId: null,
            },
            // Themes (S-073): an install, a new version, a site's settings.
            {
              type: "definition",
              at: "2026-11-25T02:00:00.000Z",
              ...by,
              eventId: id(9),
              subject: "theme",
              key: "invented-reading-room",
              action: "created",
              name: "Invented Reading Room",
              changes: [],
            },
            {
              type: "definition",
              at: "2026-11-25T01:30:00.000Z",
              ...by,
              eventId: id(10),
              subject: "theme",
              key: "invented-reading-room",
              action: "changed",
              name: "Invented Reading Room",
              changes: ["revision", "theme"],
            },
            {
              type: "definition",
              at: "2026-11-25T01:00:00.000Z",
              ...by,
              eventId: id(11),
              subject: "site_theme",
              key: SITE_1,
              action: "created",
              name: null,
              changes: [],
            },
            {
              type: "definition",
              at: "2026-11-25T00:30:00.000Z",
              ...by,
              eventId: id(12),
              subject: "site_theme",
              key: SITE_1,
              action: "changed",
              name: null,
              changes: ["adjustments"],
            },
          ],
          next: null,
        },
      ],
    });
    renderAt("/audit");
    expect(await screen.findByText("Changed the identifier type “Object no.”")).toBeTruthy();
    expect(screen.getByText("Changed: Label, Uniqueness")).toBeTruthy();
    expect(screen.getByText("Added the site “Invented Archives”")).toBeTruthy();
    expect(screen.getByText("Removed a file from “Invented quilt” (2 KB)")).toBeTruthy();
    expect(screen.getByText("Moved “Invented quilt” to “Shelf A”")).toBeTruthy();
    expect(screen.getByText("Saved accession 2026.014 (version 2)")).toBeTruthy();
    expect(screen.getByText("Removed a deed scan from accession 2026.014 (20 KB)")).toBeTruthy();
    expect(screen.getByText("Attached a deed scan to an accession (1 KB)")).toBeTruthy();
    expect(
      screen.getByText(
        "Marked the deed of gift for accession 2026.014 signed (signed on 2026-11-20; it was sent to the donor)",
      ),
    ).toBeTruthy();
    expect(
      screen.getByText(
        "Changed the signing day of the deed of gift for accession 2026.014 (signed on 2026-11-21)",
      ),
    ).toBeTruthy();
    expect(screen.getByText("Marked the deed of gift for an accession not needed")).toBeTruthy();
    expect(screen.getByText("Ended the share (record deleted) of a deleted record")).toBeTruthy();
    expect(screen.getByText("Installed the theme “Invented Reading Room”")).toBeTruthy();
    expect(
      screen.getByText("Installed a new version of the theme “Invented Reading Room”"),
    ).toBeTruthy();
    expect(
      screen.getByText("Set the theme settings of the site “Invented archive site”"),
    ).toBeTruthy();
    expect(
      screen.getByText("Changed the theme settings of the site “Invented archive site”"),
    ).toBeTruthy();
    expect(screen.getByText("Oculus (automatically)")).toBeTruthy();
    expect(screen.getByText("Accepted the share of “Invented lamp”")).toBeTruthy();
    expect(screen.getByText("Someone at the other organization")).toBeTruthy();
    // A share into the viewer's site from another site of the organization (S-070): no title, no name.
    expect(screen.getByText(/ a shared item$/)).toBeTruthy();
    expect(screen.getByText("Someone at the other site")).toBeTruthy();
  });

  it("shows virus scan events: quarantines, rescans and releases with their reasons (S-072)", async () => {
    const id = (n: number) => `00000000-0000-4000-8000-0000000000${String(n).padStart(2, "0")}`;
    fakeServer({
      "GET /api/me": [200, me([A1])],
      "GET /api/people": [200, { people: [person()], truncated: false, rights: SYSTEM }],
      "GET /api/audit?limit=1": [200, { entries: [], next: null }],
      "GET /api/audit?limit=50": [
        200,
        {
          entries: [
            {
              type: "scan",
              at: "2026-11-30T10:00:00.000Z",
              actor: "user:x",
              actorName: "Root Invented",
              eventId: id(1),
              kind: "released",
              sha256: "ab".repeat(32),
              signature: "Oculus.Invented.Marker",
              reason: "The vendor confirmed a false positive.",
              queued: null,
              fileName: "ledger.tif",
              recordId: id(10),
              title: "Invented ledger",
              files: 3,
            },
            {
              type: "scan",
              at: "2026-11-30T09:00:00.000Z",
              actor: "system:virus-scan",
              actorName: null,
              eventId: id(2),
              kind: "infected",
              sha256: "cd".repeat(32),
              signature: "Oculus.Invented.Marker",
              reason: null,
              queued: null,
              fileName: null,
              recordId: null,
              title: null,
              files: 0,
            },
            {
              type: "scan",
              at: "2026-11-30T08:00:00.000Z",
              actor: "user:x",
              actorName: "Root Invented",
              eventId: id(3),
              kind: "rescan",
              sha256: null,
              signature: null,
              reason: null,
              queued: 1207,
              fileName: null,
              recordId: null,
              title: null,
              files: 0,
            },
            {
              // Review of S-072: a deed scan or a site logo is scanned too, but isn't a record's file.
              type: "scan",
              at: "2026-11-30T07:00:00.000Z",
              actor: "system:virus-scan",
              actorName: null,
              eventId: id(4),
              kind: "infected",
              sha256: "ef".repeat(32),
              signature: "Oculus.Invented.Other",
              reason: null,
              queued: null,
              fileName: null,
              recordId: null,
              title: null,
              files: 0,
              deedFiles: 1,
              siteLogos: 0,
            },
          ],
          next: null,
        },
      ],
    });
    renderAt("/audit");
    expect(
      await screen.findByText(
        "Released “ledger.tif” on “Invented ledger” and 2 others with the same contents from quarantine, to be scanned again",
      ),
    ).toBeTruthy();
    expect(screen.getByText("Reason: The vendor confirmed a false positive.")).toBeTruthy();
    expect(
      screen.getByText(
        "Quarantined a file since removed: the virus scanner found Oculus.Invented.Marker",
      ),
    ).toBeTruthy();
    expect(
      screen.getByText("Quarantined a deed file: the virus scanner found Oculus.Invented.Other"),
    ).toBeTruthy();
    expect(screen.getAllByText("Oculus's virus scanner").length).toBeGreaterThan(0);
    expect(
      screen.getByText("Asked for every file to be scanned for viruses again (1,207 files)"),
    ).toBeTruthy();
  });
});
