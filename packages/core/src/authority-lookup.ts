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
 * VIAF and GNIS are not sources yet: this build could not confirm a stable,
 * documented search address for either (GNIS now lives inside The National
 * Map). Until one is confirmed, staff paste their URIs (S-250).
 *
 * **What comes back** is read as untrusted data: at most `MAX_LOOKUP_RESULTS`
 * results, each a label (one line of plain text, `MAX_LOOKUP_LABEL` at most)
 * and a URI that must be in the source's own namespace (an id.loc.gov URI
 * of that scheme, a Wikidata entity), else the result is dropped. A reply
 * that isn't the expected JSON gives no results, never an error carrying
 * its text.
 */
import { textProblem } from "./plain-data.js";

export const LOOKUP_SOURCE_KEYS = ["lcnaf", "lcsh", "lcgft", "wikidata"] as const;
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

/**
 * The results in a source's answer (already parsed from JSON), checked as
 * the module header says. Never throws; anything unexpected gives fewer
 * results.
 */
export function lookupResults(source: LookupSource, answer: unknown): readonly LookupResult[] {
  try {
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
