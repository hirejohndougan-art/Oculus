/**
 * Design › Pages' list (T-205d; John, 2026-12-25): every page the site has,
 * the standard ones first. Those Oculus draws itself (Browse, Search,
 * records) are listed too, so it is plain what a site consists of. A
 * standard page has no Remove; some can be hidden, which the pages' draft
 * keeps and publishing makes so. One of the site's own standard pages it
 * doesn't have yet is offered as the draft it would start as.
 *
 * The pages someone added are the server's list, a screenful at a time
 * (T-208c): it finds, filters and sorts them, so the list is as quick with
 * ten thousand pages as with ten. What is edited, added or taken off here
 * and not saved yet is shown over it.
 */
import { useState, type ReactNode } from "react";
import {
  STANDARD_PAGES,
  isHideablePageKey,
  type HideablePageKey,
  type StandardPageKey,
} from "@oculus/core/standard-page-list";
import { isArrangedPageKey } from "@oculus/core/page-part-list";
import { problemText } from "../api";
import { Button, Note, TextLink } from "../components/ui";
import { t } from "../i18n";
import { Choice, TextInput } from "../records/controls";
import records from "../records/Records.module.css";
import settings from "../settings/Settings.module.css";
import { useCopies } from "./copies";
import { standardName } from "./links";
import { PartPicker } from "./PartPicker";
import { usePartList, useSettled, type ListedPart, type PartQuery } from "./pageLists";
import styles from "./SiteDesign.module.css";

export type PageState = "live" | "draft" | "unpublished" | "hidden";

/** One of the site's own pages as the list shows it. */
export interface ListedPage {
  readonly id: string;
  readonly name: string;
  readonly address: string;
  readonly state: PageState;
  readonly removable: boolean;
  /** Its version as listed (0: not listed with one). */
  readonly version: number;
  /** The exhibit it belongs to, by name. */
  readonly exhibit?: string;
  /** Under its name: where to open it in the page builder. */
  readonly link?: ReactNode;
  /** What is wrong with it, if anything. */
  readonly problem?: ReactNode;
}

type PartSort = NonNullable<PartQuery["sort"]>;
type Filter = "all" | "standard" | "own" | "hidden" | "draft";

interface Row {
  readonly key: string;
  readonly name: string;
  readonly where: string;
  readonly exhibit?: string;
  readonly standard: boolean;
  readonly state?: PageState;
  readonly link?: ReactNode;
  readonly problem?: ReactNode;
  readonly buttons: ReactNode;
}

const STATE_PILLS: Readonly<Record<PageState, string>> = {
  live: records.green,
  draft: records.amber,
  unpublished: records.amber,
  hidden: records.gray,
};

/** "Show more" under a list, saying how much of it is shown; nothing once it all is. */
export function ShowMore(props: {
  readonly list: Pick<
    ReturnType<typeof usePartList>,
    "total" | "more" | "loadingMore" | "showMore"
  > & { readonly parts: readonly unknown[] };
}) {
  const { parts, total, more, loadingMore, showMore } = props.list;
  if (!more) return null;
  return (
    <div className={settings.row}>
      <p role="status" className={records.meta}>
        {t("page_list.shown_of", { shown: parts.length, total })}
      </p>
      <Button variant="secondary" isDisabled={loadingMore} onPress={showMore}>
        {t("page_list.show_more")}
      </Button>
    </div>
  );
}

/** What the pages listed belong to. */
type Belongs = "all" | "site" | "exhibit";

export function PageList(props: {
  readonly siteId: string;
  /** The site's own pages at standard addresses. */
  readonly standard: readonly ListedPage[];
  /** Pages made on this screen and not saved yet. */
  readonly fresh: readonly ListedPage[];
  /** One the server lists as it is to be shown here; undefined when it is being taken off. */
  readonly listed: (part: ListedPart) => ListedPage | undefined;
  readonly hidden: readonly HideablePageKey[];
  readonly editing: string | undefined;
  readonly onEdit: (id: string) => void;
  readonly onRemove: (page: ListedPage) => void;
  /** Starts a standard page the site lacks, as a draft. */
  readonly onStart: (key: StandardPageKey) => void;
  readonly onHide: (key: HideablePageKey, hide: boolean) => void;
}) {
  const copies = useCopies(props.siteId, "pages");
  const [find, setFind] = useState("");
  const [filter, setFilter] = useState<Filter>("all");
  const [sort, setSort] = useState<PartSort>("order");
  const [belongs, setBelongs] = useState<Belongs>("all");
  const [exhibit, setExhibit] = useState("");
  // Those that can stand at a standard address: the site's own there, and any made here.
  const pages = [...props.standard, ...props.fresh];
  const settled = useSettled(find.trim());
  const wantsAdded = filter === "all" || filter === "own" || filter === "draft";
  const oneExhibit = belongs === "exhibit" && exhibit !== "";
  // The pages someone added, a screenful at a time; the standard ones are few and always read.
  const added = usePartList(
    props.siteId,
    {
      kind: "page",
      added: true,
      ...(settled === "" ? {} : { find: settled }),
      ...(filter === "draft" ? { state: "draft" as const } : {}),
      ...(belongs === "site" ? { exhibit: "none" } : oneExhibit ? { exhibit } : {}),
      ...(sort === "order" ? {} : { sort }),
    },
    { enabled: wantsAdded },
  );

  const own = (page: ListedPage, standard: boolean): Row => ({
    key: page.id,
    name: page.name,
    where: standard
      ? t("admin.sitedesign.pages_tab.standard_at", { address: page.address })
      : page.address,
    ...(page.exhibit === undefined ? {} : { exhibit: page.exhibit }),
    standard,
    state: page.state,
    link: page.link,
    problem: page.problem,
    buttons: (
      <>
        <Button
          variant="secondary"
          isDisabled={props.editing === page.id}
          onPress={() => {
            props.onEdit(page.id);
          }}
        >
          {t("admin.sitedesign.pages_tab.edit")}
        </Button>
        {/* One that is saved; a standard page is only what it is at its own address (T-207n). */}
        {standard || page.version === 0 ? null : copies.button(page)}
        {page.removable ? (
          <Button
            variant="secondary"
            onPress={() => {
              props.onRemove(page);
            }}
          >
            {t(page.address === "/" ? "page_list.home_back" : "admin.sitedesign.pages_tab.remove")}
          </Button>
        ) : null}
      </>
    ),
  });

  const used = new Set<string>();
  const row = (key: StandardPageKey): Row => {
    const page = STANDARD_PAGES.find((p) => p.key === key);
    const name = standardName(key);
    const mine = pages.find((p) => p.address === page?.address);
    // The site's own page at a standard address, or its own Home in place of Oculus's.
    if (mine !== undefined && (page?.kind === "own" || key === "home")) {
      used.add(mine.id);
      return own(mine, true);
    }
    if (page?.kind === "own") {
      return {
        key,
        name,
        where: t("admin.sitedesign.pages_tab.standard_at", { address: page.address }),
        standard: true,
        state: "draft",
        buttons: (
          <Button
            variant="secondary"
            aria-label={t("page_list.start_name", { name })}
            onPress={() => {
              props.onStart(key);
            }}
          >
            {t("page_list.start")}
          </Button>
        ),
      };
    }
    const hides = isHideablePageKey(key) ? key : undefined;
    const isHidden = hides !== undefined && props.hidden.includes(hides);
    return {
      key,
      name,
      where: page?.address === "" ? t(`page_list.where.${key}`) : (page?.address ?? ""),
      standard: true,
      state: isHidden ? "hidden" : "live",
      // Its parts can be put in another order (T-205f).
      ...(isArrangedPageKey(key)
        ? {
            link: (
              <TextLink href={`/sites/${props.siteId}/design/pages/${key}/parts`}>
                {t("page_parts.arrange", { name })}
              </TextLink>
            ),
          }
        : {}),
      buttons:
        hides === undefined ? null : (
          <Button
            variant="secondary"
            aria-label={t(isHidden ? "page_list.show_name" : "page_list.hide_name", { name })}
            onPress={() => {
              props.onHide(hides, !isHidden);
            }}
          >
            {t(isHidden ? "page_list.show" : "page_list.hide")}
          </Button>
        ),
    };
  };

  const kept = STANDARD_PAGES.filter(
    (p) => (p.kind === "own" || p.kind === "built_in") && !isHideablePageKey(p.key),
  );
  const groups: { readonly key: string; readonly rows: readonly Row[] }[] = [
    { key: "standard", rows: kept.map((p) => row(p.key)) },
    {
      key: "hideable",
      rows: STANDARD_PAGES.filter((p) => isHideablePageKey(p.key)).map((p) => row(p.key)),
    },
    {
      key: "record",
      rows: STANDARD_PAGES.filter((p) => p.kind === "record").map((p) => row(p.key)),
    },
    {
      key: "system",
      rows: STANDARD_PAGES.filter((p) => p.kind === "system").map((p) => row(p.key)),
    },
  ];

  const words = find.trim().toLowerCase();
  const says = (r: Row): boolean => `${r.name} ${r.where}`.toLowerCase().includes(words);
  const fits = (r: Row): boolean =>
    says(r) &&
    // Browse and the rest belong to the site, never to an exhibit.
    belongs !== "exhibit" &&
    (filter === "all" ||
      filter === "standard" ||
      (filter === "hidden" && r.state === "hidden") ||
      (filter === "draft" && r.state === "draft"));
  const mine: Row[] = wantsAdded
    ? [
        ...added.parts.flatMap((p) => {
          const page = props.listed(p);
          return page === undefined ? [] : [own(page, false)];
        }),
        ...pages
          .filter((p) => !used.has(p.id))
          .map((p) => own(p, false))
          .filter((r) => says(r) && !oneExhibit && (filter !== "draft" || r.state === "draft")),
      ]
    : [];
  const shown = [
    ...groups.map((g) => ({ ...g, rows: g.rows.filter(fits) })).filter((g) => g.rows.length > 0),
    ...(mine.length > 0 || (added.loaded && words === "" && filter === "all" && belongs === "all")
      ? [{ key: "own", rows: mine }]
      : []),
  ];

  return (
    <>
      {copies.said}
      <div className={settings.row}>
        <TextInput label={t("page_list.find")} value={find} onChange={setFind} />
        <Choice
          label={t("page_list.filter")}
          value={filter}
          options={(["all", "standard", "own", "hidden", "draft"] as const).map((id) => ({
            id,
            label: t(`page_list.filter.${id}`),
          }))}
          onChange={(value) => {
            setFilter(value as Filter);
          }}
        />
        <Choice
          label={t("page_list.belongs")}
          value={belongs}
          options={(["all", "site", "exhibit"] as const).map((id) => ({
            id,
            label: t(`page_list.belongs.${id}`),
          }))}
          onChange={(value) => {
            setBelongs(value as Belongs);
          }}
        />
        {belongs === "exhibit" ? (
          <PartPicker
            siteId={props.siteId}
            kind="exhibit"
            label={t("page_list.which_exhibit")}
            value={exhibit}
            onChange={setExhibit}
          />
        ) : null}
        <Choice
          label={t("page_list.sort")}
          value={sort}
          options={(["order", "name", "address", "changed"] as const).map((id) => ({
            id,
            label: t(`page_list.sort.${id}`),
          }))}
          onChange={(value) => {
            setSort(value as PartSort);
          }}
        />
      </div>
      {added.error === null ? null : (
        <Note tone="amber" alert>
          {problemText(added.error)}
        </Note>
      )}
      {shown.length === 0 ? (
        <p role="status">{t(added.loaded || !wantsAdded ? "page_list.none" : "common.loading")}</p>
      ) : null}
      {shown.map((g) => (
        <section key={g.key} className={styles.legal} aria-labelledby={`pages-${g.key}`}>
          <h3 id={`pages-${g.key}`} className={records.sectionTitle}>
            {t(`page_list.group.${g.key}`)}
          </h3>
          <p className={records.meta}>
            {g.key === "own" && g.rows.length === 0
              ? t("page_list.none_added")
              : t(`page_list.note.${g.key}`)}
          </p>
          {g.rows.length === 0 ? null : (
            <ul className={styles.menuList}>
              {g.rows.map((r) => (
                <li key={r.key}>
                  <div
                    className={styles.pageRow}
                    role="group"
                    aria-label={t("admin.sitedesign.pages_tab.page_name", { name: r.name })}
                  >
                    <span className={styles.pageName}>
                      <strong>{r.name}</strong>{" "}
                      <span className={`${records.meta} ${styles.pageWhere}`}>
                        {r.exhibit === undefined
                          ? r.where
                          : t("page_list.in_exhibit", { where: r.where, exhibit: r.exhibit })}
                      </span>
                      {r.link === undefined ? null : <> {r.link}</>}
                    </span>
                    {r.state === undefined ? null : (
                      <span className={`${records.pill} ${STATE_PILLS[r.state]}`}>
                        {t(`page_list.state.${r.state}`)}
                      </span>
                    )}
                    <div className={settings.row}>{r.buttons}</div>
                    {r.problem}
                  </div>
                </li>
              ))}
            </ul>
          )}
          {g.key === "own" ? <ShowMore list={added} /> : null}
        </section>
      ))}
    </>
  );
}
