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
import { locationToSave } from "./Storage";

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
    ...(routes as Record<string, Reply>),
  });
}

describe("the Storage screen", () => {
  it("shows rooms and boxes as a tree with each container's details", async () => {
    server();
    renderAt("/storage");
    expect(await screen.findByRole("heading", { name: "Storage", level: 1 })).toBeTruthy();
    const tree = await screen.findByRole("list", { name: "Locations" });
    expect(within(tree).getByText("Invented Room", { selector: "strong" })).toBeTruthy();
    expect(within(tree).getByText("Box 12", { selector: "strong" })).toBeTruthy();
    expect(
      within(tree).getByText(/Box · 12 · barcode INV-12 · Invented carton \(15 x 10 x 5 in\)/),
    ).toBeTruthy();
    expect(screen.getByRole("link", { name: /Rooms, shelves and boxes/ })).toBeTruthy();
  });

  it("changes a box in place, keeping what the form doesn't show, with the version read", async () => {
    const sent = server({
      [`PUT /api/storage/locations/${BOX}`]: [
        200,
        { location: STORAGE.locations[1]?.location, version: 4 },
      ],
    });
    renderAt("/storage");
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
    renderAt("/storage");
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
    renderAt("/storage");
    await userEvent.click(await screen.findByRole("button", { name: "Add a container profile" }));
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
