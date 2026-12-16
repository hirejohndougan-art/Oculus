/**
 * A public site's languages through the service (T-139a4b, D-611; storage:
 * migration 0446). Loaded with `import()` on first use (never at one-request
 * start-up, S-188).
 *
 * **Who.** Reading and changing them take `site.settings` on that site, like
 * its footer credit and search settings (D-218, D-169). Another
 * organization's site, or one the person can't manage, answers
 * `unknown_site`, like a missing one.
 *
 * **What.** `{ offered, default }`: English alone before any change
 * (version 0). Only languages Oculus has a catalog for may be kept (core's
 * `validateSiteLanguages`); a draft catalog still waiting for review may be
 * kept but is never offered to visitors (`awaitingReview` says which), so a
 * site can be ready before the review. Saved from the version read, it
 * takes effect at once (not part of the design draft) and is logged.
 */
import {
  issue,
  isSiteId,
  permits,
  type OrganizationId,
  type SiteId,
  type UserId,
} from "@oculus/core";
import { siteOfOrganization, type Queryable } from "@oculus/db";
import { readAccess } from "./access.js";
import type { Runner } from "./admin.js";
import { own } from "./admin.js";
import type { ServiceRefusal, ServiceResult } from "./service.js";

/** A site's languages as its managers see them. */
export interface SiteLanguagesView {
  /** The languages offered, in the switcher's order. */
  readonly offered: readonly string[];
  /** The one shown when neither the visitor's choice nor their browser decides. */
  readonly default: string;
  /** Pass it as `expectedVersion` when saving (0: never changed; English alone). */
  readonly version: number;
  /** Every language that may be chosen: those Oculus has a catalog for. */
  readonly choices: readonly string[];
  /** Of `choices`, those whose catalog still waits for review: kept, never shown to visitors. */
  readonly awaitingReview: readonly string[];
}

export interface SiteLanguageOperations {
  /** The site's languages (English alone, version 0, before any change). */
  readSiteLanguages(context: unknown, siteId: unknown): Promise<ServiceResult<SiteLanguagesView>>;
  /** Changes them, from the version read; live at once, logged. */
  saveSiteLanguages(
    context: unknown,
    siteId: unknown,
    languages: unknown,
    options: { readonly expectedVersion: unknown },
  ): Promise<ServiceResult<SiteLanguagesView>>;
}

function refusal(path: (string | number)[], code: string, message: string): ServiceRefusal {
  return { ok: false, issues: [issue(path, code, message)] };
}

const UNKNOWN_SITE = (): ServiceRefusal =>
  refusal(["siteId"], "unknown_site", "There is no such site here.");

export function siteLanguageOperations(run: Runner): SiteLanguageOperations {
  async function managedSite(
    tx: Queryable,
    who: { organizationId: OrganizationId; actor: string },
    siteId: unknown,
  ): Promise<{ ok: true; siteId: SiteId; userId: UserId } | ServiceRefusal> {
    const access = await readAccess(tx, who.organizationId, who.actor);
    if (!access.ok) return access;
    if (!isSiteId(siteId) || !(await siteOfOrganization(tx, who.organizationId, siteId))) {
      return UNKNOWN_SITE();
    }
    if (!permits(access.value, "site.settings", { on: "site", siteId })) return UNKNOWN_SITE();
    return { ok: true, siteId, userId: access.userId };
  }

  async function viewOf(stored: {
    readonly offered: readonly string[];
    readonly default: string;
    readonly version: number;
  }): Promise<SiteLanguagesView> {
    const { siteLanguageChoices, LANGUAGES_AWAITING_REVIEW } = await import("@oculus/core/i18n");
    const choices = siteLanguageChoices();
    return Object.freeze({
      offered: stored.offered,
      default: stored.default,
      version: stored.version,
      choices,
      awaitingReview: Object.freeze(choices.filter((l) => LANGUAGES_AWAITING_REVIEW.includes(l))),
    });
  }

  return {
    readSiteLanguages(context, siteId) {
      return run(
        "readSiteLanguages",
        context,
        async (tx, who): Promise<ServiceResult<SiteLanguagesView>> => {
          const site = await managedSite(tx, who, siteId);
          if (!site.ok) return site;
          const { readSiteLanguages } = await import("@oculus/db/on-demand");
          const stored = await readSiteLanguages(tx, who.organizationId, site.siteId);
          if (stored === undefined) return UNKNOWN_SITE();
          return { ok: true, value: await viewOf(stored) };
        },
      );
    },

    saveSiteLanguages(context, siteId, languages, options) {
      return run(
        "saveSiteLanguages",
        context,
        async (tx, who): Promise<ServiceResult<SiteLanguagesView>> => {
          const site = await managedSite(tx, who, siteId);
          if (!site.ok) return site;
          const { validateSiteLanguages } = await import("@oculus/core/i18n");
          const checked = validateSiteLanguages(languages);
          if (!checked.ok) {
            return {
              ok: false,
              issues: checked.issues.map((i) => issue(["languages", ...i.path], i.code, i.message)),
            };
          }
          const expected = own(options, "expectedVersion");
          if (typeof expected !== "number" || !Number.isSafeInteger(expected) || expected < 0) {
            return refusal(
              ["options", "expectedVersion"],
              "invalid_version",
              "Give the version you started from (a whole number; 0 for the first change) as expectedVersion.",
            );
          }
          const { writeSiteLanguages } = await import("@oculus/db/on-demand");
          const written = await writeSiteLanguages(
            tx,
            who.organizationId,
            site.siteId,
            checked.value,
            expected,
            site.userId,
          );
          if (!written.ok) {
            return {
              ok: false,
              issues: written.issues.map((i) => issue(["options", ...i.path], i.code, i.message)),
            };
          }
          return { ok: true, value: await viewOf(written.value) };
        },
      );
    },
  };
}
