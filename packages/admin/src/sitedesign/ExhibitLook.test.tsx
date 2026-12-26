// @vitest-environment jsdom
// An exhibit's own colours and fonts on its workspace (T-207h). Every name
// is invented.
import { cleanup, screen, waitFor } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { afterEach, describe, expect, it, vi } from "vitest";
import { fakeServer, me, ORG_A, renderAt, SITE_1, type Reply } from "../testing.fixtures";
import { without, type Exhibit } from "./exhibits";
import { pagesStore } from "./pages.fixtures";
import { COLOR_ROLES } from "./types";

afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
});

const id = (n: number) => `1a2f4c1e-3b5d-4e7f-8a9b-${String(n).padStart(12, "0")}`;
const page = (n: number, title: string, address: string) => ({
  id: id(n),
  title,
  address,
  blocks: [],
});
const FERRIES: Exhibit = {
  id: id(90),
  title: "Night ferries",
  coverPageId: id(1),
  pageIds: [id(2)],
  header: { blocks: [] },
  menu: [],
};
const SITE_LOOK = {
  colors: Object.fromEntries(COLOR_ROLES.map((r) => [r, "#334455"])),
  fonts: { heading: "roboto", body: "lora", mono: "ibm-plex-mono" },
};

async function open(exhibit: Exhibit = FERRIES, more: object = {}, exhibitOnly = false) {
  const store = pagesStore(SITE_1, {
    pages: [page(1, "Night ferries", "/ferries"), page(2, "Lamps", "/ferries/lamps")],
    exhibits: [exhibit],
  });
  const one = `GET /api/sites/${SITE_1}/exhibits/*` as const;
  const sent = fakeServer({
    "GET /api/me": [
      200,
      me([
        {
          siteId: SITE_1,
          organizationId: ORG_A,
          siteName: "Invented archive site",
          organizationName: "Invented Archive",
        },
      ]),
    ],
    "GET /api/working-site": [
      200,
      { createKinds: [], review: false, design: !exhibitOnly, exhibits: exhibitOnly },
    ],
    [`GET /api/sites/${SITE_1}/theme`]: [200, { settings: null }],
    ...store.routes,
    [one]: (request): Reply => {
      const [status, body] = store.routes[one]?.(request) ?? [404, {}];
      const { exhibit: read } = body as { exhibit: object };
      return [status, { exhibit: { ...read, siteLook: SITE_LOOK, ...more } }];
    },
    [`GET /api/sites/${SITE_1}/design`]: (): Reply => [
      200,
      { draft: { theme: null, pages: store.draftView() } },
    ],
  });
  renderAt(`/sites/${SITE_1}/design/exhibits/${FERRIES.id}/look`);
  await screen.findByRole("heading", { level: 2, name: "Colours and fonts" });
  return {
    store,
    kept: () => store.whole().exhibits[0] as unknown as Exhibit,
    puts: () => sent.filter((s) => s.method === "PUT"),
  };
}
const box = (name: string) => screen.getByRole<HTMLInputElement>("textbox", { name });
const press = (name: string) => userEvent.click(screen.getByRole("button", { name }));

describe("an exhibit's Colours and fonts (T-207h)", () => {
  it("shows the site's beside each, but the footer's, and keeps only what is changed", async () => {
    const { kept, puts } = await open();
    expect(await screen.findAllByText("Site: #334455")).toHaveLength(COLOR_ROLES.length - 2);
    expect(screen.queryByRole("textbox", { name: /Footer/ })).toBeNull();
    expect(screen.getByRole("button", { name: /The site's \(Lora\)/ })).toBeTruthy();
    await userEvent.type(box("Links"), " #AA3300 ");
    await press("Save colours and fonts");
    await screen.findByText("Saved in the exhibit's draft. Publish it to show it.");
    expect(kept()).toEqual({ ...FERRIES, look: { colors: { link: "#aa3300" } } });
    expect(puts()).toHaveLength(1);
    // Back to the site's: nothing of its own is left.
    await press("Use the site's again");
    expect(box("Links").value).toBe("");
    await press("Save colours and fonts");
    await waitFor(() => {
      expect(kept()).toEqual(FERRIES);
    });
  });

  it("marks what isn't a colour, and what can't be read, on its field", async () => {
    const { store, puts } = await open();
    await userEvent.type(box("Body text"), "red");
    await press("Save colours and fonts");
    expect(document.activeElement).toBe(box("Body text"));
    expect(box("Body text").getAttribute("aria-invalid")).toBe("true");
    expect(puts()).toHaveLength(0);
    await userEvent.clear(box("Body text"));
    await userEvent.type(box("Body text"), "#eeeeee");
    store.refusals.push([
      422,
      {
        error: "invalid",
        issues: [
          {
            path: ["pages", "exhibits", 0, "look", "colors", "text"],
            code: "low_contrast",
            // As the service says it: the roles, without their colours.
            message:
              '"text" on "page" has a contrast of 1.20:1; it needs at least 4.5:1 to be readable (WCAG 2.2 AA).',
          },
        ],
      },
    ]);
    await press("Save colours and fonts");
    expect(
      await screen.findByText(
        "Too little contrast on Page background: 1.20 to 1 (at least 4.5 to 1 needed).",
      ),
    ).toBeTruthy();
    expect(document.activeElement).toBe(box("Body text"));
    expect(screen.getByText(/^Some colours are too low in contrast/)).toBeTruthy();
  });

  it("says when the site's change of theme has set its colours aside", async () => {
    await open({ ...FERRIES, look: { colors: { page: "#ffffff" } } }, { lookUnreadable: true });
    expect(await screen.findByText(/^The main site's colours changed/)).toBeTruthy();
    expect(box("Page background").value).toBe("#ffffff");
  });

  it("needs a header of its own first, which only a site manager gives it", async () => {
    const bare = without(FERRIES, "header", "menu");
    await open(bare);
    expect(screen.getByRole("button", { name: "Give it its own header and menu" })).toBeTruthy();
    expect(screen.queryByRole("button", { name: "Save colours and fonts" })).toBeNull();
    cleanup();
    vi.unstubAllGlobals();
    await open(bare, {}, true);
    expect(screen.getByText(/A site manager can give it its own/)).toBeTruthy();
    expect(screen.queryByRole("button", { name: /Give it/ })).toBeNull();
  });
});
