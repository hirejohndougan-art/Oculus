/**
 * What of a site's design isn't live yet, as the line at the top of Design
 * counts it and "Changes not live yet" lists it (S-2800).
 */
import { t } from "../i18n";
import type { SiteDesignDraft, SiteHeaderFooter, SiteMenus, SiteThemeView } from "./types";

/** The parts that are one change each; a site's pages are counted one by one. */
export type ChangedPart = "theme" | "menus" | "header_footer" | "page_templates";

export function changedParts(draft: SiteDesignDraft): readonly ChangedPart[] {
  return [
    ...(draft.theme === null ? [] : (["theme"] as const)),
    ...((draft.headerFooter ?? null) === null ? [] : (["header_footer"] as const)),
    ...((draft.menus ?? null) === null ? [] : (["menus"] as const)),
    ...((draft.fieldDisplay ?? null) === null ? [] : (["page_templates"] as const)),
  ];
}

export interface Waiting {
  readonly count: number;
  /** Something would change for visitors: only pages still marked as drafts doesn't count (T-205b). */
  readonly publishes: boolean;
  /** How many pages are still marked as drafts, when nothing else is left. */
  readonly onlyDrafts?: number;
}

export function waitingOf(draft: SiteDesignDraft): Waiting {
  const parts = changedParts(draft).length;
  const pages = draft.pages ?? null;
  if (pages === null) return { count: parts, publishes: parts > 0 };
  const count =
    parts + Math.max(1, pages.changed + pages.waiting + (pages.listed === true ? 1 : 0));
  return parts === 0 && pages.nothing
    ? { count, publishes: false, onlyDrafts: pages.waiting }
    : { count, publishes: true };
}

/** As text, whatever order its keys are in: what was just saved here isn't in the server's. */
const textOf = (value: unknown) =>
  JSON.stringify(value ?? null, (_key, v: unknown) =>
    typeof v === "object" && v !== null && !Array.isArray(v)
      ? Object.fromEntries(Object.entries(v).sort(([a], [b]) => (a < b ? -1 : 1)))
      : v,
  );
const same = (a: unknown, b: unknown) => textOf(a) === textOf(b);
/** "the header, the footer and the notice", in the reader's language; undefined for none. */
function listed(words: readonly (string | false)[]): string | undefined {
  const said = words.filter((w) => w !== false);
  return said.length === 0
    ? undefined
    : new Intl.ListFormat(document.documentElement.lang || "en").format(said);
}

/** What of the look differs from what is live, and the screen where most of it is changed. */
export function themeChange(
  draft: SiteThemeView,
  live: SiteThemeView | null,
): { readonly what: string | undefined; readonly tab: string } {
  const theme = live?.themeKey !== draft.themeKey;
  const [now, was] = [draft.adjustments, live?.adjustments ?? {}];
  const [colors, fonts, layouts] = (["colors", "fonts", "layouts"] as const).map(
    (k) => !same(now[k], was[k]),
  );
  return {
    what: listed([
      theme && t("design.change.of_theme"),
      colors === true && t("design.change.of_colors"),
      fonts === true && t("design.change.of_fonts"),
      layouts === true && t("design.change.of_layouts"),
    ]),
    tab: theme ? "themes" : colors === true || fonts === true ? "theme-settings" : "page-templates",
  };
}

export function headerFooterChange(
  draft: SiteHeaderFooter,
  live: SiteHeaderFooter | undefined,
): string | undefined {
  if (live === undefined) return undefined;
  return listed([
    !same(draft.header, live.header) && t("design.change.of_header"),
    !same(draft.footer, live.footer) && t("design.change.of_footer"),
    !same(draft.notice, live.notice) && t("design.change.of_notice"),
    !same(draft.itemTabs, live.itemTabs) && t("design.change.of_tabs"),
    !same(draft.pageParts, live.pageParts) && t("design.change.of_parts"),
  ]);
}

export function menusChange(draft: SiteMenus, live: SiteMenus | undefined): string | undefined {
  if (live === undefined) return undefined;
  const was = new Map((live.more ?? []).map((m) => [m.id, m]));
  const now = draft.more ?? [];
  return listed([
    !same(draft.main, live.main) && t("design.change.of_main_menu"),
    !same(draft.footer, live.footer) && t("design.change.of_footer_menu"),
    (now.length !== was.size || now.some((m) => !same(m, was.get(m.id)))) &&
      t("design.change.of_other_menus"),
  ]);
}
