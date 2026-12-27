/**
 * Map tiles for a page's map block (T-086b1, D-179): the install's tile
 * provider as a System setting, and the arithmetic that lays a few places
 * out on a fixed-size map of the provider's tiles. Pure.
 *
 * The provider is `{ template, attribution, attributionUrl?, maxZoom }`:
 * - `template` is an https address with `{z}`, `{x}` and `{y}` each once
 *   and no other braces, all three in its path, at most 300 characters,
 *   with no user name or password, and a host name (never an IP literal in
 *   brackets) written in lower case with no default port (S-399); its origin
 *   is the only one a map page may load images from;
 * - `attribution` is the provider's required credit, plain text, 1 to 200
 *   characters, and `attributionUrl` an optional https address for it;
 * - `maxZoom` a whole number from 1 to 22.
 *
 * Left out of the settings, the provider is OpenStreetMap's own tile server
 * (`DEFAULT_MAP_TILES`): its tile policy allows maps viewed by people whose
 * browsers fetch the tiles, with the credit shown and a Referer sent. Set to
 * `null`, there are no maps: a map block draws only its list of places.
 *
 * `mapLayout` places 1 to 50 points (latitude −85 to 85, longitude −180 to
 * 180) on a map `MAP_WIDTH` × `MAP_HEIGHT` pixels in Web Mercator (the
 * tiling every common raster provider uses): the largest zoom (at most the
 * provider's `maxZoom`, and `MAP_MAX_ZOOM`) at which every point fits with a
 * margin, the tiles that cover the map, and each point's position on it.
 */
import { isPlainObject, issue, type Issue, type Validated } from "./issues.js";

export interface MapTiles {
  readonly template: string;
  readonly attribution: string;
  readonly attributionUrl?: string;
  readonly maxZoom: number;
}

/** OpenStreetMap's standard tiles (tile usage policy: operations.osmfoundation.org/policies/tiles). */
export const DEFAULT_MAP_TILES: MapTiles = Object.freeze({
  template: "https://tile.openstreetmap.org/{z}/{x}/{y}.png",
  attribution: "© OpenStreetMap contributors",
  attributionUrl: "https://www.openstreetmap.org/copyright",
  maxZoom: 19,
});

export const MAP_WIDTH = 768;
export const MAP_HEIGHT = 512;
export const TILE_SIZE = 256;
/** The closest a map zooms in on its own, however close its points are. */
export const MAP_MAX_ZOOM = 16;
export const MAX_MAP_POINTS = 50;
const MARGIN = 48;
const MAX_LATITUDE = 85;

const CONTROL = {
  /** Control and invisible format characters: never in a setting shown to people. */
  test(text: string): boolean {
    for (const ch of text) {
      const c = ch.codePointAt(0) ?? 0;
      if (
        c <= 0x1f ||
        (c >= 0x7f && c <= 0x9f) ||
        (c >= 0x200b && c <= 0x200f) ||
        (c >= 0x2028 && c <= 0x202e) ||
        (c >= 0x2060 && c <= 0x206f) ||
        c === 0xfeff
      ) {
        return true;
      }
    }
    return false;
  },
};

function httpsUrl(value: string): URL | undefined {
  try {
    const url = new URL(value);
    if (url.protocol !== "https:" || url.username !== "" || url.password !== "") return undefined;
    return url;
  } catch {
    return undefined;
  }
}

/**
 * An origin a page's security headers may name for its images (as the
 * public pages' own check, pages.ts): `https://` and a host name of letters,
 * digits, dots and hyphens, with an optional port. No IPv6 literal, no
 * user name, nothing else (S-399).
 */
const TILE_ORIGIN =
  /^https:\/\/[a-z0-9]([a-z0-9-]*[a-z0-9])?(\.[a-z0-9]([a-z0-9-]*[a-z0-9])?)*(:[0-9]{1,5})?$/;

/**
 * Whether a template's placeholders are in its path (after the origin and
 * its "/"), and its origin is one a page may load images from (S-399).
 */
function tileOriginFits(template: string): boolean {
  const url = httpsUrl(template.replace(/\{[zxy]\}/g, "0"));
  if (url === undefined || !TILE_ORIGIN.test(url.origin)) return false;
  // As written: no default port or capitals the URL parser would tidy away.
  if (!template.startsWith(`${url.origin}/`)) return false;
  const first = template.search(/\{[zxy]\}/);
  return first > url.origin.length;
}

/** The tile host's origin (`https://host[:port]`) of a checked template. */
export function tileOrigin(tiles: MapTiles): string {
  // The placeholders replaced first: braces aren't allowed in a host.
  return new URL(tiles.template.replace(/\{[zxy]\}/g, "0")).origin;
}

/** The address of one tile. */
export function tileUrl(tiles: MapTiles, z: number, x: number, y: number): string {
  return tiles.template
    .replace("{z}", String(z))
    .replace("{x}", String(x))
    .replace("{y}", String(y));
}

/** Checks a tile provider (untrusted); `null` (no maps) is checked by the caller. */
export function checkMapTiles(
  value: unknown,
  path: (string | number)[],
  issues: Issue[],
  /**
   * The S-399 origin rule (placeholders in the path, an origin a page may
   * name). Off only where stored System settings are read, so a template
   * saved before the rule never makes the whole settings row unreadable;
   * the public pages check it again (`validateMapTiles`) and draw no map.
   */
  strict = true,
) {
  const before = issues.length;
  if (!isPlainObject(value)) {
    issues.push(
      issue(path, "not_an_object", "A map provider is { template, attribution, maxZoom }."),
    );
    return undefined;
  }
  for (const key of Object.keys(value)) {
    if (!["template", "attribution", "attributionUrl", "maxZoom"].includes(key)) {
      issues.push(issue([...path, key], "unknown_setting", "There is no such map setting."));
    }
  }
  const template = value.template;
  const placeholders =
    typeof template === "string"
      ? ["{z}", "{x}", "{y}"].every((p) => template.split(p).length === 2) &&
        template.replace(/\{[zxy]\}/g, "").search(/[{}]/) === -1
      : false;
  if (
    typeof template !== "string" ||
    template.length > 300 ||
    CONTROL.test(template) ||
    /\s/.test(template) ||
    !placeholders ||
    (strict
      ? !tileOriginFits(template)
      : httpsUrl(template.replace(/\{[zxy]\}/g, "0")) === undefined)
  ) {
    issues.push(
      issue(
        [...path, "template"],
        "invalid_template",
        "The tile address is an https address with {z}, {x} and {y} each once, such as https://tile.example.org/{z}/{x}/{y}.png.",
      ),
    );
  }
  const attribution = typeof value.attribution === "string" ? value.attribution.trim() : "";
  if (attribution === "" || attribution.length > 200 || CONTROL.test(attribution)) {
    issues.push(
      issue(
        [...path, "attribution"],
        "invalid_attribution",
        "The provider's credit is plain text, 1 to 200 characters.",
      ),
    );
  }
  const attributionUrl = value.attributionUrl;
  if (
    attributionUrl !== undefined &&
    (typeof attributionUrl !== "string" ||
      attributionUrl.length > 300 ||
      /\s/.test(attributionUrl) ||
      httpsUrl(attributionUrl) === undefined)
  ) {
    issues.push(
      issue([...path, "attributionUrl"], "invalid_url", "The credit's link is an https address."),
    );
  }
  const maxZoom = value.maxZoom;
  if (typeof maxZoom !== "number" || !Number.isInteger(maxZoom) || maxZoom < 1 || maxZoom > 22) {
    issues.push(
      issue([...path, "maxZoom"], "invalid_zoom", "The closest zoom is a whole number, 1 to 22."),
    );
  }
  if (issues.length > before) return undefined;
  return Object.freeze({
    template: template as string,
    attribution,
    ...(typeof attributionUrl === "string" ? { attributionUrl } : {}),
    maxZoom: maxZoom as number,
  });
}

/** Checks a stored provider (or `null`) on its own. Never throws. */
export function validateMapTiles(input: unknown): Validated<MapTiles | null> {
  if (input === null) return { ok: true, value: null };
  try {
    const issues: Issue[] = [];
    const tiles = checkMapTiles(input, [], issues);
    return tiles === undefined ? { ok: false, issues } : { ok: true, value: tiles };
  } catch {
    return { ok: false, issues: [issue([], "unreadable", "The map provider could not be read.")] };
  }
}

export interface MapPoint {
  readonly lat: number;
  readonly lng: number;
}

export interface MapLayout {
  readonly zoom: number;
  /** Each tile, with its place on the map in pixels (it may hang over the edge). */
  readonly tiles: readonly {
    readonly z: number;
    readonly x: number;
    readonly y: number;
    readonly left: number;
    readonly top: number;
  }[];
  /** Each point's place on the map, in the order given. */
  readonly points: readonly { readonly left: number; readonly top: number }[];
  /** The map's top left corner, in world pixels at its zoom (`worldPixel`). */
  readonly corner: { readonly x: number; readonly y: number };
}

/** A point in world pixels at zoom `z` (Web Mercator, 256-pixel tiles). */
export function worldPixel(point: MapPoint, z: number): { x: number; y: number } {
  const scale = TILE_SIZE * 2 ** z;
  const lat = (Math.max(-MAX_LATITUDE, Math.min(MAX_LATITUDE, point.lat)) * Math.PI) / 180;
  return {
    x: ((point.lng + 180) / 360) * scale,
    y: ((1 - Math.log(Math.tan(lat) + 1 / Math.cos(lat)) / Math.PI) / 2) * scale,
  };
}

export function isMapPoint(value: unknown): value is MapPoint {
  if (!isPlainObject(value)) return false;
  const { lat, lng } = value;
  return (
    typeof lat === "number" &&
    typeof lng === "number" &&
    Number.isFinite(lat) &&
    Number.isFinite(lng) &&
    Math.abs(lat) <= MAX_LATITUDE &&
    Math.abs(lng) <= 180
  );
}

/**
 * Lays 1 to `MAX_MAP_POINTS` points out on the map, or `undefined` for
 * none or too many. Longitudes are taken as given (a map doesn't cross the
 * antimeridian); the tile column wraps round the world, the row is never
 * past the top or bottom.
 */
export function mapLayout(points: readonly MapPoint[], maxZoom: number): MapLayout | undefined {
  if (points.length === 0 || points.length > MAX_MAP_POINTS || !points.every(isMapPoint)) {
    return undefined;
  }
  const top = Math.max(0, Math.min(MAP_MAX_ZOOM, Math.trunc(maxZoom)));
  let zoom = 0;
  for (let z = top; z >= 0; z--) {
    const px = points.map((p) => worldPixel(p, z));
    const xs = px.map((p) => p.x);
    const ys = px.map((p) => p.y);
    if (
      Math.max(...xs) - Math.min(...xs) <= MAP_WIDTH - 2 * MARGIN &&
      Math.max(...ys) - Math.min(...ys) <= MAP_HEIGHT - 2 * MARGIN
    ) {
      zoom = z;
      break;
    }
  }
  const px = points.map((p) => worldPixel(p, zoom));
  const xs = px.map((p) => p.x);
  const ys = px.map((p) => p.y);
  const world = TILE_SIZE * 2 ** zoom;
  const centreX = (Math.max(...xs) + Math.min(...xs)) / 2;
  // Kept inside the world vertically where the world is taller than the map.
  const centreY =
    world <= MAP_HEIGHT
      ? world / 2
      : Math.max(
          MAP_HEIGHT / 2,
          Math.min(world - MAP_HEIGHT / 2, (Math.max(...ys) + Math.min(...ys)) / 2),
        );
  const left = Math.round(centreX - MAP_WIDTH / 2);
  const topPx = Math.round(centreY - MAP_HEIGHT / 2);
  const count = 2 ** zoom;
  const tiles: { z: number; x: number; y: number; left: number; top: number }[] = [];
  for (let ty = Math.floor(topPx / TILE_SIZE); ty * TILE_SIZE < topPx + MAP_HEIGHT; ty++) {
    if (ty < 0 || ty >= count) continue;
    for (let tx = Math.floor(left / TILE_SIZE); tx * TILE_SIZE < left + MAP_WIDTH; tx++) {
      tiles.push({
        z: zoom,
        x: ((tx % count) + count) % count,
        y: ty,
        left: tx * TILE_SIZE - left,
        top: ty * TILE_SIZE - topPx,
      });
    }
  }
  return Object.freeze({
    zoom,
    tiles: Object.freeze(tiles.map((t) => Object.freeze(t))),
    points: Object.freeze(
      px.map((p) => Object.freeze({ left: Math.round(p.x - left), top: Math.round(p.y - topPx) })),
    ),
    corner: Object.freeze({ x: left, y: topPx }),
  });
}

// ---------------------------------------------------------------------------
// A tour's route line (T-214, D-1202): the points staff drew, as one line of
// text, "29.46000,-95.05000;29.46120,-95.05110", so it is kept, checked and
// versioned with the page's other settings.

/** The most points a route has. */
export const MAX_ROUTE_POINTS = 200;
/** How visitors go: which directions their map app is asked for. */
export const TOUR_WAYS = Object.freeze(["walking", "driving"] as const);
export type TourWay = (typeof TOUR_WAYS)[number];
export const isTourWay = (value: unknown): value is TourWay =>
  (TOUR_WAYS as readonly unknown[]).includes(value);

/** The points a route's text gives, `[]` for no text, or `undefined` when it isn't a route. */
export function routePoints(text: unknown): readonly MapPoint[] | undefined {
  if (typeof text !== "string" || text.length > MAX_ROUTE_POINTS * 24) return undefined;
  if (text === "") return [];
  const parts = text.split(";");
  if (parts.length > MAX_ROUTE_POINTS) return undefined;
  const points: MapPoint[] = [];
  for (const part of parts) {
    if (!/^-?\d{1,2}(?:\.\d{1,7})?,-?\d{1,3}(?:\.\d{1,7})?$/.test(part)) return undefined;
    const [lat, lng] = part.split(",").map(Number);
    const point = { lat, lng };
    if (!isMapPoint(point)) return undefined;
    points.push(point);
  }
  return points;
}

/** The text of a route, to about a yard. */
export function routeText(points: readonly MapPoint[]): string {
  return points.map((p) => `${p.lat.toFixed(5)},${p.lng.toFixed(5)}`).join(";");
}
