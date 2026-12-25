/**
 * The standard pages every site keeps (T-205a, D-1010; John, 2026-12-25:
 * "make elements those pages require non removable, but allow them to be
 * rearranged"). Two kinds:
 *
 * - pages of the site's own at a fixed address (`KEPT_PAGES`): edited like
 *   any other, but once a site has one it can't be removed or moved to
 *   another address;
 * - pages Oculus draws itself (Browse, Search, records and the rest), which
 *   no one can remove because they are never among the site's own pages.
 *   Six of them can be hidden (`SitePages.hidden`, drafted and published
 *   with the pages): a hidden page, and everything under its address,
 *   answers as page not found and is named nowhere. Any other name in the
 *   list is refused, so no one can hide a page that is always on.
 *
 * **Locked elements** (`SitePage.locks`): the IDs of a builder page's
 * elements the page always keeps, each with a name to say it by. An
 * element keeps its ID wherever it is moved, so a locked one can go
 * anywhere on the page and be reworded, and only its removal is refused.
 *
 * A locked box counts as gone once nothing is left in it, so its content
 * can be changed freely but not emptied (the legal pages' text).
 *
 * **Drafts** (`SitePage.draft`, T-205b): a page that isn't ready. Publishing
 * leaves it out and keeps it in the site's design draft, so an unfinished
 * legal page never holds up the rest.
 *
 * `standardPageIssues` compares what a save would leave with what the site
 * had, so a site that never had one of these can still save its other
 * pages. The service runs it on every save and publish, so the admin, the
 * API and the Claude connector are all held to it. Pure.
 */
import { pageElements } from "./blueprint/walk.js";
import { issue, type Issue } from "./issues.js";
import type { PageElement } from "./blueprint/types.js";
import { pageLinkIds, type SitePage, type SitePages } from "./site-pages.js";
import { keptPageAt } from "./standard-page-list.js";

export * from "./standard-page-list.js";

/** Whether an element shows anything: a widget, or a box with one somewhere in it. */
function holdsSomething(element: PageElement): boolean {
  return element.elType === "widget" || element.elements.some(holdsSomething);
}

/** The locked elements of `before` that `after` no longer has (or has only emptied), by name. */
export function lostLocks(before: SitePage, after: SitePage): readonly string[] {
  if (before.locks === undefined) return [];
  const there = new Set<string>();
  for (const element of pageElements(after.blueprint?.elements ?? [])) {
    if (holdsSomething(element)) there.add(element.id);
  }
  const locked = new Set((after.locks ?? []).map((l) => l.id));
  return before.locks.filter((l) => !there.has(l.id) || !locked.has(l.id)).map((l) => l.name);
}

/**
 * Why `after` can't replace `before`: a standard page removed or moved, or a
 * locked element gone. Paths are into `after`'s pages where there is one.
 * `live`: `before` is what visitors see now, so none of its standard pages
 * may go back to being a draft either (T-205b).
 */
export function standardPageIssues(
  before: SitePages | undefined,
  after: SitePages,
  { live = false }: { readonly live?: boolean } = {},
): readonly Issue[] {
  const issues: Issue[] = [];
  const now = new Map(after.pages.map((page, p) => [page.id, { page, p }]));
  for (const was of before?.pages ?? []) {
    const found = now.get(was.id);
    const kept = keptPageAt(was.address);
    if (kept !== undefined && found?.page.address !== kept.address) {
      issues.push(
        found === undefined
          ? issue(
              ["pages"],
              "standard_page",
              `"${was.title}" is a standard page. You can change it, but not remove it.`,
            )
          : issue(
              ["pages", found.p, "address"],
              "standard_page",
              `"${was.title}" is a standard page, so its address stays ${kept.address}.`,
            ),
      );
      continue;
    }
    if (found === undefined) continue;
    if (live && kept !== undefined && found.page.draft === true) {
      issues.push(
        issue(
          ["pages", found.p, "draft"],
          "standard_page",
          `"${was.title}" is a standard page that visitors already see, so it can't go back to being a draft.`,
        ),
      );
    }
    for (const name of lostLocks(was, found.page)) {
      issues.push(
        issue(
          ["pages", found.p, "locks"],
          "locked_element",
          `"${name}" always stays on the page "${was.title}". You can move it and change its wording, but not remove it.`,
        ),
      );
    }
  }
  return issues;
}

/** The pages a publish makes public (T-205b): those that aren't drafts, and what is left of the exhibits. */
export function publishedPages(pages: SitePages): SitePages {
  const drafts = new Set(pages.pages.filter((p) => p.draft === true).map((p) => p.id));
  if (drafts.size === 0) return pages;
  const { exhibits, ...rest } = pages;
  const shown = (exhibits ?? [])
    .filter((e) => !drafts.has(e.coverPageId))
    .map((e) => ({ ...e, pageIds: e.pageIds.filter((id) => !drafts.has(id)) }));
  return {
    ...rest,
    pages: pages.pages.filter((p) => !drafts.has(p.id)),
    ...(shown.length === 0 ? {} : { exhibits: shown }),
  };
}

/** Links from what would be published to a page that is still a draft: a visitor would find nothing there. */
export function linksToDrafts(pages: SitePages): readonly Issue[] {
  const drafts = new Map(pages.pages.filter((p) => p.draft === true).map((p) => [p.id, p.title]));
  if (drafts.size === 0) return [];
  const named = (ids: readonly string[]) => ids.flatMap((id) => drafts.get(id) ?? []);
  const say = (from: string, to: string) =>
    `"${from}" links to "${to}", which is still a draft. Publish that page too, or take the link out.`;
  return [
    ...pages.pages.flatMap((page, p) =>
      page.draft === true
        ? []
        : named(pageLinkIds({ pages: [page] })).map((to) =>
            issue(["pages", p], "links_to_draft", say(page.title, to)),
          ),
    ),
    ...(pages.globals ?? []).flatMap((global, g) =>
      named(pageLinkIds({ pages: [], globals: [global] })).map((to) =>
        issue(["globals", g], "links_to_draft", say(global.name, to)),
      ),
    ),
  ];
}
