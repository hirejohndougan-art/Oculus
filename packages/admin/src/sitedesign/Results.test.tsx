// @vitest-environment jsdom
// Theme, Colors, Header and footer and Item pages, each beside its result (S-2830).
import { cleanup, fireEvent, screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { afterEach, describe, expect, it, vi } from "vitest";
import { STARTER_THEMES, validateTheme } from "../../../core/src/index";
import { ORG_A, SITE_1, fakeServer, me, renderAt, type Reply } from "../testing.fixtures";
import { hardToRead, madeReadable } from "./MainColors";
import { keptWith } from "./SaveLook";
import { columnsOfPage } from "./HeaderSeen";
import type { Colors } from "./SitePicture";

const A1 = {
  siteId: SITE_1,
  organizationId: ORG_A,
  siteName: "Riverbend Archive",
  organizationName: "Riverbend",
};
const DESIGN = `/sites/${SITE_1}/design`;
const installed = STARTER_THEMES.slice(0, 3).map((theme) => ({
  theme,
  revision: 1,
  installedAt: "2026-11-30T10:00:00.000Z",
}));
const now = STARTER_THEMES[0];
if (now === undefined) throw new Error("There are no starter themes.");
const VIEW = {
  themeKey: now.key,
  adjustments: {},
  version: 1,
  effective: { colors: now.colors, fonts: now.fonts, layouts: now.layouts },
  warnings: [],
};
const HEADER_FOOTER = {
  header: { blocks: [] },
  footer: { blocks: [], blueprint: { v: 1, elements: [{ id: "a1", elType: "container" }] } },
  notice: {
    text: "Closed Sunday",
    startsAt: "2026-07-01T05:00:00.000Z",
    endsAt: "2026-07-05T05:00:00.000Z",
  },
};

const serve = (routes: Record<string, Reply> = {}) =>
  fakeServer({
    "GET /api/me": [200, me([A1])],
    "GET /api/working-site": [200, { createKinds: ["object"], review: false, design: true }],
    "GET /api/themes": [200, { themes: installed }],
    [`GET /api/sites/${SITE_1}/logo`]: [404, { error: "not_found" }],
    [`GET /api/sites/${SITE_1}/design`]: [200, { draft: { theme: null } }],
    [`GET /api/sites/${SITE_1}/theme`]: [200, { settings: VIEW }],
    ...routes,
  });

afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
});

describe("Theme", () => {
  it("opens the site in another look for its editor alone, saving nothing", async () => {
    const tab = { opener: {}, location: { href: "" }, close: vi.fn() };
    vi.stubGlobal("open", () => tab);
    const other = installed[1]?.theme;
    const sent = serve({
      [`POST /api/sites/${SITE_1}/editor-pass`]: [
        200,
        { url: "https://archive.example.org/site/editor?pass=p&to=%2F&look=l" },
      ],
    });
    renderAt(`${DESIGN}/themes`);
    await userEvent.click(
      await screen.findByRole("button", { name: `See it on my site: ${other?.name ?? ""}` }),
    );
    await waitFor(() => {
      expect(tab.location.href).toContain("look=l");
    });
    expect(sent.find((s) => s.path.endsWith("/editor-pass"))?.body).toEqual({ theme: other?.key });
    expect(sent.some((s) => s.method === "PUT")).toBe(false);
    // The look it has now is apart, and isn't offered again.
    const mine = screen.getByRole("region", { name: "The look you have now" });
    expect(within(mine).getByRole("link", { name: "Change its colors" })).toBeTruthy();
    expect(screen.queryByRole("button", { name: `Apply ${now.name}` })).toBeNull();
    expect(screen.getByText(/^There are 3 looks in all/)).toBeTruthy();
  });
});

describe("Save a copy of this look", () => {
  it("makes the theme with the site's own colors one to choose, and gives it back as it was", async () => {
    const colors = { ...now.colors, link: "#0b3d5c" };
    const sent = serve({
      "GET /api/me": [200, { ...me([A1]), systemAdmin: true }],
      "GET /api/themes/starters": [200, { starters: [] }],
      "GET /api/packs": [200, { packs: [] }],
      [`GET /api/sites/${SITE_1}/theme`]: [
        200,
        {
          settings: {
            ...VIEW,
            adjustments: { colors: { link: "#0b3d5c" } },
            effective: { ...VIEW.effective, colors },
          },
        },
      ],
      "POST /api/themes": [201, {}],
    });
    renderAt(`${DESIGN}/themes`);
    await userEvent.click(await screen.findByRole("button", { name: "Save a copy of this look" }));
    expect(await screen.findByText(/^Saved as “/)).toBeTruthy();
    const { theme } = sent.find((s) => s.method === "POST" && s.path === "/api/themes")?.body as {
      theme: { key: string };
    };
    expect(validateTheme(theme)).toMatchObject({ ok: true, value: { colors } });
    // Applied later, today's changes don't go over it.
    expect(keptWith(theme.key, { colors: { link: "#111111" } })).toEqual({});
    expect(keptWith(now.key, { colors: { link: "#111111" } })).toEqual({
      colors: { link: "#111111" },
    });
  });
});

describe("Colors", () => {
  it("says when words would be hard to read, and makes them easy to read", async () => {
    const sent = serve({
      [`PUT /api/sites/${SITE_1}/design/theme`]: [
        200,
        { theme: { settings: { ...VIEW, version: 1 }, basedOn: 1, changedAt: "" } },
      ],
    });
    renderAt(`${DESIGN}/theme-settings`);
    expect(await screen.findByText("These colors are easy to read.")).toBeTruthy();
    const bar = screen.getByLabelText<HTMLInputElement>(/^Menu bar/);
    expect(bar.value).toBe(now.colors.headerBackground);
    // The bar becomes the color of its own words.
    fireEvent.change(bar, { target: { value: now.colors.headerText } });
    expect(screen.queryByText("These colors are easy to read.")).toBeNull();
    expect(screen.getByText(/^Some words would be hard to read/)).toBeTruthy();
    await userEvent.click(screen.getByRole("button", { name: "Make them easy to read" }));
    expect(screen.getByText("These colors are easy to read.")).toBeTruthy();
    await userEvent.click(screen.getByRole("button", { name: "Save colors and fonts" }));
    await waitFor(() => {
      const put = sent.find((s) => s.method === "PUT")?.body as {
        adjustments: { colors: Record<string, string> };
      };
      expect(put.adjustments.colors.headerBackground).toBe(now.colors.headerText);
      expect(put.adjustments.colors.headerText).toMatch(/^#(?:1a1a1a|ffffff)$/);
    });
  });

  it("finds a readable color for the words of any background", () => {
    for (const { colors, header } of STARTER_THEMES) {
      expect(hardToRead(colors, header.style)).toEqual([]);
      for (const back of ["#000000", "#ffffff", "#c8743a", "#1d4f73"]) {
        const changed: Colors = { ...colors, headerBackground: back, footerBackground: back };
        const fixed = { ...changed, ...madeReadable(changed) };
        expect(hardToRead(fixed)).toEqual([]);
        // A dark page under light cards, too.
        const page: Colors = { ...colors, page: back };
        expect(hardToRead({ ...page, ...madeReadable(page) })).toEqual([]);
      }
    }
  });

  it("gives a main color back to the theme, and the headings' font", async () => {
    serve();
    renderAt(`${DESIGN}/theme-settings`);
    const links = await screen.findByLabelText<HTMLInputElement>(/^Links/);
    fireEvent.change(links, { target: { value: "#0b3d5c" } });
    await userEvent.click(screen.getByRole("button", { name: "Use the theme's color for Links" }));
    expect(links.value).toBe(now.colors.link);
    const fonts = screen.getByRole("group", { name: "Font for headings" });
    await userEvent.click(within(fonts).getByRole("button", { name: "Lora" }));
    expect(
      within(fonts)
        .getAllByRole("button", { pressed: true })
        .map((b) => b.textContent),
    ).toEqual(["Lora"]);
  });
});

describe("Header and footer", () => {
  it("turns the notice off, and shows the footer's own lines", async () => {
    const sent = serve({
      [`GET /api/sites/${SITE_1}/header-footer`]: [
        200,
        { headerFooter: HEADER_FOOTER, version: 2 },
      ],
      [`GET /api/sites/${SITE_1}/menus`]: [
        200,
        { menus: { main: [{ label: "Browse", link: { type: "home" } }], footer: [] }, version: 1 },
      ],
      [`POST /api/sites/${SITE_1}/builder-preview`]: [
        200,
        {
          html: "<header><p>Top</p></header><footer><h2>Visit</h2><p>218 FM 517</p></footer>",
          css: "",
        },
      ],
      [`PUT /api/sites/${SITE_1}/design/header-footer`]: [
        200,
        { headerFooter: { headerFooter: HEADER_FOOTER, version: 1, basedOn: 2, changedAt: "" } },
      ],
    });
    renderAt(`${DESIGN}/headers-footers`);
    expect(await screen.findByText("218 FM 517")).toBeTruthy();
    expect(screen.queryByText("Top")).toBeNull();
    expect(screen.getByText("Browse")).toBeTruthy();
    expect(screen.getByText("Closed Sunday")).toBeTruthy();
    await userEvent.click(screen.getByRole("button", { name: "Turn it off" }));
    expect(screen.queryByText("Closed Sunday")).toBeNull();
    expect(screen.queryByRole("button", { name: "Turn it off" })).toBeNull();
    await userEvent.click(screen.getByRole("button", { name: "Save header and footer" }));
    await waitFor(() => {
      const put = sent.find((s) => s.method === "PUT")?.body;
      expect(put).toBeTruthy();
      expect(put).not.toHaveProperty("notice");
    });
  });

  it("reads a footer's lines once each, a column at each heading", () => {
    expect(
      columnsOfPage(
        `<main><p>Not this</p></main><footer><p>Us</p><h2>Explore</h2>
         <ul><li><a href="/browse">Browse</a></li><li><a href="/x">Our  collections</a></li></ul>
         <h3>Connect</h3><a href="/f">Facebook</a><p></p></footer>`,
      ),
    ).toEqual([
      { lines: ["Us"] },
      { heading: "Explore", lines: ["Browse", "Our collections"] },
      { heading: "Connect", lines: ["Facebook"] },
    ]);
    expect(columnsOfPage("<main></main>")).toEqual([]);
  });
});

describe("Item pages", () => {
  it("shows an item's page with the details ticked, rights always there", async () => {
    serve({
      [`GET /api/sites/${SITE_1}/field-display`]: [
        200,
        {
          display: { hidden: {} },
          version: 1,
          templates: [
            {
              key: "t-object",
              label: "Object",
              fields: [
                { key: "rights", label: "Rights", hideable: false },
                { key: "maker", label: "Maker", hideable: true },
              ],
            },
          ],
        },
      ],
    });
    renderAt(`${DESIGN}/page-templates`);
    const seen = await screen.findByRole("region", {
      name: "What visitors see on an item's page",
    });
    const details = () =>
      within(seen)
        .queryAllByRole("listitem")
        .map((li) => li.textContent);
    await waitFor(() => {
      expect(details()).toEqual(["Rights", "Maker"]);
    });
    await userEvent.click(screen.getByRole("checkbox", { name: "Maker" }));
    expect(details()).toEqual(["Rights"]);
    // Another kind of page has layouts of its own.
    await userEvent.click(
      within(screen.getByRole("group", { name: "Which page" })).getByRole("button", {
        name: /Search and browse/,
      }),
    );
    expect(screen.getByRole("group", { name: "How the items are shown" })).toBeTruthy();
  });
});
