/**
 * Design › Menus (T-084c, D-159): the site's main menu (in the header) and
 * its footer menu, each an ordered list of links with a label. A link goes
 * to the site's home page, one of its own pages (T-084d2), a record (by its
 * ID; the public pages show it only while it is public on the site), a
 * standard page (T-205c: left out of the menu while it is hidden), a
 * search, or a web address (`https://` or `http://`); links.tsx edits each. Saved as a draft
 * (`PUT /api/sites/:id/design/menus`, D-149) over the live menus
 * (`GET /api/sites/:id/menus`) and published with the rest of the design.
 *
 * The server checks the menus whole (core's `validateSiteMenus`); its
 * reasons are shown next to the link they are about. Labels are plain text
 * here and on the public pages.
 *
 * **Drop-downs** (T-131v, D-516): a main-menu item may hold one level of
 * links, and may then be only a heading for them. Indent puts an item in
 * the drop-down of the item above, Outdent takes a link out after its
 * drop-down; the order tree above the list does the same by drag and drop,
 * with the pointer or the keyboard (React Aria's, as the page builder's
 * structure, T-131h). menu-tree.ts holds the rules.
 *
 * **Secondary menus** (T-206c): as many as the site needs, each with a name,
 * by the main menu's rules. One shows where its Menu element is put, in the
 * header (Headers and Footers) or on a page (the page builder).
 *
 * An exhibit's own menus (T-207d) are edited by the same form, kept with
 * the exhibit (ExhibitEditor.tsx): a main menu and as many others as it
 * needs, and no footer menu, which is the site's.
 */
import { useId, useState, type ReactNode, type SubmitEvent } from "react";
import {
  Button as AriaButton,
  CheckboxButton,
  CheckboxField,
  Tree,
  TreeItem,
  TreeItemContent,
  useDragAndDrop,
} from "react-aria-components";
import { t } from "../i18n";
import { TextInput } from "../records/controls";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { saveDraftPart, useDraftStart, type DraftStart } from "./draftStart";
import { api, problemText } from "../api";
import { Button, Field, Note, TextLink } from "../components/ui";
import records from "../records/Records.module.css";
import { Problems } from "../settings/Settings";
import settings from "../settings/Settings.module.css";
import styles from "./SiteDesign.module.css";
import {
  MAX_MENU_ITEMS,
  MAX_MENU_LABEL,
  MAX_MENU_NAME,
  MAX_MENU_SUBITEMS,
  MAX_SECONDARY_MENUS,
  MENU_NAMES,
  type MenuName,
  type MenusDraftView,
  type SiteDesignDraft,
  type SiteMenus,
  type SiteMenusView,
} from "./types";
import { LinkFields, linkRowOf, reasonsAt, standardChoices, type StandardChoice } from "./links";
import type { PagesSummary } from "./pageLists";
import {
  dropMenuItem,
  indent,
  menuItemOf,
  menuRowOf,
  moveChild,
  newMenuRow,
  outdent,
  type MenuPlace,
  type MenuRow,
} from "./menu-tree";

/** Whose menus a form edits, where they differ. */
export interface MenusOwner {
  /** The menus there always are. */
  readonly usual: readonly MenuName[];
  /** Where the server's reasons about the main menu, or the secondary ones, are. */
  readonly at: Readonly<Record<MenuName | "more", readonly (string | number)[]>>;
  readonly title: string;
  readonly help: string;
  readonly mainHelp: string;
  /** Where a secondary menu is put in the header. */
  readonly header: string;
  readonly saved: string;
}

const siteOwner = (siteId: string): MenusOwner => ({
  usual: MENU_NAMES,
  at: { main: ["menus", "main"], footer: ["menus", "footer"], more: ["menus", "more"] },
  title: t("admin.sitedesign.menus_tab.menus"),
  help: t("admin.sitedesign.menus_tab.each_link_has_a_label"),
  mainHelp: t("admin.sitedesign.menus_tab.shown_in_the_header_of_every"),
  header: `/sites/${siteId}/design/headers-footers`,
  saved: t("admin.sitedesign.menus_tab.menus_saved_in_the_draft"),
});

const MENU_TITLES: Readonly<Record<MenuName, string>> = {
  get main() {
    return t("admin.sitedesign.menus_tab.main_menu");
  },
  get footer() {
    return t("admin.sitedesign.menus_tab.footer_menu");
  },
};

export function siteMenusKey(siteId: string) {
  return ["site", siteId, "menus"] as const;
}

function designDraftKey(siteId: string) {
  return ["site", siteId, "design"] as const;
}

/** One menu as edited; `key` is `main`, `footer` or a secondary menu's ID. */
interface EditedMenu {
  readonly key: string;
  /** A secondary menu's; the other two are called what they are. */
  readonly name?: string;
  readonly rows: readonly MenuRow[];
}

function editedOf(menus: SiteMenus, usual: readonly MenuName[]): readonly EditedMenu[] {
  return [
    ...usual.map((key) => ({ key, rows: menus[key].map(menuRowOf) })),
    ...(menus.more ?? []).map(({ id, name, items }) => ({
      key: id,
      name,
      rows: items.map(menuRowOf),
    })),
  ];
}

const isUsual = (key: string): key is MenuName => (MENU_NAMES as readonly string[]).includes(key);

function menusOf(edited: readonly EditedMenu[]): SiteMenus {
  const items = (key: string) =>
    (edited.find((menu) => menu.key === key)?.rows ?? []).map(menuItemOf);
  const more = edited.flatMap(({ key, name }) =>
    name === undefined ? [] : [{ id: key, name, items: items(key) }],
  );
  return {
    main: items("main"),
    footer: items("footer"),
    ...(more.length === 0 ? {} : { more }),
  };
}

/** A new secondary menu's ID: "m" and eleven letters and digits. */
const newMenuId = (): string =>
  `m${Array.from(crypto.getRandomValues(new Uint8Array(11)), (n) => (n % 36).toString(36)).join("")}`;

/** A name no menu here has yet: "Second menu", then "Second menu 2" and so on. */
function newMenuName(edited: readonly EditedMenu[]): string {
  const taken = new Set(edited.map((menu) => menu.name));
  const first = t("menus.new_name");
  if (!taken.has(first)) return first;
  let n = 2;
  while (taken.has(`${first} ${String(n)}`)) n += 1;
  return `${first} ${String(n)}`;
}

export function MenusTab(props: {
  readonly siteId: string;
  readonly draft: MenusDraftView | null;
  /** The site's standard pages, and those hidden, as its pages' draft has them, else as they are live. */
  readonly pages: Pick<PagesSummary, "standard" | "hidden">;
}) {
  const { siteId, draft } = props;
  const live = useQuery({
    queryKey: siteMenusKey(siteId),
    queryFn: () => api<SiteMenusView>(`/api/sites/${encodeURIComponent(siteId)}/menus`),
  });
  if (draft === null && live.data === undefined) {
    return live.error === null ? (
      <p role="status">{t("admin.sitedesign.menus_tab.loading")}</p>
    ) : (
      <Note tone="amber" alert>
        {problemText(live.error)}
      </Note>
    );
  }
  const start = draft?.menus ?? live.data?.menus ?? { main: [], footer: [] };
  return (
    <SiteMenusForm
      siteId={siteId}
      draft={draft}
      live={live.data?.version}
      start={start}
      pages={props.pages}
    />
  );
}

/** Puts the site's menus in its design's draft, over the draft read here, or as the first. */
export async function saveSiteMenus(
  siteId: string,
  menus: SiteMenus,
  start: DraftStart,
): Promise<MenusDraftView> {
  const reply = await saveDraftPart<{ menus: MenusDraftView }>(siteId, "menus", menus, start);
  return reply.menus;
}

function SiteMenusForm(props: {
  readonly siteId: string;
  readonly draft: MenusDraftView | null;
  readonly live: number | undefined;
  readonly start: SiteMenus;
  readonly pages: Pick<PagesSummary, "standard" | "hidden">;
}) {
  const { siteId, draft } = props;
  const queries = useQueryClient();
  const from = useDraftStart(draft, props.live);
  return (
    <MenusForm
      siteId={siteId}
      owner={siteOwner(siteId)}
      start={props.start}
      pages={props.pages}
      save={async (menus) => {
        const saved = await saveSiteMenus(siteId, menus, from.start);
        from.saved(saved);
        queries.setQueryData<{ draft: SiteDesignDraft }>(designDraftKey(siteId), (old) => ({
          draft: { theme: null, ...old?.draft, menus: saved },
        }));
      }}
    />
  );
}

export function MenusForm(props: {
  readonly siteId: string;
  readonly owner: MenusOwner;
  readonly start: SiteMenus;
  readonly pages: Pick<PagesSummary, "standard" | "hidden">;
  readonly save: (menus: SiteMenus) => Promise<void>;
  /** A save's refusal in words; left out, as `Problems` says it. */
  readonly problems?: (error: unknown) => ReactNode;
}) {
  const { siteId, owner } = props;
  const standard = standardChoices(props.pages);
  const [menus, setMenus] = useState(() => editedOf(props.start, owner.usual));
  /** The menus as they were last saved: anything changed since, or during the save, still waits (S-1456). */
  const [saved, setSaved] = useState<readonly EditedMenu[]>();
  /** The secondary menu just taken out, by name. */
  const [removed, setRemoved] = useState<string>();
  const save = useMutation({ mutationFn: props.save });

  function change(menu: string, update: (list: readonly MenuRow[]) => readonly MenuRow[]) {
    setSaved(undefined);
    setMenus((old) => old.map((m) => (m.key === menu ? { ...m, rows: update(m.rows) } : m)));
  }

  function move(menu: string, index: number, by: -1 | 1) {
    change(menu, (list) => {
      const to = index + by;
      const a = list[index];
      const b = list[to];
      if (a === undefined || b === undefined) return list;
      const copy = [...list];
      copy[index] = b;
      copy[to] = a;
      return copy;
    });
  }

  /** A drop-down change (menu-tree.ts), or nothing when it doesn't fit there. */
  function tree(menu: string, next: (list: readonly MenuRow[]) => readonly MenuRow[] | undefined) {
    change(menu, (list) => next(list) ?? list);
  }

  function submit(event: SubmitEvent) {
    event.preventDefault();
    setSaved(undefined);
    save.mutate(menusOf(menus), {
      onSuccess: () => {
        setSaved(menus);
      },
    });
  }

  return (
    <form className={records.panel} aria-labelledby="menus-title" onSubmit={submit}>
      <h2 id="menus-title" className={records.sectionTitle}>
        {owner.title}
      </h2>
      <p className={records.meta}>{owner.help}</p>
      {menus.map(({ key: menu, name: called, rows }, m) => {
        const title = isUsual(menu) ? MENU_TITLES[menu] : (called ?? "");
        const at = isUsual(menu) ? owner.at[menu] : [...owner.at.more, m - owner.usual.length];
        const itemsAt = isUsual(menu) ? at : [...at, "items"];
        const dropDowns = menu !== "footer";
        return (
          <fieldset key={menu} className={styles.menu}>
            <legend className={records.sectionTitle}>
              {title.trim() === "" ? t("menus.unnamed") : title}
            </legend>
            {isUsual(menu) ? (
              <p className={records.meta}>
                {menu === "main"
                  ? owner.mainHelp
                  : t("admin.sitedesign.menus_tab.shown_in_the_footer_of_every")}
              </p>
            ) : (
              <>
                <p className={records.meta}>
                  {t("menus.secondary_help")}{" "}
                  <TextLink href={owner.header}>{t("menus.secondary_place")}</TextLink>
                </p>
                <Field
                  label={t("menus.name")}
                  name={`menu-name-${menu}`}
                  value={called ?? ""}
                  maxLength={MAX_MENU_NAME}
                  isRequired
                  error={reasonsAt(save.error, [...at, "name"])[0]}
                  onChange={(name) => {
                    setSaved(undefined);
                    setMenus((old) =>
                      old.map((one) => (one.key === menu ? { ...one, name } : one)),
                    );
                  }}
                />
              </>
            )}
            {rows.length === 0 ? (
              <p className={records.meta}>{t("admin.sitedesign.menus_tab.no_links_yet")}</p>
            ) : null}
            {dropDowns && rows.length > 1 ? (
              <MenuOrder
                name={title}
                rows={rows}
                onDrop={(from, to, position) => {
                  tree(menu, (list) => dropMenuItem(list, from, to, position));
                }}
              />
            ) : null}
            <div className={styles.menuList}>
              {rows.map((row, index) => {
                const name =
                  row.label.trim() === ""
                    ? t("admin.sitedesign.menus_tab.link_index", { index: index + 1 })
                    : row.label;
                const reasons = reasonsAt(save.error, [...itemsAt, index]);
                return (
                  <div
                    key={row.key}
                    className={styles.menuRow}
                    role="group"
                    aria-label={`${title}: ${name}`}
                  >
                    {row.children.length > 0 ? (
                      <CheckboxField
                        isSelected={row.heading}
                        onChange={(heading) => {
                          change(menu, (list) =>
                            list.map((r) => (r.key === row.key ? { ...r, heading } : r)),
                          );
                        }}
                      >
                        <CheckboxButton className={settings.check}>
                          <span className={settings.box} aria-hidden="true" />
                          {t("menus.heading_only")}
                        </CheckboxButton>
                      </CheckboxField>
                    ) : null}
                    {row.heading && row.children.length > 0 ? (
                      <TextInput
                        label={t("menus.heading_label")}
                        value={row.label}
                        maxLength={MAX_MENU_LABEL}
                        isRequired
                        onChange={(label) => {
                          change(menu, (list) =>
                            list.map((r) => (r.key === row.key ? { ...r, label } : r)),
                          );
                        }}
                      />
                    ) : (
                      <LinkFields
                        row={row}
                        siteId={siteId}
                        standard={standard}
                        maxLabel={MAX_MENU_LABEL}
                        onChange={(changed) => {
                          change(menu, (list) =>
                            list.map((r) => (r.key === row.key ? { ...r, ...changed } : r)),
                          );
                        }}
                      />
                    )}
                    <div className={settings.row}>
                      <Button
                        variant="secondary"
                        isDisabled={index === 0}
                        onPress={() => {
                          move(menu, index, -1);
                        }}
                      >
                        {t("admin.sitedesign.menus_tab.move_up")}
                      </Button>
                      <Button
                        variant="secondary"
                        isDisabled={index === rows.length - 1}
                        onPress={() => {
                          move(menu, index, 1);
                        }}
                      >
                        {t("admin.sitedesign.menus_tab.move_down")}
                      </Button>
                      {dropDowns ? (
                        <Button
                          variant="secondary"
                          isDisabled={
                            index === 0 ||
                            row.children.length > 0 ||
                            (rows[index - 1]?.children.length ?? 0) >= MAX_MENU_SUBITEMS
                          }
                          aria-label={t("menus.indent_label", { name })}
                          onPress={() => {
                            tree(menu, (list) => indent(list, index));
                          }}
                        >
                          {t("menus.indent")}
                        </Button>
                      ) : null}
                      <Button
                        variant="secondary"
                        onPress={() => {
                          change(menu, (list) => list.filter((r) => r.key !== row.key));
                        }}
                      >
                        {t("admin.sitedesign.menus_tab.remove")}
                      </Button>
                    </div>
                    {reasons.length === 0 ? null : <Note tone="amber">{reasons.join(" ")}</Note>}
                    {!dropDowns ? null : (
                      <DropDown
                        row={row}
                        index={index}
                        siteId={siteId}
                        standard={standard}
                        problems={(child) =>
                          reasonsAt(save.error, [...itemsAt, index, "children", child])
                        }
                        onChange={(next) => {
                          tree(menu, next);
                        }}
                      />
                    )}
                  </div>
                );
              })}
            </div>
            <div className={settings.row}>
              <Button
                variant="secondary"
                isDisabled={rows.length >= MAX_MENU_ITEMS}
                onPress={() => {
                  change(menu, (list) => [...list, newMenuRow()]);
                }}
              >
                {menu === "main"
                  ? t("admin.sitedesign.menus_tab.add_a_link_to_the")
                  : menu === "footer"
                    ? t("admin.sitedesign.menus_tab.add_a_link_to_the_2")
                    : t("menus.add_to", { name: title })}
              </Button>
              {isUsual(menu) ? null : (
                <Button
                  variant="secondary"
                  aria-label={t("menus.remove_menu_label", { name: title })}
                  onPress={() => {
                    setSaved(undefined);
                    setRemoved(title);
                    setMenus((old) => old.filter((one) => one.key !== menu));
                  }}
                >
                  {t("menus.remove_menu")}
                </Button>
              )}
            </div>
            {rows.length >= MAX_MENU_ITEMS ? (
              <p className={records.meta}>
                {t("admin.sitedesign.menus_tab.a_menu_holds_at_most_max", { MAX_MENU_ITEMS })}
              </p>
            ) : null}
          </fieldset>
        );
      })}
      <div className={settings.row}>
        <Button
          variant="secondary"
          isDisabled={menus.length - owner.usual.length >= MAX_SECONDARY_MENUS}
          onPress={() => {
            setSaved(undefined);
            setRemoved(undefined);
            setMenus((old) => [...old, { key: newMenuId(), name: newMenuName(old), rows: [] }]);
          }}
        >
          {t("menus.add_menu")}
        </Button>
      </div>
      <p className={records.meta} role="status">
        {removed === undefined ? "" : t("menus.menu_removed", { name: removed })}
      </p>
      {props.problems === undefined ? <Problems error={save.error} /> : props.problems(save.error)}
      {saved === menus ? (
        <div aria-live="polite">
          <Note tone="green">{owner.saved}</Note>
        </div>
      ) : null}
      <div className={records.actions}>
        <Button type="submit" variant="primary" isDisabled={save.isPending}>
          {t("admin.sitedesign.menus_tab.save_menus")}
        </Button>
      </div>
    </form>
  );
}

/** A main-menu item's drop-down: its links, each edited, moved, taken out or removed. */
function DropDown(props: {
  readonly row: MenuRow;
  readonly index: number;
  readonly siteId: string;
  readonly standard: readonly StandardChoice[];
  readonly problems: (child: number) => readonly string[];
  readonly onChange: (next: (list: readonly MenuRow[]) => readonly MenuRow[] | undefined) => void;
}) {
  const { row, index } = props;
  const name = row.label.trim() === "" ? t("menus.item_n", { n: index + 1 }) : row.label;
  const setChildren = (children: MenuRow["children"]) => {
    props.onChange((list) =>
      list.map((r, i) =>
        i === index ? { ...r, children, heading: children.length === 0 ? false : r.heading } : r,
      ),
    );
  };
  return (
    <div className={styles.menu}>
      {row.children.length === 0 ? null : (
        <ol className={styles.menuList} aria-label={t("menus.drop_down_of", { name })}>
          {row.children.map((child, j) => {
            const childName =
              child.label.trim() === "" ? t("menus.item_n", { n: j + 1 }) : child.label;
            const reasons = props.problems(j);
            return (
              <li key={child.key}>
                <div
                  className={styles.menuRow}
                  role="group"
                  aria-label={t("menus.sub_item", { name, child: childName })}
                >
                  <LinkFields
                    row={child}
                    siteId={props.siteId}
                    standard={props.standard}
                    maxLabel={MAX_MENU_LABEL}
                    onChange={(changed) => {
                      setChildren(row.children.map((c) => (c.key === child.key ? changed : c)));
                    }}
                  />
                  <div className={settings.row}>
                    <Button
                      variant="secondary"
                      isDisabled={j === 0}
                      onPress={() => {
                        props.onChange((list) => moveChild(list, index, j, -1));
                      }}
                    >
                      {t("menus.move_up")}
                    </Button>
                    <Button
                      variant="secondary"
                      isDisabled={j === row.children.length - 1}
                      onPress={() => {
                        props.onChange((list) => moveChild(list, index, j, 1));
                      }}
                    >
                      {t("menus.move_down")}
                    </Button>
                    <Button
                      variant="secondary"
                      aria-label={t("menus.outdent_label", { name: childName })}
                      onPress={() => {
                        props.onChange((list) => outdent(list, index, j));
                      }}
                    >
                      {t("menus.outdent")}
                    </Button>
                    <Button
                      variant="secondary"
                      aria-label={t("menus.remove_label", { name: childName })}
                      onPress={() => {
                        setChildren(row.children.filter((c) => c.key !== child.key));
                      }}
                    >
                      {t("menus.remove")}
                    </Button>
                  </div>
                  {reasons.length === 0 ? null : <Note tone="amber">{reasons.join(" ")}</Note>}
                </div>
              </li>
            );
          })}
        </ol>
      )}
      <Button
        variant="secondary"
        isDisabled={row.children.length >= MAX_MENU_SUBITEMS}
        onPress={() => {
          setChildren([...row.children, linkRowOf({ label: "", link: { type: "home" } })]);
        }}
      >
        {t("menus.add_sub", { name })}
      </Button>
    </div>
  );
}

/** Where each item of the order tree is, by its tree ID (rows' keys, so IDs stay with items). */
function placesOf(rows: readonly MenuRow[]): ReadonlyMap<string, MenuPlace> {
  const out = new Map<string, MenuPlace>();
  rows.forEach((row, top) => {
    out.set(`t${String(row.key)}`, { top });
    row.children.forEach((child, c) => {
      out.set(`c${String(child.key)}`, { top, child: c });
    });
  });
  return out;
}

/**
 * The main menu's order as a tree (T-131v): drag an item before, after or
 * onto another (into its drop-down) with the pointer, or by keyboard (Enter
 * on its handle, the arrow keys, Enter), as the page builder's structure.
 */
function MenuOrder(props: {
  /** The menu's name, to tell one order from another. */
  readonly name: string;
  readonly rows: readonly MenuRow[];
  readonly onDrop: (from: MenuPlace, to: MenuPlace, position: "before" | "after" | "on") => void;
}) {
  const helpId = useId();
  const { dragAndDropHooks } = useDragAndDrop({
    getItems: (keys) => [...keys].map((key) => ({ "text/plain": String(key) })),
    onMove: (event) => {
      const places = placesOf(props.rows);
      const [key] = [...event.keys].map(String);
      const from = key === undefined ? undefined : places.get(key);
      const to = places.get(String(event.target.key));
      if (from === undefined || to === undefined) return;
      props.onDrop(from, to, event.target.dropPosition);
    },
  });
  return (
    <div className={styles.menu}>
      <p className={records.meta} id={helpId}>
        {t("menus.order_help")}
      </p>
      <Tree
        aria-label={t("menus.order_of", { name: props.name })}
        aria-describedby={helpId}
        selectionMode="none"
        expandedKeys={props.rows.map((r) => `t${String(r.key)}`)}
        dragAndDropHooks={dragAndDropHooks}
        className={styles.menuList}
      >
        {props.rows.map((row, i) => (
          <TreeItem
            key={`t${String(row.key)}`}
            id={`t${String(row.key)}`}
            textValue={row.label || t("menus.item_n", { n: i + 1 })}
          >
            <TreeItemContent>
              <OrderRow label={row.label || t("menus.item_n", { n: i + 1 })} />
            </TreeItemContent>
            {row.children.map((child, j) => (
              <TreeItem
                key={`c${String(child.key)}`}
                id={`c${String(child.key)}`}
                textValue={child.label || t("menus.item_n", { n: j + 1 })}
              >
                <TreeItemContent>
                  <OrderRow label={child.label || t("menus.item_n", { n: j + 1 })} />
                </TreeItemContent>
              </TreeItem>
            ))}
          </TreeItem>
        ))}
      </Tree>
    </div>
  );
}

function OrderRow(props: { readonly label: string }) {
  return (
    <div className={settings.row}>
      <AriaButton
        slot="drag"
        className={styles.orderGrip}
        aria-label={t("menus.drag", { name: props.label })}
      >
        ≡
      </AriaButton>
      <span>{props.label}</span>
    </div>
  );
}
