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
    [`GET /api/sites/${SITE_1}/design`]: [200, { draft: { theme: null } }],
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
      "Menus",
      "Pages",
      "Themes",
      "Theme settings",
      "Page templates",
      "Headers and Footers",
      "News",
      "Events",
    ]);
    await waitFor(() => {
      expect(router.state.location.pathname).toBe(`${DESIGN}/themes`);
    });
    await userEvent.click(within(tabs).getByRole("link", { name: "Headers and Footers" }));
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
    // Not live yet: the bar says so.
    expect(await screen.findByText(/Not published yet: the theme, colours and fonts/)).toBeTruthy();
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
    });
    renderAt(`${DESIGN}/themes`);
    await userEvent.click(await screen.findByRole("button", { name: "Use Plain Access" }));
    await screen.findByText("The site now uses Plain Access.");
    const put = sent.find((s) => s.method === "PUT");
    expect(put?.body).toEqual({
      themeKey: "plain-access",
      adjustments: { colors: { accent: "#e0b341" } },
    });
    expect(put?.headers["if-match"]).toBe('"v2"');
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
    await userEvent.click(await screen.findByRole("button", { name: "Publish changes" }));
    expect(
      await screen.findByText(/Published. The public site shows your changes now./),
    ).toBeTruthy();
    expect(screen.queryByText(/Not published yet/)).toBeNull();
    const post = sent.find((s) => s.method === "POST");
    expect(post?.body).toEqual({});
    expect(post?.headers["x-oculus-csrf"]).toBe("f".repeat(43));
  });

  it("says why a publish was refused, and discards only after asking", async () => {
    let draft: unknown = DRAFT({});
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
    await user.click(await screen.findByRole("button", { name: "Publish changes" }));
    expect(await screen.findByText(/were changed since this draft was started/)).toBeTruthy();
    await user.click(screen.getByRole("button", { name: "Discard changes" }));
    expect(sent.some((s) => s.method === "DELETE")).toBe(false);
    await user.click(screen.getByRole("button", { name: "Throw them away" }));
    expect(await screen.findByText(/Your changes were thrown away/)).toBeTruthy();
    expect(sent.some((s) => s.method === "DELETE")).toBe(true);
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
    const item = await screen.findByRole("button", { name: /An item's page/ });
    expect(screen.queryByRole("button", { name: /Page not found/ })).toBeNull();
    await user.click(item);
    const listbox = await screen.findByRole("listbox");
    expect(
      within(listbox)
        .getAllByRole("option")
        .map((o) => o.textContent),
    ).toEqual([
      "The theme's (Pictures beside the details)",
      "Pictures beside the details",
      "Pictures above the details",
    ]);
    await user.click(within(listbox).getByRole("option", { name: "Pictures above the details" }));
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
    await user.type(await screen.findByRole("textbox", { name: "Links" }), "#0b3d5c");
    await user.click(screen.getByRole("button", { name: "Save colours and fonts" }));
    await screen.findByText("Colours and fonts saved.");
    expect(sent.find((s) => s.method === "PUT")?.body).toEqual({
      themeKey: "reading-room",
      adjustments: { layouts: { collection: "grid" }, colors: { link: "#0b3d5c" } },
    });
  });
});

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
      [`GET /api/sites/${SITE_1}/menus`]: [200, LIVE],
      [`GET /api/sites/${SITE_1}/design`]: () => [200, { draft: { theme: null, menus: draft } }],
      [`PUT /api/sites/${SITE_1}/design/menus`]: (put) => {
        draft = MENUS_DRAFT(put.body as object);
        return [200, { menus: draft }];
      },
    });
    renderAt(`${DESIGN}/menus`);
    const maps = await screen.findByRole("group", { name: "Main menu: <b>Maps</b>" });
    // A label is text, never markup.
    expect(document.querySelector("form b")).toBeNull();
    await userEvent.click(within(maps).getByRole("button", { name: "Move up" }));
    await userEvent.click(screen.getByRole("button", { name: "Add a link to the footer menu" }));
    const added = screen.getByRole("group", { name: "Footer menu: link 1" });
    await userEvent.type(within(added).getByRole("textbox", { name: /Label/ }), "Visit us");
    await userEvent.click(within(added).getByRole("button", { name: /Goes to/ }));
    await userEvent.click(await screen.findByRole("option", { name: "A web address" }));
    await userEvent.type(
      within(screen.getByRole("group", { name: "Footer menu: Visit us" })).getByRole("textbox", {
        name: /Web address/,
      }),
      "https://example.org/visit",
    );
    await userEvent.click(screen.getByRole("button", { name: "Save menus" }));
    expect(await screen.findByText("Menus saved in the draft. Publish to show them.")).toBeTruthy();
    const put = sent.find((x) => x.method === "PUT");
    expect(put?.headers["if-none-match"]).toBe("*");
    expect(put?.body).toEqual({
      main: [
        { label: "<b>Maps</b>", link: { type: "search", query: "maps" } },
        { label: "Home", link: { type: "home" } },
      ],
      footer: [{ label: "Visit us", link: { type: "url", url: "https://example.org/visit" } }],
    });
    expect(await screen.findByText(/Not published yet: the menus/)).toBeTruthy();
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
    const lantern = await screen.findByRole("group", { name: "Main menu: Lantern" });
    expect(screen.queryByRole("group", { name: "Main menu: Home" })).toBeNull();
    await userEvent.click(screen.getByRole("button", { name: "Save menus" }));
    expect(await within(lantern).findByText("Link to a record by its ID.")).toBeTruthy();
    expect(sent.find((x) => x.method === "PUT")?.headers["if-match"]).toBe('"v2"');
    await userEvent.click(within(lantern).getByRole("button", { name: "Remove" }));
    expect(screen.queryByRole("group", { name: "Main menu: Lantern" })).toBeNull();
    expect(screen.getAllByText("No links yet.")).toHaveLength(2);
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
    expect(within(row).getByText(/2026-12-01 · \/news\/reopens · Published/)).toBeTruthy();
    await userEvent.click(within(row).getByRole("button", { name: "Edit" }));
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
    const date = screen.getByRole("textbox", { name: /Date/ });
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
    await userEvent.click(within(again).getByRole("button", { name: "Delete" }));
    expect(sent.some((x) => x.method === "DELETE")).toBe(false);
    await userEvent.click(
      within(again).getByRole("button", { name: "Delete The reading room reopens for good" }),
    );
    await waitFor(() => {
      expect(sent.find((x) => x.method === "DELETE")?.headers["if-match"]).toBe('"v3"');
    });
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

describe("pages (T-084d2)", () => {
  const ABOUT = {
    id: "6a2f4c1e-3b5d-4e7f-8a9b-0c1d2e3f4a5b",
    title: "About <i>us</i>",
    address: "/about",
    blocks: [{ type: "text", paragraphs: ["An invented archive.", "Open daily."] }],
  };

  it("adds a page with blocks and saves all the pages as a draft", async () => {
    let draft: unknown = null;
    const sent = server({
      [`GET /api/sites/${SITE_1}/theme`]: [200, { settings: VIEW }],
      [`GET /api/sites/${SITE_1}/pages`]: [200, { pages: { pages: [ABOUT] }, version: 1 }],
      [`GET /api/sites/${SITE_1}/design`]: () => [200, { draft: { theme: null, pages: draft } }],
      [`PUT /api/sites/${SITE_1}/design/pages`]: (put) => {
        draft = { pages: put.body, version: 1, basedOn: 1, changedAt: "2026-11-30T10:00:00.000Z" };
        return [200, { pages: draft }];
      },
    });
    vi.stubGlobal("crypto", { randomUUID: () => "1d2c3b4a-5e6f-4a7b-8c9d-0e1f2a3b4c5d" });
    renderAt(`${DESIGN}/pages`);
    const about = await screen.findByRole("group", { name: "Page: About <i>us</i>" });
    expect(document.querySelector("form i")).toBeNull();
    await userEvent.click(within(about).getByRole("button", { name: "Edit" }));
    const text = screen.getByRole("group", { name: "Block 1: Text" });
    expect(within(text).getByRole<HTMLTextAreaElement>("textbox", { name: /Text/ }).value).toBe(
      "An invented archive.\n\nOpen daily.",
    );
    await userEvent.click(screen.getByRole("button", { name: "Add a page" }));
    await userEvent.type(screen.getByRole("textbox", { name: /Title/ }), "Visit");
    const address = screen.getByRole("textbox", { name: /Address/ });
    await userEvent.type(address, "visit");
    await userEvent.click(screen.getByRole("button", { name: /A new block/ }));
    await userEvent.click(await screen.findByRole("option", { name: "Heading" }));
    await userEvent.click(screen.getByRole("button", { name: "Add the block" }));
    await userEvent.type(
      within(screen.getByRole("group", { name: "Block 1: Heading" })).getByRole("textbox", {
        name: /Heading/,
      }),
      "Opening hours",
    );
    await userEvent.click(screen.getByRole("button", { name: "Save pages" }));
    expect(await screen.findByText("Pages saved in the draft. Publish to show them.")).toBeTruthy();
    const put = sent.find((x) => x.method === "PUT");
    expect(put?.headers["if-none-match"]).toBe("*");
    expect(put?.body).toEqual({
      pages: [
        ABOUT,
        {
          id: "1d2c3b4a-5e6f-4a7b-8c9d-0e1f2a3b4c5d",
          title: "Visit",
          address: "/visit",
          blocks: [{ type: "heading", level: 2, text: "Opening hours" }],
        },
      ],
    });
    expect(await screen.findByText(/Not published yet: the pages/)).toBeTruthy();
  });

  it("shows the server's refusal by the field, and the menus can link to a page", async () => {
    server({
      [`GET /api/sites/${SITE_1}/theme`]: [200, { settings: VIEW }],
      [`GET /api/sites/${SITE_1}/pages`]: [200, { pages: { pages: [ABOUT] }, version: 1 }],
      [`GET /api/sites/${SITE_1}/menus`]: [200, { menus: { main: [], footer: [] }, version: 0 }],
      [`PUT /api/sites/${SITE_1}/design/pages`]: [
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
      ],
    });
    const { router } = renderAt(`${DESIGN}/pages`);
    await userEvent.click(
      within(await screen.findByRole("group", { name: "Page: About <i>us</i>" })).getByRole(
        "button",
        { name: "Edit" },
      ),
    );
    await userEvent.click(screen.getByRole("button", { name: "Save pages" }));
    expect(
      (await screen.findAllByText(/Addresses starting \/records are the public site's own/)).length,
    ).toBeGreaterThan(0);
    await router.navigate(`${DESIGN}/menus`);
    await userEvent.click(
      await screen.findByRole("button", { name: "Add a link to the main menu" }),
    );
    const link = screen.getByRole("group", { name: "Main menu: link 1" });
    await userEvent.click(within(link).getByRole("button", { name: /Goes to/ }));
    await userEvent.click(await screen.findByRole("option", { name: "One of the site's pages" }));
    await userEvent.click(within(link).getByRole("button", { name: /The page/ }));
    expect(await screen.findByRole("option", { name: "About <i>us</i> (/about)" })).toBeTruthy();
  });
});

describe("headers and footers (T-084f1)", () => {
  it("edits the header and footer as blocks and saves them as a draft", async () => {
    let draft: unknown = null;
    const sent = server({
      [`GET /api/sites/${SITE_1}/theme`]: [200, { settings: VIEW }],
      [`GET /api/sites/${SITE_1}/pages`]: [200, { pages: { pages: [] }, version: 0 }],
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
    expect(await screen.findByText(/Not published yet: the header and footer/)).toBeTruthy();
  });
});

describe("the dated notice (T-088b)", () => {
  function noticeServer(notice: unknown, put: (s: Sent) => Reply) {
    return server({
      [`GET /api/sites/${SITE_1}/theme`]: [200, { settings: VIEW }],
      [`GET /api/sites/${SITE_1}/pages`]: [200, { pages: { pages: [] }, version: 0 }],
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
    const text = await screen.findByRole<HTMLInputElement>("textbox", { name: "Notice text" });
    expect(text.value).toBe("Closed early");
    const starts = screen.getByLabelText<HTMLInputElement>("Starts");
    expect(starts.value).toBe(local(live.startsAt));
    expect(starts.type).toBe("datetime-local");
    expect(screen.getByLabelText<HTMLInputElement>("Ends").value).toBe(local(live.endsAt));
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
    await screen.findByRole("textbox", { name: "Notice text" });
    await userEvent.click(screen.getByRole("button", { name: "Save header and footer" }));
    expect((await screen.findAllByText("A notice ends after it starts.")).length).toBeGreaterThan(
      0,
    );
    await userEvent.clear(screen.getByRole("textbox", { name: "Notice text" }));
    await userEvent.clear(screen.getByLabelText("Starts"));
    await userEvent.clear(screen.getByLabelText("Ends"));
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
    await screen.findByRole("button", { name: "Use Reading Room" });
    expect(screen.queryByRole("heading", { name: "Starter themes" })).toBeNull();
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
    expect(await screen.findByRole("heading", { name: "Starter themes" })).toBeTruthy();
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
