/**
 * Exhibits kept off the site (S-2940, D-1410; John, 2026-12-27): moved to
 * Past exhibits, by a person or once the last day on view is over, or to the
 * Trash, where each stays thirty days. Either way it is first taken down as
 * Unpublish does it, so every public read refuses it by the rules it has
 * always had, and its pages wait as drafts. Loaded on demand; each function
 * runs inside the caller's transaction, after the caller has checked who
 * asks, but for the last, which is the background job's.
 */
import {
  issue,
  type Exhibit,
  type Issue,
  type OrganizationId,
  type SiteId,
  type UserId,
} from "@oculus/core";
import { idsNamed } from "@oculus/core/site-checks";
import {
  insertExhibitPublication,
  readDesignDrafts,
  readSiteHeaderFooter,
  readSiteMenus,
  type Database,
  type Queryable,
} from "@oculus/db";
import {
  cancelPublishDate,
  dayIsOver,
  endExhibitPreview,
  endExhibitReview,
  endedExhibits,
  exhibitParts,
  liveAddresses,
  lockSitePages,
  putExhibitAway,
  readSiteParts,
  takeExhibitBack,
  trashDue,
  trashToPast,
  type AwayPlace,
  type DueExhibit,
} from "@oculus/db/on-demand";
import type { ServiceRefusal } from "./service.js";
import {
  discardExhibit,
  readExhibit,
  takeDownExhibit,
  type SiteExhibitView,
} from "./site-exhibits.js";
import { savePageChanges, stillUsed } from "./site-page-changes.js";

interface Where {
  readonly tx: Queryable;
  readonly org: OrganizationId;
  readonly site: SiteId;
  readonly by: UserId;
}
type Done = { readonly ok: true } | ServiceRefusal;

const refusal = (code: string, message: string): ServiceRefusal => ({
  ok: false,
  issues: [issue(["exhibitId"], code, message)],
});

/**
 * Takes the exhibit off the site, if it is on it, and keeps it at `place`.
 * `alone`: its last day was over, so nobody moved it.
 */
export async function putAway(
  { tx, org, site, by }: Where,
  exhibit: SiteExhibitView,
  place: AwayPlace,
  alone = false,
): Promise<Done> {
  if (exhibit.away?.place === place) {
    return refusal(
      "away_already",
      place === "past"
        ? "This exhibit is in Past exhibits already."
        : "This exhibit is in the Trash already.",
    );
  }
  if (place === "past" && !exhibit.live) {
    return refusal(
      "not_published",
      "Only an exhibit that is on the site can be moved to Past exhibits. This one is a draft.",
    );
  }
  let addresses: readonly string[] = [];
  if (exhibit.live) {
    if (exhibit.removed && place === "trash") {
      return refusal(
        "removed_already",
        "This exhibit's draft takes it off the site already. Publish that, or throw the draft away and then delete it.",
      );
    }
    const [shown] = await readSiteParts(tx, org, site, [exhibit.id], true);
    const { coverPageId, pageIds } = shown?.document as Exhibit;
    addresses = await liveAddresses(tx, org, site, [coverPageId, ...pageIds]);
    const down = await takeDownExhibit(tx, org, site, exhibit, by);
    if (!down.ok) return down;
  }
  await cancelPublishDate(tx, org, site, exhibit.id);
  if (place === "trash") {
    // Nobody can open it now, by a link or to look it over.
    await endExhibitPreview(tx, org, site, exhibit.id, by);
    await endExhibitReview(tx, org, site, exhibit.id);
  }
  // Its draft took the whole of it off: that is done now, and nothing is left to keep.
  if (exhibit.removed) return { ok: true };
  await putExhibitAway(tx, org, site, exhibit.id, {
    place,
    addresses,
    wasLive: exhibit.live,
    by: alone ? null : by,
  });
  return { ok: true };
}

/**
 * Takes one out of the Trash: to Past exhibits when it had been on the
 * site, else to the drafts. Nothing goes on the site by this.
 */
export async function takeOutOfTrash(
  { tx, org, site, by }: Where,
  exhibit: SiteExhibitView,
): Promise<Done> {
  if (exhibit.away?.place !== "trash") {
    return refusal("not_in_trash", "This exhibit isn't in the Trash.");
  }
  if (exhibit.away.wasLive) {
    await trashToPast(tx, org, site, exhibit.id, by);
  } else {
    await takeExhibitBack(tx, org, site, exhibit.id);
  }
  return { ok: true };
}

/**
 * Makes a past exhibit ready to be published again: a last day that is over
 * would close it at once, so it goes. The caller publishes it.
 */
export async function reopen(
  { tx, org, site, by }: Where,
  exhibit: SiteExhibitView,
): Promise<Done> {
  if (exhibit.away?.place !== "past") {
    return refusal("not_past", "This exhibit isn't in Past exhibits.");
  }
  const { closesOn, ...rest } = exhibit.exhibit;
  if (closesOn === undefined || !(await dayIsOver(tx, org, closesOn))) return { ok: true };
  const saved = await savePageChanges(
    tx,
    org,
    site,
    {
      pages: [],
      globals: [],
      exhibits: [rest],
      remove: [],
      hide: [],
      show: [],
      versions: new Map([[exhibit.id, exhibit.version]]),
    },
    by,
  );
  return saved.ok ? { ok: true } : saved;
}

/** Why an exhibit whose last day is over can't be published: it would close again at once. */
export async function closedAlready(
  tx: Queryable,
  org: OrganizationId,
  exhibit: SiteExhibitView,
): Promise<ServiceRefusal | undefined> {
  const { closesOn } = exhibit.exhibit;
  if (exhibit.removed || closesOn === undefined || !(await dayIsOver(tx, org, closesOn))) {
    return undefined;
  }
  return refusal(
    "closed_already",
    "Its last day on view is over, so it would close again at once. Choose a later day, or take the day off, in its Overview.",
  );
}

/**
 * What of the site still leads to a page of this exhibit: its menus, header
 * and footer, and other pages. `going`: parts erased with it, which don't count.
 */
async function stillLinked(
  { tx, org, site }: Where,
  ids: readonly string[],
  going: readonly string[] = [],
): Promise<readonly Issue[]> {
  const theirs = new Set(ids);
  const everywhere = [
    (await readSiteMenus(tx, org, site)).menus,
    (await readSiteHeaderFooter(tx, org, site)).document,
    ...(await readDesignDrafts(tx, org, site)).flatMap((d) =>
      d.part === "menus" || d.part === "header_footer" ? [d.document] : [],
    ),
  ];
  const linked = everywhere.some((part) => idsNamed(part).some((id) => theirs.has(id)))
    ? [
        issue(
          ["exhibitId"],
          "still_used",
          "The site's menus, header or footer still link to it. Take the link out there, and publish that, first.",
        ),
      ]
    : [];
  return [...linked, ...(await stillUsed(tx, org, site, ids, going))];
}

/** Erases one in the Trash for good, its pages with it. Records, photos and files stay. */
export async function erase(where: Where, exhibit: SiteExhibitView): Promise<Done> {
  const { tx, org, site } = where;
  if (exhibit.away?.place !== "trash") {
    return refusal("not_in_trash", "Only an exhibit in the Trash can be erased. Delete it first.");
  }
  const ids = (await exhibitParts(tx, org, site, exhibit.id)).map((p) => p.id);
  const used = await stillLinked(where, ids);
  if (used.length > 0) return { ok: false, issues: used };
  return discardExhibit(tx, org, site, exhibit.id);
}

/** What came of erasing several: those erased, and those left in the Trash, each with why. */
export interface ErasedExhibits {
  readonly erased: readonly string[];
  readonly kept: readonly { readonly id: string; readonly issues: readonly Issue[] }[];
}

/**
 * Erases several at once (S-3180). Two that link to each other can only go
 * together, so a link from one that goes too doesn't count; one that
 * something else still leads to stays, and then its own links count again.
 */
export async function eraseTogether(
  where: Where,
  exhibits: readonly SiteExhibitView[],
): Promise<({ readonly ok: true } & ErasedExhibits) | ServiceRefusal> {
  const { tx, org, site } = where;
  const kept: { id: string; issues: readonly Issue[] }[] = [];
  const going = new Map<string, readonly string[]>();
  for (const { id, away } of exhibits) {
    if (away?.place === "trash") {
      going.set(
        id,
        (await exhibitParts(tx, org, site, id)).map((p) => p.id),
      );
    } else kept.push({ id, issues: refusal("not_in_trash", "It isn't in the Trash.").issues });
  }
  for (let before = -1; before !== going.size;) {
    before = going.size;
    for (const [id, ids] of [...going]) {
      const others = [...going].flatMap(([other, theirs]) => (other === id ? [] : theirs));
      const issues = await stillLinked(where, ids, others);
      if (issues.length === 0) continue;
      going.delete(id);
      kept.push({ id, issues });
    }
  }
  for (const id of going.keys()) {
    // Refused here, the whole of it is rolled back: nothing is half erased.
    const done = await discardExhibit(tx, org, site, id);
    if (!done.ok) return done;
  }
  return { ok: true, erased: [...going.keys()], kept };
}

const A_RUN = 20;

/** What the background job did, and what it couldn't. */
export interface AwayPass {
  readonly closed: number;
  readonly erased: number;
  /** Exhibits left as they are, each with why. */
  readonly refused: readonly { readonly id: string; readonly codes: readonly string[] }[];
}

/**
 * For the background job alone: moves each exhibit whose last day on view is
 * over to Past exhibits, and erases those thirty days in the Trash. One that
 * can't be is left as it is, and tried again at the next run.
 */
export async function keepExhibitDates(db: Database): Promise<AwayPass> {
  const refused: { id: string; codes: string[] }[] = [];
  let [closed, erased] = [0, 0];
  const each = async (
    due: DueExhibit,
    action: "unpublished" | "discarded",
    work: (where: Where, exhibit: SiteExhibitView) => Promise<Done>,
  ): Promise<number> => {
    const { organizationId: org, siteId: site, id } = due;
    const by = due.by as UserId;
    let done: Done = { ok: true };
    let did = 0;
    await db.transaction(async (tx) => {
      await lockSitePages(tx, org, site);
      const exhibit = await readExhibit(tx, org, site, id);
      if (exhibit === undefined) return;
      done = await work({ tx, org, site, by }, exhibit);
      if (!done.ok) return;
      await insertExhibitPublication(tx, {
        organizationId: org,
        siteId: site,
        actorId: by,
        exhibitId: id,
        action,
      });
      did = 1;
    });
    // Told apart after the transaction: TypeScript doesn't see it set in there.
    const last = done as Done;
    if (!last.ok) refused.push({ id, codes: last.issues.map((i) => i.code) });
    return did;
  };
  for (const due of await endedExhibits(db, A_RUN)) {
    closed += await each(due, "unpublished", async (where, exhibit) => {
      // Published again, with a later day, as this began.
      const [now] = await readSiteParts(where.tx, where.org, where.site, [exhibit.id], true);
      const day = (now?.document as Exhibit | undefined)?.closesOn;
      if (day === undefined || !(await dayIsOver(where.tx, where.org, day))) {
        return refusal("still_open", "It is on view.");
      }
      return putAway(where, exhibit, "past", true);
    });
  }
  for (const due of await trashDue(db, A_RUN)) erased += await each(due, "discarded", erase);
  return { closed, erased, refused };
}

export { takeExhibitBack };
