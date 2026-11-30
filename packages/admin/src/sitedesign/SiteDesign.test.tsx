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

  it("puts each contrast refusal on its colour's field, in the fields' words (T-084a2a)", async () => {
    server({
      [`GET /api/sites/${SITE_1}/theme`]: [200, { settings: VIEW }],
      [`PUT /api/sites/${SITE_1}/theme`]: [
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
    const text = await screen.findByRole("textbox", { name: "Body text" });
    await user.type(text, "#eeeeee");
    await user.click(screen.getByRole("button", { name: "Save colours and fonts" }));
    expect(await screen.findByText(/Some colours are too low in contrast/)).toBeTruthy();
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
    let stored = { ...VIEW };
    let refuse = true;
    const sent = server({
      [`GET /api/sites/${SITE_1}/theme`]: () => [200, { settings: stored }],
      [`PUT /api/sites/${SITE_1}/theme`]: (s) => {
        if (refuse) {
          // Someone else's save got there first.
          refuse = false;
          stored = { ...VIEW, version: 2, adjustments: { colors: { link: "#112233" } } };
          return [412, { error: "version_conflict" }];
        }
        stored = {
          ...stored,
          version: 3,
          adjustments: (s.body as { adjustments: object }).adjustments,
        };
        return [200, { settings: stored }];
      },
    });
    const user = userEvent.setup();
    renderAt(`${DESIGN}/theme-settings`);
    await user.type(await screen.findByRole("textbox", { name: "Body text" }), "#222222");
    await user.click(screen.getByRole("button", { name: "Save colours and fonts" }));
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
    await user.click(screen.getByRole("button", { name: "Save colours and fonts" }));
    const status = await screen.findByText("Colours and fonts saved.");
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
    await user.click(screen.getByRole("button", { name: "Save colours and fonts" }));
    expect(await screen.findByText(/Write it as # and six digits/)).toBeTruthy();
    expect(screen.queryByText("Colours and fonts saved.")).toBeNull();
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
    await user.click(screen.getByRole("button", { name: "Save colours and fonts" }));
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
    let stored: unknown = null;
    let failing = false;
    const sent = server({
      [`GET /api/sites/${SITE_1}/theme`]: () =>
        // The first reload is refused (a 4xx, which isn't tried again by itself).
        failing ? [429, { error: "rate_limited" }] : [200, { settings: stored }],
      [`PUT /api/sites/${SITE_1}/theme`]: (s) => {
        if (s.headers["if-none-match"] === "*") {
          stored = { ...VIEW, themeKey: "plain-access", version: 1 };
          failing = true;
          return [412, { error: "version_conflict" }];
        }
        stored = { ...VIEW, themeKey: "reading-room", version: 2 };
        return [200, { settings: stored }];
      },
    });
    const user = userEvent.setup();
    renderAt(`${DESIGN}/themes`);
    await user.click(await screen.findByRole("button", { name: "Use Reading Room" }));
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
      within(screen.getByText("Plain Access").closest("li") as HTMLElement).getByText(
        "This site's theme",
      ),
    ).toBeTruthy();
    await user.click(screen.getByRole("button", { name: "Use Reading Room" }));
    expect(await screen.findByText("The site now uses Reading Room.")).toBeTruthy();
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
