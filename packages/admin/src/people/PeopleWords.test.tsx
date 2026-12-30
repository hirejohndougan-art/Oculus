// @vitest-environment jsdom
// People and the audit trail, from the full review (F47): the filter stays
// after a wrong record ID, its days are the reader's own, every step of making
// or removing a system manager is said in words (S-1960); the organization's
// own roles are named, and one person's open question is never another's
// (S-1961); the words come in the person's language (S-1962); and closing a
// question gives the focus back (S-1969). Every name is invented.
import { cleanup, screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { afterEach, describe, expect, it, vi } from "vitest";
import { EMPTY_STAFF_PROFILE } from "@oculus/core/staff-profile-parts";
import { applyAdminLanguage, loadAdminCatalog } from "../i18n";
import { ORG_A, SITE_1, fakeServer, me, renderAt } from "../testing.fixtures";
import { trackText } from "./Audit";
import { when } from "./types";

afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
  applyAdminLanguage("en");
});

const BEA = "00000000-0000-4000-8000-0000000000aa";
const CAL = "00000000-0000-4000-8000-0000000000ab";
const EVENT = "00000000-0000-4000-8000-0000000000bb";
const A1 = {
  siteId: SITE_1,
  organizationId: ORG_A,
  siteName: "Invented archive site",
  organizationName: "Invented Archive",
};
const RIGHTS = { systemManager: true, manageSites: [SITE_1], manageAccounts: true };
const grant = { id: EVENT, siteId: SITE_1, scope: null, grantedAt: "2026-11-01T10:00:00.000Z" };
const person = (userId: string, displayName: string) => ({
  userId,
  displayName,
  email: "someone@example.org",
  disabled: false,
  lastSignInAt: null,
  addedAt: "2026-11-01T10:00:00.000Z",
  roles: [{ ...grant, role: "front_desk" }],
});
/** Their own page has their profile above what they may do (S-3330). */
const profile = (userId: string, displayName: string) => ({
  person: {
    userId,
    displayName,
    systemManager: false,
    roles: [],
    profile: EMPTY_STAFF_PROFILE,
    photo: null,
  },
  sites: [],
});
const ROLES = {
  roles: [
    { role: "cataloger", label: "Cataloger", permissions: ["records.view"], grantable: true },
    { role: "front_desk", label: "Front desk helper", permissions: [], grantable: true },
  ],
};
const peopleEvent = (kind: string, n: number, role: string | null = null) => ({
  type: "people",
  at: "2026-11-20T10:00:00.000Z",
  actor: "user:x",
  actorName: "Root Invented",
  eventId: `${EVENT.slice(0, -1)}${String(n)}`,
  kind,
  subjectId: BEA,
  subjectName: "Bea Invented",
  role,
  siteId: role === null ? null : SITE_1,
  scope: null,
  invitedEmail: null,
});

function server(more = {}) {
  return fakeServer({
    "GET /api/me": [200, { ...me([A1]), systemAdmin: true }],
    "GET /api/people": [
      200,
      { people: [person(BEA, "Bea Invented")], truncated: false, rights: RIGHTS },
    ],
    "GET /api/roles": [200, ROLES],
    "GET /api/invitations": [200, { invitations: [] }],
    [`GET /api/staff-directory/${BEA}`]: [200, profile(BEA, "Bea Invented")],
    [`GET /api/staff-directory/${CAL}`]: [200, profile(CAL, "Cal Invented")],
    "GET /api/audit?limit=1": [200, { entries: [], next: null }],
    "GET /api/audit?limit=50": [200, { entries: [], next: null }],
    [`GET /api/people/${BEA}`]: [200, { person: person(BEA, "Bea Invented"), rights: RIGHTS }],
    [`GET /api/people/${CAL}`]: [200, { person: person(CAL, "Cal Invented"), rights: RIGHTS }],
    ...more,
  });
}

describe("the audit trail's filter (S-1960)", () => {
  it("stays after a record ID that isn't one, and says what to do", async () => {
    server({
      "GET /api/audit?record=lantern&limit=50": [
        422,
        { error: "invalid", issues: [{ path: ["record"], code: "invalid_id", message: "UUID" }] },
      ],
    });
    renderAt("/audit");
    await screen.findByText("No changes match.");
    await userEvent.type(screen.getByLabelText("Record ID"), "Lantern");
    await userEvent.click(screen.getByRole("button", { name: "Show" }));
    expect((await screen.findByRole("alert")).textContent).toContain("That isn't a record's ID");
    const field = screen.getByLabelText<HTMLInputElement>("Record ID");
    expect(field.value).toBe("Lantern");
    await userEvent.clear(field);
    await userEvent.click(screen.getByRole("button", { name: "Show" }));
    expect(await screen.findByText("No changes match.")).toBeTruthy();
  });

  it("asks for the reader's own days, an evening in Texas included", async () => {
    const before = process.env.TZ;
    process.env.TZ = "America/Chicago";
    try {
      const sent = server();
      renderAt("/audit");
      await userEvent.type(await screen.findByLabelText("From"), "2026-11-20");
      await userEvent.type(screen.getByLabelText("To"), "2026-11-20");
      await userEvent.click(screen.getByRole("button", { name: "Show" }));
      const asked = await waitFor(() => {
        const found = sent.find((s) => s.path.startsWith("/api/audit?from="));
        if (found === undefined) throw new Error("not asked yet");
        return new URLSearchParams(found.path.split("?")[1]);
      });
      expect(asked.get("from")).toBe("2026-11-20T06:00:00.000Z");
      expect(asked.get("to")).toBe("2026-11-21T06:00:00.000Z");
    } finally {
      if (before === undefined) delete process.env.TZ;
      else process.env.TZ = before;
    }
  });

  it("says each step of making or removing a system manager, and names a role of the organization's own", async () => {
    const kinds = [
      "system_manager_grant_asked",
      "system_manager_grant_cancelled",
      "system_manager_removal_asked",
      "system_manager_removal_cancelled",
      "system_manager_demoted",
    ];
    server({
      "GET /api/audit?limit=50": [
        200,
        {
          entries: [
            ...kinds.map((k, i) => peopleEvent(k, i)),
            peopleEvent("role_granted", 9, "front_desk"),
          ],
          next: null,
        },
      ],
    });
    renderAt("/audit");
    expect(await screen.findByText("Took system manager away from Bea Invented")).toBeTruthy();
    expect(document.body.textContent).not.toMatch(/system_manager_/);
    expect(
      await screen.findByText(
        "Gave a role to Bea Invented: Front desk helper on Invented archive site",
      ),
    ).toBeTruthy();
  });
});

describe("a person and their roles (S-1961)", () => {
  it("names the organization's own roles, not their keys", async () => {
    server();
    renderAt("/people");
    expect(await screen.findByText("Front desk helper on Invented archive site")).toBeTruthy();
    cleanup();
    renderAt(`/people/${BEA}`);
    expect(await screen.findByText("Front desk helper on Invented archive site")).toBeTruthy();
  });

  it("closes the question about one person when another's page opens", async () => {
    server();
    const { router } = renderAt(`/people/${CAL}`);
    await screen.findByRole("heading", { level: 1, name: "Cal Invented" });
    await screen.findByRole("button", { name: "Disable the account…" });
    await router.navigate(`/people/${BEA}`);
    await screen.findByRole("heading", { level: 1, name: "Bea Invented" });
    await userEvent.click(await screen.findByRole("button", { name: "Disable the account…" }));
    expect(screen.getByRole("region", { name: /Disable this account/ })).toBeTruthy();
    await router.navigate(-1);
    await screen.findByRole("heading", { level: 1, name: "Cal Invented" });
    await screen.findByRole("button", { name: "Disable the account…" });
    expect(screen.queryByRole("region", { name: /Disable this account/ })).toBeNull();
  });

  it("gives the focus back to the button when its question is cancelled (S-1969)", async () => {
    server();
    renderAt(`/people/${BEA}`);
    const button = await screen.findByRole("button", { name: "Disable the account…" });
    await userEvent.click(button);
    const question = screen.getByRole("region", { name: /Disable this account/ });
    await userEvent.click(within(question).getByRole("button", { name: "Cancel" }));
    expect(document.activeElement).toBe(button);
  });
});

describe("in Spanish (S-1962)", () => {
  it("has no English left in the lines that had some", async () => {
    await loadAdminCatalog("es");
    applyAdminLanguage("es");
    expect(when(null)).toBe("nunca");
    const line = trackText({
      type: "track",
      at: "2026-12-15T04:00:00.000Z",
      actor: "user:x",
      actorName: "Root",
      eventId: EVENT,
      kind: "added",
      recordId: BEA,
      title: "Una entrevista",
      fileId: BEA,
      trackId: BEA,
      trackKind: "chapters",
      language: "es",
      label: "Partes",
    });
    expect(line).toContain("capítulos");
    expect(line).not.toContain("chapters");
  });
});
