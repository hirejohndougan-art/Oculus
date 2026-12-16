// @vitest-environment jsdom
// System settings › Sites › Set up a site step by step (T-190a, D-613): a
// system manager makes a site with guidance; every change goes through the
// ordinary routes. Everything is invented.
import { cleanup, fireEvent, screen, waitFor, within } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";
import { mayGoOn, suggestedProfiles } from "./SiteSetup";
import type { ProfileRow } from "./Profiles";
import { ORG_A, SITE_1, fakeServer, me, renderAt, type Reply } from "../testing.fixtures";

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
  return fakeServer({
    "GET /api/me": () => [200, { ...me(made ? [A1, NEW] : [A1]), systemAdmin }],
    "GET /api/people": [403, { error: "not_permitted" }],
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

describe("Set up a site step by step", () => {
  it("is offered on the Sites page, and its address selects the Sites tab", async () => {
    server();
    renderAt("/settings/sites");
    const link = await screen.findByRole("link", { name: "Set up a site step by step" });
    expect(link.getAttribute("href")).toBe("/settings/site-setup");
    cleanup();
    server();
    renderAt("/settings/site-setup");
    const nav = await screen.findByRole("navigation", { name: "System settings" });
    expect(within(nav).getByRole("tab", { name: "Sites" }).getAttribute("aria-selected")).toBe(
      "true",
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
    fireEvent.click(screen.getByRole("button", { name: "Add the ticked profiles" }));
    expect(await screen.findByText(/Added 1 template and 1 record type/)).toBeTruthy();
    expect(sent.find((r) => r.method === "POST" && r.path === "/api/profiles")?.body).toEqual({
      profiles: ["small-library"],
    });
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
    const put = sent.find((r) => r.method === "PUT");
    expect(put?.path).toBe(`/api/sites/${NEW_SITE}/public-access`);
    expect(put?.body).toEqual({ access: "restricted" });
    expect(put?.headers["if-none-match"] ?? put?.headers["If-None-Match"]).toBe("*");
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
