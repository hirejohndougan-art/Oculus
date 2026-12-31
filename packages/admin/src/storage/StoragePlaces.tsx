/**
 * The Storage screen (S-3200, on T-133c1): one search for a scanned barcode
 * or a typed name; the organization's rooms, shelves and boxes as a list
 * that opens and shuts, in batches of twenty when there are many; and beside
 * it what is in the chosen place, one place at a time. The chosen place is in
 * the address (`?place=`), so Back and a kept link work. Places are added,
 * changed, moved and labelled here; a place's care, emergency and assessment
 * panels stay on its own page. Staff-only: the server decides who may see and
 * change what, and its words are shown as given.
 */
import { useQueryClient } from "@tanstack/react-query";
import { useEffect, useMemo, useRef, useState, type SyntheticEvent } from "react";
import { Link, useNavigate, useSearchParams } from "react-router";
import { ApiError, problemText } from "../api";
import { Button, Note, TextLink } from "../components/ui";
import { CareDueLazy } from "../care/lazy";
import frame from "../frame/Frame.module.css";
import { useMe } from "../frame/useMe";
import { EmptyPicture } from "../icons/EmptyPicture";
import styles from "../records/Records.module.css";
import { Choice, TextInput } from "../records/controls";
import { recordPath } from "../records/model";
import { t } from "../i18n";
import { containerPath, placePath } from "./Container";
import { LabelPrinter, SetLabels } from "./Labels";
import {
  KIND_LABELS,
  LocationForm,
  StorageProblem,
  byParent,
  containerText,
  errorText,
} from "./Storage";
import css from "./StoragePlaces.module.css";
import {
  LOOSE,
  MAX_FOUND,
  findPlaces,
  isLeaf,
  keysTo,
  looseOnes,
  placesFor,
  treeRows,
  withBarcode,
  type ChildrenOf,
  type TreeRow,
} from "./placeTree";
import {
  STORAGE_KEY,
  findBarcode,
  pathsOf,
  saveLocations,
  useContents,
  useStorage,
  useStorageSite,
  type LocationFields,
  type StorageLocation,
  type StorageView,
} from "./queries";

export function StorageScreen() {
  const storage = useStorage();
  const view = storage.data;
  const site = useStorageSite();
  const siteName = useMe().data?.sites.find((s) => s.siteId === site)?.siteName;
  const [top, setTop] = useState<"labels" | "add" | null>(null);
  const toggle = (which: "labels" | "add") => () => {
    setTop(top === which ? null : which);
  };
  return (
    <>
      <div className={styles.header}>
        <div>
          <h1 className={frame.pageTitle}>{t("admin.storage.storage.storage")}</h1>
          <p className={frame.lead}>
            {siteName === undefined
              ? t("admin.storage.places.lead")
              : t("admin.storage.places.lead_site", { site: siteName })}
          </p>
        </div>
        {view === undefined ? null : (
          <div className={styles.actions}>
            <Button variant="secondary" onPress={toggle("labels")} expanded={top === "labels"}>
              {t("admin.storage.places.print_labels")}
            </Button>
            <Button variant="primary" onPress={toggle("add")} expanded={top === "add"}>
              {t("admin.storage.places.add_a_place")}
            </Button>
          </div>
        )}
      </div>
      <StorageProblem error={storage.error} />
      {view === undefined ? (
        storage.error === null ? (
          <p role="status">{t("admin.storage.storage.loading")}</p>
        ) : null
      ) : (
        <>
          <CareDueLazy />
          {top === "labels" ? <SetLabels /> : null}
          {top === "add" ? (
            <LocationForm
              view={view}
              parentId={null}
              onDone={() => {
                setTop(null);
              }}
            />
          ) : null}
          {view.locations.length > 0 ? (
            <Places view={view} />
          ) : top === "add" ? null : (
            <>
              <EmptyPicture icons={["archive-box", "barcode-label", "hourglass"]} />
              <p className={styles.empty}>{t("admin.storage.storage.no_rooms_or_shelves_yet")}</p>
            </>
          )}
        </>
      )}
    </>
  );
}

/** "36 folders", "20 boxes", or "5 inside" when they are of other or several kinds. */
function insideText(inside: readonly StorageLocation[], view: StorageView): string {
  const count = inside.length;
  const kinds = new Set(
    inside.map((l) => (l.level === undefined ? "" : (view.levels.levels[l.level] ?? ""))),
  );
  const kind = kinds.size === 1 ? [...kinds][0]?.toLowerCase() : "";
  if (kind === "box") return t("admin.storage.places.n_boxes", { count });
  if (kind === "folder") return t("admin.storage.places.n_folders", { count });
  if (kind === "shelf") return t("admin.storage.places.n_shelves", { count });
  return t("admin.storage.places.n_inside", { count });
}

/** "2 rooms, 20 boxes, 36 folders", or "58 places" when the levels have names of their own. */
function everywhereText(view: StorageView): string {
  const count = view.locations.length;
  const words: string[] = [];
  let counted = 0;
  view.levels.levels.forEach((level, i) => {
    const there = view.locations.filter((l) => l.location.level === i).map((l) => l.location);
    if (there.length === 0) return;
    if (level.toLowerCase() === "room") {
      words.push(t("admin.storage.places.n_rooms", { count: there.length }));
    } else if (["shelf", "box", "folder"].includes(level.toLowerCase())) {
      words.push(insideText(there, view));
    } else return;
    counted += there.length;
  });
  return counted === count ? words.join(", ") : t("admin.storage.places.n_places", { count });
}

/** What folders in no box are called; an organization without boxes has no box to name. */
function looseName(view: StorageView): string {
  return view.levels.levels.at(-2)?.toLowerCase() === "box"
    ? t("admin.storage.places.not_in_a_box")
    : t("admin.storage.places.not_in_anything");
}

const batchName = (row: Extract<TreeRow, { type: "batch" }>): string =>
  row.name === null
    ? t("admin.storage.places.from_to", { from: row.from, to: row.to })
    : row.name.toLowerCase() === "box"
      ? t("admin.storage.places.boxes_from_to", { from: row.from, to: row.to })
      : `${row.name} ${row.from}–${row.to}`.trim();

function Places(props: { readonly view: StorageView }) {
  const { view } = props;
  const site = useStorageSite();
  const navigate = useNavigate();
  const [search] = useSearchParams();
  const childrenOf = useMemo(() => byParent(view.locations), [view]);
  const byId = useMemo(
    () => new Map(view.locations.map((l) => [l.location.id, l.location])),
    [view],
  );
  const pathOf = useMemo(() => pathsOf(view), [view]);
  const loose = useMemo(() => looseOnes(view, childrenOf), [view, childrenOf]);
  const [toggled, setToggled] = useState<ReadonlyMap<string, boolean>>(new Map());
  const [text, setText] = useState("");
  const [problem, setProblem] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const asked = search.get("place");
  const missing = asked !== null && asked !== LOOSE && !byId.has(asked);
  const first = (childrenOf.get(null) ?? []).find((l) => !isLeaf(l, view, childrenOf));
  const hereId = asked !== null && !missing ? asked : (first?.id ?? LOOSE);
  const here = byId.get(hereId);
  // A folder shows beside the list with its box marked in it.
  const marked =
    here === undefined
      ? LOOSE
      : isLeaf(here, view, childrenOf)
        ? (here.parentId ?? LOOSE)
        : here.id;
  const onPath = keysTo(marked, view, childrenOf);
  const isOpen = (key: string) => toggled.get(key) ?? onPath.has(key);
  const rows = treeRows(view, childrenOf, isOpen, onPath);
  const found = useMemo(() => findPlaces(view, pathOf, text), [view, pathOf, text]);
  const searching = text.trim() !== "";
  const heading = useRef<HTMLHeadingElement>(null);
  const goToHeading = useRef(false);
  useEffect(() => {
    if (!goToHeading.current) return;
    goToHeading.current = false;
    heading.current?.focus();
  }, [hereId]);
  // The marked place is in sight in the list, which scrolls on its own; the page doesn't move.
  const list = useRef<HTMLUListElement>(null);
  useEffect(() => {
    const box = list.current;
    const row = box?.querySelector<HTMLElement>("[aria-current]")?.closest("li");
    if (box === null || row === null || row === undefined) return;
    const under = row.offsetTop + row.offsetHeight - (box.scrollTop + box.clientHeight);
    if (row.offsetTop >= box.scrollTop && under <= 0) return;
    const top = under > 0 ? box.scrollTop + under : row.offsetTop;
    // From the top of a row, so none is left too thin to press.
    const start = [...box.children].find((li) => li instanceof HTMLElement && li.offsetTop >= top);
    box.scrollTop = start instanceof HTMLElement ? start.offsetTop : top;
  }, [marked]);

  /** Before another place shows: what is open stays open, so the list never jumps under the hand. */
  function leaving(to: string, focus: boolean) {
    const next = new Map(toggled);
    for (const key of onPath) if (!next.has(key)) next.set(key, true);
    for (const key of keysTo(to, view, childrenOf)) next.set(key, true);
    setToggled(next);
    setText("");
    setProblem(null);
    goToHeading.current = focus && to !== hereId;
  }

  async function find(event: SyntheticEvent) {
    event.preventDefault();
    const code = text.trim();
    if (code === "") return;
    const only = withBarcode(view, code) ?? (found.length === 1 ? found[0] : undefined);
    if (only !== undefined) {
      leaving(only.id, true);
      void navigate(placePath(only.id));
      return;
    }
    if (found.length > 0) return;
    // Not in what this page read: a colleague may have added it since.
    setBusy(true);
    setProblem(null);
    try {
      const { location } = await findBarcode(code, site);
      void navigate(containerPath(location.id));
    } catch (error) {
      setProblem(
        error instanceof ApiError && error.status === 404
          ? t("admin.storage.container.no_container_has_the_barcode_code", { code })
          : problemText(error),
      );
    } finally {
      setBusy(false);
    }
  }

  const toggle = (key: string) => () => {
    setToggled(new Map(toggled).set(key, !isOpen(key)));
  };
  // On a narrow screen what was chosen is under the list, so the focus goes to it.
  const narrow = () =>
    typeof window.matchMedia === "function" && window.matchMedia("(max-width: 860px)").matches;

  return (
    <>
      <form
        className={css.find}
        role="search"
        aria-label={t("admin.storage.places.find")}
        onSubmit={(e) => void find(e)}
      >
        <TextInput
          label={t("admin.storage.places.find_help")}
          value={text}
          onChange={(value) => {
            setText(value);
            setProblem(null);
          }}
          maxLength={200}
          name="find"
        />
        <Button variant="secondary" type="submit" isDisabled={busy}>
          {t("admin.storage.container.find")}
        </Button>
      </form>
      {problem === null ? null : (
        <Note tone="amber" alert>
          {problem}
        </Note>
      )}
      {missing ? (
        <Note tone="amber" alert>
          {t("admin.storage.container.there_is_no_such_place")}
        </Note>
      ) : null}
      <div className={css.split}>
        <nav className={css.side} aria-label={t("admin.storage.places.places")}>
          <div className={css.sideTitle}>
            <h2 className={styles.sectionTitle}>{t("admin.storage.places.places")}</h2>
            <p className={styles.meta}>{everywhereText(view)}</p>
          </div>
          <ul ref={list} className={css.tree} aria-label={t("admin.storage.storage.locations")}>
            {rows.map((row) =>
              row.type === "batch" ? (
                <li
                  key={row.key}
                  className={`${css.row} ${row.holds && !row.open ? css.holds : ""}`}
                  style={{ marginInlineStart: row.depth * 20 }}
                >
                  <button
                    type="button"
                    className={`${css.name} ${css.batch}`}
                    aria-expanded={row.open}
                    onClick={toggle(row.key)}
                  >
                    <Mark open={row.open} />
                    <span style={{ flex: 1 }}>{batchName(row)}</span>{" "}
                    <span className={css.count}>
                      {row.name?.toLowerCase() === "box"
                        ? t("admin.storage.places.n_boxes", { count: row.count })
                        : t("admin.storage.places.n_places", { count: row.count })}
                    </span>
                  </button>
                </li>
              ) : (
                <li
                  key={row.key}
                  className={`${css.row} ${row.key === marked ? css.here : ""}`}
                  style={{ marginInlineStart: row.depth * 20 }}
                >
                  {row.open === undefined ? null : (
                    <button
                      type="button"
                      className={css.toggle}
                      aria-expanded={row.open}
                      aria-label={
                        row.open
                          ? t("admin.storage.places.close_name", { name: row.location.name })
                          : t("admin.storage.places.open_name", { name: row.location.name })
                      }
                      onClick={toggle(row.key)}
                    >
                      <Mark open={row.open} />
                    </button>
                  )}
                  <Link
                    className={`${css.name} ${row.open === undefined ? css.alone : ""}`}
                    to={placePath(row.key)}
                    aria-current={row.key === marked ? "true" : undefined}
                    onClick={() => {
                      leaving(row.key, narrow());
                    }}
                  >
                    <span>{row.location.name}</span> <Count count={row.count} />
                  </Link>
                </li>
              ),
            )}
            {loose.length === 0 ? null : (
              <li className={`${css.row} ${marked === LOOSE ? css.here : ""}`}>
                <Link
                  className={`${css.name} ${css.alone}`}
                  to={placePath(LOOSE)}
                  aria-current={marked === LOOSE ? "true" : undefined}
                  onClick={() => {
                    leaving(LOOSE, narrow());
                  }}
                >
                  <span>{looseName(view)}</span> <Count count={loose.length} />
                </Link>
              </li>
            )}
          </ul>
        </nav>
        {searching ? (
          <section className={css.pane} aria-labelledby="storage-found">
            <h2 id="storage-found" className={css.title} aria-live="polite">
              {found.length > MAX_FOUND
                ? t("admin.storage.places.first_of", { shown: MAX_FOUND, count: found.length })
                : t("admin.storage.places.n_matches", { count: found.length })}
            </h2>
            <ul className={css.found} aria-labelledby="storage-found">
              {found.slice(0, MAX_FOUND).map((l) => (
                <li key={l.id}>
                  <Link
                    className={css.open}
                    to={placePath(l.id)}
                    onClick={() => {
                      leaving(l.id, true);
                    }}
                    style={{ flex: "0 1 220px", minHeight: 44 }}
                  >
                    {l.name}
                  </Link>
                  <span className={styles.meta}>
                    {[pathOf(l.parentId), containerText(l, view)]
                      .filter((x) => x !== "")
                      .join(" · ")}
                  </span>
                </li>
              ))}
            </ul>
            <div>
              <Button
                variant="link"
                onPress={() => {
                  setText("");
                }}
              >
                {t("admin.storage.places.clear")}
              </Button>
            </div>
          </section>
        ) : (
          <Pane
            key={hereId}
            view={view}
            childrenOf={childrenOf}
            pathOf={pathOf}
            here={here}
            inside={here === undefined ? loose : (childrenOf.get(here.id) ?? [])}
            siblings={
              here === undefined
                ? []
                : here.parentId === undefined
                  ? loose
                  : (childrenOf.get(here.parentId) ?? [])
            }
            heading={heading}
            onGo={(id) => {
              leaving(id, true);
            }}
          />
        )}
      </div>
    </>
  );
}

function Mark(props: { readonly open: boolean }) {
  return (
    <svg
      viewBox="0 0 12 12"
      width="12"
      height="12"
      fill="none"
      stroke="currentColor"
      strokeWidth="2"
      strokeLinecap="round"
      strokeLinejoin="round"
      aria-hidden="true"
      focusable="false"
      style={{ flex: "0 0 auto", marginInline: 10 }}
    >
      <path d={props.open ? "M2 4l4 4 4-4" : "M4 2l4 4-4 4"} />
    </svg>
  );
}

function Count(props: { readonly count: number }) {
  return (
    <span className={css.count}>
      <span aria-hidden="true">{props.count}</span>
      <span className="visually-hidden">
        {t("admin.storage.places.n_inside", { count: props.count })}
      </span>
    </span>
  );
}

/** The places a place is in, the outermost first. */
function placesAbove(here: StorageLocation, view: StorageView): readonly StorageLocation[] {
  const byId = new Map(view.locations.map((l) => [l.location.id, l.location]));
  const above: StorageLocation[] = [];
  let up = here.parentId === undefined ? undefined : byId.get(here.parentId);
  while (up !== undefined && !above.includes(up)) {
    above.unshift(up);
    up = up.parentId === undefined ? undefined : byId.get(up.parentId);
  }
  return above;
}

type Panel = "add" | "change" | "move" | "label" | "movePicked" | "labelPicked" | null;

/** One place: where it is, what can be done with it, what is inside it and the records in it. */
function Pane(props: {
  readonly view: StorageView;
  readonly childrenOf: ChildrenOf;
  readonly pathOf: (id: string | undefined) => string;
  /** Undefined for the folders in no box. */
  readonly here: StorageLocation | undefined;
  readonly inside: readonly StorageLocation[];
  readonly siblings: readonly StorageLocation[];
  readonly heading: React.RefObject<HTMLHeadingElement | null>;
  readonly onGo: (id: string) => void;
}) {
  const { view, here, inside, onGo, pathOf, childrenOf, siblings, heading } = props;
  const [panel, setPanel] = useState<Panel>(null);
  const [picks, setPicks] = useState<ReadonlySet<string>>(new Set());
  const [done, setDone] = useState<string | null>(null);
  // Only what is still here: a picked one a colleague moved meanwhile is no longer picked.
  const picked = inside.filter((l) => picks.has(l.id));
  const name = here?.name ?? looseName(view);
  const leaf = here !== undefined && isLeaf(here, view, childrenOf);
  const own = here !== undefined && here.kind !== "external";
  const above = here === undefined ? [] : placesAbove(here, view);
  const facts = [
    here !== undefined && here.kind !== "storage" ? KIND_LABELS[here.kind] : "",
    inside.length > 0 ? insideText(inside, view) : "",
    here === undefined ? "" : containerText(here, view),
  ].filter((f) => f !== "");
  const show = (which: Panel) => () => {
    setDone(null);
    setPanel(panel === which ? null : which);
  };
  const close = () => {
    setPanel(null);
  };
  const moved = (words: string) => {
    setPanel(null);
    setPicks(new Set());
    setDone(words);
  };
  const at = here === undefined ? -1 : siblings.findIndex((l) => l.id === here.id);
  const before = leaf && at > 0 ? siblings[at - 1] : undefined;
  const after = leaf && at >= 0 ? siblings[at + 1] : undefined;

  return (
    <section className={css.pane} aria-labelledby="storage-place">
      {above.length === 0 ? null : (
        <nav aria-label={t("admin.storage.places.where_it_is")}>
          <ol className={css.crumbs}>
            {above.map((l) => (
              <li key={l.id}>
                <Link
                  className={css.open}
                  style={{ minHeight: 44, paddingInlineEnd: 0 }}
                  to={placePath(l.id)}
                  onClick={() => {
                    onGo(l.id);
                  }}
                >
                  {l.name}
                </Link>
                <span aria-hidden="true">›</span>
              </li>
            ))}
            <li>{name}</li>
          </ol>
        </nav>
      )}
      <div className={css.top}>
        <div>
          <h2 id="storage-place" className={css.title} ref={heading} tabIndex={-1}>
            {name}
          </h2>
          {facts.length === 0 ? null : <p className={styles.meta}>{facts.join(" · ")}</p>}
        </div>
        {here === undefined ? null : (
          <>
            {!own || leaf ? null : (
              <Button
                variant="secondary"
                onPress={show("add")}
                expanded={panel === "add"}
                aria-label={t("admin.storage.places.add_inside_name", { name })}
              >
                {t("admin.storage.storage.add_inside")}
              </Button>
            )}
            {!own || here.level === undefined ? null : (
              <Button
                variant="secondary"
                onPress={show("move")}
                expanded={panel === "move"}
                aria-label={t("admin.storage.places.move_name", { name })}
              >
                {t("admin.storage.places.move")}
              </Button>
            )}
            <Button
              variant="secondary"
              onPress={show("label")}
              expanded={panel === "label"}
              aria-label={t("admin.storage.places.print_label_for", { name })}
            >
              {t("admin.storage.places.print_label")}
            </Button>
            <Button
              variant="secondary"
              onPress={show("change")}
              expanded={panel === "change"}
              aria-label={t("admin.storage.storage.change_existing", { existing: name })}
            >
              {t("admin.storage.storage.change")}
            </Button>
          </>
        )}
      </div>
      {here?.note === undefined ? null : <p className={styles.meta}>{here.note}</p>}
      {done === null ? null : <Note tone="green">{done}</Note>}
      {here !== undefined && panel === "add" ? (
        <LocationForm view={view} parentId={here.id} onDone={close} />
      ) : null}
      {here !== undefined && panel === "change" ? (
        <LocationForm view={view} existing={here} onDone={close} />
      ) : null}
      {here !== undefined && panel === "move" ? (
        <Move view={view} pathOf={pathOf} moving={[here]} onMoved={moved} onCancel={close} />
      ) : null}
      {here !== undefined && panel === "label" ? (
        <LabelPrinter
          title={t("admin.storage.container.print_a_label_for_this")}
          help={t("admin.storage.container.its_name_where_it_is")}
          locationIds={[here.id]}
          recordIds={[]}
          fileName={t("admin.storage.container.label_location", { location: here.name })}
        />
      ) : null}
      {inside.length === 0 ? null : (
        <>
          <div className={css.bar} {...(picked.length > 0 ? { "data-picked": "" } : {})}>
            <label className={css.pickAll}>
              <input
                type="checkbox"
                checked={picked.length === inside.length}
                onChange={(e) => {
                  setPicks(new Set(e.currentTarget.checked ? inside.map((l) => l.id) : []));
                }}
              />
              {t("admin.storage.places.pick_all")}
            </label>
            {picked.length === 0 ? null : (
              <>
                <span className={styles.meta} role="status">
                  {t("admin.storage.places.n_picked", { count: picked.length })}
                </span>
                {picked.some((l) => l.level === undefined) ? null : (
                  <Button
                    variant="link"
                    onPress={show("movePicked")}
                    expanded={panel === "movePicked"}
                  >
                    {t("admin.storage.places.move_them")}
                  </Button>
                )}
                <Button
                  variant="link"
                  onPress={show("labelPicked")}
                  expanded={panel === "labelPicked"}
                >
                  {t("admin.storage.places.print_their_labels")}
                </Button>
              </>
            )}
          </div>
          {picked.length > 0 && panel === "movePicked" ? (
            <Move view={view} pathOf={pathOf} moving={picked} onMoved={moved} onCancel={close} />
          ) : null}
          {picked.length > 0 && panel === "labelPicked" ? (
            <LabelPrinter
              title={t("admin.storage.places.print_their_labels")}
              help={t("admin.storage.boxes.each_one_s_name_where")}
              locationIds={picked.map((l) => l.id)}
              recordIds={[]}
              fileName={t("admin.storage.boxes.container_labels")}
            />
          ) : null}
          <ul className={css.tiles} aria-labelledby="storage-place">
            {inside.map((l) => {
              const count = childrenOf.get(l.id)?.length ?? 0;
              const kind = l.level === undefined ? "" : (view.levels.levels[l.level] ?? "");
              // "Folder" once in the line above is enough; the name read aloud keeps it.
              const short =
                isLeaf(l, view, childrenOf) && kind !== "" && l.name.startsWith(`${kind} `);
              return (
                <li key={l.id} className={`${css.tile} ${picks.has(l.id) ? css.picked : ""}`}>
                  <label className={css.pick}>
                    <input
                      type="checkbox"
                      checked={picks.has(l.id)}
                      aria-label={t("admin.storage.boxes.pick_path", { path: l.name })}
                      onChange={(e) => {
                        const next = new Set(picks);
                        if (e.currentTarget.checked) next.add(l.id);
                        else next.delete(l.id);
                        setPicks(next);
                      }}
                    />
                  </label>
                  <Link
                    className={css.open}
                    to={placePath(l.id)}
                    onClick={() => {
                      onGo(l.id);
                    }}
                  >
                    <span>
                      {short ? (
                        <>
                          <span className="visually-hidden">{kind}</span>{" "}
                          {l.name.slice(kind.length + 1)}
                        </>
                      ) : (
                        l.name
                      )}
                    </span>{" "}
                    {count === 0 ? null : (
                      <span className={css.count}>
                        {insideText(childrenOf.get(l.id) ?? [], view)}
                      </span>
                    )}
                  </Link>
                </li>
              );
            })}
          </ul>
        </>
      )}
      {here === undefined ? null : <RecordsIn here={here} quiet={inside.length > 0} />}
      {before === undefined && after === undefined ? null : (
        <nav className={css.beside} aria-label={t("admin.storage.places.next_to_it")}>
          {[before, after].map((l, i) =>
            l === undefined ? (
              <span key={i} />
            ) : (
              <Link
                key={l.id}
                className={css.open}
                style={{ flex: "0 1 auto", minHeight: 44 }}
                to={placePath(l.id)}
                onClick={() => {
                  onGo(l.id);
                }}
              >
                {i === 0
                  ? t("admin.storage.places.previous_name", { name: l.name })
                  : t("admin.storage.places.next_name", { name: l.name })}
              </Link>
            ),
          )}
        </nav>
      )}
      {here === undefined ? null : (
        <p className={styles.tapLinks}>
          <TextLink href={containerPath(here.id)}>{t("admin.storage.places.whole_page")}</TextLink>
        </p>
      )}
    </section>
  );
}

/** The records that sit straight in a place; for one with places inside, only when it has some. */
function RecordsIn(props: { readonly here: StorageLocation; readonly quiet: boolean }) {
  const contents = useContents(props.here.id, false);
  const records = contents.data?.records ?? [];
  if (contents.error !== null) return <StorageProblem error={contents.error} />;
  if (contents.data === undefined) {
    return props.quiet ? null : <p role="status">{t("admin.storage.container.loading")}</p>;
  }
  if (records.length === 0 && props.quiet) return null;
  return (
    <>
      <h3 className={styles.sectionTitle}>{t("admin.storage.container.records_in_it")}</h3>
      {records.length === 0 ? (
        <p className={styles.empty}>{t("admin.storage.container.no_records_you_can_see")}</p>
      ) : (
        <ul
          className={css.found}
          aria-label={t("admin.storage.container.records_in_location", {
            location: props.here.name,
          })}
        >
          {records.map((r) => {
            const title = r.title === "" ? t("admin.storage.container.a_record") : r.title;
            const href = r.siteId === null ? undefined : recordPath(r.siteId, r.recordId);
            return (
              <li key={r.recordId}>
                {href === undefined ? (
                  <span>{title}</span>
                ) : (
                  <TextLink href={href}>{title}</TextLink>
                )}
                {r.position === null ? null : <span className={styles.meta}>{r.position}</span>}
              </li>
            );
          })}
        </ul>
      )}
    </>
  );
}

/** Puts one place, or several, in another, in one save: all or none. */
function Move(props: {
  readonly view: StorageView;
  readonly pathOf: (id: string | undefined) => string;
  readonly moving: readonly StorageLocation[];
  readonly onMoved: (words: string) => void;
  readonly onCancel: () => void;
}) {
  const { view, moving, pathOf } = props;
  const queries = useQueryClient();
  // As they were when this opened, with their versions (S-1885).
  const [versions] = useState(
    () => new Map(view.locations.map((l) => [l.location.id, l.version] as const)),
  );
  const [to, setTo] = useState<string | null>(null);
  const [problem, setProblem] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const count = moving.length;
  const places = useMemo(
    () =>
      placesFor(view, moving)
        .map((l) => ({ id: l.id, label: pathOf(l.id) }))
        .sort((a, b) => a.label.localeCompare(b.label, "en", { numeric: true })),
    [view, moving, pathOf],
  );
  const options = moving.some((l) => l.parentId !== undefined)
    ? [...places, { id: "", label: t("admin.storage.places.not_in_anything") }]
    : places;
  const only = moving[0];

  async function save() {
    if (to === null) {
      setProblem(t("admin.storage.boxes.choose_where_they_go"));
      return;
    }
    setBusy(true);
    setProblem(null);
    try {
      await saveLocations(
        moving.map((l) => {
          const fields: Record<string, unknown> = Object.fromEntries(
            Object.entries(l).filter(
              ([key]) => key !== "id" && key !== "organizationId" && key !== "parentId",
            ),
          );
          if (to !== "") fields.parentId = to;
          return {
            locationId: l.id,
            expectedVersion: versions.get(l.id) ?? 0,
            location: fields as unknown as LocationFields,
          };
        }),
      );
      await queries.invalidateQueries({ queryKey: STORAGE_KEY });
      props.onMoved(
        to === ""
          ? t("admin.storage.places.taken_out_n", { count })
          : t("admin.storage.places.moved_n", { count, name: pathOf(to) }),
      );
    } catch (error) {
      setProblem(errorText(error));
      if (error instanceof ApiError && error.status === 412) {
        await queries.invalidateQueries({ queryKey: STORAGE_KEY });
      }
    } finally {
      setBusy(false);
    }
  }

  return (
    <fieldset className={styles.fieldset}>
      <legend className={styles.legend}>
        {count === 1 && only !== undefined
          ? t("admin.storage.places.move_name", { name: only.name })
          : t("admin.storage.places.move_n", { count })}
      </legend>
      {options.length === 0 ? (
        <p className={styles.meta}>{t("admin.storage.places.nowhere_to_go")}</p>
      ) : (
        <Choice
          label={t("admin.storage.places.move_to")}
          value={to ?? "\u0001"}
          options={options}
          onChange={setTo}
          help={t("admin.storage.boxes.everything_in_them_moves_with")}
        />
      )}
      {problem === null ? null : (
        <Note tone="amber" alert>
          {problem}
        </Note>
      )}
      <div className={styles.actions}>
        {options.length === 0 ? null : (
          <Button variant="primary" onPress={() => void save()} isDisabled={busy}>
            {t("admin.storage.places.move")}
          </Button>
        )}
        <Button variant="secondary" onPress={props.onCancel} isDisabled={busy}>
          {t("admin.storage.storage.cancel")}
        </Button>
      </div>
    </fieldset>
  );
}
