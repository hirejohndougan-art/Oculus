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
 * - **Menus, Pages, Page templates, Headers and Footers** come with
 *   T-084c to T-084f; their tabs say so. Drafts and publishing come with
 *   T-084b: until then a saved change shows on the public site at once.
 *
 * Every value from the server is shown as text; nothing from a theme is
 * written into the page as markup or style except a colour swatch, whose
 * value must be `#rrggbb` (checked here again, D-132).
 */
import { useEffect, useRef, useState, type ReactNode, type SubmitEvent } from "react";
import { NavLink, Navigate, useOutletContext, useParams } from "react-router";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { ApiError, api, problemText, uploadFile } from "../api";
import { Button, Note } from "../components/ui";
import type { FrameContext } from "../frame/Frame";
import { Choice, TextInput } from "../records/controls";
import records from "../records/Records.module.css";
import { Problems } from "../settings/Settings";
import { issuesOf } from "../settings/templateForm";
import settings from "../settings/Settings.module.css";
import styles from "./SiteDesign.module.css";
import {
  COLOR_LABELS,
  COLOR_ROLES,
  FONT_LABELS,
  FONT_USES,
  FONTS,
  isColor,
  type ColorRole,
  type ContrastFinding,
  type FontUse,
  type InstalledTheme,
  type SiteLogo,
  type SiteThemeView,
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

const LATER: Readonly<Record<string, string>> = {
  menus:
    "The site's menus will be edited here: links to its pages, collections, items and searches.",
  pages: "The site's own pages will be made and edited here, from blocks.",
  "page-templates":
    "Here you will choose the layout of each kind of page (item, collection, finding aid and the rest) from the ones the theme offers.",
  "headers-footers": "The site's one header and one footer will be edited here.",
};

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
  if (tab === undefined) return <Navigate to={`/sites/${siteId}/design/themes`} replace />;
  const known = TABS.find((t) => t.path === tab);
  const heading = (
    <div>
      <h1 className={records.pageTitle}>Design{site === undefined ? "" : `: ${site.siteName}`}</h1>
      <p className={records.lead}>
        How this site&apos;s public pages look: its theme, colours, fonts and logo, and soon its
        menus, pages, header and footer. Changes show on the public site as soon as you save them.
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
      ) : theme.data === undefined ? (
        theme.error === null ? (
          <p role="status">Loading…</p>
        ) : (
          <Note tone="amber" alert>
            {problemText(theme.error)}
          </Note>
        )
      ) : known.path === "themes" ? (
        // Keyed by the site: nothing typed or chosen for one site is ever
        // carried to another (the route's element stays mounted).
        <ThemesTab key={siteId} siteId={siteId} current={theme.data.settings} />
      ) : known.path === "theme-settings" ? (
        <ThemeSettingsTab key={siteId} siteId={siteId} current={theme.data.settings} />
      ) : (
        <section className={records.panel} aria-labelledby="later-title">
          <h2 id="later-title" className={records.sectionTitle}>
            {known.label}
          </h2>
          <p className={records.meta}>{LATER[known.path]}</p>
          <p className={records.meta}>This part of Design isn&apos;t built yet.</p>
        </section>
      )}
    </>
  );
}

/** Saves the site's theme settings (the first save with `If-None-Match: *`). */
function useSaveTheme(siteId: string, current: SiteThemeView | null) {
  const queries = useQueryClient();
  return useMutation({
    mutationFn: (body: { themeKey: string; adjustments: ThemeAdjustments }) =>
      api<{ settings: SiteThemeView }>(`/api/sites/${encodeURIComponent(siteId)}/theme`, {
        method: "PUT",
        body,
        ...(current === null ? { ifNoneMatch: true } : { ifMatch: current.version }),
      }),
    onSuccess: (reply) => {
      queries.setQueryData(siteThemeKey(siteId), reply);
    },
  });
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
      <Note tone="amber">
        Someone else changed this while you had it open, so your change wasn&apos;t saved. Load
        their version, then make your change again.
      </Note>
      {state === "failed" ? (
        <Note tone="amber">
          Their version couldn&apos;t be loaded. Check your connection and try again.
        </Note>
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
        Load their version
      </Button>
    </div>
  );
}

/** What "Load their version" says once it has (focus comes to it: its button is gone). */
const LOADED = "Their version is loaded. Make your change again.";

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
  return (
    <Note tone="amber">
      This site&apos;s own colours and fonts were saved in a form this version of Oculus can&apos;t
      read, so the theme&apos;s are used. Your next save here replaces them.
    </Note>
  );
}

function useThemes() {
  return useQuery({
    queryKey: ["themes"],
    queryFn: async () => (await api<{ themes: InstalledTheme[] }>("/api/themes")).themes,
  });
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

function ThemesTab(props: { readonly siteId: string; readonly current: SiteThemeView | null }) {
  const themes = useThemes();
  const queries = useQueryClient();
  const save = useSaveTheme(props.siteId, props.current);
  const [chosen, setChosen] = useState<string>();
  const [loaded, setLoaded] = useState(0);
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
    <section className={records.panel} aria-labelledby="themes-title">
      <h2 id="themes-title" className={records.sectionTitle}>
        Themes
      </h2>
      <p className={records.meta}>
        A theme sets the colours, fonts and shapes of the public pages. Your site&apos;s own colours
        and fonts stay as they are when you change theme.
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
      {props.current?.unreadableAdjustments === true ? <Unreadable /> : null}
      <SaveProblems
        error={save.error}
        onReload={async () => {
          await queries.refetchQueries(
            { queryKey: siteThemeKey(props.siteId) },
            { throwOnError: true },
          );
          save.reset();
          setLoaded((n) => n + 1);
        }}
      />
      {loaded > 0 && save.isIdle ? (
        <Status key={`loaded-${String(loaded)}`}>
          <Note tone="blue">{LOADED}</Note>
        </Status>
      ) : null}
      {save.isSuccess && chosen !== undefined ? (
        // Focus comes here: the button that was pressed is gone.
        <Status key={save.data.settings.version}>
          <Note tone="green">The site now uses {chosen}.</Note>
        </Status>
      ) : null}
      {save.data === undefined ? null : <Warnings view={save.data.settings} />}
    </section>
  );
}

/** A colour's name for people (the server's role name if it is one this screen doesn't know). */
function labelOf(role: string): string {
  return (COLOR_ROLES as readonly string[]).includes(role) ? COLOR_LABELS[role as ColorRole] : role;
}

function findingLine(w: ContrastFinding): string {
  return `${labelOf(w.foreground)} on ${labelOf(w.background)}: ${w.ratio.toFixed(2)} to 1 (at least ${String(w.minimum)} to 1 needed)`;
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
          These colours are too low in contrast: text is hard to read for many people. Change them:
          <ul className={records.issues}>
            {failing.map((w) => (
              <li key={`${w.foreground}/${w.background}`}>{findingLine(w)}</li>
            ))}
          </ul>
        </Note>
      )}
      {close.length === 0 ? null : (
        <Note tone="amber">
          These colours pass, but only just. Text may be hard to read for some people:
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
}) {
  // The version this screen's own last save made: its "saved" message is
  // shown (and focused) here, since the form below starts again from every
  // new version (its own saves and anyone else's).
  const [savedVersion, setSavedVersion] = useState<number>();
  // "Load their version" answered: said here too, for the same reason.
  const [loaded, setLoaded] = useState(0);
  const queries = useQueryClient();
  if (props.current === null) {
    return (
      <Note tone="blue">
        Choose a theme on the Themes tab first. Then you can change its colours and fonts here.
      </Note>
    );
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
        onSaved={(version) => {
          setSavedVersion(version);
          setLoaded(0);
        }}
        onReload={async () => {
          await queries.refetchQueries(
            { queryKey: siteThemeKey(props.siteId) },
            { throwOnError: true },
          );
          setLoaded((n) => n + 1);
        }}
      />
      {loaded > 0 ? (
        <Status key={`loaded-${String(loaded)}`}>
          <Note tone="blue">{LOADED}</Note>
        </Status>
      ) : null}
      {savedVersion === current.version ? (
        <Status key={`saved-${String(savedVersion)}`}>
          <Note tone="green">Colours and fonts saved.</Note>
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
        : `Too little contrast on ${labelOf(m[2] ?? "")}: ${m[3] ?? ""} to 1 (at least ${m[4] ?? ""} to 1 needed).`;
    byRole.set(role as ColorRole, [...(byRole.get(role as ColorRole) ?? []), line]);
  }
  return byRole;
}

function ColoursAndFonts(props: {
  readonly siteId: string;
  readonly current: SiteThemeView;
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
  const save = useSaveTheme(props.siteId, current);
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
    const adjustments: ThemeAdjustments = {};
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
        Colours and fonts
      </h2>
      <p className={records.meta}>
        Leave a colour empty to use the theme&apos;s. Colours are written as # and six digits or
        letters a to f, for example #1d4f73. Saving checks that text stays readable on its
        background.
      </p>
      {themes.error === null ? null : (
        <Note tone="amber">
          The theme&apos;s own colours and fonts couldn&apos;t be loaded, so they aren&apos;t shown
          beside the fields. You can still change and save the site&apos;s.
        </Note>
      )}
      {/* Nothing is typed into a save on its way: the form starts again from its answer. */}
      <fieldset className={records.fieldset} disabled={save.isPending}>
        <legend className={records.legend}>Colours</legend>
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
                help={base === undefined ? "" : `Theme: ${base.colors[role]}`}
                errors={[
                  ...(tried > 0 && badColors.includes(role)
                    ? ["Write it as # and six digits or letters a to f."]
                    : []),
                  ...(contrast?.get(role) ?? []),
                ]}
              />
            </div>
          ))}
        </div>
      </fieldset>
      <fieldset className={records.fieldset} disabled={save.isPending}>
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
                  label:
                    base === undefined
                      ? "The theme's"
                      : `The theme's (${FONTS[base.fonts[use]] ?? base.fonts[use]})`,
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
          <Note tone="amber">
            Some colours are too low in contrast to read, so nothing was saved. They are marked
            above.
          </Note>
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
          Save colours and fonts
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
      return "The image is larger than 2 MB, the most a logo may be. Save a smaller copy and try again.";
    case "quota_exceeded":
      return "Your organization has used all its space for files.";
    case "disk_full":
      return "The server is running out of disk space. Ask whoever runs Oculus.";
    case "empty_file":
      return "The file is empty.";
    case "files_unavailable":
      return "This server isn't set up to keep files.";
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
  // Taking the logo off is asked about first (it shows on the public site
  // at once) and carries the version read, so it never removes a logo
  // someone else has just saved (T-084a2a).
  const [confirming, setConfirming] = useState(false);
  const remove = useMutation({
    mutationFn: (version: number) => api(path, { method: "DELETE", ifMatch: version }),
    onSuccess: () => refresh("Logo taken off. The site's name shows in its place."),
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
        Logo
      </h2>
      <p className={records.meta}>
        A PNG, JPEG or WebP image shown in the header of the public pages, at most 2 MB and 4,000
        pixels a side. Describe it in words for people who can&apos;t see it (for example, the
        organization&apos;s name as the logo spells it).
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
              The logo is waiting to be checked for viruses. Reload the page in a minute to see it.
            </p>
          ) : (
            <p className={records.meta}>
              The logo didn&apos;t pass the virus check, so it isn&apos;t shown on the site. Save
              another image.
            </p>
          )}
          {confirming ? (
            <Confirm
              question="Take the logo off the public site? The site's name will show in its place."
              yes="Yes, take it off"
              no="Keep the logo"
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
              aria-label="The site's logo"
              className={settings.row}
            >
              <p className={records.meta}>Description: {current.description}</p>
              <Button
                variant="secondary"
                isDisabled={busy}
                onPress={() => {
                  start();
                  setNewDescription(current.description);
                }}
              >
                Change description
              </Button>
              <Button
                variant="secondary"
                isDisabled={busy}
                onPress={() => {
                  start();
                  setConfirming(true);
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
                start();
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
                autoFocus
              />
              <Button type="submit" variant="primary" isDisabled={busy}>
                Save description
              </Button>
              <Button
                variant="secondary"
                onPress={() => {
                  setNewDescription(undefined);
                  setCancelled((n) => n + 1);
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
            key={picker}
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
            isDisabled={busy || file === undefined || description.trim() === ""}
          >
            Save logo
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
            setDone(LOADED);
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
