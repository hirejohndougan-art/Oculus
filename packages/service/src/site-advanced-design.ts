/**
 * "Advanced design" for a site's page builder through the service (T-131f,
 * D-247; storage: migration 0510).
 *
 * **Who.** Reading it takes `site.settings` on that site (the people who
 * build its pages need to know what the builder offers) or being a system
 * manager. **Changing it is for system managers only** (John's decision 3).
 * Another organization's site, or one the person can't manage, answers
 * `unknown_site`, like a missing one; a site manager who isn't a system
 * manager gets `not_permitted` when changing it.
 *
 * **What.** `{ enabled: boolean }`, off by default (version 0, never
 * changed). Turning it on needs `confirm: true`, after the warning about
 * ADA compliance (`ADVANCED_DESIGN_WARNING`); turning it off needs nothing.
 * Saved from the version read, it takes effect at once (not part of the
 * design draft, D-149) and is written to the change log. Turning it off
 * keeps every page as it is: a builder page holding a value outside the
 * theme can't be published until each is replaced (`advanced_design_off`
 * at publish, themes.ts).
 */
import { issue, isSiteId, permits, type OrganizationId, type SiteId } from "@oculus/core";
import { siteOfOrganization, type Queryable } from "@oculus/db";
// Loaded on demand with this module (T-131t, S-188's budget).
import { readAdvancedDesign, writeAdvancedDesign } from "@oculus/db/on-demand";
import { readAccess } from "./access.js";
import type { Runner } from "./admin.js";
import { own } from "./admin.js";
import type { ServiceRefusal, ServiceResult } from "./service.js";

/** The warning a system manager reads before turning Advanced design on. */
export const ADVANCED_DESIGN_WARNING =
  "Advanced design lets this site's pages use colours, sizes and spacing outside its theme. Choices outside the theme can make pages hard or impossible to use for people with disabilities, and leave the site out of step with the ADA. The builder warns about each one, but won't stop it. Turn it on only if someone will check every warning.";

/** The setting as a site's managers see it. */
export interface AdvancedDesignView {
  /** Whether the builder offers values outside the site's theme. */
  readonly enabled: boolean;
  /** Pass it as `expectedVersion` when saving (0: never changed; off). */
  readonly version: number;
  /** Whether the person reading may change it (system managers only). */
  readonly mayChange: boolean;
}

export interface AdvancedDesignOperations {
  /** Whether the site has Advanced design on (off, version 0, before any change). */
  readAdvancedDesign(context: unknown, siteId: unknown): Promise<ServiceResult<AdvancedDesignView>>;
  /** Turns it on (with `confirm: true`) or off, from the version read; live at once, logged. */
  saveAdvancedDesign(
    context: unknown,
    siteId: unknown,
    enabled: unknown,
    options: { readonly expectedVersion: unknown; readonly confirm?: unknown },
  ): Promise<ServiceResult<AdvancedDesignView>>;
}

function refusal(path: (string | number)[], code: string, message: string): ServiceRefusal {
  return { ok: false, issues: [issue(path, code, message)] };
}

const UNKNOWN_SITE = (): ServiceRefusal =>
  refusal(["siteId"], "unknown_site", "There is no such site here.");

export function advancedDesignOperations(run: Runner): AdvancedDesignOperations {
  async function visibleSite(
    tx: Queryable,
    who: { organizationId: OrganizationId; actor: string },
    siteId: unknown,
  ): Promise<
    | {
        ok: true;
        siteId: SiteId;
        systemManager: boolean;
        userId: Parameters<typeof writeAdvancedDesign>[5];
      }
    | ServiceRefusal
  > {
    const access = await readAccess(tx, who.organizationId, who.actor);
    if (!access.ok) return access;
    if (!isSiteId(siteId) || !(await siteOfOrganization(tx, who.organizationId, siteId))) {
      return UNKNOWN_SITE();
    }
    const systemManager = access.value.systemManager;
    if (!systemManager && !permits(access.value, "site.settings", { on: "site", siteId })) {
      return UNKNOWN_SITE();
    }
    return { ok: true, siteId, systemManager, userId: access.userId };
  }

  return {
    readAdvancedDesign(context, siteId) {
      return run(
        "readAdvancedDesign",
        context,
        async (tx, who): Promise<ServiceResult<AdvancedDesignView>> => {
          const site = await visibleSite(tx, who, siteId);
          if (!site.ok) return site;
          const stored = await readAdvancedDesign(tx, who.organizationId, site.siteId);
          if (stored === undefined) return UNKNOWN_SITE();
          return { ok: true, value: Object.freeze({ ...stored, mayChange: site.systemManager }) };
        },
      );
    },

    saveAdvancedDesign(context, siteId, enabled, options) {
      return run(
        "saveAdvancedDesign",
        context,
        async (tx, who): Promise<ServiceResult<AdvancedDesignView>> => {
          const site = await visibleSite(tx, who, siteId);
          if (!site.ok) return site;
          if (!site.systemManager) {
            return refusal(
              ["enabled"],
              "not_permitted",
              "Only a system manager can turn Advanced design on or off.",
            );
          }
          if (typeof enabled !== "boolean") {
            return refusal(["enabled"], "invalid_enabled", "Say true or false for enabled.");
          }
          const expected = own(options, "expectedVersion");
          if (typeof expected !== "number" || !Number.isSafeInteger(expected) || expected < 0) {
            return refusal(
              ["options", "expectedVersion"],
              "invalid_version",
              "Give the version you started from (a whole number; 0 for the first change) as expectedVersion.",
            );
          }
          const confirm = own(options, "confirm");
          if (confirm !== undefined && typeof confirm !== "boolean") {
            return refusal(["options", "confirm"], "invalid_option", "confirm is true or false.");
          }
          if (enabled && confirm !== true) {
            return refusal(["options", "confirm"], "needs_confirmation", ADVANCED_DESIGN_WARNING);
          }
          const written = await writeAdvancedDesign(
            tx,
            who.organizationId,
            site.siteId,
            enabled,
            expected,
            site.userId,
          );
          if (!written.ok) {
            return {
              ok: false,
              issues: written.issues.map((i) => issue(["options", ...i.path], i.code, i.message)),
            };
          }
          return { ok: true, value: Object.freeze({ ...written.value, mayChange: true }) };
        },
      );
    },
  };
}
