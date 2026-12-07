// @vitest-environment jsdom
// The admin's own "page not found" (S-198): an address that looks like a
// site's name tells a system manager which site and whether it has a public
// address; nobody else is told about sites; Site settings and Site Design
// say plainly when the site has no public address.
import { cleanup, screen } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";
import { ORG_A, SITE_1, SITE_2, fakeServer, me, renderAt } from "../testing.fixtures";
import { firstSegment, sitesLike } from "./NotFound";

afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
});

const SITES = [
  {
    siteId: SITE_1,
    organizationId: ORG_A,
    siteName: "Invented Archives",
    organizationName: "Invented Society",
    publicOrigin: "https://oculus.example.org/archives",
  },
  {
    siteId: SITE_2,
    organizationId: ORG_A,
    siteName: "Invented Public Library",
    organizationName: "Invented Society",
    publicOrigin: null,
  },
];

describe("an address that isn't a page (S-198)", () => {
  it("reads only a plain first segment", () => {
    expect(firstSegment("/library/")).toBe("library");
    expect(firstSegment("/Library/items/1")).toBe("library");
    expect(firstSegment("/")).toBeUndefined();
    expect(firstSegment("/%E0%A4%A/")).toBeUndefined();
    expect(firstSegment("/a b/")).toBeUndefined();
    expect(sitesLike("library", SITES).map((s) => s.siteId)).toEqual([SITE_2]);
    expect(sitesLike("invented-public-library", SITES).map((s) => s.siteId)).toEqual([SITE_2]);
    expect(sitesLike("lib", SITES)).toEqual([]);
  });

  it("tells a system manager the site it looks like has no public address yet", async () => {
    fakeServer({ "GET /api/me": [200, { ...me(SITES), sites: SITES, systemAdmin: true }] });
    renderAt("/library/");
    expect(await screen.findByRole("heading", { name: "There's no page here" })).toBeTruthy();
    expect(screen.getByText(/\/library\/ isn't any site's public address/)).toBeTruthy();
    expect(
      screen.getByText("Invented Public Library: This site has no public address yet."),
    ).toBeTruthy();
    expect(screen.getByRole("link", { name: "System settings › Sites" })).toBeTruthy();
  });

  it("tells anyone else only that there's no page", async () => {
    fakeServer({ "GET /api/me": [200, { ...me(SITES), sites: SITES }] });
    renderAt("/library/");
    expect(await screen.findByRole("heading", { name: "There's no page here" })).toBeTruthy();
    expect(screen.queryByText(/isn't any site's public address/)).toBeNull();
  });

  it("says so in Site settings and Site Design", async () => {
    fakeServer({
      "GET /api/me": [200, { ...me(SITES), sites: SITES, systemAdmin: true }],
      [`GET /api/sites/${SITE_2}/public-access`]: [
        200,
        { access: "open", version: 0, passwordSet: false, effective: "open" },
      ],
    });
    renderAt(`/sites/${SITE_2}/settings`);
    expect(await screen.findByText("This site has no public address yet.")).toBeTruthy();
    expect(screen.getByText(/Visitors can't see its pages until it has one/)).toBeTruthy();
    cleanup();
    fakeServer({ "GET /api/me": [200, { ...me(SITES), sites: SITES }] });
    renderAt(`/sites/${SITE_2}/design/themes`);
    expect(await screen.findByText(/Ask a system manager to give it one/)).toBeTruthy();
  });

  it("says nothing of the kind for a site with an address", async () => {
    fakeServer({ "GET /api/me": [200, { ...me(SITES), sites: SITES, systemAdmin: true }] });
    renderAt(`/sites/${SITE_1}/settings`);
    expect(await screen.findByRole("heading", { name: /Site settings/ })).toBeTruthy();
    expect(screen.queryByText(/Visitors can't see its pages/)).toBeNull();
  });
});
