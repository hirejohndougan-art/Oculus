/**
 * A site's Design (T-084a, D-025, D-132, D-135, D-138): one page with six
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
 * - **Page templates** (T-084e): each kind of page's layout.
 * - **Headers and Footers** (T-084f1, D-161): the site's one header and
 *   one footer as blocks, saved as a draft; HeadersFootersTab.tsx.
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
import { useState, type SubmitEvent } from "react";
import { NavLink, Navigate, useOutletContext, useParams } from "react-router";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { ApiError, api, problemText, uploadFile } from "../api";
import { Button, Note } from "../components/ui";
import type { FrameContext } from "../frame/Frame";
import { Choice, TextInput } from "../records/controls";
import records from "../records/Records.module.css";
import { Problems } from "../settings/Settings";
import { confirmationOf, issuesOf, type Confirmation } from "../settings/templateForm";
import settings from "../settings/Settings.module.css";
import styles from "./SiteDesign.module.css";
import { MenusTab, siteMenusKey } from "./MenusTab";
import { StarterThemes } from "./StarterThemes";
import { PagesTab, sitePagesKey, useSitePages } from "./PagesTab";
import { HeadersFootersTab, siteHeaderFooterKey } from "./HeadersFootersTab";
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
  type FontUse,
  type PageTemplateKey,
  type InstalledTheme,
  type SiteDesignDraft,
  type SiteLogo,
  type SiteThemeView,
  type ThemeDraftView,
  type ThemeAdjustments,
} from "./types";

export const TABS = [
  { path: "menus", label: "Menus" },
  { path: "pages", label: "Pages" },
  { path: "themes", label: "Themes" },
  { path: "theme-settings", label: "Theme settings" },
  { path: "page-templates", label: "Page templates" },
  { path: "headers-footers", label: "Headers and Footers" },
] as const;

export function siteThemeKey(siteId: string) {
  return ["site", siteId, "theme"] as const;
}

/** The site's theme settings, or 404 for someone who can't manage the site. */
export function useSiteTheme(siteId: string | undefined) {
  return useQuery({
    queryKey: siteThemeKey(siteId ?? ""),
    queryFn: () =>
      api<{ settings: SiteThemeView | null }>(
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
  const drafts = useSiteDesignDraft(theme.data === undefined ? undefined : siteId);
  const livePages = useSitePages(
    siteId,
    theme.data !== undefined && (tab === "menus" || tab === "headers-footers"),
  );
  const linkPages = (drafts.data?.draft.pages?.pages ?? livePages.data?.pages)?.pages ?? [];
  if (tab === undefined) return <Navigate to={`/sites/${siteId}/design/themes`} replace />;
  const known = TABS.find((t) => t.path === tab);
  const heading = (
    <div>
      <h1 className={records.pageTitle}>Design{site === undefined ? "" : `: ${site.siteName}`}</h1>
      <p className={records.lead}>
        How this site&apos;s public pages look: its menus, own pages, header and footer, theme,
        colours, fonts and logo. Your changes are kept as a draft: the public site shows them once
        you publish them.
      </p>
    </div>
  );
  if (theme.error instanceof ApiError && theme.error.status === 404) {
    return (
      <>
        {heading}
        <Note tone="blue">
          Only this site&apos;s managers and system managers can change its design.
        </Note>
      </>
    );
  }
  return (
    <>
      {heading}
      {drafts.data === undefined ? null : <DraftBar siteId={siteId} draft={drafts.data.draft} />}
      <nav aria-label="Design">
        <ul className={settings.tabs}>
          {TABS.map((t) => (
            <li key={t.path}>
              <NavLink className={settings.tab} to={`/sites/${siteId}/design/${t.path}`}>
                {t.label}
              </NavLink>
            </li>
          ))}
        </ul>
      </nav>
      {known === undefined ? (
        <Note tone="amber">There is no such tab.</Note>
      ) : theme.data === undefined || drafts.data === undefined ? (
        theme.error === null && drafts.error === null ? (
          <p role="status">Loading…</p>
        ) : (
          <Note tone="amber" alert>
            {problemText(theme.error ?? drafts.error)}
          </Note>
        )
      ) : known.path === "themes" ? (
        <ThemesTab
          systemManager={me.systemAdmin}
          siteId={siteId}
          current={drafts.data.draft.theme?.settings ?? theme.data.settings}
          draft={drafts.data.draft.theme?.settings ?? null}
        />
      ) : known.path === "theme-settings" ? (
        <ThemeSettingsTab
          siteId={siteId}
          current={drafts.data.draft.theme?.settings ?? theme.data.settings}
          draft={drafts.data.draft.theme?.settings ?? null}
        />
      ) : known.path === "menus" ? (
        <MenusTab siteId={siteId} draft={drafts.data.draft.menus ?? null} pages={linkPages} />
      ) : known.path === "pages" ? (
        <PagesTab siteId={siteId} draft={drafts.data.draft.pages ?? null} />
      ) : known.path === "page-templates" ? (
        <PageTemplatesTab
          siteId={siteId}
          current={drafts.data.draft.theme?.settings ?? theme.data.settings}
          draft={drafts.data.draft.theme?.settings ?? null}
        />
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

const PART_NAMES: Readonly<Record<string, string>> = {
  theme: "the theme, colours and fonts",
  menus: "the menus",
  pages: "the pages",
  header_footer: "the header and footer",
};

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
  };
  const publish = useMutation({
    mutationFn: (confirm?: Confirmation["confirm"]) =>
      api<{ published: string[] }>(
        `/api/sites/${encodeURIComponent(props.siteId)}/design/publish`,
        { body: confirm === undefined ? {} : { confirm } },
      ),
    onSuccess: async () => {
      setWarnings(undefined);
      setDone("Published. The public site shows your changes now.");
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
      }),
    onSuccess: async () => {
      setConfirmDiscard(false);
      setDone("Your changes were thrown away. The site looks as it did.");
      await refresh();
    },
  });
  const parts = [
    ...(props.draft.theme === null ? [] : ["theme"]),
    ...((props.draft.menus ?? null) === null ? [] : ["menus"]),
    ...((props.draft.pages ?? null) === null ? [] : ["pages"]),
    ...((props.draft.headerFooter ?? null) === null ? [] : ["header_footer"]),
  ];
  return (
    <div aria-live="polite">
      {parts.length === 0 ? (
        done === undefined ? null : (
          <Note tone="green">{done}</Note>
        )
      ) : (
        <div className={styles.draftBar}>
          <p className={styles.draftText}>
            Not published yet: {parts.map((p) => PART_NAMES[p] ?? p).join(", ")}. Visitors still see
            the site as it was.
          </p>
          {confirmDiscard ? (
            <div className={settings.row}>
              <span>Throw these changes away?</span>
              <Button
                variant="primary"
                isDisabled={discard.isPending}
                onPress={() => {
                  discard.mutate();
                }}
              >
                Throw them away
              </Button>
              <Button
                variant="secondary"
                onPress={() => {
                  setConfirmDiscard(false);
                }}
              >
                Keep them
              </Button>
            </div>
          ) : warnings !== undefined ? (
            <div role="alert">
              <Note tone="amber">
                {
                  "The accessibility check found things that may make the site harder to use. Check them before you publish:"
                }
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
                  Go back and fix them
                </Button>
                <Button
                  variant="primary"
                  isDisabled={publish.isPending}
                  onPress={() => {
                    publish.mutate(warnings.confirm);
                  }}
                >
                  Publish anyway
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
                Publish changes
              </Button>
              <Button
                variant="secondary"
                onPress={() => {
                  setDone(undefined);
                  setConfirmDiscard(true);
                }}
              >
                Discard changes
              </Button>
            </div>
          )}
          <Problems error={publishError ?? discard.error} />
        </div>
      )}
    </div>
  );
}

function Swatch(props: { readonly color: string }) {
  // Only a checked #rrggbb ever reaches a style.
  if (!isColor(props.color)) return null;
  // An SVG fill, not a style attribute: the admin's CSP allows no inline style.
  return (
    <svg className={styles.swatch} viewBox="0 0 20 20" aria-hidden="true" focusable="false">
      <rect x="0.5" y="0.5" width="19" height="19" rx="3" fill={props.color} />
    </svg>
  );
}

function ThemesTab(props: {
  readonly siteId: string;
  readonly current: SiteThemeView | null;
  readonly draft: SiteThemeView | null;
  /** System managers also see the starter themes not installed yet (T-081c). */
  readonly systemManager: boolean;
}) {
  const themes = useQuery({
    queryKey: ["themes"],
    queryFn: async () => (await api<{ themes: InstalledTheme[] }>("/api/themes")).themes,
  });
  const save = useSaveTheme(props.siteId, props.draft);
  const [chosen, setChosen] = useState<string>();
  if (themes.data === undefined) {
    return themes.error === null ? (
      <p role="status">Loading…</p>
    ) : (
      <Note tone="amber" alert>
        {problemText(themes.error)}
      </Note>
    );
  }
  if (themes.data.length === 0) {
    return (
      <Note tone="blue">
        No themes are installed yet. A system manager installs them in System settings.
      </Note>
    );
  }
  return (
    <>
      <section className={records.panel} aria-labelledby="themes-title">
        <h2 id="themes-title" className={records.sectionTitle}>
          Themes
        </h2>
        <p className={records.meta}>
          A theme sets the colours, fonts and shapes of the public pages. Your site&apos;s own
          colours and fonts stay as they are when you change theme.
        </p>
        <ul className={styles.themeList}>
          {themes.data.map(({ theme }) => {
            const current = props.current?.themeKey === theme.key;
            return (
              <li key={theme.key} className={styles.themeCard}>
                <div className={styles.swatches}>
                  {(["page", "surface", "accent", "headerBackground", "text"] as const).map((r) => (
                    <Swatch key={r} color={theme.colors[r]} />
                  ))}
                </div>
                <h3 className={styles.themeName}>{theme.name}</h3>
                <p className={records.meta}>
                  Version {theme.version}
                  {theme.description === undefined ? "" : `. ${theme.description}`}
                </p>
                {current ? (
                  <p className={styles.current}>This site&apos;s theme</p>
                ) : (
                  <Button
                    variant="secondary"
                    isDisabled={save.isPending}
                    onPress={() => {
                      setChosen(theme.name);
                      save.mutate({
                        themeKey: theme.key,
                        adjustments: props.current?.adjustments ?? {},
                      });
                    }}
                  >
                    {`Use ${theme.name}`}
                  </Button>
                )}
              </li>
            );
          })}
        </ul>
        <Problems error={save.error} />
        {save.isSuccess && chosen !== undefined ? (
          <div aria-live="polite">
            <Note tone="green">The site now uses {chosen}.</Note>
          </div>
        ) : null}
        {save.data === undefined ? null : <Warnings view={save.data.settings} />}
      </section>
      {props.systemManager ? <StarterThemes /> : null}
    </>
  );
}

/** A colour's name for people (the server's role name if it is one this screen doesn't know). */
function labelOf(role: string): string {
  return (COLOR_ROLES as readonly string[]).includes(role) ? COLOR_LABELS[role as ColorRole] : role;
}

/** Colour pairs that passed but are close to their minimum. */
function Warnings(props: { readonly view: SiteThemeView }) {
  if (props.view.warnings.length === 0) return null;
  return (
    <Note tone="amber">
      These colours pass, but only just. Text may be hard to read for some people:
      <ul className={records.issues}>
        {props.view.warnings.map((w) => (
          <li key={`${w.foreground}/${w.background}`}>
            {labelOf(w.foreground)} on {labelOf(w.background)}: {w.ratio.toFixed(2)} to 1 (at least{" "}
            {String(w.minimum)} to 1 needed)
          </li>
        ))}
      </ul>
    </Note>
  );
}

function ThemeSettingsTab(props: {
  readonly siteId: string;
  readonly current: SiteThemeView | null;
  readonly draft: SiteThemeView | null;
}) {
  if (props.current === null) {
    return (
      <Note tone="blue">
        Choose a theme on the Themes tab first. Then you can change its colours and fonts here.
      </Note>
    );
  }
  return (
    <>
      <ColoursAndFonts siteId={props.siteId} current={props.current} draft={props.draft} />
      <Logo siteId={props.siteId} />
    </>
  );
}

function ColoursAndFonts(props: {
  readonly siteId: string;
  readonly current: SiteThemeView;
  readonly draft: SiteThemeView | null;
}) {
  const { current } = props;
  const [colors, setColors] = useState<Partial<Record<ColorRole, string>>>({
    ...(current.adjustments.colors ?? {}),
  });
  const [fonts, setFonts] = useState<Partial<Record<FontUse, string>>>({
    ...(current.adjustments.fonts ?? {}),
  });
  const [saved, setSaved] = useState(false);
  const save = useSaveTheme(props.siteId, props.draft);
  const badColors = COLOR_ROLES.filter((r) => {
    const v = colors[r];
    return v !== undefined && v !== "" && !isColor(v);
  });

  function submit(event: SubmitEvent) {
    event.preventDefault();
    setSaved(false);
    if (badColors.length > 0) return;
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
        onSuccess: () => {
          setSaved(true);
        },
      },
    );
  }

  return (
    <form className={records.panel} aria-labelledby="colours-title" onSubmit={submit}>
      <h2 id="colours-title" className={records.sectionTitle}>
        Colours and fonts
      </h2>
      <p className={records.meta}>
        Leave a colour empty to use the theme&apos;s. Colours are written as # and six digits or
        letters a to f, for example #1d4f73. Saving checks that text stays readable on its
        background.
      </p>
      <fieldset className={records.fieldset}>
        <legend className={records.legend}>Colours</legend>
        <div className={styles.colorGrid}>
          {COLOR_ROLES.map((role) => (
            <div key={role} className={styles.colorRow}>
              <Swatch color={colors[role] ?? current.effective.colors[role]} />
              <TextInput
                className={styles.colorInput}
                label={COLOR_LABELS[role]}
                value={colors[role] ?? ""}
                onChange={(value) => {
                  setColors((old) => ({ ...old, [role]: value.trim() }));
                }}
                maxLength={7}
                help={`Theme: ${current.effective.colors[role]}`}
                errors={
                  badColors.includes(role)
                    ? ["Write it as # and six digits or letters a to f."]
                    : []
                }
              />
            </div>
          ))}
        </div>
      </fieldset>
      <fieldset className={records.fieldset}>
        <legend className={records.legend}>Fonts</legend>
        <div className={records.grid}>
          {FONT_USES.map((use) => (
            <Choice
              key={use}
              label={FONT_LABELS[use]}
              value={fonts[use] ?? ""}
              options={[
                {
                  id: "",
                  label: `The theme's (${FONTS[current.effective.fonts[use]] ?? current.effective.fonts[use]})`,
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
      <Problems error={save.error} />
      {saved && save.data !== undefined ? (
        <div aria-live="polite">
          <Note tone="green">Colours and fonts saved.</Note>
          <Warnings view={save.data.settings} />
        </div>
      ) : current.warnings.length > 0 ? (
        <Warnings view={current} />
      ) : null}
      <div className={records.actions}>
        <Button type="submit" variant="primary" isDisabled={save.isPending}>
          Save colours and fonts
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
    return (
      <Note tone="blue">
        Choose a theme on the Themes tab first. Then you can choose how each kind of page is laid
        out here.
      </Note>
    );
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
        Page templates
      </h2>
      <p className={records.meta}>
        How each kind of public page is laid out. &quot;The theme&apos;s&quot; follows whatever the
        theme chooses, now and after it is updated.
      </p>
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
                label: `The theme's (${LAYOUT_LABELS[themes ?? ""] ?? themes ?? "its own"})`,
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
        The page-not-found, restricted and password pages have one layout each.
      </p>
      <Problems error={save.error} />
      {saved ? (
        <div aria-live="polite">
          <Note tone="green">Layouts saved in the draft. Publish to show them.</Note>
        </div>
      ) : null}
      <div className={records.actions}>
        <Button type="submit" variant="primary" isDisabled={save.isPending}>
          Save layouts
        </Button>
      </div>
    </form>
  );
}

function logoKey(siteId: string) {
  return ["site", siteId, "logo"] as const;
}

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
  });
  const [file, setFile] = useState<File>();
  const [description, setDescription] = useState("");
  const [newDescription, setNewDescription] = useState<string>();
  const [done, setDone] = useState<string>();
  const refresh = async (text: string) => {
    setDone(text);
    setFile(undefined);
    setDescription("");
    setNewDescription(undefined);
    await queries.invalidateQueries({ queryKey: logoKey(siteId) });
  };
  const upload = useMutation({
    mutationFn: (input: { file: File; description: string }) =>
      uploadFile<{ logo: SiteLogo }>(
        `${path}?description=${encodeURIComponent(input.description)}`,
        input.file,
        { site: siteId },
      ),
    onSuccess: () => refresh("Logo saved."),
  });
  const describe = useMutation({
    mutationFn: (input: { text: string; version: number }) =>
      api(`${path}/description`, {
        method: "PUT",
        body: { description: input.text },
        ifMatch: input.version,
      }),
    onSuccess: () => refresh("Description saved."),
  });
  const remove = useMutation({
    mutationFn: () => api(path, { method: "DELETE" }),
    onSuccess: () => refresh("Logo taken off. The site's name shows in its place."),
  });

  function submit(event: SubmitEvent) {
    event.preventDefault();
    setDone(undefined);
    if (file === undefined) return;
    upload.mutate({ file, description: description.trim() });
  }

  const current = logo.data;
  return (
    <section className={records.panel} aria-labelledby="logo-title">
      <h2 id="logo-title" className={records.sectionTitle}>
        Logo
      </h2>
      <p className={records.meta}>
        A PNG, JPEG or WebP image shown in the header of the public pages. Describe it in words for
        people who can&apos;t see it (for example, the organization&apos;s name as the logo spells
        it).
      </p>
      {current === undefined ? (
        logo.error === null ? (
          <p role="status">Loading…</p>
        ) : (
          <Note tone="amber">{problemText(logo.error)}</Note>
        )
      ) : current === null ? (
        <p className={records.meta}>This site has no logo; its name shows instead.</p>
      ) : (
        <div className={styles.logoNow}>
          {current.scan === "clean" || current.scan === "not_scanned" ? (
            <img
              className={styles.logoImage}
              src={`${path}/content`}
              alt={current.description}
              width={current.width}
              height={current.height}
            />
          ) : (
            <p className={records.meta}>The logo is being checked for viruses.</p>
          )}
          {newDescription === undefined ? (
            <div className={settings.row}>
              <p className={records.meta}>Description: {current.description}</p>
              <Button
                variant="secondary"
                onPress={() => {
                  setNewDescription(current.description);
                  setDone(undefined);
                }}
              >
                Change description
              </Button>
              <Button
                variant="secondary"
                isDisabled={remove.isPending}
                onPress={() => {
                  setDone(undefined);
                  remove.mutate();
                }}
              >
                Take the logo off
              </Button>
            </div>
          ) : (
            <form
              className={settings.row}
              onSubmit={(event) => {
                event.preventDefault();
                describe.mutate({ text: newDescription.trim(), version: current.version });
              }}
            >
              <TextInput
                className={settings.grow}
                label="The logo's description"
                value={newDescription}
                onChange={setNewDescription}
                maxLength={250}
                isRequired
              />
              <Button type="submit" variant="primary" isDisabled={describe.isPending}>
                Save description
              </Button>
              <Button
                variant="secondary"
                onPress={() => {
                  setNewDescription(undefined);
                }}
              >
                Cancel
              </Button>
            </form>
          )}
        </div>
      )}
      <form className={styles.logoForm} onSubmit={submit} aria-label="A new logo">
        <label className={styles.fileLabel}>
          {current === null || current === undefined ? "Logo image" : "A new logo image"}
          <input
            type="file"
            accept="image/png,image/jpeg,image/webp"
            onChange={(event) => {
              setFile(event.target.files?.[0]);
            }}
          />
        </label>
        <TextInput
          label="What the logo shows, in words"
          value={description}
          onChange={setDescription}
          maxLength={250}
          isRequired
        />
        <div className={records.actions}>
          <Button
            type="submit"
            variant="primary"
            isDisabled={upload.isPending || file === undefined || description.trim() === ""}
          >
            Save logo
          </Button>
        </div>
      </form>
      <Problems error={upload.error ?? describe.error ?? remove.error} />
      {done === undefined ? null : (
        <div aria-live="polite">
          <Note tone="green">{done}</Note>
        </div>
      )}
    </section>
  );
}
