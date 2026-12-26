/**
 * Editing one exhibit and nothing else of the site (T-207f, D-1061; John,
 * 2026-12-25). A site manager gives a person an exhibit; that person sees
 * and drafts it, its pages, header and menus, and sends it for review; a
 * site manager publishes it, or sends it back with a note.
 *
 * **What an editor may reach is decided here, not on the screen,** so the
 * admin, the API and the Claude connector are all held to it. They hold no
 * role: every other operation refuses them (`readAccess`), and those of the
 * site's pages answer with their exhibits alone (`within`). `beyondExhibits`
 * looks at a save before anything else does: it may change the exhibits they
 * hold and the pages in them, make pages in them and take those off, and
 * name only what visitors of the site can already see, an item public on
 * another of the organization's sites (T-207j, S-1090) or what the exhibit
 * named before. Anything else is refused in the same words whether or not
 * there is such a thing, so a refusal tells nothing about the site.
 *
 * Loaded on demand (S-188's start-up budget). Every function runs inside
 * the caller's transaction.
 */
import { issue, type Exhibit, type Issue, type OrganizationId, type SiteId } from "@oculus/core";
import type { Queryable } from "@oculus/db";
import {
  exhibitParts,
  exhibitsOfPages,
  partBatches,
  readSiteParts,
  shownElsewhere,
  shownOnSite,
  type PartState,
} from "@oculus/db/on-demand";
import type { PageChanges } from "./site-page-changes.js";

const refusal = (path: readonly (string | number)[], code: string, message: string) => ({
  ok: false as const,
  issues: [issue([...path], code, message)],
});
type Beyond = ReturnType<typeof refusal>;

const ONLY_THESE = () =>
  refusal(
    ["changes"],
    "not_permitted",
    "You can change the exhibits you were given and their pages, and nothing else of the site.",
  );
const NOT_THERE = (path: readonly (string | number)[]) =>
  refusal(path, "unknown_page", "There is no such page in the exhibits you can edit.");

const UUID = /[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}/gi;
/** Every ID written anywhere in it, however it is written; `page`: where only a page can be meant. */
function idsIn(
  value: unknown,
  page = false,
): readonly { readonly id: string; readonly page: boolean }[] {
  if (typeof value === "string")
    return (value.match(UUID) ?? []).map((id) => ({ id: id.toLowerCase(), page }));
  if (typeof value !== "object" || value === null) return [];
  if (Array.isArray(value)) return value.flatMap((one) => idsIn(one, page));
  return Object.entries(value).flatMap(([key, one]) => [
    ...idsIn(key),
    ...idsIn(one, PAGE_FIELDS.has(key)),
  ]);
}
const PAGE_FIELDS: ReadonlySet<string> = new Set(["id", "pageId", "coverPageId", "pageIds"]);

const field = (value: unknown, key: string): unknown =>
  typeof value === "object" && value !== null
    ? (value as Readonly<Record<string, unknown>>)[key]
    : undefined;
const textIn = (value: unknown, key: string): string | undefined => {
  const found = field(value, key);
  return typeof found === "string" ? found : undefined;
};

/**
 * Why these changes go beyond the exhibits `only`, or undefined when they
 * don't. `stored`: each part they touch, as it is now. The caller holds the
 * lock on the site's pages, so nothing moves in between.
 */
export async function beyondExhibits(
  tx: Queryable,
  org: OrganizationId,
  site: SiteId,
  changes: PageChanges,
  stored: ReadonlyMap<string, PartState>,
  only: ReadonlySet<string>,
): Promise<Beyond | undefined> {
  if (changes.globals.length + changes.hide.length + changes.show.length > 0) return ONLY_THESE();
  const there = (id: string, kind: PartState["kind"]): PartState | undefined => {
    const part = stored.get(id);
    return part?.kind === kind && !part.removed ? part : undefined;
  };
  // The exhibits: ones they hold, each keeping its main page.
  const saved = new Map<string, readonly string[]>();
  const before = new Map<string, Exhibit>();
  for (const [e, exhibit] of changes.exhibits.entries()) {
    const id = textIn(exhibit, "id") ?? "";
    if (!only.has(id) || there(id, "exhibit") === undefined) return NOT_THERE(["exhibits", e]);
    const [now] = await readSiteParts(tx, org, site, [id]);
    if (now?.document == null) return NOT_THERE(["exhibits", e]);
    const was = now.document as Exhibit;
    before.set(id, was);
    if (field(exhibit, "coverPageId") !== was.coverPageId) {
      return refusal(
        ["exhibits", e, "coverPageId"],
        "not_permitted",
        "Only a site manager can choose another main page for the exhibit.",
      );
    }
    if (field(exhibit, "header") === "site") {
      // It would be made from the site's own header, its unpublished changes too.
      return refusal(
        ["exhibits", e, "header"],
        "not_permitted",
        "Only a site manager can start the exhibit's header again from the site's.",
      );
    }
    const pageIds = field(exhibit, "pageIds");
    saved.set(
      id,
      Array.isArray(pageIds) ? pageIds.filter((p): p is string => typeof p === "string") : [],
    );
  }
  const joined = new Set([...saved.values()].flat());
  const removed = new Set(changes.remove);
  const pageIds = changes.pages.map((page) => textIn(page, "id") ?? "");
  const looked = [...new Set([...pageIds, ...removed, ...joined])].filter(isUuid);
  const holding = await exhibitsOfPages(tx, org, site, looked);
  const theirs = (id: string): boolean => {
    const exhibit = holding.get(id);
    return exhibit !== undefined && only.has(exhibit.id);
  };
  // The pages they save: in their exhibits already, or made in one now.
  for (const [p, page] of changes.pages.entries()) {
    const id = pageIds[p] ?? "";
    if (stored.has(id)) {
      const now = there(id, "page");
      if (now === undefined || !theirs(id)) return NOT_THERE(["pages", p]);
      const [cover] = [...(await exhibitsLedBy(tx, org, site, [id]))];
      if (cover !== undefined && textIn(page, "address") !== now.address) {
        return refusal(
          ["pages", p, "address"],
          "not_permitted",
          "Only a site manager can change where the exhibit is.",
        );
      }
    } else if (!joined.has(id)) return NOT_THERE(["pages", p]);
  }
  // Those their exhibits lead to: theirs already, or made now.
  const made = new Set(pageIds.filter((id) => !stored.has(id)));
  for (const [id, pages] of saved) {
    const at = changes.exhibits.findIndex((e) => textIn(e, "id") === id);
    const strange = pages.findIndex((page) => !theirs(page) && !made.has(page));
    if (strange >= 0) return NOT_THERE(["exhibits", at, "pageIds", strange]);
    // One left out would become a page of the site's own, which isn't theirs to add to.
    const dropped = before
      .get(id)
      ?.pageIds.some((page) => !pages.includes(page) && !joined.has(page) && !removed.has(page));
    if (dropped === true) {
      return refusal(
        ["exhibits", at, "pageIds"],
        "not_permitted",
        "A page you take out of the exhibit has to be deleted too: only a site manager can keep it as a page of the site.",
      );
    }
  }
  const led = await exhibitsLedBy(tx, org, site, [...removed].filter(isUuid));
  for (const [r, id] of changes.remove.entries()) {
    if (there(id, "page") === undefined || !theirs(id)) return NOT_THERE(["remove", r]);
    if (led.has(id)) {
      return refusal(
        ["remove", r],
        "not_permitted",
        "Only a site manager can take the exhibit's main page off.",
      );
    }
  }
  return namesUnseen(tx, org, site, changes, new Set([...looked, ...only]), [
    ...new Set([
      ...saved.keys(),
      ...pageIds.flatMap((id) => {
        const exhibit = holding.get(id);
        return exhibit === undefined ? [] : [exhibit.id];
      }),
    ]),
  ]);
}

const isUuid = (id: string): boolean =>
  /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/.test(id);

/** Which of these pages an exhibit has as its main page. */
async function exhibitsLedBy(
  tx: Queryable,
  org: OrganizationId,
  site: SiteId,
  pageIds: readonly string[],
): Promise<ReadonlySet<string>> {
  const led = new Set<string>();
  const holding = await exhibitsOfPages(tx, org, site, pageIds);
  const ids = [...new Set([...holding.values()].map((e) => e.id))];
  for (const part of await readSiteParts(tx, org, site, ids)) {
    if (part.document !== null) led.add((part.document as Exhibit).coverPageId);
  }
  return new Set(pageIds.filter((id) => led.has(id)));
}

/**
 * Refuses a save that names something visitors can't see: a record public
 * neither on the site nor on its own, another of the organization's (as an
 * exhibit may show it, T-207j), a picture of its Media, a page or global
 * block that isn't live. What these exhibits named already stays: a site
 * manager put it there.
 */
async function namesUnseen(
  tx: Queryable,
  org: OrganizationId,
  site: SiteId,
  changes: PageChanges,
  own: ReadonlySet<string>,
  exhibitIds: readonly string[],
): Promise<Beyond | undefined> {
  const lists = [
    ["pages", changes.pages],
    ["exhibits", changes.exhibits],
  ] as const;
  // Their own pages by a link to a page only: a page made with a record's ID is no way to name the record.
  const unknown = (value: unknown): readonly string[] =>
    idsIn(value).flatMap(({ id, page }) => (page && own.has(id) ? [] : [id]));
  const asked = new Set(lists.flatMap(([, list]) => list.flatMap(unknown)));
  if (asked.size === 0) return undefined;
  for (const id of await shownOnSite(tx, org, site, [...asked])) asked.delete(id);
  for (const id of await shownElsewhere(tx, org, site, [...asked])) asked.delete(id);
  // Read only when something is left to explain: an exhibit can have many pages.
  for (const id of asked.size === 0 ? [] : exhibitIds) {
    const parts = (await exhibitParts(tx, org, site, id)).map((p) => p.id);
    for (const ids of await partBatches(tx, org, site, parts)) {
      for (const live of [false, true]) {
        for (const part of await readSiteParts(tx, org, site, ids, live)) {
          for (const named of idsIn(part.document)) asked.delete(named.id);
        }
      }
    }
  }
  if (asked.size === 0) return undefined;
  const issues: Issue[] = [];
  for (const [name, list] of lists) {
    for (const [i, value] of list.entries()) {
      if (!unknown(value).some((id) => asked.has(id))) continue;
      const title = textIn(value, "title") ?? "";
      issues.push(
        issue(
          [name, i],
          "not_public_here",
          `"${title}" uses a record, picture or page that visitors of the site can't see. Use one that is already public.`,
        ),
      );
    }
  }
  return { ok: false, issues };
}
