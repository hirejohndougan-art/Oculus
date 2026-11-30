/**
 * Installed themes and each site's theme settings (T-079a, D-135; migration
 * 0079). Reads return the stored JSON as it is; the service checks it again
 * with core (`validateTheme`, `validateThemeAdjustments`) before using it.
 *
 * Nothing here decides who may do what or checks a theme's contrast: the
 * service does both, under `lockTheme`, so an update of a theme and a site's
 * adjustment of it never pass their checks apart and fail together.
 */
import {
  isOrganizationId,
  isSiteId,
  issue,
  type OrganizationId,
  type SiteId,
  type Theme,
  type ThemeAdjustments,
  type UserId,
  type Validated,
} from "@oculus/core";
import type { Queryable } from "./client.js";
import { sql } from "./sql.js";

/** A theme key's shape (as core's and the table's CHECK). */
const THEME_KEY = /^[a-z][a-z0-9-]{1,39}$/;

/** An installed theme: its JSON as stored, and the revision an update starts from. */
export interface StoredTheme {
  readonly key: string;
  readonly theme: unknown;
  readonly revision: number;
  readonly installedAt: string;
}

/** A site's theme settings as stored. */
export interface StoredSiteTheme {
  readonly themeKey: string;
  readonly adjustments: unknown;
  readonly version: number;
}

/** Every installed theme, by key. */
export async function listThemes(db: Queryable): Promise<readonly StoredTheme[]> {
  const rows = await db.rows<{ key: string; theme: unknown; revision: number; at: string }>(sql`
    SELECT key, theme, revision, to_char(installed_at AT TIME ZONE 'UTC',
                                         'YYYY-MM-DD"T"HH24:MI:SS"Z"') AS at
    FROM public.themes ORDER BY key LIMIT 1000`);
  return Object.freeze(
    rows.map((r) =>
      Object.freeze({ key: r.key, theme: r.theme, revision: r.revision, installedAt: r.at }),
    ),
  );
}

/**
 * The installed theme `key`, or `undefined`. `lock`: `share` while a site
 * chooses or adjusts it, `update` while it is installed again, so the two
 * wait for each other.
 */
export async function readTheme(
  db: Queryable,
  key: string,
  options: { readonly lock?: "share" | "update" } = {},
): Promise<StoredTheme | undefined> {
  if (!THEME_KEY.test(key)) return undefined;
  const query =
    options.lock === "update"
      ? sql`SELECT key, theme, revision,
                   to_char(installed_at AT TIME ZONE 'UTC', 'YYYY-MM-DD"T"HH24:MI:SS"Z"') AS at
            FROM public.themes WHERE key = ${key} FOR UPDATE`
      : options.lock === "share"
        ? sql`SELECT key, theme, revision,
                     to_char(installed_at AT TIME ZONE 'UTC', 'YYYY-MM-DD"T"HH24:MI:SS"Z"') AS at
              FROM public.themes WHERE key = ${key} FOR SHARE`
        : sql`SELECT key, theme, revision,
                     to_char(installed_at AT TIME ZONE 'UTC', 'YYYY-MM-DD"T"HH24:MI:SS"Z"') AS at
              FROM public.themes WHERE key = ${key}`;
  const [row] = await db.rows<{ key: string; theme: unknown; revision: number; at: string }>(query);
  return row === undefined
    ? undefined
    : Object.freeze({
        key: row.key,
        theme: row.theme,
        revision: row.revision,
        installedAt: row.at,
      });
}

function conflict(path: string, message: string): Validated<never> {
  return { ok: false, issues: [issue([path], "version_conflict", message)] };
}

/**
 * Installs `theme` (already checked by the caller), as a new key when
 * `expectedRevision` is 0, or as the next revision of the installed one
 * still at `expectedRevision`; `version_conflict` otherwise. Returns the
 * revision stored.
 */
export async function writeTheme(
  db: Queryable,
  theme: Theme,
  expectedRevision: number,
  installedBy: UserId,
): Promise<Validated<{ readonly revision: number }>> {
  const json = JSON.stringify(theme);
  const [row] =
    expectedRevision === 0
      ? await db.rows<{ revision: number }>(sql`
          INSERT INTO public.themes (key, revision, theme, installed_by)
          VALUES (${theme.key}, 1, ${json}::jsonb, ${installedBy}::uuid)
          ON CONFLICT (key) DO NOTHING
          RETURNING revision`)
      : await db.rows<{ revision: number }>(sql`
          UPDATE public.themes
          SET theme = ${json}::jsonb, revision = revision + 1,
              installed_by = ${installedBy}::uuid, installed_at = now()
          WHERE key = ${theme.key} AND revision = ${expectedRevision}
          RETURNING revision`);
  if (row === undefined) {
    return conflict(
      "expectedRevision",
      expectedRevision === 0
        ? "A theme with this key is installed already. Install it as an update of that one."
        : "The theme was installed again by someone else meanwhile. Read it again.",
    );
  }
  return { ok: true, value: Object.freeze({ revision: row.revision }) };
}

/** The sites (of any organization) that chose theme `key`, with their adjustments. */
export async function sitesUsingTheme(
  db: Queryable,
  key: string,
): Promise<
  readonly {
    readonly organizationId: OrganizationId;
    readonly siteId: SiteId;
    readonly adjustments: unknown;
  }[]
> {
  if (!THEME_KEY.test(key)) return [];
  const rows = await db.rows<{ org: string; site: string; adjustments: unknown }>(sql`
    SELECT organization_id::text AS org, site_id::text AS site, adjustments
    FROM public.site_themes WHERE theme_key = ${key}
    ORDER BY organization_id, site_id`);
  return Object.freeze(
    rows.map((r) =>
      Object.freeze({
        organizationId: r.org as OrganizationId,
        siteId: r.site as SiteId,
        adjustments: r.adjustments,
      }),
    ),
  );
}

/** Whether `siteId` is one of the organization's sites. */
export async function siteOfOrganization(
  db: Queryable,
  organizationId: OrganizationId,
  siteId: string,
): Promise<boolean> {
  if (!isOrganizationId(organizationId) || !isSiteId(siteId)) return false;
  const rows = await db.rows<{ one: number }>(sql`
    SELECT 1 AS one FROM public.sites
    WHERE organization_id = ${organizationId}::uuid AND id = ${siteId}::uuid`);
  return rows.length > 0;
}

/** The site's theme settings, or `undefined` while it hasn't chosen a theme. `lock`: FOR UPDATE. */
export async function readSiteTheme(
  db: Queryable,
  organizationId: OrganizationId,
  siteId: SiteId,
  options: { readonly lock?: boolean } = {},
): Promise<StoredSiteTheme | undefined> {
  if (!isOrganizationId(organizationId) || !isSiteId(siteId)) return undefined;
  const query =
    options.lock === true
      ? sql`SELECT theme_key, adjustments, version FROM public.site_themes
            WHERE organization_id = ${organizationId}::uuid AND site_id = ${siteId}::uuid
            FOR UPDATE`
      : sql`SELECT theme_key, adjustments, version FROM public.site_themes
            WHERE organization_id = ${organizationId}::uuid AND site_id = ${siteId}::uuid`;
  const [row] = await db.rows<{ theme_key: string; adjustments: unknown; version: number }>(query);
  return row === undefined
    ? undefined
    : Object.freeze({
        themeKey: row.theme_key,
        adjustments: row.adjustments,
        version: row.version,
      });
}

/**
 * Stores the site's chosen theme and adjustments (already checked by the
 * caller), if the stored settings are still at `expectedVersion` (0: none
 * yet); `version_conflict` otherwise. Returns the new version.
 */
export async function writeSiteTheme(
  db: Queryable,
  organizationId: OrganizationId,
  siteId: SiteId,
  settings: { readonly themeKey: string; readonly adjustments: ThemeAdjustments },
  expectedVersion: number,
  changedBy: UserId,
): Promise<Validated<{ readonly version: number }>> {
  const json = JSON.stringify(settings.adjustments);
  const [row] =
    expectedVersion === 0
      ? await db.rows<{ version: number }>(sql`
          INSERT INTO public.site_themes
            (organization_id, site_id, theme_key, adjustments, version, changed_by)
          VALUES (${organizationId}::uuid, ${siteId}::uuid, ${settings.themeKey},
                  ${json}::jsonb, 1, ${changedBy}::uuid)
          ON CONFLICT (organization_id, site_id) DO NOTHING
          RETURNING version`)
      : await db.rows<{ version: number }>(sql`
          UPDATE public.site_themes
          SET theme_key = ${settings.themeKey}, adjustments = ${json}::jsonb,
              version = version + 1, changed_by = ${changedBy}::uuid, changed_at = now()
          WHERE organization_id = ${organizationId}::uuid AND site_id = ${siteId}::uuid
            AND version = ${expectedVersion}
          RETURNING version`);
  if (row === undefined) {
    return conflict(
      "expectedVersion",
      expectedVersion === 0
        ? "This site has chosen a theme already; read its settings and change those."
        : "The site's theme settings were changed by someone else meanwhile. Read them again.",
    );
  }
  return { ok: true, value: Object.freeze({ version: row.version }) };
}
