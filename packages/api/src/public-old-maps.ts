/**
 * An old map laid over today's, for visitors (Time Machine, T-215, D-1465):
 * the page of one map (`/records/:id?oldmap=<file>`) and the list of them
 * (`/places?view=oldmaps`). Loaded with `import()` when first asked for.
 *
 * What it may show: a map staff turned on (`public_old_maps`), on a picture
 * the item's own page shows (the caller passes that page's own view, so
 * holds, hidden scans, deeds, protocols and withdrawals decide here as there);
 * places public on the site, at positions their own pages give.
 *
 * The server draws everything a visitor needs: today's map with the old one's
 * outline (D-179's map), what it covers in words, and which public places are
 * on which part of the sheet. `/site/old-map.js` (packages/api/browser) puts a
 * moving map with a fade control in the outline's place where the browser can.
 */
import { readFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import {
  DEFAULT_MAP_TILES,
  MAP_HEIGHT,
  MAP_WIDTH,
  TILE_SIZE,
  mapLayout,
  tileOrigin,
  tileUrl,
  validateMapTiles,
  worldPixel,
  type MapTiles,
  type PublicOutput,
} from "@oculus/core";
import {
  SHEET_PARTS,
  groundBounds,
  groundOutline,
  groundSize,
  northSide,
  partOfSheet,
  resizedGeoreference,
  sameShape,
  type Georeference,
  type SheetPart,
} from "@oculus/core/old-maps";
import { readPublicMapTiles, readPublicSitePlaces, type Database } from "@oculus/db";
import { readPublicOldMaps, type PublicOldMap } from "@oculus/db/on-demand";
import { html, scriptAsset, type SafeHtml, type ScriptAsset } from "./pages.js";
import type { PublicImageService, PublicItemView } from "./public-api.js";
import type { BrowseEntry } from "./public-pages.js";
import type { PublicSite } from "./public-sites.js";
import { dateWords, pt } from "./public-words.js";
import { assetVersion } from "./static-cache.js";

/** The most places a map's page names. */
export const MAX_OLD_MAP_PLACES = 60;

/** The built script and its stylesheet (scripts/bundle-old-map.mjs), read once. */
interface OldMapAssets {
  readonly script: ScriptAsset;
  readonly scriptVersion: string;
  readonly css: string;
  readonly cssVersion: string;
}
let assets: OldMapAssets | null | undefined;

/** What the build made, or null where it hasn't run (the page is then the server's own drawing). */
export function oldMapAssets(): OldMapAssets | null {
  if (assets !== undefined) return assets;
  for (const folder of ["./old-map/", "../dist/old-map/"]) {
    try {
      const read = (name: string) =>
        readFileSync(fileURLToPath(new URL(`${folder}${name}`, import.meta.url)), "utf8");
      const code = read("old-map.browser.js");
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

/** The moving map's own look, after Leaflet's: the rest of the page is site.css's. */
const OWN_CSS = `.old-map-moving{height:min(70vh,40rem);min-height:20rem;width:100%;z-index:0}
.old-map-moving:focus-visible{outline:3px solid currentColor;outline-offset:2px}
.old-map-moving .leaflet-bar a{width:2.75rem;height:2.75rem;line-height:2.75rem;font-size:1.5rem;color:#1f2933;text-decoration:none}
.old-map-moving .leaflet-bar a.leaflet-disabled{color:#767676}
`;

/** A picture an old map can be laid from: its size as visitors get it. */
function pictureOf(view: PublicItemView, fileId: string) {
  const file = view.files.find((f) => f.id === fileId);
  return file?.image === undefined ? undefined : { url: file.url, image: file.image };
}

/** The old maps of a record its page may link to: those lined up with the picture as it is now. */
export async function oldMapsOf(
  db: Database,
  site: PublicSite,
  view: PublicItemView,
  options: { readonly timeLimitMs?: number },
): Promise<readonly PublicOldMap[]> {
  const found = await readPublicOldMaps(
    db,
    site.organizationId,
    site.siteId,
    view.recordId,
    options,
  );
  return found.filter((m) => {
    const image = pictureOf(view, m.fileId)?.image;
    return (
      image !== undefined &&
      m.georeference !== undefined &&
      sameShape(shownSize(image), m.georeference)
    );
  });
}

/** The picture's size as visitors see it: a turned one shown directly is the page's own drawing. */
function shownSize(image: PublicImageService): { width: number; height: number } {
  const box = image.drawn?.viewBox.split(" ").map(Number);
  const [, , width = 0, height = 0] = box ?? [];
  return width > 0 && height > 0 ? { width, height } : image;
}

const miles = (meters: number): string => String(Math.round((meters / 1609.344) * 10) / 10);
const km = (meters: number): string => String(Math.round(meters / 100) / 10);

/** Today's map with the old one's outline, drawn by the server; "" with no map provider. */
function stillMap(g: Georeference, tiles: MapTiles | null, label: string): SafeHtml | "" {
  if (tiles === null) return "";
  const b = groundBounds(g);
  const layout = mapLayout(
    [
      { lat: b.north, lng: b.west },
      { lat: b.south, lng: b.east },
    ],
    tiles.maxZoom,
  );
  if (layout === undefined) return "";
  return html`<svg
    class="map"
    viewBox="0 0 ${MAP_WIDTH} ${MAP_HEIGHT}"
    role="img"
    aria-label="${label}"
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
    ${g.maps.map((m) => {
      const corners = groundOutline(m)
        .map((p) => {
          const at = worldPixel(p, layout.zoom);
          return `${String(Math.round(at.x - layout.corner.x))},${String(Math.round(at.y - layout.corner.y))}`;
        })
        .join(" ");
      return html`<polygon class="old-map-outline" points="${corners}" />`;
    })}
  </svg>`;
}

const attributes = (pairs: Readonly<Record<string, string>>): SafeHtml =>
  html`${Object.entries(pairs).map(([name, value]) => html` ${name}="${value}"`)}`;

export interface OldMapDeps {
  readonly db: Database;
  readonly timeLimitMs?: number;
  /** Records as their own pages read them; one not public is left out. */
  readonly read: (site: PublicSite, ids: readonly string[]) => Promise<Map<string, PublicOutput>>;
  readonly entry: (site: PublicSite, id: string, output: PublicOutput) => BrowseEntry;
}

export function oldMapPages(deps: OldMapDeps) {
  const limit = deps.timeLimitMs === undefined ? {} : { timeLimitMs: deps.timeLimitMs };

  const tilesNow = async (): Promise<MapTiles | null> => {
    const stored = await readPublicMapTiles(deps.db, limit);
    if (!stored.set) return DEFAULT_MAP_TILES;
    const checked = validateMapTiles(stored.tiles);
    return checked.ok ? checked.value : null;
  };

  /** The public places on the sheet, by the part they are on, then by name. */
  const placesOn = async (site: PublicSite, g: Georeference) => {
    const on = (
      await readPublicSitePlaces(deps.db, site.organizationId, site.siteId, limit)
    ).flatMap((p) => {
      if (p.lat === undefined || p.lng === undefined || p.area === true) return [];
      const part = partOfSheet(g, { lat: p.lat, lng: p.lng });
      return part === undefined ? [] : [{ ...p, part }];
    });
    const some = on.slice(0, MAX_OLD_MAP_PLACES);
    const outputs = await deps.read(
      site,
      some.map((p) => p.id),
    );
    const byPart = new Map<
      SheetPart,
      { readonly id: string; readonly title: string; readonly approximate: boolean }[]
    >();
    for (const part of SHEET_PARTS) {
      const here = some.flatMap((p) => {
        const output = p.part === part ? outputs.get(p.id) : undefined;
        return output === undefined
          ? []
          : [
              {
                id: p.id,
                title: deps.entry(site, p.id, output).title,
                approximate: p.approximate === true,
              },
            ];
      });
      if (here.length > 0) byPart.set(part, here);
    }
    return { byPart, more: on.length > some.length };
  };

  /** One old map's page: its words, and its map's tiles' origin; undefined for no such map. */
  const mapPage = async (
    site: PublicSite,
    view: PublicItemView,
    fileId: string,
    language: string | undefined,
  ): Promise<
    | {
        readonly title: string;
        readonly body: SafeHtml;
        readonly imageOrigin?: string;
        readonly script: boolean;
      }
    | undefined
  > => {
    const say = (key: string, values?: Record<string, string | number>) =>
      pt(language, `public.oldmap.${key}`, values);
    const maps = await oldMapsOf(deps.db, site, view, limit);
    const stored = maps.find((m) => m.fileId === fileId)?.georeference;
    const picture = pictureOf(view, fileId);
    if (stored === undefined || picture === undefined) return undefined;
    const { image } = picture;
    const g = resizedGeoreference(stored, shownSize(image));
    const [tiles, places] = await Promise.all([tilesNow(), placesOn(site, g)]);
    const title = view.dublinCore.title?.[0] ?? pt(language, "public.embed.untitled");
    const date = (view.dublinCore.created ?? view.dublinCore.date)?.[0];
    const bounds = groundBounds(g);
    const { across, down } = groundSize(bounds);
    const size = say("size", {
      miles_across: miles(across),
      miles_down: miles(down),
      km_across: km(across),
      km_down: km(down),
    });
    const north = northSide(g);
    const built = oldMapAssets();
    // The moving map: only over today's, and never from a picture the page itself
    // draws turned or marked, whose stored file isn't what visitors are shown.
    const moving =
      tiles !== null && built !== null && image.drawn === undefined ? built : undefined;
    const facts =
      moving === undefined || tiles === null
        ? undefined
        : JSON.stringify({
            width: g.width,
            height: g.height,
            maps: g.maps,
            sizes: image.sizes.map((s) => [s.width, s.height]),
            tileWidth: image.tileWidth,
            scaleFactors: image.scaleFactors,
            tiles: { template: tiles.template, maxZoom: tiles.maxZoom },
            bounds: [
              [bounds.south, bounds.west],
              [bounds.north, bounds.east],
            ],
            words: {
              loading: say("loading"),
              ready: say("ready"),
              failed: say("failed"),
              percent: say("percent", { n: "{n}" }),
              zoom_in: say("zoom_in"),
              zoom_out: say("zoom_out"),
            },
          });
    const still = stillMap(g, tiles, say("still", { title }));
    const body = html`<article class="old-map-page">
      ${moving === undefined ? "" : html`<link rel="stylesheet" href="/site/old-map.css?v=${moving.cssVersion}" />`}
      <p class="item-kind">${say("kind")}</p>
      <h1>${title}</h1>
      <p class="muted">${date === undefined ? "" : html`${dateWords(date, language)} · `}${size}</p>
      ${
        still === ""
          ? html`<p>${say("no_tiles")}</p>`
          : html`<section
              class="page-map old-map"
              aria-label="${say("section")}"
              ${attributes(
                facts === undefined
                  ? {}
                  : {
                      "data-old-map": facts,
                      ...(image.direct === true
                        ? { "data-original": picture.url }
                        : { "data-zoom": image.service }),
                    },
              )}
            >
              <div
                data-moving
                hidden
                class="old-map-moving"
                role="application"
                aria-label="${say("moving", { title })}"
                aria-describedby="old-map-help"
              ></div>
              <div data-tools hidden class="old-map-tools">
                <p class="old-map-fade">
                  <label for="old-map-fade">${say("fade")}</label>
                  <span class="muted" aria-hidden="true">${say("today")}</span>
                  <input id="old-map-fade" type="range" min="0" max="100" step="5" value="75" />
                  <span class="muted" aria-hidden="true">${say("old")}</span>
                  <output for="old-map-fade"></output>
                </p>
                <p><button type="button" data-all>${say("whole")}</button></p>
                <p class="muted" id="old-map-help">${say("help")}</p>
              </div>
              <div data-still>
                ${still}
                <p class="muted">${say("outline")}</p>
              </div>
              <p role="status" class="muted"></p>
              ${
                tiles === null
                  ? ""
                  : html`<p class="muted map-credit">
                      ${pt(language, "public.map.credit")}
                      ${
                        tiles.attributionUrl === undefined
                          ? tiles.attribution
                          : html`<a href="${tiles.attributionUrl}">${tiles.attribution}</a>`
                      }
                    </p>`
              }
            </section>`
      }
      <section class="panel" aria-labelledby="old-map-covers">
        <h2 id="old-map-covers">${say("covers")}</h2>
        <p>${size}</p>
        ${north === undefined ? "" : html`<p>${say(`north_${north}`)}</p>`}
        ${
          places.byPart.size === 0
            ? html`<p>${say("no_places")}</p>`
            : html`<h3>${say("places")}</h3>
                <dl class="old-map-places">
                  ${[...places.byPart].map(
                    ([part, here]) =>
                      html`<dt>${say(`part_${part}`)}</dt>
                        <dd>
                          <ul>
                            ${here.map(
                              (p) =>
                                html`<li>
                                  <a href="/records/${p.id}">${p.title}</a>${
                                    p.approximate
                                      ? html` <span class="muted"
                                          >${pt(language, "public.map.approximate")}</span
                                        >`
                                      : ""
                                  }
                                </li>`,
                            )}
                          </ul>
                        </dd>`,
                  )}
                </dl>
                ${places.more ? html`<p class="muted">${say("places_some", { count: MAX_OLD_MAP_PLACES })}</p>` : ""}`
        }
        <p class="muted">${say("care")}</p>
      </section>
      <p><a href="/records/${view.recordId}">${say("by_itself")}</a></p>
      <p><a href="/places?view=oldmaps">${say("all")}</a></p>
      ${moving === undefined ? "" : html`<script src="/site/old-map.js?v=${moving.scriptVersion}" defer></script>`}
    </article>`;
    return {
      title,
      body,
      script: moving !== undefined,
      ...(tiles === null || still === "" ? {} : { imageOrigin: tileOrigin(tiles) }),
    };
  };

  /** Whether a site shows any old map (the places page offers them then). */
  const any = async (site: PublicSite): Promise<boolean> =>
    (await readPublicOldMaps(deps.db, site.organizationId, site.siteId, undefined, limit)).length >
    0;

  /** The list of a site's old maps, by title. */
  const list = async (site: PublicSite, language: string | undefined): Promise<SafeHtml> => {
    const maps = await readPublicOldMaps(
      deps.db,
      site.organizationId,
      site.siteId,
      undefined,
      limit,
    );
    const wanted = [...new Set(maps.flatMap((m) => [m.assetId, ...(m.itemId ? [m.itemId] : [])]))];
    const outputs = new Map<string, PublicOutput>();
    for (let at = 0; at < wanted.length; at += 100) {
      for (const [id, o] of await deps.read(site, wanted.slice(at, at + 100))) outputs.set(id, o);
    }
    const seen = new Map<string, number>();
    const cards = maps.flatMap((m) => {
      // The scan itself must be readable: its deed or restriction may hold it back.
      if (!outputs.has(m.assetId)) return [];
      const id = m.itemId !== undefined && outputs.has(m.itemId) ? m.itemId : m.assetId;
      const output = outputs.get(id);
      if (output === undefined) return [];
      const n = (seen.get(id) ?? 0) + 1;
      seen.set(id, n);
      return [{ ...m, id, n, entry: deps.entry(site, id, output) }];
    });
    if (cards.length === 0) return html`<p>${pt(language, "public.oldmap.none")}</p>`;
    return html`<ul class="home-cards">
      ${cards.map(
        (c) =>
          html`<li>
            <a href="/records/${c.id}?oldmap=${c.fileId}">
              <img
                class="home-card-picture"
                src="/site/images/${c.assetId}/${c.fileId}?size=card"
                alt=""
                loading="lazy"
              />
              <span class="home-card-title"
                >${c.entry.title}${(seen.get(c.id) ?? 0) > 1 ? ` (${String(c.n)})` : ""}</span
              >
              ${c.entry.date === undefined ? "" : html`<span class="muted">${dateWords(c.entry.date, language)}</span>`}
            </a>
          </li>`,
      )}
    </ul>`;
  };

  return { mapPage, any, list };
}

/** The link an item's page gives to each of its old maps. */
export function oldMapLinksHtml(
  recordId: string,
  maps: readonly PublicOldMap[],
  language: string | undefined,
): SafeHtml | "" {
  if (maps.length === 0) return "";
  return html`<p class="old-map-link">
    ${maps.map(
      (m, n) =>
        html`<a href="/records/${recordId}?oldmap=${m.fileId}"
          >${
            maps.length === 1
              ? pt(language, "public.oldmap.see")
              : pt(language, "public.oldmap.see_n", { n: n + 1 })
          }</a
        > `,
    )}
  </p>`;
}
