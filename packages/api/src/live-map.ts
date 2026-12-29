/**
 * A public map that moves (S-3120, D-1490): what the server adds round one of
 * its own drawings (D-179) so `/site/live-map.js` (packages/api/browser) can
 * put a map visitors drag and zoom in its place. Without scripts, or where the
 * build made none, the drawing and its list stay as they were.
 *
 * The script is told nothing the page doesn't already show: it reads the pins
 * from the page's own list or drawing (`livePoint`), whose positions came from
 * the public readers, and where a pin leads from its own link.
 */
import { readFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import type { MapTiles } from "@oculus/core";
import { html, scriptAsset, type SafeHtml, type ScriptAsset } from "./pages.js";
import { pt } from "./public-words.js";
import { assetVersion } from "./static-cache.js";

interface LiveMapAssets {
  readonly script: ScriptAsset;
  readonly scriptVersion: string;
  readonly css: string;
  readonly cssVersion: string;
}
let assets: LiveMapAssets | null | undefined;

/** The moving map's own look, after Leaflet's; its colors are site.css's. */
const OWN_CSS = `.live-map{height:min(60vh,32rem);min-height:20rem;width:100%;z-index:0}
.full-map .live-map{height:calc(100vh - 12rem);min-height:24rem}
.live-map.leaflet-container{font:inherit}
.live-map:focus-visible{outline:3px solid currentColor;outline-offset:2px}
.live-map .leaflet-bar a{width:2.75rem;height:2.75rem;line-height:2.75rem;font-size:1.5rem;color:#1f2933;text-decoration:none}
.live-map .leaflet-bar a.leaflet-disabled{color:#767676}
[data-live-on] svg.map{display:none}
.live-pin{box-sizing:border-box;border-radius:50%;display:flex;align-items:center;justify-content:center;font-weight:700;cursor:pointer;box-shadow:0 1px 4px rgba(0,0,0,.5)}
.live-pin:focus-visible{outline:3px solid #1f2933;outline-offset:2px}
.live-map .leaflet-popup-content{margin:1rem;max-height:21rem;overflow:auto}
.live-map .leaflet-popup-content p{margin:0 0 .5rem}
.live-map .leaflet-container a.leaflet-popup-close-button,.live-map a.leaflet-popup-close-button{width:2.75rem;height:2.75rem;line-height:2.75rem;font-size:1.5rem;color:#1f2933}
.live-popup-title{font-weight:700;padding-right:2rem}
.live-popup .home-cards{display:flex;gap:.5rem;overflow-x:auto;padding-bottom:.5rem}
.live-popup .home-cards li{flex:0 0 9rem}
.live-popup-list{margin:0;padding:0 2rem 0 0;list-style:none}
.live-popup-list li{margin:0 0 .5rem}
.live-popup-cards{padding-top:1.75rem}
.live-popup button{font:inherit;min-height:2.75rem;padding:.25rem .75rem}
.live-me{box-sizing:border-box;border-radius:50%;background:#1a73e8;border:3px solid #fff;box-shadow:0 1px 4px rgba(0,0,0,.5);pointer-events:none}
.live-tools{display:flex;flex-wrap:wrap;gap:.5rem 1rem;align-items:center;margin:.5rem 0}
.live-tools label{display:inline-flex;align-items:center;gap:.4rem;min-height:2.75rem}
.live-tools input[type=search],.live-tools button{font:inherit;min-height:2.75rem;padding:.25rem .75rem;box-sizing:border-box}
.live-frame:fullscreen{background:#fff;color:#1f2933;padding:.5rem;box-sizing:border-box;display:flex;flex-direction:column}
.live-frame:fullscreen .live-map{flex:1;height:auto;min-height:0}
@media (max-width:40rem){.full-map .live-map{height:70vh;min-height:20rem}.live-tools input[type=search]{width:100%}.live-tools label:has([type=search]){flex:1 0 100%;flex-wrap:wrap}}
@media print{.live-tools{display:none}}
`;

/** What the build made (scripts/bundle-old-map.mjs), read once, or null where it hasn't run. */
export function liveMapAssets(): LiveMapAssets | null {
  if (assets !== undefined) return assets;
  for (const folder of ["./old-map/", "../dist/old-map/"]) {
    try {
      const read = (name: string) =>
        readFileSync(fileURLToPath(new URL(`${folder}${name}`, import.meta.url)), "utf8");
      const code = read("live-map.browser.js");
      const css = `${read("old-map.css")}\n${OWN_CSS}`;
      assets = {
        script: scriptAsset(code, { bundle: true }),
        scriptVersion: assetVersion(code),
        css,
        cssVersion: assetVersion(css),
      };
      return assets;
    } catch {
      // The next place, or none.
    }
  }
  assets = null;
  return assets;
}

/** The attributes that make an element of a page a pin of its moving map. */
export function livePoint(
  at: { readonly lat: number; readonly lng: number },
  what: {
    readonly id?: string;
    readonly kind?: "place" | "item";
    readonly approximate?: boolean;
    readonly here?: boolean;
    /** A tour's stop: its number, shown on its pin, which is never drawn as one with another. */
    readonly number?: number;
  } = {},
): SafeHtml {
  const pairs = {
    "data-at": `${String(at.lat)},${String(at.lng)}`,
    ...(what.id === undefined ? {} : { "data-id": what.id }),
    ...(what.kind === undefined ? {} : { "data-kind": what.kind }),
    ...(what.approximate === true ? { "data-approximate": "" } : {}),
    ...(what.number === undefined ? {} : { "data-number": String(what.number) }),
    ...(what.here === true ? { "data-here-pin": "" } : {}),
  };
  return html`${Object.entries(pairs).map(([name, value]) => html`${name}="${value}" `)}`;
}

/** The words the script says. */
const WORDS = [
  "zoom_in",
  "zoom_out",
  "close",
  "loading",
  "failed",
  "full",
  "full_off",
  "one",
  "me",
] as const;

/** A public record on a map whose list doesn't name them all (a records map's, S-3121). */
export interface LiveRecord {
  readonly id: string;
  readonly lat: number;
  readonly lng: number;
  readonly approximate?: boolean;
  /** Its public title, where the page read it. */
  readonly title?: string;
}
/** The most of them a page carries; with more its map stays the server's drawing. */
export const MAX_LIVE_RECORDS = 2_000;

/**
 * A map's section: `intro`, the moving map's place with its tools, then
 * `still`, the server's own drawing with its list. Just the two without a map
 * provider or a built script.
 */
export function liveMapHtml(
  intro: SafeHtml | "",
  still: SafeHtml | "",
  options: {
    readonly tiles: MapTiles | null;
    /** The section's class: "place-map", "year-map" or "full-map". */
    readonly kind: string;
    readonly label: string;
    readonly language?: string;
    /** What its IDs start with, where a page may have several. */
    readonly id?: string;
    /** The closest it starts, for a map of one place. */
    readonly zoom?: number;
    /** Whether the site has its full map, which a smaller one links to and asks what is at a pin. */
    readonly fullMap?: boolean;
    /** The full map's own tools: find, and the kinds when it has both. */
    readonly tools?: { readonly kinds: boolean };
    /** Its pins, when the list isn't them (S-3121). */
    readonly records?: readonly LiveRecord[];
    /** A tour's line, corner by corner. */
    readonly route?: readonly { readonly lat: number; readonly lng: number }[];
    /** The section's other attributes. */
    readonly attributes?: Readonly<Record<string, string>>;
  },
): SafeHtml {
  const { tiles, language, tools } = options;
  const say = (key: string, values?: Record<string, string | number>) =>
    pt(language, `public.fullmap.${key}`, values);
  const link =
    options.fullMap === true ? html`<p><a href="/map" data-live-from>${say("open")}</a></p>` : "";
  const more = html`${Object.entries(options.attributes ?? {}).map(([name, value]) => html`${name}="${value}" `)}`;
  const tooMany = (options.records?.length ?? 0) > MAX_LIVE_RECORDS;
  const built = tiles === null || tooMany ? null : liveMapAssets();
  if (tiles === null || built === null) {
    return html`<section class="page-map ${options.kind}" aria-label="${options.label}" ${more}>
      ${intro} ${still} ${link}
    </section>`;
  }
  const facts = JSON.stringify({
    template: tiles.template,
    maxZoom: tiles.maxZoom,
    ...(options.zoom === undefined ? {} : { zoom: options.zoom }),
    ...(options.records === undefined
      ? {}
      : {
          records: options.records.map((r) => [
            r.lat,
            r.lng,
            r.id,
            r.approximate === true ? 1 : 0,
            ...(r.title === undefined ? [] : [r.title]),
          ]),
          approximate: pt(language, "public.map.approximate"),
        }),
    ...(options.route === undefined || options.route.length < 2
      ? {}
      : { route: options.route.map((p) => [p.lat, p.lng]) }),
    words: {
      ...Object.fromEntries(WORDS.map((key) => [key, say(key)])),
      ...Object.fromEntries(
        ["shown", "cluster", "cluster_same", "more_here"].map((key) => [
          key,
          say(key, { n: "{n}" }),
        ]),
      ),
    },
  });
  const help = `${options.id ?? options.kind}-help`;
  return html`<section
    class="page-map ${options.kind}"
    aria-label="${options.label}"
    data-live-map="${facts}"
    ${more}
  >
    <link rel="stylesheet" href="/site/live-map.css?v=${built.cssVersion}" />
    ${intro}
    <div class="live-frame" data-live-frame hidden>
      ${
        tools === undefined
          ? ""
          : html`<form class="live-tools" role="search" action="/map" data-live-from>
              <label>${say("find")} <input type="search" maxlength="200" data-live-find /></label>
              ${
                tools.kinds
                  ? html`<span role="group" aria-label="${say("kinds")}">
                      <label
                        ><input
                          type="checkbox"
                          value="place"
                          checked
                          data-live-kind
                        />${say("places")}</label
                      >
                      <label
                        ><input
                          type="checkbox"
                          value="item"
                          checked
                          data-live-kind
                        />${say("items")}</label
                      >
                    </span>`
                  : ""
              }
              <span role="status" class="muted" data-live-shown></span>
            </form>`
      }
      <div
        class="live-map"
        data-live-place
        role="application"
        aria-label="${options.label}"
        aria-describedby="${help}"
      ></div>
      <p class="live-tools">
        <button type="button" data-live-whole>${say("whole")}</button>
        <button type="button" data-live-full hidden>${say("full")}</button>
      </p>
      <p class="muted" id="${help}">${say("help")}</p>
    </div>
    ${still} ${link}
    <script src="/site/live-map.js?v=${built.scriptVersion}" defer></script>
  </section>`;
}
