import { describe, expect, it } from "vitest";
import {
  fitDistance,
  groundBounds,
  groundSize,
  northSide,
  partOfSheet,
  readGeoreference,
  resizedGeoreference,
  storedGeoreference,
  straightFit,
  type Georeference,
} from "./old-maps.js";

// An invented map of an invented square, 1,000 × 800, north at the top:
// longitude −95.10 to −95.00, latitude 29.50 down to 29.42.
const PICTURE = { width: 1000, height: 800 };
const FILE = "11111111-1111-4111-8111-111111111111";
const CORNERS = [
  [0, 0, -95.1, 29.5],
  [1000, 0, -95.0, 29.5],
  [1000, 800, -95.0, 29.42],
  [0, 800, -95.1, 29.42],
] as const;

function annotation(
  over: {
    points?: readonly (readonly number[])[];
    source?: Record<string, unknown>;
    transformation?: unknown;
    selector?: unknown;
    key?: string;
  } = {},
): Record<string, unknown> {
  return {
    type: "Annotation",
    motivation: "georeferencing",
    target: {
      type: "SpecificResource",
      source: {
        id: `https://archive.example/records/${FILE}/files/${FILE}/iiif`,
        type: "ImageService3",
        ...PICTURE,
        ...over.source,
      },
      ...("selector" in over
        ? over.selector === undefined
          ? {}
          : { selector: over.selector }
        : {
            selector: {
              type: "SvgSelector",
              value:
                '<svg width="1000" height="800"><polygon points="100,80 900,80 900,720 100,720" /></svg>',
            },
          }),
    },
    body: {
      type: "FeatureCollection",
      transformation:
        "transformation" in over
          ? over.transformation
          : { type: "polynomial", options: { order: 1 } },
      features: (over.points ?? CORNERS).map(([x, y, lng, lat]) => ({
        type: "Feature",
        properties: { [over.key ?? "resourceCoords"]: [x, y] },
        geometry: { type: "Point", coordinates: [lng, lat] },
      })),
    },
  };
}

function read(input: unknown, picture = PICTURE): Georeference {
  const result = readGeoreference(input, picture, FILE);
  if (!result.ok) throw new Error(result.issues[0]?.code);
  return result.value;
}
const refused = (input: unknown, picture = PICTURE) => {
  const result = readGeoreference(input, picture, FILE);
  return result.ok ? undefined : result.issues[0]?.code;
};

describe("reading a Georeference Annotation (T-215)", () => {
  it("keeps the points, the outline and the way it is bent, and no address", () => {
    const g = read(JSON.stringify(annotation()));
    expect(g).toEqual({
      ...PICTURE,
      maps: [
        {
          transformation: "polynomial1",
          points: CORNERS,
          outline: [
            [100, 80],
            [900, 80],
            [900, 720],
            [100, 720],
          ],
        },
      ],
    });
    expect(JSON.stringify(g)).not.toContain("example");
    // What is kept reads back as it was written.
    expect(storedGeoreference(JSON.parse(JSON.stringify(g)))).toEqual(g);
  });

  it("takes a page or a list of them, the older word for a point, and no outline as the whole picture", () => {
    expect(read({ type: "AnnotationPage", items: [annotation(), annotation()] }).maps).toHaveLength(
      2,
    );
    expect(read([annotation({ key: "pixelCoords" })]).maps[0]?.points).toEqual(CORNERS);
    expect(read(annotation({ selector: undefined })).maps[0]?.outline).toEqual([
      [0, 0],
      [1000, 0],
      [1000, 800],
      [0, 800],
    ]);
  });

  it("reads each way of bending, with the points it needs", () => {
    const way = (transformation: unknown, points?: readonly (readonly number[])[]) =>
      annotation({ transformation, ...(points === undefined ? {} : { points }) });
    expect(read(way(undefined)).maps[0]?.transformation).toBe("polynomial1");
    expect(read(way({ type: "thinPlateSpline" })).maps[0]?.transformation).toBe("thinPlateSpline");
    expect(read(way({ type: "projective" })).maps[0]?.transformation).toBe("projective");
    expect(refused(way({ type: "polynomial", options: { order: 2 } }))).toBe("too_few_points");
    expect(refused(way({ type: "projective" }, CORNERS.slice(0, 3)))).toBe("too_few_points");
    expect(refused(way({ type: "helmert" }, CORNERS.slice(0, 2)))).toBe("not_georeference");
    expect(refused(way({ type: "origami" }))).toBe("not_georeference");
  });

  it("scales points counted in a smaller copy of the same picture", () => {
    const g = read(annotation(), { width: 5000, height: 4000 });
    expect(g.maps[0]?.points[2]).toEqual([5000, 4000, -95.0, 29.42]);
    expect(g.maps[0]?.outline[0]).toEqual([500, 400]);
    expect(resizedGeoreference(g, PICTURE)).toEqual(read(annotation()));
  });

  it("refuses what it can't use, each with its reason", () => {
    expect(refused("{")).toBe("not_json");
    expect(refused("x".repeat(1_000_001))).toBe("too_long");
    for (const input of [
      null,
      5,
      {},
      [],
      [1],
      { type: "AnnotationPage" },
      { type: "Annotation" },
    ]) {
      expect(refused(input)).toBe("not_georeference");
    }
    expect(refused(annotation({ points: [["a", 1, 2, 3]] as never }))).toBe("not_georeference");
    expect(refused(annotation({ selector: { type: "SvgSelector", value: "<svg/>" } }))).toBe(
      "not_georeference",
    );
    expect(refused(annotation({ source: { width: 800, height: 1000 } }))).toBe("other_picture");
    const other = "22222222-2222-4222-8222-222222222222";
    expect(
      refused(
        annotation({ source: { id: `https://a.example/records/${other}/files/${other}/iiif` } }),
      ),
    ).toBe("other_file");
    // An editor's own address for a picture kept elsewhere says nothing about ours.
    expect(
      refused(annotation({ source: { id: "https://elsewhere.example/iiif/map" } })),
    ).toBeUndefined();
    expect(refused(annotation({ points: CORNERS.map(([x, y]) => [x, y, 200, 29]) }))).toBe(
      "not_on_earth",
    );
    expect(refused(annotation({ points: [0, 1, 2].map((n) => [n, n, -95 + n / 100, 29]) }))).toBe(
      "points_in_line",
    );
    expect(refused(annotation({ points: CORNERS.map(([x, y]) => [x, y, -95, 29]) }))).toBe(
      "points_in_line",
    );
    // A point put on the wrong side of the world would throw the sheet off it.
    expect(
      refused(
        annotation({
          points: [
            [450, 400, -170, 80],
            [500, 400, 170, 80],
            [500, 440, 170, -80],
            [450, 440, -170, -80],
          ],
        }),
      ),
    ).toBe("not_on_earth");
  });

  it("refuses a stored one that isn't whole", () => {
    const g = read(annotation());
    expect(storedGeoreference(undefined)).toBeUndefined();
    expect(storedGeoreference({ ...g, maps: [] })).toBeUndefined();
    expect(storedGeoreference({ ...g, width: "1000" })).toBeUndefined();
    const sheet = g.maps[0];
    expect(storedGeoreference({ ...g, maps: [{ ...sheet, points: [[1, 2, 3]] }] })).toBeUndefined();
    expect(storedGeoreference({ ...g, maps: [{ ...sheet, transformation: "x" }] })).toBeUndefined();
  });
});

describe("what an old map covers (T-215)", () => {
  const g = read(annotation({ selector: undefined }));

  it("works out its bounds and size", () => {
    const b = groundBounds(g);
    expect(b.west).toBeCloseTo(-95.1, 6);
    expect(b.east).toBeCloseTo(-95.0, 6);
    // Mercator bends latitude a little between the four corners; the fit goes through them.
    expect(b.north).toBeCloseTo(29.5, 4);
    expect(b.south).toBeCloseTo(29.42, 4);
    const size = groundSize(b);
    expect(size.across).toBeGreaterThan(9_600);
    expect(size.across).toBeLessThan(9_750);
    expect(size.down).toBeGreaterThan(8_800);
    expect(size.down).toBeLessThan(9_000);
    expect(fitDistance(g)).toBeLessThan(1);
  });

  it("shows a point put in the wrong place as a poor fit", () => {
    const wrong = read(annotation({ points: [...CORNERS.slice(0, 3), [0, 800, -95.08, 29.42]] }));
    expect(fitDistance(wrong)).toBeGreaterThan(400);
  });

  it("says which part of the sheet a place is on, and nothing outside its outline", () => {
    expect(partOfSheet(g, { lat: 29.49, lng: -95.09 })).toBe("upper_left");
    expect(partOfSheet(g, { lat: 29.46, lng: -95.05 })).toBe("middle");
    expect(partOfSheet(g, { lat: 29.43, lng: -95.01 })).toBe("lower_right");
    expect(partOfSheet(g, { lat: 29.6, lng: -95.05 })).toBeUndefined();
    // The margin of the sheet isn't the map.
    expect(partOfSheet(read(annotation()), { lat: 29.499, lng: -95.099 })).toBeUndefined();
  });

  it("says where north is, for a sheet drawn sideways too", () => {
    expect(northSide(g)).toBe("top");
    const turned = (order: readonly number[]) =>
      read(
        annotation({
          selector: undefined,
          points: CORNERS.map(([x, y], i) => {
            const at = CORNERS[order[i] ?? 0];
            return [x, y, at?.[2] ?? 0, at?.[3] ?? 0];
          }),
        }),
      );
    // The sheet's upper left corner is the ground's north-east: north is at the left.
    expect(northSide(turned([1, 2, 3, 0]))).toBe("left");
    expect(northSide(turned([2, 3, 0, 1]))).toBe("bottom");
    expect(northSide(turned([3, 0, 1, 2]))).toBe("right");
  });

  it("has no fit for fewer than three points", () => {
    expect(straightFit({ points: CORNERS.slice(0, 2) })).toBeUndefined();
  });
});
