// @vitest-environment jsdom
// Inventory checks (T-148a): start one of a place; mark an item found by
// typing its ID number where the person stands; a place's barcode changes
// where they stand; finishing needs a confirmation and sends the version
// read; a finished inventory is a report with no buttons. On a phone (S-624)
// the scan box comes before the folded lists, and the camera reads a place
// and an item once each, stops when told or left, and says when refused. Every place,
// title and note here is invented.
import { cleanup, fireEvent, screen, waitFor } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { afterEach, describe, expect, it, vi } from "vitest";
import { idOfCodeAddress } from "@oculus/core/public-address";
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
              siteId: SITE_1,
              inventoryId: INV,
              inventoryName: "Room A",
              since: "2026-12-10T09:00:00.000Z",
              expectedLabel: "Invented Room A",
            },
            {
              recordId: R2,
              title: "Invented jar",
              siteId: SITE_1,
              inventoryId: null,
              inventoryName: null,
              since: "2026-12-11T18:00:00.000Z",
              expectedLabel: null,
            },
            {
              recordId: INV,
              title: "Invented item of another site",
              siteId: ROOM,
              inventoryId: null,
              inventoryName: null,
              since: "2026-12-11T18:00:00.000Z",
              expectedLabel: null,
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
    expect(screen.getByText(/marked missing on 2026-12-11; no place recorded/)).toBeTruthy();
    expect(screen.queryByText(/another site/)).toBeNull();
    expect(screen.getByRole("link", { name: "Print missing items" }).getAttribute("href")).toBe(
      `/sites/${SITE_1}/inventories/missing`,
    );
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

describe("an inventory on a phone (S-624)", () => {
  /** A phone-width window, a camera, and a browser that reads the codes given, one a look. */
  function phone(codes: readonly string[], camera: "allowed" | "refused" = "allowed") {
    vi.stubGlobal("matchMedia", () => ({
      matches: true,
      addEventListener: () => undefined,
      removeEventListener: () => undefined,
    }));
    const left = [...codes];
    const stopped: string[] = [];
    vi.stubGlobal(
      "BarcodeDetector",
      class {
        detect() {
          const next = left.shift();
          return Promise.resolve(next === undefined ? [] : [{ rawValue: next }]);
        }
      },
    );
    Object.defineProperty(navigator, "mediaDevices", {
      configurable: true,
      value: {
        getUserMedia: () =>
          camera === "refused"
            ? Promise.reject(new Error("NotAllowedError"))
            : Promise.resolve({ getTracks: () => [{ stop: () => stopped.push("track") }] }),
      },
    });
    vi.spyOn(HTMLMediaElement.prototype, "play").mockResolvedValue(undefined);
    return { stopped };
  }
  afterEach(() => {
    vi.restoreAllMocks();
    Reflect.deleteProperty(navigator, "mediaDevices");
  });

  const marked = (outcome: string) =>
    open({
      version: 4,
      counts: { ...counts, pending: 1, [outcome]: 1 },
      entries: [entry(R1, "Invented jug", outcome), entry(R2, "Invented bowl")],
    });

  it("puts the place and the scan box first and folds the lists, with nothing offered without a camera", async () => {
    vi.stubGlobal("matchMedia", () => ({
      matches: true,
      addEventListener: () => undefined,
      removeEventListener: () => undefined,
    }));
    server({ [`GET /api/inventories/${INV}`]: [200, { inventory: open() }] });
    renderAt(`/sites/${SITE_1}/inventories/${INV}`);
    const box = await screen.findByRole("textbox", { name: /Scan or type/ });
    const heading = screen.getByText("Not checked yet (2)");
    expect(heading.tagName).toBe("SUMMARY");
    expect(heading.closest("details")?.open).toBe(false);
    expect(box.compareDocumentPosition(heading) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();
    expect(
      box.compareDocumentPosition(screen.getByText(/Found in place: 0\./)) &
        Node.DOCUMENT_POSITION_FOLLOWING,
    ).toBeTruthy();
    expect(screen.queryByRole("button", { name: "Scan with the camera" })).toBeNull();
  });

  it("scans a place, then an item by its label's QR code, each once, and stops the camera", async () => {
    const { stopped } = phone([
      "ROOM-B",
      "ROOM-B",
      `https://site.example.org/r/${R1}`,
      `https://site.example.org/r/${R1}`,
    ]);
    const sent = server({
      [`GET /api/inventories/${INV}`]: [200, { inventory: open() }],
      "GET /api/storage/barcodes/ROOM-B": [
        200,
        {
          location: { id: ROOM_B, kind: "storage", name: "Invented Room B" },
          label: "Invented Room B",
          version: 1,
          profile: null,
        },
      ],
      [`POST /api/inventories/${INV}/marks`]: [200, { inventory: marked("elsewhere") }],
    });
    const user = userEvent.setup();
    renderAt(`/sites/${SITE_1}/inventories/${INV}`);
    await user.click(await screen.findByRole("button", { name: "Scan with the camera" }));
    expect(await screen.findByText("You are at Invented Room B.")).toBeTruthy();
    expect(
      await screen.findByText("Found: Invented jug. Storage has it in Invented Room A."),
    ).toBeTruthy();
    await new Promise((done) => setTimeout(done, 700));
    const marks = sent.filter((s) => s.method === "POST");
    expect(marks.map((s) => s.body)).toEqual([
      { recordId: R1, action: "found", locationId: ROOM_B },
    ]);
    expect(sent.filter((s) => s.path.endsWith("/barcodes/ROOM-B"))).toHaveLength(1);
    // The keyboard stays shut: the scan box isn't focused by a camera scan.
    expect(document.activeElement?.tagName).not.toBe("INPUT");
    await user.click(screen.getByRole("button", { name: "Stop the camera" }));
    expect(stopped).toEqual(["track"]);
    expect(screen.getByRole("button", { name: "Scan with the camera" })).toBeTruthy();
  });

  it("asks for the place first, and turns the camera off when the screen closes", async () => {
    const { stopped } = phone([`https://site.example.org/r/${R1}`]);
    const sent = server({
      [`GET /api/inventories/${INV}`]: [
        200,
        { inventory: open({ scope: { kind: "site" }, scopeLabel: null }) },
      ],
    });
    renderAt(`/sites/${SITE_1}/inventories/${INV}`);
    await userEvent.click(await screen.findByRole("button", { name: "Scan with the camera" }));
    expect(await screen.findByText(/Choose the place you are standing in first/)).toBeTruthy();
    expect(sent.some((s) => s.method === "POST")).toBe(false);
    cleanup();
    expect(stopped).toEqual(["track"]);
  });

  it("says how to go on when the camera is refused", async () => {
    phone([], "refused");
    server({ [`GET /api/inventories/${INV}`]: [200, { inventory: open() }] });
    renderAt(`/sites/${SITE_1}/inventories/${INV}`);
    await userEvent.click(await screen.findByRole("button", { name: "Scan with the camera" }));
    expect(await screen.findByText(/The camera can't be used/)).toBeTruthy();
    expect(screen.queryByRole("button", { name: "Stop the camera" })).toBeNull();
  });

  it("reads only a label's own address as a record", () => {
    expect(idOfCodeAddress(`https://site.example.org/r/${R1}`)).toBe(R1);
    // A site at a path on the admin's host (S-1110).
    expect(idOfCodeAddress(`https://oculus.example.org/archives/r/${R1}`)).toBe(R1);
    for (const other of [
      R1,
      `https://site.example.org/x/${R1}`,
      `https://site.example.org/r/${R1}/edit`,
      `javascript:alert(1)//r/${R1}`,
      "1975.12.3",
    ]) {
      expect(idOfCodeAddress(other)).toBeUndefined();
    }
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

describe("a code that can't be looked up (S-1985)", () => {
  it("says so, and never takes a place's code for an item", async () => {
    const sent = server({
      [`GET /api/inventories/${INV}`]: [200, { inventory: open() }],
      "GET /api/storage/barcodes/ROOM-B": [429, { error: "rate_limited" }],
      "GET /api/records?q=ROOM-B&limit=5": [
        200,
        { records: [{ recordId: R1, title: "Invented jug" }], next: null },
      ],
      [`POST /api/inventories/${INV}/marks`]: [200, { inventory: open() }],
    });
    const user = userEvent.setup();
    renderAt(`/sites/${SITE_1}/inventories/${INV}`);
    await user.type(await screen.findByRole("textbox", { name: /Scan or type/ }), "ROOM-B{Enter}");
    expect(await screen.findByText(/Too many tries/)).toBeTruthy();
    expect(sent.some((s) => s.method === "POST")).toBe(false);
  });

  it("takes away what an earlier code matched", async () => {
    server({
      [`GET /api/inventories/${INV}`]: [200, { inventory: open() }],
      "GET /api/storage/barcodes/jar": [404, { error: "not_found" }],
      "GET /api/records?q=jar&limit=5": [
        200,
        {
          records: [
            { recordId: R1, title: "Invented jug" },
            { recordId: R2, title: "Invented bowl" },
          ],
          next: null,
        },
      ],
      "GET /api/storage/barcodes/ROOM-B": [
        200,
        {
          location: { id: ROOM_B, kind: "storage", name: "Invented Room B" },
          label: "Invented Room B",
          version: 1,
        },
      ],
    });
    const user = userEvent.setup();
    renderAt(`/sites/${SITE_1}/inventories/${INV}`);
    const box = await screen.findByRole("textbox", { name: /Scan or type/ });
    await user.type(box, "jar{Enter}");
    expect(await screen.findByRole("button", { name: "Invented jug" })).toBeTruthy();
    await user.clear(box);
    await user.type(box, "ROOM-B{Enter}");
    expect(await screen.findByText("You are at Invented Room B.")).toBeTruthy();
    // Pressed now it would be marked in the wrong room.
    expect(screen.queryByRole("button", { name: "Invented jug" })).toBeNull();
  });
});

describe("the list of missing items to print (S-3220)", () => {
  const item = (recordId: string, title: string, expectedLabel: string | null, extra = {}) => ({
    recordId,
    title,
    siteId: SITE_1,
    inventoryId: null,
    inventoryName: null,
    since: "2026-12-11T18:00:00.000Z",
    expectedLabel,
    note: null,
    number: "",
    picture: null,
    ...extra,
  });

  it("goes place by place, with numbers, notes and pictures, and prints", async () => {
    server({
      "GET /api/missing-records?details=1": [
        200,
        {
          missing: [
            item(R1, "Invented unplaced jug", null),
            item(R2, "Invented bowl", "Shelf 10"),
            item(INV, "Invented lamp", "Shelf 2", {
              number: "1975.12.3",
              note: "Not on its hook",
              picture: { assetId: ROOM, fileId: ROOM_B },
            }),
            item(ROOM, "Invented item of another site", "Shelf 1", { siteId: ROOM }),
          ],
        },
      ],
    });
    const printed = vi.fn();
    vi.stubGlobal("print", printed);
    const { container } = renderAt(`/sites/${SITE_1}/inventories/missing`);
    await screen.findByRole("heading", { name: "Missing items: Invented archive site" });
    const rows = screen.getAllByRole("row").slice(1);
    expect(rows.map((r) => r.querySelector("strong")?.textContent)).toEqual([
      "Invented lamp",
      "Invented bowl",
      "Invented unplaced jug",
    ]);
    expect(rows[0]?.textContent).toContain("1975.12.3");
    expect(rows[0]?.textContent).toContain("Not on its hook");
    expect(rows[0]?.textContent).toContain("2026-12-11");
    expect(rows[2]?.textContent).toContain("no place recorded");
    expect(screen.getByText("1 picture is still loading.")).toBeTruthy();
    const picture = container.querySelector("td img");
    if (picture === null) throw new Error("no picture");
    expect(picture.getAttribute("loading")).toBe("eager");
    expect(picture.getAttribute("src")).toContain(`${ROOM}/files/${ROOM_B}/thumbnail`);
    fireEvent.load(picture);
    await waitFor(() => {
      expect(screen.queryByText(/still loading/)).toBeNull();
    });
    await userEvent.click(screen.getByRole("button", { name: "Print the list" }));
    expect(printed).toHaveBeenCalledTimes(1);
  });

  it("says so when nothing is missing", async () => {
    server({ "GET /api/missing-records?details=1": [200, { missing: [] }] });
    renderAt(`/sites/${SITE_1}/inventories/missing`);
    await screen.findByText("Nothing is flagged missing.");
    expect(screen.queryByRole("button", { name: "Print the list" })).toBeNull();
  });
});
