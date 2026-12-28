/**
 * A site's search and sharing settings through the service (T-088c1,
 * D-169; storage: migration 0234).
 *
 * **Who.** Reading and saving them take `site.settings` on that site, like
 * its theme settings and logo (D-135, D-138): another organization's site,
 * or one the person can't manage, answers `unknown_site`, like a missing
 * one.
 *
 * **What.** `{ indexing: "allow" | "ask_not", description, categoryIcons?,
 * favicon? }` (the site's own icon, S-161, D-499: one of its images), checked whole
 * by core (`validateSiteSearchSettings`) before it is written and again
 * when read. Saved from the version read (0 the first time), they take
 * effect at once: they aren't part of the design draft (D-149), since
 * asking search engines to stay away should not wait for a publish.
 */
import {
  DEFAULT_SITE_SEARCH,
  faviconProblem,
  issue,
  isSiteId,
  permits,
  validateSiteSearchSettings,
  type OrganizationId,
  type SiteId,
  type SiteSearchSettings,
} from "@oculus/core";
import {
  readSiteMedia,
  readSiteSearch,
  siteOfOrganization,
  writeSiteSearch,
  type Queryable,
} from "@oculus/db";
import { readAccess } from "./access.js";
import type { Runner } from "./admin.js";
import { own } from "./admin.js";
import type { ServiceRefusal, ServiceResult } from "./service.js";

/** A site's search and sharing settings as its managers see them. */
export interface SiteSearchView {
  readonly settings: SiteSearchSettings;
  /** Pass it as `expectedVersion` when saving (0: never saved; the defaults). */
  readonly version: number;
}

export interface SiteSearchOperations {
  /** The site's search and sharing settings (the defaults, version 0, before any). */
  readSiteSearch(context: unknown, siteId: unknown): Promise<ServiceResult<SiteSearchView>>;
  /** Saves them, from the version read; live at once. */
  saveSiteSearch(
    context: unknown,
    siteId: unknown,
    settings: unknown,
    options: { readonly expectedVersion: unknown },
  ): Promise<ServiceResult<SiteSearchView>>;
}

function refusal(path: (string | number)[], code: string, message: string): ServiceRefusal {
  return { ok: false, issues: [issue(path, code, message)] };
}

const UNKNOWN_SITE = (): ServiceRefusal =>
  refusal(["siteId"], "unknown_site", "There is no such site here.");
const UNREADABLE = (): ServiceRefusal =>
  refusal(
    ["settings"],
    "unreadable_search_settings",
    "This site's search settings can't be read now. Save them again.",
  );
const BAD_VERSION = (): ServiceRefusal =>
  refusal(
    ["options", "expectedVersion"],
    "invalid_version",
    "Give the version you started from (a whole number; 0 for the first save) as expectedVersion.",
  );

export function siteSearchOperations(run: Runner): SiteSearchOperations {
  /** The site and its saver, if it is the organization's and the person may manage it. */
  async function managedSite(
    tx: Queryable,
    who: { organizationId: OrganizationId; actor: string },
    siteId: unknown,
  ): Promise<
    { ok: true; siteId: SiteId; userId: Parameters<typeof writeSiteSearch>[5] } | ServiceRefusal
  > {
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
    readSiteSearch(context, siteId) {
      return run(
        "readSiteSearch",
        context,
        async (tx, who): Promise<ServiceResult<SiteSearchView>> => {
          const site = await managedSite(tx, who, siteId);
          if (!site.ok) return site;
          const stored = await readSiteSearch(tx, who.organizationId, site.siteId);
          if (stored.version === 0) {
            return {
              ok: true,
              value: Object.freeze({ settings: DEFAULT_SITE_SEARCH, version: 0 }),
            };
          }
          const checked = validateSiteSearchSettings(stored.document);
          if (!checked.ok) return UNREADABLE();
          return {
            ok: true,
            value: Object.freeze({ settings: checked.value, version: stored.version }),
          };
        },
      );
    },

    saveSiteSearch(context, siteId, settings, options) {
      return run(
        "saveSiteSearch",
        context,
        async (tx, who): Promise<ServiceResult<SiteSearchView>> => {
          const site = await managedSite(tx, who, siteId);
          if (!site.ok) return site;
          const expected = own(options, "expectedVersion");
          if (typeof expected !== "number" || !Number.isSafeInteger(expected) || expected < 0) {
            return BAD_VERSION();
          }
          const checked = validateSiteSearchSettings(settings);
          if (!checked.ok) {
            return {
              ok: false,
              issues: checked.issues.map((i) => issue(["settings", ...i.path], i.code, i.message)),
            };
          }
          // The site's own icon (S-161, D-499) is one of this site's images that fits.
          if (checked.value.favicon !== undefined) {
            const image = await readSiteMedia(
              tx,
              who.organizationId,
              site.siteId,
              checked.value.favicon,
            );
            if (image === undefined) {
              return refusal(
                ["settings", "favicon"],
                "unknown_favicon",
                "The icon must be one of this site's images. Add it under Pictures first.",
              );
            }
            const problem = faviconProblem(image);
            if (problem !== undefined) {
              return refusal(["settings", "favicon"], "unfit_favicon", problem);
            }
          }
          // The picture people see when they share a link (S-2860).
          const { shareImage } = checked.value;
          if (
            shareImage !== undefined &&
            (await readSiteMedia(tx, who.organizationId, site.siteId, shareImage)) === undefined
          ) {
            return refusal(
              ["settings", "shareImage"],
              "unknown_media",
              "This site has no such picture. Add it under Pictures first.",
            );
          }
          const written = await writeSiteSearch(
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
          return {
            ok: true,
            value: Object.freeze({ settings: checked.value, version: written.value.version }),
          };
        },
      );
    },
  };
}
