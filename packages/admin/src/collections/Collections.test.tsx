// @vitest-environment jsdom
// The Collections screen (S-310, D-341): the sidebar's link, the site's
// top-level units with their level, identifier, what is below and state;
// the search sent as the list's query (never in the page's address); "New
// collection" and "Add a part" made through POST /api/records and opened in
// the editor; a unit's tree, opened by keyboard, its rows linking to the
// editor; moving a unit through PUT /api/records/:id with only its parent
// changed, at the version read; and people who may only read seeing no
// buttons. Titles are shown as text. Everything is invented.
import { act, cleanup, screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { afterEach, describe, expect, it, vi } from "vitest";
import { SITE_1, fakeServer, me, renderAt, type Reply, type Sent } from "../testing.fixtures";
import { A1 } from "../records/records.fixtures";
import { forgetLists } from "../records/listMemory";

afterEach(() => {
  cleanup();
  forgetLists();
  vi.unstubAllGlobals();
});

const FONDS = "33333333-3333-4333-8333-333333333333";
const SERIES = "44444444-4444-4444-8444-444444444444";
const FILE = "55555555-5555-4555-8555-555555555555";
const ITEM = "66666666-6666-4666-8666-666666666666";
const OTHER = "77777777-7777-4777-8777-777777777777";
const NEW_ID = "88888888-8888-4888-8888-888888888888";

const unit = (
  recordId: string,
  title: string,
  level: string,
  extra: Record<string, unknown> = {},
) => ({
  recordId,
  title,
  level,
  identifier: null,
  siteId: SITE_1,
  parentId: null,
  state: "draft",
  version: 1,
  parts: 0,
  ...extra,
});

const FONDS_ROW = unit(FONDS, "Invented Harbor records <img src=x onerror=alert(1)>", "fonds", {
  identifier: "MS-10",
  parts: 1,
  below: { units: 2, items: 1, capped: false },
});
const OTHER_ROW = unit(OTHER, "Invented Lighthouse collection", "collection", {
  state: "published",
  below: { units: 0, items: 0, capped: false },
});
const SERIES_ROW = unit(SERIES, "Invented correspondence", "series", {
  identifier: "MS-11",
  parentId: FONDS,
  parts: 1,
});
const FILE_ROW = unit(FILE, "Invented letters, 1901", "file", { parentId: SERIES, parts: 2001 });

const TEMPLATES = {
  templates: [
    {
      key: "t-unit",
      version: 1,
      template: {
        key: "t-unit",
        label: "Archival description",
        appliesTo: ["archival_unit"],
        fields: [],
      },
    },
  ],
};

const PARTS_OF_FONDS = {
  unit: FONDS_ROW,
  path: [],
  parts: [SERIES_ROW],
  next: null,
};

function server(
  routes: Record<string, Reply | ((s: Sent) => Reply)> = {},
  createKinds: string[] = ["archival_unit", "object"],
) {
  return fakeServer({
    "GET /api/me": [200, me([A1])],
    "GET /api/working-site": [200, { createKinds, review: false, design: false, view: true }],
    "GET /api/templates": [200, TEMPLATES],
    "GET /api/collections?limit=25": [200, { collections: [FONDS_ROW, OTHER_ROW], next: null }],
    [`GET /api/collections/${FONDS}/parts?limit=25`]: [200, PARTS_OF_FONDS],
    [`GET /api/collections/${SERIES}/parts?limit=25`]: [
      200,
      { unit: SERIES_ROW, path: [], parts: [FILE_ROW], next: null },
    ],
    ...routes,
  });
}

describe("Collections list", () => {
  it("lists the site's top-level units with level, identifier, what is below and state", async () => {
    const sent = server();
    const { router, container } = renderAt(`/sites/${SITE_1}/collections`);
    expect(await screen.findByRole("heading", { level: 1, name: "Collections" })).toBeTruthy();
    const link = await screen.findByRole("link", { name: FONDS_ROW.title });
    expect(link.getAttribute("href")).toBe(`/sites/${SITE_1}/collections/${FONDS}`);
    const row = link.closest("tr") as HTMLElement;
    expect(within(row).getByText("Fonds")).toBeTruthy();
    expect(within(row).getByText("MS-10")).toBeTruthy();
    expect(within(row).getByText("2 units, 1 item")).toBeTruthy();
    const other = screen.getByRole("link", { name: OTHER_ROW.title }).closest("tr") as HTMLElement;
    expect(within(other).getByText("Nothing yet")).toBeTruthy();
    expect(within(other).getByText("None")).toBeTruthy();
    expect(container.querySelector("img")).toBeNull();
    expect(sent.find((s) => s.path.startsWith("/api/collections?"))?.headers["x-oculus-site"]).toBe(
      SITE_1,
    );
    expect(screen.getByRole("link", { name: "Collections" }).getAttribute("href")).toBe(
      `/sites/${SITE_1}/collections`,
    );
    expect(router.state.location.search).toBe("");
  });

  it("sends the search words as the list's query", async () => {
    const sent = server({
      "GET /api/collections?q=lighthouse&limit=25": [200, { collections: [OTHER_ROW], next: null }],
    });
    const user = userEvent.setup();
    const { router } = renderAt(`/sites/${SITE_1}/collections`);
    await screen.findByRole("link", { name: FONDS_ROW.title });
    await user.type(screen.getByRole("textbox", { name: /Search by title/ }), "lighthouse");
    await user.click(screen.getByRole("button", { name: "Search" }));
    await waitFor(() => {
      expect(screen.queryByRole("link", { name: FONDS_ROW.title })).toBeNull();
    });
    expect(sent.some((s) => s.path === "/api/collections?q=lighthouse&limit=25")).toBe(true);
    expect(router.state.location.search).toBe("");
  });

  it("makes a new collection as a draft and opens it in the editor", async () => {
    const sent = server({
      "POST /api/records": [201, { record: { id: NEW_ID }, version: 1 }],
    });
    const user = userEvent.setup();
    const { router } = renderAt(`/sites/${SITE_1}/collections`);
    await user.click(await screen.findByRole("button", { name: "New collection" }));
    const form = await screen.findByRole("form", { name: "New collection" });
    expect(document.activeElement).toBe(form);
    // A new collection is a collection or a fonds: nothing else sits at the top.
    await user.click(within(form).getByRole("button", { name: /Level/ }));
    const levels = await screen.findByRole("listbox");
    expect(
      within(levels)
        .getAllByRole("option")
        .map((o) => o.textContent),
    ).toEqual(["Collection", "Fonds"]);
    await user.keyboard("{Escape}");
    await user.click(within(form).getByRole("button", { name: "Make the collection" }));
    expect(await within(form).findByText("Give it a title.")).toBeTruthy();
    expect(sent.some((s) => s.method === "POST")).toBe(false);
    await user.type(within(form).getByRole("textbox", { name: /Title/ }), "Invented new papers");
    await user.click(within(form).getByRole("button", { name: "Make the collection" }));
    await waitFor(() => {
      expect(router.state.location.pathname).toBe(`/sites/${SITE_1}/records/${NEW_ID}`);
    });
    const post = sent.find((s) => s.method === "POST" && s.path === "/api/records");
    expect(post?.body).toEqual({
      record: {
        kind: "archival_unit",
        title: "Invented new papers",
        level: "collection",
        templateKey: "t-unit",
        fields: {},
      },
    });
    expect(post?.headers["x-oculus-site"]).toBe(SITE_1);
  });

  it("offers no buttons to people who may only read", async () => {
    server({}, []);
    renderAt(`/sites/${SITE_1}/collections`);
    await screen.findByRole("link", { name: FONDS_ROW.title });
    expect(screen.queryByRole("button", { name: "New collection" })).toBeNull();
  });
});

describe("Who sees Move (S-315)", () => {
  const ability = (createKinds: string[], edit: boolean): Record<string, Reply> => ({
    "GET /api/working-site": [200, { createKinds, edit, review: false, design: false, view: true }],
  });

  it("shows Move from the edit permission, and Add a part from the create one", async () => {
    server(ability([], true));
    renderAt(`/sites/${SITE_1}/collections/${FONDS}`);
    await screen.findByRole("heading", { level: 1, name: FONDS_ROW.title });
    expect(await screen.findByRole("button", { name: "Move" })).toBeTruthy();
    expect(screen.queryByRole("button", { name: "Add a part" })).toBeNull();
  });

  it("hides Move from people who may create but not edit", async () => {
    server(ability(["archival_unit"], false));
    renderAt(`/sites/${SITE_1}/collections/${FONDS}`);
    await screen.findByRole("heading", { level: 1, name: FONDS_ROW.title });
    expect(await screen.findByRole("button", { name: "Add a part" })).toBeTruthy();
    expect(screen.queryByRole("button", { name: "Move" })).toBeNull();
  });
});

describe("A unit and its tree", () => {
  it("shows the unit and a tree of its parts that opens by keyboard", async () => {
    const sent = server();
    const user = userEvent.setup();
    renderAt(`/sites/${SITE_1}/collections/${FONDS}`);
    expect(await screen.findByRole("heading", { level: 1, name: FONDS_ROW.title })).toBeTruthy();
    expect(screen.getByText(/2 units, 1 item below it/)).toBeTruthy();
    expect(screen.getByRole("link", { name: "Open in the editor" }).getAttribute("href")).toBe(
      `/sites/${SITE_1}/records/${FONDS}`,
    );
    const treeEl = screen.getByRole("treegrid", { name: `Parts of ${FONDS_ROW.title}` });
    const rows = within(treeEl).getAllByRole("row");
    expect(rows).toHaveLength(1);
    const [seriesRow] = rows;
    if (seriesRow === undefined) throw new Error("no row");
    expect(seriesRow.getAttribute("aria-expanded")).toBe("false");
    expect(within(seriesRow).getByText("Invented correspondence")).toBeTruthy();
    expect(within(seriesRow).getByText(/Series · MS-11 · 1 part/)).toBeTruthy();
    // Keyboard: Tab reaches the tree's row; Right opens it and its parts are read then.
    act(() => {
      screen.getByRole("button", { name: "Move" }).focus();
    });
    await user.tab();
    expect(document.activeElement).toBe(seriesRow);
    await user.keyboard("{ArrowRight}");
    const fileRow = await within(treeEl).findByRole("row", { name: /Invented letters, 1901/ });
    expect(seriesRow.getAttribute("aria-expanded")).toBe("true");
    expect(fileRow.getAttribute("aria-level")).toBe("2");
    // Past 2,000 the server counts only "more".
    expect(within(fileRow).getByText(/File · more than 2,000 parts/)).toBeTruthy();
    expect(sent.some((s) => s.path === `/api/collections/${SERIES}/parts?limit=25`)).toBe(true);
    await user.keyboard("{ArrowDown}");
    expect(document.activeElement).toBe(fileRow);
    await user.keyboard("{ArrowUp}{ArrowLeft}");
    await waitFor(() => {
      expect(seriesRow.getAttribute("aria-expanded")).toBe("false");
    });
    // Each row's buttons: Right on an open row (or one with no parts) moves
    // into them, Right again to the next, Left back.
    expect(document.activeElement).toBe(seriesRow);
    await user.keyboard("{ArrowRight}");
    expect(seriesRow.getAttribute("aria-expanded")).toBe("true");
    await user.keyboard("{ArrowRight}");
    expect(document.activeElement?.getAttribute("aria-label")).toBe(
      "Add a part to Invented correspondence",
    );
    await user.keyboard("{ArrowRight}");
    expect(document.activeElement?.getAttribute("aria-label")).toBe("Move Invented correspondence");
    await user.keyboard("{ArrowLeft}");
    expect(document.activeElement?.getAttribute("aria-label")).toBe(
      "Add a part to Invented correspondence",
    );
  });

  it("opens a row in the record editor with Enter", async () => {
    server();
    const user = userEvent.setup();
    const { router } = renderAt(`/sites/${SITE_1}/collections/${FONDS}`);
    await screen.findByRole("treegrid");
    act(() => {
      screen.getByRole("button", { name: "Move" }).focus();
    });
    await user.tab();
    await user.keyboard("{Enter}");
    await waitFor(() => {
      expect(router.state.location.pathname).toBe(`/sites/${SITE_1}/records/${SERIES}`);
    });
  });

  it("adds a part at the next level and opens it in the editor", async () => {
    const sent = server({
      "POST /api/records": [201, { record: { id: NEW_ID }, version: 1 }],
    });
    const user = userEvent.setup();
    const { router } = renderAt(`/sites/${SITE_1}/collections/${FONDS}`);
    await user.click(
      await screen.findByRole("button", { name: "Add a part to Invented correspondence" }),
    );
    const form = await screen.findByRole("form", {
      name: "Add a part to Invented correspondence",
    });
    await user.type(within(form).getByRole("textbox", { name: /Title/ }), "Invented minutes");
    await user.click(within(form).getByRole("button", { name: "Make the part" }));
    await waitFor(() => {
      expect(router.state.location.pathname).toBe(`/sites/${SITE_1}/records/${NEW_ID}`);
    });
    expect(sent.find((s) => s.method === "POST")?.body).toEqual({
      record: {
        kind: "archival_unit",
        title: "Invented minutes",
        level: "collection",
        templateKey: "t-unit",
        fields: {},
        parentId: SERIES,
      },
    });
  });

  it("moves a part to another unit with only its parent changed, at the version read", async () => {
    const stored = {
      id: SERIES,
      organizationId: A1.organizationId,
      siteId: SITE_1,
      kind: "archival_unit",
      title: "Invented correspondence",
      level: "series",
      parentId: FONDS,
      templateKey: "t-unit",
      createdAt: "2026-12-07T09:00:00.000Z",
      updatedAt: "2026-12-07T09:00:00.000Z",
      fields: { scope: "Invented letters" },
    };
    const sent = server({
      "GET /api/collections?targets=1&limit=20": [
        200,
        { collections: [FONDS_ROW, SERIES_ROW, OTHER_ROW], next: null },
      ],
      [`GET /api/records/${SERIES}`]: [
        200,
        {
          record: stored,
          version: 4,
          state: "draft",
          can: { edit: true, history: true, publish: false, delete: false },
          inherited: [],
        },
      ],
      [`PUT /api/records/${SERIES}`]: [200, { record: stored, version: 5, changed: true }],
    });
    const user = userEvent.setup();
    renderAt(`/sites/${SITE_1}/collections/${FONDS}`);
    await user.click(await screen.findByRole("button", { name: "Move Invented correspondence" }));
    const form = await screen.findByRole("form", { name: "Move Invented correspondence" });
    // Neither itself nor where it is now; the top level is offered.
    const choices = await within(form).findAllByRole("radio");
    expect(choices.map((c) => c.closest("label")?.textContent)).toEqual([
      "The top level (filed in nothing)",
      "Invented Lighthouse collection · Collection",
    ]);
    await user.click(within(form).getByRole("radio", { name: /Invented Lighthouse collection/ }));
    await user.click(within(form).getByRole("button", { name: "Move it" }));
    expect(
      await screen.findByText(
        'Moved "Invented correspondence" into "Invented Lighthouse collection".',
      ),
    ).toBeTruthy();
    const put = sent.find((s) => s.method === "PUT");
    expect(put?.headers["if-match"]).toBe('"v4"');
    expect(put?.body).toEqual({ record: { ...stored, parentId: OTHER } });
  });

  it("finds, and never moves, when Enter is pressed in the words (S-1688)", async () => {
    const sent = server({
      "GET /api/collections?targets=1&limit=20": [
        200,
        { collections: [FONDS_ROW, SERIES_ROW, OTHER_ROW], next: null },
      ],
      "GET /api/collections?q=lamps&targets=1&limit=20": [200, { collections: [], next: null }],
    });
    const user = userEvent.setup();
    renderAt(`/sites/${SITE_1}/collections/${FONDS}`);
    await user.click(await screen.findByRole("button", { name: "Move Invented correspondence" }));
    const form = await screen.findByRole("form", { name: "Move Invented correspondence" });
    await user.click(
      await within(form).findByRole("radio", { name: /Invented Lighthouse collection/ }),
    );
    // Then they think again and look for another.
    await user.type(
      within(form).getByRole("textbox", { name: "Find a unit by title" }),
      "lamps{Enter}",
    );
    expect(await within(form).findByText("No unit matches. Try other words.")).toBeTruthy();
    expect(sent.some((s) => s.path === `/api/records/${SERIES}`)).toBe(false);
    await user.click(within(form).getByRole("button", { name: "Move it" }));
    expect(sent.some((s) => s.path === `/api/records/${SERIES}`)).toBe(false);
  });

  it("proposes the move for review when the organization reviews published changes", async () => {
    const stored = {
      id: SERIES,
      kind: "archival_unit",
      title: "Invented correspondence",
      parentId: FONDS,
    };
    const sent = server({
      "GET /api/collections?targets=1&limit=20": [
        200,
        { collections: [FONDS_ROW, OTHER_ROW], next: null },
      ],
      [`GET /api/records/${SERIES}`]: [
        200,
        {
          record: stored,
          version: 3,
          state: "published",
          can: { edit: true, history: true, publish: false, delete: false },
          inherited: [],
        },
      ],
      [`PUT /api/records/${SERIES}`]: [
        422,
        {
          error: "invalid",
          issues: [
            { path: ["recordId"], code: "review_required", message: "Invented review words." },
          ],
        },
      ],
      [`POST /api/records/${SERIES}/proposals`]: [201, { change: { id: "c1" } }],
    });
    const user = userEvent.setup();
    renderAt(`/sites/${SITE_1}/collections/${FONDS}`);
    await user.click(await screen.findByRole("button", { name: "Move Invented correspondence" }));
    const form = await screen.findByRole("form", { name: "Move Invented correspondence" });
    await user.click(await within(form).findByRole("radio", { name: /The top level/ }));
    await user.click(within(form).getByRole("button", { name: "Move it" }));
    expect(await screen.findByText(/waits for review/)).toBeTruthy();
    const proposal = sent.find((s) => s.path === `/api/records/${SERIES}/proposals`);
    expect(proposal?.method).toBe("POST");
    expect(proposal?.headers["if-match"]).toBe('"v3"');
    const { parentId: _gone, ...rest } = stored;
    expect(_gone).toBe(FONDS);
    expect(proposal?.body).toEqual({ record: rest });
  });

  it("says so, and sends nothing, when the person may not change the unit", async () => {
    const sent = server({
      "GET /api/collections?targets=1&limit=20": [
        200,
        { collections: [FONDS_ROW, OTHER_ROW], next: null },
      ],
      [`GET /api/records/${SERIES}`]: [
        200,
        {
          record: { id: SERIES, kind: "archival_unit", parentId: FONDS },
          version: 2,
          state: "published",
          can: { edit: false, history: false, publish: false, delete: false },
          inherited: [],
        },
      ],
    });
    const user = userEvent.setup();
    renderAt(`/sites/${SITE_1}/collections/${FONDS}`);
    await user.click(await screen.findByRole("button", { name: "Move Invented correspondence" }));
    const form = await screen.findByRole("form", { name: "Move Invented correspondence" });
    await user.click(await within(form).findByRole("radio", { name: /The top level/ }));
    await user.click(within(form).getByRole("button", { name: "Move it" }));
    expect(
      await within(form).findByText(/Your role here doesn't include changing this unit/),
    ).toBeTruthy();
    expect(sent.some((s) => s.method === "PUT")).toBe(false);
  });

  it("shows the server's own words when a move is refused", async () => {
    server({
      "GET /api/collections?targets=1&limit=20": [
        200,
        { collections: [FONDS_ROW, OTHER_ROW], next: null },
      ],
      [`GET /api/records/${SERIES}`]: [
        200,
        {
          record: { id: SERIES, kind: "archival_unit", parentId: FONDS },
          version: 2,
          state: "draft",
          can: { edit: true, history: true, publish: false, delete: false },
          inherited: [],
        },
      ],
      [`PUT /api/records/${SERIES}`]: [
        422,
        {
          error: "invalid",
          issues: [{ path: ["parentId"], code: "bad_level", message: "Invented refusal words." }],
        },
      ],
    });
    const user = userEvent.setup();
    renderAt(`/sites/${SITE_1}/collections/${FONDS}`);
    await user.click(await screen.findByRole("button", { name: "Move Invented correspondence" }));
    const form = await screen.findByRole("form", { name: "Move Invented correspondence" });
    await user.click(await within(form).findByRole("radio", { name: /Lighthouse/ }));
    await user.click(within(form).getByRole("button", { name: "Move it" }));
    expect(await within(form).findByText(/Invented refusal words\./)).toBeTruthy();
  });

  it("says plainly when the unit isn't one the person can open here", async () => {
    server({ [`GET /api/collections/${ITEM}/parts?limit=25`]: [404, { error: "not_found" }] });
    renderAt(`/sites/${SITE_1}/collections/${ITEM}`);
    expect(await screen.findByRole("heading", { level: 1, name: "Unit not found" })).toBeTruthy();
  });

  it("offers no buttons to people who may only read", async () => {
    server({}, []);
    renderAt(`/sites/${SITE_1}/collections/${FONDS}`);
    await screen.findByRole("heading", { level: 1, name: FONDS_ROW.title });
    expect(screen.queryByRole("button", { name: /Move|Add a part/ })).toBeNull();
  });
});
