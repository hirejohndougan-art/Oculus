/**
 * Settings as tabs across the top (S-3080, John, 2026-12-28; in place of
 * T-204h's list beside the page): a row with one tab per group, from the
 * person's own account to the system, and under it a row with the pages of the
 * group that is open. A group's tab opens its first page. Only what the person
 * may open is there: the frame says which pages those are. Each page has its
 * own address, so these are links in a navigation, as the areas' tabs are.
 */
import { useQuery } from "@tanstack/react-query";
import { Link, useLocation } from "react-router";
import { api } from "../api";
import { useTabInSight } from "../frame/useTabInSight";
import type { NavEntry } from "../frame/SidebarNav";
import { t } from "../i18n";
import styles from "./Settings.module.css";
import { SETTINGS_CATEGORIES, settingsPlace } from "./settingsPages";

/** As much of the updates' answer as says whether one is ready (S-3640). */
interface UpdateReady {
  readonly gitUpdates?: { readonly state: string } | null;
  readonly github?: { readonly available?: unknown } | null;
}

function isReady(update: UpdateReady | undefined): boolean {
  return update?.gitUpdates?.state === "held" || update?.github?.available != null;
}

interface Group {
  readonly id: string;
  readonly label: string;
  readonly links: readonly {
    readonly to: string;
    readonly label: string;
    readonly here?: boolean;
    readonly holds?: readonly string[];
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
    // First, so a phone shows it without sliding the row (John, 2027-01-01).
    { id: "updates", label: t("admin.settings.settings.updates"), links: system("updates") },
    { id: "account", label: t("settings.category.account"), links: props.account },
    {
      id: "people",
      label: t("settings.category.people"),
      links: [...props.people, ...system("people")],
    },
    { id: "site", label: t("settings.category.this_site"), links: props.site },
    ...SETTINGS_CATEGORIES.filter((c) => c.id !== "people" && c.id !== "updates").map((c) => ({
      id: c.id,
      label: c.label(),
      links: system(c.id),
    })),
  ];
  const groups = all.filter((group) => group.links.length > 0);
  /** The page open, or one under it (a person's under People). */
  const isHere = (link: Group["links"][number]) =>
    link.here ??
    (pathname === link.to ||
      pathname.startsWith(`${link.to}/`) ||
      (link.holds?.includes(pathname) ?? false));
  const open = groups.find((group) => group.links.some((link) => isHere(link)));
  // On a narrow screen each row slides sideways, with the open tab in sight.
  const drawn = `${pathname} ${groups.map((group) => group.links.length).join()}`;
  const groupRow = useTabInSight<HTMLUListElement>(drawn);
  const pageRow = useTabInSight<HTMLUListElement>(drawn);
  const update = useQuery({
    queryKey: ["system", "update", "ready"],
    queryFn: () => api<UpdateReady>("/api/system/update", { background: true }),
    // The Updates page asks for itself.
    enabled: props.systemAdmin && place?.category.id !== "updates",
    staleTime: 60_000,
    retry: false,
  });
  const ready = props.systemAdmin && isReady(update.data);
  /** One page under its own name needs no second row (Updates). */
  const alone = open?.links.length === 1 && open.links[0]?.label === open.label;
  return (
    <nav className={styles.settingsNav} aria-label={t("settings.list")}>
      <ul ref={groupRow} className={styles.groupTabs} data-groups="">
        {groups.map((group) => (
          <li key={group.id}>
            <Link
              className={styles.groupTab}
              to={group.links[0]?.to ?? "/settings"}
              {...(group === open ? { "aria-current": "true" as const } : {})}
            >
              {group.label}
              {group.id === "updates" && ready ? (
                <>
                  {" "}
                  <span className={styles.readyDot} aria-hidden="true" />
                  <span className="visually-hidden">{t("settings.update_ready")}</span>
                </>
              ) : null}
            </Link>
          </li>
        ))}
      </ul>
      {open === undefined || alone ? null : (
        <ul ref={pageRow} className={styles.pageTabs} aria-label={open.label} data-pages="">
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
