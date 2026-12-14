/**
 * Design › Menus (T-084c, D-159): the site's main menu (in the header) and
 * its footer menu, each an ordered list of links with a label. A link goes
 * to the site's home page, one of its own pages (T-084d2), a record (by its
 * ID; the public pages show it only while it is public on the site), a
 * search, or a web address (`https://` or `http://`); links.tsx edits each. Saved as a draft
 * (`PUT /api/sites/:id/design/menus`, D-149) over the live menus
 * (`GET /api/sites/:id/menus`) and published with the rest of the design.
 *
 * The server checks the menus whole (core's `validateSiteMenus`); its
 * reasons are shown next to the link they are about. Labels are plain text
 * here and on the public pages.
 */
import { useState, type SubmitEvent } from "react";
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
  MENU_NAMES,
  type MenuName,
  type MenusDraftView,
  type SiteDesignDraft,
  type SiteMenus,
  type SiteMenusView,
  type SitePage,
} from "./types";
import { LinkFields, linkItemOf, linkRowOf, reasonsAt, type LinkRow } from "./links";
import { t } from "../i18n";

const MENU_TITLES: Readonly<Record<MenuName, string>> = {
  main: "Main menu",
  footer: "Footer menu",
};

const MENU_HELP: Readonly<Record<MenuName, string>> = {
  main: "Shown in the header of every public page, in this order.",
  footer: "Shown in the footer of every public page, in this order.",
};

export function siteMenusKey(siteId: string) {
  return ["site", siteId, "menus"] as const;
}

function designDraftKey(siteId: string) {
  return ["site", siteId, "design"] as const;
}

function rowsOf(menus: SiteMenus): Record<MenuName, LinkRow[]> {
  return { main: menus.main.map(linkRowOf), footer: menus.footer.map(linkRowOf) };
}

export function MenusTab(props: {
  readonly siteId: string;
  readonly draft: MenusDraftView | null;
  /** The pages a link may go to: the pages' draft, else the live pages. */
  readonly pages: readonly SitePage[];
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
  readonly pages: readonly SitePage[];
}) {
  const { siteId, draft } = props;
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

  function change(menu: MenuName, update: (list: LinkRow[]) => LinkRow[]) {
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

  function submit(event: SubmitEvent) {
    event.preventDefault();
    setSaved(false);
    save.mutate(
      { main: rows.main.map(linkItemOf), footer: rows.footer.map(linkItemOf) },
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
          <ol className={styles.menuList}>
            {rows[menu].map((row, index) => {
              const name = row.label.trim() === "" ? `link ${String(index + 1)}` : row.label;
              const reasons = reasonsAt(save.error, ["menus", menu, index]);
              return (
                <li
                  key={row.key}
                  className={styles.menuRow}
                  role="group"
                  aria-label={`${MENU_TITLES[menu]}: ${name}`}
                >
                  <LinkFields
                    row={row}
                    pages={props.pages}
                    maxLabel={MAX_MENU_LABEL}
                    onChange={(changed) => {
                      change(menu, (list) => list.map((r) => (r.key === row.key ? changed : r)));
                    }}
                  />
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
                </li>
              );
            })}
          </ol>
          <Button
            variant="secondary"
            isDisabled={rows[menu].length >= MAX_MENU_ITEMS}
            onPress={() => {
              change(menu, (list) => [...list, linkRowOf({ label: "", link: { type: "home" } })]);
            }}
          >
            {menu === "main"
              ? t("admin.sitedesign.menus_tab.add_a_link_to_the")
              : t("admin.sitedesign.menus_tab.add_a_link_to_the_2")}
          </Button>
          {rows[menu].length >= MAX_MENU_ITEMS ? (
            <p className={records.meta}>A menu holds at most {String(MAX_MENU_ITEMS)} links.</p>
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
