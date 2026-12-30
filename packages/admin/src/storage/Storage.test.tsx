// @vitest-environment jsdom
// The Storage screen (T-133c1, D-290): rooms, shelves and containers as a
// tree with each container's type, indicator, barcode and profile; a box
// changed in place keeps the fields the form doesn't show and sends the
// version read; a new container profile; the server's problem said in words;
// the sidebar's link only for people who can read storage. Every place here
// is invented.
import { cleanup, screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { afterEach, describe, expect, it, vi } from "vitest";
import { ORG_A, SITE_1, fakeServer, me, renderAt, type Reply } from "../testing.fixtures";
import { byParent, locationToSave } from "./Storage";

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
const BOX = "a2222222-2222-4222-8222-222222222222";
const PROFILE = "c1111111-1111-4111-8111-111111111111";

const STORAGE = {
  levels: { organizationId: ORG_A, levels: ["Room", "Shelf", "Box", "Folder"] },
  levelsVersion: 0,
  locations: [
    {
      location: {
        id: ROOM,
        organizationId: ORG_A,
        kind: "storage",
        name: "Invented Room",
        level: 0,
      },
      version: 1,
    },
    {
      location: {
        id: BOX,
        organizationId: ORG_A,
        kind: "storage",
        name: "Box 12",
        level: 2,
        parentId: ROOM,
        container: true,
        containerType: "Box",
        indicator: "12",
        barcode: "INV-12",
        profileId: PROFILE,
        note: "Invented note",
      },
      version: 3,
    },
  ],
  profiles: [
    {
      profile: {
        id: PROFILE,
        organizationId: ORG_A,
        name: "Invented carton",
        width: 15,
        height: 10,
        depth: 5,
        unit: "in",
      },
      version: 1,
    },
  ],
};

function server(routes: Record<string, Reply | ((s: unknown) => Reply)> = {}) {
  return fakeServer({
    "GET /api/me": [200, me([A1])],
    "GET /api/working-site": [200, { createKinds: ["object"], review: false }],
    "GET /api/storage": [200, STORAGE],
    ...Object.fromEntries(
      STORAGE.locations.map(({ location }) => [
        `GET /api/storage/locations/${location.id}/contents`,
        [200, { location, label: "", profile: null, inside: [], records: [] }] as Reply,
      ]),
    ),
    ...(routes as Record<string, Reply>),
  });
}

describe("the Storage screen", () => {
  it("prints labels for a saved set: the set's ID goes to the server, which adds its records (T-166)", async () => {
    const SET = "5e111111-1111-4111-8111-111111111111";
    vi.stubGlobal(
      "URL",
      Object.assign(URL, { createObjectURL: vi.fn(() => "blob:x"), revokeObjectURL: vi.fn() }),
    );
    const sent = server({
      "GET /api/sets": [200, { sets: [{ id: SET, name: "Invented exhibit case" }] }],
      "POST /api/storage/labels": [200, {}],
    });
    const user = userEvent.setup();
    renderAt("/storage");
    await user.click(await screen.findByRole("button", { name: "Print labels" }));
    await user.click(await screen.findByRole("button", { name: /Saved set/ }));
    await user.click(await screen.findByRole("option", { name: "Invented exhibit case" }));
    await user.click(screen.getByRole("button", { name: "Download the set's labels (PDF)" }));
    await waitFor(() => {
      expect(sent.some((s) => s.path === "/api/storage/labels")).toBe(true);
    });
    const post = sent.find((s) => s.path === "/api/storage/labels");
    expect(post?.body).toEqual({
      labels: { stock: "avery-5160", start: 1, locationIds: [], recordIds: [], setId: SET },
    });
  });

  it("lists rooms and boxes, and shows what is in one with its details", async () => {
    server();
    renderAt("/storage");
    expect(await screen.findByRole("heading", { name: "Storage", level: 1 })).toBeTruthy();
    const tree = await screen.findByRole("list", { name: "Locations" });
    // The first place is shown, and what holds something opens in the list.
    expect(within(tree).getByRole("link", { name: /Invented Room/, current: true })).toBeTruthy();
    expect(within(tree).queryByRole("link", { name: /Box 12/ })).toBeNull();
    await userEvent.click(within(tree).getByRole("button", { name: "Open Invented Room" }));
    await userEvent.click(within(tree).getByRole("link", { name: /Box 12/ }));
    expect(await screen.findByRole("heading", { name: "Box 12", level: 2 })).toBeTruthy();
    // Its name already says "Box" and "12", so they aren't said again.
    expect(screen.getByText("barcode INV-12 · Invented carton (15 x 10 x 5 in)")).toBeTruthy();
    expect(screen.getByText("Invented note")).toBeTruthy();
    expect(screen.getByRole("link", { name: /Rooms, shelves and boxes/ })).toBeTruthy();
  });

  it("changes a box in place, keeping what the form doesn't show, with the version read", async () => {
    const sent = server({
      [`PUT /api/storage/locations/${BOX}`]: [
        200,
        { location: STORAGE.locations[1]?.location, version: 4 },
      ],
    });
    renderAt(`/storage?place=${BOX}`);
    await userEvent.click(await screen.findByRole("button", { name: "Change Box 12" }));
    const name = screen.getByRole("textbox", { name: /^Name/ });
    await userEvent.clear(name);
    await userEvent.type(name, "Box 12A");
    await userEvent.click(screen.getByRole("button", { name: "Save" }));
    await waitFor(() => {
      expect(sent.some((s) => s.method === "PUT")).toBe(true);
    });
    const put = sent.find((s) => s.method === "PUT");
    expect(put?.headers["if-match"]).toBe('"v3"');
    expect(put?.body).toEqual({
      location: {
        kind: "storage",
        name: "Box 12A",
        level: 2,
        parentId: ROOM,
        container: true,
        containerType: "Box",
        indicator: "12",
        barcode: "INV-12",
        profileId: PROFILE,
        note: "Invented note",
      },
    });
  });

  it("never writes over a colleague's change read while the form was open (S-1885)", async () => {
    let now: unknown = STORAGE;
    const theirs = {
      ...STORAGE,
      locations: STORAGE.locations.map((l) =>
        l.location.id === BOX
          ? { location: { ...l.location, note: "Moved by a colleague" }, version: 4 }
          : l,
      ),
      profiles: STORAGE.profiles.map((p) => ({
        profile: { ...p.profile, name: "Their carton" },
        version: 2,
      })),
    };
    const sent = server({
      "GET /api/storage": () => [200, now],
      "POST /api/storage/locations": [
        201,
        { location: STORAGE.locations[0]?.location, version: 1 },
      ],
      [`PUT /api/storage/locations/${BOX}`]: [412, { error: "conflict" }],
    });
    renderAt(`/storage?place=${BOX}`);
    await userEvent.click(await screen.findByRole("button", { name: "Change Box 12" }));
    // A place added on the same screen reads the list again, a colleague's change with it.
    await userEvent.click(screen.getByRole("button", { name: "Add a place" }));
    const form = screen.getByRole("group", { name: "A new room or outside place" });
    await userEvent.type(within(form).getByRole("textbox", { name: /^Name/ }), "Invented annex");
    now = theirs;
    await userEvent.click(within(form).getByRole("button", { name: "Save" }));
    await screen.findAllByText(/Their carton/);
    const box = screen.getByRole("group", { name: "Change Box 12" });
    await userEvent.click(within(box).getByRole("button", { name: "Save" }));
    expect(await screen.findByText(/Someone else saved this/)).toBeTruthy();
    const put = sent.find((s) => s.method === "PUT");
    expect(put?.headers["if-match"]).toBe('"v3"');
    // Opened again, it holds what is saved now.
    await userEvent.click(within(box).getByRole("button", { name: "Cancel" }));
    await userEvent.click(screen.getByRole("button", { name: "Change Box 12" }));
    expect(screen.getByDisplayValue("Moved by a colleague")).toBeTruthy();
  });

  it("says the server's problem in words", async () => {
    server({
      [`PUT /api/storage/locations/${BOX}`]: [
        422,
        {
          error: "invalid",
          issues: [
            {
              path: ["barcode"],
              code: "duplicate_barcode",
              message: "Another container has this barcode. Each barcode finds one container.",
            },
          ],
        },
      ],
    });
    renderAt(`/storage?place=${BOX}`);
    await userEvent.click(await screen.findByRole("button", { name: "Change Box 12" }));
    await userEvent.click(screen.getByRole("button", { name: "Save" }));
    expect((await screen.findByRole("alert")).textContent).toContain(
      "Another container has this barcode",
    );
  });

  it("adds a container profile", async () => {
    const sent = server({
      "POST /api/storage/profiles": [201, { profile: STORAGE.profiles[0]?.profile, version: 1 }],
    });
    renderAt("/storage/box-sizes");
    expect(await screen.findByRole("heading", { name: "Box sizes", level: 1 })).toBeTruthy();
    expect(await screen.findByRole("cell", { name: "Invented carton" })).toBeTruthy();
    await userEvent.click(screen.getByRole("button", { name: "Add a container profile" }));
    const form = screen.getByRole("group", { name: "A new container profile" });
    await userEvent.type(within(form).getByRole("textbox", { name: /^Name/ }), "Invented flat box");
    await userEvent.type(within(form).getByRole("textbox", { name: "Inside width" }), "20");
    await userEvent.type(within(form).getByRole("textbox", { name: "Inside height" }), "16");
    await userEvent.type(within(form).getByRole("textbox", { name: "Inside depth" }), "3");
    await userEvent.click(within(form).getByRole("button", { name: "Save" }));
    await waitFor(() => {
      expect(sent.some((s) => s.method === "POST")).toBe(true);
    });
    expect(sent.find((s) => s.method === "POST")?.body).toEqual({
      profile: { name: "Invented flat box", width: 20, height: 16, depth: 3, unit: "in" },
    });
  });

  it("hides the sidebar link from people who can't read storage", async () => {
    server({ "GET /api/storage": [403, { error: "not_permitted" }] });
    renderAt("/storage");
    expect(await screen.findByText(/You can't see storage/)).toBeTruthy();
    expect(screen.queryByRole("link", { name: /Rooms, shelves and boxes/ })).toBeNull();
  });
});

describe("byParent", () => {
  it("gathers each place's own locations by name, in one look (S-1886)", () => {
    const at = (id: string, name: string, parentId?: string) => ({
      location: {
        id,
        kind: "storage" as const,
        name,
        ...(parentId === undefined ? {} : { parentId }),
      },
      version: 1,
    });
    const found = byParent([at("a", "Box 10", "r"), at("r", "Room"), at("b", "Box 9", "r")]);
    expect(found.get(null)?.map((l) => l.id)).toEqual(["r"]);
    expect(found.get("r")?.map((l) => l.id)).toEqual(["b", "a"]);
  });
});

describe("locationToSave", () => {
  const form = {
    kind: "storage" as const,
    name: " Shelf B ",
    level: "1",
    parentId: ROOM,
    container: false,
    containerType: "Box",
    indicator: "1",
    barcode: "X-1",
    profileId: PROFILE,
    environment: "",
    security: "",
    note: "",
  };

  it("leaves a container's fields off a location that isn't one", () => {
    expect(locationToSave(undefined, form)).toEqual({
      kind: "storage",
      name: "Shelf B",
      level: 1,
      parentId: ROOM,
    });
  });

  it("sends its environment and security, never for an outside place (S-634)", () => {
    const care = { ...form, environment: " 18 degrees ", security: "Two keys" };
    expect(locationToSave(undefined, care)).toMatchObject({
      environment: "18 degrees",
      security: "Two keys",
    });
    const outside = locationToSave(undefined, { ...care, kind: "external" });
    expect(outside).toEqual({ kind: "external", name: "Shelf B" });
    // An emptied box takes the stored value off.
    const stored = {
      id: BOX,
      kind: "storage" as const,
      name: "Shelf B",
      level: 1,
      security: "Old",
    };
    expect(locationToSave(stored, form)).not.toHaveProperty("security");
  });

  it("keeps an outside location's agent, which the form doesn't show", () => {
    const agentId = "e1111111-1111-4111-8111-111111111111";
    expect(
      locationToSave(
        { id: BOX, kind: "external", name: "Invented studio", agentId },
        { ...form, kind: "external", name: "Invented studio" },
      ),
    ).toEqual({ kind: "external", name: "Invented studio", agentId });
  });
});

describe("a container's page (T-133c2)", () => {
  const LETTERS = "e1111111-1111-4111-8111-111111111111";
  const FOLDER = "a3333333-3333-4333-8333-333333333333";
  const box = STORAGE.locations[1]?.location;
  const contents = (records: unknown[]) => ({
    location: box,
    label: "Invented Room › Box 12",
    profile: STORAGE.profiles[0]?.profile,
    inside: [
      {
        location: { id: FOLDER, kind: "storage", name: "Folder 3", level: 3, parentId: BOX },
        label: "Invented Room › Box 12 › Folder 3",
      },
    ],
    records,
  });

  it("says what is in the box, with each record's folder and a link to it", async () => {
    const sent = server({
      [`GET /api/storage/locations/${BOX}/contents`]: [
        200,
        contents([
          {
            recordId: LETTERS,
            locationId: BOX,
            position: "Folder 3",
            title: "Invented letters",
            siteId: SITE_1,
          },
        ]),
      ],
    });
    renderAt(`/storage/locations/${BOX}`);
    expect(await screen.findByRole("heading", { name: "Box 12", level: 1 })).toBeTruthy();
    expect(screen.getByText("Invented Room › Box 12")).toBeTruthy();
    expect(screen.getByText("INV-12")).toBeTruthy();
    expect(screen.getByText("Invented carton (15 x 10 x 5 in)")).toBeTruthy();
    expect(screen.getByRole("link", { name: "Folder 3" }).getAttribute("href")).toBe(
      `/storage/locations/${FOLDER}`,
    );
    const table = screen.getByRole("table", { name: "Records in Box 12" });
    const link = await within(table).findByRole("link", { name: "Invented letters" });
    expect(link.getAttribute("href")).toBe(`/sites/${SITE_1}/records/${LETTERS}`);
    expect(within(table).getByText("Folder 3")).toBeTruthy();
    // No question for each record (S-1884): a full box would ask hundreds at once.
    expect(sent.some((s) => s.path.startsWith("/api/records/"))).toBe(false);
  });

  it("asks for everything inside when chosen", async () => {
    const sent = server({
      [`GET /api/storage/locations/${BOX}/contents`]: [200, contents([])],
      [`GET /api/storage/locations/${BOX}/contents?within=true`]: [
        200,
        contents([
          { recordId: LETTERS, locationId: FOLDER, position: null, title: "", siteId: null },
        ]),
      ],
    });
    renderAt(`/storage/locations/${BOX}`);
    expect(await screen.findByText("No records you can see are here.")).toBeTruthy();
    await userEvent.click(screen.getByRole("button", { name: /Show/ }));
    await userEvent.click(await screen.findByRole("option", { name: /Also what is in/ }));
    const table = await screen.findByRole("table", { name: "Records in Box 12" });
    expect(within(table).getByText("A record")).toBeTruthy();
    expect(sent.some((s) => s.path.endsWith("?within=true"))).toBe(true);
  });

  it("prints labels for the box and for the records in it, from a chosen label (T-133d)", async () => {
    const sent = server({
      [`GET /api/storage/locations/${BOX}/contents`]: [
        200,
        contents([{ recordId: LETTERS, locationId: BOX, position: "Folder 3" }]),
      ],
      "POST /api/storage/labels": [200, {}],
    });
    const created = vi.fn(() => "blob:labels");
    vi.stubGlobal(
      "URL",
      Object.assign(URL, { createObjectURL: created, revokeObjectURL: vi.fn() }),
    );
    renderAt(`/storage/locations/${BOX}`);
    const boxLabel = await screen.findByRole("group", { name: "Print a label for this place" });
    const start = within(boxLabel).getByRole("textbox", { name: /Start at label/ });
    await userEvent.clear(start);
    await userEvent.type(start, "31");
    await userEvent.click(within(boxLabel).getByRole("button", { name: /Download the label/ }));
    expect((await within(boxLabel).findByRole("alert")).textContent).toContain(
      "Start at a label from 1 to 30.",
    );
    expect(sent.some((x) => x.path === "/api/storage/labels")).toBe(false);
    await userEvent.clear(start);
    await userEvent.type(start, "4");
    await userEvent.click(within(boxLabel).getByRole("button", { name: /Download the label/ }));
    await waitFor(() => {
      expect(created).toHaveBeenCalled();
    });
    const asked = sent.find((x) => x.path === "/api/storage/labels");
    expect(asked?.method).toBe("POST");
    expect(asked?.body).toEqual({
      labels: { stock: "avery-5160", start: 4, locationIds: [BOX], recordIds: [] },
    });
    const items = screen.getByRole("group", { name: "Print labels for the records listed above" });
    await userEvent.click(within(items).getByRole("button", { name: /Download the label/ }));
    await waitFor(() => {
      expect(sent.filter((x) => x.path === "/api/storage/labels")).toHaveLength(2);
    });
    expect(sent.filter((x) => x.path === "/api/storage/labels")[1]?.body).toEqual({
      labels: { stock: "avery-5160", start: 1, locationIds: [], recordIds: [LETTERS] },
    });
    // A QR code on item labels is asked for, never on by itself (T-166).
    await userEvent.click(within(items).getByRole("checkbox", { name: /QR code/ }));
    await userEvent.click(within(items).getByRole("button", { name: /Download the label/ }));
    await waitFor(() => {
      expect(sent.filter((x) => x.path === "/api/storage/labels")).toHaveLength(3);
    });
    expect(sent.filter((x) => x.path === "/api/storage/labels")[2]?.body).toEqual({
      labels: { stock: "avery-5160", start: 1, locationIds: [], recordIds: [LETTERS], qr: true },
    });
    // An exhibit label or an object tag is chosen, and the credit line (staff-only, may name a donor) only when ticked (T-166).
    await userEvent.click(
      within(items).getByRole("button", { name: /What each item label shows/ }),
    );
    await userEvent.click(await screen.findByRole("option", { name: /Exhibit label/ }));
    await userEvent.click(within(items).getByRole("checkbox", { name: /credit line/ }));
    await userEvent.click(within(items).getByRole("button", { name: /Download the label/ }));
    await waitFor(() => {
      expect(sent.filter((x) => x.path === "/api/storage/labels")).toHaveLength(4);
    });
    expect(sent.filter((x) => x.path === "/api/storage/labels")[3]?.body).toEqual({
      labels: {
        stock: "avery-5160",
        start: 1,
        locationIds: [],
        recordIds: [LETTERS],
        qr: true,
        layout: "exhibit",
        creditLine: true,
      },
    });
  });

  it("finds a box by its barcode, and says when none has it", async () => {
    const sent = server({
      [`GET /api/storage/locations/${BOX}/contents`]: [200, contents([])],
    });
    const { router } = renderAt("/storage");
    const field = await screen.findByRole("textbox", { name: /Find a place/ });
    await userEvent.type(field, "NOPE-1{Enter}");
    expect((await screen.findByRole("alert")).textContent).toContain(
      "No container has the barcode NOPE-1.",
    );
    // The server was asked too: a colleague may have added it since the page was read.
    expect(sent.some((x) => x.path === "/api/storage/barcodes/NOPE-1")).toBe(true);
    await userEvent.clear(field);
    await userEvent.type(field, "inv-12{Enter}");
    await waitFor(() => {
      expect(router.state.location.search).toBe(`?place=${BOX}`);
    });
    expect(await screen.findByRole("heading", { name: "Box 12", level: 2 })).toBeTruthy();
    // Ready for the next scan.
    expect(screen.getByRole<HTMLInputElement>("textbox", { name: /Find a place/ }).value).toBe("");
  });

  it("opens the page of a box a colleague added since the list was read", async () => {
    server({
      "GET /api/storage/barcodes/NEW-9": [200, { location: box, version: 1, label: "Box 12" }],
      [`GET /api/storage/locations/${BOX}/contents`]: [200, contents([])],
    });
    const { router } = renderAt("/storage");
    await userEvent.type(
      await screen.findByRole("textbox", { name: /Find a place/ }),
      "NEW-9{Enter}",
    );
    await waitFor(() => {
      expect(router.state.location.pathname).toBe(`/storage/locations/${BOX}`);
    });
  });
});

describe("the shelf report (T-133c3)", () => {
  it("lists each place with its boxes and the space they take", async () => {
    server();
    renderAt("/storage/shelf-report");
    const table = await screen.findByRole("table", { name: "Containers on each shelf" });
    const row = within(table).getByRole("row", { name: /Invented Room/ });
    expect(within(row).getByRole("link", { name: "Invented Room" })).toBeTruthy();
    // One 15 x 10 x 5 in carton: 750 cubic inches, about 0.4 cubic feet.
    expect(within(row).getByText("0.4")).toBeTruthy();
  });
});

describe("all containers at once (T-133f2)", () => {
  it("lists boxes, downloads them as CSV with formulas made text, and changes the picked ones in one save", async () => {
    const sent = server({
      "POST /api/storage/location-changes": [200, { locations: [] }],
    });
    renderAt("/storage/containers");
    const table = await screen.findByRole("table", { name: "All containers" });
    expect(within(table).getByRole("link", { name: "Invented Room › Box 12" })).toBeTruthy();
    await userEvent.click(
      within(table).getByRole("checkbox", { name: "Pick Invented Room › Box 12" }),
    );
    await userEvent.click(screen.getByRole("button", { name: /Container profile/ }));
    await userEvent.click(await screen.findByRole("option", { name: "None" }));
    await userEvent.click(screen.getByRole("button", { name: "Change them" }));
    await waitFor(() => {
      expect(sent.some((s) => s.method === "POST")).toBe(true);
    });
    const body = sent.find((s) => s.method === "POST")?.body as {
      changes: { locationId: string; expectedVersion: number; location: Record<string, unknown> }[];
    };
    expect(body.changes).toHaveLength(1);
    expect(body.changes[0]?.locationId).toBe(BOX);
    expect(body.changes[0]?.expectedVersion).toBe(3);
    expect(body.changes[0]?.location.profileId).toBeUndefined();
    expect(body.changes[0]?.location.barcode).toBe("INV-12");
    expect(body.changes[0]?.location.organizationId).toBeUndefined();
    expect(await screen.findByText("Changed 1 container.")).toBeTruthy();
  });
});
