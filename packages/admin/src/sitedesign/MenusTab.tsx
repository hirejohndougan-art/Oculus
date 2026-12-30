/**
 * Design › Menus (T-084c, D-159; made anew by S-2820 after
 * design/2026-12-27-mockups, "Menus"): the site's main menu (in the header),
 * its footer menu and as many others as it needs (T-206c), one at a time.
 * MenuBoard.tsx shows the chosen one: what visitors see of it, what to add on
 * the left and its order on the right. An item leads to the site's home page,
 * one of its own pages (T-084d2), a record (shown only while it is public on
 * the site), a standard page (T-205c: left out while it is hidden), a search
 * or a web address, or is only a heading for the list under it (T-131v,
 * D-516: one level, and none in the footer).
 *
 * **Saved by itself**, a moment after the last change, in the design's draft
 * (`PUT /api/sites/:id/design/menus`, D-149) over the live menus
 * (`GET /api/sites/:id/menus`), and published with the rest of the design.
 * Nothing is sent while an item has no name or leads nowhere. The server
 * checks the menus whole (core's `validateSiteMenus`); its reasons are shown
 * by the item they are about. Names are plain text here and on the site.
 *
 * An exhibit's own menus (T-207d) are edited by the same form, kept with
 * the exhibit (ExhibitHeader.tsx): a main menu and as many others as it
 * needs, and no footer menu, which is the site's.
 */
import { useEffect, useRef, useState, type ReactNode } from "react";
import { t } from "../i18n";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { saveDraftPart, useDraftStart, type DraftStart } from "./draftStart";
import { api, problemText } from "../api";
import { Button, Field, Note, TextLink } from "../components/ui";
import records from "../records/Records.module.css";
import { Problems } from "../settings/Settings";
import board from "./MenuBoard.module.css";
import { MenuBoard, type MenuColors } from "./MenuBoard";
import { isConflict, SaveProblems } from "./SaveProblems";
import {
  MAX_MENU_NAME,
  MAX_SECONDARY_MENUS,
  MENU_NAMES,
  type MenuName,
  type MenusDraftView,
  type SiteDesignDraft,
  type SiteMenus,
  type SiteMenusView,
  type SiteThemeView,
} from "./types";
import { reasonsAt, standardChoices } from "./links";
import type { PagesSummary } from "./pageLists";
import { isSent, menuItemOf, menuRowOf, type MenuRow } from "./menu-tree";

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
  /** The exhibit whose menus they are: its pages are offered first. */
  readonly exhibitId?: string;
  /** The person edits that exhibit only, and is told nothing of the site's pages (T-207f). */
  readonly ownOnly?: boolean;
}

const siteOwner = (siteId: string): MenusOwner => ({
  usual: MENU_NAMES,
  at: { main: ["menus", "main"], footer: ["menus", "footer"], more: ["menus", "more"] },
  title: t("admin.sitedesign.menus_tab.menus"),
  help: t("menus.help"),
  mainHelp: t("menus.card.main"),
  header: `/sites/${siteId}/design/headers-footers`,
  saved: t("menus.saved"),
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
    (edited.find((menu) => menu.key === key)?.rows ?? []).filter(isSent).map(menuItemOf);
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
  /** The look as it would be, for what visitors see. */
  readonly look?: SiteThemeView | null;
}) {
  const { siteId, draft } = props;
  const queries = useQueryClient();
  /** Counts the times someone else's version was read: the form starts from it. */
  const [read, setRead] = useState(0);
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
      key={read}
      siteId={siteId}
      draft={draft}
      live={live.data?.version}
      start={start}
      pages={props.pages}
      look={props.look ?? null}
      reload={async () => {
        for (const queryKey of [designDraftKey(siteId), siteMenusKey(siteId)]) {
          await queries.refetchQueries({ queryKey, exact: true }, { throwOnError: true });
        }
        setRead((n) => n + 1);
      }}
    />
  );
}

const HEX = /^#[0-9a-f]{6}$/i;
/** The colors a menu is seen on, of a look's; none when they can't be read. */
export function menuColorsOf(colors: Readonly<Record<string, string | undefined>> | undefined): {
  readonly main?: MenuColors;
  readonly footer?: MenuColors;
} {
  const pair = (back: string | undefined, text: string | undefined) =>
    back !== undefined && text !== undefined && HEX.test(back) && HEX.test(text)
      ? { back, text }
      : undefined;
  const main = pair(colors?.headerBackground, colors?.headerText);
  const footer = pair(colors?.footerBackground, colors?.footerText);
  return { ...(main === undefined ? {} : { main }), ...(footer === undefined ? {} : { footer }) };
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
  readonly look: SiteThemeView | null;
  readonly reload: () => Promise<void>;
}) {
  const { siteId, draft } = props;
  const queries = useQueryClient();
  const from = useDraftStart(draft, props.live);
  /** The draft just saved, until this is drawn from it: never, when the tab was left meanwhile. */
  const after = useRef<DraftStart>(undefined);
  useEffect(() => {
    after.current = undefined;
  });
  return (
    <MenusForm
      siteId={siteId}
      owner={siteOwner(siteId)}
      start={props.start}
      pages={props.pages}
      colors={menuColorsOf(props.look?.effective.colors)}
      problems={(error) => <SaveProblems error={error} onReload={props.reload} />}
      save={async (menus) => {
        const saved = await saveSiteMenus(siteId, menus, after.current ?? from.start);
        after.current = { draft: saved.version };
        from.saved(saved);
        queries.setQueryData<{ draft: SiteDesignDraft }>(designDraftKey(siteId), (old) => ({
          draft: { theme: null, ...old?.draft, menus: saved },
        }));
      }}
    />
  );
}

/** How long after the last change the menus are saved. */
const SAVE_AFTER_MS = 600;

/** Why the menus can't be saved as they are, in words; undefined when they can. */
function unfinished(menus: readonly EditedMenu[]): string | undefined {
  if (menus.some((m) => m.name?.trim() === "")) return t("menus.wait.menu_name");
  const items = menus.flatMap((m) =>
    m.rows.filter(isSent).flatMap((r) => [...(r.heading ? [] : [r]), ...r.children]),
  );
  const named = menus.every((m) =>
    m.rows.filter(isSent).every((r) => [r, ...r.children].every((x) => x.label.trim() !== "")),
  );
  if (!named) return t("menus.wait.name");
  return items.some((r) => r.type !== "home" && r.value.trim() === "")
    ? t("menus.wait.where")
    : undefined;
}

export function MenusForm(props: {
  readonly siteId: string;
  readonly owner: MenusOwner;
  readonly start: SiteMenus;
  readonly pages: Pick<PagesSummary, "standard" | "hidden">;
  /** The colors its bar and foot have, when they are known. */
  readonly colors?: { readonly main?: MenuColors; readonly footer?: MenuColors };
  readonly save: (menus: SiteMenus) => Promise<void>;
  /** A save's refusal in words; left out, as `Problems` says it. */
  readonly problems?: (error: unknown) => ReactNode;
}) {
  const { siteId, owner } = props;
  const standard = standardChoices(props.pages);
  const [menus, setMenus] = useState(() => editedOf(props.start, owner.usual));
  /** The menus as they were last saved, or refused: anything else waits to be saved (S-1456). */
  const [settled, setSettled] = useState(menus);
  const [shown, setShown] = useState<string>(owner.usual[0] ?? "main");
  /** The secondary menu just taken out, and where it was. */
  const [removed, setRemoved] = useState<{ readonly menu: EditedMenu; readonly at: number }>();
  /** The save on its way: which menus it sends, and when it is over. */
  const sending = useRef<{ readonly menus: readonly EditedMenu[]; readonly over: Promise<void> }>(
    undefined,
  );
  const save = useMutation({
    mutationFn: (edited: readonly EditedMenu[]) => {
      const one = props.save(menusOf(edited));
      sending.current = { menus: edited, over: one.catch(() => undefined) };
      return one;
    },
  });
  const waits = unfinished(menus);
  const { mutate, isPending } = save;

  // Every change is saved by itself, one save at a time.
  useEffect(() => {
    if (menus === settled || waits !== undefined || isPending) return;
    const timer = setTimeout(() => {
      const done = () => {
        setSettled(menus);
      };
      mutate(menus, { onSuccess: done, onError: done });
    }, SAVE_AFTER_MS);
    return () => {
      clearTimeout(timer);
    };
  }, [menus, settled, waits, isPending, mutate]);
  // Left before the last change was: it is saved on the way out, after a save still on its way.
  const last = useRef<() => void>(undefined);
  useEffect(() => {
    last.current =
      menus === settled || waits !== undefined
        ? undefined
        : () => {
            const send = () => {
              props.save(menusOf(menus)).catch(() => undefined);
            };
            if (!isPending || sending.current === undefined) send();
            else if (sending.current.menus !== menus) void sending.current.over.then(send);
          };
  });
  useEffect(
    () => () => {
      last.current?.();
    },
    [],
  );

  const at = Math.max(
    0,
    menus.findIndex((m) => m.key === shown),
  );
  const menu = menus[at];
  const titleOf = ({ key, name }: EditedMenu) =>
    isUsual(key)
      ? MENU_TITLES[key]
      : (name ?? "").trim() === ""
        ? t("menus.unnamed")
        : (name ?? "");
  const change = (key: string, update: (one: EditedMenu) => EditedMenu) => {
    setRemoved(undefined);
    setMenus((old) => old.map((m) => (m.key === key ? update(m) : m)));
  };
  return (
    <section className={board.form} aria-label={owner.title}>
      <div className={board.top}>
        <h2 className={records.sectionTitle}>{owner.title}</h2>
        <p
          role="status"
          className={waits === undefined ? board.state : `${board.state} ${board.waits}`}
        >
          {waits ??
            (isPending || (menus !== settled && save.error === null)
              ? t("menus.saving")
              : save.error !== null
                ? t("menus.not_saved")
                : save.isSuccess
                  ? owner.saved
                  : "")}
        </p>
      </div>
      <p className={board.help}>{owner.help}</p>
      {props.problems === undefined ? <Problems error={save.error} /> : props.problems(save.error)}
      {save.error === null || menus !== settled || isConflict(save.error) ? null : (
        <div>
          <Button
            variant="secondary"
            onPress={() => {
              mutate(menus);
            }}
          >
            {t("menus.save_again")}
          </Button>
        </div>
      )}
      <div className={board.cards} role="group" aria-label={t("menus.which")}>
        {menus.map((one) => (
          <button
            key={one.key}
            type="button"
            aria-pressed={one === menu}
            onClick={() => {
              setShown(one.key);
            }}
          >
            <strong>{titleOf(one)}</strong>
            <span>
              {one.key === "main"
                ? owner.mainHelp
                : one.key === "footer"
                  ? t("menus.card.footer")
                  : t("menus.card.other")}
            </span>
          </button>
        ))}
        <button
          type="button"
          className={board.another}
          disabled={menus.length - owner.usual.length >= MAX_SECONDARY_MENUS}
          onClick={() => {
            const key = newMenuId();
            setRemoved(undefined);
            setMenus((old) => [...old, { key, name: newMenuName(old), rows: [] }]);
            setShown(key);
          }}
        >
          {t("menus.add_another")}
        </button>
      </div>
      <div className={board.gone} role="status">
        {removed === undefined ? null : (
          <>
            <span>{t("menus.menu_removed", { name: titleOf(removed.menu) })}</span>
            <Button
              variant="link"
              onPress={() => {
                const { menu: back, at: place } = removed;
                setMenus((old) => [...old.slice(0, place), back, ...old.slice(place)]);
                setShown(back.key);
                setRemoved(undefined);
              }}
            >
              {t("menus.put_back")}
            </Button>
          </>
        )}
      </div>
      {menu === undefined ? null : (
        <>
          {isUsual(menu.key) ? null : (
            <div className={board.named}>
              <Field
                label={t("menus.name")}
                name="menu-name"
                value={menu.name ?? ""}
                maxLength={MAX_MENU_NAME}
                isRequired
                error={
                  reasonsAt(save.error, [...owner.at.more, at - owner.usual.length, "name"])[0]
                }
                onChange={(name) => {
                  change(menu.key, (one) => ({ ...one, name }));
                }}
              />
              <p className={records.meta}>
                {t("menus.secondary_help")}{" "}
                <TextLink href={owner.header}>{t("menus.secondary_place")}</TextLink>
              </p>
              <Button
                variant="secondary"
                aria-label={t("menus.remove_menu_label", { name: titleOf(menu) })}
                onPress={() => {
                  setRemoved({ menu, at });
                  setMenus((old) => old.filter((one) => one.key !== menu.key));
                  setShown(owner.usual[0] ?? "main");
                }}
              >
                {t("menus.remove_menu")}
              </Button>
            </div>
          )}
          <MenuBoard
            key={menu.key}
            siteId={siteId}
            name={titleOf(menu)}
            rows={menu.rows}
            nests={menu.key !== "footer"}
            standard={standard}
            exhibitId={owner.exhibitId}
            ownOnly={owner.ownOnly === true}
            colors={menu.key === "footer" ? props.colors?.footer : props.colors?.main}
            problems={(top, child) =>
              // Only of the menus as they were sent.
              menus !== settled
                ? []
                : reasonsAt(save.error, [
                    ...(isUsual(menu.key)
                      ? owner.at[menu.key]
                      : [...owner.at.more, at - owner.usual.length, "items"]),
                    top,
                    ...(child === undefined ? [] : ["children", child]),
                  ])
            }
            onChange={(next) => {
              change(menu.key, (one) => {
                const rows = next(one.rows);
                return rows === undefined || rows === one.rows ? one : { ...one, rows };
              });
            }}
          />
        </>
      )}
    </section>
  );
}
