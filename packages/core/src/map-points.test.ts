// Records on a map (T-163a, D-484): precision, filters, clusters and the list.
// Every record and place is invented.
import { describe, expect, it } from "vitest";
import {
  BLUR_CELL_DEGREES,
  MAX_RECORD_POINTS,
  applyPrecision,
  blurredPoint,
  clusterPoints,
  clustersForMap,
  decadeOf,
  decadesOf,
  filterPoints,
  pointList,
  yearOf,
  type RecordPoint,
} from "./map-points.js";
import { MAX_MAP_POINTS, mapLayout } from "./map-tiles.js";

const P = (
  id: string,
  lat: number,
  lng: number,
  extra: Partial<RecordPoint> = {},
): RecordPoint => ({
  recordId: id,
  title: `Invented ${id}`,
  typeKey: "photograph",
  lat,
  lng,
  ...extra,
});

describe("years and decades", () => {
  it("reads the first year in a date, and nothing from text without one", () => {
    expect(yearOf("1912")).toBe(1912);
    expect(yearOf("1912-05-03")).toBe(1912);
    expect(yearOf("ca. 1910")).toBe(1910);
    expect(yearOf("1900/1950")).toBe(1900);
    expect(yearOf("1910s")).toBe(1910);
    expect(yearOf("no year")).toBeUndefined();
    expect(yearOf("12345")).toBeUndefined();
    expect(yearOf(1912)).toBeUndefined();
    expect(decadeOf(1912)).toBe(1910);
    expect(
      decadesOf([P("a", 1, 1, { year: 1925 }), P("b", 1, 1, { year: 1912 }), P("c", 1, 1)]),
    ).toEqual([1910, 1920]);
  });
});

describe("precision", () => {
  it("drops hidden points, snaps blurred ones to the middle of their cell, keeps exact ones", () => {
    const shown = applyPrecision([
      P("exact", 29.4601, -95.0502),
      P("blurred", 29.4601, -95.0502, { precision: "blurred" }),
      P("hidden", 29.4601, -95.0502, { precision: "hidden" }),
    ]);
    expect(shown.map((p) => p.recordId)).toEqual(["exact", "blurred"]);
    expect(shown[0]).toMatchObject({ lat: 29.4601, lng: -95.0502 });
    expect(shown[1]?.lat).toBeCloseTo(29.465, 5);
    expect(shown[1]?.lng).toBeCloseTo(-95.055, 5);
  });

  it("puts every point of a cell at the same place, so the exact spot is not given away", () => {
    const a = blurredPoint({ lat: 29.46011, lng: -95.05021 });
    const b = blurredPoint({ lat: 29.46999, lng: -95.05999 });
    expect(a).toEqual(b);
    const cell = BLUR_CELL_DEGREES;
    expect(Math.abs(a.lat - 29.46011)).toBeLessThanOrEqual(cell);
    expect(Math.abs(a.lng - -95.05021)).toBeLessThanOrEqual(cell);
  });

  it("drops what isn't a point", () => {
    const shown = applyPrecision([
      P("nan", Number.NaN, 0),
      P("far", 89, 0),
      P("wide", 0, 181),
      P("ok", 10, 10),
    ]);
    expect(shown.map((p) => p.recordId)).toEqual(["ok"]);
  });
});

describe("filters", () => {
  const points = [
    P("a", 1, 1, { typeKey: "photograph", year: 1905 }),
    P("b", 1, 1, { typeKey: "letter", year: 1915 }),
    P("c", 1, 1, { typeKey: "photograph" }),
  ];
  it("by type, and by years leaving out records with no year", () => {
    expect(filterPoints(points, {}).map((p) => p.recordId)).toEqual(["a", "b", "c"]);
    expect(filterPoints(points, { types: ["letter"] }).map((p) => p.recordId)).toEqual(["b"]);
    expect(filterPoints(points, { types: [] }).length).toBe(3);
    expect(filterPoints(points, { fromYear: 1910, toYear: 1919 }).map((p) => p.recordId)).toEqual([
      "b",
    ]);
    expect(filterPoints(points, { toYear: 1910 }).map((p) => p.recordId)).toEqual(["a"]);
  });
});

describe("clusters", () => {
  it("joins points closer than the radius and keeps far ones apart", () => {
    const clusters = clusterPoints(
      [P("a", 29.46, -95.05), P("b", 29.4601, -95.0501), P("c", 30.5, -97.5)],
      12,
    );
    // Northernmost first.
    expect(clusters?.map((c) => c.count)).toEqual([1, 2]);
    expect(clusters?.[0]?.label).toBe("Invented c");
    expect(clusters?.[1]?.label).toBe("2 records");
  });

  it("gives the same clusters whatever order the points come in, and separates them as one zooms in", () => {
    const points = [P("a", 29.46, -95.05), P("b", 29.461, -95.051), P("c", 29.47, -95.06)];
    const one = clusterPoints(points, 10);
    const two = clusterPoints([...points].reverse(), 10);
    expect(JSON.stringify(one)).toBe(JSON.stringify(two));
    expect(clusterPoints(points, 4)?.length).toBe(1);
    expect(clusterPoints(points, 18)?.length).toBe(3);
  });

  it("lists at most 50 record IDs a cluster and refuses too many points", () => {
    const many = Array.from({ length: 80 }, (_, i) =>
      P(`r${String(i).padStart(3, "0")}`, 29.46, -95.05),
    );
    const [only] = clusterPoints(many, 12) ?? [];
    expect(only?.count).toBe(80);
    expect(only?.recordIds.length).toBe(50);
    const tooMany = Array.from({ length: MAX_RECORD_POINTS + 1 }, (_, i) =>
      P(`p${String(i)}`, 1, 1),
    );
    expect(clusterPoints(tooMany, 5)).toBeUndefined();
  });

  it("survives odd zoom and radius values", () => {
    const pts = [P("a", 1, 1)];
    expect(clusterPoints(pts, Number.NaN, -5)?.length).toBe(1);
    expect(clusterPoints(pts, 500, Number.POSITIVE_INFINITY)?.length).toBe(1);
    expect(clusterPoints([], 5)).toEqual([]);
  });
});

describe("the list beside the map", () => {
  it("holds every point as a row, by place then title", () => {
    const rows = pointList([
      P("2", 1, 1, { place: "Zed Town", title: "B" }),
      P("1", 1, 1, { place: "Alpha Bayou", title: "Z" }),
      P("3", 1, 1, { place: "Alpha Bayou", title: "A", year: 1920 }),
    ]);
    expect(rows.map((r) => r.recordId)).toEqual(["3", "1", "2"]);
    expect(rows[0]).toEqual({ recordId: "3", title: "A", place: "Alpha Bayou", year: 1920 });
  });
});

describe("clusters for a map (S-494)", () => {
  it("draws a few nearby points close in, each its own pin", () => {
    const got = clustersForMap(
      [P("a", 29.46, -95.05), P("b", 29.47, -95.06), P("c", 29.45, -95.04)],
      19,
    );
    expect(got?.zoom).toBeGreaterThan(10);
    expect(got?.zoom).toBeLessThanOrEqual(16);
    expect(got?.clusters.length).toBe(3);
    expect(got === undefined ? undefined : mapLayout(got.clusters, got.zoom)?.zoom).toBe(got?.zoom);
  });

  it("never draws more pins than a map holds, whatever the points", () => {
    const many: RecordPoint[] = [];
    for (let i = 0; i < 3000; i++) {
      many.push(
        P(`r${String(i).padStart(4, "0")}`, -80 + ((i * 37) % 160), -179 + ((i * 53) % 358)),
      );
    }
    const got = clustersForMap(many, 19);
    expect(got).toBeDefined();
    expect(got?.clusters.length).toBeLessThanOrEqual(MAX_MAP_POINTS);
    expect(got?.clusters.reduce((n, c) => n + c.count, 0)).toBe(3000);
  });

  it("gives up on a zoom with too many clusters, so thousands of points stay quick (S-1564)", () => {
    const many: RecordPoint[] = [];
    for (let i = 0; i < 3000; i++) {
      many.push(P(`r${String(i)}`, 27 + ((i * 37) % 800) / 100, -100 + ((i * 53) % 790) / 100));
    }
    // Counted by hand: a spy would keep every one of millions of calls.
    const { hypot } = Math;
    let measured = 0;
    Math.hypot = (...sides) => {
      measured += 1;
      return hypot(...sides);
    };
    try {
      expect(clustersForMap(many, 19)?.clusters.length).toBeLessThanOrEqual(MAX_MAP_POINTS);
      // At most every point against every cluster a map holds, at each zoom.
      expect(measured).toBeLessThan(many.length * MAX_MAP_POINTS * 5);
    } finally {
      Math.hypot = hypot;
    }
  });

  it("never loses the whole map to one point at the map's edge (S-1564)", () => {
    const edge = [P("north", 85.03, 10), P("a", 29.46, -95.05), P("b", 29.47, -95.06)];
    const got = clustersForMap(edge, 16);
    expect(got === undefined ? undefined : mapLayout(got.clusters, got.zoom)).toBeDefined();
    const [line] = applyPrecision([P("line", 10, 180, { precision: "blurred" })]);
    expect(line?.lng).toBeCloseTo(179.995, 5);
    expect(clustersForMap(line === undefined ? [] : [line], 16)?.clusters.length).toBe(1);
  });

  it("gives the same clusters in any order", () => {
    const pts = [P("a", 29.46, -95.05), P("b", 40.7, -74), P("c", 29.461, -95.051)];
    expect(clustersForMap(pts, 16)).toEqual(clustersForMap([...pts].reverse(), 16));
  });

  it("draws nothing for no points or too many", () => {
    expect(clustersForMap([], 16)).toBeUndefined();
    const over = Array.from({ length: MAX_RECORD_POINTS + 1 }, (_, i) => P(`x${String(i)}`, 1, 1));
    expect(clustersForMap(over, 16)).toBeUndefined();
  });
});
