/**
 * The sidebar's links in folding groups (S-561, John's option A, D-540):
 * seven headings, each a button with its count that opens and shuts its
 * links; only the group holding the current page starts open, and what each
 * person opened or shut is remembered in their browser. A "Find a page" box
 * above them filters every link the person may see as they type (arrows to
 * move through the results, Enter to open one). Which links there are is
 * decided where they are gathered (Frame, from what the server lets the
 * person do); this only arranges them. A pinned link (Design, S-636) sits
 * on its own straight below the site selector, always in view, and Find a
 * page still finds it.
 */
import { useId, useRef, useState } from "react";
import { NavLink, matchPath, useLocation, useNavigate } from "react-router";
import { NavIcon } from "../icons/NavIcon";
import { t } from "../i18n";
import styles from "./Frame.module.css";

export interface NavEntry {
  readonly to: string;
  readonly label: string;
  readonly icon: string;
  /** Current only on this very address, not the addresses under it. */
  readonly end?: boolean;
}

export type NavGroupId =
  "collection" | "add" | "review" | "donors" | "visitors" | "storage" | "administration";

export interface NavGroup {
  readonly id: NavGroupId;
  readonly label: string;
  readonly links: readonly NavEntry[];
}

/** The seven groups in the sidebar's order (S-561). */
export const NAV_GROUP_ORDER: readonly NavGroupId[] = [
  "collection",
  "add",
  "review",
  "donors",
  "visitors",
  "storage",
  "administration",
];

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
 * The group holding the page at `path`: the one whose link matches it most
 * closely (the longest address), so /loans/overdue is Loans and visitors'
 * Overdue, not its Loan book.
 */
export function groupOfPath(groups: readonly NavGroup[], path: string): NavGroupId | undefined {
  let best: { id: NavGroupId; length: number } | undefined;
  for (const group of groups) {
    for (const link of group.links) {
      const match = matchPath({ path: link.to, end: link.end ?? false }, path);
      if (match !== null && (best === undefined || link.to.length > best.length))
        best = { id: group.id, length: link.to.length };
    }
  }
  return best?.id;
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

const STORE_PREFIX = "oculus.sidebar.groups.";

type OpenState = Partial<Record<NavGroupId, boolean>>;

/** What this person opened or shut, in this browser (nothing if storage fails). */
function readOpen(personId: string): OpenState {
  try {
    const raw = window.localStorage.getItem(STORE_PREFIX + personId);
    if (raw === null) return {};
    const parsed: unknown = JSON.parse(raw);
    if (typeof parsed !== "object" || parsed === null) return {};
    const out: OpenState = {};
    for (const id of NAV_GROUP_ORDER) {
      const value = (parsed as Record<string, unknown>)[id];
      if (typeof value === "boolean") out[id] = value;
    }
    return out;
  } catch {
    return {};
  }
}

function writeOpen(personId: string, state: OpenState): void {
  try {
    window.localStorage.setItem(STORE_PREFIX + personId, JSON.stringify(state));
  } catch {
    // Private browsing or a full store: the groups still open and shut.
  }
}

export function SidebarNav(props: {
  readonly groups: readonly NavGroup[];
  /** Whose open and shut groups to remember. */
  readonly personId: string;
  /** Where a page with no link of its own belongs (a record's page: Collection). */
  readonly fallbackGroup?: NavGroupId;
  /** Links shown by PinnedLinks above, which Find a page also finds (S-636). */
  readonly pinned?: readonly NavEntry[];
}) {
  const location = useLocation();
  const navigate = useNavigate();
  const baseId = useId();
  const groups = props.groups.filter((g) => g.links.length > 0);
  const pinned = props.pinned ?? [];
  // A pinned link's page belongs to no group, so none opens for it.
  const current = isPinnedPath(pinned, location.pathname)
    ? undefined
    : (groupOfPath(groups, location.pathname) ??
      (props.fallbackGroup !== undefined && groups.some((g) => g.id === props.fallbackGroup)
        ? props.fallbackGroup
        : undefined));
  const [open, setOpen] = useState<OpenState>(() => readOpen(props.personId));
  const [openFor, setOpenFor] = useState(props.personId);
  if (openFor !== props.personId) {
    setOpenFor(props.personId);
    setOpen(readOpen(props.personId));
  }
  // Arriving at a page opens its group, so the current page is always in sight.
  const [arrivedAt, setArrivedAt] = useState<string>();
  const arrival = `${location.pathname} ${current ?? ""}`;
  if (arrivedAt !== arrival) {
    setArrivedAt(arrival);
    if (current !== undefined && open[current] === false) setOpen({ ...open, [current]: true });
  }
  const isOpen = (id: NavGroupId) => open[id] ?? id === current;
  const toggle = (id: NavGroupId) => {
    const next = { ...open, [id]: !isOpen(id) };
    setOpen(next);
    writeOpen(props.personId, next);
  };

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
                  {link.group === "" ? null : (
                    <span className={styles.foundGroup}>{link.group}</span>
                  )}
                </span>
              </NavLink>
            </li>
          ))}
        </ul>
      ) : (
        groups.map((group) => {
          const shown = isOpen(group.id);
          const listId = `${baseId}-${group.id}`;
          return (
            <div key={group.id} className={styles.navGroup} data-group={group.id}>
              <button
                type="button"
                className={styles.groupHeading}
                aria-expanded={shown}
                aria-controls={listId}
                onClick={() => {
                  toggle(group.id);
                }}
              >
                <span className={styles.groupChevron} aria-hidden="true" />
                <span className={styles.groupName}>{group.label}</span>
                <span className={styles.groupCount} aria-hidden="true">
                  {group.links.length}
                </span>
                <span className="visually-hidden">
                  {t("frame.nav.group_count", { count: group.links.length })}
                </span>
              </button>
              <ul id={listId} className={styles.navList} aria-label={group.label} hidden={!shown}>
                {group.links.map((link) => (
                  <li key={link.to}>
                    <NavLink className={styles.navLink} to={link.to} end={link.end ?? false}>
                      <NavIcon id={link.icon} />
                      {link.label}
                    </NavLink>
                  </li>
                ))}
              </ul>
            </div>
          );
        })
      )}
    </div>
  );
}
