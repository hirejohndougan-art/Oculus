/**
 * Item records (DESIGN.md §8 "Items", T-046): the working site's records,
 * searched with staff search or listed newest change first or by title,
 * filtered by status and record type, a page at a time. Search words and
 * filters stay in this tab's memory (never in the page's address or in
 * storage), so coming back from a record finds the list as it was.
 */
import { CareDueLazy } from "../care/lazy";
import { RightsDueLazy } from "../rights/lazy";
import { ReturnsDueLazy } from "../movements/lazy";
import { useState } from "react";
import { useLocation, useNavigate } from "react-router";
import { useQueryClient } from "@tanstack/react-query";
import { MissingPill, useMissingIndex } from "../inventories/MissingNote";
import { Link as AriaLink } from "react-aria-components";
import { problemText } from "../api";
import { Button, Note, TextLink } from "../components/ui";
import ui from "../components/ui.module.css";
import { Choice, StaffOnlyPill, StatePill, TextInput } from "./controls";
import { KIND_LABELS, STATE_LABELS, recordPath, shortWhenText, whenText } from "./model";
import { useItems, useRecordTypes, useSiteAbilities, type ListParams } from "./queries";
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

const START: ListParams = { q: "", state: "", type: "", sort: "updated", after: undefined };

export function ItemList(props: { readonly siteId: string; readonly siteName: string }) {
  const { siteId } = props;
  const location = useLocation();
  const notice = (location.state as { notice?: unknown } | null)?.notice;
  const saved = rememberedList(siteId);
  const [params, setParamsState] = useState<ListParams>(saved?.params ?? START);
  // The `after` of every page shown so far, for "Previous page".
  const [pages, setPagesState] = useState<(string | undefined)[]>(
    saved === undefined ? [undefined] : [...saved.pages],
  );
  const [words, setWords] = useState(saved?.params.q ?? "");
  const items = useItems(siteId, params);
  const types = useRecordTypes(siteId);
  const abilities = useSiteAbilities(siteId);
  const navigate = useNavigate();
  const queries = useQueryClient();
  // The missing flag (S-501): records the latest finished inventory didn't find.
  const missing = useMissingIndex(siteId);
  const [setName, setSetName] = useState("");
  const [setProblem, setSetProblem] = useState<string | undefined>();
  const [keeping, setKeeping] = useState(false);

  function update(next: ListParams, nextPages: (string | undefined)[]) {
    setParamsState(next);
    setPagesState(nextPages);
    rememberList(siteId, { params: next, pages: nextPages });
  }
  function filter(change: Partial<ListParams>) {
    update({ ...params, ...change, after: undefined }, [undefined]);
  }
  function search(event: { preventDefault: () => void }) {
    event.preventDefault();
    filter({ q: words });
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
  const filtered = searching || params.state !== "" || params.type !== "";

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
                filter({ q: "" });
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
          value={params.type}
          onChange={(type) => {
            filter({ type });
          }}
          options={[
            { id: "", label: t("admin.records.item_list.any_type") },
            ...(types.data ?? []).map((t) => ({ id: t.key, label: t.label })),
          ]}
        />
        <Choice
          label={t("admin.records.item_list.order")}
          value={searching ? "best" : params.sort}
          isDisabled={searching}
          help={searching ? t("admin.records.item_list.search_results_come_best_match") : undefined}
          onChange={(sort) => {
            filter({ sort: sort === "title" ? "title" : "updated" });
          }}
          options={
            searching
              ? [{ id: "best", label: t("admin.records.item_list.best_match") }]
              : [
                  { id: "updated", label: t("admin.records.item_list.last_changed_first") },
                  { id: "title", label: t("admin.records.item_list.title_a_to_z") },
                ]
          }
        />
      </form>

      <div aria-live="polite" aria-busy={items.isFetching}>
        {items.isPending ? (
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
            <table className={`${styles.table} ${styles.cardTable}`}>
              <caption>
                {t("admin.records.item_list.what_page_pages_number", {
                  what: searching
                    ? t("admin.records.item_list.search_results")
                    : t("admin.records.item_list.records"),
                  pages: pages.length,
                })}
              </caption>
              <thead>
                <tr>
                  <th scope="col">{t("admin.records.item_list.title")}</th>
                  <th scope="col">{t("admin.records.item_list.kind_and_type")}</th>
                  <th scope="col">{t("admin.records.item_list.status")}</th>
                  <th scope="col">{t("admin.records.item_list.last_changed")}</th>
                </tr>
              </thead>
              <tbody>
                {records.map((r) => {
                  const href = recordPath(siteId, r.recordId);
                  const flag = missing.get(r.recordId);
                  return (
                    <tr key={r.recordId}>
                      <td>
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

      {pages.length > 1 || (items.data?.next ?? null) !== null ? (
        <nav className={styles.pager} aria-label={t("admin.records.item_list.pages")}>
          <Button
            variant="secondary"
            isDisabled={pages.length <= 1}
            onPress={() => {
              const back = pages.slice(0, -1);
              update({ ...params, after: back.at(-1) }, back);
            }}
          >
            {t("admin.records.item_list.previous_page")}
          </Button>
          <Button
            variant="secondary"
            isDisabled={(items.data?.next ?? null) === null}
            onPress={() => {
              const next = items.data?.next ?? undefined;
              if (next === undefined) return;
              update({ ...params, after: next }, [...pages, next]);
            }}
          >
            {t("admin.records.item_list.next_page")}
          </Button>
        </nav>
      ) : null}
    </>
  );
}
