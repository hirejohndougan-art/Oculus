/**
 * Usage statistics (T-151, D-631): a site's counted page views, downloads,
 * searches and referring sites, for the people who manage it (or system
 * managers), by day, month or year over a span of days. Loaded on first use
 * (S-188).
 */
import { isSiteId, issue, permits } from "@oculus/core";
import { siteOfOrganization } from "@oculus/db";
import type { UsageReport, UsageUnit } from "@oculus/db/on-demand";
import { readAccess } from "./access.js";
import type { Runner } from "./admin.js";
import type { ServiceRefusal, ServiceResult } from "./service.js";

/** The longest span asked at once: ten years. */
export const MAX_USAGE_SPAN_DAYS = 3660;
const DAY = /^\d{4}-\d{2}-\d{2}$/;

export interface UsageStatisticsOperations {
  /** A site's statistics between `from` and `to` (days, both included), by `unit`. */
  usageStatistics(
    context: unknown,
    input: {
      readonly siteId: unknown;
      readonly from: unknown;
      readonly to: unknown;
      readonly unit: unknown;
    },
  ): Promise<
    ServiceResult<
      UsageReport & { readonly from: string; readonly to: string; readonly unit: UsageUnit }
    >
  >;
}

const refuse = (path: string, code: string, message: string): ServiceRefusal => ({
  ok: false,
  issues: [issue([path], code, message)],
});

/** A real day (`YYYY-MM-DD`), or undefined. */
function dayOf(value: unknown): string | undefined {
  if (typeof value !== "string" || !DAY.test(value)) return undefined;
  const t = Date.parse(`${value}T00:00:00Z`);
  if (Number.isNaN(t) || new Date(t).toISOString().slice(0, 10) !== value) return undefined;
  return value;
}

export function usageStatisticsOperations(run: Runner): UsageStatisticsOperations {
  return {
    async usageStatistics(context, input) {
      const from = dayOf(input.from);
      const to = dayOf(input.to);
      if (from === undefined)
        return refuse("from", "invalid_day", "Give the first day as YYYY-MM-DD.");
      if (to === undefined) return refuse("to", "invalid_day", "Give the last day as YYYY-MM-DD.");
      if (from > to) return refuse("to", "invalid_span", "The last day comes before the first.");
      const span = (Date.parse(`${to}T00:00:00Z`) - Date.parse(`${from}T00:00:00Z`)) / 86_400_000;
      if (span >= MAX_USAGE_SPAN_DAYS) {
        return refuse("to", "invalid_span", "Ask for at most ten years at a time.");
      }
      const unit = input.unit;
      if (unit !== "day" && unit !== "month" && unit !== "year") {
        return refuse("unit", "invalid_unit", "Count by day, month or year.");
      }
      if (unit === "day" && span >= 400) {
        return refuse("unit", "invalid_unit", "Count by month or year for more than 400 days.");
      }
      return run("usageStatistics", context, async (tx, who) => {
        const access = await readAccess(tx, who.organizationId, who.actor);
        if (!access.ok) return access;
        const siteId = input.siteId;
        const unknown = refuse("siteId", "unknown_site", "There is no such site.");
        if (!isSiteId(siteId) || !(await siteOfOrganization(tx, who.organizationId, siteId))) {
          return unknown;
        }
        // Its managers (and system managers): anyone else, as a missing site.
        if (!permits(access.value, "site.settings", { on: "site", siteId })) return unknown;
        const { usageReport } = await import("@oculus/db/on-demand");
        const report = await usageReport(tx, who.organizationId, siteId, from, to, unit);
        return { ok: true, value: Object.freeze({ ...report, from, to, unit }) };
      });
    },
  };
}
