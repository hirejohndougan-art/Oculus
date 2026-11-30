// @vitest-environment jsdom
// A site's Design (T-084a): the sidebar link only for those the server
// answers the site's theme settings to; the six tabs; choosing a theme (the
// first save with If-None-Match: *, later ones with If-Match); colours and
// fonts saved as only the changed ones, a malformed colour caught before
// sending, the server's contrast refusal and warnings shown as text; the
// logo's description changed and the logo taken off. Every name is invented.
import { cleanup, screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { afterEach, describe, expect, it, vi } from "vitest";
import {
  ORG_A,
  SITE_1,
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

function server(routes: Record<string, Reply | ((s: Sent) => Reply)>) {
  return fakeServer({
    "GET /api/me": [200, me([A1])],
    "GET /api/working-site": [200, { createKinds: ["object"], review: false }],
    "GET /api/themes": [200, { themes: THEMES }],
    [`GET /api/sites/${SITE_1}/logo`]: [404, { error: "not_found" }],
    ...routes,
  });
}

describe("who sees Design", () => {
  it("shows the link to the site's managers, and nothing to others", async () => {
    server({ [`GET /api/sites/${SITE_1}/theme`]: [200, { settings: null }] });
    renderAt(`/sites/${SITE_1}`);
    const nav = await screen.findByRole("navigation", { name: "Oculus" });
    expect(await within(nav).findByRole("link", { name: "Design" })).toBeTruthy();
    cleanup();
    server({ [`GET /api/sites/${SITE_1}/theme`]: [404, { error: "not_found" }] });
    renderAt(DESIGN + "/themes");
    expect(
      await screen.findByText(
        /Only this site's managers and system managers can change its design/,
      ),
    ).toBeTruthy();
    expect(screen.queryByRole("navigation", { name: "Design" })).toBeNull();
    const sidebar = screen.getByRole("navigation", { name: "Oculus" });
    expect(within(sidebar).queryByRole("link", { name: "Design" })).toBeNull();
  });

  it("has the six tabs, and says plainly which aren't built yet", async () => {
    server({ [`GET /api/sites/${SITE_1}/theme`]: [200, { settings: null }] });
    const { router } = renderAt(DESIGN);
    const tabs = await screen.findByRole("navigation", { name: "Design" });
    expect(
      within(tabs)
        .getAllByRole("link")
        .map((l) => l.textContent),
    ).toEqual([
      "Menus",
      "Pages",
      "Themes",
      "Theme settings",
      "Page templates",
      "Headers and Footers",
    ]);
    await waitFor(() => {
      expect(router.state.location.pathname).toBe(`${DESIGN}/themes`);
    });
    await userEvent.click(within(tabs).getByRole("link", { name: "Menus" }));
    expect(await screen.findByText(/isn't built yet/)).toBeTruthy();
  });
});

describe("themes", () => {
  it("chooses a theme: the first time with If-None-Match, keeping no markup from the theme", async () => {
    let settings: unknown = null;
    const sent = server({
      [`GET /api/sites/${SITE_1}/theme`]: () => [200, { settings }],
      [`PUT /api/sites/${SITE_1}/theme`]: () => {
        settings = VIEW;
        return [200, { settings: VIEW }];
      },
    });
    renderAt(`${DESIGN}/themes`);
    await userEvent.click(await screen.findByRole("button", { name: "Use Reading Room" }));
    expect(await screen.findByText("The site now uses Reading Room.")).toBeTruthy();
    const put = sent.find((s) => s.method === "PUT");
    expect(put?.body).toEqual({ themeKey: "reading-room", adjustments: {} });
    expect(put?.headers["if-none-match"]).toBe("*");
    expect(put?.headers["x-oculus-csrf"]).toBe("f".repeat(43));
    expect(screen.getAllByText(/An <b>invented<\/b> theme/).length).toBe(2);
    expect(document.querySelector("b")).toBeNull();
    expect(await screen.findByText("This site's theme")).toBeTruthy();
  });

  it("changes theme with If-Match, keeping the site's own colours", async () => {
    const own = { ...VIEW, adjustments: { colors: { accent: "#e0b341" } }, version: 4 };
    const sent = server({
      [`GET /api/sites/${SITE_1}/theme`]: [200, { settings: own }],
      [`PUT /api/sites/${SITE_1}/theme`]: [200, { settings: { ...own, themeKey: "plain-access" } }],
    });
    renderAt(`${DESIGN}/themes`);
    await userEvent.click(await screen.findByRole("button", { name: "Use Plain Access" }));
    await screen.findByText("The site now uses Plain Access.");
    const put = sent.find((s) => s.method === "PUT");
    expect(put?.body).toEqual({
      themeKey: "plain-access",
      adjustments: { colors: { accent: "#e0b341" } },
    });
    expect(put?.headers["if-match"]).toBe('"v4"');
  });
});

describe("theme settings", () => {
  it("asks for a theme first", async () => {
    server({ [`GET /api/sites/${SITE_1}/theme`]: [200, { settings: null }] });
    renderAt(`${DESIGN}/theme-settings`);
    expect(await screen.findByText(/Choose a theme on the Themes tab first/)).toBeTruthy();
  });

  it("sends only the changed colours and fonts, and catches a malformed colour first", async () => {
    const sent = server({
      [`GET /api/sites/${SITE_1}/theme`]: [200, { settings: VIEW }],
      [`PUT /api/sites/${SITE_1}/theme`]: (s) => [
        200,
        {
          settings: {
            ...VIEW,
            adjustments: s.body as object,
            version: 2,
            warnings: [{ foreground: "link", background: "surface", ratio: 4.61, minimum: 4.5 }],
          },
        },
      ],
    });
    const user = userEvent.setup();
    renderAt(`${DESIGN}/theme-settings`);
    const link = await screen.findByRole("textbox", { name: "Links" });
    await user.type(link, "blue");
    await user.click(screen.getByRole("button", { name: "Save colours and fonts" }));
    expect(await screen.findByText(/Write it as # and six digits/)).toBeTruthy();
    expect(sent.some((s) => s.method === "PUT")).toBe(false);
    await user.clear(link);
    await user.type(link, "#2A5F8A");
    await user.click(screen.getByRole("button", { name: "Save colours and fonts" }));
    expect(await screen.findByText("Colours and fonts saved.")).toBeTruthy();
    const put = sent.find((s) => s.method === "PUT");
    expect(put?.body).toEqual({
      themeKey: "reading-room",
      adjustments: { colors: { link: "#2a5f8a" } },
    });
    expect(put?.headers["if-match"]).toBe('"v1"');
    expect(await screen.findByText(/Links on Card and panel background: 4.61 to 1/)).toBeTruthy();
  });

  it("shows the server's contrast refusal as text", async () => {
    server({
      [`GET /api/sites/${SITE_1}/theme`]: [200, { settings: VIEW }],
      [`PUT /api/sites/${SITE_1}/theme`]: [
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
    await user.type(await screen.findByRole("textbox", { name: "Body text" }), "#eeeeee");
    await user.click(screen.getByRole("button", { name: "Save colours and fonts" }));
    expect(await screen.findByText(/has a contrast of 1.20:1/)).toBeTruthy();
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
    expect(image.getAttribute("src")).toBe(`/api/sites/${SITE_1}/logo/content`);
    await user.click(screen.getByRole("button", { name: "Change description" }));
    const box = screen.getByRole("textbox", { name: /The logo's description/ });
    await user.clear(box);
    await user.type(box, "Invented Archive, gold letters on black");
    await user.click(screen.getByRole("button", { name: "Save description" }));
    expect(await screen.findByText("Description saved.")).toBeTruthy();
    const put = sent.find((s) => s.method === "PUT");
    expect(put?.body).toEqual({ description: "Invented Archive, gold letters on black" });
    expect(put?.headers["if-match"]).toBe('"v2"');
    await user.click(screen.getByRole("button", { name: "Take the logo off" }));
    expect(await screen.findByText(/This site has no logo/)).toBeTruthy();
  });
});
