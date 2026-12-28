/**
 * The main menu's drop-downs as the menu editor changes them (T-131v,
 * D-516): one level of links under a top item, which may be a link or only
 * a heading; menuOrder.ts moves them. Pure, so it is tested without a browser; the server checks the
 * menus whole (core's `validateSiteMenus`).
 */
import { linkItemOf, linkRowOf, type LinkRow } from "./links";
import type { SiteMenuItem } from "./types";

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

/** Whether visitors would see it: a heading with nothing under it isn't sent (S-2820). */
export const isSent = (row: MenuRow): boolean => !row.heading || row.children.length > 0;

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
