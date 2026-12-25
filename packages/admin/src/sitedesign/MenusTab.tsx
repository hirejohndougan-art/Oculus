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
 */
import { useState, type ReactNode, type SubmitEvent } from "react";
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
import { api, problemText } from "../api";
import { Button, Note } from "../components/ui";
import records from "../records/Records.module.css";
import { Problems } from "../settings/Settings";
import settings from "../settings/Settings.module.css";
import styles from "./SiteDesign.module.css";
import {
  MAX_MENU_ITEMS,
  MAX_MENU_LABEL,
  MAX_MENU_SUBITEMS,
  MENU_NAMES,
  type MenuName,
  type MenusDraftView,
  type SiteDesignDraft,
  type SiteMenus,
  type SiteMenusView,
  type SitePage,
  type SitePages,
} from "./types";
import { LinkFields, linkRowOf, reasonsAt, standardChoices, type StandardChoice } from "./links";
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

const MENU_TITLES: Readonly<Record<MenuName, string>> = {
  get main() {
    return t("admin.sitedesign.menus_tab.main_menu");
  },
  get footer() {
    return t("admin.sitedesign.menus_tab.footer_menu");
  },
};

const MENU_HELP: Readonly<Record<MenuName, string>> = {
  get main() {
    return t("admin.sitedesign.menus_tab.shown_in_the_header_of_every");
  },
  get footer() {
    return t("admin.sitedesign.menus_tab.shown_in_the_footer_of_every");
  },
};

export function siteMenusKey(siteId: string) {
  return ["site", siteId, "menus"] as const;
}

function designDraftKey(siteId: string) {
  return ["site", siteId, "design"] as const;
}

function rowsOf(menus: SiteMenus): Record<MenuName, readonly MenuRow[]> {
  return { main: menus.main.map(menuRowOf), footer: menus.footer.map(menuRowOf) };
}

export function MenusTab(props: {
  readonly siteId: string;
  readonly draft: MenusDraftView | null;
  /** The pages a link may go to, and the standard pages hidden: the pages' draft, else the live pages. */
  readonly pages: SitePages;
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
  return <MenusForm siteId={siteId} draft={draft} start={start} pages={props.pages} />;
}

function MenusForm(props: {
  readonly siteId: string;
  readonly draft: MenusDraftView | null;
  readonly start: SiteMenus;
  readonly pages: SitePages;
}) {
  const { siteId, draft } = props;
  const standard = standardChoices(props.pages);
  const queries = useQueryClient();
  const [rows, setRows] = useState(() => rowsOf(props.start));
  const [saved, setSaved] = useState(false);
  const save = useMutation({
    mutationFn: async (menus: SiteMenus) => {
      const reply = await api<{ menus: MenusDraftView }>(
        `/api/sites/${encodeURIComponent(siteId)}/design/menus`,
        {
          method: "PUT",
          body: menus,
          ...(draft === null ? { ifNoneMatch: true } : { ifMatch: draft.version }),
        },
      );
      queries.setQueryData<{ draft: SiteDesignDraft }>(designDraftKey(siteId), (old) => ({
        draft: { theme: null, ...old?.draft, menus: reply.menus },
      }));
      return reply.menus;
    },
  });

  function change(menu: MenuName, update: (list: readonly MenuRow[]) => readonly MenuRow[]) {
    setSaved(false);
    setRows((old) => ({ ...old, [menu]: update(old[menu]) }));
  }

  function move(menu: MenuName, index: number, by: -1 | 1) {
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
  function tree(
    menu: MenuName,
    next: (list: readonly MenuRow[]) => readonly MenuRow[] | undefined,
  ) {
    change(menu, (list) => next(list) ?? list);
  }

  function submit(event: SubmitEvent) {
    event.preventDefault();
    setSaved(false);
    save.mutate(
      { main: rows.main.map(menuItemOf), footer: rows.footer.map(menuItemOf) },
      {
        onSuccess: () => {
          setSaved(true);
        },
      },
    );
  }

  return (
    <form className={records.panel} aria-labelledby="menus-title" onSubmit={submit}>
      <h2 id="menus-title" className={records.sectionTitle}>
        {t("admin.sitedesign.menus_tab.menus")}
      </h2>
      <p className={records.meta}>{t("admin.sitedesign.menus_tab.each_link_has_a_label")}</p>
      {MENU_NAMES.map((menu) => (
        <fieldset key={menu} className={styles.menu}>
          <legend className={records.sectionTitle}>{MENU_TITLES[menu]}</legend>
          <p className={records.meta}>{MENU_HELP[menu]}</p>
          {rows[menu].length === 0 ? (
            <p className={records.meta}>{t("admin.sitedesign.menus_tab.no_links_yet")}</p>
          ) : null}
          {menu === "main" && rows.main.length > 1 ? (
            <MenuOrder
              rows={rows.main}
              onDrop={(from, to, position) => {
                tree("main", (list) => dropMenuItem(list, from, to, position));
              }}
            />
          ) : null}
          <MenuList empty={rows[menu].length === 0}>
            {rows[menu].map((row, index) => {
              const name =
                row.label.trim() === ""
                  ? t("admin.sitedesign.menus_tab.link_index", { index: index + 1 })
                  : row.label;
              const reasons = reasonsAt(save.error, ["menus", menu, index]);
              return (
                <MenuGroup key={row.key} label={`${MENU_TITLES[menu]}: ${name}`}>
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
                      pages={props.pages.pages}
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
                      isDisabled={index === rows[menu].length - 1}
                      onPress={() => {
                        move(menu, index, 1);
                      }}
                    >
                      {t("admin.sitedesign.menus_tab.move_down")}
                    </Button>
                    {menu === "main" ? (
                      <Button
                        variant="secondary"
                        isDisabled={
                          index === 0 ||
                          row.children.length > 0 ||
                          (rows.main[index - 1]?.children.length ?? 0) >= MAX_MENU_SUBITEMS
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
                  {menu !== "main" ? null : (
                    <DropDown
                      row={row}
                      index={index}
                      pages={props.pages.pages}
                      standard={standard}
                      problems={(child) =>
                        reasonsAt(save.error, ["menus", menu, index, "children", child])
                      }
                      onChange={(next) => {
                        tree(menu, next);
                      }}
                    />
                  )}
                </MenuGroup>
              );
            })}
          </MenuList>
          <Button
            variant="secondary"
            isDisabled={rows[menu].length >= MAX_MENU_ITEMS}
            onPress={() => {
              change(menu, (list) => [...list, newMenuRow()]);
            }}
          >
            {menu === "main"
              ? t("admin.sitedesign.menus_tab.add_a_link_to_the")
              : t("admin.sitedesign.menus_tab.add_a_link_to_the_2")}
          </Button>
          {rows[menu].length >= MAX_MENU_ITEMS ? (
            <p className={records.meta}>
              {t("admin.sitedesign.menus_tab.a_menu_holds_at_most_max", { MAX_MENU_ITEMS })}
            </p>
          ) : null}
        </fieldset>
      ))}
      <Problems error={save.error} />
      {saved ? (
        <div aria-live="polite">
          <Note tone="green">{t("admin.sitedesign.menus_tab.menus_saved_in_the_draft")}</Note>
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

/** A menu's links; no list at all while there are none (S-1031). */
function MenuList(props: { readonly empty: boolean; readonly children: ReactNode }) {
  return props.empty ? null : <ol className={styles.menuList}>{props.children}</ol>;
}

/** One link's fields and buttons: a named group inside its list item, so the list keeps its items (S-1031). */
function MenuGroup(props: { readonly label: string; readonly children: ReactNode }) {
  return (
    <li>
      <div className={styles.menuRow} role="group" aria-label={props.label}>
        {props.children}
      </div>
    </li>
  );
}

/** A main-menu item's drop-down: its links, each edited, moved, taken out or removed. */
function DropDown(props: {
  readonly row: MenuRow;
  readonly index: number;
  readonly pages: readonly SitePage[];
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
              <MenuGroup key={child.key} label={t("menus.sub_item", { name, child: childName })}>
                <LinkFields
                  row={child}
                  pages={props.pages}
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
              </MenuGroup>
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
  readonly rows: readonly MenuRow[];
  readonly onDrop: (from: MenuPlace, to: MenuPlace, position: "before" | "after" | "on") => void;
}) {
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
      <p className={records.meta} id="menu-order-help">
        {t("menus.order_help")}
      </p>
      <Tree
        aria-label={t("menus.order")}
        aria-describedby="menu-order-help"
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
      <AriaButton slot="drag" aria-label={t("menus.drag", { name: props.label })}>
        ≡
      </AriaButton>
      <span>{props.label}</span>
    </div>
  );
}
