// The shelf report's sums (T-133c3): outermost containers per shelf, those
// without a profile, and cubic feet from inside measurements in inches or
// centimetres. Every place here is invented.
import { describe, expect, it } from "vitest";
import type { StorageView } from "./queries";
import { cubicFeetOf, feetText, shelfReport } from "./shelfReport";

const loc = (id: string, name: string, extra: Record<string, unknown> = {}) => ({
  location: { id, kind: "storage" as const, name, ...extra },
  version: 1,
});

const VIEW: StorageView = {
  levels: { levels: ["Room", "Shelf", "Box", "Folder"] },
  levelsVersion: 0,
  locations: [
    loc("room", "Invented Room", { level: 0 }),
    loc("shelf", "Shelf A", { level: 1, parentId: "room" }),
    loc("box1", "Box 1", { level: 2, parentId: "shelf", container: true, profileId: "carton" }),
    loc("box2", "Box 2", { level: 2, parentId: "shelf", container: true, profileId: "metric" }),
    loc("box3", "Box 3", { level: 2, parentId: "shelf", container: true }),
    loc("folder", "Folder 1", { level: 3, parentId: "box1", container: true }),
    loc("drawer", "Drawer 1", { level: 2, parentId: "room", container: true }),
  ],
  profiles: [
    {
      profile: { id: "carton", name: "Carton", width: 15, height: 12, depth: 9.6, unit: "in" },
      version: 1,
    },
    {
      profile: {
        id: "metric",
        name: "Metric",
        width: 30.48,
        height: 30.48,
        depth: 30.48,
        unit: "cm",
      },
      version: 1,
    },
  ],
};

describe("the shelf report", () => {
  it("counts the outermost containers on each place and the space their profiles take", () => {
    const lines = shelfReport(VIEW);
    expect(lines.map((l) => [l.label, l.containers, l.withoutProfile])).toEqual([
      ["Invented Room", 1, 1],
      ["Invented Room › Shelf A", 3, 1],
    ]);
    expect(lines[1]?.cubicFeet).toBeCloseTo(2, 5);
  });

  it("works out cubic feet in either unit", () => {
    expect(cubicFeetOf({ width: 12, height: 12, depth: 12, unit: "in" })).toBeCloseTo(1, 9);
    expect(cubicFeetOf({ width: 30.48, height: 30.48, depth: 30.48, unit: "cm" })).toBeCloseTo(
      1,
      9,
    );
    expect(feetText(0)).toBe("0");
    expect(feetText(0.01)).toBe("0.1");
    expect(feetText(2.04)).toBe("2.0");
  });
});
