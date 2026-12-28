// @vitest-environment jsdom
// Settings › Custom roles (T-041g1): the organization's own roles listed; one made
// and changed with the server's confirmations (sensitive permissions, then
// the people affected) asked for in the page and sent back exactly; an edit
// on an old copy refused with the latest offered; a role people hold
// deleted by moving them to a chosen role. Every name is invented.
import { cleanup, screen, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { afterEach, describe, expect, it, vi } from "vitest";
import { CUSTOM_ROLE_PERMISSIONS, SENSITIVE_PERMISSIONS } from "@oculus/core";
import { ROLE_PERMISSIONS, SENSITIVE, roleConfirmationOf } from "./CustomRoles";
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

const SITES = [
  {
    siteId: SITE_1,
    organizationId: ORG_A,
    siteName: "Invented archive site",
    organizationName: "Invented Archive",
  },
];
const admin = { ...me(SITES), systemAdmin: true };

const VOLUNTEER = {
  organizationId: ORG_A,
  key: "volunteer",
  label: "Invented volunteer",
  description: "Helps on Tuesdays.",
  permissions: ["records.view", "records.create"],
  version: 3,
  grants: 2,
  updatedBy: "0b0f7c0e-5d0a-4a54-9a43-2f6f1f1f0001",
  updatedAt: "2026-11-30T18:00:00.000Z",
};
const EMPTY = { ...VOLUNTEER, key: "intern", label: "Invented intern", grants: 0, version: 1 };

function server(routes: Record<string, Reply | ((s: Sent) => Reply)>) {
  return fakeServer({ "GET /api/me": [200, admin], ...routes });
}

const asked = (issues: unknown[]): Reply => [409, { error: "confirmation_required", issues }];

describe("custom roles in Settings", () => {
  it("keeps the screen's permission list in step with core's", () => {
    expect([...ROLE_PERMISSIONS]).toEqual([...CUSTOM_ROLE_PERMISSIONS]);
    expect([...SENSITIVE].sort()).toEqual([...SENSITIVE_PERMISSIONS].sort());
  });

  it("lists the organization's roles with their permissions and holders", async () => {
    server({ "GET /api/custom-roles": [200, { roles: [VOLUNTEER, EMPTY] }] });
    renderAt("/settings/roles");
    const nav = await screen.findByRole("navigation", { name: "All settings" });
    expect(within(nav).getByRole("link", { name: "Custom roles" })).toBeTruthy();
    expect(await screen.findByRole("link", { name: "Invented volunteer" })).toBeTruthy();
    expect(screen.getAllByText("See records, Add records").length).toBe(2);
    expect(screen.getByText("Nobody")).toBeTruthy();
    expect(screen.getByRole("link", { name: "+ New custom role" })).toBeTruthy();
  });

  it("makes a role, confirming a sensitive permission exactly as the server asked", async () => {
    const sent = server({
      "GET /api/custom-roles": [200, { roles: [] }],
      "PUT /api/custom-roles/publisher": (s) => {
        const body = s.body as { confirm?: string[] };
        if (body.confirm === undefined) {
          return asked([
            {
              path: ["confirm", "records.publish"],
              code: "needs_confirmation",
              message: "This role would let people publish and withdraw records.",
            },
          ]);
        }
        return [
          201,
          {
            role: {
              ...VOLUNTEER,
              key: "publisher",
              label: "Invented publisher",
              permissions: ["records.view", "records.publish"],
              version: 1,
              grants: 0,
            },
          },
        ];
      },
    });
    const user = userEvent.setup();
    renderAt("/settings/new-role");
    await user.type(await screen.findByRole("textbox", { name: /Key/ }), "publisher");
    await user.type(screen.getByRole("textbox", { name: /Name/ }), "Invented publisher");
    await user.click(screen.getByRole("checkbox", { name: "See records" }));
    await user.click(screen.getByRole("checkbox", { name: "Publish (asks to confirm)" }));
    await user.click(screen.getByRole("button", { name: "Make the role" }));
    // Asked in the page, in the server's words; the first try sent no confirmation.
    expect(await screen.findByText(/let people publish and withdraw records/)).toBeTruthy();
    const puts = () => sent.filter((s) => s.method === "PUT");
    expect(puts()).toHaveLength(1);
    expect(puts()[0]?.headers["if-none-match"]).toBe("*");
    expect(puts()[0]?.body).toEqual({
      role: {
        key: "publisher",
        label: "Invented publisher",
        permissions: ["records.view", "records.publish"],
      },
    });
    await user.click(screen.getByRole("button", { name: "Save it" }));
    await vi.waitFor(() => {
      expect(puts()).toHaveLength(2);
    });
    expect((puts()[1]?.body as { confirm: string[] }).confirm).toEqual(["records.publish"]);
    expect((puts()[1]?.body as { confirmHolders?: number }).confirmHolders).toBeUndefined();
  });

  it("changes a role people hold only after naming them, sending the number the server counted", async () => {
    const sent = server({
      "GET /api/custom-roles": [200, { roles: [VOLUNTEER] }],
      "PUT /api/custom-roles/volunteer": (s) => {
        const body = s.body as { confirmHolders?: number };
        if (body.confirmHolders === undefined) {
          return asked([
            {
              path: ["confirmHolders"],
              code: "affects_people",
              message: "2 grants of this role would change what its holders may do.",
            },
            { path: ["holders", "a1"], code: "holder", message: "Invented Ada holds this role." },
            { path: ["holders", "a2"], code: "holder", message: "Invented Bo holds this role." },
          ]);
        }
        return [200, { role: { ...VOLUNTEER, version: 4, permissions: ["records.view"] } }];
      },
    });
    const user = userEvent.setup();
    renderAt("/settings/roles/volunteer");
    await user.click(await screen.findByRole("checkbox", { name: "Add records" }));
    await user.click(screen.getByRole("button", { name: "Save" }));
    expect(await screen.findByText("Invented Ada holds this role.")).toBeTruthy();
    expect(screen.getByText("Invented Bo holds this role.")).toBeTruthy();
    const puts = () => sent.filter((s) => s.method === "PUT");
    expect(puts()[0]?.headers["if-match"]).toBe('"v3"');
    await user.click(screen.getByRole("button", { name: "Save it" }));
    await vi.waitFor(() => {
      expect(puts()).toHaveLength(2);
    });
    expect(puts()[1]?.body).toEqual({
      role: {
        key: "volunteer",
        label: "Invented volunteer",
        description: "Helps on Tuesdays.",
        permissions: ["records.view"],
      },
      confirmHolders: 2,
    });
  });

  it("offers the latest version when someone else changed the role", async () => {
    server({
      "GET /api/custom-roles": [200, { roles: [VOLUNTEER] }],
      "PUT /api/custom-roles/volunteer": [412, { error: "version_conflict" }],
    });
    const user = userEvent.setup();
    renderAt("/settings/roles/volunteer");
    await user.type(await screen.findByRole("textbox", { name: /Name/ }), " two");
    await user.click(screen.getByRole("button", { name: "Save" }));
    expect(await screen.findByText(/Someone else changed this role/)).toBeTruthy();
    expect(screen.getByRole("button", { name: "Show the latest version" })).toBeTruthy();
  });

  it("deletes a role people hold by moving them to the chosen role, confirmed", async () => {
    const sent = server({
      "GET /api/custom-roles": [200, { roles: [VOLUNTEER] }],
      "GET /api/custom-roles/volunteer/holders": [
        200,
        {
          holders: [
            { assignmentId: "a1", displayName: "Invented Ada", siteId: SITE_1, scope: null },
            { assignmentId: "a2", displayName: "Invented Bo", siteId: SITE_1, scope: null },
          ],
        },
      ],
      "POST /api/custom-roles/volunteer/delete": (s) => {
        const body = s.body as { confirmHolders?: number };
        if (body.confirmHolders === undefined) {
          return asked([
            {
              path: ["confirmHolders"],
              code: "affects_people",
              message: "2 grants of this role would move.",
            },
            { path: ["holders", "a1"], code: "holder", message: "Invented Ada holds this role." },
            { path: ["holders", "a2"], code: "holder", message: "Invented Bo holds this role." },
          ]);
        }
        return [200, { key: "volunteer", moved: 2, movedTo: "cataloger" }];
      },
    });
    const user = userEvent.setup();
    const { router } = renderAt("/settings/roles/volunteer");
    const del = await screen.findByRole("button", { name: "Delete the role" });
    // Nobody is moved anywhere until a role is chosen.
    expect(del.hasAttribute("disabled") || del.getAttribute("aria-disabled") === "true").toBe(true);
    await user.click(screen.getByRole("button", { name: /Move its holders to/ }));
    await user.click(await screen.findByRole("option", { name: "Cataloger" }));
    await user.click(screen.getByRole("button", { name: "Delete the role" }));
    expect(await screen.findByText(/Its holders move to Cataloger/)).toBeTruthy();
    await user.click(screen.getByRole("button", { name: "Delete it" }));
    expect(await screen.findByText("Invented Ada holds this role.")).toBeTruthy();
    const posts = () => sent.filter((s) => s.method === "POST");
    expect(posts()[0]?.body).toEqual({ moveTo: "cataloger" });
    expect(posts()[0]?.headers["if-match"]).toBe('"v3"');
    await user.click(screen.getByRole("button", { name: "Delete it" }));
    await vi.waitFor(() => {
      expect(router.state.location.pathname).toBe("/settings/roles");
    });
    expect(posts()[1]?.body).toEqual({ moveTo: "cataloger", confirmHolders: 2 });
  });

  it("deletes a role nobody holds without asking where to move anyone", async () => {
    const sent = server({
      "GET /api/custom-roles": [200, { roles: [EMPTY] }],
      "POST /api/custom-roles/intern/delete": [200, { key: "intern", moved: 0, movedTo: null }],
    });
    const user = userEvent.setup();
    renderAt("/settings/roles/intern");
    expect(await screen.findByText("Nobody holds this role.")).toBeTruthy();
    await user.click(screen.getByRole("button", { name: "Delete the role" }));
    await user.click(await screen.findByRole("button", { name: "Delete it" }));
    await vi.waitFor(() => {
      expect(sent.some((s) => s.method === "POST")).toBe(true);
    });
    expect(sent.find((s) => s.method === "POST")?.body).toEqual({});
  });

  it("asks for a fresh sign-in when the server wants one", async () => {
    server({
      "GET /api/custom-roles": [200, { roles: [VOLUNTEER] }],
      "PUT /api/custom-roles/volunteer": [403, { error: "reauthentication_required" }],
    });
    const user = userEvent.setup();
    renderAt("/settings/roles/volunteer");
    await user.type(await screen.findByRole("textbox", { name: /Name/ }), "!");
    await user.click(screen.getByRole("button", { name: "Save" }));
    expect(await screen.findByText(/To save this role, enter your password/)).toBeTruthy();
  });

  it("keeps a permission already confirmed when the people affected are asked about next (S-1531)", async () => {
    // As the server answers: the permissions first, then the holders, each
    // only while its own confirmation is missing.
    const PUBLISH = {
      path: ["confirm", "records.publish"],
      code: "needs_confirmation",
      message: "This role would let people publish and withdraw records.",
    };
    const HOLDERS = [
      { path: ["confirmHolders"], code: "affects_people", message: "1 grant would change." },
      { path: ["holders", "a1"], code: "holder", message: "Invented Ada holds this role." },
    ];
    const answer = (s: Sent, done: Reply): Reply => {
      const body = s.body as { confirm?: string[]; confirmHolders?: number };
      if (body.confirm?.[0] !== "records.publish") return asked([PUBLISH]);
      return body.confirmHolders === 1 ? done : asked(HOLDERS);
    };
    const one = { ...VOLUNTEER, grants: 1 };
    const sent = server({
      "GET /api/custom-roles": [200, { roles: [one] }],
      "GET /api/custom-roles/volunteer/holders": [200, { holders: [] }],
      "PUT /api/custom-roles/volunteer": (s) => answer(s, [200, { role: { ...one, version: 4 } }]),
      "POST /api/custom-roles/volunteer/delete": (s) =>
        answer(s, [200, { key: "volunteer", moved: 1, movedTo: "reviewer" }]),
    });
    const user = userEvent.setup();
    const { router } = renderAt("/settings/roles/volunteer");
    await user.click(await screen.findByRole("checkbox", { name: "Publish (asks to confirm)" }));
    await user.click(screen.getByRole("button", { name: "Save" }));
    await screen.findByText(/let people publish and withdraw records/);
    await user.click(screen.getByRole("button", { name: "Save it" }));
    await screen.findByText("Invented Ada holds this role.");
    await user.click(screen.getByRole("button", { name: "Save it" }));
    await vi.waitFor(() => {
      expect(screen.queryByRole("button", { name: "Save it" })).toBeNull();
    });
    expect(sent.filter((s) => s.method === "PUT").at(-1)?.body).toMatchObject({
      confirm: ["records.publish"],
      confirmHolders: 1,
    });

    await user.click(screen.getByRole("button", { name: /Move its holders to/ }));
    await user.click(await screen.findByRole("option", { name: "Reviewer" }));
    await user.click(screen.getByRole("button", { name: "Delete the role" }));
    await user.click(await screen.findByRole("button", { name: "Delete it" }));
    await screen.findByText(/let people publish and withdraw records/);
    await user.click(screen.getByRole("button", { name: "Delete it" }));
    await screen.findByText("Invented Ada holds this role.");
    await user.click(screen.getByRole("button", { name: "Delete it" }));
    await vi.waitFor(() => {
      expect(router.state.location.pathname).toBe("/settings/roles");
    });
  });

  it("sends a save once after the password is entered again, and none once it is cancelled (S-1531)", async () => {
    let fresh = false;
    const sent = server({
      "GET /api/custom-roles": [200, { roles: [EMPTY] }],
      "PUT /api/custom-roles/intern": () =>
        fresh
          ? [200, { role: { ...EMPTY, label: "Invented intern!", version: 2 } }]
          : [403, { error: "reauthentication_required" }],
      "POST /api/custom-roles/intern/delete": () =>
        fresh ? [200, {}] : [403, { error: "reauthentication_required" }],
      "POST /api/reauthenticate": () => {
        fresh = true;
        return [200, { session: {} }];
      },
    });
    const count = (method: string, path: string) =>
      sent.filter((s) => s.method === method && s.path === path).length;
    const user = userEvent.setup();
    renderAt("/settings/roles/intern");
    // A deletion called off while the password was being asked for stays off.
    await user.click(await screen.findByRole("button", { name: "Delete the role" }));
    await user.click(await screen.findByRole("button", { name: "Delete it" }));
    await screen.findByText(/To delete this role, enter your password/);
    const panel = screen.getByRole("region", { name: "Delete “Invented intern”?" });
    await user.click(within(panel).getByRole("button", { name: "Cancel" }));
    expect(screen.queryByText(/To delete this role, enter your password/)).toBeNull();
    expect(count("POST", "/api/custom-roles/intern/delete")).toBe(1);

    await user.type(screen.getByRole("textbox", { name: /Name/ }), "!");
    await user.click(screen.getByRole("button", { name: "Save" }));
    await user.type(await screen.findByLabelText("Your password"), "invented words");
    await user.click(screen.getByRole("button", { name: "Confirm and continue" }));
    await vi.waitFor(() => {
      expect(count("PUT", "/api/custom-roles/intern")).toBe(2);
    });
    await new Promise((resolve) => setTimeout(resolve, 50));
    // The refused try and the one after the password: never a third.
    expect(count("PUT", "/api/custom-roles/intern")).toBe(2);
  });

  it("says plainly that there is no such role", async () => {
    server({ "GET /api/custom-roles": [200, { roles: [VOLUNTEER] }] });
    renderAt("/settings/roles/nobody_here");
    expect(await screen.findByText(/There is no role with that key/)).toBeTruthy();
  });

  it("reads only what it can show from a confirmation", () => {
    expect(roleConfirmationOf([])).toBeUndefined();
    expect(
      roleConfirmationOf([
        { path: ["confirm", "system.settings"], code: "needs_confirmation", message: "x" },
      ]),
    ).toBeUndefined();
    expect(
      roleConfirmationOf([
        { path: ["options", "moveTo"], code: "role_in_use", message: "People hold this role." },
        { path: ["holders", "a"], code: "holder", message: "Invented Ada holds this role." },
      ]),
    ).toEqual({ permissions: [], people: ["Invented Ada holds this role."], grants: 1 });
  });
});
