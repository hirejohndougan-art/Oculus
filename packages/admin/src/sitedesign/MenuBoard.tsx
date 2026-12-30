/**
 * One menu being made (S-2820, after design/2026-12-27-mockups, "Menus"):
 * what visitors see of it, what can be added on the left, and its items in
 * one list on the right. An item is moved by dragging its dots, up or down,
 * and to the right to put it under the one above; by the arrow keys on the
 * dots; or by the buttons under Edit. menuOrder.ts holds the rules.
 *
 * Everything an item can lead to is reached from "Change" (links.tsx), as
 * well as from what is added.
 */
import {
  useEffect,
  useId,
  useRef,
  useState,
  type KeyboardEvent,
  type PointerEvent as ReactPointerEvent,
  type ReactNode,
  type RefObject,
} from "react";
import { STANDARD_PAGES } from "@oculus/core/standard-page-list";
import { CheckboxButton, CheckboxField } from "react-aria-components";
import { Button, Note } from "../components/ui";
import { t } from "../i18n";
import records from "../records/Records.module.css";
import { TextInput } from "../records/controls";
import settings from "../settings/Settings.module.css";
import styles from "./MenuBoard.module.css";
import { LinkFields, linkRowOf, type LinkRow, type StandardChoice } from "./links";
import { newMenuRow, type MenuRow } from "./menu-tree";
import { lineOf, linesOf, nestItem, placeItem, stepItem } from "./menuOrder";
import { readPart, usePartList, usePartNames, useSettled, type ListedPart } from "./pageLists";
import { MAX_MENU_ITEMS, MAX_MENU_LABEL } from "./types";

/** The colors of the site's bar and foot, when they are known. */
export interface MenuColors {
  readonly back: string;
  readonly text: string;
}

export interface MenuBoardProps {
  readonly siteId: string;
  /** Its name, said to screen readers with its list. */
  readonly name: string;
  readonly rows: readonly MenuRow[];
  /** The footer's has none under another. */
  readonly nests: boolean;
  readonly standard: readonly StandardChoice[];
  /** Whose pages come first: an exhibit's own, or the site's. */
  readonly exhibitId?: string | undefined;
  /** Only that exhibit's pages are offered (T-207f). */
  readonly ownOnly?: boolean;
  readonly colors?: MenuColors | undefined;
  /** The server's reasons about an item: its place among those sent, and under it. */
  readonly problems: (top: number, child?: number) => readonly string[];
  readonly onChange: (next: (rows: readonly MenuRow[]) => readonly MenuRow[] | undefined) => void;
}

const nameOf = (label: string): string => (label.trim() === "" ? t("menus.no_name") : label);
const NONE: ReadonlySet<number> = new Set();

export function MenuBoard(props: MenuBoardProps) {
  const { siteId, rows, onChange } = props;
  const [folded, setFolded] = useState<ReadonlySet<number>>(NONE);
  const [editing, setEditing] = useState<number>();
  const [said, setSaid] = useState("");
  /** The menu before the last item was removed, to put it back. */
  const [before, setBefore] = useState<{ rows: readonly MenuRow[]; name: string }>();
  const add = useRef<HTMLHeadingElement>(null);
  const dragHelp = useId();
  // What its links to pages are called, and which exhibit one opens.
  const linked = rows.flatMap((r) => [r, ...r.children]).filter((r) => r.type === "page");
  const { names } = usePartNames(
    siteId,
    linked.map((r) => r.value),
  );

  /** Tells where an item is now, once it has moved. */
  const moved = (next: readonly MenuRow[] | undefined, key: number) => {
    if (next === undefined) return;
    onChange(() => next);
    setBefore(undefined);
    const parent = next.find((r) => r.children.some((c) => c.key === key));
    // What it went under opens, so it stays in sight.
    if (parent !== undefined && folded.has(parent.key)) unfold(parent.key);
    const lines = linesOf(next, NONE);
    const at = lines.findIndex((l) => l.key === key);
    const name = nameOf(lines[at]?.label ?? "");
    setSaid(
      parent === undefined
        ? t("menus.now_at", {
            name,
            n: next.findIndex((r) => r.key === key) + 1,
            count: next.length,
          })
        : t("menus.now_under", {
            name,
            parent: nameOf(parent.label),
            n: parent.children.findIndex((c) => c.key === key) + 1,
            count: parent.children.length,
          }),
    );
  };
  const unfold = (key: number) => {
    setFolded((old) => new Set([...old].filter((k) => k !== key)));
  };
  const added = (row: MenuRow, open = false) => {
    if (rows.length >= MAX_MENU_ITEMS) {
      setSaid(t("admin.sitedesign.menus_tab.a_menu_holds_at_most_max", { MAX_MENU_ITEMS }));
      return;
    }
    onChange((old) => [...old, row]);
    setBefore(undefined);
    setSaid(t("menus.added", { name: nameOf(row.label) }));
    if (open) setEditing(row.key);
  };
  const change = (key: number, update: Partial<MenuRow>) => {
    // Putting back the menu as it was would undo this too (S-2049).
    setBefore(undefined);
    onChange((old) =>
      old.map((r) =>
        r.key === key
          ? { ...r, ...update }
          : { ...r, children: r.children.map((c) => (c.key === key ? { ...c, ...update } : c)) },
      ),
    );
  };
  const remove = (key: number, name: string) => {
    setBefore({ rows, name });
    setSaid(t("menus.removed", { name }));
    setEditing(undefined);
    onChange((old) =>
      old
        .filter((r) => r.key !== key)
        .map((r) => ({ ...r, children: r.children.filter((c) => c.key !== key) })),
    );
  };

  const list = useRef<HTMLOListElement>(null);
  const { held, start: startDrag } = useDragging({
    list,
    rows,
    nests: props.nests,
    folded,
    start: () => {
      setEditing(undefined);
    },
    move: (next) => {
      onChange(() => next);
      setBefore(undefined);
    },
    unfold,
    end: (key, dropped) => {
      moved(dropped, key);
    },
  });

  /** An empty heading isn't sent, so the server's places skip it. */
  const sentAt = new Map(
    rows.filter((r) => !(r.heading && r.children.length === 0)).map((r, i) => [r.key, i] as const),
  );
  const line = (row: MenuRow | LinkRow, top: number, child?: number) => {
    const main = child === undefined ? (row as MenuRow) : undefined;
    const kids = main?.children.length ?? 0;
    const heading = main?.heading === true;
    const name = nameOf(row.label);
    const open = editing === row.key;
    const reasons = (() => {
      const at = sentAt.get(rows[top]?.key ?? -1);
      return at === undefined ? [] : props.problems(at, child);
    })();
    const step = (by: -1 | 1) => stepItem(rows, row.key, by, NONE);
    const above = rows[top - 1];
    const step1 = { up: step(-1), down: step(1) };
    const nested = props.nests ? nestItem(rows, row.key, NONE) : undefined;
    const keys = (event: KeyboardEvent) => {
      const right = event.key === "ArrowRight" && child === undefined;
      const left = event.key === "ArrowLeft" && child !== undefined;
      const next =
        event.key === "ArrowUp"
          ? step1.up
          : event.key === "ArrowDown"
            ? step1.down
            : right || left
              ? nested
              : undefined;
      if (!["ArrowUp", "ArrowDown", "ArrowLeft", "ArrowRight"].includes(event.key)) return;
      event.preventDefault();
      moved(next, row.key);
    };
    return (
      <li
        key={row.key}
        data-line={row.key}
        className={`${styles.line} ${child === undefined ? "" : styles.under} ${open ? styles.open : ""} ${held === row.key ? styles.held : ""}`}
      >
        <div className={styles.head}>
          <button
            type="button"
            className={styles.dots}
            aria-label={t("menus.drag", { name })}
            aria-describedby={dragHelp}
            onKeyDown={keys}
            onPointerDown={(event) => {
              startDrag(event, row.key);
            }}
          >
            <Dots />
          </button>
          <span className={styles.name}>{name}</span>
          <span className={styles.goes}>
            {heading ? t("menus.goes.heading") : goesTo(row, names, props.standard)}
          </span>
          <span className={styles.more}>
            {kids === 0 ? null : (
              <Button
                variant="link"
                expanded={!folded.has(row.key)}
                aria-label={t(folded.has(row.key) ? "menus.show_under" : "menus.hide_under", {
                  count: kids,
                  name,
                })}
                onPress={() => {
                  if (folded.has(row.key)) unfold(row.key);
                  else setFolded(new Set([...folded, row.key]));
                }}
              >
                {t(folded.has(row.key) ? "menus.show_n" : "menus.hide_n", { count: kids })}
              </Button>
            )}
            <Button
              variant="link"
              expanded={open}
              aria-label={t(open ? "menus.close_one" : "menus.edit_one", { name })}
              onPress={() => {
                setEditing(open ? undefined : row.key);
              }}
            >
              {t(open ? "menus.close" : "menus.edit")}
            </Button>
          </span>
        </div>
        {heading && kids === 0 ? <p className={styles.note}>{t("menus.heading_empty")}</p> : null}
        {reasons.length === 0 ? null : <Note tone="amber">{reasons.join(" ")}</Note>}
        {!open ? null : (
          <EditItem
            siteId={siteId}
            row={row}
            kids={kids}
            heading={heading}
            standard={props.standard}
            goes={heading ? t("menus.goes.heading") : goesTo(row, names, props.standard)}
            onChange={(update) => {
              change(row.key, update);
            }}
          >
            <Button
              variant="secondary"
              isDisabled={step1.up === undefined}
              onPress={() => {
                moved(step1.up, row.key);
              }}
            >
              {t("menus.move_up")}
            </Button>
            <Button
              variant="secondary"
              isDisabled={step1.down === undefined}
              onPress={() => {
                moved(step1.down, row.key);
              }}
            >
              {t("menus.move_down")}
            </Button>
            {!props.nests || (child === undefined && (top === 0 || kids > 0 || heading)) ? null : (
              <Button
                variant="secondary"
                isDisabled={nested === undefined}
                onPress={() => {
                  moved(nested, row.key);
                }}
              >
                {child === undefined
                  ? t("menus.put_under", { name: nameOf(above?.label ?? "") })
                  : t("menus.make_main")}
              </Button>
            )}
            <span className={styles.danger}>
              <Button
                variant="secondary"
                onPress={() => {
                  remove(row.key, name);
                }}
              >
                {t("menus.remove_item")}
              </Button>
            </span>
          </EditItem>
        )}
      </li>
    );
  };

  return (
    <>
      <Seen rows={rows} bar={props.nests} colors={props.colors} />
      <div className={styles.both}>
        <AddToMenu
          siteId={siteId}
          exhibitId={props.exhibitId}
          ownOnly={props.ownOnly === true}
          title={add}
          standard={props.standard}
          nests={props.nests}
          rows={rows}
          names={names}
          onAdd={added}
        />
        <section className={styles.order} aria-label={t("menus.order_of", { name: props.name })}>
          <h3 className={records.sectionTitle}>{t("menus.order_title")}</h3>
          <p className={styles.help}>
            {t(props.nests ? "menus.order_drag" : "menus.order_drag_flat")}
          </p>
          <p id={dragHelp} hidden>
            {t(props.nests ? "menus.order_keys" : "menus.order_keys_flat")}
          </p>
          {rows.length === 0 ? <p>{t("menus.empty")}</p> : null}
          <ol className={styles.lines} ref={list}>
            {rows.flatMap((row, top) => [
              line(row, top),
              ...(folded.has(row.key) ? [] : row.children.map((c, j) => line(c, top, j))),
            ])}
          </ol>
          <div className={styles.said}>
            <p role="status">{said}</p>
            {before === undefined ? null : (
              <Button
                variant="link"
                onPress={() => {
                  const { rows: was, name } = before;
                  onChange(() => was);
                  setBefore(undefined);
                  setSaid(t("menus.put_back_done", { name }));
                }}
              >
                {t("menus.put_back")}
              </Button>
            )}
          </div>
          <div className={styles.jump}>
            <Button
              variant="secondary"
              onPress={() => {
                add.current?.scrollIntoView({ block: "start" });
                add.current?.focus();
              }}
            >
              {t("menus.add_an_item")}
            </Button>
          </div>
        </section>
      </div>
    </>
  );
}

/** Where an item leads, in words. */
function goesTo(
  row: LinkRow,
  names: ReadonlyMap<string, ListedPart>,
  standard: readonly StandardChoice[],
): string {
  if (row.type === "home") return t("menus.goes.home");
  if (row.type === "standard") {
    const one = standard.find((s) => s.id === row.value);
    if (one === undefined) return t("menus.goes.nowhere");
    return one.away ?? t("menus.goes.part", { name: one.label });
  }
  if (row.value.trim() === "") return t("menus.goes.nowhere");
  if (row.type === "record") return t("menus.goes.record");
  if (row.type === "search") return t("menus.goes.search", { words: row.value });
  if (row.type === "url") return t("menus.goes.web");
  const page = names.get(row.value);
  if (page?.exhibit?.at === 0) return t("menus.goes.exhibit");
  return page === undefined || page.name === row.label
    ? t("menus.goes.this_page")
    : t("menus.goes.page", { name: page.name });
}

/** What visitors see of the menu: its names on the site's own colors, and what is under one. */
function Seen(props: {
  readonly rows: readonly MenuRow[];
  /** The bar at the top, not the footer's lines. */
  readonly bar: boolean;
  readonly colors: MenuColors | undefined;
}) {
  const [over, setOver] = useState<number>();
  const shown = props.rows.filter((r) => !(r.heading && r.children.length === 0));
  const open = shown.find((r) => r.key === over && r.children.length > 0);
  const { colors } = props;
  return (
    <section className={styles.seen} aria-label={t("menus.seen")}>
      <h3>{t("menus.seen")}</h3>
      <div
        className={props.bar ? styles.bar : styles.foot}
        {...(colors === undefined
          ? {}
          : { style: { background: colors.back, color: colors.text } })}
      >
        {shown.length === 0 ? <span>{t("menus.empty")}</span> : null}
        {shown.map((r) =>
          r.children.length === 0 ? (
            <span key={r.key}>{nameOf(r.label)}</span>
          ) : (
            <button
              key={r.key}
              type="button"
              aria-expanded={open === r}
              onClick={() => {
                setOver(open === r ? undefined : r.key);
              }}
            >
              {nameOf(r.label)}
            </button>
          ),
        )}
      </div>
      {!props.bar ? null : (
        <div className={styles.dropped}>
          {open?.children.map((c) => (
            <span key={c.key}>{nameOf(c.label)}</span>
          ))}
        </div>
      )}
    </section>
  );
}

/** An item's name, where it goes, and its buttons. */
function EditItem(props: {
  readonly siteId: string;
  readonly row: LinkRow;
  readonly kids: number;
  readonly heading: boolean;
  readonly standard: readonly StandardChoice[];
  readonly goes: string;
  readonly onChange: (update: Partial<MenuRow>) => void;
  readonly children: ReactNode;
}) {
  const { row, onChange } = props;
  // One that leads nowhere yet has its choice open.
  const [changing, setChanging] = useState(
    !props.heading && row.type !== "home" && row.value.trim() === "",
  );
  return (
    <div className={styles.edit}>
      <div className={styles.pair}>
        <TextInput
          label={t("menus.item_name")}
          value={row.label}
          maxLength={MAX_MENU_LABEL}
          isRequired
          onChange={(label) => {
            onChange({ label });
          }}
        />
        <div>
          <p className={styles.where}>{t("menus.where")}</p>
          <div className={styles.whereNow}>
            <span>{props.goes}</span>
            {props.heading ? null : (
              <Button
                variant="secondary"
                expanded={changing}
                aria-label={t("menus.change_where")}
                onPress={() => {
                  setChanging(!changing);
                }}
              >
                {t("menus.change")}
              </Button>
            )}
          </div>
        </div>
      </div>
      {props.kids === 0 && !props.heading ? null : (
        <CheckboxField
          isSelected={props.heading}
          onChange={(heading) => {
            onChange({ heading });
          }}
        >
          <CheckboxButton className={settings.check}>
            <span className={settings.box} aria-hidden="true" />
            {t("menus.only_heading")}
          </CheckboxButton>
        </CheckboxField>
      )}
      {!changing || props.heading ? null : (
        <div className={styles.pair}>
          <LinkFields
            row={row}
            siteId={props.siteId}
            standard={props.standard}
            maxLabel={MAX_MENU_LABEL}
            withoutLabel
            onChange={({ label, type, value }) => {
              onChange({ label, type, value });
            }}
          />
        </div>
      )}
      <div className={styles.buttons}>{props.children}</div>
    </div>
  );
}

type Adding = "pages" | "others" | "exhibits" | "parts" | "web" | "item" | "heading";

/** "1. Add to this menu": pages, exhibits, parts of the archive, an address, an item or search, a heading. */
function AddToMenu(props: {
  readonly siteId: string;
  readonly exhibitId: string | undefined;
  readonly ownOnly: boolean;
  readonly title: RefObject<HTMLHeadingElement | null>;
  readonly standard: readonly StandardChoice[];
  readonly nests: boolean;
  readonly rows: readonly MenuRow[];
  readonly names: ReadonlyMap<string, ListedPart>;
  readonly onAdd: (row: MenuRow, open?: boolean) => void;
}) {
  const { siteId, rows, onAdd, exhibitId, title, standard, nests, names, ownOnly } = props;
  const [open, setOpen] = useState<Adding | undefined>("pages");
  const [web, setWeb] = useState({ url: "", label: "" });
  const [item, setItem] = useState({ record: "", search: "" });
  const all = rows.flatMap((r) => (r.heading ? r.children : [r, ...r.children]));
  const has = (type: LinkRow["type"], value = "") =>
    all.some((r) => r.type === type && r.value.trim() === value);
  const link = (label: string, to: Parameters<typeof linkRowOf>[0]["link"]): MenuRow => ({
    ...linkRowOf({ label: label.slice(0, MAX_MENU_LABEL), link: to }),
    heading: false,
    children: [],
  });
  const section = (key: Adding, name: string, body: () => ReactNode) => (
    <div className={styles.part}>
      <h4>
        <button
          type="button"
          aria-expanded={open === key}
          onClick={() => {
            setOpen(open === key ? undefined : key);
          }}
        >
          {name}
          <svg aria-hidden="true" width="16" height="16" viewBox="0 0 24 24">
            <path d="M12 5v14M6 13l6 6 6-6" fill="none" stroke="currentColor" strokeWidth="2.5" />
          </svg>
        </button>
      </h4>
      {open === key ? <div className={styles.body}>{body()}</div> : null}
    </div>
  );
  const pages = (of: string | undefined) => (
    <PartsToAdd
      siteId={siteId}
      kind="page"
      find={t("menus.add.find")}
      {...(of === undefined ? {} : { exhibit: of })}
      there={(p) =>
        has("page", p.id) ||
        // The site's own About or Contact, linked to as a part of the archive.
        STANDARD_PAGES.some((s) => s.address === p.address && has("standard", s.key))
      }
      onAdd={(p) => {
        onAdd(link(p.name, { type: "page", pageId: p.id }));
      }}
    />
  );
  /** The exhibits whose main page the menu leads to. */
  const shown = new Set(
    all.flatMap((r) => {
      const page = r.type === "page" ? names.get(r.value) : undefined;
      return page?.exhibit?.at === 0 ? [page.exhibit.id] : [];
    }),
  );
  return (
    <section className={styles.add} aria-labelledby="menu-add">
      <h3 id="menu-add" ref={title} tabIndex={-1} className={records.sectionTitle}>
        {t("menus.add_title")}
      </h3>
      {exhibitId === undefined
        ? section("pages", t("menus.add.pages"), () => pages("none"))
        : section("pages", t("menus.add.exhibit_pages"), () => pages(exhibitId))}
      {exhibitId === undefined || ownOnly
        ? null
        : section("others", t("menus.add.other_pages"), () => pages("none"))}
      {ownOnly
        ? null
        : section("exhibits", t("menus.add.exhibits"), () => (
            <PartsToAdd
              siteId={siteId}
              kind="exhibit"
              help={t("menus.add.exhibits_help")}
              find={t("menus.add.find_exhibit")}
              there={(p) => shown.has(p.id)}
              onAdd={async (p) => {
                const { document } = await readPart<{ readonly coverPageId: string }>(siteId, p.id);
                onAdd(link(p.name, { type: "page", pageId: document.coverPageId }));
              }}
            />
          ))}
      {section("parts", t("menus.add.parts"), () => (
        <ul className={styles.choices}>
          <Choice
            name={t("menus.home")}
            there={has("home")}
            onAdd={() => {
              onAdd(link(t("menus.home"), { type: "home" }));
            }}
          />
          {standard.map((s) => (
            <Choice
              key={s.id}
              name={s.label}
              note={s.away}
              there={has("standard", s.id)}
              onAdd={() => {
                onAdd(link(s.label, { type: "standard", page: s.id }));
              }}
            />
          ))}
        </ul>
      ))}
      {section("web", t("menus.add.web"), () => (
        <>
          <TextInput
            label={t("menus.add.web_address")}
            value={web.url}
            onChange={(url) => {
              setWeb({ ...web, url });
            }}
          />
          <TextInput
            label={t("menus.item_name")}
            value={web.label}
            maxLength={MAX_MENU_LABEL}
            onChange={(label) => {
              setWeb({ ...web, label });
            }}
          />
          <Button
            variant="secondary"
            isDisabled={web.url.trim() === "" || web.label.trim() === ""}
            onPress={() => {
              onAdd(link(web.label, { type: "url", url: web.url.trim() }));
              setWeb({ url: "", label: "" });
            }}
          >
            {t("menus.add.to_menu")}
          </Button>
        </>
      ))}
      {section("item", t("menus.add.item"), () => (
        <>
          <TextInput
            label={t("menus.add.search_words")}
            value={item.search}
            onChange={(search) => {
              setItem({ ...item, search });
            }}
          />
          <Button
            variant="secondary"
            isDisabled={item.search.trim() === ""}
            onPress={() => {
              onAdd(link(item.search, { type: "search", query: item.search.trim() }), true);
              setItem({ ...item, search: "" });
            }}
          >
            {t("menus.add.search_to_menu")}
          </Button>
          <TextInput
            label={t("admin.sitedesign.links.the_record_s_id")}
            value={item.record}
            onChange={(record) => {
              setItem({ ...item, record });
            }}
          />
          <Button
            variant="secondary"
            isDisabled={item.record.trim() === ""}
            onPress={() => {
              onAdd(
                link(t("menus.add.new_item"), { type: "record", recordId: item.record.trim() }),
                true,
              );
              setItem({ ...item, record: "" });
            }}
          >
            {t("menus.add.item_to_menu")}
          </Button>
        </>
      ))}
      {nests
        ? section("heading", t("menus.add.heading"), () => (
            <>
              <p className={styles.help}>{t("menus.add.heading_help")}</p>
              <Button
                variant="secondary"
                onPress={() => {
                  onAdd(
                    { ...newMenuRow(), label: t("menus.add.new_heading"), heading: true },
                    true,
                  );
                }}
              >
                {t("menus.add.a_heading")}
              </Button>
            </>
          ))
        : null}
    </section>
  );
}

/** Pages or exhibits found by name, each to add or said to be there. */
function PartsToAdd(props: {
  readonly siteId: string;
  readonly kind: "page" | "exhibit";
  readonly exhibit?: string;
  readonly find: string;
  readonly help?: string;
  readonly there: (part: ListedPart) => boolean;
  readonly onAdd: (part: ListedPart) => void | Promise<void>;
}) {
  const [find, setFind] = useState("");
  const [failed, setFailed] = useState(false);
  const settled = useSettled(find.trim());
  const list = usePartList(
    props.siteId,
    {
      kind: props.kind,
      sort: "name",
      ...(props.exhibit === undefined ? {} : { exhibit: props.exhibit }),
      ...(settled === "" ? {} : { find: settled }),
    },
    { limit: 10 },
  );
  const found = list.parts.filter((p) => !p.removed);
  return (
    <>
      {props.help === undefined ? null : <p className={styles.help}>{props.help}</p>}
      <TextInput label={props.find} value={find} onChange={setFind} />
      {/* An empty list says nothing to someone who can't see it: none until there is something in it. */}
      {found.length === 0 ? (
        list.loaded ? (
          <p className={styles.help}>{t("menus.add.none")}</p>
        ) : null
      ) : (
        <ul className={styles.choices}>
          {found.map((p) => (
            <Choice
              key={p.id}
              name={p.name}
              there={props.there(p)}
              onAdd={() => {
                setFailed(false);
                Promise.resolve(props.onAdd(p)).catch(() => {
                  setFailed(true);
                });
              }}
            />
          ))}
        </ul>
      )}
      {failed || list.error !== null ? (
        <Note tone="amber" alert>
          {t("menus.add.failed")}
        </Note>
      ) : null}
      {list.more ? (
        <Button variant="link" isDisabled={list.loadingMore} onPress={list.showMore}>
          {t("menus.add.more")}
        </Button>
      ) : null}
    </>
  );
}

function Choice(props: {
  readonly name: string;
  readonly note?: string | undefined;
  readonly there: boolean;
  readonly onAdd: () => void;
}) {
  return (
    <li>
      <span>
        {props.name}
        {props.note === undefined ? null : <small>{props.note}</small>}
      </span>
      {props.there ? (
        <span className={styles.there}>{t("menus.add.there")}</span>
      ) : (
        <Button
          variant="secondary"
          aria-label={t("menus.add.one_label", { name: props.name })}
          onPress={props.onAdd}
        >
          {t("menus.add.one")}
        </Button>
      )}
    </li>
  );
}

function Dots() {
  return (
    <svg aria-hidden="true" width="18" height="18" viewBox="0 0 24 24" fill="currentColor">
      {[5, 12, 19].flatMap((y) =>
        [8, 16].map((x) => <circle key={`${String(x)} ${String(y)}`} cx={x} cy={y} r="2" />),
      )}
    </svg>
  );
}

/** How far right or left a drag goes before the item changes its step. */
const STEP = 26;

/**
 * Dragging an item by its dots: where it would be is worked out from where
 * every line was when the drag began, so the list following the pointer
 * never makes it jump back. Heard on the window: the held line is moved in
 * the page as it goes, and would lose the pointer.
 */
function useDragging(props: {
  readonly list: RefObject<HTMLOListElement | null>;
  readonly rows: readonly MenuRow[];
  readonly nests: boolean;
  readonly folded: ReadonlySet<number>;
  readonly start: () => void;
  readonly move: (rows: readonly MenuRow[]) => void;
  readonly unfold: (key: number) => void;
  /** Let go of, with the order it was dropped in: this screen may not have been drawn with it yet. */
  readonly end: (key: number, dropped: readonly MenuRow[]) => void;
}) {
  const { list } = props;
  const [held, setHeld] = useState<number>();
  const now = useRef(props);
  useEffect(() => {
    now.current = props;
  });
  const stop = useRef<() => void>(undefined);
  useEffect(() => () => stop.current?.(), []);

  function start(event: ReactPointerEvent, key: number) {
    if (event.button !== 0) return;
    event.preventDefault();
    (event.currentTarget as HTMLElement).focus();
    now.current.start();
    const rows = props.rows;
    const from = lineOf(rows, key, props.folded);
    if (from === undefined) return;
    const y = (at: number) => at + window.scrollY;
    const middles = new Map<number, number>();
    for (const line of list.current?.querySelectorAll<HTMLElement>("[data-line]") ?? []) {
      const box = line.getBoundingClientRect();
      const head = line.firstElementChild?.getBoundingClientRect().height ?? box.height;
      middles.set(Number(line.dataset.line), y(box.top) + head / 2);
    }
    const own = middles.get(key) ?? 0;
    const others = linesOf(rows, props.folded)
      .filter((l) => l.key !== key && l.under !== key)
      .map((l) => middles.get(l.key) ?? 0);
    const [startX, startY] = [event.clientX, y(event.clientY)];
    setHeld(key);
    let last = rows;
    const move = (e: PointerEvent) => {
      if (e.pointerId !== event.pointerId) return;
      const middle = own + y(e.clientY) - startY;
      const right = e.clientX - startX;
      const under = now.current.nests && (from.under ? right > -STEP : right > STEP);
      const at = others.filter((m) => m < middle).length;
      const next = placeItem(rows, key, at, under, props.folded) ?? rows;
      if (next !== last) {
        last = next;
        const parent = next.find((r) => r.children.some((c) => c.key === key));
        if (parent !== undefined && now.current.folded.has(parent.key)) {
          now.current.unfold(parent.key);
        }
        now.current.move(next);
      }
      // A long menu: the page follows near its edges.
      const edge = e.clientY < 70 ? -14 : e.clientY > window.innerHeight - 70 ? 14 : 0;
      if (edge !== 0) window.scrollBy(0, edge);
    };
    const end = (e?: PointerEvent) => {
      if (e !== undefined && e.pointerId !== event.pointerId) return;
      window.removeEventListener("pointermove", move);
      window.removeEventListener("pointerup", end);
      window.removeEventListener("pointercancel", end);
      stop.current = undefined;
      setHeld(undefined);
      if (e !== undefined && last !== rows) now.current.end(key, last);
    };
    stop.current = () => {
      end();
    };
    window.addEventListener("pointermove", move);
    window.addEventListener("pointerup", end);
    window.addEventListener("pointercancel", end);
  }
  return { held, start };
}
