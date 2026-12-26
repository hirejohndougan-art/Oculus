/**
 * Revisions of builder pages through the service (T-131c2, D-247; storage:
 * migration 0561). Every publish keeps each changed builder page's layout
 * (themes.ts, `publishSiteDesign`); here a site's managers list a page's
 * revisions, read one with what changed between it and the page as it is
 * now (the pages' draft when there is one, else the live pages), and
 * restore one into the pages' draft, never straight to the live site.
 * Restoring is logged.
 *
 * **Who.** `site.settings` on the site, as every part of its design. Another
 * organization's site, or one the person can't manage, answers
 * `unknown_site`; a page or revision that isn't there answers
 * `unknown_revision`.
 */
import {
  isRecordId,
  isSiteId,
  issue,
  permits,
  type BlueprintPage,
  type OrganizationId,
  type PageLayout,
  type SiteId,
  type SitePage,
  type UserId,
} from "@oculus/core";
import { validateSitePage, validateBlueprint, validatePageLayout } from "@oculus/core/site-checks";
import { siteOfOrganization, type Queryable } from "@oculus/db";
// Loaded on demand with this module (T-131t, S-188's budget).
import {
  insertPageRevisionRestore,
  listPageRevisions,
  readPageRevision,
  readSiteParts,
  type PageRevisionEntry,
} from "@oculus/db/on-demand";
import {
  compareLayouts,
  isBlueprintStored,
  withRestoredLayout,
  type LayoutChange,
} from "@oculus/core/builder-revisions";
import { readAccess } from "./access.js";
import type { Runner } from "./admin.js";
import { own } from "./admin.js";
import type { ServiceRefusal, ServiceResult } from "./service.js";

/**
 * A revision with its layout (or, from Blueprint's editor, its elements:
 * T-199d) and what changed from it to the page as it is now.
 */
export interface PageRevisionView extends PageRevisionEntry {
  readonly layout?: PageLayout;
  readonly blueprint?: BlueprintPage;
  /** From this revision to the page now (empty when the page isn't a builder page now). */
  readonly changes: readonly LayoutChange[];
}

export interface PageRevisionOperations {
  /** A page's revisions, newest first. */
  listPageRevisions(
    context: unknown,
    siteId: unknown,
    pageId: unknown,
  ): Promise<ServiceResult<readonly PageRevisionEntry[]>>;
  /** One revision, compared with the page as it is now (its draft, else live). */
  readPageRevision(
    context: unknown,
    siteId: unknown,
    pageId: unknown,
    revision: unknown,
  ): Promise<ServiceResult<PageRevisionView>>;
  /**
   * Puts a revision's layout back on its page in the pages' draft, from the
   * page's version read (T-208c); logged. The page must still be
   * one of the site's pages.
   */
  restorePageRevision(
    context: unknown,
    siteId: unknown,
    pageId: unknown,
    revision: unknown,
    options: { readonly expectedVersion: unknown },
  ): Promise<ServiceResult<{ readonly version: number }>>;
}

function refusal(path: (string | number)[], code: string, message: string): ServiceRefusal {
  return { ok: false, issues: [issue(path, code, message)] };
}

const UNKNOWN_SITE = (): ServiceRefusal =>
  refusal(["siteId"], "unknown_site", "There is no such site here.");
const UNKNOWN_REVISION = (): ServiceRefusal =>
  refusal(["revision"], "unknown_revision", "This page has no such revision.");

function checkedLayout(value: unknown): PageLayout | BlueprintPage | undefined {
  const read = isBlueprintStored(value) ? validateBlueprint(value) : validatePageLayout(value);
  return read.ok ? read.value : undefined;
}

export function pageRevisionOperations(run: Runner): PageRevisionOperations {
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

  /** The page as it is now: the draft's, else the live one, with its version. */
  async function currentPage(
    tx: Queryable,
    organizationId: OrganizationId,
    siteId: SiteId,
    pageId: string,
  ): Promise<{ readonly page: SitePage; readonly version: number } | undefined> {
    if (!isRecordId(pageId)) return undefined;
    const [part] = await readSiteParts(tx, organizationId, siteId, [pageId]);
    if (part?.kind !== "page" || part.document === null) return undefined;
    const read = validateSitePage(part.document);
    return read.ok ? { page: read.value, version: part.version } : undefined;
  }

  function revisionNumber(value: unknown): number | undefined {
    const n = typeof value === "string" && /^\d{1,9}$/.test(value) ? Number(value) : value;
    return typeof n === "number" && Number.isSafeInteger(n) && n >= 1 ? n : undefined;
  }

  return {
    listPageRevisions(context, siteId, pageId) {
      return run("listPageRevisions", context, async (tx, who) => {
        const site = await managedSite(tx, who, siteId);
        if (!site.ok) return site;
        if (typeof pageId !== "string") return UNKNOWN_REVISION();
        const list = await listPageRevisions(tx, who.organizationId, site.siteId, pageId);
        return { ok: true, value: list };
      });
    },

    readPageRevision(context, siteId, pageId, revision) {
      return run("readPageRevision", context, async (tx, who) => {
        const site = await managedSite(tx, who, siteId);
        if (!site.ok) return site;
        const n = revisionNumber(revision);
        if (typeof pageId !== "string" || n === undefined) return UNKNOWN_REVISION();
        const stored = await readPageRevision(tx, who.organizationId, site.siteId, pageId, n);
        const layout = stored === undefined ? undefined : checkedLayout(stored.layout);
        if (stored === undefined || layout === undefined) return UNKNOWN_REVISION();
        const now = await currentPage(tx, who.organizationId, site.siteId, pageId);
        const current = now?.page.layout;
        return {
          ok: true,
          value: Object.freeze({
            revision: stored.revision,
            title: stored.title,
            publishedBy: stored.publishedBy,
            publishedAt: stored.publishedAt,
            // Blueprint's editor compares its own versions, element by element.
            ...("elements" in layout
              ? { blueprint: layout, changes: [] }
              : { layout, changes: current === undefined ? [] : compareLayouts(layout, current) }),
          }),
        };
      });
    },

    restorePageRevision(context, siteId, pageId, revision, options) {
      return run("restorePageRevision", context, async (tx, who) => {
        const site = await managedSite(tx, who, siteId);
        if (!site.ok) return site;
        const n = revisionNumber(revision);
        if (typeof pageId !== "string" || n === undefined) return UNKNOWN_REVISION();
        const expected = own(options, "expectedVersion");
        if (typeof expected !== "number" || !Number.isSafeInteger(expected) || expected < 0) {
          return refusal(
            ["options", "expectedVersion"],
            "invalid_version",
            "Give the page's version you started from as expectedVersion.",
          );
        }
        const stored = await readPageRevision(tx, who.organizationId, site.siteId, pageId, n);
        const layout = stored === undefined ? undefined : checkedLayout(stored.layout);
        if (stored === undefined || layout === undefined) return UNKNOWN_REVISION();
        const { lockSitePages, savePageChanges } = await import("./site-page-changes.js");
        await lockSitePages(tx, who.organizationId, site.siteId);
        const now = await currentPage(tx, who.organizationId, site.siteId, pageId);
        const [restored] =
          now === undefined
            ? []
            : (withRestoredLayout({ pages: [now.page] }, pageId, layout)?.pages ?? []);
        if (restored === undefined) {
          return refusal(
            ["page"],
            "unknown_page",
            "This page isn't one of the site's pages any more, so its revision has nowhere to go.",
          );
        }
        // Checked and saved as any other change of the page is.
        const saved = await savePageChanges(
          tx,
          who.organizationId,
          site.siteId,
          {
            pages: [restored],
            globals: [],
            exhibits: [],
            remove: [],
            hide: [],
            show: [],
            versions: new Map([[pageId, expected]]),
          },
          site.userId,
        );
        if (!saved.ok) return saved;
        await insertPageRevisionRestore(tx, {
          organizationId: who.organizationId,
          siteId: site.siteId,
          pageId,
          revision: n,
          actorId: site.userId,
        });
        return { ok: true, value: Object.freeze({ version: saved.versions[pageId] ?? 0 }) };
      });
    },
  };
}
