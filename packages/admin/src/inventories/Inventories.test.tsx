// @vitest-environment jsdom
// Inventory checks (T-148a): start one of a place; mark an item found by
// typing its ID number where the person stands; a place's barcode changes
// where they stand; finishing needs a confirmation and sends the version
// read; a finished inventory is a report with no buttons. Every place,
// title and note here is invented.
import { cleanup, screen, waitFor } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { afterEach, describe, expect, it, vi } from "vitest";
import { ORG_A, SITE_1, fakeServer, me, renderAt } from "../testing.fixtures";
import { inventoryCsv, inventoryFileName } from "./report";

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
const ROOM = "a1111111-1111-4111-8111-111111111111";
const ROOM_B = "a3333333-3333-4333-8333-333333333333";
const INV = "c1111111-1111-4111-8111-111111111111";
const R1 = "b1111111-1111-4111-8111-111111111111";
const R2 = "b2222222-2222-4222-8222-222222222222";

const counts = { pending: 2, in_place: 0, elsewhere: 0, missing: 0 };
const entry = (recordId: string, title: string, outcome = "pending") => ({
  recordId,
  title,
  expectedLabel: "Invented Room A",
  outcome,
  foundLocationId: null,
  foundLabel: null,
  note: null,
  applied: false,
});
const open = (extra = {}) => ({
  id: INV,
  siteId: SITE_1,
  name: "Room A",
  scope: { kind: "location", locationId: ROOM },
  scopeLabel: "Invented Room A",
  state: "open",
  startedAt: "2026-12-15T10:00:00.000Z",
  finishedAt: null,
  movesApplied: false,
  version: 3,
  counts,
  skipped: 0,
  entries: [entry(R1, "Invented jug"), entry(R2, "Invented bowl")],
  ...extra,
});

function server(extra = {}) {
  return fakeServer({
    "GET /api/me": [200, me([A1])],
    "GET /api/working-site": [200, { createKinds: ["object"], review: false }],
    "GET /api/storage": [
      200,
      {
        levels: { levels: [] },
        levelsVersion: 0,
        locations: [
          { location: { id: ROOM, kind: "storage", name: "Invented Room A" }, version: 1 },
          { location: { id: ROOM_B, kind: "storage", name: "Invented Room B" }, version: 1 },
        ],
        profiles: [],
      },
    ],
    "GET /api/inventories": [200, { inventories: [] }],
    "GET /api/missing-records": [200, { missing: [] }],
    ...extra,
  });
}

describe("inventory checks", () => {
  it("starts an inventory of a place and opens it", async () => {
    const sent = server({
      "POST /api/inventories": [201, { inventory: open() }],
      [`GET /api/inventories/${INV}`]: [200, { inventory: open() }],
    });
    const user = userEvent.setup();
    renderAt(`/sites/${SITE_1}/inventories`);
    await user.type(await screen.findByRole("textbox", { name: /Name/ }), "Room A");
    await user.click(await screen.findByRole("button", { name: /Which place/ }));
    await user.click(await screen.findByRole("option", { name: "Invented Room A" }));
    await user.click(screen.getByRole("button", { name: "Start the inventory" }));
    await screen.findByRole("heading", { name: "Room A" });
    const post = sent.find((s) => s.method === "POST" && s.path === "/api/inventories");
    expect(post?.body).toEqual({
      siteId: SITE_1,
      name: "Room A",
      scope: { kind: "location", locationId: ROOM },
    });
  });

  it("lists what is flagged missing", async () => {
    server({
      "GET /api/missing-records": [
        200,
        {
          missing: [
            {
              recordId: R1,
              title: "Invented lamp",
              inventoryId: INV,
              inventoryName: "Room A",
              since: "2026-12-10T09:00:00.000Z",
              expectedLabel: "Invented Room A",
            },
          ],
        },
      ],
    });
    renderAt(`/sites/${SITE_1}/inventories`);
    await screen.findByRole("link", { name: "Invented lamp" });
    expect(
      screen.getByText(/missing in Room A on 2026-12-10; recorded in Invented Room A/),
    ).toBeTruthy();
  });

  it("marks an item found where the person stands, after finding it by its ID number", async () => {
    const sent = server({
      [`GET /api/inventories/${INV}`]: [200, { inventory: open() }],
      "GET /api/storage/barcodes/1975.12.3": [404, { code: "not_found" }],
      "GET /api/records?q=1975.12.3&limit=5": [
        200,
        { records: [{ recordId: R1, title: "Invented jug" }], next: null },
      ],
      [`POST /api/inventories/${INV}/marks`]: [
        200,
        {
          inventory: open({
            version: 4,
            counts: { pending: 1, in_place: 1, elsewhere: 0, missing: 0 },
            entries: [entry(R1, "Invented jug", "in_place"), entry(R2, "Invented bowl")],
          }),
        },
      ],
    });
    const user = userEvent.setup();
    renderAt(`/sites/${SITE_1}/inventories/${INV}`);
    await user.type(
      await screen.findByRole("textbox", { name: /Scan or type/ }),
      "1975.12.3{Enter}",
    );
    await waitFor(() => {
      expect(screen.getByText(/Found in place: 1\./)).toBeTruthy();
    });
    const post = sent.find((s) => s.path === `/api/inventories/${INV}/marks`);
    expect(post?.body).toEqual({ recordId: R1, action: "found", locationId: ROOM });
  });

  it("finishes only after confirming, sending the version it read", async () => {
    const sent = server({
      [`GET /api/inventories/${INV}`]: [200, { inventory: open() }],
      [`POST /api/inventories/${INV}/finish`]: [
        200,
        {
          inventory: open({
            state: "finished",
            finishedAt: "2026-12-15T11:00:00.000Z",
            version: 4,
            counts: { pending: 0, in_place: 0, elsewhere: 0, missing: 2 },
            entries: [entry(R1, "Invented jug", "missing"), entry(R2, "Invented bowl", "missing")],
          }),
        },
      ],
    });
    const user = userEvent.setup();
    renderAt(`/sites/${SITE_1}/inventories/${INV}`);
    await user.click(await screen.findByRole("button", { name: "Finish" }));
    expect(sent.some((s) => s.path.endsWith("/finish"))).toBe(false);
    await user.click(await screen.findByRole("button", { name: "Finish the inventory" }));
    await waitFor(() => {
      expect(sent.some((s) => s.path.endsWith("/finish"))).toBe(true);
    });
    expect(sent.find((s) => s.path.endsWith("/finish"))?.body).toEqual({
      expectedVersion: 3,
      applyMoves: true,
      confirm: true,
    });
    // The report can be downloaded and printed.
    expect(await screen.findByRole("button", { name: "Download the report (CSV)" })).toBeTruthy();
    expect(screen.getByRole("button", { name: "Print the report" })).toBeTruthy();
    // The report has no buttons to change it.
    await screen.findByText(/Finished 2026-12-15\./);
    expect(screen.queryByRole("button", { name: /Take back/ })).toBeNull();
    expect(screen.getByText(/Missing: 2\./)).toBeTruthy();
  });
});

describe("an inventory's report (S-501)", () => {
  const words = {
    columns: ["Title", "Record ID", "Found", "Expected", "Found at", "Note", "Written", "Owner"],
    outcome: {
      pending: "Not checked",
      in_place: "In place",
      elsewhere: "Elsewhere",
      missing: "Missing",
    },
    deleted: "Deleted",
    yes: "Yes",
    owner: (e: { owner?: { name: string | null } | null }) => e.owner?.name ?? "",
  };

  it("lists the missing and misplaced first, with every cell safe to open", () => {
    const view = open({
      state: "finished",
      finishedAt: "2026-12-15T11:00:00.000Z",
      entries: [
        entry(R1, "Invented jug", "in_place"),
        {
          ...entry(R2, '=HYPERLINK("x")', "missing"),
          note: "Shelf, top",
          owner: { from: "loan", name: "=Lender" },
        },
        {
          ...entry("b3333333-3333-4333-8333-333333333333", "", "elsewhere"),
          title: null,
          foundLabel: "Invented Room B",
          applied: true,
        },
      ],
    }) as never;
    const csv = inventoryCsv(view, words);
    expect(csv.split("\r\n")).toEqual([
      "Title,Record ID,Found,Expected,Found at,Note,Written,Owner",
      `"'=HYPERLINK(""x"")",${R2},Missing,Invented Room A,,"Shelf, top",,'=Lender`,
      "Deleted,b3333333-3333-4333-8333-333333333333,Elsewhere,Invented Room A,Invented Room B,,Yes,",
      `Invented jug,${R1},In place,Invented Room A,,,,`,
      "",
    ]);
    expect(inventoryFileName(view)).toBe("inventory-room-a-2026-12-15.csv");
  });
});
