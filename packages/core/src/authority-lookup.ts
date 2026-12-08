/**
 * Look-ups in outside authority files while cataloging (T-138f1, D-299):
 * the addresses Oculus asks and how it reads their answers. Pure: the api
 * package sends the request (update-github.ts's `httpsGet`, public
 * addresses only) and hands the answer here.
 *
 * **What is sent:** only the words the person typed, in one query
 * parameter, to one fixed address per source over HTTPS. Nothing about the
 * record, the organization or the person goes with it.
 *
 * **Sources** (`LOOKUP_SOURCES`):
 * - `lcnaf`, `lcsh`, `lcgft`: the Library of Congress's Linked Data Service,
 *   the `suggest2` service of its names, subjects and genre/form
 *   authorities at `https://id.loc.gov/authorities/<scheme>/suggest2?q=`.
 *   An answer's `hits` give `aLabel` (the authorized form) and `uri`.
 * - `wikidata`: Wikidata's `wbsearchentities` API at
 *   `https://www.wikidata.org/w/api.php`, items in English. An answer's
 *   `search` gives `id`, `label`, `description` and `concepturi`.
 *
 * - `viaf`: OCLC's VIAF AutoSuggest at
 *   `https://viaf.org/viaf/AutoSuggest?query=` (documented on OCLC's
 *   "Authority Cluster" page). An answer's `result` gives `term` (a name
 *   heading), `viafid` and `nametype`. The URI is `http://viaf.org/viaf/<id>`.
 * - `gnis`: the USGS Geographic Names Information System, now served from
 *   The National Map: the ArcGIS REST `find` operation of the public
 *   `geonames` map service at
 *   `https://carto.nationalmap.gov/arcgis/rest/services/geonames/MapServer/find`,
 *   asked for an exact name in the `gaz_name` field. An answer's `results`
 *   give `attributes` with `gaz_id` (the GNIS Feature ID), `gaz_name`,
 *   `gaz_featureclass`, `county_name` and `state_alpha`. The URI is USGS's
 *   summary page for the Feature ID, the canonical GNIS form (vocabularies.ts).
 *   An exact name keeps an answer small (a "contains" search could return
 *   thousands of rows); S-250 follow-up: partial-name search.
 *
 * **What comes back** is read as untrusted data: at most `MAX_LOOKUP_RESULTS`
 * results, each a label (one line of plain text, `MAX_LOOKUP_LABEL` at most)
 * and a URI that must be in the source's own namespace (an id.loc.gov URI
 * of that scheme, a Wikidata entity), else the result is dropped. A reply
 * that isn't the expected JSON gives no results, never an error carrying
 * its text.
 */
import { textProblem } from "./plain-data.js";

export const LOOKUP_SOURCE_KEYS = ["lcnaf", "lcsh", "lcgft", "wikidata", "viaf", "gnis"] as const;
export type LookupSource = (typeof LOOKUP_SOURCE_KEYS)[number];

export interface LookupSourceInfo {
  readonly key: LookupSource;
  readonly label: string;
  /** The only host asked. */
  readonly host: string;
}

export const LOOKUP_SOURCES: readonly LookupSourceInfo[] = Object.freeze(
  (
    [
      ["lcnaf", "Library of Congress Name Authority File (LCNAF)", "id.loc.gov"],
      ["lcsh", "Library of Congress Subject Headings (LCSH)", "id.loc.gov"],
      ["lcgft", "Library of Congress Genre/Form Terms (LCGFT)", "id.loc.gov"],
      ["wikidata", "Wikidata", "www.wikidata.org"],
      ["viaf", "VIAF (Virtual International Authority File)", "viaf.org"],
      ["gnis", "GNIS (USGS Geographic Names, exact name)", "carto.nationalmap.gov"],
    ] as const
  ).map(([key, label, host]) => Object.freeze({ key, label, host })),
);

/** The hosts look-ups may reach, redirects included. */
export const LOOKUP_HOSTS: readonly string[] = Object.freeze([
  ...new Set(LOOKUP_SOURCES.map((s) => s.host)),
]);

export const MAX_LOOKUP_WORDS = 200;
export const MAX_LOOKUP_RESULTS = 20;
export const MAX_LOOKUP_LABEL = 500;
/** The most of an answer read, in bytes. */
export const MAX_LOOKUP_REPLY_BYTES = 512 * 1024;

const LC_SCHEME: Readonly<Record<"lcnaf" | "lcsh" | "lcgft", string>> = {
  lcnaf: "names",
  lcsh: "subjects",
  lcgft: "genreForms",
};

/** The control number prefixes core's LC term check accepts (vocabularies.ts). */
const LC_PREFIX: Readonly<Record<"lcnaf" | "lcsh" | "lcgft", string>> = {
  lcnaf: "n[a-z]?",
  lcsh: "sh",
  lcgft: "gf",
};

/** The `geonames` map service's feature layers (not its groups): places, waters, crossings, historical. */
const GNIS_LAYERS = "1,2,3,5,6,7,10,12,13,14";

export function isLookupSource(value: unknown): value is LookupSource {
  return typeof value === "string" && (LOOKUP_SOURCE_KEYS as readonly string[]).includes(value);
}

/** The words, tidied, or undefined when they can't be sent. */
export function lookupWords(value: unknown): string | undefined {
  if (typeof value !== "string") return undefined;
  const words = value.replace(/\s+/g, " ").trim();
  if (words === "" || words.length > MAX_LOOKUP_WORDS) return undefined;
  if (/\p{Cc}/u.test(words) || textProblem(words) !== undefined) return undefined;
  return words;
}

/** The one address asked for `words` in `source`. */
export function lookupUrl(source: LookupSource, words: string): URL {
  if (source === "wikidata") {
    const url = new URL("https://www.wikidata.org/w/api.php");
    url.searchParams.set("action", "wbsearchentities");
    url.searchParams.set("format", "json");
    url.searchParams.set("language", "en");
    url.searchParams.set("uselang", "en");
    url.searchParams.set("type", "item");
    url.searchParams.set("limit", String(MAX_LOOKUP_RESULTS));
    url.searchParams.set("search", words);
    return url;
  }
  if (source === "viaf") {
    const url = new URL("https://viaf.org/viaf/AutoSuggest");
    url.searchParams.set("query", words);
    return url;
  }
  if (source === "gnis") {
    const url = new URL(
      "https://carto.nationalmap.gov/arcgis/rest/services/geonames/MapServer/find",
    );
    url.searchParams.set("f", "json");
    url.searchParams.set("searchText", words);
    url.searchParams.set("contains", "false");
    url.searchParams.set("searchFields", "gaz_name");
    url.searchParams.set("layers", GNIS_LAYERS);
    url.searchParams.set("returnGeometry", "false");
    return url;
  }
  const url = new URL(`https://id.loc.gov/authorities/${LC_SCHEME[source]}/suggest2`);
  url.searchParams.set("q", words);
  url.searchParams.set("count", String(MAX_LOOKUP_RESULTS));
  return url;
}

/** One result: the authorized form or label, its URI, and a short description if any. */
export interface LookupResult {
  readonly label: string;
  readonly uri: string;
  readonly description?: string;
}

function own(value: unknown, key: string): unknown {
  if (typeof value !== "object" || value === null) return undefined;
  const slot = Object.getOwnPropertyDescriptor(value, key);
  return slot !== undefined && "value" in slot ? (slot.value as unknown) : undefined;
}

function line(value: unknown): string | undefined {
  if (typeof value !== "string") return undefined;
  const text = value.replace(/\s+/g, " ").trim();
  if (text === "" || text.length > MAX_LOOKUP_LABEL) return undefined;
  if (/\p{Cc}/u.test(text) || textProblem(text) !== undefined) return undefined;
  return text;
}

/** The source's own URI form, normalized to https for id.loc.gov, or undefined. */
function sourceUri(source: LookupSource, value: unknown): string | undefined {
  if (typeof value !== "string" || value.length > 300) return undefined;
  if (source === "viaf") {
    const m = /^https?:\/\/viaf\.org\/viaf\/([1-9][0-9]{0,14})$/.exec(value);
    return m === null ? undefined : `http://viaf.org/viaf/${m[1] ?? ""}`;
  }
  if (source === "gnis") return undefined;
  if (source === "wikidata") {
    const m = /^https?:\/\/www\.wikidata\.org\/entity\/(Q[1-9][0-9]{0,11})$/.exec(value);
    return m === null ? undefined : `http://www.wikidata.org/entity/${m[1] ?? ""}`;
  }
  const scheme = LC_SCHEME[source];
  const m = new RegExp(
    `^https?://id\\.loc\\.gov/authorities/${scheme}/(${LC_PREFIX[source]}[0-9]{1,12})$`,
  ).exec(value);
  return m === null ? undefined : `http://id.loc.gov/authorities/${scheme}/${m[1] ?? ""}`;
}

/** An own, plain data property of a parsed JSON object, key compared without case. */
function ownCi(value: unknown, key: string): unknown {
  if (typeof value !== "object" || value === null) return undefined;
  for (const name of Object.getOwnPropertyNames(value)) {
    if (name.toLowerCase() === key) return own(value, name);
  }
  return undefined;
}

function item(list: readonly unknown[], i: number): unknown {
  const slot = Object.getOwnPropertyDescriptor(list, i);
  return slot !== undefined && "value" in slot ? (slot.value as unknown) : undefined;
}

function viafResults(answer: unknown): readonly LookupResult[] {
  const list = own(answer, "result");
  if (!Array.isArray(list)) return Object.freeze([]);
  const out: LookupResult[] = [];
  const seen = new Set<string>();
  for (let i = 0; i < list.length && i < 100 && out.length < MAX_LOOKUP_RESULTS; i++) {
    const hit = item(list, i);
    const id = own(hit, "viafid");
    const uri = sourceUri(
      "viaf",
      typeof id === "string" || typeof id === "number"
        ? `http://viaf.org/viaf/${String(id)}`
        : undefined,
    );
    const label = line(own(hit, "term")) ?? line(own(hit, "displayForm"));
    if (uri === undefined || label === undefined || seen.has(uri)) continue;
    seen.add(uri);
    const description = line(own(hit, "nametype"));
    out.push(Object.freeze({ label, uri, ...(description === undefined ? {} : { description }) }));
  }
  return Object.freeze(out);
}

function gnisResults(answer: unknown): readonly LookupResult[] {
  const list = own(answer, "results");
  if (!Array.isArray(list)) return Object.freeze([]);
  const out: LookupResult[] = [];
  const seen = new Set<string>();
  for (let i = 0; i < list.length && i < 200 && out.length < MAX_LOOKUP_RESULTS; i++) {
    const attributes = own(item(list, i), "attributes");
    const rawId = ownCi(attributes, "gaz_id");
    const id = typeof rawId === "number" ? String(rawId) : rawId;
    if (typeof id !== "string" || !/^[1-9][0-9]{0,7}$/.test(id)) continue;
    const label = line(ownCi(attributes, "gaz_name"));
    if (label === undefined) continue;
    const uri = `https://edits.nationalmap.gov/apps/gaz-domestic/public/summary/${id}`;
    if (seen.has(uri)) continue;
    seen.add(uri);
    const county = line(ownCi(attributes, "county_name"));
    const place = [
      county === undefined ? undefined : `${county} County`,
      line(ownCi(attributes, "state_alpha")),
    ]
      .filter((x): x is string => x !== undefined)
      .join(", ");
    const description = [
      line(ownCi(attributes, "gaz_featureclass")),
      place === "" ? undefined : place,
    ]
      .filter((x): x is string => x !== undefined)
      .join(", ");
    out.push(Object.freeze({ label, uri, ...(description === "" ? {} : { description }) }));
  }
  return Object.freeze(out);
}

/**
 * The results in a source's answer (already parsed from JSON), checked as
 * the module header says. Never throws; anything unexpected gives fewer
 * results.
 */
export function lookupResults(source: LookupSource, answer: unknown): readonly LookupResult[] {
  try {
    if (source === "gnis") return gnisResults(answer);
    if (source === "viaf") return viafResults(answer);
    const list = own(answer, source === "wikidata" ? "search" : "hits");
    if (!Array.isArray(list)) return Object.freeze([]);
    const out: LookupResult[] = [];
    const seen = new Set<string>();
    for (let i = 0; i < list.length && i < 100 && out.length < MAX_LOOKUP_RESULTS; i++) {
      const slot = Object.getOwnPropertyDescriptor(list, i);
      const hit: unknown = slot !== undefined && "value" in slot ? slot.value : undefined;
      const uri = sourceUri(source, own(hit, source === "wikidata" ? "concepturi" : "uri"));
      const label =
        line(own(hit, source === "wikidata" ? "label" : "aLabel")) ??
        (source === "wikidata" ? undefined : line(own(hit, "suggestLabel")));
      if (uri === undefined || label === undefined || seen.has(uri)) continue;
      seen.add(uri);
      const description = source === "wikidata" ? line(own(hit, "description")) : undefined;
      out.push(
        Object.freeze({ label, uri, ...(description === undefined ? {} : { description }) }),
      );
    }
    return Object.freeze(out);
  } catch {
    return Object.freeze([]);
  }
}
