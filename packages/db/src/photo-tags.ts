/**
 * People tagged in a photo (T-195, D-471): the rows of `0550_photo_tags.sql`.
 * Core checks a tag (photo-tags.ts); who may see or change one is the
 * service's (photo-tags.ts there). Every add, change and removal is logged
 * in the same statement's transaction. The two public reads go through
 * 0550's SECURITY DEFINER functions, which the public reader may call.
 * Loaded on demand.
 */
import { randomUUID } from "node:crypto";
import { isOrganizationId, type OrganizationId, type SiteId, type UserId } from "@oculus/core";
import type { PhotoTagInput } from "@oculus/core/photo-tags";
import type { Queryable } from "./client.js";
import type { PublicPhotoTag, PublicTaggedPhoto } from "./public-contents.js";
import { sql } from "./sql.js";

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/;

function org(organizationId: OrganizationId): void {
  if (!isOrganizationId(organizationId)) throw new TypeError("Not an organization ID.");
}

/** A stored file a tag may be drawn on, with the digital asset holding it. */
export interface TaggableFile {
  readonly fileId: string;
  readonly assetId: string;
  readonly mediaType: string;
}

/** The file and its asset, or undefined for no such file of the organization. */
export async function taggableFile(
  db: Queryable,
  organizationId: OrganizationId,
  fileId: string,
): Promise<TaggableFile | undefined> {
  org(organizationId);
  if (!UUID.test(fileId)) return undefined;
  const [row] = await db.rows<{ id: string; record_id: string; media_type: string }>(sql`
    SELECT id::text, record_id::text, media_type FROM public.stored_files
    WHERE organization_id = ${organizationId}::uuid AND id = ${fileId}::uuid`);
  return row === undefined
    ? undefined
    : Object.freeze({ fileId: row.id, assetId: row.record_id, mediaType: row.media_type });
}

export async function countFileTags(
  db: Queryable,
  organizationId: OrganizationId,
  fileId: string,
): Promise<number> {
  org(organizationId);
  const [row] = await db.rows<{ n: number }>(sql`
    SELECT count(*)::integer AS n FROM public.photo_tags
    WHERE organization_id = ${organizationId}::uuid AND file_id = ${fileId}::uuid`);
  return row?.n ?? 0;
}

/** A tag as staff read it. STAFF ONLY: names and notes, staff-only tags. */
export interface StoredPhotoTag {
  readonly id: string;
  readonly fileId: string;
  readonly assetId: string;
  readonly page: number | null;
  readonly region: {
    readonly x: number;
    readonly y: number;
    readonly w: number;
    readonly h: number;
  };
  readonly personId: string | null;
  readonly name: string | null;
  readonly unidentified: boolean;
  readonly note: string | null;
  readonly staffOnly: boolean;
  readonly version: number;
  readonly updatedAt: string;
}

interface TagRow {
  id: string;
  file_id: string;
  asset_id: string;
  page: number | null;
  x: number;
  y: number;
  w: number;
  h: number;
  person_id: string | null;
  name: string | null;
  unidentified: boolean;
  note: string | null;
  staff_only: boolean;
  version: number;
  updated_at: string;
}

const TAG_COLUMNS = sql`t.id::text, t.file_id::text, f.record_id::text AS asset_id, t.page,
  t.x, t.y, t.w, t.h, t.person_id::text, t.name, t.unidentified, t.note, t.staff_only, t.version,
  to_char(t.updated_at AT TIME ZONE 'UTC', 'YYYY-MM-DD"T"HH24:MI:SS.MS"Z"') AS updated_at`;

function stored(row: TagRow): StoredPhotoTag {
  return Object.freeze({
    id: row.id,
    fileId: row.file_id,
    assetId: row.asset_id,
    page: row.page,
    region: Object.freeze({ x: row.x, y: row.y, w: row.w, h: row.h }),
    personId: row.person_id,
    name: row.name,
    unidentified: row.unidentified,
    note: row.note,
    staffOnly: row.staff_only,
    version: row.version,
    updatedAt: row.updated_at,
  });
}

/** One tag, locked FOR UPDATE when asked. */
export async function readPhotoTag(
  db: Queryable,
  organizationId: OrganizationId,
  id: string,
  options: { readonly lock?: boolean } = {},
): Promise<StoredPhotoTag | undefined> {
  org(organizationId);
  if (!UUID.test(id)) return undefined;
  const [row] = await db.rows<TagRow>(
    options.lock === true
      ? sql`SELECT ${TAG_COLUMNS} FROM public.photo_tags t
            JOIN public.stored_files f ON f.organization_id = t.organization_id AND f.id = t.file_id
            WHERE t.organization_id = ${organizationId}::uuid AND t.id = ${id}::uuid
            FOR UPDATE OF t`
      : sql`SELECT ${TAG_COLUMNS} FROM public.photo_tags t
            JOIN public.stored_files f ON f.organization_id = t.organization_id AND f.id = t.file_id
            WHERE t.organization_id = ${organizationId}::uuid AND t.id = ${id}::uuid`,
  );
  return row === undefined ? undefined : stored(row);
}

/**
 * The tags on the files of a record: its own when it is a digital asset,
 * and those of the digital assets that represent it, by asset and box
 * (at most 2,000).
 */
export async function tagsOnRecord(
  db: Queryable,
  organizationId: OrganizationId,
  recordId: string,
): Promise<readonly StoredPhotoTag[]> {
  org(organizationId);
  if (!UUID.test(recordId)) return Object.freeze([]);
  const rows = await db.rows<TagRow>(sql`
    SELECT ${TAG_COLUMNS}
    FROM public.records a
    JOIN public.stored_files f ON f.organization_id = a.organization_id AND f.record_id = a.id
    JOIN public.photo_tags t ON t.organization_id = f.organization_id AND t.file_id = f.id
    WHERE a.organization_id = ${organizationId}::uuid AND a.kind = 'digital_asset'
      AND (a.id = ${recordId}::uuid OR a.represents_id = ${recordId}::uuid)
    ORDER BY a.title COLLATE "C", a.created_at, a.id, f.created_at, f.id, t.page NULLS FIRST,
             t.x, t.y, t.id
    LIMIT 2000`);
  return Object.freeze(rows.map(stored));
}

function snapshot(tag: PhotoTagInput, fromMessage?: string): Record<string, unknown> {
  if (fromMessage !== undefined && !UUID.test(fromMessage)) throw new TypeError("not an ID");
  return {
    ...(fromMessage === undefined ? {} : { itemMessage: fromMessage }),
    fileId: tag.fileId,
    ...(tag.page === undefined ? {} : { page: tag.page }),
    region: tag.region,
    ...tag.subject,
    ...(tag.note === undefined ? {} : { note: tag.note }),
    staffOnly: tag.staffOnly,
  };
}

async function logTag(
  db: Queryable,
  organizationId: OrganizationId,
  event: {
    readonly tagId: string;
    readonly assetId: string;
    readonly fileId: string;
    readonly action: "added" | "changed" | "removed";
    readonly actorId: UserId;
    readonly tag: Record<string, unknown>;
  },
): Promise<void> {
  await db.execute(sql`
    INSERT INTO public.photo_tag_events
      (organization_id, id, tag_id, record_id, file_id, action, actor_id, tag)
    VALUES (${organizationId}::uuid, ${randomUUID()}::uuid, ${event.tagId}::uuid,
            ${event.assetId}::uuid, ${event.fileId}::uuid, ${event.action},
            ${event.actorId}::uuid, ${JSON.stringify(event.tag)}::jsonb)`);
}

function columns(tag: PhotoTagInput) {
  const s = tag.subject;
  return {
    personId: "personId" in s ? s.personId : null,
    name: "name" in s ? s.name : null,
    unidentified: "unidentified" in s,
  };
}

/** Saves a new tag and logs it; undefined when the ID is taken already. */
export async function insertPhotoTag(
  db: Queryable,
  organizationId: OrganizationId,
  id: string,
  assetId: string,
  tag: PhotoTagInput,
  actorId: UserId,
  /** The message from the public it came from (T-196c4): named in the log, never public. */
  fromMessage?: string,
): Promise<StoredPhotoTag | undefined> {
  org(organizationId);
  const c = columns(tag);
  const [made] = await db.rows<{ id: string }>(sql`
    INSERT INTO public.photo_tags (organization_id, id, file_id, page, x, y, w, h, person_id,
      name, unidentified, note, staff_only, version, updated_by)
    VALUES (${organizationId}::uuid, ${id}::uuid, ${tag.fileId}::uuid, ${tag.page ?? null}::integer,
      ${tag.region.x}::double precision, ${tag.region.y}::double precision,
      ${tag.region.w}::double precision, ${tag.region.h}::double precision,
      ${c.personId}::uuid, ${c.name}, ${c.unidentified}::boolean, ${tag.note ?? null},
      ${tag.staffOnly}::boolean, 1, ${actorId}::uuid)
    ON CONFLICT DO NOTHING
    RETURNING id::text`);
  if (made === undefined) return undefined;
  await logTag(db, organizationId, {
    tagId: id,
    assetId,
    fileId: tag.fileId,
    action: "added",
    actorId,
    tag: snapshot(tag, fromMessage),
  });
  return readPhotoTag(db, organizationId, id);
}

/** Saves the next version of a tag read at `version` (same file), and logs it. */
export async function updatePhotoTag(
  db: Queryable,
  organizationId: OrganizationId,
  id: string,
  assetId: string,
  tag: PhotoTagInput,
  version: number,
  actorId: UserId,
  /** As `insertPhotoTag`'s (T-196c4). */
  fromMessage?: string,
): Promise<StoredPhotoTag> {
  org(organizationId);
  const c = columns(tag);
  const [row] = await db.rows<{ id: string }>(sql`
    UPDATE public.photo_tags
    SET page = ${tag.page ?? null}::integer, x = ${tag.region.x}::double precision,
        y = ${tag.region.y}::double precision, w = ${tag.region.w}::double precision,
        h = ${tag.region.h}::double precision, person_id = ${c.personId}::uuid,
        name = ${c.name}, unidentified = ${c.unidentified}::boolean, note = ${tag.note ?? null},
        staff_only = ${tag.staffOnly}::boolean, version = ${version + 1}::integer,
        updated_by = ${actorId}::uuid
    WHERE organization_id = ${organizationId}::uuid AND id = ${id}::uuid
      AND version = ${version}::integer
    RETURNING id::text`);
  if (row === undefined) throw new Error("The tag wasn't saved.");
  await logTag(db, organizationId, {
    tagId: id,
    assetId,
    fileId: tag.fileId,
    action: "changed",
    actorId,
    tag: snapshot(tag, fromMessage),
  });
  const saved = await readPhotoTag(db, organizationId, id);
  if (saved === undefined) throw new Error("The tag wasn't saved.");
  return saved;
}

/** Removes a tag and logs it as it was. */
export async function deletePhotoTag(
  db: Queryable,
  organizationId: OrganizationId,
  tag: StoredPhotoTag,
  actorId: UserId,
): Promise<void> {
  org(organizationId);
  await db.execute(sql`
    DELETE FROM public.photo_tags
    WHERE organization_id = ${organizationId}::uuid AND id = ${tag.id}::uuid`);
  await logTag(db, organizationId, {
    tagId: tag.id,
    assetId: tag.assetId,
    fileId: tag.fileId,
    action: "removed",
    actorId,
    tag: {
      fileId: tag.fileId,
      ...(tag.page === null ? {} : { page: tag.page }),
      region: tag.region,
      ...(tag.personId === null ? {} : { personId: tag.personId }),
      ...(tag.name === null ? {} : { name: tag.name }),
      ...(tag.unidentified ? { unidentified: true } : {}),
      ...(tag.note === null ? {} : { note: tag.note }),
      staffOnly: tag.staffOnly,
    },
  });
}

/** One entry of a record's tag change log. STAFF ONLY. */
export interface PhotoTagEvent {
  readonly occurredAt: string;
  readonly tagId: string;
  /** The digital asset whose file the tag is on. */
  readonly assetId: string;
  readonly action: string;
  readonly actorName: string | null;
  readonly tag: Readonly<Record<string, unknown>>;
}

/**
 * The last `limit` tag changes on the files of a record: its own, and
 * those of digital assets that represent it now. Newest first.
 */
export async function photoTagHistory(
  db: Queryable,
  organizationId: OrganizationId,
  recordId: string,
  limit: number,
): Promise<readonly PhotoTagEvent[]> {
  org(organizationId);
  if (!UUID.test(recordId)) return Object.freeze([]);
  const rows = await db.rows<{
    occurred_at: string;
    tag_id: string;
    record_id: string;
    action: string;
    actor_name: string | null;
    tag: Record<string, unknown>;
  }>(sql`
    SELECT to_char(e.occurred_at AT TIME ZONE 'UTC', 'YYYY-MM-DD"T"HH24:MI:SS.MS"Z"') AS occurred_at,
      e.tag_id::text, e.record_id::text, e.action, u.display_name AS actor_name, e.tag
    FROM public.photo_tag_events e
    LEFT JOIN public.users u ON u.id = e.actor_id
    WHERE e.organization_id = ${organizationId}::uuid
      AND (e.record_id = ${recordId}::uuid
           OR e.record_id IN (SELECT a.id FROM public.records a
                              WHERE a.organization_id = ${organizationId}::uuid
                                AND a.represents_id = ${recordId}::uuid))
    ORDER BY e.occurred_at DESC, e.id DESC
    LIMIT ${limit}::integer`);
  return Object.freeze(
    rows.map((r) =>
      Object.freeze({
        occurredAt: r.occurred_at,
        tagId: r.tag_id,
        assetId: r.record_id,
        action: r.action,
        actorName: r.actor_name,
        tag: r.tag,
      }),
    ),
  );
}

export type { PublicPhotoTag, PublicTaggedPhoto } from "./public-contents.js";

/** The public tags on a record's photos on a site, through the public reader's function. */
export async function publicPhotoTags(
  db: Queryable,
  organizationId: OrganizationId,
  siteId: SiteId,
  recordId: string,
): Promise<readonly PublicPhotoTag[]> {
  org(organizationId);
  if (!UUID.test(recordId) || !UUID.test(siteId)) return Object.freeze([]);
  const [row] = await db.rows<{ tags: PublicPhotoTag[] }>(sql`
    SELECT public.public_photo_tags(${organizationId}::uuid, ${siteId}::uuid, ${recordId}::uuid)
      AS tags`);
  return Object.freeze(row?.tags ?? []);
}

/** The public photos a person public on the site is tagged in, a page at a time (at most 100). */
export async function publicPhotosOfPerson(
  db: Queryable,
  organizationId: OrganizationId,
  siteId: SiteId,
  personId: string,
  page: { readonly offset: number; readonly limit: number },
): Promise<readonly PublicTaggedPhoto[]> {
  org(organizationId);
  if (!UUID.test(personId) || !UUID.test(siteId)) return Object.freeze([]);
  const [row] = await db.rows<{ photos: PublicTaggedPhoto[] }>(sql`
    SELECT public.public_photos_of_person(${organizationId}::uuid, ${siteId}::uuid,
      ${personId}::uuid, ${page.limit}::integer, ${page.offset}::integer) AS photos`);
  return Object.freeze(row?.photos ?? []);
}

/** The agents among `ids` (at most 2,000), with their titles. STAFF ONLY: unpublished titles. */
export async function agentTitles(
  db: Queryable,
  organizationId: OrganizationId,
  ids: readonly string[],
): Promise<ReadonlyMap<string, string>> {
  org(organizationId);
  const wanted = [...new Set(ids.filter((i) => UUID.test(i)))].slice(0, 2_000);
  if (wanted.length === 0) return new Map();
  const rows = await db.rows<{ id: string; title: string }>(sql`
    SELECT id::text, title FROM public.records
    WHERE organization_id = ${organizationId}::uuid AND id = ANY(${wanted}::uuid[])
      AND kind = 'agent'`);
  return new Map(rows.map((r) => [r.id, r.title]));
}

/** A digital asset holding people not yet identified (T-195c2). STAFF ONLY. */
export interface UnidentifiedPhoto {
  readonly id: string;
  readonly title: string;
  readonly workflowState: string;
  /** The record the asset shows, if any. */
  readonly itemId: string | null;
  readonly unidentified: number;
}

/**
 * The digital assets on `sites` whose files hold unidentified tags, most
 * such tags first, a page at a time (`limit` + 1 read, so the caller knows
 * of a next page). STAFF ONLY: unpublished titles.
 */
export async function photosWithUnidentified(
  db: Queryable,
  organizationId: OrganizationId,
  sites: "all" | readonly SiteId[],
  page: { readonly offset: number; readonly limit: number },
): Promise<readonly UnidentifiedPhoto[]> {
  org(organizationId);
  const all = sites === "all";
  const rows = await db.rows<{
    id: string;
    title: string;
    workflow_state: string;
    item_id: string | null;
    unidentified: number;
  }>(sql`
    SELECT a.id::text, a.title, a.workflow_state, a.represents_id::text AS item_id,
      count(*)::integer AS unidentified
    FROM public.photo_tags t
    JOIN public.stored_files f ON f.organization_id = t.organization_id AND f.id = t.file_id
    JOIN public.records a ON a.organization_id = f.organization_id AND a.id = f.record_id
    WHERE t.organization_id = ${organizationId}::uuid AND t.unidentified
      AND (${all}::boolean OR a.site_id = ANY(${all ? [] : [...sites]}::uuid[]))
    GROUP BY a.id, a.title, a.workflow_state, a.represents_id
    ORDER BY count(*) DESC, a.title COLLATE "C", a.id
    OFFSET ${page.offset}::integer LIMIT ${page.limit + 1}::integer`);
  return Object.freeze(
    rows.map((r) =>
      Object.freeze({
        id: r.id,
        title: r.title,
        workflowState: r.workflow_state,
        itemId: r.item_id,
        unidentified: r.unidentified,
      }),
    ),
  );
}

/** A person record tagged in no photo (T-195c2). STAFF ONLY. */
export interface PersonWithoutPhoto {
  readonly id: string;
  readonly title: string;
  readonly workflowState: string;
}

/**
 * The person agents on `sites` that no tag names, by title, a page at a
 * time (`limit` + 1 read). STAFF ONLY: unpublished titles.
 */
export async function peopleWithoutPhotos(
  db: Queryable,
  organizationId: OrganizationId,
  sites: "all" | readonly SiteId[],
  page: { readonly offset: number; readonly limit: number },
): Promise<readonly PersonWithoutPhoto[]> {
  org(organizationId);
  const all = sites === "all";
  const rows = await db.rows<{ id: string; title: string; workflow_state: string }>(sql`
    SELECT r.id::text, r.title, r.workflow_state
    FROM public.records r
    WHERE r.organization_id = ${organizationId}::uuid AND r.kind = 'agent'
      AND r.agent_type = 'person'
      AND (${all}::boolean OR r.site_id = ANY(${all ? [] : [...sites]}::uuid[]))
      AND NOT EXISTS (SELECT 1 FROM public.photo_tags t
                      WHERE t.organization_id = r.organization_id AND t.person_id = r.id)
    ORDER BY r.title COLLATE "C", r.id
    OFFSET ${page.offset}::integer LIMIT ${page.limit + 1}::integer`);
  return Object.freeze(
    rows.map((r) => Object.freeze({ id: r.id, title: r.title, workflowState: r.workflow_state })),
  );
}
