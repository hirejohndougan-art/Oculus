/**
 * Undoing one of a site's changes that aren't published yet (S-2800), from the
 * page that lists them: a part of its design, one page or global block of its
 * own, or which built-in pages it shows and in what order. The others stay
 * drafts. Loaded only when one is undone.
 */
import { issue, type OrganizationId, type SiteId, type SitePages, type UserId } from "@oculus/core";
import {
  deleteDesignDrafts,
  DESIGN_PARTS,
  pagesDraftDocument,
  readDesignDrafts,
  type DesignPart,
  type Queryable,
} from "@oculus/db";
import {
  discardParts,
  draftedParts,
  nextInTheWay,
  readPagesHeader,
  touchPagesDraft,
} from "@oculus/db/on-demand";
import type { ServiceRefusal } from "./service.js";
import { planPublish, savePageChanges, stillUsed } from "./site-page-changes.js";

/** What a change is asked for by: a part but `pages`, `page_list`, or a page's or global block's ID. */
export const PAGE_LIST = "page_list";

const refusal = (code: string, message: string): ServiceRefusal => ({
  ok: false,
  issues: [issue(["undo"], code, message)],
});
const GONE = () =>
  refusal("nothing_to_undo", "This change isn't there any more. Look at the list again.");

export async function undoChange(
  where: {
    readonly tx: Queryable;
    readonly org: OrganizationId;
    readonly site: SiteId;
    readonly by: UserId;
  },
  what: unknown,
): Promise<{ readonly ok: true; readonly part: DesignPart } | ServiceRefusal> {
  const { tx, org, site, by } = where;
  if (typeof what !== "string") return GONE();
  if (what !== "pages" && (DESIGN_PARTS as readonly string[]).includes(what)) {
    const [part] = await deleteDesignDrafts(tx, org, site, [what as DesignPart]);
    return part === undefined ? GONE() : { ok: true, part };
  }

  const live = pagesDraftDocument((await readPagesHeader(tx, org, site)).document as SitePages);
  // The site's own only: an exhibit's pages are undone with it.
  const drafted = await draftedParts(tx, org, site, null);
  let hides: object | undefined;
  if (what === PAGE_LIST) {
    hides = live;
    await discardParts(tx, org, site, [], { order: true });
  } else {
    const one = drafted.find((p) => p.id === what);
    if (one === undefined) return GONE();
    if (one.live) {
      const [other] = await nextInTheWay(tx, org, site, [one.id]);
      if (other !== undefined) {
        return refusal(
          "address_in_use",
          `The address ${other.address} is "${other.name}"'s in another draft. Change that one first.`,
        );
      }
      await discardParts(tx, org, site, [one.id], { order: false });
      // As it is live, it may lead to what another change takes off.
      const leaving = drafted.filter((p) => p.removed && p.id !== one.id).map((p) => p.id);
      const issues = await stillUsed(tx, org, site, leaving, []);
      if (issues.length > 0) return { ok: false, issues };
    } else {
      // Never published, so undoing it takes it off, with every check of that.
      const gone = await savePageChanges(
        tx,
        org,
        site,
        {
          pages: [],
          globals: [],
          exhibits: [],
          remove: [one.id],
          hide: [],
          show: [],
          versions: new Map([[one.id, one.version]]),
        },
        by,
      );
      if (!gone.ok) return gone;
    }
  }
  // The draft moves on, so a publish of what was seen before is refused; with nothing left, it goes.
  await touchPagesDraft(tx, org, site, by, hides);
  const draft = (await readDesignDrafts(tx, org, site)).find((d) => d.part === "pages");
  const left = await planPublish(tx, org, site, (draft?.document ?? {}) as object);
  if (left.drafted.length === 0 && !left.listed) {
    await deleteDesignDrafts(tx, org, site, ["pages"]);
  }
  return { ok: true, part: "pages" };
}
