/**
 * Visitor analytics, heatmaps and Google Analytics (T-203, D-970), for the
 * people who manage a site: the report, the click maps, the site's choices,
 * and the measurement ID every site shares (system managers only). Loaded on
 * first use (S-188).
 */
import { isSiteId, issue, permits, type OrganizationId, type SiteId } from "@oculus/core";
import { siteOfOrganization, type Queryable } from "@oculus/db";
import {
  INSIGHT_DEVICES,
  INSIGHT_KEEP_DAYS,
  eraseInsights,
  heatmapOf,
  heatmapPages,
  insightReport,
  readInsightSettings,
  readSharedGoogleId,
  writeInsightSettings,
  writeSharedGoogleId,
  type Heatmap,
  type HeatmapPage,
  type InsightReport,
  type InsightSettings,
} from "@oculus/db/insights";
import { readAccess } from "./access.js";
import type { Runner } from "./admin.js";
import type { ServiceRefusal, ServiceResult } from "./service.js";

/** The longest span asked at once: what a site may keep. */
export const MAX_INSIGHT_SPAN_DAYS = 800;

export interface InsightSettingsView {
  readonly site: InsightSettings;
  /** The Google Analytics measurement ID every site shares. */
  readonly everySite: string | null;
  /** The person is a system manager, who may change it. */
  readonly mayChangeEverySite: boolean;
}

export interface InsightOperations {
  siteInsights(
    context: unknown,
    input: { readonly siteId: unknown; readonly from: unknown; readonly to: unknown },
  ): Promise<
    ServiceResult<
      InsightReport & { readonly from: string; readonly to: string; readonly counting: boolean }
    >
  >;
  siteHeatmaps(context: unknown, siteId: unknown): Promise<ServiceResult<readonly HeatmapPage[]>>;
  siteHeatmap(
    context: unknown,
    input: { readonly siteId: unknown; readonly page: unknown; readonly device: unknown },
  ): Promise<ServiceResult<Heatmap>>;
  insightSettings(context: unknown, siteId: unknown): Promise<ServiceResult<InsightSettingsView>>;
  saveInsightSettings(
    context: unknown,
    siteId: unknown,
    request: Readonly<Record<string, unknown>>,
  ): Promise<ServiceResult<InsightSettingsView>>;
  eraseSiteInsights(context: unknown, siteId: unknown): Promise<ServiceResult<null>>;
  /** The measurement ID for every site; null or "" takes it off. */
  setSharedGoogleAnalytics(
    context: unknown,
    googleId: unknown,
  ): Promise<ServiceResult<{ readonly everySite: string | null }>>;
}

const refuse = (path: string, code: string, message: string): ServiceRefusal => ({
  ok: false,
  issues: [issue(path === "" ? [] : [path], code, message)],
});

function dayOf(value: unknown): string | undefined {
  if (typeof value !== "string" || !/^\d{4}-\d{2}-\d{2}$/.test(value)) return undefined;
  const t = Date.parse(`${value}T00:00:00Z`);
  return Number.isNaN(t) || new Date(t).toISOString().slice(0, 10) !== value ? undefined : value;
}

/** A measurement ID as typed: `G-…`, any case, spaces around it; null for none, undefined for not one. */
export function googleIdOf(value: unknown): string | null | undefined {
  if (value === null) return null;
  if (typeof value !== "string") return undefined;
  const id = value.trim().toUpperCase();
  if (id === "") return null;
  return /^G-[A-Z0-9]{4,20}$/.test(id) ? id : undefined;
}

const BAD_GOOGLE_ID =
  "Give the measurement ID as Google Analytics shows it: G- and letters and numbers, such as G-ABC123DEF4.";

interface Who {
  readonly organizationId: OrganizationId;
  readonly actor: string;
}

/** The site, for someone who manages it: anyone else is answered as for a missing one. */
async function managed(tx: Queryable, who: Who, siteId: unknown) {
  const access = await readAccess(tx, who.organizationId, who.actor);
  if (!access.ok) return access;
  if (
    !isSiteId(siteId) ||
    !(await siteOfOrganization(tx, who.organizationId, siteId)) ||
    !permits(access.value, "site.settings", { on: "site", siteId })
  ) {
    return refuse("siteId", "unknown_site", "There is no such site.");
  }
  return {
    ok: true as const,
    siteId,
    userId: access.userId,
    system: permits(access.value, "system.settings", { on: "organization" }),
  };
}

export function insightOperations(run: Runner): InsightOperations {
  const view = async (
    tx: Queryable,
    who: Who,
    site: { readonly siteId: SiteId; readonly system: boolean },
  ): Promise<ServiceResult<InsightSettingsView>> => ({
    ok: true,
    value: Object.freeze({
      site: await readInsightSettings(tx, who.organizationId, site.siteId),
      everySite: await readSharedGoogleId(tx, who.organizationId),
      mayChangeEverySite: site.system,
    }),
  });
  return {
    async siteInsights(context, input) {
      const from = dayOf(input.from);
      const to = dayOf(input.to);
      if (from === undefined)
        return refuse("from", "invalid_day", "Give the first day as YYYY-MM-DD.");
      if (to === undefined) return refuse("to", "invalid_day", "Give the last day as YYYY-MM-DD.");
      if (from > to) return refuse("to", "invalid_span", "The last day comes before the first.");
      if ((Date.parse(to) - Date.parse(from)) / 86_400_000 >= MAX_INSIGHT_SPAN_DAYS) {
        return refuse("to", "invalid_span", "Ask for at most 800 days at a time.");
      }
      return run("siteInsights", context, async (tx, who) => {
        const site = await managed(tx, who, input.siteId);
        if (!site.ok) return site;
        const settings = await readInsightSettings(tx, who.organizationId, site.siteId);
        const report = await insightReport(tx, who.organizationId, site.siteId, from, to);
        return {
          ok: true,
          value: Object.freeze({ ...report, from, to, counting: settings.counting }),
        };
      });
    },
    siteHeatmaps(context, siteId) {
      return run("siteHeatmaps", context, async (tx, who) => {
        const site = await managed(tx, who, siteId);
        if (!site.ok) return site;
        return { ok: true, value: await heatmapPages(tx, who.organizationId, site.siteId) };
      });
    },
    async siteHeatmap(context, input) {
      const { page } = input;
      const device = (INSIGHT_DEVICES as readonly unknown[]).indexOf(input.device);
      if (device < 0) {
        return refuse("device", "invalid_device", "The device is desktop, tablet or phone.");
      }
      if (typeof page !== "string" || !page.startsWith("/") || page.length > 200) {
        return refuse(
          "page",
          "invalid_page",
          "Give the page's address on the site, such as /about.",
        );
      }
      return run("siteHeatmap", context, async (tx, who) => {
        const site = await managed(tx, who, input.siteId);
        if (!site.ok) return site;
        return {
          ok: true,
          value: await heatmapOf(tx, who.organizationId, site.siteId, page, device as 0 | 1 | 2),
        };
      });
    },
    insightSettings(context, siteId) {
      return run("insightSettings", context, async (tx, who) => {
        const site = await managed(tx, who, siteId);
        return site.ok ? view(tx, who, site) : site;
      });
    },
    async saveInsightSettings(context, siteId, request) {
      const { counting, heatmaps, notice, words, keepDays, googleId } = request;
      if (typeof counting !== "boolean" || typeof heatmaps !== "boolean") {
        return refuse(
          "counting",
          "invalid_request",
          "Give counting and heatmaps as true or false.",
        );
      }
      if (notice !== "notice" && notice !== "ask") {
        return refuse("notice", "invalid_notice", "Choose how visitors are told.");
      }
      if (!(INSIGHT_KEEP_DAYS as readonly unknown[]).includes(keepDays)) {
        return refuse("keepDays", "invalid_keep", "Keep it for 90, 180, 400 or 800 days.");
      }
      if (words !== null && typeof words !== "string") {
        return refuse("words", "invalid_words", "Give the notice's words as text.");
      }
      const said = (words ?? "").replace(/[\p{Cc}\s]+/gu, " ").trim();
      if (said.length > 600) {
        return refuse("words", "invalid_words", "The notice is at most 600 characters.");
      }
      const google = googleIdOf(googleId);
      if (google === undefined) return refuse("googleId", "invalid_google_id", BAD_GOOGLE_ID);
      return run("saveInsightSettings", context, async (tx, who) => {
        const site = await managed(tx, who, siteId);
        if (!site.ok) return site;
        await writeInsightSettings(
          tx,
          who.organizationId,
          site.siteId,
          {
            counting,
            heatmaps,
            notice,
            words: said === "" ? null : said,
            keepDays: keepDays as number,
            googleId: google,
          },
          site.userId,
        );
        return view(tx, who, site);
      });
    },
    eraseSiteInsights(context, siteId) {
      return run("eraseSiteInsights", context, async (tx, who) => {
        const site = await managed(tx, who, siteId);
        if (!site.ok) return site;
        await eraseInsights(tx, who.organizationId, site.siteId);
        return { ok: true, value: null };
      });
    },
    async setSharedGoogleAnalytics(context, googleId) {
      const google = googleIdOf(googleId);
      if (google === undefined) return refuse("googleId", "invalid_google_id", BAD_GOOGLE_ID);
      return run("setSharedGoogleAnalytics", context, async (tx, who) => {
        const access = await readAccess(tx, who.organizationId, who.actor);
        if (!access.ok) return access;
        if (!permits(access.value, "system.settings", { on: "organization" })) {
          return refuse("", "not_permitted", "Only a system manager can change this.");
        }
        await writeSharedGoogleId(tx, who.organizationId, google, access.userId);
        return { ok: true, value: Object.freeze({ everySite: google }) };
      });
    },
  };
}
