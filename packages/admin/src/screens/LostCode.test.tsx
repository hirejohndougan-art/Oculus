// @vitest-environment jsdom
// "Lost your code?" (S-422, D-414) against a fake server: the code screen
// offers the link only when the server says so (otherwise it points to a
// recovery code or a system manager); the emailed link's token is read from
// the fragment once, used in the waiting sign-in, and then stands for the
// set-up code; without a waiting sign-in the person signs in first and the
// link goes on; a link that can't be used says so.
import { cleanup, screen, waitFor } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { afterEach, describe, expect, it, vi } from "vitest";
import { PENDING, fakeServer, renderAt } from "../testing.fixtures";

afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
  window.history.replaceState(null, "", "/");
});

const TOKEN = "L".repeat(43);

describe("the code screen", () => {
  it('offers "Lost your code?" when the server does, and asks for the link', async () => {
    const sent = fakeServer({
      "GET /api/sign-in/pending": [200, { ...PENDING, lostCode: true }],
      "POST /api/sign-in/lost-code": [200, { asked: true }],
    });
    renderAt("/sign-in/code");
    await userEvent.click(await screen.findByRole("button", { name: "Lost your code?" }));
    expect(await screen.findByText(/a link is on its way/)).toBeTruthy();
    expect(sent.find((r) => r.path === "/api/sign-in/lost-code")?.body).toEqual({});
  });

  it("without it, says to use a recovery code or ask a system manager", async () => {
    fakeServer({ "GET /api/sign-in/pending": [200, { ...PENDING, lostCode: false }] });
    renderAt("/sign-in/code");
    expect(await screen.findByText(/ask a system manager to reset/)).toBeTruthy();
    expect(screen.queryByRole("button", { name: "Lost your code?" })).toBeNull();
  });
});

describe("the emailed link", () => {
  it("is read once, used in the waiting sign-in, and stands for the set-up code", async () => {
    window.history.replaceState(null, "", `/lost-code#${TOKEN}`);
    const sent = fakeServer({
      "GET /api/sign-in/pending": [
        200,
        { ...PENDING, next: "set_up", setUpLinkRequired: true, methods: ["authenticator"] },
      ],
      "POST /api/sign-in/lost-code/use": [200, { setUpBy: "2026-12-14T09:00:00.000Z" }],
      "POST /api/sign-in/set-up": [
        200,
        {
          secret: "JBSWY3DPEHPK3PXP",
          otpauthUri: "otpauth://totp/Oculus:x?secret=JBSWY3DPEHPK3PXP",
        },
      ],
    });
    renderAt("/lost-code");
    // The screen is its own chunk (D-418): the hash goes once it has loaded.
    await waitFor(() => {
      expect(window.location.hash).toBe("");
    });
    expect(await screen.findByText(/was reset by the link from your email/)).toBeTruthy();
    // No field for the set-up code: the link's token stands for it.
    expect(screen.queryByLabelText(/Set-up code/)).toBeNull();
    expect(sent.find((r) => r.path === "/api/sign-in/lost-code/use")?.body).toEqual({
      link: TOKEN,
    });
    await userEvent.click(screen.getByRole("button", { name: /Start|Set up/ }));
    expect(sent.find((r) => r.path === "/api/sign-in/set-up")?.body).toEqual({
      setUpLink: TOKEN,
    });
  });

  it("asks for a set-up code, and offers a new link, when the emailed one ran out before setting up (S-2015)", async () => {
    window.history.replaceState(null, "", `/lost-code#${TOKEN}`);
    fakeServer({
      "GET /api/sign-in/pending": [
        200,
        { ...PENDING, next: "set_up", setUpLinkRequired: true, lostCode: true },
      ],
      "POST /api/sign-in/lost-code/use": [200, { setUpBy: "2026-12-14T09:00:00.000Z" }],
      "POST /api/sign-in/set-up": [403, { error: "set_up_link_required" }],
    });
    renderAt("/lost-code");
    await screen.findByText(/was reset by the link from your email/);
    await userEvent.click(screen.getByRole("button", { name: "Start setting up" }));
    expect(await screen.findByText(/That set-up code isn't right or has expired/)).toBeTruthy();
    expect(screen.getByLabelText(/Set-up code/)).toBeTruthy();
    expect(screen.queryByText(/was reset by the link from your email/)).toBeNull();
  });

  it("goes back to the start when the set-up being confirmed has ended (S-2015)", async () => {
    fakeServer({
      "GET /api/sign-in/pending": [200, { ...PENDING, next: "set_up", setUpLinkRequired: false }],
      "POST /api/sign-in/set-up": [
        200,
        {
          secret: "JBSWY3DPEHPK3PXP",
          otpauthUri: "otpauth://totp/Oculus:x?secret=JBSWY3DPEHPK3PXP",
        },
      ],
      "POST /api/sign-in/set-up/confirm": [409, { error: "set_up_required" }],
    });
    renderAt("/sign-in/set-up");
    await userEvent.click(await screen.findByRole("button", { name: "Start setting up" }));
    await userEvent.type(await screen.findByLabelText(/6-digit code/), "123456");
    await userEvent.click(screen.getByRole("button", { name: /Confirm/ }));
    expect(await screen.findByText("That set-up has ended. Start again.")).toBeTruthy();
    expect(screen.getByRole("button", { name: "Start setting up" })).toBeTruthy();
  });

  it("sends someone not signed in to sign in first, then goes on", async () => {
    window.history.replaceState(null, "", `/lost-code#${TOKEN}`);
    let signedIn = false;
    const sent = fakeServer({
      "GET /api/sign-in/pending": () =>
        signedIn
          ? [200, { ...PENDING, next: "set_up", setUpLinkRequired: true }]
          : [401, { error: "unauthenticated" }],
      "POST /api/sign-in": () => {
        signedIn = true;
        return [200, PENDING];
      },
      "POST /api/sign-in/lost-code/use": [200, { setUpBy: "2026-12-14T09:00:00.000Z" }],
    });
    renderAt("/lost-code");
    expect(await screen.findByText(/to use the link from your email/)).toBeTruthy();
    await userEvent.type(screen.getByLabelText(/^Email/), "ada@example.org");
    await userEvent.type(screen.getByLabelText(/^Password/), "an invented passphrase");
    await userEvent.click(screen.getByRole("button", { name: "Sign in" }));
    expect(await screen.findByText(/was reset by the link from your email/)).toBeTruthy();
    expect(sent.find((r) => r.path === "/api/sign-in/lost-code/use")?.body).toEqual({
      link: TOKEN,
    });
  });

  it("says when the link can't be used", async () => {
    window.history.replaceState(null, "", `/lost-code#${TOKEN}`);
    fakeServer({
      "GET /api/sign-in/pending": [200, PENDING],
      "POST /api/sign-in/lost-code/use": [403, { error: "link_not_valid" }],
    });
    renderAt("/lost-code");
    expect(await screen.findByRole("heading", { name: "This link can't be used" })).toBeTruthy();
    expect(screen.getByText(/been used already/)).toBeTruthy();
  });
});
