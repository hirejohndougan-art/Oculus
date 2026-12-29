/**
 * The Data Cleaning screen through the service (roadmap T-138e1, D-298):
 * Library of Congress terms typed without their address, and links whose
 * label differs from the linked record's name, on the working site.
 *
 * **Who.** As the Authorities screen and the items list (D-074, D-079,
 * D-293): `records.view` somewhere, then the whole sites the person sees
 * every record of, narrowed to the working site. Both records of a stale
 * link must be on those sites, so no title of a record the person can't see
 * is shown. Reads only; under the search time limit.
 *
 * STAFF ONLY.
 */
import { RECORD_KINDS, identifierKey, isRecordId, issue } from "@oculus/core";
import {
  MAX_SHEET_MATCH_TEXTS,
  SHEET_MATCHED_KINDS,
  sheetMatchKey,
  type SheetMatchedKind,
} from "@oculus/core/spreadsheet-import";
import {
  sql,
  type CleaningPage,
  type StaleLinkRow,
  type TermWithoutUriRow,
  type UsedTermRow,
} from "@oculus/db";
import {
  lcTermsWithoutUri,
  numberTextsInField,
  sheetRecordMatches,
  sheetUsedValues,
  staleLinkLabels,
  termsUsedInField,
} from "@oculus/db/on-demand";
import { own } from "./admin.js";
import { readOptions, readPage, sitesFor, type SiteRunner } from "./authorities.js";
import { nextNumberAfter, type NextNumber } from "./number-series.js";
import type { ServiceRefusal, ServiceResult } from "./service.js";

export type DataCleaningReport =
  | ({ readonly report: "terms" } & CleaningPage<TermWithoutUriRow>)
  | ({ readonly report: "labels" } & CleaningPage<StaleLinkRow>);

/**
 * The built-in starter lists (S-576): everyday headings a local-history
 * site uses most, by vocabulary, offered on the first-time path before any
 * look-up. Labels only: Oculus can't check an address offline, so a
 * starter term is kept as "my own words" are (no address, in the field's
 * vocabulary), and Data Cleaning's list of terms without an address shows
 * staff to match it (T-009a).
 */
export const STARTER_TERMS: Readonly<Record<string, readonly string[]>> = Object.freeze({
  lcsh: Object.freeze([
    "Agriculture",
    "Business enterprises",
    "Churches",
    "Families",
    "Fires",
    "Floods",
    "Houses",
    "Hurricanes",
    "Parades",
    "Railroads",
    "Schools",
    "Ships",
    "Streets",
    "Veterans",
    "Women",
  ]),
  lcgft: Object.freeze([
    "Account books",
    "Deeds",
    "Diaries",
    "Letters (Correspondence)",
    "Maps",
    "Newspapers",
    "Oral histories",
    "Photographs",
    "Postcards",
    "Scrapbooks",
    "Yearbooks",
  ]),
});

/** What the first-time path offers for a term field (S-576). */
export interface TermSuggestions {
  /** Terms already used in the field on the working site, most used first. */
  readonly used: readonly UsedTermRow[];
  /** The vocabulary's starter list, less what is used already; labels only. */
  readonly starters: readonly string[];
}

/** The starter terms of `vocabulary` holding `words` (any case), less `used`'s labels. */
export function startersFor(
  vocabulary: string,
  words: string,
  used: readonly { readonly label: string }[],
): readonly string[] {
  const list = Object.hasOwn(STARTER_TERMS, vocabulary) ? (STARTER_TERMS[vocabulary] ?? []) : [];
  const taken = new Set(used.map((u) => u.label.toLowerCase()));
  const wanted = words.trim().toLowerCase();
  return list.filter(
    (label) =>
      !taken.has(label.toLowerCase()) && (wanted === "" || label.toLowerCase().includes(wanted)),
  );
}

export interface DataCleaningOperations {
  /**
   * One Data Cleaning report of the working site, a page at a time.
   * `options`: `report` (`terms`, the default, or `labels`), `after` (the
   * previous page's `next`) and `limit` (1 to 100, default 50).
   */
  dataCleaning(context: unknown, options?: unknown): Promise<ServiceResult<DataCleaningReport>>;
  /**
   * The first-time path's suggestions for a term field (S-576): the terms
   * already used in `field` on the working site, most used first, and the
   * starter list of `vocabulary`. `options`: `field` (a template field
   * key), `vocabulary` (optional) and `words` (optional, narrows both).
   */
  termSuggestions(context: unknown, options?: unknown): Promise<ServiceResult<TermSuggestions>>;
  /**
   * The next ID number for a plain text field on the working site (S-3090),
   * from the numbers already in it: `value` to fill in, or `example` when
   * the person must type how it starts first. `options`: `field` (a
   * template field key) and `start` (optional, what was typed). A
   * suggestion only: nothing is kept, and two people may be given the same.
   */
  nextNumber(context: unknown, options?: unknown): Promise<ServiceResult<NextNumber>>;
  /**
   * What the names in a spreadsheet's term, place and record-link columns
   * match on the working site (T-116 part), for `planSpreadsheetImport`'s
   * `matches`. `needs` is core's `sheetMatchNeeds`. A term or place name is
   * matched to the same value already used in that field on the site's
   * records (one with an address first, then the most used); a place name
   * no record uses yet, and a record link's name, to the one record of the
   * allowed kinds whose title, ID number or record ID it is (`ambiguous`
   * when several). Only records the person sees (as the items list); reads
   * only, under the search time limit. Needs a working site.
   */
  sheetMatches(context: unknown, needs: unknown): Promise<ServiceResult<SheetMatchList>>;
}

/** One name and what it matched: the field's value, or `ambiguous`. Names that matched nothing are left out. */
export interface SheetMatchEntry {
  readonly key: string;
  readonly value?: Readonly<Record<string, unknown>>;
  readonly ambiguous?: true;
}
/** Per field key, the names that matched. */
export type SheetMatchList = Readonly<Record<string, readonly SheetMatchEntry[]>>;

interface Need {
  readonly field: string;
  readonly kind: SheetMatchedKind;
  readonly vocabularies?: readonly string[];
  readonly recordKinds?: readonly string[];
  /** A record link found by ID number or record ID only, never by title (T-116). */
  readonly numbersOnly?: true;
  readonly texts: readonly string[];
}

const FIELD_KEY = /^[a-z][a-z0-9_]{0,63}$/;
const shortStrings = (v: unknown, max: number): v is string[] =>
  Array.isArray(v) &&
  v.length <= max &&
  v.every((x) => typeof x === "string" && x.length > 0 && x.length <= 64);

/** `needs` checked: core's `sheetMatchNeeds`, or a refusal. */
function readNeeds(needs: unknown): ServiceResult<readonly Need[]> {
  const bad = refusal(
    ["needs"],
    "invalid_needs",
    `needs lists up to 100 columns, each a field key, its kind and up to ${String(MAX_SHEET_MATCH_TEXTS)} names in all.`,
  );
  if (!Array.isArray(needs) || needs.length > 100) return bad;
  const out: Need[] = [];
  const fields = new Set<string>();
  let total = 0;
  for (const n of needs as unknown[]) {
    if (typeof n !== "object" || n === null || Array.isArray(n)) return bad;
    const field = own(n, "field");
    const kind = own(n, "kind");
    const texts = own(n, "texts");
    const vocabularies = own(n, "vocabularies");
    const recordKinds = own(n, "recordKinds");
    const numbersOnly = own(n, "numbersOnly");
    if (numbersOnly !== undefined && (numbersOnly !== true || kind !== "record_link")) return bad;
    if (typeof field !== "string" || !FIELD_KEY.test(field) || fields.has(field)) return bad;
    if (typeof kind !== "string" || !(SHEET_MATCHED_KINDS as readonly string[]).includes(kind)) {
      return bad;
    }
    if (
      !Array.isArray(texts) ||
      !texts.every((t) => typeof t === "string" && t.trim() !== "" && t.length <= 500)
    ) {
      return bad;
    }
    total += texts.length;
    if (total > MAX_SHEET_MATCH_TEXTS) return bad;
    if (vocabularies !== undefined && !shortStrings(vocabularies, 50)) return bad;
    if (
      recordKinds !== undefined &&
      (!shortStrings(recordKinds, 20) ||
        !recordKinds.every((k) => (RECORD_KINDS as readonly string[]).includes(k)))
    ) {
      return bad;
    }
    fields.add(field);
    out.push({
      field,
      kind: kind as SheetMatchedKind,
      texts: texts as string[],
      ...(vocabularies === undefined ? {} : { vocabularies }),
      ...(recordKinds === undefined ? {} : { recordKinds }),
      ...(numbersOnly === undefined ? {} : { numbersOnly }),
    });
  }
  return { ok: true, value: out };
}

function refusal(path: (string | number)[], code: string, message: string): ServiceRefusal {
  return { ok: false, issues: [issue(path, code, message)] };
}

export function dataCleaningOperations(
  run: SiteRunner,
  searchTimeoutMs: number,
): DataCleaningOperations {
  return {
    async sheetMatches(context, needs) {
      return run("sheetMatches", context, async (tx, who) => {
        const read = readNeeds(needs);
        if (!read.ok) return read;
        if (who.siteId === null) {
          return refusal(
            ["context", "siteId"],
            "site_required",
            "Choose a site to work in first: a spreadsheet adds to one site.",
          );
        }
        const sites = await sitesFor(tx, who);
        if (!sites.ok) return sites;
        await tx.rows(
          sql`SELECT set_config('statement_timeout', ${String(searchTimeoutMs)}, true)`,
        );
        const org = who.organizationId;
        const list: Record<string, readonly SheetMatchEntry[]> = Object.create(null) as Record<
          string,
          readonly SheetMatchEntry[]
        >;
        try {
          for (const need of read.value) {
            const entries = new Map<string, SheetMatchEntry>();
            const keys = [...new Set(need.texts.map(sheetMatchKey))].filter((k) => k !== "");
            if (need.kind !== "record_link") {
              const used = await sheetUsedValues(tx, org, sites.value, need.field, keys);
              const allowed = (vocabulary: string): boolean =>
                need.kind === "place" ||
                need.vocabularies === undefined ||
                need.vocabularies.includes(vocabulary === "" ? "local" : vocabulary);
              // Rows come with an address first, then the most used.
              for (const row of used) {
                if (entries.has(row.key) || !allowed(row.vocabulary)) continue;
                const value: Record<string, unknown> = { label: row.label };
                if (row.uri !== "") value.uri = row.uri;
                if (need.kind === "controlled_term" && row.vocabulary !== "") {
                  value.vocabulary = row.vocabulary;
                }
                if (need.kind === "place" && row.recordId !== "") value.recordId = row.recordId;
                entries.set(row.key, { key: row.key, value: Object.freeze(value) });
              }
            }
            if (need.kind === "place" || need.kind === "record_link") {
              const texts = need.texts.filter((t) => !entries.has(sheetMatchKey(t)));
              const kinds =
                need.kind === "place" ? ["place"] : [...(need.recordKinds ?? RECORD_KINDS)];
              const numberOf = (t: string): string =>
                need.kind === "place" ? "" : identifierKey(t);
              const found = await sheetRecordMatches(tx, org, sites.value, {
                kinds,
                titleKeys:
                  need.numbersOnly === true
                    ? []
                    : [...new Set(texts.map(sheetMatchKey))].filter((k) => k !== ""),
                identifierKeys: [...new Set(texts.map(numberOf))].filter((k) => k !== ""),
                recordIds:
                  need.kind === "place"
                    ? []
                    : texts.map((t) => t.trim()).filter((t) => isRecordId(t)),
              });
              for (const text of texts) {
                const key = sheetMatchKey(text);
                const id = text.trim();
                const number = numberOf(text);
                const hits = found.filter(
                  (r) =>
                    (r.by === "id" && r.key === id) ||
                    (r.by === "title" && r.key === key) ||
                    (r.by === "identifier" && number !== "" && r.key === number),
                );
                const ids = new Set(hits.map((h) => h.recordId));
                const first = hits[0];
                if (ids.size === 1 && first !== undefined) {
                  entries.set(key, {
                    key,
                    value: Object.freeze(
                      need.kind === "place"
                        ? { label: first.title, recordId: first.recordId }
                        : { recordId: first.recordId, label: first.title },
                    ),
                  });
                } else if (ids.size > 1 && need.kind === "record_link") {
                  entries.set(key, { key, ambiguous: true });
                }
              }
            }
            list[need.field] = Object.freeze([...entries.values()]);
          }
        } catch (error) {
          if (
            typeof error === "object" &&
            error !== null &&
            (error as { code?: unknown }).code === "57014"
          ) {
            return refusal(
              ["needs"],
              "search_timeout",
              "Looking up the names took too long and was stopped. Try a smaller spreadsheet.",
            );
          }
          throw error;
        }
        return { ok: true, value: Object.freeze(list) };
      });
    },

    async termSuggestions(context, options) {
      return run("termSuggestions", context, async (tx, who) => {
        const opts = readOptions(options, ["field", "vocabulary", "words"]);
        if (!opts.ok) return opts;
        const field = own(opts.value, "field");
        if (typeof field !== "string" || !/^[a-z][a-z0-9_]{0,63}$/.test(field)) {
          return refusal(["field"], "invalid_field", "field is a template field's key.");
        }
        const vocabulary = own(opts.value, "vocabulary") ?? "";
        if (typeof vocabulary !== "string" || vocabulary.length > 64) {
          return refusal(["vocabulary"], "invalid_vocabulary", "vocabulary is a short key.");
        }
        const words = own(opts.value, "words") ?? "";
        if (typeof words !== "string" || words.length > 200) {
          return refusal(["words"], "invalid_words", "words are at most 200 characters.");
        }
        const sites = await sitesFor(tx, who);
        if (!sites.ok) return sites;
        await tx.rows(
          sql`SELECT set_config('statement_timeout', ${String(searchTimeoutMs)}, true)`,
        );
        try {
          const used = await termsUsedInField(tx, who.organizationId, sites.value, field, {
            words,
          });
          return {
            ok: true,
            value: Object.freeze({
              used,
              starters: Object.freeze([...startersFor(vocabulary, words, used)]),
            }),
          };
        } catch (error) {
          if (
            typeof error === "object" &&
            error !== null &&
            (error as { code?: unknown }).code === "57014"
          ) {
            return refusal(["field"], "search_timeout", "That took too long. Try again later.");
          }
          throw error;
        }
      });
    },

    async nextNumber(context, options) {
      return run("nextNumber", context, async (tx, who) => {
        const opts = readOptions(options, ["field", "start"]);
        if (!opts.ok) return opts;
        const field = own(opts.value, "field");
        if (typeof field !== "string" || !FIELD_KEY.test(field)) {
          return refusal(["field"], "invalid_field", "field is a template field's key.");
        }
        const start = own(opts.value, "start") ?? "";
        if (typeof start !== "string" || start.length > 200) {
          return refusal(["start"], "invalid_start", "start is at most 200 characters.");
        }
        const sites = await sitesFor(tx, who);
        if (!sites.ok) return sites;
        // Each site has numbers of its own.
        if (who.siteId === null) return { ok: true, value: Object.freeze({}) };
        await tx.rows(
          sql`SELECT set_config('statement_timeout', ${String(searchTimeoutMs)}, true)`,
        );
        try {
          const texts = await numberTextsInField(tx, who.organizationId, sites.value, field);
          return { ok: true, value: Object.freeze(nextNumberAfter(texts, start)) };
        } catch (error) {
          if (
            typeof error === "object" &&
            error !== null &&
            (error as { code?: unknown }).code === "57014"
          ) {
            return refusal(["field"], "search_timeout", "That took too long. Try again later.");
          }
          throw error;
        }
      });
    },

    async dataCleaning(context, options) {
      return run("dataCleaning", context, async (tx, who) => {
        const opts = readOptions(options, ["report", "after", "limit"]);
        if (!opts.ok) return opts;
        const report = own(opts.value, "report") ?? "terms";
        if (report !== "terms" && report !== "labels") {
          return refusal(["report"], "invalid_report", "report is terms or labels.");
        }
        const page = readPage(opts.value);
        if (!page.ok) return page;
        if (page.value.offset > 10_000) {
          return refusal(["after"], "invalid_after", "after is the previous page's next.");
        }
        const sites = await sitesFor(tx, who);
        if (!sites.ok) return sites;
        await tx.rows(
          sql`SELECT set_config('statement_timeout', ${String(searchTimeoutMs)}, true)`,
        );
        try {
          const value: DataCleaningReport =
            report === "terms"
              ? {
                  report,
                  ...(await lcTermsWithoutUri(tx, who.organizationId, sites.value, page.value)),
                }
              : {
                  report,
                  ...(await staleLinkLabels(tx, who.organizationId, sites.value, page.value)),
                };
          return { ok: true, value: Object.freeze(value) };
        } catch (error) {
          if (
            typeof error === "object" &&
            error !== null &&
            (error as { code?: unknown }).code === "57014"
          ) {
            return refusal(
              ["report"],
              "search_timeout",
              "The report took too long and was stopped. Try again later.",
            );
          }
          throw error;
        }
      });
    },
  };
}
