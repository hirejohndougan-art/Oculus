/**
 * An old map laid over today's (Time Machine, T-215, D-1465): where points of
 * a scanned map are on the ground, read from the Georeference Annotation a
 * person made in an outside editor (the IIIF Georeference Extension 1.0,
 * https://iiif.io/api/extension/georef/), and the arithmetic a page without
 * its script map needs. Pure.
 *
 * What is kept is not the annotation but what it says: the picture's size and,
 * for each map on it (a sheet may hold several), its control points, its
 * outline on the picture and how it is bent. No address of the annotation is
 * kept or followed, so a pasted file can never send a visitor's browser
 * anywhere: the page names this install's own picture.
 *
 * Everything drawn or said without the script uses the best straight fit
 * (moved, turned, stretched and leaned) through the control points, in Web
 * Mercator; the script map bends the picture as the annotation asks.
 *
 * An entry point of its own (`@oculus/core/old-maps`), never at start-up.
 */
import { isPlainObject, issue, type Validated } from "./issues.js";
import { worldPixel, type MapPoint } from "./map-tiles.js";

/** How a map is bent, as the Georeference Extension and Allmaps name it. */
export const OLD_MAP_TRANSFORMATIONS = Object.freeze([
  "polynomial1",
  "polynomial2",
  "polynomial3",
  "helmert",
  "projective",
  "thinPlateSpline",
] as const);
export type OldMapTransformation = (typeof OLD_MAP_TRANSFORMATIONS)[number];

/** The fewest control points each way needs; three at least, so its fit can be worked out. */
const FEWEST: Readonly<Record<OldMapTransformation, number>> = Object.freeze({
  polynomial1: 3,
  polynomial2: 6,
  polynomial3: 10,
  helmert: 3,
  projective: 4,
  thinPlateSpline: 3,
});

export type PicturePoint = readonly [x: number, y: number];
/** A point of the picture (x, y) and where it is on the ground (longitude, latitude). */
export type ControlPoint = readonly [x: number, y: number, lng: number, lat: number];

export interface OldMapSheet {
  readonly transformation: OldMapTransformation;
  readonly points: readonly ControlPoint[];
  /** The part of the picture that is the map, corner by corner. */
  readonly outline: readonly PicturePoint[];
}

export interface Georeference {
  /** The picture's size the points are counted in. */
  readonly width: number;
  readonly height: number;
  readonly maps: readonly OldMapSheet[];
}

export const MAX_OLD_MAP_SHEETS = 20;
export const MAX_CONTROL_POINTS = 500;
export const MAX_OUTLINE_POINTS = 500;
/** The longest annotation read, in characters. */
export const MAX_ANNOTATION_CHARS = 1_000_000;
const MAX_SIDE = 200_000;
/** Two pictures are the same shape when their proportions are within this part of each other. */
const SHAPE = 0.01;

const finite = (value: unknown): value is number =>
  typeof value === "number" && Number.isFinite(value);
const side = (value: unknown): value is number => finite(value) && value >= 1 && value <= MAX_SIDE;
/** Two decimals of a pixel, seven of a degree (about a centimeter): enough, and short to keep. */
const px = (n: number) => Math.round(n * 100) / 100;
const deg = (n: number) => Math.round(n * 1e7) / 1e7;

/** Whether two sizes are of the same picture, larger or smaller. */
export function sameShape(
  a: { readonly width: number; readonly height: number },
  b: { readonly width: number; readonly height: number },
): boolean {
  const ratio = (a.width * b.height) / (a.height * b.width);
  return ratio > 1 - SHAPE && ratio < 1 + SHAPE;
}

function transformationOf(value: unknown, count: number): OldMapTransformation | undefined {
  // Left out: the straight fit, as Allmaps reads it.
  if (value === undefined || value === null) return "polynomial1";
  if (!isPlainObject(value)) return undefined;
  const { type, options } = value;
  if (type === "polynomial") {
    const order = isPlainObject(options) ? (options.order ?? 1) : 1;
    return order === 1 || order === 2 || order === 3
      ? `polynomial${String(order) as "1" | "2" | "3"}`
      : undefined;
  }
  if (type === "helmert" && count === 2) return undefined;
  return OLD_MAP_TRANSFORMATIONS.find((t) => t === type);
}

/** The corners in an SVG selector's polygon, and the picture's size it names. */
function svgOutline(
  value: string,
): { points: PicturePoint[]; width?: number; height?: number } | undefined {
  if (value.length > 100_000) return undefined;
  const points = /<polygon\b[^>]*?\spoints\s*=\s*["']([^"'<>]*)["']/i.exec(value)?.[1];
  if (points === undefined) return undefined;
  const numbers = points
    .trim()
    .split(/[\s,]+/)
    .map(Number);
  if (numbers.length < 6 || numbers.length % 2 !== 0 || !numbers.every(finite)) return undefined;
  const corners: PicturePoint[] = [];
  for (let i = 0; i + 1 < numbers.length; i += 2) {
    corners.push([numbers[i] ?? 0, numbers[i + 1] ?? 0]);
  }
  const svg = /<svg\b[^>]*>/i.exec(value)?.[0] ?? "";
  const size = (name: string) => {
    const n = Number(new RegExp(`\\s${name}\\s*=\\s*["']([0-9.]+)["']`, "i").exec(svg)?.[1]);
    return side(n) ? n : undefined;
  };
  const width = size("width");
  const height = size("height");
  return {
    points: corners,
    ...(width === undefined ? {} : { width }),
    ...(height === undefined ? {} : { height }),
  };
}

const FILE_IN_ADDRESS =
  /\/files\/([0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12})(?:\/|$)/;

/** The annotations in what was pasted: one, a page or a list of them. */
function annotationsIn(value: unknown): readonly unknown[] | undefined {
  if (Array.isArray(value)) return value as readonly unknown[];
  if (!isPlainObject(value)) return undefined;
  if (value.type === "Annotation") return [value];
  if (value.type === "AnnotationPage" && Array.isArray(value.items)) {
    return value.items as readonly unknown[];
  }
  return undefined;
}

/**
 * Reads a pasted or uploaded Georeference Annotation (text or its JSON) made
 * for the picture `picture`, whose file is `fileId`. Points counted in another
 * size of the same picture are scaled to this one. Refused, with one plain
 * reason each: not JSON (`not_json`), not a Georeference Annotation
 * (`not_georeference`), one made for another file of this install
 * (`other_file`) or for a picture of another shape (`other_picture`), too few
 * control points for its way of bending (`too_few_points`), points in a line
 * or all in one spot (`points_in_line`), or a place that can't be on a map
 * (`not_on_earth`). Never throws.
 */
export function readGeoreference(
  input: unknown,
  picture: { readonly width: number; readonly height: number },
  fileId?: string,
): Validated<Georeference> {
  const no = (code: string, message: string, path: (string | number)[] = []) => ({
    ok: false as const,
    issues: [issue(path, code, message)],
  });
  const notOne = (path: (string | number)[] = []) =>
    no("not_georeference", "This isn't a Georeference Annotation.", path);
  let value = input;
  if (typeof input === "string") {
    if (input.length > MAX_ANNOTATION_CHARS) return no("too_long", "The annotation is too long.");
    try {
      value = JSON.parse(input) as unknown;
    } catch {
      return no("not_json", "This isn't the JSON of a Georeference Annotation.");
    }
  }
  if (!side(picture.width) || !side(picture.height)) {
    return no("no_picture", "The picture's size isn't known.");
  }
  const list = annotationsIn(value);
  if (list === undefined || list.length === 0) return notOne();
  if (list.length > MAX_OLD_MAP_SHEETS) {
    return no("too_many_maps", `At most ${String(MAX_OLD_MAP_SHEETS)} maps on one picture.`);
  }
  const maps: OldMapSheet[] = [];
  for (const [n, annotation] of list.entries()) {
    if (
      !isPlainObject(annotation) ||
      !isPlainObject(annotation.target) ||
      !isPlainObject(annotation.body) ||
      !Array.isArray(annotation.body.features)
    ) {
      return notOne([n]);
    }
    const { target, body } = annotation;
    const source = isPlainObject(target.source) ? target.source : target;
    const address = [
      typeof target.source === "string" ? target.source : undefined,
      source.id,
      source["@id"],
    ].find((v): v is string => typeof v === "string");
    const named = address === undefined ? undefined : FILE_IN_ADDRESS.exec(address)?.[1];
    if (fileId !== undefined && named !== undefined && named !== fileId) {
      return no("other_file", "This annotation was made for another picture.", [n]);
    }
    const selector = isPlainObject(target.selector) ? target.selector : undefined;
    const drawn = typeof selector?.value === "string" ? svgOutline(selector.value) : undefined;
    if (selector !== undefined && drawn === undefined) return notOne([n, "target", "selector"]);
    // The size its points are counted in: the picture's own when it says none.
    const size = {
      width: side(source.width) ? source.width : (drawn?.width ?? picture.width),
      height: side(source.height) ? source.height : (drawn?.height ?? picture.height),
    };
    if (!sameShape(size, picture)) {
      return no("other_picture", "This annotation was made for a picture of another shape.", [n]);
    }
    const sx = picture.width / size.width;
    const sy = picture.height / size.height;
    const features = body.features as readonly unknown[];
    if (features.length > MAX_CONTROL_POINTS) {
      return no("too_many_points", `At most ${String(MAX_CONTROL_POINTS)} control points.`, [n]);
    }
    const points: ControlPoint[] = [];
    for (const feature of features) {
      const properties =
        isPlainObject(feature) && isPlainObject(feature.properties) ? feature.properties : {};
      const at: unknown = properties.resourceCoords ?? properties.pixelCoords;
      const geometry =
        isPlainObject(feature) && isPlainObject(feature.geometry) ? feature.geometry : {};
      const ground: unknown = geometry.coordinates;
      if (
        !Array.isArray(at) ||
        !Array.isArray(ground) ||
        !finite(at[0]) ||
        !finite(at[1]) ||
        !finite(ground[0]) ||
        !finite(ground[1]) ||
        Math.abs(at[0]) > MAX_SIDE * 2 ||
        Math.abs(at[1]) > MAX_SIDE * 2
      ) {
        return notOne([n, "body", "features"]);
      }
      if (Math.abs(ground[0]) > 180 || Math.abs(ground[1]) > 85) {
        return no("not_on_earth", "A control point isn't a place on the map.", [n]);
      }
      points.push([px(at[0] * sx), px(at[1] * sy), deg(ground[0]), deg(ground[1])]);
    }
    const transformation = transformationOf(body.transformation, points.length);
    if (transformation === undefined) return notOne([n, "body", "transformation"]);
    if (points.length < FEWEST[transformation]) {
      return no(
        "too_few_points",
        `This map needs at least ${String(FEWEST[transformation])} control points.`,
        [n],
      );
    }
    const corners: readonly PicturePoint[] = drawn?.points ?? [
      [0, 0],
      [size.width, 0],
      [size.width, size.height],
      [0, size.height],
    ];
    if (corners.length > MAX_OUTLINE_POINTS) {
      return no("outline_too_long", "The map's outline has too many corners.", [n]);
    }
    const outline = corners.map(([x, y]): PicturePoint => [
      px(Math.min(picture.width, Math.max(0, x * sx))),
      px(Math.min(picture.height, Math.max(0, y * sy))),
    ]);
    const sheet = Object.freeze({
      transformation,
      points: Object.freeze(points),
      outline: Object.freeze(outline),
    });
    const ground = straightFit(sheet);
    if (ground === undefined) {
      return no("points_in_line", "The control points are in one line, or all in one spot.", [n]);
    }
    if (
      !groundOutline(sheet, ground).every((p) => Math.abs(p.lat) <= 85 && Math.abs(p.lng) <= 180)
    ) {
      return no("not_on_earth", "The map would reach past the edge of the world.", [n]);
    }
    maps.push(sheet);
  }
  return {
    ok: true,
    value: Object.freeze({
      width: picture.width,
      height: picture.height,
      maps: Object.freeze(maps),
    }),
  };
}

/** What the database keeps, checked again as it is read (never trusted): undefined when it isn't one. */
export function storedGeoreference(value: unknown): Georeference | undefined {
  if (!isPlainObject(value) || !side(value.width) || !side(value.height)) return undefined;
  const { width, height, maps } = value;
  if (!Array.isArray(maps) || maps.length === 0 || maps.length > MAX_OLD_MAP_SHEETS) {
    return undefined;
  }
  const row = (v: unknown, length: number): v is readonly number[] =>
    Array.isArray(v) && v.length === length && v.every(finite);
  const sheets: OldMapSheet[] = [];
  for (const m of maps as readonly unknown[]) {
    if (!isPlainObject(m)) return undefined;
    const transformation = OLD_MAP_TRANSFORMATIONS.find((t) => t === m.transformation);
    const { points, outline } = m;
    if (
      transformation === undefined ||
      !Array.isArray(points) ||
      points.length < FEWEST[transformation] ||
      points.length > MAX_CONTROL_POINTS ||
      !points.every(
        (p) => row(p, 4) && Math.abs(p[2] ?? 999) <= 180 && Math.abs(p[3] ?? 99) <= 85,
      ) ||
      !Array.isArray(outline) ||
      outline.length < 3 ||
      outline.length > MAX_OUTLINE_POINTS ||
      !outline.every((p) => row(p, 2))
    ) {
      return undefined;
    }
    const sheet: OldMapSheet = {
      transformation,
      points: points,
      outline: outline as unknown as readonly PicturePoint[],
    };
    if (straightFit(sheet) === undefined) return undefined;
    sheets.push(sheet);
  }
  return { width, height, maps: sheets };
}

/** The same georeference counted in another size of the picture. */
export function resizedGeoreference(
  g: Georeference,
  to: { readonly width: number; readonly height: number },
): Georeference {
  const sx = to.width / g.width;
  const sy = to.height / g.height;
  if (sx === 1 && sy === 1) return g;
  return {
    width: to.width,
    height: to.height,
    maps: g.maps.map((m) => ({
      transformation: m.transformation,
      points: m.points.map(([x, y, lng, lat]): ControlPoint => [px(x * sx), px(y * sy), lng, lat]),
      outline: m.outline.map(([x, y]): PicturePoint => [px(x * sx), px(y * sy)]),
    })),
  };
}

// ---------------------------------------------------------------------------
// The straight fit: u = a·x + b·y + c, v = d·x + e·y + f, with (u, v) the
// point in Web Mercator, the whole world one unit wide and v down the page.

export interface StraightFit {
  readonly a: number;
  readonly b: number;
  readonly c: number;
  readonly d: number;
  readonly e: number;
  readonly f: number;
}

/** The world as one unit: `worldPixel` at zoom 0, whose world is 256 pixels. */
function unit(point: MapPoint): { u: number; v: number } {
  const p = worldPixel(point, 0);
  return { u: p.x / 256, v: p.y / 256 };
}

function ground(u: number, v: number): MapPoint {
  return {
    lng: u * 360 - 180,
    lat: (Math.atan(Math.sinh(Math.PI * (1 - 2 * v))) * 180) / Math.PI,
  };
}

/** The best straight fit through a sheet's control points; undefined when they are in one line. */
export function straightFit(sheet: Pick<OldMapSheet, "points">): StraightFit | undefined {
  const n = sheet.points.length;
  if (n < 3) return undefined;
  const at = sheet.points.map(([x, y, lng, lat]) => ({ x, y, ...unit({ lat, lng }) }));
  const mean = (pick: (p: (typeof at)[number]) => number) =>
    at.reduce((sum, p) => sum + pick(p), 0) / n;
  const mx = mean((p) => p.x);
  const my = mean((p) => p.y);
  const mu = mean((p) => p.u);
  const mv = mean((p) => p.v);
  let xx = 0;
  let xy = 0;
  let yy = 0;
  let xu = 0;
  let yu = 0;
  let xv = 0;
  let yv = 0;
  for (const p of at) {
    const x = p.x - mx;
    const y = p.y - my;
    xx += x * x;
    xy += x * y;
    yy += y * y;
    xu += x * (p.u - mu);
    yu += y * (p.u - mu);
    xv += x * (p.v - mv);
    yv += y * (p.v - mv);
  }
  const det = xx * yy - xy * xy;
  // In a line (or one spot): nothing says how wide the map is across it.
  if (!(det > 1e-6 * (xx + yy) ** 2)) return undefined;
  const a = (xu * yy - yu * xy) / det;
  const b = (yu * xx - xu * xy) / det;
  const d = (xv * yy - yv * xy) / det;
  const e = (yv * xx - xv * xy) / det;
  const turned = a * e - b * d;
  // Every point on one line on the ground.
  if (!(Math.abs(turned) > 1e-6 * (a * a + b * b + d * d + e * e))) return undefined;
  return { a, b, c: mu - a * mx - b * my, d, e, f: mv - d * mx - e * my };
}

/** The sheet's outline on the ground, by its straight fit. */
export function groundOutline(
  sheet: Pick<OldMapSheet, "points" | "outline">,
  fit: StraightFit | undefined = straightFit(sheet),
): readonly MapPoint[] {
  if (fit === undefined) return [];
  return sheet.outline.map(([x, y]) =>
    ground(fit.a * x + fit.b * y + fit.c, fit.d * x + fit.e * y + fit.f),
  );
}

export interface GroundBounds {
  readonly south: number;
  readonly west: number;
  readonly north: number;
  readonly east: number;
}

/** What the whole picture covers on the ground. */
export function groundBounds(g: Georeference): GroundBounds {
  const all = g.maps.flatMap((m) => groundOutline(m));
  const lats = all.map((p) => p.lat);
  const lngs = all.map((p) => p.lng);
  return {
    south: Math.min(...lats),
    west: Math.min(...lngs),
    north: Math.max(...lats),
    east: Math.max(...lngs),
  };
}

const EARTH_AROUND = 40_075_016.686;

/** How wide and how tall what it covers is, in meters. */
export function groundSize(b: GroundBounds): { readonly across: number; readonly down: number } {
  const middle = (((b.south + b.north) / 2) * Math.PI) / 180;
  return {
    across: ((b.east - b.west) / 360) * EARTH_AROUND * Math.cos(middle),
    down: ((b.north - b.south) / 360) * EARTH_AROUND,
  };
}

/**
 * How far, on average, the control points are from the straight fit, in
 * meters: a wrong point shows as a large number. Not an error for a map that
 * was meant to be bent.
 */
export function fitDistance(g: Georeference): number {
  let sum = 0;
  let count = 0;
  for (const m of g.maps) {
    const fit = straightFit(m);
    if (fit === undefined) continue;
    for (const [x, y, lng, lat] of m.points) {
      const at = unit({ lat, lng });
      const du = fit.a * x + fit.b * y + fit.c - at.u;
      const dv = fit.d * x + fit.e * y + fit.f - at.v;
      sum += Math.hypot(du, dv) * EARTH_AROUND * Math.cos((lat * Math.PI) / 180);
      count += 1;
    }
  }
  return count === 0 ? 0 : sum / count;
}

/** The part of the sheet a point is in, as it is looked at: the words a person who can't see it gets. */
export const SHEET_PARTS = Object.freeze([
  "upper_left",
  "top",
  "upper_right",
  "left",
  "middle",
  "right",
  "lower_left",
  "bottom",
  "lower_right",
] as const);
export type SheetPart = (typeof SHEET_PARTS)[number];

function inside([x, y]: PicturePoint, outline: readonly PicturePoint[]): boolean {
  let odd = false;
  for (let i = 0, j = outline.length - 1; i < outline.length; j = i++) {
    const [xi, yi] = outline[i] ?? [0, 0];
    const [xj, yj] = outline[j] ?? [0, 0];
    if (yi > y !== yj > y && x < ((xj - xi) * (y - yi)) / (yj - yi) + xi) odd = !odd;
  }
  return odd;
}

/** Which part of the picture a place is on, or undefined when no map on it reaches there. */
export function partOfSheet(g: Georeference, point: MapPoint): SheetPart | undefined {
  const { u, v } = unit(point);
  for (const m of g.maps) {
    const fit = straightFit(m);
    if (fit === undefined) continue;
    const det = fit.a * fit.e - fit.b * fit.d;
    const du = u - fit.c;
    const dv = v - fit.f;
    const x = (du * fit.e - dv * fit.b) / det;
    const y = (dv * fit.a - du * fit.d) / det;
    if (!inside([x, y], m.outline)) continue;
    const column = Math.min(2, Math.max(0, Math.floor((x / g.width) * 3)));
    const row = Math.min(2, Math.max(0, Math.floor((y / g.height) * 3)));
    return SHEET_PARTS[row * 3 + column];
  }
  return undefined;
}

/** The side of the picture north is at, for its first map: a part of the sheet, never `middle`. */
export function northSide(g: Georeference): Exclude<SheetPart, "middle"> | undefined {
  const first = g.maps[0];
  const fit = first === undefined ? undefined : straightFit(first);
  if (fit === undefined) return undefined;
  // One step north on the ground (v smaller), as a step on the picture.
  const det = fit.a * fit.e - fit.b * fit.d;
  const x = fit.b / det;
  const y = -fit.a / det;
  const eighth = Math.round((Math.atan2(x, -y) * 4) / Math.PI);
  return (
    [
      "top",
      "upper_right",
      "right",
      "lower_right",
      "bottom",
      "lower_left",
      "left",
      "upper_left",
    ] as const
  )[(eighth + 8) % 8];
}
