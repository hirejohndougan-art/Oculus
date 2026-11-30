// @vitest-environment jsdom
// Site passwords in the admin (T-019d3): a site this session hasn't
// unlocked shows only its password page (no site links, nothing of the
// site asked for); a wrong password is said plainly; the right one is sent
// with the CSRF token and the site's screens load; system managers are
// never asked. In System settings a system manager sets (typed twice) and
// removes a site's password, sees the server's reasons, and is asked to
// confirm who they are when the server wants that. Every name and password
// is invented.
import { act, cleanup, screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { afterEach, describe, expect, it, vi } from "vitest";
import {
  ORG_A,
  ORG_B,
  SITE_1,
  SITE_2,
  SITE_3,
  fakeServer,
  me,
  renderAt,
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
const A2 = {
  siteId: SITE_2,
  organizationId: ORG_A,
  siteName: "Invented second site",
  organizationName: "Invented Archive",
};
const B1 = {
  siteId: SITE_3,
  organizationId: ORG_B,
  siteName: "Invented library site",
  organizationName: "Invented Library",
};
const PASSWORD = "harbor kettle orchard 1909";
const NEW_CSRF = "n".repeat(43);

describe("a site with a password, in the frame", () => {
  it("keeps the site's screens up while a failed question about locks is asked again", async () => {
    const sent = fakeServer({
      "GET /api/me": [200, me([A1, A2])],
      "GET /api/site-locks": [403, { error: "not_permitted" }],
      "GET /api/working-site": [200, { createKinds: ["object"], review: false }],
      "GET /api/records?limit=25": [200, { records: [], next: null }],
    });
    const { router } = renderAt(`/sites/${SITE_1}`);
    await screen.findByRole("heading", { level: 1, name: "Invented archive site" });
    await waitFor(() => {
      expect(sent.some((s) => s.path.startsWith("/api/records"))).toBe(true);
    });
    const lists = () => sent.filter((s) => s.path.startsWith("/api/records")).length;
    const before = lists();
    // Coming back to the window asks again; the list isn't torn down and
    // asked for again (an open editor would lose what was typed).
    const locks = sent.filter((s) => s.path === "/api/site-locks").length;
    await act(async () => {
      window.dispatchEvent(new Event("visibilitychange"));
      await Promise.resolve();
    });
    await waitFor(() => {
      expect(sent.filter((s) => s.path === "/api/site-locks").length).toBeGreaterThan(locks);
    });
    expect(screen.queryByText("Loading…")).toBeNull();
    expect(lists()).toBe(before);
    expect(router.state.location.pathname).toBe(`/sites/${SITE_1}`);
  });

  it("asks again for what was refused while the site was locked, and for the locks on another site", async () => {
    let unlocked = false;
    const sent = fakeServer({
      "GET /api/me": [200, me([A1, A2])],
      "GET /api/site-locks": () => [200, { locked: unlocked ? [] : [SITE_1] }],
      [`POST /api/sites/${SITE_1}/unlock`]: () => {
        unlocked = true;
        return [200, { session: { ...me([A1, A2]), csrfToken: NEW_CSRF } }];
      },
      "GET /api/working-site": [200, { createKinds: ["object"], review: false }],
      // The person's only role is on the locked site: refused until it opens.
      "GET /api/people": () =>
        unlocked
          ? [200, { people: [], truncated: false, rights: { sites: [SITE_1] } }]
          : [403, { error: "not_permitted" }],
    });
    const user = userEvent.setup();
    const { router } = renderAt(`/sites/${SITE_1}`);
    await user.type(await screen.findByLabelText("Site password"), PASSWORD);
    await waitFor(() => {
      expect(sent.some((s) => s.path === "/api/people")).toBe(true);
    });
    const before = sent.filter((s) => s.path === "/api/people").length;
    await user.click(screen.getByRole("button", { name: "Open site" }));
    await screen.findByRole("heading", { level: 1, name: "Invented archive site" });
    await waitFor(() => {
      expect(sent.filter((s) => s.path === "/api/people").length).toBeGreaterThan(before);
    });
    const locks = sent.filter((s) => s.path === "/api/site-locks").length;
    await act(() => router.navigate(`/sites/${SITE_2}`));
    await waitFor(() => {
      expect(sent.filter((s) => s.path === "/api/site-locks").length).toBeGreaterThan(locks);
    });
  });

  it("shows only the password page until the session unlocks it, then the site", async () => {
    let unlocked = false;
    const sent = fakeServer({
      "GET /api/me": [200, me([A1, A2])],
      "GET /api/site-locks": () => [200, { locked: unlocked ? [] : [SITE_1] }],
      [`POST /api/sites/${SITE_1}/unlock`]: (request) => {
        const body = request.body as { password: string };
        if (body.password !== PASSWORD) return [403, { error: "wrong_password" }];
        unlocked = true;
        return [200, { session: { ...me([A1, A2]), csrfToken: NEW_CSRF } }];
      },
      "GET /api/working-site": [200, { createKinds: ["object"], review: false }],
    });
    const user = userEvent.setup();
    renderAt(`/sites/${SITE_1}`);
    expect(
      await screen.findByRole("heading", {
        level: 1,
        name: "Invented archive site has a password",
      }),
    ).toBeTruthy();
    const nav = screen.getByRole("navigation", { name: "Oculus" });
    expect(within(nav).queryByRole("link", { name: "Item records" })).toBeNull();
    expect(sent.some((s) => s.path === "/api/working-site")).toBe(false);

    const field = screen.getByLabelText("Site password");
    expect(field.getAttribute("type")).toBe("password");
    await user.type(field, "copper meadow ferry 1887");
    await user.click(screen.getByRole("button", { name: "Open site" }));
    expect(await screen.findByText("That isn't this site's password.")).toBeTruthy();

    await user.clear(field);
    await user.type(field, PASSWORD);
    await user.click(screen.getByRole("button", { name: "Open site" }));
    expect(
      await screen.findByRole("heading", { level: 1, name: "Invented archive site" }),
    ).toBeTruthy();
    const posts = sent.filter((s) => s.path === `/api/sites/${SITE_1}/unlock`);
    expect(posts.map((p) => p.body)).toEqual([
      { password: "copper meadow ferry 1887" },
      { password: PASSWORD },
    ]);
    expect(posts.every((p) => p.headers["x-oculus-csrf"] === "f".repeat(43))).toBe(true);
    expect(within(nav).getByRole("link", { name: "Item records" })).toBeTruthy();
  });

  it("says when to try again after too many tries", async () => {
    fakeServer({
      "GET /api/me": [200, me([A1])],
      "GET /api/site-locks": [200, { locked: [SITE_1] }],
      [`POST /api/sites/${SITE_1}/unlock`]: [429, { error: "throttled", retryAfterSeconds: 40 }],
    });
    const user = userEvent.setup();
    renderAt(`/sites/${SITE_1}`);
    await user.type(await screen.findByLabelText("Site password"), PASSWORD);
    await user.click(screen.getByRole("button", { name: "Open site" }));
    expect(await screen.findByText(/Wait 40 seconds/)).toBeTruthy();
  });

  it("says to ask a system manager when the stored password can't be checked any more (S-091)", async () => {
    fakeServer({
      "GET /api/me": [200, me([A1])],
      "GET /api/site-locks": [200, { locked: [SITE_1] }],
      [`POST /api/sites/${SITE_1}/unlock`]: [409, { error: "password_unusable" }],
    });
    const user = userEvent.setup();
    renderAt(`/sites/${SITE_1}`);
    await user.type(await screen.findByLabelText("Site password"), PASSWORD);
    await user.click(screen.getByRole("button", { name: "Open site" }));
    const said = await screen.findByRole("alert");
    expect(said.textContent).toMatch(/has to be set again.*Ask your system manager/);
  });

  it("never asks a system manager, and opens the other sites as before", async () => {
    const sent = fakeServer({
      "GET /api/me": [200, { ...me([A1]), systemAdmin: true }],
      "GET /api/working-site": [200, { createKinds: ["object"], review: false }],
    });
    renderAt(`/sites/${SITE_1}`);
    expect(
      await screen.findByRole("heading", { level: 1, name: "Invented archive site" }),
    ).toBeTruthy();
    expect(sent.some((s) => s.path === "/api/site-locks")).toBe(false);
  });
});

describe("a site's password in System settings", () => {
  const admin = { ...me([A1, A2, B1]), systemAdmin: true };

  it("sets it, typed twice, and offers it only for the session's organization", async () => {
    let has = false;
    const sent = fakeServer({
      "GET /api/me": [200, admin],
      [`GET /api/sites/${SITE_1}/password`]: () => [200, { protected: has, version: has ? 1 : 0 }],
      [`GET /api/sites/${SITE_2}/password`]: [200, { protected: false, version: 0 }],
      [`PUT /api/sites/${SITE_1}/password`]: () => {
        has = true;
        return [200, { protected: true, version: 1 }];
      },
    });
    const user = userEvent.setup();
    renderAt("/settings/sites");
    const table = await screen.findByRole("table");
    const library = within(table)
      .getByRole("cell", { name: "Invented library site" })
      .closest("tr");
    expect(library?.textContent).toContain("Switch to Invented Library");
    await user.click(
      await screen.findByRole("button", { name: "Set password of Invented archive site" }),
    );
    await user.type(screen.getByLabelText(/New password for Invented archive site/), PASSWORD);
    await user.type(screen.getByLabelText(/The same password again/), `${PASSWORD}x`);
    await user.click(screen.getByRole("button", { name: "Save password" }));
    expect(await screen.findByText("The two passwords aren't the same.")).toBeTruthy();
    expect(sent.some((s) => s.method === "PUT")).toBe(false);
    await user.clear(screen.getByLabelText(/The same password again/));
    await user.type(screen.getByLabelText(/The same password again/), PASSWORD);
    await user.click(screen.getByRole("button", { name: "Save password" }));
    expect(await screen.findByText(/Password saved/)).toBeTruthy();
    const put = sent.find((s) => s.method === "PUT");
    expect(put?.body).toEqual({ password: PASSWORD });
    expect(put?.headers["x-oculus-csrf"]).toBe("f".repeat(43));
    await waitFor(() => {
      expect(
        screen.getByRole("button", { name: "Change password of Invented archive site" }),
      ).toBeTruthy();
    });
    expect(document.body.textContent).not.toContain(PASSWORD);
  });

  it("shows the server's reasons, asks to confirm who they are, and removes it", async () => {
    let fresh = false;
    let has = true;
    const sent = fakeServer({
      "GET /api/me": [200, admin],
      [`GET /api/sites/${SITE_1}/password`]: () => [200, { protected: has, version: 3 }],
      [`GET /api/sites/${SITE_2}/password`]: [200, { protected: false, version: 0 }],
      [`PUT /api/sites/${SITE_1}/password`]: () =>
        fresh
          ? [
              422,
              {
                error: "invalid",
                issues: [
                  {
                    path: ["password"],
                    code: "context_words",
                    message:
                      "That password is mostly made of names or words connected with this site. Choose another.",
                  },
                ],
              },
            ]
          : [403, { error: "reauthentication_required" }],
      "POST /api/reauthenticate": () => {
        fresh = true;
        return [200, { session: admin }];
      },
      [`DELETE /api/sites/${SITE_1}/password`]: () => {
        has = false;
        return [200, { protected: false, version: 4 }];
      },
    });
    const user = userEvent.setup();
    renderAt("/settings/sites");
    await user.click(
      await screen.findByRole("button", { name: "Change password of Invented archive site" }),
    );
    await user.type(screen.getByLabelText(/New password for/), "invented archive site 2026");
    await user.type(screen.getByLabelText(/The same password again/), "invented archive site 2026");
    await user.click(screen.getByRole("button", { name: "Save password" }));
    expect(await screen.findByRole("heading", { name: "Confirm it's you" })).toBeTruthy();
    await user.type(screen.getByLabelText("Your password"), "an invented passphrase");
    await user.type(screen.getByLabelText(/Code from your app/), "123456");
    await user.click(screen.getByRole("button", { name: "Confirm and continue" }));
    expect(await screen.findByText(/mostly made of names or words/)).toBeTruthy();
    await user.click(screen.getByRole("button", { name: "Cancel" }));

    await user.click(
      screen.getByRole("button", { name: "Remove the password of Invented archive site" }),
    );
    await user.click(screen.getByRole("button", { name: "Remove password" }));
    expect(await screen.findByText(/Password removed/)).toBeTruthy();
    expect(sent.some((s) => s.method === "DELETE")).toBe(true);
    await waitFor(() => {
      expect(
        screen.getByRole("button", { name: "Set password of Invented archive site" }),
      ).toBeTruthy();
    });
  });

  it("asks for a password to be set again when it is stored with older protection or can't be checked (S-091)", async () => {
    fakeServer({
      "GET /api/me": [200, admin],
      [`GET /api/sites/${SITE_1}/password`]: [
        200,
        { protected: true, version: 2, stored: "outdated" },
      ],
      [`GET /api/sites/${SITE_2}/password`]: [
        200,
        { protected: true, version: 5, stored: "unusable" },
      ],
    });
    renderAt("/settings/sites");
    expect(
      await screen.findByText(
        /The password of Invented archive site is stored with older protection\. Set it again/,
      ),
    ).toBeTruthy();
    expect(
      await screen.findByText(
        /The password of Invented second site can't be checked any more, so nobody with a role there can open the site\. Set it again\./,
      ),
    ).toBeTruthy();
    // The way to do it is right there.
    expect(
      screen.getByRole("button", { name: "Change password of Invented second site" }),
    ).toBeTruthy();
  });

  it("says nothing more about a password stored as today's rules ask", async () => {
    fakeServer({
      "GET /api/me": [200, admin],
      [`GET /api/sites/${SITE_1}/password`]: [
        200,
        { protected: true, version: 2, stored: "current" },
      ],
      [`GET /api/sites/${SITE_2}/password`]: [
        200,
        { protected: false, version: 0, stored: "none" },
      ],
    });
    renderAt("/settings/sites");
    await screen.findByRole("button", { name: "Change password of Invented archive site" });
    await screen.findByRole("button", { name: "Set password of Invented second site" });
    expect(screen.queryByText(/Set it again/)).toBeNull();
  });

  it("drops a change waiting for the confirmation when its own form is cancelled", async () => {
    let has = true;
    const sent = fakeServer({
      "GET /api/me": [200, admin],
      [`GET /api/sites/${SITE_1}/password`]: () => [200, { protected: has, version: 3 }],
      [`GET /api/sites/${SITE_2}/password`]: [200, { protected: false, version: 0 }],
      [`PUT /api/sites/${SITE_1}/password`]: [403, { error: "reauthentication_required" }],
      [`DELETE /api/sites/${SITE_1}/password`]: () => {
        if (sent.filter((s) => s.method === "DELETE").length < 2) {
          return [403, { error: "reauthentication_required" }];
        }
        has = false;
        return [200, { protected: false, version: 4 }];
      },
      "POST /api/reauthenticate": [200, { session: admin }],
    });
    const user = userEvent.setup();
    renderAt("/settings/sites");
    // A new password is sent, the confirmation is asked for, and the
    // person cancels the password form instead: nothing waits any more.
    await user.click(
      await screen.findByRole("button", { name: "Change password of Invented archive site" }),
    );
    const first = screen.getByLabelText(/New password for/);
    expect(document.activeElement).toBe(first);
    await user.type(first, PASSWORD);
    await user.type(screen.getByLabelText(/The same password again/), PASSWORD);
    await user.click(screen.getByRole("button", { name: "Save password" }));
    expect(await screen.findByRole("heading", { name: "Confirm it's you" })).toBeTruthy();
    const form = first.closest("form");
    if (form === null) throw new Error("no password form");
    await user.click(within(form).getByRole("button", { name: "Cancel" }));
    expect(screen.queryByRole("heading", { name: "Confirm it's you" })).toBeNull();
    // The same for a removal the person decides to keep.
    await user.click(
      screen.getByRole("button", { name: "Remove the password of Invented archive site" }),
    );
    await user.click(screen.getByRole("button", { name: "Remove password" }));
    expect(await screen.findByRole("heading", { name: "Confirm it's you" })).toBeTruthy();
    await user.click(screen.getByRole("button", { name: "Keep it" }));
    expect(screen.queryByRole("heading", { name: "Confirm it's you" })).toBeNull();
    expect(sent.filter((s) => s.method === "PUT")).toHaveLength(1);
    expect(sent.filter((s) => s.method === "DELETE")).toHaveLength(1);
    expect(sent.some((s) => s.path === "/api/reauthenticate")).toBe(false);
  });
});
