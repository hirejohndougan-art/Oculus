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

const open = (found: object, more: Parameters<typeof fakeServer>[0] = {}) => {
  const sent = fakeServer({
    "GET /api/me": [200, me([{ ...A1, publicOrigin: "https://archive.example.org" }])],
    "GET /api/working-site": [200, { createKinds: ["object"], review: false, design: true }],
    [`GET /api/sites/${SITE_1}/theme`]: [200, { settings: null }],
    [`GET /api/sites/${SITE_1}/design`]: [200, { draft: { theme: null } }],
    [`GET /api/sites/${SITE_1}/broken-links`]: [200, found],
    [`POST /api/sites/${SITE_1}/broken-links/check`]: [200, { ...found, checking: true }],
    ...more,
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
    expect(mend("Resources")).toBe(`/sites/${SITE_1}/design/pages/${PAGE}/builder`);
    expect(mend("the main menu")).toBe(`/sites/${SITE_1}/design/menus`);
    expect(mend("Item")).toBe(`/sites/${SITE_1}/design/pages/item/parts`);
    // An exhibit's own menus are in its workspace (S-1458).
    expect(mend("the menus and header of Saving the depot")).toBe(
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
    await userEvent.click(screen.getByRole("button", { name: "Check again now" }));
    expect(await screen.findByText(/A check is under way/)).toBeTruthy();
    expect(sent.some((s) => s.method === "POST" && s.path.endsWith("/check"))).toBe(true);
    cleanup();
    open({ links: [], more: false, readAt: null, checking: true });
    expect(await screen.findByText(/haven't been checked yet/)).toBeTruthy();
  });

  it("are pointed at a web address, or a page by its name, or taken off, in the draft", async () => {
    let links = LINKS.map((l) => ({ ...l }));
    const FIX = `/api/sites/${SITE_1}/broken-links/fix`;
    const found = () => ({ links, more: false, readAt: at.checkedAt, checking: false });
    const ABOUT = "1d2c3b4a-5e6f-4a7b-8c9d-0e1f2a3b4c5d";
    const refuse = { url: "no such page" };
    const sent = open(found(), {
      [`GET /api/sites/${SITE_1}/pages?kind=page&words=hours&state=live&limit=5`]: [
        200,
        {
          parts: [
            { id: ABOUT, kind: "page", name: "Hours & <b>visits</b>", address: "/hours" },
            { id: PAGE, kind: "page", name: "Old hours", address: "/old-hours" },
          ],
          total: 2,
          offset: 0,
        },
      ],
      [`GET /api/sites/${SITE_1}/pages?kind=page&words=no+such+page&state=live&limit=5`]: [
        200,
        { parts: [], total: 0, offset: 0 },
      ],
      [`POST ${FIX}`]: (s) => {
        const { place, to } = s.body as { place: string; to: unknown };
        if (JSON.stringify(to) === JSON.stringify(refuse)) {
          const issue = { path: ["to"], code: "invalid_link", message: "Give a whole address." };
          return [422, { error: "invalid", issues: [issue] }];
        }
        links = links.map((l) => (l.place === place ? { ...l, drafted: true } : l));
        return [200, found()];
      },
    });
    const user = userEvent.setup();
    const one = await screen.findByRole("group", { name: "Railroad page" });
    expect(within(one).getByRole("link", { name: "See it on the page" }).getAttribute("href")).toBe(
      "https://archive.example.org/resources",
    );
    const box = within(one).getByRole("textbox", { name: /Point it somewhere else/ });
    // A name that is no page's: said, and refused with the reason.
    await user.type(box, "no such page");
    expect(await within(one).findByText("No page by that name.")).toBeTruthy();
    await user.click(within(one).getByRole("button", { name: "Fix it" }));
    expect(await within(one).findByText("Give a whole address.")).toBeTruthy();
    await user.clear(box);
    await user.type(box, "hours");
    await user.click(await within(one).findByRole("button", { name: "Hours & <b>visits</b>" }));
    expect((box as HTMLInputElement).value).toBe("Hours & <b>visits</b>");
    await user.click(within(one).getByRole("button", { name: "Fix it" }));
    expect(await within(one).findByText(/Fixed in your changes/)).toBeTruthy();
    expect(within(one).queryByRole("button", { name: "Take the link off" })).toBeNull();

    const menu = screen.getByRole("group", { name: "A link with no words" });
    expect(within(menu).queryByRole("link", { name: "See it on the page" })).toBeNull();
    await user.click(within(menu).getByRole("button", { name: "Take the link off" }));
    expect(await within(menu).findByText(/Fixed in your changes/)).toBeTruthy();
    const last = screen.getByRole("group", { name: "Y" });
    await user.type(within(last).getByRole("textbox"), "https://new.example.org/y");
    await user.click(within(last).getByRole("button", { name: "Fix it" }));
    expect(await within(last).findByText(/Fixed in your changes/)).toBeTruthy();
    expect(sent.filter((s) => s.path === FIX).map((s) => s.body)).toEqual([
      { place: `page/${PAGE}`, kind: "url", target: LINKS[0]?.target, to: refuse },
      { place: `page/${PAGE}`, kind: "url", target: LINKS[0]?.target, to: { pageId: ABOUT } },
      { place: "menu/main", kind: "record", target: PAGE, to: null },
      {
        place: `exhibit/${PAGE}`,
        kind: "url",
        target: "https://example.org/y",
        to: { url: "https://new.example.org/y" },
      },
    ]);
    expect(screen.getByText("Every other link works.")).toBeTruthy();
  });
});
