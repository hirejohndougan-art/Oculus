/**
 * A site's broken links (T-209c, D-1101), for the people who manage it: the
 * list, and asking for a check at the next background run. Loaded on first
 * use (S-188). Anyone else is answered as for a site that isn't there.
 */
import { isSiteId, issue, permits, type OrganizationId, type SiteId } from "@oculus/core";
import { siteOfOrganization, type Queryable } from "@oculus/db";
import { checkLinksAgain, readBrokenLinks, type BrokenLinks } from "@oculus/db/link-checks";
import { readAccess } from "./access.js";
import type { Runner } from "./admin.js";
import type { ServiceResult } from "./service.js";

export interface LinkCheckOperations {
  siteBrokenLinks(context: unknown, siteId: unknown): Promise<ServiceResult<BrokenLinks>>;
  /** The site's pages are read, and the links told of asked again, at the next background run. */
  checkSiteLinks(context: unknown, siteId: unknown): Promise<ServiceResult<BrokenLinks>>;
}

export function linkCheckOperations(run: Runner): LinkCheckOperations {
  const managed = async (
    tx: Queryable,
    who: { readonly organizationId: OrganizationId; readonly actor: string },
    siteId: unknown,
  ): Promise<ServiceResult<SiteId>> => {
    const access = await readAccess(tx, who.organizationId, who.actor);
    if (!access.ok) return access;
    if (
      !isSiteId(siteId) ||
      !(await siteOfOrganization(tx, who.organizationId, siteId)) ||
      !permits(access.value, "site.settings", { on: "site", siteId })
    ) {
      return { ok: false, issues: [issue(["siteId"], "unknown_site", "There is no such site.")] };
    }
    return { ok: true, value: siteId };
  };
  return {
    siteBrokenLinks(context, siteId) {
      return run("siteBrokenLinks", context, async (tx, who) => {
        const site = await managed(tx, who, siteId);
        if (!site.ok) return site;
        return { ok: true, value: await readBrokenLinks(tx, who.organizationId, site.value) };
      });
    },
    checkSiteLinks(context, siteId) {
      return run("checkSiteLinks", context, async (tx, who) => {
        const site = await managed(tx, who, siteId);
        if (!site.ok) return site;
        await checkLinksAgain(tx, who.organizationId, site.value);
        return { ok: true, value: await readBrokenLinks(tx, who.organizationId, site.value) };
      });
    },
  };
}
