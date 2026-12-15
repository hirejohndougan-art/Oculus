// @vitest-environment jsdom
// The page blocks' fields in the page builder's Content tab (T-131u2,
// D-247): the Site Design tests that drove the simple block editor (site
// images, forms, collection and theme blocks, global blocks placed), moved
// here when the simple editor was retired from the Pages tab. Each widget's
// Content tab is the Pages tab's own fields, sent as core reads the block.
import { cleanup, screen, within } from "@testing-library/react";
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
const COLORS = { page: "#fbfaf7", text: "#222222", surface: "#ffffff", border: "#cccccc" };
const VIEW = {
  themeKey: "reading-room",
  adjustments: {},
  version: 1,
  effective: { colors: COLORS, fonts: { heading: "roboto", body: "open-sans", mono: "x" } },
  warnings: [],
};
const PAGE_ID = "6a2f4c1e-3b5d-4e7f-8a9b-0c1d2e3f4a5b";
const at = `/sites/${SITE_1}/design/pages/${PAGE_ID}/builder`;

type Block = { readonly type: string } & Record<string, unknown>;
interface Widget {
  readonly id: string;
  readonly kind: "widget";
  readonly widget: string;
  readonly settings: Record<string, unknown>;
}

/** A builder page holding `blocks` as widgets in one full-width column, as the switch makes it. */
function builtPage(title: string, blocks: readonly Block[]) {
  return {
    id: PAGE_ID,
    title,
    address: "/page",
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
              children: blocks.map(({ type, ...settings }, i): Widget => ({
                id: `widgeta${String(i + 1).padStart(3, "0")}`,
                kind: "widget",
                widget: type,
                settings,
              })),
            },
          ],
        },
      ],
    },
  };
}

function server(page: object, extra: Record<string, Reply | ((s: Sent) => Reply)> = {}) {
  const sent = fakeServer({
    "GET /api/me": [200, me([A1])],
    "GET /api/working-site": [200, { createKinds: ["object"], review: false, design: true }],
    [`GET /api/sites/${SITE_1}/theme`]: [200, { settings: VIEW }],
    [`GET /api/sites/${SITE_1}/design`]: [200, { draft: { theme: null } }],
    [`GET /api/sites/${SITE_1}/pages`]: [200, { pages: { pages: [page] }, version: 1 }],
    [`PUT /api/sites/${SITE_1}/design/pages`]: (put) => [
      200,
      { pages: { pages: put.body, version: 5, basedOn: 1, changedAt: "2026-12-14T10:00:00Z" } },
    ],
    ...extra,
  });
  return sent;
}

/** The blocks saved: the page's widgets, in order, as blocks. */
function savedBlocks(sent: readonly Sent[]): Block[] {
  const put = sent.find((x) => x.method === "PUT");
  const page = (put?.body as { pages: ReturnType<typeof builtPage>[] }).pages[0];
  const column = page?.layout.sections[0]?.children[0];
  return (column?.children ?? []).map((w) => ({ type: w.widget, ...w.settings }));
}

async function open(title: string) {
  expect(await screen.findByRole("heading", { level: 1, name: title })).toBeTruthy();
}

async function choose(name: RegExp) {
  const structure = screen.getByRole("treegrid", { name: "Structure" });
  await userEvent.click(within(structure).getByRole("row", { name }));
}

async function save() {
  await userEvent.click(screen.getByRole("button", { name: "Save draft" }));
  await screen.findByText("Saved in the draft. Publish to show it on the site.");
}

describe("site images in the builder (T-088e2, moved by T-131u2)", () => {
  it("reads a site image widget, edits it, and sends it back as one", async () => {
    const MEDIA = "2b3c4d5e-6f7a-4b8c-9d0e-1f2a3b4c5d6e";
    const sent = server(
      builtPage("Visit", [{ type: "media", mediaId: MEDIA, description: "The front door" }]),
    );
    renderAt(at);
    await open("Visit");
    await choose(/^Site image/);
    expect(screen.getByRole<HTMLInputElement>("textbox", { name: /site image's ID/ }).value).toBe(
      MEDIA,
    );
    await userEvent.type(screen.getByRole("textbox", { name: /Caption/ }), "Open daily");
    await save();
    expect(savedBlocks(sent)).toEqual([
      { type: "media", mediaId: MEDIA, description: "The front door", caption: "Open daily" },
    ]);
  });
});

describe("form widgets in the builder (T-088h3b, moved by T-131u2)", () => {
  it("reads a page's form and changes its kind, keeping its introduction as text", async () => {
    const sent = server(
      builtPage("Contact us", [
        { type: "form", kind: "contact", intro: "Write to the <archivist>." },
      ]),
    );
    renderAt(at);
    await open("Contact us");
    await choose(/^Form/);
    expect(screen.getByRole<HTMLTextAreaElement>("textbox", { name: /Introduction/ }).value).toBe(
      "Write to the <archivist>.",
    );
    expect(document.querySelector("archivist")).toBeNull();
    await userEvent.click(screen.getByRole("button", { name: /Which form/ }));
    await userEvent.click(await screen.findByRole("option", { name: "Research request" }));
    expect(screen.getByText(/what they are researching/)).toBeTruthy();
    await save();
    expect(savedBlocks(sent)).toEqual([
      { type: "form", kind: "research_request", intro: "Write to the <archivist>." },
    ]);
  });

  it("adds a form with no introduction to a page that has none", async () => {
    const sent = server(builtPage("Contact us", [{ type: "heading", level: 2, text: "Write" }]));
    renderAt(at);
    await open("Contact us");
    await userEvent.click(screen.getByRole("button", { name: "Add Form" }));
    await save();
    expect(savedBlocks(sent)).toEqual([
      { type: "heading", level: 2, text: "Write" },
      { type: "form", kind: "contact" },
    ]);
  });
});

describe("collection widgets in the builder (T-085a, T-085c, moved by T-131u2)", () => {
  const COLLECTION = "1c2d3e4f-5a6b-4c7d-8e9f-0a1b2c3d4e5f";

  it("keeps a collection widget exactly as it was read when only moved", async () => {
    const FEATURED = {
      type: "featured",
      recordId: "7b3e5d2f-4c6a-4b8e-9f1a-2b3c4d5e6f7a",
      description: "A brass lantern",
    };
    const sent = server(
      builtPage("Collections", [
        { type: "search", label: "Search the letters" },
        FEATURED,
        { type: "recent", count: 4 },
      ]),
    );
    renderAt(at);
    await open("Collections");
    await choose(/^Featured item/);
    expect(
      screen.getByRole<HTMLInputElement>("textbox", { name: /featured record's ID/ }).value,
    ).toBe(FEATURED.recordId);
    const panel = screen.getByRole("complementary", { name: /Featured item/ });
    await userEvent.click(within(panel).getByRole("button", { name: "Move up" }));
    await save();
    expect(savedBlocks(sent)).toEqual([
      FEATURED,
      { type: "search", label: "Search the letters" },
      { type: "recent", count: 4 },
    ]);
  });

  it("adds the six widgets with their settings and sends them as core reads them", async () => {
    const sent = server(builtPage("Collections", [{ type: "heading", level: 2, text: "Find" }]), {
      [`GET /api/records?q=lantern+letters&limit=10`]: [
        200,
        {
          records: [
            {
              recordId: COLLECTION,
              title: "The lantern letters",
              kind: "archival_unit",
              recordTypeKey: null,
              siteId: SITE_1,
              state: "published",
              version: 1,
              updatedAt: "2026-11-30T10:00:00.000Z",
            },
          ],
          next: null,
        },
      ],
    });
    renderAt(at);
    await open("Collections");
    // Each widget added is chosen, so its Content tab is the one shown.
    await userEvent.click(screen.getByRole("button", { name: "Add Search box" }));
    await userEvent.type(
      screen.getByRole("textbox", { name: /Search box label/ }),
      "Search the letters",
    );
    await userEvent.click(screen.getByRole("button", { name: "Add Browse facets" }));
    await userEvent.click(screen.getByRole("button", { name: "Add Item grid" }));
    await userEvent.type(
      screen.getByRole("textbox", { name: "Find a record by words" }),
      "lantern letters",
    );
    await userEvent.click(screen.getByRole("button", { name: "Find" }));
    await userEvent.click(await screen.findByRole("button", { name: "Use The lantern letters" }));
    expect(
      screen.getByRole<HTMLInputElement>("textbox", { name: /collection's record ID/ }).value,
    ).toBe(COLLECTION);
    const count = screen.getByRole("textbox", { name: /How many items/ });
    await userEvent.clear(count);
    await userEvent.type(count, "24");
    await userEvent.click(screen.getByRole("button", { name: "Add Finding-aid tree" }));
    await userEvent.type(screen.getByRole("textbox", { name: /fonds' record ID/ }), COLLECTION);
    await userEvent.click(screen.getByRole("button", { name: "Add Featured item" }));
    await userEvent.type(screen.getByRole("textbox", { name: /featured record's ID/ }), COLLECTION);
    await userEvent.type(
      screen.getByRole("textbox", { name: /What the image shows/ }),
      "A bundle of letters",
    );
    await userEvent.click(screen.getByRole("button", { name: "Add Recent additions" }));
    await userEvent.type(screen.getByRole("textbox", { name: /Heading/ }), "New this month");
    await save();
    expect(savedBlocks(sent)).toEqual([
      { type: "heading", level: 2, text: "Find" },
      { type: "search", label: "Search the letters" },
      { type: "facets" },
      { type: "items", recordId: COLLECTION, count: 24 },
      { type: "tree", recordId: COLLECTION },
      { type: "featured", recordId: COLLECTION, description: "A bundle of letters" },
      { type: "recent", heading: "New this month", count: 6 },
    ]);
  });

  it("sends a count that isn't a whole number as null, for the server's reason", async () => {
    const sent = server(builtPage("Collections", [{ type: "heading", level: 2, text: "New" }]));
    renderAt(at);
    await open("Collections");
    await userEvent.click(screen.getByRole("button", { name: "Add Recent additions" }));
    const count = screen.getByRole("textbox", { name: /How many records/ });
    await userEvent.clear(count);
    await userEvent.type(count, "a few");
    await save();
    expect(savedBlocks(sent)).toEqual([
      { type: "heading", level: 2, text: "New" },
      { type: "recent", count: null },
    ]);
  });
});

describe("theme widgets in the builder (T-086c, moved by T-131u2)", () => {
  const A = "2a3b4c5d-6e7f-4a8b-9c0d-1e2f3a4b5c6d";
  const B = "3b4c5d6e-7f8a-4b9c-8d0e-2f3a4b5c6d7e";
  const POSTCARD = {
    type: "postcard",
    recordId: A,
    description: "The depot",
    message: "Wish you were here",
  };

  it("reads a stored one into its fields, adds three more, and sends them as core reads them", async () => {
    const sent = server(builtPage("The depot", [POSTCARD]));
    renderAt(at);
    await open("The depot");
    await choose(/^Postcard/);
    expect(screen.getByRole<HTMLTextAreaElement>("textbox", { name: /Message/ }).value).toBe(
      "Wish you were here",
    );
    await userEvent.click(screen.getByRole("button", { name: "Add Decade bar" }));
    await userEvent.type(screen.getByRole("textbox", { name: /Heading/ }), "Through the years");
    await userEvent.click(screen.getByRole("button", { name: "Add Film strip" }));
    expect(screen.getByRole("button", { name: "Remove frame 1" })).toHaveProperty("disabled", true);
    await userEvent.type(screen.getByRole("textbox", { name: /Frame 1: record ID/ }), A);
    await userEvent.click(screen.getByRole("button", { name: "Add a frame" }));
    await userEvent.type(screen.getByRole("textbox", { name: /Frame 2: record ID/ }), B);
    await userEvent.click(screen.getByRole("button", { name: "Add Departure board" }));
    const count = screen.getByRole("textbox", { name: /How many records/ });
    await userEvent.clear(count);
    await userEvent.type(count, "8");
    await save();
    expect(savedBlocks(sent)).toEqual([
      POSTCARD,
      { type: "decades", heading: "Through the years" },
      { type: "filmstrip", frames: [{ recordId: A }, { recordId: B }] },
      { type: "departures", count: 8 },
    ]);
  });

  it("adds a map of places and sends it as core reads it (T-086b2)", async () => {
    const sent = server(builtPage("The depot", [POSTCARD]));
    renderAt(at);
    await open("The depot");
    await userEvent.click(screen.getByRole("button", { name: "Add Map" }));
    expect(screen.getByText(/sees each visitor's address/)).toBeTruthy();
    await userEvent.type(screen.getByRole("textbox", { name: /Heading/ }), "Around town");
    await userEvent.type(screen.getByRole("textbox", { name: /Place 1: record ID/ }), A);
    await userEvent.click(screen.getByRole("button", { name: "Add a place" }));
    await userEvent.type(screen.getByRole("textbox", { name: /Place 2: record ID/ }), B);
    await save();
    expect(savedBlocks(sent)).toEqual([
      POSTCARD,
      { type: "map", heading: "Around town", places: [{ recordId: A }, { recordId: B }] },
    ]);
  });
});

describe("a global block placed in the builder (T-088f, moved by T-131u2)", () => {
  it("keeps a placed global block and the site's global blocks as they were", async () => {
    const GLOBAL = "7b3f4c1e-3b5d-4e7f-8a9b-0c1d2e3f4a5b";
    const globals = [
      {
        id: GLOBAL,
        name: "Opening <b>hours</b>",
        blocks: [{ type: "text", paragraphs: ["Open daily."] }],
      },
    ];
    const page = builtPage("Visit", [
      { type: "heading", level: 2, text: "Visit us" },
      { type: "global", globalId: GLOBAL },
    ]);
    const sent = fakeServer({
      "GET /api/me": [200, me([A1])],
      "GET /api/working-site": [200, { createKinds: ["object"], review: false, design: true }],
      [`GET /api/sites/${SITE_1}/theme`]: [200, { settings: VIEW }],
      [`GET /api/sites/${SITE_1}/design`]: [200, { draft: { theme: null } }],
      [`GET /api/sites/${SITE_1}/pages`]: [200, { pages: { pages: [page], globals }, version: 1 }],
      [`PUT /api/sites/${SITE_1}/design/pages`]: (put) => [
        200,
        { pages: { pages: put.body, version: 5, basedOn: 1, changedAt: "2026-12-14T10:00:00Z" } },
      ],
    });
    renderAt(at);
    await open("Visit");
    expect(document.querySelector("b")).toBeNull();
    await choose(/^Heading/);
    await userEvent.type(screen.getByRole("textbox", { name: /Heading/ }), " today");
    await save();
    expect(savedBlocks(sent)).toEqual([
      { type: "heading", level: 2, text: "Visit us today" },
      { type: "global", globalId: GLOBAL },
    ]);
    expect((sent.find((x) => x.method === "PUT")?.body as { globals: unknown }).globals).toEqual(
      globals,
    );
  });
});
