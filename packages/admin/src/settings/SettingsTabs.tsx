/**
 * System settings' tabs in five categories, each with its pages as a row of
 * smaller sub-tabs (S-562, John's option B, D-540). Every page keeps its own
 * address; a category's tab opens its first page. Both rows follow the ARIA
 * tab pattern: one tab of a row is in the Tab order, the arrow keys (and
 * Home and End) move along the row, Enter or Space opens the tab. The page
 * shown under them is the tab panel; its category and page go in the
 * browser's title.
 */
import { useEffect, useId, useRef, type KeyboardEvent, type ReactNode } from "react";
import { Link, useLocation, useNavigate } from "react-router";
import { t } from "../i18n";
import styles from "./Settings.module.css";

export interface SettingsPage {
  /** The page's address under /settings/. */
  readonly path: string;
  readonly label: () => string;
  /** Other addresses that are this page's (a new one, one being edited). */
  readonly also?: readonly string[];
}

export interface SettingsCategory {
  readonly id: string;
  readonly label: () => string;
  readonly pages: readonly SettingsPage[];
}

/** The five categories and their pages, in order (S-562). */
export const SETTINGS_CATEGORIES: readonly SettingsCategory[] = [
  {
    id: "records",
    label: () => t("settings.category.records"),
    pages: [
      { path: "sites", label: () => t("admin.settings.settings.sites"), also: ["site-setup"] },
      {
        path: "templates",
        label: () => t("admin.settings.settings.templates"),
        also: ["new-template"],
      },
      {
        path: "record-types",
        label: () => t("admin.settings.settings.record_types"),
        also: ["new-record-type"],
      },
      {
        path: "identifier-types",
        label: () => t("admin.settings.settings.id_numbers"),
        also: ["new-identifier-type"],
      },
      { path: "relationship-types", label: () => t("admin.settings.settings.relationships") },
      { path: "work-stages", label: () => t("stages.settings_tab") },
      // Ready-made profiles by kind of collection (T-177, D-481).
      { path: "profiles", label: () => t("admin.settings.profiles.tab") },
    ],
  },
  {
    id: "people",
    label: () => t("settings.category.people"),
    pages: [
      {
        path: "roles",
        label: () => t("admin.settings.settings.custom_roles"),
        also: ["new-role"],
      },
      { path: "sign-in", label: () => t("admin.settings.settings.sign_in_rules") },
      { path: "api-keys", label: () => t("admin.settings.settings.api_keys") },
      { path: "claude", label: () => t("admin.settings.settings.claude") },
      // Beside custom roles, which hold the NAGPRA permissions (T-171b3).
      { path: "nagpra", label: () => t("nagpra.settings.tab") },
    ],
  },
  {
    id: "public",
    label: () => t("settings.category.public"),
    pages: [
      { path: "publishing", label: () => t("admin.settings.settings.publishing") },
      { path: "portal", label: () => t("settings.tab.portal") },
      { path: "maps", label: () => t("admin.settings.settings.maps") },
      { path: "finding-aids", label: () => t("admin.settings.settings.finding_aids") },
      { path: "omeka-import", label: () => t("omeka_import.tab") },
      { path: "newspaper-import", label: () => t("newspaper_import.tab") },
    ],
  },
  {
    id: "files",
    label: () => t("settings.category.files"),
    pages: [
      { path: "files", label: () => t("admin.settings.settings.virus_scanning") },
      { path: "removed-files", label: () => t("admin.settings.settings.removed_files") },
      { path: "preservation", label: () => t("preservation.formats.tab") },
      { path: "fixity", label: () => t("preservation.fixity.tab") },
      { path: "bags", label: () => t("preservation.bags.tab") },
      { path: "archivematica", label: () => t("preservation.archivematica.tab") },
    ],
  },
  {
    id: "system",
    label: () => t("settings.category.system"),
    pages: [
      { path: "setup", label: () => t("setup.menu") },
      { path: "health", label: () => t("admin.settings.settings.health") },
      { path: "problems", label: () => t("admin.settings.settings.problems") },
      // Beside Problems; moved from Sites and records when Collection profiles joined it (T-190, D-613).
      { path: "sync-conflicts", label: () => t("settings.tab.sync_conflicts") },
      { path: "updates", label: () => t("admin.settings.settings.updates") },
      { path: "backups", label: () => t("admin.settings.settings.backups") },
      { path: "time-zone", label: () => t("admin.settings.settings.time_zone") },
    ],
  },
];

/** The category and page an address under /settings/ belongs to, if any. */
export function settingsPlace(
  pathname: string,
): { category: SettingsCategory; page: SettingsPage } | undefined {
  const match = /^\/settings\/([^/]+)/.exec(pathname);
  const first = match?.[1];
  if (first === undefined) return undefined;
  for (const category of SETTINGS_CATEGORIES)
    for (const page of category.pages)
      if (page.path === first || page.also?.includes(first) === true) return { category, page };
  return undefined;
}

/**
 * A row of tabs: arrows, Home and End move the focus along it (the way the
 * page reads in right-to-left languages too); Space opens the tab, as Enter
 * already does for a link.
 */
function rowKeys(event: KeyboardEvent<HTMLElement>, navigate: (to: string) => void) {
  const tabs = Array.from(event.currentTarget.querySelectorAll<HTMLAnchorElement>('[role="tab"]'));
  const at = tabs.indexOf(event.target as HTMLAnchorElement);
  if (at < 0) return;
  const rtl = getComputedStyle(event.currentTarget).direction === "rtl";
  const forward = rtl ? "ArrowLeft" : "ArrowRight";
  const back = rtl ? "ArrowRight" : "ArrowLeft";
  let next: number | undefined;
  if (event.key === forward) next = (at + 1) % tabs.length;
  else if (event.key === back) next = (at - 1 + tabs.length) % tabs.length;
  else if (event.key === "Home") next = 0;
  else if (event.key === "End") next = tabs.length - 1;
  else if (event.key === " ") {
    event.preventDefault();
    const href = tabs[at]?.getAttribute("href");
    if (href !== null && href !== undefined) navigate(href);
    return;
  }
  if (next === undefined) return;
  event.preventDefault();
  tabs[next]?.focus();
}

export function SettingsTabs(props: { readonly children: ReactNode }) {
  const location = useLocation();
  const navigate = useNavigate();
  const baseId = useId();
  const place = settingsPlace(location.pathname);
  const category = place?.category;
  const title = t("admin.settings.settings.system_settings");
  // The browser's title names the category and page (S-562).
  const before = useRef<string | undefined>(undefined);
  useEffect(() => {
    before.current ??= document.title;
    return () => {
      if (before.current !== undefined) document.title = before.current;
    };
  }, []);
  const pageName = place?.page.label();
  const categoryName = place?.category.label();
  useEffect(() => {
    if (pageName === undefined || categoryName === undefined) return;
    document.title = `${pageName} · ${categoryName} · ${title} · Oculus`;
  }, [pageName, categoryName, title]);
  // On a narrow screen the rows scroll sideways: the chosen tabs are brought into view.
  const rowsRef = useRef<HTMLElement>(null);
  const placeKey = `${place?.category.id ?? ""} ${place?.page.path ?? ""}`;
  useEffect(() => {
    for (const tab of rowsRef.current?.querySelectorAll<HTMLElement>(
      '[role="tab"][aria-selected="true"]',
    ) ?? []) {
      // Not in every test DOM; only the row scrolls, never the page.
      if (typeof tab.scrollIntoView === "function")
        tab.scrollIntoView({ block: "nearest", inline: "nearest" });
    }
  }, [placeKey]);
  const tabId = (id: string) => `${baseId}-tab-${id}`;
  const pageTabId = (path: string) => `${baseId}-page-${path}`;
  const go = (to: string) => {
    void navigate(to);
  };
  return (
    <>
      <nav aria-label={title} ref={rowsRef}>
        <div
          role="tablist"
          aria-label={t("settings.categories")}
          className={styles.tabs}
          onKeyDown={(e) => {
            rowKeys(e, go);
          }}
        >
          {SETTINGS_CATEGORIES.map((c) => {
            const selected = c.id === category?.id;
            const first = c.pages[0]?.path ?? "";
            return (
              <Link
                key={c.id}
                id={tabId(c.id)}
                role="tab"
                aria-selected={selected}
                aria-controls={selected ? `${baseId}-pages` : undefined}
                tabIndex={
                  selected || (category === undefined && c === SETTINGS_CATEGORIES[0]) ? 0 : -1
                }
                className={styles.tab}
                to={`/settings/${first}`}
              >
                {c.label()}
              </Link>
            );
          })}
        </div>
        {category === undefined ? null : (
          <div
            id={`${baseId}-pages`}
            role="tabpanel"
            aria-labelledby={tabId(category.id)}
            className={styles.categoryPanel}
          >
            <div
              role="tablist"
              aria-label={category.label()}
              className={styles.subTabs}
              onKeyDown={(e) => {
                rowKeys(e, go);
              }}
            >
              {category.pages.map((p) => {
                const selected = p === place?.page;
                return (
                  <Link
                    key={p.path}
                    id={pageTabId(p.path)}
                    role="tab"
                    aria-selected={selected}
                    aria-controls={selected ? `${baseId}-page` : undefined}
                    tabIndex={selected ? 0 : -1}
                    className={styles.subTab}
                    to={`/settings/${p.path}`}
                  >
                    {p.label()}
                  </Link>
                );
              })}
            </div>
          </div>
        )}
      </nav>
      <div
        id={`${baseId}-page`}
        {...(place === undefined
          ? {}
          : { role: "tabpanel", "aria-labelledby": pageTabId(place.page.path) })}
        className={styles.settingsPage}
      >
        {props.children}
      </div>
    </>
  );
}
