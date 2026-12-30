/**
 * Item records (DESIGN.md §8 "Items", T-046): the working site's records,
 * searched with staff search, ordered by any column, filtered by status and
 * by kind or type, a page at a time by its number (S-3500), and ticked to be
 * changed several at once (S-3510). Search words and
 * filters stay in this tab's memory (never in the page's address or in
 * storage), so coming back from a record finds the list as it was.
 */
import { CareDueLazy } from "../care/lazy";
import { RightsDueLazy } from "../rights/lazy";
import { ReturnsDueLazy } from "../movements/lazy";
import { Suspense, useEffect, useState } from "react";
import { useLocation, useNavigate } from "react-router";
import { useQueryClient } from "@tanstack/react-query";
import { MissingPill, useMissingIndex } from "../inventories/MissingPill";
import { Link as AriaLink } from "react-aria-components";
import { problemText } from "../api";
import { Button, Note, TextLink } from "../components/ui";
import ui from "../components/ui.module.css";
import { Choice, StaffOnlyPill, StatePill, TextInput } from "./controls";
import {
  KIND_LABELS,
  RECORD_KINDS,
  STATE_LABELS,
  recordPath,
  shortWhenText,
  whenText,
} from "./model";
import { useRecordTypes, useSiteAbilities } from "./queries";
import listStyles from "./ItemList.module.css";
import { lazyPart } from "../lazyScreen";
import {
  FIRST_PAGE,
  pageCount,
  useItemPage,
  usualDir,
  type ItemPageParams,
  type ItemSort,
} from "./itemPages";
import { rememberList, rememberedList } from "./listMemory";
import styles from "./Records.module.css";
import { saveSet, setsKey } from "../sets/queries";
import { EmptyPicture } from "../icons/EmptyPicture";
import { ArtifactIcon } from "../icons/ArtifactIcon";
import { artifactIconFor, isArtifactIconId } from "../icons/artifact-icons";
import { t } from "../i18n";
import { useMe } from "../frame/useMe";
import { AreaWizardsLazy } from "../wizard/lazy";
import { mayCatalog, readWay } from "../wizard/way";

// What can be done with the ticked ones, fetched once the list is there.
const PickedRecords = lazyPart(() => import("./PickedRecords"));
const ItemPager = lazyPart(() => import("./ItemPager"));

/** What the Order box offers, each a column and a way; the headings do the same. */
const ORDERS: readonly { readonly id: `${ItemSort}-${"asc" | "desc"}`; readonly key: string }[] = [
  { id: "updated-desc", key: "admin.records.item_list.last_changed_first" },
  { id: "updated-asc", key: "items.list.oldest" },
  { id: "title-asc", key: "admin.records.item_list.title_a_to_z" },
  { id: "title-desc", key: "items.list.title_z" },
  { id: "kind-asc", key: "items.list.kind_a" },
  { id: "kind-desc", key: "items.list.kind_z" },
  { id: "state-asc", key: "items.list.state_first" },
  { id: "state-desc", key: "items.list.state_last" },
];

/** A column's heading: pressed, the list is ordered by it; pressed again, the other way. */
function SortHeading(props: {
  readonly column: ItemSort;
  readonly params: ItemPageParams;
  readonly onSort: (sort: ItemSort, dir: "asc" | "desc") => void;
  readonly children: string;
}) {
  const { column, params } = props;
  const on = params.sort === column;
  return (
    <th scope="col" aria-sort={!on ? "none" : params.dir === "asc" ? "ascending" : "descending"}>
      <button
        type="button"
        className={listStyles.sort}
        onClick={() => {
          props.onSort(column, !on ? usualDir(column) : params.dir === "asc" ? "desc" : "asc");
        }}
      >
        {props.children}
        <svg viewBox="0 0 10 14" aria-hidden="true" focusable="false">
          <path d="M2 5l3-3 3 3" data-on={on && params.dir === "asc"} />
          <path d="M2 9l3 3 3-3" data-on={on && params.dir === "desc"} />
        </svg>
      </button>
    </th>
  );
}

export function ItemList(props: { readonly siteId: string; readonly siteName: string }) {
  const { siteId } = props;
  const location = useLocation();
  const notice = (location.state as { notice?: unknown } | null)?.notice;
  const saved = rememberedList(siteId);
  const [params, setParamsState] = useState<ItemPageParams>(saved?.params ?? FIRST_PAGE);
  // The ticked records, by ID, with their titles; kept from page to page.
  const [picked, setPicked] = useState<ReadonlyMap<string, string>>(new Map());
  const [words, setWords] = useState(saved?.params.q ?? "");
  const items = useItemPage(siteId, params);
  const types = useRecordTypes(siteId);
  const abilities = useSiteAbilities(siteId);
  const navigate = useNavigate();
  const queries = useQueryClient();
  // The missing flag (S-501): records the latest finished inventory didn't find.
  const missing = useMissingIndex(siteId);
  const [setName, setSetName] = useState("");
  const [setProblem, setSetProblem] = useState<string | undefined>();
  const [keeping, setKeeping] = useState(false);

  function update(next: ItemPageParams) {
    setParamsState(next);
    rememberList(siteId, { params: next });
  }
  /** Other records are listed: nothing out of sight stays ticked. */
  function filter(change: Partial<ItemPageParams>) {
    setPicked(new Map());
    update({ ...params, ...change, page: 1 });
  }
  function search(event: { preventDefault: () => void }) {
    event.preventDefault();
    // Best match first to begin with; no words, the list's usual order.
    filter(
      words.trim() === ""
        ? { q: "", ...(params.sort === "best" ? { sort: "updated", dir: "desc" } : {}) }
        : { q: words, sort: "best" },
    );
  }
  function order(sort: ItemSort, dir: "asc" | "desc") {
    update({ ...params, sort, dir, page: 1 });
  }

  const searching = params.q.trim() !== "";
  const canCreate = (abilities.data?.createKinds.length ?? 0) > 0;
  // The wizard at first, then whichever the person last picked (S-931a).
  const userId = useMe().data?.userId;
  const catalogHref =
    mayCatalog(abilities.data?.createKinds ?? []) && readWay(userId, "add-item") === "wizard"
      ? `/sites/${siteId}/wizards/add-item`
      : `/sites/${siteId}/records/new`;
  const typeLabel = (key: string | null) =>
    key === null ? "" : (types.data?.find((t) => t.key === key)?.label ?? key);
  /** The type's chosen icon (T-124i), else the guess from its name, else from the kind. */
  const iconOf = (r: { recordTypeKey: string | null; kind: string }) => {
    if (r.recordTypeKey === null) return artifactIconFor(r.kind);
    const chosen = types.data?.find((t) => t.key === r.recordTypeKey)?.icon;
    return chosen !== undefined && isArtifactIconId(chosen)
      ? chosen
      : artifactIconFor(typeLabel(r.recordTypeKey));
  };
  const records = items.data?.records ?? [];
  const filtered = searching || params.state !== "" || params.kind !== "" || params.type !== "";
  const total = items.data?.total ?? records.length;
  const pages = pageCount(total, params.size);
  const mayChange = canCreate || abilities.data?.review === true;
  // Records left meanwhile (deleted, or no longer matching): back to the last page there is.
  const past = items.isSuccess && !items.isPlaceholderData && params.page > pages;
  useEffect(() => {
    if (!past) return;
    const next = { ...params, page: pages };
    setParamsState(next);
    rememberList(siteId, { params: next });
  }, [past, pages, params, siteId]);

  return (
    <>
      <div className={styles.header}>
        <div>
          <h1 className={styles.pageTitle}>{props.siteName}</h1>
          <p className={styles.lead}>
            {t("admin.records.item_list.item_records_every_photo_letter")}
          </p>
        </div>
        {canCreate ? (
          <div className={styles.actions}>
            <AriaLink className={`${ui.button} ${ui.primary}`} href={catalogHref}>
              {"+ "}
              {t("admin.records.item_list.catalog_an_item")}
            </AriaLink>
            {abilities.data?.createKinds.includes("object") === true ? (
              <AriaLink
                className={`${ui.button} ${ui.secondary}`}
                href={`/sites/${siteId}/batch-upload`}
              >
                {t("admin.records.item_list.add_many_files")}
              </AriaLink>
            ) : null}
          </div>
        ) : null}
      </div>

      {/* "File records that need sorting", and the person's own unfinished wizards (S-931). */}
      <AreaWizardsLazy home="items" siteId={siteId} skip={["add-item"]} />
      {/* Care that is due (S-555), for people who may read it. */}
      <CareDueLazy siteId={siteId} />
      {/* Rights and licenses about to end (S-629), by the same rule. */}
      <RightsDueLazy siteId={siteId} />
      {/* Intakes and exits due back (S-631), for people who may see donors. */}
      <ReturnsDueLazy siteId={siteId} />

      {typeof notice === "string" ? <Note tone="green">{notice}</Note> : null}

      <form
        className={styles.filters}
        onSubmit={search}
        role="search"
        aria-label={t("admin.records.item_list.item_records")}
      >
        <div className={styles.search}>
          <TextInput
            className={styles.searchField}
            label={t("admin.records.item_list.search_this_site_s_records")}
            help={t("admin.records.item_list.words_from_titles_and_fields")}
            value={words}
            onChange={setWords}
            name="q"
          />
          <Button variant="dark" type="submit">
            {t("admin.records.item_list.search")}
          </Button>
          {searching ? (
            <Button
              variant="secondary"
              onPress={() => {
                setWords("");
                filter({
                  q: "",
                  ...(params.sort === "best" ? { sort: "updated", dir: "desc" } : {}),
                });
              }}
            >
              {t("admin.records.item_list.clear_search")}
            </Button>
          ) : null}
        </div>
        <Choice
          label={t("admin.records.item_list.status")}
          value={params.state}
          onChange={(state) => {
            filter({ state });
          }}
          options={[
            { id: "", label: t("admin.records.item_list.any_status") },
            ...Object.entries(STATE_LABELS).map(([id, label]) => ({ id, label })),
          ]}
        />
        <Choice
          label={t("admin.records.item_list.record_type")}
          value={
            params.type !== ""
              ? `type:${params.type}`
              : params.kind !== ""
                ? `kind:${params.kind}`
                : ""
          }
          onChange={(chosen) => {
            filter({
              kind: chosen.startsWith("kind:") ? chosen.slice(5) : "",
              type: chosen.startsWith("type:") ? chosen.slice(5) : "",
            });
          }}
          options={[
            { id: "", label: t("admin.records.item_list.any_type") },
            // Every kind there is, whether or not the organization made types of its own.
            ...RECORD_KINDS.map((kind) => ({
              id: `kind:${kind}`,
              label: KIND_LABELS[kind] ?? kind,
            })),
            ...(types.data ?? []).map((type) => ({
              id: `type:${type.key}`,
              label: `${KIND_LABELS[type.kind] ?? type.kind} · ${type.label}`,
            })),
          ]}
        />
        <Choice
          label={t("admin.records.item_list.order")}
          value={params.sort === "best" ? "best" : `${params.sort}-${params.dir}`}
          onChange={(chosen) => {
            const [sort, dir] = chosen.split("-");
            if (sort === "best") update({ ...params, sort, page: 1 });
            else order(sort as ItemSort, dir === "asc" ? "asc" : "desc");
          }}
          options={[
            ...(searching ? [{ id: "best", label: t("admin.records.item_list.best_match") }] : []),
            ...ORDERS.map(({ id, key }) => ({ id, label: t(key) })),
          ]}
        />
      </form>

      {mayChange ? (
        <Suspense fallback={<div className={listStyles.barRoom} />}>
          <PickedRecords
            siteId={siteId}
            shown={records.map((r) => ({ id: r.recordId, title: r.title }))}
            picked={picked}
            onPick={setPicked}
          />
        </Suspense>
      ) : null}

      <div aria-live="polite" aria-busy={items.isFetching}>
        {items.isPending || past ? (
          <p role="status">{t("admin.records.item_list.loading_records")}</p>
        ) : items.isError ? (
          <div className={styles.actions}>
            <Note tone="amber" alert>
              {t("admin.records.item_list.the_records_couldn_t_be_loaded", {
                problem: problemText(items.error),
              })}
            </Note>
            <Button
              variant="secondary"
              onPress={() => {
                void items.refetch();
              }}
            >
              {t("admin.records.item_list.load_the_records_again")}
            </Button>
          </div>
        ) : records.length === 0 ? (
          <div className={styles.empty}>
            <EmptyPicture
              icons={
                filtered
                  ? ["magnifier", "catalog-card", "folder"]
                  : ["archive-box", "photograph", "letter"]
              }
            />
            {filtered ? (
              <p>{t("admin.records.item_list.no_records_match_try_other")}</p>
            ) : (
              <p>{t("admin.records.item_list.this_site_has_no_records")}</p>
            )}
            {canCreate && !filtered ? (
              <TextLink href={catalogHref}>
                {t("admin.records.item_list.catalog_the_first_item")}
              </TextLink>
            ) : null}
          </div>
        ) : (
          <div className={styles.tableWrap}>
            <table
              className={`${styles.table} ${styles.cardTable} ${mayChange ? listStyles.picking : ""}`}
            >
              <caption>
                {t("items.list.caption", {
                  what: searching
                    ? t("admin.records.item_list.search_results")
                    : t("admin.records.item_list.records"),
                  page: params.page,
                  pages,
                  total,
                })}
              </caption>
              <thead>
                <tr>
                  {mayChange ? (
                    <th scope="col" className={listStyles.pick}>
                      {t("items.list.select")}
                    </th>
                  ) : null}
                  <SortHeading column="title" params={params} onSort={order}>
                    {t("admin.records.item_list.title")}
                  </SortHeading>
                  <SortHeading column="kind" params={params} onSort={order}>
                    {t("admin.records.item_list.kind_and_type")}
                  </SortHeading>
                  <SortHeading column="state" params={params} onSort={order}>
                    {t("admin.records.item_list.status")}
                  </SortHeading>
                  <SortHeading column="updated" params={params} onSort={order}>
                    {t("admin.records.item_list.last_changed")}
                  </SortHeading>
                </tr>
              </thead>
              <tbody>
                {records.map((r) => {
                  const href = recordPath(siteId, r.recordId);
                  const flag = missing.get(r.recordId);
                  return (
                    <tr key={r.recordId} data-picked={picked.has(r.recordId)}>
                      {mayChange ? (
                        <td className={listStyles.pick}>
                          <input
                            type="checkbox"
                            aria-label={t("picked.select", { title: r.title })}
                            checked={picked.has(r.recordId)}
                            onChange={(event) => {
                              const next = new Map(picked);
                              if (event.target.checked) next.set(r.recordId, r.title);
                              else next.delete(r.recordId);
                              setPicked(next);
                            }}
                          />
                        </td>
                      ) : null}
                      <td className={mayChange ? listStyles.named : undefined}>
                        {href === undefined ? r.title : <TextLink href={href}>{r.title}</TextLink>}
                      </td>
                      <td>
                        <span className={styles.kindCell}>
                          <ArtifactIcon id={iconOf(r)} size={24} />
                          <span>
                            {KIND_LABELS[r.kind] ?? r.kind}
                            {r.recordTypeKey === null ? null : ` · ${typeLabel(r.recordTypeKey)}`}
                          </span>
                        </span>
                      </td>
                      <td>
                        <StatePill state={r.state} />
                        {flag === undefined ? null : (
                          <>
                            {" "}
                            <MissingPill flag={flag} />
                          </>
                        )}
                        {r.staffOnlyImport === undefined ? null : (
                          <>
                            {" "}
                            <StaffOnlyPill mark={r.staffOnlyImport} />
                          </>
                        )}
                      </td>
                      <td>
                        <time dateTime={r.updatedAt} title={whenText(r.updatedAt)}>
                          {shortWhenText(r.updatedAt)}
                        </time>
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        )}
      </div>

      {total > 0 ? (
        <Suspense fallback={<div className={listStyles.barRoom} />}>
          <ItemPager
            page={params.page}
            pages={pages}
            size={params.size}
            onPage={(page) => {
              update({ ...params, page });
            }}
            onSize={(size) => {
              // The same records stay in sight: the page the first of them is on now.
              const first = (params.page - 1) * params.size;
              update({ ...params, size, page: Math.floor(first / size) + 1 });
            }}
          />
        </Suspense>
      ) : null}

      {records.length > 0 ? (
        <form
          className={styles.filters}
          aria-label={t("admin.records.item_list.keep_as_a_set")}
          onSubmit={(event) => {
            event.preventDefault();
            // Pressed twice, it is still one set (S-1689).
            if (keeping) return;
            setKeeping(true);
            setSetProblem(undefined);
            saveSet(siteId, crypto.randomUUID(), 0, {
              name: setName,
              shared: false,
              ...(searching ? { query: params.q } : {}),
              recordIds: records.map((r) => r.recordId),
            })
              .then(async (made) => {
                await queries.invalidateQueries({ queryKey: setsKey(siteId) });
                void navigate(`/sites/${siteId}/sets/${made.id}`);
              })
              .catch((error: unknown) => {
                setSetProblem(problemText(error));
              })
              .finally(() => {
                setKeeping(false);
              });
          }}
        >
          <TextInput
            label={t("admin.records.item_list.keep_the_records_on_this")}
            value={setName}
            onChange={setSetName}
            maxLength={200}
          />
          <Button type="submit" variant="secondary" isDisabled={keeping || setName.trim() === ""}>
            {t("admin.records.item_list.keep_as_a_set")}
          </Button>
          {setProblem === undefined ? null : <Note tone="amber">{setProblem}</Note>}
        </form>
      ) : null}
    </>
  );
}
