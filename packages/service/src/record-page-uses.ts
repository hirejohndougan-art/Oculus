/**
 * Items on the site's pages and in its exhibits, when they go (T-207i;
 * John, 2026-12-25: "Unpublishing an item warns which exhibits use it, and
 * the curator is told"). Loaded on first use.
 *
 * - `recordPageUses`: which pages and exhibits use these records, on every
 *   site of the organization, asked before one is unpublished or deleted.
 *   For whoever may publish, withdraw or delete the record; one they may do
 *   neither with is left out, as if it were unused. What visitors see is
 *   named to them all; what is still a draft only to those who edit it
 *   there (`editsExhibits`), and is counted for the others.
 * - `exhibitGoneItems`: what a published exhibit still names and visitors no
 *   longer see, for those who edit it, someone given only that exhibit
 *   (T-207f, S-1090) among them: the page it is on, and the item's title
 *   where the person may view it and nothing hides it.
 *
 * It never refuses the unpublishing: the public page leaves the item out by
 * itself, without naming it, whatever anyone answered.
 */
import {
  exhibitsOnSite,
  isRecordId,
  isSiteId,
  issue,
  permits,
  type Access,
  type RecordId,
  type SiteId,
} from "@oculus/core";
import { siteOfOrganization } from "@oculus/db";
import {
  goneExhibitItems,
  pageUsesOfRecords,
  plainRecordTitles,
  type RecordPageUse,
} from "@oculus/db/on-demand";
import { RecordAccess, readAccess, readExhibitAccess } from "./access.js";
import type { Runner } from "./admin.js";
import type { ServiceContext, ServiceRefusal, ServiceResult } from "./service.js";

/** The most records one call asks about: a batch's page of them. */
export const MAX_USES_ASKED = 200;

/** A page, block or exhibit that uses a record, by the name the person may know it by. */
export interface PageUse {
  readonly recordId: string;
  readonly siteId: string;
  readonly siteName: string;
  readonly kind: "page" | "global" | "exhibit";
  readonly id: string;
  readonly name: string;
  /** Visitors see it there now. */
  readonly live: boolean;
  /** The exhibit the page is in, or the exhibit itself for its header and menus. */
  readonly exhibit?: { readonly id: string; readonly name: string };
}

export interface RecordPageUses {
  readonly uses: readonly PageUse[];
  /** Uses on pages not published yet that the person doesn't edit: how many, never which. */
  readonly unnamed: readonly { readonly recordId: string; readonly count: number }[];
}

/** One item of an exhibit that visitors no longer see. */
export interface ExhibitGoneItem {
  readonly recordId: string;
  /** Null when the person may not view it, or it was deleted. */
  readonly title: string | null;
  readonly deleted: boolean;
  readonly at: string;
  /** Where the exhibit names it: a page, or its own header and menus. */
  readonly place: { readonly kind: "page" | "exhibit"; readonly id: string; readonly name: string };
}

export interface RecordPageUseOperations {
  recordPageUses(
    context: ServiceContext,
    recordIds: unknown,
  ): Promise<ServiceResult<RecordPageUses>>;
  exhibitGoneItems(
    context: ServiceContext,
    siteId: string,
    exhibitId: string,
  ): Promise<ServiceResult<readonly ExhibitGoneItem[]>>;
}

const refusal = (path: readonly (string | number)[], code: string, message: string) =>
  ({ ok: false, issues: [issue(path, code, message)] }) satisfies ServiceRefusal;

/**
 * Who edits an exhibit, and so is told what leaves it: those who manage its
 * site, and those given that one exhibit (S-1090). Without `exhibitId`, who
 * edits them all.
 */
export function editsExhibits(access: Access, siteId: SiteId, exhibitId?: string): boolean {
  return (
    permits(access, "site.settings", { on: "site", siteId }) ||
    (exhibitId !== undefined && exhibitsOnSite(access, siteId).has(exhibitId))
  );
}

function named(use: RecordPageUse, edits: boolean): PageUse | undefined {
  if (!use.live && !edits) return undefined;
  // An exhibit's words name it by themselves; a page in none has none.
  const exhibit = use.live ? use.liveExhibit : use.nextExhibit;
  return Object.freeze({
    recordId: use.recordId,
    siteId: use.siteId,
    siteName: use.siteName,
    kind: use.kind,
    id: use.id,
    name: (use.live ? use.liveName : use.nextName) ?? "",
    live: use.live,
    ...(exhibit === null ? {} : { exhibit }),
  });
}

export function recordPageUseOperations(run: Runner): RecordPageUseOperations {
  return {
    recordPageUses(context, recordIds) {
      return run("recordPageUses", context, async (tx, who) => {
        if (
          !Array.isArray(recordIds) ||
          recordIds.length > MAX_USES_ASKED ||
          !recordIds.every((id): id is RecordId => typeof id === "string" && isRecordId(id))
        ) {
          return refusal(
            ["recordIds"],
            "invalid_ids",
            `recordIds is a list of up to ${String(MAX_USES_ASKED)} record IDs.`,
          );
        }
        const access = await readAccess(tx, who.organizationId, who.actor);
        if (!access.ok) return access;
        const checker = new RecordAccess(tx, who.organizationId, access.value, "read");
        const may = await checker.allowedAmongUnlocked([...new Set(recordIds)], [], () => [
          "records.publish",
          "records.delete",
        ]);
        const uses: PageUse[] = [];
        const unnamed = new Map<string, number>();
        for (const use of await pageUsesOfRecords(tx, who.organizationId, [...may])) {
          const edits = editsExhibits(access.value, use.siteId as SiteId, use.nextExhibit?.id);
          const said = named(use, edits);
          if (said !== undefined) uses.push(said);
          else unnamed.set(use.recordId, (unnamed.get(use.recordId) ?? 0) + 1);
        }
        return {
          ok: true,
          value: Object.freeze({
            uses: Object.freeze(uses),
            unnamed: Object.freeze([...unnamed].map(([recordId, count]) => ({ recordId, count }))),
          }),
        };
      });
    },

    exhibitGoneItems(context, siteId, exhibitId) {
      return run("exhibitGoneItems", context, async (tx, who) => {
        const org = who.organizationId;
        const access = await readExhibitAccess(tx, org, who.actor);
        if (!access.ok) return access;
        if (
          !isSiteId(siteId) ||
          !(await siteOfOrganization(tx, org, siteId)) ||
          (!editsExhibits(access.value, siteId) && exhibitsOnSite(access.value, siteId).size === 0)
        ) {
          return refusal(["siteId"], "unknown_site", "There is no such site.");
        }
        // One that isn't theirs is as one there isn't.
        if (!isRecordId(exhibitId) || !editsExhibits(access.value, siteId, exhibitId)) {
          return refusal(["exhibitId"], "unknown_exhibit", "This site has no such exhibit.");
        }
        const gone = await goneExhibitItems(tx, org, [siteId], [exhibitId]);
        const checker = new RecordAccess(tx, org, access.value, "read");
        const ids = [...new Set(gone.map((g) => g.recordId as RecordId))];
        const viewable = await checker.allowedAmongUnlocked(ids, []);
        const titles = await plainRecordTitles(tx, org, [...viewable]);
        return {
          ok: true,
          value: Object.freeze(
            gone.map((g) =>
              Object.freeze({
                recordId: g.recordId,
                title: titles.get(g.recordId) ?? null,
                deleted: g.deleted,
                at: g.at,
                place: Object.freeze({
                  kind: g.placeKind === "exhibit" ? ("exhibit" as const) : ("page" as const),
                  id: g.placeId,
                  name: g.placeName,
                }),
              }),
            ),
          ),
        };
      });
    },
  };
}
