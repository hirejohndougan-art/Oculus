/**
 * A menu's items as one list put in order (S-2820): each a main item or, one
 * step in, under the main item before it, with what is under a folded item
 * left out of the count. Dragging, the arrow keys and the buttons all move an
 * item by `placeItem`. Pure, so it is tested without a browser; the server
 * checks the menus whole (core's `validateSiteMenus`).
 */
import type { LinkRow } from "./links";
import type { MenuRow } from "./menu-tree";
import { MAX_MENU_ITEMS, MAX_MENU_SUBITEMS } from "./types";

/** One item of the list: `under` is the key of the main item it is under. */
export interface MenuLine {
  readonly key: number;
  readonly label: string;
  readonly under?: number;
}

/** The lines shown, those under a folded item left out. */
export function linesOf(rows: readonly MenuRow[], folded: ReadonlySet<number>): MenuLine[] {
  return rows.flatMap((row) => [
    { key: row.key, label: row.label },
    ...(folded.has(row.key)
      ? []
      : row.children.map((c) => ({ key: c.key, label: c.label, under: row.key }))),
  ]);
}

/** The menu without the item, and the item: a main one with what is under it. */
function takeOut(
  rows: readonly MenuRow[],
  key: number,
): { readonly rest: readonly MenuRow[]; readonly item: MenuRow } | undefined {
  const top = rows.find((r) => r.key === key);
  if (top !== undefined) return { rest: rows.filter((r) => r !== top), item: top };
  for (const row of rows) {
    const child = row.children.find((c) => c.key === key);
    if (child === undefined) continue;
    const without = { ...row, children: row.children.filter((c) => c !== child) };
    return {
      rest: rows.map((r) => (r === row ? without : r)),
      item: { ...child, heading: false, children: [] },
    };
  }
  return undefined;
}

const linkOf = ({ key, label, type, value }: LinkRow): LinkRow => ({ key, label, type, value });

/**
 * The item moved to be the `at`th line shown (of the others), as a main item
 * or under the main item before it. One with a list under it, or only a
 * heading for one, stays a main item, and lands between other main items.
 * Undefined when there is no such item, nothing changes, or it doesn't fit.
 */
export function placeItem(
  rows: readonly MenuRow[],
  key: number,
  at: number,
  under: boolean,
  folded: ReadonlySet<number>,
): readonly MenuRow[] | undefined {
  const taken = takeOut(rows, key);
  if (taken === undefined) return undefined;
  const { rest, item } = taken;
  const lines = linesOf(rest, folded);
  let to = Math.max(0, Math.min(lines.length, at));
  const main = item.children.length > 0 || item.heading || !under || to === 0;
  if (main) {
    // Never in the middle of another's list: after all of it.
    while (lines[to]?.under !== undefined) to += 1;
    const before = lines[to]?.key;
    const i = before === undefined ? rest.length : rest.findIndex((r) => r.key === before);
    const out = [...rest.slice(0, i), item, ...rest.slice(i)];
    return out.length > MAX_MENU_ITEMS || same(rows, out) ? undefined : out;
  }
  const above = lines[to - 1];
  const parent = rest.find((r) => r.key === (above?.under ?? above?.key));
  if (above === undefined || parent === undefined) return undefined;
  if (parent.children.length >= MAX_MENU_SUBITEMS) return undefined;
  const i =
    above.under !== undefined
      ? parent.children.findIndex((c) => c.key === above.key) + 1
      : // Right under it; under a folded one, after what isn't shown.
        folded.has(parent.key)
        ? parent.children.length
        : 0;
  const children = [...parent.children.slice(0, i), linkOf(item), ...parent.children.slice(i)];
  const out = rest.map((r) => (r === parent ? { ...r, children } : r));
  return same(rows, out) ? undefined : out;
}

/** Whether two orders are the same. */
function same(a: readonly MenuRow[], b: readonly MenuRow[]): boolean {
  const order = (rows: readonly MenuRow[]) =>
    rows.map((r) => [r.key, ...r.children.map((c) => c.key)].join(".")).join(" ");
  return order(a) === order(b);
}

/** Where an item is now, for moving it by a step. */
export function lineOf(
  rows: readonly MenuRow[],
  key: number,
  folded: ReadonlySet<number>,
): { readonly at: number; readonly under: boolean } | undefined {
  // Its own list isn't in the way of a main item.
  const lines = linesOf(rows, folded).filter((l) => l.under !== key);
  const at = lines.findIndex((l) => l.key === key);
  return at < 0 ? undefined : { at, under: lines[at]?.under !== undefined };
}

/** One step up or down: past one line, or for a main item past a whole other one. */
export function stepItem(
  rows: readonly MenuRow[],
  key: number,
  by: -1 | 1,
  folded: ReadonlySet<number>,
): readonly MenuRow[] | undefined {
  const top = rows.findIndex((r) => r.key === key);
  if (top >= 0) {
    const other = rows[top + by];
    const own = rows[top];
    if (other === undefined || own === undefined) return undefined;
    const out = [...rows];
    out[top] = other;
    out[top + by] = own;
    return out;
  }
  const now = lineOf(rows, key, folded);
  if (now === undefined) return undefined;
  // The first under its item goes under the main item before, at the end of its list.
  if (by === -1 && rows[0]?.children[0]?.key === key) return undefined;
  return placeItem(rows, key, now.at + by, true, folded);
}

/** The item put under the main item before it, or made a main one after the list it was in. */
export function nestItem(
  rows: readonly MenuRow[],
  key: number,
  folded: ReadonlySet<number>,
): readonly MenuRow[] | undefined {
  const top = rows.findIndex((r) => r.key === key);
  const now = lineOf(rows, key, folded);
  if (now === undefined) return undefined;
  return placeItem(rows, key, now.at, top > 0, folded);
}
