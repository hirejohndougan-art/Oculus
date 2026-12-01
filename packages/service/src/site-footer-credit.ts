/**
 * "Powered by Oculus" in a public site's footer through the service (T-108,
 * D-218; storage: migration 0267).
 *
 * **Who.** Reading and changing it take `site.settings` on that site, like
 * its search settings and theme (D-169, D-135): the people who may change
 * the site's design. Another organization's site, or one the person can't
 * manage, answers `unknown_site`, like a missing one.
 *
 * **What.** `{ shown: boolean }`, on by default (version 0, never changed).
 * Saved from the version read, it takes effect at once (not part of the
 * design draft, D-149) and is written to the change log.
 */
import { issue, isSiteId, permits, type OrganizationId, type SiteId } from "@oculus/core";
import {
  readFooterCredit,
  siteOfOrganization,
  writeFooterCredit,
  type Queryable,
} from "@oculus/db";
import { readAccess } from "./access.js";
import type { Runner } from "./admin.js";
import { own } from "./admin.js";
import type { ServiceRefusal, ServiceResult } from "./service.js";

/** The setting as a site's managers see it. */
export interface FooterCreditView {
  /** Whether the footer ends with "Powered by Oculus". */
  readonly shown: boolean;
  /** Pass it as `expectedVersion` when saving (0: never changed; shown). */
  readonly version: number;
}

export interface FooterCreditOperations {
  /** Whether the site's footer shows "Powered by Oculus" (shown, version 0, before any change). */
  readFooterCredit(context: unknown, siteId: unknown): Promise<ServiceResult<FooterCreditView>>;
  /** Turns it on or off, from the version read; live at once, logged. */
  saveFooterCredit(
    context: unknown,
    siteId: unknown,
    shown: unknown,
    options: { readonly expectedVersion: unknown },
  ): Promise<ServiceResult<FooterCreditView>>;
}

function refusal(path: (string | number)[], code: string, message: string): ServiceRefusal {
  return { ok: false, issues: [issue(path, code, message)] };
}

const UNKNOWN_SITE = (): ServiceRefusal =>
  refusal(["siteId"], "unknown_site", "There is no such site here.");

export function footerCreditOperations(run: Runner): FooterCreditOperations {
  async function managedSite(
    tx: Queryable,
    who: { organizationId: OrganizationId; actor: string },
    siteId: unknown,
  ): Promise<
    { ok: true; siteId: SiteId; userId: Parameters<typeof writeFooterCredit>[5] } | ServiceRefusal
  > {
    const access = await readAccess(tx, who.organizationId, who.actor);
    if (!access.ok) return access;
    if (!isSiteId(siteId) || !(await siteOfOrganization(tx, who.organizationId, siteId))) {
      return UNKNOWN_SITE();
    }
    if (!permits(access.value, "site.settings", { on: "site", siteId })) return UNKNOWN_SITE();
    return { ok: true, siteId, userId: access.userId };
  }

  return {
    readFooterCredit(context, siteId) {
      return run(
        "readFooterCredit",
        context,
        async (tx, who): Promise<ServiceResult<FooterCreditView>> => {
          const site = await managedSite(tx, who, siteId);
          if (!site.ok) return site;
          const stored = await readFooterCredit(tx, who.organizationId, site.siteId);
          if (stored === undefined) return UNKNOWN_SITE();
          return { ok: true, value: Object.freeze({ ...stored }) };
        },
      );
    },

    saveFooterCredit(context, siteId, shown, options) {
      return run(
        "saveFooterCredit",
        context,
        async (tx, who): Promise<ServiceResult<FooterCreditView>> => {
          const site = await managedSite(tx, who, siteId);
          if (!site.ok) return site;
          if (typeof shown !== "boolean") {
            return refusal(["shown"], "invalid_shown", "Say true or false for shown.");
          }
          const expected = own(options, "expectedVersion");
          if (typeof expected !== "number" || !Number.isSafeInteger(expected) || expected < 0) {
            return refusal(
              ["options", "expectedVersion"],
              "invalid_version",
              "Give the version you started from (a whole number; 0 for the first change) as expectedVersion.",
            );
          }
          const written = await writeFooterCredit(
            tx,
            who.organizationId,
            site.siteId,
            shown,
            expected,
            site.userId,
          );
          if (!written.ok) {
            return {
              ok: false,
              issues: written.issues.map((i) => issue(["options", ...i.path], i.code, i.message)),
            };
          }
          return { ok: true, value: written.value };
        },
      );
    },
  };
}
