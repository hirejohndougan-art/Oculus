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
import { ApiError } from "../api";
import { makeQueryClient } from "../App";
import {
  RECORD_ID,
  TEMPLATES_REPLY,
  TYPES_REPLY,
  VERSIONS_REPLY,
  recordReply,
} from "../records/records.fixtures";
import { forgetLists } from "../records/listMemory";
import { LOCKS_ASKED_AGAIN_MS, SITE_LOCKS_KEY, asksForLocksAgain, unlockProblem } from "./SiteLock";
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
  forgetLists();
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
    // Said on the field itself, which has the focus again (S-099).
    await waitFor(() => {
      expect(field.getAttribute("aria-invalid")).toBe("true");
    });
    expect(document.activeElement).toBe(field);
    const described = (field.getAttribute("aria-describedby") ?? "")
      .split(" ")
      .map((id) => document.getElementById(id)?.textContent ?? "")
      .join(" ");
    expect(described).toContain("That isn't this site's password.");

    await user.clear(field);
    expect(field.getAttribute("aria-invalid")).not.toBe("true");
    expect(screen.queryByText("That isn't this site's password.")).toBeNull();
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

  it("puts the password page in front of a site locked while someone works in it, and keeps what they typed (S-099)", async () => {
    const record = `/api/records/${RECORD_ID}`;
    let lockedNow = false;
    const sent = fakeServer({
      "GET /api/me": [200, me([A1, A2])],
      "GET /api/site-locks": () => [200, { locked: lockedNow ? [SITE_1] : [] }],
      "GET /api/working-site": [200, { createKinds: ["object"], review: true }],
      "GET /api/record-types": [200, TYPES_REPLY],
      "GET /api/templates": [200, TEMPLATES_REPLY],
      "GET /api/records?limit=25": [200, { records: [], next: null }],
      [`GET ${record}`]: () => (lockedNow ? [404, { error: "not_found" }] : [200, recordReply()]),
      [`GET ${record}/versions?limit=100`]: [200, VERSIONS_REPLY],
      [`GET ${record}/shares`]: [200, { shares: [] }],
      "POST /api/records/check": [200, { issues: [] }],
      // A locked site answers like one the person has no role on.
      [`PUT ${record}`]: () =>
        lockedNow
          ? [404, { error: "not_found" }]
          : [200, { record: {}, version: 4, changed: true }],
      [`POST /api/sites/${SITE_1}/unlock`]: () => {
        lockedNow = false;
        return [200, { session: { ...me([A1, A2]), csrfToken: NEW_CSRF } }];
      },
    });
    const user = userEvent.setup();
    const { router } = renderAt(`/sites/${SITE_1}/records/${RECORD_ID}`);
    await screen.findByRole("heading", { level: 1, name: "An invented lantern" });
    await user.type(screen.getByLabelText(/^Shelf/), "Typed before the lock");
    // A system manager sets a password; the person's save is refused.
    lockedNow = true;
    const asked = sent.filter((s) => s.path === "/api/site-locks").length;
    await user.click(screen.getByRole("button", { name: "Save changes" }));
    expect(
      await screen.findByRole(
        "heading",
        { level: 1, name: "Invented archive site has a password" },
        { timeout: 4000 },
      ),
    ).toBeTruthy();
    // Asked once more (after the quiet two seconds a refusal just before leaves).
    expect(sent.filter((s) => s.path === "/api/site-locks").length).toBe(asked + 1);
    // Not a use of the session: the person didn't ask it.
    expect(
      sent.filter((s) => s.path === "/api/site-locks").at(-1)?.headers["x-oculus-background"],
    ).toBe("1");
    expect(screen.getByText(/What you had open is kept, with anything you typed/)).toBeTruthy();
    // The screens are out of reach behind the page, not gone.
    expect(screen.queryByRole("heading", { level: 1, name: "An invented lantern" })).toBeNull();
    expect(screen.queryByRole("textbox", { name: /^Shelf/ })).toBeNull();
    const kept = document.querySelector('[data-screens="kept"]');
    expect(kept?.hasAttribute("hidden")).toBe(true);
    expect(kept?.hasAttribute("inert")).toBe(true);

    // Going elsewhere instead still asks about what was typed, in sight
    // above the password page (the editor that asks is hidden).
    await act(() => router.navigate(`/sites/${SITE_2}`));
    const leave = await screen.findByRole("region", { name: "Leave without saving?" });
    expect(kept?.contains(leave)).toBe(false);
    await user.click(within(leave).getByRole("button", { name: "Stay on this record" }));
    expect(router.state.location.pathname).toBe(`/sites/${SITE_1}/records/${RECORD_ID}`);

    await user.type(screen.getByLabelText("Site password"), PASSWORD);
    await user.click(screen.getByRole("button", { name: "Open site" }));
    await screen.findByRole("heading", { level: 1, name: "An invented lantern" });
    await waitFor(() => {
      expect(screen.queryByLabelText("Site password")).toBeNull();
    });
    expect(screen.getByLabelText<HTMLInputElement>(/^Shelf/).value).toBe("Typed before the lock");
    expect(document.querySelector('[data-screens="shown"]')).not.toBeNull();
    // And the save goes through now.
    await user.click(screen.getByRole("button", { name: "Save changes" }));
    expect(await screen.findByText("Saved.")).toBeTruthy();
    const puts = sent.filter((s) => s.method === "PUT");
    expect(puts.at(-1)?.body).toMatchObject({
      record: { fields: { shelf: "Typed before the lock" } },
    });
  });

  it("asks for the locks again after a refusal, but not for every refusal at once (S-099)", async () => {
    let time = 10_000;
    const client = makeQueryClient();
    const invalidated = vi.fn(() => Promise.resolve([SITE_1]));
    const due: (() => void)[] = [];
    const waits: number[] = [];
    const check = asksForLocksAgain(
      client,
      () => time,
      (run, ms) => {
        due.push(run);
        waits.push(ms);
      },
      invalidated,
    );
    const refused = new ApiError(404, "not_found", {});
    check(new ApiError(422, "invalid", {}), "/api/records/check");
    check(new ApiError(500, "internal_error", {}), "/api/records");
    check(new Error("not the server's answer"), "/api/records");
    // Neither the locks question's own refusal nor a wrong password asks again.
    check(new ApiError(403, "not_permitted", {}), "/api/site-locks");
    check(new ApiError(403, "wrong_password", {}), `/api/sites/${SITE_1}/unlock`);
    expect(invalidated).not.toHaveBeenCalled();
    check(refused, "/api/records/x");
    expect(invalidated).toHaveBeenCalledTimes(1);
    // The answer goes where the frame reads it.
    await Promise.resolve();
    expect(client.getQueryData(SITE_LOCKS_KEY)).toEqual([SITE_1]);
    // Refusals just after wait for the two seconds to pass, then ask once.
    time += 500;
    check(new ApiError(403, "not_permitted", {}), "/api/people");
    check(refused, "/api/records/y");
    expect(invalidated).toHaveBeenCalledTimes(1);
    expect(waits).toEqual([LOCKS_ASKED_AGAIN_MS - 500]);
    time += LOCKS_ASKED_AGAIN_MS - 500;
    due.shift()?.();
    expect(invalidated).toHaveBeenCalledTimes(2);
    // Long after, the next refusal asks at once.
    time += LOCKS_ASKED_AGAIN_MS;
    check(refused, "/api/records/x");
    expect(invalidated).toHaveBeenCalledTimes(3);
    expect(due).toEqual([]);
  });

  it("says a site that has lost its password is opening, not that something went wrong (S-099)", () => {
    expect(unlockProblem(new ApiError(409, "not_protected", {}))).toBe(
      "This site has no password any more. Opening it…",
    );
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

  it("says a password someone else removed meanwhile was gone already, not that something went wrong (S-099)", async () => {
    let has = true;
    fakeServer({
      "GET /api/me": [200, admin],
      [`GET /api/sites/${SITE_1}/password`]: () => [200, { protected: has, version: 3 }],
      [`GET /api/sites/${SITE_2}/password`]: [200, { protected: false, version: 0 }],
      [`DELETE /api/sites/${SITE_1}/password`]: () => {
        has = false;
        return [409, { error: "not_protected" }];
      },
    });
    const user = userEvent.setup();
    renderAt("/settings/sites");
    await user.click(
      await screen.findByRole("button", { name: "Remove the password of Invented archive site" }),
    );
    await user.click(screen.getByRole("button", { name: "Remove password" }));
    expect(await screen.findByText("This site had no password any more.")).toBeTruthy();
    expect(screen.queryByText(/Something went wrong/)).toBeNull();
    await waitFor(() => {
      expect(
        screen.getByRole("button", { name: "Set password of Invented archive site" }),
      ).toBeTruthy();
    });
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
