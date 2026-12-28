// @vitest-environment jsdom
// Single sign-on on the screens (T-156b, D-417) against a fake server: the
// sign-in screen shows a button for each provider that is on and sends the
// browser to the provider's address; a failed sign-in says one thing; a
// system manager adds a provider in Sign-in rules, the secret sent once and
// never shown. Every name and secret is invented.
import { cleanup, screen, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { afterEach, describe, expect, it, vi } from "vitest";
import { fakeServer, me, renderAt, type Reply } from "../testing.fixtures";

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

describe("the providers in Sign-in rules", () => {
  const PROVIDER = {
    id: PROVIDER_ID,
    label: "Invented Workspace",
    issuer: "https://idp.example.org",
    clientId: "invented",
    secretHint: "abcd",
    emailDomains: ["example.org"],
    trustUnverifiedEmail: false,
    enabled: true,
    version: 1,
  };
  const manager = {
    "GET /api/me": [200, { ...me([]), systemAdmin: true }] as Reply,
    "GET /api/system-settings": [
      200,
      { settings: { sessionIdleMinutes: 240, sessionAbsoluteMinutes: 720 }, version: 1 },
    ] as Reply,
  };

  it("drops a removal waiting for the password when it is cancelled (S-1533)", async () => {
    const sent = fakeServer({
      ...manager,
      "GET /api/system/sign-in-providers": [200, { providers: [PROVIDER], max: 20 }],
      [`DELETE /api/system/sign-in-providers/${PROVIDER_ID}`]: [
        403,
        { error: "reauthentication_required" },
      ],
    });
    renderAt("/settings/sign-in");
    const row = (await screen.findByText("Invented Workspace")).closest("li") as HTMLElement;
    await userEvent.click(within(row).getByRole("button", { name: "Remove" }));
    await userEvent.click(within(row).getByRole("button", { name: /Remove Invented Workspace/ }));
    expect(await within(row).findByLabelText("Your password")).toBeTruthy();
    // The row's own Cancel, before the password form's.
    const [cancel] = within(row).getAllByRole("button", { name: "Cancel" });
    if (cancel === undefined) throw new Error("no Cancel");
    await userEvent.click(cancel);
    expect(within(row).queryByLabelText("Your password")).toBeNull();
    expect(sent.filter((s) => s.method === "DELETE")).toHaveLength(1);
  });

  it("reads the list again when someone else changed the provider first (S-1533)", async () => {
    let reads = 0;
    fakeServer({
      ...manager,
      "GET /api/system/sign-in-providers": () => {
        reads += 1;
        return [200, { providers: [{ ...PROVIDER, version: reads }], max: 20 }];
      },
      [`PUT /api/system/sign-in-providers/${PROVIDER_ID}`]: [412, { error: "version_conflict" }],
    });
    renderAt("/settings/sign-in");
    const row = (await screen.findByText("Invented Workspace")).closest("li") as HTMLElement;
    await userEvent.click(within(row).getByRole("button", { name: "Change" }));
    const form = await screen.findByRole("form", { name: "Invented Workspace" });
    await userEvent.click(within(form).getByRole("button", { name: /^Save/ }));
    await vi.waitFor(() => {
      expect(reads).toBe(2);
    });
  });
});
