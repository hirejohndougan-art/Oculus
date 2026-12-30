/**
 * A site's public access through the service (T-080f2, D-152): `open`,
 * `password` (visitors enter the site's password, D-128) or `restricted`.
 * Read and changed by the site's own managers (`site.settings` on that
 * site) and system managers; any other site, another organization's and
 * none answer `unknown_site` alike. The API asks for a recent sign-in
 * before a change (T-080f4's route), as for other settings.
 *
 * Each change raises the setting's version (an edit names the version it
 * started from), is logged (`site_public_access_events`) and, leaving
 * `password`, ends every visitor's unlock of the site, all in the
 * operation's transaction (db `writePublicAccess`). Visitors' unlocks
 * themselves are the public host's (db `unlockSiteForVisitor`, T-080f3).
 */
import {
  isPublicAccess,
  isSiteId,
  issue,
  permits,
  type Access,
  type OrganizationId,
  type PublicAccess,
  type SiteId,
  type UserId,
} from "@oculus/core";
import {
  readPublicAccess,
  siteOfOrganization,
  writePublicAccess,
  type PublicAccessState,
  type Queryable,
} from "@oculus/db";
import { readAccess } from "./access.js";
import { own, type Runner } from "./admin.js";
import type { ServiceRefusal, ServiceResult } from "./service.js";

export interface SitePublicAccessOperations {
  /** The site's public access, and what visitors get (`effective`). */
  readSitePublicAccess(
    context: unknown,
    siteId: unknown,
  ): Promise<ServiceResult<PublicAccessState>>;
  /**
   * Sets the site's public access (`open`, `password` or `restricted`),
   * from the version read (`expectedVersion`, 0 when never set).
   */
  setSitePublicAccess(
    context: unknown,
    siteId: unknown,
    access: unknown,
    options: { readonly expectedVersion: unknown },
  ): Promise<ServiceResult<PublicAccessState>>;
}

function refusal(path: (string | number)[], code: string, message: string): ServiceRefusal {
  return { ok: false, issues: [issue(path, code, message)] };
}

const UNKNOWN_SITE = (): ServiceRefusal =>
  refusal(["siteId"], "unknown_site", "There is no such site here.");

export function sitePublicAccessOperations(run: Runner): SitePublicAccessOperations {
  /** The person and the site, if they may manage it; otherwise the one refusal. */
  async function managed(
    tx: Queryable,
    who: { organizationId: OrganizationId; actor: string },
    siteId: unknown,
  ): Promise<{ ok: true; siteId: SiteId; userId: UserId } | ServiceRefusal> {
    const access = await readAccess(tx, who.organizationId, who.actor);
    if (!access.ok) return access;
    if (!isSiteId(siteId) || !(await siteOfOrganization(tx, who.organizationId, siteId))) {
      return UNKNOWN_SITE();
    }
    const a: Access = access.value;
    if (!permits(a, "site.settings", { on: "site", siteId })) return UNKNOWN_SITE();
    return { ok: true, siteId, userId: access.userId };
  }

  return {
    readSitePublicAccess(context, siteId) {
      return run("readSitePublicAccess", context, async (tx, who) => {
        const site = await managed(tx, who, siteId);
        if (!site.ok) return site;
        const state = await readPublicAccess(tx, who.organizationId, site.siteId);
        return state === undefined ? UNKNOWN_SITE() : { ok: true, value: state };
      });
    },

    setSitePublicAccess(context, siteId, access, options) {
      return run("setSitePublicAccess", context, async (tx, who) => {
        const site = await managed(tx, who, siteId);
        if (!site.ok) return site;
        const expected = own(options, "expectedVersion");
        if (typeof expected !== "number" || !Number.isSafeInteger(expected) || expected < 0) {
          return refusal(
            ["options", "expectedVersion"],
            "invalid_version",
            "Give the version you started from (a whole number; 0 when never set) as expectedVersion.",
          );
        }
        if (!isPublicAccess(access)) {
          return refusal(
            ["access"],
            "invalid_access",
            "A site's public access is open, password or restricted.",
          );
        }
        if (access !== "restricted") {
          // A site in the trash stays closed until it is put back (S-3350).
          const { openSiteDeletion } = await import("@oculus/db/on-demand");
          if ((await openSiteDeletion(tx, who.organizationId, site.siteId))?.state === "trash") {
            return refusal(["access"], "in_trash", "This site is in the trash. Put it back first.");
          }
        }
        const written = await writePublicAccess(
          tx,
          who.organizationId,
          site.siteId,
          access satisfies PublicAccess,
          expected,
          site.userId,
        );
        if (!written.ok) {
          return {
            ok: false,
            issues: written.issues.map((i) => issue(["options", ...i.path], i.code, i.message)),
          };
        }
        const state = await readPublicAccess(tx, who.organizationId, site.siteId);
        return state === undefined ? UNKNOWN_SITE() : { ok: true, value: state };
      });
    },
  };
}
