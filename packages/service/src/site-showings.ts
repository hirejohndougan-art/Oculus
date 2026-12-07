/**
 * Showing a published record on more than one of its organization's sites,
 * through the service (T-122, D-288; storage: migration 0298).
 *
 * **What it is.** A published record always shows on its home site. "Show on
 * these sites" adds other sites of the same organization, where it then
 * shows exactly as its home site's public output would show it there
 * (`record_public_on_site`, which every public read goes through). Another
 * organization's site takes a share instead (D-074, D-111).
 *
 * **Who.**
 * - *Showing it on site S* takes both `records.publish` on the record at its
 *   home (the same check as publishing it, `publishPermission`) and
 *   `records.publish` for the whole of S (`holdsForWholeCatalog`): a
 *   publisher of one site can't put records onto a site they don't publish
 *   for, and a publisher of S can't take another site's record onto S.
 * - *Stopping it on S* takes either of the two: the record's own publishers
 *   decide where it goes, and S's publishers decide what their site shows.
 *   Stopping only ever takes something off the public.
 * - *Reading a record's sites* takes being able to edit or publish it.
 * - *A site's lists* (its records shown elsewhere, others' records shown on
 *   it) take `site.settings` there or `records.publish` for the whole site.
 * A record the person can't see is `unknown_record`; a site that isn't the
 * organization's (or, for a site's lists, one they have no say on) is
 * `unknown_site`.
 *
 * **When.** Only while the record is published and on a home site; never on
 * the home site itself. Withdrawing the record, sending it back, publishing
 * it again or moving it to another site ends every showing at once (0298's
 * trigger), so it is shown again on other sites only when someone chooses
 * them again. Each showing and stop is logged with who and when.
 */
import {
  holdsForWholeCatalog,
  isRecordId,
  isSiteId,
  issue,
  permits,
  type Access,
  type OrganizationId,
  type RecordId,
  type SiteId,
} from "@oculus/core";
import {
  deleteShowing,
  insertShowing,
  lockRecord,
  readRecordPlace,
  readSite,
  readWorkflowState,
  SHOWING_HOME_SITE,
  SHOWING_NOT_PUBLISHED,
  showingsOfRecord,
  showingsOfSite,
  sitesOfOrganization,
  type Queryable,
  type SiteShowingEntry,
} from "@oculus/db";
import { RecordAccess, editPermissions, noSuchRecord, readAccess } from "./access.js";
import { hasOnly, own, type Runner } from "./admin.js";
import type { ServiceRefusal, ServiceResult } from "./service.js";

/** A site in a record's "Show on these sites" list. */
export interface RecordSiteChoice {
  readonly siteId: SiteId;
  readonly name: string;
  /** Whether the record shows there now (always true for its home site). */
  readonly shown: boolean;
  /** The record's home site: always shown while published, never changed here. */
  readonly home: boolean;
  /** When it was shown there (not for the home site). */
  readonly shownAt: string | null;
  /** Whether the person may change this site's tick now. */
  readonly canChange: boolean;
}

/** A record's sites as its editor shows them. */
export interface RecordSitesView {
  readonly recordId: RecordId;
  readonly published: boolean;
  readonly sites: readonly RecordSiteChoice[];
}

/** What stopping a showing answers. */
export interface StoppedShowing {
  readonly recordId: RecordId;
  readonly siteId: SiteId;
  readonly shown: false;
}

/** A site's two lists (D-288): its records shown elsewhere, and others' records shown on it. */
export interface SiteShowingsView {
  readonly elsewhere: readonly SiteShowingEntry[];
  readonly here: readonly SiteShowingEntry[];
  /** More than the lists hold (`MAX_SHOWINGS_LIST` each). */
  readonly more: boolean;
}

export interface SiteShowingOperations {
  /** The sites a record shows on, and which ones the person may tick or untick. */
  recordSites(context: unknown, recordId: unknown): Promise<ServiceResult<RecordSitesView>>;
  /** Shows a published record on another site of its organization. */
  showOnSite(
    context: unknown,
    recordId: unknown,
    request: unknown,
  ): Promise<ServiceResult<RecordSitesView>>;
  /**
   * Stops showing a record on a site other than its home site. The answer
   * says only that it no longer shows there: read `recordSites` again for
   * the rest (someone who stopped it as the site's publisher may not see
   * the record at all).
   */
  stopShowingOnSite(
    context: unknown,
    recordId: unknown,
    request: unknown,
  ): Promise<ServiceResult<StoppedShowing>>;
  /** A site's records shown elsewhere, and other sites' records shown on it. */
  siteShowings(context: unknown, siteId: unknown): Promise<ServiceResult<SiteShowingsView>>;
}

function refusal(path: (string | number)[], code: string, message: string): ServiceRefusal {
  return { ok: false, issues: [issue(path, code, message)] };
}

const UNKNOWN_SITE = (): ServiceRefusal =>
  refusal(["siteId"], "unknown_site", "There is no such site here.");
const NOT_PERMITTED = (): ServiceRefusal =>
  refusal([], "not_permitted", "You don't have permission to do this.");
const NOT_PUBLISHED = (): ServiceRefusal =>
  refusal(
    ["recordId"],
    "not_published",
    "Only a published record is shown on other sites. Publish it first.",
  );
const HOME_SITE = (): ServiceRefusal =>
  refusal(["siteId"], "home_site", "A published record always shows on its home site.");

/** Whether `access` may publish everything on `site`. */
function publishesSite(access: Access, site: SiteId): boolean {
  return holdsForWholeCatalog(access, "records.publish", site);
}

interface Who {
  organizationId: OrganizationId;
  actor: string;
}

export function siteShowingOperations(
  run: Runner,
  /**
   * The deployment's `mayChangePublicOutput` (service.ts): asked too before a
   * showing is started, or stopped by the record's own side, so a deployment
   * that narrows who changes public output narrows this as well.
   */
  mayChangePublicOutput?: (
    tx: Queryable,
    request: {
      readonly organizationId: OrganizationId;
      readonly actor: string;
      readonly recordId: RecordId;
      readonly change: "publish" | "withdraw";
    },
  ) => Promise<ServiceRefusal | undefined>,
): SiteShowingOperations {
  /**
   * The record under its row lock, and what the person may do with it: `view`
   * (edit or publish it), `publish` (`records.publish` at its home). Takes
   * the arrangement lock first (scoped grants), then the row `FOR NO KEY
   * UPDATE`, as publishing does (D-065's order), so its state and home site
   * stay as read until COMMIT.
   */
  async function recordFor(
    tx: Queryable,
    who: Who,
    recordId: unknown,
    mode: "read" | "write",
  ): Promise<
    | {
        ok: true;
        access: Access;
        userId: Parameters<typeof insertShowing>[4];
        recordId: RecordId;
        homeSiteId: SiteId | null;
        published: boolean;
        publishes: boolean;
      }
    | ServiceRefusal
  > {
    if (!isRecordId(recordId)) {
      return refusal(["recordId"], "invalid_id", "A record ID is a lowercase version 4 UUID.");
    }
    const access = await readAccess(tx, who.organizationId, who.actor, { lock: true });
    if (!access.ok) return access;
    const checker = new RecordAccess(tx, who.organizationId, access.value, mode);
    await checker.settle();
    if (
      (await lockRecord(
        tx,
        who.organizationId,
        recordId,
        mode === "write" ? "no_key_update" : "share",
      )) === undefined
    ) {
      return noSuchRecord();
    }
    const place = await readRecordPlace(tx, who.organizationId, recordId);
    if (place === undefined) return noSuchRecord();
    const position = {
      kind: place.kind,
      id: recordId,
      parentId: place.parentId,
      represents: place.represents,
      siteId: place.siteId,
    };
    const seen = await checker.onRecord(position, []);
    if (seen) return seen;
    const publishes = (await checker.onRecord(position, ["records.publish"])) === undefined;
    const edits = (await checker.onRecord(position, [], editPermissions(place.kind))) === undefined;
    if (!publishes && !edits) return NOT_PERMITTED();
    const state = await readWorkflowState(tx, who.organizationId, recordId);
    return {
      ok: true,
      access: access.value,
      userId: access.userId,
      recordId,
      homeSiteId: place.siteId,
      published: state?.state === "published" && place.siteId !== null,
      publishes,
    };
  }

  async function view(
    tx: Queryable,
    who: Who,
    found: {
      access: Access;
      recordId: RecordId;
      homeSiteId: SiteId | null;
      published: boolean;
      publishes: boolean;
    },
  ): Promise<RecordSitesView> {
    const shown = new Map(
      (await showingsOfRecord(tx, who.organizationId, found.recordId)).map((s) => [s.siteId, s]),
    );
    const sites: RecordSiteChoice[] = [];
    for (const site of await sitesOfOrganization(tx, who.organizationId)) {
      const home = site.id === found.homeSiteId;
      const showing = shown.get(site.id);
      const mayPublishHere = publishesSite(found.access, site.id);
      const canChange =
        !home &&
        found.published &&
        (showing !== undefined
          ? found.publishes || mayPublishHere
          : found.publishes && mayPublishHere);
      // Sites the person has no part in are listed only when the record
      // shows there, or it's home: they can't tick them anyway.
      if (!home && showing === undefined && !canChange) continue;
      sites.push(
        Object.freeze({
          siteId: site.id,
          name: site.name,
          shown: home ? found.published : showing !== undefined,
          home,
          shownAt: showing?.shownAt ?? null,
          canChange,
        }),
      );
    }
    return Object.freeze({
      recordId: found.recordId,
      published: found.published,
      sites: Object.freeze(sites),
    });
  }

  /** `{ siteId }` of the organization, or why not. */
  async function siteOf(
    tx: Queryable,
    who: Who,
    request: unknown,
  ): Promise<{ ok: true; siteId: SiteId } | ServiceRefusal> {
    if (!hasOnly(request, ["siteId"])) {
      return refusal(["request"], "invalid_request", "Give { siteId }.");
    }
    const siteId = own(request, "siteId");
    if (!isSiteId(siteId)) {
      return refusal(["siteId"], "invalid_id", "A site ID is a lowercase version 4 UUID.");
    }
    if ((await readSite(tx, who.organizationId, siteId)) === undefined) return UNKNOWN_SITE();
    return { ok: true, siteId };
  }

  /** The database's own refusals (0298), as the service's. */
  function databaseRefusal(error: unknown): ServiceRefusal | undefined {
    if (typeof error !== "object" || error === null) return undefined;
    const constraint = (error as { constraint?: unknown }).constraint;
    if (constraint === SHOWING_NOT_PUBLISHED) return NOT_PUBLISHED();
    if (constraint === SHOWING_HOME_SITE) return HOME_SITE();
    return undefined;
  }

  return {
    recordSites(context, recordId) {
      return run("recordSites", context, async (tx, who) => {
        const found = await recordFor(tx, who, recordId, "read");
        if (!found.ok) return found;
        return { ok: true, value: await view(tx, who, found) };
      });
    },

    showOnSite(context, recordId, request) {
      return run("showOnSite", context, async (tx, who) => {
        const found = await recordFor(tx, who, recordId, "write");
        if (!found.ok) return found;
        const site = await siteOf(tx, who, request);
        if (!site.ok) return site;
        if (!found.publishes || !publishesSite(found.access, site.siteId)) return NOT_PERMITTED();
        const hook = await mayChangePublicOutput?.(tx, {
          organizationId: who.organizationId,
          actor: who.actor,
          recordId: found.recordId,
          change: "publish",
        });
        if (hook) return hook;
        if (!found.published) return NOT_PUBLISHED();
        if (site.siteId === found.homeSiteId) return HOME_SITE();
        try {
          await insertShowing(tx, who.organizationId, found.recordId, site.siteId, found.userId);
        } catch (error) {
          const refused = databaseRefusal(error);
          if (refused) return refused;
          throw error;
        }
        return { ok: true, value: await view(tx, who, found) };
      });
    },

    stopShowingOnSite(context, recordId, request) {
      return run("stopShowingOnSite", context, async (tx, who) => {
        if (!isRecordId(recordId)) {
          return refusal(["recordId"], "invalid_id", "A record ID is a lowercase version 4 UUID.");
        }
        const access = await readAccess(tx, who.organizationId, who.actor, { lock: true });
        if (!access.ok) return access;
        const site = await siteOf(tx, who, request);
        if (!site.ok) return site;
        const stopped = Object.freeze({ recordId, siteId: site.siteId, shown: false as const });
        // The arrangement lock (scoped grants), then the row: D-065's order.
        await new RecordAccess(tx, who.organizationId, access.value, "write").settle();
        if ((await lockRecord(tx, who.organizationId, recordId)) === undefined) {
          return noSuchRecord();
        }
        // The site's own publishers may take off it what shows there, even a
        // record they can't open at its home site: it is public on their
        // site, so stopping it tells them nothing new.
        if (
          publishesSite(access.value, site.siteId) &&
          (await deleteShowing(tx, who.organizationId, recordId, site.siteId, access.userId))
        ) {
          return { ok: true, value: stopped };
        }
        // Otherwise the record's own side: someone who may publish it.
        const found = await recordFor(tx, who, recordId, "write");
        if (!found.ok) return found;
        if (!found.publishes && !publishesSite(found.access, site.siteId)) return NOT_PERMITTED();
        if (site.siteId === found.homeSiteId) return HOME_SITE();
        if (!publishesSite(found.access, site.siteId)) {
          const hook = await mayChangePublicOutput?.(tx, {
            organizationId: who.organizationId,
            actor: who.actor,
            recordId: found.recordId,
            change: "withdraw",
          });
          if (hook) return hook;
        }
        // Not shown there: nothing to stop.
        await deleteShowing(tx, who.organizationId, found.recordId, site.siteId, found.userId);
        return { ok: true, value: stopped };
      });
    },

    siteShowings(context, siteId) {
      return run("siteShowings", context, async (tx, who) => {
        const access = await readAccess(tx, who.organizationId, who.actor);
        if (!access.ok) return access;
        if (!isSiteId(siteId) || (await readSite(tx, who.organizationId, siteId)) === undefined) {
          return UNKNOWN_SITE();
        }
        // Staff titles are listed: only someone who sees the whole of the
        // site's catalog, and manages or publishes it, reads them.
        if (
          (!permits(access.value, "site.settings", { on: "site", siteId }) &&
            !publishesSite(access.value, siteId)) ||
          !holdsForWholeCatalog(access.value, "records.view", siteId)
        ) {
          return UNKNOWN_SITE();
        }
        return { ok: true, value: await showingsOfSite(tx, who.organizationId, siteId) };
      });
    },
  };
}
