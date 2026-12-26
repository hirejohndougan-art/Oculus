/**
 * Every setting in one list beside the page (T-204h, John's mockup, D-1020):
 * seven groups, from the person's own account to the system, with the open
 * page's own unfolded, and a box that finds one by its name. Only what the
 * person may open is in it: the frame says which pages those are. On a narrow
 * screen the whole list folds under a button.
 */
import { useId, useState } from "react";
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
  /** The groups opened by hand, or shut; the page open's own is open by itself. */
  const [folded, setFolded] = useState<ReadonlyMap<string, boolean>>(new Map());
  const [at, setAt] = useState(pathname);
  if (at !== pathname) {
    // A setting was chosen: the page is what is wanted now.
    setAt(pathname);
    setShown(false);
    // Groups opened by hand stay so; one shut by hand opens for a page of its own.
    setFolded(new Map([...folded].filter(([, open]) => open)));
  }
  const place = settingsPlace(pathname);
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
    <nav className={styles.list} aria-label={t("settings.list")} data-shown={shown}>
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
        {found.map((group) => {
          // What was searched for is always in sight.
          const open =
            words.length > 0 || (folded.get(group.id) ?? group.links.some((link) => isHere(link)));
          return (
            <div key={group.id}>
              {/* Not a heading: the page's own title is its first. */}
              <button
                type="button"
                id={`${id}-${group.id}`}
                className={styles.listGroup}
                aria-expanded={open}
                onClick={() => {
                  setFolded(new Map(folded).set(group.id, !open));
                }}
              >
                {group.label}
              </button>
              {open ? (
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
              ) : null}
            </div>
          );
        })}
        {found.length === 0 ? <p>{t("settings.none_found")}</p> : null}
      </div>
    </nav>
  );
}
