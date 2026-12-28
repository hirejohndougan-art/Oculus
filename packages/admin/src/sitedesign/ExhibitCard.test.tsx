// @vitest-environment jsdom
// An exhibit's card on its workspace (S-1320). Every name is invented.
import { cleanup, screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { afterEach, describe, expect, it, vi } from "vitest";
import { fakeServer, me, ORG_A, renderAt, SITE_1, type Reply } from "../testing.fixtures";
import {
  MAX_CARD_BUTTON,
  MAX_CARD_NAME,
  MAX_CARD_PHOTOS,
  MAX_CARD_TEXT,
} from "../../../core/src/exhibit-card";
import { CARD } from "./ExhibitCard";
import type { Exhibit } from "./exhibits";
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
const picture = (n: number, description: string) => ({
  id: id(70 + n),
  description,
  citation: {},
  scan: "clean",
});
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
    [`GET /api/sites/${SITE_1}/media`]: [
      200,
      { media: [picture(1, "A lamp"), picture(2, "A ferry at night")] },
    ],
    [`GET /api/sites/${SITE_1}/pictures`]: [200, { folders: [], archive: [], uses: {} }],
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
  renderAt(`/sites/${SITE_1}/design/exhibits/${FERRIES.id}/card`);
  await screen.findByRole("heading", { level: 2, name: "Card" });
  return {
    store,
    kept: () => store.whole().exhibits[0] as unknown as Exhibit,
    puts: () => sent.filter((s) => s.method === "PUT"),
  };
}
const box = (name: string) => screen.getByRole<HTMLInputElement>("textbox", { name });
const press = (name: string) => userEvent.click(screen.getByRole("button", { name }));
const SAVED = "Saved in the exhibit's draft. Publish it to show it.";

/** Chooses one of the site's pictures in the picker. */
async function pick(name: string) {
  await press("Add a photo");
  const dialog = await screen.findByRole("dialog", { name: "Choose a photo for the card" });
  await userEvent.click(within(dialog).getByRole("tab", { name: "Already on this site" }));
  await userEvent.click(await within(dialog).findByRole("button", { name }));
  // The other tabs are there, out of reach, with what is filled in on them.
  const tab = dialog.querySelector<HTMLElement>("[role=tabpanel]:not([inert])");
  await userEvent.click(within(tab ?? dialog).getByRole("button", { name: "Add to the card" }));
}

describe("an exhibit's Card (S-1320)", () => {
  it("has core's limits", () => {
    expect(CARD).toMatchObject({
      photos: MAX_CARD_PHOTOS,
      name: MAX_CARD_NAME,
      text: MAX_CARD_TEXT,
      button: MAX_CARD_BUTTON,
    });
  });

  it("previews the exhibit's own words until some are typed, and keeps only what was chosen", async () => {
    const { kept } = await open({ ...FERRIES, summary: "Lamps on the water." });
    const preview = screen.getByRole("region", { name: "Preview" });
    expect(within(preview).getByText("Night ferries")).toBeTruthy();
    expect(within(preview).getByText("Lamps on the water.")).toBeTruthy();
    expect(within(preview).getByText("See the exhibit")).toBeTruthy();
    await userEvent.type(box("Name"), "Ferries");
    await userEvent.type(box("Link words"), " Come aboard ");
    expect(within(preview).getByText("Ferries")).toBeTruthy();
    await press("Save card");
    await screen.findByText(SAVED);
    expect(kept().card).toEqual({ name: "Ferries", button: "Come aboard" });
    // Emptied again, nothing is left of it.
    await userEvent.clear(box("Name"));
    await userEvent.clear(box("Link words"));
    await press("Save card");
    await waitFor(() => {
      expect(kept()).toEqual({ ...FERRIES, summary: "Lamps on the water." });
    });
  });

  it("chooses photos, puts them in order and takes them away", async () => {
    const { kept } = await open();
    await pick("A lamp");
    await pick("A ferry at night");
    expect(box("What photo 1 shows").value).toBe("A lamp");
    const preview = screen.getByRole("region", { name: "Preview" });
    expect(within(preview).getByRole("img", { name: "A lamp" })).toBeTruthy();
    await press("Move photo 2 earlier");
    expect(within(preview).getByRole("img", { name: "A ferry at night" })).toBeTruthy();
    await press("Save card");
    await screen.findByText(SAVED);
    expect(kept().card).toEqual({
      photos: [
        { mediaId: id(72), description: "A ferry at night" },
        { mediaId: id(71), description: "A lamp" },
      ],
    });
    await press("Remove photo 1");
    await press("Save card");
    await waitFor(() => {
      expect(kept().card).toEqual({ photos: [{ mediaId: id(71), description: "A lamp" }] });
    });
  });

  it("offers the main site's colours only to an exhibit with its own", async () => {
    await open();
    expect(screen.queryByRole("button", { name: /Match this exhibit/ })).toBeNull();
    cleanup();
    await open({ ...FERRIES, look: { colors: { link: "#aa3300" } } });
    expect(screen.getByRole("button", { name: /Match this exhibit/ })).toBeTruthy();
  });
});
