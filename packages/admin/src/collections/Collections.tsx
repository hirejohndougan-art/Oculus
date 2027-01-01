/**
 * Collections (S-310, D-341; John, 2026-12-07: "I don't see where to manage
 * collections"). Two screens:
 *
 * - **The list** (`/sites/:siteId/collections`): the working site's archival
 *   units filed in nothing (its fonds and collections, and units not filed
 *   yet), each with its level, identifier, state and how much is below it,
 *   searchable by title, 25 a page; "New collection".
 * - **A unit** (`/sites/:siteId/collections/:recordId`): the unit, the units
 *   above it, and a tree of its parts. Each part opens its own parts when
 *   expanded (read then, a page at a time), and each row opens the record
 *   editor. The tree is React Aria's (D-073): Up and Down move between
 *   rows, Right opens a row (and on an open row, or one with no parts,
 *   moves to its buttons), Left closes it or goes back to the row, Home and
 *   End go to the first and last, typing a title's first letters finds it,
 *   and Enter opens the editor; Tab leaves the tree.
 *
 * People who may make units here (`createKinds` includes archival units)
 * get "New collection" and "Add a part"; "Move" follows the edit permission
 * (`edit`, S-315; both in UnitPanels.tsx). The
 * server checks each save as any other, so a unit they may not change says
 * so when they try.
 *
 * The search words and page stay in this tab's memory, never in the page's
 * address or in storage. STAFF ONLY: titles of unpublished records.
 */
import { t } from "../i18n";
import { useState } from "react";
import { useLocation, useNavigate } from "react-router";
import {
  Button as AriaButton,
  Collection,
  Tree,
  TreeItem,
  TreeItemContent,
  type Key,
} from "react-aria-components";
import { ApiError, api, problemText } from "../api";
import { BackLink, Button, Note, TextLink } from "../components/ui";
import { EmptyPicture } from "../icons/EmptyPicture";
import { StatePill, TextInput } from "../records/controls";
import { recordPath } from "../records/model";
import { rememberOther, rememberedOther } from "../records/listMemory";
import { useSiteAbilities } from "../records/queries";
import styles from "../records/Records.module.css";
import tree from "./Collections.module.css";
import {
  belowText,
  levelName,
  partsText,
  partsUrl,
  useCollectionUnit,
  useCollections,
  type CollectionPartsReply,
  type CollectionUnit,
} from "./queries";
import { MovePanel, NewUnitPanel, type UnitRef } from "./UnitPanels";

/** A unit's page, or `undefined` for IDs that can't be one. */
export function collectionPath(siteId: string, recordId: string): string | undefined {
  return recordPath(siteId, recordId) === undefined
    ? undefined
    : `/sites/${siteId}/collections/${recordId}`;
}

interface Remembered {
  readonly q: string;
  readonly pages: readonly (string | undefined)[];
}

/** What the page's own forms show: none, a new unit (under `parent`), or a move. */
type Open =
  | undefined
  | { readonly kind: "new"; readonly parent?: UnitRef }
  | { readonly kind: "move"; readonly unit: UnitRef & { readonly parentId: string | null } };

function useCanMake(siteId: string): { readonly make: boolean; readonly move: boolean } {
  const abilities = useSiteAbilities(siteId);
  const data = abilities.data;
  return {
    make: data?.createKinds.includes("archival_unit") === true,
    // Moving is an edit of the unit (S-315); an older server without
    // `edit` falls back to the create permission it used to follow.
    move: data === undefined ? false : (data.edit ?? data.createKinds.includes("archival_unit")),
  };
}

/** "Fonds · MS-10". */
function unitMeta(unit: CollectionUnit): string {
  return `${levelName(unit.level)}${unit.identifier === null ? "" : ` · ${unit.identifier}`}${
    unit.parentHidden === true
      ? ` · ${t("admin.collections.collections.filed_in_a_unit_you_can")}`
      : ""
  }`;
}

/** The page's notice after a move or a change elsewhere, announced. */
function Notice(props: { readonly text: string | undefined }) {
  return props.text === undefined ? null : (
    <div role="status">
      <Note tone="green">{props.text}</Note>
    </div>
  );
}

export function Collections(props: { readonly siteId: string; readonly siteName: string }) {
  const { siteId } = props;
  const saved = rememberedOther("collections", siteId) as Remembered | undefined;
  const [q, setQ] = useState(saved?.q ?? "");
  const [words, setWords] = useState(saved?.q ?? "");
  const [pages, setPages] = useState<(string | undefined)[]>(
    saved === undefined ? [undefined] : [...saved.pages],
  );
  const [open, setOpen] = useState<Open>();
  const { make: canMake } = useCanMake(siteId);
  const list = useCollections(siteId, q, pages.at(-1));

  function update(nextQ: string, nextPages: (string | undefined)[]) {
    setQ(nextQ);
    setPages(nextPages);
    rememberOther("collections", siteId, { q: nextQ, pages: nextPages });
  }

  const data = list.data;
  const collections = data?.collections ?? [];
  return (
    <>
      <div className={styles.header}>
        <div>
          <h1 className={styles.pageTitle}>{t("admin.collections.collections.collections")}</h1>
          <p className={styles.lead}>
            {t("admin.collections.collections.the_fonds_and_collections_of_site", {
              siteName: props.siteName,
            })}
          </p>
        </div>
        {canMake ? (
          <div className={styles.actions}>
            <Button
              variant="primary"
              isDisabled={open !== undefined}
              onPress={() => {
                setOpen({ kind: "new" });
              }}
            >
              {t("admin.collections.collections.new_collection")}
            </Button>
          </div>
        ) : null}
      </div>
      {open?.kind === "new" ? (
        <NewUnitPanel
          siteId={siteId}
          onCancel={() => {
            setOpen(undefined);
          }}
        />
      ) : null}

      <form
        className={styles.filters}
        role="search"
        aria-label={t("admin.collections.collections.collections")}
        onSubmit={(event) => {
          event.preventDefault();
          update(words, [undefined]);
        }}
      >
        <div className={styles.search}>
          <TextInput
            className={styles.searchField}
            label={t("admin.collections.collections.search_by_title")}
            help={t("admin.collections.collections.words_of_the_title_in")}
            value={words}
            onChange={setWords}
            name="q"
          />
          <Button variant="secondary" type="submit">
            {t("admin.collections.collections.search")}
          </Button>
          {q.trim() === "" ? null : (
            <Button
              variant="secondary"
              onPress={() => {
                setWords("");
                update("", [undefined]);
              }}
            >
              {t("admin.collections.collections.clear_search")}
            </Button>
          )}
        </div>
      </form>

      <div aria-live="polite" aria-busy={list.isFetching}>
        {list.isPending ? (
          <p role="status">{t("admin.collections.collections.loading_collections")}</p>
        ) : list.isError ? (
          <div className={styles.actions}>
            <Note tone="amber" alert>
              {t("admin.collections.collections.the_collections_couldn_t_be_loaded", {
                problem: problemText(list.error),
              })}
            </Note>
            <Button
              variant="secondary"
              onPress={() => {
                void list.refetch();
              }}
            >
              {t("admin.collections.collections.load_them_again")}
            </Button>
          </div>
        ) : collections.length === 0 ? (
          <div className={styles.empty}>
            <EmptyPicture icons={["archive-box", "folder", "catalog-card"]} />
            {q.trim() === "" ? (
              <p>
                {t("admin.collections.collections.this_site_has_no_collections")}
                {canMake ? t("admin.collections.collections.make_one_with_new_collection") : ""}
              </p>
            ) : (
              <p>{t("admin.collections.collections.none_match_try_other_words")}</p>
            )}
          </div>
        ) : (
          <div className={styles.tableWrap}>
            <table className={`${styles.table} ${styles.cardTable}`}>
              <caption>
                {t("admin.collections.collections.collections_page_pages_number", {
                  pages: pages.length,
                })}
              </caption>
              <thead>
                <tr>
                  <th scope="col">{t("admin.collections.collections.title")}</th>
                  <th scope="col">{t("admin.collections.collections.level")}</th>
                  <th scope="col">{t("admin.collections.collections.identifier")}</th>
                  <th scope="col">{t("admin.collections.collections.below_it")}</th>
                  <th scope="col">{t("admin.collections.collections.status")}</th>
                </tr>
              </thead>
              <tbody>
                {collections.map((c) => {
                  const href = collectionPath(siteId, c.recordId);
                  return (
                    <tr key={c.recordId}>
                      <td>
                        {href === undefined ? c.title : <TextLink href={href}>{c.title}</TextLink>}
                      </td>
                      <td>{levelName(c.level)}</td>
                      <td data-label={t("admin.collections.collections.identifier")}>
                        {c.identifier ?? (
                          <span className={styles.meta}>
                            {t("admin.collections.collections.none")}
                          </span>
                        )}
                      </td>
                      <td data-label={t("admin.collections.collections.below_it")}>
                        {belowText(c)}
                      </td>
                      <td>
                        <StatePill state={c.state} />
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        )}
      </div>

      {pages.length > 1 || (data?.next ?? null) !== null ? (
        <nav className={styles.pager} aria-label={t("admin.collections.collections.pages")}>
          <Button
            variant="secondary"
            isDisabled={pages.length <= 1}
            onPress={() => {
              update(q, pages.slice(0, -1));
            }}
          >
            {t("admin.collections.collections.previous_page")}
          </Button>
          <Button
            variant="secondary"
            isDisabled={(data?.next ?? null) === null}
            onPress={() => {
              const next = data?.next ?? undefined;
              if (next !== undefined) update(q, [...pages, next]);
            }}
          >
            {t("admin.collections.collections.next_page")}
          </Button>
        </nav>
      ) : null}
    </>
  );
}

/** The parts read so far below a unit that was opened in the tree. */
interface Branch {
  readonly parts: readonly CollectionUnit[];
  readonly next: string | null;
  readonly status: "loading" | "ok" | "error";
}

/** A row's key: a unit's ID, or a "more" or "loading" row under a unit. */
const MORE = "more:";
const WAIT = "wait:";

/** A unit on its own record's tab (T-204i): what the editor around it needs. */
interface OnRecord {
  /** The record has unsaved changes: moving it would start its form again. */
  readonly unsaved: boolean;
  /** The unit itself was moved: said by the editor, which starts again. */
  readonly onMoved: (notice: string) => void;
}

/**
 * `/sites/:siteId/collections/:recordId`: a unit and the tree of its parts;
 * or, on its record's "What is in it" tab, the tree and its buttons alone.
 */
export function CollectionScreen(props: {
  readonly siteId: string;
  readonly recordId: string;
  readonly onRecord?: OnRecord;
}) {
  const { siteId, recordId, onRecord } = props;
  const location = useLocation();
  const navigate = useNavigate();
  const reply = useCollectionUnit(siteId, recordId);
  const { make: canMake, move: canMove } = useCanMake(siteId);
  const [open, setOpen] = useState<Open>();
  const [notice, setNotice] = useState<string>();
  const [expanded, setExpanded] = useState<Set<Key>>(new Set());
  const [branches, setBranches] = useState<Readonly<Record<string, Branch>>>({});

  async function load(unitId: string, after?: string) {
    setBranches((b) => ({
      ...b,
      [unitId]: { parts: b[unitId]?.parts ?? [], next: b[unitId]?.next ?? null, status: "loading" },
    }));
    try {
      const page = await api<CollectionPartsReply>(partsUrl(unitId, after), { site: siteId });
      setBranches((b) => ({
        ...b,
        [unitId]: {
          parts: [...(after === undefined ? [] : (b[unitId]?.parts ?? [])), ...page.parts],
          next: page.next,
          status: "ok",
        },
      }));
    } catch {
      setBranches((b) => ({
        ...b,
        [unitId]: {
          parts: b[unitId]?.parts ?? [],
          next: b[unitId]?.next ?? null,
          status: "error",
        },
      }));
    }
  }

  function onExpandedChange(keys: Set<Key>) {
    for (const key of keys) {
      const id = String(key);
      if (!expanded.has(key) && branches[id] === undefined) void load(id);
    }
    setExpanded(new Set(keys));
  }

  function afterMove(text: string) {
    setOpen(undefined);
    setNotice(text);
    // Every branch is read again when opened: the unit may have left one and joined another.
    setBranches({});
    setExpanded(new Set());
  }

  if (reply.isPending)
    return <p role="status">{t("admin.collections.collections.loading_the_collection")}</p>;
  if (reply.isError) {
    if (onRecord !== undefined) return <Note tone="amber">{problemText(reply.error)}</Note>;
    const missing = reply.error instanceof ApiError && reply.error.status === 404;
    return (
      <>
        <BackLink href={`/sites/${siteId}/collections`}>
          {t("common.back_to", { place: t("admin.collections.collections.collections") })}
        </BackLink>
        <h1 className={styles.pageTitle}>
          {missing
            ? t("admin.collections.collections.unit_not_found")
            : t("admin.collections.collections.collection")}
        </h1>
        <Note tone="amber" alert>
          {missing
            ? t("admin.collections.collections.there_is_no_such_archival")
            : t("admin.collections.collections.this_collection_couldn_t_be_loaded", {
                problem: problemText(reply.error),
              })}
        </Note>
      </>
    );
  }
  const unit = reply.data.unit;
  if (unit === undefined) return null;
  const path = reply.data.path ?? [];
  const root = branches[recordId];
  const rootParts = [...reply.data.parts, ...(root?.parts ?? [])];
  const rootNext = root === undefined ? reply.data.next : root.next;
  const editor = recordPath(siteId, unit.recordId);
  const pageNotice = (location.state as { notice?: unknown } | null)?.notice;

  function moreRow(unitId: string, next: string | null, status: Branch["status"] | undefined) {
    if (status === "error") {
      return (
        <TreeItem
          id={`${MORE}${unitId}`}
          textValue={t("admin.collections.collections.couldn_t_load")}
          onAction={() => {
            void load(unitId, next ?? undefined);
          }}
        >
          <TreeItemContent>
            <span className={tree.more}>
              {t("admin.collections.collections.these_parts_couldn_t_be")}
            </span>
          </TreeItemContent>
        </TreeItem>
      );
    }
    if (status === "loading") {
      return (
        <TreeItem
          id={`${WAIT}${unitId}`}
          textValue={t("admin.collections.collections.loading_2")}
          isDisabled
        >
          <TreeItemContent>
            <span className={tree.more} role="status">
              {t("admin.collections.collections.loading")}
            </span>
          </TreeItemContent>
        </TreeItem>
      );
    }
    if (next === null) return null;
    return (
      <TreeItem
        id={`${MORE}${unitId}`}
        textValue={t("admin.collections.collections.show_more_parts")}
        onAction={() => {
          void load(unitId, next);
        }}
      >
        <TreeItemContent>
          <span className={tree.more}>{t("admin.collections.collections.show_more_parts")}</span>
        </TreeItemContent>
      </TreeItem>
    );
  }

  function row(part: CollectionUnit) {
    const branch = branches[part.recordId];
    const href = recordPath(siteId, part.recordId);
    const hasParts = part.parts > 0;
    return (
      <TreeItem
        key={part.recordId}
        id={part.recordId}
        textValue={part.title}
        hasChildItems={hasParts}
        {...(href === undefined ? {} : { href })}
        className={tree.row}
      >
        <TreeItemContent>
          {({ isExpanded }) => (
            <div className={tree.content}>
              {hasParts ? (
                <AriaButton
                  slot="chevron"
                  className={tree.chevron}
                  aria-label={`${isExpanded ? t("admin.collections.collections.close") : t("admin.collections.collections.open")} ${part.title}`}
                >
                  <span aria-hidden="true">{isExpanded ? "−" : "+"}</span>
                </AriaButton>
              ) : (
                <span className={tree.leaf} aria-hidden="true" />
              )}
              <span className={tree.title}>{part.title}</span>
              <span className={tree.meta}>
                {unitMeta(part)}
                {hasParts ? ` · ${partsText(part.parts)}` : ""}
              </span>
              <StatePill state={part.state} />
              {canMake || canMove ? (
                <span className={tree.rowActions}>
                  {part.level === "item" || !canMake ? null : (
                    <Button
                      variant="link"
                      aria-label={t("admin.collections.collections.add_a_part_to_title", {
                        title: part.title,
                      })}
                      onPress={() => {
                        setNotice(undefined);
                        setOpen({ kind: "new", parent: part });
                      }}
                    >
                      {t("admin.collections.collections.add_a_part")}
                    </Button>
                  )}
                  {canMove ? (
                    <Button
                      variant="link"
                      aria-label={t("admin.collections.collections.move_title", {
                        title: part.title,
                      })}
                      onPress={() => {
                        setNotice(undefined);
                        setOpen({ kind: "move", unit: part });
                      }}
                    >
                      {t("admin.collections.collections.move")}
                    </Button>
                  ) : null}
                </span>
              ) : null}
            </div>
          )}
        </TreeItemContent>
        {/* A unit with parts always has a row below it, so the tree knows it
            opens (React Aria counts the rows it holds): its parts once read,
            "Loading…" until then. Rows of a closed unit aren't shown. */}
        {hasParts ? (
          <>
            <Collection
              items={branch?.parts ?? []}
              dependencies={[branches, expanded, canMake, canMove]}
            >
              {(child) => row(child)}
            </Collection>
            {moreRow(part.recordId, branch?.next ?? null, branch?.status ?? "loading")}
          </>
        ) : null}
      </TreeItem>
    );
  }

  const actions = (
    <div className={styles.actions}>
      {editor === undefined || onRecord !== undefined ? null : (
        <TextLink href={editor}>{t("admin.collections.collections.open_in_the_editor")}</TextLink>
      )}
      {canMake && unit.level !== "item" ? (
        <Button
          variant="primary"
          isDisabled={open !== undefined}
          onPress={() => {
            setNotice(undefined);
            setOpen({ kind: "new", parent: unit });
          }}
        >
          {t("admin.collections.collections.add_a_part")}
        </Button>
      ) : null}
      {canMove ? (
        <Button
          variant="secondary"
          isDisabled={open !== undefined || onRecord?.unsaved === true}
          onPress={() => {
            setNotice(undefined);
            setOpen({ kind: "move", unit });
          }}
        >
          {t("admin.collections.collections.move")}
        </Button>
      ) : null}
    </div>
  );
  return (
    <>
      {onRecord !== undefined ? (
        actions
      ) : (
        <div>
          <nav aria-label={t("admin.collections.collections.where_it_is")} className={tree.path}>
            <TextLink href={`/sites/${siteId}/collections`}>
              {t("admin.collections.collections.collections")}
            </TextLink>
            {path.map((step) => {
              const href = collectionPath(siteId, step.recordId);
              return (
                <span key={step.recordId}>
                  <span aria-hidden="true"> › </span>
                  {href === undefined ? step.title : <TextLink href={href}>{step.title}</TextLink>}
                </span>
              );
            })}
          </nav>
          <div className={styles.header}>
            <div>
              <h1 className={styles.pageTitle}>{unit.title}</h1>
              <p className={styles.lead}>
                {t("admin.collections.collections.unit_unit2_below_it", {
                  unit: unitMeta(unit),
                  unit2: belowText(unit),
                })}
                {" · "}
                <StatePill state={unit.state} />
              </p>
            </div>
            {actions}
          </div>
        </div>
      )}
      <Notice
        text={
          notice ??
          (typeof pageNotice === "string" && onRecord === undefined ? pageNotice : undefined)
        }
      />
      {open?.kind === "new" ? (
        <NewUnitPanel
          key={open.parent?.recordId ?? "top"}
          siteId={siteId}
          {...(open.parent === undefined ? {} : { parent: open.parent })}
          onCancel={() => {
            setOpen(undefined);
          }}
        />
      ) : open?.kind === "move" ? (
        <MovePanel
          key={open.unit.recordId}
          siteId={siteId}
          unit={open.unit}
          onCancel={() => {
            setOpen(undefined);
          }}
          onMoved={(text) => {
            if (open.unit.recordId === recordId) {
              if (onRecord !== undefined) {
                onRecord.onMoved(text);
                return;
              }
              // The page's own unit moved: show it where it is now.
              void navigate(location.pathname, { replace: true, state: { notice: text } });
              setOpen(undefined);
              setNotice(undefined);
              void reply.refetch();
              return;
            }
            afterMove(text);
            void reply.refetch();
          }}
        />
      ) : null}

      <section aria-labelledby="parts-heading" className={styles.panel}>
        <h2 id="parts-heading" className={styles.sectionTitle}>
          {t("admin.collections.collections.parts")}
        </h2>
        {rootParts.length === 0 ? (
          <p className={styles.meta}>
            {t("admin.collections.collections.nothing_is_filed_in_it")}
            {canMake && unit.level !== "item"
              ? t("admin.collections.collections.add_a_part_to_start")
              : ""}
          </p>
        ) : (
          <>
            <p className={styles.meta}>
              {t("admin.collections.collections.up_and_down_move_between")}
              {reply.data.sortedBy === "title" ? ` ${t("collections.sorted_by_title")}` : ""}
            </p>
            <Tree
              aria-label={t("admin.collections.collections.parts_of_title", { title: unit.title })}
              className={tree.tree}
              expandedKeys={expanded}
              onExpandedChange={onExpandedChange}
            >
              <Collection items={rootParts} dependencies={[branches, expanded, canMake, canMove]}>
                {(part) => row(part)}
              </Collection>
              {moreRow(recordId, rootNext, root?.status === "loading" ? "loading" : root?.status)}
            </Tree>
          </>
        )}
      </section>
    </>
  );
}
