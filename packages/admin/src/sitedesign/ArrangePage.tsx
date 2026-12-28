/**
 * Design › Pages › one of the pages Oculus draws itself (T-205f): its parts
 * in the order visitors see them. Each can be dragged by its handle or moved
 * with the arrows; one with a lock always stays, any other can be taken off
 * and put back; some have wording of their own; and headings, text, links and
 * pictures can be added between them, or a picture beside one of them
 * (S-1120, PartPicture.tsx). Beside it, a sketch of the page.
 *
 * Kept with the site's header and footer, so it is saved as part of their
 * draft and shows once the design is published. The parts, and which are
 * locked, are core's list (page-part-list.ts); the server checks the same.
 */
import { useRef, useState, type PointerEvent, type ReactNode } from "react";
import { useParams } from "react-router";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import {
  CLOSED_PAGE_KEYS,
  MAX_ADDED_BLOCKS,
  PAGE_PARTS,
  isArrangedPageKey,
  type ArrangedPageKey,
  type PagePart,
} from "@oculus/core/page-part-list";
import { STANDARD_PAGES } from "@oculus/core/standard-page-list";
import { useSaved } from "./saved";
import { saveDraftPart, useDraftStart } from "./draftStart";
import { api, problemText } from "../api";
import { Button, Note, TextLink } from "../components/ui";
import { t } from "../i18n";
import { TextInput } from "../records/controls";
import records from "../records/Records.module.css";
import { Problems } from "../settings/Settings";
import settings from "../settings/Settings.module.css";
import styles from "./ArrangePage.module.css";
import { newKey, reasonsAt, standardName } from "./links";
import {
  BlockFields,
  blockOf,
  blockRowOf,
  emptyBlock,
  siteHeaderFooterKey,
  type BlockRow,
} from "./PagesTab";
import { PartPictureFields, PartPictureSketch, type Side } from "./PartPicture";
import { designDraftKey, useSiteDesignDraft } from "./designDraft";
import type {
  HeaderFooterDraftView,
  PageEntry,
  SiteDesignDraft,
  SiteHeaderFooter,
  SiteHeaderFooterView,
} from "./types";

/** One row being edited: a part of the page, or something added to it. */
type Row =
  | { readonly key: number; readonly part: PagePart; readonly words: string }
  | { readonly key: number; readonly block: BlockRow; readonly beside?: Side };

const ADDED = ["heading", "text", "links", "media"] as const;

const partName = (key: string) => t(`page_parts.name.${key}`);
const nameOf = (row: Row): string =>
  "part" in row ? partName(row.part.key) : t(`page_parts.add.${row.block.type}`);

/** Its address, or for a page with none of its own, when it is shown. */
function whereOf(key: ArrangedPageKey): string {
  const address = STANDARD_PAGES.find((p) => p.key === key)?.address ?? "";
  return address === "" ? t(`page_list.where.${key}`) : address;
}

/** The rows to start from, and the parts left off: as stored, else as the page usually is. */
function startOf(page: ArrangedPageKey, stored: readonly PageEntry[] | undefined) {
  const parts = (PAGE_PARTS[page] as readonly PagePart[]).filter((p) => p.retired !== true);
  const rows: Row[] = [];
  const off: PagePart[] = [];
  const usual = parts.map((p): PageEntry => ({ part: p.key }));
  for (const entry of stored ?? usual) {
    if ("block" in entry) {
      const { block, beside } = entry;
      rows.push({
        key: newKey(),
        block: blockRowOf(block),
        ...(beside === undefined ? {} : { beside }),
      });
    } else {
      const part = parts.find((p) => p.key === entry.part);
      if (part === undefined) continue;
      if (entry.off === true) off.push(part);
      else rows.push({ key: newKey(), part, words: entry.words ?? "" });
    }
  }
  return { rows, off };
}

/** The rows as they are saved: every part of the page, those left off said to be. */
function entriesOf(rows: readonly Row[], off: readonly PagePart[]): PageEntry[] {
  return [
    ...rows.map((row): PageEntry => {
      if ("block" in row) {
        const { beside } = row;
        return { block: blockOf(row.block), ...(beside === undefined ? {} : { beside }) };
      }
      const words = row.words.trim();
      return { part: row.part.key, ...(words === "" ? {} : { words }) };
    }),
    ...off.map((part): PageEntry => ({ part: part.key, off: true })),
  ];
}

export function ArrangePage() {
  const { siteId = "", pageKey = "" } = useParams();
  const design = useSiteDesignDraft(siteId);
  const live = useQuery({
    queryKey: siteHeaderFooterKey(siteId),
    queryFn: () =>
      api<SiteHeaderFooterView>(`/api/sites/${encodeURIComponent(siteId)}/header-footer`),
  });
  const back = <TextLink href={`/sites/${siteId}/design/pages`}>{t("page_parts.back")}</TextLink>;
  if (!isArrangedPageKey(pageKey)) {
    return (
      <>
        {back}
        <Note tone="amber">{t("page_parts.no_such_page")}</Note>
      </>
    );
  }
  const error = design.error ?? live.error;
  if (design.data === undefined || live.data === undefined) {
    return (
      <>
        {back}
        {error === null ? (
          <p role="status">{t("page_parts.loading")}</p>
        ) : (
          <Note tone="amber" alert>
            {problemText(error)}
          </Note>
        )}
      </>
    );
  }
  const draft = design.data.draft.headerFooter ?? null;
  return (
    <>
      {back}
      <div>
        <h1 className={records.pageTitle}>{standardName(pageKey)}</h1>
        <p className={records.lead}>{whereOf(pageKey)}</p>
      </div>
      <Editor
        key={`${siteId} ${pageKey}`}
        siteId={siteId}
        page={pageKey}
        draft={draft}
        live={live.data.version}
        start={draft?.headerFooter ?? live.data.headerFooter}
      />
    </>
  );
}

function Editor(props: {
  readonly siteId: string;
  readonly page: ArrangedPageKey;
  readonly draft: HeaderFooterDraftView | null;
  readonly live: number;
  readonly start: SiteHeaderFooter;
}) {
  const { siteId, page, draft, start } = props;
  const queries = useQueryClient();
  const from = useDraftStart(draft, props.live);
  const [{ rows, off }, setParts] = useState(() => startOf(page, start.pageParts?.[page]));
  const [open, setOpen] = useState<number>();
  const [said, setSaid] = useState("");
  const { saved, changed, sent, done } = useSaved();
  // Words only on a page seen by people the site is closed to: a link would lead nowhere,
  // and a picture wouldn't be sent.
  const addable = CLOSED_PAGE_KEYS.has(page)
    ? ADDED.filter((type) => type === "heading" || type === "text")
    : ADDED;
  const added = rows.filter((r) => "block" in r).length;

  const save = useMutation({
    mutationFn: async (entries: readonly PageEntry[] | undefined) => {
      const others = Object.entries(start.pageParts ?? {}).filter(([key]) => key !== page);
      const parts = Object.fromEntries([
        ...others,
        ...(entries === undefined ? [] : [[page, entries] as const]),
      ]);
      const reply = await saveDraftPart<{ headerFooter: HeaderFooterDraftView }>(
        siteId,
        "header-footer",
        { ...start, pageParts: Object.keys(parts).length === 0 ? null : parts },
        from.start,
      );
      from.saved(reply.headerFooter);
      queries.setQueryData<{ draft: SiteDesignDraft }>(designDraftKey(siteId), (old) => ({
        draft: { theme: null, ...old?.draft, headerFooter: reply.headerFooter },
      }));
    },
    onSuccess: () => {
      done();
    },
  });

  function change(next: { rows?: readonly Row[]; off?: readonly PagePart[] }, words = "") {
    changed();
    // Not while it is on its way: its answer is still wanted, and no second one goes meanwhile.
    if (!save.isPending) save.reset();
    setSaid(words);
    setParts((old) => ({ rows: [...(next.rows ?? old.rows)], off: [...(next.off ?? old.off)] }));
  }
  function moveTo(from: number, to: number) {
    const row = rows[from];
    if (row === undefined || to < 0 || to >= rows.length || from === to) return;
    const list = rows.filter((_, i) => i !== from);
    list.splice(to, 0, row);
    change(
      { rows: list },
      t("page_parts.moved", { name: nameOf(row), n: to + 1, count: rows.length }),
    );
  }
  function takeOff(row: Row) {
    change(
      {
        rows: rows.filter((r) => r.key !== row.key),
        ...("part" in row ? { off: [...off, row.part] } : {}),
      },
      t("page_parts.taken_off", { name: nameOf(row) }),
    );
  }
  function add(row: Row) {
    change(
      {
        rows: [...rows, row],
        ...("part" in row ? { off: off.filter((p) => p.key !== row.part.key) } : {}),
      },
      t("page_parts.added", { name: nameOf(row) }),
    );
    setOpen(row.key);
  }
  const edit = (row: Row) => {
    change({ rows: rows.map((r) => (r.key === row.key ? row : r)) });
  };

  // Dragging by the handle: the row follows the pointer over the others. The arrows do the same.
  const dragged = useRef<number>(undefined);
  const drag = {
    onPointerMove: (event: PointerEvent) => {
      const from = rows.findIndex((r) => r.key === dragged.current);
      if (from < 0) return;
      const over = document
        .elementFromPoint(event.clientX, event.clientY)
        ?.closest<HTMLElement>("[data-row]")?.dataset.row;
      const to = rows.findIndex((r) => String(r.key) === over);
      if (to >= 0) moveTo(from, to);
    },
    onPointerUp: () => {
      dragged.current = undefined;
    },
    onPointerCancel: () => {
      dragged.current = undefined;
    },
  };

  return (
    <form
      onSubmit={(event) => {
        event.preventDefault();
        sent();
        save.mutate(entriesOf(rows, off));
      }}
    >
      <div className={styles.columns}>
        <section className={styles.parts} aria-labelledby="parts-title">
          <h2 id="parts-title" className={records.sectionTitle}>
            {t("page_parts.title")}
          </h2>
          <p className={records.meta}>{t("page_parts.lead")}</p>
          <ol className={styles.list}>
            {rows.map((row, i) => {
              const name = nameOf(row);
              const isOpen = open === row.key;
              const locked = "part" in row && row.part.locked === true;
              const reasons = reasonsAt(save.error, ["headerFooter", "pageParts", page, i]);
              return (
                <li key={row.key} data-row={row.key} className={styles.row}>
                  <div className={styles.line}>
                    <span
                      className={styles.grip}
                      aria-hidden="true"
                      onPointerDown={(event) => {
                        event.preventDefault();
                        event.currentTarget.setPointerCapture(event.pointerId);
                        dragged.current = row.key;
                      }}
                      {...drag}
                    >
                      <Dots />
                    </span>
                    <button
                      type="button"
                      className={styles.name}
                      aria-expanded={isOpen}
                      onClick={() => {
                        setOpen(isOpen ? undefined : row.key);
                      }}
                    >
                      {name}
                      {locked ? (
                        <>
                          {" "}
                          <Lock />
                        </>
                      ) : null}
                    </button>
                    <Arrow
                      label={t("page_parts.up", { name })}
                      isOff={i === 0}
                      onPress={() => {
                        moveTo(i, i - 1);
                      }}
                    >
                      ↑
                    </Arrow>
                    <Arrow
                      label={t("page_parts.down", { name })}
                      isOff={i === rows.length - 1}
                      onPress={() => {
                        moveTo(i, i + 1);
                      }}
                    >
                      ↓
                    </Arrow>
                  </div>
                  {isOpen ? (
                    <div className={styles.open}>
                      {"block" in row && row.block.type === "media" ? (
                        <PartPictureFields
                          siteId={siteId}
                          block={row.block}
                          beside={row.beside}
                          onChange={(block, beside) => {
                            const { key } = row;
                            edit({ key, block, ...(beside === undefined ? {} : { beside }) });
                          }}
                        />
                      ) : "block" in row ? (
                        <BlockFields
                          block={row.block}
                          siteId={siteId}
                          onChange={(block) => {
                            edit({ ...row, block });
                          }}
                        />
                      ) : (
                        <PartFields row={row} onChange={edit} />
                      )}
                      {locked ? (
                        <p className={records.meta}>{t("page_parts.why_locked")}</p>
                      ) : (
                        <Button
                          variant="secondary"
                          onPress={() => {
                            takeOff(row);
                          }}
                        >
                          {t("page_parts.take_off")}
                        </Button>
                      )}
                    </div>
                  ) : null}
                  {reasons.length === 0 ? null : <Note tone="amber">{reasons.join(" ")}</Note>}
                </li>
              );
            })}
          </ol>
          <h3 className={records.sectionTitle}>{t("page_parts.add")}</h3>
          <div className={settings.row}>
            {addable.map((type) => (
              <Button
                key={type}
                variant="secondary"
                isDisabled={added >= MAX_ADDED_BLOCKS}
                onPress={() => {
                  add({ key: newKey(), block: emptyBlock(type) });
                }}
              >
                {t(`page_parts.add.${type}`)}
              </Button>
            ))}
            {off.map((part) => (
              <Button
                key={part.key}
                variant="secondary"
                onPress={() => {
                  add({ key: newKey(), part, words: "" });
                }}
              >
                {partName(part.key)}
              </Button>
            ))}
          </div>
        </section>
        <Sketch siteId={siteId} rows={rows} open={open} />
      </div>
      <p className={styles.said} role="status">
        {said}
      </p>
      <Problems error={save.error} />
      {saved ? (
        <div aria-live="polite">
          <Note tone="green">{t("page_parts.saved")}</Note>
        </div>
      ) : null}
      <div className={records.actions}>
        <Button type="submit" variant="primary" isDisabled={save.isPending}>
          {t("page_parts.save")}
        </Button>
        <Button
          variant="secondary"
          isDisabled={save.isPending}
          onPress={() => {
            change(startOf(page, undefined), t("page_parts.put_back_done"));
            sent();
            save.mutate(undefined);
          }}
        >
          {t("page_parts.put_back")}
        </Button>
      </div>
    </form>
  );
}

/** What can be changed of a part of the page: its wording, or nothing, when Oculus fills it in. */
function PartFields(props: {
  readonly row: Extract<Row, { readonly part: PagePart }>;
  readonly onChange: (row: Row) => void;
}) {
  const { row } = props;
  const { key, words: max, site } = row.part;
  if (max === undefined) return <p className={records.meta}>{t("page_parts.filled_in")}</p>;
  const help = site === true ? "words_site" : key === "about" ? "words_type" : "words_help";
  return (
    <TextInput
      label={t("page_parts.words")}
      help={t(`page_parts.${help}`, { type: "{type}", site: "{site}" })}
      value={row.words}
      maxLength={max}
      onChange={(words) => {
        props.onChange({ ...row, words });
      }}
    />
  );
}

/** The page in outline: each part as a box in its place, with its wording. */
function Sketch(props: {
  readonly siteId: string;
  readonly rows: readonly Row[];
  readonly open: number | undefined;
}) {
  return (
    <section className={styles.sketch} aria-labelledby="sketch-title">
      <h2 id="sketch-title" className={records.sectionTitle}>
        {t("page_parts.sketch")}
      </h2>
      <p className={records.meta}>{t("page_parts.sketch_lead")}</p>
      <div className={styles.paper}>
        {props.rows.map((row) => (
          <div
            key={row.key}
            className={row.key === props.open ? `${styles.box} ${styles.chosen}` : styles.box}
          >
            <SketchOf siteId={props.siteId} row={row} />
          </div>
        ))}
      </div>
    </section>
  );
}

function SketchOf({ siteId, row }: { readonly siteId: string; readonly row: Row }): ReactNode {
  if ("part" in row) {
    const words = row.words.trim();
    return (
      <>
        <strong>{words === "" ? partName(row.part.key) : words}</strong>
        {row.part.key === "picture" ? <span className={styles.picture} /> : null}
        {row.part.key === "title" ? null : <span className={styles.lines} />}
      </>
    );
  }
  const { block } = row;
  if (block.type === "media") {
    return <PartPictureSketch siteId={siteId} block={block} beside={row.beside} />;
  }
  if (block.type === "links") {
    return <span className={styles.links}>{block.links.map((i) => i.label).join(" · ")}</span>;
  }
  return block.type === "heading" ? <strong>{block.text}</strong> : <span>{block.text}</span>;
}

function Arrow(props: {
  readonly label: string;
  readonly isOff: boolean;
  readonly onPress: () => void;
  readonly children: ReactNode;
}) {
  return (
    <button
      type="button"
      className={styles.arrow}
      aria-label={props.label}
      // Not `disabled`: the arrow keeps the keyboard's place when its row reaches the end.
      aria-disabled={props.isOff}
      onClick={props.isOff ? undefined : props.onPress}
    >
      {props.children}
    </button>
  );
}

function Dots() {
  return (
    <svg width="14" height="20" viewBox="0 0 14 20" fill="currentColor">
      {[4, 10, 16].map((y) => (
        <g key={y}>
          <circle cx="4" cy={y} r="1.8" />
          <circle cx="10" cy={y} r="1.8" />
        </g>
      ))}
    </svg>
  );
}

function Lock() {
  return (
    <svg
      className={styles.lock}
      width="18"
      height="18"
      viewBox="0 0 18 18"
      fill="none"
      stroke="currentColor"
      strokeWidth="2"
      role="img"
      aria-label={t("page_parts.locked")}
    >
      <rect x="3" y="8" width="12" height="8" rx="1.5" />
      <path d="M5.5 8V5.5a3.5 3.5 0 0 1 7 0V8" />
    </svg>
  );
}
