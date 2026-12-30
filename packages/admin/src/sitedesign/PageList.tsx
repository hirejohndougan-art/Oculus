/**
 * Design › Pages' list (T-205d; John, 2026-12-25), one short list at a time
 * (S-2840): the pages people write, those of them still drafts, and the ones
 * Oculus draws itself (Browse, Search, records), so it is plain what a site
 * consists of. Typing in "Find a page" looks through all of them. Edit opens
 * a page where it is written or arranged; the rest of what can be done with
 * it is under More. A standard page has no Remove; some built-in ones can be
 * hidden, which the pages' draft keeps and publishing makes so. A standard
 * page the site doesn't have yet is offered as the draft it would start as.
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
import { Button, Note } from "../components/ui";
import { t } from "../i18n";
import { Choice, ConfirmPanel, TextInput } from "../records/controls";
import records from "../records/Records.module.css";
import settings from "../settings/Settings.module.css";
import { useCopies } from "./copies";
import { standardName } from "./links";
import { PartPicker } from "./PartPicker";
import { usePartList, useSettled, type ListedPart, type PartQuery } from "./pageLists";
import styles from "./PageList.module.css";
import { WayLink } from "./WayLink";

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
  /** Where it is edited in the page builder; left out until it is saved. */
  readonly builder?: string;
  /** What is wrong with it, if anything. */
  readonly problem?: ReactNode;
}

type PartSort = NonNullable<PartQuery["sort"]>;
/** Which list is shown. */
type Shown = "yours" | "draft" | "built";

interface Row {
  readonly key: string;
  readonly name: string;
  readonly where: string;
  readonly exhibit?: string;
  readonly standard: boolean;
  readonly state?: PageState;
  /** One the site doesn't have: it isn't among the drafts. */
  readonly missing?: true;
  readonly problem?: ReactNode;
  /** Where it is edited, or what makes it. */
  readonly edit?: ReactNode;
  /** Its Copy button, in the row and not under More (S-3180). */
  readonly copy?: ReactNode;
  /** What is under More. */
  readonly more: readonly ReactNode[];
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

/** What a built-in page holds, beside its address: a list the site keeps, or the archive. */
const LISTS: readonly string[] = ["exhibits", "news", "events", "lessons"];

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
  readonly onCreate: () => void;
  readonly onEdit: (id: string) => void;
  readonly onRemove: (page: ListedPage) => void;
  /** Starts a standard page the site lacks, as a draft. */
  readonly onStart: (key: StandardPageKey) => void;
  readonly onHide: (key: HideablePageKey, hide: boolean) => void;
}) {
  const copies = useCopies(props.siteId, "pages");
  const [find, setFind] = useState("");
  const [list, setList] = useState<Shown>("yours");
  const [sort, setSort] = useState<PartSort>("order");
  /** Unless someone chooses: the site's own, or whatever has the words typed. */
  const [chosen, setBelongs] = useState<Belongs>();
  const [exhibit, setExhibit] = useState("");
  /** The row whose More is open. */
  const [open, setOpen] = useState<string>();
  /** The page Delete was pressed on, until it is answered (S-3180). */
  const [asking, setAsking] = useState<ListedPage>();
  // Those that can stand at a standard address: the site's own there, and any made here.
  const pages = [...props.standard, ...props.fresh];
  const settled = useSettled(find.trim());
  const words = find.trim().toLowerCase();
  const belongs = chosen ?? (words === "" ? "site" : "all");
  const wantsAdded = list !== "built" || words !== "";
  const oneExhibit = belongs === "exhibit" && exhibit !== "";
  // The pages someone added, a screenful at a time; the standard ones are few and always read.
  const added = usePartList(
    props.siteId,
    {
      kind: "page",
      added: true,
      ...(settled === "" ? {} : { find: settled }),
      ...(list === "draft" ? { state: "draft" as const } : {}),
      ...(belongs === "site" ? { exhibit: "none" } : oneExhibit ? { exhibit } : {}),
      ...(sort === "order" ? {} : { sort }),
    },
    { enabled: wantsAdded },
  );
  const drafts = usePartList(
    props.siteId,
    { kind: "page", state: "draft", exhibit: "none" },
    { limit: 1 },
  );

  const own = (page: ListedPage, standard: boolean): Row => {
    const settings = (label: string) => (
      <Button
        key="settings"
        variant="secondary"
        isDisabled={props.editing === page.id}
        onPress={() => {
          props.onEdit(page.id);
        }}
      >
        {label}
      </Button>
    );
    return {
      key: page.id,
      name: page.name,
      where:
        page.address === "/" && page.builder !== undefined
          ? t("page_list.where.home")
          : page.address,
      ...(page.exhibit === undefined ? {} : { exhibit: page.exhibit }),
      standard,
      state: page.state,
      problem: page.problem,
      // One not saved yet has only its name and address to edit.
      edit:
        page.builder === undefined ? (
          settings(t("admin.sitedesign.pages_tab.edit"))
        ) : (
          <WayLink to={page.builder} label={t("page_list.edit_name", { name: page.name })}>
            {t("admin.sitedesign.pages_tab.edit")}
          </WayLink>
        ),
      // One that is saved; a standard page is only what it is at its own address (T-207n).
      ...(standard || page.version === 0 ? {} : { copy: copies.button(page) }),
      more: [
        ...(page.builder === undefined ? [] : [settings(t("page_list.settings"))]),
        ...(page.removable
          ? [
              <Button
                key="remove"
                variant="secondary"
                onPress={() => {
                  setAsking(page);
                }}
              >
                {t(page.address === "/" ? "page_list.home_back" : "page_list.delete")}
              </Button>,
            ]
          : []),
      ],
    };
  };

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
        where: page.address,
        standard: true,
        missing: true,
        more: [],
        edit: (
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
    const parts = isArrangedPageKey(key)
      ? `/sites/${props.siteId}/design/pages/${key}/parts`
      : undefined;
    return {
      key,
      name,
      where:
        page?.kind === "built_in"
          ? t(LISTS.includes(key) ? "page_list.where.lists" : "page_list.where.archive", {
              address: page.address,
              name: name.toLocaleLowerCase(),
            })
          : t(`page_list.where.${key}`),
      standard: true,
      state: isHidden ? "hidden" : "live",
      ...(parts === undefined
        ? {}
        : {
            edit: (
              <WayLink to={parts} label={t("page_list.edit_name", { name })}>
                {t("admin.sitedesign.pages_tab.edit")}
              </WayLink>
            ),
          }),
      more: [
        // Its parts can be put in another order (T-205f).
        ...(parts === undefined
          ? []
          : [
              <WayLink key="parts" to={parts}>
                {t("page_parts.arrange", { name })}
              </WayLink>,
            ]),
        ...(hides === undefined
          ? []
          : [
              <Button
                key="hide"
                variant="secondary"
                aria-label={t(isHidden ? "page_list.show_name" : "page_list.hide_name", { name })}
                onPress={() => {
                  props.onHide(hides, !isHidden);
                }}
              >
                {t(isHidden ? "page_list.show" : "page_list.hide")}
              </Button>,
            ]),
      ],
    };
  };

  const rows = STANDARD_PAGES.map((p) => row(p.key));
  const says = (r: Row): boolean => `${r.name} ${r.where}`.toLowerCase().includes(words);
  // Those someone writes, whether or not the site has them yet; Oculus draws the others.
  const written = (r: Row) => r.missing === true || used.has(r.key);
  const ours = belongs === "exhibit" ? [] : rows.filter(written);
  const addedRows = !wantsAdded
    ? []
    : [
        ...added.parts.flatMap((p) => {
          const page = props.listed(p);
          return page === undefined || used.has(page.id) ? [] : [own(page, false)];
        }),
        ...pages.filter((p) => !used.has(p.id) && !oneExhibit).map((p) => own(p, false)),
      ].filter(says);
  const yours = [
    ...ours.filter((r) => r.missing !== true && says(r)),
    ...addedRows,
    ...ours.filter((r) => r.missing === true && says(r)),
  ];
  const built = belongs === "exhibit" ? [] : rows.filter((r) => !written(r) && says(r));
  const shown =
    list === "draft"
      ? yours.filter((r) => r.state === "draft")
      : list === "yours"
        ? [...yours, ...(words === "" ? [] : built)]
        : [...built, ...(words === "" ? [] : yours)];

  return (
    <>
      {copies.said}
      <div className={styles.top}>
        <div className={styles.find}>
          <TextInput label={t("page_list.find")} value={find} onChange={setFind} />
        </div>
        <div className={styles.chips} role="group" aria-label={t("page_list.filter")}>
          {(["yours", "draft", "built"] as const).map((id) => (
            <button
              key={id}
              type="button"
              className={styles.chip}
              aria-pressed={list === id}
              onClick={() => {
                setList(id);
              }}
            >
              {t(`page_list.list.${id}`, { count: drafts.total })}
            </button>
          ))}
        </div>
        <Button variant="primary" onPress={props.onCreate}>
          {t("page_list.create")}
        </Button>
      </div>
      <details>
        <summary>{t("page_list.sorting")}</summary>
        <div className={`${settings.row} ${styles.sorting}`}>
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
      </details>
      {added.error === null ? null : (
        <Note tone="amber" alert>
          {problemText(added.error)}
        </Note>
      )}
      <section aria-label={t(`page_list.list.${list}`, { count: drafts.total })}>
        {list === "built" ? (
          <p className={`${records.meta} ${styles.note}`}>{t("page_list.note.built")}</p>
        ) : null}
        {shown.length === 0 ? (
          <p role="status">
            {t(
              !added.loaded && wantsAdded
                ? "common.loading"
                : words === "" && list === "draft"
                  ? "page_list.no_drafts"
                  : "page_list.none",
            )}
          </p>
        ) : (
          <ul className={styles.list}>
            {shown.map((r) => (
              <li key={r.key}>
                <div
                  className={styles.row}
                  role="group"
                  aria-label={t("admin.sitedesign.pages_tab.page_name", { name: r.name })}
                >
                  <div className={styles.name}>
                    <strong>{r.name}</strong>
                    <div>
                      {r.exhibit === undefined
                        ? r.where
                        : t("page_list.in_exhibit", { where: r.where, exhibit: r.exhibit })}
                    </div>
                  </div>
                  {r.state === undefined ? (
                    <span className={`${records.pill} ${records.gray}`}>
                      {t("page_list.state.missing")}
                    </span>
                  ) : (
                    <span className={`${records.pill} ${STATE_PILLS[r.state]}`}>
                      {t(`page_list.state.${r.state}`)}
                    </span>
                  )}
                  <div className={styles.buttons}>
                    {r.edit}
                    {r.copy}
                    {r.more.length === 0 ? null : (
                      <Button
                        variant="secondary"
                        aria-label={t("page_list.more_name", { name: r.name })}
                        expanded={open === r.key}
                        onPress={() => {
                          setOpen(open === r.key ? undefined : r.key);
                        }}
                      >
                        {t("page_list.more")}
                      </Button>
                    )}
                  </div>
                  {open === r.key ? <div className={styles.more}>{r.more}</div> : null}
                  {asking?.id !== r.key ? null : (
                    <div className={styles.ask}>
                      <ConfirmPanel
                        isOpen
                        danger
                        title={t("page_list.delete_sure", { name: r.name })}
                        confirmLabel={t("page_list.delete_yes")}
                        onConfirm={() => {
                          setAsking(undefined);
                          props.onRemove(asking);
                        }}
                        onCancel={() => {
                          setAsking(undefined);
                        }}
                      >
                        <p>
                          {t(
                            // One with nowhere to write it yet was never saved.
                            asking.builder === undefined
                              ? "exhibit.pages.never_saved"
                              : asking.address === "/"
                                ? "page_list.delete_home"
                                : "page_list.delete_says",
                            { name: r.name },
                          )}
                        </p>
                      </ConfirmPanel>
                    </div>
                  )}
                  {r.problem}
                </div>
              </li>
            ))}
          </ul>
        )}
        {wantsAdded ? <ShowMore list={added} /> : null}
      </section>
    </>
  );
}
