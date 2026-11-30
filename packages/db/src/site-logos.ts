/**
 * A site's logo (T-079c, D-138; migration 0081).
 *
 * One per site: a plain raster image (PNG, JPEG, WebP) stored as the
 * organization's content-addressed copy (M-002, D-086), with its size read
 * from its header and a required text description (D-027). Its copy is
 * counted, scanned and purged with every other file through 0075's views
 * (0081 adds logos to them). Every query names one organization (D-019).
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
  });

/** The logo's limits (0081's checks). */
export const LOGO_MAX_BYTES = 2 * 1024 * 1024;
export const LOGO_MAX_SIDE = 4000;
export const LOGO_DESCRIPTION_MAX = 250;
export const LOGO_TYPES: ReadonlySet<string> = new Set(["image/png", "image/jpeg", "image/webp"]);

/** A description as 0081 keeps it: 1 to 250 code points, no control characters, not only spaces. */
export function isLogoDescription(value: unknown): value is string {
  return (
    typeof value === "string" &&
    value.trim() !== "" &&
    value.replace(/[\uD800-\uDBFF][\uDC00-\uDFFF]/g, "_").length <= LOGO_DESCRIPTION_MAX &&
    // eslint-disable-next-line no-control-regex
    !/[\u0000-\u001f\u007f-\u009f]/u.test(value)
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

/** Sets the site's logo (the site has none: the caller deleted the old one first). */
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
  },
): Promise<SiteLogo> {
  check(logo.organizationId, logo.siteId);
  if (!isRecordId(logo.id) || !isSha256Hex(logo.sha256)) throw new TypeError("Not a logo.");
  if (!isActorId(logo.setBy) || !logo.setBy.startsWith("user:")) {
    throw new TypeError("Not a person.");
  }
  if (!isLogoDescription(logo.description)) throw new TypeError("Not a logo description.");
  await tx.execute(sql`
    INSERT INTO public.site_logos (organization_id, site_id, id, sha256, byte_size, media_type,
      width, height, description, set_by)
    VALUES (${logo.organizationId}::uuid, ${logo.siteId}::uuid, ${logo.id}::uuid, ${logo.sha256},
      ${logo.size}::bigint, ${logo.mediaType}, ${logo.width}::integer, ${logo.height}::integer,
      ${logo.description}, ${logo.setBy})`);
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
  await tx.execute(sql`
    INSERT INTO public.site_logo_events (organization_id, id, kind, logo_id, site_id, sha256,
      byte_size, actor, copy_mtime_ns, touch_failed)
    VALUES (${organizationId}::uuid, gen_random_uuid(), ${kind}, ${logo.id}::uuid,
      ${logo.siteId}::uuid, ${logo.sha256}, ${logo.size}::bigint, ${actor}, ${mtime}::bigint,
      ${touchFailed}::boolean)`);
}
