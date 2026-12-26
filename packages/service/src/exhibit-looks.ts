/**
 * An exhibit's own colours and fonts (T-207h, D-1063): what the site is
 * drawn with now, and an exhibit's over it, held to the contrast check a
 * theme is. The exhibit keeps only what it changes, so the rest follows the
 * site. When a later theme makes that unreadable, its pages are drawn with
 * the site's look (as the public pages do) until it is put right.
 *
 * It is always the site's **live** look: an exhibit's editor, who may see
 * nothing else of the site (T-207f), learns nothing of its drafts.
 *
 * Loaded on demand (S-188's start-up budget). Every function runs inside
 * the caller's transaction.
 */
import {
  DEFAULT_STARTER_THEME_KEY,
  canonicalJson,
  contrastReport,
  effectiveTheme,
  issue,
  starterTheme,
  validateTheme,
  validateThemeAdjustments,
  type ContrastFinding,
  type EffectiveTheme,
  type Exhibit,
  type ExhibitLook,
  type Issue,
  type OrganizationId,
  type SiteId,
  type Theme,
} from "@oculus/core";
import { readSiteTheme, readTheme, type Queryable } from "@oculus/db";
import { exhibitsOfPages, readSiteParts } from "@oculus/db/on-demand";

/** What pages are drawn with. */
export interface DrawnTheme extends Pick<EffectiveTheme, "colors" | "fonts"> {
  readonly baseSize: number;
  readonly headerStyle: Theme["header"]["style"];
}

/**
 * What the site's public pages draw with now (T-131e): its theme with its
 * adjustments, or the default starter when it has none, or one that can't be
 * read, as the public pages do (T-081c).
 */
export async function liveTheme(
  tx: Queryable,
  org: OrganizationId,
  site: SiteId,
): Promise<DrawnTheme> {
  const drawn = (theme: Theme, { colors, fonts }: Pick<EffectiveTheme, "colors" | "fonts">) => ({
    colors,
    fonts,
    baseSize: theme.text.baseSize,
    headerStyle: theme.header.style,
  });
  const stored = await readSiteTheme(tx, org, site);
  const row = stored === undefined ? undefined : await readTheme(tx, stored.themeKey);
  const read = row === undefined ? undefined : validateTheme(row.theme);
  if (stored !== undefined && read?.ok === true) {
    const adjustments = validateThemeAdjustments(stored.adjustments);
    return drawn(read.value, effectiveTheme(read.value, adjustments.ok ? adjustments.value : {}));
  }
  const fallback = starterTheme(DEFAULT_STARTER_THEME_KEY);
  if (fallback === undefined) throw new Error("The default starter theme is missing.");
  return drawn(fallback, fallback);
}

/** The colour pairs an exhibit's own colours make too hard to read, over this theme. */
export function lookProblems(
  theme: DrawnTheme,
  look: ExhibitLook | undefined,
): readonly ContrastFinding[] {
  if (look?.colors === undefined) return [];
  return contrastReport({ ...theme.colors, ...look.colors }, theme.headerStyle).problems;
}

/** What an exhibit's pages are drawn with: its own over the site's, or the site's when that can't be read. */
export function drawnWith(theme: DrawnTheme, look: ExhibitLook | undefined): DrawnTheme {
  if (look === undefined || lookProblems(theme, look).length > 0) return theme;
  return {
    ...theme,
    colors: { ...theme.colors, ...look.colors },
    fonts: { ...theme.fonts, ...look.fonts },
  };
}

const lookOf = (document: unknown): ExhibitLook | undefined =>
  (document as Partial<Exhibit> | null | undefined)?.look;

export const sameLook = (a: unknown, b: unknown): boolean =>
  canonicalJson(lookOf(a) ?? {}) === canonicalJson(lookOf(b) ?? {});

/**
 * Why these exhibits' colours can't be used, as a theme's are refused. Only
 * colours that change are asked about: a new title is never refused because
 * the site's theme changed under it. `live`: compared with what visitors see.
 */
export async function lookIssues(
  tx: Queryable,
  org: OrganizationId,
  site: SiteId,
  exhibits: readonly Exhibit[],
  live: boolean,
): Promise<readonly Issue[]> {
  if (!exhibits.some((e) => e.look?.colors !== undefined)) return [];
  const before = new Map(
    (
      await readSiteParts(
        tx,
        org,
        site,
        exhibits.map((e) => e.id),
        live,
      )
    ).map((p) => [p.id, p.document]),
  );
  const theme = await liveTheme(tx, org, site);
  return exhibits.flatMap((e, i) =>
    sameLook(e, before.get(e.id))
      ? []
      : lookProblems(theme, e.look).map((p) =>
          issue(
            ["exhibits", i, "look", "colors", p.foreground],
            "low_contrast",
            `"${p.foreground}" on "${p.background}" has a contrast of ${p.ratio.toFixed(2)}:1; it needs at least ${String(p.minimum)}:1 to be readable (WCAG 2.2 AA).`,
          ),
        ),
  );
}

/** Of these live pages, the colours of those in an exhibit with its own, for the accessibility check. */
export async function pageColors(
  tx: Queryable,
  org: OrganizationId,
  site: SiteId,
  pageIds: readonly string[],
  theme: DrawnTheme,
): Promise<ReadonlyMap<string, DrawnTheme["colors"]>> {
  const holding = await exhibitsOfPages(tx, org, site, pageIds, true);
  const ids = [...new Set([...holding.values()].map((e) => e.id))];
  if (ids.length === 0) return new Map();
  const own = new Map(
    (await readSiteParts(tx, org, site, ids, true)).flatMap((p) => {
      const look = lookOf(p.document);
      return look === undefined ? [] : [[p.id, drawnWith(theme, look).colors]];
    }),
  );
  return new Map(
    [...holding].flatMap(([page, e]) => {
      const colors = own.get(e.id);
      return colors === undefined ? [] : [[page, colors]];
    }),
  );
}
