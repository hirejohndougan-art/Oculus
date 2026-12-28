// @vitest-environment jsdom
// Design's thin line, "Changes not live yet" and Start here (S-2800): each
// change on its own row, looked at or undone by itself after a question; a
// change someone else made meanwhile is read again; a date set there; and a
// picture of the site whose parts lead to their screens. Every name is invented.
import { cleanup, screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { afterEach, describe, expect, it, vi } from "vitest";
import {
  fakeServer,
  me,
  ORG_A,
  renderAt,
  SITE_1,
  type Reply,
  type Sent,
} from "../testing.fixtures";
import { headerFooterChange, menusChange, themeChange, waitingOf } from "./waitingChanges";
import { pagesStore } from "./pages.fixtures";
import type { SiteThemeView } from "./types";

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
const DESIGN = `/sites/${SITE_1}/design`;
const API = `/api/sites/${SITE_1}`;
const COLORS = {
  headerBackground: "#123456",
  headerText: "#ffffff",
  headerTitle: "#ffffff",
  accent: "#f0792d",
  highlight: 'red" onload="x',
  footerBackground: "#222222",
  footerText: "#ffffff",
};
const LOOK = {
  themeKey: "reading-room",
  adjustments: {},
  version: 1,
  effective: { colors: COLORS, fonts: { heading: "roboto", body: "open-sans", mono: "x" } },
  warnings: [],
} as unknown as SiteThemeView;
const AT = "2026-12-27T22:10:00.000Z";
const page = (n: number, title: string, more: object = {}) => ({
  id: `6a2f4c1e-3b5d-4e7f-8a9b-0c1d2e3f4a5${String(n)}`,
  title,
  address: `/${title.toLowerCase()}`,
  blocks: [],
  ...more,
});
const ABOUT = page(1, "About");
const VISIT = page(2, "Visit");
const PRIVACY = page(3, "Notice", { draft: true });
const HEADER = { header: { blocks: [] }, footer: { blocks: [] } };
const MENUS = {
  main: [{ label: "Home", link: { type: "home" } }],
  footer: [{ label: "Write to us", link: { type: "home" } }],
};
const PAGES_DRAFT = {
  version: 4,
  basedOn: 1,
  changedAt: AT,
  waiting: 1,
  changed: 1,
  listed: false,
  nothing: false,
};

function open(
  path: string,
  draft: () => object,
  routes: Record<string, Reply | ((s: Sent) => Reply)> = {},
) {
  const store = pagesStore(
    SITE_1,
    { pages: [ABOUT, VISIT] },
    { pages: [{ ...ABOUT, title: "Our story" }, VISIT, PRIVACY] },
  );
  const sent = fakeServer({
    "GET /api/me": [200, me([A1])],
    "GET /api/working-site": [200, { createKinds: ["object"], review: false, design: true }],
    ...store.routes,
    [`GET ${API}/theme`]: [200, { settings: LOOK }],
    [`GET ${API}/header-footer`]: [200, { headerFooter: HEADER, version: 1 }],
    [`GET ${API}/menus`]: [200, { menus: MENUS, version: 1 }],
    [`GET ${API}/media`]: [200, { media: [] }],
    [`GET ${API}/broken-links`]: [200, { links: [], more: false, readAt: AT, checking: false }],
    [`GET ${API}/publish-date`]: [
      200,
      { timeZone: "America/Chicago", now: "2026-12-28T03:00", date: null },
    ],
    [`GET ${API}/design`]: () => [200, { draft: { theme: null, ...draft() } }],
    ...routes,
  });
  renderAt(`${DESIGN}/${path}`);
  return sent;
}
const rowOf = async (name: string) => {
  const row = (await screen.findByText(name, { selector: "strong" })).closest("li");
  if (row === null) throw new Error(`No row for ${name}`);
  return within(row);
};

describe("Changes not live yet (S-2800)", () => {
  const footer = { ...HEADER, footer: { blocks: [{ type: "heading", level: 2, text: "New" }] } };

  it("lists each change with what it is, where to look at it, and undoes one by itself", async () => {
    let pages: object | null = PAGES_DRAFT;
    let header: object | null = { headerFooter: footer, version: 2, basedOn: 1, changedAt: AT };
    const sent = open("changes", () => ({ pages, headerFooter: header }), {
      [`DELETE ${API}/design/draft?undo=header_footer`]: () => {
        header = null;
        return [200, { discarded: ["header_footer"] }];
      },
      [`DELETE ${API}/design/draft?undo=${PRIVACY.id}`]: () => {
        pages = { ...PAGES_DRAFT, version: 5, waiting: 0 };
        return [200, { discarded: ["pages"] }];
      },
    });
    expect(await screen.findByRole("heading", { level: 1 })).toHaveProperty(
      "textContent",
      "Changes not live yet",
    );
    expect(await screen.findByText("3 changes not live yet")).toBeTruthy();
    const foot = await rowOf("Header and footer");
    expect(await foot.findByText(/^Changed: the footer\. /)).toBeTruthy();
    expect(
      foot.getByRole("link", { name: "Look at it: Header and footer" }).getAttribute("href"),
    ).toBe(`${DESIGN}/headers-footers`);
    const story = await rowOf("Our story");
    expect(story.getByRole("link", { name: "Look at it: Our story" }).getAttribute("href")).toBe(
      `${DESIGN}/pages/${ABOUT.id}`,
    );
    const notice = await rowOf("Notice");
    expect(notice.getByText("A page that is still a draft. It stays private.")).toBeTruthy();

    // Asked first, and left alone when they'd rather keep it.
    await userEvent.click(foot.getByRole("button", { name: "Undo it: Header and footer" }));
    expect(foot.getByText(/Undo this change\?/)).toBeTruthy();
    expect(document.activeElement).toBe(foot.getByRole("button", { name: "Keep it" }));
    await userEvent.click(foot.getByRole("button", { name: "Keep it" }));
    expect(sent.some((s) => s.method === "DELETE")).toBe(false);
    await userEvent.click(foot.getByRole("button", { name: "Undo it: Header and footer" }));
    await userEvent.click(foot.getByRole("button", { name: "Undo it" }));
    expect(await screen.findByText(/^Undone\./)).toBeTruthy();
    expect(await screen.findByText("2 changes not live yet")).toBeTruthy();
    expect(screen.queryByText("Header and footer", { selector: "strong" })).toBeNull();
    const [first] = sent.filter((s) => s.method === "DELETE");
    // Only what this person saw is undone (S-413).
    expect(first?.headers["if-match"]).toBe('"d-header_footer.2-pages.4"');

    // One visitors never saw is deleted, and it says so.
    await userEvent.click((await rowOf("Notice")).getByRole("button", { name: "Undo it: Notice" }));
    expect(screen.getByText(/undoing it deletes it/)).toBeTruthy();
    await userEvent.click(screen.getByRole("button", { name: "Delete it" }));
    expect(await screen.findByText("1 change not live yet")).toBeTruthy();
  });

  it("reads what is there now when someone changed it meanwhile", async () => {
    let version = 2;
    const sent = open(
      "changes",
      () => ({ menus: { menus: MENUS, version, basedOn: 1, changedAt: AT } }),
      {
        [`DELETE ${API}/design/draft?undo=menus`]: () => {
          version = 3;
          return [
            409,
            {
              error: "version_conflict",
              issues: [
                { path: ["draft"], code: "version_conflict", message: "Someone changed it." },
              ],
            },
          ];
        },
      },
    );
    await userEvent.click(await screen.findByRole("button", { name: "Undo it: Menus" }));
    await userEvent.click(screen.getByRole("button", { name: "Undo it" }));
    expect(await screen.findByRole("alert")).toBeTruthy();
    await userEvent.click(screen.getByRole("button", { name: "Undo it" }));
    await waitFor(() => {
      expect(sent.filter((s) => s.method === "DELETE").map((s) => s.headers["if-match"])).toEqual([
        '"d-menus.2"',
        '"d-menus.3"',
      ]);
    });
  });

  it("sets a day and time for them to go live, which the line then says everywhere", async () => {
    let date: object | null = null;
    const answer = () => ({ timeZone: "America/Chicago", now: "2026-12-28T03:00", date });
    const sent = open("changes", () => ({ pages: PAGES_DRAFT }), {
      [`GET ${API}/publish-date`]: () => [200, answer()],
      [`PUT ${API}/publish-date`]: (s) => {
        const { at } = s.body as { at: string };
        date = { state: "waiting", local: at, by: "Invented Person", changedSince: false };
        return [200, answer()];
      },
    });
    const day = await screen.findByLabelText<HTMLInputElement>("Date");
    expect([day.value, screen.getByLabelText<HTMLInputElement>("Time").value]).toEqual([
      "2026-12-29",
      "09:00",
    ]);
    await userEvent.click(screen.getByRole("button", { name: "Set the date" }));
    expect(sent.find((s) => s.method === "PUT")?.body).toEqual({ at: "2026-12-29T09:00" });
    await userEvent.click(screen.getByRole("link", { name: "Start here" }));
    expect(
      await screen.findByText(/published by itself on December 29, 2026.* Set by Invented Person/),
    ).toBeTruthy();
  });

  it("says that everything is live, with nothing to publish or undo", async () => {
    open("changes", () => ({}));
    expect(await screen.findByText("Everything is live")).toBeTruthy();
    expect(screen.queryByRole("button", { name: /Publish|Undo/ })).toBeNull();
    expect(screen.queryByRole("link", { name: "See them" })).toBeNull();
  });
});

describe("Start here (S-2800)", () => {
  it("is a picture of the site whose parts lead to their screens", async () => {
    const picture = { kind: "image", mediaId: "m1", decorative: true };
    open("start", () => ({ menus: { menus: MENUS, version: 1, basedOn: 0, changedAt: AT } }), {
      [`GET ${API}/header-footer`]: [
        200,
        { headerFooter: { ...HEADER, header: { blocks: [], picture } }, version: 1 },
      ],
      [`GET ${API}/broken-links`]: [
        200,
        {
          links: [
            {
              kind: "url",
              target: "https://example.org/x",
              label: "",
              place: "menu/main",
              problem: "not_found",
              since: null,
            },
          ],
          more: false,
          readAt: AT,
          checking: false,
        },
      ],
    });
    const to = async (name: string | RegExp) =>
      (await screen.findByRole("link", { name })).getAttribute("href");
    expect(await to("Header")).toBe(`${DESIGN}/headers-footers`);
    expect(await to("Menu")).toBe(`${DESIGN}/menus`);
    expect(await to("Words and pages")).toBe(`${DESIGN}/pages`);
    expect(await to("Colors and fonts")).toBe(`${DESIGN}/theme-settings`);
    expect(await to("Footer")).toBe(`${DESIGN}/headers-footers`);
    expect(await to(/^1 broken link/)).toBe(`${DESIGN}/broken-links`);
    await waitFor(() => {
      expect(document.querySelector(`img[src="${API}/media/m1/content"]`)).not.toBeNull();
    });
    expect(await screen.findByText("Write to us")).toBeTruthy();
    expect(await screen.findByText("Our story")).toBeTruthy();
    // A colour that isn't #rrggbb is never written into the page (D-132).
    expect(document.body.innerHTML).not.toContain("onload");
  });
});

describe("what a change is", () => {
  it("counts parts once and pages one by one", () => {
    const theme = { settings: LOOK, basedOn: 1, changedAt: AT };
    expect(waitingOf({ theme: null })).toEqual({ count: 0, publishes: false });
    expect(waitingOf({ theme, pages: { ...PAGES_DRAFT, listed: true } })).toEqual({
      count: 4,
      publishes: true,
    });
    const drafts = { ...PAGES_DRAFT, changed: 0, waiting: 2, nothing: true };
    expect(waitingOf({ theme: null, pages: drafts })).toEqual({
      count: 2,
      publishes: false,
      onlyDrafts: 2,
    });
    expect(waitingOf({ theme, pages: drafts })).toEqual({ count: 3, publishes: true });
  });

  it("names what differs, whatever order it is kept in", () => {
    const now = (adjustments: object, themeKey = "reading-room") =>
      themeChange(
        { ...LOOK, themeKey, adjustments },
        {
          ...LOOK,
          adjustments: { colors: { text: "#111111", link: "#222222" } },
        },
      );
    expect(now({ colors: { link: "#222222", text: "#111111" } }).what).toBeUndefined();
    expect(now({ colors: {} })).toEqual({ what: "the colors", tab: "theme-settings" });
    expect(
      now({ colors: { link: "#222222", text: "#111111" }, layouts: { item: "wide" } }).tab,
    ).toBe("page-templates");
    expect(now({}, "plain")).toEqual({ what: "another theme and the colors", tab: "themes" });
    expect(
      menusChange({ main: [], footer: [], more: [] }, { main: [], footer: [] }),
    ).toBeUndefined();
    expect(headerFooterChange({ ...HEADER, notice: null }, HEADER as never)).toBeUndefined();
  });
});
