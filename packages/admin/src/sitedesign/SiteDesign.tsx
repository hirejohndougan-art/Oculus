/**
 * A site's Design (T-084a, D-025, D-132, D-135, D-138): one page with seven
 * tabs, for the site's managers and system managers (the server decides:
 * anyone else's `GET /api/sites/:id/theme` is 404, and the page says so).
 *
 * - **Themes:** the installed themes (`GET /api/themes`); choosing one saves
 *   it as the site's theme, keeping the site's own colours and fonts.
 * - **Theme settings:** the site's colours and fonts over its theme (only
 *   the ones changed are kept, D-025), saved with the contrast check:
 *   colours too low in contrast are refused with the server's reasons,
 *   ones close to the line are saved and listed; and the site's logo with
 *   its required text description (T-079c).
 * - **Menus** (T-084c, D-159): the main and footer menus, each an ordered
 *   list of labelled links (home, a record, a search or a web address),
 *   saved as a draft (`PUT /api/sites/:id/design/menus`); MenusTab.tsx.
 * - **Pages** (T-084d2, D-161): the site's own pages, from blocks, saved as
 *   a draft (`PUT /api/sites/:id/design/pages`); PagesTab.tsx.
 * - **Exhibits** (T-088i2): a cover page and the pages it leads through,
 *   saved with the pages as they were read; ExhibitsTab.tsx.
 * - **Page templates** (T-084e): each kind of page's layout; and which of
 *   each record template's public fields the site shows (T-082c, D-164),
 *   saved as a draft (`PUT /api/sites/:id/design/field-display`);
 *   FieldDisplay.tsx.
 * - **Headers and Footers** (T-084f1, D-161): the site's one header and
 *   one footer as blocks, saved as a draft; HeadersFootersTab.tsx.
 * - **The edit bar** (T-087a, D-166): "View the site with the edit bar"
 *   opens the public site in a new tab with the bar; its Edit page comes
 *   back to the Pages tab with that page open (`?page=<id>`); OpenSite.tsx.
 * - **Redirects** (T-088a, D-167): old links sent on to new addresses on
 *   the site, live as soon as saved (not drafted); RedirectsTab.tsx.
 * - **Search and sharing** (T-088c3, D-169): whether search engines are
 *   asked not to list the site, and its description; saved live, not
 *   drafted; SearchTab.tsx.
 * - **Media** (T-088e3, D-171): the site's own images, added, described and
 *   removed at once (files, like the logo, aren't drafted); MediaTab.tsx.
 * - **News** and **Events** (T-088j4, D-176): posts and events, each saved
 *   on its own as a draft or published, and other sites' events imported
 *   (D-028); NewsEventsTabs.tsx.
 * - **Drafts** (T-084b, D-149): the theme and its colours and fonts are
 *   saved as a draft (`PUT /api/sites/:id/design/theme`), shown here over
 *   the live settings; a bar above the tabs says what isn't published yet
 *   and publishes or discards it. The logo is a file and changes at once
 *   (D-149).
 *
 * Every value from the server is shown as text; nothing from a theme is
 * written into the page as markup or style except a colour swatch, whose
 * value must be `#rrggbb` (checked here again, D-132).
 */
import { NoPublicAddressNote } from "../frame/ViewPublicSite";
import {
  Suspense,
  lazy,
  useEffect,
  useRef,
  useState,
  type ReactNode,
  type SubmitEvent,
} from "react";
import { NavLink, Navigate, useOutletContext, useParams } from "react-router";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { ApiError, api, problemText, uploadFile } from "../api";
import { Button, Note } from "../components/ui";
import type { FrameContext } from "../frame/Frame";
import { Choice, TextInput } from "../records/controls";
import records from "../records/Records.module.css";
import { Problems } from "../settings/Settings";
import { confirmationOf, issuesOf, type Confirmation } from "../settings/templateForm";
import { ThemePreview } from "./ThemePreview";
import settings from "../settings/Settings.module.css";
import styles from "./SiteDesign.module.css";
import { MenusTab, siteMenusKey } from "./MenusTab";
import { StarterThemes } from "./StarterThemes";

// Packs and the directory (T-123b, T-123c): system managers only, loaded when shown.
// Which of them the site's page builder offers (S-520): its managers.
const SitePacks = lazy(() => import("./SitePacks").then((m) => ({ default: m.SitePacks })));
const Packs = lazy(() => import("./Packs").then((m) => ({ default: m.Packs })));
import { Swatch } from "./Swatch";
import { ExhibitsTab } from "./ExhibitsTab";
import { PagesTab, sitePagesKey, useSitePages } from "./PagesTab";
import { HeadersFootersTab, siteHeaderFooterKey } from "./HeadersFootersTab";
import { OpenSiteButton } from "./OpenSite";
import { FieldDisplay, siteFieldDisplayKey } from "./FieldDisplay";
import { RedirectsTab } from "./RedirectsTab";
import { SearchTab } from "./SearchTab";
import { MediaTab } from "./MediaTab";
import { EventsTab, NewsTab } from "./NewsEventsTabs";
import {
  COLOR_LABELS,
  COLOR_ROLES,
  FONT_LABELS,
  FONT_USES,
  FONTS,
  LAYOUT_LABELS,
  PAGE_TEMPLATE_CHOICES,
  PAGE_TEMPLATE_KEYS,
  PAGE_TEMPLATE_LABELS,
  isColor,
  type ColorRole,
  type ContrastFinding,
  type FontUse,
  type PageTemplateKey,
  type InstalledTheme,
  type SiteDesignDraft,
  type SitePages,
  type SiteLogo,
  type SiteThemeView,
  type SiteThemeUnreadable,
  type ThemeDraftView,
  type ThemeAdjustments,
} from "./types";
import { t } from "../i18n";

export const TABS = [
  {
    path: "menus",
    get label() {
      return t("admin.sitedesign.site_design.menus");
    },
  },
  {
    path: "pages",
    get label() {
      return t("admin.sitedesign.site_design.pages");
    },
  },
  {
    path: "exhibits",
    get label() {
      return t("admin.sitedesign.site_design.exhibits");
    },
  },
  {
    path: "themes",
    get label() {
      return t("admin.sitedesign.site_design.themes");
    },
  },
  {
    path: "theme-settings",
    get label() {
      return t("admin.sitedesign.site_design.theme_settings");
    },
  },
  {
    path: "page-templates",
    get label() {
      return t("admin.sitedesign.site_design.page_templates");
    },
  },
  {
    path: "headers-footers",
    get label() {
      return t("admin.sitedesign.site_design.headers_and_footers");
    },
  },
  {
    path: "redirects",
    get label() {
      return t("admin.sitedesign.site_design.redirects");
    },
  },
  {
    path: "search",
    get label() {
      return t("admin.sitedesign.site_design.search_and_sharing");
    },
  },
  {
    path: "media",
    get label() {
      return t("admin.sitedesign.site_design.media");
    },
  },
  {
    path: "news",
    get label() {
      return t("admin.sitedesign.site_design.news");
    },
  },
  {
    path: "events",
    get label() {
      return t("admin.sitedesign.site_design.events");
    },
  },
] as const;

export function siteThemeKey(siteId: string) {
  return ["site", siteId, "theme"] as const;
}

/** The site's theme settings, or 404 for someone who can't manage the site. */
export function useSiteTheme(siteId: string | undefined) {
  return useQuery({
    queryKey: siteThemeKey(siteId ?? ""),
    queryFn: () =>
      api<{ settings: SiteThemeView | SiteThemeUnreadable | null }>(
        `/api/sites/${encodeURIComponent(siteId ?? "")}/theme`,
      ),
    enabled: siteId !== undefined,
  });
}

/** Sites › Design: the page and its tabs. */
export function SiteDesign() {
  const { me } = useOutletContext<FrameContext>();
  const { siteId = "", tab } = useParams();
  const site = me.sites.find((s) => s.siteId === siteId);
  const theme = useSiteTheme(siteId);
  const stored = theme.data?.settings ?? null;
  const unreadableTheme = stored !== null && "unreadableTheme" in stored ? stored : null;
  const live: SiteThemeView | null =
    stored !== null && !("unreadableTheme" in stored) ? stored : null;
  const drafts = useSiteDesignDraft(theme.data === undefined ? undefined : siteId);
  const livePages = useSitePages(
    siteId,
    theme.data !== undefined && (tab === "menus" || tab === "headers-footers"),
  );
  const linkSet = drafts.data?.draft.pages?.pages ?? livePages.data?.pages ?? { pages: [] };
  const linkPages = linkSet.pages;
  if (tab === undefined) return <Navigate to={`/sites/${siteId}/design/themes`} replace />;
  const known = TABS.find((t) => t.path === tab);
  const heading = (
    <div>
      <h1 className={records.pageTitle}>
        {t("admin.sitedesign.site_design.design_what", {
          what: site === undefined ? "" : `: ${site.siteName}`,
        })}
      </h1>
      <p className={records.lead}>{t("admin.sitedesign.site_design.how_this_site_s_public")}</p>
    </div>
  );
  if (theme.error instanceof ApiError && theme.error.status === 404) {
    return (
      <>
        {heading}
        <Note tone="blue">{t("admin.sitedesign.site_design.only_this_site_s_managers")}</Note>
      </>
    );
  }
  return (
    <>
      {heading}
      {site === undefined ? null : (
        <NoPublicAddressNote publicOrigin={site.publicOrigin} systemManager={me.systemAdmin} />
      )}
      {theme.data === undefined ? null : <OpenSiteButton siteId={siteId} />}
      {drafts.data === undefined ? null : <DraftBar siteId={siteId} draft={drafts.data.draft} />}
      <nav aria-label={t("admin.sitedesign.site_design.design")}>
        <ul className={styles.designTabs}>
          {TABS.map((t) => (
            <li key={t.path}>
              <NavLink className={styles.designTab} to={`/sites/${siteId}/design/${t.path}`}>
                {t.label}
              </NavLink>
            </li>
          ))}
        </ul>
      </nav>
      {known === undefined ? (
        <Note tone="amber">{t("admin.sitedesign.site_design.there_is_no_such_tab")}</Note>
      ) : theme.data === undefined || drafts.data === undefined ? (
        theme.error === null && drafts.error === null ? (
          <p role="status">{t("admin.sitedesign.site_design.loading")}</p>
        ) : (
          <Note tone="amber" alert>
            {problemText(theme.error ?? drafts.error)}
          </Note>
        )
      ) : known.path === "themes" ? (
        // Keyed by the site: nothing typed or chosen for one site is ever
        // carried to another (the route's element stays mounted).
        <ThemesTab
          key={siteId}
          systemManager={me.systemAdmin}
          unreadableTheme={unreadableTheme?.themeKey ?? null}
          siteId={siteId}
          current={drafts.data.draft.theme?.settings ?? live}
          draft={drafts.data.draft.theme?.settings ?? null}
        />
      ) : known.path === "theme-settings" ? (
        <ThemeSettingsTab
          key={siteId}
          siteId={siteId}
          current={drafts.data.draft.theme?.settings ?? live}
          draft={drafts.data.draft.theme?.settings ?? null}
        />
      ) : known.path === "menus" ? (
        <MenusTab siteId={siteId} draft={drafts.data.draft.menus ?? null} pages={linkSet} />
      ) : known.path === "search" ? (
        <SearchTab
          siteId={siteId}
          siteName={site?.siteName ?? ""}
          publicOrigin={site?.publicOrigin}
        />
      ) : known.path === "pages" ? (
        <PagesTab siteId={siteId} draft={drafts.data.draft.pages ?? null} />
      ) : known.path === "exhibits" ? (
        <ExhibitsTab siteId={siteId} draft={drafts.data.draft.pages ?? null} />
      ) : known.path === "page-templates" ? (
        <>
          <PageTemplatesTab
            siteId={siteId}
            current={drafts.data.draft.theme?.settings ?? live}
            draft={drafts.data.draft.theme?.settings ?? null}
          />
          <FieldDisplay siteId={siteId} draft={drafts.data.draft.fieldDisplay ?? null} />
        </>
      ) : known.path === "redirects" ? (
        <RedirectsTab siteId={siteId} />
      ) : known.path === "media" ? (
        <MediaTab siteId={siteId} />
      ) : known.path === "news" ? (
        <NewsTab siteId={siteId} />
      ) : known.path === "events" ? (
        <EventsTab siteId={siteId} />
      ) : (
        <HeadersFootersTab
          siteId={siteId}
          draft={drafts.data.draft.headerFooter ?? null}
          pages={linkPages}
        />
      )}
    </>
  );
}

export function designDraftKey(siteId: string) {
  return ["site", siteId, "design"] as const;
}

/** The site's design drafts (T-084b): `theme` null without one. */
export function useSiteDesignDraft(siteId: string | undefined) {
  return useQuery({
    queryKey: designDraftKey(siteId ?? ""),
    queryFn: () =>
      api<{ draft: SiteDesignDraft }>(`/api/sites/${encodeURIComponent(siteId ?? "")}/design`),
    enabled: siteId !== undefined,
  });
}

/**
 * Saves the site's theme settings as a draft (T-084b): a new draft with
 * `If-None-Match: *`, the draft's next version with `If-Match`.
 */
function useSaveTheme(siteId: string, draft: SiteThemeView | null) {
  const queries = useQueryClient();
  return useMutation({
    mutationFn: async (body: { themeKey: string; adjustments: ThemeAdjustments }) => {
      const reply = await api<{ theme: ThemeDraftView }>(
        `/api/sites/${encodeURIComponent(siteId)}/design/theme`,
        {
          method: "PUT",
          body,
          ...(draft === null ? { ifNoneMatch: true } : { ifMatch: draft.version }),
        },
      );
      queries.setQueryData<{ draft: SiteDesignDraft }>(designDraftKey(siteId), (old) => ({
        draft: { ...old?.draft, theme: reply.theme },
      }));
      return { settings: reply.theme.settings };
    },
  });
}

/**
 * The drafts' tag (S-413, D-423), made from the versions of the parts this
 * screen holds as the server makes it (`designDraftTag`, by part name): a
 * save here updates a part's version in place, so the server's `tag` from
 * the last read could be behind what the editor sees.
 */
export function draftTagOf(draft: SiteDesignDraft): string {
  const parts: [string, number | undefined][] = [
    ["header_footer", draft.headerFooter?.version],
    ["menus", draft.menus?.version],
    ["page_templates", draft.fieldDisplay?.version],
    ["pages", draft.pages?.version],
    ["theme", draft.theme?.settings.version],
  ];
  return [
    "d",
    ...parts.filter(([, v]) => v !== undefined).map(([p, v]) => `${p}.${String(v)}`),
  ].join("-");
}

/** The tag of the theme's draft alone (the Apply button publishes only it). */
export function themeDraftTag(draft: SiteDesignDraft | undefined): string {
  const version = draft?.theme?.settings.version;
  return version === undefined ? "d" : `d-theme.${String(version)}`;
}

const PART_NAMES: Readonly<Record<string, string>> = {
  get theme() {
    return t("admin.sitedesign.site_design.the_theme_colours_and_fonts");
  },
  get menus() {
    return t("admin.sitedesign.site_design.the_menus");
  },
  get pages() {
    return t("admin.sitedesign.site_design.the_pages");
  },
  get header_footer() {
    return t("admin.sitedesign.site_design.the_header_and_footer");
  },
  get page_templates() {
    return t("admin.sitedesign.site_design.the_fields_shown");
  },
};

/** A value as JSON with every object's keys in order: a draft just saved and one read back compare alike. */
const inOrder = (value: unknown): string =>
  JSON.stringify(value, (_key, v: unknown) =>
    typeof v === "object" && v !== null && !Array.isArray(v)
      ? Object.fromEntries(Object.entries(v).sort(([a], [b]) => (a < b ? -1 : 1)))
      : v,
  );

/** Whether the pages' draft is what visitors see now, but for pages still marked as drafts (T-205b). */
export function onlyDrafts(draft: SitePages, live: SitePages): boolean {
  const { pages, ...rest } = draft;
  const { pages: shown, ...others } = live;
  return inOrder([pages.filter((p) => p.draft !== true), rest]) === inOrder([shown, others]);
}

/** Says what is waiting to be published, and publishes or discards it. */
function DraftBar(props: { readonly siteId: string; readonly draft: SiteDesignDraft }) {
  const queries = useQueryClient();
  const [done, setDone] = useState<string>();
  const [confirmDiscard, setConfirmDiscard] = useState(false);
  // The accessibility check's warnings (T-083, D-027): shown, then confirmed.
  const [warnings, setWarnings] = useState<Confirmation>();
  const refresh = async () => {
    await queries.invalidateQueries({ queryKey: designDraftKey(props.siteId) });
    await queries.invalidateQueries({ queryKey: siteThemeKey(props.siteId) });
    await queries.invalidateQueries({ queryKey: siteMenusKey(props.siteId) });
    await queries.invalidateQueries({ queryKey: sitePagesKey(props.siteId) });
    await queries.invalidateQueries({ queryKey: siteHeaderFooterKey(props.siteId) });
    await queries.invalidateQueries({ queryKey: siteFieldDisplayKey(props.siteId) });
  };
  const publish = useMutation({
    mutationFn: (confirm?: Confirmation["confirm"]) =>
      api<{ published: string[] }>(
        `/api/sites/${encodeURIComponent(props.siteId)}/design/publish`,
        {
          body: confirm === undefined ? {} : { confirm },
          // What this editor sees (S-413): a draft changed since isn't published.
          ifMatchDraft: draftTagOf(props.draft),
        },
      ),
    onSuccess: async () => {
      setWarnings(undefined);
      setDone(t("admin.sitedesign.site_design.published_the_public_site_shows_your"));
      await refresh();
    },
    onError: (error) => {
      if (error instanceof ApiError && error.code === "confirmation_required") {
        const asked = confirmationOf(issuesOf(error.body));
        setWarnings(asked.confirm.length > 0 ? asked : undefined);
      } else {
        setWarnings(undefined);
      }
    },
  });
  const publishError =
    publish.error instanceof ApiError && publish.error.code === "confirmation_required"
      ? null
      : publish.error;
  const discard = useMutation({
    mutationFn: () =>
      api<{ discarded: string[] }>(`/api/sites/${encodeURIComponent(props.siteId)}/design/draft`, {
        method: "DELETE",
        ifMatchDraft: draftTagOf(props.draft),
      }),
    onSuccess: async () => {
      setConfirmDiscard(false);
      setDone(t("admin.sitedesign.site_design.your_changes_were_thrown_away_the"));
      await refresh();
    },
  });
  const parts = [
    ...(props.draft.theme === null ? [] : ["theme"]),
    ...((props.draft.menus ?? null) === null ? [] : ["menus"]),
    ...((props.draft.pages ?? null) === null ? [] : ["pages"]),
    ...((props.draft.headerFooter ?? null) === null ? [] : ["header_footer"]),
    ...((props.draft.fieldDisplay ?? null) === null ? [] : ["page_templates"]),
  ];
  // Only pages still marked as drafts are left (T-205b): nothing a publish would do.
  const waiting = props.draft.pages?.pages.pages.filter((p) => p.draft === true).length ?? 0;
  const live = useSitePages(props.siteId, parts.length === 1 && waiting > 0);
  if (
    parts.length === 1 &&
    waiting > 0 &&
    props.draft.pages !== undefined &&
    props.draft.pages !== null &&
    live.data !== undefined &&
    onlyDrafts(props.draft.pages.pages, live.data.pages)
  ) {
    return (
      <div aria-live="polite">
        {done === undefined ? null : <Note tone="green">{done}</Note>}
        <p className={records.meta}>{t("page_list.only_drafts", { count: waiting })}</p>
      </div>
    );
  }
  return (
    <div aria-live="polite">
      {parts.length === 0 ? (
        done === undefined ? null : (
          <Note tone="green">{done}</Note>
        )
      ) : (
        <div className={styles.draftBar}>
          <p className={styles.draftText}>
            {t("admin.sitedesign.site_design.not_published_yet_parts_visitors_still", {
              parts: parts.map((p) => PART_NAMES[p] ?? p).join(", "),
            })}
          </p>
          {confirmDiscard ? (
            <div className={settings.row}>
              <span>{t("admin.sitedesign.site_design.throw_these_changes_away")}</span>
              <Button
                variant="primary"
                isDisabled={discard.isPending}
                onPress={() => {
                  discard.mutate();
                }}
              >
                {t("admin.sitedesign.site_design.throw_them_away")}
              </Button>
              <Button
                variant="secondary"
                onPress={() => {
                  setConfirmDiscard(false);
                }}
              >
                {t("admin.sitedesign.site_design.keep_them")}
              </Button>
            </div>
          ) : warnings !== undefined ? (
            <div role="alert">
              <Note tone="amber">
                {t("admin.sitedesign.site_design.the_accessibility_check_found_things")}
                <ul className={records.issues}>
                  {warnings.messages.map((line, i) => (
                    <li key={i}>{line}</li>
                  ))}
                </ul>
              </Note>
              <div className={settings.row}>
                <Button
                  variant="secondary"
                  onPress={() => {
                    setWarnings(undefined);
                    publish.reset();
                  }}
                >
                  {t("admin.sitedesign.site_design.go_back_and_fix_them")}
                </Button>
                <Button
                  variant="primary"
                  isDisabled={publish.isPending}
                  onPress={() => {
                    publish.mutate(warnings.confirm);
                  }}
                >
                  {t("admin.sitedesign.site_design.publish_anyway")}
                </Button>
              </div>
            </div>
          ) : (
            <div className={settings.row}>
              <Button
                variant="primary"
                isDisabled={publish.isPending}
                onPress={() => {
                  setDone(undefined);
                  publish.mutate(undefined);
                }}
              >
                {t("admin.sitedesign.site_design.publish_changes")}
              </Button>
              <Button
                variant="secondary"
                onPress={() => {
                  setDone(undefined);
                  setConfirmDiscard(true);
                }}
              >
                {t("admin.sitedesign.site_design.discard_changes")}
              </Button>
            </div>
          )}
          <Problems error={publishError ?? discard.error} />
        </div>
      )}
    </div>
  );
}

/** Whether a save was refused because someone else saved first (or chose the first theme). */
function isConflict(error: unknown): boolean {
  return error instanceof ApiError && error.status === 412;
}

/**
 * A save's refusal. A version conflict says so and offers the other
 * person's version (the house pattern, System settings); everything else
 * is `Problems`'s wording.
 */
function SaveProblems(props: {
  readonly error: unknown;
  /** Reads the other person's version; rejects when it can't be read. */
  readonly onReload: () => Promise<void>;
}) {
  const [state, setState] = useState<"idle" | "loading" | "failed">("idle");
  if (!isConflict(props.error)) return <Problems error={props.error} />;
  return (
    <div role="alert">
      <Note tone="amber">{t("admin.sitedesign.site_design.someone_else_changed_this_while")}</Note>
      {state === "failed" ? (
        <Note tone="amber">{t("admin.sitedesign.site_design.their_version_couldn_t_be")}</Note>
      ) : null}
      <Button
        variant="secondary"
        isDisabled={state === "loading"}
        onPress={() => {
          setState("loading");
          props.onReload().catch(() => {
            // Still here (the refusal stands): say so, with the button to try again.
            setState("failed");
          });
        }}
      >
        {t("admin.sitedesign.site_design.load_their_version")}
      </Button>
    </div>
  );
}

/** What "Load their version" says once it has (focus comes to it: its button is gone). */
const LOADED = () => t("admin.sitedesign.site_design.their_version_is_loaded_make_your");

/** A message focus moves to after the control that was pressed has gone (WCAG 2.4.3). */
function Status(props: { readonly children: ReactNode }) {
  const ref = useRef<HTMLDivElement>(null);
  useEffect(() => {
    // Only when focus has nowhere to be (the pressed control went with the
    // change): someone already typing elsewhere keeps their place, and the
    // message is still announced (role status).
    const active = document.activeElement;
    if (active === null || active === document.body || !active.isConnected) {
      ref.current?.focus();
    }
  }, []);
  return (
    <div ref={ref} tabIndex={-1} role="status" className={styles.status}>
      {props.children}
    </div>
  );
}

function Unreadable() {
  return <Note tone="amber">{t("admin.sitedesign.site_design.this_site_s_own_colours")}</Note>;
}

function useThemes() {
  return useQuery({
    queryKey: ["themes"],
    queryFn: async () => (await api<{ themes: InstalledTheme[] }>("/api/themes")).themes,
  });
}

function ThemesTab(props: {
  readonly siteId: string;
  readonly current: SiteThemeView | null;
  readonly draft: SiteThemeView | null;
  /** System managers also see the starter themes not installed yet (T-081c). */
  readonly systemManager: boolean;
  /** The key of the theme the site has stored when it is missing or can't be read now. */
  readonly unreadableTheme?: string | null;
}) {
  const themes = useThemes();
  const queries = useQueryClient();
  const save = useSaveTheme(props.siteId, props.draft);
  const [chosen, setChosen] = useState<string>();
  const [loaded, setLoaded] = useState(0);
  // Apply (John, 2026-12-07): the theme is saved and put live at once, just
  // the theme, leaving any other unpublished changes as they are. The
  // accessibility check's warnings are shown, then confirmed, as on publish.
  const [warnings, setWarnings] = useState<Confirmation>();
  const goLive = useMutation({
    mutationFn: (confirm?: Confirmation["confirm"]) =>
      api<{ published: string[] }>(
        `/api/sites/${encodeURIComponent(props.siteId)}/design/publish`,
        {
          body: confirm === undefined ? { only: ["theme"] } : { only: ["theme"], confirm },
          // Just the theme's draft, as this editor saved it (S-413).
          ifMatchDraft: themeDraftTag(
            queries.getQueryData<{ draft: SiteDesignDraft }>(designDraftKey(props.siteId))?.draft,
          ),
        },
      ),
    onSuccess: async () => {
      setWarnings(undefined);
      await Promise.all([
        queries.invalidateQueries({ queryKey: designDraftKey(props.siteId) }),
        queries.invalidateQueries({ queryKey: siteThemeKey(props.siteId) }),
      ]);
    },
    onError: (error) => {
      setWarnings(
        error instanceof ApiError && error.code === "confirmation_required"
          ? confirmationOf(issuesOf(error.body))
          : undefined,
      );
    },
  });
  const goLiveError =
    goLive.error instanceof ApiError && goLive.error.code === "confirmation_required"
      ? null
      : goLive.error;
  const busy = save.isPending || goLive.isPending;
  if (themes.data === undefined) {
    return themes.error === null ? (
      <p role="status">{t("admin.sitedesign.site_design.loading")}</p>
    ) : (
      <Note tone="amber" alert>
        {problemText(themes.error)}
      </Note>
    );
  }
  if (themes.data.length === 0) {
    return <Note tone="blue">{t("admin.sitedesign.site_design.no_themes_are_installed_yet")}</Note>;
  }
  return (
    <>
      <section className={records.panel} aria-labelledby="themes-title">
        <h2 id="themes-title" className={records.sectionTitle}>
          {t("admin.sitedesign.site_design.themes")}
        </h2>
        <p className={records.meta}>{t("admin.sitedesign.site_design.a_theme_sets_the_colours")}</p>
        {props.unreadableTheme === null || props.unreadableTheme === undefined ? null : (
          <Note tone="amber" alert>
            {t("admin.sitedesign.site_design.the_theme_this_site_uses_unreadable", {
              unreadableTheme: props.unreadableTheme,
            })}
          </Note>
        )}
        <ul className={styles.themeList}>
          {themes.data.map(({ theme }) => {
            const current = props.current?.themeKey === theme.key;
            return (
              <li key={theme.key} className={styles.themeCard}>
                <ThemePreview themeKey={theme.key} version={theme.version} />
                <div className={styles.swatches}>
                  {(["page", "surface", "accent", "headerBackground", "text"] as const).map((r) => (
                    <Swatch key={r} color={theme.colors[r]} />
                  ))}
                </div>
                <h3 className={styles.themeName}>{theme.name}</h3>
                <p className={records.meta}>
                  {t("admin.sitedesign.site_design.version_version_what", {
                    version: theme.version,
                    what: theme.description === undefined ? "" : `. ${theme.description}`,
                  })}
                </p>
                {current ? (
                  <p className={styles.current}>
                    {t("admin.sitedesign.site_design.this_site_s_theme")}
                  </p>
                ) : (
                  <Button
                    variant="primary"
                    aria-label={t("admin.sitedesign.site_design.apply_theme", {
                      theme: theme.name,
                    })}
                    isDisabled={busy}
                    onPress={() => {
                      setChosen(theme.name);
                      setWarnings(undefined);
                      goLive.reset();
                      save.mutate(
                        {
                          themeKey: theme.key,
                          adjustments: props.current?.adjustments ?? {},
                        },
                        {
                          onSuccess: () => {
                            goLive.mutate(undefined);
                          },
                        },
                      );
                    }}
                  >
                    {t("admin.sitedesign.site_design.apply")}
                  </Button>
                )}
              </li>
            );
          })}
        </ul>
        {props.current?.unreadableAdjustments === true ? <Unreadable /> : null}
        <SaveProblems
          error={save.error}
          onReload={async () => {
            // The draft the save is checked against (T-084b), and the live settings under it.
            await Promise.all([
              queries.refetchQueries(
                { queryKey: designDraftKey(props.siteId) },
                { throwOnError: true },
              ),
              queries.refetchQueries(
                { queryKey: siteThemeKey(props.siteId) },
                { throwOnError: true },
              ),
            ]);
            save.reset();
            setLoaded((n) => n + 1);
          }}
        />
        {loaded > 0 && save.isIdle ? (
          <Status key={`loaded-${String(loaded)}`}>
            <Note tone="blue">{LOADED()}</Note>
          </Status>
        ) : null}
        {warnings !== undefined ? (
          <div role="alert">
            <Note tone="amber">
              {t("admin.sitedesign.site_design.the_accessibility_check_found_things_that", {
                chosen: chosen ?? t("admin.sitedesign.site_design.this_theme"),
              })}
              <ul className={records.issues}>
                {warnings.messages.map((line, i) => (
                  <li key={i}>{line}</li>
                ))}
              </ul>
            </Note>
            <div className={settings.row}>
              <Button
                variant="secondary"
                onPress={() => {
                  setWarnings(undefined);
                  goLive.reset();
                }}
              >
                {t("admin.sitedesign.site_design.not_now")}
              </Button>
              <Button
                variant="primary"
                isDisabled={goLive.isPending}
                onPress={() => {
                  goLive.mutate(warnings.confirm);
                }}
              >
                {t("admin.sitedesign.site_design.apply_anyway")}
              </Button>
            </div>
          </div>
        ) : null}
        {goLiveError === null ? null : (
          <Note tone="amber" alert>
            {problemText(goLiveError)}
          </Note>
        )}
        {goLive.isSuccess && chosen !== undefined ? (
          // Focus comes here: the button that was pressed is gone.
          <Status key={`applied-${chosen}`}>
            <Note tone="green">
              {t("admin.sitedesign.site_design.the_public_site_now_uses_chosen", { chosen })}
            </Note>
          </Status>
        ) : null}
        {save.data === undefined ? null : <Warnings view={save.data.settings} />}
      </section>
      <Suspense fallback={null}>
        <SitePacks siteId={props.siteId} />
      </Suspense>
      {props.systemManager ? <StarterThemes /> : null}
      {props.systemManager ? (
        <Suspense fallback={null}>
          <Packs />
        </Suspense>
      ) : null}
    </>
  );
}

/** A colour's name for people (the server's role name if it is one this screen doesn't know). */
function labelOf(role: string): string {
  return (COLOR_ROLES as readonly string[]).includes(role) ? COLOR_LABELS[role as ColorRole] : role;
}

function findingLine(w: ContrastFinding): string {
  return t("admin.sitedesign.site_design.foreground_on_background_to_fixed_to", {
    foreground: labelOf(w.foreground),
    background: labelOf(w.background),
    toFixed: w.ratio.toFixed(2),
    minimum: w.minimum,
  });
}

/**
 * Colour pairs the contrast check has something to say about: ones that
 * pass but are close to their minimum and, for settings stored before a
 * stricter check, ones that are now below it (the server lists both).
 */
function Warnings(props: { readonly view: SiteThemeView }) {
  const failing = props.view.warnings.filter((w) => w.ratio < w.minimum);
  const close = props.view.warnings.filter((w) => w.ratio >= w.minimum);
  return (
    <>
      {failing.length === 0 ? null : (
        <Note tone="amber">
          {t("admin.sitedesign.site_design.these_colours_are_too_low")}
          <ul className={records.issues}>
            {failing.map((w) => (
              <li key={`${w.foreground}/${w.background}`}>{findingLine(w)}</li>
            ))}
          </ul>
        </Note>
      )}
      {close.length === 0 ? null : (
        <Note tone="amber">
          {t("admin.sitedesign.site_design.these_colours_pass_but_only")}
          <ul className={records.issues}>
            {close.map((w) => (
              <li key={`${w.foreground}/${w.background}`}>{findingLine(w)}</li>
            ))}
          </ul>
        </Note>
      )}
    </>
  );
}

function ThemeSettingsTab(props: {
  readonly siteId: string;
  readonly current: SiteThemeView | null;
  readonly draft: SiteThemeView | null;
}) {
  // The version this screen's own last save made: its "saved" message is
  // shown (and focused) here, since the form below starts again from every
  // new version (its own saves and anyone else's).
  const [savedVersion, setSavedVersion] = useState<number>();
  // "Load their version" answered: said here too, for the same reason.
  const [loaded, setLoaded] = useState(0);
  const queries = useQueryClient();
  if (props.current === null) {
    return <Note tone="blue">{t("admin.sitedesign.site_design.choose_a_theme_on_the")}</Note>;
  }
  const current = props.current;
  return (
    <>
      {current.unreadableAdjustments === true ? <Unreadable /> : null}
      <ColoursAndFonts
        // From each version afresh: fields never keep values an older
        // version had while the save carries the newer version's number.
        key={`form-${String(current.version)}`}
        siteId={props.siteId}
        current={current}
        draft={props.draft}
        onSaved={(version) => {
          setSavedVersion(version);
          setLoaded(0);
        }}
        onReload={async () => {
          // The draft the save is checked against (T-084b), and the live settings under it.
          await Promise.all([
            queries.refetchQueries(
              { queryKey: designDraftKey(props.siteId) },
              { throwOnError: true },
            ),
            queries.refetchQueries(
              { queryKey: siteThemeKey(props.siteId) },
              { throwOnError: true },
            ),
          ]);
          setLoaded((n) => n + 1);
        }}
      />
      {loaded > 0 ? (
        <Status key={`loaded-${String(loaded)}`}>
          <Note tone="blue">{LOADED()}</Note>
        </Status>
      ) : null}
      {savedVersion === current.version ? (
        <Status key={`saved-${String(savedVersion)}`}>
          <Note tone="green">{t("admin.sitedesign.site_design.colours_and_fonts_saved")}</Note>
        </Status>
      ) : null}
      <Warnings view={current} />
      <Logo siteId={props.siteId} />
    </>
  );
}

const CONTRAST_MESSAGE =
  /^"(\w+)" \(#[0-9a-fA-F]{6}\) on "(\w+)" \(#[0-9a-fA-F]{6}\) has a contrast of ([\d.]+):1; it needs at least ([\d.]+):1/;

/**
 * The contrast check's refusals by the colour each is about (T-084a2a):
 * the server names the pair by its roles; here each goes on its own field,
 * in the fields' words. `undefined` when the refusal holds anything else
 * (then the general wording shows all of it).
 */
function contrastRefusals(error: unknown): ReadonlyMap<ColorRole, readonly string[]> | undefined {
  if (!(error instanceof ApiError) || error.code !== "invalid") return undefined;
  const issues = issuesOf(error.body);
  if (issues.length === 0) return undefined;
  const byRole = new Map<ColorRole, string[]>();
  for (const issue of issues) {
    const role = issue.path.at(-1);
    if (issue.code !== "low_contrast" || !(COLOR_ROLES as readonly unknown[]).includes(role)) {
      return undefined;
    }
    const m = CONTRAST_MESSAGE.exec(issue.message);
    const line =
      m === null
        ? issue.message
        : t("admin.sitedesign.site_design.too_little_contrast_on_label_of", {
            labelOf: labelOf(m[2] ?? ""),
            value: m[3] ?? "",
            value2: m[4] ?? "",
          });
    byRole.set(role as ColorRole, [...(byRole.get(role as ColorRole) ?? []), line]);
  }
  return byRole;
}

function ColoursAndFonts(props: {
  readonly siteId: string;
  readonly current: SiteThemeView;
  readonly draft: SiteThemeView | null;
  /** The version a save made; `undefined` when a new try starts (its message goes). */
  readonly onSaved: (version: number | undefined) => void;
  /** Reads the other person's version (the form then starts again from it). */
  readonly onReload: () => Promise<void>;
}) {
  const { current } = props;
  // The theme's own values (what an empty field gives), not the site's.
  const themes = useThemes();
  const base = themes.data?.find((t) => t.theme.key === current.themeKey)?.theme;
  const form = useRef<HTMLFormElement>(null);
  // Malformed colours are marked once Save has been tried, not at the first key.
  const [tried, setTried] = useState(0);
  const [colors, setColors] = useState<Partial<Record<ColorRole, string>>>({
    ...(current.adjustments.colors ?? {}),
  });
  const [fonts, setFonts] = useState<Partial<Record<FontUse, string>>>({
    ...(current.adjustments.fonts ?? {}),
  });
  const save = useSaveTheme(props.siteId, props.draft);
  const badColors = COLOR_ROLES.filter((r) => {
    const v = colors[r];
    return v !== undefined && v !== "" && !isColor(v);
  });

  const contrast = contrastRefusals(save.error);
  // A refused Save moves focus to the first colour to fix (its error is read with it).
  useEffect(() => {
    if (tried === 0) return;
    form.current?.querySelector<HTMLInputElement>('input[aria-invalid="true"]')?.focus();
  }, [tried]);

  function submit(event: SubmitEvent) {
    event.preventDefault();
    // A new try: the last one's "saved" message and refusal don't stay beside it.
    props.onSaved(undefined);
    if (badColors.length > 0) {
      save.reset();
      setTried((n) => n + 1);
      return;
    }
    // The site's page layouts stay as they are (the Page templates tab's).
    const adjustments: ThemeAdjustments =
      current.adjustments.layouts === undefined ? {} : { layouts: current.adjustments.layouts };
    const pickedColors = Object.fromEntries(
      COLOR_ROLES.flatMap((r) => {
        const v = colors[r];
        return v === undefined || v === "" ? [] : [[r, v.toLowerCase()]];
      }),
    );
    const pickedFonts = Object.fromEntries(
      FONT_USES.flatMap((u) => {
        const v = fonts[u];
        return v === undefined || v === "" ? [] : [[u, v]];
      }),
    );
    save.mutate(
      {
        themeKey: current.themeKey,
        adjustments: {
          ...adjustments,
          ...(Object.keys(pickedColors).length > 0 ? { colors: pickedColors } : {}),
          ...(Object.keys(pickedFonts).length > 0 ? { fonts: pickedFonts } : {}),
        },
      },
      {
        onSuccess: (reply) => {
          props.onSaved(reply.settings.version);
        },
        onError: (error) => {
          // Colours the contrast check refused are marked: go to the first.
          if (contrastRefusals(error) !== undefined) setTried((n) => n + 1);
        },
      },
    );
  }

  return (
    <form ref={form} className={records.panel} aria-labelledby="colours-title" onSubmit={submit}>
      <h2 id="colours-title" className={records.sectionTitle}>
        {t("admin.sitedesign.site_design.colours_and_fonts")}
      </h2>
      <p className={records.meta}>{t("admin.sitedesign.site_design.leave_a_colour_empty_to")}</p>
      {themes.error === null ? null : (
        <Note tone="amber">{t("admin.sitedesign.site_design.the_theme_s_own_colours")}</Note>
      )}
      {/* Nothing is typed into a save on its way: the form starts again from its answer. */}
      <fieldset className={records.fieldset} disabled={save.isPending}>
        <legend className={records.legend}>{t("admin.sitedesign.site_design.colours")}</legend>
        <div className={styles.colorGrid}>
          {COLOR_ROLES.map((role) => (
            <div key={role} className={styles.colorRow}>
              <Swatch
                color={
                  isColor(colors[role])
                    ? colors[role]
                    : // An empty field gives the theme's colour. Without the
                      // themes list, the settings' own answer is the theme's
                      // only where the site has changed nothing.
                      (base?.colors[role] ??
                      (current.adjustments.colors?.[role] === undefined
                        ? current.effective.colors[role]
                        : ""))
                }
              />
              <TextInput
                className={styles.colorInput}
                label={COLOR_LABELS[role]}
                value={colors[role] ?? ""}
                onChange={(value) => {
                  setColors((old) => ({ ...old, [role]: value.trim() }));
                }}
                // Room for a pasted value's spaces, which are trimmed.
                maxLength={20}
                help={
                  base === undefined
                    ? ""
                    : t("admin.sitedesign.site_design.theme_role", { role: base.colors[role] })
                }
                errors={[
                  ...(tried > 0 && badColors.includes(role)
                    ? [t("admin.sitedesign.site_design.write_it_as_n_and_six")]
                    : []),
                  ...(contrast?.get(role) ?? []),
                ]}
              />
            </div>
          ))}
        </div>
      </fieldset>
      <fieldset className={records.fieldset} disabled={save.isPending}>
        <legend className={records.legend}>{t("admin.sitedesign.site_design.fonts")}</legend>
        <div className={records.grid}>
          {FONT_USES.map((use) => (
            <Choice
              key={use}
              label={FONT_LABELS[use]}
              value={fonts[use] ?? ""}
              options={[
                {
                  id: "",
                  label:
                    base === undefined
                      ? t("admin.sitedesign.site_design.the_theme_s")
                      : t("admin.sitedesign.site_design.the_theme_s_use", {
                          use: FONTS[base.fonts[use]] ?? base.fonts[use],
                        }),
                },
                ...Object.entries(FONTS).map(([id, label]) => ({ id, label })),
              ]}
              onChange={(value) => {
                setFonts((old) => ({ ...old, [use]: value }));
              }}
            />
          ))}
        </div>
      </fieldset>
      {contrast !== undefined ? (
        <div role="alert">
          <Note tone="amber">{t("admin.sitedesign.site_design.some_colours_are_too_low")}</Note>
        </div>
      ) : (
        <SaveProblems
          error={save.error}
          onReload={async () => {
            await props.onReload();
            // The same version again (nothing to start from afresh): the refusal goes.
            save.reset();
          }}
        />
      )}
      <div className={records.actions}>
        <Button type="submit" variant="primary" isDisabled={save.isPending}>
          {t("admin.sitedesign.site_design.save_colours_and_fonts")}
        </Button>
      </div>
    </form>
  );
}

/**
 * Page templates (T-084e): each kind of public page's layout, among the
 * ones its template offers (D-132), over the theme's own; saved with the
 * theme settings' draft (the site's adjustments), so it publishes with them.
 */
function PageTemplatesTab(props: {
  readonly siteId: string;
  readonly current: SiteThemeView | null;
  readonly draft: SiteThemeView | null;
}) {
  const { current } = props;
  const [layouts, setLayouts] = useState<Partial<Record<PageTemplateKey, string>>>({
    ...(current?.adjustments.layouts ?? {}),
  });
  const [saved, setSaved] = useState(false);
  const save = useSaveTheme(props.siteId, props.draft);
  if (current === null) {
    return <Note tone="blue">{t("admin.sitedesign.site_design.choose_a_theme_on_the_2")}</Note>;
  }
  const theirs = current;
  function submit(event: SubmitEvent) {
    event.preventDefault();
    setSaved(false);
    // Only the choices that differ from the theme's are kept as the site's own.
    const picked = Object.fromEntries(
      PAGE_TEMPLATE_KEYS.flatMap((page) => {
        const v = layouts[page];
        return v === undefined || v === "" ? [] : [[page, v]];
      }),
    );
    const rest: ThemeAdjustments = {
      ...(theirs.adjustments.colors === undefined ? {} : { colors: theirs.adjustments.colors }),
      ...(theirs.adjustments.fonts === undefined ? {} : { fonts: theirs.adjustments.fonts }),
    };
    save.mutate(
      {
        themeKey: theirs.themeKey,
        adjustments: { ...rest, ...(Object.keys(picked).length > 0 ? { layouts: picked } : {}) },
      },
      {
        onSuccess: () => {
          setSaved(true);
        },
      },
    );
  }
  return (
    <form className={records.panel} aria-labelledby="layouts-title" onSubmit={submit}>
      <h2 id="layouts-title" className={records.sectionTitle}>
        {t("admin.sitedesign.site_design.page_templates")}
      </h2>
      <p className={records.meta}>{t("admin.sitedesign.site_design.how_each_kind_of_public")}</p>
      {PAGE_TEMPLATE_KEYS.map((page) => {
        const choices = PAGE_TEMPLATE_CHOICES[page];
        const themes = theirs.effective.layouts?.[page];
        if (choices.length < 2) return null;
        return (
          <Choice
            key={page}
            label={PAGE_TEMPLATE_LABELS[page]}
            value={layouts[page] ?? ""}
            options={[
              {
                id: "",
                label: t("admin.sitedesign.site_design.the_theme_s_themes", {
                  themes:
                    LAYOUT_LABELS[themes ?? ""] ??
                    themes ??
                    t("admin.sitedesign.site_design.its_own"),
                }),
              },
              ...choices.map((id) => ({ id, label: LAYOUT_LABELS[id] ?? id })),
            ]}
            onChange={(value) => {
              setLayouts((old) => ({ ...old, [page]: value }));
              setSaved(false);
            }}
          />
        );
      })}
      <p className={records.meta}>
        {t("admin.sitedesign.site_design.the_page_not_found_restricted")}
      </p>
      <Problems error={save.error} />
      {saved ? (
        <div aria-live="polite">
          <Note tone="green">{t("admin.sitedesign.site_design.layouts_saved_in_the_draft")}</Note>
        </div>
      ) : null}
      <div className={records.actions}>
        <Button type="submit" variant="primary" isDisabled={save.isPending}>
          {t("admin.sitedesign.site_design.save_layouts")}
        </Button>
      </div>
    </form>
  );
}

function logoKey(siteId: string) {
  return ["site", siteId, "logo"] as const;
}

/** A question asked before something that can't be undone here; focus comes to it. */
function Confirm(props: {
  readonly question: string;
  readonly yes: string;
  readonly no: string;
  readonly isDisabled: boolean;
  readonly onYes: () => void;
  readonly onNo: () => void;
}) {
  const ref = useRef<HTMLDivElement>(null);
  useEffect(() => {
    ref.current?.focus();
  }, []);
  return (
    <div ref={ref} tabIndex={-1} role="group" aria-label={props.question} className={settings.row}>
      <p className={records.meta}>{props.question}</p>
      <Button variant="primary" isDisabled={props.isDisabled} onPress={props.onYes}>
        {props.yes}
      </Button>
      <Button variant="secondary" isDisabled={props.isDisabled} onPress={props.onNo}>
        {props.no}
      </Button>
    </div>
  );
}

/** Why a logo wasn't taken, in words (the upload route's fixed codes). */
function logoFailure(error: unknown): string | undefined {
  if (!(error instanceof ApiError)) return undefined;
  switch (error.code) {
    case "payload_too_large":
    case "file_too_large":
      return t("admin.sitedesign.site_design.the_image_is_larger_than_2");
    case "quota_exceeded":
      return t("admin.sitedesign.site_design.your_organization_has_used_all_its");
    case "disk_full":
      return t("admin.sitedesign.site_design.the_server_is_running_out_of");
    case "empty_file":
      return t("admin.sitedesign.site_design.the_file_is_empty");
    case "files_unavailable":
      return t("admin.sitedesign.site_design.this_server_isn_t_set_up");
    default:
      return undefined;
  }
}

/** How often a logo waiting for its scan is read again. */
const SCAN_CHECK_MS = 15_000;

/** Scan results the server sends a logo's image for (as it does files, D-113). */
const SHOWN_SCANS = ["clean", "not_scanned", "not_yet_scanned", "too_large_to_scan"];

function Logo(props: { readonly siteId: string }) {
  const { siteId } = props;
  const queries = useQueryClient();
  const path = `/api/sites/${encodeURIComponent(siteId)}/logo`;
  const logo = useQuery({
    queryKey: logoKey(siteId),
    queryFn: async () => {
      try {
        return (await api<{ logo: SiteLogo }>(path)).logo;
      } catch (error) {
        // No logo yet answers 404, as any missing thing.
        if (error instanceof ApiError && error.status === 404) return null;
        throw error;
      }
    },
    // A logo waiting for its virus scan is asked about again until it is shown or refused.
    refetchInterval: (query) => {
      const scan = query.state.data?.scan;
      return scan !== undefined && scan !== "infected" && !SHOWN_SCANS.includes(scan)
        ? SCAN_CHECK_MS
        : false;
    },
  });
  // Where focus goes back to when the description form is cancelled.
  const actions = useRef<HTMLDivElement>(null);
  const [cancelled, setCancelled] = useState(0);
  useEffect(() => {
    if (cancelled > 0) actions.current?.focus();
  }, [cancelled]);
  const [file, setFile] = useState<File>();
  const [description, setDescription] = useState("");
  const [newDescription, setNewDescription] = useState<string>();
  const [done, setDone] = useState<string>();
  // The file field starts again after each upload (its own value can't be set).
  const [picker, setPicker] = useState(0);
  const refresh = async (text: string) => {
    setDone(text);
    setFile(undefined);
    setPicker((n) => n + 1);
    setDescription("");
    setNewDescription(undefined);
    setConfirming(false);
    await queries.invalidateQueries({ queryKey: logoKey(siteId) });
  };
  const upload = useMutation({
    mutationFn: (input: { file: File; description: string }) =>
      uploadFile<{ logo: SiteLogo }>(
        `${path}?description=${encodeURIComponent(input.description)}`,
        input.file,
        { site: siteId },
      ),
    onSuccess: () => refresh(t("admin.sitedesign.site_design.logo_saved")),
  });
  const describe = useMutation({
    mutationFn: (input: { text: string; version: number }) =>
      api(`${path}/description`, {
        method: "PUT",
        body: { description: input.text },
        ifMatch: input.version,
      }),
    onSuccess: () => refresh(t("admin.sitedesign.site_design.description_saved")),
  });
  // Taking the logo off is asked about first (it shows on the public site
  // at once) and carries the version read, so it never removes a logo
  // someone else has just saved (T-084a2a).
  const [confirming, setConfirming] = useState(false);
  const remove = useMutation({
    mutationFn: (version: number) => api(path, { method: "DELETE", ifMatch: version }),
    onSuccess: () => refresh(t("admin.sitedesign.site_design.logo_taken_off_the_site_s")),
  });

  // One thing at a time: nothing here starts while another is on its way
  // (a reply arriving later would undo what the person is doing by then).
  const busy = upload.isPending || describe.isPending || remove.isPending;
  /** A new try starts clean: no earlier refusal or success stays beside it. */
  const start = () => {
    setDone(undefined);
    upload.reset();
    describe.reset();
    remove.reset();
  };

  function submit(event: SubmitEvent) {
    event.preventDefault();
    start();
    if (file === undefined) return;
    upload.mutate({ file, description: description.trim() });
  }

  const current = logo.data;
  return (
    <section className={records.panel} aria-labelledby="logo-title">
      <h2 id="logo-title" className={records.sectionTitle}>
        {t("admin.sitedesign.site_design.logo")}
      </h2>
      <p className={records.meta}>{t("admin.sitedesign.site_design.a_png_jpeg_or_webp")}</p>
      {current === undefined ? (
        logo.error === null ? (
          <p role="status">{t("admin.sitedesign.site_design.loading")}</p>
        ) : (
          <Note tone="amber">{problemText(logo.error)}</Note>
        )
      ) : current === null ? (
        <p className={records.meta}>{t("admin.sitedesign.site_design.this_site_has_no_logo")}</p>
      ) : (
        <div className={styles.logoNow}>
          {SHOWN_SCANS.includes(current.scan) ? (
            <img
              className={styles.logoImage}
              src={`${path}/content`}
              alt={current.description}
              width={current.width}
              height={current.height}
            />
          ) : current.scan !== "infected" ? (
            // Waiting for its scan, or one that couldn't be done yet and is tried again.
            <p className={records.meta}>
              {t("admin.sitedesign.site_design.the_logo_is_waiting_to")}
            </p>
          ) : (
            <p className={records.meta}>{t("admin.sitedesign.site_design.the_logo_didn_t_pass")}</p>
          )}
          {confirming ? (
            <Confirm
              question={t("admin.sitedesign.site_design.take_the_logo_off_the_public")}
              yes={t("admin.sitedesign.site_design.yes_take_it_off")}
              no={t("admin.sitedesign.site_design.keep_the_logo")}
              isDisabled={busy}
              onYes={() => {
                start();
                remove.mutate(current.version);
              }}
              onNo={() => {
                setConfirming(false);
                setCancelled((n) => n + 1);
              }}
            />
          ) : newDescription === undefined ? (
            <div
              ref={actions}
              tabIndex={-1}
              role="group"
              aria-label={t("admin.sitedesign.site_design.the_site_s_logo")}
              className={settings.row}
            >
              <p className={records.meta}>
                {t("admin.sitedesign.site_design.description_description", {
                  description: current.description,
                })}
              </p>
              <Button
                variant="secondary"
                isDisabled={busy}
                onPress={() => {
                  start();
                  setNewDescription(current.description);
                }}
              >
                {t("admin.sitedesign.site_design.change_description")}
              </Button>
              <Button
                variant="secondary"
                isDisabled={busy}
                onPress={() => {
                  start();
                  setConfirming(true);
                }}
              >
                {t("admin.sitedesign.site_design.take_the_logo_off")}
              </Button>
            </div>
          ) : (
            <form
              className={settings.row}
              onSubmit={(event) => {
                event.preventDefault();
                start();
                describe.mutate({ text: newDescription.trim(), version: current.version });
              }}
            >
              <TextInput
                className={settings.grow}
                label={t("admin.sitedesign.site_design.the_logo_s_description")}
                value={newDescription}
                onChange={setNewDescription}
                maxLength={250}
                isRequired
                autoFocus
              />
              <Button type="submit" variant="primary" isDisabled={busy}>
                {t("admin.sitedesign.site_design.save_description")}
              </Button>
              <Button
                variant="secondary"
                onPress={() => {
                  setNewDescription(undefined);
                  setCancelled((n) => n + 1);
                }}
              >
                {t("admin.sitedesign.site_design.cancel")}
              </Button>
            </form>
          )}
        </div>
      )}
      <form
        className={styles.logoForm}
        onSubmit={submit}
        aria-label={t("admin.sitedesign.site_design.a_new_logo")}
      >
        <label className={styles.fileLabel}>
          {current === null || current === undefined
            ? t("admin.sitedesign.site_design.logo_image")
            : t("admin.sitedesign.site_design.a_new_logo_image")}
          <input
            key={picker}
            type="file"
            accept="image/png,image/jpeg,image/webp"
            onChange={(event) => {
              setFile(event.target.files?.[0]);
            }}
          />
        </label>
        <TextInput
          label={t("admin.sitedesign.site_design.what_the_logo_shows_in")}
          value={description}
          onChange={setDescription}
          maxLength={250}
          isRequired
        />
        <div className={records.actions}>
          <Button
            type="submit"
            variant="primary"
            isDisabled={busy || file === undefined || description.trim() === ""}
          >
            {t("admin.sitedesign.site_design.save_logo")}
          </Button>
        </div>
      </form>
      {isConflict(describe.error) || isConflict(remove.error) ? (
        <SaveProblems
          error={describe.error ?? remove.error}
          onReload={async () => {
            await queries.refetchQueries({ queryKey: logoKey(siteId) }, { throwOnError: true });
            start();
            setNewDescription(undefined);
            setConfirming(false);
            setDone(LOADED());
          }}
        />
      ) : logoFailure(upload.error) !== undefined ? (
        <div role="alert">
          <Note tone="amber">{logoFailure(upload.error)}</Note>
        </div>
      ) : (
        <Problems error={upload.error ?? describe.error ?? remove.error} />
      )}
      {done === undefined ? null : (
        // Focus comes here: the control that was pressed is gone.
        <Status key={done}>
          <Note tone="green">{done}</Note>
        </Status>
      )}
    </section>
  );
}
