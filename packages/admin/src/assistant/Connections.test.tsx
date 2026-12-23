// @vitest-environment jsdom
// The Claude connector in the admin (T-128, D-240): "Connect Claude"
// shows the app and where it sends the person back, offers the three
// accesses, asks for the person again when the server wants it, and sends
// the browser back with the server's address; the person's connections
// with Disconnect. Names and addresses are invented.
import { cleanup, screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { afterEach, describe, expect, it, vi } from "vitest";
import { ORG_A, SITE_1, fakeServer, me, renderAt, type Sent } from "../testing.fixtures";
import { connectReturn, rememberConnectReturn } from "./connectReturn";

afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
  sessionStorage.clear();
});

const A1 = {
  siteId: SITE_1,
  organizationId: ORG_A,
  siteName: "Invented archive site",
  organizationName: "Invented Archive",
};
const REQUEST = "0b9e6f3a-8c1d-4e2f-9a7b-1c2d3e4f5a6b";
const BACK = "https://claude.example/api/mcp/auth_callback?code=occ_invented&state=s";

function server(extra: Record<string, unknown> = {}): Sent[] {
  return fakeServer({
    "GET /api/me": [200, me([A1])],
    [`GET /api/connector/requests/${REQUEST}`]: [
      200,
      {
        requestId: REQUEST,
        clientName: "Invented Claude",
        returnsTo: "claude.example",
        connector: true,
        level: { reach: "sites", sites: [SITE_1], abilities: ["read", "catalog"] },
      },
    ],
    [`POST /api/connector/requests/${REQUEST}/allow`]: [200, { redirect: BACK }],
    [`POST /api/connector/requests/${REQUEST}/refuse`]: [
      200,
      { redirect: "https://claude.example/api/mcp/auth_callback?error=access_denied" },
    ],
    ...(extra as Record<string, never>),
  });
}

describe("Connect Claude", () => {
  it("shows who asks, offers the accesses, and sends the browser back on Allow", async () => {
    const user = userEvent.setup();
    const assign = vi.fn();
    vi.stubGlobal("location", { href: window.location.href, assign, origin: "http://localhost" });
    const sent = server();
    renderAt(`/connect-claude/${REQUEST}`);
    expect(await screen.findByRole("heading", { name: "Connect Claude to Oculus" })).toBeTruthy();
    expect(screen.getByText("Invented Claude")).toBeTruthy();
    expect(screen.getByText("claude.example")).toBeTruthy();
    const group = screen.getByRole("radiogroup", { name: "Access" });
    expect(within(group).getAllByRole("radio")).toHaveLength(3);
    await user.click(within(group).getByRole("radio", { name: /Read only/ }));
    await user.click(screen.getByRole("button", { name: "Allow" }));
    await waitFor(() => {
      expect(assign).toHaveBeenCalledWith(BACK);
    });
    const allow = sent.find((s) => s.path.endsWith("/allow"));
    expect(allow?.body).toEqual({ access: "read" });
  });

  it("asks for the password again when the server wants a recent sign-in", async () => {
    const user = userEvent.setup();
    server({
      [`POST /api/connector/requests/${REQUEST}/allow`]: [
        403,
        { error: "reauthentication_required" },
      ],
    });
    renderAt(`/connect-claude/${REQUEST}`);
    await user.click(await screen.findByRole("button", { name: "Allow" }));
    expect(await screen.findByRole("heading", { name: "Confirm it's you" })).toBeTruthy();
  });

  it("says why when the app's request was bad, and offers nothing to allow", async () => {
    server();
    renderAt("/connect-claude?problem=wrong_address");
    expect(await screen.findByText(/didn't register. Nothing was connected/)).toBeTruthy();
    expect(screen.queryByRole("button", { name: "Allow" })).toBeNull();
  });

  it("remembers a connect page across signing in, once", () => {
    rememberConnectReturn(`/connect-claude/${REQUEST}`);
    rememberConnectReturn("/settings");
    expect(connectReturn()).toBe(`/connect-claude/${REQUEST}`);
    expect(connectReturn()).toBeUndefined();
  });
});

describe("Claude connections", () => {
  it("lists the person's own and disconnects one", async () => {
    const user = userEvent.setup();
    const sent = server({
      "GET /api/connector/connections": [
        200,
        {
          connections: [
            {
              id: "1c2d3e4f-5a6b-4c7d-8e9f-0a1b2c3d4e5f",
              displayName: "Invented Person",
              clientName: "Invented Claude",
              access: "build",
              createdAt: "2026-12-03T18:00:00.000Z",
              lastUsedAt: null,
              endedAt: null,
            },
          ],
        },
      ],
      "DELETE /api/connector/connections/1c2d3e4f-5a6b-4c7d-8e9f-0a1b2c3d4e5f": [204, null],
    });
    renderAt("/claude-connections");
    expect(await screen.findByText("Read and make changes")).toBeTruthy();
    await user.click(screen.getByRole("button", { name: "Disconnect" }));
    await waitFor(() => {
      expect(sent.some((s) => s.method === "DELETE")).toBe(true);
    });
  });
});
