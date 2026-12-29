/**
 * A walking or driving tour (Time Machine, T-214, D-1202): a "Map of places"
 * whose places are stops. The server draws the numbered stops and the route
 * line staff drew (D-179's map); nothing is drawn between stops they left
 * unconnected. Each stop links to directions in the visitor's own map app.
 *
 * "Show where I am" is added by /site/tour.js only where the browser can
 * tell, asks only when it is pressed, and works out everything on the phone:
 * the script sends nothing. Without it the tour is the map, the list and the
 * directions. Loaded with `import()` only when a page has a tour.
 */
import {
  MAP_HEIGHT,
  MAP_WIDTH,
  TILE_SIZE,
  mapLayout,
  routePoints,
  tileUrl,
  worldPixel,
  type MapPoint,
  type TourWay,
} from "@oculus/core";
import { liveMapHtml, livePoint } from "./live-map.js";
import { html, type SafeHtml } from "./pages.js";
import type { PageMap } from "./public-pages.js";
import { distanceWords, metersBetween } from "./public-places.js";
import { pt } from "./public-words.js";

/** Directions to a point, in the map app of the visitor's phone or a browser. */
export function directionsUrl(to: MapPoint, by: TourWay): string {
  return `https://www.google.com/maps/dir/?api=1&destination=${to.lat.toFixed(6)}%2C${to.lng.toFixed(6)}&travelmode=${by}`;
}

export function tourHtml(
  block: {
    readonly heading?: string;
    readonly tour: { readonly by: TourWay; readonly route?: string };
  },
  shown: readonly { readonly id: string; readonly title: string }[],
  map: PageMap,
  options: { readonly index: number; readonly language?: string; readonly script: string },
): SafeHtml {
  const { language } = options;
  const say = (key: string, values?: Record<string, string | number>) => pt(language, key, values);
  const { by } = block.tour;
  const id = `page-map-${String(options.index + 1)}`;
  const stops = shown.map((e, n) => ({ ...e, number: n + 1, point: map.points.get(e.id) }));
  const pinned = stops.flatMap((s) => (s.point === undefined ? [] : [{ ...s, point: s.point }]));
  const line = routePoints(block.tour.route ?? "") ?? [];
  // The whole route shows: its corners count as points of the map.
  const lats = line.map((p) => p.lat);
  const lngs = line.map((p) => p.lng);
  const corners =
    line.length < 2
      ? []
      : [
          { lat: Math.min(...lats), lng: Math.min(...lngs) },
          { lat: Math.max(...lats), lng: Math.max(...lngs) },
        ];
  const { tiles } = map;
  const layout =
    tiles === null || pinned.length === 0
      ? undefined
      : mapLayout([...pinned.map((p) => p.point), ...corners], Math.min(18, tiles.maxZoom));
  const drawn =
    layout === undefined
      ? ""
      : line
          .map((p) => {
            const at = worldPixel(p, layout.zoom);
            return `${String(Math.round(at.x - layout.corner.x))},${String(Math.round(at.y - layout.corner.y))}`;
          })
          .join(" ");
  const length = line.slice(1).reduce((sum, p, i) => sum + metersBetween(line[i] ?? p, p), 0);
  const facts = [
    say(`public.tour.${by}`),
    say("public.tour.stops", { count: stops.length }),
    ...(length === 0 ? [] : [distanceWords(length, { approximate: true }, language)]),
  ].join(" · ");
  const picture =
    layout === undefined || tiles === null
      ? ""
      : html`<svg
          class="map"
          viewBox="0 0 ${MAP_WIDTH} ${MAP_HEIGHT}"
          role="group"
          aria-labelledby="${id}"
          data-map-zoom="${layout.zoom}"
          data-map-left="${layout.corner.x}"
          data-map-top="${layout.corner.y}"
        >
          ${layout.tiles.map(
            (t) =>
              html`<image
                href="${tileUrl(tiles, t.z, t.x, t.y)}"
                x="${t.left}"
                y="${t.top}"
                width="${TILE_SIZE}"
                height="${TILE_SIZE}"
              />`,
          )}
          ${line.length < 2 ? "" : html`<polyline class="route-edge" points="${drawn}" /><polyline class="route" points="${drawn}" />`}
          ${pinned.map((p, n) => {
            const at = layout.points[n];
            if (at === undefined) return "";
            const named = say("public.tour.stop", { number: p.number, title: p.title });
            const label =
              p.point.approximate === true
                ? say("public.map.approximate_named", { title: named })
                : named;
            return html`<a href="#${id}-stop-${p.number}"
              ><title>${label}</title
              ><circle
                class="${p.point.approximate === true ? "pin pin-approximate" : "pin"}"
                cx="${at.left}"
                cy="${at.top}"
                r="13"
              /><text
                class="${p.point.approximate === true ? "pin-count pin-count-dark" : "pin-count"}"
                x="${at.left}"
                y="${at.top + 4}"
                text-anchor="middle"
                >${p.number}</text
              ></a
            >`;
          })}
        </svg>`;
  const heading = block.heading ?? say("public.tour.heading");
  const intro = html`<h2 id="${id}">${heading}</h2>
    <p class="muted">${facts}</p>`;
  const still = html`${picture}
    ${
      pinned.length === 0
        ? ""
        : html`<div class="tour-me" data-tour-me hidden>
            <button type="button">${say("public.tour.show_me")}</button>
            <p class="muted">${say("public.tour.private")}</p>
            <p aria-live="polite"></p>
          </div>`
    }
    <ol class="tour-stops">
      ${stops.map(
        (s) =>
          html`<li
            id="${id}-stop-${s.number}"
            ${s.point === undefined ? "" : html`data-lat="${s.point.lat}" data-lng="${s.point.lng}"`}
            ${s.point === undefined ? "" : livePoint(s.point, { number: s.number, approximate: s.point.approximate === true })}
          >
            <a href="/records/${s.id}">${s.title}</a>
            ${
              s.point === undefined
                ? html`<span class="muted">${say("public.yearmap.no_position")}</span>`
                : html`${
                      s.point.approximate === true
                        ? html`<span class="muted">${say("public.map.approximate")}</span>`
                        : ""
                    }
                    <a
                      class="tour-directions"
                      href="${directionsUrl(s.point, by)}"
                      aria-label="${say("public.tour.directions_to", { title: s.title })}"
                      >${say("public.tour.directions")}</a
                    >`
            }
          </li>`,
      )}
    </ol>
    ${
      picture === "" || tiles === null
        ? ""
        : html`<p class="muted map-credit">
            ${say("public.map.credit")}
            ${
              tiles.attributionUrl === undefined
                ? tiles.attribution
                : html`<a href="${tiles.attributionUrl}">${tiles.attribution}</a>`
            }
          </p>`
    }
    <script src="/site/tour.js?v=${options.script}"></script>`;
  return liveMapHtml(intro, still, {
    tiles: picture === "" ? null : tiles,
    kind: "page-tour",
    label: heading,
    id,
    route: line,
    attributes: {
      "data-tour": by,
      "data-found": say("public.tour.found", { distance: "{distance}", stop: "{stop}" }),
      "data-off": say("public.tour.off"),
      "data-refused": say("public.tour.refused"),
      "data-looking": say("public.tour.looking"),
      "data-stop": say("public.tour.hide_me"),
      "data-short": say("public.place.distance_short", { feet: "{feet}", meters: "{meters}" }),
      "data-long": say("public.place.distance_long", { miles: "{miles}", km: "{km}" }),
    },
    ...(language === undefined ? {} : { language }),
  });
}
