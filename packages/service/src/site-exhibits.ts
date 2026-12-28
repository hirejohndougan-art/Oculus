/**
 * One exhibit by itself (T-207b, D-1051): how it stands, taken down again,
 * and its draft thrown away; and the site's own draft thrown away without
 * any exhibit's. Saving and publishing are site-page-changes.ts's. Loaded on
 * demand (S-188's start-up budget).
 *
 * Every function runs inside the caller's transaction, after the caller has
 * checked who asks.
 */
import { createHash, randomUUID } from "node:crypto";
import {
  HOME_PAGE_ADDRESS,
  KEPT_PAGE_ADDRESSES,
  issue,
  type EffectiveTheme,
  type Exhibit,
  type OrganizationId,
  type SiteId,
  type Theme,
  type UserId,
} from "@oculus/core";
import {
  EXHIBIT_LAYOUTS,
  STARTING_HEADER,
  firstPageTitle,
  isExhibitLayout,
  slugOf,
  startingFirstPage,
  startingMainPage,
  startingMenu,
} from "@oculus/core/blueprint";
import type { Queryable } from "@oculus/db";
import {
  discardParts,
  draftedParts,
  exhibitParts,
  exhibitsOfPages,
  lockSitePages,
  nextInTheWay,
  partsInTheWay,
  publishParts,
  readExhibitAway,
  readExhibitReview,
  readSiteParts,
  touchPagesDraft,
  type ExhibitAway,
} from "@oculus/db/on-demand";
import type { ServiceRefusal } from "./service.js";
import { planExhibit, savePageChanges } from "./site-page-changes.js";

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
  /**
   * Its review, when it is waiting for a site manager or was sent back
   * (T-207f): who did it, when, with what note, and whether it changed since.
   */
  readonly review?: {
    readonly state: "sent" | "returned";
    readonly by: string;
    readonly at: string;
    readonly note?: string;
    readonly changedSince: boolean;
  };
  /** It is off the site and kept (S-2940): in Past exhibits, or in the Trash until `eraseAt`. */
  readonly away?: ExhibitAway;
  /** The site's colours and fonts as visitors see them, which its own `look` changes (T-207h); when read by itself. */
  readonly siteLook?: Pick<EffectiveTheme, "colors" | "fonts"> & {
    /** How the site's theme draws a header (S-2950): `plain` gives it no ground of its own. */
    readonly headerStyle: Theme["header"]["style"];
  };
  /** Its colours can't be read over the site's, since the site's changed: its pages have the site's look. */
  readonly lookUnreadable?: true;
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
  // As the design's own tags look (`designDraftTag`), so one rule reads both.
  const tag = `d-exhibit.${String(parseInt(print.slice(0, 12), 16))}`;
  const review = await readExhibitReview(tx, org, site, exhibitId);
  const away = await readExhibitAway(tx, org, site, exhibitId);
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
    ...(away === undefined ? {} : { away }),
    ...(review === undefined
      ? {}
      : {
          review: Object.freeze({
            state: review.state,
            by: review.by,
            at: review.at,
            ...(review.note === undefined ? {} : { note: review.note }),
            changedSince: review.tag !== tag,
          }),
        }),
    tag,
  });
}

/** Starts an exhibit in the draft (T-207e): everything a new one has, in one save. */
export async function startExhibit(
  tx: Queryable,
  org: OrganizationId,
  site: SiteId,
  title: unknown,
  by: UserId,
  /** How its first page starts (T-207p); left out, plain. */
  layout: unknown = "plain",
): Promise<{ readonly ok: true; readonly value: SiteExhibitView } | ServiceRefusal> {
  if (!isExhibitLayout(layout)) {
    return {
      ok: false,
      issues: [
        issue(["layout"], "invalid_option", `A layout is one of: ${EXHIBIT_LAYOUTS.join(", ")}.`),
      ],
    };
  }
  const words = typeof title === "string" ? title.trim() : "";
  if (words === "") {
    return { ok: false, issues: [issue(["title"], "required", "Give the exhibit a title.")] };
  }
  await lockSitePages(tx, org, site);
  const wanted = `/exhibits/${slugOf(words) || "exhibit"}`;
  const tries = Array.from({ length: 50 }, (_, n) =>
    n === 0 ? wanted : `${wanted}-${String(n + 1)}`,
  );
  const { addresses } = await partsInTheWay(tx, org, site, tries, [], []);
  // With all of them taken, the save says so.
  const address = tries.find((one) => !addresses.has(one)) ?? wanted;
  const [id, mainId, firstId] = [randomUUID(), randomUUID(), randomUUID()];
  const saved = await savePageChanges(
    tx,
    org,
    site,
    {
      pages: [
        startingMainPage({ id: mainId, title: words, address }),
        startingFirstPage(
          { id: firstId, address: `${address}/${slugOf(firstPageTitle(undefined, layout))}` },
          undefined,
          layout,
        ),
      ],
      globals: [],
      // Its header starts plain, with no picture anyone would take for a choice (S-2950).
      exhibits: [
        {
          id,
          title: words,
          coverPageId: mainId,
          pageIds: [firstId],
          menu: startingMenu(mainId, firstId, undefined, layout),
          header: STARTING_HEADER,
        },
      ],
      remove: [],
      hide: [],
      show: [],
      versions: new Map([id, mainId, firstId].map((one) => [one, 0])),
    },
    by,
  );
  if (!saved.ok) return saved;
  const value = await readExhibit(tx, org, site, id);
  if (value === undefined) throw new Error("A new exhibit wasn't saved.");
  return { ok: true, value };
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
