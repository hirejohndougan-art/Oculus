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
import { useState, type SubmitEvent } from "react";
import { NavLink, Navigate, useOutletContext, useParams } from "react-router";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { ApiError, api, problemText, uploadFile } from "../api";
import { Button, Note } from "../components/ui";
import type { FrameContext } from "../frame/Frame";
import { Choice, TextInput } from "../records/controls";
import records from "../records/Records.module.css";
import { Problems } from "../settings/Settings";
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
        <ThemesTab siteId={siteId} current={theme.data.settings} />
      ) : known.path === "theme-settings" ? (
        <ThemeSettingsTab siteId={siteId} current={theme.data.settings} />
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
  const themes = useQuery({
    queryKey: ["themes"],
    queryFn: async () => (await api<{ themes: InstalledTheme[] }>("/api/themes")).themes,
  });
  const save = useSaveTheme(props.siteId, props.current);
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
      <Problems error={save.error} />
      {save.isSuccess && chosen !== undefined ? (
        <div aria-live="polite">
          <Note tone="green">The site now uses {chosen}.</Note>
        </div>
      ) : null}
      {save.data === undefined ? null : <Warnings view={save.data.settings} />}
    </section>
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
      <ColoursAndFonts key={props.current.version} siteId={props.siteId} current={props.current} />
      <Logo siteId={props.siteId} />
    </>
  );
}

function ColoursAndFonts(props: { readonly siteId: string; readonly current: SiteThemeView }) {
  const { current } = props;
  const [colors, setColors] = useState<Partial<Record<ColorRole, string>>>({
    ...(current.adjustments.colors ?? {}),
  });
  const [fonts, setFonts] = useState<Partial<Record<FontUse, string>>>({
    ...(current.adjustments.fonts ?? {}),
  });
  const [saved, setSaved] = useState(false);
  const save = useSaveTheme(props.siteId, current);
  const badColors = COLOR_ROLES.filter((r) => {
    const v = colors[r];
    return v !== undefined && v !== "" && !isColor(v);
  });

  function submit(event: SubmitEvent) {
    event.preventDefault();
    setSaved(false);
    if (badColors.length > 0) return;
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
