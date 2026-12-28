/**
 * A site's own media (T-088e1, D-171; migration 0232): images for its pages,
 * such as banners, kept apart from the catalog's files.
 *
 * Each is a plain raster image (PNG, JPEG, WebP) stored as the
 * organization's content-addressed copy (M-002, D-086), with its size read
 * from its header and a required text description (D-027), as the logo
 * (site-logos.ts). Its copy is counted, scanned and purged with every other
 * file through the content views 0232 rebuilds. Every query names one
 * organization (D-019).
 */
import {
  isOrganizationId,
  isRecordId,
  isSha256Hex,
  isSiteId,
  type OrganizationId,
  type SiteId,
} from "@oculus/core";
import type { PictureCitation } from "@oculus/core/picture-citation";
import type { Queryable } from "./client.js";
import { isActorId } from "./record-versions.js";
import { isLogoDescription } from "./site-logos.js";
import { sql } from "./sql.js";

/** What the writer may do to the tables (D-067's allowlist). */
export const SITE_MEDIA_TABLE_PRIVILEGES: Readonly<Record<string, readonly string[]>> =
  Object.freeze({
    // Added (INSERT), described again (UPDATE), removed (DELETE).
    site_media: Object.freeze(["INSERT", "UPDATE", "DELETE"]),
    // Every placing, adding and removal, append-only.
    site_media_events: Object.freeze(["INSERT"]),
  });

/** Site media's limits (0232's checks; the count is the service's). */
export const SITE_MEDIA_MAX_BYTES = 5 * 1024 * 1024;
export const SITE_MEDIA_MAX_SIDE = 8000;
export const SITE_MEDIA_MAX_PER_SITE = 1000;
export const SITE_MEDIA_TYPES: ReadonlySet<string> = new Set([
  "image/png",
  "image/jpeg",
  "image/webp",
]);

/** A description as 0232 keeps it (the logo's rule): 1 to 250 code points, one line, not only spaces. */
export const isSiteMediaDescription = isLogoDescription;

export interface SiteMedia {
  readonly id: string;
  readonly siteId: SiteId;
  readonly sha256: string;
  readonly size: number;
  readonly mediaType: string;
  readonly width: number;
  readonly height: number;
  readonly description: string;
  /** Where it came from (1425): what is known of it, and whether it may be shown. */
  readonly citation: PictureCitation;
  /** The folder it is in (1430), or null. */
  readonly folderId: string | null;
  readonly setBy: string;
  readonly setAt: string;
  readonly version: number;
}

interface MediaRow {
  id: string;
  site_id: string;
  sha256: string;
  size: number;
  media_type: string;
  width: number;
  height: number;
  description: string;
  citation: PictureCitation;
  folder_id: string | null;
  set_by: string;
  set_at: string;
  version: number;
}

function fromRow(row: MediaRow): SiteMedia {
  if (!isSiteId(row.site_id) || !isSha256Hex(row.sha256)) {
    throw new Error("A site media row doesn't read as one.");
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
    citation: Object.freeze(row.citation),
    folderId: row.folder_id,
    setBy: row.set_by,
    setAt: row.set_at,
    version: row.version,
  });
}

function check(organizationId: unknown, siteId: unknown): void {
  if (!isOrganizationId(organizationId)) throw new TypeError("Not an organization ID.");
  if (!isSiteId(siteId)) throw new TypeError("Not a site ID.");
}

const COLUMNS = sql`m.id::text AS id, m.site_id::text AS site_id, m.sha256,
  m.byte_size::float8 AS size, m.media_type, m.width, m.height, m.description,
  jsonb_strip_nulls(jsonb_build_object('title', m.title, 'creator', m.creator, 'date', m.made,
    'holder', m.holder, 'url', m.source_url, 'credit', m.credit_line,
    'permission', m.permission)) AS citation, m.folder_id::text AS folder_id, m.set_by,
  to_char(m.set_at AT TIME ZONE 'UTC', 'YYYY-MM-DD"T"HH24:MI:SS.MS"Z"') AS set_at, m.version`;

/** The site's media, newest first, at most `SITE_MEDIA_MAX_PER_SITE`. */
export async function listSiteMedia(
  db: Queryable,
  organizationId: OrganizationId,
  siteId: SiteId,
): Promise<readonly SiteMedia[]> {
  check(organizationId, siteId);
  const rows = await db.rows<MediaRow>(sql`
    SELECT ${COLUMNS} FROM public.site_media m
    WHERE m.organization_id = ${organizationId}::uuid AND m.site_id = ${siteId}::uuid
    ORDER BY m.set_at DESC, m.id
    LIMIT ${SITE_MEDIA_MAX_PER_SITE}::integer`);
  return Object.freeze(rows.map(fromRow));
}

/** How many images the site holds. */
export async function countSiteMedia(
  db: Queryable,
  organizationId: OrganizationId,
  siteId: SiteId,
): Promise<number> {
  check(organizationId, siteId);
  const [row] = await db.rows<{ n: number }>(sql`
    SELECT count(*)::integer AS n FROM public.site_media
    WHERE organization_id = ${organizationId}::uuid AND site_id = ${siteId}::uuid`);
  return row?.n ?? 0;
}

/** One of the site's media by ID (`lock`: the row, for a change in this transaction). */
export async function readSiteMedia(
  db: Queryable,
  organizationId: OrganizationId,
  siteId: SiteId,
  id: string,
  options: { readonly lock?: boolean } = {},
): Promise<SiteMedia | undefined> {
  check(organizationId, siteId);
  if (!isRecordId(id)) return undefined;
  const rows = await db.rows<MediaRow>(sql`
    SELECT ${COLUMNS} FROM public.site_media m
    WHERE m.organization_id = ${organizationId}::uuid AND m.site_id = ${siteId}::uuid
      AND m.id = ${id}::uuid
    ${options.lock === true ? sql`FOR UPDATE` : sql``}`);
  const row = rows[0];
  return row === undefined ? undefined : fromRow(row);
}

/** Adds an image to the site's media. */
export async function insertSiteMedia(
  tx: Queryable,
  media: {
    readonly organizationId: OrganizationId;
    readonly siteId: SiteId;
    readonly id: string;
    readonly sha256: string;
    readonly size: number;
    readonly mediaType: string;
    readonly width: number;
    readonly height: number;
    readonly description: string;
    readonly citation?: PictureCitation;
    readonly setBy: string;
  },
): Promise<SiteMedia> {
  check(media.organizationId, media.siteId);
  if (!isRecordId(media.id) || !isSha256Hex(media.sha256)) throw new TypeError("Not site media.");
  if (!isActorId(media.setBy) || !media.setBy.startsWith("user:")) {
    throw new TypeError("Not a person.");
  }
  if (!isSiteMediaDescription(media.description)) throw new TypeError("Not a description.");
  const c = media.citation ?? {};
  await tx.execute(sql`
    INSERT INTO public.site_media (organization_id, site_id, id, sha256, byte_size, media_type,
      width, height, description, set_by, title, creator, made, holder, source_url, credit_line,
      permission)
    VALUES (${media.organizationId}::uuid, ${media.siteId}::uuid, ${media.id}::uuid,
      ${media.sha256}, ${media.size}::bigint, ${media.mediaType}, ${media.width}::integer,
      ${media.height}::integer, ${media.description}, ${media.setBy}, ${c.title ?? null},
      ${c.creator ?? null}, ${c.date ?? null}, ${c.holder ?? null}, ${c.url ?? null},
      ${c.credit ?? null}, ${c.permission ?? null})`);
  const stored = await readSiteMedia(tx, media.organizationId, media.siteId, media.id);
  if (stored === undefined) throw new Error("The image wasn't stored.");
  return stored;
}

/** Changes an image's description (its next version); `undefined` when there is no such image. */
export async function updateSiteMediaDescription(
  tx: Queryable,
  organizationId: OrganizationId,
  siteId: SiteId,
  id: string,
  description: string,
  setBy: string,
): Promise<SiteMedia | undefined> {
  check(organizationId, siteId);
  if (!isRecordId(id)) return undefined;
  if (!isSiteMediaDescription(description)) throw new TypeError("Not a description.");
  if (!isActorId(setBy) || !setBy.startsWith("user:")) throw new TypeError("Not a person.");
  const changed = await tx.execute(sql`
    UPDATE public.site_media SET description = ${description}, set_by = ${setBy},
      version = version + 1
    WHERE organization_id = ${organizationId}::uuid AND site_id = ${siteId}::uuid
      AND id = ${id}::uuid`);
  return changed === 0 ? undefined : readSiteMedia(tx, organizationId, siteId, id);
}

/** Changes where an image came from, whole, with its description (its next version). */
export async function updateSiteMediaCitation(
  tx: Queryable,
  organizationId: OrganizationId,
  siteId: SiteId,
  id: string,
  description: string,
  citation: PictureCitation,
  setBy: string,
): Promise<SiteMedia | undefined> {
  check(organizationId, siteId);
  if (!isRecordId(id)) return undefined;
  if (!isSiteMediaDescription(description)) throw new TypeError("Not a description.");
  if (!isActorId(setBy) || !setBy.startsWith("user:")) throw new TypeError("Not a person.");
  const c = citation;
  const changed = await tx.execute(sql`
    UPDATE public.site_media SET description = ${description}, title = ${c.title ?? null},
      creator = ${c.creator ?? null}, made = ${c.date ?? null}, holder = ${c.holder ?? null},
      source_url = ${c.url ?? null}, credit_line = ${c.credit ?? null},
      permission = ${c.permission ?? null}, set_by = ${setBy}, version = version + 1
    WHERE organization_id = ${organizationId}::uuid AND site_id = ${siteId}::uuid
      AND id = ${id}::uuid`);
  return changed === 0 ? undefined : readSiteMedia(tx, organizationId, siteId, id);
}

/** Puts another image in one's place, everywhere it is used (its next version; 1430). */
export async function replaceSiteMediaContent(
  tx: Queryable,
  organizationId: OrganizationId,
  siteId: SiteId,
  id: string,
  content: {
    readonly sha256: string;
    readonly size: number;
    readonly mediaType: string;
    readonly width: number;
    readonly height: number;
  },
  setBy: string,
): Promise<SiteMedia | undefined> {
  check(organizationId, siteId);
  if (!isRecordId(id)) return undefined;
  if (!isSha256Hex(content.sha256)) throw new TypeError("Not site media.");
  if (!isActorId(setBy) || !setBy.startsWith("user:")) throw new TypeError("Not a person.");
  const changed = await tx.execute(sql`
    UPDATE public.site_media SET sha256 = ${content.sha256}, byte_size = ${content.size}::bigint,
      media_type = ${content.mediaType}, width = ${content.width}::integer,
      height = ${content.height}::integer, set_by = ${setBy}, version = version + 1
    WHERE organization_id = ${organizationId}::uuid AND site_id = ${siteId}::uuid
      AND id = ${id}::uuid`);
  return changed === 0 ? undefined : readSiteMedia(tx, organizationId, siteId, id);
}

/** Removes an image (its copy stays until the purge); `false` when there was none. */
export async function deleteSiteMedia(
  tx: Queryable,
  organizationId: OrganizationId,
  siteId: SiteId,
  id: string,
): Promise<boolean> {
  check(organizationId, siteId);
  if (!isRecordId(id)) return false;
  const deleted = await tx.execute(sql`
    DELETE FROM public.site_media
    WHERE organization_id = ${organizationId}::uuid AND site_id = ${siteId}::uuid
      AND id = ${id}::uuid`);
  return deleted > 0;
}

/** Logs a media copy placed, added or removed (as site_logo_events, 0081). */
export async function insertSiteMediaEvent(
  tx: Queryable,
  organizationId: OrganizationId,
  kind: "placing" | "attached" | "removed",
  media: {
    readonly id: string;
    readonly siteId: SiteId;
    readonly sha256: string;
    readonly size: number;
  },
  actor: string,
  copyMtimeNs?: bigint,
  touchFailed = false,
): Promise<void> {
  check(organizationId, media.siteId);
  if (!["placing", "attached", "removed"].includes(kind)) throw new TypeError("Not an event kind.");
  if (!isActorId(actor)) throw new TypeError("Not an actor.");
  if (!isRecordId(media.id) || !isSha256Hex(media.sha256)) throw new TypeError("Not site media.");
  if (copyMtimeNs !== undefined && (kind !== "removed" || copyMtimeNs < 0n)) {
    throw new TypeError("Only a removal keeps the copy's time.");
  }
  const mtime = copyMtimeNs === undefined ? null : copyMtimeNs.toString();
  await tx.execute(sql`
    INSERT INTO public.site_media_events (organization_id, id, kind, media_id, site_id, sha256,
      byte_size, actor, copy_mtime_ns, touch_failed)
    VALUES (${organizationId}::uuid, gen_random_uuid(), ${kind}, ${media.id}::uuid,
      ${media.siteId}::uuid, ${media.sha256}, ${media.size}::bigint, ${actor}, ${mtime}::bigint,
      ${touchFailed}::boolean)`);
}

/** Which of `ids` are not images of the site's media (to refuse a page block naming one). */
export async function mediaNotOnSite(
  db: Queryable,
  organizationId: OrganizationId,
  siteId: SiteId,
  ids: readonly string[],
): Promise<readonly string[]> {
  check(organizationId, siteId);
  const valid = ids.filter((id) => isRecordId(id));
  if (valid.length === 0) return [...ids];
  const rows = await db.rows<{ id: string }>(sql`
    SELECT id::text AS id FROM public.site_media
    WHERE organization_id = ${organizationId}::uuid AND site_id = ${siteId}::uuid
      AND id = ANY (${valid}::uuid[])`);
  const found = new Set(rows.map((r) => r.id));
  return ids.filter((id) => !found.has(id));
}
