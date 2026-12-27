/**
 * A tour's route line (T-214, D-1202): the points staff drew, as one line of
 * text, "29.46000,-95.05000;29.46120,-95.05110", so it is kept, checked and
 * versioned with the page's other settings. Runs in a browser and in Node.
 */
import { isMapPoint, type MapPoint } from "./map-tiles.js";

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
