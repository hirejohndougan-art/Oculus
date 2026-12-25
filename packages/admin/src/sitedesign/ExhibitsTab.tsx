/**
 * Design › Exhibits (T-088i2, D-175): the site's exhibits, each a cover page
 * and the site's pages it leads through, in order, with an optional summary
 * and the days it is on view (the mockup's Exhibits screen: name, items,
 * dates). The exhibits are part of the pages document, so they are saved
 * with the pages as they were read (`PUT /api/sites/:id/design/pages`,
 * D-149) and published with the rest of the design. The pages themselves
 * are made on the Pages tab; this tab never changes them.
 *
 * The server checks everything (core's `validateSitePages`): a page named
 * that the site doesn't have, a page in two exhibits, a day that isn't
 * real; its reasons are shown by the exhibit they are about.
 */
import { useState, type SubmitEvent } from "react";
import { useMutation, useQueryClient } from "@tanstack/react-query";
import { api, problemText } from "../api";
import { Button, Note } from "../components/ui";
import { Choice, TextInput } from "../records/controls";
import records from "../records/Records.module.css";
import { Problems } from "../settings/Settings";
import settings from "../settings/Settings.module.css";
import styles from "./SiteDesign.module.css";
import { reasonsAt } from "./links";
import { useSitePages } from "./PagesTab";
import {
  MAX_PAGE_TITLE,
  type PagesDraftView,
  type SiteDesignDraft,
  type SitePage,
  type SitePages,
} from "./types";
import { t } from "../i18n";

/** Core's limits (site-pages.ts). */
export const MAX_EXHIBITS = 20;
export const MAX_EXHIBIT_PAGES = 30;
export const MAX_EXHIBIT_SUMMARY = 1000;

/** An exhibit as core keeps it (D-175). */
export interface Exhibit {
  readonly id: string;
  readonly title: string;
  readonly coverPageId: string;
  readonly pageIds: readonly string[];
  readonly summary?: string;
  readonly opensOn?: string;
  readonly closesOn?: string;
}

/** One exhibit as edited: every text as typed. */
interface ExhibitRow {
  readonly id: string;
  readonly title: string;
  readonly coverPageId: string;
  readonly pageIds: readonly string[];
  readonly summary: string;
  readonly opensOn: string;
  readonly closesOn: string;
}

function rowOf(value: unknown): ExhibitRow | undefined {
  if (typeof value !== "object" || value === null) return undefined;
  const e = value as Partial<Record<keyof Exhibit, unknown>>;
  if (typeof e.id !== "string") return undefined;
  const text = (v: unknown) => (typeof v === "string" ? v : "");
  return {
    id: e.id,
    title: text(e.title),
    coverPageId: text(e.coverPageId),
    pageIds: Array.isArray(e.pageIds)
      ? e.pageIds.filter((p): p is string => typeof p === "string")
      : [],
    summary: text(e.summary),
    opensOn: text(e.opensOn),
    closesOn: text(e.closesOn),
  };
}

/** Only what is filled in; the server checks the rest. */
export function exhibitOf(row: ExhibitRow): Exhibit {
  const optional = (key: "summary" | "opensOn" | "closesOn") =>
    row[key].trim() === "" ? {} : { [key]: key === "summary" ? row[key] : row[key].trim() };
  return {
    id: row.id,
    title: row.title,
    coverPageId: row.coverPageId,
    pageIds: row.pageIds,
    ...optional("summary"),
    ...optional("opensOn"),
    ...optional("closesOn"),
  };
}

function designDraftKey(siteId: string) {
  return ["site", siteId, "design"] as const;
}

function move<T>(list: readonly T[], index: number, by: -1 | 1): readonly T[] {
  const a = list[index];
  const b = list[index + by];
  if (a === undefined || b === undefined) return list;
  const copy = [...list];
  copy[index] = b;
  copy[index + by] = a;
  return copy;
}

export function ExhibitsTab(props: {
  readonly siteId: string;
  readonly draft: PagesDraftView | null;
}) {
  const live = useSitePages(props.siteId);
  if (props.draft === null && live.data === undefined) {
    return live.error === null ? (
      <p role="status">{t("admin.sitedesign.exhibits_tab.loading")}</p>
    ) : (
      <Note tone="amber" alert>
        {problemText(live.error)}
      </Note>
    );
  }
  const start = props.draft?.pages ?? live.data?.pages ?? { pages: [] };
  return <ExhibitsForm siteId={props.siteId} draft={props.draft} start={start} />;
}

function ExhibitsForm(props: {
  readonly siteId: string;
  readonly draft: PagesDraftView | null;
  readonly start: SitePages;
}) {
  const { siteId, draft } = props;
  const queries = useQueryClient();
  const pages: readonly SitePage[] = props.start.pages;
  const [exhibits, setExhibits] = useState<readonly ExhibitRow[]>(() =>
    (props.start.exhibits ?? []).flatMap((e) => {
      const row = rowOf(e);
      return row === undefined ? [] : [row];
    }),
  );
  const [editing, setEditing] = useState<string>();
  const [adding, setAdding] = useState("");
  const [saved, setSaved] = useState(false);
  const save = useMutation({
    mutationFn: async (body: SitePages) => {
      const reply = await api<{ pages: PagesDraftView }>(
        `/api/sites/${encodeURIComponent(siteId)}/design/pages`,
        {
          method: "PUT",
          body,
          ...(draft === null ? { ifNoneMatch: true } : { ifMatch: draft.version }),
        },
      );
      queries.setQueryData<{ draft: SiteDesignDraft }>(designDraftKey(siteId), (old) => ({
        draft: { theme: null, ...old?.draft, pages: reply.pages },
      }));
      return reply.pages;
    },
  });

  const pageName = (id: string) => {
    const page = pages.find((p) => p.id === id);
    return page === undefined
      ? t("admin.sitedesign.exhibits_tab.a_page_that_is_gone")
      : `${page.title} (${page.address})`;
  };
  const pageChoices = pages.map((p) => ({ id: p.id, label: `${p.title} (${p.address})` }));

  function change(id: string, update: (row: ExhibitRow) => ExhibitRow) {
    setSaved(false);
    setExhibits((old) => old.map((e) => (e.id === id ? update(e) : e)));
  }

  function submit(event: SubmitEvent) {
    event.preventDefault();
    setSaved(false);
    // The pages, global blocks and hidden pages go back exactly as they were read: this tab doesn't edit them.
    save.mutate(
      { ...props.start, pages, exhibits: exhibits.map(exhibitOf) },
      {
        onSuccess: () => {
          setSaved(true);
        },
      },
    );
  }

  const exhibit = exhibits.find((e) => e.id === editing);
  const index = exhibits.findIndex((e) => e.id === editing);
  const at = (...rest: (string | number)[]) =>
    reasonsAt(save.error, ["pages", "exhibits", index, ...rest]);
  const name = (e: ExhibitRow) =>
    e.title.trim() === "" ? t("admin.sitedesign.exhibits_tab.a_new_exhibit") : e.title;

  return (
    <form className={records.panel} aria-labelledby="exhibits-title" onSubmit={submit}>
      <h2 id="exhibits-title" className={records.sectionTitle}>
        {t("admin.sitedesign.exhibits_tab.exhibits")}
      </h2>
      <p className={records.meta}>{t("admin.sitedesign.exhibits_tab.an_exhibit_tells_a_story")}</p>
      {pages.length === 0 ? (
        <Note tone="blue">{t("admin.sitedesign.exhibits_tab.this_site_has_no_pages")}</Note>
      ) : null}
      {exhibits.length === 0 ? (
        <p className={records.meta}>
          {t("admin.sitedesign.exhibits_tab.this_site_has_no_exhibits")}
        </p>
      ) : null}
      {exhibits.length === 0 ? null : (
        <div className={records.tableWrap}>
          <table className={records.table}>
            <caption>{t("admin.sitedesign.exhibits_tab.the_site_s_exhibits")}</caption>
            <thead>
              <tr>
                <th scope="col">{t("admin.sitedesign.exhibits_tab.exhibit")}</th>
                <th scope="col">{t("admin.sitedesign.exhibits_tab.pages")}</th>
                <th scope="col">{t("admin.sitedesign.exhibits_tab.on_view")}</th>
                <th scope="col">{t("admin.sitedesign.exhibits_tab.actions")}</th>
              </tr>
            </thead>
            <tbody>
              {exhibits.map((e, i) => {
                const problems = reasonsAt(save.error, ["pages", "exhibits", i]);
                return (
                  <tr key={e.id}>
                    <td>
                      <strong>{name(e)}</strong>
                      {problems.length > 0 && editing !== e.id ? (
                        <Note tone="amber">
                          {t("admin.sitedesign.exhibits_tab.this_exhibit_needs_fixing_choose")}
                        </Note>
                      ) : null}
                    </td>
                    <td>{String(e.pageIds.length + (e.coverPageId === "" ? 0 : 1))}</td>
                    <td>
                      {e.opensOn === "" && e.closesOn === ""
                        ? t("admin.sitedesign.exhibits_tab.no_days_set")
                        : t("admin.sitedesign.exhibits_tab.what_to_what2", {
                            what: e.opensOn === "" ? "…" : e.opensOn,
                            what2: e.closesOn === "" ? "…" : e.closesOn,
                          })}
                    </td>
                    <td>
                      <div className={settings.row}>
                        <Button
                          variant="secondary"
                          isDisabled={editing === e.id}
                          onPress={() => {
                            setEditing(e.id);
                          }}
                        >
                          {t("admin.sitedesign.exhibits_tab.edit_name", { name: name(e) })}
                        </Button>
                        <Button
                          variant="secondary"
                          onPress={() => {
                            setSaved(false);
                            setExhibits((old) => old.filter((x) => x.id !== e.id));
                            if (editing === e.id) setEditing(undefined);
                          }}
                        >
                          {t("admin.sitedesign.exhibits_tab.remove_name", { name: name(e) })}
                        </Button>
                      </div>
                    </td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>
      )}
      <Button
        variant="secondary"
        isDisabled={exhibits.length >= MAX_EXHIBITS || pages.length === 0}
        onPress={() => {
          const id = crypto.randomUUID();
          setSaved(false);
          setExhibits((old) => [
            ...old,
            {
              id,
              title: "",
              coverPageId: pages[0]?.id ?? "",
              pageIds: [],
              summary: "",
              opensOn: "",
              closesOn: "",
            },
          ]);
          setEditing(id);
        }}
      >
        {t("admin.sitedesign.exhibits_tab.add_an_exhibit")}
      </Button>
      {exhibit === undefined ? null : (
        <fieldset className={styles.menu}>
          <legend className={records.sectionTitle}>{name(exhibit)}</legend>
          <TextInput
            label={t("admin.sitedesign.exhibits_tab.title")}
            value={exhibit.title}
            maxLength={MAX_PAGE_TITLE}
            isRequired
            errors={at("title")}
            onChange={(title) => {
              change(exhibit.id, (e) => ({ ...e, title }));
            }}
          />
          <Choice
            label={t("admin.sitedesign.exhibits_tab.cover_page")}
            help={t("admin.sitedesign.exhibits_tab.the_page_the_exhibit_opens")}
            value={exhibit.coverPageId}
            options={pageChoices}
            errors={at("coverPageId")}
            onChange={(coverPageId) => {
              change(exhibit.id, (e) => ({
                ...e,
                coverPageId,
                pageIds: e.pageIds.filter((p) => p !== coverPageId),
              }));
            }}
          />
          <p className={records.meta}>
            {t("admin.sitedesign.exhibits_tab.its_pages_in_the_order")}
          </p>
          {exhibit.pageIds.length === 0 ? (
            <p className={records.meta}>{t("admin.sitedesign.exhibits_tab.no_pages_yet")}</p>
          ) : null}
          <ol className={styles.menuList}>
            {exhibit.pageIds.map((pageId, n) => (
              <li
                key={pageId}
                className={styles.menuRow}
                role="group"
                aria-label={t("admin.sitedesign.exhibits_tab.exhibit_page_n_page_id", {
                  n: n + 1,
                  pageId: pageName(pageId),
                })}
              >
                <span>{pageName(pageId)}</span>
                {at("pageIds", n).map((reason) => (
                  <Note key={reason} tone="amber">
                    {reason}
                  </Note>
                ))}
                <div className={settings.row}>
                  <Button
                    variant="secondary"
                    isDisabled={n === 0}
                    onPress={() => {
                      change(exhibit.id, (e) => ({ ...e, pageIds: move(e.pageIds, n, -1) }));
                    }}
                  >
                    {t("admin.sitedesign.exhibits_tab.move_up")}
                  </Button>
                  <Button
                    variant="secondary"
                    isDisabled={n === exhibit.pageIds.length - 1}
                    onPress={() => {
                      change(exhibit.id, (e) => ({ ...e, pageIds: move(e.pageIds, n, 1) }));
                    }}
                  >
                    {t("admin.sitedesign.exhibits_tab.move_down")}
                  </Button>
                  <Button
                    variant="secondary"
                    onPress={() => {
                      change(exhibit.id, (e) => ({
                        ...e,
                        pageIds: e.pageIds.filter((p) => p !== pageId),
                      }));
                    }}
                  >
                    {t("admin.sitedesign.exhibits_tab.take_out")}
                  </Button>
                </div>
              </li>
            ))}
          </ol>
          {at("pageIds").length > 0 && exhibit.pageIds.length === 0
            ? at("pageIds").map((reason) => (
                <Note key={reason} tone="amber">
                  {reason}
                </Note>
              ))
            : null}
          <div className={settings.row}>
            <Choice
              label={t("admin.sitedesign.exhibits_tab.a_page_to_add")}
              value={adding}
              options={[
                { id: "", label: t("admin.sitedesign.exhibits_tab.choose_a_page") },
                ...pageChoices.filter(
                  (c) => c.id !== exhibit.coverPageId && !exhibit.pageIds.includes(c.id),
                ),
              ]}
              onChange={setAdding}
            />
            <Button
              variant="secondary"
              isDisabled={adding === "" || exhibit.pageIds.length >= MAX_EXHIBIT_PAGES}
              onPress={() => {
                const pageId = adding;
                change(exhibit.id, (e) =>
                  e.pageIds.includes(pageId) || pageId === e.coverPageId
                    ? e
                    : { ...e, pageIds: [...e.pageIds, pageId] },
                );
                setAdding("");
              }}
            >
              {t("admin.sitedesign.exhibits_tab.add_the_page")}
            </Button>
          </div>
          <TextInput
            label={t("admin.sitedesign.exhibits_tab.summary_optional")}
            help={t("admin.sitedesign.exhibits_tab.plain_text_shown_on_the")}
            multiline
            value={exhibit.summary}
            maxLength={MAX_EXHIBIT_SUMMARY}
            errors={at("summary")}
            onChange={(summary) => {
              change(exhibit.id, (e) => ({ ...e, summary }));
            }}
          />
          <div className={settings.row}>
            <TextInput
              label={t("admin.sitedesign.exhibits_tab.on_view_from_optional")}
              help={t("admin.sitedesign.exhibits_tab.a_day_written_yyyy_mm")}
              value={exhibit.opensOn}
              errors={at("opensOn")}
              onChange={(opensOn) => {
                change(exhibit.id, (e) => ({ ...e, opensOn }));
              }}
            />
            <TextInput
              label={t("admin.sitedesign.exhibits_tab.on_view_until_optional")}
              help={t("admin.sitedesign.exhibits_tab.shown_on_the_cover_the")}
              value={exhibit.closesOn}
              errors={at("closesOn")}
              onChange={(closesOn) => {
                change(exhibit.id, (e) => ({ ...e, closesOn }));
              }}
            />
          </div>
        </fieldset>
      )}
      <Problems error={save.error} />
      {saved ? (
        <div aria-live="polite">
          <Note tone="green">{t("admin.sitedesign.exhibits_tab.exhibits_saved_in_the_draft")}</Note>
        </div>
      ) : null}
      <div className={records.actions}>
        <Button type="submit" variant="primary" isDisabled={save.isPending}>
          {t("admin.sitedesign.exhibits_tab.save_exhibits")}
        </Button>
      </div>
    </form>
  );
}
