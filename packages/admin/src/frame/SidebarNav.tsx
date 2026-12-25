/**
 * The sidebar's short menu and the tabs on each area's pages (T-204a, John's
 * mockup of 2026-12-24, D-980; it replaces S-561's folding groups). The
 * sidebar has one link per area of work; the area's pages are tabs across the
 * top of each of them, so no page moved and none is more than two clicks
 * away. "Find a page" filters every page the person may see as they type
 * (arrows to move through the results, Enter to open one). Which pages there
 * are is decided where they are gathered (Frame, from what the server lets
 * the person do); this only arranges them. A pinned link (Design, S-636)
 * sits on its own straight below the site selector, always in view, and Find
 * a page still finds it.
 */
import { useId, useRef, useState } from "react";
import { Link, NavLink, matchPath, useLocation, useNavigate } from "react-router";
import { NavIcon } from "../icons/NavIcon";
import { t } from "../i18n";
import styles from "./Frame.module.css";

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
  // The top bar's Add menu: no link of its own in the sidebar.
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
        if (matchPath({ path: link.to, end }, path) === null) continue;
        if (best === undefined || link.to.length > best.length)
          best = { id: group.id, length: link.to.length };
      }
    }
    return best?.id;
  };
  return closest(true) ?? closest(false);
}

/** Whether `path` is one of these links' pages, not a page further in (a record). */
function isLinkedPage(links: readonly NavEntry[], path: string): boolean {
  return links.some((link) => matchPath({ path: link.to, end: link.end ?? false }, path) !== null);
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
 * and always in view (S-636: Design). Nothing when there are none.
 */
export function PinnedLinks(props: { readonly links: readonly NavEntry[] }) {
  if (props.links.length === 0) return null;
  return (
    <ul className={`${styles.navList} ${styles.pinnedList}`} data-pinned="">
      {props.links.map((link) => (
        <li key={link.to}>
          <NavLink className={styles.navLink} to={link.to} end={link.end ?? false}>
            <NavIcon id={link.icon} />
            {link.label}
          </NavLink>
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
  if (isPinnedPath(props.pinned ?? [], pathname)) return null;
  const id = groupOfPath(props.groups, pathname);
  const area = props.groups.find((group) => group.id === id);
  // Settings has a list of its own beside the page (T-204h).
  if (area === undefined || area.id === "add" || area.id === "settings") return null;
  const tabs = areaTabsOf(area.links);
  if (tabs.length < 2 || !isLinkedPage(area.links, pathname)) return null;
  return (
    <nav className={styles.areaTabs} aria-label={area.label}>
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

export function SidebarNav(props: {
  readonly groups: readonly NavGroup[];
  /** Links shown by PinnedLinks above, which Find a page also finds (S-636). */
  readonly pinned?: readonly NavEntry[];
}) {
  const location = useLocation();
  const navigate = useNavigate();
  const baseId = useId();
  const groups = props.groups.filter((g) => g.links.length > 0);
  const areas = groups.filter((g) => g.id !== "add");
  const pinned = props.pinned ?? [];
  // A pinned link's page belongs to no area.
  const current = isPinnedPath(pinned, location.pathname)
    ? undefined
    : groupOfPath(groups, location.pathname);

  const [query, setQuery] = useState("");
  const found = findLinks(groups, query, pinned);
  const searching = query.trim() !== "";
  const resultsRef = useRef<HTMLUListElement>(null);
  // A new page clears the search, so the groups come back.
  const [searchedAt, setSearchedAt] = useState(location.pathname);
  if (searchedAt !== location.pathname) {
    setSearchedAt(location.pathname);
    setQuery("");
  }
  const resultLinks = () =>
    Array.from(resultsRef.current?.querySelectorAll<HTMLAnchorElement>("a") ?? []);
  const focusResult = (index: number) => {
    const links = resultLinks();
    if (links.length === 0) return;
    links[(index + links.length) % links.length]?.focus();
  };
  const inputRef = useRef<HTMLInputElement>(null);

  if (groups.length === 0 && pinned.length === 0) return null;
  return (
    <div className={styles.sideNav}>
      <div className={styles.findBox} role="search">
        <label className={styles.findLabel} htmlFor={`${baseId}-find`}>
          {t("frame.nav.find")}
        </label>
        <input
          ref={inputRef}
          id={`${baseId}-find`}
          className={styles.findInput}
          type="search"
          autoComplete="off"
          value={query}
          aria-controls={`${baseId}-found`}
          aria-describedby={`${baseId}-found-count`}
          onChange={(e) => {
            setQuery(e.target.value);
          }}
          onKeyDown={(e) => {
            if (e.key === "ArrowDown" && searching) {
              e.preventDefault();
              focusResult(0);
            } else if (e.key === "ArrowUp" && searching) {
              e.preventDefault();
              focusResult(-1);
            } else if (e.key === "Enter" && searching) {
              e.preventDefault();
              const first = found[0];
              if (first !== undefined) void navigate(first.to);
            } else if (e.key === "Escape" && query !== "") {
              // Clears the box; the drawer's own Escape closes it next time.
              e.stopPropagation();
              e.nativeEvent.stopImmediatePropagation();
              setQuery("");
            }
          }}
        />
        <p id={`${baseId}-found-count`} className={styles.findCount} aria-live="polite">
          {searching ? t("frame.nav.found", { count: found.length }) : ""}
        </p>
      </div>
      {searching ? (
        <ul
          ref={resultsRef}
          id={`${baseId}-found`}
          className={styles.navList}
          aria-label={t("frame.nav.find_results")}
          onKeyDown={(e) => {
            const links = resultLinks();
            const at = links.indexOf(document.activeElement as HTMLAnchorElement);
            if (e.key === "ArrowDown") {
              e.preventDefault();
              focusResult(at + 1);
            } else if (e.key === "ArrowUp") {
              e.preventDefault();
              if (at <= 0) inputRef.current?.focus();
              else focusResult(at - 1);
            } else if (e.key === "Escape") {
              e.stopPropagation();
              e.nativeEvent.stopImmediatePropagation();
              setQuery("");
              inputRef.current?.focus();
            }
          }}
        >
          {found.map((link) => (
            <li key={link.to}>
              <NavLink className={styles.navLink} to={link.to} end={link.end ?? false}>
                <NavIcon id={link.icon} />
                <span className={styles.foundText}>
                  {link.label}
                  {link.group === "" || link.group === link.label ? null : (
                    <span className={styles.foundGroup}>{link.group}</span>
                  )}
                </span>
              </NavLink>
            </li>
          ))}
        </ul>
      ) : (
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
      )}
    </div>
  );
}
