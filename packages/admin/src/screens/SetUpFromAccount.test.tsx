// @vitest-environment jsdom
// Setting up two-step sign-in from a signed-in account (S-318, D-380): the
// account menu offers it to someone with none while the rule allows a code
// method; the password again when the last entry is old; an app's QR code or
// an emailed code; the recovery codes shown once; then the frame.
import { cleanup, screen, waitFor } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { afterEach, describe, expect, it, vi } from "vitest";
import { ORG_A, SITE_1, fakeServer, me, renderAt } from "../testing.fixtures";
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
  method: "authenticator",
  secret: "JBSWY3DPEHPK3PXPJBSWY3DPEHPK3PXP",
  otpauthUri: "otpauth://totp/Oculus:ada%40example.org?secret=JBSWY3DPEHPK3PXPJBSWY3DPEHPK3PXP",
};
const CODES = ["AAAA-BBBB-CCCC-DDDD-EEEE-FFFF", "GGGG-HHHH-JJJJ-KKKK-LLLL-MMMM"];

describe("setting up two-step sign-in from the account", () => {
  it("is offered in the account menu, lets the person choose, and asks for the password again first", async () => {
    let done = false;
    let starts = 0;
    const sent = fakeServer({
      "GET /api/me": () => [
        200,
        { ...me([A1]), twoStepMove: null, twoStepSetUp: done ? [] : ["authenticator", "email"] },
      ],
      "POST /api/two-step/set-up": () => {
        starts += 1;
        // The first start asks for the password again.
        return starts === 1 ? [403, { error: "reauthentication_required" }] : [200, SECRET];
      },
      "POST /api/reauthenticate": [200, { csrfToken: "c" }],
      "POST /api/two-step/set-up/confirm": (request) => {
        const code = (request.body as { code: string }).code;
        if (code !== "123456") return [422, { error: "invalid_code" }];
        done = true;
        return [200, { recoveryCodes: CODES, method: "authenticator", ended: 1 }];
      },
    });
    const { router } = renderAt("/");
    await userEvent.click(await screen.findByRole("button", { name: "Account: Ada Invented" }));
    await userEvent.click(await screen.findByRole("menuitem", { name: "Set up two-step sign-in" }));
    await waitFor(() => {
      expect(router.state.location.pathname).toBe("/two-step");
    });
    expect(
      await screen.findByRole("heading", { level: 1, name: "Set up two-step sign-in" }),
    ).toBeTruthy();
    const startButton = screen.getByRole("button", { name: "Start setting up" });
    expect(startButton.hasAttribute("disabled")).toBe(true);
    await userEvent.click(screen.getByText("An authenticator app on my phone (safer)"));
    await userEvent.click(screen.getByRole("button", { name: "Start setting up" }));
    // The password again (the re-entry form), then the start goes through.
    expect(await screen.findByText(/To set up two-step sign-in/)).toBeTruthy();
    expect(sent.find((s) => s.path === "/api/two-step/set-up")?.body).toEqual({
      method: "authenticator",
    });
  });

  it("confirms with the app's code and shows the recovery codes once", async () => {
    let done = false;
    fakeServer({
      "GET /api/me": () => [
        200,
        { ...me([A1]), twoStepMove: null, twoStepSetUp: done ? [] : ["authenticator"] },
      ],
      "POST /api/two-step/set-up": [200, SECRET],
      "POST /api/two-step/set-up/confirm": (request) => {
        const code = (request.body as { code: string }).code;
        if (code !== "123456") return [422, { error: "invalid_code" }];
        done = true;
        return [200, { recoveryCodes: CODES, method: "authenticator", ended: 1 }];
      },
    });
    renderAt("/two-step");
    // One method only: no choice to make.
    await userEvent.click(await screen.findByRole("button", { name: "Start setting up" }));
    expect(
      await screen.findByRole("heading", { level: 1, name: "Scan the code with your app" }),
    ).toBeTruthy();
    expect(screen.getByText("JBSW Y3DP EHPK 3PXP JBSW Y3DP EHPK 3PXP")).toBeTruthy();
    await userEvent.type(screen.getByLabelText(/^6-digit code from the app/), "000000");
    await userEvent.click(screen.getByRole("button", { name: "Confirm" }));
    expect((await screen.findByRole("alert")).textContent).toBe(WRONG_CODE());
    await userEvent.clear(screen.getByLabelText(/^6-digit code from the app/));
    await userEvent.type(screen.getByLabelText(/^6-digit code from the app/), "123456");
    await userEvent.click(screen.getByRole("button", { name: "Confirm" }));
    expect(
      await screen.findByRole("heading", { level: 1, name: "Save your recovery codes" }),
    ).toBeTruthy();
    expect(screen.getByText(CODES[0] ?? "")).toBeTruthy();
    expect(screen.queryByText(/JBSW Y3DP/)).toBeNull();
    await userEvent.click(screen.getByText(/I have saved these codes/));
    await userEvent.click(screen.getByRole("button", { name: "Continue to Oculus" }));
    expect(
      await screen.findByRole("heading", { level: 1, name: "What needs you today" }),
    ).toBeTruthy();
  });

  it("isn't offered to someone with a set-up", async () => {
    fakeServer({ "GET /api/me": [200, { ...me([A1]), twoStepMove: null, twoStepSetUp: [] }] });
    renderAt("/");
    await userEvent.click(await screen.findByRole("button", { name: "Account: Ada Invented" }));
    expect(await screen.findByRole("menuitem", { name: "Sign out" })).toBeTruthy();
    expect(screen.queryByRole("menuitem", { name: "Set up two-step sign-in" })).toBeNull();
  });

  it("after a reset, asks for the set-up code from the email and sends it (S-390)", async () => {
    const sent = fakeServer({
      "GET /api/me": () => [
        200,
        {
          ...me([A1]),
          twoStepMove: null,
          twoStepSetUp: ["authenticator"],
          twoStepSetUpLinkRequired: true,
        },
      ],
      "POST /api/two-step/set-up": (request) =>
        (request.body as { setUpLink?: string }).setUpLink === "invented-set-up-code"
          ? [200, SECRET]
          : [403, { error: "set_up_link_required" }],
    });
    renderAt("/two-step");
    const field = await screen.findByLabelText(/Set-up code from the email/);
    await userEvent.click(screen.getByRole("button", { name: "Start setting up" }));
    expect(
      await screen.findByText(/Type the set-up code from the email a system manager sent/),
    ).toBeTruthy();
    expect(sent.some((s) => s.path === "/api/two-step/set-up")).toBe(false);
    await userEvent.type(field, "a wrong code");
    await userEvent.click(screen.getByRole("button", { name: "Start setting up" }));
    expect(await screen.findByText(/That set-up code isn't right/)).toBeTruthy();
    await userEvent.clear(field);
    await userEvent.type(field, " invented-set-up-code ");
    await userEvent.click(screen.getByRole("button", { name: "Start setting up" }));
    expect(
      await screen.findByRole("heading", { name: "Scan the code with your app" }),
    ).toBeTruthy();
    expect(sent.filter((s) => s.path === "/api/two-step/set-up").at(-1)?.body).toEqual({
      method: "authenticator",
      setUpLink: "invented-set-up-code",
    });
  });

  it("starts over in words when the set-up it was confirming has ended (S-2015)", async () => {
    fakeServer({
      "GET /api/me": [200, { ...me([A1]), twoStepMove: null, twoStepSetUp: ["authenticator"] }],
      "POST /api/two-step/set-up": [200, SECRET],
      // What the server really answers (sign-in-api.ts, SECOND_STEP_ANSWERS).
      "POST /api/two-step/set-up/confirm": [409, { error: "set_up_required" }],
    });
    renderAt("/two-step");
    await userEvent.click(await screen.findByRole("button", { name: "Start setting up" }));
    await userEvent.type(await screen.findByLabelText(/^6-digit code from the app/), "123456");
    await userEvent.click(screen.getByRole("button", { name: "Confirm" }));
    expect(await screen.findByText("That set-up has ended. Start again.")).toBeTruthy();
    expect(screen.getByRole("button", { name: "Start setting up" })).toBeTruthy();
  });

  it("goes on to Oculus when it was set up meanwhile in another tab (S-2015)", async () => {
    let done = false;
    fakeServer({
      "GET /api/me": () => [
        200,
        { ...me([A1]), twoStepMove: null, twoStepSetUp: done ? [] : ["authenticator"] },
      ],
      "POST /api/two-step/set-up": () => {
        done = true;
        return [409, { error: "already_set_up" }];
      },
    });
    const { router } = renderAt("/two-step");
    await userEvent.click(await screen.findByRole("button", { name: "Start setting up" }));
    await waitFor(() => {
      expect(router.state.location.pathname).not.toBe("/two-step");
    });
  });

  it("asks for the password again when a new emailed code needs it (S-2015)", async () => {
    let starts = 0;
    fakeServer({
      "GET /api/me": [200, { ...me([A1]), twoStepMove: null, twoStepSetUp: ["email"] }],
      "POST /api/two-step/set-up": () => {
        starts += 1;
        // Ten minutes on, sending another needs the password again.
        return starts === 2
          ? [403, { error: "reauthentication_required" }]
          : [200, { method: "email", sentTo: "a…@example.org", expiresAt: "2026-11-24T18:00:00Z" }];
      },
    });
    renderAt("/two-step");
    await userEvent.click(await screen.findByRole("button", { name: "Start setting up" }));
    await userEvent.click(await screen.findByRole("button", { name: "Send a new code" }));
    expect(await screen.findByText(/To set up two-step sign-in/)).toBeTruthy();
  });
});
