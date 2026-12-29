/**
 * A records map (S-494, D-639): every record public on a site that has a
 * position, drawn as D-179's server-made SVG with `@oculus/core/map-points`'
 * clusters, type and decade filters as plain links, and a list beside it, a
 * page at a time. No script: a filter or a page is a link to a new page.
 *
 * Loaded with `import()` only when a page has a records map, so the
 * one-request start-up doesn't carry it.
 *
 * What it may show (D-484, D-638):
 * - points come from `public_record_points`, already blurred or left out by
 *   their precision; precision is applied again here before anything else;
 * - a point a record takes from a place it links to (`placeId`) is shown only
 *   on a map whose manager turned "Use linked places" on, and only when the
 *   record's public output links to that place (read through the public
 *   reader, at most `MAX_LINKED_CHECKS` a visit);
 * - types and years are the search index's, written from public output only
 *   (D-155); titles are read through the public reader for the records listed.
 */
import {
  applyPrecision,
  clustersForMap,
  decadesOf,
  filterPoints,
  MAX_RECORD_POINTS,
  type RecordPoint,
} from "@oculus/core/map-points";
import {
  MAP_HEIGHT,
  MAP_WIDTH,
  TILE_SIZE,
  mapLayout,
  tileUrl,
  type MapLayout,
  type MapTiles,
} from "@oculus/core";
import { liveMapHtml, type LiveRecord } from "./live-map.js";
import { html, type SafeHtml } from "./pages.js";
import { pt, typeWords } from "./public-words.js";

/** How many records a map's list shows on a page. */
export const RECORD_MAP_PAGE_SIZE = 24;
/** The most records a visit checks for a link to the place they are placed by. */
export const MAX_LINKED_CHECKS = 100;
/** The most types a map's type filter offers. */
export const MAX_MAP_TYPES = 30;
/** The most decades a map's decade filter offers. */
export const MAX_MAP_DECADES = 60;

/** A point as `public_record_points` gives it. */
export interface StoredMapPoint {
  readonly id: string;
  readonly lat: number;
  readonly lng: number;
  readonly precision: "exact" | "blurred";
  readonly placeId?: string;
  /** From a place whose own position isn't marked exact (T-210b). */
  readonly approximate?: true;
}

/** What the map takes from a record's search row (public output only). */
export interface MapRecordFacts {
  readonly sortTitle?: string;
  readonly type?: string;
  readonly year?: number;
}

/** The filters and page a visitor asked for, from the page's query. */
export interface RecordMapAsk {
  readonly type?: string;
  readonly decade?: number;
  readonly page: number;
}

/** What the map reads, given to it so it can be tested without a database. */
export interface RecordMapReads {
  /** Every stored point of the site (at most 5,000). */
  readonly points: readonly StoredMapPoint[];
  /** Search facts of these records. */
  readonly facts: (ids: readonly string[]) => Promise<ReadonlyMap<string, MapRecordFacts>>;
  /**
   * The record's public title and whether its public output links to the
   * record `linksTo`; `undefined` when it isn't public on the site.
   */
  readonly record: (
    id: string,
    linksTo?: string,
  ) => Promise<{ readonly title: string; readonly links: boolean } | undefined>;
}

/** A drawn records map, but for its heading and ID (the block's own). */
export interface RecordMapView {
  readonly tiles: MapTiles | null;
  readonly layout?: MapLayout;
  readonly pins: readonly {
    readonly count: number;
    readonly href: string;
    readonly label: string;
    /** One record whose position is an estimate or blurred (T-210b). */
    readonly approximate?: true;
  }[];
  /** Every record on it, by its position: the pins of the map that moves (S-3121). */
  readonly records: readonly LiveRecord[];
  readonly list: readonly {
    readonly id: string;
    readonly title: string;
    readonly year?: number;
    readonly approximate?: true;
  }[];
  readonly total: number;
  readonly page: number;
  readonly pages: number;
  readonly types: readonly string[];
  readonly decades: readonly number[];
  readonly ask: RecordMapAsk;
  /** More points than one map draws: a filter must narrow them. */
  readonly tooMany: boolean;
  /** Some records placed by a linked place weren't checked this visit. */
  readonly unchecked: boolean;
}

const DECADE = /^[0-9]{1,3}0$/;

/** The filters and page in a page's query (`map-type`, `map-decade`, `map-page`); anything else ignored. */
export function recordMapAsk(query: Readonly<Record<string, unknown>> | undefined): RecordMapAsk {
  const one = (v: unknown): string | undefined =>
    typeof v === "string" ? v : Array.isArray(v) && typeof v[0] === "string" ? v[0] : undefined;
  const type = one(query?.["map-type"]);
  const decade = one(query?.["map-decade"]);
  const page = one(query?.["map-page"]);
  const pageNumber = page !== undefined && /^[1-9][0-9]{0,3}$/.test(page) ? Number(page) : 1;
  return {
    ...(type !== undefined && type !== "" && type.length <= 200 ? { type } : {}),
    ...(decade !== undefined && DECADE.test(decade) ? { decade: Number(decade) } : {}),
    page: pageNumber,
  };
}

/** The address of the page with these filters and page (the rest of the query left out). */
export function recordMapHref(address: string, ask: RecordMapAsk): string {
  const query = new URLSearchParams();
  if (ask.type !== undefined) query.set("map-type", ask.type);
  if (ask.decade !== undefined) query.set("map-decade", String(ask.decade));
  if (ask.page > 1) query.set("map-page", String(ask.page));
  const text = query.toString();
  return text === "" ? address : `${address}?${text}`;
}

/** Reads and lays out a records map for one setting of "Use linked places". */
export async function readRecordMap(
  reads: RecordMapReads,
  options: {
    readonly tiles: MapTiles | null;
    readonly linkedPlaces: boolean;
    readonly ask: RecordMapAsk;
  },
): Promise<RecordMapView> {
  const titles = new Map<string, string>();
  let unchecked = false;
  const kept: StoredMapPoint[] = [];
  let checks = 0;
  for (const p of reads.points) {
    if (p.placeId === undefined) {
      kept.push(p);
      continue;
    }
    if (!options.linkedPlaces) continue;
    if (checks >= MAX_LINKED_CHECKS) {
      unchecked = true;
      continue;
    }
    checks += 1;
    const found = await reads.record(p.id, p.placeId);
    if (found?.links !== true) continue;
    titles.set(p.id, found.title);
    kept.push(p);
  }
  const facts = await reads.facts(kept.map((p) => p.id));
  const all = applyPrecision(
    kept.map((p): RecordPoint => {
      const f = facts.get(p.id);
      return {
        recordId: p.id,
        title: f?.sortTitle ?? "",
        typeKey: f?.type ?? "",
        ...(f?.year === undefined ? {} : { year: f.year }),
        lat: p.lat,
        lng: p.lng,
        precision: p.precision,
        ...(p.approximate === true ? { approximate: true as const } : {}),
      };
    }),
  );
  const approximate = new Set(all.flatMap((p) => (p.approximate === true ? [p.recordId] : [])));
  const types = [...new Set(all.map((p) => p.typeKey).filter((t) => t !== ""))]
    .sort((a, b) => a.localeCompare(b, "en"))
    .slice(0, MAX_MAP_TYPES);
  const decades = decadesOf(all).slice(0, MAX_MAP_DECADES);
  // A filter the map doesn't offer is ignored, never an empty map.
  const ask: RecordMapAsk = {
    ...(options.ask.type !== undefined && types.includes(options.ask.type)
      ? { type: options.ask.type }
      : {}),
    ...(options.ask.decade !== undefined && decades.includes(options.ask.decade)
      ? { decade: options.ask.decade }
      : {}),
    page: options.ask.page,
  };
  const shown = filterPoints(all, {
    ...(ask.type === undefined ? {} : { types: [ask.type] }),
    ...(ask.decade === undefined ? {} : { fromYear: ask.decade, toYear: ask.decade + 9 }),
  });
  // By the index's title, then ID: the list's order and its pages.
  const ordered = [...shown].sort(
    (a, b) =>
      (a.title === "" ? 1 : 0) - (b.title === "" ? 1 : 0) ||
      a.title.localeCompare(b.title, "en") ||
      (a.recordId < b.recordId ? -1 : a.recordId > b.recordId ? 1 : 0),
  );
  const pages = Math.max(1, Math.ceil(ordered.length / RECORD_MAP_PAGE_SIZE));
  const page = Math.min(ask.page, pages);
  const list: { id: string; title: string; year?: number; approximate?: true }[] = [];
  for (const p of ordered.slice((page - 1) * RECORD_MAP_PAGE_SIZE, page * RECORD_MAP_PAGE_SIZE)) {
    let title = titles.get(p.recordId);
    if (title === undefined) {
      const found = await reads.record(p.recordId);
      if (found === undefined) continue;
      title = found.title;
      titles.set(p.recordId, title);
    }
    list.push({
      id: p.recordId,
      title,
      ...(p.year === undefined ? {} : { year: p.year }),
      ...(approximate.has(p.recordId) ? { approximate: true as const } : {}),
    });
  }
  const tooMany = shown.length > MAX_RECORD_POINTS;
  const view =
    options.tiles === null || tooMany ? undefined : clustersForMap(shown, options.tiles.maxZoom);
  const layout = view === undefined ? undefined : mapLayout(view.clusters, view.zoom);
  const pins =
    view === undefined || layout === undefined
      ? []
      : view.clusters.map((c) => {
          const only = c.count === 1 ? c.recordIds[0] : undefined;
          return only === undefined
            ? { count: c.count, href: "", label: "" }
            : {
                count: 1,
                href: `/records/${only}`,
                label: titles.get(only) ?? "",
                ...(approximate.has(only) ? { approximate: true as const } : {}),
              };
        });
  return {
    tiles: options.tiles,
    ...(layout === undefined ? {} : { layout }),
    pins,
    records: ordered.map((p) => {
      const title = titles.get(p.recordId);
      return {
        id: p.recordId,
        lat: p.lat,
        lng: p.lng,
        ...(p.approximate === true || approximate.has(p.recordId) ? { approximate: true } : {}),
        ...(title === undefined ? {} : { title }),
      };
    }),
    list,
    total: shown.length,
    page,
    pages,
    types,
    decades,
    ask: { ...ask, page },
    tooMany,
    unchecked,
  };
}

/** A decade's name in the filter: "1910s". */
export function decadeLabel(language: string | undefined, decade: number): string {
  return pt(language, "public.recordmap.decade_name", { decade: String(decade) });
}

/** A records map block, drawn: heading, filters, the map, the count, the list, its pages, the credit. */
export function recordMapHtml(
  view: RecordMapView,
  options: {
    readonly heading?: string;
    readonly index: number;
    readonly address: string;
    readonly language?: string;
    /** Whether the site has its full map, which says what is at a pin. */
    readonly fullMap?: boolean;
  },
): SafeHtml {
  const { language, address } = options;
  const id = `records-map-${String(options.index + 1)}`;
  const at = (ask: Partial<RecordMapAsk>): string =>
    recordMapHref(address, { ...view.ask, ...ask, page: ask.page ?? 1 });
  const choice = (label: string, href: string, current: boolean): SafeHtml =>
    current
      ? html`<li><strong aria-current="true">${label}</strong></li>`
      : html`<li><a href="${href}">${label}</a></li>`;
  const withoutType: RecordMapAsk = {
    ...(view.ask.decade === undefined ? {} : { decade: view.ask.decade }),
    page: 1,
  };
  const withoutDecade: RecordMapAsk = {
    ...(view.ask.type === undefined ? {} : { type: view.ask.type }),
    page: 1,
  };
  const filters =
    view.types.length === 0 && view.decades.length === 0
      ? ""
      : html`<nav class="map-filters" aria-label="${pt(language, "public.recordmap.filters")}">
          ${
            view.types.length === 0
              ? ""
              : html`<p>${pt(language, "public.recordmap.type")}</p>
                  <ul class="decade-bar">
                    ${choice(
                      pt(language, "public.recordmap.all_types"),
                      recordMapHref(address, withoutType),
                      view.ask.type === undefined,
                    )}
                    ${view.types.map((t) =>
                      choice(typeWords(t, language), at({ type: t }), view.ask.type === t),
                    )}
                  </ul>`
          }
          ${
            view.decades.length === 0
              ? ""
              : html`<p>${pt(language, "public.recordmap.decade")}</p>
                  <ul class="decade-bar">
                    ${choice(
                      pt(language, "public.recordmap.all_decades"),
                      recordMapHref(address, withoutDecade),
                      view.ask.decade === undefined,
                    )}
                    ${view.decades.map((d) =>
                      choice(decadeLabel(language, d), at({ decade: d }), view.ask.decade === d),
                    )}
                  </ul>`
          }
        </nav>`;
  const tiles = view.tiles;
  const layout = view.layout;
  const picture =
    layout === undefined || tiles === null
      ? ""
      : html`<svg
          class="map"
          viewBox="0 0 ${MAP_WIDTH} ${MAP_HEIGHT}"
          role="group"
          aria-labelledby="${id}"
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
          ${view.pins.map((pin, n) => {
            const point = layout.points[n];
            if (point === undefined) return "";
            const named = pin.label === "" ? pt(language, "public.recordmap.one") : pin.label;
            const label =
              pin.count === 1
                ? pin.approximate === true
                  ? pt(language, "public.map.approximate_named", { title: named })
                  : named
                : pt(language, "public.recordmap.cluster", { count: String(pin.count) });
            return pin.count === 1
              ? html`<a href="${pin.href}"
                  ><title>${label}</title
                  ><circle
                    class="${pin.approximate === true ? "pin pin-approximate" : "pin"}"
                    cx="${point.left}"
                    cy="${point.top}"
                    r="9"
                /></a>`
              : html`<a href="#${id}-list"
                  ><title>${label}</title
                  ><circle class="pin" cx="${point.left}" cy="${point.top}" r="14" /><text
                    class="pin-count"
                    x="${point.left}"
                    y="${point.top + 4}"
                    text-anchor="middle"
                  >
                    ${pin.count}
                  </text></a
                >`;
          })}
        </svg>`;
  const pager =
    view.pages <= 1
      ? ""
      : html`<p class="map-pages">
          ${
            view.page > 1
              ? html`<a href="${at({ page: view.page - 1 })}#${id}-list"
                  >${pt(language, "public.recordmap.previous")}</a
                >`
              : ""
          }
          ${pt(language, "public.recordmap.page", {
            page: String(view.page),
            pages: String(view.pages),
          })}
          ${
            view.page < view.pages
              ? html`<a href="${at({ page: view.page + 1 })}#${id}-list"
                  >${pt(language, "public.recordmap.next")}</a
                >`
              : ""
          }
        </p>`;
  const heading = options.heading ?? pt(language, "public.recordmap.heading");
  const intro = html`<h2 id="${id}">${heading}</h2>
    ${filters}`;
  const still = html`${picture}
    ${view.tooMany ? html`<p class="muted">${pt(language, "public.recordmap.too_many")}</p>` : ""}
    <p class="muted">${pt(language, "public.recordmap.count", { count: view.total })}</p>
    ${
      view.list.length === 0
        ? ""
        : html`<h3 id="${id}-list">${pt(language, "public.recordmap.list")}</h3>
            <ul class="map-places">
              ${view.list.map(
                (e) =>
                  html`<li>
                    <a href="/records/${e.id}">${e.title}</a>${
                      e.year === undefined ? "" : html` (${e.year})`
                    }${
                      e.approximate === true
                        ? html` <span class="muted"
                            >${pt(language, "public.map.approximate")}</span
                          >`
                        : ""
                    }
                  </li>`,
              )}
            </ul>`
    }
    ${pager}
    ${view.unchecked ? html`<p class="muted">${pt(language, "public.recordmap.unchecked")}</p>` : ""}
    ${
      picture === "" || tiles === null
        ? ""
        : html`<p class="muted map-credit">
            ${pt(language, "public.map.credit")}
            ${
              tiles.attributionUrl === undefined
                ? tiles.attribution
                : html`<a href="${tiles.attributionUrl}">${tiles.attribution}</a>`
            }
          </p>`
    }`;
  return liveMapHtml(intro, still, {
    tiles: picture === "" ? null : tiles,
    kind: "page-records-map",
    label: heading,
    id,
    records: view.records,
    fullMap: options.fullMap === true && picture !== "",
    ...(language === undefined ? {} : { language }),
  });
}
