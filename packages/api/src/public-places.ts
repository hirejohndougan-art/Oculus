/**
 * A place's own page and the map by year (Time Machine, T-211 to T-213,
 * D-1201). Loaded with `import()` the first time a page needs it, so the
 * one-request start-up doesn't carry it.
 *
 * What it may show:
 * - dates and "What became of it" from the place's public output only;
 * - positions from `public_site_places` and `public_record_points`, which
 *   leaves hidden ones out and moves blurred ones to the middle of their cell;
 *   a distance to a blurred one is never said closer than a
 *   kilometre, and one from an estimated position says "about";
 * - a record placed by its link to a place, or listed as naming one, only
 *   when its own public output links to that place;
 * - records, people and exhibits as their own public pages show them.
 */
import {
  DEFAULT_MAP_TILES,
  MAP_HEIGHT,
  MAP_WIDTH,
  TILE_SIZE,
  edtfFromText,
  isRecordId,
  mapLayout,
  parseEdtf,
  tileOrigin,
  tileUrl,
  validateMapTiles,
  type EdtfDate,
  type MapTiles,
  type PublicOutput,
  type PublicPlaceHistory,
} from "@oculus/core";
import { clustersForMap } from "@oculus/core/map-points";
import {
  readPublicMapTiles,
  readPublicRecordsNaming,
  readPublicSitePlaces,
  sql,
  type Database,
  type PublicSitePlace,
} from "@oculus/db";
import { html, type SafeHtml } from "./pages.js";
import { liveMapHtml, livePoint } from "./live-map.js";
import type { SeenIn } from "./public-elsewhere.js";
import type { BrowseEntry, HomeCard } from "./public-pages.js";
import type { PublicSite } from "./public-sites.js";
import { dateWords, pt } from "./public-words.js";

/** The most records naming a place that are put in date order. */
export const MAX_PLACE_RECORDS = 1000;
/** The most of them read in full for one page. */
export const MAX_PLACE_READS = 96;
/** The most photos a place's page shows. */
export const MAX_PLACE_PHOTOS = 48;
/** The most people it names. */
export const MAX_PLACE_PEOPLE = 24;
/** The most of its photos whose exhibits are looked up. */
export const MAX_STORY_READS = 8;
/** How far "nearby" reaches, in meters, and how much of it is shown. */
export const NEARBY_METERS = 5_000;
export const MAX_NEARBY_PLACES = 6;
export const MAX_NEARBY_PICTURES = 8;
/** The most places the map by year reads. */
export const MAX_YEAR_PLACES = 500;
/** How far either side a date marked about or uncertain may be out, in years. */
export const DATE_LEEWAY = 5;

interface Point {
  readonly lat: number;
  readonly lng: number;
}

/** Meters between two points on a round Earth. */
export function metersBetween(a: Point, b: Point): number {
  const rad = Math.PI / 180;
  const dLat = (b.lat - a.lat) * rad;
  const dLng = (b.lng - a.lng) * rad;
  const h =
    Math.sin(dLat / 2) ** 2 +
    Math.cos(a.lat * rad) * Math.cos(b.lat * rad) * Math.sin(dLng / 2) ** 2;
  return 2 * 6_371_000 * Math.asin(Math.min(1, Math.sqrt(h)));
}

/** A distance in words: feet or miles, then meters or kilometers. */
export function distanceWords(
  meters: number,
  how: { readonly approximate?: boolean; readonly blurred?: boolean },
  language?: string,
): string {
  // A blurred position is only ever known to about a kilometer.
  const m = how.blurred === true ? Math.max(1, Math.round(meters / 1000)) * 1000 : meters;
  const said =
    m < 300
      ? pt(language, "public.place.distance_short", {
          feet: String(Math.max(50, Math.round((m * 3.28084) / 50) * 50)),
          meters: String(Math.max(10, Math.round(m / 10) * 10)),
        })
      : pt(language, "public.place.distance_long", {
          miles: String(Math.round((m / 1609.344) * 10) / 10),
          km: String(Math.round(m / 100) / 10),
        });
  return how.approximate === true || how.blurred === true
    ? pt(language, "public.place.about", { distance: said })
    : said;
}

/** A date as written, read as EDTF or as words ("circa 1915"). */
function readDate(text: string | undefined): EdtfDate | undefined {
  if (text === undefined) return undefined;
  const exact = parseEdtf(text);
  if (exact.ok) return exact.value;
  const words = edtfFromText(text);
  return words.ok ? words.value.date : undefined;
}

/** The first and last year a date can be, wider when it is marked about or uncertain. */
function yearsOf(text: string | undefined): { from: number | null; to: number | null } | undefined {
  const date = readDate(text);
  if (date === undefined || date.sortKey === null) return undefined;
  const loose = date.approximate || date.uncertain ? DATE_LEEWAY : 0;
  return {
    from: date.earliest === null ? null : date.earliest.year - loose,
    to: date.latest === null ? null : date.latest.year + loose,
  };
}

export interface InYear {
  readonly was: "there" | "maybe" | "not" | "unknown";
  /** It stood somewhere else then, or may have: its position isn't where it was. */
  readonly moved?: true;
}

/**
 * Whether a place stood in a year, by its public dates. A gap in them is
 * "maybe" or "unknown", never "there" or "not": with no closing date it
 * counts as there only when it is marked as still standing.
 */
export function inYear(history: PublicPlaceHistory | undefined, year: number): InYear {
  const opened = yearsOf(history?.opened);
  const closed = yearsOf(history?.closed);
  const moves = (history?.moved ?? []).map((m) => yearsOf(m)?.to ?? null);
  const moved =
    moves.some((to) => to === null || year < to) ||
    (history?.standing === "moved" && moves.length === 0)
      ? { moved: true as const }
      : {};
  if (opened === undefined && closed === undefined) return { was: "unknown", ...moved };
  if (opened !== undefined && opened.from !== null && year < opened.from) return { was: "not" };
  if (closed !== undefined && closed.to !== null && year > closed.to) return { was: "not" };
  const begun = opened !== undefined && opened.to !== null && year >= opened.to;
  const lasting =
    closed === undefined
      ? history?.standing === "standing"
      : closed.from !== null && year <= closed.from;
  return { was: begun && lasting ? "there" : "maybe", ...moved };
}

/** "opened 1902 · closed 1931", in words; "" when neither is known. */
export function historyLine(history: PublicPlaceHistory | undefined, language?: string): string {
  return [
    ...(history?.opened === undefined
      ? []
      : [pt(language, "public.place.opened_on", { date: dateWords(history.opened, language) })]),
    ...(history?.closed === undefined
      ? []
      : [pt(language, "public.place.closed_on", { date: dateWords(history.closed, language) })]),
  ].join(" · ");
}

/** A larger place that a place is in: its name, and its page here when it has one. */
export interface PlaceWithin {
  readonly label: string;
  readonly id?: string;
}

/**
 * The larger places a place's public output says it is in (T-210j), so a
 * place that isn't public is never named: its own Dublin Core `isPartOf`,
 * each linked to its page on this site when the output links it there.
 */
export function placesWithin(
  origin: string,
  dublinCore: PublicOutput["dublinCore"],
  jsonLd: PublicOutput["jsonLd"] | undefined,
): PlaceWithin[] {
  const dc = dublinCore as Readonly<Record<string, readonly string[] | undefined>>;
  const start = `${origin}/records/`;
  const pages = new Map<string, string>();
  for (const one of [jsonLd?.["dcterms:isPartOf"]].flat() as readonly unknown[]) {
    if (typeof one !== "object" || one === null) continue;
    const { "@id": url, "rdfs:label": label } = one as Readonly<Record<string, unknown>>;
    if (typeof url !== "string" || typeof label !== "string" || !url.startsWith(start)) continue;
    const id = url.slice(start.length);
    if (isRecordId(id)) pages.set(label, id);
  }
  return [...new Set(dc.isPartOf ?? [])].map((label) => {
    const id = pages.get(label);
    return id === undefined ? { label } : { label, id };
  });
}

/** Where a place is, its dates, what became of it and how sure its position is, beside its title. */
export function placeFactsHtml(
  history: PublicPlaceHistory | undefined,
  at: PublicSitePlace | undefined,
  language?: string,
  within: readonly PlaceWithin[] = [],
): SafeHtml | "" {
  const say = (key: string) => pt(language, key);
  const rows: { label: string; value: string | SafeHtml }[] = [];
  if (within.length > 0) {
    rows.push({
      label: say("public.field.located_in"),
      value: html`${within.map(
        ({ label, id }, n) =>
          html`${n === 0 ? "" : ", "}${id === undefined ? label : html`<a href="/records/${id}">${label}</a>`}`,
      )}`,
    });
  }
  if (history?.opened !== undefined) {
    rows.push({ label: say("public.place.opened"), value: dateWords(history.opened, language) });
  }
  if (history?.moved !== undefined) {
    rows.push({
      label: say("public.place.moved"),
      value: history.moved.map((m) => dateWords(m, language)).join(", "),
    });
  }
  if (history?.closed !== undefined) {
    rows.push({ label: say("public.place.closed"), value: dateWords(history.closed, language) });
  }
  if (history?.standing !== undefined) {
    rows.push({
      label: say("public.place.standing"),
      value: say(`public.place.standing_${history.standing}`),
    });
  }
  if (at?.lat !== undefined) {
    rows.push({
      label: say("public.place.position"),
      value: say(
        at.area === true
          ? "public.place.position_area"
          : at.approximate === true
            ? "public.place.position_approximate"
            : "public.place.position_exact",
      ),
    });
  }
  if (rows.length === 0) return "";
  return html`<dl class="item-facts place-facts">
    ${rows.map(
      (r) =>
        html`<div>
          <dt>${r.label}</dt>
          <dd>${r.value}</dd>
        </div>`,
    )}
  </dl>`;
}

export interface Pin extends Point {
  readonly title: string;
  /** Where it leads; none for the page's own place. */
  readonly href?: string;
  readonly approximate?: boolean;
  /** How many places it stands for, when more than one. */
  readonly count?: number;
}

/** A server-drawn map of pins (D-179), or nothing without tiles or a pin. */
export function pinsHtml(
  tiles: MapTiles | null,
  pins: readonly Pin[],
  labelledBy: string,
  language?: string,
  zoom?: number,
  /** Whether a moving map takes its pins from this one (S-3120); else from its list. */
  live = false,
): SafeHtml | "" {
  if (tiles === null) return "";
  // One pin alone at the closest zoom would show a few yards of street.
  const layout = mapLayout(pins, Math.min(zoom ?? 17, tiles.maxZoom));
  if (layout === undefined) return "";
  return html`<svg
      class="map"
      viewBox="0 0 ${MAP_WIDTH} ${MAP_HEIGHT}"
      role="group"
      aria-labelledby="${labelledBy}"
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
      ${pins.map((pin, n) => {
        const at = layout.points[n];
        if (at === undefined) return "";
        const label =
          pin.approximate === true
            ? pt(language, "public.map.approximate_named", { title: pin.title })
            : pin.title;
        const kind = pin.approximate === true ? "pin pin-approximate" : "pin";
        if (pin.href === undefined) {
          return html`<g
            role="img"
            aria-label="${label}"
            ${live ? livePoint(pin, { approximate: pin.approximate === true, here: true }) : ""}
            ><title>${label}</title
            ><circle class="${kind} pin-here" cx="${at.left}" cy="${at.top}" r="12"
          /></g>`;
        }
        return html`<a
          href="${pin.href}"
          ${live ? livePoint(pin, { approximate: pin.approximate === true }) : ""}
          ><title>${label}</title
          ><circle
            class="${kind}"
            cx="${at.left}"
            cy="${at.top}"
            r="${pin.count === undefined ? 9 : 14}"
          />${
            pin.count === undefined
              ? ""
              : html`<text class="pin-count" x="${at.left}" y="${at.top + 4}" text-anchor="middle">
                  ${pin.count}
                </text>`
          }</a
        >`;
      })}
    </svg>
    <p class="muted map-credit">
      ${pt(language, "public.map.credit")}
      ${
        tiles.attributionUrl === undefined
          ? tiles.attribution
          : html`<a href="${tiles.attributionUrl}">${tiles.attribution}</a>`
      }
    </p>`;
}

export interface PlaceDeps {
  readonly db: Database;
  readonly listDb: Database | undefined;
  readonly timeLimitMs?: number;
  /** Records as their own pages read them; one not public is left out. */
  readonly read: (site: PublicSite, ids: readonly string[]) => Promise<Map<string, PublicOutput>>;
  readonly entry: (site: PublicSite, id: string, output: PublicOutput) => BrowseEntry;
  readonly cards: (site: PublicSite, entries: readonly BrowseEntry[]) => Promise<HomeCard[]>;
  readonly drawCards: (cards: readonly HomeCard[], language?: string) => SafeHtml;
  readonly exhibitsOf: (site: PublicSite, id: string) => Promise<readonly SeenIn[]>;
}

/** What a place's page adds to the usual record page. */
export interface PlaceParts {
  readonly facts: SafeHtml | "";
  readonly sections: SafeHtml;
  /** The records shown as photos or people, left out of the list of the rest. */
  readonly shown: ReadonlySet<string>;
  /** Where its map's tiles come from; none without a map. */
  readonly imageOrigin?: string;
}

export const isAgent = (output: PublicOutput): boolean =>
  output.jsonLdText.includes('"@type":"dcterms:Agent"') ||
  [output.jsonLd["@type"]].flat().includes("dcterms:Agent");

/** Every record of this site a record's public output links to. */
export function linksOf(origin: string, output: PublicOutput): Set<string> {
  const text = JSON.stringify([output.dublinCore, output.jsonLd]);
  const out = new Set<string>();
  const start = `${origin}/records/`;
  for (let at = text.indexOf(start); at !== -1; at = text.indexOf(start, at + 1)) {
    const id = text.slice(at + start.length, at + start.length + 36);
    if (isRecordId(id)) out.add(id);
  }
  return out;
}

export function placePages(deps: PlaceDeps) {
  const limit = deps.timeLimitMs === undefined ? {} : { timeLimitMs: deps.timeLimitMs };

  const tilesNow = async (): Promise<MapTiles | null> => {
    const stored = await readPublicMapTiles(deps.db, limit);
    if (!stored.set) return DEFAULT_MAP_TILES;
    const checked = validateMapTiles(stored.tiles);
    return checked.ok ? checked.value : null;
  };

  /** Where the site's public records are, hidden positions left out and blurred ones moved. */
  const pointsOf = async (site: PublicSite) => {
    const { readPublicRecordPoints } = await import("@oculus/db/on-demand");
    return deps.db.transaction(async (tx) => {
      await tx.execute(
        sql`SELECT pg_catalog.set_config('statement_timeout', ${String(deps.timeLimitMs ?? 5_000)}, true)`,
      );
      return readPublicRecordPoints(tx, site.organizationId, site.siteId);
    });
  };

  /** The records naming a place, earliest first by the search index's year, undated last. */
  const namingInOrder = async (
    site: PublicSite,
    placeId: string,
  ): Promise<{ ids: readonly string[]; more: boolean }> => {
    const ids: string[] = [];
    let more = isRecordId(placeId);
    while (more && ids.length < MAX_PLACE_RECORDS && isRecordId(placeId)) {
      const page = await readPublicRecordsNaming(
        deps.db,
        site.organizationId,
        site.siteId,
        placeId,
        { offset: ids.length, limit: 200, ...limit },
      );
      if (page === undefined || page.records.length === 0) return { ids, more: false };
      ids.push(...page.records);
      more = page.more;
    }
    if (deps.listDb === undefined || ids.length <= MAX_PLACE_READS) return { ids, more };
    const { mapDocumentsOfSite } = await import("@oculus/db/on-demand");
    const facts = await mapDocumentsOfSite(
      deps.listDb,
      site.organizationId,
      site.siteId,
      ids,
      limit,
    );
    const year = (id: string) => facts.get(id)?.year ?? Number.POSITIVE_INFINITY;
    return {
      ids: [...ids].sort((a, b) => (year(a) < year(b) ? -1 : year(a) > year(b) ? 1 : 0)),
      more,
    };
  };

  const nearby = async (
    site: PublicSite,
    self: PublicSitePlace,
    places: readonly PublicSitePlace[],
    naming: ReadonlySet<string>,
  ) => {
    const { lat, lng } = self;
    if (lat === undefined || lng === undefined || self.area === true) {
      return { places: [], pictures: [] };
    }
    const from = { lat, lng };
    const how = (to: { approximate?: boolean; blurred?: boolean }) => ({
      approximate: self.approximate === true || to.approximate === true,
      blurred: to.blurred === true,
    });
    const near = <T extends { id: string }>(
      all: readonly T[],
      point: (one: T) => Point | undefined,
    ) =>
      all
        .flatMap((one) => {
          const to = one.id === self.id ? undefined : point(one);
          const meters = to === undefined ? Infinity : metersBetween(from, to);
          return to === undefined || meters > NEARBY_METERS ? [] : [{ one, to, meters }];
        })
        .sort((a, b) => a.meters - b.meters || (a.one.id < b.one.id ? -1 : 1));
    const nearPlaces = near(places, (p) =>
      p.area === true || p.lat === undefined || p.lng === undefined
        ? undefined
        : { lat: p.lat, lng: p.lng },
    ).slice(0, MAX_NEARBY_PLACES);
    const points = await pointsOf(site);
    const known = new Set(places.map((p) => p.id));
    // More than are shown, since some have no picture or no public link to where they are.
    const nearRecords = near(
      points.filter((p) => p.placeId !== self.id && !naming.has(p.id) && !known.has(p.id)),
      (p) => p,
    ).slice(0, MAX_NEARBY_PICTURES * 3);
    const outputs = await deps.read(site, [
      ...nearPlaces.map((p) => p.one.id),
      ...nearRecords.map((r) => r.one.id),
    ]);
    const cards = await deps.cards(
      site,
      nearRecords.flatMap(({ one }) => {
        const output = outputs.get(one.id);
        // Placed by a link its public output doesn't show: said nowhere.
        if (output === undefined || isAgent(output)) return [];
        if (one.placeId !== undefined && !linksOf(site.origin, output).has(one.placeId)) return [];
        return [deps.entry(site, one.id, output)];
      }),
    );
    const byId = new Map(nearRecords.map((r) => [r.one.id, r]));
    return {
      places: nearPlaces.flatMap(({ one, to, meters }) => {
        const output = outputs.get(one.id);
        return output === undefined
          ? []
          : [
              {
                id: one.id,
                title: deps.entry(site, one.id, output).title,
                to,
                meters,
                how: how(one),
                approximate: one.approximate === true,
              },
            ];
      }),
      pictures: cards
        .filter((c) => c.fileId !== undefined)
        .slice(0, MAX_NEARBY_PICTURES)
        .flatMap((card) => {
          const r = byId.get(card.id);
          return r === undefined
            ? []
            : [
                {
                  card,
                  meters: r.meters,
                  how: how({
                    approximate: r.one.approximate === true,
                    blurred: r.one.precision === "blurred",
                  }),
                },
              ];
        }),
    };
  };

  /** Everything a place's page adds: its dates, map, photos in order, people, stories and what is near. */
  const parts = async (
    site: PublicSite,
    place: {
      readonly id: string;
      readonly title: string;
      readonly history?: PublicPlaceHistory;
      /** The larger places it is in (T-210j). */
      readonly within?: readonly PlaceWithin[];
      /** Whether the site has its full map (S-3120), which this one leads to. */
      readonly fullMap?: boolean;
      /** The first page: the only one with more than the list of records. */
      readonly first: boolean;
    },
    language?: string,
  ): Promise<PlaceParts> => {
    const say = (key: string, values?: Record<string, string | number>) =>
      pt(language, key, values);
    const places = await readPublicSitePlaces(deps.db, site.organizationId, site.siteId, limit);
    const self = places.find((p) => p.id === place.id);
    const facts = placeFactsHtml(place.history, self, language, place.within);
    if (!place.first) return { facts, sections: html``, shown: new Set() };

    const named = await namingInOrder(site, place.id);
    const read = named.ids.slice(0, MAX_PLACE_READS);
    const outputs = await deps.read(site, read);
    const linked = [...outputs].filter(([, o]) => linksOf(site.origin, o).has(place.id));
    const pictures = linked.filter(([, o]) => !isAgent(o));
    const keyOf = new Map(
      pictures.map(([id, o]) => {
        const dc = o.dublinCore as Readonly<Record<string, readonly string[]>>;
        return [id, readDate(dc.date?.[0] ?? dc.created?.[0])?.sortKey ?? null] as const;
      }),
    );
    const order = (id: string) => keyOf.get(id) ?? Number.POSITIVE_INFINITY;
    const all = (
      await deps.cards(
        site,
        pictures.map(([id, o]) => deps.entry(site, id, o)),
      )
    )
      .filter((c) => c.fileId !== undefined)
      .sort(
        (a, b) =>
          (order(a.id) < order(b.id) ? -1 : order(a.id) > order(b.id) ? 1 : 0) ||
          a.title.localeCompare(b.title, "en"),
      );
    const photos = all.slice(0, MAX_PLACE_PHOTOS);
    const cut = all.length > photos.length || named.more || named.ids.length > read.length;
    const dated = photos.filter((c) => typeof keyOf.get(c.id) === "number");
    const undated = photos.filter((c) => typeof keyOf.get(c.id) !== "number");

    // People: those whose own page names the place, then those its records link to, most often first.
    const people = new Map<string, string>();
    for (const [id, o] of linked) if (isAgent(o)) people.set(id, deps.entry(site, id, o).title);
    const counts = new Map<string, number>();
    for (const [, o] of pictures) {
      for (const id of linksOf(site.origin, o)) {
        if (id !== place.id && !outputs.has(id)) counts.set(id, (counts.get(id) ?? 0) + 1);
      }
    }
    const asked = [...counts].sort((a, b) => b[1] - a[1]).slice(0, MAX_PLACE_PEOPLE * 2);
    const others = await deps.read(
      site,
      asked.map(([id]) => id),
    );
    for (const [id] of asked) {
      const o = others.get(id);
      if (o !== undefined && isAgent(o)) people.set(id, deps.entry(site, id, o).title);
    }
    const shownPeople = [...people].slice(0, MAX_PLACE_PEOPLE);

    const stories = new Map<string, SeenIn>();
    for (const id of [place.id, ...photos.slice(0, MAX_STORY_READS).map((c) => c.id)]) {
      for (const e of await deps.exhibitsOf(site, id)) stories.set(e.href, e);
    }

    const near =
      self === undefined
        ? { places: [], pictures: [] }
        : await nearby(site, self, places, new Set(named.ids));
    const tiles = self?.lat === undefined ? null : await tilesNow();
    const map =
      self?.lat === undefined || self.lng === undefined
        ? ""
        : pinsHtml(
            tiles,
            [
              {
                lat: self.lat,
                lng: self.lng,
                title: place.title,
                approximate: self.approximate === true,
              },
              ...near.places.map((p) => ({
                ...p.to,
                title: p.title,
                href: `/records/${p.id}`,
                approximate: p.approximate,
              })),
            ],
            "place-map",
            language,
            // An area is shown from further out.
            self.area === true ? 12 : 16,
            true,
          );
    const sections = html`${
      map === ""
        ? ""
        : liveMapHtml(html`<h2 id="place-map">${say("public.place.map")}</h2>`, map, {
            tiles,
            kind: "place-map",
            label: say("public.place.map"),
            zoom: self?.area === true ? 12 : 16,
            fullMap: place.fullMap === true,
            ...(language === undefined ? {} : { language }),
          })
    }
    ${
      photos.length === 0
        ? ""
        : html`<section class="home-section" aria-labelledby="place-photos">
            <h2 id="place-photos">${say("public.place.photos")}</h2>
            ${cut ? html`<p class="muted">${say("public.place.photos_some", { count: photos.length })}</p>` : ""}
            ${dated.length === 0 ? "" : deps.drawCards(dated, language)}
            ${
              undated.length === 0
                ? ""
                : html`<h3>${say("public.place.undated")}</h3>
                    ${deps.drawCards(undated, language)}`
            }
          </section>`
    }
    ${
      shownPeople.length === 0
        ? ""
        : html`<section class="panel" aria-labelledby="place-people">
            <h2 id="place-people">${say("public.place.people")}</h2>
            <ul class="contents">
              ${shownPeople.map(
                ([id, title]) => html`<li><a href="/records/${id}">${title}</a></li>`,
              )}
            </ul>
          </section>`
    }
    ${
      stories.size === 0
        ? ""
        : html`<section class="panel" aria-labelledby="place-stories">
            <h2 id="place-stories">${say("public.place.stories")}</h2>
            <ul class="contents">
              ${[...stories.values()].map((e) => html`<li><a href="${e.href}">${e.title}</a></li>`)}
            </ul>
          </section>`
    }
    ${
      near.places.length === 0 && near.pictures.length === 0
        ? ""
        : html`<section class="panel place-nearby" aria-labelledby="place-nearby">
            <h2 id="place-nearby">${say("public.place.nearby")}</h2>
            ${
              near.places.length === 0
                ? ""
                : html`<ul class="contents">
                    ${near.places.map(
                      (p) =>
                        html`<li>
                          <a href="/records/${p.id}">${p.title}</a>
                          <span class="muted">${distanceWords(p.meters, p.how, language)}</span>
                        </li>`,
                    )}
                  </ul>`
            }
            ${
              near.pictures.length === 0
                ? ""
                : html`<h3>${say("public.place.nearby_pictures")}</h3>
                    ${deps.drawCards(
                      near.pictures.map((p) => ({
                        ...p.card,
                        away: distanceWords(p.meters, p.how, language),
                      })),
                      language,
                    )}`
            }
          </section>`
    }`;
    return {
      facts,
      ...(map === "" || tiles === null ? {} : { imageOrigin: tileOrigin(tiles) }),
      sections,
      shown: new Set([...photos.map((c) => c.id), ...shownPeople.map(([id]) => id)]),
    };
  };

  /** The map by year: `year` undefined shows every place. */
  const yearMap = async (
    site: PublicSite,
    year: number | undefined,
    thisYear: number,
    language: string | undefined,
    scriptVersion: string,
    fullMap = false,
  ): Promise<{ readonly body: SafeHtml; readonly imageOrigin?: string }> => {
    const say = (key: string, values?: Record<string, string | number>) =>
      pt(language, key, values);
    const stored = await readPublicSitePlaces(deps.db, site.organizationId, site.siteId, limit);
    const some = stored.slice(0, MAX_YEAR_PLACES);
    const outputs = new Map<string, PublicOutput>();
    for (let at = 0; at < some.length; at += 100) {
      const ids = some.slice(at, at + 100).map((p) => p.id);
      for (const [id, output] of await deps.read(site, ids)) outputs.set(id, output);
    }
    const places = some.flatMap((p) => {
      const output = outputs.get(p.id);
      if (output === undefined) return [];
      const history = output.placeHistory;
      return [
        {
          ...p,
          title: deps.entry(site, p.id, output).title,
          history,
          now: year === undefined ? undefined : inYear(history, year),
        },
      ];
    });
    const years = places.flatMap((p) =>
      [p.history?.opened, p.history?.closed].flatMap((d) => {
        const y = readDate(d)?.sortYear;
        return y === undefined || y === null ? [] : [y];
      }),
    );
    const first = Math.max(1, Math.min(thisYear, ...years));
    const group = (was: InYear["was"]) => places.filter((p) => p.now?.was === was);
    const there = year === undefined ? places : group("there");
    const maybe = group("maybe");
    const unknown = group("unknown");
    const pinned = [...there, ...maybe].filter((p) => p.now?.moved !== true);
    const names = new Map(pinned.map((p) => [p.id, p]));
    const tiles = await tilesNow();
    const view = clustersForMap(
      pinned.flatMap((p) =>
        p.lat === undefined || p.lng === undefined
          ? []
          : [
              {
                recordId: p.id,
                title: p.title,
                typeKey: "",
                lat: p.lat,
                lng: p.lng,
                precision: "exact" as const,
              },
            ],
      ),
      Math.min(17, tiles?.maxZoom ?? 0),
    );
    const pins: Pin[] = (view?.clusters ?? []).map((c) => {
      const only = c.count === 1 ? names.get(c.recordIds[0] ?? "") : undefined;
      return only === undefined
        ? {
            lat: c.lat,
            lng: c.lng,
            title: say("public.yearmap.cluster", { count: c.count }),
            href: "#year-map-list",
            count: c.count,
          }
        : {
            lat: c.lat,
            lng: c.lng,
            title: only.title,
            href: `/records/${only.id}`,
            approximate: only.approximate === true,
          };
    });
    const list = (of: typeof places) =>
      html`<ul class="map-places">
        ${of.map((p) => {
          const notes = [
            historyLine(p.history, language),
            p.now?.moved === true
              ? say("public.yearmap.moved")
              : p.lat === undefined
                ? say("public.yearmap.no_position")
                : p.approximate === true
                  ? say("public.map.approximate")
                  : "",
          ].filter((n) => n !== "");
          const pin =
            p.lat === undefined ||
            p.lng === undefined ||
            p.now?.moved === true ||
            p.now?.was === "unknown"
              ? ""
              : livePoint(
                  { lat: p.lat, lng: p.lng },
                  { id: p.id, approximate: p.approximate === true },
                );
          return html`<li ${pin}>
            <a href="/records/${p.id}">${p.title}</a>${
              notes.length === 0 ? "" : html` <span class="muted">${notes.join(" · ")}</span>`
            }
          </li>`;
        })}
      </ul>`;
    const said =
      year === undefined
        ? say("public.yearmap.all", { count: places.length })
        : say("public.yearmap.count", {
            year: String(year),
            there: there.length,
            maybe: maybe.length,
            unknown: unknown.length,
          });
    const part = (key: string, of: typeof places) =>
      of.length === 0
        ? ""
        : html`<h2>${say(key, { year: String(year ?? "") })}</h2>
            ${list(of)}`;
    const intro = html`${
        years.length === 0
          ? html`<p class="muted">${say("public.yearmap.no_dates")}</p>`
          : html`<form method="get" action="/places" class="year-form" data-year-map>
              <input type="hidden" name="view" value="map" />
              <label for="year-map-year">${say("public.yearmap.year")}</label>
              <input
                id="year-map-year"
                name="year"
                type="number"
                inputmode="numeric"
                min="${first}"
                max="${thisYear}"
                value="${year ?? ""}"
              />
              <span
                class="year-slider"
                data-year-slider="${say("public.yearmap.slider")}"
                hidden
              ></span>
              <button type="submit">${say("public.yearmap.show")}</button>
              <a href="/places?view=map" data-year-every ${year === undefined ? html`hidden` : ""}
                >${say("public.yearmap.every")}</a
              >
            </form>`
      }
      <p
        class="muted"
        aria-live="polite"
        data-year-said
        data-failed="${say("public.yearmap.failed")}"
      >
        ${said}
      </p>`;
    const shown = html`<div data-year-shown>
        ${stored.length > some.length ? html`<p class="muted">${say("public.yearmap.some", { count: some.length })}</p>` : ""}
        ${pins.length === 0 ? "" : html`<span id="year-map-name" hidden>${say("public.yearmap.heading")}</span>${pinsHtml(tiles, pins, "year-map-name", language, view?.zoom)}`}
        <div id="year-map-list">
          ${
            year === undefined
              ? list(places)
              : html`${part("public.yearmap.there", there)} ${part("public.yearmap.maybe", maybe)}
                ${part("public.yearmap.unknown", unknown)}`
          }
        </div>
      </div>
      ${years.length === 0 ? "" : html`<script src="/site/year-map.js?v=${scriptVersion}"></script>`}`;
    const body = liveMapHtml(intro, shown, {
      tiles: places.some((p) => p.lat !== undefined) ? tiles : null,
      kind: "year-map",
      label: say("public.yearmap.heading"),
      fullMap,
      ...(language === undefined ? {} : { language }),
    });
    return {
      body,
      // Another year may have pins where this one has none.
      ...(tiles === null || !places.some((p) => p.lat !== undefined)
        ? {}
        : { imageOrigin: tileOrigin(tiles) }),
    };
  };

  return { parts, yearMap, tilesNow, pointsOf, namingInOrder };
}
