/**
 * The look a site starts with (S-3730): the same choices, each with a small
 * picture, in the guided setup and on both short forms that make a site.
 * The choices are the installed themes and, for a system manager, the
 * starter themes not installed yet. A site made without choosing has the
 * usual gray and orange one, and any of it can be changed under Design.
 */
import { useQuery } from "@tanstack/react-query";
import { useId } from "react";
import { api } from "../api";
import { t } from "../i18n";
import records from "../records/Records.module.css";
import type { InstalledTheme, SiteDesignDraft, ThemeDraftView } from "../sitedesign/types";
import styles from "./Settings.module.css";

/** The theme a site has until it is given one (core's default theme). */
export const USUAL_LOOK = "reading-room";

interface Starter {
  readonly key: string;
  readonly name: string;
  readonly description?: string;
  readonly colors?: Readonly<Record<string, string>>;
}

/** A theme the step offers: installed, or a starter installed when chosen. */
export interface LookChoice {
  readonly key: string;
  readonly name: string;
  readonly description: string;
  readonly colors: Readonly<Record<string, string>>;
  readonly installed: boolean;
}

/** The installed themes first, then the starters not installed yet, each key once. */
export function lookChoices(
  installed: readonly InstalledTheme[],
  starters: readonly Starter[],
): LookChoice[] {
  const out: LookChoice[] = installed.map(({ theme }) => ({
    key: theme.key,
    name: theme.name,
    description: theme.description ?? "",
    colors: theme.colors,
    installed: true,
  }));
  const seen = new Set(out.map((c) => c.key));
  for (const s of starters) {
    if (seen.has(s.key)) continue;
    seen.add(s.key);
    out.push({
      key: s.key,
      name: s.name,
      description: s.description ?? "",
      colors: s.colors ?? {},
      installed: false,
    });
  }
  return out;
}

/** The looks to choose from; only system managers install the starter themes (T-081c). */
export function useLooks(systemManager: boolean) {
  const themes = useQuery({
    queryKey: ["themes"],
    queryFn: async () => (await api<{ themes: InstalledTheme[] }>("/api/themes")).themes,
  });
  const starters = useQuery({
    queryKey: ["themes", "starters"],
    queryFn: async () => (await api<{ starters: Starter[] }>("/api/themes/starters")).starters,
    enabled: systemManager,
    retry: false,
  });
  return { themes, choices: lookChoices(themes.data ?? [], starters.data ?? []) };
}

/** Saves a look as the site's theme draft, installing it first if it must be. */
export async function saveLook(
  siteId: string,
  choice: LookChoice,
  adjustments: object,
): Promise<{ theme: ThemeDraftView }> {
  const site = encodeURIComponent(siteId);
  if (!choice.installed) {
    await api(`/api/themes/starters/${encodeURIComponent(choice.key)}`, { body: {} });
  }
  const draft = await api<{ draft: SiteDesignDraft }>(`/api/sites/${site}/design`);
  const theme = draft.draft.theme;
  return api<{ theme: ThemeDraftView }>(`/api/sites/${site}/design/theme`, {
    method: "PUT",
    body: { themeKey: choice.key, adjustments },
    ...(theme === null ? { ifNoneMatch: true } : { ifMatch: theme.settings.version }),
  });
}

/**
 * Gives a site just made its look, live at once: false when it couldn't be,
 * and then the site keeps the usual one. The site is made either way.
 */
export async function startWithLook(
  siteId: string,
  choice: LookChoice | undefined,
): Promise<boolean> {
  if (choice === undefined || choice.key === USUAL_LOOK) return true;
  try {
    const saved = await saveLook(siteId, choice, {});
    await api(`/api/sites/${encodeURIComponent(siteId)}/design/publish`, {
      body: { only: ["theme"] },
      ifMatchDraft: `d-theme.${String(saved.theme.settings.version)}`,
    });
    return true;
  } catch {
    return false;
  }
}

const COLOR = /^#[0-9a-f]{3,8}$/i;

/** A small picture of a site with these colors: its header, search box, cards and footer. */
function LookPicture({ colors }: { readonly colors: LookChoice["colors"] }) {
  const fill = (role: string, otherwise: string) => {
    const color = colors[role] ?? "";
    return COLOR.test(color) ? color : otherwise;
  };
  const surface = fill("surface", "#ffffff");
  const accent = fill("accent", "#555555");
  const line = fill("border", "#cccccc");
  return (
    <svg className={styles.lookPicture} viewBox="0 0 160 100" aria-hidden="true" focusable="false">
      <rect width="160" height="100" fill={fill("page", "#eeeeee")} />
      <rect width="160" height="14" fill={fill("headerBackground", "#333333")} />
      <rect x="6" y="5" width="34" height="4" rx="1" fill={fill("headerTitle", "#ffffff")} />
      {[92, 112, 132].map((x) => (
        <rect
          key={x}
          x={x}
          y="5.5"
          width="14"
          height="3"
          rx="1"
          fill={fill("headerText", "#ffffff")}
        />
      ))}
      <rect y="14" width="160" height="34" fill={fill("footerBackground", "#333333")} />
      <rect x="52" y="20" width="56" height="5" rx="1" fill={fill("footerText", "#ffffff")} />
      <rect x="34" y="30" width="92" height="12" fill={surface} />
      <rect x="38" y="33" width="62" height="6" fill={surface} stroke={line} />
      <rect x="103" y="33" width="19" height="6" rx="1" fill={accent} />
      {[10, 46, 82, 118].map((x) => (
        <g key={x}>
          <rect x={x} y="56" width="32" height="26" fill={surface} stroke={line} />
          <circle cx={x + 7} cy="63" r="3" fill={accent} />
          <rect x={x + 4} y="70" width="20" height="3" rx="1" fill={fill("text", "#222222")} />
          <rect x={x + 4} y="76" width="24" height="2" rx="1" fill={fill("muted", "#777777")} />
        </g>
      ))}
      <rect y="90" width="160" height="10" fill={fill("footerBackground", "#333333")} />
    </svg>
  );
}

/** The looks, one to choose. */
export function LookChooser(props: {
  readonly choices: readonly LookChoice[];
  readonly chosen: string | undefined;
  /** The one the site has, when it is made already. */
  readonly current?: string | undefined;
  readonly onChoose: (key: string) => void;
}) {
  const name = useId();
  return (
    <fieldset className={records.fieldset}>
      <legend className={records.legend}>{t("site_setup.look_legend")}</legend>
      <ul className={styles.lookList}>
        {props.choices.map((c) => (
          <li key={c.key}>
            <label className={styles.look}>
              <LookPicture colors={c.colors} />
              <span className={styles.check}>
                <input
                  type="radio"
                  name={name}
                  value={c.key}
                  checked={props.chosen === c.key}
                  onChange={() => {
                    props.onChoose(c.key);
                  }}
                />
                {c.key === props.current
                  ? t("site_setup.look_current", { name: c.name })
                  : c.installed || props.current === undefined
                    ? c.name
                    : t("site_setup.look_starter", { name: c.name })}
              </span>
            </label>
            {c.description === "" ? null : <p className={records.meta}>{c.description}</p>}
          </li>
        ))}
      </ul>
    </fieldset>
  );
}
