// @vitest-environment jsdom
// "Move objects" (S-475) on the wizard framework (T-179): items and boxes
// scanned or found, moved through the ordinary storage routes; a box's
// contents move with it, never one by one; a box never goes into itself;
// and a save that was refused in part moves only the rest when tried again.
// Every name and place here is invented.
import { cleanup, screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { afterEach, describe, expect, it, vi } from "vitest";
import { SITE_1, fakeServer, me, renderAt, type Handler, type Reply } from "../testing.fixtures";
import { A1 } from "../records/records.fixtures";
import type { StorageView } from "../storage/queries";
import { todayText } from "./AddLoan";
import {
  decodeMove,
  findPlaces,
  insideOf,
  itemMove,
  moveSteps,
  placeLabel,
  type MoveAnswers,
} from "./GuidedMove";

afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
});

const ROOM = "a1111111-1111-4111-8111-111111111111";
const SHELF = "a2222222-2222-4222-8222-222222222222";
const BOX = "a3333333-3333-4333-8333-333333333333";
const FOLDER = "a4444444-4444-4444-8444-444444444444";
const LAMP = "b1111111-1111-4111-8111-111111111111";
const LETTER = "b2222222-2222-4222-8222-222222222222";

const STORAGE: StorageView = {
  levels: { levels: ["Room", "Shelf", "Box", "Folder"] },
  levelsVersion: 1,
  profiles: [],
  locations: [
    { version: 1, location: { id: ROOM, kind: "storage", name: "Room A" } },
    {
      version: 2,
      location: { id: SHELF, kind: "storage", name: "Shelf 2", parentId: ROOM, barcode: "SH-2" },
    },
    {
      version: 5,
      location: {
        id: BOX,
        kind: "storage",
        name: "Box 12",
        parentId: ROOM,
        barcode: "INV-12",
        container: true,
      },
    },
    {
      version: 1,
      location: { id: FOLDER, kind: "storage", name: "Folder 3", parentId: BOX, container: true },
    },
  ],
};

const HOLDS = {
  location: STORAGE.locations[2]?.location,
  label: "Room A › Box 12",
  profile: null,
  inside: [{ location: STORAGE.locations[3]?.location, label: "Room A › Box 12 › Folder 3" }],
  records: [
    { recordId: LETTER, locationId: FOLDER, position: null },
    { recordId: "b3333333-3333-4333-8333-333333333333", locationId: BOX, position: null },
  ],
};

const found = (id: string, title: string): Reply => [
  200,
  { records: [{ recordId: id, title, kind: "object" }], next: null },
];

function server(routes: Record<string, Reply | Handler> = {}) {
  return fakeServer({
    "GET /api/me": [200, me([A1])],
    "GET /api/storage": [200, STORAGE],
    [`GET /api/storage/locations/${BOX}/contents?within=true`]: [200, HOLDS],
    "GET /api/records?q=1975.12.3&limit=10": found(LAMP, "Invented lamp"),
    "GET /api/records?q=1975.12.4&limit=10": found(LETTER, "Invented letter"),
    ...routes,
  });
}

const next = (user: ReturnType<typeof userEvent.setup>) =>
  user.click(screen.getByRole("button", { name: "Next" }));

/** Scans `code` into the step's box: a scanner types it and sends Enter. */
async function scan(user: ReturnType<typeof userEvent.setup>, code: string) {
  await user.type(await screen.findByRole("textbox", { name: /^Scan or find/ }), `${code}{Enter}`);
}

describe("Move objects (S-475)", () => {
  it("moves a box with everything in it, and an item, only once they are checked", async () => {
    const user = userEvent.setup();
    const sent = server({
      "POST /api/storage/location-changes": [200, { locations: [] }],
      "POST /api/storage/moves": [201, {}],
    });
    renderAt(`/sites/${SITE_1}/wizards/move-objects`);
    await screen.findByRole("heading", { name: "What is moving? (required)" });
    await scan(user, "inv-12");
    const list = await screen.findByRole("list", { name: "Moving" });
    expect(within(list).getByText("Room A › Box 12")).toBeTruthy();
    expect(
      await within(list).findByText("2 records and 1 smaller container inside, moving with it."),
    ).toBeTruthy();
    // The scanner's Enter never moved the wizard on, so the next scan is another thing.
    await scan(user, "1975.12.3");
    await screen.findByText("Invented lamp");
    // Already in the box that is moving.
    await scan(user, "1975.12.4");
    await screen.findByText("Invented letter");
    await next(user);
    await screen.findByRole("heading", { name: "Where is it going? (required)" });
    await scan(user, "SH-2");
    expect(await screen.findByText("Room A › Shelf 2")).toBeTruthy();
    await user.type(screen.getByRole("textbox", { name: /Where in it/ }), "Left side");
    await next(user);
    await screen.findByRole("heading", { name: "Why is it moving? (required)" });
    await user.click(screen.getByRole("button", { name: /Why is it moving\?/ }));
    await user.click(await screen.findByRole("option", { name: "This is its new home" }));
    await next(user);
    await screen.findByRole("heading", { name: "When does it move? (required)" });
    await next(user);
    await screen.findByRole("heading", { name: "Anything to note?" });
    await user.click(screen.getByRole("button", { name: "Not sure" }));
    await screen.findByRole("heading", { name: "Check your answers" });
    expect(sent.some((s) => s.path.startsWith("/api/storage/") && s.method === "POST")).toBe(false);
    await user.click(screen.getByRole("button", { name: "Move them now" }));
    expect(await screen.findByText(/Saved the move of 3 things to Room A › Shelf 2/)).toBeTruthy();
    expect(screen.getByText("Moved with the box they are in: Invented letter.")).toBeTruthy();
    const boxes = sent.find((s) => s.path === "/api/storage/location-changes");
    expect(boxes?.body).toEqual({
      changes: [
        {
          locationId: BOX,
          expectedVersion: 5,
          location: {
            kind: "storage",
            name: "Box 12",
            parentId: SHELF,
            barcode: "INV-12",
            container: true,
          },
        },
      ],
    });
    const moves = sent.filter((s) => s.path === "/api/storage/moves");
    expect(moves.map((m) => m.body)).toEqual([
      {
        move: {
          recordId: LAMP,
          locationId: SHELF,
          movedOn: todayText(),
          reason: "rehousing",
          position: "Left side",
        },
      },
    ]);
  });

  it("asks only what and where for a box on its own, and won't put it into itself", async () => {
    const user = userEvent.setup();
    server();
    renderAt(`/sites/${SITE_1}/wizards/move-objects`);
    await scan(user, "INV-12");
    await screen.findByRole("list", { name: "Moving" });
    await next(user);
    await scan(user, "folder 3");
    expect(await screen.findByText(/A box can't go into itself/)).toBeTruthy();
    expect(screen.queryByRole("textbox", { name: /Where in it/ })).toBeNull();
    const field = screen.getByRole("textbox", { name: /^Scan or find where/ });
    await user.clear(field);
    await scan(user, "shelf 2");
    await screen.findByText("Room A › Shelf 2");
    await next(user);
    await screen.findByRole("heading", { name: "Check your answers" });
  });

  it("says why an item was refused, and moves only that one when saved again", async () => {
    const user = userEvent.setup();
    let refuse = true;
    const sent = server({
      "POST /api/storage/moves": (s) => {
        const { recordId } = (s.body as { move: { recordId: string } }).move;
        return recordId === LETTER && refuse
          ? [
              400,
              {
                error: "invalid",
                issues: [{ path: [], code: "earlier", message: "It moved later than that day." }],
              },
            ]
          : [201, {}];
      },
    });
    renderAt(`/sites/${SITE_1}/wizards/move-objects`);
    await scan(user, "1975.12.3");
    await screen.findByText("Invented lamp");
    await scan(user, "1975.12.4");
    await screen.findByText("Invented letter");
    await next(user);
    await scan(user, "sh-2");
    await screen.findByText("Room A › Shelf 2");
    await next(user);
    await user.click(screen.getByRole("button", { name: /Why is it moving\?/ }));
    await user.click(await screen.findByRole("option", { name: "This is its new home" }));
    await next(user);
    await next(user);
    await user.click(screen.getByRole("button", { name: "Not sure" }));
    await user.click(await screen.findByRole("button", { name: "Move them now" }));
    const alert = await screen.findByText(/1 thing moved, 1 couldn't/);
    expect(alert.textContent).toContain("Invented letter: It moved later than that day.");
    refuse = false;
    await user.click(screen.getByRole("button", { name: "Move them now" }));
    await screen.findByText(/Saved the move of 2 things/);
    const moved = sent
      .filter((s) => s.path === "/api/storage/moves")
      .map((s) => (s.body as { move: { recordId: string } }).move.recordId);
    expect(moved).toEqual([LAMP, LETTER, LETTER]);
  });

  it("says so when the person may not see storage", async () => {
    server({ "GET /api/storage": [403, { error: "not_permitted" }] });
    renderAt(`/sites/${SITE_1}/wizards/move-objects`);
    await waitFor(() => {
      expect(screen.getByText(/You can't see storage/)).toBeTruthy();
    });
  });
});

describe("its parts", () => {
  const answers = (extra: Record<string, unknown> = {}): MoveAnswers => {
    const a = decodeMove({
      things: [{ kind: "item", id: LAMP, title: "Lamp" }],
      placeId: SHELF,
      reason: "conservation",
      movedOn: "2026-12-10",
      returnOn: "2027-01-10",
      note: " In foam ",
      ...extra,
    });
    if (a === undefined) throw new Error("expected answers");
    return a;
  };

  it("sends a due-back day for a move for a while only, and no 'not sure' note", () => {
    expect(itemMove(LAMP, answers(), [])).toEqual({
      recordId: LAMP,
      locationId: SHELF,
      movedOn: "2026-12-10",
      reason: "conservation",
      expectedReturnOn: "2027-01-10",
      note: "In foam",
    });
    const home = itemMove(LAMP, answers({ reason: "rehousing" }), ["note"]);
    expect(home).not.toHaveProperty("expectedReturnOn");
    expect(home).not.toHaveProperty("note");
  });

  it("finds a place by its barcode first, then by its name with the places it is in", () => {
    expect(placeLabel(STORAGE, FOLDER)).toBe("Room A › Box 12 › Folder 3");
    expect(findPlaces(STORAGE, " sh-2 ", () => true)).toMatchObject({
      exact: true,
      found: [{ id: SHELF }],
    });
    expect(findPlaces(STORAGE, "box 12", () => true).found.map((l) => l.id)).toEqual([BOX, FOLDER]);
    expect([...insideOf(STORAGE, [BOX])]).toEqual([BOX, FOLDER]);
  });

  it("reads back only its own shape", () => {
    expect(decodeMove({ things: [{ kind: "van", id: "x", title: "y" }] })).toBeUndefined();
    expect(decodeMove({ placeId: 3 })).toBeUndefined();
    expect(
      moveSteps(answers({ things: [{ kind: "box", id: BOX, title: "Box" }] })).map((s) => s.key),
    ).toEqual(["things", "place"]);
  });
});
