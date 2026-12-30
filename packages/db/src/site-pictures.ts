/**
 * What the media browser keeps and asks (S-2810, migration 1430): a site's
 * folders, the archive's pictures kept beside the site's own, and everywhere
 * on the site a picture is used. Loaded on demand (S-188's start-up budget).
 * Nothing here decides who may ask: the service does.
 */
import { isRecordId, type OrganizationId, type SiteId } from "@oculus/core";
import type { Queryable } from "./client.js";
import { sql } from "./sql.js";

export interface MediaFolder {
  readonly id: string;
  readonly name: string;
}

/** The most folders a site has. */
export const MAX_MEDIA_FOLDERS = 100;
/** The most of the archive's pictures the browser lists. */
export const MAX_ARCHIVE_PICTURES = 1000;

/** The site's folders by name; `lock`: held until this transaction ends, for a change of them. */
export async function listMediaFolders(
  db: Queryable,
  org: OrganizationId,
  site: SiteId,
  lock = false,
): Promise<readonly MediaFolder[]> {
  if (lock) {
    await db.rows(sql`
      SELECT pg_advisory_xact_lock(hashtextextended('site_media_folders:' || ${site}::text, 0))`);
  }
  return db.rows<MediaFolder & Record<string, unknown>>(sql`
    SELECT id::text AS id, name FROM public.site_media_folders
    WHERE organization_id = ${org}::uuid AND site_id = ${site}::uuid
    ORDER BY lower(name), id`);
}

export async function insertMediaFolder(
  tx: Queryable,
  org: OrganizationId,
  site: SiteId,
  folder: MediaFolder,
): Promise<void> {
  await tx.execute(sql`
    INSERT INTO public.site_media_folders (organization_id, site_id, id, name)
    VALUES (${org}::uuid, ${site}::uuid, ${folder.id}::uuid, ${folder.name})`);
}

export async function renameMediaFolder(
  tx: Queryable,
  org: OrganizationId,
  site: SiteId,
  folder: MediaFolder,
): Promise<boolean> {
  return (
    (await tx.execute(sql`
      UPDATE public.site_media_folders SET name = ${folder.name}
      WHERE organization_id = ${org}::uuid AND site_id = ${site}::uuid
        AND id = ${folder.id}::uuid`)) > 0
  );
}

/** Takes a folder away; what was in it is in none. */
export async function deleteMediaFolder(
  tx: Queryable,
  org: OrganizationId,
  site: SiteId,
  id: string,
  setBy: string,
): Promise<boolean> {
  await tx.execute(sql`
    UPDATE public.site_media SET folder_id = NULL, set_by = ${setBy}, version = version + 1
    WHERE organization_id = ${org}::uuid AND site_id = ${site}::uuid AND folder_id = ${id}::uuid`);
  await tx.execute(sql`
    UPDATE public.site_archive_pictures SET folder_id = NULL
    WHERE organization_id = ${org}::uuid AND site_id = ${site}::uuid AND folder_id = ${id}::uuid`);
  return (
    (await tx.execute(sql`
      DELETE FROM public.site_media_folders
      WHERE organization_id = ${org}::uuid AND site_id = ${site}::uuid AND id = ${id}::uuid`)) > 0
  );
}

/** Puts one of the site's own pictures in a folder, or in none. */
export async function fileSiteMedia(
  tx: Queryable,
  org: OrganizationId,
  site: SiteId,
  id: string,
  folderId: string | null,
  setBy: string,
): Promise<boolean> {
  return (
    (await tx.execute(sql`
      UPDATE public.site_media
      SET folder_id = ${folderId}::uuid, set_by = ${setBy}, version = version + 1
      WHERE organization_id = ${org}::uuid AND site_id = ${site}::uuid AND id = ${id}::uuid`)) > 0
  );
}

export interface ArchivePicture {
  readonly recordId: string;
  readonly folderId: string | null;
  /** Kept here by someone; otherwise only used on one of the site's pages. */
  readonly kept: boolean;
}

/** Keeps a record's picture among the site's, in a folder or in none. */
export async function keepArchivePicture(
  tx: Queryable,
  org: OrganizationId,
  site: SiteId,
  recordId: string,
  folderId: string | null,
): Promise<void> {
  await tx.execute(sql`
    INSERT INTO public.site_archive_pictures (organization_id, site_id, record_id, folder_id)
    VALUES (${org}::uuid, ${site}::uuid, ${recordId}::uuid, ${folderId}::uuid)
    ON CONFLICT (organization_id, site_id, record_id) DO UPDATE SET folder_id = EXCLUDED.folder_id`);
}

export async function dropArchivePicture(
  tx: Queryable,
  org: OrganizationId,
  site: SiteId,
  recordId: string,
): Promise<boolean> {
  return (
    (await tx.execute(sql`
      DELETE FROM public.site_archive_pictures
      WHERE organization_id = ${org}::uuid AND site_id = ${site}::uuid
        AND record_id = ${recordId}::uuid`)) > 0
  );
}

/**
 * The records whose pictures the site has: those kept here, then those its
 * pages show, live or drafted. A link to a record isn't a picture of it (it
 * has a type), nor is a person, a place or an event.
 */
export async function listArchivePictures(
  db: Queryable,
  org: OrganizationId,
  site: SiteId,
): Promise<readonly ArchivePicture[]> {
  return db.rows<ArchivePicture & Record<string, unknown>>(sql`
    WITH used AS (
      SELECT DISTINCT v #>> '{}' AS id
      FROM public.site_page_parts p
      CROSS JOIN LATERAL (VALUES (p.live), (p.draft)) AS d(doc)
      CROSS JOIN LATERAL jsonb_path_query(d.doc,
        'strict $.** ? (@.recordId.type() == "string" && (!exists(@.type)
          || @.type == "image" || @.type == "featured" || @.type == "postcard")).recordId') AS v
      WHERE p.organization_id = ${org}::uuid AND p.site_id = ${site}::uuid AND d.doc IS NOT NULL
    ), wanted AS (
      SELECT a.record_id AS id, a.folder_id, true AS kept, a.added_at
      FROM public.site_archive_pictures a
      WHERE a.organization_id = ${org}::uuid AND a.site_id = ${site}::uuid
      UNION ALL
      SELECT r.id, NULL, false, NULL
      FROM public.records r
      WHERE r.organization_id = ${org}::uuid
        AND r.id = ANY (ARRAY(SELECT u.id::uuid FROM used u
          WHERE u.id ~ '^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$'))
        AND NOT EXISTS (SELECT 1 FROM public.site_archive_pictures a
          WHERE a.organization_id = r.organization_id AND a.site_id = ${site}::uuid
            AND a.record_id = r.id)
    )
    SELECT w.id::text AS "recordId", w.folder_id::text AS "folderId", w.kept
    FROM wanted w
    JOIN public.records r ON r.organization_id = ${org}::uuid AND r.id = w.id
    WHERE r.kind IN ('object', 'archival_unit', 'digital_asset')
    ORDER BY w.kept DESC, w.added_at DESC, r.title, w.id
    LIMIT ${MAX_ARCHIVE_PICTURES}::integer`);
}

/** Somewhere else on the site one of its own pictures is used, beside its pages and exhibits. */
export interface OtherUse {
  readonly id: string;
  readonly kind: "header_footer" | "draft" | "search" | "person" | "news";
  readonly live: boolean;
  /** Whose photo it is, for a person's; a news post's title. */
  readonly name: string | null;
}

/** Where the site's settings, its drafts, its people and its news use these pictures. */
export async function otherUsesOfMedia(
  db: Queryable,
  org: OrganizationId,
  site: SiteId,
  ids: readonly string[],
): Promise<readonly OtherUse[]> {
  const wanted = ids.filter((id) => isRecordId(id));
  if (wanted.length === 0) return [];
  return db.rows<OtherUse & Record<string, unknown>>(sql`
    SELECT w.id, d.kind, d.live, d.name
    FROM (
      SELECT 'header_footer' AS kind, true AS live, NULL::text AS name, h.document::text AS doc
      FROM public.site_header_footers h
      WHERE h.organization_id = ${org}::uuid AND h.site_id = ${site}::uuid
      UNION ALL
      SELECT 'draft', false, NULL, x.document::text FROM public.site_design_drafts x
      WHERE x.organization_id = ${org}::uuid AND x.site_id = ${site}::uuid
      UNION ALL
      SELECT 'search', true, NULL, s.document::text FROM public.site_search_settings s
      WHERE s.organization_id = ${org}::uuid AND s.site_id = ${site}::uuid
      UNION ALL
      SELECT 'person', p.listed, p.details ->> 'name', p.details::text
      FROM public.personnel_profiles p
      WHERE p.organization_id = ${org}::uuid AND p.site_id = ${site}::uuid
      UNION ALL
      SELECT 'news', n.state = 'published' AND n.dated <=
          (SELECT (now() AT TIME ZONE o.time_zone)::date FROM public.organizations o WHERE o.id = ${org}::uuid),
        n.document ->> 'title', n.document ->> 'mediaId'
      FROM public.site_news_posts n
      WHERE n.organization_id = ${org}::uuid AND n.site_id = ${site}::uuid) d
    CROSS JOIN unnest(${wanted}::text[]) AS w(id)
    WHERE position(w.id IN d.doc) > 0
    ORDER BY w.id, d.kind, d.name`);
}
