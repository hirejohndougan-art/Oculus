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
      <p role="status">Loading…</p>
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
    return page === undefined ? "A page that is gone" : `${page.title} (${page.address})`;
  };
  const pageChoices = pages.map((p) => ({ id: p.id, label: `${p.title} (${p.address})` }));

  function change(id: string, update: (row: ExhibitRow) => ExhibitRow) {
    setSaved(false);
    setExhibits((old) => old.map((e) => (e.id === id ? update(e) : e)));
  }

  function submit(event: SubmitEvent) {
    event.preventDefault();
    setSaved(false);
    // The pages go back exactly as they were read: this tab doesn't edit them.
    save.mutate(
      { pages, exhibits: exhibits.map(exhibitOf) },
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
  const name = (e: ExhibitRow) => (e.title.trim() === "" ? "A new exhibit" : e.title);

  return (
    <form className={records.panel} aria-labelledby="exhibits-title" onSubmit={submit}>
      <h2 id="exhibits-title" className={records.sectionTitle}>
        Exhibits
      </h2>
      <p className={records.meta}>
        An exhibit tells a story across the site&apos;s own pages: a cover page, then its pages in
        order, each with the exhibit&apos;s own menu. Make the pages on the Pages tab first. Records
        show on them only while they are public on this site.
      </p>
      {pages.length === 0 ? (
        <Note tone="blue">
          This site has no pages yet. Add an exhibit&apos;s pages on the Pages tab.
        </Note>
      ) : null}
      {exhibits.length === 0 ? (
        <p className={records.meta}>This site has no exhibits yet.</p>
      ) : null}
      {exhibits.length === 0 ? null : (
        <div className={records.tableWrap}>
          <table className={records.table}>
            <caption>The site&apos;s exhibits</caption>
            <thead>
              <tr>
                <th scope="col">Exhibit</th>
                <th scope="col">Pages</th>
                <th scope="col">On view</th>
                <th scope="col">Actions</th>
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
                        <Note tone="amber">This exhibit needs fixing: choose Edit.</Note>
                      ) : null}
                    </td>
                    <td>{String(e.pageIds.length + (e.coverPageId === "" ? 0 : 1))}</td>
                    <td>
                      {e.opensOn === "" && e.closesOn === ""
                        ? "No days set"
                        : `${e.opensOn === "" ? "…" : e.opensOn} to ${e.closesOn === "" ? "…" : e.closesOn}`}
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
                          {`Edit ${name(e)}`}
                        </Button>
                        <Button
                          variant="secondary"
                          onPress={() => {
                            setSaved(false);
                            setExhibits((old) => old.filter((x) => x.id !== e.id));
                            if (editing === e.id) setEditing(undefined);
                          }}
                        >
                          {`Remove ${name(e)}`}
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
        Add an exhibit
      </Button>
      {exhibit === undefined ? null : (
        <fieldset className={styles.menu}>
          <legend className={records.sectionTitle}>{name(exhibit)}</legend>
          <TextInput
            label="Title"
            value={exhibit.title}
            maxLength={MAX_PAGE_TITLE}
            isRequired
            errors={at("title")}
            onChange={(title) => {
              change(exhibit.id, (e) => ({ ...e, title }));
            }}
          />
          <Choice
            label="Cover page"
            help="The page the exhibit opens on: its blocks are the cover."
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
          <p className={records.meta}>Its pages, in the order they are read:</p>
          {exhibit.pageIds.length === 0 ? <p className={records.meta}>No pages yet.</p> : null}
          <ol className={styles.menuList}>
            {exhibit.pageIds.map((pageId, n) => (
              <li
                key={pageId}
                className={styles.menuRow}
                role="group"
                aria-label={`Exhibit page ${String(n + 1)}: ${pageName(pageId)}`}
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
                    Move up
                  </Button>
                  <Button
                    variant="secondary"
                    isDisabled={n === exhibit.pageIds.length - 1}
                    onPress={() => {
                      change(exhibit.id, (e) => ({ ...e, pageIds: move(e.pageIds, n, 1) }));
                    }}
                  >
                    Move down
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
                    Take out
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
              label="A page to add"
              value={adding}
              options={[
                { id: "", label: "Choose a page" },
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
              Add the page
            </Button>
          </div>
          <TextInput
            label="Summary (optional)"
            help="Plain text, shown on the cover under its title."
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
              label="On view from (optional)"
              help="A day written YYYY-MM-DD, such as 2026-03-01."
              value={exhibit.opensOn}
              errors={at("opensOn")}
              onChange={(opensOn) => {
                change(exhibit.id, (e) => ({ ...e, opensOn }));
              }}
            />
            <TextInput
              label="On view until (optional)"
              help="Shown on the cover. The exhibit stays online after it."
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
          <Note tone="green">Exhibits saved in the draft. Publish to show them.</Note>
        </div>
      ) : null}
      <div className={records.actions}>
        <Button type="submit" variant="primary" isDisabled={save.isPending}>
          Save exhibits
        </Button>
      </div>
    </form>
  );
}
