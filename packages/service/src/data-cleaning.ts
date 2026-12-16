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
import { issue } from "@oculus/core";
import {
  sql,
  type CleaningPage,
  type StaleLinkRow,
  type TermWithoutUriRow,
  type UsedTermRow,
} from "@oculus/db";
import { lcTermsWithoutUri, staleLinkLabels, termsUsedInField } from "@oculus/db/on-demand";
import { own } from "./admin.js";
import { readOptions, readPage, sitesFor, type SiteRunner } from "./authorities.js";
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
}

function refusal(path: (string | number)[], code: string, message: string): ServiceRefusal {
  return { ok: false, issues: [issue(path, code, message)] };
}

export function dataCleaningOperations(
  run: SiteRunner,
  searchTimeoutMs: number,
): DataCleaningOperations {
  return {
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
