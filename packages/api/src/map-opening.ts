/**
 * Where a map visitors move opens (S-3380): on most of its pins, not on all of
 * them. One pin in Australia would otherwise open a town's map on the whole
 * world, with the town a single dot. No reading and no Leaflet: bundled into
 * `/site/live-map.js` (packages/api/browser/live-map.js).
 *
 * The middle is the median pin's, which a few far ones can't move. What counts
 * as far is measured against the pins themselves: more than ten times the
 * middle distance from there. So a town's map keeps to the town and what is
 * round it, and a map whose pins are spread over a country still shows them all.
 */

/** With fewer pins than this there is no "most": all of them are shown. */
export const FEWEST_FOR_MOST = 5;
const TIMES_THE_MIDDLE = 10;
/** Never closer in than this round the middle, however tight the pins are. */
const LEAST_KM = 10;
const KM_A_DEGREE = 111.2;

const median = (values: readonly number[]): number => {
  const sorted = [...values].sort((a, b) => a - b);
  const half = sorted.length >> 1;
  const upper = sorted[half] ?? 0;
  return sorted.length % 2 === 1 ? upper : (upper + (sorted[half - 1] ?? upper)) / 2;
};

/** The points the map opens on: at least half of them, in their own order. */
export function mostOf<T extends { readonly at: { readonly lat: number; readonly lng: number } }>(
  points: readonly T[],
): readonly T[] {
  if (points.length < FEWEST_FOR_MOST) return points;
  const lat = median(points.map((p) => p.at.lat));
  const lng = median(points.map((p) => p.at.lng));
  const narrower = Math.cos((lat * Math.PI) / 180);
  const away = points.map(
    (p) => KM_A_DEGREE * Math.hypot(p.at.lat - lat, (p.at.lng - lng) * narrower),
  );
  const reach = Math.max(LEAST_KM, TIMES_THE_MIDDLE * median(away));
  return points.filter((_, n) => (away[n] ?? 0) <= reach);
}
