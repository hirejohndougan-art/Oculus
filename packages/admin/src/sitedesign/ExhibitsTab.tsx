/**
 * Design › Exhibits (T-088i2, D-175): the site's exhibits, each a cover page
 * and the site's pages it leads through, in order, with an optional summary
 * and the days it is on view (the mockup's Exhibits screen: name, items,
 * dates). They are listed a screenful at a time and searched on the server
 * (T-208c, D-1032); an exhibit is read whole when it is opened, and those
 * changed are saved in the design's draft, each with the version it was
 * read at (`PUT /api/sites/:id/design/pages`, D-149). Each is published by
 * itself, apart from the site and the others (T-207b, ExhibitBar.tsx). The pages themselves are made on the Pages tab;
 * this tab never changes them.
 *
 * The server checks everything (core's `validateSitePages`): a page named
 * that the site doesn't have, a page in two exhibits, a day that isn't
 * real; its reasons are shown by the exhibit they are about.
 */
import { useState, type SubmitEvent } from "react";
import { useQueryClient } from "@tanstack/react-query";
import { problemText } from "../api";
import { Button, Note } from "../components/ui";
import { TextInput } from "../records/controls";
import records from "../records/Records.module.css";
import settings from "../settings/Settings.module.css";
import styles from "./SiteDesign.module.css";
import { reasonsAt } from "./links";
import { ShowMore } from "./PageList";
import { SaveProblems } from "./SaveProblems";
import { PartPicker } from "./PartPicker";
import {
  SCREENFUL,
  changedSince,
  readPart,
  sitePagesKey,
  usePagesSummary,
  usePartList,
  usePartNames,
  useSavePages,
  useSettled,
  type ListedPart,
} from "./pageLists";
import { ExhibitBar } from "./ExhibitBar";
import { MAX_PAGE_TITLE } from "./types";
import { t } from "../i18n";

/** Core's limit (site-pages.ts). */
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

function move<T>(list: readonly T[], index: number, by: -1 | 1): readonly T[] {
  const a = list[index];
  const b = list[index + by];
  if (a === undefined || b === undefined) return list;
  const copy = [...list];
  copy[index] = b;
  copy[index + by] = a;
  return copy;
}

/** An exhibit opened here: as edited, as it was read (undefined for a new one), and its version. */
interface OpenedExhibit {
  readonly row: ExhibitRow;
  readonly was: ExhibitRow | undefined;
  readonly version: number;
}

/** One as the list shows it: as it is edited here, else as the server has it. */
interface ExhibitLine {
  readonly id: string;
  readonly title: string;
  readonly pages: number;
  readonly opensOn: string;
  readonly closesOn: string;
  readonly version: number;
  readonly state: "live" | "changed" | "new";
}

/** How visitors see one: as it is here, as it was before what is saved here, or not at all. */
const stateOf = (p: ListedPart): ExhibitLine["state"] =>
  !p.live ? "new" : p.unpublished === true ? "changed" : "live";

const lineOf = (row: ExhibitRow, version: number, state: ExhibitLine["state"]): ExhibitLine => ({
  id: row.id,
  title: row.title,
  pages: row.pageIds.length + (row.coverPageId === "" ? 0 : 1),
  opensOn: row.opensOn,
  closesOn: row.closesOn,
  version,
  state,
});

export function ExhibitsTab(props: { readonly siteId: string }) {
  const { siteId } = props;
  const [find, setFind] = useState("");
  const settled = useSettled(find.trim());
  const summary = usePagesSummary(siteId);
  const list = usePartList(siteId, {
    kind: "exhibit",
    ...(settled === "" ? {} : { find: settled }),
  });
  /** Those the draft takes off that visitors still see: each comes off once it is published (T-207b). */
  const leaving = usePartList(siteId, { kind: "exhibit", state: "changed" }).parts.filter(
    (p) => p.removed,
  );
  /** Only those opened or added here are held; the list is the server's (T-208c). */
  const [opened, setOpened] = useState<ReadonlyMap<string, OpenedExhibit>>(new Map());
  const [gone, setGone] = useState<ReadonlyMap<string, { name: string; version: number }>>(
    new Map(),
  );
  const [editing, setEditing] = useState<string>();
  const [adding, setAdding] = useState("");
  /** How many of the exhibit's pages are shown. */
  const [room, setRoom] = useState(SCREENFUL);
  const [saved, setSaved] = useState(false);
  const [problem, setProblem] = useState<unknown>(null);
  /** The IDs the last save sent, in the order the server's reasons count them. */
  const [sent, setSent] = useState<readonly string[]>([]);
  const queries = useQueryClient();
  const save = useSavePages(siteId);
  const exhibit = editing === undefined ? undefined : opened.get(editing)?.row;
  const editedWas = editing === undefined ? undefined : opened.get(editing)?.was;
  const named = usePartNames(siteId, exhibit?.pageIds.slice(0, room) ?? []);

  if (summary.data === undefined || !list.loaded) {
    const error = summary.error ?? list.error;
    return error === null ? (
      <p role="status">{t("admin.sitedesign.exhibits_tab.loading")}</p>
    ) : (
      <Note tone="amber" alert>
        {problemText(error)}
      </Note>
    );
  }
  const noPages = summary.data.pages === 0;

  const pageName = (id: string) => {
    const page = named.names.get(id);
    if (page !== undefined) return `${page.name} (${page.address ?? ""})`;
    return named.loaded ? t("admin.sitedesign.exhibits_tab.a_page_that_is_gone") : "…";
  };

  function change(id: string, update: (row: ExhibitRow) => ExhibitRow) {
    setSaved(false);
    setOpened((old) => {
      const one = old.get(id);
      return one === undefined ? old : new Map([...old, [id, { ...one, row: update(one.row) }]]);
    });
  }

  async function open(id: string) {
    setProblem(null);
    if (!opened.has(id)) {
      try {
        const read = await readPart(siteId, id);
        const row = rowOf(read.document);
        if (row === undefined) return;
        setOpened((old) => new Map([...old, [id, { row, was: row, version: read.version }]]));
      } catch (error) {
        setProblem(error);
        return;
      }
    }
    setRoom(SCREENFUL);
    setAdding("");
    setEditing(id);
  }

  const changed = [...opened.values()].filter(
    (e) =>
      e.was === undefined || JSON.stringify(exhibitOf(e.row)) !== JSON.stringify(exhibitOf(e.was)),
  );

  function submit(event: SubmitEvent) {
    event.preventDefault();
    setSaved(false);
    setProblem(null);
    if (changed.length + gone.size === 0) {
      setSaved(true);
      return;
    }
    setSent(changed.map((e) => e.row.id));
    save.mutate(
      {
        ...(changed.length === 0 ? {} : { exhibits: changed.map((e) => exhibitOf(e.row)) }),
        ...(gone.size === 0 ? {} : { remove: [...gone.keys()] }),
        versions: Object.fromEntries([
          ...changed.map((e) => [e.row.id, e.version] as const),
          ...[...gone].map(([id, { version }]) => [id, version] as const),
        ]),
      },
      {
        onSuccess: ({ versions }) => {
          setOpened(
            (old) =>
              new Map(
                [...old].map(([id, e]) => {
                  const version = versions[id];
                  return [id, version === undefined ? e : { row: e.row, was: e.row, version }];
                }),
              ),
          );
          setGone(new Map());
          setSaved(true);
        },
      },
    );
  }

  const index = editing === undefined ? -1 : sent.indexOf(editing);
  const at = (...rest: (string | number)[]) =>
    index < 0 ? [] : reasonsAt(save.error, ["pages", "exhibits", index, ...rest]);
  const name = (e: { readonly title: string }) =>
    e.title.trim() === "" ? t("admin.sitedesign.exhibits_tab.a_new_exhibit") : e.title;
  const words = find.trim().toLowerCase();
  const exhibits: readonly ExhibitLine[] = [
    ...list.parts
      .filter((p) => !gone.has(p.id))
      .map((p) => {
        const here = opened.get(p.id);
        return here === undefined
          ? {
              id: p.id,
              title: p.name,
              pages: p.pages ?? 0,
              opensOn: p.opensOn ?? "",
              closesOn: p.closesOn ?? "",
              version: p.version,
              state: stateOf(p),
            }
          : lineOf(here.row, here.version, stateOf(p));
      }),
    ...[...opened.values()]
      .filter((e) => e.was === undefined && name(e.row).toLowerCase().includes(words))
      .map((e) => lineOf(e.row, 0, "new")),
  ];

  return (
    <form className={records.panel} aria-labelledby="exhibits-title" onSubmit={submit}>
      <h2 id="exhibits-title" className={records.sectionTitle}>
        {t("admin.sitedesign.exhibits_tab.exhibits")}
      </h2>
      <p className={records.meta}>{t("admin.sitedesign.exhibits_tab.an_exhibit_tells_a_story")}</p>
      {noPages ? (
        <Note tone="blue">{t("admin.sitedesign.exhibits_tab.this_site_has_no_pages")}</Note>
      ) : null}
      {summary.data.exhibits === 0 && find === "" ? null : (
        <TextInput
          label={t("exhibits.find")}
          help={t("exhibits.find_hint")}
          value={find}
          onChange={setFind}
        />
      )}
      {exhibits.length === 0 ? (
        <p role="status" className={records.meta}>
          {find === ""
            ? t("admin.sitedesign.exhibits_tab.this_site_has_no_exhibits")
            : t("exhibits.none_found")}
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
                <th scope="col">{t("exhibit.state")}</th>
                <th scope="col">{t("admin.sitedesign.exhibits_tab.actions")}</th>
              </tr>
            </thead>
            <tbody>
              {exhibits.map((e) => {
                const i = sent.indexOf(e.id);
                const problems = i < 0 ? [] : reasonsAt(save.error, ["pages", "exhibits", i]);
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
                    <td>{String(e.pages)}</td>
                    <td>
                      {e.opensOn === "" && e.closesOn === ""
                        ? t("admin.sitedesign.exhibits_tab.no_days_set")
                        : t("admin.sitedesign.exhibits_tab.what_to_what2", {
                            what: e.opensOn === "" ? "…" : e.opensOn,
                            what2: e.closesOn === "" ? "…" : e.closesOn,
                          })}
                    </td>
                    <td>
                      <span
                        className={`${records.pill} ${e.state === "live" ? records.green : records.amber}`}
                      >
                        {t(`exhibit.state.${e.state}`)}
                      </span>
                    </td>
                    <td>
                      <div className={settings.row}>
                        <Button
                          variant="secondary"
                          isDisabled={editing === e.id}
                          onPress={() => void open(e.id)}
                        >
                          {t("admin.sitedesign.exhibits_tab.edit_name", { name: name(e) })}
                        </Button>
                        <Button
                          variant="secondary"
                          onPress={() => {
                            setSaved(false);
                            setOpened((old) => new Map([...old].filter(([id]) => id !== e.id)));
                            // One never saved just goes.
                            if (e.version > 0) {
                              setGone(
                                (old) =>
                                  new Map([...old, [e.id, { name: name(e), version: e.version }]]),
                              );
                            }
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
      <ShowMore list={list} />
      {gone.size === 0 ? null : (
        <p role="status" className={records.meta}>
          {t("page_list.taken_off", {
            names: [...gone.values()].map((g) => g.name).join(", "),
          })}
        </p>
      )}
      {leaving.length === 0 ? null : (
        <section aria-labelledby="exhibits-leaving">
          <h3 id="exhibits-leaving" className={records.sectionTitle}>
            {t("exhibit.coming_off")}
          </h3>
          {leaving.map((e) => (
            <div key={e.id} role="group" aria-label={e.name}>
              <p>
                <strong>{e.name}</strong>
              </p>
              <ExhibitBar siteId={siteId} exhibitId={e.id} onGone={() => undefined} />
            </div>
          ))}
        </section>
      )}
      <Button
        variant="secondary"
        isDisabled={noPages}
        onPress={() => {
          const id = crypto.randomUUID();
          const row: ExhibitRow = {
            id,
            title: "",
            coverPageId: "",
            pageIds: [],
            summary: "",
            opensOn: "",
            closesOn: "",
          };
          setSaved(false);
          setOpened((old) => new Map([...old, [id, { row, was: undefined, version: 0 }]]));
          setAdding("");
          setEditing(id);
        }}
      >
        {t("admin.sitedesign.exhibits_tab.add_an_exhibit")}
      </Button>
      {exhibit === undefined ? null : (
        <fieldset className={styles.menu}>
          <legend className={records.sectionTitle}>{name(exhibit)}</legend>
          {editedWas === undefined ? null : (
            <ExhibitBar
              key={exhibit.id}
              siteId={siteId}
              exhibitId={exhibit.id}
              onGone={() => {
                setOpened((old) => new Map([...old].filter(([id]) => id !== exhibit.id)));
                setEditing(undefined);
              }}
            />
          )}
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
          <PartPicker
            key={exhibit.id}
            siteId={siteId}
            kind="page"
            label={t("admin.sitedesign.exhibits_tab.cover_page")}
            help={t("admin.sitedesign.exhibits_tab.the_page_the_exhibit_opens")}
            value={exhibit.coverPageId}
            gone={t("admin.sitedesign.exhibits_tab.a_page_that_is_gone")}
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
          <div className={styles.menuList}>
            {exhibit.pageIds.slice(0, room).map((pageId, n) => (
              <div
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
              </div>
            ))}
          </div>
          <ShowMore
            list={{
              parts: exhibit.pageIds.slice(0, room),
              total: exhibit.pageIds.length,
              more: exhibit.pageIds.length > room,
              loadingMore: false,
              showMore: () => {
                setRoom(room + SCREENFUL);
              },
            }}
          />
          {at("pageIds").length > 0 && exhibit.pageIds.length === 0
            ? at("pageIds").map((reason) => (
                <Note key={reason} tone="amber">
                  {reason}
                </Note>
              ))
            : null}
          <div className={settings.row}>
            <PartPicker
              siteId={siteId}
              kind="page"
              label={t("admin.sitedesign.exhibits_tab.a_page_to_add")}
              value={adding}
              without={[exhibit.coverPageId, ...exhibit.pageIds]}
              onChange={setAdding}
            />
            <Button
              variant="secondary"
              isDisabled={adding === ""}
              onPress={() => {
                const pageId = adding;
                change(exhibit.id, (e) =>
                  e.pageIds.includes(pageId) || pageId === e.coverPageId
                    ? e
                    : { ...e, pageIds: [...e.pageIds, pageId] },
                );
                setAdding("");
                // Added at the end: shown, however many are above it.
                setRoom((old) => Math.max(old, exhibit.pageIds.length + 1));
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
      <SaveProblems
        error={save.error ?? problem}
        onReload={async () => {
          const theirs = await changedSince(siteId, [
            ...changed.map((e) => [e.row.id, e.version] as const),
            ...[...gone].map(([id, { version }]) => [id, version] as const),
          ]);
          // Theirs in place of what was typed here; one they took off goes. The rest stays as typed.
          setOpened(
            (old) =>
              new Map(
                [...old].flatMap(([id, e]) => {
                  if (!theirs.has(id)) return [[id, e] as const];
                  const now = theirs.get(id);
                  const row = now === undefined ? undefined : rowOf(now.document);
                  return now === undefined || row === undefined
                    ? []
                    : [[id, { row, was: row, version: now.version }] as const];
                }),
              ),
          );
          setGone((old) => new Map([...old].filter(([id]) => !theirs.has(id))));
          await queries.invalidateQueries({ queryKey: sitePagesKey(siteId) });
          save.reset();
        }}
      />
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
