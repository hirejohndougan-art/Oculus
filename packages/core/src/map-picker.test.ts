// The map a position is picked on (S-493b part 2, D-640): the tiles that
// cover a view, a click turned into a point and back, moving and zooming.
import { describe, expect, it } from "vitest";
import {
  WORLD_VIEW,
  clampView,
  isOnView,
  movedView,
  placeOnView,
  pointOnView,
  viewTiles,
  zoomedView,
  type MapView,
} from "./map-picker.js";

const size = { width: 640, height: 360 };
const bayou: MapView = { lat: 29.46, lng: -95.05, zoom: 14 };

describe("the position picker's map", () => {
  it("covers the map with the tiles it shows and no others", () => {
    const tiles = viewTiles(bayou, size);
    for (const t of tiles) {
      expect(t.z).toBe(14);
      expect(t.left).toBeGreaterThan(-256);
      expect(t.left).toBeLessThan(size.width);
      expect(t.top).toBeGreaterThan(-256);
      expect(t.top).toBeLessThan(size.height);
    }
    expect(tiles.length).toBeLessThanOrEqual(4 * 3);
    // Every corner is under a tile.
    for (const [x, y] of [
      [0, 0],
      [639, 0],
      [0, 359],
      [639, 359],
    ] as const) {
      expect(
        tiles.some((t) => t.left <= x && x < t.left + 256 && t.top <= y && y < t.top + 256),
      ).toBe(true);
    }
    // The tile that holds the middle, by the usual formula.
    expect(tiles.some((t) => t.x === 3866 && t.y === 6788)).toBe(true);
  });

  it("wraps round the world sideways and stops at its top and bottom", () => {
    const far = viewTiles({ lat: 0, lng: 179.99, zoom: 3 }, size);
    expect(far.map((t) => t.x)).toContain(0);
    expect(far.map((t) => t.x)).toContain(7);
    const north = viewTiles({ lat: 85, lng: 0, zoom: 3 }, size);
    expect(Math.min(...north.map((t) => t.y))).toBe(0);
    expect(Math.min(...north.map((t) => t.top))).toBe(0);
    // A world smaller than the map: each tile row once.
    const small = viewTiles({ lat: 0, lng: 0, zoom: 0 }, size);
    expect(small.every((t) => t.x === 0 && t.y === 0)).toBe(true);
  });

  it("turns a click into the point under it", () => {
    const middle = pointOnView(bayou, size, 320, 180);
    expect(middle.lat).toBeCloseTo(29.46, 3);
    expect(middle.lng).toBeCloseTo(-95.05, 3);
    for (const zoom of [5, 10, 14, 19]) {
      const view = { ...bayou, zoom };
      const point = pointOnView(view, size, 100, 300);
      const back = placeOnView(view, size, point);
      expect(Math.abs(back.left - 100)).toBeLessThanOrEqual(1);
      expect(Math.abs(back.top - 300)).toBeLessThanOrEqual(1);
    }
    // Past the date line: still −180 to 180.
    const past = pointOnView({ lat: 0, lng: 179, zoom: 4 }, size, 600, 180);
    expect(past.lng).toBeGreaterThan(-180);
    expect(past.lng).toBeLessThan(-150);
  });

  it("writes no more decimals than the zoom can tell apart", () => {
    const decimals = (zoom: number) =>
      (String(pointOnView({ ...bayou, zoom }, size, 111, 77).lng).split(".")[1] ?? "").length;
    expect(decimals(2)).toBeLessThanOrEqual(2);
    expect(decimals(14)).toBeLessThanOrEqual(5);
    expect(decimals(22)).toBeLessThanOrEqual(6);
  });

  it("moves and zooms, keeping what is under the pointer there", () => {
    const moved = movedView(bayou, size, 100, -50);
    expect(moved.lng).toBeGreaterThan(bayou.lng);
    expect(moved.lat).toBeGreaterThan(bayou.lat);
    const at = { left: 500, top: 60 };
    const before = pointOnView(bayou, size, at.left, at.top);
    const closer = zoomedView(bayou, size, 1, 19, at);
    expect(closer.zoom).toBe(15);
    const after = placeOnView(closer, size, before);
    expect(Math.abs(after.left - at.left)).toBeLessThanOrEqual(2);
    expect(Math.abs(after.top - at.top)).toBeLessThanOrEqual(2);
    expect(zoomedView({ ...bayou, zoom: 19 }, size, 1, 19).zoom).toBe(19);
    expect(zoomedView({ ...bayou, zoom: 0 }, size, -1, 19).zoom).toBe(0);
    expect(clampView({ ...bayou, zoom: 16 }, 12).zoom).toBe(12);
  });

  it("knows whether a point is on the map as shown", () => {
    expect(isOnView(bayou, size, bayou)).toBe(true);
    expect(isOnView(bayou, size, { lat: 40, lng: -95 })).toBe(false);
    expect(isOnView(WORLD_VIEW, size, { lat: 29.46, lng: -95.05 })).toBe(true);
  });
});
