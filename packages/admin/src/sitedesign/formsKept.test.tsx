// @vitest-environment jsdom
// Full review F45: what Design's and Site settings' forms keep, and what they
// say, when someone else changed the same thing, a save is on its way, or the
// password is asked for in between. Every name is invented.
import { act, cleanup, screen, waitFor, within } from "@testing-library/react";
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
import { hasUnsavedChanges } from "../idle/unsaved";
import { pagesStore } from "./pages.fixtures";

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
const SITE = `/api/sites/${SITE_1}`;
const DESIGN = `/sites/${SITE_1}/design`;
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
const THEMES = [
  {
    theme: {
      key: "reading-room",
      name: "Reading Room",
      version: "1.0.0",
      colors: COLORS,
      fonts: FONTS,
    },
    revision: 1,
    installedAt: "2026-11-30T10:00:00.000Z",
  },
];
const VIEW = {
  themeKey: "reading-room",
  adjustments: {},
  version: 1,
  effective: { colors: COLORS, fonts: FONTS },
  warnings: [],
};

type Routes = Record<string, Reply | ((s: Sent) => Reply)>;
function server(routes: Routes, systemAdmin = false) {
  return fakeServer({
    "GET /api/me": [200, { ...me([A1]), systemAdmin }],
    "GET /api/site-locks": [200, { locked: [] }],
    "GET /api/working-site": [200, { createKinds: ["object"], review: false, design: true }],
    "GET /api/themes": [200, { themes: THEMES }],
    "GET /api/themes/starters": [200, { starters: [] }],
    "GET /api/packs": [200, { packs: [] }],
    [`GET ${SITE}/packs`]: [200, { packs: [] }],
    [`GET ${SITE}/theme`]: [200, { settings: VIEW }],
    [`GET ${SITE}/logo`]: [404, { error: "not_found" }],
    [`GET ${SITE}/design`]: [200, { draft: { theme: null } }],
    ...pagesStore(SITE_1, {}).routes,
    ...routes,
  });
}
const puts = (sent: readonly Sent[]) => sent.filter((x) => x.method === "PUT");

/** Holds back the answers to these requests until each is let go. */
function holdBack(method: string): (() => void)[] {
  const waiting: (() => void)[] = [];
  const plain = globalThis.fetch;
  vi.stubGlobal("fetch", async (...args: Parameters<typeof fetch>) => {
    if (args[1]?.method === method) {
      await new Promise<void>((done) => {
        waiting.push(done);
      });
    }
    return plain(...args);
  });
  return waiting;
}

/** A server that wants the password again before the first change it is asked for. */
function wantsPassword() {
  let fresh = false;
  return {
    first: (then: () => Reply) => (): Reply =>
      fresh ? then() : [403, { error: "reauthentication_required" }],
    routes: {
      "POST /api/reauthenticate": () => {
        fresh = true;
        return [200, { session: me([A1]) }] as Reply;
      },
    } as Routes,
    enter: async () => {
      await userEvent.type(await screen.findByLabelText("Your password"), "an invented passphrase");
      await userEvent.type(screen.getByLabelText(/Code from your app/), "123456");
      await userEvent.click(screen.getByRole("button", { name: "Confirm and continue" }));
    },
  };
}

describe("the logo", () => {
  it("is read again once another is in its place, though its address is the same", async () => {
    let logo = {
      id: "00000000-0000-4000-8000-0000000000aa",
      size: 1000,
      mediaType: "image/png",
      width: 200,
      height: 60,
      description: "The old sign",
      version: 2,
      setAt: "2026-11-30T10:00:00.000Z",
      scan: "clean",
    };
    server({
      [`GET ${SITE}/logo`]: () => [200, { logo }],
      [`PUT ${SITE}/logo/description`]: () => {
        logo = { ...logo, description: "The new sign", version: 3 };
        return [200, { logo }];
      },
    });
    renderAt(`${DESIGN}/theme-settings`);
    const before = (await screen.findByRole("img", { name: "The old sign" })).getAttribute("src");
    await userEvent.click(screen.getByRole("button", { name: "Change description" }));
    await userEvent.click(screen.getByRole("button", { name: "Save description" }));
    const after = (await screen.findByRole("img", { name: "The new sign" })).getAttribute("src");
    expect(after).not.toBe(before);
    expect(after).toContain("/logo/content");
  });
});

describe("menus", () => {
  it("left while a save is on its way still keep the change made after it", async () => {
    let version = 0;
    const sent = server({
      [`GET ${SITE}/menus`]: [200, { menus: { main: [], footer: [] }, version: 1 }],
      [`PUT ${SITE}/design/menus`]: (put) => {
        // As the server: only the first may be made new, the next names the one before it.
        const asked = put.headers["if-match"];
        if (asked !== (version === 0 ? undefined : `"v${String(version)}"`)) {
          return [412, { error: "version_conflict" }];
        }
        version += 1;
        return [200, { menus: { menus: put.body, version, basedOn: 1 } }];
      },
    });
    const waiting = holdBack("PUT");
    const { router } = renderAt(`${DESIGN}/menus`);
    await userEvent.click(await screen.findByRole("button", { name: "Parts of the archive" }));
    await userEvent.click(screen.getByRole("button", { name: "Add Home" }));
    await waitFor(
      () => {
        expect(waiting).toHaveLength(1);
      },
      { timeout: 5000 },
    );
    await userEvent.click(screen.getByRole("button", { name: "Add Browse" }));
    await act(() => router.navigate(`${DESIGN}/start`));
    waiting[0]?.();
    await waitFor(
      () => {
        expect(waiting).toHaveLength(2);
      },
      { timeout: 5000 },
    );
    waiting[1]?.();
    await waitFor(() => {
      expect(version).toBe(2);
    });
    const last = puts(sent).at(-1)?.body as { main: { label: string }[] };
    expect(last.main.map((item) => item.label)).toEqual(["Home", "Browse"]);
  });
});

describe("page layouts", () => {
  it("keep a layout someone else chose since the page was last open here", async () => {
    let layouts: Record<string, string> = {};
    let version = 1;
    const settings = () => ({ ...VIEW, version, adjustments: { layouts } });
    const sent = server({
      [`GET ${SITE}/theme`]: () => [200, { settings: settings() }],
      [`GET ${SITE}/field-display`]: [200, { display: { hidden: {} }, version: 0, templates: [] }],
      [`PUT ${SITE}/design/theme`]: (s) => [
        200,
        {
          theme: {
            settings: { ...VIEW, ...(s.body as object), version: 1 },
            basedOn: version,
            changedAt: "2026-12-01T10:00:00.000Z",
          },
        },
      ],
    });
    const { router } = renderAt(`${DESIGN}/page-templates`);
    await screen.findByRole("group", { name: "Which page" });
    await act(() => router.navigate(`/sites/${SITE_1}`));
    layouts = { collection: "grid" };
    version = 2;
    // Shown from the last visit first, then as it is read again.
    await act(() => router.navigate(`${DESIGN}/page-templates`));
    await screen.findByRole("group", { name: "Which page" });
    await act(() => new Promise((done) => setTimeout(done, 50)));
    await userEvent.click(screen.getByRole("button", { name: "Pictures above the details" }));
    await userEvent.click(screen.getByRole("button", { name: "Save layouts" }));
    await screen.findByText(/Layouts saved in the draft/);
    expect(puts(sent)[0]?.body).toMatchObject({
      adjustments: { layouts: { collection: "grid", item: "stack" } },
    });
  });

  it("offer their version when someone else saved first", async () => {
    server({
      [`GET ${SITE}/field-display`]: [200, { display: { hidden: {} }, version: 0, templates: [] }],
      [`PUT ${SITE}/design/theme`]: [412, { error: "version_conflict" }],
    });
    renderAt(`${DESIGN}/page-templates`);
    await userEvent.click(
      await screen.findByRole("button", { name: "Pictures above the details" }),
    );
    await userEvent.click(screen.getByRole("button", { name: "Save layouts" }));
    await userEvent.click(await screen.findByRole("button", { name: "Load their version" }));
    await waitFor(() => {
      expect(screen.queryByRole("button", { name: "Load their version" })).toBeNull();
    });
  });
});

describe("news and events", () => {
  const post = (id: string, title: string, version = 1) => ({
    id,
    post: { title, slug: title.toLowerCase(), date: "2026-12-01", paragraphs: [`${title}.`] },
    state: "published",
    version,
  });
  const ONE = "5e6f7a8b-9c0d-4e1f-8a2b-3c4d5e6f7a8b";
  const TWO = "1a2b3c4d-5e6f-4a7b-8c9d-0e1f2a3b4c5d";
  const off = (name: string) => screen.getByRole<HTMLButtonElement>("button", { name }).disabled;

  it("never open another post over the one being written, or while it is saved", async () => {
    server({
      [`GET ${SITE}/news`]: [200, { posts: [post(ONE, "Reopening"), post(TWO, "Bake sale")] }],
      [`PUT ${SITE}/news/${ONE}`]: [200, { post: post(ONE, "Reopening", 2) }],
    });
    const waiting = holdBack("PUT");
    renderAt(`${DESIGN}/news`);
    await userEvent.click(await screen.findByRole("button", { name: "Edit Reopening" }));
    expect(off("Edit Bake sale")).toBe(true);
    await userEvent.click(screen.getByRole("button", { name: "Save the post" }));
    await waitFor(() => {
      expect(waiting).toHaveLength(1);
    });
    expect(off("Cancel")).toBe(true);
    waiting[0]?.();
    expect(await screen.findByText("Post saved.")).toBeTruthy();
    expect(off("Edit Bake sale")).toBe(false);
  });

  it("never open another event over the one being written, from the calendar either", async () => {
    const at = new Date();
    const event = (id: string, title: string) => ({
      id,
      event: {
        title,
        startsAt: at.toISOString(),
        endsAt: new Date(at.getTime() + 3_600_000).toISOString(),
        paragraphs: [],
      },
      state: "draft",
      importedFrom: null,
      version: 1,
    });
    server({ [`GET ${SITE}/events`]: [200, { events: [event(ONE, "Tour"), event(TWO, "Talk")] }] });
    renderAt(`${DESIGN}/events`);
    await userEvent.click(await screen.findByRole("button", { name: "Edit Tour" }));
    expect(off("Edit Talk")).toBe(true);
    const calendar = screen.getByRole("table");
    for (const one of within(calendar).getAllByRole<HTMLButtonElement>("button")) {
      expect(one.disabled).toBe(true);
    }
    await userEvent.click(screen.getByRole("button", { name: "Cancel" }));
    expect(off("Edit Talk")).toBe(false);
  });

  it("start a new post without the last one's refusal", async () => {
    server({
      [`GET ${SITE}/news`]: [200, { posts: [post(ONE, "Reopening")] }],
      [`PUT ${SITE}/news/${ONE}`]: [
        422,
        {
          error: "invalid",
          issues: [{ path: ["slug"], code: "taken", message: "Another post has this address." }],
        },
      ],
    });
    renderAt(`${DESIGN}/news`);
    await userEvent.click(await screen.findByRole("button", { name: "Edit Reopening" }));
    await userEvent.click(screen.getByRole("button", { name: "Save the post" }));
    expect((await screen.findAllByText("Another post has this address.")).length).toBeGreaterThan(
      0,
    );
    await userEvent.click(screen.getByRole("button", { name: "Cancel" }));
    await userEvent.click(screen.getByRole("button", { name: "Write a post" }));
    expect(screen.queryByText("Another post has this address.")).toBeNull();
  });

  it("take a post back once someone else's change to it was read", async () => {
    let now = post(ONE, "Reopening", 1);
    const sent = server({
      [`GET ${SITE}/news`]: () => [200, { posts: [now] }],
      [`PUT ${SITE}/news/${ONE}`]: (put) =>
        put.headers["if-match"] === `"v${String(now.version)}"`
          ? [200, { post: { ...now, state: "draft", version: now.version + 1 } }]
          : [412, { error: "version_conflict" }],
    });
    renderAt(`${DESIGN}/news`);
    await userEvent.click(await screen.findByRole("button", { name: /^More for / }));
    now = post(ONE, "Reopening", 2);
    const back = () => screen.getByRole("button", { name: "Make it a draft again" });
    await userEvent.click(back());
    await screen.findByRole("alert");
    await userEvent.click(back());
    await waitFor(() => {
      expect(puts(sent).map((x) => x.headers["if-match"])).toEqual(['"v1"', '"v2"']);
    });
  });
});

describe("themes and packs installed after the password was asked for", () => {
  it("a theme leaves the list of those to install", async () => {
    const password = wantsPassword();
    let starters = [{ key: "harbor", name: "Harbor" }];
    server(
      {
        ...password.routes,
        "GET /api/themes/starters": () => [200, { starters }],
        "POST /api/themes/starters/harbor": password.first(() => {
          starters = [];
          return [201, { theme: {} }];
        }),
      },
      true,
    );
    renderAt(`${DESIGN}/themes`);
    await userEvent.click(await screen.findByRole("button", { name: "Install Harbor" }));
    await password.enter();
    await screen.findByText(/Harbor is installed/);
    await waitFor(() => {
      expect(screen.queryByRole("button", { name: "Install Harbor" })).toBeNull();
    });
  });

  it("a pack is listed as removed, and a refusal is said", async () => {
    const password = wantsPassword();
    let packs = [
      { pack: { key: "basics", name: "Basics", version: "1.0.0", presets: [] }, revision: 1 },
      { pack: { key: "tours", name: "Tours", version: "1.0.0", presets: [] }, revision: 1 },
    ];
    server(
      {
        ...password.routes,
        "GET /api/packs": () => [200, { packs }],
        "DELETE /api/packs/basics": password.first(() => {
          packs = packs.slice(1);
          return [200, { removed: true }];
        }),
      },
      true,
    );
    renderAt(`${DESIGN}/themes`);
    await userEvent.click(await screen.findByRole("button", { name: "Remove Basics" }));
    await userEvent.click(screen.getByRole("button", { name: "Remove the pack" }));
    await password.enter();
    await screen.findByText("Basics is removed.");
    await waitFor(() => {
      expect(screen.queryByRole("button", { name: "Remove Basics" })).toBeNull();
    });
    cleanup();

    const again = wantsPassword();
    server(
      {
        ...again.routes,
        "GET /api/packs": () => [200, { packs }],
        "DELETE /api/packs/tours": again.first(() => [500, { error: "internal_error" }]),
      },
      true,
    );
    renderAt(`${DESIGN}/themes`);
    await userEvent.click(await screen.findByRole("button", { name: "Remove Tours" }));
    await userEvent.click(screen.getByRole("button", { name: "Remove the pack" }));
    await again.enter();
    expect(await screen.findByRole("alert")).toBeTruthy();
  });

  it("a saved copy of the look is among the themes", async () => {
    const password = wantsPassword();
    let themes = THEMES;
    server(
      {
        ...password.routes,
        "GET /api/themes": () => [200, { themes }],
        "POST /api/themes": password.first(() => {
          const [first] = THEMES;
          if (first !== undefined) {
            themes = [
              ...THEMES,
              { ...first, theme: { ...first.theme, key: "copy-1", name: "The copy" } },
            ];
          }
          return [201, { theme: {} }];
        }),
      },
      true,
    );
    renderAt(`${DESIGN}/themes`);
    await userEvent.click(await screen.findByRole("button", { name: "Save a copy of this look" }));
    await password.enter();
    expect(await screen.findByRole("heading", { name: "The copy" })).toBeTruthy();
  });

  it("a pack removed since it was ticked isn't offered with the others", async () => {
    const pack = (key: string, name: string) => ({
      key,
      name,
      version: "1.0.0",
      count: 1,
      offered: false,
    });
    let packs = [pack("basics", "Basics"), pack("tours", "Tours")];
    const sent = server(
      {
        [`GET ${SITE}/packs`]: () => [200, { packs }],
        [`PUT ${SITE}/packs`]: () => [200, { packs }],
        "GET /api/packs": () => [
          200,
          { packs: packs.map((p) => ({ pack: { ...p, presets: [] }, revision: 1 })) },
        ],
        "DELETE /api/packs/basics": () => {
          packs = packs.slice(1);
          return [200, { removed: true }];
        },
      },
      true,
    );
    renderAt(`${DESIGN}/themes`);
    await userEvent.click(await screen.findByRole("checkbox", { name: "Basics" }));
    await userEvent.click(screen.getByRole("checkbox", { name: "Tours" }));
    await userEvent.click(await screen.findByRole("button", { name: "Remove Basics" }));
    await userEvent.click(screen.getByRole("button", { name: "Remove the pack" }));
    await waitFor(() => {
      expect(screen.queryByRole("checkbox", { name: "Basics" })).toBeNull();
    });
    await userEvent.click(screen.getByRole("button", { name: "Save what the builder offers" }));
    await screen.findByText(/The page builder offers these packs/);
    expect(puts(sent)[0]?.body).toEqual({ offered: ["tours"] });
  });

  it("packs that can't be read aren't said to be none", async () => {
    server({ "GET /api/packs": [404, { error: "not_found" }] }, true);
    renderAt(`${DESIGN}/themes`);
    await screen.findByRole("heading", { name: "Packs of sections and widgets" });
    expect(await screen.findByRole("alert")).toBeTruthy();
    expect(screen.queryByText("No packs are installed.")).toBeNull();
  });
});

describe("Google", () => {
  const search = (description: string, version: number) => ({
    settings: { indexing: "allow", description },
    version,
  });

  it("starts from what is there now, not from an earlier visit", async () => {
    let now = search("The old words", 1);
    server({ [`GET ${SITE}/search`]: () => [200, now] });
    const { router } = renderAt(`${DESIGN}/search`);
    await screen.findByDisplayValue("The old words");
    await act(() => router.navigate(`${DESIGN}/start`));
    now = search("Someone else's words", 2);
    await act(() => router.navigate(`${DESIGN}/search`));
    expect(await screen.findByDisplayValue("Someone else's words")).toBeTruthy();
  });

  it("opens the settings the server refused, with the reason at the box (as the server words it)", async () => {
    server({
      [`GET ${SITE}/search`]: [200, search("Words", 1)],
      [`PUT ${SITE}/search`]: [
        422,
        {
          error: "invalid",
          issues: [
            {
              path: ["settings", "favicon"],
              code: "unfit_favicon",
              message: "The icon must be square.",
            },
          ],
        },
      ],
    });
    renderAt(`${DESIGN}/search`);
    await screen.findByDisplayValue("Words");
    await userEvent.click(screen.getByRole("button", { name: "Save" }));
    // At its own box, in a part that was closed, and under the form.
    await waitFor(() => {
      expect(screen.getAllByText("The icon must be square.").length).toBeGreaterThan(1);
    });
  });

  it("offers their version when someone else saved first", async () => {
    let now = search("The old words", 1);
    server({
      [`GET ${SITE}/search`]: () => [200, now],
      [`PUT ${SITE}/search`]: [412, { error: "version_conflict" }],
    });
    renderAt(`${DESIGN}/search`);
    await userEvent.type(await screen.findByDisplayValue("The old words"), "!");
    now = search("Someone else's words", 2);
    await userEvent.click(screen.getByRole("button", { name: "Save" }));
    await userEvent.click(await screen.findByRole("button", { name: "Load their version" }));
    expect(await screen.findByDisplayValue("Someone else's words")).toBeTruthy();
  });
});

describe("pages", () => {
  it("one that can't be taken off is put back, and the rest can be saved", async () => {
    const GLOBAL = "7b3f4c1e-3b5d-4e7f-8a9b-0c1d2e3f4a5b";
    const store = pagesStore(SITE_1, {
      pages: [],
      globals: [
        { id: GLOBAL, name: "Hours", blocks: [{ type: "text", paragraphs: ["Nine to five."] }] },
      ],
    });
    store.refusals.push([
      422,
      {
        error: "invalid",
        issues: [
          { path: ["pages", "remove", 0], code: "still_used", message: "Visit still uses it." },
        ],
      },
    ]);
    server(store.routes);
    renderAt(`${DESIGN}/pages`);
    await userEvent.click(await screen.findByRole("button", { name: "Remove Hours" }));
    await userEvent.click(screen.getByRole("button", { name: "Save pages" }));
    await screen.findByText("Visit still uses it.");
    await userEvent.click(screen.getByRole("button", { name: "Put Hours back" }));
    expect(screen.queryByText("Visit still uses it.")).toBeNull();
    expect(screen.queryByText(/Taken off when you save/)).toBeNull();
    expect(screen.getByRole("button", { name: "Remove Hours" })).toBeTruthy();
  });
});

describe("Site settings", () => {
  const settings = `/sites/${SITE_1}/settings`;

  it("show who may see the site as it is now, not as it was on an earlier visit", async () => {
    let now = { access: "open", version: 1, passwordSet: true, effective: "open" };
    server({ [`GET ${SITE}/public-access`]: () => [200, now] });
    const { router } = renderAt(settings);
    const radio = (name: RegExp) => screen.findByRole<HTMLInputElement>("radio", { name });
    expect((await radio(/^Open/)).checked).toBe(true);
    await act(() => router.navigate(`${DESIGN}/start`));
    now = { access: "restricted", version: 2, passwordSet: true, effective: "restricted" };
    await act(() => router.navigate(settings));
    await waitFor(async () => {
      expect((await radio(/^Restricted/)).checked).toBe(true);
    });
  });

  it("keep a language someone else added since", async () => {
    let now = {
      offered: ["en"],
      default: "en",
      version: 1,
      choices: ["en", "es", "fr"],
      awaitingReview: [],
    };
    const sent = server({
      [`GET ${SITE}/public-access`]: [
        200,
        { access: "open", version: 1, passwordSet: false, effective: "open" },
      ],
      [`GET ${SITE}/languages`]: () => [200, now],
      [`PUT ${SITE}/languages`]: (s) => [200, { ...now, ...(s.body as object), version: 3 }],
    });
    const { router } = renderAt(settings);
    await screen.findByRole("checkbox", { name: /^Spanish/ });
    await act(() => router.navigate(`${DESIGN}/start`));
    now = { ...now, offered: ["en", "es"], version: 2 };
    await act(() => router.navigate(settings));
    await act(() => new Promise((done) => setTimeout(done, 50)));
    await userEvent.click(await screen.findByRole("checkbox", { name: /^French/ }));
    await userEvent.click(screen.getByRole("button", { name: "Save languages" }));
    await waitFor(() => {
      expect(puts(sent).map((x) => x.body)).toEqual([
        { offered: ["en", "es", "fr"], default: "en" },
      ]);
    });
  });
});

describe("what is typed and not saved (S-1947)", () => {
  const POST = {
    id: "00000000-0000-4000-8000-0000000000b1",
    post: {
      title: "Invented fair",
      slug: "invented-fair",
      date: "2026-11-01",
      paragraphs: ["At the invented hall."],
    },
    state: "draft",
    version: 1,
  };
  const EVENT = {
    id: "00000000-0000-4000-8000-0000000000e1",
    event: {
      title: "Invented walk",
      startsAt: "2027-03-01T16:00:00Z",
      endsAt: "2027-03-01T18:00:00Z",
      paragraphs: [],
    },
    state: "draft",
    importedFrom: null,
    version: 1,
  };
  const SEARCH = { settings: { indexing: "allow", description: "" }, version: 0 };
  const routes: Routes = {
    [`GET ${SITE}/news`]: [200, { posts: [POST] }],
    [`GET ${SITE}/events`]: [200, { events: [EVENT] }],
    [`GET ${SITE}/search`]: [200, SEARCH],
    [`GET ${SITE}/media`]: [200, { media: [] }],
    [`GET ${SITE}/public-access`]: [200, { access: "public", version: 0 }],
  };
  const press = (name: string | RegExp) =>
    screen.findByRole("button", { name }).then((button) => userEvent.click(button));
  const type = (label: string | RegExp, words: string) =>
    screen.findByRole("textbox", { name: label }).then((box) => userEvent.type(box, words));
  const leaving = () => screen.queryByRole("region", { name: "Leave without saving?" });

  const forms: readonly {
    readonly tab: string;
    readonly open?: () => Promise<void>;
    readonly typed: () => Promise<void>;
    readonly kept: () => HTMLElement;
  }[] = [
    {
      tab: "pages",
      open: () => screen.findByRole("button", { name: "Save pages" }).then(() => undefined),
      typed: async () => {
        await press("Add a global block");
        await type("Name", "Invented page");
      },
      kept: () => screen.getByDisplayValue("Invented page"),
    },
    {
      tab: "news",
      open: () => press(/^Edit/),
      typed: () => type("Title", " in May"),
      kept: () => screen.getByDisplayValue("Invented fair in May"),
    },
    {
      tab: "events",
      open: () => press("Add an event"),
      typed: () => type("Title", "Invented talk"),
      kept: () => screen.getByDisplayValue("Invented talk"),
    },
    {
      tab: "theme-settings",
      open: () => screen.findByRole("button", { name: "Save logo" }).then(() => undefined),
      typed: () => type("What the logo shows, in words", "An invented sign"),
      kept: () => screen.getByDisplayValue("An invented sign"),
    },
    {
      tab: "search",
      typed: () => type("Your site in one or two sentences", "An invented archive."),
      kept: () => screen.getByDisplayValue("An invented archive."),
    },
  ];
  it.each(forms)("in $tab is asked about before it is left", async ({ tab, open, typed, kept }) => {
    server(routes);
    const { router } = renderAt(`${DESIGN}/${tab}`);
    const at = () => router.state.location.pathname;
    await screen.findByRole("navigation", { name: "Design" });
    await open?.();
    // Nothing typed yet: the browser isn't told to ask.
    const quiet = new Event("beforeunload", { cancelable: true });
    window.dispatchEvent(quiet);
    expect(quiet.defaultPrevented).toBe(false);
    await typed();
    const asks = new Event("beforeunload", { cancelable: true });
    window.dispatchEvent(asks);
    expect(asks.defaultPrevented).toBe(true);
    expect(hasUnsavedChanges()).toBe(true);
    await userEvent.click(screen.getByRole("link", { name: "Menus" }));
    expect(leaving()).not.toBeNull();
    expect(at()).toBe(`${DESIGN}/${tab}`);
    await press("Stay here");
    expect(leaving()).toBeNull();
    expect(kept()).toBeTruthy();
    await userEvent.click(screen.getByRole("link", { name: "Menus" }));
    await press("Leave and lose my changes");
    await waitFor(() => {
      expect(at()).toBe(`${DESIGN}/menus`);
    });
    expect(hasUnsavedChanges()).toBe(false);
  });
});
