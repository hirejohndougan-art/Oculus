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
 *
 * **Locked elements** (`SitePage.locks`): the IDs of a builder page's
 * elements the page always keeps, each with a name to say it by. An
 * element keeps its ID wherever it is moved, so a locked one can go
 * anywhere on the page and be reworded, and only its removal is refused.
 *
 * `standardPageIssues` compares what a save would leave with what the site
 * had, so a site that never had one of these can still save its other
 * pages. The service runs it on every save and publish, so the admin, the
 * API and the Claude connector are all held to it. Pure.
 */
import { pageElements } from "./blueprint/walk.js";
import { issue, type Issue } from "./issues.js";
import { READING_PAGE_ADDRESS, legalPageAt } from "./site-page-parts.js";
import type { SitePage, SitePages } from "./site-pages.js";

export const KEPT_PAGES = Object.freeze([
  Object.freeze({ key: "collections", address: "/our-collections", name: "Collections" }),
  Object.freeze({ key: "about", address: "/about", name: "About" }),
  Object.freeze({ key: "contact", address: "/contact", name: "Contact" }),
  Object.freeze({ key: "reading", address: READING_PAGE_ADDRESS, name: "How to read our records" }),
  Object.freeze({ key: "privacy", address: "/privacy", name: "Privacy" }),
  Object.freeze({ key: "terms", address: "/terms-of-use", name: "Terms of use" }),
  Object.freeze({ key: "accessibility", address: "/accessibility", name: "Accessibility" }),
] as const);
export type KeptPage = (typeof KEPT_PAGES)[number];

/** The standard page whose fixed address this is (as stored: lower case, no trailing slash). */
export function keptPageAt(address: string): KeptPage | undefined {
  return KEPT_PAGES.find((p) => p.address === address);
}

/** The locked elements of `before` that `after` no longer has, by name. */
export function lostLocks(before: SitePage, after: SitePage): readonly string[] {
  if (before.locks === undefined) return [];
  const there = new Set<string>();
  for (const element of pageElements(after.blueprint?.elements ?? [])) there.add(element.id);
  const locked = new Set((after.locks ?? []).map((l) => l.id));
  return before.locks.filter((l) => !there.has(l.id) || !locked.has(l.id)).map((l) => l.name);
}

/**
 * Why `after` can't replace `before`: a standard page removed or moved, or a
 * locked element gone. Paths are into `after`'s pages where there is one.
 * `draft`: `before` was never public. A legal page may still be taken out
 * of it, since one with blanks left holds up everything else's publishing.
 */
export function standardPageIssues(
  before: SitePages | undefined,
  after: SitePages,
  { draft = false }: { readonly draft?: boolean } = {},
): readonly Issue[] {
  const issues: Issue[] = [];
  const now = new Map(after.pages.map((page, p) => [page.id, { page, p }]));
  for (const was of before?.pages ?? []) {
    const found = now.get(was.id);
    const kept =
      draft && legalPageAt(was.address) !== undefined ? undefined : keptPageAt(was.address);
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
