// @vitest-environment jsdom
// System settings (T-048a): only system managers see the link and the
// screens; sites are listed, added and renamed with the CSRF token; a
// change that needs a fresh sign-in says so; the sign-in rules are saved
// with the version they started from; templates are listed and edited with
// everything the screen doesn't show kept as it came, and changes the
// server asks to confirm are confirmed only when the person says so. All
// text from the server is shown as text.
import { cleanup, fireEvent, screen, waitFor, within } from "@testing-library/react";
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

const STANDARDS = [{ standard: "dcterms", element: "title" }];
const TEMPLATE = {
  key: "lantern",
  version: 3,
  template: {
    key: "lantern",
    organizationId: ORG_A,
    label: "Lanterns <b>bold</b>",
    appliesTo: ["object"],
    fields: [
      {
        key: "rights",
        label: "Rights",
        kind: "rights",
        required: false,
        repeatable: false,
        visibility: "public",
        inherited: false,
      },
      {
        key: "maker",
        label: "Maker",
        kind: "text",
        required: false,
        repeatable: false,
        visibility: "public",
        inherited: false,
        standards: STANDARDS,
      },
    ],
  },
};

const PRESETS = [
  {
    key: "dacs-archival-unit",
    label: "Archival unit (DACS)",
    description: "DACS.",
    appliesTo: ["archival_unit"],
    fields: 27,
  },
  {
    key: "isadg-archival-unit",
    label: "Archival unit (ISAD(G))",
    description: "ISAD(G), second edition.",
    appliesTo: ["archival_unit"],
    fields: 30,
  },
];

function server(
  routes: Record<string, Reply | ((s: Sent) => Reply)> = {},
  person: unknown = admin,
) {
  return fakeServer({
    "GET /api/me": [200, person],
    "GET /api/templates": [200, { templates: [TEMPLATE] }],
    "GET /api/templates/lantern": [200, TEMPLATE],
    "GET /api/template-presets": [200, { presets: PRESETS }],
    "GET /api/system-settings": [
      200,
      { settings: { sessionIdleMinutes: 240, sessionAbsoluteMinutes: 720 }, version: 0 },
    ],
    ...routes,
  });
}

describe("who sees System settings", () => {
  it("anyone but a system manager sees no link, and the screen says it is for system managers", async () => {
    const sent = server({}, me(SITES));
    renderAt("/settings/sites");
    expect(await screen.findByText(/Only system managers can see or change/)).toBeTruthy();
    const nav = screen.getByRole("navigation", { name: "Oculus" });
    expect(within(nav).queryByRole("link", { name: "System settings" })).toBeNull();
    expect(screen.queryByRole("table")).toBeNull();
    // Nothing of System settings is asked for (the sidebar asks for its own links).
    expect(sent.filter((s) => /^\/api\/(sites|system-settings|templates)/.test(s.path))).toEqual(
      [],
    );
  });

  it("a system manager has it under the settings button, and /settings opens Sites", async () => {
    server();
    const { router } = renderAt("/settings");
    expect(await screen.findByRole("heading", { level: 1, name: "System settings" })).toBeTruthy();
    // By the account's name, not in the sidebar (John, 2026-12-07).
    expect(screen.getByRole("link", { name: "Settings" }).getAttribute("href")).toBe("/settings");
    await waitFor(() => {
      expect(router.state.location.pathname).toBe("/settings/sites");
    });
  });
});

describe("sites", () => {
  it("lists every site with its organization", async () => {
    server();
    renderAt("/settings/sites");
    const table = await screen.findByRole("table");
    const rows = within(table).getAllByRole("row").slice(1);
    expect(rows.map((r) => within(r).getAllByRole("cell")[1]?.textContent)).toEqual([
      "Invented Archive",
      "Invented Archive",
      "Invented Library",
    ]);
    expect(within(table).getByRole("cell", { name: "Invented library site" })).toBeTruthy();
  });

  it("each site's row opens its public site, or says it has no public address yet (T-070)", async () => {
    server(
      {},
      {
        ...admin,
        sites: [{ ...SITES[0], publicOrigin: "https://archive.example.org" }, SITES[1], SITES[2]],
      },
    );
    renderAt("/settings/sites");
    const link = await screen.findByRole("link", {
      name: "View public site of Invented archive site (opens in a new tab)",
    });
    expect(link.getAttribute("href")).toBe("https://archive.example.org/");
    expect(link.getAttribute("target")).toBe("_blank");
    expect(link.getAttribute("rel")).toBe("noopener noreferrer");
    const none = screen.getByRole("button", {
      name: "View public site of Invented second site",
    });
    expect((none as HTMLButtonElement).disabled).toBe(true);
    expect(screen.getAllByText("This site has no public address yet")).toHaveLength(2);
  });

  it("adds a site to the chosen organization, with the CSRF token, and lists it", async () => {
    let added = false;
    const sent = server({
      "GET /api/me": () => [
        200,
        added
          ? {
              ...admin,
              sites: [
                ...SITES,
                {
                  siteId: "00000000-0000-4000-8000-000000000004",
                  organizationId: ORG_B,
                  siteName: "Invented reading room",
                  organizationName: "Invented Library",
                },
              ],
            }
          : admin,
      ],
      "POST /api/sites": () => {
        added = true;
        return [201, { site: { id: "x", organizationId: ORG_B, name: "Invented reading room" } }];
      },
    });
    const user = userEvent.setup();
    renderAt("/settings/sites");
    await user.type(
      await screen.findByRole("textbox", { name: /Site name/ }),
      "Invented reading room",
    );
    await user.click(screen.getByRole("radio", { name: "Invented Library" }));
    await user.click(screen.getByRole("button", { name: "Add site" }));
    expect(await screen.findByText(/Added the site “Invented reading room”/)).toBeTruthy();
    const post = sent.find((s) => s.method === "POST" && s.path === "/api/sites");
    expect(post?.body).toEqual({ organizationId: ORG_B, name: "Invented reading room" });
    expect(post?.headers["x-oculus-csrf"]).toBe("f".repeat(43));
    expect(await screen.findByRole("cell", { name: "Invented reading room" })).toBeTruthy();
  });

  it("renames a site", async () => {
    const sent = server({
      [`PUT /api/sites/${SITE_2}`]: [
        200,
        { site: { id: SITE_2, organizationId: ORG_A, name: "Invented annex" } },
      ],
    });
    const user = userEvent.setup();
    renderAt("/settings/sites");
    await screen.findByRole("table");
    await user.click(await screen.findByRole("button", { name: "Rename Invented second site" }));
    const box = screen.getByRole("textbox", { name: /New name for Invented second site/ });
    await user.clear(box);
    await user.type(box, "Invented annex");
    await user.click(screen.getByRole("button", { name: "Save name" }));
    expect(await screen.findByText("Renamed.")).toBeTruthy();
    const put = sent.find((s) => s.method === "PUT");
    expect(put?.path).toBe(`/api/sites/${SITE_2}`);
    expect(put?.body).toEqual({ organizationId: ORG_A, name: "Invented annex" });
  });

  it("starts renaming a site from the name it has now (S-2022)", async () => {
    let renamed = false;
    server({
      "GET /api/me": () => [
        200,
        {
          ...admin,
          sites: admin.sites.map((x) =>
            renamed && x.siteId === SITE_2 ? { ...x, siteName: "Invented wing" } : x,
          ),
        },
      ],
      [`PUT /api/sites/${SITE_2}`]: () => {
        // Kept by the server in its own form.
        renamed = true;
        return [200, { site: { id: SITE_2, organizationId: ORG_A, name: "Invented wing" } }];
      },
    });
    const user = userEvent.setup();
    renderAt("/settings/sites");
    await user.click(await screen.findByRole("button", { name: "Rename Invented second site" }));
    const box = screen.getByRole("textbox", { name: /New name for Invented second site/ });
    await user.clear(box);
    await user.type(box, "Invented  wing");
    await user.click(screen.getByRole("button", { name: "Save name" }));
    await user.click(await screen.findByRole("button", { name: "Rename Invented wing" }));
    expect(
      screen.getByRole<HTMLInputElement>("textbox", { name: /New name for Invented wing/ }).value,
    ).toBe("Invented wing");
  });

  it("asks for the password again when the sign-in isn't recent, then makes the change", async () => {
    let calls = 0;
    const sent = server({
      "POST /api/reauthenticate": [200, { reauthenticated: true }],
      "POST /api/sites": () => {
        calls += 1;
        return calls === 1
          ? [403, { error: "reauthentication_required" }]
          : [
              422,
              {
                error: "invalid",
                issues: [{ path: ["name"], code: "required", message: "Every site needs a name." }],
              },
            ];
      },
    });
    const user = userEvent.setup();
    renderAt("/settings/sites");
    await user.type(await screen.findByRole("textbox", { name: /Site name/ }), "Invented");
    await user.click(screen.getByRole("button", { name: "Add site" }));
    expect(await screen.findByRole("heading", { name: "Confirm it's you" })).toBeTruthy();
    expect(screen.getByText(/For changes to sites, enter your password/)).toBeTruthy();
    await user.type(screen.getByLabelText("Your password"), "an invented password");
    await user.type(screen.getByLabelText("Code from your app, or a recovery code"), "123456");
    await user.click(screen.getByRole("button", { name: "Confirm and continue" }));
    expect(await screen.findByText("Every site needs a name.")).toBeTruthy();
    const reauth = sent.find((s) => s.path === "/api/reauthenticate");
    expect(reauth?.body).toEqual({ password: "an invented password", code: "123456" });
    expect(sent.filter((s) => s.path === "/api/sites").map((s) => s.body)).toEqual([
      { organizationId: ORG_A, name: "Invented" },
      { organizationId: ORG_A, name: "Invented" },
    ]);
  });
});

describe("re-entering the password alone (S-309)", () => {
  it("asks someone the sign-in rules let in with the password alone only for it", async () => {
    let calls = 0;
    const sent = server(
      {
        "POST /api/reauthenticate": [200, { reauthenticated: true }],
        "POST /api/sites": () => {
          calls += 1;
          return calls === 1
            ? [403, { error: "reauthentication_required" }]
            : [
                422,
                {
                  error: "invalid",
                  issues: [
                    { path: ["name"], code: "required", message: "Every site needs a name." },
                  ],
                },
              ];
        },
      },
      { ...admin, passwordOnly: true },
    );
    const user = userEvent.setup();
    renderAt("/settings/sites");
    await user.type(await screen.findByRole("textbox", { name: /Site name/ }), "Invented");
    await user.click(screen.getByRole("button", { name: "Add site" }));
    expect(await screen.findByRole("heading", { name: "Confirm it's you" })).toBeTruthy();
    expect(screen.getByText(/For changes to sites, enter your password again/)).toBeTruthy();
    expect(screen.queryByLabelText("Code from your app, or a recovery code")).toBeNull();
    expect(screen.queryByRole("button", { name: "Email me a code" })).toBeNull();
    await user.type(screen.getByLabelText("Your password"), "an invented password");
    await user.click(screen.getByRole("button", { name: "Confirm and continue" }));
    expect(await screen.findByText("Every site needs a name.")).toBeTruthy();
    expect(sent.find((s) => s.path === "/api/reauthenticate")?.body).toEqual({
      password: "an invented password",
    });
  });
});

describe("sign-in rules", () => {
  it("saves a first change with If-None-Match, then the next with If-Match", async () => {
    let version = 0;
    const sent = server({
      "GET /api/system-settings": () => [
        200,
        {
          settings: { sessionIdleMinutes: version === 0 ? 240 : 60, sessionAbsoluteMinutes: 720 },
          version,
        },
      ],
      "PUT /api/system-settings": (s) => {
        version += 1;
        return [200, { settings: (s.body as { settings: unknown }).settings, version }];
      },
    });
    const user = userEvent.setup();
    renderAt("/settings/sign-in");
    const idle = await screen.findByRole("textbox", { name: /minutes unused/ });
    expect((idle as HTMLInputElement).value).toBe("240");
    await user.clear(idle);
    await user.type(idle, "60");
    await user.click(screen.getByRole("button", { name: "Save sign-in rules" }));
    expect(await screen.findByText("Saved.")).toBeTruthy();
    const first = sent.find((s) => s.method === "PUT");
    expect(first?.headers["if-none-match"]).toBe("*");
    expect(first?.headers["if-match"]).toBeUndefined();
    expect(first?.body).toEqual({
      settings: { sessionIdleMinutes: 60, sessionAbsoluteMinutes: 720 },
    });

    await user.click(screen.getByRole("button", { name: "Save sign-in rules" }));
    await waitFor(() => {
      expect(sent.filter((s) => s.method === "PUT").length).toBe(2);
    });
    expect(sent.filter((s) => s.method === "PUT")[1]?.headers["if-match"]).toBe('"v1"');
  });

  it("sends the map provider back as it was read (T-086b1), never dropping it", async () => {
    const mapTiles = {
      template: "https://tiles.example.org/{z}/{x}/{y}.png",
      attribution: "© Invented Maps",
      maxZoom: 18,
    };
    const sent = server({
      "GET /api/system-settings": [
        200,
        {
          settings: { sessionIdleMinutes: 240, sessionAbsoluteMinutes: 720, mapTiles },
          version: 3,
        },
      ],
      "PUT /api/system-settings": (s) => [
        200,
        { settings: (s.body as { settings: unknown }).settings, version: 4 },
      ],
    });
    const user = userEvent.setup();
    renderAt("/settings/sign-in");
    await user.click(await screen.findByRole("button", { name: "Save sign-in rules" }));
    await waitFor(() => {
      expect(sent.some((s) => s.method === "PUT")).toBe(true);
    });
    expect(sent.find((s) => s.method === "PUT")?.body).toEqual({
      settings: { sessionIdleMinutes: 240, sessionAbsoluteMinutes: 720, mapTiles },
    });
  });

  it("changes the two-step rule with the sign-in rules (T-104c; checkboxes since S-309)", async () => {
    const sent = server({
      "PUT /api/system-settings": (s) => [
        200,
        { settings: (s.body as { settings: unknown }).settings, version: 2 },
      ],
    });
    const user = userEvent.setup();
    renderAt("/settings/sign-in");
    // Left out, the rule is "either": both codes, no password alone.
    const app = await screen.findByRole("checkbox", {
      name: "Password and a code from an authenticator app",
    });
    expect((app as HTMLInputElement).checked).toBe(true);
    expect(screen.getByRole<HTMLInputElement>("checkbox", { name: /^Password only/ }).checked).toBe(
      false,
    );
    await user.click(app);
    expect(screen.getByText(/an authenticator app is safer/)).toBeTruthy();
    await user.click(screen.getByRole("button", { name: "Save sign-in rules" }));
    await waitFor(() => {
      expect(sent.some((s) => s.method === "PUT")).toBe(true);
    });
    expect(
      (sent.find((s) => s.method === "PUT")?.body as { settings: Record<string, unknown> }).settings
        .secondStepMethods,
    ).toEqual(["email"]);
  });

  it("allows the password alone, saying plainly what it costs (S-309)", async () => {
    const sent = server({
      "PUT /api/system-settings": (s) => [
        200,
        { settings: (s.body as { settings: unknown }).settings, version: 2 },
      ],
    });
    const user = userEvent.setup();
    renderAt("/settings/sign-in");
    expect(screen.queryByText(/anyone who learns a staff member/)).toBeNull();
    await user.click(await screen.findByRole("checkbox", { name: /^Password only/ }));
    expect(screen.getByText(/anyone who learns a staff member.s password gets in/)).toBeTruthy();
    await user.click(screen.getByRole("button", { name: "Save sign-in rules" }));
    await waitFor(() => {
      expect(sent.some((s) => s.method === "PUT")).toBe(true);
    });
    expect(
      (sent.find((s) => s.method === "PUT")?.body as { settings: Record<string, unknown> }).settings
        .secondStepMethods,
    ).toEqual(["password", "email", "authenticator"]);
  });

  it("turns resetting a lost code by email off, with its warning shown while on (S-422)", async () => {
    const sent = server({
      "PUT /api/system-settings": (s) => [
        200,
        { settings: (s.body as { settings: unknown }).settings, version: 2 },
      ],
    });
    const user = userEvent.setup();
    renderAt("/settings/sign-in");
    const box = await screen.findByRole<HTMLInputElement>("checkbox", {
      name: "Allow resetting a lost code by email",
    });
    expect(box.checked).toBe(true);
    expect(screen.getByText(/can read their email can get in/)).toBeTruthy();
    await user.click(box);
    expect(screen.queryByText(/can read their email can get in/)).toBeNull();
    await user.click(screen.getByRole("button", { name: "Save sign-in rules" }));
    await waitFor(() => {
      expect(sent.some((s) => s.method === "PUT")).toBe(true);
    });
    expect(
      (sent.find((s) => s.method === "PUT")?.body as { settings: Record<string, unknown> }).settings
        .lostCodeByEmail,
    ).toBe(false);
  });

  it("adds a single sign-on provider, the secret sent once and never shown (T-156b)", async () => {
    const sent = server({
      "POST /api/system/sign-in-providers": (s) => [
        201,
        {
          ...(s.body as object),
          id: "0b7d3c1e-1111-4222-8333-444455556666",
          secretHint: "WXYZ",
          version: 1,
        },
      ],
    });
    const user = userEvent.setup();
    renderAt("/settings/sign-in");
    expect(await screen.findByText(/\/api\/sign-in\/provider\/callback/)).toBeTruthy();
    await user.click(await screen.findByRole("button", { name: "Add a provider" }));
    await user.type(
      screen.getByRole("textbox", { name: /Name on the sign-in button/ }),
      "Invented Workspace",
    );
    await user.type(
      screen.getByRole("textbox", { name: /^Issuer/ }),
      "https://accounts.example.org",
    );
    await user.type(screen.getByRole("textbox", { name: /^Client ID/ }), "invented-client");
    await user.type(
      screen.getByRole("textbox", { name: /^Client secret/ }),
      "an-invented-secret-WXYZ",
    );
    await user.type(
      screen.getByRole("textbox", { name: /^Email domains/ }),
      "example.org, example.net",
    );
    await user.click(screen.getByRole("checkbox", { name: /manages the addresses/ }));
    expect(screen.getByText(/Tick this only for a provider/)).toBeTruthy();
    await user.click(screen.getByRole("button", { name: "Save provider" }));
    await waitFor(() => {
      expect(
        sent.some((r) => r.path === "/api/system/sign-in-providers" && r.method === "POST"),
      ).toBe(true);
    });
    expect(sent.find((r) => r.method === "POST")?.body).toEqual({
      label: "Invented Workspace",
      issuer: "https://accounts.example.org",
      clientId: "invented-client",
      clientSecret: "an-invented-secret-WXYZ",
      emailDomains: ["example.org", "example.net"],
      trustUnverifiedEmail: true,
      enabled: true,
    });
  });

  it("reads a stored list, and never saves no way to sign in (S-309)", async () => {
    const sent = server({
      "GET /api/system-settings": [
        200,
        {
          settings: {
            sessionIdleMinutes: 30,
            sessionAbsoluteMinutes: 720,
            secondStepMethods: ["password"],
          },
          version: 5,
        },
      ],
    });
    const user = userEvent.setup();
    renderAt("/settings/sign-in");
    const password = await screen.findByRole("checkbox", { name: /^Password only/ });
    expect((password as HTMLInputElement).checked).toBe(true);
    expect(screen.getByText(/anyone who learns a staff member.s password gets in/)).toBeTruthy();
    await user.click(password);
    await user.click(screen.getByRole("button", { name: "Save sign-in rules" }));
    expect(await screen.findByText("Choose at least one way to sign in.")).toBeTruthy();
    expect(sent.some((s) => s.method === "PUT")).toBe(false);
  });

  it("sends the two-step rule back as it was read (T-104a), so saving the limits never resets it", async () => {
    const sent = server({
      "GET /api/system-settings": [
        200,
        {
          settings: {
            sessionIdleMinutes: 240,
            sessionAbsoluteMinutes: 720,
            secondStepMethods: "authenticator",
          },
          version: 3,
        },
      ],
      "PUT /api/system-settings": (s) => [
        200,
        { settings: (s.body as { settings: unknown }).settings, version: 4 },
      ],
    });
    const user = userEvent.setup();
    renderAt("/settings/sign-in");
    await user.click(await screen.findByRole("button", { name: "Save sign-in rules" }));
    await waitFor(() => {
      expect(sent.some((s) => s.method === "PUT")).toBe(true);
    });
    expect(sent.find((s) => s.method === "PUT")?.body).toEqual({
      settings: {
        sessionIdleMinutes: 240,
        sessionAbsoluteMinutes: 720,
        secondStepMethods: "authenticator",
      },
    });
  });

  it("an edit made on an old copy says so and offers the latest", async () => {
    server({ "PUT /api/system-settings": [412, { error: "version_conflict", issues: [] }] });
    const user = userEvent.setup();
    renderAt("/settings/sign-in");
    await user.click(await screen.findByRole("button", { name: "Save sign-in rules" }));
    expect(await screen.findByText(/Someone else changed these rules/)).toBeTruthy();
    expect(screen.getByRole("button", { name: "Load their version" })).toBeTruthy();
  });
});

describe("templates", () => {
  it("starts a template from a standard (T-137b): the key defaults to the standard's, then opens it", async () => {
    const sent = server({
      "POST /api/template-presets/isadg-archival-unit": (s) => [
        201,
        {
          key: (s.body as { key: string }).key,
          version: 1,
          template: { ...TEMPLATE.template, key: "isadg-units" },
          mappingVersion: 1,
        },
      ],
      "GET /api/templates/isadg-units": [200, { ...TEMPLATE, key: "isadg-units", version: 1 }],
    });
    const user = userEvent.setup();
    const { router } = renderAt("/settings/templates");
    const make = await screen.findByRole("button", { name: "Make the template" });
    expect(make.hasAttribute("disabled")).toBe(true);
    await user.click(screen.getByRole("button", { name: /Standard/ }));
    expect(screen.getAllByRole("option").map((o) => o.textContent)).toEqual([
      "Archival unit (DACS)",
      "Archival unit (ISAD(G))",
    ]);
    await user.click(screen.getByRole("option", { name: "Archival unit (ISAD(G))" }));
    const key = screen.getByRole("textbox", { name: /^Key/ });
    expect((key as HTMLInputElement).value).toBe("isadg-archival-unit");
    // Another standard chosen before the key is changed brings its own (S-2022).
    await user.click(screen.getByRole("button", { name: /Standard/ }));
    await user.click(screen.getByRole("option", { name: "Archival unit (DACS)" }));
    expect((key as HTMLInputElement).value).toBe("dacs-archival-unit");
    await user.click(screen.getByRole("button", { name: /Standard/ }));
    await user.click(screen.getByRole("option", { name: "Archival unit (ISAD(G))" }));
    await user.clear(key);
    await user.type(key, "Bad Key");
    expect(await screen.findByText(/Use 1 to 64 lower case letters/)).toBeTruthy();
    await user.clear(key);
    await user.type(key, "isadg-units");
    await user.click(screen.getByRole("button", { name: "Make the template" }));
    await waitFor(() => {
      expect(router.state.location.pathname).toBe("/settings/templates/isadg-units");
    });
    const post = sent.find((s) => s.method === "POST");
    expect(post?.path).toBe("/api/template-presets/isadg-archival-unit");
    expect(post?.body).toEqual({ key: "isadg-units" });
    expect(post?.headers["x-oculus-csrf"]).toBe("f".repeat(43));
  });

  it("lists the organization's templates, labels as text, each linking to its editor", async () => {
    server();
    const { container } = renderAt("/settings/templates");
    const link = await screen.findByRole("link", { name: "Lanterns <b>bold</b>" });
    expect(link.getAttribute("href")).toBe("/settings/templates/lantern");
    expect(container.querySelector("b")).toBeNull();
    expect(screen.getByRole("heading", { name: "Templates of Invented Archive" })).toBeTruthy();
  });

  it("saves an edit with If-Match, keeping what the screen doesn't show", async () => {
    const sent = server({
      "PUT /api/templates/lantern": (s) => [
        200,
        {
          key: "lantern",
          version: 4,
          template: { key: "lantern", ...(s.body as { template: object }).template },
          publishedRecords: [],
        },
      ],
    });
    const user = userEvent.setup();
    renderAt("/settings/templates/lantern");
    const maker = await screen.findByRole("region", { name: "Maker" });
    const label = within(maker).getByRole("textbox", { name: /^Label/ });
    await user.clear(label);
    await user.type(label, "Maker or workshop");
    await user.click(screen.getByRole("button", { name: "+ Add a field" }));
    const added = screen.getByRole("region", { name: "Field 3" });
    await user.type(within(added).getByRole("textbox", { name: /^Key/ }), "colour");
    await user.type(within(added).getByRole("textbox", { name: /^Label/ }), "Colour");
    await user.click(screen.getByRole("button", { name: "Save template" }));
    expect(await screen.findByText("Saved.")).toBeTruthy();

    const put = sent.find((s) => s.method === "PUT");
    expect(put?.headers["if-match"]).toBe('"v3"');
    const body = put?.body as { template: Record<string, unknown> };
    expect(body.template.organizationId).toBe(ORG_A);
    expect(body.template.key).toBeUndefined();
    const fields = body.template.fields as Record<string, unknown>[];
    expect(fields[1]).toEqual({
      ...TEMPLATE.template.fields[1],
      label: "Maker or workshop",
    });
    // A new field is staff only unless someone says otherwise.
    expect(fields[2]).toEqual({
      key: "colour",
      label: "Colour",
      kind: "text",
      required: false,
      repeatable: false,
      visibility: "staff",
      inherited: false,
    });
  });

  it("sets a field to show only when another has a value (T-194b, D-612)", async () => {
    const sent = server({
      "PUT /api/templates/lantern": (s) => [
        200,
        {
          key: "lantern",
          version: 4,
          template: { key: "lantern", ...(s.body as { template: object }).template },
          publishedRecords: [],
        },
      ],
    });
    const user = userEvent.setup();
    renderAt("/settings/templates/lantern");
    await screen.findByRole("region", { name: "Maker" });
    // The second card is Maker's (the cards are in the template's order).
    const shows = screen.getAllByRole("button", { name: /Show this field/ });
    expect(shows).toHaveLength(2);
    const makerShow = shows[1];
    if (makerShow === undefined) throw new Error("no Show this field for Maker");
    await user.click(makerShow);
    await user.click(await screen.findByRole("option", { name: "Only depending on Rights" }));
    expect(screen.getByRole("button", { name: /Show it when that field/ })).toBeTruthy();
    await user.click(screen.getByRole("button", { name: "Save template" }));
    expect(await screen.findByText("Saved.")).toBeTruthy();
    const put = sent.find((s) => s.method === "PUT");
    const fields = (put?.body as { template: { fields: Record<string, unknown>[] } }).template
      .fields;
    expect(fields[1]?.showWhen).toEqual({ field: "rights", test: "filled" });
    // A text field may fill itself (by joining others); a rights field may not.
    expect(screen.getAllByRole("button", { name: /Fills itself/ })).toHaveLength(1);
  });

  it("makes a field the title in another language (S-468)", async () => {
    const sent = server({
      "PUT /api/templates/lantern": (s) => [
        200,
        {
          key: "lantern",
          version: 4,
          template: { key: "lantern", ...(s.body as { template: object }).template },
          publishedRecords: [],
        },
      ],
    });
    const user = userEvent.setup();
    renderAt("/settings/templates/lantern");
    const maker = await screen.findByRole("region", { name: "Maker" });
    await user.click(within(maker).getByRole("button", { name: /This field translates/ }));
    await user.click(await screen.findByRole("option", { name: "The title" }));
    // Who sees it and its rules are the title's: nothing left to choose here.
    expect(within(maker).queryByRole("button", { name: /Who sees it/ })).toBeNull();
    expect(within(maker).queryByRole("button", { name: /Show this field/ })).toBeNull();
    await user.click(within(maker).getByRole("button", { name: /Language/ }));
    await user.click(await screen.findByRole("option", { name: "French" }));
    await user.click(screen.getByRole("button", { name: "Save template" }));
    expect(await screen.findByText("Saved.")).toBeTruthy();
    const put = sent.find((s) => s.method === "PUT");
    const fields = (put?.body as { template: { fields: Record<string, unknown>[] } }).template
      .fields;
    expect(fields[1]).toMatchObject({
      key: "maker",
      translationOf: { field: "@title", language: "fr" },
      visibility: "public",
      required: false,
    });
  });

  it("makes a screen for some roles (T-155e), offering custom roles too", async () => {
    const sent = server({
      "GET /api/custom-roles": [
        200,
        { roles: [{ key: "volunteer", label: "Volunteer <i>x</i>", permissions: [] }] },
      ],
      "PUT /api/templates/lantern": (s) => [
        200,
        {
          key: "lantern",
          version: 4,
          template: { key: "lantern", ...(s.body as { template: object }).template },
          publishedRecords: [],
        },
      ],
    });
    const user = userEvent.setup();
    const { container } = renderAt("/settings/templates/lantern");
    await screen.findByRole("region", { name: "Maker" });
    expect(screen.getByText("No screens.")).toBeTruthy();
    await user.click(screen.getByRole("button", { name: "+ Add a screen" }));
    await user.type(screen.getByRole("textbox", { name: /^Screen 1: name/ }), "Volunteers");
    await user.click(await screen.findByRole("checkbox", { name: "Volunteer <i>x</i>" }));
    await user.click(screen.getByRole("checkbox", { name: "Scanner" }));
    await user.click(screen.getByRole("checkbox", { name: "Maker" }));
    expect(container.querySelector("i")).toBeNull();
    await user.click(screen.getByRole("button", { name: "Save template" }));
    expect(await screen.findByText("Saved.")).toBeTruthy();
    const put = sent.find((s) => s.method === "PUT");
    const body = put?.body as { template: Record<string, unknown> };
    expect(body.template.screens).toEqual([
      { key: "screen_1", label: "Volunteers", roles: ["volunteer", "scanner"], fields: ["maker"] },
    ]);
  });

  it("existing field keys can't be changed", async () => {
    server();
    renderAt("/settings/templates/lantern");
    const maker = await screen.findByRole("region", { name: "Maker" });
    expect(within(maker).getByRole("textbox", { name: /^Key/ }).hasAttribute("readonly")).toBe(
      true,
    );
  });

  it("keeps the template as it was sent while a save is on its way (S-103a)", async () => {
    const sent = server({
      "PUT /api/templates/lantern": [200, { ...TEMPLATE, version: 4, publishedRecords: [] }],
    });
    // The PUT's answer waits until the test lets it go.
    const answer = globalThis.fetch;
    let release: () => void = () => undefined;
    const held = new Promise<void>((resolve) => {
      release = resolve;
    });
    vi.stubGlobal("fetch", (input: string, init: RequestInit = {}) =>
      init.method === "PUT" ? held.then(() => answer(input, init)) : answer(input, init),
    );
    const user = userEvent.setup();
    renderAt("/settings/templates/lantern");
    const maker = await screen.findByRole("region", { name: "Maker" });
    await user.click(within(maker).getByRole("button", { name: "Remove Maker" }));
    await user.click(screen.getByRole("button", { name: "Save template" }));
    await waitFor(() => {
      expect(
        screen.getByRole<HTMLButtonElement>("button", { name: "Save template" }).disabled,
      ).toBe(true);
    });
    // Pressed while it is on its way: nothing more is removed.
    const regions = screen.getAllByRole("region").length;
    const another = screen
      .getAllByRole("button", { name: /^Remove / })
      .find((button) => !(button as HTMLButtonElement).disabled);
    if (another !== undefined) await user.click(another);
    expect(screen.getAllByRole("region").length).toBe(regions);
    release();
    await waitFor(() => {
      expect(sent.filter((s) => s.method === "PUT").length).toBe(1);
    });
  });

  it("a confirmed save on its way can't be cancelled, and the form says it is busy (S-103a review)", async () => {
    let calls = 0;
    const sent = server({
      "PUT /api/templates/lantern": () => {
        calls += 1;
        if (calls === 1) {
          return [
            409,
            {
              error: "confirmation_required",
              issues: [
                {
                  path: ["confirm", "field_removed", "maker"],
                  code: "needs_confirmation",
                  message: "2 records have a value in Maker, which this removes.",
                },
              ],
            },
          ];
        }
        return [200, { ...TEMPLATE, version: 4, publishedRecords: [] }];
      },
    });
    // The second PUT's answer waits until the test lets it go.
    const answer = globalThis.fetch;
    let puts = 0;
    let release: () => void = () => undefined;
    const held = new Promise<void>((resolve) => {
      release = resolve;
    });
    vi.stubGlobal("fetch", (input: string, init: RequestInit = {}) => {
      if (init.method !== "PUT") return answer(input, init);
      puts += 1;
      return puts === 1 ? answer(input, init) : held.then(() => answer(input, init));
    });
    const user = userEvent.setup();
    renderAt("/settings/templates/lantern");
    const maker = await screen.findByRole("region", { name: "Maker" });
    await user.click(within(maker).getByRole("button", { name: "Remove Maker" }));
    await user.click(screen.getByRole("button", { name: "Save template" }));
    const panel = await screen.findByRole("region", { name: "Confirm these changes" });
    const form = screen.getByRole("form", { name: "Template" });
    expect(form.getAttribute("aria-busy")).toBe("false");
    await user.click(within(panel).getByRole("button", { name: "Save with these changes" }));
    await waitFor(() => {
      expect(form.getAttribute("aria-busy")).toBe("true");
    });
    // Neither Cancel nor Escape unlocks the form under the save.
    expect(within(panel).getByRole<HTMLButtonElement>("button", { name: "Cancel" }).disabled).toBe(
      true,
    );
    fireEvent.keyDown(panel, { key: "Escape" });
    expect(screen.getByRole("region", { name: "Confirm these changes" })).toBe(panel);
    expect(form.getAttribute("aria-busy")).toBe("true");
    expect(screen.getByRole<HTMLInputElement>("textbox", { name: /^Name/ }).readOnly).toBe(true);
    expect(screen.getByRole<HTMLButtonElement>("button", { name: "Save template" }).disabled).toBe(
      true,
    );
    release();
    expect(await screen.findByText("Saved.")).toBeTruthy();
    expect(sent.filter((s) => s.method === "PUT").length).toBe(2);
  });

  it("asks before changes the server wants confirmed, then sends exactly those back", async () => {
    let calls = 0;
    const sent = server({
      "PUT /api/templates/lantern": () => {
        calls += 1;
        if (calls === 1) {
          return [
            409,
            {
              error: "confirmation_required",
              issues: [
                {
                  path: ["confirm", "field_removed", "maker"],
                  code: "needs_confirmation",
                  message: "2 records have a value in Maker, which this removes.",
                },
              ],
            },
          ];
        }
        if (calls === 2) {
          return [
            409,
            {
              error: "confirmation_required",
              issues: [
                { path: ["confirmPublished"], code: "publishes_records", message: "x" },
                {
                  path: ["publishedRecords", "r1"],
                  code: "published_record_affected",
                  message: "x",
                },
                {
                  path: ["publishedRecords", "r2"],
                  code: "published_record_affected",
                  message: "x",
                },
              ],
            },
          ];
        }
        return [200, { ...TEMPLATE, version: 4, publishedRecords: [] }];
      },
    });
    const user = userEvent.setup();
    renderAt("/settings/templates/lantern");
    const maker = await screen.findByRole("region", { name: "Maker" });
    await user.click(within(maker).getByRole("button", { name: "Remove Maker" }));
    await user.click(screen.getByRole("button", { name: "Save template" }));
    expect(
      await screen.findByText("2 records have a value in Maker, which this removes."),
    ).toBeTruthy();
    expect(sent.filter((s) => s.method === "PUT").length).toBe(1);
    // The first question took the focus; the second, shown anew, takes it again (S-103a).
    const first = screen.getByRole("region", { name: "Confirm these changes" });
    expect(document.activeElement).toBe(first);
    await user.click(screen.getByRole("button", { name: "Save with these changes" }));
    expect(await screen.findByText(/shows values at once on 2 published records/)).toBeTruthy();
    const second = screen.getByRole("region", { name: "Confirm these changes" });
    expect(second).not.toBe(first);
    expect(document.activeElement).toBe(second);
    await user.click(screen.getByRole("button", { name: "Save with these changes" }));
    expect(await screen.findByText("Saved.")).toBeTruthy();
    // The form was made anew for the new version: focus is on the note, not lost (S-103b).
    await waitFor(() => {
      expect(document.activeElement?.getAttribute("role")).toBe("status");
    });
    expect(document.activeElement?.textContent).toContain("Saved.");
    const puts = sent
      .filter((s) => s.method === "PUT")
      .map((s) => s.body as Record<string, unknown>);
    expect(puts[0]?.confirm).toBeUndefined();
    expect(puts[1]?.confirm).toEqual([{ code: "field_removed", key: "maker" }]);
    expect(puts[1]?.confirmPublished).toBeUndefined();
    expect(puts[2]?.confirm).toEqual([{ code: "field_removed", key: "maker" }]);
    expect(puts[2]?.confirmPublished).toBe(true);
  });

  it("cancelling a confirmation sends nothing more", async () => {
    const sent = server({
      "PUT /api/templates/lantern": [
        409,
        {
          error: "confirmation_required",
          issues: [
            {
              path: ["confirm", "field_removed", "maker"],
              code: "needs_confirmation",
              message: "Records use Maker.",
            },
          ],
        },
      ],
    });
    const user = userEvent.setup();
    renderAt("/settings/templates/lantern");
    await user.click(await screen.findByRole("button", { name: "Save template" }));
    await user.click(await screen.findByRole("button", { name: "Cancel" }));
    expect(screen.queryByText("Records use Maker.")).toBeNull();
    expect(sent.filter((s) => s.method === "PUT").length).toBe(1);
  });

  it("shows the server's problems, naming the field each is about", async () => {
    server({
      "PUT /api/templates/lantern": [
        422,
        {
          error: "invalid",
          issues: [
            {
              path: ["fields", 1, "label"],
              code: "required",
              message: "Every field needs a label.",
            },
          ],
        },
      ],
    });
    const user = userEvent.setup();
    renderAt("/settings/templates/lantern");
    await user.click(await screen.findByRole("button", { name: "Save template" }));
    expect(await screen.findByText("Maker: Every field needs a label.")).toBeTruthy();
  });

  it("an edit made on an old copy says so", async () => {
    server({ "PUT /api/templates/lantern": [412, { error: "version_conflict", issues: [] }] });
    const user = userEvent.setup();
    renderAt("/settings/templates/lantern");
    await user.click(await screen.findByRole("button", { name: "Save template" }));
    expect(await screen.findByText(/Someone else saved this template/)).toBeTruthy();
  });

  it("a new template under a key that is taken asks for another, with nothing to load (S-2022)", async () => {
    server({ "PUT /api/templates/lantern": [412, { error: "version_conflict", issues: [] }] });
    const user = userEvent.setup();
    renderAt("/settings/new-template");
    await user.type(await screen.findByRole("textbox", { name: /^Key/ }), "lantern");
    await user.type(screen.getByRole("textbox", { name: /^Name/ }), "Lanterns");
    await user.click(screen.getByRole("button", { name: "Create template" }));
    expect(await screen.findByText(/There is already one with this key/)).toBeTruthy();
    expect(screen.queryByText(/Someone else saved this template/)).toBeNull();
    expect(screen.queryByRole("button", { name: "Load the latest version" })).toBeNull();
  });

  it("shows a rule on a field that was removed, so it can be changed (S-2021)", async () => {
    server({
      "GET /api/templates/lantern": [
        200,
        {
          ...TEMPLATE,
          template: {
            ...TEMPLATE.template,
            fields: TEMPLATE.template.fields.map((f) =>
              f.key === "maker" ? { ...f, showWhen: { field: "rights", test: "filled" } } : f,
            ),
          },
        },
      ],
    });
    const user = userEvent.setup();
    renderAt("/settings/templates/lantern");
    await user.click(await screen.findByRole("button", { name: "Remove Rights" }));
    expect(screen.getByRole("button", { name: /Show this field/ }).textContent).toContain(
      "Only depending on rights",
    );
  });

  it("a new template needs a valid key and is created with If-None-Match", async () => {
    const sent = server({
      "PUT /api/templates/kettle": [
        201,
        {
          key: "kettle",
          version: 1,
          template: { ...TEMPLATE.template, key: "kettle" },
          publishedRecords: [],
        },
      ],
      "GET /api/templates/kettle": [200, { ...TEMPLATE, key: "kettle", version: 1 }],
    });
    const user = userEvent.setup();
    const { router } = renderAt("/settings/new-template");
    const key = await screen.findByRole("textbox", { name: /^Key/ });
    await user.type(key, "Bad Key");
    expect(await screen.findByText(/Use 1 to 64 lower case letters/)).toBeTruthy();
    expect(screen.getByRole("button", { name: "Create template" }).hasAttribute("disabled")).toBe(
      true,
    );
    await user.clear(key);
    await user.type(key, "kettle");
    await user.type(screen.getByRole("textbox", { name: /^Name/ }), "Kettles");
    await user.click(screen.getByRole("checkbox", { name: "Object" }));
    await user.click(screen.getByRole("button", { name: "Create template" }));
    await waitFor(() => {
      expect(router.state.location.pathname).toBe("/settings/templates/kettle");
    });
    const put = sent.find((s) => s.method === "PUT");
    expect(put?.path).toBe("/api/templates/kettle");
    expect(put?.headers["if-none-match"]).toBe("*");
    expect(put?.body).toEqual({
      template: { organizationId: ORG_A, label: "Kettles", appliesTo: ["object"], fields: [] },
    });
  });

  it("an address that isn't a template key is answered without asking the server", async () => {
    const sent = server();
    renderAt("/settings/templates/..%2Fsessions");
    expect(await screen.findByText(/There is no template with that key/)).toBeTruthy();
    expect(sent.some((s) => s.path.startsWith("/api/templates/"))).toBe(false);
  });

  it("asks before leaving with unsaved changes, and stays when asked to", async () => {
    server();
    const user = userEvent.setup();
    const { router } = renderAt("/settings/templates/lantern");
    const name = await screen.findByRole("textbox", { name: /^Name/ });
    await user.type(name, " changed");
    await user.click(screen.getByRole("link", { name: "Back to the templates" }));
    expect(
      await screen.findByText("You have changes to this template that are not saved."),
    ).toBeTruthy();
    await user.click(screen.getByRole("button", { name: "Stay on this template" }));
    expect(router.state.location.pathname).toBe("/settings/templates/lantern");
    await user.click(screen.getByRole("link", { name: "Back to the templates" }));
    await user.click(await screen.findByRole("button", { name: "Leave and discard my changes" }));
    await waitFor(() => {
      expect(router.state.location.pathname).toBe("/settings/templates");
    });
  });

  it("published records asked about first, then the changes: the first answer is kept", async () => {
    let calls = 0;
    const sent = server({
      "PUT /api/templates/lantern": () => {
        calls += 1;
        if (calls === 1) {
          return [
            409,
            {
              error: "confirmation_required",
              issues: [
                { path: ["confirmPublished"], code: "publishes_records", message: "x" },
                {
                  path: ["publishedRecords", "r1"],
                  code: "published_record_affected",
                  message: "x",
                },
              ],
            },
          ];
        }
        if (calls === 2) {
          return [
            409,
            {
              error: "confirmation_required",
              issues: [
                {
                  path: ["confirm", "field_removed", "maker"],
                  code: "needs_confirmation",
                  message: "Records use Maker.",
                },
              ],
            },
          ];
        }
        return [200, { ...TEMPLATE, version: 4, publishedRecords: [] }];
      },
    });
    const user = userEvent.setup();
    renderAt("/settings/templates/lantern");
    await user.click(await screen.findByRole("button", { name: "Save template" }));
    expect(await screen.findByText(/shows values at once on 1 published record\b/)).toBeTruthy();
    await user.click(screen.getByRole("button", { name: "Save with these changes" }));
    expect(await screen.findByText("Records use Maker.")).toBeTruthy();
    await user.click(screen.getByRole("button", { name: "Save with these changes" }));
    expect(await screen.findByText("Saved.")).toBeTruthy();
    const puts = sent
      .filter((s) => s.method === "PUT")
      .map((s) => s.body as Record<string, unknown>);
    expect(puts).toHaveLength(3);
    expect(puts[1]?.confirmPublished).toBe(true);
    expect(puts[2]?.confirmPublished).toBe(true);
    expect(puts[2]?.confirm).toEqual([{ code: "field_removed", key: "maker" }]);
  });
});

describe("virus scanning off (S-040b)", () => {
  it("is said on every System settings page while no scanner is set up", async () => {
    fakeServer({
      "GET /api/me": [200, admin],
      "GET /api/system/file-scans": [
        200,
        {
          scanning: false,
          counts: {
            clean: 0,
            rescanning: 0,
            pending: 0,
            unscanned: 0,
            tooLargeToScan: 0,
            failedTooLarge: 0,
            failed: 0,
            infected: 0,
          },
        },
      ],
    });
    renderAt("/settings/sign-in");
    // John (2026-12-07): no warning on every page; only the Virus scanning tab says it.
    await screen.findByRole("heading", { level: 1, name: "System settings" });
    expect(screen.queryByText(/Virus scanning is off/)).toBeNull();
    // Its page is under its group's tab (S-3080).
    await userEvent.click(await screen.findByRole("link", { name: "Files and safekeeping" }));
    const files = await screen.findAllByRole("link", { name: "Virus scanning" });
    expect(files).toHaveLength(1);
    expect(files[0]?.getAttribute("href")).toBe("/settings/files");
  });

  it("is left to the Virus scanning tab on that tab, which says it itself", async () => {
    fakeServer({
      "GET /api/me": [200, admin],
      "GET /api/system/file-scans": [
        200,
        {
          scanning: false,
          counts: {
            clean: 0,
            rescanning: 0,
            pending: 0,
            unscanned: 0,
            tooLargeToScan: 0,
            failedTooLarge: 0,
            failed: 0,
            infected: 0,
          },
        },
      ],
    });
    renderAt("/settings/files");
    expect(await screen.findByText(/Scanning is off: uploaded files are not scanned/)).toBeTruthy();
    expect(screen.queryByText(/Virus scanning is off: uploaded files are served/)).toBeNull();
    expect(screen.getAllByRole("link", { name: "Virus scanning" })).toHaveLength(1);
  });

  it("says nothing while scanning is on", async () => {
    const sent = fakeServer({
      "GET /api/me": [200, admin],
      "GET /api/system/file-scans": [
        200,
        {
          scanning: true,
          counts: {
            clean: 1,
            rescanning: 0,
            pending: 0,
            unscanned: 0,
            tooLargeToScan: 0,
            failedTooLarge: 0,
            failed: 0,
            infected: 0,
          },
        },
      ],
    });
    renderAt("/settings/sign-in");
    await screen.findByRole("heading", { level: 1, name: "System settings" });
    expect(sent.length).toBeGreaterThan(0);
    expect(screen.queryByText(/Virus scanning is off/)).toBeNull();
  });
});

describe("saving a template needs a recent sign-in (S-060a)", () => {
  it("asks for the password and a code again, then saves the same change", async () => {
    let calls = 0;
    const sent = server({
      "POST /api/reauthenticate": [200, { reauthenticated: true }],
      "PUT /api/templates/lantern": (s) => {
        calls += 1;
        return calls === 1
          ? [403, { error: "reauthentication_required" }]
          : [
              200,
              {
                key: "lantern",
                version: 4,
                template: { key: "lantern", ...(s.body as { template: object }).template },
                publishedRecords: [],
              },
            ];
      },
    });
    const user = userEvent.setup();
    renderAt("/settings/templates/lantern");
    const maker = await screen.findByRole("region", { name: "Maker" });
    const label = within(maker).getByRole("textbox", { name: /^Label/ });
    await user.clear(label);
    await user.type(label, "Maker or workshop");
    await user.click(screen.getByRole("button", { name: "Save template" }));
    expect(await screen.findByRole("heading", { name: "Confirm it's you" })).toBeTruthy();
    expect(screen.getByText(/For changes to templates, enter your password/)).toBeTruthy();
    expect(screen.queryByText("Saved.")).toBeNull();
    await user.type(screen.getByLabelText("Your password"), "an invented password");
    await user.type(screen.getByLabelText("Code from your app, or a recovery code"), "123456");
    await user.click(screen.getByRole("button", { name: "Confirm and continue" }));
    expect(await screen.findByText("Saved.")).toBeTruthy();
    const puts = sent.filter((s) => s.method === "PUT");
    expect(puts).toHaveLength(2);
    expect(puts[1]?.body).toEqual(puts[0]?.body);
    expect(puts[1]?.headers["if-match"]).toBe('"v3"');
  });
});

describe("maps (T-086b2)", () => {
  const base = { sessionIdleMinutes: 240, sessionAbsoluteMinutes: 720 };
  function mapServer(settings: Record<string, unknown>) {
    return server({
      "GET /api/system-settings": [200, { settings, version: 2 }],
      "PUT /api/system-settings": (s) => [
        200,
        { settings: (s.body as { settings: unknown }).settings, version: 3 },
      ],
    });
  }

  it("sets another provider, keeping the sign-in rules as they were read", async () => {
    const sent = mapServer(base);
    const user = userEvent.setup();
    renderAt("/settings/maps");
    expect(await screen.findByText(/OpenStreetMap's own tile servers/)).toBeTruthy();
    await user.click(screen.getByRole("button", { name: /Map tiles/ }));
    await user.click(await screen.findByRole("option", { name: "Another provider" }));
    await user.type(
      screen.getByRole("textbox", { name: /Tile address/ }),
      "https://tiles.example.org/{{z}/{{x}/{{y}.png",
    );
    await user.type(screen.getByRole("textbox", { name: /Credit shown/ }), "© Invented Maps");
    const zoom = screen.getByRole("textbox", { name: /Closest zoom/ });
    await user.clear(zoom);
    await user.type(zoom, "18");
    await user.click(screen.getByRole("button", { name: "Save map settings" }));
    expect(await screen.findByText("Saved.")).toBeTruthy();
    const put = sent.find((s) => s.method === "PUT");
    expect(put?.headers["if-match"]).toBe('"v2"');
    expect(put?.body).toEqual({
      settings: {
        ...base,
        mapTiles: {
          template: "https://tiles.example.org/{z}/{x}/{y}.png",
          attribution: "© Invented Maps",
          maxZoom: 18,
        },
      },
    });
  });

  it("turns maps off with null, and back to the default by leaving the key out", async () => {
    const sent = mapServer({ ...base, mapTiles: null });
    const user = userEvent.setup();
    renderAt("/settings/maps");
    await user.click(await screen.findByRole("button", { name: /Map tiles/ }));
    expect(screen.getByRole("option", { name: "No maps" }).getAttribute("aria-selected")).toBe(
      "true",
    );
    await user.click(screen.getByRole("option", { name: "OpenStreetMap (the default)" }));
    await user.click(screen.getByRole("button", { name: "Save map settings" }));
    await waitFor(() => {
      expect(sent.some((s) => s.method === "PUT")).toBe(true);
    });
    expect(sent.find((s) => s.method === "PUT")?.body).toEqual({ settings: base });
  });
});
