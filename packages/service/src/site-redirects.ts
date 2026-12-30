/**
 * A site's redirects from old links through the service (T-088a, D-167;
 * core: site-redirects.ts; storage: migration 0233).
 *
 * **Who.** Listing, adding, changing and removing a site's redirects take
 * `site.settings` on that site, like its design (T-084, D-149): another
 * organization's site, or one the person can't manage, answers
 * `unknown_site`, like a missing one.
 *
 * **What.** Each redirect is checked by core (`validateSiteRedirect`):
 * an old path on the site's own address to a path on the same site, never
 * a whole web address (no open redirect). Redirects are live as soon as
 * they are saved, not drafted with the design: they act only on links that
 * would otherwise be "page not found". At most `MAX_SITE_REDIRECTS` a site.
 * A change names the old path; there is no version (the last save wins,
 * and the list shows who changed each one and when).
 */
import {
  isSiteId,
  issue,
  MAX_SITE_REDIRECTS,
  permits,
  redirectFromPath,
  validateSiteRedirect,
  type OrganizationId,
  type SiteId,
  type UserId,
} from "@oculus/core";
import {
  countSiteRedirects,
  deleteSiteRedirect,
  listSiteRedirects,
  MAX_REDIRECT_PAGE,
  readSiteRedirect,
  siteOfOrganization,
  writeSiteRedirect,
  type Queryable,
  type StoredSiteRedirect,
} from "@oculus/db";
import { readAccess } from "./access.js";
import type { Runner } from "./admin.js";
import type { ServiceRefusal, ServiceResult } from "./service.js";

export interface SiteRedirectPage {
  readonly redirects: readonly StoredSiteRedirect[];
  /** How many redirects the site has in all. */
  readonly total: number;
  /** Pass as `after` for the next page; `null` on the last. */
  readonly next: string | null;
}

export interface SiteRedirectOperations {
  /** One page of the site's redirects, by old path (200 a page). */
  listSiteRedirects(
    context: unknown,
    siteId: unknown,
    options?: { readonly after?: unknown },
  ): Promise<ServiceResult<SiteRedirectPage>>;
  /**
   * Adds a redirect (`create`: refused if the old path already has one) or
   * changes where one goes (`replace`: refused if it has none).
   */
  saveSiteRedirect(
    context: unknown,
    siteId: unknown,
    redirect: unknown,
    options: { readonly mode: "create" | "replace" },
  ): Promise<ServiceResult<StoredSiteRedirect>>;
  /** Removes the redirect from an old path. */
  removeSiteRedirect(
    context: unknown,
    siteId: unknown,
    from: unknown,
  ): Promise<ServiceResult<{ readonly removed: true }>>;
}

function refusal(path: (string | number)[], code: string, message: string): ServiceRefusal {
  return { ok: false, issues: [issue(path, code, message)] };
}

const UNKNOWN_SITE = (): ServiceRefusal =>
  refusal(["siteId"], "unknown_site", "There is no such site here.");
/** The most redirects followed one after another: browsers give up at about this many. */
const MOST_STEPS = 20;

/**
 * The old link whose redirect would send a visitor of this one back to where
 * they started (S-1924), or undefined when the way ends somewhere.
 */
async function leadsBack(
  tx: Queryable,
  org: OrganizationId,
  site: SiteId,
  redirect: { readonly from: string; readonly to: string },
): Promise<string | undefined> {
  let at = redirectFromPath(redirect.to);
  for (let step = 0; at !== undefined && step < MOST_STEPS; step += 1) {
    const next = await readSiteRedirect(tx, org, site, at);
    if (next === undefined) return undefined;
    const to = redirectFromPath(next.to);
    if (to === redirect.from) return at;
    at = to;
  }
  return undefined;
}

const UNKNOWN_REDIRECT = (): ServiceRefusal =>
  refusal(["from"], "unknown_redirect", "This site has no redirect from that old link.");

export function siteRedirectOperations(run: Runner): SiteRedirectOperations {
  /** The site, if it is the organization's and the person may manage it. */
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
    // One the person can't manage answers like a missing one.
    if (!permits(access.value, "site.settings", { on: "site", siteId })) return UNKNOWN_SITE();
    return { ok: true, siteId, userId: access.userId };
  }

  return {
    listSiteRedirects(context, siteId, options = {}) {
      return run("listSiteRedirects", context, async (tx, who) => {
        const site = await managedSite(tx, who, siteId);
        if (!site.ok) return site;
        const after = options.after;
        if (after !== undefined && (typeof after !== "string" || after.length > 500)) {
          return refusal(["after"], "invalid_request", "Not a place in the list.");
        }
        const redirects = await listSiteRedirects(tx, who.organizationId, site.siteId, {
          ...(after === undefined ? {} : { after }),
          limit: MAX_REDIRECT_PAGE + 1,
        });
        const more = redirects.length > MAX_REDIRECT_PAGE;
        const shown = more ? redirects.slice(0, MAX_REDIRECT_PAGE) : redirects;
        return {
          ok: true,
          value: Object.freeze({
            redirects: Object.freeze(shown),
            total: await countSiteRedirects(tx, who.organizationId, site.siteId),
            next: more ? (shown[shown.length - 1]?.from ?? null) : null,
          }),
        };
      });
    },

    saveSiteRedirect(context, siteId, redirect, options) {
      return run("saveSiteRedirect", context, async (tx, who) => {
        const site = await managedSite(tx, who, siteId);
        if (!site.ok) return site;
        // Typed callers only, but an API route may pass anything along.
        const mode: unknown = options.mode;
        if (mode !== "create" && mode !== "replace") {
          return refusal(["mode"], "invalid_request", "A redirect is added or replaced.");
        }
        const checked = validateSiteRedirect(redirect);
        if (!checked.ok) return { ok: false, issues: checked.issues };
        if (
          options.mode === "create" &&
          (await countSiteRedirects(tx, who.organizationId, site.siteId)) >= MAX_SITE_REDIRECTS
        ) {
          return refusal(
            ["from"],
            "too_many_redirects",
            `A site has at most ${MAX_SITE_REDIRECTS.toLocaleString("en-US")} redirects. Remove some first.`,
          );
        }
        const back = await leadsBack(tx, who.organizationId, site.siteId, checked.value);
        if (back !== undefined) {
          return refusal(
            ["to"],
            "redirect_loop",
            `The redirect from ${back} leads back to this old link, so visitors would go round and never arrive. Change or remove that one first.`,
          );
        }
        return writeSiteRedirect(
          tx,
          who.organizationId,
          site.siteId,
          checked.value,
          options.mode,
          site.userId,
        );
      });
    },

    removeSiteRedirect(context, siteId, from) {
      return run("removeSiteRedirect", context, async (tx, who) => {
        const site = await managedSite(tx, who, siteId);
        if (!site.ok) return site;
        const path = typeof from === "string" ? redirectFromPath(from) : undefined;
        if (path === undefined) return UNKNOWN_REDIRECT();
        if (!(await deleteSiteRedirect(tx, who.organizationId, site.siteId, path))) {
          return UNKNOWN_REDIRECT();
        }
        return { ok: true, value: Object.freeze({ removed: true as const }) };
      });
    },
  };
}
