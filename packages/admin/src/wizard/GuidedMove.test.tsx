// @vitest-environment jsdom
// "Move objects" (S-475): scan or pick the items and boxes, scan or pick
// the new place, confirm; items move through POST /api/storage/moves and a
// box by changing its parent place, so its contents go with it. Every name
// here is invented.
import { cleanup, screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { afterEach, describe, expect, it, vi } from "vitest";
import { SITE_1, fakeServer, me, renderAt } from "../testing.fixtures";
import { A1 } from "../records/records.fixtures";
import type { StorageView } from "../storage/queries";
import {
  MOVE_STEPS,
  carryOut,
  decodeMove,
  insideOf,
  itemMoves,
  moveAnswerText,
  placeLabel,
} from "./GuidedMove";

afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
});

const ROOM = "11111111-1111-4111-8111-111111111111";
const SHELF = "22222222-2222-4222-8222-222222222222";
const BOX = "33333333-3333-4333-8333-333333333333";
const OTHER_SHELF = "44444444-4444-4444-8444-444444444444";
const ITEM = "55555555-5555-4555-8555-555555555555";

const VIEW: StorageView = {
  levels: { levels: ["Room", "Shelf", "Box"] },
  levelsVersion: 1,
  profiles: [],
  locations: [
    { location: { id: ROOM, kind: "storage", name: "Invented Room" }, version: 1 },
    { location: { id: SHELF, kind: "storage", name: "Shelf A", parentId: ROOM }, version: 1 },
    {
      location: { id: OTHER_SHELF, kind: "storage", name: "Shelf B", parentId: ROOM },
      version: 1,
    },
    {
      location: {
        id: BOX,
        kind: "storage",
        name: "Box 1",
        parentId: SHELF,
        container: true,
        barcode: "BX-1",
      },
      version: 4,
    },
  ],
};

describe("the move wizard's answers (S-475)", () => {
  it("names a place by its path and knows a box can't go inside itself", () => {
    expect(placeLabel(VIEW, BOX)).toBe("Invented Room › Shelf A › Box 1");
    expect(insideOf(VIEW, SHELF, BOX)).toBe(true);
    expect(insideOf(VIEW, BOX, BOX)).toBe(true);
    expect(insideOf(VIEW, BOX, OTHER_SHELF)).toBe(false);
  });

  it("moves only the items itself, with the reason, return day and position as answered", () => {
    const a = decodeMove({
      moving: [
        { kind: "item", recordId: ITEM, title: "Invented Lamp" },
        { kind: "box", locationId: BOX, name: "Box 1" },
      ],
      toId: OTHER_SHELF,
      toLabel: "Invented Room › Shelf B",
      reason: "conservation",
      returnOn: "2027-02-01",
      position: " Drawer 2 ",
      note: "Wrapped",
    });
    if (a === undefined) throw new Error("expected answers");
    expect(itemMoves(a, [], "2026-12-22")).toEqual([
      {
        recordId: ITEM,
        locationId: OTHER_SHELF,
        movedOn: "2026-12-22",
        reason: "conservation",
        expectedReturnOn: "2027-02-01",
        position: "Drawer 2",
        note: "Wrapped",
      },
    ]);
    // "Not sure" answers are never sent; a return day only with a trip that comes back.
    expect(itemMoves({ ...a, reason: "rehousing" }, ["position", "note"], "2026-12-22")).toEqual([
      { recordId: ITEM, locationId: OTHER_SHELF, movedOn: "2026-12-22", reason: "rehousing" },
    ]);
    // Who authorised it goes with each item's move (S-634).
    const authorised = { ...a, authorisedBy: " Ada Invented " };
    expect(itemMoves(authorised, [], "2026-12-22")[0]?.authorisedBy).toBe("Ada Invented");
    const noteStep = MOVE_STEPS.find((s) => s.key === "note");
    if (noteStep === undefined) throw new Error("no step");
    expect(moveAnswerText(noteStep, authorised)).toBe("Wrapped; authorized by Ada Invented");
    const what = MOVE_STEPS.find((s) => s.key === "what");
    if (what === undefined) throw new Error("no step");
    expect(moveAnswerText(what, a)).toBe("Invented Lamp; Box 1 (a box, with everything in it)");
    expect(decodeMove({ moving: [{ kind: "shelf" }] })).toBeUndefined();
    expect(decodeMove({ reason: 3 })).toBeUndefined();
  });

  it("never moves a box into itself, and goes on with the rest", async () => {
    const sent = fakeServer({
      "POST /api/storage/moves": () => [201, { move: {} }],
    });
    const a = decodeMove({
      moving: [
        { kind: "box", locationId: SHELF, name: "Shelf A" },
        { kind: "item", recordId: ITEM, title: "Invented Lamp" },
      ],
      toId: BOX,
      reason: "rehousing",
    });
    if (a === undefined) throw new Error("expected answers");
    const outcome = await carryOut(a, [], "2026-12-22", VIEW, SITE_1);
    expect(outcome.moved).toEqual(["Invented Lamp"]);
    expect(outcome.refused).toEqual([
      { name: "Shelf A", problem: "A box can't go inside itself." },
    ]);
    expect(sent.some((s) => s.path.startsWith("/api/storage/locations"))).toBe(false);
  });
});

describe("Move objects (S-475)", () => {
  it("scans a box and an item, picks the new shelf, and moves them", async () => {
    const user = userEvent.setup();
    const sent = fakeServer({
      "GET /api/me": () => [200, me([A1])],
      "GET /api/storage": () => [200, VIEW],
      "GET /api/storage/barcodes/BX-1": () => [
        200,
        { location: VIEW.locations[3]?.location, version: 4, label: "Box 1" },
      ],
      "GET /api/records?q=2026.1.4&limit=5": () => [
        200,
        { records: [{ recordId: ITEM, title: "Invented Lamp", kind: "object" }], next: null },
      ],
      "POST /api/storage/moves": () => [201, { move: {} }],
      [`PUT /api/storage/locations/${BOX}`]: () => [
        200,
        { location: { ...VIEW.locations[3]?.location, parentId: OTHER_SHELF }, version: 5 },
      ],
    });
    renderAt(`/sites/${SITE_1}/wizards/move-objects`);
    await screen.findByRole("heading", { name: "What is moving? (required)" });
    const code = screen.getByRole("textbox", { name: /Barcode of a box/ });
    await user.type(code, "BX-1");
    await user.click(screen.getByRole("button", { name: "Add it" }));
    await screen.findByText(/Box 1 \(a box, with everything in it\)/);
    // A scanner ends with Enter: it adds the item and stays on the step.
    await user.type(code, "2026.1.4{Enter}");
    await screen.findByText(/Invented Lamp/);
    await user.click(screen.getByRole("button", { name: "Next" }));
    await screen.findByRole("heading", { name: "Where is it going? (required)" });
    await user.type(screen.getByRole("textbox", { name: /find the place by name/ }), "Shelf B");
    await user.click(screen.getByRole("button", { name: "Invented Room › Shelf B" }));
    await screen.findByText("Invented Room › Shelf B", { selector: "strong" });
    await user.click(screen.getByRole("button", { name: "Next" }));
    await screen.findByRole("heading", { name: "Why is it moving? (required)" });
    await user.click(screen.getByRole("button", { name: "Next" }));
    await screen.findByRole("heading", { name: "When does it move? (required)" });
    await user.click(screen.getByRole("button", { name: "Next" }));
    await screen.findByRole("heading", { name: "Where in the new place does it sit?" });
    await user.type(screen.getByRole("textbox", { name: /Folder, drawer or slot/ }), "Slot 3");
    await user.click(screen.getByRole("button", { name: "Next" }));
    await screen.findByRole("heading", { name: "Anything to note about the move?" });
    await user.click(screen.getByRole("button", { name: "Not sure" }));
    await screen.findByRole("heading", { name: "Check your answers" });
    await user.click(await screen.findByRole("button", { name: "Move them" }));
    expect(await screen.findByText(/Saved 2 things to Invented Room › Shelf B/)).toBeTruthy();
    const move = sent.find((s) => s.method === "POST" && s.path === "/api/storage/moves");
    expect((move?.body as { move: Record<string, unknown> }).move).toMatchObject({
      recordId: ITEM,
      locationId: OTHER_SHELF,
      reason: "rehousing",
      position: "Slot 3",
    });
    const put = sent.find((s) => s.method === "PUT" && s.path === `/api/storage/locations/${BOX}`);
    // The box is read again for its current version, and only its parent changes.
    expect(put?.headers["if-match"]).toBe('"v4"');
    expect((put?.body as { location: Record<string, unknown> }).location).toEqual({
      kind: "storage",
      name: "Box 1",
      parentId: OTHER_SHELF,
      container: true,
      barcode: "BX-1",
    });
  });
});

describe("moving many boxes (S-1988)", () => {
  it("reads the places once, whatever the number of boxes, and says why one was refused", async () => {
    const sent = fakeServer({
      "GET /api/storage": () => [200, VIEW],
      [`PUT /api/storage/locations/${BOX}`]: () => [
        422,
        { error: "invalid", issues: [{ message: "That shelf holds no boxes." }] },
      ],
      [`PUT /api/storage/locations/${SHELF}`]: () => [200, {}],
    });
    const a = decodeMove({
      moving: [
        { kind: "box", locationId: BOX, name: "Box 1" },
        { kind: "box", locationId: SHELF, name: "Shelf A" },
      ],
      toId: OTHER_SHELF,
      reason: "rehousing",
    });
    if (a === undefined) throw new Error("expected answers");
    const outcome = await carryOut(a, [], "2026-12-22", VIEW, SITE_1);
    expect(outcome).toEqual({
      moved: ["Shelf A"],
      refused: [{ name: "Box 1", problem: "That shelf holds no boxes." }],
    });
    expect(sent.filter((s) => s.method === "GET")).toHaveLength(1);
  });

  it("sends no longer a position than storage keeps", () => {
    const a = decodeMove({
      moving: [{ kind: "item", recordId: ITEM, title: "Invented Lamp" }],
      toId: OTHER_SHELF,
      reason: "rehousing",
      position: "x".repeat(150),
    });
    if (a === undefined) throw new Error("expected answers");
    expect(String(itemMoves(a, [], "2026-12-22")[0]?.position)).toHaveLength(100);
  });
});
