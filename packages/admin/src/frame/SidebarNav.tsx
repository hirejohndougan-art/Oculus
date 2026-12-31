/**
 * The sidebar's short menu and the tabs on each area's pages (T-204a, John's
 * mockup of 2026-12-24, D-980; it replaces S-561's folding groups). The
 * sidebar has one link per area of work; the area's pages are tabs across the
 * top of each of them, so no page moved and none is more than two clicks
 * away. The one search in the top bar (FindAnything.tsx) finds every page the
 * person may see by its name. Which pages there are is decided where they are gathered (Frame, from what the server lets
 * the person do); this only arranges them. A pinned link (Design, S-636)
 * sits on its own straight below the site selector, always in view, and
 * the search finds it too.
 */
import { useCallback, useSyncExternalStore } from "react";
import { useQueryClient } from "@tanstack/react-query";
import { Link, matchPath, useLocation } from "react-router";
import { recordKey } from "../records/queries";
import type { ReadRecordReply } from "../records/model";
import { NavIcon } from "../icons/NavIcon";
import styles from "./Frame.module.css";
import { useTabInSight } from "./useTabInSight";

export interface NavEntry {
  readonly to: string;
  readonly label: string;
  readonly icon: string;
  /** Current only on this very address, not the addresses under it. */
  readonly end?: boolean;
  /**
   * The name of the one tab this page shares with the others of that name:
   * pages that have a row of their own on the screen (the loan pages, the
   * reading room's). The tab opens the first of them.
   */
  readonly tab?: string;
  /**
   * Pages further in that keep the area's tabs, with this link's marked
   * (S-3700): a new exhibition, a loan. Address patterns, as a route's.
   */
  readonly keeps?: readonly string[];
  /** Pages further in that are this area's in the sidebar, with no tabs above them (S-3700). */
  readonly holds?: readonly string[];
}

export type NavGroupId =
  | "home"
  | "items"
  | "collections"
  | "names"
  | "donors"
  | "visitors"
  | "storage"
  | "public"
  | "reports"
  | "settings"
  // The top bar's cog and its Add menu: no links of their own in the sidebar.
  | "add";

export interface NavGroup {
  readonly id: NavGroupId;
  readonly label: string;
  readonly icon: string;
  readonly links: readonly NavEntry[];
}

/** The areas that start a new part of the sidebar, under a line. */
const PART_STARTS: ReadonlySet<NavGroupId> = new Set(["donors", "public"]);

/** Lower case, without accents, so "cafe" finds "Café". */
export function foldForSearch(text: string): string {
  return text.normalize("NFD").replace(/\p{M}/gu, "").toLowerCase().trim();
}

export interface FoundLink extends NavEntry {
  readonly group: string;
}

/**
 * The links a search finds: every word typed must be in the link's name or
 * its group's, in the sidebar's order.
 */
export function findLinks(
  groups: readonly NavGroup[],
  query: string,
  pinned: readonly NavEntry[] = [],
): FoundLink[] {
  const words = foldForSearch(query).split(/\s+/).filter(Boolean);
  if (words.length === 0) return [];
  const found: FoundLink[] = [];
  for (const link of pinned) {
    if (words.every((w) => foldForSearch(link.label).includes(w)))
      found.push({ ...link, group: "" });
  }
  for (const group of groups) {
    const groupName = foldForSearch(group.label);
    for (const link of group.links) {
      const text = `${foldForSearch(link.label)} ${groupName}`;
      if (words.every((w) => text.includes(w))) found.push({ ...link, group: group.label });
    }
  }
  return found;
}

/**
 * The area holding the page at `path`: the one whose link matches it most
 * closely (the longest address). An address under a link that is current only
 * on its own (a record under a site, a loan under the loan book) belongs to
 * that link's area when no other link matches.
 */
export function groupOfPath(groups: readonly NavGroup[], path: string): NavGroupId | undefined {
  const closest = (asWritten: boolean): NavGroupId | undefined => {
    let best: { id: NavGroupId; length: number } | undefined;
    for (const group of groups) {
      for (const link of group.links) {
        const end = asWritten && (link.end ?? false);
        const further = [...(link.keeps ?? []), ...(link.holds ?? [])];
        for (const at of [
          ...(matchPath({ path: link.to, end }, path) === null ? [] : [link.to]),
          ...further.filter((page) => matchPath({ path: page, end: false }, path) !== null),
        ]) {
          if (best === undefined || at.length > best.length)
            best = { id: group.id, length: at.length };
        }
      }
    }
    return best?.id;
  };
  return closest(true) ?? closest(false);
}

/** Whether `path` is one of these links' pages, or one that keeps their tabs; not a page further in (a record). */
function isLinkedPage(links: readonly NavEntry[], path: string): boolean {
  return links.some(
    (link) =>
      matchPath({ path: link.to, end: link.end ?? false }, path) !== null ||
      (link.keeps ?? []).some((page) => matchPath({ path: page, end: true }, path) !== null),
  );
}

interface AreaTab {
  readonly label: string;
  readonly to: string;
  readonly links: readonly NavEntry[];
}

/** An area's tabs: one per link, or one for all the links that share a `tab`. */
export function areaTabsOf(links: readonly NavEntry[]): AreaTab[] {
  const tabs: { label: string; to: string; links: NavEntry[] }[] = [];
  for (const link of links) {
    const shared =
      link.tab === undefined
        ? undefined
        : tabs.find((tab) => tab.label === link.tab && tab.links[0]?.tab === link.tab);
    if (shared === undefined)
      tabs.push({ label: link.tab ?? link.label, to: link.to, links: [link] });
    else shared.links.push(link);
  }
  return tabs;
}

/** Whether the page at `path` is one of the pinned links' (S-636). */
export function isPinnedPath(pinned: readonly NavEntry[], path: string): boolean {
  return pinned.some((link) => matchPath({ path: link.to, end: link.end ?? false }, path) !== null);
}

/**
 * The links kept out of the folding groups, straight below the site selector
 * and always in view (S-636: Design; S-2240: Exhibits). The one the page is in
 * is current: the closest, as Exhibits' address is under Design's. Nothing
 * when there are none.
 */
export function PinnedLinks(props: { readonly links: readonly NavEntry[] }) {
  const { pathname } = useLocation();
  if (props.links.length === 0) return null;
  const [current] = props.links
    .filter((link) => isPinnedPath([link], pathname))
    .sort((a, b) => b.to.length - a.to.length);
  return (
    <ul className={`${styles.navList} ${styles.pinnedList}`} data-pinned="">
      {props.links.map((link) => (
        <li key={link.to}>
          <Link
            className={styles.navLink}
            to={link.to}
            {...(link === current ? { "aria-current": "page" as const } : {})}
          >
            <NavIcon id={link.icon} />
            {link.label}
          </Link>
        </li>
      ))}
    </ul>
  );
}

/**
 * The pages of the area the current page is in, as links across its top.
 * Nothing on a page further in, such as a record, or when the person has
 * only one page there.
 */
export function AreaTabs(props: {
  readonly groups: readonly NavGroup[];
  readonly pinned?: readonly NavEntry[];
}) {
  const { pathname } = useLocation();
  const row = useTabInSight<HTMLElement>(
    `${pathname} ${String(props.groups.reduce((n, group) => n + group.links.length, 0))}`,
  );
  if (isPinnedPath(props.pinned ?? [], pathname)) return null;
  const id = groupOfPath(props.groups, pathname);
  const area = props.groups.find((group) => group.id === id);
  // Settings has two rows of tabs of its own (S-3080).
  if (area === undefined || area.id === "add" || area.id === "settings") return null;
  const tabs = areaTabsOf(area.links);
  if (tabs.length < 2 || !isLinkedPage(area.links, pathname)) return null;
  return (
    <nav ref={row} className={styles.areaTabs} aria-label={area.label}>
      <ul className={styles.areaTabList}>
        {tabs.map((tab) => (
          <li key={tab.to}>
            <Link
              className={styles.areaTab}
              to={tab.to}
              aria-current={isLinkedPage(tab.links, pathname) ? "page" : undefined}
            >
              {tab.label}
            </Link>
          </li>
        ))}
      </ul>
    </nav>
  );
}

/** The areas whose records have a page of their own under the site's items (S-3700). */
const AREA_OF_KIND: Readonly<Record<string, NavGroupId>> = {
  agent: "names",
  place: "names",
  event: "names",
  archival_unit: "collections",
};

/** The area of the record open now, from what its own page has already read; nothing is asked for here. */
function useRecordArea(pathname: string): NavGroupId | undefined {
  const queries = useQueryClient();
  const id = matchPath({ path: "/sites/:siteId/records/:recordId", end: false }, pathname)?.params
    .recordId;
  const listen = useCallback(
    (changed: () => void) => queries.getQueryCache().subscribe(changed),
    [queries],
  );
  const kind = useSyncExternalStore(listen, () =>
    id === undefined
      ? undefined
      : queries.getQueryData<ReadRecordReply>(recordKey(id))?.record.kind,
  );
  return kind === undefined ? undefined : AREA_OF_KIND[kind];
}

export function SidebarNav(props: {
  readonly groups: readonly NavGroup[];
  /** Links shown by PinnedLinks above (S-636). */
  readonly pinned?: readonly NavEntry[];
}) {
  const location = useLocation();
  const groups = props.groups.filter((g) => g.links.length > 0);
  const areas = groups.filter((g) => g.id !== "add" && g.id !== "settings");
  const pinned = props.pinned ?? [];
  const recordArea = useRecordArea(location.pathname);
  // A pinned link's page belongs to no area. What the Add menu opens is part
  // of the area it adds to (S-3700).
  const current = isPinnedPath(pinned, location.pathname)
    ? undefined
    : areas.some((area) => area.id === recordArea)
      ? recordArea
      : groupOfPath(
          groups.filter((g) => g.id !== "add"),
          location.pathname,
        );

  if (areas.length === 0) return null;
  return (
    <div className={styles.sideNav}>
      <ul className={styles.navList} data-areas="">
        {areas.map((area) => {
          const first = area.links[0];
          if (first === undefined) return null;
          return (
            <li
              key={area.id}
              data-area={area.id}
              className={PART_STARTS.has(area.id) ? styles.areaPart : undefined}
            >
              <Link
                className={styles.navLink}
                to={first.to}
                {...(area.id === current ? { "aria-current": "page" as const } : {})}
              >
                <NavIcon id={area.icon} />
                {area.label}
              </Link>
            </li>
          );
        })}
      </ul>
    </div>
  );
}
