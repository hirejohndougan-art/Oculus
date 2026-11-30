/**
 * Design › Menus (T-084c, D-159): the site's main menu (in the header) and
 * its footer menu, each an ordered list of links with a label. A link goes
 * to the site's home page, a record (by its ID; the public pages show it
 * only while it is public on the site), a search, or a web address
 * (`https://` or `http://`). Saved as a draft
 * (`PUT /api/sites/:id/design/menus`, D-149) over the live menus
 * (`GET /api/sites/:id/menus`) and published with the rest of the design.
 *
 * The server checks the menus whole (core's `validateSiteMenus`); its
 * reasons are shown next to the link they are about. Labels are plain text
 * here and on the public pages.
 */
import { useState, type SubmitEvent } from "react";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { ApiError, api, problemText } from "../api";
import { Button, Note } from "../components/ui";
import { Choice, TextInput } from "../records/controls";
import records from "../records/Records.module.css";
import { Problems } from "../settings/Settings";
import settings from "../settings/Settings.module.css";
import styles from "./SiteDesign.module.css";
import {
  MAX_MENU_ITEMS,
  MAX_MENU_LABEL,
  MENU_NAMES,
  type MenuItem,
  type MenuName,
  type MenusDraftView,
  type SiteDesignDraft,
  type SiteMenus,
  type SiteMenusView,
} from "./types";

type LinkType = MenuItem["link"]["type"];

/** One link as edited: the value is the record ID, the search or the address. */
interface Row {
  readonly key: number;
  readonly label: string;
  readonly type: LinkType;
  readonly value: string;
}

const MENU_TITLES: Readonly<Record<MenuName, string>> = {
  main: "Main menu",
  footer: "Footer menu",
};

const MENU_HELP: Readonly<Record<MenuName, string>> = {
  main: "Shown in the header of every public page, in this order.",
  footer: "Shown in the footer of every public page, in this order.",
};

const LINK_CHOICES: readonly { id: LinkType; label: string }[] = [
  { id: "home", label: "The site's home page" },
  { id: "record", label: "A record" },
  { id: "search", label: "A search" },
  { id: "url", label: "A web address" },
];

const VALUE_LABELS: Readonly<Record<Exclude<LinkType, "home">, string>> = {
  record: "The record's ID",
  search: "Search for",
  url: "Web address (https://…)",
};

export function siteMenusKey(siteId: string) {
  return ["site", siteId, "menus"] as const;
}

function designDraftKey(siteId: string) {
  return ["site", siteId, "design"] as const;
}

let nextKey = 0;
function rowOf(item: MenuItem): Row {
  nextKey += 1;
  const { link } = item;
  const value =
    link.type === "record"
      ? link.recordId
      : link.type === "search"
        ? link.query
        : link.type === "url"
          ? link.url
          : "";
  return { key: nextKey, label: item.label, type: link.type, value };
}

function itemOf(row: Row): MenuItem {
  const value = row.value.trim();
  const link =
    row.type === "record"
      ? { type: "record" as const, recordId: value }
      : row.type === "search"
        ? { type: "search" as const, query: value }
        : row.type === "url"
          ? { type: "url" as const, url: value }
          : { type: "home" as const };
  return { label: row.label, link };
}

function rowsOf(menus: SiteMenus): Record<MenuName, Row[]> {
  return { main: menus.main.map(rowOf), footer: menus.footer.map(rowOf) };
}

/** The server's reasons about one link (paths `["menus", menu, index, …]`). */
function reasonsFor(error: unknown, menu: MenuName, index: number): string[] {
  if (!(error instanceof ApiError)) return [];
  const issues = error.body.issues;
  if (!Array.isArray(issues)) return [];
  const out: string[] = [];
  for (const raw of issues as unknown[]) {
    if (typeof raw !== "object" || raw === null) continue;
    const { path, message } = raw as { path?: unknown; message?: unknown };
    if (!Array.isArray(path) || typeof message !== "string") continue;
    const at = path[0] === "menus" ? path.slice(1) : path;
    if (at[0] === menu && at[1] === index) out.push(message);
  }
  return out;
}

export function MenusTab(props: {
  readonly siteId: string;
  readonly draft: MenusDraftView | null;
}) {
  const { siteId, draft } = props;
  const live = useQuery({
    queryKey: siteMenusKey(siteId),
    queryFn: () => api<SiteMenusView>(`/api/sites/${encodeURIComponent(siteId)}/menus`),
  });
  if (draft === null && live.data === undefined) {
    return live.error === null ? (
      <p role="status">Loading…</p>
    ) : (
      <Note tone="amber" alert>
        {problemText(live.error)}
      </Note>
    );
  }
  const start = draft?.menus ?? live.data?.menus ?? { main: [], footer: [] };
  return <MenusForm siteId={siteId} draft={draft} start={start} />;
}

function MenusForm(props: {
  readonly siteId: string;
  readonly draft: MenusDraftView | null;
  readonly start: SiteMenus;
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
        draft: { theme: old?.draft.theme ?? null, menus: reply.menus },
      }));
      return reply.menus;
    },
  });

  function change(menu: MenuName, update: (list: Row[]) => Row[]) {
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
      { main: rows.main.map(itemOf), footer: rows.footer.map(itemOf) },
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
        Menus
      </h2>
      <p className={records.meta}>
        Each link has a label people see and where it goes. A record shows in the menu only while it
        is public on this site.
      </p>
      {MENU_NAMES.map((menu) => (
        <fieldset key={menu} className={styles.menu}>
          <legend className={records.sectionTitle}>{MENU_TITLES[menu]}</legend>
          <p className={records.meta}>{MENU_HELP[menu]}</p>
          {rows[menu].length === 0 ? <p className={records.meta}>No links yet.</p> : null}
          <ol className={styles.menuList}>
            {rows[menu].map((row, index) => {
              const name = row.label.trim() === "" ? `link ${String(index + 1)}` : row.label;
              const reasons = reasonsFor(save.error, menu, index);
              return (
                <li
                  key={row.key}
                  className={styles.menuRow}
                  role="group"
                  aria-label={`${MENU_TITLES[menu]}: ${name}`}
                >
                  <TextInput
                    label="Label"
                    value={row.label}
                    maxLength={MAX_MENU_LABEL}
                    isRequired
                    onChange={(label) => {
                      change(menu, (list) =>
                        list.map((r) => (r.key === row.key ? { ...r, label } : r)),
                      );
                    }}
                  />
                  <Choice
                    label="Goes to"
                    value={row.type}
                    options={LINK_CHOICES}
                    onChange={(value) => {
                      const type = LINK_CHOICES.find((c) => c.id === value)?.id ?? "home";
                      change(menu, (list) =>
                        list.map((r) => (r.key === row.key ? { ...r, type, value: "" } : r)),
                      );
                    }}
                  />
                  {row.type === "home" ? null : (
                    <TextInput
                      label={VALUE_LABELS[row.type]}
                      value={row.value}
                      isRequired
                      onChange={(value) => {
                        change(menu, (list) =>
                          list.map((r) => (r.key === row.key ? { ...r, value } : r)),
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
                      Move up
                    </Button>
                    <Button
                      variant="secondary"
                      isDisabled={index === rows[menu].length - 1}
                      onPress={() => {
                        move(menu, index, 1);
                      }}
                    >
                      Move down
                    </Button>
                    <Button
                      variant="secondary"
                      onPress={() => {
                        change(menu, (list) => list.filter((r) => r.key !== row.key));
                      }}
                    >
                      Remove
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
              change(menu, (list) => [...list, rowOf({ label: "", link: { type: "home" } })]);
            }}
          >
            {menu === "main" ? "Add a link to the main menu" : "Add a link to the footer menu"}
          </Button>
          {rows[menu].length >= MAX_MENU_ITEMS ? (
            <p className={records.meta}>A menu holds at most {String(MAX_MENU_ITEMS)} links.</p>
          ) : null}
        </fieldset>
      ))}
      <Problems error={save.error} />
      {saved ? (
        <div aria-live="polite">
          <Note tone="green">Menus saved in the draft. Publish to show them.</Note>
        </div>
      ) : null}
      <div className={records.actions}>
        <Button type="submit" variant="primary" isDisabled={save.isPending}>
          Save menus
        </Button>
      </div>
    </form>
  );
}
