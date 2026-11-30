/**
 * Themes and each site's theme settings through the service (T-079a, D-135;
 * core: themes.ts, D-132; storage: migration 0079).
 *
 * **Who** (D-025). Installing a theme, or installing a new version of one,
 * takes `system.plugins`: system managers only. Listing the installed
 * themes takes `site.settings` on any site (or a system manager): those
 * are the people who choose among them. Reading and saving a site's theme
 * settings take `site.settings` on that site. Another organization's site,
 * or one the person can't manage, answers like a missing one.
 *
 * **Checked whole, every time.** A theme is checked by core's
 * `validateTheme` before it is stored (format, closed lists, contrast). A
 * site's settings are the theme it chose plus its own adjustments; saving
 * them runs the contrast check (`contrastReport`) on the colours the site
 * will actually draw with: a pair under its minimum refuses the save
 * (`low_contrast`, naming the pair and the ratio), a pair close to it is
 * saved with a warning. Installing a new version of a theme runs the same
 * check for every site that uses it, with each site's adjustments, and is
 * refused (`sites_would_fail`) if any would fail, so an update never breaks
 * a site's contrast behind its manager's back. Both take the theme row's
 * lock (a site's save shares it, an install takes it alone), so the two
 * can't each pass and fail together.
 *
 * Stored data is checked again by core when it is read; a stored theme or
 * adjustment core refuses answers `unreadable_theme`, never used as it is.
 */
import {
  contrastReport,
  effectiveTheme,
  isSiteId,
  issue,
  permits,
  ROLE_PERMISSIONS,
  validateTheme,
  validateThemeAdjustments,
  type Access,
  type ContrastFinding,
  type EffectiveTheme,
  type OrganizationId,
  type RolePermission,
  type SiteId,
  type Theme,
  type ThemeAdjustments,
  type UserId,
} from "@oculus/core";
import {
  listThemes,
  readSiteTheme,
  readTheme,
  siteOfOrganization,
  sitesUsingTheme,
  writeSiteTheme,
  writeTheme,
  type Queryable,
} from "@oculus/db";
import { NOT_PERMITTED_MESSAGE, readAccess } from "./access.js";
import { hasOnly, own, type Runner } from "./admin.js";
import type { ServiceRefusal, ServiceResult } from "./service.js";

/** An installed theme, as checked by core. */
export interface InstalledTheme {
  readonly theme: Theme;
  /** Pass it as `expectedRevision` when installing a new version of the theme. */
  readonly revision: number;
  readonly installedAt: string;
}

/** A site's theme settings, and what they draw with. */
export interface SiteThemeView {
  readonly themeKey: string;
  readonly adjustments: ThemeAdjustments;
  /** Pass it as `expectedVersion` when saving; 0 while the site hasn't chosen a theme. */
  readonly version: number;
  /** The theme's colours and fonts with the site's adjustments over them. */
  readonly effective: EffectiveTheme;
  /** Pairs that pass but are close to their minimum. */
  readonly warnings: readonly ContrastFinding[];
  /**
   * The site's stored adjustments couldn't be read (a check made stricter
   * since they were saved): shown as none, so the next save (from
   * `version`) replaces them (Stage 2 review of T-079a).
   */
  readonly unreadableAdjustments?: true;
}

export interface ThemeOperations {
  /** The installed themes, for a system manager or anyone who manages a site. */
  listThemes(context: unknown): Promise<ServiceResult<readonly InstalledTheme[]>>;
  /**
   * Installs a theme (the parsed JSON of its file), as a new one
   * (`expectedRevision` 0) or as a new version of the installed one at
   * `expectedRevision`. System managers only.
   */
  installTheme(
    context: unknown,
    theme: unknown,
    options: { readonly expectedRevision: unknown },
  ): Promise<
    ServiceResult<{
      readonly theme: Theme;
      readonly revision: number;
      readonly warnings: readonly ContrastFinding[];
    }>
  >;
  /** The site's theme settings, or `null` while it hasn't chosen a theme. */
  readSiteTheme(context: unknown, siteId: unknown): Promise<ServiceResult<SiteThemeView | null>>;
  /** Chooses an installed theme for the site, with the site's own adjustments (`{}` for none). */
  saveSiteTheme(
    context: unknown,
    siteId: unknown,
    settings: unknown,
    options: { readonly expectedVersion: unknown },
  ): Promise<ServiceResult<SiteThemeView>>;
}

type Refusal = ServiceRefusal;

function refusal(path: (string | number)[], code: string, message: string): Refusal {
  return { ok: false, issues: [issue(path, code, message)] };
}

const NOT_PERMITTED = (): Refusal => refusal([], "not_permitted", NOT_PERMITTED_MESSAGE);
const UNKNOWN_SITE = (): Refusal =>
  refusal(["siteId"], "unknown_site", "There is no such site here.");
const UNKNOWN_THEME = (): Refusal =>
  refusal(["themeKey"], "unknown_theme", "No theme with this key is installed.");
const UNREADABLE = (): Refusal =>
  refusal(
    ["theme"],
    "unreadable_theme",
    "The stored theme or the site's adjustments can't be read now. Install the theme again or save the site's settings again.",
  );
const BAD_NUMBER = (name: string): Refusal =>
  refusal(
    ["options", name],
    "invalid_version",
    `Give the ${name === "expectedRevision" ? "revision" : "version"} you started from (a whole number; 0 for a new one) as ${name}.`,
  );

function counter(value: unknown): number | undefined {
  return typeof value === "number" && Number.isSafeInteger(value) && value >= 0 ? value : undefined;
}

/** The contrast refusal: every failing pair, with its colours' roles and the ratio found. */
function lowContrast(problems: readonly ContrastFinding[], path: (string | number)[]): Refusal {
  return {
    ok: false,
    issues: problems.map((p) =>
      issue(
        [...path, p.foreground],
        "low_contrast",
        `"${p.foreground}" on "${p.background}" has a contrast of ${p.ratio.toFixed(2)}:1; it needs at least ${String(p.minimum)}:1 to be readable (WCAG 2.2 AA).`,
      ),
    ),
  };
}

/** Anyone who may choose a theme for some site: `site.settings` on any site, or a system manager. */
function managesSomeSite(access: Access): boolean {
  if (access.systemManager) return true;
  return access.grants.some(
    (g) =>
      g.scope === null &&
      ((ROLE_PERMISSIONS[g.role] as readonly RolePermission[] | undefined)?.includes(
        "site.settings",
      ) ??
        false),
  );
}

export function themeOperations(run: Runner): ThemeOperations {
  async function accessOf(
    tx: Queryable,
    who: { organizationId: OrganizationId; actor: string },
  ): Promise<{ ok: true; access: Access; userId: UserId } | Refusal> {
    const access = await readAccess(tx, who.organizationId, who.actor);
    if (!access.ok) return access;
    return { ok: true, access: access.value, userId: access.userId };
  }

  /** The site, if it is the organization's and the person may manage it. */
  async function managedSite(
    tx: Queryable,
    org: OrganizationId,
    access: Access,
    siteId: unknown,
  ): Promise<{ ok: true; siteId: SiteId } | Refusal> {
    if (!isSiteId(siteId) || !(await siteOfOrganization(tx, org, siteId))) return UNKNOWN_SITE();
    // One the person can't manage answers like a missing one.
    if (!permits(access, "site.settings", { on: "site", siteId })) return UNKNOWN_SITE();
    return { ok: true, siteId };
  }

  /** The stored theme, checked again by core; undefined when core refuses it. */
  function checked(stored: unknown): Theme | undefined {
    const theme = validateTheme(stored);
    return theme.ok ? theme.value : undefined;
  }

  function view(
    theme: Theme,
    adjustments: ThemeAdjustments,
    version: number,
  ): { ok: true; value: SiteThemeView } | { ok: false; problems: readonly ContrastFinding[] } {
    const effective = effectiveTheme(theme, adjustments);
    const report = contrastReport(effective.colors);
    if (report.problems.length > 0) return { ok: false, problems: report.problems };
    return {
      ok: true,
      value: Object.freeze({
        themeKey: theme.key,
        adjustments,
        version,
        effective,
        warnings: report.warnings,
      }),
    };
  }

  return {
    listThemes(context) {
      return run("listThemes", context, async (tx, who) => {
        const may = await accessOf(tx, who);
        if (!may.ok) return may;
        if (!managesSomeSite(may.access)) return NOT_PERMITTED();
        const stored = await listThemes(tx);
        const themes: InstalledTheme[] = [];
        for (const row of stored) {
          // One core no longer accepts is left out rather than offered.
          const theme = checked(row.theme);
          if (theme !== undefined) {
            themes.push(
              Object.freeze({ theme, revision: row.revision, installedAt: row.installedAt }),
            );
          }
        }
        return { ok: true, value: Object.freeze(themes) };
      });
    },

    installTheme(context, input, options) {
      return run("installTheme", context, async (tx, who) => {
        const may = await accessOf(tx, who);
        if (!may.ok) return may;
        if (!permits(may.access, "system.plugins", { on: "organization" })) return NOT_PERMITTED();
        const expected = counter(own(options, "expectedRevision"));
        if (expected === undefined) return BAD_NUMBER("expectedRevision");
        const theme = validateTheme(input);
        if (!theme.ok) return { ok: false, issues: theme.issues };
        const report = contrastReport(theme.value.colors);
        if (expected > 0) {
          // A new version: every site using it, with its adjustments, must still pass.
          const stored = await readTheme(tx, theme.value.key, { lock: "update" });
          if (stored === undefined) return UNKNOWN_THEME();
          if (stored.revision !== expected) {
            return refusal(
              ["options", "expectedRevision"],
              "version_conflict",
              "The theme was installed again by someone else meanwhile. Read it again.",
            );
          }
          const failing: string[] = [];
          for (const site of await sitesUsingTheme(tx, theme.value.key)) {
            // Adjustments core no longer accepts count as none, as the site's
            // read shows them (its next save replaces them).
            const adjustments = validateThemeAdjustments(site.adjustments);
            const colors = effectiveTheme(
              theme.value,
              adjustments.ok ? adjustments.value : {},
            ).colors;
            if (contrastReport(colors).problems.length > 0) failing.push(site.siteId);
          }
          if (failing.length > 0) {
            return refusal(
              ["theme"],
              "sites_would_fail",
              `With this version, ${String(failing.length)} site${failing.length === 1 ? "" : "s"} using the theme would have colours too low in contrast with their own adjustments (${failing.slice(0, 20).join(", ")}${failing.length > 20 ? ", …" : ""}). Change those sites' adjustments first, or change the theme.`,
            );
          }
        }
        const written = await writeTheme(tx, theme.value, expected, may.userId);
        if (!written.ok) {
          // The same path as the check above, whichever found the conflict.
          return {
            ok: false,
            issues: written.issues.map((i) =>
              i.code === "version_conflict"
                ? issue(["options", "expectedRevision"], i.code, i.message)
                : i,
            ),
          };
        }
        return {
          ok: true,
          value: Object.freeze({
            theme: theme.value,
            revision: written.value.revision,
            warnings: report.warnings,
          }),
        };
      });
    },

    readSiteTheme(context, siteId) {
      return run("readSiteTheme", context, async (tx, who) => {
        const may = await accessOf(tx, who);
        if (!may.ok) return may;
        const site = await managedSite(tx, who.organizationId, may.access, siteId);
        if (!site.ok) return site;
        const stored = await readSiteTheme(tx, who.organizationId, site.siteId);
        if (stored === undefined) return { ok: true, value: null };
        const row = await readTheme(tx, stored.themeKey);
        const theme = row === undefined ? undefined : checked(row.theme);
        if (theme === undefined) return UNREADABLE();
        const read = validateThemeAdjustments(stored.adjustments);
        // Adjustments core no longer accepts are shown as none, with the
        // stored version, so the next save can replace them.
        const adjustments: { ok: true; value: ThemeAdjustments } = read.ok
          ? read
          : { ok: true, value: {} };
        const unreadable = read.ok ? {} : { unreadableAdjustments: true as const };
        const result = view(theme, adjustments.value, stored.version);
        // Stored settings that now fail (a check made stricter since) are shown
        // with their problems as warnings; the next save must fix them.
        if (!result.ok) {
          const effective = effectiveTheme(theme, adjustments.value);
          return {
            ok: true,
            value: Object.freeze({
              themeKey: theme.key,
              adjustments: adjustments.value,
              version: stored.version,
              effective,
              warnings: Object.freeze([...result.problems]),
              ...unreadable,
            }),
          };
        }
        return { ok: true, value: Object.freeze({ ...result.value, ...unreadable }) };
      });
    },

    saveSiteTheme(context, siteId, settings, options) {
      return run("saveSiteTheme", context, async (tx, who) => {
        const may = await accessOf(tx, who);
        if (!may.ok) return may;
        const site = await managedSite(tx, who.organizationId, may.access, siteId);
        if (!site.ok) return site;
        const expected = counter(own(options, "expectedVersion"));
        if (expected === undefined) return BAD_NUMBER("expectedVersion");
        if (!hasOnly(settings, ["themeKey", "adjustments"])) {
          return refusal(
            ["settings"],
            "invalid_request",
            "A site's theme settings are { themeKey, adjustments }.",
          );
        }
        const themeKey = own(settings, "themeKey");
        if (typeof themeKey !== "string") return UNKNOWN_THEME();
        const adjustments = validateThemeAdjustments(own(settings, "adjustments") ?? {});
        if (!adjustments.ok) {
          return {
            ok: false,
            issues: adjustments.issues.map((i) =>
              issue(["adjustments", ...i.path], i.code, i.message),
            ),
          };
        }
        // Shared with every other site's save of this theme; an install of a
        // new version waits for them, and they for it.
        const row = await readTheme(tx, themeKey, { lock: "share" });
        if (row === undefined) return UNKNOWN_THEME();
        const theme = checked(row.theme);
        if (theme === undefined) return UNREADABLE();
        const result = view(theme, adjustments.value, 0);
        if (!result.ok) return lowContrast(result.problems, ["adjustments", "colors"]);
        const written = await writeSiteTheme(
          tx,
          who.organizationId,
          site.siteId,
          { themeKey: theme.key, adjustments: adjustments.value },
          expected,
          may.userId,
        );
        if (!written.ok) {
          return {
            ok: false,
            issues: written.issues.map((i) => issue(["options", ...i.path], i.code, i.message)),
          };
        }
        return {
          ok: true,
          value: Object.freeze({ ...result.value, version: written.value.version }),
        };
      });
    },
  };
}
