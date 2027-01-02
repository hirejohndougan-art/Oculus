// @vitest-environment jsdom
// System settings › Sites › Set up a site step by step (T-190a, D-613): a
// system manager makes a site with guidance; every change goes through the
// ordinary routes. Everything is invented.
import { act, cleanup, fireEvent, screen, waitFor, within } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";
import { mayGoOn, suggestedProfiles } from "./SiteSetup";
import { firstNumber, keyFromName, storedFirstNumber } from "./SiteSetupSteps";
import { lookChoices } from "./SiteLook";
import {
  checkAddress,
  legalDefaults,
  missingLegalPages,
  newLegalPages,
  workersOf,
} from "./SiteSetupMore";
import type { ProfileRow } from "./Profiles";
import { ORG_A, SITE_1, fakeServer, me, renderAt, type Reply } from "../testing.fixtures";
import { pagesStore } from "../sitedesign/pages.fixtures";

afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
});

const A1 = {
  siteId: SITE_1,
  organizationId: ORG_A,
  siteName: "Invented archive site",
  organizationName: "Invented Archive",
  publicOrigin: "https://invented.example.org",
};
const NEW_SITE = "0b6f1d1e-4c3a-4f5e-9a2b-1c2d3e4f5a6b";
const PERSON = "00000000-0000-4000-8000-0000000000aa";
const NEW = {
  siteId: NEW_SITE,
  organizationId: ORG_A,
  siteName: "Invented Library",
  organizationName: "Invented Archive",
  publicOrigin: "https://example.org/library",
};

const ROWS: ProfileRow[] = [
  {
    key: "local-history",
    label: "Local history",
    description: "A historical society or local archive.",
    state: "applied",
    templates: ["dacs-archival-unit"],
    recordTypes: [{ key: "object", label: "Museum object" }],
  },
  {
    key: "small-library",
    label: "Small library",
    description: "Books and serials.",
    state: "not_applied",
    templates: ["book"],
    recordTypes: [{ key: "book", label: "Book" }],
  },
  {
    key: "fine-art",
    label: "Fine art",
    description: "An art museum or gallery.",
    state: "partly",
    templates: ["fine-art-object"],
    recordTypes: [{ key: "artwork", label: "Work of art" }],
  },
];

function server(extra: Record<string, Reply> = {}, systemAdmin = true) {
  let made = false;
  let themeSaved = false;
  return fakeServer({
    "GET /api/me": () => [200, { ...me(made ? [A1, NEW] : [A1]), systemAdmin }],
    "GET /api/audit?limit=1": [403, { error: "not_permitted" }],
    "GET /api/sites/public-paths": [200, { base: "https://example.org/", paths: [], fixed: [] }],
    "POST /api/sites": () => {
      made = true;
      return [
        201,
        {
          site: {
            id: NEW_SITE,
            organizationId: ORG_A,
            name: "Invented Library",
            publicPath: "library",
          },
        },
      ];
    },
    "GET /api/profiles": [200, { default: "local-history", profiles: ROWS }],
    "POST /api/profiles": [
      201,
      {
        createdTemplates: ["book"],
        keptTemplates: [],
        createdRecordTypes: ["book"],
        keptRecordTypes: [],
      },
    ],
    "GET /api/identifier-types": [
      200,
      {
        identifierTypes: [
          {
            type: {
              organizationId: ORG_A,
              key: "accession",
              label: "Accession number",
              uniqueness: "all_time",
              autoNumber: { style: "year", separator: ".", digits: 3 },
            },
            tag: "1",
          },
        ],
      },
    ],
    "PUT /api/identifier-types/library_number": [201, { type: {}, tag: "1" }],
    "GET /api/organization/approval-step": [
      200,
      { required: false, changedBy: null, changedAt: null },
    ],
    "PUT /api/organization/approval-step": [
      200,
      { required: true, changedBy: null, changedAt: null },
    ],
    [`GET /api/sites/${NEW_SITE}/rights-choices`]: [
      200,
      { hidden: [], version: 0, canChange: true },
    ],
    "GET /api/themes": [
      200,
      {
        themes: [
          {
            theme: {
              key: "reading-room",
              name: "Reading Room",
              version: "1.0.0",
              colors: { page: "#ffffff", text: "#111111" },
              fonts: {},
            },
            revision: 1,
            installedAt: "2026-12-01T00:00:00Z",
          },
        ],
      },
    ],
    "GET /api/themes/starters": [
      200,
      { starters: [{ key: "harbor", name: "Harbor", description: "Blues and greys." }] },
    ],
    [`GET /api/sites/${NEW_SITE}/theme`]: [
      200,
      { settings: { themeKey: "reading-room", adjustments: {}, version: 1 } },
    ],
    ...pagesStore(NEW_SITE, {
      pages: [{ id: "p1", title: "About", address: "/about", blocks: [] }],
    }).routes,
    [`GET /api/sites/${NEW_SITE}/design`]: () => [
      200,
      { draft: { theme: themeSaved ? { settings: { version: 1 } } : null, tag: "d" } },
    ],
    "POST /api/themes/starters/harbor": [201, { theme: {}, revision: 1 }],
    [`PUT /api/sites/${NEW_SITE}/design/theme`]: () => {
      themeSaved = true;
      return [200, { theme: { settings: { version: 1 } } }];
    },
    [`POST /api/sites/${NEW_SITE}/design/publish`]: [200, { published: ["theme"] }],
    "GET /api/people": [
      200,
      {
        people: [{ userId: PERSON, displayName: "Bea Invented", roles: [] }],
        truncated: false,
        rights: { systemManager: true, manageSites: [], manageAccounts: true },
      },
    ],
    "GET /api/roles": [
      200,
      {
        roles: [
          { role: "cataloger", label: "Cataloger", permissions: [], grantable: true },
          { role: "owner", label: "Owner", permissions: [], grantable: false },
        ],
      },
    ],
    [`POST /api/people/${PERSON}/roles`]: [201, {}],
    [`GET /api/sites/${NEW_SITE}/public-access`]: [
      200,
      { access: "open", version: 0, passwordSet: false, effective: "open" },
    ],
    [`PUT /api/sites/${NEW_SITE}/public-access`]: [
      200,
      { access: "restricted", version: 1, passwordSet: false, effective: "restricted" },
    ],
    ...extra,
  });
}

async function next() {
  fireEvent.click(await screen.findByRole("button", { name: /^(Start|Next)$/ }));
}

describe("site setup's suggestions", () => {
  it("ticks the kind's profile unless the organization has it whole", () => {
    expect([...suggestedProfiles("library", ROWS)]).toEqual(["small-library"]);
    // Local history is already added whole: nothing to tick.
    expect([...suggestedProfiles("archive", ROWS)]).toEqual([]);
    expect([...suggestedProfiles("exhibit", ROWS)]).toEqual([]);
  });

  it("goes past the name only once the site is made", () => {
    expect(mayGoOn("name", false)).toBe(false);
    expect(mayGoOn("name", true)).toBe(true);
    expect(mayGoOn("kind", false)).toBe(true);
  });
});

describe("site setup's ID numbers and looks", () => {
  it("shows the first number a style gives out, as the server formats it", () => {
    expect(firstNumber("prefix", "DPL", "1", 2026)).toBe("DPL1");
    expect(firstNumber("prefix", "DHS-", "4", 2026)).toBe("DHS-0001");
    expect(firstNumber("year", "", "3", 2026)).toBe("2026.001");
    expect(firstNumber("prefix", "DPL", "0", 2026)).toBeUndefined();
    expect(firstNumber("prefix", "DPL", "12", 2026)).toBeUndefined();
    expect(storedFirstNumber({ label: "Typed" }, 2026)).toBeUndefined();
    expect(
      storedFirstNumber({ autoNumber: { style: "year", separator: "-", digits: 2 } }, 2026),
    ).toBe("2026-01");
  });

  it("makes a key from a name that core accepts and that isn't taken", () => {
    expect(keyFromName("Library number", new Set())).toBe("library_number");
    expect(keyFromName("Library number", new Set(["library_number"]))).toBe("library_number_2");
    expect(keyFromName("Número de préstamo", new Set())).toBe("numero_de_prestamo");
    expect(keyFromName("2026 objects", new Set())).toBe("objects");
    expect(keyFromName("¡¡", new Set())).toBe("number");
  });

  it("offers the installed themes, then the starters not installed", () => {
    const installed = [
      {
        theme: { key: "a", name: "A", version: "1", colors: {}, fonts: {} },
        revision: 1,
        installedAt: "",
      },
    ] as never;
    const list = lookChoices(installed, [
      { key: "a", name: "A again" },
      { key: "b", name: "B" },
    ]);
    expect(list.map((c) => [c.key, c.installed])).toEqual([
      ["a", true],
      ["b", false],
    ]);
  });
});

describe("site setup's pages, people and address check", () => {
  it("adds only the legal pages a site lacks", () => {
    const missing = missingLegalPages([{ address: "/privacy" }]);
    expect(missing.map((m) => m.address)).toEqual(["/terms-of-use", "/accessibility"]);
    let n = 0;
    const made = newLegalPages(missing, new Set(), () => `id-${String((n += 1))}`);
    expect(made.map((p) => [p.id, p.address])).toEqual([
      ["id-1", "/terms-of-use"],
      ["id-2", "/accessibility"],
    ]);
    expect(made[0]?.blueprint).toBeTruthy();
    // Drafts, so their blanks never hold up a publish, with their text locked (T-205b).
    expect(made.map((p) => p.draft)).toEqual([true, true]);
    expect(made[0]?.locks?.map((l) => l.name)).toEqual(["Legal text"]);
  });

  it("ticks the legal paragraphs for what the site's pages use, as the Pages tab does", () => {
    expect(legalDefaults({ popups: true, maps: true, forms: false }, true)).toEqual({
      password: true,
      popups: true,
      maps: true,
      forms: true,
      deedForm: false,
    });
    expect(legalDefaults(undefined, false)).toMatchObject({ maps: false, popups: false });
  });

  it("lists the people with a role here or on every site", () => {
    const list = {
      people: [
        {
          userId: "a",
          displayName: "A",
          roles: [{ id: "1", role: "cataloger", siteId: "s", scope: null, grantedAt: "" }],
        },
        {
          userId: "b",
          displayName: "B",
          roles: [{ id: "2", role: "cataloger", siteId: "other", scope: null, grantedAt: "" }],
        },
        {
          userId: "c",
          displayName: "C",
          roles: [{ id: "3", role: "viewer", siteId: null, scope: null, grantedAt: "" }],
        },
      ],
      truncated: false,
      rights: { systemManager: true, manageSites: [], manageAccounts: true },
    };
    expect(workersOf(list, "s")).toEqual([
      { name: "A", roles: ["cataloger"] },
      { name: "C", roles: ["viewer"] },
    ]);
  });

  it("checks an address on the admin's own origin as a visitor, and says when it can't", async () => {
    const here = "https://example.org";
    const ok = () => Promise.resolve({ status: 200 });
    expect(await checkAddress("https://example.org/library/", here, ok)).toEqual({
      kind: "answers",
    });
    // A closed site (a password, restricted) still answers.
    expect(
      await checkAddress("https://example.org/library/", here, () =>
        Promise.resolve({ status: 401 }),
      ),
    ).toEqual({ kind: "answers" });
    expect(
      await checkAddress("https://example.org/library/", here, () =>
        Promise.resolve({ status: 404 }),
      ),
    ).toEqual({ kind: "not_yet", status: 404 });
    expect(
      await checkAddress("https://example.org/library/", here, () => Promise.reject(new Error())),
    ).toEqual({ kind: "unreachable" });
    const never = vi.fn(ok);
    expect(await checkAddress("https://archive.example.net/", here, never)).toEqual({
      kind: "elsewhere",
    });
    expect(never).not.toHaveBeenCalled();
  });
});

describe("Set up a site step by step", () => {
  it("is offered on the Sites page, and its address selects the Sites tab", async () => {
    server();
    renderAt("/settings/sites");
    const link = await screen.findByRole("link", { name: "Set up a site step by step" });
    expect(link.getAttribute("href")).toBe("/settings/site-setup");
    cleanup();
    server();
    renderAt("/settings/site-setup");
    const nav = await screen.findByRole("navigation", { name: "All settings" });
    expect(within(nav).getByRole("link", { name: "Sites" }).getAttribute("aria-current")).toBe(
      "page",
    );
  });

  it("makes the site, adds the kind's profile and keeps it staff only, through the usual routes", async () => {
    const sent = server();
    renderAt("/settings/site-setup");
    expect(await screen.findByRole("heading", { name: "What kind of site is it?" })).toBeTruthy();
    fireEvent.click(screen.getByRole("radio", { name: "Library" }));
    await next();

    // Name and address: Next waits for the site.
    expect(
      await screen.findByRole("heading", { name: "Its name and public address" }),
    ).toBeTruthy();
    expect(
      screen.getByRole("button", { name: "Next" }).hasAttribute("disabled") ||
        screen.getByRole("button", { name: "Next" }).getAttribute("aria-disabled") === "true" ||
        screen.getByRole("button", { name: "Next" }).hasAttribute("data-disabled"),
    ).toBe(true);
    fireEvent.change(screen.getByRole("textbox", { name: /Site name/ }), {
      target: { value: "Invented Library" },
    });
    fireEvent.change(screen.getByRole("textbox", { name: /Public address name/ }), {
      target: { value: "library" },
    });
    fireEvent.click(screen.getByRole("button", { name: "Make the site" }));
    expect(await screen.findByText(/Made the site “Invented Library”/)).toBeTruthy();
    expect(screen.getByText(/https:\/\/example\.org\/library\//)).toBeTruthy();
    expect(sent.find((r) => r.method === "POST" && r.path === "/api/sites")?.body).toEqual({
      organizationId: ORG_A,
      name: "Invented Library",
      publicPath: "library",
    });
    await next();

    // ID numbers: the organization's, with their first number, and a new one.
    expect(
      await screen.findByRole("heading", { name: "How will you number things?" }),
    ).toBeTruthy();
    expect(
      await screen.findByText(/Accession number: given out in order, starting at \d{4}\.001/),
    ).toBeTruthy();
    fireEvent.change(screen.getByRole("textbox", { name: /Its name/ }), {
      target: { value: "Library number" },
    });
    fireEvent.change(screen.getByRole("textbox", { name: /The fixed start/ }), {
      target: { value: "DPL" },
    });
    fireEvent.change(screen.getByRole("textbox", { name: /Digits/ }), {
      target: { value: "1" },
    });
    expect(screen.getByText("The first number will be DPL1.")).toBeTruthy();
    fireEvent.click(screen.getByRole("button", { name: "Add this way of numbering" }));
    expect(await screen.findByText("Added Library number.")).toBeTruthy();
    const typePut = sent.find(
      (r) => r.method === "PUT" && r.path.startsWith("/api/identifier-types"),
    );
    expect(typePut?.path).toBe("/api/identifier-types/library_number");
    expect(typePut?.headers["if-none-match"]).toBe("*");
    expect(typePut?.body).toEqual({
      identifierType: {
        organizationId: ORG_A,
        label: "Library number",
        uniqueness: "all_time",
        autoNumber: { style: "prefix", prefix: "DPL", digits: 1 },
      },
    });
    await next();

    // What you'll catalog: the library's profile ticked, the one already added not offered.
    expect(await screen.findByRole("heading", { name: "What will you catalog?" })).toBeTruthy();
    const library = await screen.findByRole<HTMLInputElement>("checkbox", {
      name: "Small library",
    });
    expect(library.checked).toBe(true);
    const local = screen.getByRole<HTMLInputElement>("checkbox", {
      name: /Local history \(already added\)/,
    });
    expect(local.disabled).toBe(true);
    expect(screen.getByRole<HTMLInputElement>("checkbox", { name: "Fine art" }).checked).toBe(
      false,
    );
    fireEvent.click(screen.getByRole("button", { name: "Add the chosen profiles" }));
    expect(await screen.findByText(/Added 1 template and 1 record type/)).toBeTruthy();
    expect(sent.find((r) => r.method === "POST" && r.path === "/api/profiles")?.body).toEqual({
      profiles: ["small-library"],
    });
    await next();

    // Rights and publishing: the approval step, the site's rights choices, the check.
    expect(await screen.findByRole("heading", { name: "Rights and publishing" })).toBeTruthy();
    const approval = await screen.findByRole<HTMLInputElement>("checkbox", {
      name: "Records are reviewed before they are published",
    });
    await waitFor(() => {
      expect(approval.disabled).toBe(false);
    });
    fireEvent.click(approval);
    fireEvent.click(screen.getByRole("button", { name: "Keep this choice" }));
    expect(await screen.findByText("The approval step is on.")).toBeTruthy();
    expect(
      sent.find((r) => r.method === "PUT" && r.path === "/api/organization/approval-step")?.body,
    ).toEqual({ required: true });
    expect(await screen.findByRole("heading", { name: "Rights choices" })).toBeTruthy();
    expect(screen.getByText(/accessibility check is always on/)).toBeTruthy();
    await next();

    // Who can see it: staff only suggested for a new site.
    expect(
      await screen.findByRole("heading", { name: "Who can see the public site?" }),
    ).toBeTruthy();
    const staff = screen.getByRole<HTMLInputElement>("radio", { name: "Staff only for now" });
    expect(staff.checked).toBe(true);
    await waitFor(() => {
      expect(
        screen.getByRole("button", { name: "Keep this choice" }).hasAttribute("disabled"),
      ).toBe(false);
    });
    fireEvent.click(screen.getByRole("button", { name: "Keep this choice" }));
    expect(await screen.findByText("Who can see it: Staff only for now.")).toBeTruthy();
    const put = sent.find((r) => r.method === "PUT" && r.path.endsWith("/public-access"));
    expect(put?.path).toBe(`/api/sites/${NEW_SITE}/public-access`);
    expect(put?.body).toEqual({ access: "restricted" });
    expect(put?.headers["if-none-match"] ?? put?.headers["If-None-Match"]).toBe("*");
    await next();

    // The look: the site's theme, and a starter installed, saved and put live.
    expect(await screen.findByRole("heading", { name: "How should it look?" })).toBeTruthy();
    expect(
      await screen.findByRole("radio", { name: "Reading Room (this site's theme)" }),
    ).toBeTruthy();
    fireEvent.click(
      await screen.findByRole("radio", { name: "Harbor (installed when you choose it)" }),
    );
    fireEvent.click(screen.getByRole("button", { name: "Use this theme" }));
    expect(await screen.findByText("Its theme: Harbor.")).toBeTruthy();
    expect(sent.some((r) => r.method === "POST" && r.path === "/api/themes/starters/harbor")).toBe(
      true,
    );
    const themePut = sent.find((r) => r.path === `/api/sites/${NEW_SITE}/design/theme`);
    expect(themePut?.body).toEqual({ themeKey: "harbor", adjustments: {} });
    expect(themePut?.headers["if-none-match"]).toBe("*");
    const publish = sent.find((r) => r.path === `/api/sites/${NEW_SITE}/design/publish`);
    expect(publish?.body).toEqual({ only: ["theme"] });
    expect(publish?.headers["if-match"]).toBe('"d-theme.1"');
    await next();

    // Starting pages: the legal pages from the approved wording added to the drafts.
    expect(await screen.findByRole("heading", { name: "Its starting pages" })).toBeTruthy();
    expect(await screen.findByText("About (/about)")).toBeTruthy();
    fireEvent.click(screen.getByRole("button", { name: "Add the legal pages" }));
    expect(await screen.findByText("Added 3 pages to the drafts.")).toBeTruthy();
    const pagesPut = sent.find((r) => r.path === `/api/sites/${NEW_SITE}/design/pages`);
    // Only the pages added are sent, as new ones: the site's own stay as they are.
    const added = pagesPut?.body as {
      pages: { id: string; address: string; blueprint?: unknown }[];
      versions: Record<string, number>;
    };
    expect(added.pages.map((p) => p.address)).toEqual([
      "/privacy",
      "/terms-of-use",
      "/accessibility",
    ]);
    expect(added.versions).toEqual(Object.fromEntries(added.pages.map((p) => [p.id, 0])));
    expect(added.pages[0]?.blueprint).toBeTruthy();
    await next();

    // Who works here: a role on the new site for someone already here.
    expect(await screen.findByRole("heading", { name: "Who works here?" })).toBeTruthy();
    fireEvent.change(await screen.findByRole("combobox", { name: "Person" }), {
      target: { value: PERSON },
    });
    fireEvent.change(screen.getByRole("combobox", { name: "Role" }), {
      target: { value: "cataloger" },
    });
    fireEvent.click(screen.getByRole("button", { name: "Give the role" }));
    expect(await screen.findByText("Bea Invented is now Cataloger on this site.")).toBeTruthy();
    expect(sent.find((r) => r.path === `/api/people/${PERSON}/roles`)?.body).toEqual({
      role: "cataloger",
      siteId: NEW_SITE,
      scope: null,
    });
    await next();

    // Check and open.
    expect(await screen.findByRole("heading", { name: "Check and open" })).toBeTruthy();
    expect(screen.getByRole("link", { name: "Catalog your first item" }).getAttribute("href")).toBe(
      `/sites/${NEW_SITE}/wizards/add-item`,
    );
    await waitFor(() => {
      expect(screen.getByRole("link", { name: "View public site" }).getAttribute("href")).toBe(
        "https://example.org/library/",
      );
    });
    expect(screen.getByRole("link", { name: /Site Design/ }).getAttribute("href")).toBe(
      `/sites/${NEW_SITE}/design`,
    );
  });

  it("says plainly when the server refuses the site, and stays on the step", async () => {
    server({
      "POST /api/sites": [
        400,
        {
          error: "invalid_request",
          issues: [
            { path: ["publicPath"], code: "path_name_taken", message: "That name is in use." },
          ],
        },
      ],
    });
    renderAt("/settings/site-setup");
    await next();
    fireEvent.change(await screen.findByRole("textbox", { name: /Site name/ }), {
      target: { value: "Invented Library" },
    });
    fireEvent.click(screen.getByRole("button", { name: "Make the site" }));
    expect(await screen.findByRole("alert")).toBeTruthy();
    expect(screen.getByRole("heading", { name: "Its name and public address" })).toBeTruthy();
  });

  it("is for system managers only", async () => {
    server({}, false);
    renderAt("/settings/site-setup");
    expect(await screen.findByText(/Only system managers/)).toBeTruthy();
    expect(screen.queryByRole("heading", { name: "What kind of site is it?" })).toBeNull();
  });
});

describe("Set up this site step by step (a site's managers)", () => {
  it("is linked from Site settings and offers only the site's own steps", async () => {
    server({ "GET /api/me": [200, { ...me([A1, NEW]), systemAdmin: false }] }, false);
    renderAt(`/sites/${NEW_SITE}/settings`);
    const link = await screen.findByRole("link", { name: "Set up this site step by step" });
    expect(link.getAttribute("href")).toBe(`/sites/${NEW_SITE}/setup`);
    cleanup();
    const sent = server({ "GET /api/me": [200, { ...me([A1, NEW]), systemAdmin: false }] }, false);
    renderAt(`/sites/${NEW_SITE}/setup`);
    expect(
      await screen.findByRole("heading", { name: "Set up “Invented Library” step by step" }),
    ).toBeTruthy();
    expect(screen.getByRole("heading", { name: "Rights and publishing" })).toBeTruthy();
    expect(screen.getByText("Step 1 of 6")).toBeTruthy();
    // The approval step is the organization's: not offered.
    expect(screen.queryByRole("checkbox", { name: /reviewed before/ })).toBeNull();
    expect(await screen.findByRole("heading", { name: "Rights choices" })).toBeTruthy();
    expect(sent.some((r) => r.path === "/api/sites/public-paths")).toBe(false);
  });

  it("says what was saved even after another choice is looked at (S-1534)", async () => {
    server({ "GET /api/me": [200, { ...me([A1, NEW]), systemAdmin: false }] }, false);
    renderAt(`/sites/${NEW_SITE}/setup`);
    await screen.findByRole("heading", { name: "Rights and publishing" });
    await next();
    await waitFor(() => {
      expect(
        screen.getByRole("button", { name: "Keep this choice" }).hasAttribute("disabled"),
      ).toBe(false);
    });
    fireEvent.click(screen.getByRole("button", { name: "Keep this choice" }));
    expect(await screen.findByText("Who can see it: Staff only for now.")).toBeTruthy();
    fireEvent.click(screen.getByRole("radio", { name: /password/i }));
    expect(screen.queryByText("Who can see it: Staff only for now.")).toBeNull();
    for (let i = 0; i < 4; i += 1) await next();
    expect(await screen.findByRole("heading", { name: "Check and open" })).toBeTruthy();
    expect(screen.getByText("Who can see it: Staff only for now.")).toBeTruthy();
  });

  it("starts afresh for another site, carrying nothing over (S-1534)", async () => {
    server(
      {
        "GET /api/me": [200, { ...me([A1, NEW]), systemAdmin: false }],
        [`GET /api/sites/${SITE_1}/public-access`]: [
          200,
          { access: "open", version: 1, passwordSet: false },
        ],
      },
      false,
    );
    const { router } = renderAt(`/sites/${SITE_1}/setup`);
    await screen.findByRole("heading", { name: /Invented archive site/ });
    await act(() => router.navigate(`/sites/${NEW_SITE}/setup`));
    await screen.findByRole("heading", { name: /Invented Library/ });
    await next();
    expect(screen.getByText("Step 2 of 6")).toBeTruthy();
    // Back to the first, already read: its own first step.
    await act(() => router.navigate(`/sites/${SITE_1}/setup`));
    await screen.findByRole("heading", { name: /Invented archive site/ });
    expect(screen.getByText("Step 1 of 6")).toBeTruthy();
  });

  it("waits for the site's own look before another can be put live (S-1534)", async () => {
    const sent = server(
      {
        "GET /api/me": [200, { ...me([A1, NEW]), systemAdmin: false }],
        [`GET /api/sites/${NEW_SITE}/theme`]: [400, { error: "invalid" }],
      },
      false,
    );
    renderAt(`/sites/${NEW_SITE}/setup`);
    await screen.findByRole("heading", { name: "Rights and publishing" });
    await next();
    await next();
    fireEvent.click(await screen.findByRole("radio", { name: /Reading Room/ }));
    fireEvent.click(screen.getByRole("button", { name: "Use this theme" }));
    await new Promise((resolve) => setTimeout(resolve, 50));
    expect(sent.some((r) => r.path.endsWith("/design/theme"))).toBe(false);
  });

  it("says so to someone who can't manage the site", async () => {
    server(
      {
        "GET /api/me": [200, { ...me([A1, NEW]), systemAdmin: false }],
        [`GET /api/sites/${NEW_SITE}/public-access`]: [404, { error: "not_found" }],
      },
      false,
    );
    renderAt(`/sites/${NEW_SITE}/setup`);
    expect(await screen.findByText(/Only this site's managers/)).toBeTruthy();
  });
});
