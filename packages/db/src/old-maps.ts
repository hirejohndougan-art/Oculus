/**
 * Old maps laid over today's (T-215, D-1465): the rows of `1465_old_maps.sql`.
 * Core reads the Georeference Annotation (old-maps.ts); who may see or change
 * one is the service's (old-maps.ts there). Every change is logged in the same
 * transaction. The public read goes through 1465's SECURITY DEFINER function.
 * Loaded on demand.
 */
import { randomUUID } from "node:crypto";
import {
  isOrganizationId,
  isRecordId,
  isSiteId,
  isUserId,
  type OrganizationId,
  type RecordId,
  type SiteId,
  type UserId,
} from "@oculus/core";
import { storedGeoreference, type Georeference } from "@oculus/core/old-maps";
import type { Database, Queryable } from "./client.js";
import { publicRead } from "./public-look.js";
import { sql } from "./sql.js";

/** A picture of a record or of a scan that shows it, and its old map when it has one. STAFF ONLY. */
export interface OldMapPicture {
  readonly fileId: string;
  readonly assetId: RecordId;
  readonly assetTitle: string;
  readonly name: string;
  /** None: never lined up, or what is kept no longer reads. */
  readonly georeference?: Georeference;
  readonly shown: boolean;
  /** 0 when there is no old map. */
  readonly version: number;
  readonly savedAt?: string;
}

/** The pictures of a record's scans (or its own), by asset and upload; at most 200. */
export async function oldMapPictures(
  db: Queryable,
  organizationId: OrganizationId,
  recordId: RecordId,
): Promise<readonly OldMapPicture[]> {
  if (!isOrganizationId(organizationId) || !isRecordId(recordId)) throw new TypeError("Not an ID.");
  const rows = await db.rows<{
    file_id: string;
    asset_id: RecordId;
    title: string;
    name: string;
    georeference: unknown;
    shown: boolean | null;
    version: number | null;
    saved_at: string | null;
  }>(sql`
    SELECT f.id::text AS file_id, a.id::text AS asset_id, a.title, f.original_name AS name,
           m.georeference, m.shown, m.version,
           to_char(m.saved_at AT TIME ZONE 'UTC', 'YYYY-MM-DD"T"HH24:MI:SS.MS"Z"') AS saved_at
    FROM public.records a
    JOIN public.stored_files f ON f.organization_id = a.organization_id AND f.record_id = a.id
    LEFT JOIN public.old_maps m ON m.organization_id = f.organization_id AND m.file_id = f.id
    WHERE a.organization_id = ${organizationId}::uuid AND a.kind = 'digital_asset'
      AND (a.id = ${recordId}::uuid OR a.represents_id = ${recordId}::uuid)
      AND f.media_type IN ('image/jpeg', 'image/png', 'image/gif', 'image/webp')
    ORDER BY a.title COLLATE "C", a.created_at, a.id, f.created_at, f.id
    LIMIT 200`);
  return rows.map((r) => {
    const georeference = r.georeference === null ? undefined : storedGeoreference(r.georeference);
    return Object.freeze({
      fileId: r.file_id,
      assetId: r.asset_id,
      assetTitle: r.title,
      name: r.name,
      ...(georeference === undefined ? {} : { georeference }),
      shown: r.shown === true,
      version: r.version ?? 0,
      ...(r.saved_at === null ? {} : { savedAt: r.saved_at }),
    });
  });
}

export type OldMapAction = "lined_up" | "shown" | "hidden" | "removed";

/**
 * Saves a file's old map as version `expected` + 1 and logs what changed;
 * false when someone else saved it first. A new georeference may be left out
 * to change only whether it is shown.
 */
export async function saveOldMap(
  tx: Queryable,
  organizationId: OrganizationId,
  file: { readonly fileId: string; readonly assetId: RecordId },
  actor: UserId,
  change: {
    readonly expected: number;
    readonly georeference?: Georeference;
    readonly shown: boolean;
    readonly actions: readonly OldMapAction[];
  },
): Promise<boolean> {
  if (!isOrganizationId(organizationId) || !isRecordId(file.fileId) || !isUserId(actor)) {
    throw new TypeError("Not an ID.");
  }
  const kept = change.georeference === undefined ? null : JSON.stringify(change.georeference);
  const saved =
    change.expected === 0
      ? await tx.rows<{ version: number }>(sql`
          INSERT INTO public.old_maps (organization_id, file_id, georeference, shown, version, saved_by)
          VALUES (${organizationId}::uuid, ${file.fileId}::uuid, ${kept}::jsonb,
                  ${change.shown}::boolean, 1, ${actor}::uuid)
          ON CONFLICT DO NOTHING
          RETURNING version`)
      : await tx.rows<{ version: number }>(sql`
          UPDATE public.old_maps
          SET georeference = coalesce(${kept}::jsonb, georeference), shown = ${change.shown}::boolean,
              version = version + 1, saved_by = ${actor}::uuid
          WHERE organization_id = ${organizationId}::uuid AND file_id = ${file.fileId}::uuid
            AND version = ${change.expected}::integer
          RETURNING version`);
  if (saved.length === 0) return false;
  await log(tx, organizationId, file, actor, change.actions);
  return true;
}

/** Takes a file's old map away and logs it; false when it isn't at that version. */
export async function removeOldMap(
  tx: Queryable,
  organizationId: OrganizationId,
  file: { readonly fileId: string; readonly assetId: RecordId },
  actor: UserId,
  expected: number,
): Promise<boolean> {
  if (!isOrganizationId(organizationId) || !isRecordId(file.fileId) || !isUserId(actor)) {
    throw new TypeError("Not an ID.");
  }
  const gone = await tx.rows<{ file_id: string }>(sql`
    DELETE FROM public.old_maps
    WHERE organization_id = ${organizationId}::uuid AND file_id = ${file.fileId}::uuid
      AND version = ${expected}::integer
    RETURNING file_id::text`);
  if (gone.length === 0) return false;
  await log(tx, organizationId, file, actor, ["removed"]);
  return true;
}

async function log(
  tx: Queryable,
  organizationId: OrganizationId,
  file: { readonly fileId: string; readonly assetId: RecordId },
  actor: UserId,
  actions: readonly OldMapAction[],
): Promise<void> {
  for (const action of actions) {
    await tx.execute(sql`
      INSERT INTO public.old_map_events
        (organization_id, id, record_id, file_id, action, actor_id)
      VALUES (${organizationId}::uuid, ${randomUUID()}::uuid, ${file.assetId}::uuid,
              ${file.fileId}::uuid, ${action}, ${actor}::uuid)`);
  }
}

/** A shown old map, as a public site may read it. */
export interface PublicOldMap {
  readonly fileId: string;
  readonly assetId: RecordId;
  /** The item the scan shows, when it is public on the site. */
  readonly itemId?: RecordId;
  /** Only when one record's are read. */
  readonly georeference?: Georeference;
}

/** The old maps shown on a site, or those of one record, through the public reader only. */
export async function readPublicOldMaps(
  db: Database,
  organizationId: OrganizationId,
  siteId: SiteId,
  recordId: string | undefined,
  options: { readonly timeLimitMs?: number } = {},
): Promise<readonly PublicOldMap[]> {
  if (
    !isOrganizationId(organizationId) ||
    !isSiteId(siteId) ||
    (recordId !== undefined && !isRecordId(recordId))
  ) {
    return [];
  }
  return publicRead(db, options, async (tx) => {
    const rows = await tx.rows<{ found: unknown }>(sql`
      SELECT public.public_old_maps(${organizationId}::uuid, ${siteId}::uuid,
        ${recordId ?? null}::uuid) AS found`);
    const found = rows[0]?.found;
    return (Array.isArray(found) ? (found as Record<string, unknown>[]) : []).flatMap((m) => {
      if (!isRecordId(m.fileId) || !isRecordId(m.assetId)) return [];
      const georeference = storedGeoreference(m.georeference);
      if (recordId !== undefined && georeference === undefined) return [];
      return [
        {
          fileId: m.fileId as string,
          assetId: m.assetId,
          ...(isRecordId(m.itemId) ? { itemId: m.itemId } : {}),
          ...(georeference === undefined ? {} : { georeference }),
        },
      ];
    });
  });
}
