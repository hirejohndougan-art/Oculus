// Containers, container profiles and positions (T-133a, D-290).
import { describe, expect, it } from "vitest";
import {
  DEFAULT_STORAGE_LEVELS,
  barcodeKey,
  calculateExtent,
  containerTrail,
  containerProfile,
  containerProfiles,
  createStorageMove,
  indexLocations,
  indexMoves,
  locationByBarcode,
  locationContents,
  newContainerProfileId,
  newLocationId,
  newOrganizationId,
  newRecordId,
  reindexLocations,
  validateContainerProfile,
  validateStorageLocation,
  validateStorageMove,
  whereabouts,
  withMove,
  type ContainerProfile,
  type StorageLocation,
  type Validated,
} from "./index.js";

const ORG = newOrganizationId();
const LEVELS = { organizationId: ORG, levels: [...DEFAULT_STORAGE_LEVELS] };
const NOW = new Date("2026-12-07T15:00:00.000Z");

function ok<T>(result: Validated<T>): T {
  if (!result.ok) throw new Error(JSON.stringify(result.issues));
  return result.value;
}

function codes(result: Validated<unknown>): string[] {
  return result.ok ? [] : result.issues.map((i) => i.code);
}

function loc(name: string, level: number, extra: Partial<StorageLocation> = {}): StorageLocation {
  return { id: newLocationId(), organizationId: ORG, kind: "storage", name, level, ...extra };
}

const hollinger: ContainerProfile = {
  id: newContainerProfileId(),
  organizationId: ORG,
  name: "Hollinger 15 x 10 x 5",
  width: 15,
  height: 10,
  depth: 5,
  unit: "in",
};
const room = loc("Archive room", 0);
const shelf = loc("Shelf A", 1, { parentId: room.id });
const box12 = loc("Box 12", 2, {
  parentId: shelf.id,
  container: true,
  containerType: "Box",
  indicator: "12",
  barcode: "OC-000123",
  profileId: hollinger.id,
});
const folder3 = loc("Folder 3", 3, {
  parentId: box12.id,
  container: true,
  containerType: "Folder",
  indicator: "3",
});
const ALL = [room, shelf, box12, folder3];

describe("container fields on a location", () => {
  it("accepts a container's type, indicator, barcode and profile", () => {
    const checked = ok(validateStorageLocation(box12));
    expect(checked.barcode).toBe("OC-000123");
    expect(checked.profileId).toBe(hollinger.id);
  });

  it("refuses them on a location that isn't a container", () => {
    const result = validateStorageLocation({ ...shelf, barcode: "X1", indicator: "1" });
    expect(codes(result)).toEqual(["not_a_container", "not_a_container"]);
    const external = validateStorageLocation({
      id: newLocationId(),
      organizationId: ORG,
      kind: "external",
      name: "Conservator",
      profileId: hollinger.id,
    });
    expect(codes(external)).toContain("not_a_container");
  });

  it("refuses badly formed barcodes, types and indicators", () => {
    for (const barcode of ["", " X1", "X1 ", "a b", "-X1", "X1-", "<x>", "a".repeat(65), 12]) {
      expect(codes(validateStorageLocation({ ...box12, barcode }))).toEqual(["invalid_barcode"]);
    }
    expect(codes(validateStorageLocation({ ...box12, containerType: "Box\nB" }))).toEqual([
      "control_characters",
    ]);
    expect(codes(validateStorageLocation({ ...box12, indicator: "" }))).toEqual(["invalid_text"]);
    expect(codes(validateStorageLocation({ ...box12, profileId: "not-an-id" }))).toEqual([
      "invalid_id",
    ]);
  });

  it("compares barcodes ignoring case and surrounding spaces", () => {
    expect(barcodeKey(" oc-000123 ")).toBe("OC-000123");
    expect(barcodeKey("a b")).toBeUndefined();
    expect(barcodeKey(undefined)).toBeUndefined();
  });
});

describe("container profiles", () => {
  it("accepts a profile and refuses bad dimensions, units and keys", () => {
    expect(ok(validateContainerProfile(hollinger)).name).toBe("Hollinger 15 x 10 x 5");
    // NaN and Infinity aren't plain data at all.
    for (const width of [Number.NaN, Infinity]) {
      expect(codes(validateContainerProfile({ ...hollinger, width }))).toEqual(["not_finite"]);
    }
    for (const width of [0, -1, 10_001, "15"]) {
      expect(codes(validateContainerProfile({ ...hollinger, width }))).toEqual([
        "invalid_dimension",
      ]);
    }
    expect(codes(validateContainerProfile({ ...hollinger, unit: "ft" }))).toEqual(["invalid_unit"]);
    expect(codes(validateContainerProfile({ ...hollinger, value: 100 }))).toEqual([
      "unknown_property",
    ]);
  });

  it("indexes profiles with the locations and finds them", () => {
    const index = ok(indexLocations(LEVELS, ALL, [hollinger]));
    expect(containerProfile(index, hollinger.id)?.depth).toBe(5);
    expect(containerProfiles(index).map((p) => p.name)).toEqual(["Hollinger 15 x 10 x 5"]);
  });

  it("refuses a location made to a missing profile when profiles are given", () => {
    expect(codes(indexLocations(LEVELS, ALL, []))).toEqual(["unknown_profile"]);
    // Without a list of profiles the link isn't checked (callers that only read paths).
    expect(indexLocations(LEVELS, ALL).ok).toBe(true);
  });

  it("refuses two profiles with one name, or another organization's", () => {
    const twin = { ...hollinger, id: newContainerProfileId(), name: "HOLLINGER 15 x 10 x 5" };
    expect(codes(indexLocations(LEVELS, ALL, [hollinger, twin]))).toEqual(["duplicate_name"]);
    const other = { ...hollinger, organizationId: newOrganizationId() };
    expect(codes(indexLocations(LEVELS, ALL, [other]))).toEqual(["mixed_organizations"]);
  });
});

describe("barcodes", () => {
  it("finds a container by barcode, whatever its case", () => {
    const index = ok(indexLocations(LEVELS, ALL, [hollinger]));
    expect(locationByBarcode(index, "oc-000123")?.id).toBe(box12.id);
    expect(locationByBarcode(index, "OC-000124")).toBeUndefined();
    expect(locationByBarcode(index, "not a barcode")).toBeUndefined();
  });

  it("refuses two containers with the same barcode in different case", () => {
    const twin = loc("Box 13", 2, { parentId: shelf.id, container: true, barcode: "oc-000123" });
    expect(codes(indexLocations(LEVELS, [...ALL, twin], [hollinger]))).toEqual([
      "duplicate_barcode",
    ]);
  });
});

describe("positions in a container", () => {
  const letters = newRecordId();
  const diary = newRecordId();

  function placed(recordId: typeof letters, position?: string) {
    return ok(
      createStorageMove(
        {
          organizationId: ORG,
          recordId,
          locationId: box12.id,
          movedOn: "2026-12-07",
          reason: "placement",
          ...(position === undefined ? {} : { position }),
        },
        new Date("2026-12-07T14:00:00.000Z"),
      ),
    );
  }

  it("keeps a record's folder in its box and reads it back", () => {
    const index = ok(indexLocations(LEVELS, ALL, [hollinger]));
    const log = ok(indexMoves(index, [placed(letters, "Folder 3"), placed(diary)]));
    const where = ok(whereabouts(log, letters));
    expect(where?.position).toBe("Folder 3");
    expect(where?.currentLabel).toBe("Archive room › Shelf A › Box 12");
    expect(ok(whereabouts(log, diary))?.position).toBeNull();
    expect(ok(locationContents(log, box12.id))).toEqual([letters, diary].sort());
  });

  it("refuses a position that isn't one short line", () => {
    const move = placed(letters, "Folder 3");
    expect(codes(validateStorageMove({ ...move, position: "" }))).toEqual(["invalid_text"]);
    expect(codes(validateStorageMove({ ...move, position: "a\nb" }))).toEqual([
      "control_characters",
    ]);
    expect(codes(validateStorageMove({ ...move, position: "x".repeat(101) }))).toEqual([
      "too_long",
    ]);
  });

  it("moving the box moves every record in it, read through the box", () => {
    const index = ok(indexLocations(LEVELS, ALL, [hollinger]));
    const log = ok(withMove(ok(indexMoves(index, [])), placed(letters, "Folder 3"), NOW));
    const shelfB = loc("Shelf B", 1, { parentId: room.id });
    const moved = ok(
      reindexLocations(
        log,
        LEVELS,
        [room, shelf, shelfB, { ...box12, parentId: shelfB.id }, folder3],
        [hollinger],
      ),
    );
    const where = ok(whereabouts(moved.log, letters));
    expect(where?.currentLabel).toBe("Archive room › Shelf B › Box 12");
    expect(where?.position).toBe("Folder 3");
  });

  it("refuses a box edit that gives it a taken barcode or a missing profile", () => {
    const index = ok(indexLocations(LEVELS, ALL, [hollinger]));
    const log = ok(indexMoves(index, []));
    const other = loc("Box 14", 2, { parentId: shelf.id, container: true, barcode: "OC-000123" });
    expect(codes(reindexLocations(log, LEVELS, [...ALL, other], [hollinger]))).toEqual([
      "duplicate_barcode",
    ]);
    expect(codes(reindexLocations(log, LEVELS, ALL, []))).toEqual(["unknown_profile"]);
  });

  it("keeps the folder when a record comes back, and refuses a position outside", () => {
    const studio: StorageLocation = {
      id: newLocationId(),
      organizationId: ORG,
      kind: "external",
      name: "Invented conservator",
    };
    const index = ok(indexLocations(LEVELS, [...ALL, studio], [hollinger]));
    const out = ok(
      createStorageMove(
        {
          organizationId: ORG,
          recordId: letters,
          locationId: studio.id,
          movedOn: "2026-12-07",
          reason: "conservation",
        },
        new Date("2026-12-07T14:10:00.000Z"),
      ),
    );
    const back = ok(
      createStorageMove(
        {
          organizationId: ORG,
          recordId: letters,
          locationId: box12.id,
          movedOn: "2026-12-07",
          reason: "return",
        },
        new Date("2026-12-07T14:20:00.000Z"),
      ),
    );
    const log = ok(indexMoves(index, [placed(letters, "Folder 3"), out, back]));
    expect(ok(whereabouts(log, letters))?.position).toBe("Folder 3");
    const away = ok(indexMoves(index, [placed(letters, "Folder 3"), out]));
    expect(ok(whereabouts(away, letters))?.position).toBeNull();
    expect(codes(indexMoves(index, [placed(letters), { ...out, position: "Shelf 2" }]))).toEqual([
      "position_outside",
    ]);
  });
});

describe("calculate extent (T-133f3)", () => {
  it("counts each outermost box once and adds up its profile's space", () => {
    const metric = {
      ...hollinger,
      id: newContainerProfileId(),
      name: "Metric cube",
      width: 30.48,
      height: 30.48,
      depth: 30.48,
      unit: "cm" as const,
    };
    const box13 = loc("Box 13", 2, {
      parentId: shelf.id,
      container: true,
      profileId: metric.id,
    });
    const box14 = loc("Box 14", 2, { parentId: shelf.id, container: true });
    const index = ok(indexLocations(LEVELS, [...ALL, box13, box14], [hollinger, metric]));
    const [a, b, c, d, e] = [
      newRecordId(),
      newRecordId(),
      newRecordId(),
      newRecordId(),
      newRecordId(),
    ];
    const at = (recordId: typeof a, locationId: typeof box12.id, minute: number) =>
      ok(
        createStorageMove(
          { organizationId: ORG, recordId, locationId, movedOn: "2026-12-07", reason: "placement" },
          new Date(`2026-12-07T14:${String(minute).padStart(2, "0")}:00.000Z`),
        ),
      );
    const log = ok(
      indexMoves(index, [
        at(a, box12.id, 1),
        at(b, folder3.id, 2),
        at(c, box13.id, 3),
        at(d, box14.id, 4),
        at(e, shelf.id, 5),
      ]),
    );
    const found = calculateExtent(log, [a, b, c, d, e, newRecordId()]);
    // Box 12 (folder 3 inside it counts with it): 750 cubic inches; the cube: 1 cubic foot.
    expect(found.containers).toBe(3);
    expect(found.withoutProfile).toBe(1);
    expect(found.cubicFeet).toBeCloseTo(1.43, 2);
    expect(found.notInContainers).toBe(2);
    expect(found.draft).toBe("1.4 cubic feet (3 containers, 1 of unknown size)");
    expect(calculateExtent(log, [e]).draft).toBeNull();
    expect(calculateExtent(log, [d]).draft).toBe("1 container");
  });
});

describe("container trail for EAD (T-133e1)", () => {
  it("gives the containers outermost first, then the position", () => {
    const index = ok(indexLocations(LEVELS, ALL, [hollinger]));
    const unit = newRecordId();
    const move = ok(
      createStorageMove(
        {
          organizationId: ORG,
          recordId: unit,
          locationId: folder3.id,
          position: "Item 5",
          movedOn: "2026-12-07",
          reason: "placement",
        },
        new Date("2026-12-07T14:00:00.000Z"),
      ),
    );
    const log = ok(indexMoves(index, [move]));
    expect(containerTrail(log, unit)).toEqual([
      { type: "Box", value: "12" },
      { type: "Folder", value: "3" },
      { value: "Item 5" },
    ]);
    expect(containerTrail(log, newRecordId())).toEqual([]);
  });
});
