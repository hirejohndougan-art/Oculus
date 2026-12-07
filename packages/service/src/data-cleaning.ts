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
import { sql, type CleaningPage, type StaleLinkRow, type TermWithoutUriRow } from "@oculus/db";
import { lcTermsWithoutUri, staleLinkLabels } from "@oculus/db/on-demand";
import { own } from "./admin.js";
import { readOptions, readPage, sitesFor, type SiteRunner } from "./authorities.js";
import type { ServiceRefusal, ServiceResult } from "./service.js";

export type DataCleaningReport =
  | ({ readonly report: "terms" } & CleaningPage<TermWithoutUriRow>)
  | ({ readonly report: "labels" } & CleaningPage<StaleLinkRow>);

export interface DataCleaningOperations {
  /**
   * One Data Cleaning report of the working site, a page at a time.
   * `options`: `report` (`terms`, the default, or `labels`), `after` (the
   * previous page's `next`) and `limit` (1 to 100, default 50).
   */
  dataCleaning(context: unknown, options?: unknown): Promise<ServiceResult<DataCleaningReport>>;
}

function refusal(path: (string | number)[], code: string, message: string): ServiceRefusal {
  return { ok: false, issues: [issue(path, code, message)] };
}

export function dataCleaningOperations(
  run: SiteRunner,
  searchTimeoutMs: number,
): DataCleaningOperations {
  return {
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
