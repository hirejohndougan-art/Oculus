/**
 * Revisions of builder pages (T-131c, D-247): which pages a publish changes
 * (each one's layout is kept as a revision, the last `MAX_PAGE_REVISIONS` a
 * page), putting a revision back into a draft of the pages, and comparing
 * two layouts element by element for the editor's "Compare" view. Pure: the
 * service stores the revisions and logs publishing and restoring.
 *
 * Written fresh to D-247 (Blueprint's version-diff.js wasn't available to
 * the run that wrote it).
 */
import {
  findNode,
  walkLayout,
  type LayoutNode,
  type NodeKind,
  type PageLayout,
} from "./builder-layout.js";
import type { BlueprintPage } from "./blueprint/types.js";
import type { SitePage, SitePages } from "./site-pages.js";

/** How many revisions are kept for each page; older ones are dropped at publish. */
export const MAX_PAGE_REVISIONS = 50;

/** A JSON text of a value with its object keys sorted, so equal data compares equal. */
export function stableJson(value: unknown): string {
  if (Array.isArray(value)) return `[${value.map((v) => stableJson(v)).join(",")}]`;
  if (typeof value === "object" && value !== null) {
    const entries = Object.entries(value as Record<string, unknown>)
      .filter(([, v]) => v !== undefined)
      .sort(([a], [b]) => (a < b ? -1 : a > b ? 1 : 0));
    return `{${entries.map(([k, v]) => `${JSON.stringify(k)}:${stableJson(v)}`).join(",")}}`;
  }
  return value === undefined ? "null" : JSON.stringify(value);
}

/** What a builder page's revision keeps: its layout, or its elements in Blueprint's format (T-199d). */
export function builtPage(page: SitePage): PageLayout | BlueprintPage | undefined {
  return page.blueprint ?? page.layout;
}

/** Whether a stored revision or template is in Blueprint's format; the two never share a key. */
export function isBlueprintStored(stored: unknown): boolean {
  return typeof stored === "object" && stored !== null && "elements" in stored;
}

/**
 * The builder pages of `after` whose layout is new or different from
 * `before`'s page with the same ID (a page switched to the builder counts
 * as new): the revisions a publish keeps, in `after`'s order.
 */
export function changedBuilderPages(
  before: SitePages | undefined,
  after: SitePages,
): readonly SitePage[] {
  const old = new Map((before?.pages ?? []).map((p) => [p.id, p]));
  return after.pages.filter((page) => {
    const now = builtPage(page);
    if (now === undefined) return false;
    const earlier = old.get(page.id);
    const was = earlier === undefined ? undefined : builtPage(earlier);
    return was === undefined || stableJson(was) !== stableJson(now);
  });
}

/**
 * `pages` with the page `pageId`'s layout replaced by a revision's (its
 * blocks emptied: it is a builder page again), or undefined when there is no
 * such page. The caller checks the result whole before saving it as the draft.
 */
export function withRestoredLayout(
  pages: SitePages,
  pageId: string,
  built: PageLayout | BlueprintPage,
): SitePages | undefined {
  if (!pages.pages.some((p) => p.id === pageId)) return undefined;
  return Object.freeze({
    ...pages,
    pages: Object.freeze(
      pages.pages.map((p) => {
        if (p.id !== pageId) return p;
        const { id, title, address, popup, locks, draft, lesson } = p;
        return Object.freeze({
          id,
          title,
          address,
          blocks: Object.freeze([]),
          ...(popup === undefined ? {} : { popup }),
          ...("elements" in built ? { blueprint: built } : { layout: built }),
          // What it always keeps, and that it isn't ready, are the page's (T-205a, T-205b).
          ...(locks === undefined ? {} : { locks }),
          ...(draft === undefined ? {} : { draft }),
          // So is what makes it a lesson (T-209d): a version holds only how the page is laid out.
          ...(lesson === undefined ? {} : { lesson }),
        });
      }),
    ),
  });
}

export type LayoutChangeKind = "added" | "removed" | "moved" | "changed";

export interface LayoutChange {
  readonly change: LayoutChangeKind;
  readonly id: string;
  readonly kind: NodeKind;
  /** For a widget, which one. */
  readonly widget?: string;
}

/** A node's own values, without its children: what "changed" compares. */
function ownValues(node: LayoutNode): string {
  if (node.kind === "widget") return stableJson(node);
  return stableJson(Object.fromEntries(Object.entries(node).filter(([k]) => k !== "children")));
}

interface Place {
  readonly node: LayoutNode;
  readonly parentId: string | null;
}

function places(layout: PageLayout): Map<string, Place> {
  const out = new Map<string, Place>();
  walkLayout(layout, (node, parent) => {
    out.set(node.id, { node, parentId: parent?.id ?? null });
  });
  return out;
}

function childIds(layout: PageLayout, parentId: string | null): readonly string[] {
  if (parentId === null) return layout.sections.map((s) => s.id);
  const found = findNode(layout, parentId);
  if (found === undefined || found.node.kind === "widget") return [];
  return found.node.children.map((c) => c.id);
}

/**
 * The elements a page's layout gained, lost, moved or changed going from
 * `from` to `to`, in `to`'s reading order (then those removed, in `from`'s).
 * A node is moved when its parent changed, or when it no longer keeps its
 * place among the siblings both versions share. A container whose own
 * values are the same but whose children changed is not itself "changed".
 */
export function compareLayouts(from: PageLayout, to: PageLayout): readonly LayoutChange[] {
  const before = places(from);
  const after = places(to);
  const describe = (change: LayoutChangeKind, node: LayoutNode): LayoutChange =>
    Object.freeze({
      change,
      id: node.id,
      kind: node.kind,
      ...(node.kind === "widget" ? { widget: node.widget } : {}),
    });
  // Among siblings both versions share, the ones that stay in order: the
  // longest run kept in order (a longest increasing subsequence of their
  // old positions); the rest moved.
  const movedWithin = new Set<string>();
  const parents = new Set<string | null>([null]);
  for (const place of after.values()) parents.add(place.parentId);
  for (const parentId of parents) {
    const now = childIds(to, parentId).filter((id) => before.get(id)?.parentId === parentId);
    const was = childIds(from, parentId);
    const positions = now.map((id) => was.indexOf(id));
    const keep = longestIncreasing(positions);
    now.forEach((id, i) => {
      if (!keep.has(i)) movedWithin.add(id);
    });
  }
  const out: LayoutChange[] = [];
  walkLayout(to, (node, parent) => {
    const old = before.get(node.id);
    if (old === undefined) {
      out.push(describe("added", node));
      return;
    }
    if (old.node.kind !== node.kind) {
      out.push(describe("removed", old.node), describe("added", node));
      return;
    }
    if (old.parentId !== (parent?.id ?? null) || movedWithin.has(node.id)) {
      out.push(describe("moved", node));
    }
    if (ownValues(old.node) !== ownValues(node)) out.push(describe("changed", node));
  });
  walkLayout(from, (node) => {
    if (!after.has(node.id)) out.push(describe("removed", node));
  });
  return Object.freeze(out);
}

/** The indexes of one longest strictly increasing subsequence of `values`. */
function longestIncreasing(values: readonly number[]): ReadonlySet<number> {
  const tails: number[] = [];
  const tailAt: number[] = [];
  const previous: number[] = new Array<number>(values.length).fill(-1);
  values.forEach((v, i) => {
    let lo = 0;
    let hi = tails.length;
    while (lo < hi) {
      const mid = (lo + hi) >> 1;
      if ((tails[mid] ?? 0) < v) lo = mid + 1;
      else hi = mid;
    }
    tails[lo] = v;
    tailAt[lo] = i;
    previous[i] = lo > 0 ? (tailAt[lo - 1] ?? -1) : -1;
  });
  const keep = new Set<number>();
  let at = tails.length > 0 ? (tailAt[tails.length - 1] ?? -1) : -1;
  while (at >= 0) {
    keep.add(at);
    at = previous[at] ?? -1;
  }
  return keep;
}
