/**
 * One exhibit by itself (T-207b, D-1051): how it stands, taken down again,
 * and its draft thrown away; and the site's own draft thrown away without
 * any exhibit's. Saving and publishing are site-page-changes.ts's. Loaded on
 * demand (S-188's start-up budget).
 *
 * Every function runs inside the caller's transaction, after the caller has
 * checked who asks.
 */
import { createHash } from "node:crypto";
import {
  HOME_PAGE_ADDRESS,
  KEPT_PAGE_ADDRESSES,
  issue,
  type Exhibit,
  type OrganizationId,
  type SiteId,
  type UserId,
} from "@oculus/core";
import type { Queryable } from "@oculus/db";
import {
  discardParts,
  draftedParts,
  exhibitParts,
  exhibitsOfPages,
  lockSitePages,
  nextInTheWay,
  publishParts,
  readSiteParts,
  touchPagesDraft,
} from "@oculus/db/on-demand";
import type { ServiceRefusal } from "./service.js";
import { planExhibit } from "./site-page-changes.js";

export { lockSitePages };

/** An exhibit as its workspace shows it. */
export interface SiteExhibitView {
  readonly id: string;
  /** As it would be with its draft published; as it is live, once the draft takes it off. */
  readonly exhibit: Exhibit;
  /** Its own version: pass it when saving it. */
  readonly version: number;
  /** Where its main page is, or would be. */
  readonly address: string;
  /** Visitors see it now. */
  readonly live: boolean;
  /** The draft takes it off the site. */
  readonly removed: boolean;
  /** Its pages still marked as drafts: publishing leaves them out. */
  readonly waiting: number;
  /** What else of it, itself or a page, is new, changed or taken off. */
  readonly changed: number;
  /** Publishing would change nothing. */
  readonly nothing: boolean;
  /** Why it can't be published yet, if it can't. */
  readonly waits?: string;
  /** What publishing, unpublishing or throwing the draft away names, so none acts on what nobody saw. */
  readonly tag: string;
}

/** The exhibit of this ID, or undefined when the site has none. */
export async function readExhibit(
  tx: Queryable,
  org: OrganizationId,
  site: SiteId,
  exhibitId: string,
): Promise<SiteExhibitView | undefined> {
  const parts = await exhibitParts(tx, org, site, exhibitId);
  const own = parts.find((p) => p.id === exhibitId);
  if (own?.kind !== "exhibit") return undefined;
  const [part] = await readSiteParts(tx, org, site, [exhibitId], own.removed);
  if (part?.document == null) return undefined;
  const exhibit = part.document as Exhibit;
  const plan = await planExhibit(tx, org, site, exhibitId);
  const print = createHash("sha256")
    .update(
      parts
        .map((p) => `${p.id} ${String(p.version)} ${String(p.live)} ${String(p.drafted)}`)
        .sort()
        .join("\n"),
    )
    .digest("hex");
  return Object.freeze({
    id: exhibitId,
    exhibit,
    version: own.version,
    address: parts.find((p) => p.id === exhibit.coverPageId)?.address ?? "",
    live: own.live,
    removed: own.removed,
    waiting: plan.waiting.size,
    changed: plan.drafted.length - plan.waiting.size,
    nothing: plan.nothing,
    ...(plan.waits === undefined ? {} : { waits: plan.waits }),
    // As the design's own tags look (`designDraftTag`), so one rule reads both.
    tag: `d-exhibit.${String(parseInt(print.slice(0, 12), 16))}`,
  });
}

const refusal = (code: string, message: string): ServiceRefusal => ({
  ok: false,
  issues: [issue(["exhibitId"], code, message)],
});

/**
 * Takes a live exhibit and its pages down: each is what its draft says, or
 * as it was live, and visitors find none of it.
 */
export async function takeDownExhibit(
  tx: Queryable,
  org: OrganizationId,
  site: SiteId,
  exhibit: SiteExhibitView,
  by: UserId,
): Promise<{ readonly ok: true } | ServiceRefusal> {
  if (!exhibit.live) return refusal("not_published", "This exhibit isn't published.");
  const [part] = await readSiteParts(tx, org, site, [exhibit.id], true);
  const shown = part?.document as Exhibit;
  const pages = [shown.coverPageId, ...shown.pageIds];
  // A standard page is always there (T-205a): one in an exhibit from before T-207a goes back first.
  for (const { document } of await readSiteParts(tx, org, site, pages, true)) {
    const { address, title } = document as { readonly address: string; readonly title: string };
    if (address === HOME_PAGE_ADDRESS || KEPT_PAGE_ADDRESSES.includes(address)) {
      return refusal(
        "standard_page",
        `"${title}" is a standard page, so it can't be taken down with the exhibit. Take it out of the exhibit first.`,
      );
    }
  }
  const all = await exhibitParts(tx, org, site, exhibit.id);
  // What the draft takes off anyway goes; the rest is kept as a draft.
  const gone = new Set(all.filter((p) => p.removed).map((p) => p.id));
  const down = [exhibit.id, ...pages];
  const next = await exhibitsOfPages(tx, org, site, pages);
  await publishParts(
    tx,
    org,
    site,
    {
      publish: [],
      remove: down.filter((id) => gone.has(id)),
      withdraw: down.filter((id) => !gone.has(id)),
      partly: [],
      order: false,
    },
    by,
  );
  // A page the draft had given back to the site is now a draft of the site's.
  if (pages.some((id) => !gone.has(id) && !next.has(id))) await touchPagesDraft(tx, org, site, by);
  return { ok: true };
}

/** Why a draft can't be thrown away: another page's draft took an address it would go back to. */
async function addressTaken(
  tx: Queryable,
  org: OrganizationId,
  site: SiteId,
  ids: readonly string[],
): Promise<ServiceRefusal | undefined> {
  const [first] = await nextInTheWay(tx, org, site, ids);
  return first === undefined
    ? undefined
    : {
        ok: false,
        issues: [
          issue(
            ["draft"],
            "address_in_use",
            `The address ${first.address} is "${first.name}"'s in another draft. Change that one first.`,
          ),
        ],
      };
}

/** Throws one exhibit's draft away, its pages' with it; one never published goes, and its new pages. */
export async function discardExhibit(
  tx: Queryable,
  org: OrganizationId,
  site: SiteId,
  exhibitId: string,
): Promise<{ readonly ok: true } | ServiceRefusal> {
  const parts = await exhibitParts(tx, org, site, exhibitId);
  const ids = parts.map((p) => p.id);
  const elsewhere = [...(await exhibitsOfPages(tx, org, site, ids))].find(
    ([, e]) => e.id !== exhibitId,
  );
  if (elsewhere !== undefined) {
    const [pageId, other] = elsewhere;
    const name = parts.find((p) => p.id === pageId)?.name ?? "";
    return refusal(
      "page_in_two_exhibits",
      `"${name}" is now in "${other.title}" too. Take it out of that one first.`,
    );
  }
  const taken = await addressTaken(tx, org, site, ids);
  if (taken !== undefined) return taken;
  await discardParts(tx, org, site, ids, { exhibit: exhibitId, order: false });
  return { ok: true };
}

/** Throws the site's own draft of its pages away, and nothing of any exhibit's. */
export async function discardSitePages(
  tx: Queryable,
  org: OrganizationId,
  site: SiteId,
): Promise<{ readonly ok: true } | ServiceRefusal> {
  const ids = (await draftedParts(tx, org, site, null)).map((p) => p.id);
  const taken = await addressTaken(tx, org, site, ids);
  if (taken !== undefined) return taken;
  await discardParts(tx, org, site, ids, { order: true });
  return { ok: true };
}
