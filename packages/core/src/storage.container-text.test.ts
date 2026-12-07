// Box and folder text into containers (T-133e2, T-133e3; D-290): reading
// "Box 1; Folder 2", matching what is already on the shelf, making only
// what isn't, and listing what can't be placed rather than guessing.
// Every place here is invented.
import { describe, expect, it } from "vitest";
import {
  DEFAULT_STORAGE_LEVELS,
  createStorageMove,
  indexLocations,
  indexMoves,
  newLocationId,
  newOrganizationId,
  newRecordId,
  parseContainerText,
  planContainerLinks,
  type StorageLocation,
  type Validated,
} from "./index.js";

const ORG = newOrganizationId();
const LEVELS = { organizationId: ORG, levels: [...DEFAULT_STORAGE_LEVELS] };

function ok<T>(r: Validated<T>): T {
  if (!r.ok) throw new Error(JSON.stringify(r.issues));
  return r.value;
}

const loc = (
  name: string,
  level: number,
  extra: Partial<StorageLocation> = {},
): StorageLocation => ({
  id: newLocationId(),
  organizationId: ORG,
  kind: "storage",
  name,
  level,
  ...extra,
});

const room = loc("Invented Room", 0);
const shelf = loc("Shelf A", 1, { parentId: room.id });
const box1 = loc("Box 1", 2, {
  parentId: shelf.id,
  container: true,
  containerType: "Box",
  indicator: "1",
});
const oldBox = loc("box 7", 2, { parentId: shelf.id, container: true });
const plainShelfThing = loc("Box 9", 2, { parentId: shelf.id });

describe("parseContainerText", () => {
  it("reads a chain of containers, outermost first", () => {
    expect(parseContainerText("Box 1; Folder 2")).toEqual([
      { type: "Box", indicator: "1" },
      { type: "Folder", indicator: "2" },
    ]);
    expect(parseContainerText("  Oversize folder   3A ;")).toEqual([
      { type: "Oversize folder", indicator: "3A" },
    ]);
  });

  it("refuses anything else, and boxes side by side", () => {
    for (const text of [
      "Box 1; Box 2",
      "box 1; Folder 2; BOX 3",
      "",
      "Box",
      "Shelf 3, Room B",
      "12",
      "Box 1; =cmd",
      7,
      "Box <1>",
    ]) {
      expect(parseContainerText(text)).toBeUndefined();
    }
  });
});

describe("planContainerLinks", () => {
  const index = ok(indexLocations(LEVELS, [room, shelf, box1, oldBox, plainShelfThing]));
  const placed = newRecordId();
  const log = ok(
    indexMoves(index, [
      ok(
        createStorageMove(
          {
            organizationId: ORG,
            recordId: placed,
            locationId: box1.id,
            movedOn: "2026-12-01",
            reason: "placement",
          },
          new Date("2026-12-01T12:00:00.000Z"),
        ),
      ),
    ]),
  );

  it("finds boxes already there, makes the rest once, and places each record", () => {
    const [a, b, c, d] = [newRecordId(), newRecordId(), newRecordId(), newRecordId()];
    const plan = planContainerLinks(index, log, shelf.id, [
      { recordId: a, text: "Box 1; Folder 2" },
      { recordId: b, text: "box 1; folder 2" },
      { recordId: c, text: "Box 7" },
      { recordId: d, text: "Box 3" },
      { recordId: newRecordId(), text: "" },
    ]);
    if (plan === undefined) throw new Error("no plan");
    expect(plan.make.map((m) => [m.name, m.level])).toEqual([
      ["Folder 2", 3],
      ["Box 3", 2],
    ]);
    expect(plan.make[0]?.parent).toEqual({ existing: box1.id });
    const folder = plan.make[0]?.key ?? "";
    expect(plan.place).toEqual([
      { recordId: a, into: { made: folder } },
      { recordId: b, into: { made: folder } },
      { recordId: c, into: { existing: oldBox.id } },
      { recordId: d, into: { made: plan.make[1]?.key } },
    ]);
    expect(plan.unplaced).toEqual([]);
  });

  it("lists what it can't place, and why", () => {
    const deep = newRecordId();
    const plan = planContainerLinks(index, log, shelf.id, [
      { recordId: placed, text: "Box 1" },
      { recordId: newRecordId(), text: "Shelf 3, Room B" },
      { recordId: newRecordId(), text: "Box 9" },
      { recordId: deep, text: "Box 1; Folder 2; Item 3" },
    ]);
    expect(plan?.unplaced.map((u) => u.reason)).toEqual([
      "already_placed",
      "unreadable",
      "name_taken",
      "too_deep",
    ]);
    expect(plan?.make).toEqual([]);
    expect(plan?.place).toEqual([]);
  });

  it("calls two matching boxes ambiguous, and refuses a place that isn't one", () => {
    const twin = loc("Another", 2, {
      parentId: shelf.id,
      container: true,
      containerType: "BOX",
      indicator: "1",
    });
    const twins = ok(indexLocations(LEVELS, [room, shelf, box1, twin]));
    const plan = planContainerLinks(twins, ok(indexMoves(twins, [])), shelf.id, [
      { recordId: newRecordId(), text: "Box 1" },
    ]);
    expect(plan?.unplaced.map((u) => u.reason)).toEqual(["ambiguous"]);
    expect(planContainerLinks(index, log, newLocationId(), [])).toBeUndefined();
  });

  it("finds a box on a shelf when the room is chosen, and files a new box at the Box level", () => {
    const plan = planContainerLinks(index, log, room.id, [
      { recordId: newRecordId(), text: "Box 1" },
      { recordId: newRecordId(), text: "Box 12" },
    ]);
    expect(plan?.place[0]?.into).toEqual({ existing: box1.id });
    expect(plan?.make.map((m) => [m.name, m.level, m.parent])).toEqual([
      ["Box 12", 2, { existing: room.id }],
    ]);
  });
});
