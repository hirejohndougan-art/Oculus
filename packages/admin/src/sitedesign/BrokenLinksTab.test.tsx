// @vitest-environment jsdom
// Design › Broken links (T-209c): each link says where it is, where it goes
// and what is wrong, with a way to mend it; and a check can be asked for.
// Every address is invented.
import { cleanup, screen, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { afterEach, describe, expect, it, vi } from "vitest";
import { fakeServer, me, ORG_A, renderAt, SITE_1 } from "../testing.fixtures";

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
const PAGE = "6a2f4c1e-3b5d-4e7f-8a9b-0c1d2e3f4a5b";
const at = { since: "2026-12-20T10:00:00.000Z", checkedAt: "2026-12-21T10:00:00.000Z" };
const LINKS = [
  {
    ...at,
    kind: "url",
    target: "http://example.org/old-railroad-page",
    label: "Railroad page",
    place: `page/${PAGE}`,
    name: "Resources",
    address: "/resources",
    problem: "not_found",
  },
  {
    ...at,
    kind: "record",
    target: PAGE,
    label: "",
    place: "menu/main",
    problem: "not_public",
  },
  {
    ...at,
    kind: "url",
    target: "https://example.org/x",
    label: "<b>X</b>",
    place: "arranged/item",
    problem: "no_answer",
  },
  {
    ...at,
    kind: "url",
    target: "https://example.org/y",
    label: "Y",
    place: `exhibit/${PAGE}`,
    name: "Saving the depot",
    problem: "server_error",
  },
];

const open = (found: object) => {
  const sent = fakeServer({
    "GET /api/me": [200, me([A1])],
    "GET /api/working-site": [200, { createKinds: ["object"], review: false, design: true }],
    [`GET /api/sites/${SITE_1}/theme`]: [200, { settings: null }],
    [`GET /api/sites/${SITE_1}/design`]: [200, { draft: { theme: null } }],
    [`GET /api/sites/${SITE_1}/broken-links`]: [200, found],
    [`POST /api/sites/${SITE_1}/broken-links/check`]: [200, { ...found, checking: true }],
  });
  renderAt(`/sites/${SITE_1}/design/broken-links`);
  return sent;
};

describe("the broken links", () => {
  it("say which page and which link, and lead to where it is mended", async () => {
    open({ links: LINKS, more: false, readAt: at.checkedAt, checking: false });
    const list = await screen.findByRole("region", { name: "Broken links" });
    expect(within(list).getByText("http://example.org/old-railroad-page")).toBeTruthy();
    expect(within(list).getByText('The site answered "page not found" twice.')).toBeTruthy();
    const mend = (name: string) => within(list).getByRole("link", { name }).getAttribute("href");
    expect(mend("Fix in Resources")).toBe(`/sites/${SITE_1}/design/pages/${PAGE}/builder`);
    expect(mend("Fix in the main menu")).toBe(`/sites/${SITE_1}/design/menus`);
    expect(mend("Fix in Item")).toBe(`/sites/${SITE_1}/design/pages/item/parts`);
    // An exhibit's own menus are in its workspace (S-1458).
    expect(mend("Fix in the menus and header of Saving the depot")).toBe(
      `/sites/${SITE_1}/design/exhibits/${PAGE}/menus`,
    );
    // Words are text, and a record is never named here.
    expect(within(list).getByText("<b>X</b>")).toBeTruthy();
    expect(within(list).getByText("A link with no words")).toBeTruthy();
    expect(within(list).getByText("Goes to a record on this site")).toBeTruthy();
  });

  it("ask for another check, and say when there is nothing", async () => {
    const sent = open({ links: [], more: false, readAt: at.checkedAt, checking: false });
    expect(await screen.findByText("No broken links found.")).toBeTruthy();
    await userEvent.click(screen.getByRole("button", { name: "Check again" }));
    expect(await screen.findByText(/A check is under way/)).toBeTruthy();
    expect(sent.some((s) => s.method === "POST" && s.path.endsWith("/check"))).toBe(true);
    cleanup();
    open({ links: [], more: false, readAt: null, checking: true });
    expect(await screen.findByText(/haven't been checked yet/)).toBeTruthy();
  });
});
