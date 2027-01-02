// @vitest-environment jsdom
// A site's Design (T-084a): the sidebar link only for those the server
// answers the site's theme settings to; the seven tabs; choosing a theme (the
// first save with If-None-Match: *, later ones with If-Match); colours and
// fonts saved as only the changed ones, a malformed colour caught before
// sending, the server's contrast refusal and warnings shown as text; the
// logo's description changed and the logo taken off. Every name is invented.
import { act, cleanup, fireEvent, screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { afterEach, describe, expect, it, vi } from "vitest";
import {
  fakeServer,
  me,
  ORG_A,
  renderAt,
  SITE_1,
  SITE_2,
  type Reply,
  type Sent,
} from "../testing.fixtures";
import { SECONDARY_MENU_ID } from "../../../core/src/site-menus";
import { HEADER_PICTURE_COLORS, HEADER_PICTURE_HEIGHTS } from "@oculus/core/site-checks";
import { BAND_COLORS, HEIGHTS } from "./HeaderPictureCard";
import { pagesStore, type WholePages } from "./pages.fixtures";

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

const COLORS = {
  page: "#e5e9ef",
  surface: "#ffffff",
  text: "#3a3a3a",
  heading: "#111111",
  muted: "#4a5056",
  accent: "#f0792d",
  onAccent: "#1a1a1a",
  highlight: "#fff7f0",
  link: "#1d4f73",
  border: "#d7dce2",
  inputBorder: "#8b939c",
  inputBackground: "#ffffff",
  headerBackground: "#3c3c3c",
  headerText: "#ffffff",
  headerTitle: "#ffffff",
  footerBackground: "#3c3c3c",
  footerText: "#ffffff",
  placeholderBackground: "#c9d0d8",
  placeholderText: "#3c434b",
};
const FONTS = { heading: "roboto", body: "open-sans", mono: "system-mono" };
const theme = (key: string, name: string) => ({
  theme: {
    key,
    name,
    version: "1.0.0",
    description: "An <b>invented</b> theme.",
    colors: COLORS,
    fonts: FONTS,
  },
  revision: 1,
  installedAt: "2026-11-30T10:00:00.000Z",
});
const THEMES = [theme("reading-room", "Reading Room"), theme("plain-access", "Plain Access")];
const VIEW = {
  themeKey: "reading-room",
  adjustments: {},
  version: 1,
  effective: { colors: COLORS, fonts: FONTS },
  warnings: [],
};
const DESIGN = `/sites/${SITE_1}/design`;

/** A block as the Pages tab sends it (only what these tests read). */
type PageBlockSent = Record<string, unknown>;

function server(routes: Record<string, Reply | ((s: Sent) => Reply)>) {
  return fakeServer({
    "GET /api/me": [200, me([A1])],
    "GET /api/working-site": [200, { createKinds: ["object"], review: false, design: true }],
    "GET /api/themes": [200, { themes: THEMES }],
    [`GET /api/sites/${SITE_1}/logo`]: [404, { error: "not_found" }],
    [`GET /api/sites/${SITE_1}/design`]: [200, { draft: { theme: null } }],
    ...routes,
  });
}

/** The pages' routes of a site with none. */
const NO_PAGES = pagesStore(SITE_1, {}).routes;

/** Design with these pages, live and in the draft; what was sent, and the pages as they are kept. */
function serverWith(
  live: WholePages,
  draft?: WholePages,
  routes: Record<string, Reply | ((s: Sent) => Reply)> = {},
) {
  const store = pagesStore(SITE_1, live, draft);
  const sent = server({
    [`GET /api/sites/${SITE_1}/theme`]: [200, { settings: VIEW }],
    ...store.routes,
    ...routes,
  });
  return { sent, store, put: () => sent.filter((x) => x.method === "PUT").at(-1)?.body };
}

/** Opens a page's name, address and settings, which are under its More (S-2840). */
async function settingsOf(page: HTMLElement) {
  const more = within(page).getByRole("button", { name: /^More for / });
  if (more.getAttribute("aria-expanded") !== "true") await userEvent.click(more);
  await userEvent.click(within(page).getByRole("button", { name: "Name, address and settings" }));
}
/** What is under a page's More. */
async function moreOf(page: HTMLElement) {
  await userEvent.click(within(page).getByRole("button", { name: /^More for / }));
  return within(page);
}

describe("who sees Design", () => {
  it("shows the link to the site's managers, and nothing to others", async () => {
    server({ [`GET /api/sites/${SITE_1}/theme`]: [200, { settings: null }] });
    renderAt(`/sites/${SITE_1}`);
    // On its own straight below the site selector (S-636).
    const nav = await screen.findByRole("navigation", { name: "Oculus" });
    expect(await within(nav).findByRole("link", { name: "Design" })).toBeTruthy();
    cleanup();
    server({
      "GET /api/working-site": [200, { createKinds: ["object"], review: false, design: false }],
      [`GET /api/sites/${SITE_1}/theme`]: [404, { error: "not_found" }],
    });
    renderAt(DESIGN + "/themes");
    expect(
      await screen.findByText(
        /Only this site's managers and system managers can change its design/,
      ),
    ).toBeTruthy();
    expect(screen.queryByRole("navigation", { name: "Design" })).toBeNull();
    const sidebar = screen.getByRole("navigation", { name: "Oculus" });
    expect(within(sidebar).queryByRole("link", { name: "Design", hidden: true })).toBeNull();
  });

  it("decides the sidebar's link from what the person may do, not from the theme loading (T-084a2b2)", async () => {
    // A manager whose theme settings fail to load still has the link.
    server({ [`GET /api/sites/${SITE_1}/theme`]: [500, { error: "internal_error" }] });
    renderAt(`/sites/${SITE_1}`);
    let nav = await screen.findByRole("navigation", { name: "Oculus" });
    expect(await within(nav).findByRole("link", { name: "Design" })).toBeTruthy();
    cleanup();
    // Someone without the right has no link, even though the theme would load.
    server({
      "GET /api/working-site": [200, { createKinds: ["object"], review: false, design: false }],
      [`GET /api/sites/${SITE_1}/theme`]: [200, { settings: null }],
    });
    renderAt(`/sites/${SITE_1}`);
    nav = await screen.findByRole("navigation", { name: "Oculus" });
    await screen.findByRole("heading", { level: 1 });
    expect(within(nav).queryByRole("link", { name: "Design", hidden: true })).toBeNull();
    cleanup();
    // An older server that doesn't say: no link.
    server({
      "GET /api/working-site": [200, { createKinds: ["object"], review: false }],
      [`GET /api/sites/${SITE_1}/theme`]: [200, { settings: null }],
    });
    renderAt(`/sites/${SITE_1}`);
    nav = await screen.findByRole("navigation", { name: "Oculus" });
    await screen.findByRole("heading", { level: 1 });
    expect(within(nav).queryByRole("link", { name: "Design", hidden: true })).toBeNull();
  });

  it("marks Design current on every design address, with no group opened for it (S-636)", async () => {
    server({
      [`GET /api/sites/${SITE_1}/theme`]: [200, { settings: null }],
      [`GET /api/sites/${SITE_1}/header-footer`]: [
        200,
        { headerFooter: { header: { blocks: [] }, footer: { blocks: [] } }, version: 0 },
      ],
    });
    renderAt(DESIGN + "/themes");
    const nav = await screen.findByRole("navigation", { name: "Oculus" });
    const link = await within(nav).findByRole("link", { name: "Design" });
    await waitFor(() => {
      expect(link.getAttribute("aria-current")).toBe("page");
    });
    // A design page is in none of the areas: none is marked as the current one.
    expect(nav.querySelector('[data-area] [aria-current="page"]')).toBeNull();
  });

  it("has its tabs", async () => {
    server({
      [`GET /api/sites/${SITE_1}/theme`]: [200, { settings: null }],
      [`GET /api/sites/${SITE_1}/header-footer`]: [
        200,
        { headerFooter: { header: { blocks: [] }, footer: { blocks: [] } }, version: 0 },
      ],
    });
    const { router } = renderAt(DESIGN);
    const tabs = await screen.findByRole("navigation", { name: "Design" });
    expect(
      within(tabs)
        .getAllByRole("link")
        .map((l) => l.textContent),
    ).toEqual([
      "Start here",
      "Theme",
      "Colors",
      "Header and footer",
      "Item pages",
      "Pages",
      "Menus",
      "Pictures",
      "News",
      "Events",
      "Google",
      "Broken links",
      "Old links",
    ]);
    await waitFor(() => {
      expect(router.state.location.pathname).toBe(`${DESIGN}/start`);
    });
    await userEvent.click(within(tabs).getByRole("link", { name: "Header and footer" }));
    expect(await screen.findByRole("heading", { name: "Headers and Footers" })).toBeTruthy();
  });
});

const DRAFT = (settings: object, version = 1) => ({
  settings: { ...VIEW, ...settings, version },
  basedOn: 1,
  changedAt: "2026-11-30T10:00:00.000Z",
});

describe("themes", () => {
  it("chooses a theme as a draft: the first time with If-None-Match, keeping no markup", async () => {
    let draft: unknown = null;
    const sent = server({
      [`GET /api/sites/${SITE_1}/theme`]: [200, { settings: null }],
      [`GET /api/sites/${SITE_1}/design`]: () => [200, { draft: { theme: draft } }],
      [`PUT /api/sites/${SITE_1}/design/theme`]: () => {
        draft = DRAFT({});
        return [200, { theme: draft }];
      },
      [`POST /api/sites/${SITE_1}/design/publish`]: () => {
        draft = null;
        return [200, { published: ["theme"] }];
      },
    });
    renderAt(`${DESIGN}/themes`);
    const apply = await screen.findByRole("button", { name: "Apply Reading Room" });
    // Each card shows a picture of the theme (John, 2026-12-07).
    const pictures = document.querySelectorAll<HTMLImageElement>('img[src^="/api/themes/"]');
    expect([...pictures].map((i) => i.getAttribute("src"))).toContain(
      "/api/themes/reading-room/preview.svg?v=1.0.0",
    );
    await userEvent.click(apply);
    expect(await screen.findByText("The public site now uses Reading Room.")).toBeTruthy();
    const put = sent.find((s) => s.method === "PUT");
    expect(put?.body).toEqual({ themeKey: "reading-room", adjustments: {} });
    expect(put?.headers["if-none-match"]).toBe("*");
    expect(put?.headers["x-oculus-csrf"]).toBe("f".repeat(43));
    // Saved, then put live at once: only the theme, nothing else waiting.
    const publish = sent.find((s) => s.method === "POST");
    expect(publish?.body).toEqual({ only: ["theme"] });
    // The theme's draft as saved (S-413, D-423): a draft changed since isn't published.
    expect(publish?.headers["if-match"]).toBe('"d-theme.1"');
    expect(screen.getAllByText(/An <b>invented<\/b> theme/).length).toBe(2);
    expect(document.querySelector("b")).toBeNull();
    expect(screen.queryByText(/not live yet/)).toBeNull();
  });

  it("shows the accessibility check's warnings before applying, and applies with them confirmed", async () => {
    let asked = 0;
    const sent = server({
      [`GET /api/sites/${SITE_1}/theme`]: [200, { settings: null }],
      [`GET /api/sites/${SITE_1}/design`]: [200, { draft: { theme: null } }],
      [`PUT /api/sites/${SITE_1}/design/theme`]: () => [200, { theme: DRAFT({}) }],
      [`POST /api/sites/${SITE_1}/design/publish`]: () => {
        asked += 1;
        return asked === 1
          ? [
              409,
              {
                error: "confirmation_required",
                issues: [
                  {
                    path: ["confirm", "link_text_vague", "menus/main/0"],
                    code: "needs_confirmation",
                    message: "A menu link says only “Click here”.",
                  },
                ],
              },
            ]
          : [200, { published: ["theme"] }];
      },
    });
    renderAt(`${DESIGN}/themes`);
    await userEvent.click(await screen.findByRole("button", { name: "Apply Reading Room" }));
    expect(await screen.findByText(/A menu link says only/)).toBeTruthy();
    await userEvent.click(screen.getByRole("button", { name: "Apply anyway" }));
    expect(await screen.findByText("The public site now uses Reading Room.")).toBeTruthy();
    const posts = sent.filter((s) => s.method === "POST");
    expect(posts[1]?.body).toEqual({
      only: ["theme"],
      confirm: [{ code: "link_text_vague", key: "menus/main/0" }],
    });
  });

  it("changes the draft's theme with If-Match on the draft's version, keeping the site's own colours", async () => {
    const draft = DRAFT({ adjustments: { colors: { accent: "#e0b341" } } }, 2);
    const sent = server({
      [`GET /api/sites/${SITE_1}/theme`]: [200, { settings: { ...VIEW, version: 4 } }],
      [`GET /api/sites/${SITE_1}/design`]: [200, { draft: { theme: draft } }],
      [`PUT /api/sites/${SITE_1}/design/theme`]: [
        200,
        {
          theme: {
            ...draft,
            settings: { ...draft.settings, themeKey: "plain-access", version: 3 },
          },
        },
      ],
      [`POST /api/sites/${SITE_1}/design/publish`]: [200, { published: ["theme"] }],
    });
    renderAt(`${DESIGN}/themes`);
    await userEvent.click(await screen.findByRole("button", { name: "Apply Plain Access" }));
    await screen.findByText("The public site now uses Plain Access.");
    const put = sent.find((s) => s.method === "PUT");
    expect(put?.body).toEqual({
      themeKey: "plain-access",
      adjustments: { colors: { accent: "#e0b341" } },
    });
    expect(put?.headers["if-match"]).toBe('"v2"');
  });
});

describe("a site whose chosen theme can't be read (T-084a2b2)", () => {
  it("shows the page with a way out: say so on the Themes tab and choose another theme", async () => {
    let draft: unknown = null;
    const sent = server({
      [`GET /api/sites/${SITE_1}/theme`]: [
        200,
        { settings: { unreadableTheme: true, themeKey: "gone-theme", version: 4 } },
      ],
      [`GET /api/sites/${SITE_1}/design`]: () => [200, { draft: { theme: draft } }],
      [`PUT /api/sites/${SITE_1}/design/theme`]: () => {
        draft = DRAFT({});
        return [200, { theme: draft }];
      },
      [`POST /api/sites/${SITE_1}/design/publish`]: [200, { published: ["theme"] }],
    });
    renderAt(`${DESIGN}/themes`);
    expect(await screen.findByText(/gone-theme/)).toBeTruthy();
    expect(screen.getByText(/is missing or can't be read now/)).toBeTruthy();
    // The tabs are there, and the other tabs don't fail.
    expect(screen.getByRole("navigation", { name: "Design" })).toBeTruthy();
    await userEvent.click(await screen.findByRole("button", { name: "Apply Plain Access" }));
    expect(await screen.findByText("The public site now uses Plain Access.")).toBeTruthy();
    const put = sent.find((s) => s.method === "PUT");
    expect(put?.body).toEqual({ themeKey: "plain-access", adjustments: {} });
  });
});

describe("publishing", () => {
  it("publishes the draft, and the bar goes", async () => {
    let draft: unknown = DRAFT({});
    const sent = server({
      [`GET /api/sites/${SITE_1}/theme`]: [200, { settings: VIEW }],
      [`GET /api/sites/${SITE_1}/design`]: () => [200, { draft: { theme: draft } }],
      [`POST /api/sites/${SITE_1}/design/publish`]: () => {
        draft = null;
        return [200, { published: ["theme"] }];
      },
    });
    renderAt(`${DESIGN}/themes`);
    await userEvent.click(await screen.findByRole("button", { name: "Publish" }));
    expect(
      await screen.findByText(/Published. The public site shows your changes now./),
    ).toBeTruthy();
    expect(screen.queryByText(/not live yet/)).toBeNull();
    const post = sent.find((s) => s.method === "POST");
    expect(post?.body).toEqual({});
    expect(post?.headers["x-oculus-csrf"]).toBe("f".repeat(43));
  });

  it("says why a publish was refused, and discards only after asking", async () => {
    const drafted = 4;
    let draft: unknown = DRAFT({}, drafted);
    const sent = server({
      [`GET /api/sites/${SITE_1}/theme`]: [200, { settings: VIEW }],
      [`GET /api/sites/${SITE_1}/design`]: () => [200, { draft: { theme: draft } }],
      [`POST /api/sites/${SITE_1}/design/publish`]: [
        422,
        {
          error: "invalid",
          issues: [
            {
              path: ["theme"],
              code: "published_changed",
              message: "The site's live theme settings were changed since this draft was started.",
            },
          ],
        },
      ],
      [`DELETE /api/sites/${SITE_1}/design/draft`]: () => {
        draft = null;
        return [200, { discarded: ["theme"] }];
      },
    });
    const user = userEvent.setup();
    renderAt(`${DESIGN}/themes`);
    await user.click(await screen.findByRole("button", { name: "Publish" }));
    expect(await screen.findByText(/were changed since this draft was started/)).toBeTruthy();
    await user.click(screen.getByRole("link", { name: "See them" }));
    await user.click(await screen.findByRole("button", { name: "Undo all of them" }));
    expect(sent.some((s) => s.method === "DELETE")).toBe(false);
    // The way back has the focus, and the question is asked before anything goes.
    expect(document.activeElement).toBe(screen.getByRole("button", { name: "Keep it" }));
    await user.click(screen.getByRole("button", { name: "Undo all of them" }));
    expect(await screen.findByText(/All of them are undone/)).toBeTruthy();
    expect(sent.some((s) => s.method === "DELETE")).toBe(true);
    // Both took the drafts' tag as this editor saw them (S-413, D-423).
    const tags = sent
      .filter((s) => s.method === "DELETE" || s.method === "POST")
      .map((s) => s.headers["if-match"]);
    expect(new Set(tags)).toEqual(new Set([`"d-theme.${String(drafted)}"`]));
  });

  it("shows the accessibility check's warnings and publishes anyway only when asked (T-083)", async () => {
    let draft: unknown = DRAFT({});
    const warning = {
      path: ["confirm", "link_text_vague", "menus/main/0"],
      code: "needs_confirmation",
      message: 'Main menu, link 1 ("Click here"): the label doesn\'t say where the link goes.',
    };
    const sent = server({
      [`GET /api/sites/${SITE_1}/theme`]: [200, { settings: VIEW }],
      [`GET /api/sites/${SITE_1}/design`]: () => [200, { draft: { theme: draft } }],
      [`POST /api/sites/${SITE_1}/design/publish`]: (s) => {
        const body = s.body as { confirm?: unknown };
        if (body.confirm === undefined) {
          return [409, { error: "confirmation_required", issues: [warning] }];
        }
        draft = null;
        return [200, { published: ["menus"] }];
      },
    });
    const user = userEvent.setup();
    renderAt(`${DESIGN}/themes`);
    await user.click(await screen.findByRole("button", { name: "Publish" }));
    const alert = await screen.findByRole("alert");
    expect(alert.textContent).toContain("the label doesn't say where the link goes");
    expect(alert.textContent).toContain("Check them before you publish");
    // Going back publishes nothing.
    await user.click(screen.getByRole("button", { name: "Go back and fix them" }));
    expect(screen.queryByRole("button", { name: "Publish anyway" })).toBeNull();
    expect(sent.filter((s) => s.method === "POST")).toHaveLength(1);
    await user.click(screen.getByRole("button", { name: "Publish" }));
    await user.click(await screen.findByRole("button", { name: "Publish anyway" }));
    expect(
      await screen.findByText(/Published. The public site shows your changes now./),
    ).toBeTruthy();
    const posts = sent.filter((s) => s.method === "POST");
    expect(posts.map((p) => p.body)).toEqual([
      {},
      {},
      { confirm: [{ code: "link_text_vague", key: "menus/main/0" }] },
    ]);
  });

  it("says which blanks visitors would see, with a link to each place (S-3740)", async () => {
    const page = "0190a000-0000-7000-8000-0000000000aa";
    const blank = (key: string, message: string) => ({
      path: ["confirm", "blank_left", key],
      code: "needs_confirmation",
      message,
    });
    server({
      [`GET /api/sites/${SITE_1}/theme`]: [200, { settings: VIEW }],
      [`GET /api/sites/${SITE_1}/design`]: () => [200, { draft: { theme: DRAFT({}) } }],
      [`POST /api/sites/${SITE_1}/design/publish`]: [
        409,
        {
          error: "confirmation_required",
          issues: [
            blank(`pages/${page}/blanks`, 'Page "About" still has a blank: [Phone number]'),
            blank("headerFooter/footer/blanks", "Footer still has a blank: [Email address]"),
          ],
        },
      ],
    });
    const user = userEvent.setup();
    renderAt(`${DESIGN}/themes`);
    await user.click(await screen.findByRole("button", { name: "Publish" }));
    const alert = await screen.findByRole("alert");
    expect(alert.textContent).toContain("visitors will see the words in square brackets");
    expect(alert.textContent).not.toContain("accessibility check");
    expect(alert.textContent).toContain("[Phone number]");
    expect(screen.getByRole("link", { name: "Open this page" }).getAttribute("href")).toBe(
      `${DESIGN}/pages/${page}`,
    );
    expect(
      screen.getByRole("link", { name: "Open the header and footer" }).getAttribute("href"),
    ).toBe(`${DESIGN}/headers-footers`);
    expect(screen.getByRole("button", { name: "Publish anyway" })).toBeTruthy();
  });

  it("lists serious problems as things to fix, with no way to publish past them (T-083)", async () => {
    const draft: unknown = DRAFT({});
    const sent = server({
      [`GET /api/sites/${SITE_1}/theme`]: [200, { settings: VIEW }],
      [`GET /api/sites/${SITE_1}/design`]: () => [200, { draft: { theme: draft } }],
      [`POST /api/sites/${SITE_1}/design/publish`]: [
        422,
        {
          error: "invalid",
          issues: [
            {
              path: ["pages", 0, "blocks", 1, "description"],
              code: "image_description_unhelpful",
              message: 'Page "About", block 2: the image\'s text description is a file name.',
            },
          ],
        },
      ],
    });
    const user = userEvent.setup();
    renderAt(`${DESIGN}/themes`);
    await user.click(await screen.findByRole("button", { name: "Publish" }));
    expect(await screen.findByText(/text description is a file name/)).toBeTruthy();
    expect(screen.queryByRole("button", { name: "Publish anyway" })).toBeNull();
    expect(sent.filter((s) => s.method === "POST")).toHaveLength(1);
  });
});

/** Opens every color and font on Colors: the six main ones come first (S-2830). */
const everyColor = async () => {
  await userEvent.click(await screen.findByRole("button", { name: "Show every color and font" }));
};

describe("theme settings", () => {
  it("asks for a theme first", async () => {
    server({ [`GET /api/sites/${SITE_1}/theme`]: [200, { settings: null }] });
    renderAt(`${DESIGN}/theme-settings`);
    expect(await screen.findByText(/Choose a theme on the Theme tab first/)).toBeTruthy();
  });

  it("sends only the changed colors and fonts, and catches a malformed colour first", async () => {
    const sent = server({
      [`GET /api/sites/${SITE_1}/theme`]: [200, { settings: VIEW }],
      [`PUT /api/sites/${SITE_1}/design/theme`]: (s) => [
        200,
        {
          theme: DRAFT(
            {
              adjustments: (s.body as { adjustments: object }).adjustments,
              warnings: [{ foreground: "link", background: "surface", ratio: 4.61, minimum: 4.5 }],
            },
            1,
          ),
        },
      ],
    });
    const user = userEvent.setup();
    renderAt(`${DESIGN}/theme-settings`);
    await everyColor();
    const link = await screen.findByRole("textbox", { name: "Links" });
    await user.type(link, "blue");
    await user.click(screen.getByRole("button", { name: "Save colors and fonts" }));
    expect(await screen.findByText(/Write it as # and six digits/)).toBeTruthy();
    expect(sent.some((s) => s.method === "PUT")).toBe(false);
    await user.clear(link);
    await user.type(link, "#2A5F8A");
    await user.click(screen.getByRole("button", { name: "Save colors and fonts" }));
    expect(await screen.findByText("Colors and fonts saved.")).toBeTruthy();
    const put = sent.find((s) => s.method === "PUT");
    expect(put?.body).toEqual({
      themeKey: "reading-room",
      adjustments: { colors: { link: "#2a5f8a" } },
    });
    expect(put?.headers["if-none-match"]).toBe("*");
    expect(await screen.findByText(/Links on Card and panel background: 4.61 to 1/)).toBeTruthy();
  });

  it("shows the server's contrast refusal as text", async () => {
    server({
      [`GET /api/sites/${SITE_1}/theme`]: [200, { settings: VIEW }],
      [`PUT /api/sites/${SITE_1}/design/theme`]: [
        422,
        {
          error: "invalid",
          issues: [
            {
              path: ["adjustments", "colors"],
              code: "low_contrast",
              message: '"text" on "page" has a contrast of 1.20:1; it needs at least 4.5:1.',
            },
          ],
        },
      ],
    });
    const user = userEvent.setup();
    renderAt(`${DESIGN}/theme-settings`);
    await everyColor();
    await user.type(await screen.findByRole("textbox", { name: "Body text" }), "#eeeeee");
    await user.click(screen.getByRole("button", { name: "Save colors and fonts" }));
    expect(await screen.findByText(/has a contrast of 1.20:1/)).toBeTruthy();
  });

  it("puts each contrast refusal on its colour's field, in the fields' words (T-084a2a)", async () => {
    server({
      [`GET /api/sites/${SITE_1}/theme`]: [200, { settings: VIEW }],
      // Saves go to the draft since T-084b.
      [`PUT /api/sites/${SITE_1}/design/theme`]: [
        422,
        {
          error: "invalid",
          issues: [
            {
              path: ["adjustments", "colors", "text"],
              code: "low_contrast",
              message:
                '"text" (#eeeeee) on "page" (#ffffff) has a contrast of 1.16:1; it needs at least 4.5:1 to be readable (WCAG 2.2 AA).',
            },
            {
              path: ["adjustments", "colors", "text"],
              code: "low_contrast",
              message:
                '"text" (#eeeeee) on "surface" (#fafafa) has a contrast of 1.11:1; it needs at least 4.5:1 to be readable (WCAG 2.2 AA).',
            },
          ],
        },
      ],
    });
    const user = userEvent.setup();
    renderAt(`${DESIGN}/theme-settings`);
    await everyColor();
    const text = await screen.findByRole("textbox", { name: "Body text" });
    await user.type(text, "#eeeeee");
    await user.click(screen.getByRole("button", { name: "Save colors and fonts" }));
    expect(await screen.findByText(/Some colors are too low in contrast/)).toBeTruthy();
    // On the field, with the other colour's label, not the server's role names.
    await waitFor(() => {
      expect(text.getAttribute("aria-invalid")).toBe("true");
    });
    const field = text.parentElement?.textContent ?? "";
    expect(field).toContain(
      "Too little contrast on Page background: 1.16 to 1 (at least 4.5 to 1 needed).",
    );
    expect(field).toContain("Too little contrast on Card and panel background: 1.11 to 1");
    expect(document.body.textContent).not.toContain('"text" (#eeeeee) on "page"');
    // And focus is on it.
    await waitFor(() => {
      expect(document.activeElement).toBe(text);
    });
  });

  it("describes the logo again and takes it off", async () => {
    let logo: unknown = {
      id: "00000000-0000-4000-8000-0000000000aa",
      size: 1000,
      mediaType: "image/png",
      width: 200,
      height: 60,
      description: "Invented Archive, in gold letters",
      version: 2,
      setAt: "2026-11-30T10:00:00.000Z",
      scan: "clean",
    };
    const sent = server({
      [`GET /api/sites/${SITE_1}/theme`]: [200, { settings: VIEW }],
      [`GET /api/sites/${SITE_1}/logo`]: () =>
        logo === null ? [404, { error: "not_found" }] : [200, { logo }],
      [`PUT /api/sites/${SITE_1}/logo/description`]: [200, { logo }],
      [`DELETE /api/sites/${SITE_1}/logo`]: () => {
        logo = null;
        return [200, {}];
      },
    });
    const user = userEvent.setup();
    renderAt(`${DESIGN}/theme-settings`);
    const image = await screen.findByRole("img", { name: "Invented Archive, in gold letters" });
    expect(image.getAttribute("src")).toBe(`/api/sites/${SITE_1}/logo/content?version=2`);
    await user.click(screen.getByRole("button", { name: "Change description" }));
    const box = screen.getByRole("textbox", { name: /The logo's description/ });
    await user.clear(box);
    await user.type(box, "Invented Archive, gold letters on black");
    await user.click(screen.getByRole("button", { name: "Save description" }));
    expect(await screen.findByText("Description saved.")).toBeTruthy();
    const put = sent.find((s) => s.method === "PUT");
    expect(put?.body).toEqual({ description: "Invented Archive, gold letters on black" });
    expect(put?.headers["if-match"]).toBe('"v2"');
    // Taking it off asks first, and sends the version read (T-084a2a).
    await user.click(screen.getByRole("button", { name: "Take the logo off" }));
    expect(sent.some((s) => s.method === "DELETE")).toBe(false);
    const question = screen.getByRole("group", { name: /Take the logo off the public site\?/ });
    expect(document.activeElement).toBe(question);
    await user.click(screen.getByRole("button", { name: "Keep the logo" }));
    expect(sent.some((s) => s.method === "DELETE")).toBe(false);
    expect(screen.getByRole("img", { name: "Invented Archive, in gold letters" })).toBeTruthy();
    await user.click(screen.getByRole("button", { name: "Take the logo off" }));
    await user.click(screen.getByRole("button", { name: "Yes, take it off" }));
    expect(await screen.findByText(/This site has no logo/)).toBeTruthy();
    expect(sent.find((s) => s.method === "DELETE")?.headers["if-match"]).toBe('"v2"');
  });
});

// From the Stage 2 review (W19).
describe("review fixes (T-084a, Stage 2)", () => {
  const LOGO = {
    id: "00000000-0000-4000-8000-0000000000aa",
    size: 1000,
    mediaType: "image/png",
    width: 200,
    height: 60,
    description: "Invented Archive, in gold letters",
    version: 2,
    setAt: "2026-11-30T10:00:00.000Z",
    scan: "clean",
  };

  it("says when someone else saved first, and starts again from their version", async () => {
    // Saves go to the draft since T-084b: the first try finds someone else's
    // draft already there, and the next one is checked against its version.
    type Settings = Omit<typeof VIEW, "adjustments"> & { adjustments: object };
    let draft: { settings: Settings; basedOn: number; changedAt: string } | null = null;
    let refuse = true;
    const sent = server({
      [`GET /api/sites/${SITE_1}/theme`]: [200, { settings: VIEW }],
      [`GET /api/sites/${SITE_1}/design`]: () => [200, { draft: { theme: draft } }],
      [`PUT /api/sites/${SITE_1}/design/theme`]: (s) => {
        if (refuse || draft === null) {
          // Someone else's save got there first.
          refuse = false;
          draft = {
            settings: { ...VIEW, version: 2, adjustments: { colors: { link: "#112233" } } },
            basedOn: 1,
            changedAt: "2026-11-30T10:00:00.000Z",
          };
          return [412, { error: "version_conflict" }];
        }
        draft = {
          ...draft,
          settings: {
            ...draft.settings,
            version: 3,
            adjustments: (s.body as { adjustments: object }).adjustments,
          },
        };
        return [200, { theme: draft }];
      },
    });
    const user = userEvent.setup();
    renderAt(`${DESIGN}/theme-settings`);
    await everyColor();
    await user.type(await screen.findByRole("textbox", { name: "Body text" }), "#222222");
    await user.click(screen.getByRole("button", { name: "Save colors and fonts" }));
    expect(await screen.findByText(/Someone else changed this while you had it open/)).toBeTruthy();
    expect(screen.queryByText(/Something went wrong/)).toBeNull();
    await user.click(screen.getByRole("button", { name: "Load their version" }));
    // Their colour is in the form now, and what was typed over the old version is gone.
    await waitFor(() => {
      expect(screen.getByRole<HTMLInputElement>("textbox", { name: "Links" }).value).toBe(
        "#112233",
      );
    });
    expect(screen.getByRole<HTMLInputElement>("textbox", { name: "Body text" }).value).toBe("");
    expect(screen.queryByText(/Someone else changed this/)).toBeNull();
    await user.type(screen.getByRole("textbox", { name: "Body text" }), "#222222");
    await user.click(screen.getByRole("button", { name: "Save colors and fonts" }));
    const status = await screen.findByText("Colors and fonts saved.");
    const puts = sent.filter((s) => s.method === "PUT");
    expect(puts[1]?.headers["if-match"]).toBe('"v2"');
    expect(puts[1]?.body).toEqual({
      themeKey: "reading-room",
      adjustments: { colors: { text: "#222222", link: "#112233" } },
    });
    // Focus is on the message: the form began again from the new version.
    expect(status.closest('[role="status"]')).toBe(document.activeElement);
    // A later try that is refused doesn't leave "saved" standing beside the refusal.
    await user.type(screen.getByRole("textbox", { name: "Headings" }), "nope");
    await user.click(screen.getByRole("button", { name: "Save colors and fonts" }));
    expect(await screen.findByText(/Write it as # and six digits/)).toBeTruthy();
    expect(screen.queryByText("Colors and fonts saved.")).toBeNull();
  });

  it("shows the theme's own value beside a colour the site changed, and marks nothing before Save", async () => {
    server({
      [`GET /api/sites/${SITE_1}/theme`]: [
        200,
        {
          settings: {
            ...VIEW,
            adjustments: { colors: { link: "#2a5f8a" }, fonts: { heading: "open-sans" } },
            effective: {
              colors: { ...COLORS, link: "#2a5f8a" },
              fonts: { ...FONTS, heading: "open-sans" },
            },
          },
        },
      ],
    });
    const user = userEvent.setup();
    renderAt(`${DESIGN}/theme-settings`);
    await everyColor();
    const link = await screen.findByRole<HTMLInputElement>("textbox", { name: "Links" });
    expect(link.value).toBe("#2a5f8a");
    // What an empty field would give: the theme's colour, not the site's own.
    await waitFor(() => {
      expect(link.parentElement?.textContent).toContain(`Theme: ${COLORS.link}`);
    });
    expect(link.parentElement?.textContent).not.toContain("Theme: #2a5f8a");
    // Typing a value that isn't finished yet marks nothing…
    await user.clear(link);
    await user.type(link, "#2a");
    expect(screen.queryByText(/Write it as # and six digits/)).toBeNull();
    // …until Save is tried: then the field is marked and focus goes to it.
    await user.click(screen.getByRole("button", { name: "Save colors and fonts" }));
    expect(await screen.findByText(/Write it as # and six digits/)).toBeTruthy();
    await waitFor(() => {
      expect(document.activeElement).toBe(link);
    });
  });

  it("says when stored colours can't be read, and tells failing colours from close ones", async () => {
    server({
      [`GET /api/sites/${SITE_1}/theme`]: [
        200,
        {
          settings: {
            ...VIEW,
            unreadableAdjustments: true,
            warnings: [
              { foreground: "text", background: "page", ratio: 2.1, minimum: 4.5 },
              { foreground: "link", background: "surface", ratio: 4.61, minimum: 4.5 },
            ],
          },
        },
      ],
    });
    renderAt(`${DESIGN}/theme-settings`);
    expect(
      await screen.findByText(/saved in a form this version of Oculus can.t read/),
    ).toBeTruthy();
    const failing = screen.getByText(/too low in contrast/);
    expect(failing.textContent).toContain("2.10 to 1");
    expect(failing.textContent).not.toContain("4.61 to 1");
    const close = screen.getByText(/pass, but only just/);
    expect(close.textContent).toContain("4.61 to 1");
    expect(close.textContent).not.toContain("2.10 to 1");
  });

  it("says why a logo wasn't taken, and shows a logo by its scan result", async () => {
    let logo: unknown = { ...LOGO, scan: "not_yet_scanned" };
    server({
      [`GET /api/sites/${SITE_1}/theme`]: [200, { settings: VIEW }],
      [`GET /api/sites/${SITE_1}/logo`]: () => [200, { logo }],
    });
    // The upload goes out by XMLHttpRequest: the server finds it over 2 MB.
    const uploads: string[] = [];
    class FakeXhr {
      upload = { onprogress: null };
      status = 0;
      responseText = "";
      onload: (() => void) | null = null;
      onerror: (() => void) | null = null;
      onabort: (() => void) | null = null;
      open(_method: string, url: string) {
        uploads.push(url);
      }
      setRequestHeader() {
        // Headers aren't looked at here.
      }
      send() {
        setTimeout(() => {
          this.status = 413;
          this.responseText = JSON.stringify({ error: "payload_too_large" });
          this.onload?.();
        }, 0);
      }
      abort() {
        // Never aborted here.
      }
    }
    vi.stubGlobal("XMLHttpRequest", FakeXhr);
    const user = userEvent.setup();
    const view = renderAt(`${DESIGN}/theme-settings`);
    // Waiting for its first scan with scanning on since: still served, so shown.
    expect(
      await screen.findByRole("img", { name: "Invented Archive, in gold letters" }),
    ).toBeTruthy();
    expect(screen.getByText(/at most 2 MB and 4,000 pixels a side/)).toBeTruthy();
    const file = new File([new Uint8Array(8)], "logo.png", { type: "image/png" });
    await user.upload(screen.getByLabelText("A new logo image"), file);
    await user.type(screen.getByRole("textbox", { name: /What the logo shows/ }), "Invented logo");
    await user.click(screen.getByRole("button", { name: "Save logo" }));
    expect(await screen.findByText(/larger than 2 MB, the most a logo may be/)).toBeTruthy();
    expect(screen.queryByText(/Something went wrong/)).toBeNull();
    expect(uploads).toEqual([`/api/sites/${SITE_1}/logo?description=Invented%20logo`]);
    view.unmount();
    // One that failed its check is never "being checked".
    // A scan that couldn't be done yet is waiting, not failed.
    logo = { ...LOGO, scan: "failed" };
    const waiting = renderAt(`${DESIGN}/theme-settings`);
    expect(await screen.findByText(/waiting to be checked for viruses/)).toBeTruthy();
    expect(screen.queryByText(/didn.t pass the virus check/)).toBeNull();
    waiting.unmount();
    logo = { ...LOGO, scan: "infected" };
    renderAt(`${DESIGN}/theme-settings`);
    expect(await screen.findByText(/didn.t pass the virus check/)).toBeTruthy();
    expect(screen.queryByRole("img", { name: "Invented Archive, in gold letters" })).toBeNull();
  });
});

describe("page templates (T-084e)", () => {
  const LAYOUTS = {
    item: "side",
    collection: "list",
    findingAid: "tree",
    search: "list",
    entity: "side",
    notFound: "standard",
    restricted: "standard",
    password: "standard",
  };
  const WITH = {
    ...VIEW,
    adjustments: { colors: { link: "#0b3d5c" } },
    effective: { colors: COLORS, fonts: FONTS, layouts: LAYOUTS },
  };

  it("offers a layout only where a page template has a choice, and keeps the colours", async () => {
    const sent = server({
      [`GET /api/sites/${SITE_1}/theme`]: [200, { settings: WITH }],
      [`PUT /api/sites/${SITE_1}/design/theme`]: (s) => [
        200,
        { theme: DRAFT({ adjustments: (s.body as { adjustments: object }).adjustments }, 1) },
      ],
    });
    const user = userEvent.setup();
    renderAt(`${DESIGN}/page-templates`);
    const which = await screen.findByRole("group", { name: "Which page" });
    expect(within(which).queryByRole("button", { name: /Page not found/ })).toBeNull();
    const chosen = () =>
      within(screen.getByRole("group", { name: "Where the photo goes" }))
        .getAllByRole("button", { pressed: true })
        .map((b) => b.textContent);
    expect(chosen()).toEqual(["Pictures beside the details"]);
    // The theme's own is what it is until another is chosen, and can be gone back to.
    expect(screen.getByText("This is the theme's choice.")).toBeTruthy();
    await user.click(screen.getByRole("button", { name: "Pictures above the details" }));
    expect(chosen()).toEqual(["Pictures above the details"]);
    await user.click(screen.getByRole("button", { name: "Use the theme's choice" }));
    expect(chosen()).toEqual(["Pictures beside the details"]);
    await user.click(screen.getByRole("button", { name: "Pictures above the details" }));
    await user.click(screen.getByRole("button", { name: "Save layouts" }));
    expect(await screen.findByText(/Layouts saved in the draft/)).toBeTruthy();
    const put = sent.find((s) => s.method === "PUT");
    expect(put?.body).toEqual({
      themeKey: "reading-room",
      adjustments: { colors: { link: "#0b3d5c" }, layouts: { item: "stack" } },
    });
    expect(put?.headers["if-none-match"]).toBe("*");
  });

  it("keeps the layouts when the colours are saved", async () => {
    const own = { ...WITH, adjustments: { layouts: { collection: "grid" } } };
    const sent = server({
      [`GET /api/sites/${SITE_1}/theme`]: [200, { settings: own }],
      [`PUT /api/sites/${SITE_1}/design/theme`]: (s) => [
        200,
        { theme: DRAFT({ adjustments: (s.body as { adjustments: object }).adjustments }, 1) },
      ],
    });
    const user = userEvent.setup();
    renderAt(`${DESIGN}/theme-settings`);
    await everyColor();
    await user.type(await screen.findByRole("textbox", { name: "Links" }), "#0b3d5c");
    await user.click(screen.getByRole("button", { name: "Save colors and fonts" }));
    await screen.findByText("Colors and fonts saved.");
    expect(sent.find((s) => s.method === "PUT")?.body).toEqual({
      themeKey: "reading-room",
      adjustments: { layouts: { collection: "grid" }, colors: { link: "#0b3d5c" } },
    });
  });
});

describe("fields shown (T-082c)", () => {
  const LIVE = {
    display: { hidden: { "t-object": ["maker"] } },
    version: 3,
    templates: [
      {
        key: "t-object",
        label: "Object <form>",
        fields: [
          { key: "rights", label: "Rights", hideable: false },
          { key: "maker", label: "Maker", hideable: true },
          { key: "note", label: "Note", hideable: true },
        ],
      },
      { key: "t-empty", label: "Nothing public", fields: [] },
    ],
  };

  it("lists each template's public fields, rights always shown, and saves the hidden ones as a draft", async () => {
    let draft: unknown = null;
    const sent = server({
      [`GET /api/sites/${SITE_1}/theme`]: [200, { settings: VIEW }],
      [`GET /api/sites/${SITE_1}/field-display`]: [200, LIVE],
      [`GET /api/sites/${SITE_1}/design`]: () => [
        200,
        { draft: { theme: null, fieldDisplay: draft } },
      ],
      [`PUT /api/sites/${SITE_1}/design/field-display`]: (put) => {
        draft = {
          display: put.body,
          version: 1,
          basedOn: 3,
          changedAt: "2026-11-30T10:00:00.000Z",
        };
        return [200, { fieldDisplay: draft }];
      },
    });
    const user = userEvent.setup();
    renderAt(`${DESIGN}/page-templates`);
    const group = await screen.findByRole("group", { name: "Object <form>" });
    const rights = within(group).getByRole<HTMLInputElement>("checkbox", {
      name: "Rights (always shown)",
    });
    expect([rights.checked, rights.disabled]).toEqual([true, true]);
    const maker = within(group).getByRole<HTMLInputElement>("checkbox", { name: "Maker" });
    const note = within(group).getByRole<HTMLInputElement>("checkbox", { name: "Note" });
    expect([maker.checked, note.checked]).toEqual([false, true]);
    // A template with no public field isn't listed.
    expect(screen.queryByRole("group", { name: "Nothing public" })).toBeNull();
    await user.click(note);
    await user.click(maker);
    await user.click(screen.getByRole("button", { name: "Save fields shown" }));
    expect(
      await screen.findByText("Fields saved in the draft. Publish to show the change."),
    ).toBeTruthy();
    const put = sent.find((x) => x.method === "PUT");
    expect(put?.headers["if-none-match"]).toBe("*");
    expect(put?.body).toEqual({ hidden: { "t-object": ["note"] } });
    expect(await screen.findByText("1 change not live yet")).toBeTruthy();
  });

  it("edits the draft with If-Match, and shows the server's refusal", async () => {
    const sent = server({
      [`GET /api/sites/${SITE_1}/theme`]: [200, { settings: VIEW }],
      [`GET /api/sites/${SITE_1}/field-display`]: [200, LIVE],
      [`GET /api/sites/${SITE_1}/design`]: [
        200,
        {
          draft: {
            theme: null,
            fieldDisplay: {
              display: { hidden: {} },
              version: 4,
              basedOn: 3,
              changedAt: "2026-11-30T10:00:00.000Z",
            },
          },
        },
      ],
      [`PUT /api/sites/${SITE_1}/design/field-display`]: [
        422,
        {
          error: "invalid",
          issues: [
            {
              path: ["display", "hidden", "t-object", "0"],
              code: "staff_field",
              message: "This field is staff-only, so it never shows.",
            },
          ],
        },
      ],
    });
    const user = userEvent.setup();
    renderAt(`${DESIGN}/page-templates`);
    const group = await screen.findByRole("group", { name: "Object <form>" });
    // The draft, not the live toggles: nothing hidden.
    const maker = within(group).getByRole<HTMLInputElement>("checkbox", { name: "Maker" });
    expect(maker.checked).toBe(true);
    await user.click(maker);
    await user.click(screen.getByRole("button", { name: "Save fields shown" }));
    expect(await screen.findByText(/This field is staff-only/)).toBeTruthy();
    const put = sent.find((x) => x.method === "PUT");
    expect(put?.headers["if-match"]).toBe('"v4"');
    expect(put?.body).toEqual({ hidden: { "t-object": ["maker"] } });
  });
});

describe("media (T-088e3, S-2810)", () => {
  const IMAGE = {
    id: "5a5a5a5a-1111-4222-8333-444455556666",
    size: 20_480,
    mediaType: "image/png",
    width: 1200,
    height: 400,
    description: "An invented <harbor> banner",
    version: 1,
    setAt: "2026-11-30T10:00:00.000Z",
    scan: "clean",
    citation: {},
  };
  const PICTURES = {
    [`GET /api/sites/${SITE_1}/pictures`]: [200, { folders: [], archive: [], uses: {} }] as Reply,
  };
  const SCANNING = {
    ...IMAGE,
    id: "6b6b6b6b-1111-4222-8333-444455556666",
    description: "A banner being checked",
    scan: "pending",
  };
  const MEDIA = `/api/sites/${SITE_1}/media`;

  function fakeXhr(answer: [number, unknown]) {
    const sent: { url: string; headers: Record<string, string>; body: unknown }[] = [];
    class FakeXhr {
      upload: { onprogress: (() => void) | null } = { onprogress: null };
      status = 0;
      responseText = "";
      onload: (() => void) | null = null;
      onerror: (() => void) | null = null;
      onabort: (() => void) | null = null;
      private url = "";
      private headers: Record<string, string> = {};
      open(_method: string, url: string) {
        this.url = url;
      }
      setRequestHeader(name: string, value: string) {
        this.headers[name] = value;
      }
      send(body: unknown) {
        sent.push({ url: this.url, headers: this.headers, body });
        setTimeout(() => {
          this.status = answer[0];
          this.responseText = JSON.stringify(answer[1]);
          this.onload?.();
        }, 0);
      }
      abort() {
        setTimeout(() => this.onabort?.(), 0);
      }
    }
    vi.stubGlobal("XMLHttpRequest", FakeXhr);
    return sent;
  }

  it("lists the site's images, shows only scanned ones, and adds one with its description", async () => {
    let list: unknown[] = [IMAGE, SCANNING];
    server({
      [`GET /api/sites/${SITE_1}/theme`]: [200, { settings: VIEW }],
      ...PICTURES,
      [`GET ${MEDIA}`]: () => [200, { media: list }],
    });
    const uploads = fakeXhr([
      201,
      { media: { ...IMAGE, id: "added", citation: { permission: "unsure" } } },
    ]);
    const user = userEvent.setup();
    renderAt(`${DESIGN}/media`);
    // A tile's picture is empty of words: its name is said beside it.
    const tile = await screen.findByRole("button", { name: IMAGE.description });
    expect(tile.querySelector("img")?.getAttribute("src")).toContain(
      `${MEDIA}/${IMAGE.id}/content`,
    );
    // One still being checked for viruses is listed, not shown.
    expect(
      screen.getByRole("button", { name: /A banner being checked/ }).querySelector("img"),
    ).toBeNull();
    expect(screen.getByText("Being checked for viruses.")).toBeTruthy();
    await user.click(screen.getByRole("button", { name: IMAGE.description }));
    expect(screen.getByText("20 KB, 1200 × 400 pixels")).toBeTruthy();
    await user.click(screen.getByRole("button", { name: "Add pictures" }));
    list = [{ ...IMAGE, id: "added", description: "Harbor & boats" }, IMAGE, SCANNING];
    await user.upload(
      screen.getByLabelText("Choose files", { selector: "input" }),
      new File([new Uint8Array([137, 80, 78, 71])], "Harbor & boats.png", { type: "image/png" }),
    );
    expect(await screen.findByText("Needs a source", { selector: "[role=status]" })).toBeTruthy();
    expect(uploads).toHaveLength(1);
    expect(uploads[0]?.url).toBe(
      `${MEDIA}?description=${encodeURIComponent("Harbor & boats")}&unsure=1`,
    );
    expect(uploads[0]?.headers["x-oculus-site"]).toBe(SITE_1);
    await user.click(screen.getByRole("button", { name: "Back to the pictures" }));
    expect(await screen.findByRole("button", { name: /Harbor & boats/ })).toBeTruthy();
  });

  it("describes an image again with If-Match, and removes one only after asking", async () => {
    let list: unknown[] = [IMAGE];
    const sent = server({
      [`GET /api/sites/${SITE_1}/theme`]: [200, { settings: VIEW }],
      ...PICTURES,
      [`GET ${MEDIA}`]: () => [200, { media: list }],
      [`PUT ${MEDIA}/${IMAGE.id}/citation`]: (put) => {
        list = [{ ...IMAGE, ...(put.body as object), version: 2 }];
        return [200, { media: list[0] }];
      },
      [`DELETE ${MEDIA}/${IMAGE.id}`]: () => {
        list = [];
        return [200, { removed: true }];
      },
    });
    const user = userEvent.setup();
    renderAt(`${DESIGN}/media`);
    await user.click(await screen.findByRole("button", { name: IMAGE.description }));
    expect(screen.getByRole("img", { name: IMAGE.description })).toBeTruthy();
    await user.click(screen.getByRole("button", { name: "Change its source" }));
    const dialog = within(await screen.findByRole("dialog", { name: "Where it came from" }));
    const box = dialog.getByRole("textbox", { name: /What the picture shows/ });
    await user.clear(box);
    await user.type(box, "The new banner");
    await user.click(dialog.getByRole("button", { name: "Save" }));
    expect(await screen.findByText(/^Saved\./)).toBeTruthy();
    const put = sent.find((x) => x.method === "PUT");
    expect(put?.headers["if-match"]).toBe('"v1"');
    expect(put?.body).toMatchObject({ description: "The new banner" });
    await user.click(await screen.findByRole("button", { name: "Delete" }));
    expect(sent.some((x) => x.method === "DELETE")).toBe(false);
    await user.click(screen.getByRole("button", { name: "Delete it" }));
    expect(await screen.findByText(/^No pictures yet/)).toBeTruthy();
    expect(sent.filter((x) => x.method === "DELETE")).toHaveLength(1);
  });

  it("shows the server's refusal", async () => {
    server({
      [`GET /api/sites/${SITE_1}/theme`]: [200, { settings: VIEW }],
      ...PICTURES,
      [`GET ${MEDIA}`]: [200, { media: [] }],
    });
    fakeXhr([
      422,
      {
        error: "invalid",
        issues: [
          {
            path: ["file"],
            code: "not_a_media_image",
            message: "An image is a PNG, JPEG or WebP of at most 8,000 pixels a side.",
          },
        ],
      },
    ]);
    const user = userEvent.setup();
    renderAt(`${DESIGN}/media`);
    await screen.findByText(/^No pictures yet/);
    await user.click(screen.getByRole("button", { name: "Add pictures" }));
    await user.upload(
      screen.getByLabelText("Choose files", { selector: "input" }),
      new File([new Uint8Array([1, 2, 3])], "x.png", { type: "image/png" }),
    );
    expect(await screen.findByText(/An image is a PNG, JPEG or WebP/)).toBeTruthy();
  });
});

/** Menus save by themselves a moment after a change (S-2820). */
const SOON = { timeout: 4000 };

describe("menus (T-084c)", () => {
  const LIVE = {
    menus: {
      main: [
        { label: "Home", link: { type: "home" } },
        { label: "<b>Maps</b>", link: { type: "search", query: "maps" } },
      ],
      footer: [],
    },
    version: 3,
  };
  const MENUS_DRAFT = (menus: object, version = 1) => ({
    menus,
    version,
    basedOn: 3,
    changedAt: "2026-11-30T10:00:00.000Z",
  });

  it("starts from the live menus, edits them in order and saves a draft with If-None-Match", async () => {
    let draft: unknown = null;
    const sent = server({
      [`GET /api/sites/${SITE_1}/theme`]: [200, { settings: VIEW }],
      ...NO_PAGES,
      [`GET /api/sites/${SITE_1}/menus`]: [200, LIVE],
      [`GET /api/sites/${SITE_1}/design`]: () => [200, { draft: { theme: null, menus: draft } }],
      [`PUT /api/sites/${SITE_1}/design/menus`]: (put) => {
        draft = MENUS_DRAFT(put.body as object);
        return [200, { menus: draft }];
      },
    });
    renderAt(`${DESIGN}/menus`);
    await userEvent.click(await screen.findByRole("button", { name: "Edit <b>Maps</b>" }));
    // A label is text, never markup.
    expect(document.querySelector("main b")).toBeNull();
    await userEvent.click(screen.getByRole("button", { name: "Move up" }));
    // Said, and where the buttons lead nowhere further they are off.
    expect(screen.getByText("<b>Maps</b> is now item 1 of 2.")).toBeTruthy();
    expect(screen.getByRole("button", { name: "Move up" }).hasAttribute("disabled")).toBe(true);
    await userEvent.click(screen.getByRole("button", { name: /^Footer menu/ }));
    await userEvent.click(screen.getByRole("button", { name: "Another website" }));
    await userEvent.type(
      screen.getByRole("textbox", { name: /Web address/ }),
      "https://example.org/visit",
    );
    await userEvent.type(screen.getByRole("textbox", { name: "Name in the menu" }), "Visit us");
    await userEvent.click(screen.getByRole("button", { name: "Add to the menu" }));
    // Nothing goes under another in the footer.
    expect(screen.queryByRole("button", { name: "A heading with a list under it" })).toBeNull();
    expect(await screen.findByText("Saved. Publish to show it.", {}, SOON)).toBeTruthy();
    const put = sent.findLast((x) => x.method === "PUT");
    expect(put?.headers["if-none-match"]).toBe("*");
    // With the live version they were made from (S-1459a).
    expect(put?.headers["x-oculus-live-version"]).toBe("3");
    expect(put?.body).toEqual({
      main: [
        { label: "<b>Maps</b>", link: { type: "search", query: "maps" } },
        { label: "Home", link: { type: "home" } },
      ],
      footer: [{ label: "Visit us", link: { type: "url", url: "https://example.org/visit" } }],
    });
    expect(await screen.findByText("1 change not live yet")).toBeTruthy();
  });

  it("keeps an item where it was dropped, however soon after the last move", async () => {
    server({
      [`GET /api/sites/${SITE_1}/theme`]: [200, { settings: VIEW }],
      ...NO_PAGES,
      [`GET /api/sites/${SITE_1}/menus`]: [200, LIVE],
      [`GET /api/sites/${SITE_1}/design`]: [200, { draft: { theme: null } }],
      [`PUT /api/sites/${SITE_1}/design/menus`]: (put) => [
        200,
        { menus: MENUS_DRAFT(put.body as object) },
      ],
    });
    renderAt(`${DESIGN}/menus`);
    const dots = await screen.findByRole("button", { name: "Move <b>Maps</b>" });
    // Each line 50 pixels under the one before.
    const box = vi.spyOn(Element.prototype, "getBoundingClientRect").mockImplementation(function (
      this: Element,
    ) {
      const line = this.closest("[data-line]");
      const at = [...document.querySelectorAll("[data-line]")].indexOf(line ?? this);
      return new DOMRect(0, Math.max(at, 0) * 50, 300, 40);
    });
    const pointer = (type: string, clientY: number) =>
      new PointerEvent(type, { bubbles: true, pointerId: 1, button: 0, clientX: 10, clientY });
    act(() => {
      dots.dispatchEvent(pointer("pointerdown", 70));
    });
    // Moved and let go before the screen is drawn again.
    act(() => {
      window.dispatchEvent(pointer("pointermove", 5));
      window.dispatchEvent(pointer("pointerup", 5));
    });
    box.mockRestore();
    expect(await screen.findByText("<b>Maps</b> is now item 1 of 2.")).toBeTruthy();
    expect(
      screen.getAllByRole("button", { name: /^Move (Home|<b>Maps<\/b>)$/ }).map((b) => b.ariaLabel),
    ).toEqual(["Move <b>Maps</b>", "Move Home"]);
  });

  it("draws no empty list of what can be added, while it is read or when nothing is found", async () => {
    let drawn = 0;
    const watch = new MutationObserver(() => {
      drawn += document.querySelectorAll("main ul:empty").length;
    });
    watch.observe(document.body, { childList: true, subtree: true });
    server({
      [`GET /api/sites/${SITE_1}/theme`]: [200, { settings: VIEW }],
      ...NO_PAGES,
      [`GET /api/sites/${SITE_1}/menus`]: [200, LIVE],
      [`GET /api/sites/${SITE_1}/design`]: [200, { draft: { theme: null } }],
    });
    renderAt(`${DESIGN}/menus`);
    expect(await screen.findByText("Nothing by that name.")).toBeTruthy();
    watch.disconnect();
    expect(drawn).toBe(0);
  });

  it("edits the draft over the live menus with If-Match, and shows a refusal by its link", async () => {
    const draft = MENUS_DRAFT(
      {
        main: [{ label: "Lantern", link: { type: "record", recordId: "not-an-id" } }],
        footer: [],
      },
      2,
    );
    const sent = server({
      [`GET /api/sites/${SITE_1}/theme`]: [200, { settings: VIEW }],
      ...NO_PAGES,
      [`GET /api/sites/${SITE_1}/menus`]: [200, LIVE],
      [`GET /api/sites/${SITE_1}/design`]: [200, { draft: { theme: null, menus: draft } }],
      [`PUT /api/sites/${SITE_1}/design/menus`]: [
        422,
        {
          error: "invalid",
          issues: [
            {
              path: ["menus", "main", 0, "link", "recordId"],
              code: "invalid_record",
              message: "Link to a record by its ID.",
            },
          ],
        },
      ],
    });
    renderAt(`${DESIGN}/menus`);
    await userEvent.click(await screen.findByRole("button", { name: "Edit Lantern" }));
    expect(screen.queryByRole("button", { name: "Edit Home" })).toBeNull();
    // Nothing is saved for having been looked at.
    expect(sent.some((x) => x.method === "PUT")).toBe(false);
    await userEvent.type(screen.getByRole("textbox", { name: /Name in the menu/ }), "s");
    await screen.findByRole("button", { name: "Try saving again" }, SOON);
    const lanterns = screen.getByRole("button", { name: "Move Lanterns" }).closest("li");
    expect(lanterns?.textContent).toContain("Link to a record by its ID.");
    expect(screen.getByText("Not saved yet")).toBeTruthy();
    expect(sent.find((x) => x.method === "PUT")?.headers["if-match"]).toBe('"v2"');
    // A refusal isn't sent again until something changes.
    await new Promise((done) => setTimeout(done, 900));
    expect(sent.filter((x) => x.method === "PUT")).toHaveLength(1);
    await userEvent.click(screen.getByRole("button", { name: "Remove from the menu" }));
    expect(screen.queryByRole("button", { name: "Edit Lanterns" })).toBeNull();
    await userEvent.click(screen.getByRole("button", { name: "Put it back" }));
    expect(screen.getByRole("button", { name: "Edit Lanterns" })).toBeTruthy();
    // Once another item is changed, putting it back would undo that too: it isn't offered (S-2049).
    await userEvent.click(screen.getByRole("button", { name: "Parts of the archive" }));
    await userEvent.click(screen.getByRole("button", { name: "Add Home" }));
    await userEvent.click(screen.getByRole("button", { name: "Edit Lanterns" }));
    await userEvent.click(screen.getByRole("button", { name: "Remove from the menu" }));
    await userEvent.click(screen.getByRole("button", { name: "Edit Home" }));
    await userEvent.type(screen.getByRole("textbox", { name: /Name in the menu/ }), "!");
    expect(screen.queryByRole("button", { name: "Put it back" })).toBeNull();
    expect(screen.getByRole("button", { name: "Close Home!" })).toBeTruthy();
  });
});

describe("changes thrown away (S-1455)", () => {
  it("leave the tab they were typed in, so the next save can't bring them back", async () => {
    const menu = (label: string) => ({ main: [{ label, link: { type: "home" } }], footer: [] });
    let draft: unknown = { menus: menu("Invented typo"), version: 2, basedOn: 3 };
    const sent = server({
      [`GET /api/sites/${SITE_1}/theme`]: [200, { settings: VIEW }],
      ...NO_PAGES,
      [`GET /api/sites/${SITE_1}/menus`]: [200, { menus: menu("Home"), version: 3 }],
      [`GET /api/sites/${SITE_1}/design`]: () => [200, { draft: { theme: null, menus: draft } }],
      [`DELETE /api/sites/${SITE_1}/design/draft?undo=menus`]: () => {
        draft = null;
        return [200, { discarded: ["menus"] }];
      },
      [`PUT /api/sites/${SITE_1}/design/menus`]: (put) => [
        200,
        { menus: { menus: put.body, version: 1, basedOn: 3 } },
      ],
    });
    renderAt(`${DESIGN}/menus`);
    await screen.findByRole("button", { name: "Edit Invented typo" });
    await userEvent.click(screen.getByRole("link", { name: "See them" }));
    await userEvent.click(await screen.findByRole("button", { name: "Undo it: Menus" }));
    await userEvent.click(screen.getByRole("button", { name: "Undo it" }));
    expect(await screen.findByText(/^Undone\./)).toBeTruthy();
    expect(sent.filter((x) => x.method === "DELETE")).toHaveLength(1);
    await userEvent.click(screen.getByRole("link", { name: "Menus" }));
    await userEvent.click(await screen.findByRole("button", { name: "Edit Home" }));
    expect(screen.queryByRole("button", { name: "Edit Invented typo" })).toBeNull();
    await userEvent.type(screen.getByRole("textbox", { name: /Name in the menu/ }), "!");
    await waitFor(() => {
      expect(sent.find((x) => x.method === "PUT")?.body).toEqual(menu("Home!"));
    }, SOON);
  });
});

describe("what a tab holds is one site's (S-1455)", () => {
  it("another site's menus open in their own form, never with this one's in it", async () => {
    const menu = (label: string) => ({ main: [{ label, link: { type: "home" } }], footer: [] });
    const site2 = { ...A1, siteId: SITE_2, siteName: "Invented second site" };
    const routes = (id: string, label: string) => ({
      [`GET /api/sites/${id}/theme`]: [200, { settings: VIEW }] as Reply,
      [`GET /api/sites/${id}/logo`]: [404, { error: "not_found" }] as Reply,
      [`GET /api/sites/${id}/design`]: [200, { draft: { theme: null } }] as Reply,
      [`GET /api/sites/${id}/menus`]: [200, { menus: menu(label), version: 1 }] as Reply,
      ...pagesStore(id, {}).routes,
      [`PUT /api/sites/${id}/design/menus`]: (put: Sent): Reply => [
        200,
        { menus: { menus: put.body, version: 1, basedOn: 1 } },
      ],
    });
    const sent = server({
      "GET /api/me": [200, me([A1, site2])],
      ...routes(SITE_1, "First"),
      ...routes(SITE_2, "Second"),
    });
    const { router } = renderAt(`/sites/${SITE_2}/design/menus`);
    await screen.findByRole("button", { name: "Edit Second" });
    await act(() => router.navigate(`${DESIGN}/menus`));
    await screen.findByRole("button", { name: "Edit First" });
    // Both are read by now, so nothing is loading in between.
    await act(() => router.navigate(`/sites/${SITE_2}/design/menus`));
    await userEvent.click(await screen.findByRole("button", { name: "Edit Second" }));
    await userEvent.type(screen.getByRole("textbox", { name: /Name in the menu/ }), "!");
    await waitFor(() => {
      const put = sent.find((x) => x.method === "PUT");
      expect(put?.path).toContain(SITE_2);
      expect(put?.body).toEqual(menu("Second!"));
    }, SOON);
  });

  it("menus changed while they are being saved aren't said to be saved (S-1456)", async () => {
    /** The saves waiting for their answer. */
    const waiting: (() => void)[] = [];
    server({
      [`GET /api/sites/${SITE_1}/theme`]: [200, { settings: VIEW }],
      ...NO_PAGES,
      [`GET /api/sites/${SITE_1}/menus`]: [200, { menus: { main: [], footer: [] }, version: 1 }],
      [`PUT /api/sites/${SITE_1}/design/menus`]: (put) => [
        200,
        { menus: { menus: put.body, version: 1, basedOn: 1 } },
      ],
    });
    const plain = globalThis.fetch;
    vi.stubGlobal("fetch", async (...args: Parameters<typeof fetch>) => {
      if (args[1]?.method === "PUT") {
        await new Promise<void>((done) => {
          waiting.push(done);
        });
      }
      return plain(...args);
    });
    renderAt(`${DESIGN}/menus`);
    await userEvent.click(await screen.findByRole("button", { name: "Parts of the archive" }));
    await userEvent.click(screen.getByRole("button", { name: "Add Home" }));
    await waitFor(() => {
      expect(waiting).toHaveLength(1);
    }, SOON);
    await userEvent.click(screen.getByRole("button", { name: "Add Browse" }));
    waiting[0]?.();
    // The second change waits its turn, and is sent by itself.
    await waitFor(() => {
      expect(waiting).toHaveLength(2);
    }, SOON);
    expect(screen.queryByText("Saved. Publish to show it.")).toBeNull();
    expect(screen.getByText("Saving…")).toBeTruthy();
    waiting[1]?.();
    expect(await screen.findByText("Saved. Publish to show it.")).toBeTruthy();
  });

  it("the last change is saved when the tab is left at once, and nothing with a blank in it", async () => {
    const sent = server({
      [`GET /api/sites/${SITE_1}/theme`]: [200, { settings: VIEW }],
      ...NO_PAGES,
      [`GET /api/sites/${SITE_1}/menus`]: [200, { menus: { main: [], footer: [] }, version: 1 }],
      [`PUT /api/sites/${SITE_1}/design/menus`]: (put) => [
        200,
        { menus: { menus: put.body, version: 1, basedOn: 1 } },
      ],
    });
    const { router } = renderAt(`${DESIGN}/menus`);
    await userEvent.click(await screen.findByRole("button", { name: "Parts of the archive" }));
    await userEvent.click(screen.getByRole("button", { name: "Add Home" }));
    await userEvent.click(screen.getByRole("button", { name: "Edit Home" }));
    await userEvent.clear(screen.getByRole("textbox", { name: /Name in the menu/ }));
    expect(screen.getByText("Not saved yet: an item has no name.")).toBeTruthy();
    await new Promise((done) => setTimeout(done, 900));
    expect(sent.some((x) => x.method === "PUT")).toBe(false);
    await userEvent.type(screen.getByRole("textbox", { name: /Name in the menu/ }), "Start");
    await act(() => router.navigate(`${DESIGN}/news`));
    await waitFor(() => {
      expect(sent.filter((x) => x.method === "PUT").map((x) => x.body)).toEqual([
        { main: [{ label: "Start", link: { type: "home" } }], footer: [] },
      ]);
    });
  });
});

describe("standard pages in the menus (T-205c)", () => {
  it("are chosen by name, name the link, and say when the menu doesn't show them", async () => {
    const pages = {
      pages: [{ id: "p1", title: "Contact", address: "/contact", blocks: [] }],
      hidden: ["books"],
    };
    const { sent } = serverWith(pages, undefined, {
      [`GET /api/sites/${SITE_1}/menus`]: [
        200,
        {
          menus: {
            main: [
              {
                label: "Explore",
                children: [{ label: "Our books", link: { type: "standard", page: "books" } }],
              },
            ],
            footer: [],
          },
          version: 1,
        },
      ],
      [`PUT /api/sites/${SITE_1}/design/menus`]: (put) => [
        200,
        {
          menus: { menus: put.body, version: 1, basedOn: 1, changedAt: "2026-12-25T10:00:00.000Z" },
        },
      ],
    });
    renderAt(`${DESIGN}/menus`);
    const books = (await screen.findByRole("button", { name: "Edit Our books" })).closest("li");
    expect(books?.textContent).toContain("This page is hidden, so the menu doesn't show it.");
    // The parts of the archive say the same before they are added.
    await userEvent.click(screen.getByRole("button", { name: "Parts of the archive" }));
    const privacy = screen.getByRole("button", { name: "Add Privacy" }).closest("li");
    expect(privacy?.textContent).toContain("This page isn't public yet");
    const contact = screen.getByRole("button", { name: "Add Contact" }).closest("li");
    expect(contact?.textContent).not.toContain("doesn't show it");
    // One that is there already can't be added again.
    expect(screen.queryByRole("button", { name: "Add Books" })).toBeNull();
    // Any item can be led elsewhere, and is named after the page while it was named after the last.
    await userEvent.click(screen.getByRole("button", { name: "Add Privacy" }));
    await userEvent.click(screen.getByRole("button", { name: "Edit Privacy" }));
    await userEvent.click(screen.getByRole("button", { name: "Change where it goes" }));
    await userEvent.click(screen.getByRole("button", { name: /The standard page/ }));
    await userEvent.click(await screen.findByRole("option", { name: "Contact" }));
    expect(screen.getByRole("button", { name: "Close Contact" })).toBeTruthy();
    // Out of the list to the top, as any item; the heading left empty isn't sent.
    await userEvent.click(screen.getByRole("button", { name: "Edit Our books" }));
    await userEvent.click(screen.getByRole("button", { name: "Make it a main item" }));
    expect(screen.getByText("Visitors see this once something is under it.")).toBeTruthy();
    await screen.findByText("Saved. Publish to show it.", {}, SOON);
    expect(sent.findLast((x) => x.method === "PUT")?.body).toEqual({
      main: [
        { label: "Our books", link: { type: "standard", page: "books" } },
        { label: "Contact", link: { type: "standard", page: "contact" } },
      ],
      footer: [],
    });
  });
});

describe("secondary menus (T-206c)", () => {
  const menusServer = () =>
    server({
      [`GET /api/sites/${SITE_1}/theme`]: [200, { settings: VIEW }],
      ...NO_PAGES,
      [`GET /api/sites/${SITE_1}/design`]: [200, { draft: { theme: null } }],
      [`GET /api/sites/${SITE_1}/menus`]: [
        200,
        {
          menus: {
            main: [],
            footer: [],
            more: [
              {
                id: "mresearch1",
                name: "Research links",
                items: [
                  { label: "Guides", link: { type: "home" } },
                  { label: "Maps", link: { type: "search", query: "maps" } },
                ],
              },
            ],
          },
          version: 1,
        },
      ],
      [`GET /api/sites/${SITE_1}/header-footer`]: [
        200,
        { headerFooter: { header: { blocks: [] }, footer: { blocks: [] } }, version: 0 },
      ],
      [`PUT /api/sites/${SITE_1}/design/menus`]: (put) => [
        200,
        {
          menus: { menus: put.body, version: 1, basedOn: 1, changedAt: "2026-12-25T10:00:00.000Z" },
        },
      ],
    });

  it("are added, named, given drop-downs and removed", async () => {
    const sent = menusServer();
    renderAt(`${DESIGN}/menus`);
    await userEvent.click(await screen.findByRole("button", { name: /^Research links/ }));
    await userEvent.click(screen.getByRole("button", { name: "Edit Maps" }));
    await userEvent.click(screen.getByRole("button", { name: "Put it under Guides" }));
    expect(screen.getByText("Maps is now under Guides, 1 of 1.")).toBeTruthy();
    const name = screen.getByRole("textbox", { name: /Menu name/ });
    await userEvent.clear(name);
    await userEvent.type(name, "Research");
    // Two more: each its own name, and one taken out again.
    const add = screen.getByRole("button", { name: "Add another menu" });
    await userEvent.click(add);
    await userEvent.click(add);
    await userEvent.click(screen.getByRole("button", { name: "Remove this menu: Second menu 2" }));
    expect(await screen.findByText(/Second menu 2 was removed/)).toBeTruthy();
    await screen.findByText("Saved. Publish to show it.", {}, SOON);
    const body = sent.findLast((x) => x.method === "PUT")?.body as { more: { id: string }[] };
    expect(body).toEqual({
      main: [],
      footer: [],
      more: [
        {
          id: "mresearch1",
          name: "Research",
          items: [
            {
              label: "Guides",
              link: { type: "home" },
              children: [{ label: "Maps", link: { type: "search", query: "maps" } }],
            },
          ],
        },
        { id: body.more[1]?.id, name: "Second menu", items: [] },
      ],
    });
    expect(body.more[1]?.id).toMatch(SECONDARY_MENU_ID);
  });

  it("are offered to the header by name, once each", async () => {
    menusServer();
    renderAt(`${DESIGN}/headers-footers`);
    await userEvent.click(
      await screen.findByRole("button", { name: "Move, add or take out what is in the header" }),
    );
    await userEvent.click(await screen.findByRole("button", { name: "Menu: Research links" }));
    const list = screen.getByRole("list", { name: "Header elements" });
    expect(within(list).getByRole("button", { name: "Remove Menu: Research links" })).toBeTruthy();
    expect(screen.queryByRole("button", { name: "Menu: Research links" })).toBeNull();
    // The main one is still the locked one.
    expect(within(list).queryByRole("button", { name: "Remove Main menu" })).toBeNull();
  });
});

describe("drop-down menus (T-131v)", () => {
  const LIVE = {
    menus: {
      main: [
        { label: "Home", link: { type: "home" } },
        { label: "Maps", link: { type: "search", query: "maps" } },
        {
          label: "About",
          children: [{ label: "Hours", link: { type: "search", query: "hours" } }],
        },
      ],
      footer: [],
    },
    version: 3,
  };

  it("shows a heading's drop-down, puts a link into the one above and saves its children", async () => {
    let draft: unknown = null;
    const sent = server({
      [`GET /api/sites/${SITE_1}/theme`]: [200, { settings: VIEW }],
      ...NO_PAGES,
      [`GET /api/sites/${SITE_1}/menus`]: [200, LIVE],
      [`GET /api/sites/${SITE_1}/design`]: () => [200, { draft: { theme: null, menus: draft } }],
      [`PUT /api/sites/${SITE_1}/design/menus`]: (put) => {
        draft = { menus: put.body, version: 1, basedOn: 3, changedAt: "2026-12-14T10:00:00.000Z" };
        return [200, { menus: draft }];
      },
    });
    renderAt(`${DESIGN}/menus`);
    const order = await screen.findByRole("region", { name: "Order of Main menu" });
    const names = () =>
      within(order)
        .getAllByRole("listitem")
        .map((li) =>
          within(li)
            .getByRole("button", { name: /^Edit / })
            .getAttribute("aria-label"),
        );
    expect(names()).toEqual(["Edit Home", "Edit Maps", "Edit About", "Edit Hours"]);
    // By the keyboard, on its dots.
    within(order).getByRole("button", { name: "Move Maps" }).focus();
    await userEvent.keyboard("{ArrowRight}");
    expect(screen.getByText("Maps is now under Home, 1 of 1.")).toBeTruthy();
    // What is under one can be folded away, and seen as visitors would.
    await userEvent.click(within(order).getByRole("button", { name: "Hide 1 under it: Home" }));
    expect(names()).toEqual(["Edit Home", "Edit About", "Edit Hours"]);
    const seen = screen.getByRole("region", { name: "What visitors see" });
    await userEvent.click(within(seen).getByRole("button", { name: "Home" }));
    expect(within(seen).getByText("Maps")).toBeTruthy();
    expect(await screen.findByText("Saved. Publish to show it.", {}, SOON)).toBeTruthy();
    expect(sent.find((x) => x.method === "PUT")?.body).toEqual({
      main: [
        {
          label: "Home",
          link: { type: "home" },
          children: [{ label: "Maps", link: { type: "search", query: "maps" } }],
        },
        {
          label: "About",
          children: [{ label: "Hours", link: { type: "search", query: "hours" } }],
        },
      ],
      footer: [],
    });
  });
});

describe("news and events (T-088j4)", () => {
  const POST = {
    id: "5e6f7a8b-9c0d-4e1f-8a2b-3c4d5e6f7a8b",
    post: {
      title: "The reading room reopens",
      slug: "reopens",
      date: "2026-12-01",
      paragraphs: ["Open again.", "From 9 to 5."],
    },
    state: "published",
    version: 3,
  };

  it("lists posts, edits one from its version, writes a new one, and deletes after asking", async () => {
    const sent = server({
      [`GET /api/sites/${SITE_1}/theme`]: [200, { settings: VIEW }],
      [`GET /api/sites/${SITE_1}/news`]: [200, { posts: [POST] }],
      [`PUT /api/sites/${SITE_1}/news/${POST.id}`]: (put) => [
        200,
        { post: { ...POST, post: put.body, version: 4 } },
      ],
      [`POST /api/sites/${SITE_1}/news`]: (post) => [
        201,
        { post: { ...POST, id: "1a2b3c4d-5e6f-4a7b-8c9d-0e1f2a3b4c5d", post: post.body } },
      ],
      [`DELETE /api/sites/${SITE_1}/news/${POST.id}`]: [200, { deleted: true }],
    });
    renderAt(`${DESIGN}/news`);
    const row = await screen.findByRole("group", { name: "Post: The reading room reopens" });
    expect(within(row).getByText("December 1, 2026 · /news/reopens")).toBeTruthy();
    expect(within(row).getByText("Live")).toBeTruthy();
    // Its first words only.
    expect(within(row).getByText("Open again.")).toBeTruthy();
    await userEvent.click(
      within(row).getByRole("button", { name: "Edit The reading room reopens" }),
    );
    const text = screen.getByRole<HTMLTextAreaElement>("textbox", { name: /Text/ });
    expect(text.value).toBe("Open again.\n\nFrom 9 to 5.");
    await userEvent.click(screen.getByRole("button", { name: /Shown/ }));
    await userEvent.click(await screen.findByRole("option", { name: /Draft/ }));
    await userEvent.click(screen.getByRole("button", { name: "Save the post" }));
    expect(await screen.findByText("Post saved.")).toBeTruthy();
    const put = sent.find((x) => x.method === "PUT");
    expect(put?.headers["if-match"]).toBe('"v3"');
    expect(put?.body).toEqual({ ...POST.post, state: "draft" });
    // A new one.
    await userEvent.click(screen.getByRole("button", { name: "Write a post" }));
    await userEvent.type(screen.getByRole("textbox", { name: /Title/ }), "Winter hours");
    await userEvent.type(screen.getByRole("textbox", { name: /Address/ }), "winter-hours");
    const date = screen.getByLabelText<HTMLInputElement>("Date");
    expect(date.type).toBe("date");
    await userEvent.clear(date);
    await userEvent.type(date, "2026-12-15");
    await userEvent.type(screen.getByRole("textbox", { name: /Text/ }), "Closed <Mondays>.");
    await userEvent.click(screen.getByRole("button", { name: "Save the post" }));
    await screen.findByText("Post saved.");
    expect(sent.find((x) => x.method === "POST")?.body).toEqual({
      title: "Winter hours",
      slug: "winter-hours",
      date: "2026-12-15",
      paragraphs: ["Closed <Mondays>."],
      state: "draft",
    });
    // Deleting asks first.
    const again = await screen.findByRole("group", { name: "Post: The reading room reopens" });
    await userEvent.click(within(again).getByRole("button", { name: /^More for / }));
    await userEvent.click(within(again).getByRole("button", { name: "Delete" }));
    expect(sent.some((x) => x.method === "DELETE")).toBe(false);
    await userEvent.click(
      within(again).getByRole("button", { name: "Delete The reading room reopens for good" }),
    );
    await waitFor(() => {
      expect(sent.find((x) => x.method === "DELETE")?.headers["if-match"]).toBe('"v3"');
    });
  });

  it("says which post waits for its day, publishes from the card, and gives one a picture (S-2850)", async () => {
    const MEDIA = "7c1d2e3f-4a5b-4c6d-8e7f-9a0b1c2d3e4f";
    const later = { ...POST.post, title: "Next year's plans", slug: "plans", date: "2999-03-01" };
    const drafted = { ...POST.post, title: "Half written", slug: "half", mediaId: MEDIA };
    const posts = [
      { ...POST, id: "1a2b3c4d-5e6f-4a7b-8c9d-0e1f2a3b4c5d", post: later },
      { ...POST, id: "2a2b3c4d-5e6f-4a7b-8c9d-0e1f2a3b4c5d", post: drafted, state: "draft" },
    ];
    const sent = server({
      [`GET /api/sites/${SITE_1}/theme`]: [200, { settings: VIEW }],
      [`GET /api/sites/${SITE_1}/news`]: [200, { posts }],
      [`GET /api/sites/${SITE_1}/media`]: [
        200,
        { media: [{ id: MEDIA, description: "The depot", scan: "clean", version: 1 }] },
      ],
      [`PUT /api/sites/${SITE_1}/news/${posts[0]?.id ?? ""}`]: [200, { post: posts[0] }],
      [`PUT /api/sites/${SITE_1}/news/${posts[1]?.id ?? ""}`]: [200, { post: posts[1] }],
    });
    renderAt(`${DESIGN}/news`);
    const plans = await screen.findByRole("group", { name: "Post: Next year's plans" });
    expect(within(plans).getByText("Waiting")).toBeTruthy();
    expect(within(plans).getByText(/^Goes live by itself March 1, 2999/)).toBeTruthy();
    const half = screen.getByRole("group", { name: "Post: Half written" });
    expect(within(half).getByText("Draft")).toBeTruthy();
    expect(half.querySelector("img")?.getAttribute("src")).toBe(
      `/api/sites/${SITE_1}/media/${MEDIA}/content`,
    );
    await userEvent.click(within(half).getByRole("button", { name: /^More for / }));
    await userEvent.click(within(half).getByRole("button", { name: "Publish it" }));
    await waitFor(() => {
      expect(sent.find((x) => x.method === "PUT")?.body).toEqual({
        ...drafted,
        state: "published",
      });
    });
    await userEvent.click(within(plans).getByRole("button", { name: /^Edit / }));
    expect(await screen.findByRole("radio", { name: "No picture" })).toHaveProperty(
      "checked",
      true,
    );
    await userEvent.click(await screen.findByRole("radio", { name: "The depot" }));
    await userEvent.click(screen.getByRole("button", { name: "Save the post" }));
    await screen.findByText("Post saved.");
    expect(sent.filter((x) => x.method === "PUT").at(-1)?.body).toEqual({
      ...later,
      mediaId: MEDIA,
      state: "published",
    });
  });

  it("shows events on their days, opened from there, with the coming ones listed (S-2850)", async () => {
    const at = (days: number, hour: number) => {
      const d = new Date();
      return new Date(d.getFullYear(), d.getMonth(), d.getDate() + days, hour).toISOString();
    };
    const event = (id: string, title: string, days: number, more: object = {}) => ({
      id: `${id}c3d4e5f-6a7b-4c8d-9e0f-1a2b3c4d5e6f`,
      event: { title, startsAt: at(days, 10), endsAt: at(days, 12), paragraphs: [] },
      state: "published",
      importedFrom: null,
      version: 1,
      ...more,
    });
    server({
      [`GET /api/sites/${SITE_1}/theme`]: [200, { settings: VIEW }],
      [`GET /api/sites/${SITE_1}/events`]: [
        200,
        {
          events: [
            event("1", "Talk long ago", -400),
            event("2", "Scanning day", 1, { state: "draft" }),
            event("3", "Next year", 400),
          ],
        },
      ],
    });
    renderAt(`${DESIGN}/events`);
    expect(await screen.findByRole("heading", { name: "Coming up" })).toBeTruthy();
    const scan = screen.getByRole("group", { name: "Event: Scanning day" });
    expect(within(scan).getByText("Draft")).toBeTruthy();
    expect(screen.getByText("Past events (1)")).toBeTruthy();
    const month = () =>
      screen.getByRole("table", { name: /^Events in / }).getAttribute("aria-label");
    const now = month();
    await userEvent.click(screen.getByRole("button", { name: "Next month" }));
    expect(month()).not.toBe(now);
    await userEvent.click(screen.getByRole("button", { name: "Month before" }));
    expect(month()).toBe(now);
    // Tomorrow may be in the next month.
    if (screen.queryByRole("button", { name: /^Edit Scanning day, / }) === null)
      await userEvent.click(screen.getByRole("button", { name: "Next month" }));
    await userEvent.click(
      within(screen.getByRole("table")).getByRole("button", { name: /^Edit Scanning day, / }),
    );
    expect((await screen.findByRole<HTMLInputElement>("textbox", { name: /Title/ })).value).toBe(
      "Scanning day",
    );
  });

  it("shows the server's reasons by the field", async () => {
    server({
      [`GET /api/sites/${SITE_1}/theme`]: [200, { settings: VIEW }],
      [`GET /api/sites/${SITE_1}/news`]: [200, { posts: [] }],
      [`POST /api/sites/${SITE_1}/news`]: [
        422,
        {
          error: "invalid",
          issues: [
            {
              path: ["slug"],
              code: "slug_taken",
              message: "Another news post on this site has this address.",
            },
          ],
        },
      ],
    });
    renderAt(`${DESIGN}/news`);
    await userEvent.click(await screen.findByRole("button", { name: "Write a post" }));
    await userEvent.click(screen.getByRole("button", { name: "Save the post" }));
    expect(
      (await screen.findAllByText(/Another news post on this site has this address/)).length,
    ).toBeGreaterThan(0);
  });

  it("adds an event with times sent as UTC, and imports another site's", async () => {
    const OTHER = {
      sourceSiteId: "9f8e7d6c-5b4a-4c3d-8e2f-1a0b9c8d7e6f",
      eventId: "0a1b2c3d-4e5f-4a6b-8c7d-9e0f1a2b3c4d",
      site: "An invented museum",
      organization: "Invented Museum Society",
      event: {
        title: "A quilt show",
        startsAt: "2026-12-20T15:00:00.000Z",
        endsAt: "2026-12-20T20:00:00.000Z",
        paragraphs: [],
      },
    };
    const sent = server({
      [`GET /api/sites/${SITE_1}/theme`]: [200, { settings: VIEW }],
      [`GET /api/sites/${SITE_1}/events`]: [200, { events: [] }],
      [`GET /api/sites/${SITE_1}/events/importable`]: [200, { events: [OTHER] }],
      [`POST /api/sites/${SITE_1}/events`]: (post) => [
        201,
        {
          event: {
            id: "2c3d4e5f-6a7b-4c8d-9e0f-1a2b3c4d5e6f",
            event: post.body,
            state: "draft",
            importedFrom: null,
            version: 1,
          },
        },
      ],
      [`POST /api/sites/${SITE_1}/events/import`]: [
        201,
        {
          event: {
            id: "3d4e5f6a-7b8c-4d9e-8f0a-1b2c3d4e5f6a",
            event: OTHER.event,
            state: "draft",
            importedFrom: { site: OTHER.site },
            version: 1,
          },
        },
      ],
    });
    renderAt(`${DESIGN}/events`);
    await userEvent.click(await screen.findByRole("button", { name: "Add an event" }));
    await userEvent.type(screen.getByRole("textbox", { name: /Title/ }), "A lantern talk");
    const starts = screen.getByLabelText<HTMLInputElement>("Starts");
    expect(starts.type).toBe("datetime-local");
    await userEvent.type(starts, "2026-12-10T12:00");
    await userEvent.type(screen.getByLabelText("Ends"), "2026-12-10T13:30");
    await userEvent.click(screen.getByRole("button", { name: "Save the event" }));
    expect(await screen.findByText("Event saved.")).toBeTruthy();
    expect(sent.find((x) => x.method === "POST" && x.path.endsWith("/events"))?.body).toEqual({
      title: "A lantern talk",
      startsAt: new Date("2026-12-10T12:00").toISOString(),
      endsAt: new Date("2026-12-10T13:30").toISOString(),
      paragraphs: [],
      state: "draft",
    });
    await userEvent.click(screen.getByRole("button", { name: "Show other sites' events" }));
    const offered = await screen.findByRole("list", { name: "Other sites' events" });
    expect(
      within(offered).getByText(/An invented museum \(Invented Museum Society\)/),
    ).toBeTruthy();
    await userEvent.click(within(offered).getByRole("button", { name: "Import A quilt show" }));
    expect(
      await screen.findByText("A quilt show imported as a draft of this site's own."),
    ).toBeTruthy();
    expect(sent.find((x) => x.path.endsWith("/events/import"))?.body).toEqual({
      sourceSiteId: OTHER.sourceSiteId,
      eventId: OTHER.eventId,
    });
  });
});

// Site images, forms, collection and theme blocks on pages are edited in the
// page builder since the simple editor was retired (T-131u2): their tests are
// builder/BlockWidgets.test.tsx.
describe("form blocks in headers and footers (T-088h3b)", () => {
  it("aren't offered in headers and footers", async () => {
    server({
      [`GET /api/sites/${SITE_1}/theme`]: [200, { settings: VIEW }],
      [`GET /api/sites/${SITE_1}/header-footer`]: [
        200,
        { headerFooter: { header: { blocks: [] }, footer: { blocks: [] } }, version: 0 },
      ],
    });
    renderAt(`${DESIGN}/headers-footers`);
    await userEvent.click(await screen.findByRole("button", { name: /A new header block/ }));
    expect(await screen.findByRole("option", { name: "Heading" })).toBeTruthy();
    expect(screen.queryByRole("option", { name: "A form" })).toBeNull();
  });
});

describe("pages (T-084d2)", () => {
  const ABOUT = {
    id: "6a2f4c1e-3b5d-4e7f-8a9b-0c1d2e3f4a5b",
    title: "About <i>us</i>",
    address: "/about",
    blocks: [{ type: "text", paragraphs: ["An invented archive.", "Open daily."] }],
  };

  it("adds a new page as a builder page, and saves it in the draft (T-131u2)", async () => {
    const { store, put } = serverWith({ pages: [ABOUT] });
    vi.stubGlobal("crypto", { randomUUID: () => "1d2c3b4a-5e6f-4a7b-8c9d-0e1f2a3b4c5d" });
    renderAt(`${DESIGN}/pages`);
    const about = await screen.findByRole("group", { name: "Page: About <i>us</i>" });
    expect(document.querySelector("form i")).toBeNull();
    // A page's blocks aren't edited here: whatever it was made in, it opens in the builder.
    await settingsOf(about);
    expect(await screen.findByRole("link", { name: "Open it in the builder" })).toBeTruthy();
    expect(screen.queryByRole("button", { name: /A new block/ })).toBeNull();
    expect(screen.queryByRole("group", { name: "Block 1: Text" })).toBeNull();
    await userEvent.click(screen.getByRole("button", { name: "Create page" }));
    await userEvent.type(screen.getByRole("textbox", { name: /Title/ }), "Visit");
    const address = screen.getByRole("textbox", { name: /Address/ });
    await userEvent.type(address, "visit");
    // A new page is a builder page, opened in the builder once saved.
    expect(
      screen.getByText(
        /This page is built in the page builder\. Save pages first, then open it in the builder\./,
      ),
    ).toBeTruthy();
    expect(screen.queryByRole("button", { name: /A new block/ })).toBeNull();
    await userEvent.click(screen.getByRole("button", { name: "Save pages" }));
    expect(await screen.findByText("Pages saved in the draft. Publish to show them.")).toBeTruthy();
    const VISIT = {
      id: "1d2c3b4a-5e6f-4a7b-8c9d-0e1f2a3b4c5d",
      title: "Visit",
      address: "/visit",
      blocks: [],
      blueprint: { v: 1, elements: [] },
    };
    // Only the page added is sent (T-208c), as a new one; the other stays as it was.
    expect(put()).toEqual({ pages: [VISIT], versions: { [VISIT.id]: 0 } });
    expect(store.whole().pages).toEqual([ABOUT, VISIT]);
    expect(screen.getByRole("link", { name: "Open it in the builder" }).getAttribute("href")).toBe(
      `${DESIGN}/pages/1d2c3b4a-5e6f-4a7b-8c9d-0e1f2a3b4c5d/builder`,
    );
    expect(await screen.findByText("1 change not live yet")).toBeTruthy();
  });

  it("moves the whole site to the page builder on the server, and reads the pages again (T-199g)", async () => {
    let store = pagesStore(SITE_1, { pages: [ABOUT] });
    const now = (method: string) => (sent_: Sent) => {
      const found = Object.entries(store.routes).find(([key]) =>
        `${method} ${sent_.path}`.startsWith(key.replace(/\*$/, "")),
      );
      return found === undefined ? ([404, {}] as const) : found[1](sent_);
    };
    const sent = server({
      [`GET /api/sites/${SITE_1}/theme`]: [200, { settings: VIEW }],
      [`GET /api/sites/${SITE_1}/page*`]: now("GET"),
      [`POST /api/sites/${SITE_1}/design/to-blueprint`]: () => {
        store = pagesStore(SITE_1, {
          pages: [{ ...ABOUT, blocks: [], blueprint: { v: 1, elements: [] } }],
        });
        return [200, { pages: 1, draftPages: 0, templates: 0, parts: [], kept: [] }];
      },
    });
    renderAt(`${DESIGN}/pages`);
    expect(await screen.findByText(/1 page is still kept the old way/)).toBeTruthy();
    const button = screen.getByRole("button", { name: "Move the whole site to the page builder" });
    await userEvent.click(button);
    expect(await screen.findByText("Every page is in the page builder now.")).toBeTruthy();
    expect(sent.filter((x) => x.method === "POST")).toHaveLength(1);
    expect(sent.some((x) => x.method === "PUT")).toBe(false);
    expect(screen.queryByText(/still kept the old way/)).toBeNull();
  });

  it("waits with the move while something typed here isn't saved, and names what stayed (T-199g)", async () => {
    serverWith({ pages: [ABOUT] }, undefined, {
      [`POST /api/sites/${SITE_1}/design/to-blueprint`]: [
        200,
        { pages: 0, draftPages: 0, templates: 0, parts: [], kept: ["About us"] },
      ],
    });
    renderAt(`${DESIGN}/pages`);
    const about = await screen.findByRole("group", { name: "Page: About <i>us</i>" });
    const move = () =>
      screen.getByRole<HTMLButtonElement>("button", {
        name: "Move the whole site to the page builder",
      });
    await settingsOf(about);
    await userEvent.type(await screen.findByRole("textbox", { name: /Title/ }), "!");
    expect(move().disabled).toBe(true);
    await userEvent.type(screen.getByRole("textbox", { name: /Title/ }), "{Backspace}");
    await userEvent.click(move());
    expect(await screen.findByText(/These stayed as they were.*About us/)).toBeTruthy();
  });

  it("marks a standard page and offers no way to remove it or change its address (T-205a)", async () => {
    const PICNIC = { ...ABOUT, id: "1d2c3b4a-5e6f-4a7b-8c9d-0e1f2a3b4c5d", title: "Picnic" };
    serverWith({ pages: [ABOUT, { ...PICNIC, address: "/picnic" }] });
    renderAt(`${DESIGN}/pages`);
    const about = await screen.findByRole("group", { name: /^Page: About/ });
    expect(within(about).getByText("/about")).toBeTruthy();
    expect((await moreOf(about)).queryByRole("button", { name: "Delete" })).toBeNull();
    const picnic = await screen.findByRole("group", { name: /^Page: Picnic/ });
    // Copy is in the row, not under More; the standard page has none (S-3180).
    expect(within(picnic).getByRole("button", { name: "Copy Picnic" })).toBeTruthy();
    expect(within(about).queryByRole("button", { name: /^Copy/ })).toBeNull();
    // Delete asks first (S-3180).
    await userEvent.click((await moreOf(picnic)).getByRole("button", { name: "Delete" }));
    const ask = within(picnic).getByRole("region", { name: "Delete Picnic?" });
    await userEvent.click(within(ask).getByRole("button", { name: "Cancel" }));
    expect(screen.queryByText(/Taken off when you save/)).toBeNull();
    await userEvent.click(within(picnic).getByRole("button", { name: "Delete" }));
    await userEvent.click(within(picnic).getByRole("button", { name: "Delete it" }));
    expect(screen.getByText("Taken off when you save: Picnic")).toBeTruthy();
    expect(screen.queryByRole("group", { name: /^Page: Picnic/ })).toBeNull();
  });

  it("leads from Edit straight to the page (T-205d)", async () => {
    const PICNIC = { ...ABOUT, id: "1d2c3b4a-5e6f-4a7b-8c9d-0e1f2a3b4c5d", title: "Picnic" };
    serverWith({ pages: [ABOUT, { ...PICNIC, address: "/picnic" }] });
    renderAt(`${DESIGN}/pages`);
    const about = await screen.findByRole("group", { name: /^Page: About/ });
    const picnic = await screen.findByRole("group", { name: /^Page: Picnic/ });
    // Edit leads straight to the page.
    expect(within(picnic).getByRole("link", { name: "Edit Picnic" }).getAttribute("href")).toBe(
      `${DESIGN}/pages/${PICNIC.id}/builder`,
    );

    await settingsOf(about);
    const address = await screen.findByRole<HTMLInputElement>("textbox", { name: /Address/ });
    expect(address.readOnly).toBe(true);
    await settingsOf(picnic);
    await waitFor(() => {
      expect(screen.getByRole<HTMLInputElement>("textbox", { name: /Address/ }).readOnly).toBe(
        false,
      );
    });
  });

  it("adds a global block, shows the builder pages that place it and won't remove it while placed (T-088f2)", async () => {
    const GLOBAL = "7b3f4c1e-3b5d-4e7f-8a9b-0c1d2e3f4a5b";
    const ids = [GLOBAL];
    // Since T-131u2 a global block is placed on a page in the builder, as a widget.
    const BUILT = {
      id: "1d2c3b4a-5e6f-4a7b-8c9d-0e1f2a3b4c5d",
      title: "Visit",
      address: "/visit",
      blocks: [],
      layout: {
        sections: [
          {
            id: "sectiona01",
            kind: "section",
            children: [
              {
                id: "columna001",
                kind: "column",
                span: { desktop: 12 },
                children: [
                  {
                    id: "widgeta001",
                    kind: "widget",
                    widget: "global",
                    settings: { globalId: GLOBAL },
                  },
                ],
              },
            ],
          },
        ],
      },
    };
    const OPENING = {
      id: GLOBAL,
      name: "Opening hours",
      blocks: [{ type: "text", paragraphs: ["Tuesday to Saturday."] }],
    };
    const { put, store } = serverWith({ pages: [ABOUT] });
    vi.stubGlobal("crypto", { randomUUID: () => ids.shift() ?? "" });
    renderAt(`${DESIGN}/pages`);
    const user = userEvent.setup();
    await user.click(await screen.findByRole("button", { name: "Add a global block" }));
    await user.type(screen.getByRole("textbox", { name: /Name/ }), "Opening hours");
    await user.type(
      within(screen.getByRole("group", { name: "Block 1: Text" })).getByRole("textbox", {
        name: /Text/,
      }),
      "Tuesday to Saturday.",
    );
    await user.click(screen.getByRole("button", { name: "Save pages" }));
    expect(await screen.findByText("Pages saved in the draft. Publish to show them.")).toBeTruthy();
    // The global block is all that is sent; the page is as it was.
    expect(put()).toEqual({ globals: [OPENING], versions: { [GLOBAL]: 0 } });
    expect(store.whole()).toMatchObject({ pages: [ABOUT], globals: [OPENING] });

    // Placed on a page, in the builder: the list says where.
    cleanup();
    serverWith({ pages: [ABOUT, BUILT], globals: [OPENING] });
    renderAt(`${DESIGN}/pages`);
    const listed = await screen.findByRole("group", { name: "Global block: Opening hours" });
    expect(within(listed).getByText("On Visit")).toBeTruthy();
    const remove = within(listed).getByRole("button", { name: "Remove Opening hours" });
    expect(remove.hasAttribute("disabled") || remove.getAttribute("aria-disabled") === "true").toBe(
      true,
    );
    expect(within(listed).getByText(/take it off that page first/)).toBeTruthy();
  });

  it("removes a global block no page places, and shows the server's reasons by it", async () => {
    const GLOBAL = "7b3f4c1e-3b5d-4e7f-8a9b-0c1d2e3f4a5b";
    const globals = [
      { id: GLOBAL, name: "Old notice", blocks: [{ type: "text", paragraphs: ["Gone soon."] }] },
    ];
    const { put, store } = serverWith({ pages: [ABOUT], globals });
    store.refusals.push([
      422,
      {
        error: "invalid",
        issues: [
          {
            path: ["pages", "globals", 0, "name"],
            code: "duplicate_name",
            message: "Another global block is already named Old notice.",
          },
        ],
      },
    ]);
    renderAt(`${DESIGN}/pages`);
    const user = userEvent.setup();
    // A refusal about the global block is shown by it.
    await user.click(await screen.findByRole("button", { name: "Edit Old notice" }));
    await user.type(await screen.findByRole("textbox", { name: /Name/ }), " 2");
    await user.click(screen.getByRole("button", { name: "Save pages" }));
    expect(
      (await screen.findAllByText("Another global block is already named Old notice.")).length,
    ).toBeGreaterThan(0);
    // Said in the list too, while something else is being edited.
    await user.click(screen.getByRole("button", { name: "Create page" }));
    expect(await screen.findByText("This global block needs fixing: choose Edit.")).toBeTruthy();
    // Removed: the save says so, with the version it was read at.
    await user.click(screen.getByRole("button", { name: "Remove Old notice 2" }));
    expect(screen.getByText("This site has no global blocks yet.")).toBeTruthy();
    expect(screen.getByText("Taken off when you save: Old notice 2")).toBeTruthy();
    // The page begun meanwhile is left out again: never saved, it just goes.
    await user.click(
      (await moreOf(screen.getByRole("group", { name: "Page: A new page" }))).getByRole("button", {
        name: "Use Oculus's own home page",
      }),
    );
    await user.click(screen.getByRole("button", { name: "Delete it" }));
    await user.click(screen.getByRole("button", { name: "Save pages" }));
    expect(await screen.findByText("Pages saved in the draft. Publish to show them.")).toBeTruthy();
    expect(put()).toEqual({ remove: [GLOBAL], versions: { [GLOBAL]: 1 } });
    expect(store.whole()).toMatchObject({ pages: [ABOUT], globals: [] });
  });

  it("shows a global block as a page's popup, and won't remove it while shown (T-088g)", async () => {
    const GLOBAL = "7b3f4c1e-3b5d-4e7f-8a9b-0c1d2e3f4a5b";
    const globals = [
      { id: GLOBAL, name: "Holiday notice", blocks: [{ type: "text", paragraphs: ["Closed."] }] },
    ];
    const { put } = serverWith({ pages: [ABOUT], globals });
    renderAt(`${DESIGN}/pages`);
    const user = userEvent.setup();
    const about = await screen.findByRole("group", { name: "Page: About <i>us</i>" });
    await settingsOf(about);
    const popup = await screen.findByRole("group", { name: "Popup" });
    expect(within(popup).queryByRole("textbox", { name: /Popup title/ })).toBeNull();
    await user.type(within(popup).getByRole("combobox", { name: /Popup/ }), "holi");
    await user.click(await screen.findByRole("option", { name: "Holiday notice" }));
    await user.type(
      within(popup).getByRole("textbox", { name: /Popup title/ }),
      "Closed for the holidays",
    );
    await user.click(screen.getByRole("button", { name: "Save pages" }));
    expect(await screen.findByText("Pages saved in the draft. Publish to show them.")).toBeTruthy();
    expect(put()).toEqual({
      pages: [{ ...ABOUT, popup: { globalId: GLOBAL, title: "Closed for the holidays" } }],
      versions: { [ABOUT.id]: 1 },
    });
    const listed = await screen.findByRole("group", { name: "Global block: Holiday notice" });
    expect(await within(listed).findByText("On About <i>us</i>")).toBeTruthy();
    const remove = within(listed).getByRole("button", { name: "Remove Holiday notice" });
    expect(remove.hasAttribute("disabled") || remove.getAttribute("aria-disabled") === "true").toBe(
      true,
    );
    // Taken off again by its own button.
    await user.click(within(popup).getByRole("button", { name: "No popup" }));
    await user.click(screen.getByRole("button", { name: "Save pages" }));
    await waitFor(() => {
      expect(put()).toEqual({ pages: [ABOUT], versions: { [ABOUT.id]: 2 } });
    });
  });

  it("keeps what is typed while a save is on its way, and says it still waits (S-1456)", async () => {
    const { store, put } = serverWith({ pages: [ABOUT] });
    const answer = globalThis.fetch;
    let arrive: () => void = () => undefined;
    const slow = new Promise<void>((done) => {
      arrive = done;
    });
    vi.stubGlobal("fetch", async (...asked: Parameters<typeof fetch>) => {
      const reply = await answer(...asked);
      if (asked[1]?.method === "PUT") await slow;
      return reply;
    });
    renderAt(`${DESIGN}/pages`);
    const about = await screen.findByRole("group", { name: "Page: About <i>us</i>" });
    await settingsOf(about);
    const title = await screen.findByRole("textbox", { name: /Title/ });
    await userEvent.type(title, "!");
    await userEvent.click(screen.getByRole("button", { name: "Save pages" }));
    await userEvent.type(title, "?");
    arrive();
    const again = screen.getByRole<HTMLButtonElement>("button", { name: "Save pages" });
    await waitFor(() => {
      expect(again.disabled).toBe(false);
    });
    expect(store.whole().pages[0]).toMatchObject({ title: "About <i>us</i>!" });
    expect(screen.queryByText("Pages saved in the draft. Publish to show them.")).toBeNull();
    await userEvent.click(again);
    expect(await screen.findByText("Pages saved in the draft. Publish to show them.")).toBeTruthy();
    expect(put()).toMatchObject({ pages: [{ title: "About <i>us</i>!?" }] });
  });

  it("shows the server's refusal by the field, and the menus can link to a page", async () => {
    const { store } = serverWith({ pages: [ABOUT] }, undefined, {
      [`GET /api/sites/${SITE_1}/menus`]: [200, { menus: { main: [], footer: [] }, version: 0 }],
    });
    store.refusals.push([
      422,
      {
        error: "invalid",
        issues: [
          {
            path: ["pages", "pages", 0, "address"],
            code: "reserved_address",
            message: "Addresses starting /records are the public site's own. Choose another.",
          },
        ],
      },
    ]);
    const { router } = renderAt(`${DESIGN}/pages`);
    await settingsOf(await screen.findByRole("group", { name: "Page: About <i>us</i>" }));
    await userEvent.type(await screen.findByRole("textbox", { name: /Title/ }), "!");
    await userEvent.click(screen.getByRole("button", { name: "Save pages" }));
    expect(
      (await screen.findAllByText(/Addresses starting \/records are the public site's own/)).length,
    ).toBeGreaterThan(0);
    // The refused change isn't saved, so leaving it is asked about (S-1947).
    void router.navigate(`${DESIGN}/menus`);
    await userEvent.click(await screen.findByRole("button", { name: "Leave and lose my changes" }));
    // The site's pages are there to add; one added says so.
    await userEvent.click(await screen.findByRole("button", { name: "Add About <i>us</i>" }));
    expect(await screen.findByText("In the menu")).toBeTruthy();
    await userEvent.click(screen.getByRole("button", { name: "Edit About <i>us</i>" }));
    await userEvent.click(screen.getByRole("button", { name: "Change where it goes" }));
    await userEvent.click(screen.getByRole("button", { name: /Goes to/ }));
    await userEvent.click(await screen.findByRole("option", { name: "One of the site's pages" }));
    await userEvent.click(screen.getByRole("combobox", { name: /The page/ }));
    expect(await screen.findByRole("option", { name: "About <i>us</i> (/about)" })).toBeTruthy();
  });
});

describe("collection blocks in headers and footers (T-085c)", () => {
  it("aren't offered in headers and footers", async () => {
    server({
      [`GET /api/sites/${SITE_1}/theme`]: [200, { settings: VIEW }],
      [`GET /api/sites/${SITE_1}/header-footer`]: [
        200,
        { headerFooter: { header: { blocks: [] }, footer: { blocks: [] } }, version: 0 },
      ],
    });
    renderAt(`${DESIGN}/headers-footers`);
    await userEvent.click(await screen.findByRole("button", { name: /A new header block/ }));
    expect(await screen.findByRole("option", { name: "Heading" })).toBeTruthy();
    expect(screen.queryByRole("option", { name: "Item grid" })).toBeNull();
    expect(screen.queryByRole("option", { name: "Search box" })).toBeNull();
  });
});

describe("theme blocks in headers and footers (T-086c)", () => {
  it("aren't offered in headers and footers", async () => {
    server({
      [`GET /api/sites/${SITE_1}/theme`]: [200, { settings: VIEW }],
      [`GET /api/sites/${SITE_1}/header-footer`]: [
        200,
        { headerFooter: { header: { blocks: [] }, footer: { blocks: [] } }, version: 0 },
      ],
    });
    renderAt(`${DESIGN}/headers-footers`);
    await userEvent.click(await screen.findByRole("button", { name: /A new header block/ }));
    expect(await screen.findByRole("option", { name: "Heading" })).toBeTruthy();
    expect(screen.queryByRole("option", { name: "Postcard" })).toBeNull();
    expect(screen.queryByRole("option", { name: "Map" })).toBeNull();
    expect(screen.queryByRole("option", { name: "Decade bar" })).toBeNull();
  });
});

describe("exhibits kept by the Pages tab (T-088i1)", () => {
  it("leaves the site's exhibits as they were when a page is saved", async () => {
    const PAGE = {
      id: "6a2f4c1e-3b5d-4e7f-8a9b-0c1d2e3f4a5b",
      title: "The depot",
      address: "/depot",
      blocks: [],
    };
    const PART = {
      ...PAGE,
      id: "1d2c3b4a-5e6f-4a7b-8c9d-0e1f2a3b4c5d",
      title: "Arrival",
      address: "/depot/arrival",
    };
    const EXHIBIT = {
      id: "7f8a9b0c-1d2e-4f3a-8b4c-6d7e8f9a0b1c",
      title: "Saving the depot",
      coverPageId: PAGE.id,
      pageIds: [PART.id],
      opensOn: "2026-03-01",
    };
    const { put, store } = serverWith({ pages: [PAGE, PART], exhibits: [EXHIBIT] });
    renderAt(`${DESIGN}/pages`);
    // An exhibit's own pages are found by their words, or asked for by exhibit.
    await userEvent.type(await screen.findByRole("textbox", { name: "Find a page" }), "depot");
    const page = await screen.findByRole("group", { name: "Page: The depot" });
    await settingsOf(page);
    await userEvent.type(await screen.findByRole("textbox", { name: /Title/ }), "!");
    await userEvent.click(screen.getByRole("button", { name: "Save pages" }));
    expect(await screen.findByText("Pages saved in the draft. Publish to show them.")).toBeTruthy();
    const changed = { ...PAGE, title: "The depot!" };
    expect(put()).toEqual({ pages: [changed], versions: { [PAGE.id]: 1 } });
    expect(store.whole()).toMatchObject({ pages: [changed, PART], exhibits: [EXHIBIT] });
  });
});

describe("headers and footers (T-084f1)", () => {
  it("edits the header and footer as blocks and saves them as a draft", async () => {
    let draft: unknown = null;
    const sent = server({
      [`GET /api/sites/${SITE_1}/theme`]: [200, { settings: VIEW }],
      [`GET /api/sites/${SITE_1}/header-footer`]: [
        200,
        {
          headerFooter: {
            header: { blocks: [{ type: "text", paragraphs: ["Since <1909>"] }] },
            footer: { blocks: [] },
          },
          version: 2,
        },
      ],
      [`GET /api/sites/${SITE_1}/design`]: () => [
        200,
        { draft: { theme: null, headerFooter: draft } },
      ],
      [`PUT /api/sites/${SITE_1}/design/header-footer`]: (put) => {
        draft = {
          headerFooter: put.body,
          version: 1,
          basedOn: 2,
          changedAt: "2026-11-30T10:00:00.000Z",
        };
        return [200, { headerFooter: draft }];
      },
    });
    renderAt(`${DESIGN}/headers-footers`);
    const text = await screen.findByRole("group", { name: "Header block 1: Text" });
    expect(within(text).getByRole<HTMLTextAreaElement>("textbox", { name: /Text/ }).value).toBe(
      "Since <1909>",
    );
    await userEvent.click(screen.getByRole("button", { name: /A new footer block/ }));
    // No images in a header or footer.
    expect(screen.queryByRole("option", { name: "A record's image" })).toBeNull();
    await userEvent.click(await screen.findByRole("option", { name: "Heading" }));
    await userEvent.click(screen.getByRole("button", { name: "Add to the footer" }));
    await userEvent.type(
      within(screen.getByRole("group", { name: "Footer block 1: Heading" })).getByRole("textbox", {
        name: /Heading/,
      }),
      "Visit us",
    );
    await userEvent.click(screen.getByRole("button", { name: "Save header and footer" }));
    expect(
      await screen.findByText("Header and footer saved in the draft. Publish to show them."),
    ).toBeTruthy();
    const put = sent.find((x) => x.method === "PUT");
    expect(put?.headers["if-none-match"]).toBe("*");
    expect(put?.body).toEqual({
      header: { blocks: [{ type: "text", paragraphs: ["Since <1909>"] }] },
      footer: { blocks: [{ type: "heading", level: 2, text: "Visit us" }] },
    });
    expect(await screen.findByText("1 change not live yet")).toBeTruthy();
  });
});

describe("a header's elements (T-206a)", () => {
  it("are moved, added and taken out by buttons, with the menu locked", async () => {
    const sent = server({
      [`GET /api/sites/${SITE_1}/theme`]: [200, { settings: VIEW }],
      [`GET /api/sites/${SITE_1}/header-footer`]: [
        200,
        { headerFooter: { header: { blocks: [] }, footer: { blocks: [] } }, version: 0 },
      ],
      [`GET /api/sites/${SITE_1}/design`]: [200, { draft: { theme: null, headerFooter: null } }],
      [`PUT /api/sites/${SITE_1}/design/header-footer`]: (put) => [
        200,
        {
          headerFooter: {
            headerFooter: put.body,
            version: 1,
            basedOn: 0,
            changedAt: "2026-12-25T10:00:00.000Z",
          },
        },
      ],
    });
    renderAt(`${DESIGN}/headers-footers`);
    await userEvent.click(
      await screen.findByRole("button", { name: "Move, add or take out what is in the header" }),
    );
    const list = await screen.findByRole("list", { name: "Header elements" });
    const names = () =>
      within(list)
        .getAllByRole("listitem")
        .map((r) => r.querySelector("strong")?.textContent);
    expect(names()).toEqual(["Logo and site name", "Main menu"]);
    expect(within(list).queryByRole("button", { name: "Remove Main menu" })).toBeNull();
    await userEvent.click(
      within(list).getByRole("button", { name: "Locked: why Main menu always stays" }),
    );
    expect(
      await screen.findByText(
        "The menu is always in the header. You can move it, but not remove it.",
      ),
    ).toBeTruthy();
    await userEvent.click(within(list).getByRole("button", { name: "Move up: Main menu" }));
    expect(names()).toEqual(["Main menu", "Logo and site name"]);
    // The same from the keyboard, on the dots.
    within(list).getByRole("button", { name: "Drag Main menu" }).focus();
    await userEvent.keyboard("{ArrowDown}");
    expect(names()).toEqual(["Logo and site name", "Main menu"]);
    await userEvent.keyboard("{ArrowUp}");
    expect(names()).toEqual(["Main menu", "Logo and site name"]);
    await userEvent.click(screen.getByRole("button", { name: "Search box" }));
    await userEvent.click(within(list).getByRole("button", { name: "Remove Logo and site name" }));
    expect(names()).toEqual(["Main menu", "Search Form"]);
    await userEvent.click(screen.getByRole("button", { name: "Save header and footer" }));
    await screen.findByText("Header and footer saved in the draft. Publish to show them.");
    const body = JSON.stringify(sent.find((x) => x.method === "PUT")?.body);
    expect(body).toContain('"nav-menu"');
    expect(body).toContain('"search-form"');
    expect(body).not.toContain('"site-logo"');
  });
});

const RECORD = "7c1f4c1e-3b5d-4e7f-8a9b-000000000077";

describe("the header's picture (T-206b)", () => {
  it("offers what core allows", () => {
    expect([...BAND_COLORS]).toEqual([...HEADER_PICTURE_COLORS]);
    expect(HEIGHTS).toEqual(HEADER_PICTURE_HEIGHTS);
  });

  it("is chosen, described, sized and placed, and saved with the header", async () => {
    const MEDIA_ID = "0b6e4a8e-6f1d-4c3a-9b2e-1d5f7a9c3e21";
    const sent = server({
      [`GET /api/sites/${SITE_1}/theme`]: [200, { settings: VIEW }],
      [`GET /api/sites/${SITE_1}/media`]: [
        200,
        {
          media: [
            {
              ...{ id: MEDIA_ID, size: 10, mediaType: "image/png", width: 1200, height: 300 },
              ...{ description: "The invented depot", version: 1, scan: "clean" },
              setAt: "2026-12-25T10:00:00.000Z",
            },
          ],
        },
      ],
      [`GET /api/sites/${SITE_1}/header-footer`]: [
        200,
        { headerFooter: { header: { blocks: [] }, footer: { blocks: [] } }, version: 0 },
      ],
      [`GET /api/sites/${SITE_1}/design`]: [200, { draft: { theme: null, headerFooter: null } }],
      [`PUT /api/sites/${SITE_1}/design/header-footer`]: (put) => [
        200,
        {
          headerFooter: {
            headerFooter: put.body,
            version: 1,
            basedOn: 0,
            changedAt: "2026-12-25T10:00:00.000Z",
          },
        },
      ],
    });
    renderAt(`${DESIGN}/headers-footers`);
    const pick = async (field: RegExp, option: string) => {
      await userEvent.click(await screen.findByRole("button", { name: field }));
      await userEvent.click(await screen.findByRole("option", { name: option }));
    };
    await pick(/What it is/, "A picture");
    await userEvent.click(await screen.findByRole("radio", { name: "The invented depot" }));
    const said = screen.getByRole<HTMLInputElement>("textbox", { name: /What the picture shows/ });
    expect(said.value).toBe("The invented depot");
    fireEvent.change(screen.getByRole("slider", { name: /Height on a phone/ }), {
      target: { value: "80" },
    });
    // Behind the menu, it is made high enough to be seen around it.
    await pick(/Where it goes/, "Behind the menu");
    expect(screen.getByRole("slider", { name: "Height on a computer: 200 pixels" })).toBeTruthy();
    await userEvent.click(screen.getByRole("button", { name: "Save header and footer" }));
    await screen.findByText("Header and footer saved in the draft. Publish to show them.");
    const body = sent.find((x) => x.method === "PUT")?.body as {
      header: { picture: unknown; blocks: unknown };
    };
    expect(body.header).toEqual({
      blocks: [],
      picture: {
        kind: "image",
        mediaId: MEDIA_ID,
        description: "The invented depot",
        height: 200,
        phoneHeight: 80,
        place: "behind",
      },
    });
  });
});

describe("the home page's own header, and a menu that stays in view (T-209a)", () => {
  const BUILT = { v: 1, elements: [] };
  const LOOK = { kind: "color", color: "accent", height: 80 };
  const open = (header: object) => {
    const sent = server({
      [`GET /api/sites/${SITE_1}/theme`]: [200, { settings: VIEW }],
      [`GET /api/sites/${SITE_1}/header-footer`]: [
        200,
        { headerFooter: { header, footer: { blocks: [] } }, version: 1 },
      ],
      [`GET /api/sites/${SITE_1}/design`]: [200, { draft: { theme: null, headerFooter: null } }],
      [`PUT /api/sites/${SITE_1}/design/header-footer`]: (put) => [
        200,
        {
          headerFooter: {
            headerFooter: put.body,
            version: 1,
            basedOn: 1,
            changedAt: "2026-12-26T10:00:00.000Z",
          },
        },
      ],
    });
    renderAt(`${DESIGN}/headers-footers`);
    const saved = async () => {
      await userEvent.click(screen.getByRole("button", { name: "Save header and footer" }));
      await screen.findByText("Header and footer saved in the draft. Publish to show them.");
      return (sent.filter((x) => x.method === "PUT").at(-1)?.body as { header: unknown }).header;
    };
    return { saved };
  };

  it("keeps a record's picture (S-2950), with what it shows, until it is taken off", async () => {
    const record = { kind: "image", recordId: RECORD, description: "The depot", height: 240 };
    const { saved } = open({ blocks: [], picture: record });
    const own = await screen.findByRole("group", { name: "A picture from the archive" });
    const shows = within(own).getByRole("textbox", { name: "What the picture shows" });
    await userEvent.type(shows, ", 1910");
    expect(await saved()).toEqual({
      blocks: [],
      picture: { ...record, description: "The depot, 1910" },
    });
    await userEvent.clear(shows);
    expect(await saved()).toEqual({
      blocks: [],
      picture: { kind: "image", recordId: RECORD, decorative: true, height: 240 },
    });
    await userEvent.click(within(own).getByRole("button", { name: "Take the picture off" }));
    expect(within(own).queryByRole("textbox")).toBeNull();
  });

  it("starts as the picture there is, is changed by itself, and goes again", async () => {
    const { saved } = open({ blocks: [], picture: LOOK });
    const own = await screen.findByRole("checkbox", {
      name: "The home page has its own header",
    });
    expect(screen.getAllByRole("button", { name: /What it is/ })).toHaveLength(1);
    await userEvent.click(own);
    expect(await saved()).toEqual({ blocks: [], picture: LOOK, homePicture: LOOK });
    const home = screen.getByRole("group", { name: "Header picture, on the home page" });
    fireEvent.change(within(home).getByRole("slider", { name: /Height on a computer/ }), {
      target: { value: "400" },
    });
    await userEvent.click(screen.getByRole("checkbox", { name: "The menu stays in view" }));
    expect(await saved()).toEqual({
      blocks: [],
      picture: LOOK,
      homePicture: { ...LOOK, height: 400 },
      sticky: true,
    });
    await userEvent.click(own);
    expect(await saved()).toEqual({ blocks: [], picture: LOOK, sticky: true });
  });

  it("is kept with a header made in the page builder, and can be taken off it", async () => {
    const { saved } = open({ blocks: [], blueprint: BUILT, homePicture: LOOK, sticky: true });
    await userEvent.click(await screen.findByRole("checkbox", { name: "The menu stays in view" }));
    expect(await saved()).toEqual({ blocks: [], blueprint: BUILT, homePicture: LOOK });
  });
});

describe("the dated notice (T-088b)", () => {
  function noticeServer(notice: unknown, put: (s: Sent) => Reply) {
    return server({
      [`GET /api/sites/${SITE_1}/theme`]: [200, { settings: VIEW }],
      [`GET /api/sites/${SITE_1}/header-footer`]: [
        200,
        {
          headerFooter: { header: { blocks: [] }, footer: { blocks: [] }, notice },
          version: 1,
        },
      ],
      [`PUT /api/sites/${SITE_1}/design/header-footer`]: put,
    });
  }
  const local = (instant: string) => {
    const d = new Date(instant);
    const p = (n: number) => String(n).padStart(2, "0");
    return `${String(d.getFullYear())}-${p(d.getMonth() + 1)}-${p(d.getDate())}T${p(d.getHours())}:${p(d.getMinutes())}`;
  };
  const saved = (put: Sent): Reply => [
    200,
    {
      headerFooter: {
        headerFooter: put.body,
        version: 1,
        basedOn: 1,
        changedAt: "2026-11-30T10:00:00.000Z",
      },
    },
  ];

  it("shows the live notice in local time, and saves a change as UTC instants", async () => {
    const live = {
      text: "Closed early",
      startsAt: "2026-12-24T06:00:00.000Z",
      endsAt: "2026-12-25T06:00:00.000Z",
    };
    const sent = noticeServer(live, saved);
    renderAt(`${DESIGN}/headers-footers`);
    const text = await screen.findByRole<HTMLInputElement>("textbox", { name: "What it says" });
    expect(text.value).toBe("Closed early");
    const starts = screen.getByLabelText<HTMLInputElement>("Show it from");
    expect(starts.value).toBe(local(live.startsAt));
    expect(starts.type).toBe("datetime-local");
    expect(screen.getByLabelText<HTMLInputElement>("Until").value).toBe(local(live.endsAt));
    await userEvent.clear(text);
    await userEvent.type(text, "Closed <all> day");
    await userEvent.click(screen.getByRole("button", { name: "Save header and footer" }));
    expect(
      await screen.findByText("Header and footer saved in the draft. Publish to show them."),
    ).toBeTruthy();
    expect(sent.find((x) => x.method === "PUT")?.body).toEqual({
      header: { blocks: [] },
      footer: { blocks: [] },
      notice: { ...live, text: "Closed <all> day" },
    });
  });

  it("sends no notice when all three are emptied, and shows the server's reasons by the notice", async () => {
    let calls = 0;
    const sent = noticeServer(
      { text: "Closed", startsAt: "2026-12-24T06:00:00.000Z", endsAt: "2026-12-25T06:00:00.000Z" },
      (put) => {
        calls += 1;
        if (calls === 1) {
          return [
            422,
            {
              error: "invalid",
              issues: [
                {
                  path: ["headerFooter", "notice", "endsAt"],
                  code: "ends_before_start",
                  message: "A notice ends after it starts.",
                },
              ],
            },
          ];
        }
        return saved(put);
      },
    );
    renderAt(`${DESIGN}/headers-footers`);
    await screen.findByRole("textbox", { name: "What it says" });
    await userEvent.click(screen.getByRole("button", { name: "Save header and footer" }));
    expect((await screen.findAllByText("A notice ends after it starts.")).length).toBeGreaterThan(
      0,
    );
    await userEvent.clear(screen.getByRole("textbox", { name: "What it says" }));
    await userEvent.clear(screen.getByLabelText("Show it from"));
    await userEvent.clear(screen.getByLabelText("Until"));
    await userEvent.click(screen.getByRole("button", { name: "Save header and footer" }));
    expect(
      await screen.findByText("Header and footer saved in the draft. Publish to show them."),
    ).toBeTruthy();
    expect(sent.filter((x) => x.method === "PUT").at(-1)?.body).toEqual({
      header: { blocks: [] },
      footer: { blocks: [] },
    });
  });
});

describe("starter themes (T-081c)", () => {
  it("are offered to system managers only, and installed with one click", async () => {
    let installed = false;
    const routes = {
      [`GET /api/sites/${SITE_1}/theme`]: [200, { settings: null }] as Reply,
      "GET /api/themes/starters": () =>
        [
          200,
          {
            starters: installed
              ? []
              : [{ key: "plain-access", name: "Plain <Access>", description: "The floor." }],
          },
        ] as Reply,
      "POST /api/themes/starters/plain-access": () => {
        installed = true;
        return [201, { theme: { key: "plain-access" }, revision: 1, warnings: [] }] as Reply;
      },
    };
    server(routes);
    renderAt(`${DESIGN}/themes`);
    await screen.findByRole("button", { name: "Apply Reading Room" });
    expect(screen.queryByRole("heading", { name: "More themes" })).toBeNull();
    cleanup();
    const sent = fakeServer({
      "GET /api/me": [200, { ...me([A1]), systemAdmin: true }],
      "GET /api/working-site": [200, { createKinds: ["object"], review: false }],
      "GET /api/themes": [200, { themes: THEMES }],
      [`GET /api/sites/${SITE_1}/logo`]: [404, { error: "not_found" }],
      [`GET /api/sites/${SITE_1}/design`]: [200, { draft: { theme: null } }],
      ...routes,
    });
    renderAt(`${DESIGN}/themes`);
    expect(await screen.findByRole("heading", { name: "More themes" })).toBeTruthy();
    expect(screen.getByText("Plain <Access>")).toBeTruthy();
    await userEvent.click(screen.getByRole("button", { name: "Install Plain <Access>" }));
    expect(
      await screen.findByText("Plain <Access> is installed. Sites can choose it now."),
    ).toBeTruthy();
    expect(
      sent.some((x) => x.method === "POST" && x.path === "/api/themes/starters/plain-access"),
    ).toBe(true);
  });
});

describe("the designed themes, all offered (T-110c)", () => {
  const STARTERS = [
    {
      key: "timeline",
      name: "Timeline",
      description: "Navy and parchment.",
      notes: "Designed around the Decade bar block: add it to a page in the Pages tab.",
      colors: {
        page: "#f7f4ec",
        surface: "#ffffff",
        accent: "#e6c15a",
        headerBackground: "#1b2a4a",
        // Never reaches the page: only a checked #rrggbb is drawn.
        text: "red;background:url(https://evil.example/x)",
      },
    },
    { key: "ledger", name: "<b>Ledger</b>", notes: "<script>x</script>" },
  ];

  function serve(installed: { all: boolean }) {
    return fakeServer({
      "GET /api/me": [200, { ...me([A1]), systemAdmin: true }],
      "GET /api/working-site": [200, { createKinds: ["object"], review: false }],
      "GET /api/themes": [200, { themes: THEMES }],
      [`GET /api/sites/${SITE_1}/logo`]: [404, { error: "not_found" }],
      [`GET /api/sites/${SITE_1}/design`]: [200, { draft: { theme: null } }],
      [`GET /api/sites/${SITE_1}/theme`]: [200, { settings: null }],
      "GET /api/themes/starters": () => [200, { starters: installed.all ? [] : STARTERS }] as Reply,
      "POST /api/themes/starters": () => {
        installed.all = true;
        return [200, { installed: ["timeline", "ledger"] }] as Reply;
      },
    });
  }

  it("shows each with its swatch, description and notes as text, and installs all with one click", async () => {
    const sent = serve({ all: false });
    const { container } = renderAt(`${DESIGN}/themes`);
    expect(await screen.findByRole("heading", { name: "More themes" })).toBeTruthy();
    expect(
      screen.getByText("Designed around the Decade bar block: add it to a page in the Pages tab."),
    ).toBeTruthy();
    expect(screen.getByText("<b>Ledger</b>")).toBeTruthy();
    expect(screen.getByText("<script>x</script>")).toBeTruthy();
    expect(container.querySelector("script")).toBeNull();
    // Four checked colours drawn for Timeline; the bad one isn't.
    const card = screen.getByRole("heading", { name: "Timeline" }).closest("li");
    const fills = [...(card?.querySelectorAll("rect") ?? [])].map((r) => r.getAttribute("fill"));
    expect(fills).toEqual(["#f7f4ec", "#ffffff", "#e6c15a", "#1b2a4a"]);
    expect(container.innerHTML).not.toContain("evil.example");
    // The live region is there before its message, so it is announced.
    const live = container.querySelector('[aria-live="polite"]');
    expect(live?.textContent).toBe("");
    await userEvent.click(screen.getByRole("button", { name: "Install all 2 themes" }));
    expect(
      await screen.findByText("2 themes are installed. Sites can choose them now."),
    ).toBeTruthy();
    expect(sent.some((x) => x.method === "POST" && x.path === "/api/themes/starters")).toBe(true);
  });

  it("reads the list again after Install all is refused, as some may be installed", async () => {
    const sent = fakeServer({
      "GET /api/me": [200, { ...me([A1]), systemAdmin: true }],
      "GET /api/working-site": [200, { createKinds: ["object"], review: false }],
      "GET /api/themes": [200, { themes: THEMES }],
      [`GET /api/sites/${SITE_1}/logo`]: [404, { error: "not_found" }],
      [`GET /api/sites/${SITE_1}/design`]: [200, { draft: { theme: null } }],
      [`GET /api/sites/${SITE_1}/theme`]: [200, { settings: null }],
      "GET /api/themes/starters": [200, { starters: STARTERS }],
      "POST /api/themes/starters": [500, { error: "internal" }],
    });
    renderAt(`${DESIGN}/themes`);
    await userEvent.click(await screen.findByRole("button", { name: "Install all 2 themes" }));
    await waitFor(() => {
      expect(
        sent.filter((x) => x.method === "GET" && x.path === "/api/themes/starters").length,
      ).toBeGreaterThanOrEqual(2);
    });
  });
});

describe("the edit bar (T-087a)", () => {
  const ABOUT = {
    id: "6a2f4c1e-3b5d-4e7f-8a9b-0c1d2e3f4a5b",
    title: "About",
    address: "/about",
    blocks: [],
  };
  const PASS = "https://archive.example.org/site/editor?pass=abc_-1&to=%2F";

  function fakeTab() {
    const tab = { opener: {} as unknown, location: { href: "" }, close: vi.fn() };
    const open = vi.fn(() => tab);
    vi.stubGlobal("open", open);
    return { tab, open };
  }

  it("opens the site in a new tab from a pass, with no way back to the admin", async () => {
    const sent = server({
      [`GET /api/sites/${SITE_1}/theme`]: [200, { settings: VIEW }],
      [`POST /api/sites/${SITE_1}/editor-pass`]: [200, { url: PASS }],
    });
    const { tab, open } = fakeTab();
    renderAt(`${DESIGN}/start`);
    await userEvent.click(
      await screen.findByRole("button", { name: "View the site with the edit bar" }),
    );
    await waitFor(() => {
      expect(tab.location.href).toBe(PASS);
    });
    expect(open).toHaveBeenCalledWith("", "_blank");
    expect(tab.opener).toBeNull();
    const post = sent.find((x) => x.method === "POST");
    expect(post?.body).toEqual({});
    expect(post?.headers["x-oculus-csrf"]).toBeDefined();
  });

  it("says so when the site has no public address, and closes the tab", async () => {
    server({
      [`GET /api/sites/${SITE_1}/theme`]: [200, { settings: VIEW }],
      [`POST /api/sites/${SITE_1}/editor-pass`]: [409, { error: "no_public_host" }],
    });
    const { tab } = fakeTab();
    renderAt(`${DESIGN}/start`);
    await userEvent.click(
      await screen.findByRole("button", { name: "View the site with the edit bar" }),
    );
    expect(
      await screen.findByText(/has no public address yet, so it can't be opened/),
    ).toBeTruthy();
    expect(tab.close).toHaveBeenCalled();
    expect(tab.location.href).toBe("");
  });

  it("never sends the tab to a link that isn't the server's pass link", async () => {
    server({
      [`GET /api/sites/${SITE_1}/theme`]: [200, { settings: VIEW }],
      [`POST /api/sites/${SITE_1}/editor-pass`]: [200, { url: "javascript:alert(1)" }],
    });
    const { tab } = fakeTab();
    renderAt(`${DESIGN}/start`);
    await userEvent.click(
      await screen.findByRole("button", { name: "View the site with the edit bar" }),
    );
    expect(await screen.findByText("Something went wrong. Try again.")).toBeTruthy();
    expect(tab.close).toHaveBeenCalled();
    expect(tab.location.href).toBe("");
  });

  it("isn't offered to someone who can't change the design", async () => {
    server({ [`GET /api/sites/${SITE_1}/theme`]: [404, { error: "not_found" }] });
    renderAt(`${DESIGN}/start`);
    expect(await screen.findByText(/Only this site's managers/)).toBeTruthy();
    expect(screen.queryByRole("button", { name: "View the site with the edit bar" })).toBeNull();
  });

  it("opens the page named by the bar's Edit page in the Pages tab", async () => {
    serverWith({ pages: [ABOUT] });
    renderAt(`${DESIGN}/pages?page=${ABOUT.id}`);
    const about = await screen.findByRole("group", { name: "Page: About" });
    expect((await screen.findByRole<HTMLInputElement>("textbox", { name: /Title/ })).value).toBe(
      "About",
    );
    expect(
      (await moreOf(about)).getByRole("button", { name: "Name, address and settings" }),
    ).toHaveProperty("disabled", true);
    cleanup();
    // A page that isn't there: none opened.
    renderAt(`${DESIGN}/pages?page=1d2c3b4a-5e6f-4a7b-8c9d-0e1f2a3b4c5d`);
    await screen.findByRole("group", { name: "Page: About" });
    expect(screen.queryByRole("textbox", { name: /Title/ })).toBeNull();
  });
});

describe("legal pages in the Pages tab (T-088d)", () => {
  const PRIVACY = {
    id: "7b3c5d2e-4c6e-4f80-9bac-1d2e3f4a5b6c",
    title: "Our privacy notice",
    address: "/privacy",
    blocks: [],
  };

  it("shows the three fixed places and adds a missing one at its address", async () => {
    const { put, store } = serverWith({ pages: [PRIVACY] });
    vi.stubGlobal("crypto", { randomUUID: () => "8c4d6e3f-5d7f-4a91-8cbd-2e3f4a5b6c7d" });
    renderAt(`${DESIGN}/pages`);
    const legal = await screen.findByRole("region", { name: "Legal pages" });
    expect(within(legal).getByText('The page "Our privacy notice"')).toBeTruthy();
    expect(within(legal).queryByRole("button", { name: "Add the privacy notice" })).toBeNull();
    expect(within(legal).getByRole("button", { name: "Add the terms of use" })).toBeTruthy();
    await userEvent.click(
      within(legal).getByRole("button", { name: "Add the accessibility statement" }),
    );
    expect(screen.getByRole<HTMLInputElement>("textbox", { name: /Address/ }).value).toBe(
      "/accessibility",
    );
    expect(
      within(legal).queryByRole("button", { name: "Add the accessibility statement" }),
    ).toBeNull();
    await userEvent.click(screen.getByRole("button", { name: "Save pages" }));
    await screen.findByText("Pages saved in the draft. Publish to show them.");
    const [added, ...others] = (put() as { pages: Record<string, unknown>[] }).pages;
    expect(others).toEqual([]);
    expect(store.whole().pages[0]).toEqual(PRIVACY);
    expect(added).toMatchObject({
      id: "8c4d6e3f-5d7f-4a91-8cbd-2e3f4a5b6c7d",
      title: "Accessibility statement",
      address: "/accessibility",
      blocks: [],
      // A draft until its text, which it always keeps, is written (T-205b).
      draft: true,
      locks: [{ name: "Legal text" }],
    });
    expect(JSON.stringify(added?.blueprint)).toContain("[The page's wording]");
  });
});

describe("How to read our records in the Pages tab (S-426)", () => {
  it("adds the page with its wording once, for the person to edit", async () => {
    const { put } = serverWith({});
    renderAt(`${DESIGN}/pages`);
    const reading = () => screen.getByRole("group", { name: "Page: How to read our records" });
    await screen.findByRole("group", { name: "Page: How to read our records" });
    expect(within(reading()).getByText("Not made yet")).toBeTruthy();
    await userEvent.click(
      within(reading()).getByRole("button", { name: "Start How to read our records" }),
    );
    await waitFor(() => {
      expect(within(reading()).queryByRole("button", { name: /^Start/ })).toBeNull();
    });
    expect(within(reading()).getByText("/how-to-read-our-records")).toBeTruthy();
    expect(screen.getByRole<HTMLInputElement>("textbox", { name: /Title/ }).value).toBe(
      "How to read our records",
    );
    await userEvent.click(screen.getByRole("button", { name: "Save pages" }));
    await screen.findByText("Pages saved in the draft. Publish to show them.");
    const sent = put() as { pages: { address: string; blueprint?: unknown }[] };
    expect(sent.pages.map((p) => p.address)).toEqual(["/how-to-read-our-records"]);
    expect(JSON.stringify(sent.pages[0]?.blueprint)).toContain("[Children on a pier]");
  });
});

describe("the legal pages' starter wording in the Pages tab (T-102)", () => {
  const VISIT = {
    id: "2e5a7c9b-1d3f-4b6a-8c0e-4f6a8b0c2d4e",
    title: "Visit",
    address: "/visit",
    blocks: [{ type: "map", places: [{ recordId: "0b1c2d3e-4f5a-4b6c-8d7e-9f0a1b2c3d4e" }] }],
  };
  const NEW_ID = "9d5e7f4a-6e8a-4ba2-9dce-3f4a5b6c7d8e";

  function legalServer(access: "open" | "password") {
    const { put } = serverWith({ pages: [VISIT] }, undefined, {
      [`GET /api/sites/${SITE_1}/public-access`]: [
        200,
        { access, version: 1, passwordSet: access === "password", effective: access },
      ],
    });
    vi.stubGlobal("crypto", { randomUUID: () => NEW_ID });
    return put;
  }

  it("starts a privacy notice from the wording, with only the features the site uses", async () => {
    const sent = legalServer("password");
    renderAt(`${DESIGN}/pages`);
    const legal = await screen.findByRole("region", { name: "Legal pages" });
    expect(
      within(legal).getByText(/have your organization's own attorney check each page/),
    ).toBeTruthy();
    const uses = within(legal).getByRole("group", { name: /This site uses/ });
    // Ticked from the site's settings (Password) and pages (the map); the rest not.
    await waitFor(() => {
      expect(
        within(uses).getByRole<HTMLInputElement>("checkbox", { name: /visitor password/ }).checked,
      ).toBe(true);
    });
    expect(within(uses).getByRole<HTMLInputElement>("checkbox", { name: "Maps" }).checked).toBe(
      true,
    );
    expect(
      within(uses).getByRole<HTMLInputElement>("checkbox", { name: "Popups that visitors close" })
        .checked,
    ).toBe(false);
    expect(
      within(uses).getByRole<HTMLInputElement>("checkbox", { name: /online deed of gift/ }).checked,
    ).toBe(false);
    expect(
      within(uses).getByText(/Chosen from the site's settings and pages: A visitor password/),
    ).toBeTruthy();
    await userEvent.click(
      within(legal).getByRole("button", {
        name: "Add the privacy notice from the starter wording",
      }),
    );
    expect(screen.getByRole<HTMLInputElement>("textbox", { name: /Address/ }).value).toBe(
      "/privacy",
    );
    // The brackets still to fill in are listed above the fields.
    expect(screen.getByText(/Still in square brackets on this page/)).toBeTruthy();
    expect(screen.getAllByText("[organization name]").length).toBeGreaterThan(0);
    await userEvent.click(screen.getByRole("button", { name: "Save pages" }));
    await screen.findByText("Pages saved in the draft. Publish to show them.");
    const body = sent() as {
      pages: { address: string; blocks: PageBlockSent[]; blueprint?: PageBlockSent }[];
    };
    const privacy = body.pages.find((p) => p.address === "/privacy");
    expect(privacy).toBeDefined();
    // A builder page since T-131u2: the starter wording is its widgets.
    expect(privacy?.blocks).toEqual([]);
    const words = JSON.stringify(privacy?.blueprint);
    expect(words).toContain('"widgetType":"heading"');
    expect(words).toContain("protected by a password and you enter it");
    expect(words).toContain("The map's picture tiles are loaded by your browser");
    expect(words).not.toContain("If you close an announcement box");
    expect(words).not.toContain("When you send us a form");
    expect(words).not.toContain("fill in our deed of gift form");
    expect(words).not.toContain("Include only if");
    expect(words).not.toContain("**");
  });

  it("follows the editor's ticks, and adds an empty page as before", async () => {
    const sent = legalServer("open");
    renderAt(`${DESIGN}/pages`);
    const legal = await screen.findByRole("region", { name: "Legal pages" });
    const uses = within(legal).getByRole("group", { name: /This site uses/ });
    await userEvent.click(within(uses).getByRole("checkbox", { name: "Maps" }));
    await userEvent.click(within(uses).getByRole("checkbox", { name: /online deed of gift/ }));
    await userEvent.click(
      within(legal).getByRole("button", {
        name: "Add the privacy notice from the starter wording",
      }),
    );
    await userEvent.click(screen.getByRole("button", { name: "Save pages" }));
    await screen.findByText("Pages saved in the draft. Publish to show them.");
    const words = JSON.stringify(sent());
    expect(words).not.toContain("The map's picture tiles");
    expect(words).not.toContain("protected by a password");
    expect(words).toContain("fill in our deed of gift form");
  });

  it("shows no bracket list for an ordinary page", async () => {
    legalServer("open");
    renderAt(`${DESIGN}/pages`);
    const legal = await screen.findByRole("region", { name: "Legal pages" });
    await userEvent.click(within(legal).getByRole("button", { name: "Add the terms of use" }));
    // An empty legal page asks for its wording; an ordinary page has no such list.
    expect(screen.getAllByText("[The page's wording]").length).toBeGreaterThan(0);
    const visit = await screen.findByRole("group", { name: "Page: Visit" });
    await settingsOf(visit);
    await waitFor(() => {
      expect(screen.getByRole<HTMLInputElement>("textbox", { name: /Address/ }).value).toBe(
        "/visit",
      );
    });
    expect(screen.queryByText(/Still in square brackets/)).toBeNull();
  });
});

describe("every page in the Pages tab (T-205d)", () => {
  const own = (n: number, title: string, address: string, extra: object = {}) => ({
    id: `3f6a8c0e-2b4d-4f6a-8c0e-00000000000${String(n)}`,
    title,
    address,
    blocks: [],
    ...extra,
  });
  const ABOUT = own(1, "Our story", "/about");
  const PICNIC = own(2, "Picnic", "/picnic");
  const PRIVACY = own(3, "Privacy notice", "/privacy", { draft: true });
  const view = (pages: object[], extra: object = {}): WholePages => ({ pages, ...extra });
  const pagesServer = (draft?: WholePages) => serverWith(view([ABOUT, PICNIC]), draft);
  const row = (name: string) => screen.findByRole("group", { name: `Page: ${name}` });

  const show = async (list: RegExp) =>
    userEvent.click(await screen.findByRole("button", { name: list }));

  it("shows one short list at a time, each page with its state, and Remove only on added ones", async () => {
    pagesServer(view([ABOUT, PICNIC, PRIVACY], { hidden: ["books"] }));
    renderAt(`${DESIGN}/pages`);
    const all = () =>
      screen
        .getAllByRole("group", { name: /^Page: / })
        .map((g) => (g.getAttribute("aria-label") ?? "").replace("Page: ", ""));
    const states = async (list: readonly (readonly [string, string])[]) => {
      for (const [name, state] of list)
        expect(within(await row(name)).getByText(state), name).toBeTruthy();
    };
    await states([
      ["Our story", "Live"],
      ["Privacy notice", "Draft"],
      ["Contact", "Not made yet"],
      ["Picnic", "Live"],
    ]);
    expect(screen.queryByRole("group", { name: "Page: Browse" })).toBeNull();
    expect((await moreOf(await row("Our story"))).queryByRole("button", { name: "Delete" })).toBe(
      null,
    );
    expect(
      (await moreOf(await row("Picnic"))).getByRole("button", { name: "Delete" }),
    ).toBeTruthy();
    // Only one that is there is a draft.
    await show(/^Drafts \(1\)$/);
    expect(all()).toEqual(["Privacy notice"]);
    await show(/^Built-in pages$/);
    await states([
      ["Home", "Live"],
      ["Browse", "Live"],
      ["Books", "Hidden"],
      ["News", "Live"],
      ["Item", "Live"],
      ["Page not found", "Live"],
    ]);
    expect(within(await row("News")).getByText("/news · Lists your news")).toBeTruthy();
    // Only those that may be hidden have the switch, under More.
    const switches: string[] = [];
    for (const name of all()) {
      const more = within(await row(name)).queryByRole("button", { name: /^More for / });
      if (more === null) continue;
      await userEvent.click(more);
      const found = within(await row(name)).queryByRole("button", { name: /^(Hide|Show) / });
      if (found !== null) switches.push(found.getAttribute("aria-label") ?? "");
    }
    expect(switches.sort()).toEqual([
      "Hide Deed of gift",
      "Hide Dictionary",
      "Hide Events",
      "Hide Exhibits",
      "Hide Lessons",
      "Hide Map",
      "Hide News",
      "Hide Newspapers",
      "Hide Partner collections",
      "Show Books",
    ]);
    // Browse is arranged from Edit, and from More as before.
    const parts = `${DESIGN}/pages/browse/parts`;
    const browse = await moreOf(await row("Browse"));
    expect(browse.getByRole("link", { name: "Edit Browse" }).getAttribute("href")).toBe(parts);
    expect(browse.getByRole("link", { name: "Arrange Browse" }).getAttribute("href")).toBe(parts);
  });

  it("hides and shows a page, and saves that with the pages", async () => {
    const { put } = pagesServer(view([ABOUT], { hidden: ["books"] }));
    renderAt(`${DESIGN}/pages`);
    await show(/^Built-in pages$/);
    await userEvent.click(
      (await moreOf(await row("Events"))).getByRole("button", { name: "Hide Events" }),
    );
    await userEvent.click(
      (await moreOf(await row("Books"))).getByRole("button", { name: "Show Books" }),
    );
    expect(within(await row("Events")).getByText("Hidden")).toBeTruthy();
    await userEvent.click(screen.getByRole("button", { name: "Save pages" }));
    await screen.findByText("Pages saved in the draft. Publish to show them.");
    // Neither list is sent whole: only what was hidden and shown.
    expect(put()).toEqual({ hide: ["events"], show: ["books"], versions: {} });
  });

  it("starts a standard page the site lacks as a draft, which its editor marks as ready", async () => {
    const { put } = pagesServer();
    renderAt(`${DESIGN}/pages`);
    await userEvent.click(
      within(await row("Contact")).getByRole("button", { name: "Start Contact" }),
    );
    expect((await screen.findByRole<HTMLInputElement>("textbox", { name: /Address/ })).value).toBe(
      "/contact",
    );
    const check = screen.getByRole<HTMLInputElement>("checkbox", { name: /still a draft/ });
    expect(check.checked).toBe(true);
    await userEvent.click(check);
    await userEvent.click(screen.getByRole("button", { name: "Save pages" }));
    await screen.findByText("Pages saved in the draft. Publish to show them.");
    const body = put() as {
      pages: { address: string; draft?: boolean; locks?: { name: string }[] }[];
    };
    const contact = body.pages.find((p) => p.address === "/contact");
    expect(contact?.draft).toBeUndefined();
    expect(contact?.locks?.map((l) => l.name)).toEqual(["Contact details", "Contact form"]);
    // A standard page visitors see has no such choice.
    await settingsOf(await row("Our story"));
    await waitFor(() => {
      expect(screen.getByRole<HTMLInputElement>("textbox", { name: /Address/ }).value).toBe(
        "/about",
      );
    });
    expect(screen.queryByRole("checkbox", { name: /still a draft/ })).toBeNull();
  });

  it("finds any page by its words, whichever list is open", async () => {
    pagesServer(view([ABOUT, PICNIC], { hidden: ["books"] }));
    renderAt(`${DESIGN}/pages`);
    await row("Picnic");
    const find = screen.getByRole("textbox", { name: "Find a page" });
    await userEvent.type(find, "pic");
    expect(await row("Picnic")).toBeTruthy();
    expect(screen.queryByRole("group", { name: "Page: Our story" })).toBeNull();
    // A built-in one is found from here too.
    await userEvent.clear(find);
    await userEvent.type(find, "brow");
    expect(await row("Browse")).toBeTruthy();
    await userEvent.type(find, "zzz");
    expect(await screen.findByText("No page matches. Try another word or list.")).toBeTruthy();
  });

  it("asks for no publish when only drafts are left, and says so", async () => {
    pagesServer(view([ABOUT, PICNIC, PRIVACY]));
    renderAt(`${DESIGN}/pages`);
    expect(
      await screen.findByText("1 page is still a draft. Everything else is live."),
    ).toBeTruthy();
    expect(screen.queryByRole("button", { name: "Publish" })).toBeNull();
    cleanup();
    pagesServer(view([{ ...ABOUT, title: "Our new story" }, PICNIC, PRIVACY]));
    renderAt(`${DESIGN}/pages`);
    expect(await screen.findByRole("button", { name: "Publish" })).toBeTruthy();
  });
});

describe("edit mode for one page (T-087b; the page builder since T-131u2)", () => {
  const ABOUT = {
    id: "6a2f4c1e-3b5d-4e7f-8a9b-0c1d2e3f4a5b",
    title: "About <i>us</i>",
    address: "/about",
    blocks: [
      { type: "heading", level: 2, text: "Who we are" },
      { type: "text", paragraphs: ["An invented archive.", "<b>Open</b> daily."] },
    ],
  };
  const EDIT = `${DESIGN}/pages/${ABOUT.id}`;

  const editServer = (extra: Record<string, Reply | ((s: Sent) => Reply)> = {}) =>
    serverWith({ pages: [ABOUT] }, undefined, extra).sent;

  it("sends the edit bar's Edit page to the page builder", async () => {
    const sent = editServer({
      // The builder's own first reads; it stops here, before it needs a real browser's canvas.
      [`GET /api/sites/${SITE_1}/advanced-design`]: [503, { error: "unavailable" }],
    });
    renderAt(EDIT);
    expect(await screen.findByRole("heading", { level: 1, name: "Page builder" })).toBeTruthy();
    expect(sent.some((x) => x.path.endsWith("/header-footer"))).toBe(true);
    expect(screen.queryByRole("button", { name: "Save the page" })).toBeNull();
  });

  it("says so for a page that isn't there, or to someone who can't edit it", async () => {
    editServer({
      [`GET /api/sites/${SITE_1}/advanced-design`]: [
        200,
        { enabled: false, version: 0, mayChange: false },
      ],
      [`GET /api/sites/${SITE_1}/header-footer`]: [
        200,
        { headerFooter: { header: { blocks: [] }, footer: { blocks: [] } }, version: 0 },
      ],
    });
    renderAt(`${DESIGN}/pages/9e8d7c6b-5a4f-4e3d-9c2b-1a0f9e8d7c6b`);
    expect(await screen.findByText(/isn't there any more/)).toBeTruthy();
    cleanup();
    server({ [`GET /api/sites/${SITE_1}/theme`]: [404, { error: "not_found" }] });
    renderAt(EDIT);
    expect(await screen.findByText(/Only this site's managers/)).toBeTruthy();
    expect(screen.queryByRole("button", { name: "Save the page" })).toBeNull();
  });

  it("is linked from each saved page in the Pages tab, as the page builder", async () => {
    editServer();
    renderAt(`${DESIGN}/pages`);
    const about = await screen.findByRole("group", { name: "Page: About <i>us</i>" });
    expect(
      within(about).getByRole("link", { name: "Edit About <i>us</i>" }).getAttribute("href"),
    ).toBe(`${EDIT}/builder`);
    expect(within(about).queryByRole("link", { name: "Edit as on the site" })).toBeNull();
  });
});

describe("Google (T-088c3, S-2860)", () => {
  const SEARCH = `${DESIGN}/search`;

  it("saves the defaults the first time with If-None-Match, then from the version read", async () => {
    const puts: Sent[] = [];
    server({
      [`GET /api/sites/${SITE_1}/theme`]: [200, { settings: VIEW }],
      [`GET /api/sites/${SITE_1}/search`]: [
        200,
        { settings: { indexing: "allow", description: "" }, version: 0 },
      ],
      [`PUT /api/sites/${SITE_1}/search`]: (sent) => {
        puts.push(sent);
        return [200, { settings: sent.body, version: puts.length }];
      },
    });
    renderAt(SEARCH);
    expect(await screen.findByText(/aren't part of the design draft/)).toBeTruthy();
    // No note about hiding while search engines may list it.
    expect(screen.queryByText(/doesn't hide it/)).toBeNull();
    const listed = screen.getByRole("switch", { name: "Let Google list this site On" });
    expect(listed.getAttribute("aria-checked")).toBe("true");
    await userEvent.click(listed);
    expect(listed.getAttribute("aria-checked")).toBe("false");
    expect(screen.getByText("Google is asked to leave this site out.")).toBeTruthy();
    expect(screen.getByText(/doesn't hide it/)).toBeTruthy();
    await userEvent.type(
      screen.getByRole("textbox", { name: /Your site in one or two sentences/ }),
      "An invented <town> archive & museum.",
    );
    await userEvent.click(screen.getByRole("button", { name: "Save" }));
    expect(await screen.findByText("Saved. The public site uses these now.")).toBeTruthy();
    expect(puts[0]?.headers["if-none-match"]).toBe("*");
    expect(puts[0]?.body).toEqual({
      indexing: "ask_not",
      description: "An invented <town> archive & museum.",
    });
    await userEvent.click(screen.getByRole("button", { name: "Save" }));
    await waitFor(() => {
      expect(puts).toHaveLength(2);
    });
    expect(puts[1]?.headers["if-match"]).toBe('"v1"');
  });

  it("chooses the icon for a browse category and saves it with the settings (T-124i)", async () => {
    const puts: Sent[] = [];
    server({
      [`GET /api/sites/${SITE_1}/theme`]: [200, { settings: VIEW }],
      "GET /api/record-types": [
        200,
        {
          recordTypes: [
            { key: "image", label: "Image", kind: "object", defaultTemplateKey: "photo" },
          ],
        },
      ],
      [`GET /api/sites/${SITE_1}/search`]: [
        200,
        { settings: { indexing: "allow", description: "" }, version: 2 },
      ],
      [`PUT /api/sites/${SITE_1}/search`]: (sent) => {
        puts.push(sent);
        return [200, { settings: sent.body, version: 3 }];
      },
    });
    renderAt(SEARCH);
    await userEvent.click(await screen.findByRole("button", { name: "Change these" }));
    await userEvent.click(await screen.findByRole("button", { name: "Change the icon for Image" }));
    const picker = await screen.findByRole("group", { name: "Icon for Image" });
    await userEvent.type(
      within(picker).getByRole("textbox", { name: /Search icons/ }),
      "archive box",
    );
    const [first] = within(picker).getAllByRole("button", { pressed: false });
    if (first === undefined) throw new Error("no icon matched");
    await userEvent.click(first);
    await userEvent.click(screen.getByRole("button", { name: "Save" }));
    await waitFor(() => {
      expect(puts).toHaveLength(1);
    });
    const body = puts[0]?.body as { categoryIcons?: Record<string, string> };
    expect(Object.keys(body.categoryIcons ?? {})).toEqual(["image"]);
    expect(typeof body.categoryIcons?.image).toBe("string");
  });

  it("offers only fitting images as the site's own icon, and saves the choice (S-161)", async () => {
    const puts: Sent[] = [];
    const image = (id: string, description: string, width: number, height: number, size = 900) => ({
      id,
      size,
      mediaType: "image/png",
      width,
      height,
      description,
      version: 1,
      setAt: "2026-12-14T09:00:00.000Z",
      scan: "clean",
    });
    const EMBLEM = "aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa";
    server({
      [`GET /api/sites/${SITE_1}/theme`]: [200, { settings: VIEW }],
      [`GET /api/sites/${SITE_1}/media`]: [
        200,
        {
          media: [
            image(EMBLEM, "Emblem <b>", 64, 64),
            image("bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb", "Banner", 1600, 400),
            image("cccccccc-cccc-4ccc-8ccc-cccccccccccc", "Tiny", 16, 16),
            image("dddddddd-dddd-4ddd-8ddd-dddddddddddd", "Heavy", 256, 256, 300_000),
          ],
        },
      ],
      [`GET /api/sites/${SITE_1}/search`]: [
        200,
        { settings: { indexing: "allow", description: "" }, version: 2 },
      ],
      [`PUT /api/sites/${SITE_1}/search`]: (sent) => {
        puts.push(sent);
        return [200, { settings: sent.body, version: 3 }];
      },
    });
    renderAt(SEARCH);
    await userEvent.click(await screen.findByRole("button", { name: "Change these" }));
    await userEvent.click(await screen.findByRole("button", { name: /The site's icon/ }));
    // Only the square one that fits, its description as text, and the way back to none.
    const options = (await screen.findAllByRole("option")).map((o) => o.textContent);
    expect(options).toEqual(["No icon chosen: the Oculus icon", "Emblem <b> (64 × 64)"]);
    await userEvent.click(screen.getByRole("option", { name: /Emblem/ }));
    await userEvent.click(screen.getByRole("button", { name: "Save" }));
    await waitFor(() => {
      expect(puts).toHaveLength(1);
    });
    expect(puts[0]?.body).toEqual({ indexing: "allow", description: "", favicon: EMBLEM });
  });

  it("shows stored settings as text, and the server's reasons by the field", async () => {
    server({
      [`GET /api/sites/${SITE_1}/theme`]: [200, { settings: VIEW }],
      [`GET /api/sites/${SITE_1}/search`]: [
        200,
        { settings: { indexing: "ask_not", description: "<b>Old</b> words" }, version: 3 },
      ],
      [`PUT /api/sites/${SITE_1}/search`]: [
        422,
        {
          error: "invalid",
          issues: [
            {
              path: ["settings", "description"],
              code: "invalid_text",
              message: "A description is one line of plain text.",
            },
          ],
        },
      ],
    });
    renderAt(SEARCH);
    const description = await screen.findByRole<HTMLTextAreaElement>("textbox", {
      name: /Your site in one or two sentences/,
    });
    expect(description.value).toBe("<b>Old</b> words");
    expect(document.querySelector("form b")).toBeNull();
    expect(screen.getByText(/doesn't hide it/)).toBeTruthy();
    await userEvent.click(screen.getByRole("button", { name: "Save" }));
    expect(
      (await screen.findAllByText("A description is one line of plain text.")).length,
    ).toBeGreaterThan(0);
  });

  it("says so when the settings can't be read", async () => {
    server({
      [`GET /api/sites/${SITE_1}/theme`]: [200, { settings: VIEW }],
      [`GET /api/sites/${SITE_1}/search`]: [429, { error: "rate_limited" }],
    });
    renderAt(SEARCH);
    expect(
      await screen.findByText(
        "Too many tries from here in a short time. Wait a minute and try again.",
      ),
    ).toBeTruthy();
    expect(screen.queryByRole("button", { name: "Save" })).toBeNull();
  });

  it("keeps and changes the websites that may show the site (T-167)", async () => {
    const puts: Sent[] = [];
    server({
      [`GET /api/sites/${SITE_1}/theme`]: [200, { settings: VIEW }],
      [`GET /api/sites/${SITE_1}/search`]: [
        200,
        {
          settings: {
            indexing: "allow",
            description: "",
            embedOrigins: ["https://wp.example.org"],
          },
          version: 3,
        },
      ],
      [`PUT /api/sites/${SITE_1}/search`]: (sent) => {
        puts.push(sent);
        return [200, { settings: sent.body, version: 3 + puts.length }];
      },
    });
    renderAt(SEARCH);
    await userEvent.click(await screen.findByRole("button", { name: "Set it up" }));
    const box = await screen.findByRole("textbox", { name: /Websites that may show this site/ });
    expect((box as HTMLTextAreaElement).value).toBe("https://wp.example.org");
    // No public address in this fixture: the screen says why there's no code.
    expect(screen.getByText(/no public address yet, so there's no embed code/)).toBeTruthy();
    await userEvent.click(screen.getByRole("button", { name: "Save" }));
    await waitFor(() => {
      expect(puts).toHaveLength(1);
    });
    expect(puts[0]?.body).toEqual({
      indexing: "allow",
      description: "",
      embedOrigins: ["https://wp.example.org"],
    });
    await userEvent.type(box, "{enter}  https://www.example.org  {enter}");
    await userEvent.click(screen.getByRole("button", { name: "Save" }));
    await waitFor(() => {
      expect(puts).toHaveLength(2);
    });
    expect(puts[1]?.body).toMatchObject({
      embedOrigins: ["https://wp.example.org", "https://www.example.org"],
    });
    await userEvent.clear(box);
    await userEvent.click(screen.getByRole("button", { name: "Save" }));
    await waitFor(() => {
      expect(puts).toHaveLength(3);
    });
    expect(puts[2]?.body).toEqual({ indexing: "allow", description: "" });
    expect(screen.getByText(/No website is listed/)).toBeTruthy();
  });

  it("chooses the picture links are shared with, and shows how that looks (S-2860)", async () => {
    const puts: Sent[] = [];
    const DEPOT = "aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa";
    server({
      [`GET /api/sites/${SITE_1}/theme`]: [200, { settings: VIEW }],
      [`GET /api/sites/${SITE_1}/media`]: [
        200,
        {
          media: [
            {
              id: DEPOT,
              size: 900,
              mediaType: "image/png",
              width: 640,
              height: 320,
              description: "The depot",
              version: 1,
              setAt: "2026-12-14T09:00:00.000Z",
              scan: "clean",
            },
          ],
        },
      ],
      [`GET /api/sites/${SITE_1}/search`]: [
        200,
        { settings: { indexing: "allow", description: "Old words." }, version: 2 },
      ],
      [`PUT /api/sites/${SITE_1}/search`]: (sent) => {
        puts.push(sent);
        return [200, { settings: sent.body, version: 2 + puts.length }];
      },
    });
    renderAt(SEARCH);
    const facebook = await screen.findByRole("region", { name: "How it looks on Facebook" });
    const google = screen.getByRole("region", { name: "How it looks on Google" });
    for (const place of [facebook, google])
      expect(within(place).getByText("Old words.")).toBeTruthy();
    expect(facebook.querySelector("img")).toBeNull();
    // Two lines are one, as they are shown.
    const words = screen.getByRole("textbox", { name: /Your site in one or two sentences/ });
    await userEvent.clear(words);
    await userEvent.type(words, "One.{enter}Two.");
    expect(within(google).getByText("One. Two.")).toBeTruthy();
    await userEvent.click(screen.getByRole("button", { name: "Choose a picture" }));
    await userEvent.click(await screen.findByRole("radio", { name: "The depot" }));
    expect(facebook.querySelector("img")?.getAttribute("src")).toBe(
      `/api/sites/${SITE_1}/media/${DEPOT}/content`,
    );
    await userEvent.click(screen.getByRole("button", { name: "Save" }));
    await waitFor(() => {
      expect(puts).toHaveLength(1);
    });
    expect(puts[0]?.body).toEqual({
      indexing: "allow",
      description: "One. Two.",
      shareImage: DEPOT,
    });
    // And back to none.
    await userEvent.click(await screen.findByRole("button", { name: "Choose another picture" }));
    await userEvent.click(await screen.findByRole("radio", { name: "No picture" }));
    await userEvent.click(screen.getByRole("button", { name: "Save" }));
    await waitFor(() => {
      expect(puts).toHaveLength(2);
    });
    expect(puts[1]?.body).toEqual({ indexing: "allow", description: "One. Two." });
  });
});

// T-084a2b1: what the reviews' second pass asked tests for, and the fixes with them.
describe("conflicts, focus and the logo's upload (T-084a2b1)", () => {
  const LOGO = {
    id: "00000000-0000-4000-8000-0000000000aa",
    size: 1000,
    mediaType: "image/png",
    width: 200,
    height: 60,
    description: "Invented Archive, in gold letters",
    version: 2,
    setAt: "2026-11-30T10:00:00.000Z",
    scan: "clean",
  };

  it("answers a first choice someone else made first, and says when their version can't be loaded", async () => {
    // Saves go to the draft since T-084b: someone else's draft got there first.
    let draft: unknown = null;
    let failing = false;
    const sent = server({
      [`GET /api/sites/${SITE_1}/theme`]: [200, { settings: null }],
      [`GET /api/sites/${SITE_1}/design`]: () =>
        // The first reload is refused (a 4xx, which isn't tried again by itself).
        failing ? [429, { error: "rate_limited" }] : [200, { draft: { theme: draft } }],
      [`PUT /api/sites/${SITE_1}/design/theme`]: (s) => {
        if (s.headers["if-none-match"] === "*") {
          draft = DRAFT({ themeKey: "plain-access" }, 1);
          failing = true;
          return [412, { error: "version_conflict" }];
        }
        draft = DRAFT({ themeKey: "reading-room" }, 2);
        return [200, { theme: draft }];
      },
      [`POST /api/sites/${SITE_1}/design/publish`]: [200, { published: ["theme"] }],
    });
    const user = userEvent.setup();
    renderAt(`${DESIGN}/themes`);
    await user.click(await screen.findByRole("button", { name: "Apply Reading Room" }));
    expect(await screen.findByText(/Someone else changed this while you had it open/)).toBeTruthy();
    await user.click(screen.getByRole("button", { name: "Load their version" }));
    // The reload failed: said, with the button still there to try again.
    expect(await screen.findByText(/Their version couldn.t be loaded/)).toBeTruthy();
    failing = false;
    await user.click(screen.getByRole("button", { name: "Load their version" }));
    const loaded = await screen.findByText("Their version is loaded. Make your change again.");
    expect(loaded.closest('[role="status"]')).toBe(document.activeElement);
    expect(screen.queryByText(/Someone else changed this/)).toBeNull();
    // Their choice shows, and the next choice starts from its version.
    expect(
      within(screen.getByRole("region", { name: "The look you have now" })).getByText(
        /^Plain Access/,
      ),
    ).toBeTruthy();
    await user.click(screen.getByRole("button", { name: "Apply Reading Room" }));
    expect(await screen.findByText("The public site now uses Reading Room.")).toBeTruthy();
    expect(sent.filter((s) => s.method === "PUT")[1]?.headers["if-match"]).toBe('"v1"');
  });

  it("answers a description someone else changed first, and gives focus back on Cancel", async () => {
    let logo = { ...LOGO };
    server({
      [`GET /api/sites/${SITE_1}/theme`]: [200, { settings: VIEW }],
      [`GET /api/sites/${SITE_1}/logo`]: () => [200, { logo }],
      [`PUT /api/sites/${SITE_1}/logo/description`]: () => {
        logo = { ...LOGO, version: 3, description: "Described by someone else" };
        return [412, { error: "version_conflict" }];
      },
    });
    const user = userEvent.setup();
    renderAt(`${DESIGN}/theme-settings`);
    await screen.findByRole("img", { name: "Invented Archive, in gold letters" });
    // Cancel: focus goes back to the logo's buttons, not to nowhere.
    await user.click(screen.getByRole("button", { name: "Change description" }));
    const box = screen.getByRole("textbox", { name: /The logo's description/ });
    expect(document.activeElement).toBe(box);
    await user.click(screen.getByRole("button", { name: "Cancel" }));
    await waitFor(() => {
      expect(document.activeElement).toBe(screen.getByRole("group", { name: "The site's logo" }));
    });
    await user.click(screen.getByRole("button", { name: "Change description" }));
    await user.type(screen.getByRole("textbox", { name: /The logo's description/ }), " again");
    await user.click(screen.getByRole("button", { name: "Save description" }));
    expect(await screen.findByText(/Someone else changed this while you had it open/)).toBeTruthy();
    await user.click(screen.getByRole("button", { name: "Load their version" }));
    expect(
      await screen.findByText("Their version is loaded. Make your change again."),
    ).toBeTruthy();
    expect(screen.getByRole("img", { name: "Described by someone else" })).toBeTruthy();
    expect(screen.queryByText(/Someone else changed this/)).toBeNull();
  });

  it("saves a new logo, then starts the file field again", async () => {
    let logo: unknown = null;
    server({
      [`GET /api/sites/${SITE_1}/theme`]: [200, { settings: VIEW }],
      [`GET /api/sites/${SITE_1}/logo`]: () =>
        logo === null ? [404, { error: "not_found" }] : [200, { logo }],
    });
    const uploads: { url: string; headers: Record<string, string> }[] = [];
    class FakeXhr {
      upload = { onprogress: null };
      status = 0;
      responseText = "";
      onload: (() => void) | null = null;
      onerror: (() => void) | null = null;
      onabort: (() => void) | null = null;
      private url = "";
      private headers: Record<string, string> = {};
      open(_method: string, url: string) {
        this.url = url;
      }
      setRequestHeader(name: string, value: string) {
        this.headers[name] = value;
      }
      send() {
        uploads.push({ url: this.url, headers: this.headers });
        setTimeout(() => {
          logo = { ...LOGO, description: "Invented logo", version: 1 };
          this.status = 201;
          this.responseText = JSON.stringify({ logo });
          this.onload?.();
        }, 0);
      }
      abort() {
        // Never aborted here.
      }
    }
    vi.stubGlobal("XMLHttpRequest", FakeXhr);
    const user = userEvent.setup();
    renderAt(`${DESIGN}/theme-settings`);
    const field = await screen.findByLabelText<HTMLInputElement>("Logo image");
    await user.upload(field, new File([new Uint8Array(8)], "logo.png", { type: "image/png" }));
    await user.type(screen.getByRole("textbox", { name: /What the logo shows/ }), "Invented logo");
    await user.click(screen.getByRole("button", { name: "Save logo" }));
    expect(await screen.findByText("Logo saved.")).toBeTruthy();
    expect(await screen.findByRole("img", { name: "Invented logo" })).toBeTruthy();
    // No version goes with a logo's upload, and the description is in the address.
    expect(uploads).toHaveLength(1);
    expect(uploads[0]?.url).toBe(`/api/sites/${SITE_1}/logo?description=Invented%20logo`);
    expect(uploads[0]?.headers["if-match"]).toBeUndefined();
    // A fresh file field (its own value can't be cleared) and an empty description.
    const again = screen.getByLabelText<HTMLInputElement>("A new logo image");
    expect(again).not.toBe(field);
    expect(again.files?.length ?? 0).toBe(0);
    expect(
      screen.getByRole<HTMLInputElement>("textbox", { name: /What the logo shows/ }).value,
    ).toBe("");
    expect(screen.getByRole<HTMLButtonElement>("button", { name: "Save logo" }).disabled).toBe(
      true,
    );
  });
});

describe("packs and the directory (T-123b, T-123c)", () => {
  it("lists installed packs as text, opens the directory only when asked, and installs from it", async () => {
    let installed = false;
    const sent = fakeServer({
      "GET /api/me": [200, { ...me([A1]), systemAdmin: true }],
      "GET /api/working-site": [200, { createKinds: ["object"], review: false }],
      "GET /api/themes": [200, { themes: THEMES }],
      "GET /api/themes/starters": [200, { starters: [] }],
      [`GET /api/sites/${SITE_1}/logo`]: [404, { error: "not_found" }],
      [`GET /api/sites/${SITE_1}/design`]: [200, { draft: { theme: null } }],
      [`GET /api/sites/${SITE_1}/theme`]: [200, { settings: null }],
      "GET /api/packs": () =>
        [
          200,
          {
            packs: installed
              ? [
                  {
                    pack: {
                      key: "visitor-basics",
                      name: "Visitor <basics>",
                      version: "1.0.0",
                      presets: [{}, {}],
                    },
                    revision: 1,
                  },
                ]
              : [],
          },
        ] as Reply,
      "GET /api/directory": () =>
        [
          200,
          {
            source: "invented-org/oculus",
            entries: [
              {
                kind: "pack",
                key: "visitor-basics",
                name: "Visitor <basics>",
                version: "1.0.0",
                installed: installed ? "1.0.0" : null,
              },
            ],
          },
        ] as Reply,
      "POST /api/directory/install": () => {
        installed = true;
        return [201, { pack: { name: "Visitor <basics>" }, revision: 1, warnings: [] }] as Reply;
      },
    });
    renderAt(`${DESIGN}/themes`);
    expect(
      await screen.findByRole("heading", { name: "Packs of sections and widgets" }),
    ).toBeTruthy();
    expect(await screen.findByText("No packs are installed.")).toBeTruthy();
    expect(sent.some((x) => x.path === "/api/directory")).toBe(false);
    await userEvent.click(screen.getByRole("button", { name: "Open the directory" }));
    await userEvent.click(await screen.findByRole("button", { name: "Install Visitor <basics>" }));
    expect(await screen.findByText("Visitor <basics> is installed.")).toBeTruthy();
    expect(sent.find((x) => x.path === "/api/directory/install")?.body).toEqual({
      kind: "pack",
      key: "visitor-basics",
    });
    expect(await screen.findByText("Version 1.0.0, 2 presets")).toBeTruthy();
    expect(await screen.findByText("Installed, this version.")).toBeTruthy();
  });

  it("lets a site's manager choose the packs its page builder offers (S-520)", async () => {
    const packs = (offered: boolean) => [
      {
        key: "visitor-basics",
        name: "Visitor <basics>",
        version: "1.0.0",
        count: 2,
        offered,
        presets: [],
      },
      {
        key: "schools",
        name: "School visits",
        version: "1.0.0",
        count: 1,
        offered: true,
        presets: [],
      },
    ];
    const sent = fakeServer({
      "GET /api/me": [200, me([A1])],
      "GET /api/working-site": [200, { createKinds: ["object"], review: false }],
      "GET /api/themes": [200, { themes: THEMES }],
      [`GET /api/sites/${SITE_1}/logo`]: [404, { error: "not_found" }],
      [`GET /api/sites/${SITE_1}/design`]: [200, { draft: { theme: null } }],
      [`GET /api/sites/${SITE_1}/theme`]: [200, { settings: null }],
      [`GET /api/sites/${SITE_1}/packs`]: [200, { packs: packs(false) }],
      [`PUT /api/sites/${SITE_1}/packs`]: [200, { packs: packs(true) }],
    });
    renderAt(`${DESIGN}/themes`);
    const box = await screen.findByRole("checkbox", { name: "Visitor <basics>" });
    expect((box as HTMLInputElement).checked).toBe(false);
    expect(screen.getByRole<HTMLInputElement>("checkbox", { name: "School visits" }).checked).toBe(
      true,
    );
    await userEvent.click(box);
    await userEvent.click(screen.getByRole("button", { name: "Save what the builder offers" }));
    expect(await screen.findByText(/The page builder offers these packs/)).toBeTruthy();
    expect(sent.find((x) => x.method === "PUT")?.body).toEqual({
      offered: ["schools", "visitor-basics"],
    });
    // Installing is a system manager's.
    expect(screen.queryByRole("button", { name: "Install a pack from a file" })).toBeNull();
  });

  it("removes a pack after asking, one it can't read too (S-519)", async () => {
    let packs: unknown[] = [
      {
        pack: { key: "visitor-basics", name: "Visitor basics", version: "1.0.0", presets: [{}] },
        revision: 3,
      },
      { key: "old-pack", unreadable: true, revision: 1 },
    ];
    const sent = fakeServer({
      "GET /api/me": [200, { ...me([A1]), systemAdmin: true }],
      "GET /api/working-site": [200, { createKinds: ["object"], review: false }],
      "GET /api/themes": [200, { themes: THEMES }],
      "GET /api/themes/starters": [200, { starters: [] }],
      [`GET /api/sites/${SITE_1}/logo`]: [404, { error: "not_found" }],
      [`GET /api/sites/${SITE_1}/design`]: [200, { draft: { theme: null } }],
      [`GET /api/sites/${SITE_1}/theme`]: [200, { settings: null }],
      "GET /api/packs": () => [200, { packs }] as Reply,
      "DELETE /api/packs/visitor-basics": () => {
        packs = packs.slice(1);
        return [200, { removed: true }] as Reply;
      },
    });
    renderAt(`${DESIGN}/themes`);
    expect(await screen.findByRole("button", { name: "Remove old-pack" })).toBeTruthy();
    await userEvent.click(screen.getByRole("button", { name: "Remove Visitor basics" }));
    expect(screen.getByText(/Pages that already use its sections keep them/)).toBeTruthy();
    expect(sent.some((x) => x.method === "DELETE")).toBe(false);
    await userEvent.click(screen.getByRole("button", { name: "Remove the pack" }));
    expect(await screen.findByText("Visitor basics is removed.")).toBeTruthy();
    expect(sent.find((x) => x.method === "DELETE")?.headers["if-match"]).toBe('"v3"');
    expect(screen.queryByRole("button", { name: "Remove Visitor basics" })).toBeNull();
  });
});
