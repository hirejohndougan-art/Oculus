/**
 * Settings as tabs across the top (S-3080, John, 2026-12-28; in place of
 * T-204h's list beside the page): a row with one tab per group, from the
 * person's own account to the system, and under it a row with the pages of the
 * group that is open. A group's tab opens its first page. Only what the person
 * may open is there: the frame says which pages those are. Each page has its
 * own address, so these are links in a navigation, as the areas' tabs are.
 */
import { useEffect, useRef } from "react";
import { Link, useLocation } from "react-router";
import type { NavEntry } from "../frame/SidebarNav";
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
  const { pathname } = useLocation();
  const place = settingsPlace(pathname);
  const system = (key: string) =>
    (props.systemAdmin ? (SETTINGS_CATEGORIES.find((c) => c.id === key)?.pages ?? []) : []).map(
      (page) => ({
        to: `/settings/${page.path}`,
        label: page.label(),
        here: page === place?.page,
      }),
    );
  const all: Group[] = [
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
  const groups = all.filter((group) => group.links.length > 0);
  /** The page open, or one under it (a person's under People). */
  const isHere = (link: Group["links"][number]) =>
    link.here ?? (pathname === link.to || pathname.startsWith(`${link.to}/`));
  const open = groups.find((group) => group.links.some((link) => isHere(link)));
  // On a narrow screen each row slides sideways: the open tabs are brought into view.
  const rows = useRef<HTMLElement>(null);
  useEffect(() => {
    for (const tab of rows.current?.querySelectorAll<HTMLElement>("[aria-current]") ?? []) {
      // Not in every test DOM; only the row scrolls, never the page.
      if (typeof tab.scrollIntoView === "function")
        tab.scrollIntoView({ block: "nearest", inline: "nearest" });
    }
  }, [pathname, open?.id]);
  return (
    <nav ref={rows} className={styles.settingsNav} aria-label={t("settings.list")}>
      <ul className={styles.groupTabs} data-groups="">
        {groups.map((group) => (
          <li key={group.id}>
            <Link
              className={styles.groupTab}
              to={group.links[0]?.to ?? "/settings"}
              {...(group === open ? { "aria-current": "true" as const } : {})}
            >
              {group.label}
            </Link>
          </li>
        ))}
      </ul>
      {open === undefined ? null : (
        <ul className={styles.pageTabs} aria-label={open.label} data-pages="">
          {open.links.map((link) => (
            <li key={link.to}>
              <Link
                className={styles.pageTab}
                to={link.to}
                {...(isHere(link) ? { "aria-current": "page" as const } : {})}
              >
                {link.label}
              </Link>
            </li>
          ))}
        </ul>
      )}
    </nav>
  );
}
