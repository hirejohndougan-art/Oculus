// @vitest-environment jsdom
// A site's settings (T-080f4): the sidebar link only for those the server
// answers the site's public access to; the three choices; a note when
// Password is chosen with no site password set; the change sent with the
// version read and the CSRF token; the password re-entry form when the
// server asks; a refusal said plainly. Every name is invented.
import { cleanup, screen, within } from "@testing-library/react";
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
const PATH = `/api/sites/${SITE_1}/public-access`;

function server(routes: Record<string, Reply | ((s: Sent) => Reply)>) {
  return fakeServer({
    "GET /api/me": [200, me([A1])],
    "GET /api/site-locks": [200, { locked: [] }],
    "GET /api/working-site": [200, { createKinds: ["object"], review: false }],
    ...routes,
  });
}

describe("site settings", () => {
  it("shows the link to the site's managers only", async () => {
    server({
      [`GET ${PATH}`]: [200, { access: "open", version: 0, passwordSet: false, effective: "open" }],
    });
    renderAt(`/sites/${SITE_1}`);
    const nav = await screen.findByRole("navigation", { name: "Oculus" });
    expect(await within(nav).findByRole("link", { name: "Site settings" })).toBeTruthy();
    cleanup();
    server({ [`GET ${PATH}`]: [404, { error: "not_found" }] });
    renderAt(`/sites/${SITE_1}/settings`);
    expect(await screen.findByText(/Only this site's managers and system managers/)).toBeTruthy();
    expect(screen.queryByRole("radio")).toBeNull();
  });

  it("sets the public access from the version read, warning when no password is set", async () => {
    let state = { access: "open", version: 0, passwordSet: false, effective: "open" };
    const sent = server({
      [`GET ${PATH}`]: () => [200, state],
      [`PUT ${PATH}`]: (s) => {
        const access = (s.body as { access: string }).access;
        state = { access, version: state.version + 1, passwordSet: false, effective: "restricted" };
        return [200, state];
      },
    });
    const user = userEvent.setup();
    renderAt(`/sites/${SITE_1}/settings`);
    const radios = await screen.findAllByRole("radio");
    expect(radios.map((r) => (r as HTMLInputElement).value)).toEqual([
      "open",
      "password",
      "restricted",
    ]);
    expect(screen.getByRole<HTMLInputElement>("radio", { name: /Open/ }).checked).toBe(true);
    await user.click(screen.getByRole("radio", { name: /Password/ }));
    expect(screen.getByText(/This site has no password yet/)).toBeTruthy();
    await user.click(screen.getByRole("button", { name: "Save" }));
    expect(await screen.findByText(/Saved. Visitors see the change at once./)).toBeTruthy();
    const put = sent.find((s) => s.method === "PUT");
    expect(put?.body).toEqual({ access: "password" });
    expect(put?.headers["if-none-match"]).toBe("*");
    expect(put?.headers["x-oculus-csrf"]).toBe("f".repeat(43));
  });

  it("asks to confirm who it is when the server wants a recent sign-in, then saves", async () => {
    let fresh = false;
    const sent = server({
      [`GET ${PATH}`]: [
        200,
        { access: "password", version: 3, passwordSet: true, effective: "password" },
      ],
      [`PUT ${PATH}`]: () =>
        fresh
          ? [200, { access: "restricted", version: 4, passwordSet: true, effective: "restricted" }]
          : [403, { error: "reauthentication_required" }],
      "POST /api/reauthenticate": () => {
        fresh = true;
        return [200, { session: me([A1]) }];
      },
    });
    const user = userEvent.setup();
    renderAt(`/sites/${SITE_1}/settings`);
    await user.click(await screen.findByRole("radio", { name: /Restricted/ }));
    await user.click(screen.getByRole("button", { name: "Save" }));
    expect(await screen.findByRole("heading", { name: "Confirm it's you" })).toBeTruthy();
    await user.type(screen.getByLabelText("Your password"), "an invented passphrase");
    await user.type(screen.getByLabelText(/Code from your app/), "123456");
    await user.click(screen.getByRole("button", { name: "Confirm and continue" }));
    expect(await screen.findByText(/Saved. Visitors see the change at once./)).toBeTruthy();
    const puts = sent.filter((s) => s.method === "PUT");
    expect(puts).toHaveLength(2);
    expect(puts[1]?.headers["if-match"]).toBe('"v3"');
  });
});
