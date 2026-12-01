/**
 * A site's logo (T-079c, D-138; migration 0137).
 *
 * One per site: a plain raster image (PNG, JPEG, WebP) stored as the
 * organization's content-addressed copy (M-002, D-086), with its size read
 * from its header and a required text description (D-027). Its copy is
 * counted, scanned and purged with every other file through 0133's views
 * (0137 adds logos to them). Every query names one organization (D-019).
 */
import {
  isOrganizationId,
  isRecordId,
  isSha256Hex,
  isSiteId,
  type OrganizationId,
  type SiteId,
} from "@oculus/core";
import type { Queryable } from "./client.js";
import { isActorId } from "./record-versions.js";
import { sql } from "./sql.js";

/** What the writer may do to the tables (D-067's allowlist). */
export const SITE_LOGO_TABLE_PRIVILEGES: Readonly<Record<string, readonly string[]>> =
  Object.freeze({
    // Set (INSERT), its description changed (UPDATE), replaced or taken off (DELETE).
    site_logos: Object.freeze(["INSERT", "UPDATE", "DELETE"]),
    // Every placing, setting and removal, append-only.
    site_logo_events: Object.freeze(["INSERT"]),
    // Each description a logo has had (S-108, 0243): written by site_logos' trigger, append-only.
    site_logo_descriptions: Object.freeze(["INSERT"]),
  });

/** The logo's limits (0137's checks). */
export const LOGO_MAX_BYTES = 2 * 1024 * 1024;
export const LOGO_MAX_SIDE = 4000;
export const LOGO_DESCRIPTION_MAX = 250;
export const LOGO_TYPES: ReadonlySet<string> = new Set(["image/png", "image/jpeg", "image/webp"]);

/**
 * Controls, format characters (the bidirectional and zero-width ones, soft
 * hyphen, BOM), lone surrogates and the line and paragraph separators: as
 * core's file names refuse (the description becomes public alternative text).
 */
const UNSAFE_DESCRIPTION_CHARACTER = /[\p{Cc}\p{Cf}\p{Cs}\u2028\u2029]/u;

/** A description as 0137 keeps it: 1 to 250 code points on one line, none of them unsafe, not only spaces. */
export function isLogoDescription(value: unknown): value is string {
  return (
    typeof value === "string" &&
    value.trim() !== "" &&
    Array.from(value).length <= LOGO_DESCRIPTION_MAX &&
    !UNSAFE_DESCRIPTION_CHARACTER.test(value)
  );
}

export interface SiteLogo {
  readonly id: string;
  readonly siteId: SiteId;
  readonly sha256: string;
  readonly size: number;
  readonly mediaType: string;
  readonly width: number;
  readonly height: number;
  readonly description: string;
  readonly setBy: string;
  readonly setAt: string;
  readonly version: number;
}

interface LogoRow {
  id: string;
  site_id: string;
  sha256: string;
  size: number;
  media_type: string;
  width: number;
  height: number;
  description: string;
  set_by: string;
  set_at: string;
  version: number;
}

function fromRow(row: LogoRow): SiteLogo {
  if (!isSiteId(row.site_id) || !isSha256Hex(row.sha256)) {
    throw new Error("A site logo row doesn't read as one.");
  }
  return Object.freeze({
    id: row.id,
    siteId: row.site_id,
    sha256: row.sha256,
    size: row.size,
    mediaType: row.media_type,
    width: row.width,
    height: row.height,
    description: row.description,
    setBy: row.set_by,
    setAt: row.set_at,
    version: row.version,
  });
}

function check(organizationId: unknown, siteId: unknown): void {
  if (!isOrganizationId(organizationId)) throw new TypeError("Not an organization ID.");
  if (!isSiteId(siteId)) throw new TypeError("Not a site ID.");
}

/** The site's logo, if it has one (`lock`: the row, for a change in this transaction). */
export async function readSiteLogo(
  db: Queryable,
  organizationId: OrganizationId,
  siteId: SiteId,
  options: { readonly lock?: boolean } = {},
): Promise<SiteLogo | undefined> {
  check(organizationId, siteId);
  const rows = await db.rows<LogoRow>(sql`
    SELECT l.id::text AS id, l.site_id::text AS site_id, l.sha256, l.byte_size::float8 AS size,
      l.media_type, l.width, l.height, l.description, l.set_by,
      to_char(l.set_at AT TIME ZONE 'UTC', 'YYYY-MM-DD"T"HH24:MI:SS.MS"Z"') AS set_at, l.version
    FROM public.site_logos l
    WHERE l.organization_id = ${organizationId}::uuid AND l.site_id = ${siteId}::uuid
    ${options.lock === true ? sql`FOR UPDATE` : sql``}`);
  const row = rows[0];
  return row === undefined ? undefined : fromRow(row);
}

/**
 * The version a new logo of the site starts at: above every version its
 * removed logos reached (0137's `site_logos_first_version`), so a version
 * read from one image never matches another's. Call it after the old
 * logo's removal is logged.
 */
export async function nextSiteLogoVersion(
  tx: Queryable,
  organizationId: OrganizationId,
  siteId: SiteId,
): Promise<number> {
  check(organizationId, siteId);
  const rows = await tx.rows<{ next: number }>(sql`
    SELECT COALESCE(max(e.logo_version), 0) + 1 AS next
    FROM public.site_logo_events e
    WHERE e.organization_id = ${organizationId}::uuid AND e.site_id = ${siteId}::uuid
      AND e.kind = 'removed'`);
  return rows[0]?.next ?? 1;
}

/** Sets the site's logo (the site has none: the caller deleted the old one first, and logged it). */
export async function insertSiteLogo(
  tx: Queryable,
  logo: {
    readonly organizationId: OrganizationId;
    readonly siteId: SiteId;
    readonly id: string;
    readonly sha256: string;
    readonly size: number;
    readonly mediaType: string;
    readonly width: number;
    readonly height: number;
    readonly description: string;
    readonly setBy: string;
    /** From `nextSiteLogoVersion`. */
    readonly version: number;
  },
): Promise<SiteLogo> {
  check(logo.organizationId, logo.siteId);
  if (!isRecordId(logo.id) || !isSha256Hex(logo.sha256)) throw new TypeError("Not a logo.");
  if (!isActorId(logo.setBy) || !logo.setBy.startsWith("user:")) {
    throw new TypeError("Not a person.");
  }
  if (!isLogoDescription(logo.description)) throw new TypeError("Not a logo description.");
  if (!Number.isSafeInteger(logo.version) || logo.version < 1) {
    throw new TypeError("Not a logo version.");
  }
  await tx.execute(sql`
    INSERT INTO public.site_logos (organization_id, site_id, id, sha256, byte_size, media_type,
      width, height, description, set_by, version)
    VALUES (${logo.organizationId}::uuid, ${logo.siteId}::uuid, ${logo.id}::uuid, ${logo.sha256},
      ${logo.size}::bigint, ${logo.mediaType}, ${logo.width}::integer, ${logo.height}::integer,
      ${logo.description}, ${logo.setBy}, ${logo.version}::integer)`);
  const stored = await readSiteLogo(tx, logo.organizationId, logo.siteId);
  if (stored === undefined) throw new Error("The logo wasn't stored.");
  return stored;
}

/** Changes the logo's description (its next version); `undefined` when it has no logo. */
export async function updateSiteLogoDescription(
  tx: Queryable,
  organizationId: OrganizationId,
  siteId: SiteId,
  description: string,
  setBy: string,
): Promise<SiteLogo | undefined> {
  check(organizationId, siteId);
  if (!isLogoDescription(description)) throw new TypeError("Not a logo description.");
  if (!isActorId(setBy) || !setBy.startsWith("user:")) throw new TypeError("Not a person.");
  const changed = await tx.execute(sql`
    UPDATE public.site_logos SET description = ${description}, set_by = ${setBy},
      version = version + 1
    WHERE organization_id = ${organizationId}::uuid AND site_id = ${siteId}::uuid`);
  return changed === 0 ? undefined : readSiteLogo(tx, organizationId, siteId);
}

/** Takes the site's logo off (its copy stays until the purge); `false` when it had none. */
export async function deleteSiteLogo(
  tx: Queryable,
  organizationId: OrganizationId,
  siteId: SiteId,
): Promise<boolean> {
  check(organizationId, siteId);
  const deleted = await tx.execute(sql`
    DELETE FROM public.site_logos
    WHERE organization_id = ${organizationId}::uuid AND site_id = ${siteId}::uuid`);
  return deleted > 0;
}

/** Logs a logo's copy placed, set or taken off (as stored_file_events, 0039 and 0049). */
export async function insertSiteLogoEvent(
  tx: Queryable,
  organizationId: OrganizationId,
  kind: "placing" | "attached" | "removed",
  logo: {
    readonly id: string;
    readonly siteId: SiteId;
    readonly sha256: string;
    readonly size: number;
    /** A removal keeps the version the logo had reached. */
    readonly version?: number;
  },
  actor: string,
  copyMtimeNs?: bigint,
  touchFailed = false,
): Promise<void> {
  check(organizationId, logo.siteId);
  if (!["placing", "attached", "removed"].includes(kind)) throw new TypeError("Not an event kind.");
  if (!isActorId(actor)) throw new TypeError("Not an actor.");
  if (!isRecordId(logo.id) || !isSha256Hex(logo.sha256)) throw new TypeError("Not a logo.");
  if (copyMtimeNs !== undefined && (kind !== "removed" || copyMtimeNs < 0n)) {
    throw new TypeError("Only a removal keeps the copy's time.");
  }
  const mtime = copyMtimeNs === undefined ? null : copyMtimeNs.toString();
  if (kind === "removed" && (logo.version === undefined || logo.version < 1)) {
    throw new TypeError("A removal keeps the logo's version.");
  }
  const version = kind === "removed" ? (logo.version ?? null) : null;
  await tx.execute(sql`
    INSERT INTO public.site_logo_events (organization_id, id, kind, logo_id, site_id, sha256,
      byte_size, actor, copy_mtime_ns, touch_failed, logo_version)
    VALUES (${organizationId}::uuid, gen_random_uuid(), ${kind}, ${logo.id}::uuid,
      ${logo.siteId}::uuid, ${logo.sha256}, ${logo.size}::bigint, ${actor}, ${mtime}::bigint,
      ${touchFailed}::boolean, ${version}::integer)`);
}

/** One description a site's logo has had (S-108, 0243), newest first in `listSiteLogoDescriptions`. */
export interface SiteLogoDescription {
  readonly logoId: string;
  readonly version: number;
  readonly description: string;
  readonly actor: string;
  readonly at: string;
}

/** The most descriptions one read returns. */
export const MAX_LOGO_DESCRIPTIONS = 200;

/**
 * The descriptions the site's logos have had, newest first (at most
 * `MAX_LOGO_DESCRIPTIONS`): one for each logo set and each change of its
 * words, replaced and removed logos included.
 */
export async function listSiteLogoDescriptions(
  db: Queryable,
  organizationId: OrganizationId,
  siteId: SiteId,
): Promise<readonly SiteLogoDescription[]> {
  check(organizationId, siteId);
  const rows = await db.rows<{
    logo_id: string;
    version: number;
    description: string;
    actor: string;
    at: string;
  }>(sql`
    SELECT d.logo_id::text AS logo_id, d.version, d.description, d.actor,
      to_char(d.occurred_at AT TIME ZONE 'UTC', 'YYYY-MM-DD"T"HH24:MI:SS.MS"Z"') AS at
    FROM public.site_logo_descriptions d
    WHERE d.organization_id = ${organizationId}::uuid AND d.site_id = ${siteId}::uuid
    ORDER BY d.version DESC
    LIMIT ${MAX_LOGO_DESCRIPTIONS}::integer`);
  return Object.freeze(
    rows.map((row) =>
      Object.freeze({
        logoId: row.logo_id,
        version: row.version,
        description: row.description,
        actor: row.actor,
        at: row.at,
      }),
    ),
  );
}
