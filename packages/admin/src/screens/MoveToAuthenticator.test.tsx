// @vitest-environment jsdom
// Moving from emailed codes to an authenticator app (T-104d, D-220): when
// the rule requires it, the frame shows only the set-up (and signing out);
// the password and a code again when the last entry is old; the QR code,
// the app's code and the new recovery codes, shown once; then the frame.
// When offered, the account menu leads to it; otherwise it isn't offered.
// The code screen says when an emailed code is the last one.
import { cleanup, screen, waitFor } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { afterEach, describe, expect, it, vi } from "vitest";
import { ORG_A, PENDING, SITE_1, fakeServer, me, renderAt } from "../testing.fixtures";
import { WRONG_CODE } from "./Code";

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

const SECRET = {
  secret: "JBSWY3DPEHPK3PXPJBSWY3DPEHPK3PXP",
  otpauthUri: "otpauth://totp/Oculus:ada%40example.org?secret=JBSWY3DPEHPK3PXPJBSWY3DPEHPK3PXP",
};
const CODES = ["AAAA-BBBB-CCCC-DDDD-EEEE-FFFF", "GGGG-HHHH-JJJJ-KKKK-LLLL-MMMM"];

describe("moving to an authenticator app", () => {
  it("when required, shows only the set-up, then the recovery codes once, then the frame", async () => {
    let moved = false;
    const sent = fakeServer({
      "GET /api/me": () => [200, { ...me([A1]), twoStepMove: moved ? null : "required" }],
      "POST /api/two-step/move": [200, SECRET],
      "POST /api/two-step/send-code": [
        200,
        { sentTo: "a•••@example.org", expiresAt: "2026-11-24T18:00:00.000Z" },
      ],
      "POST /api/two-step/move/confirm": (request) => {
        const code = (request.body as { code: string }).code;
        if (code !== "123456") return [422, { error: "invalid_code" }];
        moved = true;
        return [200, { recoveryCodes: CODES, ended: 1 }];
      },
    });
    renderAt("/");
    expect(
      await screen.findByRole("heading", { level: 1, name: "Set up an authenticator app" }),
    ).toBeTruthy();
    // Nothing else of Oculus: no sidebar, no site.
    expect(screen.queryByRole("navigation", { name: "Oculus" })).toBeNull();
    expect(screen.getByRole("button", { name: "Sign out" })).toBeTruthy();
    await userEvent.click(screen.getByRole("button", { name: "Start setting up" }));
    expect(
      await screen.findByRole("heading", { level: 1, name: "Scan the code with your app" }),
    ).toBeTruthy();
    expect(screen.getByText("JBSW Y3DP EHPK 3PXP JBSW Y3DP EHPK 3PXP")).toBeTruthy();
    // The move's own emailed code is sent as the QR code shows.
    expect(await screen.findByText(/We sent a code to a•••@example\.org/)).toBeTruthy();
    expect(sent.find((s) => s.path === "/api/two-step/send-code")?.body).toEqual({
      purpose: "move",
    });
    // The app's code alone isn't enough.
    await userEvent.type(screen.getByLabelText(/^6-digit code from the app/), "000000");
    await userEvent.click(screen.getByRole("button", { name: "Confirm" }));
    expect((await screen.findByRole("alert")).textContent).toBe(
      "Type the code from your email, or one of your recovery codes.",
    );
    expect(sent.some((s) => s.path === "/api/two-step/move/confirm")).toBe(false);
    await userEvent.type(screen.getByLabelText(/^Code from your email/), "042917");
    await userEvent.click(screen.getByRole("button", { name: "Confirm" }));
    expect((await screen.findByRole("alert")).textContent).toBe(WRONG_CODE());
    await userEvent.clear(screen.getByLabelText(/^6-digit code from the app/));
    await userEvent.type(screen.getByLabelText(/^6-digit code from the app/), "123456");
    await userEvent.click(screen.getByRole("button", { name: "Confirm" }));
    expect(
      await screen.findByRole("heading", { level: 1, name: "Save your new recovery codes" }),
    ).toBeTruthy();
    expect(screen.getByText(CODES[0] ?? "")).toBeTruthy();
    // The secret is gone from the screen once confirmed.
    expect(screen.queryByText(/JBSW Y3DP/)).toBeNull();
    const go = screen.getByRole("button", { name: "Continue to Oculus" });
    expect(go.hasAttribute("disabled")).toBe(true);
    await userEvent.click(screen.getByText(/I have saved these codes/));
    await userEvent.click(screen.getByRole("button", { name: "Continue to Oculus" }));
    expect(
      await screen.findByRole("heading", { level: 1, name: "What needs you today" }),
    ).toBeTruthy();
    expect(screen.queryByText(CODES[0] ?? "")).toBeNull();
    expect(sent.find((s) => s.path === "/api/two-step/move")?.body).toEqual({});
    expect(sent.filter((s) => s.path === "/api/two-step/move/confirm").at(-1)?.body).toEqual({
      code: "123456",
      emailCode: "042917",
    });
  });

  it("takes a recovery code instead of the emailed one when mail can't be sent", async () => {
    const sent = fakeServer({
      "GET /api/me": [200, { ...me([A1]), twoStepMove: "required" }],
      "POST /api/two-step/move": [200, SECRET],
      "POST /api/two-step/send-code": [409, { error: "method_not_allowed" }],
      "POST /api/two-step/move/confirm": [200, { recoveryCodes: CODES, ended: 0 }],
    });
    renderAt("/");
    await userEvent.click(await screen.findByRole("button", { name: "Start setting up" }));
    expect(await screen.findByText(/type one of your recovery codes instead/)).toBeTruthy();
    await userEvent.type(screen.getByLabelText(/^Code from your email/), CODES[1] ?? "");
    await userEvent.type(screen.getByLabelText(/^6-digit code from the app/), "123456");
    await userEvent.click(screen.getByRole("button", { name: "Confirm" }));
    expect(
      await screen.findByRole("heading", { level: 1, name: "Save your new recovery codes" }),
    ).toBeTruthy();
    expect(sent.find((s) => s.path === "/api/two-step/move/confirm")?.body).toEqual({
      code: "123456",
      recoveryCode: CODES[1],
    });
  });

  it("forgets that a code couldn't be sent once one is (S-1989)", async () => {
    let mail = false;
    fakeServer({
      "GET /api/me": [200, { ...me([A1]), twoStepMove: "required" }],
      "POST /api/two-step/move": [200, SECRET],
      "POST /api/two-step/send-code": () =>
        mail ? [200, { sentTo: "a…@example.org" }] : [409, { error: "method_not_allowed" }],
    });
    renderAt("/");
    await userEvent.click(await screen.findByRole("button", { name: "Start setting up" }));
    expect(await screen.findByText(/type one of your recovery codes instead/)).toBeTruthy();
    mail = true;
    await userEvent.click(screen.getByRole("button", { name: /new code/ }));
    expect(await screen.findByText(/We sent a code to/)).toBeTruthy();
    expect(screen.queryByText(/type one of your recovery codes instead/)).toBeNull();
  });

  it("asks for the password and a code again when the last entry is old", async () => {
    let entered = false;
    const sent = fakeServer({
      "GET /api/me": [200, { ...me([A1]), twoStepMove: "required" }],
      "POST /api/two-step/move": () =>
        entered ? [200, SECRET] : [403, { error: "reauthentication_required" }],
      "POST /api/reauthenticate": () => {
        entered = true;
        return [200, { session: { csrfToken: "n".repeat(43) } }];
      },
    });
    renderAt("/");
    await userEvent.click(await screen.findByRole("button", { name: "Start setting up" }));
    expect(await screen.findByRole("heading", { name: "Confirm it's you" })).toBeTruthy();
    await userEvent.type(screen.getByLabelText("Your password"), "an invented passphrase");
    await userEvent.type(screen.getByLabelText(/^Code from your app/), "042917");
    await userEvent.click(screen.getByRole("button", { name: "Confirm and continue" }));
    expect(
      await screen.findByRole("heading", { level: 1, name: "Scan the code with your app" }),
    ).toBeTruthy();
    expect(sent.find((s) => s.path === "/api/reauthenticate")?.body).toEqual({
      password: "an invented passphrase",
      code: "042917",
    });
  });

  it("lets someone who must move sign out instead", async () => {
    const sent = fakeServer({
      "GET /api/me": [200, { ...me([A1]), twoStepMove: "required" }],
      "POST /api/sign-out": [200, { signedOut: true }],
    });
    const { router } = renderAt("/");
    await userEvent.click(await screen.findByRole("button", { name: "Sign out" }));
    await waitFor(() => {
      expect(router.state.location.pathname).toBe("/sign-in");
    });
    expect(sent.some((s) => s.path === "/api/sign-out")).toBe(true);
  });

  it("lets a system manager who must move change the sign-in rules, and only that (S-167)", async () => {
    fakeServer({
      "GET /api/me": [200, { ...me([A1]), systemAdmin: true, twoStepMove: "required" }],
      "GET /api/system-settings": [
        200,
        {
          settings: {
            sessionIdleMinutes: 240,
            sessionAbsoluteMinutes: 720,
            secondStepMethods: "authenticator",
          },
          version: 3,
          mailAvailable: true,
        },
      ],
    });
    const { router } = renderAt("/");
    await userEvent.click(await screen.findByRole("button", { name: "Change the sign-in rules" }));
    await waitFor(() => {
      expect(router.state.location.pathname).toBe("/settings/sign-in");
    });
    expect(
      await screen.findByRole("link", { name: "Back to setting up an authenticator app" }),
    ).toBeTruthy();
    // Still nothing else of Oculus.
    expect(screen.queryByRole("navigation", { name: "Oculus" })).toBeNull();
  });

  it("offers no settings link to someone who isn't a system manager", async () => {
    fakeServer({ "GET /api/me": [200, { ...me([A1]), twoStepMove: "required" }] });
    renderAt("/");
    expect(await screen.findByRole("button", { name: "Sign out" })).toBeTruthy();
    expect(screen.queryByRole("button", { name: "Change the sign-in rules" })).toBeNull();
  });

  it("is offered from the account menu under either method, and not otherwise", async () => {
    fakeServer({
      "GET /api/me": [200, { ...me([A1]), twoStepMove: "offered" }],
      "POST /api/two-step/move": [200, SECRET],
    });
    const { router } = renderAt("/");
    await userEvent.click(await screen.findByRole("button", { name: "Account: Ada Invented" }));
    await userEvent.click(
      await screen.findByRole("menuitem", { name: "Use an authenticator app" }),
    );
    await waitFor(() => {
      expect(router.state.location.pathname).toBe("/two-step");
    });
    expect(
      await screen.findByRole("heading", { level: 1, name: "Use an authenticator app" }),
    ).toBeTruthy();
    // Inside the frame: the sidebar stays.
    expect(screen.getByRole("navigation", { name: "Oculus" })).toBeTruthy();
    expect(screen.getByText(/can't go back to them without a system manager's reset/)).toBeTruthy();
    cleanup();

    fakeServer({ "GET /api/me": [200, { ...me([A1]), twoStepMove: null }] });
    renderAt("/");
    await userEvent.click(await screen.findByRole("button", { name: "Account: Ada Invented" }));
    expect(await screen.findByRole("menuitem", { name: "Sign out" })).toBeTruthy();
    expect(screen.queryByRole("menuitem", { name: "Use an authenticator app" })).toBeNull();
  });

  it("says nothing changes here for someone with an authenticator", async () => {
    fakeServer({ "GET /api/me": [200, { ...me([A1]), twoStepMove: null }] });
    renderAt("/two-step");
    expect(await screen.findByRole("heading", { level: 1, name: "Two-step sign-in" })).toBeTruthy();
    expect(screen.queryByRole("button", { name: "Start setting up" })).toBeNull();
  });

  it("says on the code screen when an emailed code is the last one", async () => {
    fakeServer({
      "GET /api/sign-in/pending": [
        200,
        {
          ...PENDING,
          method: "email",
          sentTo: "a•••@example.org",
          methods: ["authenticator"],
          moveToAuthenticator: true,
        },
      ],
      "POST /api/sign-in/send-code": [
        200,
        { sentTo: "a•••@example.org", expiresAt: "2026-11-24T18:00:00.000Z" },
      ],
    });
    renderAt("/sign-in/code");
    expect(await screen.findByText(/this is the last emailed code you need/)).toBeTruthy();
  });
});
