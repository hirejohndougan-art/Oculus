/**
 * The map a record's position is picked on (S-493b part 2, D-640): the pure
 * part. A view is a centre and a zoom on the provider's tiles (map-tiles.ts,
 * D-179); these functions say which tiles cover a map of a given size, where
 * a point falls on it, which point a click means, and the view after a move
 * or a zoom. No reading, no clock, no outside service.
 *
 * Its own entry point (`@oculus/core/map-picker`), loaded with the picker
 * only.
 */
import { TILE_SIZE, tileUrl, worldPixel, type MapPoint, type MapTiles } from "./map-tiles.js";

export { tileUrl, type MapPoint, type MapTiles };

/** What the picker shows: its middle and its zoom (a whole number, 0 and up). */
export interface MapView extends MapPoint {
  readonly zoom: number;
}

export interface MapSize {
  readonly width: number;
  readonly height: number;
}

/** A tile of the view, with its place on the map in pixels (it may hang over the edge). */
export interface ViewTile {
  readonly z: number;
  readonly x: number;
  readonly y: number;
  /** Its column before wrapping round the world: a map wider than the world shows a tile twice. */
  readonly column: number;
  readonly left: number;
  readonly top: number;
}

/** The whole world, where nothing better is known. */
export const WORLD_VIEW: MapView = Object.freeze({ lat: 20, lng: 0, zoom: 2 });
/** The closest the picker opens on a record's own point, and on a linked place. */
export const POINT_ZOOM = 16;
export const PLACE_ZOOM = 13;

const MAX_LATITUDE = 85;

function worldSize(zoom: number): number {
  return TILE_SIZE * 2 ** zoom;
}

/** The point at a world pixel: longitude brought into −180 to 180, latitude into the map's. */
function worldPoint(x: number, y: number, zoom: number): MapPoint {
  const world = worldSize(zoom);
  const turn = (((x / world) % 1) + 1) % 1;
  const lat = (Math.atan(Math.sinh(Math.PI * (1 - (2 * y) / world))) * 180) / Math.PI;
  return {
    lat: Math.max(-MAX_LATITUDE, Math.min(MAX_LATITUDE, lat)),
    lng: turn * 360 - 180,
  };
}

/** The view's top left corner in whole world pixels; never past the top or bottom of the world. */
function corner(view: MapView, size: MapSize): { left: number; top: number } {
  const middle = worldPixel(view, view.zoom);
  const world = worldSize(view.zoom);
  const y =
    world <= size.height
      ? world / 2
      : Math.max(size.height / 2, Math.min(world - size.height / 2, middle.y));
  return { left: Math.round(middle.x - size.width / 2), top: Math.round(y - size.height / 2) };
}

/** A view with a zoom the provider has. */
export function clampView(view: MapView, maxZoom: number): MapView {
  return { ...view, zoom: Math.max(0, Math.min(Math.trunc(maxZoom), Math.trunc(view.zoom))) };
}

/** The tiles that cover the map, and no others. */
export function viewTiles(view: MapView, size: MapSize): readonly ViewTile[] {
  const { left, top } = corner(view, size);
  const count = 2 ** view.zoom;
  const tiles: ViewTile[] = [];
  for (let ty = Math.floor(top / TILE_SIZE); ty * TILE_SIZE < top + size.height; ty++) {
    if (ty < 0 || ty >= count) continue;
    for (let tx = Math.floor(left / TILE_SIZE); tx * TILE_SIZE < left + size.width; tx++) {
      tiles.push({
        z: view.zoom,
        x: ((tx % count) + count) % count,
        y: ty,
        column: tx,
        left: tx * TILE_SIZE - left,
        top: ty * TILE_SIZE - top,
      });
    }
  }
  return tiles;
}

/** Where a point falls on the map, on the copy of the world nearest its middle. */
export function placeOnView(
  view: MapView,
  size: MapSize,
  point: MapPoint,
): { readonly left: number; readonly top: number } {
  const { left, top } = corner(view, size);
  const world = worldSize(view.zoom);
  const at = worldPixel(point, view.zoom);
  const turns = Math.round((left + size.width / 2 - at.x) / world);
  return { left: at.x + turns * world - left, top: at.y - top };
}

/** Whether a point is on the map as shown. */
export function isOnView(view: MapView, size: MapSize, point: MapPoint): boolean {
  const { left, top } = placeOnView(view, size, point);
  return left >= 0 && left <= size.width && top >= 0 && top <= size.height;
}

/**
 * The point a click at `left`, `top` means, written with no more decimals
 * than the zoom can tell apart (2 to 6), so a click on a map of a whole
 * country doesn't look like a surveyed position.
 */
export function pointOnView(view: MapView, size: MapSize, left: number, top: number): MapPoint {
  const from = corner(view, size);
  const point = worldPoint(from.left + left, from.top + top, view.zoom);
  const decimals = Math.max(2, Math.min(6, Math.ceil(-Math.log10(360 / worldSize(view.zoom)))));
  const written = (value: number) => Number(value.toFixed(decimals)) + 0;
  return { lat: written(point.lat), lng: written(point.lng) };
}

/** The view after its middle moves by `dx`, `dy` pixels (right and down). */
export function movedView(view: MapView, size: MapSize, dx: number, dy: number): MapView {
  const from = corner(view, size);
  const middle = worldPoint(
    from.left + size.width / 2 + dx,
    from.top + size.height / 2 + dy,
    view.zoom,
  );
  return { ...middle, zoom: view.zoom };
}

/** The view `by` zooms closer (or further, below 0), what is at `left`, `top` staying there. */
export function zoomedView(
  view: MapView,
  size: MapSize,
  by: number,
  maxZoom: number,
  at: { readonly left: number; readonly top: number } = {
    left: size.width / 2,
    top: size.height / 2,
  },
): MapView {
  const { zoom } = clampView({ ...view, zoom: view.zoom + by }, maxZoom);
  if (zoom === view.zoom) return view;
  const from = corner(view, size);
  const scale = 2 ** (zoom - view.zoom);
  const middle = worldPoint(
    (from.left + at.left) * scale - at.left + size.width / 2,
    (from.top + at.top) * scale - at.top + size.height / 2,
    zoom,
  );
  return { ...middle, zoom };
}

export { MAX_ROUTE_POINTS, routePoints, routeText } from "./tour-route.js";
