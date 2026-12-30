// @vitest-environment jsdom
// "Add a team member" (T-187) on the wizard framework (T-179): an email
// invited or someone already here, the job in plain words with what it
// does and doesn't allow, the site, and the saves through the people
// screens' routes, asking for the fresh sign-in first. No password of the
// new person; the invitation's link is never seen. Every name is invented.
import { cleanup, screen, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { afterEach, describe, expect, it, vi } from "vitest";
import { SITE_1, fakeServer, me, renderAt } from "../testing.fixtures";
import { A1 } from "../records/records.fixtures";
import { decodeMember, memberScope, roleSummary } from "./AddTeamMember";

afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
});

const PERSON = "00000000-0000-4000-8000-0000000000aa";
const ROLES = [
  {
    role: "cataloger",
    label: "Cataloger",
    permissions: ["records.view", "records.create", "records.edit"],
    grantable: true,
  },
  { role: "reviewer", label: "Reviewer", permissions: ["records.view"], grantable: false },
];
const PEOPLE = {
  people: [
    {
      userId: PERSON,
      displayName: "Bea Invented",
      email: "bea@example.org",
      roles: [],
    },
  ],
  truncated: false,
  rights: { systemManager: true, manageSites: [SITE_1], manageAccounts: true },
};

const SERIES = "e4444444-4444-4444-8444-444444444444";

function server(extra = {}) {
  return fakeServer({
    "GET /api/me": () => [200, me([A1])],
    "GET /api/people": () => [200, PEOPLE],
    "GET /api/roles": () => [200, { roles: ROLES }],
    ...extra,
  });
}

describe("Add a team member (T-187)", () => {
  it("invites by email with the chosen job's plain summary, and the role goes with the invitation (S-473)", async () => {
    const user = userEvent.setup();
    const sent = server({
      "POST /api/invitations": () => [200, { email: "new@example.org", expiresAt: "2027-01-01" }],
    });
    renderAt(`/sites/${SITE_1}/wizards/add-team-member`);
    await screen.findByRole("heading", { name: "Who is joining the team? (required)" });
    await user.type(
      screen.getByRole("textbox", { name: /Their email address/ }),
      "new@example.org",
    );
    await user.click(screen.getByRole("button", { name: "Next" }));
    await screen.findByRole("heading", { name: "What will they do? (required)" });
    await user.click(screen.getByRole("button", { name: /Their job/ }));
    await user.click(await screen.findByRole("option", { name: /Catalog/ }));
    expect(await screen.findByText(/They will be able to: See records, Add records/)).toBeTruthy();
    expect(screen.getByText(/They will not be able to:.*See donor details/)).toBeTruthy();
    // A role the person may not give isn't offered.
    await user.click(screen.getByRole("button", { name: /Their job/ }));
    expect(screen.queryByRole("option", { name: /Review/ })).toBeNull();
    await user.click(screen.getByRole("option", { name: /Catalog/ }));
    await user.click(screen.getByRole("button", { name: "Next" }));
    await screen.findByRole("heading", { name: "On which site? (required)" });
    const step = document.querySelector("section form");
    if (!(step instanceof HTMLElement)) throw new Error("no step form");
    await user.click(within(step).getByRole("button", { name: /Site$/ }));
    await user.click(await screen.findByRole("option", { name: "Invented archive site" }));
    await user.click(screen.getByRole("button", { name: "Next" }));
    await screen.findByRole("heading", { name: "The whole catalog, or one part of it?" });
    await user.click(screen.getByRole("button", { name: "Next" }));
    await screen.findByRole("heading", { name: "Check your answers" });
    await user.click(screen.getByRole("button", { name: "Send the invitation or give the role" }));
    expect(await screen.findByText(/Saved the invitation to new@example.org/)).toBeTruthy();
    const post = sent.find((s) => s.path === "/api/invitations");
    expect(post?.body).toEqual({
      email: "new@example.org",
      expiresInDays: 7,
      grant: { role: "cataloger", siteId: SITE_1, scope: null },
    });
    expect(screen.getByText(/They get the Cataloger role when they join/)).toBeTruthy();
    expect(JSON.stringify(sent.map((s) => s.body))).not.toMatch(/password|token/);
  });

  it("gives a role to someone already here, asking for a fresh sign-in first", async () => {
    const user = userEvent.setup();
    let tries = 0;
    const sent = server({
      [`POST /api/people/${PERSON}/roles`]: () => {
        tries += 1;
        return tries === 1 ? [403, { error: "reauthentication_required" }] : [201, { id: "g1" }];
      },
      "POST /api/reauthenticate": () => [200, {}],
      "GET /api/records?q=Invented&*": () => [
        200,
        {
          records: [{ recordId: SERIES, title: "Invented series", kind: "archival_unit" }],
          next: null,
        },
      ],
    });
    renderAt(`/sites/${SITE_1}/wizards/add-team-member`);
    await screen.findByRole("heading", { name: "Who is joining the team? (required)" });
    await user.click(screen.getByRole("button", { name: /someone new or someone already here/i }));
    await user.click(await screen.findByRole("option", { name: /already in the organization/ }));
    await user.click(screen.getByRole("button", { name: /Who\?/ }));
    await user.click(await screen.findByRole("option", { name: "Bea Invented" }));
    await user.click(screen.getByRole("button", { name: "Next" }));
    await user.click(screen.getByRole("button", { name: /Their job/ }));
    await user.click(await screen.findByRole("option", { name: /Catalog/ }));
    await user.click(screen.getByRole("button", { name: "Next" }));
    const step = document.querySelector("section form");
    if (!(step instanceof HTMLElement)) throw new Error("no step form");
    await user.click(within(step).getByRole("button", { name: /Site$/ }));
    await user.click(await screen.findByRole("option", { name: "Invented archive site" }));
    await user.click(screen.getByRole("button", { name: "Next" }));
    await screen.findByRole("heading", { name: "The whole catalog, or one part of it?" });
    await user.click(screen.getByRole("button", { name: /How much of the catalog/ }));
    await user.click(await screen.findByRole("option", { name: /One part/ }));
    await user.type(screen.getByRole("searchbox", { name: /Find the fonds/ }), "Invented");
    await user.click(screen.getByRole("button", { name: /Search/ }));
    await user.click(await screen.findByRole("button", { name: /Choose/ }));
    await user.click(screen.getByRole("button", { name: "Next" }));
    await user.click(screen.getByRole("button", { name: "Send the invitation or give the role" }));
    await screen.findByRole("heading", { name: "Confirm it's you" });
    expect(screen.getByText(/Enter your password again in the box above/)).toBeTruthy();
    await user.type(screen.getByLabelText("Your password"), "typed-by-the-person");
    await user.type(screen.getByLabelText(/Code from your app/), "123456");
    await user.click(screen.getByRole("button", { name: "Confirm and continue" }));
    await screen.findByText(/Now choose Save again/);
    await user.click(screen.getByRole("button", { name: "Send the invitation or give the role" }));
    expect(await screen.findByText(/Saved Bea Invented as Cataloger/)).toBeTruthy();
    // Done: nothing still asks for Save (S-1966).
    expect(screen.queryByText(/Now choose Save again/)).toBeNull();
    const grants = sent.filter((s) => s.path === `/api/people/${PERSON}/roles`);
    expect(grants[1]?.body).toEqual({ role: "cataloger", siteId: SITE_1, scope: SERIES });
  });

  it("limits a role to one part only when the person chose a part and was sure", () => {
    const base = decodeMember({ mode: "existing", reach: "part", scopeId: SERIES });
    if (base === undefined) throw new Error("expected answers");
    expect(memberScope(base, [])).toBe(SERIES);
    expect(memberScope(base, ["part"])).toBeNull();
    expect(memberScope({ ...base, reach: "whole" }, [])).toBeNull();
    expect(memberScope({ ...base, scopeId: "" }, [])).toBeNull();
  });

  it("is only for people who manage accounts or sites", async () => {
    server({
      "GET /api/people": () => [
        200,
        { ...PEOPLE, rights: { systemManager: false, manageSites: [], manageAccounts: false } },
      ],
    });
    renderAt(`/sites/${SITE_1}/wizards/add-team-member`);
    expect(await screen.findByText(/Only system managers and site managers/)).toBeTruthy();
  });

  it("summarises a role by what it allows and what it doesn't, and reads back only its own shape", () => {
    const [cataloger] = ROLES;
    if (cataloger === undefined) throw new Error("no role");
    const summary = roleSummary(cataloger);
    expect(summary.can).toContain("Edit records");
    expect(summary.cannot).toContain("See donor details");
    expect(summary.cannot).not.toContain("See records");
    expect(decodeMember({ mode: "robot" })).toBeUndefined();
    expect(decodeMember({ mode: "email", email: 3 })).toBeUndefined();
    expect(decodeMember({ mode: "existing", userId: "x" })?.userId).toBe("x");
  });

  it("never gives the whole catalog when one part was asked for and none chosen (S-1966)", async () => {
    const user = userEvent.setup();
    const sent = server({
      "GET /api/wizard-drafts/*": [404, { error: "not_found" }],
      "POST /api/invitations": () => [201, { email: "new@example.org", expiresAt: "2027-01-01" }],
    });
    renderAt(`/sites/${SITE_1}/wizards/add-team-member`);
    await user.type(
      await screen.findByRole("textbox", { name: /Their email address/ }),
      "new@example.org",
    );
    await user.click(screen.getByRole("button", { name: "Next" }));
    await user.click(await screen.findByRole("button", { name: /Their job/ }));
    await user.click(await screen.findByRole("option", { name: /Catalog/ }));
    await user.click(screen.getByRole("button", { name: "Next" }));
    await screen.findByRole("heading", { name: "On which site? (required)" });
    const step = document.querySelector("section form");
    if (!(step instanceof HTMLElement)) throw new Error("no step form");
    await user.click(within(step).getByRole("button", { name: /Site$/ }));
    await user.click(await screen.findByRole("option", { name: "Invented archive site" }));
    await user.click(screen.getByRole("button", { name: "Next" }));
    await user.click(await screen.findByRole("button", { name: /How much of the catalog/ }));
    await user.click(await screen.findByRole("option", { name: /One part/ }));
    await user.click(screen.getByRole("button", { name: "Next" }));
    await screen.findByRole("heading", { name: "Check your answers" });
    await user.click(screen.getByRole("button", { name: "Send the invitation or give the role" }));
    expect(
      await screen.findByText(/You chose one part of the catalog, but not which/),
    ).toBeTruthy();
    expect(sent.some((s) => s.path === "/api/invitations")).toBe(false);
  });

  it("asks a site manager who it is, never for an address they can't invite (S-1966)", async () => {
    server({
      "GET /api/people": () => [
        200,
        {
          ...PEOPLE,
          rights: { systemManager: false, manageSites: [SITE_1], manageAccounts: false },
        },
      ],
    });
    renderAt(`/sites/${SITE_1}/wizards/add-team-member`);
    expect(await screen.findByRole("button", { name: /Who\?/ })).toBeTruthy();
    expect(screen.queryByRole("textbox", { name: /Their email address/ })).toBeNull();
  });
});
