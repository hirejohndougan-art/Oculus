/**
 * Every setting in one list beside the page (T-204h, John's mockup, D-983):
 * seven groups, from the person's own account to the system, and a box that
 * finds one by its name. Only what the person may open is in it: the frame
 * says which pages those are. On a narrow screen the list folds under a
 * button.
 */
import { useEffect, useId, useRef, useState } from "react";
import { Link, useLocation } from "react-router";
import { foldForSearch, type NavEntry } from "../frame/SidebarNav";
import { t } from "../i18n";
import styles from "./Settings.module.css";
import { SETTINGS_CATEGORIES, settingsPlace } from "./settingsPages";

interface Group {
  readonly id: string;
  readonly label: string;
  readonly links: readonly {
    readonly to: string;
    readonly label: string;
    readonly here?: boolean;
  }[];
}

export function SettingsList(props: {
  /** The settings pages that aren't under System settings, as the frame gathers them. */
  readonly account: readonly NavEntry[];
  readonly people: readonly NavEntry[];
  readonly site: readonly NavEntry[];
  readonly systemAdmin: boolean;
}) {
  const id = useId();
  const { pathname } = useLocation();
  const [query, setQuery] = useState("");
  const [shown, setShown] = useState(false);
  const [at, setAt] = useState(pathname);
  if (at !== pathname) {
    // A setting was chosen: the page is what is wanted now.
    setAt(pathname);
    setShown(false);
  }
  const place = settingsPlace(pathname);
  // The list scrolls on its own: the page open is always in sight in it.
  const box = useRef<HTMLElement>(null);
  useEffect(() => {
    const list = box.current;
    const link = list?.querySelector<HTMLElement>('[aria-current="page"]');
    if (list === null || link === null || link === undefined) return;
    const from = link.offsetTop - list.offsetTop;
    if (from < list.scrollTop || from + link.offsetHeight > list.scrollTop + list.clientHeight) {
      list.scrollTop = from - list.clientHeight / 2;
    }
  }, [pathname]);
  const system = (key: string) =>
    (props.systemAdmin ? (SETTINGS_CATEGORIES.find((c) => c.id === key)?.pages ?? []) : []).map(
      (page) => ({
        to: `/settings/${page.path}`,
        label: page.label(),
        here: page === place?.page,
      }),
    );
  const groups: Group[] = [
    { id: "account", label: t("settings.category.account"), links: props.account },
    {
      id: "people",
      label: t("settings.category.people"),
      links: [...props.people, ...system("people")],
    },
    { id: "site", label: t("settings.category.this_site"), links: props.site },
    ...SETTINGS_CATEGORIES.filter((c) => c.id !== "people").map((c) => ({
      id: c.id,
      label: c.label(),
      links: system(c.id),
    })),
  ];
  const words = foldForSearch(query).split(/\s+/).filter(Boolean);
  const found = groups
    .map((group) => ({
      ...group,
      links: group.links.filter((link) => {
        const text = `${foldForSearch(link.label)} ${foldForSearch(group.label)}`;
        return words.every((word) => text.includes(word));
      }),
    }))
    .filter((group) => group.links.length > 0);
  /** The page open, or one under it (a person's under People). */
  const isHere = (link: Group["links"][number]) =>
    link.here ?? (pathname === link.to || pathname.startsWith(`${link.to}/`));
  return (
    <nav ref={box} className={styles.list} aria-label={t("settings.list")} data-shown={shown}>
      <button
        type="button"
        className={styles.listToggle}
        aria-expanded={shown}
        aria-controls={`${id}-list`}
        onClick={() => {
          setShown(!shown);
        }}
      >
        {t("settings.list")}
      </button>
      <div id={`${id}-list`} className={styles.listBody}>
        <label className={styles.listFind}>
          <span>{t("settings.find")}</span>
          <input
            type="search"
            autoComplete="off"
            value={query}
            onChange={(e) => {
              setQuery(e.target.value);
            }}
          />
        </label>
        <p className="visually-hidden" aria-live="polite">
          {words.length === 0
            ? ""
            : t("frame.nav.found", { count: found.reduce((n, g) => n + g.links.length, 0) })}
        </p>
        {found.map((group) => (
          <div key={group.id}>
            {/* Not a heading: the page's own title is its first. */}
            <p id={`${id}-${group.id}`} className={styles.listGroup}>
              {group.label}
            </p>
            <ul aria-labelledby={`${id}-${group.id}`}>
              {group.links.map((link) => (
                <li key={link.to}>
                  <Link
                    className={styles.listLink}
                    to={link.to}
                    {...(isHere(link) ? { "aria-current": "page" as const } : {})}
                  >
                    {link.label}
                  </Link>
                </li>
              ))}
            </ul>
          </div>
        ))}
        {found.length === 0 ? <p>{t("settings.none_found")}</p> : null}
      </div>
    </nav>
  );
}
