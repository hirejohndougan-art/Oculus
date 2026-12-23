// @vitest-environment jsdom
// Single sign-on on the screens (T-156b, D-417) against a fake server: the
// sign-in screen shows a button for each provider that is on and sends the
// browser to the provider's address; a failed sign-in says one thing; a
// system manager adds a provider in Sign-in rules, the secret sent once and
// never shown. Every name and secret is invented.
import { cleanup, screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { afterEach, describe, expect, it, vi } from "vitest";
import { fakeServer, renderAt } from "../testing.fixtures";

afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
  window.history.replaceState(null, "", "/");
});

const PROVIDER_ID = "0b7d3c1e-1111-4222-8333-444455556666";

describe("the sign-in screen", () => {
  it("says in the other tab whether confirming with the provider worked, with no sign-in form (S-442)", async () => {
    fakeServer({});
    renderAt("/sign-in?provider=confirmed");
    expect(await screen.findByText(/That worked. Close this tab/)).toBeTruthy();
    expect(screen.queryByLabelText("Password")).toBeNull();
    cleanup();
    renderAt("/sign-in?provider=not_confirmed");
    expect(await screen.findByText(/didn't confirm it's you/)).toBeTruthy();
  });

  it("offers each provider that is on and goes to its address", async () => {
    const assign = vi.fn();
    const here = new URL(window.location.href);
    vi.spyOn(window, "location", "get").mockReturnValue({
      href: here.href,
      origin: here.origin,
      protocol: here.protocol,
      host: here.host,
      hostname: here.hostname,
      pathname: here.pathname,
      search: here.search,
      hash: here.hash,
      assign,
    } as unknown as Location);
    const sent = fakeServer({
      "GET /api/sign-in/providers": [
        200,
        { providers: [{ id: PROVIDER_ID, label: "Invented Workspace" }] },
      ],
      [`POST /api/sign-in/providers/${PROVIDER_ID}/start`]: [
        200,
        { url: "https://idp.example.org/authorize?state=x" },
      ],
    });
    renderAt("/sign-in");
    await userEvent.click(
      await screen.findByRole("button", { name: "Sign in with Invented Workspace" }),
    );
    expect(sent.find((r) => r.path.endsWith("/start"))?.body).toEqual({});
    expect(assign).toHaveBeenCalledWith("https://idp.example.org/authorize?state=x");
  });

  it("shows no button without providers, and says a failed sign-in didn't work", async () => {
    fakeServer({});
    renderAt("/sign-in?provider=failed");
    expect(await screen.findByText(/That sign-in didn't work/)).toBeTruthy();
    expect(screen.queryByRole("button", { name: /^Sign in with/ })).toBeNull();
  });
});
