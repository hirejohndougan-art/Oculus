/**
 * Copying a page or a whole exhibit (T-207n; John, 2026-12-25: "Exhibits and
 * single pages can be copied"). Loaded on demand (S-188's start-up budget).
 *
 * A copy is made of what the draft has, and is a draft itself: nobody but
 * staff sees it until it is published.
 *
 * - **A page:** beside it at `<its address>-copy`, marked as a draft (T-205b),
 *   so publishing the site leaves it out until that mark is taken off. Its
 *   links to itself lead to the copy. One in an exhibit is copied into the
 *   exhibit, right after it, with a link in the exhibit's menu. A copy is a
 *   page like any other: what a standard page may not lose, its copy may.
 * - **An exhibit:** itself, its header and menus, and every page it leads
 *   through, with IDs of their own, its main page at `<address>-copy` and the
 *   others under that. Every link among them leads to the copy's own page;
 *   links to the rest of the site stay. Global blocks are the site's, and
 *   the copy shows the same ones.
 *
 * Someone given one exhibit to edit (T-207f) copies the pages in it, and
 * nothing else (S-1090): `only` says which exhibits are theirs.
 *
 * Saved by `savePageChanges`, with every check a save by hand has. Every
 * function runs inside the caller's transaction, after the caller has
 * checked who asks.
 */
import { randomUUID } from "node:crypto";
import {
  HOME_PAGE_ADDRESS,
  MAX_MENU_ITEMS,
  MAX_MENU_LABEL,
  MAX_MENU_LINKS,
  MAX_PAGE_ADDRESS,
  MAX_PAGE_TITLE,
  issue,
  menuItemLinks,
  type Exhibit,
  type OrganizationId,
  type SiteId,
  type SiteMenuItem,
  type SitePage,
  type UserId,
} from "@oculus/core";
import type { Queryable } from "@oculus/db";
import {
  addressesTaken,
  exhibitsOfPages,
  lockSitePages,
  partBatches,
  readPartStates,
  readSiteParts,
} from "@oculus/db/on-demand";
import type { ServiceRefusal } from "./service.js";
import { savePageChanges, type PageChanges } from "./site-page-changes.js";

/** A copy that was made. */
export interface SiteCopy {
  readonly ok: true;
  readonly id: string;
  readonly title: string;
  /** Where it, or the exhibit's main page, will be. */
  readonly address: string;
  /** The exhibit the copied page is in. */
  readonly exhibitId?: string;
  /** How many pages were copied. */
  readonly pages: number;
}

/** The most an exhibit's pages may hold together to be copied in one step: a host's memory is small. */
export const MAX_COPIED_SIZE = 25_000_000;

const refusal = (path: readonly string[], code: string, message: string): ServiceRefusal => ({
  ok: false,
  issues: [issue(path, code, message)],
});

/** Words cut to a length, whole characters only. */
const cut = (words: string, most: number): string =>
  Array.from(words).slice(0, most).join("").trim();

/** The copy's title: what was asked for, else "Copy of …". */
const titled = (asked: string | undefined, title: string): string =>
  asked ?? cut(`Copy of ${title}`, MAX_PAGE_TITLE);

/** An address cut to a length, never ending in what an address can't. */
const shortened = (address: string, most: number): string =>
  address.slice(0, most).replace(/[-/]+$/, "");

/** The room an exhibit's copied main page leaves under it. */
const ROOM_UNDER = 20;

/** `/about` → `/about-copy`, then `/about-copy-2` …: the first that no page has, live or drafted. */
async function copyAddress(
  tx: Queryable,
  org: OrganizationId,
  site: SiteId,
  address: string,
  /** The longest it may be: an exhibit's main page leaves room for its pages' own names. */
  longest = MAX_PAGE_ADDRESS,
): Promise<string> {
  const from = address === HOME_PAGE_ADDRESS ? "/home" : address;
  for (let first = 1; ; first += 50) {
    const tries = Array.from({ length: 50 }, (_, i) => {
      const n = first + i;
      const end = n === 1 ? "-copy" : `-copy-${String(n)}`;
      return `${shortened(from, longest - end.length)}${end}`;
    });
    const taken = await addressesTaken(tx, org, site, tries);
    const free = tries.find((one) => !taken.has(one));
    if (free !== undefined) return free;
  }
}

/** A stored document with each of these IDs replaced, wherever it is named. */
function renamed<T>(document: T, ids: ReadonlyMap<string, string>): T {
  // IDs are version 4 UUIDs, so nothing else in a document can read as one.
  const text = JSON.stringify(document).replaceAll(
    /[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}/g,
    (id) => ids.get(id) ?? id,
  );
  return JSON.parse(text) as T;
}

const changesOf = (
  change: Partial<Pick<PageChanges, "pages" | "exhibits">>,
  versions: PageChanges["versions"],
): PageChanges => ({
  pages: [],
  globals: [],
  exhibits: [],
  remove: [],
  hide: [],
  show: [],
  ...change,
  versions,
});

/** An exhibit's menu with a link to one more page at its end, while there is room. */
function withLink(
  menu: readonly SiteMenuItem[] | undefined,
  pageId: string,
  title: string,
): { readonly menu?: readonly SiteMenuItem[] } {
  if (menu === undefined) return {};
  return menu.length >= MAX_MENU_ITEMS || menuItemLinks(menu).length >= MAX_MENU_LINKS
    ? { menu }
    : { menu: [...menu, { label: cut(title, MAX_MENU_LABEL), link: { type: "page", pageId } }] };
}

/**
 * Where the copy of a page starts from: one in an exhibit under its main
 * page, where it will be, so its number tells of no page outside the exhibit.
 */
function copiedFrom(address: string, cover: string | undefined): string {
  if (cover === undefined || cover === HOME_PAGE_ADDRESS || address.startsWith(`${cover}/`))
    return address;
  return `${cover}${address === HOME_PAGE_ADDRESS ? "/home" : address.slice(address.lastIndexOf("/"))}`;
}

/** Copies one page, as the draft has it; with `only`, one in those exhibits. */
export async function copyPage(
  tx: Queryable,
  org: OrganizationId,
  site: SiteId,
  pageId: string,
  title: string | undefined,
  by: UserId,
  only?: ReadonlySet<string>,
): Promise<SiteCopy | ServiceRefusal> {
  await lockSitePages(tx, org, site);
  const [part] = await readSiteParts(tx, org, site, [pageId]);
  const holds = (await exhibitsOfPages(tx, org, site, [pageId])).get(pageId);
  // One in no exhibit of theirs is as one there isn't.
  const theirs = only === undefined || (holds !== undefined && only.has(holds.id));
  if (part?.kind !== "page" || part.document === null || !theirs) {
    return refusal(["pageId"], "unknown_page", "This site has no such page.");
  }
  const original = part.document as SitePage;
  const [held] = holds === undefined ? [] : await readSiteParts(tx, org, site, [holds.id]);
  const [main] =
    held?.document == null
      ? []
      : await readPartStates(tx, org, site, [(held.document as Exhibit).coverPageId]);
  const id: string = randomUUID();
  // Its locks are what a standard page or an exhibit's main page may not lose: a copy is neither.
  const rest: Record<string, unknown> = { ...renamed(original, new Map([[pageId, id]])) };
  delete rest.locks;
  const copy = {
    ...rest,
    id,
    title: titled(title, original.title),
    address: await copyAddress(
      tx,
      org,
      site,
      copiedFrom(original.address, main?.address ?? undefined),
    ),
    draft: true as const,
  };
  const versions = new Map([[id, 0]]);
  const exhibits: Exhibit[] = [];
  if (held?.document != null) {
    const exhibit = held.document as Exhibit;
    const at = exhibit.pageIds.indexOf(pageId) + 1;
    exhibits.push({
      ...exhibit,
      pageIds: [...exhibit.pageIds.slice(0, at), id, ...exhibit.pageIds.slice(at)],
      ...withLink(exhibit.menu, id, copy.title),
    });
    versions.set(exhibit.id, held.version);
  }
  const saved = await savePageChanges(
    tx,
    org,
    site,
    changesOf({ pages: [copy], exhibits }, versions),
    by,
    only,
  );
  if (!saved.ok) return saved;
  return {
    ok: true,
    id,
    title: copy.title,
    address: saved.moved?.[id] ?? copy.address,
    ...(holds === undefined ? {} : { exhibitId: holds.id }),
    pages: 1,
  };
}

/** Copies one exhibit with its header, menus and pages, as the draft has them. */
export async function copyExhibit(
  tx: Queryable,
  org: OrganizationId,
  site: SiteId,
  exhibitId: string,
  title: string | undefined,
  by: UserId,
): Promise<SiteCopy | ServiceRefusal> {
  await lockSitePages(tx, org, site);
  const [part] = await readSiteParts(tx, org, site, [exhibitId]);
  if (part?.kind !== "exhibit" || part.document === null) {
    return refusal(["exhibitId"], "unknown_exhibit", "This site has no such exhibit.");
  }
  const original = part.document as Exhibit;
  const pageIds = [original.coverPageId, ...original.pageIds];
  const originals = new Map<string, SitePage>();
  let size = 0;
  for (const ids of await partBatches(tx, org, site, pageIds)) {
    for (const { id, document } of await readSiteParts(tx, org, site, ids)) {
      if (document === null) continue;
      size += JSON.stringify(document).length;
      if (size > MAX_COPIED_SIZE) {
        return refusal(
          ["exhibitId"],
          "too_large_to_copy",
          "This exhibit holds too much to copy in one step. Make a new exhibit and copy its pages one at a time.",
        );
      }
      originals.set(id, document as SitePage);
    }
  }
  const cover = originals.get(original.coverPageId);
  if (cover === undefined) {
    return refusal(["exhibitId"], "unknown_page", "This exhibit's main page is gone.");
  }
  const ids = new Map([exhibitId, ...pageIds].map((id) => [id, randomUUID() as string]));
  const newId = (id: string): string => ids.get(id) ?? id;
  const name = titled(title, original.title);
  const address = await copyAddress(
    tx,
    org,
    site,
    cover.address,
    MAX_PAGE_ADDRESS - (original.pageIds.length === 0 ? 0 : ROOM_UNDER),
  );
  // Under the copy's main page as they were under the original's; one that
  // wasn't (a standard page, from before T-207a) by the end of its address.
  const used = new Set([address]);
  const under = (was: string): string => {
    const end = was.startsWith(`${cover.address}/`)
      ? was.slice(cover.address.length)
      : was === HOME_PAGE_ADDRESS
        ? "/home"
        : was.slice(was.lastIndexOf("/"));
    // The copy's main page has the longer address: a page's own is cut where both don't fit (S-1459).
    const whole = `${address}${end}`;
    let wanted = shortened(whole, MAX_PAGE_ADDRESS);
    for (let n = 2; used.has(wanted); n += 1) {
      const number = `-${String(n)}`;
      wanted = `${shortened(whole, MAX_PAGE_ADDRESS - number.length)}${number}`;
    }
    used.add(wanted);
    return wanted;
  };
  const pages = pageIds.flatMap((id) => {
    const page = originals.get(id);
    if (page === undefined) return [];
    const copy = renamed(page, ids);
    return [
      id === original.coverPageId
        ? { ...copy, title: cover.title === original.title ? name : cover.title, address }
        : { ...copy, address: under(page.address) },
    ];
  });
  const exhibit: Exhibit = {
    ...renamed(original, ids),
    title: name,
    pageIds: original.pageIds.filter((id) => originals.has(id)).map(newId),
  };
  const saved = await savePageChanges(
    tx,
    org,
    site,
    changesOf(
      { pages, exhibits: [exhibit] },
      new Map([exhibit.id, ...pages.map((p) => p.id)].map((id) => [id, 0])),
    ),
    by,
  );
  if (!saved.ok) return saved;
  return { ok: true, id: exhibit.id, title: name, address, pages: pages.length };
}
