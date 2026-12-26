/**
 * The one search, in the top bar of every page (T-204g, John's mockup):
 * pages by name (as "Find a page" did, T-204a), the working site's records,
 * boxes by name, number or barcode, and for those who may edit them the
 * site's public pages (John, 2026-12-25). It asks nothing new: the records are
 * the item list's own search, and the places are what the Storage links
 * already loaded, so each part finds only what the person may see.
 */
import { useDeferredValue, useEffect, useId, useMemo, useRef, useState } from "react";
import { Link, useLocation, useNavigate } from "react-router";
import { useSitePagesNamed } from "./sitePagesNamed";
import { useItems } from "../records/queries";
import { KIND_LABELS, recordPath } from "../records/model";
import { rememberList } from "../records/listMemory";
import { useStorage, type StorageView } from "../storage/queries";
import { t } from "../i18n";
import styles from "./FindAnything.module.css";
import { findLinks, foldForSearch, type NavEntry, type NavGroup } from "./SidebarNav";

/** The most of each part shown. */
const PAGES = 6;
const RECORDS = 6;
const NAMES = 5;
const BOXES = 4;
/** How long typing rests before the records are asked for. */
const REST_MS = 300;

const NAME_KINDS: ReadonlySet<string> = new Set(["agent", "place", "event"]);

interface Found {
  readonly to: string;
  readonly label: string;
  readonly note?: string | undefined;
}

/** The places every word typed is in the name, number or barcode of, the shortest names first. */
export function findPlaces(view: StorageView | undefined, query: string): Found[] {
  const words = foldForSearch(query).split(/\s+/).filter(Boolean);
  if (view === undefined || words.length === 0) return [];
  const byId = new Map(view.locations.map((l) => [l.location.id, l.location]));
  return view.locations
    .map((l) => l.location)
    .filter((l) => {
      const text = foldForSearch(
        [l.name, l.containerType, l.indicator, l.barcode].filter(Boolean).join(" "),
      );
      return words.every((word) => text.includes(word));
    })
    .sort((a, b) => a.name.length - b.name.length || a.name.localeCompare(b.name))
    .slice(0, BOXES)
    .map((l) => ({
      to: `/storage/locations/${encodeURIComponent(l.id)}`,
      label: l.name,
      note: l.parentId === undefined ? undefined : byId.get(l.parentId)?.name,
    }));
}

function useRested(value: string): string {
  const [rested, setRested] = useState(value);
  useEffect(() => {
    const timer = setTimeout(() => {
      setRested(value);
    }, REST_MS);
    return () => {
      clearTimeout(timer);
    };
  }, [value]);
  return rested;
}

function useRecordsFound(siteId: string | undefined, query: string) {
  const rested = useRested(query).trim();
  const ask = siteId !== undefined && rested.length > 1;
  const items = useItems(
    siteId ?? "",
    { q: rested, state: "", type: "", sort: "updated", after: undefined },
    ask,
  );
  const now = query.trim();
  return {
    records: ask && now !== "" ? (items.data?.records ?? []) : [],
    waiting: siteId !== undefined && now.length > 1 && (now !== rested || items.isFetching),
    failed: ask && items.isError,
  };
}

export function FindAnything(props: {
  readonly groups: readonly NavGroup[];
  readonly pinned: readonly NavEntry[];
  /** Pages with no link in the sidebar's areas: System settings' own (T-204h). */
  readonly settings: NavGroup | undefined;
  /** The site whose records are searched; none while it is locked or not chosen. */
  readonly siteId: string | undefined;
  /** The site whose public pages this person may edit, if any. */
  readonly editsPagesOf: string | undefined;
}) {
  const { siteId } = props;
  const id = useId();
  const location = useLocation();
  const navigate = useNavigate();
  const [query, setQuery] = useState("");
  const [shown, setShown] = useState(false);
  const box = useRef<HTMLDivElement>(null);
  const input = useRef<HTMLInputElement>(null);
  const [searchedAt, setSearchedAt] = useState(location.key);
  if (searchedAt !== location.key) {
    // Something was chosen: the box is ready for the next search.
    setSearchedAt(location.key);
    setQuery("");
    setShown(false);
  }
  const searching = query.trim() !== "";
  const { records, waiting, failed } = useRecordsFound(siteId, query);
  const storage = useStorage();
  const settled = useDeferredValue(query);
  const places = useMemo(() => findPlaces(storage.data, settled), [storage.data, settled]);
  const groups = props.settings === undefined ? props.groups : [...props.groups, props.settings];
  const words = foldForSearch(query).split(/\s+/).filter(Boolean);
  const named = (link: NavEntry) => words.every((w) => foldForSearch(link.label).includes(w));
  const pages = findLinks(groups, query, props.pinned)
    .filter((link, i, all) => all.findIndex((other) => other.to === link.to) === i)
    // Those of that name before those only in an area of that name.
    .sort((a, b) => Number(named(b)) - Number(named(a)))
    .slice(0, PAGES)
    .map((link): Found => ({
      to: link.to,
      label: link.label,
      note: link.group === link.label || link.group === "" ? undefined : link.group,
    }));
  const publicPages = useSitePagesNamed(props.editsPagesOf, useRested(query));
  const asFound = (r: (typeof records)[number]): Found[] => {
    const to = siteId === undefined ? undefined : recordPath(siteId, r.recordId);
    return to === undefined ? [] : [{ to, label: r.title, note: KIND_LABELS[r.kind] ?? r.kind }];
  };
  const parts = [
    { key: "pages", label: t("find.pages"), found: pages },
    {
      key: "public",
      label: t("find.public_pages"),
      found: publicPages.map(({ live, ...page }): Found => ({
        ...page,
        note: live ? t("find.public_page") : t("find.public_draft"),
      })),
    },
    {
      key: "items",
      label: t("find.items"),
      found: records
        .filter((r) => !NAME_KINDS.has(r.kind))
        .flatMap(asFound)
        .slice(0, RECORDS),
    },
    {
      key: "names",
      label: t("find.names"),
      found: records
        .filter((r) => NAME_KINDS.has(r.kind))
        .flatMap(asFound)
        .slice(0, NAMES),
    },
    { key: "places", label: t("find.places"), found: places },
  ].filter((part) => part.found.length > 0);
  const count = parts.reduce((n, part) => n + part.found.length, 0);

  const links = () => Array.from(box.current?.querySelectorAll<HTMLAnchorElement>("a") ?? []);
  const move = (by: 1 | -1) => {
    const all = links();
    const at = all.indexOf(document.activeElement as HTMLAnchorElement);
    if (at < 0) (by === 1 ? all[0] : all.at(-1))?.focus();
    else if (at + by < 0) input.current?.focus();
    else all[(at + by) % all.length]?.focus();
  };
  const allTo = siteId === undefined ? undefined : `/sites/${siteId}`;
  const all = () => {
    if (siteId === undefined) return;
    rememberList(siteId, {
      params: { q: query.trim(), state: "", type: "", sort: "updated", after: undefined },
      pages: [undefined],
    });
  };
  const open = searching && shown;
  return (
    <div
      ref={box}
      role="search"
      className={styles.find}
      onBlur={(e) => {
        if (!e.currentTarget.contains(e.relatedTarget)) setShown(false);
      }}
      onKeyDown={(e) => {
        if (!open) return;
        if (e.key === "ArrowDown" || e.key === "ArrowUp") {
          e.preventDefault();
          move(e.key === "ArrowDown" ? 1 : -1);
        } else if (e.key === "Escape") {
          // Clears the box first; a drawer's own Escape comes next time.
          e.stopPropagation();
          e.nativeEvent.stopImmediatePropagation();
          setQuery("");
          input.current?.focus();
        }
      }}
    >
      <label className="visually-hidden" htmlFor={`${id}-find`}>
        {t("find.label")}
      </label>
      <input
        ref={input}
        id={`${id}-find`}
        className={styles.box}
        type="search"
        autoComplete="off"
        placeholder={t("find.example")}
        value={query}
        aria-describedby={`${id}-count`}
        onFocus={() => {
          setShown(true);
        }}
        onChange={(e) => {
          setQuery(e.target.value);
          setShown(true);
        }}
        onKeyDown={(e) => {
          if (e.key !== "Enter" || !searching) return;
          e.preventDefault();
          const first = parts[0]?.found[0];
          if (first !== undefined) void navigate(first.to);
          else if (allTo !== undefined) {
            all();
            void navigate(allTo, { state: { searched: query } });
          }
        }}
      />
      <p id={`${id}-count`} className="visually-hidden" aria-live="polite">
        {!open ? "" : waiting ? t("find.waiting") : t("find.count", { count })}
      </p>
      {open ? (
        <div className={styles.results}>
          {parts.map((part) => (
            <div key={part.key}>
              <p id={`${id}-${part.key}`} className={styles.part}>
                {part.label}
              </p>
              <ul aria-labelledby={`${id}-${part.key}`}>
                {part.found.map((found) => (
                  <li key={found.to}>
                    <Link className={styles.link} to={found.to}>
                      <span>{found.label}</span>
                      {found.note === undefined ? null : (
                        <span className={styles.note}>{found.note}</span>
                      )}
                    </Link>
                  </li>
                ))}
              </ul>
            </div>
          ))}
          {waiting ? (
            <p className={styles.say} aria-hidden="true">
              {t("find.waiting")}
            </p>
          ) : failed ? (
            <p className={styles.say}>{t("find.failed")}</p>
          ) : count === 0 ? (
            <p className={styles.say}>{t("find.none")}</p>
          ) : null}
          {allTo === undefined ? null : (
            <Link className={styles.all} to={allTo} state={{ searched: query }} onClick={all}>
              {t("find.all", { what: query.trim() })}
            </Link>
          )}
        </div>
      ) : null}
    </div>
  );
}
