// @vitest-environment jsdom
// The frame (T-045): the sidebar with the Oculus name, the organization and
// the site selector listing only the person's sites; straight to the only
// site; choosing among several; switching organization for another
// organization's site; the top bar with the person and signing out.
import { act, cleanup, fireEvent, screen, waitFor, within } from "@testing-library/react";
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
import { hasUnsavedChanges, isSessionEnding } from "../idle/unsaved";
import {
  RECORD_ID,
  TEMPLATES_REPLY,
  TYPES_REPLY,
  VERSIONS_REPLY,
  recordReply,
} from "../records/records.fixtures";
import { initials } from "./initials";

afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
  window.localStorage.clear();
  window.sessionStorage.clear();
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

describe("the frame", () => {
  it("goes straight to the only site, with the sidebar and the person", async () => {
    fakeServer({ "GET /api/me": [200, me([A1])] });
    const { router } = renderAt("/");
    expect(
      await screen.findByRole("heading", { level: 1, name: "What needs you today" }),
    ).toBeTruthy();
    expect(router.state.location.pathname).toBe(`/sites/${SITE_1}/home`);
    const nav = screen.getByRole("navigation", { name: "Oculus" });
    expect(within(nav).getByText("Oculus")).toBeTruthy();
    expect(within(nav).getByText("Invented Archive")).toBeTruthy();
    expect(screen.getByRole("button", { name: "Account: Ada Invented" })).toBeTruthy();
    expect(screen.getByRole("link", { name: "Skip to main content" }).getAttribute("href")).toBe(
      "#main",
    );
  });

  it("opens and closes the sidebar as a drawer from the Menu button (narrow screens)", async () => {
    fakeServer({ "GET /api/me": [200, me([A1])] });
    renderAt("/");
    await screen.findByRole("heading", { level: 1, name: "What needs you today" });
    const menu = screen.getByRole("button", { name: "Menu" });
    const nav = screen.getByRole("navigation", { name: "Oculus" });
    expect(menu.getAttribute("aria-controls")).toBe(nav.id);
    expect(menu.getAttribute("aria-expanded")).toBe("false");
    expect(nav.getAttribute("data-open")).toBe("false");
    await userEvent.click(menu);
    expect(menu.getAttribute("aria-expanded")).toBe("true");
    expect(nav.getAttribute("data-open")).toBe("true");
    await userEvent.keyboard("{Escape}");
    expect(nav.getAttribute("data-open")).toBe("false");
    // Choosing a place closes it too.
    await userEvent.click(menu);
    await userEvent.click(within(nav).getByRole("link", { name: "Items" }));
    await waitFor(() => {
      expect(nav.getAttribute("data-open")).toBe("false");
    });
  });

  it("shows Design straight below the site selector, in the phone menu too (S-636)", async () => {
    fakeServer({
      "GET /api/me": [200, me([A1, A2])],
      "GET /api/working-site": [
        200,
        { createKinds: ["object"], review: false, design: true, view: true },
      ],
    });
    renderAt(`/sites/${SITE_1}`);
    const nav = await screen.findByRole("navigation", { name: "Oculus" });
    const design = await within(nav).findByRole("link", { name: "Design" });
    const selector = within(nav).getByRole("button", { name: /Invented archive site/ });
    // After the site selector, before View public site and the areas.
    const after = (a: Node, b: Node) =>
      (a.compareDocumentPosition(b) & Node.DOCUMENT_POSITION_FOLLOWING) !== 0;
    expect(after(selector, design)).toBe(true);
    const firstArea = nav.querySelector("[data-area]");
    expect(firstArea).not.toBeNull();
    if (firstArea !== null) expect(after(design, firstArea)).toBe(true);
    // The phone menu is the same sidebar, opened as a drawer: Design is there.
    await userEvent.click(screen.getByRole("button", { name: "Menu" }));
    expect(within(nav).getByRole("link", { name: "Design" })).toBe(design);
  });

  it("shows no Design link to someone who may not change the design (S-636)", async () => {
    fakeServer({
      "GET /api/me": [200, me([A1])],
      "GET /api/working-site": [
        200,
        { createKinds: ["object"], review: false, design: false, view: true },
      ],
    });
    renderAt(`/sites/${SITE_1}`);
    const nav = await screen.findByRole("navigation", { name: "Oculus" });
    await screen.findByRole("heading", { level: 1 });
    expect(nav.querySelector("[data-pinned]")).toBeNull();
  });

  it("opens the site's public home in a new tab, with nothing of the session (T-070)", async () => {
    fakeServer({
      "GET /api/me": [200, me([{ ...A1, publicOrigin: "http://localhost:4781" }])],
    });
    renderAt("/");
    const nav = await screen.findByRole("navigation", { name: "Oculus" });
    const link = await within(nav).findByRole("link", { name: /^View public site/ });
    expect(link.textContent).toBe("View public site (opens in a new tab)");
    expect(link.getAttribute("href")).toBe("http://localhost:4781/");
    expect(link.getAttribute("target")).toBe("_blank");
    expect(link.getAttribute("rel")).toBe("noopener noreferrer");
    expect(link.getAttribute("referrerpolicy")).toBe("no-referrer");
    expect(link.getAttribute("href")).not.toContain("f".repeat(43));
  });

  it("opens the public site with the edit bar for those who may have it, plainly for others (S-907b)", async () => {
    const PASS = "http://localhost:4781/site/editor?pass=abc&to=%2F";
    for (const [reply, lands] of [
      [[200, { url: PASS }], PASS],
      [[404, { error: "not_found" }], "http://localhost:4781/"],
    ] as const) {
      const sent = fakeServer({
        "GET /api/me": [200, me([{ ...A1, publicOrigin: "http://localhost:4781" }])],
        [`POST /api/sites/${SITE_1}/editor-pass`]: reply,
      });
      const tab = { opener: {} as unknown, location: { replace: vi.fn() } };
      const open = vi.fn(() => tab);
      vi.stubGlobal("open", open);
      renderAt("/");
      const nav = await screen.findByRole("navigation", { name: "Oculus" });
      const link = await within(nav).findByRole("link", { name: /^View public site/ });
      link.focus();
      await userEvent.keyboard("{Enter}");
      await waitFor(() => {
        expect(tab.location.replace).toHaveBeenCalledWith(lands);
      });
      expect(open).toHaveBeenCalledWith("", "_blank");
      expect(tab.opener).toBeNull();
      expect(sent.find((s) => s.path.endsWith("/editor-pass"))?.body).toEqual({});
      cleanup();
    }
  });

  it("on the desktop, hands the launcher the pass, never an address (S-907b)", async () => {
    vi.stubGlobal("open", vi.fn());
    const sent = fakeServer({
      "GET /api/me": [
        200,
        {
          ...me([{ ...A1, publicOrigin: "http://localhost:4781" }]),
          opensPublicSites: "desktop",
        },
      ],
      [`POST /api/sites/${SITE_1}/editor-pass`]: [
        200,
        { url: "http://localhost:4781/site/editor?pass=aB3-_x&to=%2F" },
      ],
      "POST /api/desktop/public-site": [200, { opened: true }],
    });
    renderAt("/");
    const nav = await screen.findByRole("navigation", { name: "Oculus" });
    await userEvent.click(await within(nav).findByRole("link", { name: /^View public site/ }));
    await waitFor(() => {
      expect(sent.find((s) => s.path === "/api/desktop/public-site")?.body).toEqual({
        siteId: SITE_1,
        pass: "aB3-_x",
      });
    });
  });

  it("on the desktop, asks the launcher to open the site in the default browser (T-071)", async () => {
    const open = vi.fn();
    vi.stubGlobal("open", open);
    const sent = fakeServer({
      "GET /api/me": [
        200,
        {
          ...me([{ ...A1, publicOrigin: "http://localhost:4781" }]),
          opensPublicSites: "desktop",
        },
      ],
      "POST /api/desktop/public-site": [200, { opened: true }],
    });
    renderAt("/");
    const nav = await screen.findByRole("navigation", { name: "Oculus" });
    const link = await within(nav).findByRole("link", { name: /^View public site/ });
    await userEvent.click(link);
    await waitFor(() => {
      expect(sent.some((s) => s.path === "/api/desktop/public-site")).toBe(true);
    });
    const request = sent.find((s) => s.path === "/api/desktop/public-site");
    expect(request?.body).toEqual({ siteId: SITE_1 });
    expect(open).not.toHaveBeenCalled();
  });

  it("on the desktop, opens the link itself when the launcher could not start a browser (S-116)", async () => {
    const open = vi.fn();
    vi.stubGlobal("open", open);
    fakeServer({
      "GET /api/me": [
        200,
        {
          ...me([{ ...A1, publicOrigin: "http://localhost:4781" }]),
          opensPublicSites: "desktop",
        },
      ],
      "POST /api/desktop/public-site": [200, { opened: false }],
    });
    renderAt("/");
    const nav = await screen.findByRole("navigation", { name: "Oculus" });
    await userEvent.click(await within(nav).findByRole("link", { name: /^View public site/ }));
    await waitFor(() => {
      expect(open).toHaveBeenCalledWith("http://localhost:4781/", "_blank", "noopener,noreferrer");
    });
  });

  it("shows the button disabled, with the reason, when the site has no public address", async () => {
    fakeServer({ "GET /api/me": [200, me([A1])] });
    renderAt("/");
    const nav = await screen.findByRole("navigation", { name: "Oculus" });
    const button = await within(nav).findByRole("button", { name: "View public site" });
    expect((button as HTMLButtonElement).disabled).toBe(true);
    expect(within(nav).getByText("This site has no public address yet")).toBeTruthy();
    expect(within(nav).queryByRole("link", { name: /View public site/ })).toBeNull();
  });

  it("tells the person when someone typed wrong two-step codes for their account (D-085)", async () => {
    // An urgent notification: the bell and Home have it, and nothing lies over the page (S-3400).
    const alert = {
      key: "sign_in_alert:own",
      kind: "sign_in_alert",
      group: "security",
      level: 1,
      at: "2026-11-20T10:00:00.000Z",
      link: "/two-step",
      count: 3,
      urgent: true,
      read: true,
      snoozedUntil: null,
      cleared: false,
    };
    let urgent = [alert];
    const sent = fakeServer({
      "GET /api/me": [200, me([A1])],
      "GET /api/notifications/count": () => [200, { unread: 0, urgent }],
      // Home shows the list too, which brings the count with it (T-204f).
      "GET /api/notifications": () => [
        200,
        { unread: 0, urgent, notifications: urgent, muted: [], missing: [] },
      ],
      "POST /api/notifications/changes": () => {
        urgent = [];
        return [200, { undo: [] }];
      },
    });
    renderAt("/");
    await screen.findByRole("button", { name: "Notifications, none unread, 1 urgent" });
    expect(
      await screen.findAllByText(/typed wrong two-step codes for your account 3 times/),
    ).toHaveLength(1);
    expect(screen.queryByRole("region", { name: "Urgent" })).toBeNull();
    await userEvent.click(screen.getByRole("button", { name: /^Not today: Someone typed/ }));
    await waitFor(() => {
      expect(screen.queryByText(/wrong two-step codes/)).toBeNull();
    });
    expect(sent.find((r) => r.path === "/api/notifications/changes")?.body).toMatchObject({
      action: "snooze",
      until: "tomorrow",
      items: [{ key: "sign_in_alert:own" }],
    });
    cleanup();
    fakeServer({
      "GET /api/me": [200, me([A1])],
      "GET /api/notifications/count": [200, { unread: 0, urgent: [] }],
    });
    renderAt("/");
    await screen.findByRole("heading", { level: 1, name: "What needs you today" });
    expect(screen.queryByText(/wrong two-step codes/)).toBeNull();
  });

  it("takes a wrong-codes alert away once the person says it was them, and says when it was (S-2200)", async () => {
    const alert = {
      key: "sign_in_alert:own",
      kind: "sign_in_alert",
      group: "security",
      level: 7,
      at: "2026-11-20T18:00:00.000Z",
      link: "/two-step",
      count: 1,
      urgent: true,
      read: false,
      snoozedUntil: null,
      cleared: false,
    };
    let urgent = [alert];
    const sent = fakeServer({
      "GET /api/me": [
        200,
        { ...me([A1]), secondStepAlerts: { recent: 1, lastAt: "2026-11-20T18:00:00.000Z" } },
      ],
      "GET /api/notifications/count": () => [200, { unread: 0, urgent }],
      "GET /api/notifications": () => [
        200,
        { unread: 0, urgent, notifications: urgent, muted: [], missing: [] },
      ],
      "POST /api/notifications/changes": () => {
        urgent = [];
        return [200, { undo: [] }];
      },
    });
    renderAt("/two-step");
    // The page it leads to says what happened and what to do.
    expect(await screen.findByText(/the last on .*Nov 20.*choose "That was me"/)).toBeTruthy();
    await userEvent.click(
      await screen.findByRole("button", { name: /^Notifications, .*1 urgent$/ }),
    );
    expect(
      await screen.findByText(/for your account once in the last 30 days \(last .*Nov 20/),
    ).toBeTruthy();
    await userEvent.click(screen.getByRole("button", { name: /^That was me: Someone typed/ }));
    await waitFor(() => {
      expect(screen.queryByText(/^Someone typed wrong two-step codes/)).toBeNull();
    });
    expect(sent.find((r) => r.path === "/api/notifications/changes")?.body).toMatchObject({
      action: "clear",
      items: [{ key: "sign_in_alert:own", level: 7 }],
    });
  });

  it("asks a person with several sites to choose, listing only theirs", async () => {
    fakeServer({ "GET /api/me": [200, me([A1, A2])] });
    const { router } = renderAt("/");
    expect(await screen.findByRole("heading", { level: 1, name: "Choose a site" })).toBeTruthy();
    const list = screen.getByRole("list", { name: "Your sites" });
    expect(
      within(list)
        .getAllByRole("button")
        .map((b) => b.textContent),
    ).toEqual(["Invented archive siteInvented Archive", "Invented second siteInvented Archive"]);
    await userEvent.click(within(list).getByRole("button", { name: /Invented second site/ }));
    await waitFor(() => {
      expect(router.state.location.pathname).toBe(`/sites/${SITE_2}/home`);
    });
  });

  it("tells a person with no site whom to ask", async () => {
    fakeServer({ "GET /api/me": [200, me([])] });
    renderAt("/");
    expect(await screen.findByText(/Ask a system manager to give you one/)).toBeTruthy();
  });

  it("switches organization (a new session) before opening another organization's site", async () => {
    const sent = fakeServer({
      "GET /api/me": [200, me([A1, B1])],
      "POST /api/organization": [
        200,
        { session: { organizationId: ORG_B, csrfToken: "s".repeat(43) } },
      ],
    });
    const { router } = renderAt(`/sites/${SITE_1}`);
    await screen.findByRole("heading", { level: 1, name: "Invented archive site" });
    await userEvent.click(screen.getByRole("button", { name: /Site/ }));
    const listbox = await screen.findByRole("listbox");
    expect(
      within(listbox)
        .getAllByRole("option")
        .map((o) => o.textContent),
    ).toEqual(["Invented archive site", "Invented library site"]);
    await userEvent.click(within(listbox).getByRole("option", { name: "Invented library site" }));
    await waitFor(() => {
      expect(router.state.location.pathname).toBe(`/sites/${SITE_3}/home`);
    });
    const post = sent.find((s) => s.path === "/api/organization");
    expect(post?.body).toEqual({ organizationId: ORG_B });
    // The CSRF token came from GET /api/me.
    expect(post?.headers["x-oculus-csrf"]).toBe("f".repeat(43));
  });

  it("switches once to the only site's organization, and stops if that fails", async () => {
    let calls = 0;
    fakeServer({
      "GET /api/me": [200, me([B1])],
      "POST /api/organization": () => {
        calls += 1;
        return [403, { error: "not_permitted" }];
      },
    });
    renderAt("/");
    expect(await screen.findByText("Something went wrong. Try again.")).toBeTruthy();
    await new Promise((resolve) => setTimeout(resolve, 50));
    expect(calls).toBe(1);
    expect(screen.getByRole("list", { name: "Your sites" })).toBeTruthy();
  });

  it("says a site the person can't open is not available", async () => {
    fakeServer({ "GET /api/me": [200, me([A1])] });
    renderAt(`/sites/${SITE_3}`);
    expect(await screen.findByRole("heading", { name: "Site not available" })).toBeTruthy();
  });

  it("signs out from the account menu and returns to the Login screen", async () => {
    const sent = fakeServer({
      "GET /api/me": [200, me([A1])],
      "POST /api/sign-out": [200, { signedOut: true }],
    });
    renderAt("/");
    await userEvent.click(await screen.findByRole("button", { name: "Account: Ada Invented" }));
    await userEvent.click(await screen.findByRole("menuitem", { name: "Sign out" }));
    expect(await screen.findByRole("heading", { name: "Sign in" })).toBeTruthy();
    expect(screen.getByText("You are signed out.")).toBeTruthy();
    expect(sent.find((s) => s.path === "/api/sign-out")?.headers["x-oculus-csrf"]).toBe(
      "f".repeat(43),
    );
  });

  /** An edited record open in the frame, not saved. */
  async function editing(routes: Parameters<typeof fakeServer>[0] = {}, sites = [A1]) {
    const API = `/api/records/${RECORD_ID}`;
    const sent = fakeServer({
      "GET /api/me": [200, me(sites)],
      "GET /api/working-site": [200, { createKinds: ["object"], review: false }],
      "GET /api/record-types": [200, TYPES_REPLY],
      "GET /api/templates": [200, TEMPLATES_REPLY],
      [`GET ${API}`]: [200, recordReply()],
      [`GET ${API}/versions?limit=100`]: [200, VERSIONS_REPLY],
      "POST /api/records/check": [200, { issues: [] }],
      "POST /api/sign-out": [200, { signedOut: true }],
      ...routes,
    });
    renderAt(`/sites/${SITE_1}/records/${RECORD_ID}`);
    await screen.findByRole("heading", { level: 1, name: "An invented lantern" });
    fireEvent.change(await screen.findByLabelText(/^Note \(required\)/), {
      target: { value: "Tin, dented." },
    });
    await waitFor(() => {
      expect(hasUnsavedChanges()).toBe(true);
    });
    return sent;
  }

  it("asks before signing out with changes that aren't saved, and keeps them if told to (S-2013)", async () => {
    const sent = await editing();
    const signOut = async () => {
      await userEvent.click(await screen.findByRole("button", { name: "Account: Ada Invented" }));
      await userEvent.click(await screen.findByRole("menuitem", { name: "Sign out" }));
    };
    await signOut();
    expect(await screen.findByRole("heading", { name: "Sign out without saving?" })).toBeTruthy();
    expect(sent.some((s) => s.path === "/api/sign-out")).toBe(false);
    // The menu it was asked from doesn't take the focus back.
    await new Promise((resolve) => setTimeout(resolve, 100));
    expect(document.activeElement?.textContent).toContain("Sign out without saving?");
    expect(document.activeElement?.tagName).toBe("SECTION");
    await userEvent.click(screen.getByRole("button", { name: "Stay here" }));
    expect(screen.queryByRole("heading", { name: "Sign out without saving?" })).toBeNull();
    expect(screen.getByLabelText<HTMLTextAreaElement>(/^Note \(required\)/).value).toBe(
      "Tin, dented.",
    );
    await signOut();
    await userEvent.click(
      await screen.findByRole("button", { name: "Sign out and lose my changes" }),
    );
    // Straight to the sign-in screen: the editor asks nothing more of a session that has ended.
    expect(await screen.findByRole("heading", { name: "Sign in" })).toBeTruthy();
    expect(screen.getByText("You are signed out.")).toBeTruthy();
    expect(isSessionEnding()).toBe(false);
  });

  it("asks before going to another organization with changes that aren't saved (S-2013)", async () => {
    const sent = await editing(
      { "POST /api/organization": [200, { session: { csrfToken: "b".repeat(43) } }] },
      [A1, B1],
    );
    const choose = async () => {
      await userEvent.click(screen.getByRole("button", { name: /Site/ }));
      await userEvent.click(await screen.findByRole("option", { name: B1.siteName }));
    };
    await choose();
    expect(await screen.findByRole("heading", { name: "Leave without saving?" })).toBeTruthy();
    // The session stays in this organization, so the record can still be saved.
    expect(sent.some((s) => s.path === "/api/organization")).toBe(false);
    await userEvent.click(screen.getByRole("button", { name: "Stay here" }));
    await choose();
    await userEvent.click(await screen.findByRole("button", { name: "Leave and lose my changes" }));
    await waitFor(() => {
      expect(sent.some((s) => s.path === "/api/organization")).toBe(true);
    });
    await waitFor(() => {
      expect(screen.queryByRole("heading", { name: "An invented lantern" })).toBeNull();
    });
    expect(hasUnsavedChanges()).toBe(false);
  });

  it("offers to try again when the first look at the server fails (S-2013)", async () => {
    let calls = 0;
    fakeServer({
      "GET /api/me": () => {
        calls += 1;
        return calls === 1 ? [400, { error: "bad_request" }] : [200, me([A1])];
      },
    });
    renderAt("/");
    await userEvent.click(await screen.findByRole("button", { name: "Try again" }));
    expect(
      await screen.findByRole("heading", { level: 1, name: "What needs you today" }),
    ).toBeTruthy();
  });

  it("the search offers someone with only an exhibit no page of the site's records (S-2013)", async () => {
    fakeServer({
      "GET /api/me": [200, me([A1])],
      "GET /api/working-site": [
        200,
        { createKinds: [], review: false, design: false, view: false, exhibits: true, roles: [] },
      ],
    });
    renderAt(`/sites/${SITE_1}/home`);
    expect((await screen.findAllByRole("link", { name: "Your exhibits" })).length).toBeGreaterThan(
      0,
    );
    await userEvent.type(screen.getByRole("searchbox"), "item records");
    await new Promise((resolve) => setTimeout(resolve, 500));
    expect(screen.queryByRole("link", { name: /^Item records/ })).toBeNull();
  });

  it("says a failed sign-out failed, stays, and signs out on Try again", async () => {
    let calls = 0;
    fakeServer({
      "GET /api/me": [200, me([A1])],
      "POST /api/sign-out": () => {
        calls += 1;
        return calls === 1 ? [503, { error: "unavailable" }] : [200, { signedOut: true }];
      },
    });
    renderAt("/");
    await userEvent.click(await screen.findByRole("button", { name: "Account: Ada Invented" }));
    await userEvent.click(await screen.findByRole("menuitem", { name: "Sign out" }));
    expect(await screen.findByText(/You are still signed in/)).toBeTruthy();
    expect(screen.queryByText("You are signed out.")).toBeNull();
    expect(screen.getByRole("heading", { level: 1, name: "What needs you today" })).toBeTruthy();
    await userEvent.click(screen.getByRole("button", { name: "Try again" }));
    expect(await screen.findByRole("heading", { name: "Sign in" })).toBeTruthy();
    expect(screen.getByText("You are signed out.")).toBeTruthy();
  });

  it("treats a 401 from sign-out as signed out", async () => {
    fakeServer({
      "GET /api/me": [200, me([A1])],
      "POST /api/sign-out": [401, { error: "unauthenticated" }],
    });
    renderAt("/");
    await userEvent.click(await screen.findByRole("button", { name: "Account: Ada Invented" }));
    await userEvent.click(await screen.findByRole("menuitem", { name: "Sign out" }));
    expect(await screen.findByText("You are signed out.")).toBeTruthy();
  });

  it("signs out everywhere else and says how many", async () => {
    fakeServer({
      "GET /api/me": [200, me([A1])],
      "POST /api/sign-out/others": [200, { ended: 2 }],
    });
    renderAt("/");
    await userEvent.click(await screen.findByRole("button", { name: "Account: Ada Invented" }));
    await userEvent.click(
      await screen.findByRole("menuitem", { name: "Sign out everywhere else" }),
    );
    expect(await screen.findByText(/Signed out of 2 other sessions/)).toBeTruthy();
  });

  it("sends a person whose session has ended to sign in", async () => {
    fakeServer({ "GET /api/me": [401, { error: "unauthenticated" }] });
    renderAt("/");
    expect(await screen.findByRole("heading", { name: "Sign in" })).toBeTruthy();
  });

  it("makes initials from a name", () => {
    expect(initials("Ada Invented")).toBe("AI");
    expect(initials("ada")).toBe("A");
    expect(initials("Mary Ann Invented")).toBe("MI");
    expect(initials("  ")).toBe("");
  });
});

describe("the chosen site stays chosen (S-928)", () => {
  const working = {
    "GET /api/working-site": [
      200,
      { createKinds: ["object"], review: false, design: true, view: true },
    ],
  } as const;
  const selected = (name: string) =>
    screen.findByRole("button", { name: new RegExp(`${name}.*Site`) });

  it("on a page with no site in its address, with the site's own links", async () => {
    fakeServer({ "GET /api/me": [200, me([A1, A2])], ...working });
    const { router } = renderAt(`/sites/${SITE_2}`);
    await screen.findByRole("heading", { level: 1, name: "Invented second site" });
    await act(() => router.navigate("/language"));
    expect(await selected("Invented second site")).toBeTruthy();
    const design = await screen.findByRole("link", { name: "Design" });
    expect(design.getAttribute("href")).toBe(`/sites/${SITE_2}/design`);
  });

  it("after the page is loaded again, and at the next sign-in", async () => {
    fakeServer({ "GET /api/me": [200, me([A1, A2])], ...working });
    renderAt(`/sites/${SITE_2}`);
    await screen.findByRole("heading", { level: 1, name: "Invented second site" });
    cleanup();
    renderAt("/language");
    expect(await selected("Invented second site")).toBeTruthy();
    cleanup();
    // A new tab has only what the browser kept.
    window.sessionStorage.clear();
    const { router } = renderAt("/");
    await screen.findByRole("heading", { level: 1, name: "What needs you today" });
    expect(router.state.location.pathname).toBe(`/sites/${SITE_2}/home`);
  });

  it("until another is chosen", async () => {
    fakeServer({ "GET /api/me": [200, me([A1, A2])], ...working });
    const { router } = renderAt(`/sites/${SITE_2}`);
    await screen.findByRole("heading", { level: 1, name: "Invented second site" });
    await act(() => router.navigate("/language"));
    await userEvent.click(await selected("Invented second site"));
    await userEvent.click(await screen.findByRole("option", { name: "Invented archive site" }));
    await screen.findByRole("heading", { level: 1, name: "What needs you today" });
    await act(() => router.navigate("/language"));
    expect(await selected("Invented archive site")).toBeTruthy();
  });

  it("not for a site the person no longer has, nor for someone else", async () => {
    fakeServer({ "GET /api/me": [200, me([A1, A2])], ...working });
    renderAt(`/sites/${SITE_2}`);
    await screen.findByRole("heading", { level: 1, name: "Invented second site" });
    cleanup();
    fakeServer({ "GET /api/me": [200, me([A1, B1])], ...working });
    renderAt("/");
    expect(await screen.findByRole("heading", { level: 1, name: "Choose a site" })).toBeTruthy();
    cleanup();
    fakeServer({
      "GET /api/me": [200, { ...me([A1, A2]), userId: "00000000-0000-4000-8000-0000000000fe" }],
      ...working,
    });
    renderAt("/");
    expect(await screen.findByRole("heading", { level: 1, name: "Choose a site" })).toBeTruthy();
  });

  it("with a locked site: the page outside it still shows, with a way back to the site", async () => {
    window.localStorage.setItem(`oculus.site.${me([A1]).userId}`, SITE_2);
    const sent = fakeServer({
      "GET /api/me": [200, me([A1, A2])],
      "GET /api/site-locks": [200, { locked: [SITE_2] }],
      ...working,
    });
    renderAt("/language");
    expect(await selected("Invented second site")).toBeTruthy();
    const back = await screen.findByRole("link", { name: "Items" });
    expect(back.getAttribute("href")).toBe(`/sites/${SITE_2}`);
    expect(screen.queryByRole("link", { name: "Design" })).toBeNull();
    expect(await screen.findByRole("heading", { level: 1, name: "Your language" })).toBeTruthy();
    // Nothing of a locked site is asked for.
    expect(sent.some((s) => s.path.startsWith("/api/working-site"))).toBe(false);
  });
});

describe("Settings in the sidebar (T-204a)", () => {
  it("goes straight to System settings for a system manager", async () => {
    fakeServer({ "GET /api/me": [200, { ...me([A1]), systemAdmin: true }] });
    const { router } = renderAt("/");
    await screen.findByRole("heading", { level: 1, name: "What needs you today" });
    const nav = screen.getByRole("navigation", { name: "Oculus" });
    expect(within(nav).queryByRole("link", { name: "Settings" })).toBeNull();
    const bar = screen.getByRole("banner");
    // Bell, cog, Help, then the account, in that order (S-3080).
    const names = Array.from(bar.querySelectorAll("a, button")).map((b) =>
      b.getAttribute("aria-label"),
    );
    expect(names.slice(-3)).toEqual(["Settings", "Help", expect.stringContaining("Account")]);
    await userEvent.click(within(bar).getByRole("link", { name: "Settings" }));
    await waitFor(() => {
      expect(router.state.location.pathname).toMatch(/^\/settings(\/|$)/);
    });
  });

  it("isn't there for someone with no settings to change", async () => {
    fakeServer({ "GET /api/me": [200, me([A1])] });
    renderAt("/");
    await screen.findByRole("heading", { level: 1, name: "What needs you today" });
    expect(screen.queryByRole("link", { name: "Settings" })).toBeNull();
    // Help is for everyone, and asks which (S-3320).
    await userEvent.click(screen.getByRole("button", { name: "Help" }));
    const choices = await screen.findByRole("group", { name: "What do you need help with?" });
    expect(within(choices).getByRole("menuitem", { name: "This page" })).toBeTruthy();
    expect(within(choices).getByRole("menuitem", { name: "Full help" })).toBeTruthy();
  });
});

describe('offering "Check my setup" (T-189b)', () => {
  it("offers the check in the bell, not above every screen (T-202d)", async () => {
    const setup = {
      key: "setup_unfinished:all",
      kind: "setup_unfinished",
      group: "system",
      level: 0,
      at: null,
      link: "/settings/setup",
      urgent: false,
      read: false,
      snoozedUntil: null,
      cleared: false,
    };
    fakeServer({
      "GET /api/me": [200, { ...me([A1]), systemAdmin: true, setupUnfinished: true }],
      "GET /api/notifications/count": [200, { unread: 1, urgent: [] }],
      "GET /api/notifications": [
        200,
        { notifications: [setup], unread: 1, urgent: [], muted: [], missing: [] },
      ],
    });
    renderAt("/");
    await screen.findByRole("heading", { level: 1, name: "What needs you today" });
    expect(screen.queryByRole("region", { name: "Urgent" })).toBeNull();
    await userEvent.click(screen.getByRole("button", { name: "Notifications, 1 unread" }));
    // Home lists it too, once it has read it.
    const panel = await screen.findByRole("dialog", { name: "Notifications" });
    const link = await within(panel).findByRole("link", {
      name: /Your system setup isn't finished yet/,
    });
    expect(link.getAttribute("href")).toBe("/settings/setup");
  });

  it("says nothing once it is finished", async () => {
    fakeServer({
      "GET /api/me": [200, { ...me([A1]), systemAdmin: true, setupUnfinished: false }],
    });
    renderAt("/");
    await screen.findByRole("heading", { level: 1, name: "What needs you today" });
    expect(screen.queryByText(/system setup isn.t finished/)).toBeNull();
  });
});
