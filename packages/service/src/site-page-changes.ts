/**
 * Saving and publishing a site's pages, global blocks and exhibits, each a
 * row of its own (T-208a, D-1030). Loaded on demand (S-188's start-up
 * budget): only a save or a publish needs it.
 *
 * Only what changed is read and checked. What the rest of the site needs of
 * it is looked up by ID: a link goes to a page that is there, an address is
 * no other page's, nothing taken off is still linked to, placed or in an
 * exhibit. A publish works in batches, in one transaction, so all of it
 * happens or none.
 *
 * Every function runs inside the caller's transaction, after the caller has
 * checked who asks (`site.settings` on the site).
 */
import {
  canonicalJson,
  issue,
  type Exhibit,
  type Issue,
  type OrganizationId,
  type SiteHeaderFooter,
  type SiteId,
  type SiteMenus,
  type SitePage,
  type SitePageBlock,
  type SitePages,
  type UserId,
  EMPTY_HEADER_FOOTER,
  EMPTY_MENUS,
  EMPTY_PAGES,
  MAX_MENU_ITEMS,
  MAX_PART_SIZE,
  isRecordId,
} from "@oculus/core";
import { builtPage, changedBuilderPages } from "@oculus/core/builder-revisions";
import {
  checkDesignAccessibility,
  type AccessibilityFinding,
  type DesignForAccessibility,
} from "@oculus/core/site-accessibility";
import {
  behindOculusPages,
  exhibitLinks,
  cardPictures,
  exhibitPictures,
  formsInGlobals,
  idsNamed,
  keptExhibitHeader,
  pageLinkIds,
  pageMediaIds,
  pageRecordIds,
  placeExhibitPages,
  placedGlobalIds,
  richTextLinks,
  startingExhibitHeader,
  startingExhibitMenu,
  validateSiteHeaderFooter,
  validateSitePages,
  type ExhibitToPlace,
} from "@oculus/core/site-checks";
import { standardPageIssues } from "@oculus/core/standard-pages";
import {
  mediaNotOnSite,
  readNextSitePages,
  pagesDraftDocument,
  readDesignDrafts,
  readSiteHeaderFooter,
  readSitePages,
  recordsNotInOrganization,
  type Queryable,
} from "@oculus/db";
import {
  draftedParts,
  exhibitsOfPages,
  insertPageRevisions,
  knownParts,
  liveInTheWay,
  livePartIds,
  lockSitePages,
  markSiteParts,
  orderDrafted,
  ownDocument,
  partBatches,
  pagesWithTakenTitle,
  partsInTheWay,
  partsNaming,
  partsOf,
  publishPagesHeader,
  publishParts,
  readPagesHeader,
  readPartStates,
  readSiteParts,
  saveParts,
  touchPagesDraft,
  type PartKind,
  type PartScope,
  type PartState,
} from "@oculus/db/on-demand";
import { hasOnly, own } from "./admin.js";
import { beyondExhibits } from "./exhibit-editors.js";
import { lookIssues, pageColors, sameLook, type DrawnTheme } from "./exhibit-looks.js";
import type { ServiceRefusal } from "./service.js";

const refused = (issues: readonly Issue[]): ServiceRefusal => ({
  ok: false,
  issues: issues.map((i) => issue(["pages", ...i.path], i.code, i.message)),
});

/** Whether a block names a record that isn't here, and where in the block. */
function missingIn(block: SitePageBlock, missing: ReadonlySet<string>): (string | number)[][] {
  switch (block.type) {
    case "image":
    case "featured":
    case "items":
    case "tree":
    case "postcard":
    case "institution":
    case "recordfiles":
      return missing.has(block.recordId) ? [["recordId"]] : [];
    case "map":
      return block.places.flatMap((p, i) =>
        missing.has(p.recordId) ? [["places", i, "recordId"]] : [],
      );
    case "filmstrip":
      return block.frames.flatMap((f, i) =>
        missing.has(f.recordId) ? [["frames", i, "recordId"]] : [],
      );
    case "links":
      return block.items.flatMap((item, i) =>
        item.link.type === "record" && missing.has(item.link.recordId)
          ? [["items", i, "link", "recordId"]]
          : [],
      );
    case "richtext":
      return richTextLinks(block.content).some(
        ({ link }) => link.type === "record" && missing.has(link.recordId),
      )
        ? [["content"]]
        : [];
    default:
      return [];
  }
}

/**
 * What these checked pages and global blocks show that isn't the
 * organization's (a record) or the site's (an image of its media): each
 * answers like a missing one, never named as another's.
 */
async function outsideTheSite(
  tx: Queryable,
  org: OrganizationId,
  site: SiteId,
  pages: SitePages,
): Promise<readonly Issue[]> {
  // A form in a global block is refused when saved, never when read (S-399).
  const nested = formsInGlobals(pages);
  if (nested.length > 0) return nested;
  const inExhibits = await exhibitsOutside(tx, org, site, pages.exhibits ?? []);
  if (inExhibits.length > 0) return inExhibits;
  const missing = new Set(await recordsNotInOrganization(tx, org, pageRecordIds(pages)));
  if (missing.size > 0) {
    const none = "There is no such record here.";
    const issues = [
      ...pages.pages.flatMap((page, p) =>
        page.blocks.flatMap((block, b) =>
          missingIn(block, missing).map((at) =>
            issue(["pages", p, "blocks", b, ...at], "unknown_record", none),
          ),
        ),
      ),
      ...(pages.globals ?? []).flatMap((global, g) =>
        global.blocks.flatMap((block, b) =>
          missingIn(block, missing).map((at) =>
            issue(["globals", g, "blocks", b, ...at], "unknown_record", none),
          ),
        ),
      ),
    ];
    // A page of a page builder: which page, and the record's ID.
    pages.pages.forEach((page, p) => {
      if (page.blocks.length > 0) return;
      for (const id of pageRecordIds({ pages: [page] })) {
        if (!missing.has(id)) continue;
        issues.push(
          issue(
            ["pages", p],
            "unknown_record",
            `The page "${page.title}" shows the record ${id}, but there is no such record here.`,
          ),
        );
      }
    });
    return issues;
  }
  // Site media (T-088e2, D-171): only this site's own images.
  const notHere = new Set(await mediaNotOnSite(tx, org, site, pageMediaIds(pages)));
  if (notHere.size === 0) return [];
  const none = "This site has no such image. Add it under Pictures first.";
  const inBlocks = (blocks: readonly SitePageBlock[], at: readonly (string | number)[]) =>
    blocks.flatMap((block, b) =>
      block.type === "media" && notHere.has(block.mediaId)
        ? [issue([...at, "blocks", b, "mediaId"], "unknown_media", none)]
        : [],
    );
  return [
    ...pages.pages.flatMap((page, p): Issue[] => {
      if (page.blocks.length > 0) return inBlocks(page.blocks, ["pages", p]);
      return pageMediaIds({ pages: [page] }).some((id) => notHere.has(id))
        ? [issue(["pages", p], "unknown_media", `The page "${page.title}": ${none}`)]
        : [];
    }),
    ...(pages.globals ?? []).flatMap((global, g) => inBlocks(global.blocks, ["globals", g])),
  ];
}

/** The same for what exhibits' own headers and menus link to and show (T-207c). */
async function exhibitsOutside(
  tx: Queryable,
  org: OrganizationId,
  site: SiteId,
  exhibits: readonly Exhibit[],
): Promise<readonly Issue[]> {
  const issues: Issue[] = [];
  for (const [e, exhibit] of exhibits.entries()) {
    const card = cardPictures(exhibit.card);
    if ((await recordsNotInOrganization(tx, org, card.recordIds)).length > 0)
      issues.push(
        issue(["exhibits", e, "card", "photos"], "unknown_record", "There is no such record here."),
      );
    if ((await mediaNotOnSite(tx, org, site, card.mediaIds)).length > 0)
      issues.push(
        issue(
          ["exhibits", e, "card", "photos"],
          "unknown_media",
          "This site has no such image. Add it under Pictures first.",
        ),
      );
    if (exhibit.header === undefined) continue;
    const links = exhibitLinks(exhibit);
    const { mediaIds, recordIds } = exhibitPictures(exhibit);
    const linked = links.flatMap(({ link }) => (link.type === "record" ? [link.recordId] : []));
    const missing = new Set(
      await recordsNotInOrganization(tx, org, [...new Set([...linked, ...recordIds])]),
    );
    const none = "There is no such record here.";
    for (const { path, link } of links) {
      if (link.type === "record" && missing.has(link.recordId))
        issues.push(issue(["exhibits", e, ...path, "recordId"], "unknown_record", none));
    }
    if (recordIds.some((id) => missing.has(id)))
      issues.push(issue(["exhibits", e, "header"], "unknown_record", none));
    if ((await mediaNotOnSite(tx, org, site, mediaIds)).length > 0) {
      issues.push(
        issue(
          ["exhibits", e, "header"],
          "unknown_media",
          "This site has no such image. Add it under Pictures first.",
        ),
      );
    }
  }
  return issues;
}

/** Issues of several comparisons, each said once. */
function once(issues: readonly Issue[]): readonly Issue[] {
  return [...new Map(issues.map((i) => [JSON.stringify([i.path, i.message]), i])).values()];
}

/** The pages (no global blocks or exhibits) among these parts, as they are live or next. */
async function pagesById(
  tx: Queryable,
  org: OrganizationId,
  site: SiteId,
  ids: readonly string[],
  live: boolean,
): Promise<SitePages> {
  const parts = await readSiteParts(tx, org, site, ids, live);
  const documents = parts.filter((p) => p.kind === "page" && p.document !== null);
  // Stored pages core refuses hold nothing: each is checked by itself, its links not looked up.
  const pages: SitePage[] = [];
  for (const { document } of documents) {
    const read = validateSitePages({ pages: [document] }, everything(document));
    const page = read.ok ? read.value.pages[0] : undefined;
    if (page !== undefined) pages.push(page);
  }
  return { pages };
}

/** Whatever a stored document names, taken as there: it was looked up when it was saved. */
function everything(document: unknown) {
  const ids = new Set(idsNamed(document));
  return { pageIds: ids, globalIds: ids };
}

/**
 * A site's stored pages whole, live or next, as core reads them. A link to
 * a page that isn't among them is no reason to refuse it: a page of the
 * site may link to an exhibit that isn't published (T-207b), and visitors
 * see no such link.
 */
export function readWholePages(document: unknown): ReturnType<typeof validateSitePages> {
  const ids = new Set(idsNamed(document));
  const { exhibits } = document as { readonly exhibits?: unknown };
  for (const e of Array.isArray(exhibits) ? exhibits : []) ids.delete(idIn(e) ?? "");
  return validateSitePages(document, { pageIds: ids, globalIds: ids });
}

// ---------------------------------------------------------------------------
// An exhibit's pages are under its main page (T-207a, D-1050).

/** The pages of each exhibit in a stored or checked set, its main page too. */
const membersOf = (pages: SitePages): ReadonlySet<string> =>
  new Set((pages.exhibits ?? []).flatMap((e) => [e.coverPageId, ...e.pageIds]));

/** `pages` with those at new addresses there. */
const movedTo = (pages: SitePages, moves: ReadonlyMap<string, string>): SitePages =>
  moves.size === 0
    ? pages
    : {
        ...pages,
        pages: pages.pages.map((page) => {
          const address = moves.get(page.id);
          return address === undefined ? page : { ...page, address };
        }),
      };

/** A whole set with each exhibit's pages under its main page; `before`: what the site had. */
function placeWhole(
  pages: SitePages,
  before: readonly SitePages[],
): { readonly pages: SitePages; readonly issues: readonly Issue[] } {
  if (pages.exhibits === undefined) return { pages, issues: [] };
  const were = new Map(before.flatMap((b) => b.pages.map((p) => [p.id, p.address] as const)));
  const { moves, problems } = placeExhibitPages(
    pages.exhibits.map((e) => {
      const coverWas = were.get(e.coverPageId);
      return { ...e, ...(coverWas === undefined ? {} : { coverWas }) };
    }),
    new Map(pages.pages.map((p) => [p.id, p.address])),
    new Set(),
    new Set(before.flatMap((b) => [...membersOf(b)])),
  );
  return {
    pages: movedTo(pages, moves),
    issues: problems.map((problem) =>
      issue(
        ["exhibits", (pages.exhibits ?? []).findIndex((e) => e.id === problem.exhibitId)],
        problem.code,
        problem.message,
      ),
    ),
  };
}

/** The pages and exhibits a save changes, with the exhibits' pages put under their main pages. */
interface PlacedPages {
  readonly ok: true;
  readonly pages: SitePages;
  /** Every page that moved, by ID; those not in the save are whole in `also`. */
  readonly moves: ReadonlyMap<string, string>;
  readonly also: readonly SitePage[];
}

/**
 * Puts the exhibits' pages a save has to do with under their main pages:
 * all the pages of an exhibit saved, or whose main page is saved; else only
 * those saved. `saved`: the save as core checked it; `gone`: what it takes off.
 */
async function placeSaved(
  tx: Queryable,
  org: OrganizationId,
  site: SiteId,
  saved: SitePages,
  gone: ReadonlySet<string>,
): Promise<PlacedPages | ServiceRefusal> {
  const inSave = new Map(saved.pages.map((p) => [p.id, p]));
  const exhibits: ExhibitToPlace[] = [...(saved.exhibits ?? [])];
  const theirs = new Set(exhibits.map((e) => e.id));
  const taken = membersOf(saved);
  // The exhibits of the pages saved, those saved with them or taken off apart.
  const holding = await exhibitsOfPages(tx, org, site, [...inSave.keys()]);
  const others = new Set(
    [...holding].flatMap(([id, e]) =>
      theirs.has(e.id) || gone.has(e.id) || taken.has(id) ? [] : [e.id],
    ),
  );
  for (const { document } of await readSiteParts(tx, org, site, [...others])) {
    const e = document as Exhibit;
    exhibits.push({
      ...e,
      pageIds: inSave.has(e.coverPageId) ? e.pageIds : e.pageIds.filter((id) => inSave.has(id)),
    });
  }
  if (exhibits.length === 0) return { ok: true, pages: saved, moves: new Map(), also: [] };

  const ids = [...new Set(exhibits.flatMap((e) => [e.coverPageId, ...e.pageIds]))];
  const stored = new Map((await readPartStates(tx, org, site, ids)).map((p) => [p.id, p]));
  const addresses = new Map<string, string>();
  for (const id of ids) {
    const address = inSave.get(id)?.address ?? stored.get(id)?.address;
    if (address != null) addresses.set(id, address);
  }
  const placing = exhibits.map((e) => {
    const coverWas = stored.get(e.coverPageId)?.address;
    return { ...e, ...(coverWas == null ? {} : { coverWas }) };
  });
  const settled = new Set([
    ...(await exhibitsOfPages(tx, org, site, ids)).keys(),
    ...(await exhibitsOfPages(tx, org, site, ids, true)).keys(),
  ]);
  // Addresses other pages have are found as they are asked for, never all of the site's read.
  const inTheWay = new Set(saved.pages.filter((p) => !addresses.has(p.id)).map((p) => p.address));
  const free = new Set([...addresses.keys(), ...inSave.keys(), ...gone]);
  let placed = placeExhibitPages(placing, addresses, inTheWay, settled);
  for (;;) {
    const found = await partsInTheWay(tx, org, site, [...placed.moves.values()], [], [...free]);
    if (found.addresses.size === 0) break;
    for (const address of found.addresses) inTheWay.add(address);
    placed = placeExhibitPages(placing, addresses, inTheWay, settled);
  }
  if (placed.problems.length > 0) {
    return refused(
      placed.problems.map((p) => {
        const e = (saved.exhibits ?? []).findIndex((x) => x.id === p.exhibitId);
        const n = saved.pages.findIndex((x) => x.id === p.pageId);
        const list = saved.exhibits?.[e]?.pageIds.indexOf(p.pageId) ?? -1;
        return issue(
          e < 0
            ? n < 0
              ? ["pages"]
              : ["pages", n, "address"]
            : ["exhibits", e, ...(list < 0 ? ["coverPageId"] : ["pageIds", list])],
          p.code,
          p.message,
        );
      }),
    );
  }
  const also: SitePage[] = [];
  const moving = [...placed.moves.keys()].filter((id) => !inSave.has(id));
  for (const batch of await partBatches(tx, org, site, moving)) {
    for (const { id, document } of await readSiteParts(tx, org, site, batch)) {
      const address = placed.moves.get(id);
      if (document !== null && address !== undefined)
        also.push({ ...(document as SitePage), address });
    }
  }
  return { ok: true, pages: movedTo(saved, placed.moves), moves: placed.moves, also };
}

// ---------------------------------------------------------------------------
// The whole set of a site's pages, saved as one draft.

/** All of a site's pages (untrusted) checked, as the site's whole set. */
export async function checkWholePages(
  tx: Queryable,
  org: OrganizationId,
  site: SiteId,
  input: unknown,
): Promise<{ ok: true; pages: SitePages } | ServiceRefusal> {
  const result = validateSitePages(input);
  if (!result.ok) return refused(result.issues);
  const outside = await outsideTheSite(tx, org, site, result.value);
  if (outside.length > 0) return refused(outside);
  // The standard pages and locked elements of what is live, and of the draft, stay (T-205a, D-1010).
  const lost: Issue[] = [];
  const before: SitePages[] = [];
  let published: SitePages | undefined;
  const live = await readSitePages(tx, org, site);
  if (live.version > 0) {
    const read = readWholePages(live.pages);
    if (read.ok) {
      lost.push(...standardPageIssues(read.value, result.value, { live: true }));
      published = read.value;
      before.push(read.value);
    }
  }
  const draft = readWholePages(await readNextSitePages(tx, org, site));
  if (draft.ok) {
    // A mark visitors haven't seen can still be taken back (S-1030).
    lost.push(...standardPageIssues(draft.value, result.value, { published }));
    before.push(draft.value);
  }
  lost.push(...behindOculusPages(result.value, before));
  if (lost.length > 0) return refused(once(lost));
  const placed = placeWhole(result.value, before);
  if (placed.issues.length > 0) return refused(placed.issues);
  return { ok: true, pages: placed.pages };
}

/** Puts a checked whole set in the draft: what it leaves out is taken off. Under `lockSitePages`. */
export async function saveWholePages(
  tx: Queryable,
  org: OrganizationId,
  site: SiteId,
  pages: SitePages,
  by: UserId,
): Promise<void> {
  const parts = partsOf(pages);
  const kept = new Set(parts.map((p) => p.value.id));
  const next = (await readNextSitePages(tx, org, site)) as SitePages;
  const remove = partsOf(next).flatMap((p) => (kept.has(p.value.id) ? [] : [p.value.id]));
  await saveParts(
    tx,
    org,
    site,
    parts,
    remove,
    by,
    parts.map((p) => p.value.id),
  );
}

// ---------------------------------------------------------------------------
// Some of a site's pages, saved in the draft (T-208a): only they are read,
// checked and written, however many the site has.

/** What a save changes, checked for its shape. */
export interface PageChanges {
  /** Added, or put in place of what is there with the same ID; each whole. */
  readonly pages: readonly unknown[];
  readonly globals: readonly unknown[];
  readonly exhibits: readonly unknown[];
  /** Taken off the site. */
  readonly remove: readonly string[];
  /** Standard pages to hide, and to show again. */
  readonly hide: readonly string[];
  readonly show: readonly string[];
  /** The version each of them was read at, by ID; 0 for a new one. */
  readonly versions: ReadonlyMap<string, number>;
}

const isObject = (value: unknown): value is object => typeof value === "object" && value !== null;

/** The changes as asked for (untrusted), or undefined when that isn't what they are. */
export function readPageChanges(input: unknown): PageChanges | undefined {
  const lists = ["pages", "globals", "exhibits", "remove", "hide", "show"] as const;
  if (!hasOnly(input, [...lists, "versions"])) return undefined;
  const list = (key: string): readonly unknown[] | undefined => {
    const value = own(input, key) ?? [];
    return Array.isArray(value) && value.length <= MAX_CHANGES ? value : undefined;
  };
  const words = (key: string): readonly string[] | undefined => {
    const value = list(key);
    return value?.every((v): v is string => typeof v === "string") === true ? value : undefined;
  };
  const [pages, globals, exhibits] = [list("pages"), list("globals"), list("exhibits")];
  const [remove, hide, show] = [words("remove"), words("hide"), words("show")];
  const given = own(input, "versions") ?? {};
  if (
    pages === undefined ||
    globals === undefined ||
    exhibits === undefined ||
    remove?.every(isRecordId) !== true ||
    hide === undefined ||
    show === undefined ||
    !isObject(given)
  ) {
    return undefined;
  }
  const versions = new Map<string, number>();
  for (const [id, version] of Object.entries(given)) {
    if (typeof version !== "number" || !Number.isSafeInteger(version) || version < 0) {
      return undefined;
    }
    versions.set(id, version);
  }
  const changed = [...pages, ...globals, ...exhibits].map(idIn);
  // Each says which version it was read at, so no one's change is written over unseen.
  if (![...changed, ...remove].every((id) => id === undefined || versions.has(id)))
    return undefined;
  if (changed.length + remove.length + hide.length + show.length === 0) return undefined;
  return { pages, globals, exhibits, remove: [...new Set(remove)], hide, show, versions };
}

/** How many pages, global blocks or exhibits one save changes at most. */
export const MAX_CHANGES = 200;

export interface SavedPageChanges {
  readonly ok: true;
  /** The version of each part saved, by ID. */
  readonly versions: Readonly<Record<string, number>>;
  /** Pages of an exhibit put under its main page (T-207a): their addresses now, by ID. */
  readonly moved?: Readonly<Record<string, string>>;
  /**
   * The pages' draft: its version (a publish names it), and the live version
   * it started from. Left out when only exhibits' own things changed: each
   * exhibit's draft is its own (T-207b).
   */
  readonly draft?: {
    readonly version: number;
    readonly basedOn: number;
    readonly changedAt: string;
  };
}

const idIn = (value: unknown): string | undefined => {
  const id = typeof value === "object" && value !== null ? (value as { id?: unknown }).id : null;
  return typeof id === "string" ? id : undefined;
};

/** Saves the changes in the draft, all of them or none. */
export async function savePageChanges(
  tx: Queryable,
  org: OrganizationId,
  site: SiteId,
  changes: PageChanges,
  by: UserId,
  /** For someone who may edit only these exhibits (T-207f, D-1061). */
  only?: ReadonlySet<string>,
): Promise<SavedPageChanges | ServiceRefusal> {
  await lockSitePages(tx, org, site);
  const lists = [
    ["pages", "page", changes.pages],
    ["globals", "global", changes.globals],
    ["exhibits", "exhibit", changes.exhibits],
  ] as const;
  const saving = lists.flatMap(([, , list]) => list.flatMap((value) => idIn(value) ?? []));
  const touched = [...new Set([...saving, ...changes.remove])];

  // No one's change is written over unseen: each part is still as it was read.
  const stored = new Map(
    (await readPartStates(tx, org, site, idsNamed(touched))).map((p) => [p.id, p]),
  );
  if (only !== undefined) {
    // Before anything else is said about what is there.
    const beyond = await beyondExhibits(tx, org, site, changes, stored, only);
    if (beyond !== undefined) return beyond;
  }
  const conflicts = touched.flatMap((id) => {
    const now = stored.get(id);
    const there = now !== undefined && !now.removed;
    const read = changes.versions.get(id);
    // One taken off in the draft may be put back by whoever saw it gone.
    if (read === now?.version || (read === 0 && !there)) return [];
    return [
      issue(
        ["versions", id],
        "version_conflict",
        there
          ? `"${now.name ?? ""}" was changed by someone else meanwhile. Read it again.`
          : "This was taken off the site by someone else meanwhile.",
      ),
    ];
  });
  if (conflicts.length > 0) return { ok: false, issues: conflicts };

  const wasHidden = await readDraftHides(tx, org, site);
  const hidden = [...wasHidden.filter((k) => !changes.show.includes(k)), ...changes.hide];
  const input = {
    pages: changes.pages,
    globals: changes.globals,
    exhibits: await withStartingHeaders(tx, org, site, changes, stored),
    ...(hidden.length === 0 ? {} : { hidden }),
  };
  const removed = new Set(changes.remove);
  const known = await knownParts(
    tx,
    org,
    site,
    idsNamed(input).filter((id) => !removed.has(id)),
  );
  // An ID being saved is only what it is saved as.
  const others = (ids: ReadonlySet<string>) =>
    new Set([...ids].filter((id) => !saving.includes(id)));
  const result = validateSitePages(input, {
    pageIds: others(known.pageIds),
    globalIds: others(known.globalIds),
  });
  if (!result.ok) return refused(result.issues);
  // An exhibit's menu, and its link back to the main site, never leave its header (T-207c).
  const { exhibits: checked } = result.value;
  const kept: SitePages = {
    ...result.value,
    ...(checked === undefined
      ? {}
      : {
          exhibits: checked.map((e) =>
            e.header === undefined ? e : { ...e, header: keptExhibitHeader(e.header) },
          ),
        }),
  };
  const again = validateSitePages(kept, {
    pageIds: others(known.pageIds),
    globalIds: others(known.globalIds),
  });
  if (!again.ok) return refused(again.issues);
  const placed = await placeSaved(tx, org, site, again.value, removed);
  if (!placed.ok) return placed;
  const { pages, moves, also } = placed;
  const looks = await lookIssues(tx, org, site, pages.exhibits ?? [], false);
  if (looks.length > 0) return refused(looks);

  const problems: Issue[] = [];
  lists.forEach(([list, kind, values]) => {
    values.forEach((value, i) => {
      const id = idIn(value);
      const was = id === undefined ? undefined : stored.get(id);
      if (was !== undefined && was.kind !== kind) {
        problems.push(
          issue([list, i, "id"], "duplicate_id", "Another part of the site has this ID."),
        );
      }
      if (id !== undefined && removed.has(id)) {
        problems.push(issue([list, i, "id"], "duplicate_id", "This is both saved and removed."));
      }
    });
  });
  const inTheWay = await partsInTheWay(
    tx,
    org,
    site,
    pages.pages.map((p) => p.address),
    (pages.globals ?? []).map((g) => g.name),
    // Those the exhibits' pages leave are free again.
    [...touched, ...also.map((p) => p.id)],
  );
  pages.pages.forEach((page, i) => {
    if (!inTheWay.addresses.has(page.address)) return;
    problems.push(
      issue(
        ["pages", i, "address"],
        "duplicate_address",
        `Another page already has the address ${page.address}.`,
      ),
    );
  });
  (pages.globals ?? []).forEach((global, i) => {
    if (!inTheWay.names.has(lowerAscii(global.name))) return;
    problems.push(
      issue(
        ["globals", i, "name"],
        "duplicate_name",
        `Another global block is already named ${global.name}.`,
      ),
    );
  });
  const inExhibits = await exhibitsOfPages(
    tx,
    org,
    site,
    (pages.exhibits ?? []).flatMap((e) => [e.coverPageId, ...e.pageIds]),
  );
  (pages.exhibits ?? []).forEach((exhibit, i) => {
    [exhibit.coverPageId, ...exhibit.pageIds].forEach((pageId, n) => {
      const other = inExhibits.get(pageId);
      if (other === undefined || touched.includes(other.id)) return;
      problems.push(
        issue(
          ["exhibits", i, ...(n === 0 ? ["coverPageId"] : ["pageIds", n - 1])],
          "page_in_two_exhibits",
          `A page can be in one exhibit only. This one is in "${other.title}".`,
        ),
      );
    });
  });
  if (problems.length > 0) return refused(problems);

  const heavy = await tooHeavy(tx, org, site, lists);
  if (heavy.length > 0) return refused(heavy);
  const outside = await outsideTheSite(tx, org, site, pages);
  if (outside.length > 0) return refused(outside);
  const inUse = await stillUsed(tx, org, site, changes.remove, saving);
  if (inUse.length > 0) {
    // What else of the site uses it is not an exhibit's editor's to know.
    return only === undefined ? refused(inUse) : refused(inUse.map((i) => stillUsedElsewhere(i)));
  }

  // The standard pages and locked elements of what is live, and of the draft, stay (T-205a, D-1010).
  const lost: Issue[] = [];
  const compared = [...pages.pages.map((p) => p.id), ...changes.remove];
  const published = await pagesById(tx, org, site, compared, true);
  lost.push(...standardPageIssues(published, pages, { live: true }));
  // A mark visitors haven't seen can still be taken back (S-1030).
  const stood = await pagesById(tx, org, site, compared, false);
  lost.push(...standardPageIssues(stood, pages, { published }));
  lost.push(...behindOculusPages(pages, [published, stood]));
  if (lost.length > 0) return refused(once(lost));

  const own = await othersOfExhibits(tx, org, site, [
    ...changes.remove,
    ...(pages.exhibits ?? []).map((e) => e.id),
  ]);
  const taken = await exhibitsOfPages(tx, org, site, changes.remove);
  const versions = await saveParts(
    tx,
    org,
    site,
    [...partsOf(pages), ...partsOf({ pages: also })],
    changes.remove,
    by,
  );
  // Whose draft changed: the site's own only when something of the site's did (T-207b).
  const hides = changes.hide.length + changes.show.length > 0;
  const touchedNow = [...pages.pages.map((p) => p.id), ...also.map((p) => p.id), ...own];
  const theirs = await exhibitsOfPages(tx, org, site, touchedNow);
  const drafted = new Set((await draftedParts(tx, org, site, null)).map((p) => p.id));
  const sites =
    hides ||
    changes.globals.length > 0 ||
    pages.pages.some((p) => !theirs.has(p.id)) ||
    own.some((id) => drafted.has(id)) ||
    changes.remove.some(
      (id) => drafted.has(id) || (stored.get(id)?.kind !== "exhibit" && !taken.has(id)),
    );
  if (only !== undefined && sites) throw new Error("An exhibit's editor changed the site.");
  const draft = sites
    ? await touchPagesDraft(tx, org, site, by, hides ? pagesDraftDocument(pages) : undefined)
    : undefined;
  return {
    ok: true,
    versions: Object.freeze(Object.fromEntries(versions)),
    ...(moves.size === 0 ? {} : { moved: Object.freeze(Object.fromEntries(moves)) }),
    ...(draft === undefined ? {} : { draft }),
  };
}

/**
 * The exhibits to save, each new one with a header and menu of its own to
 * start with (T-207c, D-1052): the site's header as its design's draft has
 * it, with the exhibit's menu, which leads to its pages. One from before
 * that is given them when its `header` is asked for as `"site"`.
 */
async function withStartingHeaders(
  tx: Queryable,
  org: OrganizationId,
  site: SiteId,
  changes: PageChanges,
  stored: ReadonlyMap<string, PartState>,
): Promise<readonly unknown[]> {
  const starts = (e: unknown): e is Record<string, unknown> => {
    const id = idIn(e);
    if (id === undefined) return false;
    const { header } = e as { readonly header?: unknown };
    return header === "site" || (header === undefined && !stored.has(id));
  };
  if (!changes.exhibits.some(starts)) return changes.exhibits;
  const draft = (await readDesignDrafts(tx, org, site)).find((d) => d.part === "header_footer");
  const document =
    draft?.document ?? (await readSiteHeaderFooter(tx, org, site)).document ?? EMPTY_HEADER_FOOTER;
  const read = validateSiteHeaderFooter(document);
  const header = startingExhibitHeader(read.ok ? read.value : EMPTY_HEADER_FOOTER);
  const typed = new Map(
    changes.pages.flatMap((p): [string, unknown][] => {
      const id = idIn(p);
      return id === undefined ? [] : [[id, (p as { readonly title?: unknown }).title]];
    }),
  );
  const out: unknown[] = [];
  for (const e of changes.exhibits) {
    if (!starts(e)) {
      out.push(e);
      continue;
    }
    const pageIds: readonly unknown[] = Array.isArray(e.pageIds) ? e.pageIds : [];
    const ids = [e.coverPageId, ...pageIds.slice(0, MAX_MENU_ITEMS)].filter(isRecordId);
    const names = new Map(
      (await readPartStates(tx, org, site, ids)).map((p): [string, unknown] => [p.id, p.name]),
    );
    const pages = ids.flatMap((id) => {
      const title = typed.get(id) ?? names.get(id);
      return typeof title === "string" && title.trim() !== "" ? [{ id, title }] : [];
    });
    out.push({ ...e, header, menu: e.menu ?? startingExhibitMenu(pages) });
  }
  return out;
}

/** The pages these exhibits led to before a save of them. */
async function othersOfExhibits(
  tx: Queryable,
  org: OrganizationId,
  site: SiteId,
  exhibitIds: readonly string[],
): Promise<readonly string[]> {
  if (exhibitIds.length === 0) return [];
  return (await readSiteParts(tx, org, site, idsNamed(exhibitIds))).flatMap((p) => {
    if (p.kind !== "exhibit" || p.document === null) return [];
    const e = p.document as Exhibit;
    return [e.coverPageId, ...e.pageIds];
  });
}

/**
 * The pages and global blocks too heavy to open well (T-208d). How many a
 * site has is up to its people; how much one holds is not. One that already
 * held more may still be saved, as long as it doesn't grow.
 */
async function tooHeavy(
  tx: Queryable,
  org: OrganizationId,
  site: SiteId,
  lists: readonly (readonly [string, PartKind, readonly unknown[]])[],
): Promise<readonly Issue[]> {
  const issues: Issue[] = [];
  for (const [list, kind, values] of lists) {
    for (const [i, given] of values.entries()) {
      // An exhibit's own words, header and menus: how many pages it leads to has no limit.
      const value = ownDocument({ kind, value: given as object });
      const size = JSON.stringify(value).length;
      if (size <= MAX_PART_SIZE) continue;
      const [was] = await readSiteParts(tx, org, site, idsNamed(idIn(value)));
      if (
        was?.document != null &&
        size <= JSON.stringify(ownDocument({ kind, value: was.document })).length
      ) {
        continue;
      }
      const named = value as { readonly title?: string; readonly name?: string };
      issues.push(
        issue(
          [list, i],
          "too_heavy",
          `"${named.title ?? named.name ?? ""}" holds too much to open well (${kilobytes(size)}, and one can hold ${kilobytes(MAX_PART_SIZE)}). Move some of it to another page.`,
        ),
      );
    }
  }
  return issues;
}

const kilobytes = (size: number): string => `${String(Math.ceil(size / 1000))} KB`;

/** A name as the database's key for it: A to Z in lower case, nothing else changed. */
const lowerAscii = (text: string): string =>
  text.replace(/[A-Z]/g, (letter) => letter.toLowerCase());

/** The standard pages the draft hides, else those hidden now. */
async function readDraftHides(
  tx: Queryable,
  org: OrganizationId,
  site: SiteId,
): Promise<readonly string[]> {
  const draft = (await readDesignDrafts(tx, org, site)).find((d) => d.part === "pages");
  const document = draft?.document ?? (await readPagesHeader(tx, org, site)).document;
  const hidden = (document as { readonly hidden?: unknown } | null)?.hidden;
  return Array.isArray(hidden) ? hidden.filter((k): k is string => typeof k === "string") : [];
}

const stillUsedElsewhere = ({ path }: Issue): Issue =>
  issue(
    [...path],
    "still_used",
    "A page or menu still links to this one, so it can't be deleted yet. Take the link out first; one outside the exhibit is a site manager's to change.",
  );

/** Once this many uses of what is taken off are said, no more pages are looked through. */
const MAX_USES_SAID = 20;

/** Why these can't be taken off: what still links to a page, places a global block or leads through one. */
export async function stillUsed(
  tx: Queryable,
  org: OrganizationId,
  site: SiteId,
  remove: readonly string[],
  saving: readonly string[],
): Promise<readonly Issue[]> {
  if (remove.length === 0) return [];
  const removed = new Set(remove);
  const names = new Map(
    (await readPartStates(tx, org, site, remove)).map((p) => [p.id, p.name ?? ""]),
  );
  const issues: Issue[] = [];
  const say = (id: string, user: string) =>
    issues.push(
      issue(
        ["remove", remove.indexOf(id)],
        "still_used",
        `"${names.get(id) ?? ""}" can't be taken off yet: "${user}" still uses it. Change that first.`,
      ),
    );
  // An exhibit saved with this has its pages checked already.
  const holding = await exhibitsOfPages(tx, org, site, remove);
  for (const [pageId, exhibit] of holding) {
    if (!removed.has(exhibit.id) && !saving.includes(exhibit.id)) say(pageId, exhibit.title);
  }
  const named = await partsNaming(tx, org, site, remove, { except: saving });
  for (const ids of await partBatches(tx, org, site, named)) {
    // The first few are enough to go and change: a global block can be on every page.
    if (issues.length >= MAX_USES_SAID) break;
    for (const part of await readSiteParts(tx, org, site, ids)) {
      if (part.document === null) continue;
      if (part.kind === "exhibit") {
        // Its header or menus: that it leads to a page was said above.
        const { title } = part.document as Exhibit;
        const linked = exhibitLinks(part.document as Exhibit).flatMap(({ link }) =>
          link.type === "page" ? [link.pageId] : [],
        );
        for (const id of new Set(linked))
          if (removed.has(id) && holding.get(id)?.id !== part.id) say(id, title);
        continue;
      }
      const one = part.kind === "page" ? { pages: [part.document] } : { globals: [part.document] };
      const read = validateSitePages(one, everything(part.document));
      // One core can't read may use it: it is named as it might.
      const page = read.ok ? read.value.pages[0] : undefined;
      const used = read.ok
        ? [...pageLinkIds(read.value), ...(page === undefined ? [] : placedGlobalIds(page))]
        : idsNamed(part.document);
      const { title, name } = part.document as { title?: string; name?: string };
      for (const id of new Set(used)) if (removed.has(id)) say(id, title ?? name ?? "");
    }
  }
  return issues;
}

// ---------------------------------------------------------------------------
// Publishing.

/** What a publish of the pages did. */
export type PublishedPages =
  | ServiceRefusal
  | {
      readonly ok: true;
      /** Nothing but pages still marked as drafts: the live pages stay as they are. */
      readonly nothing: boolean;
      /** The pages and global blocks made live, for the accessibility check. */
      readonly published: readonly string[];
      /** The draft that stays, with the pages still marked as drafts. */
      readonly left?: { readonly document: object; readonly basedOn: number };
    };

/** What a publish of the site's own pages, or of one exhibit, would do, before anything is checked. */
export interface PublishPlan {
  readonly drafted: readonly PartState[];
  readonly removed: readonly PartState[];
  /** The pages still marked as drafts, by ID. */
  readonly waiting: ReadonlyMap<string, PartState>;
  /** The pages, then the global blocks, that go live. */
  readonly going: readonly string[];
  /** Live pages marked as drafts again. */
  readonly withdrawn: readonly string[];
  /** The exhibit, when it goes live with all of its pages. */
  readonly wholeExhibits: readonly string[];
  /** The exhibit, when some of its pages are still marked as drafts. */
  readonly partly: readonly { readonly id: string; readonly pages: readonly string[] }[];
  /** Publishing would change nothing that visitors see. */
  readonly nothing: boolean;
  /** Which built-in pages the site shows, or its order, would change (S-2800). */
  readonly listed: boolean;
  /** Why an exhibit can't be published yet: its main page, or every other page of it, is still a draft. */
  readonly waits?: string;
}

/** A plan's parts but for its exhibit: the pages and global blocks of `drafted`. */
function planParts(drafted: readonly PartState[]) {
  const removed = drafted.filter((p) => p.removed);
  const waiting = new Map(
    drafted.flatMap((p): [string, PartState][] => (p.waiting ? [[p.id, p]] : [])),
  );
  // Pages first: a page and the global block it places are checked by themselves.
  const going = [
    ...drafted.filter((p) => p.kind === "page" && !p.removed && !p.waiting),
    ...drafted.filter((p) => p.kind === "global" && !p.removed),
  ].map((p) => p.id);
  const withdrawn = [...waiting.values()].filter((p) => p.live).map((p) => p.id);
  return { drafted, removed, waiting, going, withdrawn };
}

/** What publishing the site's own pages would do: never anything of an exhibit's (T-207b, D-1051). */
export async function planPublish(
  tx: Queryable,
  org: OrganizationId,
  site: SiteId,
  hides: { readonly hidden?: unknown },
): Promise<PublishPlan> {
  const plan = planParts(await draftedParts(tx, org, site, null));
  const now = (await readPagesHeader(tx, org, site)).document as SitePages;
  const listed =
    canonicalJson(pagesDraftDocument(hides as SitePages)) !==
      canonicalJson(pagesDraftDocument(now)) || (await orderDrafted(tx, org, site));
  const nothing =
    plan.waiting.size > 0 &&
    [plan.going, plan.removed, plan.withdrawn].every((list) => list.length === 0) &&
    !listed;
  return { ...plan, wholeExhibits: [], partly: [], nothing, listed };
}

/** What publishing one exhibit would do: itself and its own pages, never anything else (T-207b, D-1051). */
export async function planExhibit(
  tx: Queryable,
  org: OrganizationId,
  site: SiteId,
  exhibitId: string,
): Promise<PublishPlan> {
  const plan = planParts(await draftedParts(tx, org, site, exhibitId));
  const wholeExhibits: string[] = [];
  const partly: { id: string; pages: readonly string[] }[] = [];
  let waits: string | undefined;
  const [next] = await readSiteParts(tx, org, site, [exhibitId]);
  if (next?.document != null) {
    const e = next.document as Exhibit;
    const pages = [e.coverPageId, ...e.pageIds];
    const ready = pages.filter((page) => !plan.waiting.has(page));
    if (ready.length === pages.length) {
      if (plan.drafted.some((p) => p.id === exhibitId)) wholeExhibits.push(exhibitId);
    } else if (plan.waiting.has(e.coverPageId)) {
      waits = `"${plan.waiting.get(e.coverPageId)?.name ?? ""}", the opening page of "${e.title}", is still marked as a draft. Mark it as ready, then publish.`;
    } else if (ready.length === 1) {
      waits = `Every page of "${e.title}" but its opening page is still marked as a draft. Mark one as ready, then publish.`;
    } else {
      const [live] = await readSiteParts(tx, org, site, [exhibitId], true);
      const shown = { ...e, pageIds: ready.slice(1) };
      if (canonicalJson(live?.document ?? null) !== canonicalJson(shown)) {
        partly.push({ id: exhibitId, pages: ready });
      }
    }
  }
  const { going, removed, withdrawn } = plan;
  const nothing = [going, removed, withdrawn, wholeExhibits, partly].every((l) => l.length === 0);
  return {
    ...plan,
    wholeExhibits,
    partly,
    nothing,
    listed: false,
    ...(waits === undefined ? {} : { waits }),
  };
}

/** The locks a publish of the pages holds, taken before any draft row's (as every save takes them). */
export { lockSitePages };

type OutsideTheme =
  | ((
      built: Pick<SitePage, "layout" | "blueprint">,
    ) => Promise<readonly (readonly (string | number)[])[]>)
  | undefined;

/**
 * Publishes the site's own pages and global blocks (`document`: the draft's
 * own row, which standard pages it hides). `outside` finds what a page holds
 * that isn't of the theme, when the site doesn't allow it (T-131f, D-247).
 */
export async function publishPages(
  tx: Queryable,
  org: OrganizationId,
  site: SiteId,
  draft: { readonly document: unknown; readonly basedOn: number },
  by: UserId,
  outside: OutsideTheme,
): Promise<PublishedPages> {
  const header = validateSitePages({ ...(draft.document as object), pages: [] });
  if (!header.ok) return refused(header.issues);
  const plan = await planPublish(tx, org, site, header.value);
  const checked = await checkPlan(tx, org, site, plan, null, by, outside);
  if (!checked.ok) return checked;
  // A global block goes only once no page visitors see shows it: an exhibit's may, until it is published.
  const globals = plan.removed.filter((p) => p.kind === "global");
  const showing = await partsNaming(
    tx,
    org,
    site,
    globals.map((g) => g.id),
    // Nor one marked as a draft again: visitors see none of it after this.
    {
      live: true,
      except: [...plan.going, ...plan.removed.map((p) => p.id), ...plan.withdrawn],
    },
  );
  if (showing.length > 0) {
    const [first] = await readPartStates(tx, org, site, showing.slice(0, 1));
    return refused([
      issue(
        [],
        "still_used",
        `Visitors still see "${globals.map((g) => g.name ?? "").join('", "')}" on "${first?.name ?? ""}", a page of an exhibit. Publish that exhibit first.`,
      ),
    ]);
  }

  const live = await readPagesHeader(tx, org, site, { lock: true });
  if (live.version !== draft.basedOn) {
    return {
      ok: false,
      issues: [
        issue(
          ["pages"],
          "published_changed",
          "The site's live pages were changed since this draft was started. Discard the draft and start again from what is live.",
        ),
      ],
    };
  }
  const hides = pagesDraftDocument(header.value);
  if (plan.nothing) return { ok: true, nothing: true, published: [] };
  await goLive(tx, org, site, plan, by, true);
  const version = await publishPagesHeader(tx, org, site, hides, by);
  return {
    ok: true,
    nothing: false,
    published: plan.going,
    ...(plan.waiting.size === 0 ? {} : { left: { document: hides, basedOn: version } }),
  };
}

/** Publishes one exhibit, and nothing of the site's or of another exhibit's (T-207b, D-1051). */
export async function publishExhibit(
  tx: Queryable,
  org: OrganizationId,
  site: SiteId,
  exhibitId: string,
  by: UserId,
  outside: OutsideTheme,
): Promise<PublishedPages> {
  const plan = await planExhibit(tx, org, site, exhibitId);
  if (plan.waits !== undefined) {
    return { ok: false, issues: [issue(["exhibit"], "exhibit_waits", plan.waits)] };
  }
  if (plan.nothing) return { ok: true, nothing: true, published: [] };
  const checked = await checkPlan(tx, org, site, plan, exhibitId, by, outside);
  if (!checked.ok) return checked;
  // A page visitors still see in another exhibit leaves that one first.
  const others = [
    ...(await exhibitsOfPages(
      tx,
      org,
      site,
      [
        ...(plan.partly[0]?.pages ?? []),
        ...(await readSiteParts(tx, org, site, plan.wholeExhibits)).flatMap((p) => {
          const e = p.document as Exhibit;
          return [e.coverPageId, ...e.pageIds];
        }),
      ],
      true,
    )),
  ].filter(([, e]) => e.id !== exhibitId);
  if (others.length > 0) {
    const names = new Map(
      (
        await readPartStates(
          tx,
          org,
          site,
          others.map(([id]) => id),
        )
      ).map((p) => [p.id, p.name ?? ""]),
    );
    return {
      ok: false,
      issues: others
        .slice(0, MAX_USES_SAID)
        .map(([id, e]) =>
          issue(
            ["exhibit"],
            "page_in_two_exhibits",
            `Visitors still see "${names.get(id) ?? ""}" in "${e.title}". Publish that exhibit first, then this one.`,
          ),
        ),
    };
  }
  const [was] = await readSiteParts(tx, org, site, [exhibitId], true);
  await goLive(tx, org, site, plan, by, false);
  const [now] = await readSiteParts(tx, org, site, [exhibitId], true);
  // New colours are under every page of it, so all of them are checked again (T-207h).
  const all =
    now?.document == null || sameLook(was?.document, now.document)
      ? []
      : [(now.document as Exhibit).coverPageId, ...(now.document as Exhibit).pageIds];
  return { ok: true, nothing: false, published: [...new Set([...plan.going, ...all])] };
}

/** Makes a checked plan live. */
async function goLive(
  tx: Queryable,
  org: OrganizationId,
  site: SiteId,
  plan: PublishPlan,
  by: UserId,
  order: boolean,
): Promise<void> {
  const { going, wholeExhibits, partly } = plan;
  await publishParts(
    tx,
    org,
    site,
    {
      publish: [...going, ...wholeExhibits],
      remove: plan.removed.map((p) => p.id),
      withdraw: plan.withdrawn,
      partly,
      order,
    },
    by,
  );
  // The marks the public host trusts these pages by (S-551, D-761).
  await markSiteParts(tx, org, site, [...going, ...wholeExhibits, ...partly.map((e) => e.id)]);
}

/** Everything a plan would make live, checked; the builder pages it changes get a revision each. */
async function checkPlan(
  tx: Queryable,
  org: OrganizationId,
  site: SiteId,
  plan: PublishPlan,
  scope: PartScope,
  by: UserId,
  outside: OutsideTheme,
): Promise<{ readonly ok: true } | ServiceRefusal> {
  const { removed, waiting, going, withdrawn, wholeExhibits, partly } = plan;

  // What was live and is taken off, or goes back to being a draft: never a standard page.
  const gone = [...removed.filter((p) => p.kind === "page").map((p) => p.id), ...withdrawn];
  for (const ids of await partBatches(tx, org, site, gone)) {
    const kept = standardPageIssues(
      await pagesById(tx, org, site, ids, true),
      await pagesById(tx, org, site, ids, false),
      { live: true },
    );
    if (kept.length > 0) return refused(kept);
  }
  // An address is one page's for visitors too: another's draft may be giving it up, unpublished yet.
  const inTheWay = await liveInTheWay(tx, org, site, going, gone);
  if (inTheWay.length > 0) {
    return refused(
      inTheWay.map(({ address, name }) =>
        issue(
          [],
          "address_in_use",
          `Visitors still find "${name}" at ${address}. Publish its new address first, then this.`,
        ),
      ),
    );
  }

  // The pages and global blocks that go live, a batch at a time.
  const toDraft = (from: string, page: PageNamed, path: (string | number)[]): Issue[] =>
    pageLinkIds(page).flatMap((id) => {
      const to = waiting.get(id);
      return to === undefined
        ? []
        : [
            issue(
              path,
              "links_to_draft",
              `"${from}" links to "${to.name ?? ""}", which is still a draft. Publish that page too, or take the link out.`,
            ),
          ];
    });
  for (const ids of await partBatches(tx, org, site, going)) {
    const parts = await readSiteParts(tx, org, site, ids);
    const input = {
      pages: parts.filter((p) => p.kind === "page").map((p) => p.document),
      globals: parts.filter((p) => p.kind === "global").map((p) => p.document),
    };
    const known = await knownParts(tx, org, site, idsNamed(input));
    const result = validateSitePages(input, known);
    if (!result.ok) return refused(result.issues);
    const batch = result.value;
    const missing = await outsideTheSite(tx, org, site, batch);
    if (missing.length > 0) return refused(missing);
    const before = await pagesById(tx, org, site, ids, true);
    const kept = standardPageIssues(before, batch, { live: true });
    // One of its own standard pages is in another batch, or unchanged: only what is here is compared.
    if (kept.length > 0) return refused(kept);
    const links = [
      ...batch.pages.flatMap((page, p) => toDraft(page.title, { pages: [page] }, ["pages", p])),
      ...(batch.globals ?? []).flatMap((global, g) =>
        toDraft(global.name, { pages: [], globals: [global] }, ["globals", g]),
      ),
    ];
    if (links.length > 0) return refused(links);
    // A global block is the site's: an exhibit's page shows it once the site has published it.
    if (scope !== null) {
      const placed = [...new Set(batch.pages.flatMap((page) => placedGlobalIds(page)))];
      const unpublished = (await readPartStates(tx, org, site, placed)).filter((g) => !g.live);
      if (unpublished.length > 0) {
        return refused(
          unpublished.map((g) =>
            issue(
              ["pages", batch.pages.findIndex((page) => placedGlobalIds(page).includes(g.id))],
              "global_not_published",
              `This shows the global block "${g.name ?? ""}", which isn't published yet. Publish the site's own changes first.`,
            ),
          ),
        );
      }
    }
    if (outside !== undefined) {
      const found: Issue[] = [];
      for (const [p, page] of batch.pages.entries()) {
        for (const path of await outside(page)) {
          found.push(
            issue(
              [p, ...path],
              "advanced_design_off",
              `Page "${page.title}" uses a value outside the theme, and this site doesn't have Advanced design on. Replace it with one of the theme's values.`,
            ),
          );
        }
      }
      if (found.length > 0) return refused(found);
    }
    // A revision of each builder page this publish changes (T-131c2, D-247).
    await insertPageRevisions(
      tx,
      org,
      site,
      changedBuilderPages(before, batch).flatMap((page) => {
        const layout = builtPage(page);
        return layout === undefined ? [] : [{ id: page.id, title: page.title, layout }];
      }),
      by,
    );
  }
  // What stays live as it is and links to a page that goes back to being a draft.
  if (withdrawn.length > 0) {
    const all = await partsNaming(tx, org, site, withdrawn, {
      live: true,
      except: [...going, ...removed.map((p) => p.id)],
    });
    // Others' links to it are left out for visitors while it isn't live (T-207b).
    const holding = await exhibitsOfPages(tx, org, site, all, true);
    const names = all.filter((id) => (holding.get(id)?.id ?? null) === scope);
    for (const ids of await partBatches(tx, org, site, names)) {
      for (const part of await readSiteParts(tx, org, site, ids, true)) {
        if (part.kind === "exhibit") continue;
        const one =
          part.kind === "page" ? { pages: [part.document] } : { globals: [part.document] };
        const read = validateSitePages(one, everything(part.document));
        if (!read.ok) continue;
        const name = read.value.pages[0]?.title ?? read.value.globals?.[0]?.name ?? "";
        const links = toDraft(name, read.value, []);
        if (links.length > 0) return refused(links);
      }
    }
  }

  for (const id of [...wholeExhibits, ...partly.map((e) => e.id)]) {
    const documents = (await readSiteParts(tx, org, site, [id])).map((p) => p.document);
    const known = await knownParts(tx, org, site, idsNamed(documents));
    const result = validateSitePages({ pages: [], exhibits: documents }, known);
    if (!result.ok) return refused(result.issues);
    const missing = await outsideTheSite(tx, org, site, result.value);
    if (missing.length > 0) return refused(missing);
    const looks = await lookIssues(tx, org, site, result.value.exhibits ?? [], true);
    if (looks.length > 0) return refused(looks);
    const header = result.value.exhibits?.[0]?.header;
    if (outside !== undefined && header !== undefined) {
      const found = await outside(header);
      if (found.length > 0) {
        return refused(
          found.map((path) =>
            issue(
              ["exhibits", 0, "header", ...path],
              "advanced_design_off",
              "The exhibit's header uses a value outside the theme, and this site doesn't have Advanced design on. Replace it with one of the theme's values.",
            ),
          ),
        );
      }
    }
  }
  return { ok: true };
}

type PageNamed = Parameters<typeof pageLinkIds>[0];

/**
 * The accessibility check on the design as it is now live (T-083, D-162):
 * the menus, header and footer, and the pages and global blocks of `ids`,
 * those just published. With `everyPage` (a new theme, whose colours every
 * page is drawn with), all of them. Serious findings first.
 */
export async function checkLiveDesign(
  tx: Queryable,
  org: OrganizationId,
  site: SiteId,
  design: Omit<DesignForAccessibility, "pages" | "takenTitles" | "pageColors"> & {
    readonly theme: DrawnTheme;
    readonly menus: SiteMenus;
    readonly headerFooter: SiteHeaderFooter;
  },
  ids: readonly string[],
  everyPage: boolean,
): Promise<{ ok: true; findings: readonly AccessibilityFinding[] } | { ok: false }> {
  const { logoDescription, ...drawn } = design;
  const none = { ...drawn, menus: EMPTY_MENUS, headerFooter: EMPTY_HEADER_FOOTER };
  const findings: AccessibilityFinding[] = [
    ...checkDesignAccessibility({
      ...none,
      pages: EMPTY_PAGES,
      menus: design.menus,
      ...(logoDescription === undefined ? {} : { logoDescription }),
    }),
  ];
  const checked = everyPage ? await livePartIds(tx, org, site) : ids;
  for (const some of await partBatches(tx, org, site, checked)) {
    const parts = await readSiteParts(tx, org, site, some, true);
    const at = new Map(some.map((id, n) => [id, n]));
    const inOrder = [...parts].sort((a, b) => (at.get(a.id) ?? 0) - (at.get(b.id) ?? 0));
    const input = {
      pages: inOrder.filter((p) => p.kind === "page").map((p) => p.document),
      globals: inOrder.filter((p) => p.kind === "global").map((p) => p.document),
    };
    const pages = validateSitePages(input, everything(input));
    if (!pages.ok) return { ok: false };
    findings.push(
      ...checkDesignAccessibility({
        ...none,
        pages: pages.value,
        pageColors: await pageColors(
          tx,
          org,
          site,
          pages.value.pages.map((p) => p.id),
          design.theme,
        ),
        takenTitles: await pagesWithTakenTitle(tx, org, site, some, checked),
      }),
    );
  }
  findings.push(
    ...checkDesignAccessibility({ ...none, pages: EMPTY_PAGES, headerFooter: design.headerFooter }),
  );
  return {
    ok: true,
    findings: [
      ...findings.filter((f) => f.severity === "serious"),
      ...findings.filter((f) => f.severity !== "serious"),
    ],
  };
}
