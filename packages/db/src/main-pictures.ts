/**
 * The pictures of a person, family, organization, place or event, and which
 * one stands on its card (S-2880, D-1440; migration 1440). Its pictures are
 * its own (a digital asset that represents it), those an agent is tagged in
 * (0550), and for a place or an event those of the records that link to it.
 *
 * STAFF ONLY, unpublished titles and staff-only tags among them: who may see
 * which picture, and choose one, is the service's (main-pictures.ts there).
 * The public side reads 1440's `public_main_picture` (public-contents.ts).
 * Loaded on demand.
 */
import { isOrganizationId, isRecordId, type OrganizationId, type UserId } from "@oculus/core";
import type { ImageAdjustment } from "@oculus/core/image-adjustments";
import type { TagRegion } from "@oculus/core/photo-tags";
import type { AuthorityKind, RecordId } from "@oculus/core";
import type { Queryable } from "./client.js";
import { sql } from "./sql.js";

/** The constraint a row naming no picture, or no person, place or event, breaks (1440). */
export const MAIN_PICTURE_NOT_ONE = "main_pictures_of";

/** The most pictures read at once. */
export const MAX_AUTHORITY_PICTURES = 200;

/** How a picture shows the record: its own, tagged in it, or of a record that names it. */
export type PictureSource = "own" | "tagged" | "linked";

export interface AuthorityPicture {
  readonly fileId: string;
  readonly assetId: RecordId;
  readonly assetTitle: string;
  readonly assetState: string;
  /** The record the asset is a picture of, when that isn't the record itself. */
  readonly itemId: RecordId | null;
  readonly itemTitle: string | null;
  readonly source: PictureSource;
  /** Where the person is tagged, in fractions of the file as uploaded. */
  readonly tag: TagRegion | null;
  /** The recipe the picture is shown with; null for none. */
  readonly adjust: ImageAdjustment | null;
  /** Staff chose it. */
  readonly chosen: boolean;
  /** The part staff chose; null for none, or one of the picture before it was turned. */
  readonly part: TagRegion | null;
}

function ids(organizationId: unknown, recordId: unknown): void {
  if (!isOrganizationId(organizationId) || !isRecordId(recordId)) {
    throw new TypeError("Not an organization or record ID.");
  }
}

const SOURCES: readonly PictureSource[] = ["own", "tagged", "linked"];

interface Row {
  file_id: string;
  asset_id: string;
  asset_title: string;
  asset_state: string;
  item_id: string | null;
  item_title: string | null;
  rank: number;
  tag: TagRegion | null;
  recipe: unknown;
  chosen: boolean;
  part: TagRegion | null;
}

/**
 * STAFF ONLY: the record's pictures, the one staff chose first, then its own
 * in the order staff set, then by title; each file once. At most `limit`
 * (`MAX_AUTHORITY_PICTURES`), and whether there are more. A file still held
 * for approval is left out.
 */
export async function authorityPictures(
  db: Queryable,
  organizationId: OrganizationId,
  recordId: RecordId,
  kind: AuthorityKind,
  limit = MAX_AUTHORITY_PICTURES,
): Promise<{ readonly pictures: readonly AuthorityPicture[]; readonly more: boolean }> {
  ids(organizationId, recordId);
  if (!Number.isInteger(limit) || limit < 1 || limit > MAX_AUTHORITY_PICTURES) {
    throw new RangeError("Not a number of pictures.");
  }
  const linked =
    kind === "agent"
      ? sql``
      : sql`UNION ALL
        SELECT f.id, 2, NULL::jsonb
        FROM public.records i
        JOIN public.records a ON a.organization_id = i.organization_id AND a.represents_id = i.id
        JOIN public.stored_files f ON f.organization_id = a.organization_id AND f.record_id = a.id
        WHERE i.organization_id = ${organizationId}::uuid AND i.id <> ${recordId}::uuid
          AND jsonb_path_exists(i.fields, 'lax $.*[*] ? (@.recordId == $id)'::jsonpath,
                                jsonb_build_object('id', ${recordId}::text))`;
  const rows = await db.rows<Row>(sql`
    WITH shows AS (
      SELECT f.id AS file_id, 0 AS rank, NULL::jsonb AS tag
      FROM public.records a
      JOIN public.stored_files f ON f.organization_id = a.organization_id AND f.record_id = a.id
      WHERE a.organization_id = ${organizationId}::uuid AND a.represents_id = ${recordId}::uuid
      UNION ALL
      SELECT t.file_id, 1, jsonb_build_object('x', t.x, 'y', t.y, 'w', t.w, 'h', t.h)
      FROM public.photo_tags t
      WHERE t.organization_id = ${organizationId}::uuid AND t.person_id = ${recordId}::uuid
      ${linked}
    ),
    once AS (
      SELECT DISTINCT ON (file_id) file_id, rank, tag FROM shows ORDER BY file_id, rank, tag::text
    )
    SELECT f.id::text AS file_id, a.id::text AS asset_id, a.title AS asset_title,
           a.workflow_state AS asset_state, i.id::text AS item_id, i.title AS item_title,
           s.rank, s.tag, ia.recipe, m.file_id IS NOT NULL AS chosen,
           CASE WHEN m.x IS NOT NULL AND m.recipe IS NOT DISTINCT FROM ia.recipe
                THEN jsonb_build_object('x', m.x, 'y', m.y, 'w', m.w, 'h', m.h) END AS part
    FROM once s
    JOIN public.stored_files f
      ON f.organization_id = ${organizationId}::uuid AND f.id = s.file_id
    JOIN public.records a ON a.organization_id = f.organization_id AND a.id = f.record_id
    LEFT JOIN public.records i ON i.organization_id = a.organization_id AND i.id = a.represents_id
                              AND i.id <> ${recordId}::uuid
    LEFT JOIN public.main_pictures m ON m.organization_id = f.organization_id
                                    AND m.record_id = ${recordId}::uuid AND m.file_id = f.id
    LEFT JOIN public.image_adjustments ia
      ON ia.organization_id = f.organization_id AND ia.file_id = f.id
    LEFT JOIN public.scan_order o ON o.organization_id = a.organization_id AND o.scan_id = a.id
                                 AND o.item_id = a.represents_id
    WHERE a.kind = 'digital_asset'
      AND f.media_type IN ('image/jpeg', 'image/png', 'image/gif', 'image/webp')
      AND NOT EXISTS (SELECT 1 FROM public.stored_file_holds h
                      WHERE h.organization_id = f.organization_id AND h.file_id = f.id
                        AND h.change = 'attach' AND h.state <> 'approved')
    ORDER BY m.file_id IS NOT NULL DESC, s.rank, o.position NULLS LAST, a.title COLLATE "C",
             a.created_at, a.id, f.created_at, f.id
    LIMIT ${limit + 1}::integer`);
  // Core's recipe reader, only when a picture has one.
  const read = rows.some((r) => r.recipe !== null)
    ? (await import("@oculus/core/image-adjustments")).parseImageAdjustment
    : undefined;
  const pictures = rows.slice(0, limit).map((r): AuthorityPicture => {
    if (!isRecordId(r.asset_id)) throw new Error("A stored record row doesn't read as a record.");
    const recipe = r.recipe === null ? undefined : read?.(r.recipe);
    return Object.freeze({
      fileId: r.file_id,
      assetId: r.asset_id,
      assetTitle: r.asset_title,
      assetState: r.asset_state,
      itemId: isRecordId(r.item_id) ? r.item_id : null,
      itemTitle: r.item_title,
      source: SOURCES[r.rank] ?? "linked",
      tag: r.tag,
      adjust: recipe?.ok === true ? recipe.value : null,
      chosen: r.chosen,
      part: r.part,
    });
  });
  return Object.freeze({ pictures: Object.freeze(pictures), more: rows.length > limit });
}

/** Keeps which picture stands on the record's card, with the recipe it has now. */
export async function writeMainPicture(
  db: Queryable,
  organizationId: OrganizationId,
  recordId: RecordId,
  fileId: string,
  part: TagRegion | null,
  actor: UserId,
): Promise<void> {
  ids(organizationId, recordId);
  await db.execute(sql`
    INSERT INTO public.main_pictures
      (organization_id, record_id, file_id, x, y, w, h, recipe, set_by)
    SELECT ${organizationId}::uuid, ${recordId}::uuid, ${fileId}::uuid,
           ${part?.x ?? null}::double precision, ${part?.y ?? null}::double precision,
           ${part?.w ?? null}::double precision, ${part?.h ?? null}::double precision,
           (SELECT ia.recipe FROM public.image_adjustments ia
            WHERE ia.organization_id = ${organizationId}::uuid AND ia.file_id = ${fileId}::uuid),
           ${actor}::uuid
    ON CONFLICT (organization_id, record_id) DO UPDATE
    SET file_id = EXCLUDED.file_id, x = EXCLUDED.x, y = EXCLUDED.y, w = EXCLUDED.w,
        h = EXCLUDED.h, recipe = EXCLUDED.recipe, set_by = EXCLUDED.set_by,
        set_at = clock_timestamp()`);
}
