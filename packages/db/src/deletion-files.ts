/**
 * What a deletion takes with it (S-929, D-930, 0950): the scans deleted
 * together with the item they show, and the files taken off each record as
 * it is deleted. A restore brings back exactly those (the service's
 * record-deletion.ts), and `stored_content_kept` keeps their contents from
 * the purge (S-052) while the deletion can be undone. What was added to a file
 * taken off by itself is kept the same way for its return (S-1010).
 *
 * Loaded when used, never at start-up. The caller holds the records' rows
 * (`FOR UPDATE`) and, before a file is taken or put back, the organization's
 * file lock. STAFF ONLY.
 */
import { createHash } from "node:crypto";
import type { OrganizationId, RecordId } from "@oculus/core";
import type { Queryable } from "./client.js";
import { sql } from "./sql.js";

/** A scan of an item, and the IDs of its files. */
export interface ItemScan {
  readonly id: RecordId;
  readonly title: string;
  readonly version: number;
  readonly state: string;
  readonly fileIds: readonly string[];
}

/** An item's scans and own files as they are now. */
export interface ItemHoldings {
  readonly scans: readonly ItemScan[];
  /** The files on the record itself (a digital asset's own). */
  readonly fileIds: readonly string[];
  /**
   * Stands for exactly these scans, versions, states and files: sent back
   * with the answer, so a scan or file added or changed by someone else
   * between the question and the answer is noticed.
   */
  readonly seen: string;
}

/** Reads what the record holds; `lock` takes its scans' rows `FOR UPDATE`, in ID order. */
export async function readItemHoldings(
  db: Queryable,
  organizationId: OrganizationId,
  recordId: RecordId,
  options: { readonly lock?: boolean } = {},
): Promise<ItemHoldings> {
  const rows = await db.rows<{ id: RecordId; title: string; version: number; state: string }>(sql`
    SELECT id::text AS id, title, version, workflow_state AS state FROM public.records
    WHERE organization_id = ${organizationId}::uuid AND represents_id = ${recordId}::uuid
    ORDER BY id
    ${options.lock === true ? sql`FOR UPDATE` : sql``}`);
  // A new statement, so files attached while the locks were waited for are seen.
  const files = await db.rows<{ id: string; record_id: string }>(sql`
    SELECT id::text AS id, record_id::text AS record_id FROM public.stored_files
    WHERE organization_id = ${organizationId}::uuid
      AND record_id = ANY (${[recordId, ...rows.map((r) => r.id)]}::uuid[])
    ORDER BY id`);
  const byRecord = new Map<string, string[]>();
  for (const f of files) {
    const held = byRecord.get(f.record_id);
    if (held === undefined) byRecord.set(f.record_id, [f.id]);
    else held.push(f.id);
  }
  const scans = rows.map((r) => Object.freeze({ ...r, fileIds: byRecord.get(r.id) ?? [] }));
  const fileIds = byRecord.get(recordId) ?? [];
  const seen = createHash("sha256")
    .update(JSON.stringify([fileIds, scans.map((s) => [s.id, s.version, s.state, s.fileIds])]))
    .digest("hex");
  return Object.freeze({ scans, fileIds, seen });
}

/**
 * Keeps what goes with these files' rows (`deletion_file_parts`): called
 * just before the rows are deleted.
 */
export async function keepFileParts(
  tx: Queryable,
  organizationId: OrganizationId,
  fileIds: readonly string[],
): Promise<void> {
  if (fileIds.length === 0) return;
  const mine = sql`p.organization_id = ${organizationId}::uuid
    AND p.file_id = ANY (${[...fileIds]}::uuid[])`;
  await tx.execute(sql`
    INSERT INTO public.deletion_file_parts (organization_id, file_id, kind, part, content)
    SELECT p.organization_id, p.file_id, 'text', p.page, to_jsonb(p) - 'search_document'
    FROM public.file_texts p WHERE ${mine}
    UNION ALL
    SELECT p.organization_id, p.file_id, 'words', p.page, to_jsonb(p)
    FROM public.file_text_words p WHERE ${mine}
    UNION ALL
    SELECT p.organization_id, p.file_id, 'track',
           (row_number() OVER (PARTITION BY p.file_id ORDER BY p.id))::integer, to_jsonb(p)
    FROM public.recording_tracks p WHERE ${mine}
    UNION ALL
    SELECT p.organization_id, p.file_id, 'adjustment', 1, to_jsonb(p)
    FROM public.image_adjustments p WHERE ${mine}
    UNION ALL
    SELECT p.organization_id, p.file_id, 'tag',
           (row_number() OVER (PARTITION BY p.file_id ORDER BY p.id))::integer, to_jsonb(p)
    FROM public.photo_tags p WHERE ${mine}
    UNION ALL
    SELECT p.organization_id, p.file_id, 'old_map', 1, to_jsonb(p)
    FROM public.old_maps p WHERE ${mine}
    UNION ALL
    SELECT p.organization_id, p.file_id, 'transcription',
           (row_number() OVER (PARTITION BY p.file_id ORDER BY p.id))::integer, to_jsonb(p)
    FROM public.transcriptions p WHERE ${mine}
    UNION ALL
    SELECT p.organization_id, p.file_id, 'progress', p.page, to_jsonb(p)
    FROM public.transcription_pages p WHERE ${mine}`);
}

/**
 * Keeps what goes with the record's own row (S-953, 1000's
 * `deletion_record_parts`): that it was open for transcription, and what
 * volunteers sent for it on files that stay; and (S-1431, 1170) its own
 * place on the map, its care needs, rescue priority, details as a copy and
 * place among its item's scans; and its work stage (S-1430a, 1171). Called
 * just before the row is deleted, after its files are taken off.
 */
export async function keepRecordParts(
  tx: Queryable,
  organizationId: OrganizationId,
  recordId: RecordId,
): Promise<void> {
  const mine = sql`p.organization_id = ${organizationId}::uuid AND p.record_id = ${recordId}::uuid`;
  const n = sql`(row_number() OVER (ORDER BY p.file_id, p.page))::integer`;
  await tx.execute(sql`
    INSERT INTO public.deletion_record_parts (organization_id, record_id, kind, part, content)
    SELECT p.organization_id, p.record_id, 'opening', 1, to_jsonb(p)
    FROM public.transcription_openings p WHERE ${mine}
    UNION ALL
    SELECT p.organization_id, p.record_id, 'transcription', ${n}, to_jsonb(p)
    FROM public.transcriptions p WHERE ${mine}
    UNION ALL
    SELECT p.organization_id, p.record_id, 'progress', ${n}, to_jsonb(p)
    FROM public.transcription_pages p WHERE ${mine}
    UNION ALL
    SELECT p.organization_id, p.record_id, 'position', 1, to_jsonb(p)
    FROM public.record_positions p WHERE ${mine}
    UNION ALL
    SELECT p.organization_id, p.record_id, 'care', p.version, to_jsonb(p)
    FROM public.record_care_needs p WHERE ${mine}
    UNION ALL
    SELECT p.organization_id, p.record_id, 'salvage', 1, to_jsonb(p)
    FROM public.salvage_priorities p WHERE ${mine}
    UNION ALL
    SELECT p.organization_id, p.record_id, 'copy', p.version, to_jsonb(p)
    FROM public.reproduction_details p WHERE ${mine}
    UNION ALL
    SELECT p.organization_id, p.scan_id, 'scan_place', 1, to_jsonb(p)
    FROM public.scan_order p
    WHERE p.organization_id = ${organizationId}::uuid AND p.scan_id = ${recordId}::uuid
    UNION ALL
    SELECT p.organization_id, p.record_id, 'stage', 1, to_jsonb(p)
    FROM public.record_stages p WHERE ${mine}`);
}

/**
 * Puts back what `keepRecordParts` kept, once the record's row is back, and
 * empties it. A page of a file removed since has nothing to be put on.
 */
export async function putRecordPartsBack(
  tx: Queryable,
  organizationId: OrganizationId,
  recordId: RecordId,
): Promise<void> {
  const from = (kind: string, table: ReturnType<typeof sql>) => sql`
    FROM public.deletion_record_parts p, jsonb_populate_record(NULL::${table}, p.content) r
    WHERE p.organization_id = ${organizationId}::uuid AND p.record_id = ${recordId}::uuid
      AND p.kind = ${kind}`;
  const onItsFile = sql`AND EXISTS (SELECT 1 FROM public.stored_files f
    WHERE f.organization_id = r.organization_id AND f.id = r.file_id)`;
  await tx.execute(sql`
    INSERT INTO public.transcription_openings (organization_id, record_id, site_id, opened_by,
                                               opened_at, columns)
    SELECT r.organization_id, r.record_id, r.site_id, r.opened_by, r.opened_at, r.columns
    ${from("opening", sql`public.transcription_openings`)}`);
  await tx.execute(sql`
    INSERT INTO public.transcriptions (organization_id, id, site_id, record_id, file_id, page, text,
                                       volunteer_name, volunteer_email, credit, received_at, state,
                                       reviewed_by, reviewed_at, review_note, table_data)
    SELECT r.organization_id, r.id, r.site_id, r.record_id, r.file_id, r.page, r.text,
           r.volunteer_name, r.volunteer_email, r.credit, r.received_at, r.state, r.reviewed_by,
           r.reviewed_at, r.review_note, r.table_data
    ${from("transcription", sql`public.transcriptions`)} ${onItsFile}`);
  await tx.execute(sql`
    INSERT INTO public.transcription_pages (organization_id, file_id, page, record_id, state,
                                            changed_at)
    SELECT r.organization_id, r.file_id, r.page, r.record_id, r.state, r.changed_at
    ${from("progress", sql`public.transcription_pages`)} ${onItsFile}
    ON CONFLICT (organization_id, file_id, page) DO NOTHING`);
  // What is kept beside it (S-1431), each as it was: a place on the map left
  // out here would show a record whose place was hidden.
  await tx.execute(sql`
    INSERT INTO public.record_positions
    SELECT r.* ${from("position", sql`public.record_positions`)}`);
  await tx.execute(sql`
    INSERT INTO public.record_care_needs
    SELECT r.* ${from("care", sql`public.record_care_needs`)} ORDER BY p.part`);
  await tx.execute(sql`
    INSERT INTO public.salvage_priorities (organization_id, record_id, priority, note, set_by, set_at)
    SELECT r.organization_id, r.record_id, r.priority, r.note, r.set_by, r.set_at
    ${from("salvage", sql`public.salvage_priorities`)}`);
  await tx.execute(sql`
    INSERT INTO public.reproduction_details
    SELECT r.* ${from("copy", sql`public.reproduction_details`)} ORDER BY p.part`);
  // Its place among its item's scans, unless another scan took it since.
  await tx.execute(sql`
    INSERT INTO public.scan_order
    SELECT r.* ${from("scan_place", sql`public.scan_order`)}
      AND EXISTS (SELECT 1 FROM public.records s
                  WHERE s.organization_id = r.organization_id AND s.id = r.scan_id
                    AND s.represents_id = r.item_id)
    ON CONFLICT DO NOTHING`);
  // Its work stage (S-1430a), unless the stage or its set was removed since.
  await tx.execute(sql`
    INSERT INTO public.record_stages (organization_id, record_id, stage_set_id, stage_key,
                                      entered_at, entered_by)
    SELECT r.organization_id, r.record_id, r.stage_set_id, r.stage_key, r.entered_at,
           (SELECT u.id FROM public.users u WHERE u.id = r.entered_by)
    ${from("stage", sql`public.record_stages`)}
      AND EXISTS (SELECT 1 FROM public.stage_sets s
                  WHERE s.organization_id = r.organization_id AND s.id = r.stage_set_id
                    AND s.definition -> 'stages' @> jsonb_build_array(
                          jsonb_build_object('key', r.stage_key)))`);
  await tx.execute(sql`
    DELETE FROM public.deletion_record_parts
    WHERE organization_id = ${organizationId}::uuid AND record_id = ${recordId}::uuid`);
}

/** Whether any of these records carries the NAGPRA mark (T-171b1), which goes with its row. */
export async function anyNagpraMark(
  db: Queryable,
  organizationId: OrganizationId,
  recordIds: readonly RecordId[],
): Promise<boolean> {
  const rows = await db.rows(sql`
    SELECT 1 FROM public.record_nagpra_marks
    WHERE organization_id = ${organizationId}::uuid AND record_id = ANY (${[...recordIds]}::uuid[])
    LIMIT 1`);
  return rows.length > 0;
}

/** Pages volunteers typed for these files that nobody has reviewed yet. */
export async function unreviewedPages(
  db: Queryable,
  organizationId: OrganizationId,
  fileIds: readonly string[],
): Promise<number> {
  if (fileIds.length === 0) return 0;
  const [row] = await db.rows<{ n: number }>(sql`
    SELECT count(*)::integer AS n FROM public.transcriptions
    WHERE organization_id = ${organizationId}::uuid AND state = 'pending'
      AND file_id = ANY (${[...fileIds]}::uuid[])`);
  return row?.n ?? 0;
}

/** Pages volunteers sent for this record, on whichever file, that nobody has reviewed yet. */
export async function unreviewedPagesOfRecord(
  db: Queryable,
  organizationId: OrganizationId,
  recordId: RecordId,
): Promise<number> {
  const [row] = await db.rows<{ n: number }>(sql`
    SELECT count(*)::integer AS n FROM public.transcriptions
    WHERE organization_id = ${organizationId}::uuid AND state = 'pending'
      AND record_id = ${recordId}::uuid`);
  return row?.n ?? 0;
}

/**
 * How many of these files have handwriting read on another computer that no
 * person has judged yet (T-217): their draft, and what someone has corrected
 * of it, would go with the file and not come back with it (S-1707).
 */
export async function handwritingDrafts(
  db: Queryable,
  organizationId: OrganizationId,
  fileIds: readonly string[],
): Promise<number> {
  if (fileIds.length === 0) return 0;
  const [row] = await db.rows<{ n: number }>(sql`
    SELECT count(*)::integer AS n FROM public.handwriting_pages
    WHERE organization_id = ${organizationId}::uuid AND state = 'draft'
      AND file_id = ANY (${[...fileIds]}::uuid[])`);
  return row?.n ?? 0;
}

/** Notes the files the record's deletion took, once its deletion version is stored. */
export async function noteDeletionFiles(
  tx: Queryable,
  organizationId: OrganizationId,
  recordId: RecordId,
  version: number,
  files: readonly { readonly id: string; readonly sha256: string }[],
): Promise<void> {
  if (files.length === 0) return;
  await tx.execute(sql`
    INSERT INTO public.deletion_files (organization_id, record_id, deletion_version, file_id, sha256)
    SELECT ${organizationId}::uuid, ${recordId}::uuid, ${version}, f.id, f.sha256
    FROM unnest(${files.map((f) => f.id)}::uuid[], ${files.map((f) => f.sha256)}::text[])
      AS f(id, sha256)`);
}

/** Ties the scans' deletions to their item's, once all are stored. */
export async function noteDeletedTogether(
  tx: Queryable,
  organizationId: OrganizationId,
  item: { readonly recordId: RecordId; readonly version: number },
  scans: readonly { readonly recordId: RecordId; readonly version: number }[],
): Promise<void> {
  if (scans.length === 0) return;
  await tx.execute(sql`
    INSERT INTO public.deletion_sets (organization_id, item_id, item_version, scan_id, scan_version)
    SELECT ${organizationId}::uuid, ${item.recordId}::uuid, ${item.version}, s.id, s.version
    FROM unnest(${scans.map((s) => s.recordId)}::uuid[], ${scans.map((s) => s.version)}::integer[])
      AS s(id, version)`);
}

/**
 * The scans deleted together with the item's deletion `version`, that are
 * still deleted by that same deletion, in ID order, with their titles and
 * home sites as deleted.
 */
export async function scansDeletedWith(
  db: Queryable,
  organizationId: OrganizationId,
  itemId: RecordId,
  version: number,
): Promise<
  readonly { readonly recordId: RecordId; readonly title: string; readonly siteId: string | null }[]
> {
  const rows = await db.rows<{ id: RecordId; title: string | null; site_id: string | null }>(sql`
    SELECT s.scan_id::text AS id, v.record ->> 'title' AS title, v.record ->> 'siteId' AS site_id
    FROM public.deletion_sets s
    JOIN public.record_versions v
      ON v.organization_id = s.organization_id AND v.record_id = s.scan_id
     AND v.version = s.scan_version
    WHERE s.organization_id = ${organizationId}::uuid AND s.item_id = ${itemId}::uuid
      AND s.item_version = ${version}
      AND NOT EXISTS (SELECT 1 FROM public.record_versions w
                      WHERE w.organization_id = s.organization_id AND w.record_id = s.scan_id
                        AND w.version > s.scan_version)
    ORDER BY s.scan_id`);
  return rows.map((r) =>
    Object.freeze({ recordId: r.id, title: r.title ?? "", siteId: r.site_id }),
  );
}

/** A file a deletion took, as it was (0617). */
export interface DeletionFile {
  readonly fileId: string;
  readonly sha256: string;
  readonly size: number;
  readonly mediaType: string;
  readonly claimedType: string | null;
  readonly name: string;
  readonly createdBy: string;
  readonly createdAt: string;
  /** The copy's own time when it was taken off (0039), if it was read. */
  readonly copyMtimeNs: bigint | null;
}

/** The files the record's deletion `version` took, oldest first. */
export async function filesDeletedWith(
  db: Queryable,
  organizationId: OrganizationId,
  recordId: RecordId,
  version: number,
): Promise<readonly DeletionFile[]> {
  const rows = await db.rows<{
    file_id: string;
    sha256: string;
    size: number;
    media_type: string;
    claimed_type: string | null;
    name: string;
    created_by: string;
    created_at: string;
    copy_mtime_ns: string | null;
  }>(sql`
    SELECT r.file_id::text AS file_id, r.sha256, r.byte_size::float8 AS size, r.media_type,
           r.claimed_type, r.original_name AS name, r.created_by,
           to_char(r.created_at AT TIME ZONE 'UTC', 'YYYY-MM-DD"T"HH24:MI:SS.MS"Z"') AS created_at,
           (SELECT e.copy_mtime_ns::text FROM public.stored_file_events e
            WHERE e.organization_id = r.organization_id AND e.record_id = r.record_id
              AND e.file_id = r.file_id AND e.kind = 'removed'
            ORDER BY e.occurred_at DESC LIMIT 1) AS copy_mtime_ns
    FROM public.deletion_files d
    JOIN public.removed_files r
      ON r.organization_id = d.organization_id AND r.file_id = d.file_id
    WHERE d.organization_id = ${organizationId}::uuid AND d.record_id = ${recordId}::uuid
      AND d.deletion_version = ${version}
    ORDER BY r.created_at, r.file_id`);
  return rows.map((r) =>
    Object.freeze({
      fileId: r.file_id,
      sha256: r.sha256,
      size: r.size,
      mediaType: r.media_type,
      claimedType: r.claimed_type,
      name: r.name,
      createdBy: r.created_by,
      createdAt: r.created_at,
      copyMtimeNs: r.copy_mtime_ns === null ? null : BigInt(r.copy_mtime_ns),
    }),
  );
}

/**
 * Puts back what `keepFileParts` kept of `oldId`, on the file attached again
 * as `newId`, and empties what was kept. A tag's person deleted since stays
 * tagged by name. A file whose text came back isn't read by the machine again.
 */
export async function putFilePartsBack(
  tx: Queryable,
  organizationId: OrganizationId,
  oldId: string,
  newId: string,
): Promise<void> {
  const [any] = await tx.rows<{ texts: number; parts: number }>(sql`
    SELECT count(*) FILTER (WHERE kind = 'text')::integer AS texts, count(*)::integer AS parts
    FROM public.deletion_file_parts
    WHERE organization_id = ${organizationId}::uuid AND file_id = ${oldId}::uuid`);
  if ((any?.parts ?? 0) === 0) return;
  const org = sql`${organizationId}::uuid`;
  const file = sql`${newId}::uuid`;
  const mine = (kind: string) =>
    sql`p.organization_id = ${org} AND p.file_id = ${oldId}::uuid AND p.kind = ${kind}`;
  await tx.execute(sql`
    INSERT INTO public.file_texts (organization_id, file_id, page, text, source, languages, engine,
                                   confidence, public, saved_by)
    SELECT ${org}, ${file}, r.page, r.text, r.source, r.languages, r.engine, r.confidence,
           r.public, r.saved_by
    FROM public.deletion_file_parts p, jsonb_populate_record(NULL::public.file_texts, p.content) r
    WHERE ${mine("text")}`);
  await tx.execute(sql`
    INSERT INTO public.file_text_words (organization_id, file_id, page, width, height, words)
    SELECT ${org}, ${file}, r.page, r.width, r.height, r.words
    FROM public.deletion_file_parts p,
         jsonb_populate_record(NULL::public.file_text_words, p.content) r
    -- Only the boxes that held for the page's text: put back, they are taken
    -- to hold for it as it is, and a person may have changed it since (S-1704).
    JOIN public.file_texts t
      ON t.organization_id = ${org} AND t.file_id = ${file} AND t.page = r.page
     AND md5(t.text) = r.text_md5
    WHERE ${mine("words")}`);
  await tx.execute(sql`
    INSERT INTO public.recording_tracks (organization_id, id, file_id, kind, language, label, vtt,
                                         cue_count, saved_by)
    SELECT ${org}, r.id, ${file}, r.kind, r.language, r.label, r.vtt, r.cue_count, r.saved_by
    FROM public.deletion_file_parts p,
         jsonb_populate_record(NULL::public.recording_tracks, p.content) r
    WHERE ${mine("track")}`);
  await tx.execute(sql`
    INSERT INTO public.image_adjustments (organization_id, file_id, record_id, recipe, adjusted_by)
    SELECT ${org}, ${file}, r.record_id, r.recipe, r.adjusted_by
    FROM public.deletion_file_parts p,
         jsonb_populate_record(NULL::public.image_adjustments, p.content) r
    WHERE ${mine("adjustment")}`);
  await tx.execute(sql`
    INSERT INTO public.old_maps (organization_id, file_id, georeference, shown, version, saved_by,
                                 saved_at)
    SELECT ${org}, ${file}, r.georeference, r.shown, r.version, u.id, r.saved_at
    FROM public.deletion_file_parts p
    CROSS JOIN LATERAL jsonb_populate_record(NULL::public.old_maps, p.content) r
    LEFT JOIN public.users u ON u.id = r.saved_by
    WHERE ${mine("old_map")}`);
  await tx.execute(sql`
    INSERT INTO public.photo_tags (organization_id, id, file_id, page, x, y, w, h, person_id, name,
                                   unidentified, note, staff_only, version, updated_by, created_at,
                                   updated_at)
    SELECT ${org}, r.id, ${file}, r.page, r.x, r.y, r.w, r.h, a.id,
           CASE WHEN r.person_id IS NULL OR a.id IS NOT NULL THEN r.name
                ELSE coalesce(nullif(btrim(left(regexp_replace(
                       (SELECT v.record ->> 'title' FROM public.record_versions v
                        WHERE v.organization_id = ${org} AND v.record_id = r.person_id
                        ORDER BY v.version DESC LIMIT 1), '[[:cntrl:]]', ' ', 'g'), 200)), ''), '?')
           END,
           r.unidentified, r.note, r.staff_only, r.version, u.id, r.created_at, r.updated_at
    FROM public.deletion_file_parts p
    CROSS JOIN LATERAL jsonb_populate_record(NULL::public.photo_tags, p.content) r
    LEFT JOIN public.records a
      ON a.organization_id = ${org} AND a.id = r.person_id AND a.kind = 'agent'
    LEFT JOIN public.users u ON u.id = r.updated_by
    WHERE ${mine("tag")}`);
  // For the record they were sent for, or the file's own when that one is gone.
  const sentFor = sql`coalesce(
      (SELECT a.id FROM public.records a WHERE a.organization_id = ${org} AND a.id = r.record_id),
      (SELECT f.record_id FROM public.stored_files f
       WHERE f.organization_id = ${org} AND f.id = ${file}))`;
  await tx.execute(sql`
    INSERT INTO public.transcriptions (organization_id, id, site_id, record_id, file_id, page, text,
                                       volunteer_name, volunteer_email, credit, received_at, state,
                                       reviewed_by, reviewed_at, review_note, table_data)
    SELECT ${org}, r.id, r.site_id, ${sentFor}, ${file}, r.page, r.text, r.volunteer_name,
           r.volunteer_email, r.credit, r.received_at, r.state, r.reviewed_by, r.reviewed_at,
           r.review_note, r.table_data
    FROM public.deletion_file_parts p,
         jsonb_populate_record(NULL::public.transcriptions, p.content) r
    WHERE ${mine("transcription")}`);
  await tx.execute(sql`
    INSERT INTO public.transcription_pages (organization_id, file_id, page, record_id, state,
                                            changed_at)
    SELECT ${org}, ${file}, r.page, ${sentFor}, r.state, r.changed_at
    FROM public.deletion_file_parts p,
         jsonb_populate_record(NULL::public.transcription_pages, p.content) r
    WHERE ${mine("progress")}`);
  if ((any?.texts ?? 0) > 0) {
    await tx.execute(sql`
      DELETE FROM public.file_text_wanted
      WHERE organization_id = ${org} AND file_id = ${file}`);
  }
  await tx.execute(sql`
    DELETE FROM public.deletion_file_parts
    WHERE organization_id = ${org} AND file_id = ${oldId}::uuid`);
}
