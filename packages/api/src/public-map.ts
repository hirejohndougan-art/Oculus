/**
 * The site's full map (S-3120, D-1490; John, 2026-12-29: "the map needs a full
 * page under explore"): `/map`, every public place with a position and every
 * public item with one of its own, on a map visitors zoom, drag and search,
 * with the same things listed under it; and `/map?at=<record>`, what is at one
 * of them, which a pin opens in its bubble and a browser without scripts as a
 * page. Loaded with `import()` when first asked for.
 *
 * What it may show is public-places.ts's rule: positions as the public
 * readers give them, titles and dates from public output, and a record at a
 * place only when its own public output links to that place. An item placed by
 * its link alone has no pin of its own: it is found at its place's.
 */
import { tileOrigin } from "@oculus/core";
import { clustersForMap } from "@oculus/core/map-points";
import { readPublicSitePlaces } from "@oculus/db";
import type { PublicOutput } from "@oculus/core";
import { liveMapHtml, livePoint } from "./live-map.js";
import { html, type SafeHtml } from "./pages.js";
import {
  MAX_PLACE_READS,
  historyLine,
  isAgent,
  linksOf,
  pinsHtml,
  type Pin,
  type PlaceDeps,
  type placePages,
} from "./public-places.js";
import type { PublicSite } from "./public-sites.js";
import { pt } from "./public-words.js";

/** The most places, and the most items with a position of their own, the map shows. */
export const MAX_FULL_MAP = 1_000;
/** The most pictures shown at one pin; its own page has the rest. */
export const MAX_AT_PIN = 12;
/** The most records asked about at once by a group of pins (S-3121). */
export const MAX_HERE = 12;

export interface MapPage {
  readonly body: SafeHtml;
  readonly imageOrigin?: string;
}

export function fullMapPages(deps: PlaceDeps, places: ReturnType<typeof placePages>) {
  const limit = deps.timeLimitMs === undefined ? {} : { timeLimitMs: deps.timeLimitMs };

  const outputsOf = async (site: PublicSite, ids: readonly string[]) => {
    const outputs = new Map<string, PublicOutput>();
    for (let at = 0; at < ids.length; at += 100) {
      for (const [id, o] of await deps.read(site, ids.slice(at, at + 100))) outputs.set(id, o);
    }
    return outputs;
  };

  /** The places with a position, and the items with one of their own. */
  const pinned = async (site: PublicSite) => {
    const stored = await readPublicSitePlaces(deps.db, site.organizationId, site.siteId, limit);
    const known = new Set(stored.map((p) => p.id));
    const own = (await places.pointsOf(site)).filter(
      (p) => p.placeId === undefined && !known.has(p.id),
    );
    return {
      places: stored.flatMap((p) =>
        p.lat === undefined || p.lng === undefined
          ? []
          : [
              {
                id: p.id,
                lat: p.lat,
                lng: p.lng,
                kind: "place" as const,
                approximate: p.approximate === true,
              },
            ],
      ),
      items: own.map((p) => ({
        id: p.id,
        lat: p.lat,
        lng: p.lng,
        kind: "item" as const,
        approximate: p.approximate === true || p.precision === "blurred",
      })),
    };
  };

  /** The whole map with its list. `byYear`: the way to the places by year. */
  const map = async (site: PublicSite, language: string | undefined): Promise<MapPage> => {
    const say = (key: string, values?: Record<string, string | number>) =>
      pt(language, `public.fullmap.${key}`, values);
    const found = await pinned(site);
    const asked = [...found.places.slice(0, MAX_FULL_MAP), ...found.items.slice(0, MAX_FULL_MAP)];
    const cut = asked.length < found.places.length + found.items.length;
    const outputs = await outputsOf(
      site,
      asked.map((p) => p.id),
    );
    const all = asked
      .flatMap((p) => {
        const output = outputs.get(p.id);
        return output === undefined
          ? []
          : [
              {
                ...p,
                title: deps.entry(site, p.id, output).title,
                history: historyLine(output.placeHistory, language),
              },
            ];
      })
      .sort((a, b) => a.title.localeCompare(b.title, "en") || (a.id < b.id ? -1 : 1));
    if (all.length === 0) return { body: html`<p>${say("none")}</p>` };
    const tiles = await places.tilesNow();
    const byId = new Map(all.map((p) => [p.id, p]));
    const view = clustersForMap(
      all.map((p) => ({
        recordId: p.id,
        title: p.title,
        typeKey: "",
        lat: p.lat,
        lng: p.lng,
        precision: "exact" as const,
      })),
      Math.min(17, tiles?.maxZoom ?? 0),
    );
    const pins: Pin[] = (view?.clusters ?? []).map((c) => {
      const only = c.count === 1 ? byId.get(c.recordIds[0] ?? "") : undefined;
      return only === undefined
        ? {
            lat: c.lat,
            lng: c.lng,
            title: say("cluster_still", { count: c.count }),
            href: "#full-map-list",
            count: c.count,
          }
        : {
            lat: c.lat,
            lng: c.lng,
            title: only.title,
            href: `/map?at=${only.id}`,
            approximate: only.approximate,
          };
    });
    const list = (kind: "place" | "item", words: string) => {
      const of = all.filter((p) => p.kind === kind);
      return of.length === 0
        ? ""
        : html`<h2>${words}</h2>
            <ul class="map-places">
              ${of.map((p) => {
                const notes = [
                  p.history,
                  p.approximate ? pt(language, "public.map.approximate") : "",
                ].filter((n) => n !== "");
                return html`<li ${livePoint(p, { id: p.id, kind, approximate: p.approximate })}>
                  <a href="/records/${p.id}">${p.title}</a>${
                    notes.length === 0 ? "" : html` <span class="muted">${notes.join(" · ")}</span>`
                  }
                </li>`;
              })}
            </ul>`;
    };
    const kinds = new Set(all.map((p) => p.kind));
    const still = html`<span id="full-map-name" hidden>${say("label")}</span>
      ${pinsHtml(tiles, pins, "full-map-name", language, view?.zoom)}
      ${cut ? html`<p class="muted">${say("some", { count: asked.length })}</p>` : ""}
      ${kinds.has("place") ? html`<p><a href="/places?view=map">${say("by_year")}</a></p>` : ""}
      <div id="full-map-list">${list("place", say("places"))} ${list("item", say("items"))}</div>`;
    return {
      body: liveMapHtml("", still, {
        tiles,
        kind: "full-map",
        label: say("label"),
        tools: { kinds: kinds.size > 1 },
        ...(language === undefined ? {} : { language }),
      }),
      ...(tiles === null ? {} : { imageOrigin: tileOrigin(tiles) }),
    };
  };

  /** What is at one pin; undefined for a record with none. */
  const at = async (
    site: PublicSite,
    id: string,
    language: string | undefined,
  ): Promise<(MapPage & { readonly title: string }) | undefined> => {
    const say = (key: string, values?: Record<string, string | number>) =>
      pt(language, `public.fullmap.${key}`, values);
    const found = await pinned(site);
    const pin = [...found.places, ...found.items].find((p) => p.id === id);
    if (pin === undefined) return undefined;
    const self = (await deps.read(site, [id])).get(id);
    if (self === undefined) return undefined;
    const entry = deps.entry(site, id, self);
    let entries = [entry];
    if (pin.kind === "place") {
      const named = await places.namingInOrder(site, id);
      const outputs = await outputsOf(site, named.ids.slice(0, MAX_PLACE_READS));
      entries = [...outputs].flatMap(([record, o]) =>
        !isAgent(o) && linksOf(site.origin, o).has(id) ? [deps.entry(site, record, o)] : [],
      );
    }
    const cards = (await deps.cards(site, entries))
      .filter((c) => pin.kind === "item" || c.fileId !== undefined)
      .slice(0, MAX_AT_PIN);
    const line = historyLine(self.placeHistory, language);
    return {
      title: entry.title,
      body: html`<section class="page-map" aria-labelledby="at-pin">
        <h2 id="at-pin"><a href="/records/${id}">${entry.title}</a></h2>
        ${line === "" ? "" : html`<p class="muted">${line}</p>`}
        <div data-at-pin>
          ${cards.length === 0 ? html`<p class="muted">${say("no_pictures")}</p>` : deps.drawCards(cards, language)}
          <p><a href="/records/${id}">${say("more", { title: entry.title })}</a></p>
        </div>
        <p><a href="/map">${say("back")}</a></p>
      </section>`,
    };
  };

  /**
   * Some records of a records map by their IDs, as cards (S-3121): those with a
   * public position, of their own or by a link their own public output shows.
   * Undefined when there is none.
   */
  const here = async (
    site: PublicSite,
    ids: readonly string[],
    language: string | undefined,
  ): Promise<MapPage | undefined> => {
    const points = new Map((await places.pointsOf(site)).map((p) => [p.id, p]));
    const asked = ids.filter((id) => points.has(id));
    const outputs = await outputsOf(site, asked);
    const entries = asked.flatMap((id) => {
      const output = outputs.get(id);
      const placeId = points.get(id)?.placeId;
      if (output === undefined) return [];
      if (placeId !== undefined && !linksOf(site.origin, output).has(placeId)) return [];
      return [deps.entry(site, id, output)];
    });
    if (entries.length === 0) return undefined;
    return {
      body: html`<section class="page-map" aria-labelledby="at-pin">
        <h2 id="at-pin">${pt(language, "public.fullmap.here")}</h2>
        <div data-at-pin>${deps.drawCards(await deps.cards(site, entries), language)}</div>
        <p><a href="/map">${pt(language, "public.fullmap.back")}</a></p>
      </section>`,
    };
  };

  return { map, at, here };
}
