// @vitest-environment jsdom
// Settings › Sites: each site's public address on shared hosting (S-197,
// D-289): shown only where this install serves sites at a path, "no public
// address yet" said plainly, given or changed with a recent sign-in, a
// settings-file address shown as set there, and a new site's address asked
// for (or left to the server) when it is added.
import { cleanup, screen, within } from "@testing-library/react";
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
  type Reply,
  type Sent,
} from "../testing.fixtures";

afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
});

const SITES = [
  {
    siteId: SITE_1,
    organizationId: ORG_A,
    siteName: "Invented archive site",
    organizationName: "Invented Archive",
  },
  {
    siteId: SITE_2,
    organizationId: ORG_A,
    siteName: "Invented second site",
    organizationName: "Invented Archive",
  },
  {
    siteId: SITE_3,
    organizationId: ORG_B,
    siteName: "Invented library site",
    organizationName: "Invented Library",
  },
];

const admin = { ...me(SITES), systemAdmin: true };
const BASE = "https://oculus.example.org/";

function server(paths: unknown, routes: Record<string, Reply | ((s: Sent) => Reply)> = {}) {
  return fakeServer({
    "GET /api/me": [200, admin],
    "GET /api/sites/public-paths": [200, paths],
    ...routes,
  });
}

const PATHS = {
  base: BASE,
  paths: [{ organizationId: ORG_A, siteId: SITE_2, publicPath: "second" }],
  fixed: [{ name: "archives", siteId: SITE_1 }],
};

describe("a site's public address (S-197)", () => {
  it("shows each site's address, the settings file's as set there, and says when there is none", async () => {
    server(PATHS);
    renderAt("/settings/sites");
    const table = await screen.findByRole("table");
    expect(await within(table).findByRole("columnheader", { name: "Public address" })).toBeTruthy();
    expect(
      within(table).getByText(/https:\/\/oculus\.example\.org\/archives\/ \(set in the server/),
    ).toBeTruthy();
    expect(within(table).getByText("https://oculus.example.org/second/")).toBeTruthy();
    expect(within(table).getByText("This site has no public address yet.")).toBeTruthy();
    // The settings file's site has no button: it is changed there.
    expect(
      screen.queryByRole("button", { name: /public address of Invented archive site/ }),
    ).toBeNull();
  });

  it("shows nothing about addresses where this install serves no sites at a path", async () => {
    server({ base: null, paths: [], fixed: [] });
    renderAt("/settings/sites");
    const table = await screen.findByRole("table");
    expect(within(table).queryByRole("columnheader", { name: "Public address" })).toBeNull();
    expect(screen.queryByRole("textbox", { name: /Public address name/ })).toBeNull();
  });

  it("gives a site an address, and changes another's", async () => {
    const sent = server(PATHS, {
      [`PUT /api/sites/${SITE_3}/public-path`]: [
        200,
        { organizationId: ORG_B, siteId: SITE_3, publicPath: "library" },
      ],
      [`PUT /api/sites/${SITE_2}/public-path`]: [
        200,
        { organizationId: ORG_A, siteId: SITE_2, publicPath: "annex" },
      ],
    });
    const user = userEvent.setup();
    renderAt("/settings/sites");
    await user.click(
      await screen.findByRole("button", { name: "Give Invented library site a public address" }),
    );
    await user.type(
      screen.getByRole("textbox", { name: /Public address name for Invented library site/ }),
      "library",
    );
    await user.click(screen.getByRole("button", { name: "Save address" }));
    expect(
      await screen.findByText("Saved. The site is at https://oculus.example.org/library/ now."),
    ).toBeTruthy();
    await user.click(
      screen.getByRole("button", { name: "Change the public address of Invented second site" }),
    );
    const box = screen.getByRole("textbox", {
      name: /Public address name for Invented second site/,
    });
    await user.clear(box);
    await user.type(box, "annex");
    await user.click(screen.getByRole("button", { name: "Save address" }));
    expect(await screen.findByText(/links to \/second\/ are sent there/)).toBeTruthy();
    const puts = sent.filter((s) => s.method === "PUT");
    expect(puts.map((s) => [s.path, s.body])).toEqual([
      [`/api/sites/${SITE_3}/public-path`, { organizationId: ORG_B, publicPath: "library" }],
      [`/api/sites/${SITE_2}/public-path`, { organizationId: ORG_A, publicPath: "annex" }],
    ]);
  });

  it("drops a change waiting for the password when it is called off (F44)", async () => {
    const sent = server(PATHS, {
      "GET /api/reauthenticate/provider": [200, { provider: null }],
      [`PUT /api/sites/${SITE_2}/public-path`]: [403, { error: "reauthentication_required" }],
    });
    const user = userEvent.setup();
    renderAt("/settings/sites");
    await user.click(
      await screen.findByRole("button", {
        name: "Change the public address of Invented second site",
      }),
    );
    await user.type(
      screen.getByRole("textbox", { name: /Public address name for Invented second site/ }),
      "x",
    );
    await user.click(screen.getByRole("button", { name: "Save address" }));
    const asks = await screen.findByRole("form", { name: "Confirm it's you" });
    expect(sent.filter((s) => s.method === "PUT")).toHaveLength(1);
    await user.click(screen.getAllByRole("button", { name: "Cancel" })[0] ?? asks);
    expect(screen.queryByRole("form", { name: "Confirm it's you" })).toBeNull();
  });

  it("says what the server refused", async () => {
    server(PATHS, {
      [`PUT /api/sites/${SITE_3}/public-path`]: [
        422,
        {
          error: "invalid",
          issues: [
            {
              path: ["publicPath"],
              code: "reserved_public_path",
              message: '"settings" is used by Oculus itself; choose another name.',
            },
          ],
        },
      ],
    });
    const user = userEvent.setup();
    renderAt("/settings/sites");
    await user.click(
      await screen.findByRole("button", { name: "Give Invented library site a public address" }),
    );
    await user.type(
      screen.getByRole("textbox", { name: /Public address name for Invented library site/ }),
      "settings",
    );
    await user.click(screen.getByRole("button", { name: "Save address" }));
    expect(await screen.findByText(/"settings" is used by Oculus itself/)).toBeTruthy();
  });

  it("asks for a new site's address, or leaves it to the server, and says where it is", async () => {
    let made = 0;
    const sent = server(PATHS, {
      "POST /api/sites": () => {
        made += 1;
        return [
          201,
          {
            site: {
              id: "x",
              organizationId: ORG_A,
              name: "Invented reading room",
              publicPath: made === 1 ? "reading" : "invented-reading-room",
            },
          },
        ];
      },
    });
    const user = userEvent.setup();
    renderAt("/settings/sites");
    await user.type(
      await screen.findByRole("textbox", { name: /^Site name/ }),
      "Invented reading room",
    );
    await user.type(screen.getByRole("textbox", { name: /^Public address name/ }), "reading");
    await user.click(screen.getByRole("button", { name: "Add site" }));
    expect(
      await screen.findByText(/Its public pages are at https:\/\/oculus\.example\.org\/reading\//),
    ).toBeTruthy();
    await user.type(screen.getByRole("textbox", { name: /^Site name/ }), "Invented reading room");
    await user.click(screen.getByRole("button", { name: "Add site" }));
    expect(
      await screen.findByText(/at https:\/\/oculus\.example\.org\/invented-reading-room\//),
    ).toBeTruthy();
    expect(
      sent.filter((s) => s.method === "POST" && s.path === "/api/sites").map((s) => s.body),
    ).toEqual([
      { organizationId: ORG_A, name: "Invented reading room", publicPath: "reading" },
      { organizationId: ORG_A, name: "Invented reading room" },
    ]);
  });
});
