/**
 * The main menu's drop-downs as the menu editor changes them (T-131v,
 * D-516): one level of links under a top item, which may be a link or only
 * a heading. Pure, so it is tested without a browser; the server checks the
 * menus whole (core's `validateSiteMenus`).
 */
import { linkItemOf, linkRowOf, newKey, type LinkRow } from "./links";
import { MAX_MENU_SUBITEMS, type SiteMenuItem } from "./types";

/** A top item as edited: its link (or only a heading), and its drop-down's links. */
export interface MenuRow extends LinkRow {
  /** Only a heading for its drop-down (no link of its own). */
  readonly heading: boolean;
  readonly children: readonly LinkRow[];
}

export function menuRowOf(item: SiteMenuItem): MenuRow {
  const link = linkRowOf({ label: item.label, link: item.link ?? { type: "home" } });
  return {
    ...link,
    heading: item.link === undefined,
    children: (item.children ?? []).map(linkRowOf),
  };
}

export function newMenuRow(): MenuRow {
  return { ...linkRowOf({ label: "", link: { type: "home" } }), heading: false, children: [] };
}

/** A row's own link, without its drop-down. */
function linkOf(row: MenuRow): LinkRow {
  return { key: row.key, label: row.label, type: row.type, value: row.value };
}

/** A row as sent: a link, or a drop-down (a heading has no link). */
export function menuItemOf(row: MenuRow): SiteMenuItem {
  const own = linkItemOf(row);
  if (row.children.length === 0) return own;
  return {
    label: own.label,
    ...(row.heading ? {} : { link: own.link }),
    children: row.children.map(linkItemOf),
  };
}

/** Where an item is: a top item (`child` undefined) or one of a drop-down's links. */
export interface MenuPlace {
  readonly top: number;
  readonly child?: number;
}

/**
 * The item at `place` moved into the drop-down of the top item before it
 * (as its last link). A top item with a drop-down of its own can't go in
 * another (one level only), and a drop-down holds at most `MAX_MENU_SUBITEMS`.
 */
export function indent(rows: readonly MenuRow[], top: number): readonly MenuRow[] | undefined {
  const item = rows[top];
  const before = rows[top - 1];
  if (item === undefined || before === undefined || item.children.length > 0) return undefined;
  if (before.children.length >= MAX_MENU_SUBITEMS) return undefined;
  const link = linkOf(item);
  return rows
    .filter((_, i) => i !== top)
    .map((r, i) => (i === top - 1 ? { ...r, children: [...r.children, link] } : r));
}

/** A drop-down's link taken out to be a top item right after its drop-down. */
export function outdent(
  rows: readonly MenuRow[],
  top: number,
  child: number,
): readonly MenuRow[] | undefined {
  const parent = rows[top];
  const item = parent?.children[child];
  if (parent === undefined || item === undefined) return undefined;
  const rest = parent.children.filter((_, j) => j !== child);
  const parentNow: MenuRow = {
    ...parent,
    children: rest,
    // A heading left with no links becomes a link again (it can't be only a heading).
    heading: rest.length === 0 ? false : parent.heading,
  };
  const moved: MenuRow = { ...item, heading: false, children: [] };
  return [...rows.slice(0, top), parentNow, moved, ...rows.slice(top + 1)];
}

/** A drop-down's link moved up or down within it. */
export function moveChild(
  rows: readonly MenuRow[],
  top: number,
  child: number,
  by: -1 | 1,
): readonly MenuRow[] | undefined {
  const parent = rows[top];
  const to = child + by;
  if (parent === undefined || to < 0 || to >= parent.children.length) return undefined;
  const children = [...parent.children];
  const [item] = children.splice(child, 1);
  if (item === undefined) return undefined;
  children.splice(to, 0, item);
  return rows.map((r, i) => (i === top ? { ...r, children } : r));
}

/**
 * An item dragged to a place (the drag and drop of T-131h's navigator):
 * before or after another item, or onto a top item (into its drop-down, at
 * the end). The same one-level rules as Indent and Outdent.
 */
export function dropMenuItem(
  rows: readonly MenuRow[],
  from: MenuPlace,
  to: MenuPlace,
  position: "before" | "after" | "on",
): readonly MenuRow[] | undefined {
  const fromTop = rows[from.top];
  if (fromTop === undefined) return undefined;
  const moving: MenuRow =
    from.child === undefined
      ? fromTop
      : { ...(fromTop.children[from.child] ?? fromTop), heading: false, children: [] };
  if (from.child === undefined && to.child !== undefined && moving.children.length > 0) {
    return undefined;
  }
  if (from.child === undefined && to.child === undefined && to.top === from.top) return undefined;
  // Take it out, then work out where the target is now.
  const without: MenuRow[] = rows
    .map((r, i) => {
      if (from.child === undefined) return i === from.top ? undefined : r;
      if (i !== from.top) return r;
      const rest = r.children.filter((_, j) => j !== from.child);
      return { ...r, children: rest, heading: rest.length === 0 ? false : r.heading };
    })
    .filter((r): r is MenuRow => r !== undefined);
  const topIndex = from.child === undefined && from.top < to.top ? to.top - 1 : to.top;
  const target = without[topIndex];
  if (target === undefined) return undefined;
  const asLink = (): LinkRow => linkOf(moving);
  if (position === "on" || to.child !== undefined) {
    if (moving.children.length > 0) return undefined;
    const children = [...target.children];
    if (children.length >= MAX_MENU_SUBITEMS) return undefined;
    const at =
      position === "on" || to.child === undefined
        ? children.length
        : (to.child ?? 0) +
          (position === "after" ? 1 : 0) -
          (from.child !== undefined && from.top === to.top && from.child < (to.child ?? 0) ? 1 : 0);
    children.splice(Math.max(0, Math.min(at, children.length)), 0, asLink());
    return without.map((r, i) => (i === topIndex ? { ...r, children } : r));
  }
  const at = topIndex + (position === "after" ? 1 : 0);
  return [
    ...without.slice(0, at),
    { ...moving, key: moving.key || newKey() },
    ...without.slice(at),
  ];
}
