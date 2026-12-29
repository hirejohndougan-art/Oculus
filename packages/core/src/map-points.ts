/**
 * Records on a map (T-163a, D-484): the pure part of "Places on a map". A
 * record's point comes from a position given to it or from the place record it
 * links (T-138); this module decides what a public map may do with a set of
 * such points. No reading, no clock, no outside service.
 *
 * - **Precision** (`applyPrecision`): a point is `exact`, `blurred` (snapped to
 *   the middle of a 0.01 degree cell, about one kilometre, so a grave, a find
 *   site or a private home is somewhere in a neighbourhood and never at a door)
 *   or `hidden` (not on the map at all). A point with no precision is exact.
 *   Blurring is a pure function of the point, so the same record is always in the
 *   same cell and the cell does not reveal which side of it the point was on.
 * - **Filters** (`filterPoints`): by record type and by years or a decade.
 * - **Clusters** (`clusterPoints`): points closer together than a radius at a
 *   zoom level become one marker with a count, deterministically (the same
 *   points always give the same clusters, whatever order they come in).
 * - **The list** (`pointList`): every point as a plain row sorted by place and
 *   title, which a page draws beside the map so a keyboard or screen-reader
 *   user has the same records the pins show.
 *
 * Its own entry point (`@oculus/core/map-points`), loaded where a map page is
 * drawn, so neither the one-request start-up nor the admin carries it.
 */
import { MAP_MAX_ZOOM, MAX_MAP_POINTS, TILE_SIZE, mapLayout } from "./map-tiles.js";

export const POINT_PRECISIONS = ["exact", "blurred", "hidden"] as const;
export type PointPrecision = (typeof POINT_PRECISIONS)[number];

/** The size of the cell a blurred point is snapped to, in degrees (about 1.1 km). */
export const BLUR_CELL_DEGREES = 0.01;

/** The most points one map is drawn from; more are refused, never cut off silently. */
export const MAX_RECORD_POINTS = 5000;

/** As map-tiles.ts's maps: past it `mapLayout` draws nothing (S-1564). */
const MAX_LATITUDE = 85;

export interface RecordPoint {
  readonly recordId: string;
  readonly title: string;
  /** The record's type key, for the type filter. */
  readonly typeKey: string;
  /** The place the point came from, by name, for the list. */
  readonly place?: string;
  /** A year the record is dated to, for the decade filter. */
  readonly year?: number;
  readonly lat: number;
  readonly lng: number;
  /** Left out: exact. */
  readonly precision?: PointPrecision;
  /** An estimate, or moved to its cell's middle: the map says so (T-210b). */
  readonly approximate?: true;
}

export interface PointFilter {
  /** Only these type keys; left out or empty: every type. */
  readonly types?: readonly string[];
  /** Only records dated in or after this year (a record with no year is left out when any year is asked for). */
  readonly fromYear?: number;
  /** Only records dated in or before this year. */
  readonly toYear?: number;
}

export interface PointCluster {
  readonly lat: number;
  readonly lng: number;
  readonly count: number;
  /** The records in it, sorted, at most `MAX_CLUSTER_IDS` listed. */
  readonly recordIds: readonly string[];
  /** The one record's title when `count` is 1, else "<count> records". */
  readonly label: string;
}

export const MAX_CLUSTER_IDS = 50;

function validPoint(p: RecordPoint): boolean {
  return (
    typeof p.lat === "number" &&
    typeof p.lng === "number" &&
    Number.isFinite(p.lat) &&
    Number.isFinite(p.lng) &&
    Math.abs(p.lat) <= MAX_LATITUDE &&
    Math.abs(p.lng) <= 180
  );
}

/** A year from text such as "1912", "1912-05-03", "ca. 1910", "1910s" or "1900/1950" (the first), or undefined. */
export function yearOf(text: unknown): number | undefined {
  if (typeof text !== "string") return undefined;
  const found = /(?<![0-9])(\d{4})(?![0-9])/.exec(text);
  if (found === null) return undefined;
  const year = Number(found[1]);
  return year >= 1 && year <= 2999 ? year : undefined;
}

/** The decade a year falls in: 1912 is 1910. */
export function decadeOf(year: number): number {
  return Math.floor(year / 10) * 10;
}

/** The decades the points are dated in, oldest first. */
export function decadesOf(points: readonly RecordPoint[]): number[] {
  const found = new Set<number>();
  for (const p of points) if (p.year !== undefined) found.add(decadeOf(p.year));
  return [...found].sort((a, b) => a - b);
}

/** The middle of the cell a point falls in. */
export function blurredPoint(point: { lat: number; lng: number }): { lat: number; lng: number } {
  // A point on the map's very edge is in the last cell inside it.
  const snap = (value: number, most: number): number =>
    Math.min(
      Number((most - BLUR_CELL_DEGREES / 2).toFixed(6)),
      Number(((Math.floor(value / BLUR_CELL_DEGREES) + 0.5) * BLUR_CELL_DEGREES).toFixed(6)),
    );
  return { lat: snap(point.lat, MAX_LATITUDE), lng: snap(point.lng, 180) };
}

/**
 * The points a public map may show: hidden ones dropped, blurred ones moved to
 * the middle of their cell, exact ones as they are. A point that isn't a point
 * (not finite, off the map) is dropped.
 */
export function applyPrecision(points: readonly RecordPoint[]): RecordPoint[] {
  const out: RecordPoint[] = [];
  for (const p of points) {
    if (!validPoint(p) || p.precision === "hidden") continue;
    out.push(p.precision === "blurred" ? { ...p, ...blurredPoint(p), approximate: true } : p);
  }
  return out;
}

/** The points that pass the filter, in their order. */
export function filterPoints(points: readonly RecordPoint[], filter: PointFilter): RecordPoint[] {
  const types = filter.types === undefined || filter.types.length === 0 ? undefined : filter.types;
  const dated = filter.fromYear !== undefined || filter.toYear !== undefined;
  return points.filter((p) => {
    if (types !== undefined && !types.includes(p.typeKey)) return false;
    if (dated) {
      if (p.year === undefined) return false;
      if (filter.fromYear !== undefined && p.year < filter.fromYear) return false;
      if (filter.toYear !== undefined && p.year > filter.toYear) return false;
    }
    return true;
  });
}

function pixel(lat: number, lng: number, zoom: number): { x: number; y: number } {
  const scale = TILE_SIZE * 2 ** zoom;
  const rad = (Math.max(-MAX_LATITUDE, Math.min(MAX_LATITUDE, lat)) * Math.PI) / 180;
  return {
    x: ((lng + 180) / 360) * scale,
    y: ((1 - Math.log(Math.tan(rad) + 1 / Math.cos(rad)) / Math.PI) / 2) * scale,
  };
}

/**
 * Groups points closer together than `radiusPx` at `zoom` into clusters, each at
 * the mean of its points, or `undefined` when there are more than
 * `MAX_RECORD_POINTS`, or as soon as there would be more than `most`
 * clusters. The same points give the same clusters in any order.
 */
export function clusterPoints(
  points: readonly RecordPoint[],
  zoom: number,
  radiusPx = 36,
  most = Infinity,
): PointCluster[] | undefined {
  if (points.length > MAX_RECORD_POINTS) return undefined;
  const z = Math.max(0, Math.min(20, Math.trunc(Number.isFinite(zoom) ? zoom : 0)));
  const radius = Number.isFinite(radiusPx) && radiusPx > 0 ? radiusPx : 36;
  const ordered = points
    .filter(validPoint)
    .map((p) => ({ p, ...pixel(p.lat, p.lng, z) }))
    .sort((a, b) => a.y - b.y || a.x - b.x || (a.p.recordId < b.p.recordId ? -1 : 1));
  interface Group {
    x: number;
    y: number;
    members: typeof ordered;
  }
  const groups: Group[] = [];
  for (const item of ordered) {
    let into: Group | undefined;
    for (const g of groups) {
      if (Math.hypot(g.x - item.x, g.y - item.y) <= radius) {
        into = g;
        break;
      }
    }
    if (into === undefined) {
      if (groups.length >= most) return undefined;
      groups.push({ x: item.x, y: item.y, members: [item] });
    } else {
      into.members.push(item);
      into.x += (item.x - into.x) / into.members.length;
      into.y += (item.y - into.y) / into.members.length;
    }
  }
  return groups.map((g) => {
    const lat = g.members.reduce((s, m) => s + m.p.lat, 0) / g.members.length;
    const lng = g.members.reduce((s, m) => s + m.p.lng, 0) / g.members.length;
    const ids = g.members.map((m) => m.p.recordId).sort();
    return Object.freeze({
      lat: Number(lat.toFixed(6)),
      lng: Number(lng.toFixed(6)),
      count: g.members.length,
      recordIds: Object.freeze(ids.slice(0, MAX_CLUSTER_IDS)),
      label:
        g.members.length === 1
          ? (g.members[0]?.p.title ?? "")
          : `${String(g.members.length)} records`,
    });
  });
}

/** Every point as a plain row, sorted by place then title then ID: the map's text alternative. */
export function pointList(
  points: readonly RecordPoint[],
): { recordId: string; title: string; place: string; year: number | undefined }[] {
  return points
    .map((p) => ({ recordId: p.recordId, title: p.title, place: p.place ?? "", year: p.year }))
    .sort(
      (a, b) =>
        a.place.localeCompare(b.place, "en") ||
        a.title.localeCompare(b.title, "en") ||
        (a.recordId < b.recordId ? -1 : a.recordId > b.recordId ? 1 : 0),
    );
}

/**
 * The clusters a map draws and the zoom it draws them at (S-494, D-639): the
 * closest zoom, from `maxZoom` (at most `MAP_MAX_ZOOM`) down, at which the
 * points make at most `MAX_MAP_POINTS` clusters and every cluster fits the
 * map (`mapLayout` keeps that zoom); at zoom 0 the radius grows until they
 * are few enough. `undefined` for no points or more than `MAX_RECORD_POINTS`.
 */
export function clustersForMap(
  points: readonly RecordPoint[],
  maxZoom: number,
): { readonly zoom: number; readonly clusters: readonly PointCluster[] } | undefined {
  if (points.length > MAX_RECORD_POINTS) return undefined;
  const valid = points.filter(validPoint);
  if (valid.length === 0) return undefined;
  const top = Math.max(
    0,
    Math.min(MAP_MAX_ZOOM, Math.trunc(Number.isFinite(maxZoom) ? maxZoom : 0)),
  );
  for (let z = top; z > 0; z--) {
    // Given up at one cluster too many: thousands of points far apart cost
    // seconds a page at the closest zooms otherwise (S-1564).
    const clusters = clusterPoints(valid, z, 36, MAX_MAP_POINTS);
    if (clusters === undefined) continue;
    if (mapLayout(clusters, z)?.zoom === z)
      return Object.freeze({ zoom: z, clusters: Object.freeze(clusters) });
  }
  for (let radius = 36; ; radius *= 2) {
    const clusters = clusterPoints(valid, 0, radius, MAX_MAP_POINTS);
    if (clusters !== undefined) {
      return Object.freeze({ zoom: 0, clusters: Object.freeze(clusters) });
    }
  }
}
