/**
 * The Deleted list: putting a deleted record back (S-556a, D-586, 0586).
 *
 * A deletion (record-delete.ts, T-032, D-067) removes the record row and
 * stores its deletion version: the record exactly as it was, who, when and
 * why. History was never removed and still isn't. For the install's
 * days to restore (the System setting `deletedRecordDays`, 30 when not set)
 * the record is in the Deleted list and can be put back; after that the
 * database refuses its restore, for every writer, and the hourly cleanup
 * marks the deletion final (`markFinalDeletions`, S-584, 0616), so raising
 * the days later never brings it back: it is gone for good (its history
 * stays, as before).
 *
 * **What comes back.** The record row as the deletion version holds it,
 * as a draft (whatever state it was deleted in; a published record is
 * never deleted), at the version number after its deletion, with a
 * `restore` version: the deletion and the restore both show in its History
 * and in the audit trail. Links in its fields to records that still exist
 * come back as they were; links to records deleted since are dropped, and
 * which fields lost them is reported (`droppedLinks`); a place named in a
 * place field keeps its name and address, and loses only the link (S-1652,
 * 1482). Its term usages are
 * rebuilt by the service (`refreshRecordTerms`), as after any save, and its
 * TK and BC Labels and Notices are put back from their log (T-173a), and
 * so is its NAGPRA mark (T-171b1, S-942): the mark goes with the row, and
 * its log's last entry is the mark it carried when it was deleted (since
 * S-953 a marked record isn't deleted at all). Its opening for transcription,
 * and what volunteers sent for it, come back too (S-953, 1000), and so do its
 * own place on the map, care needs, rescue priority, details as a copy and
 * place among its item's scans, each as it was (S-1431, 1170), and its work
 * stage while there still is one (S-1430a, 1171). A cultural protocol or a hidden flag never needs putting back: a record
 * holding one isn't deleted (record-delete.ts, D-586).
 *
 * **Its numbers (S-717).** A record holding numbers is deleted only with
 * them (the service's `dropNumbers`: an import's undo, or a person who
 * confirmed it), so the version before its deletion holds them; they are
 * saved again with the row, and the restore version shows them. A number
 * another record took since refuses the restore (`number_taken`), as do
 * numbers today's types refuse (`numbers_changed`). Numbers taken off
 * through an identifier save before the deletion stay off.
 *
 * **Its scans and files (S-929, D-930).** A person who deletes an item may
 * delete its scans and their files with it (deletion-files.ts): the service
 * then puts each back after it, in the same transaction.
 *
 * **What a deletion never took, so needs nothing here.** A record is
 * deleted only once nothing needs it (record-delete.ts): no units filed
 * under it, no scans of it, no files, no links to it, no role grants.
 * Files removed before its deletion went their own way (S-052's purge)
 * and are added again like any file. Shares, site showings and the other rows a deletion
 * ends through their foreign keys are not brought back (D-586).
 *
 * **Refused, storing nothing:** a record that is not in the Deleted list
 * (`not_deleted`: never deleted, restored already, or another
 * organization's), one deleted longer ago than the days (`too_late`), one
 * whose unit or collection, or whose represented record, was deleted since
 * (`parent_gone`, `represented_gone`: restore that first), and one that no
 * longer passes today's checks (its template, record type or field rules
 * changed since; fixed messages, D-065, since a refusal must not quote the
 * old values).
 *
 * Runs in a savepoint of the caller's transaction, Read Committed, holding
 * the organization's arrangement lock (0006) to COMMIT: restores and moves
 * take turns, and a second restore of the same record finds it restored.
 * The service checks who may restore (D-586) and reads only what they may.
 * STAFF ONLY.
 */
import {
  isOrganizationId,
  isRecordId,
  issue,
  sameJson,
  type CatalogRecord,
  type Issue,
  type OrganizationId,
  type RecordId,
  type SiteId,
  type UserId,
  type Validated,
} from "@oculus/core";
import { deleteInBatches, type CleanupBatches } from "./batched-delete.js";
import { columnsOf, inSavepoint, readTemplate } from "./catalog.js";
import { writeRecordLabels, type StoredCulturalLabel } from "./cultural-labels.js";
import type { Queryable } from "./client.js";
import { writeNagpraMark } from "./nagpra.js";
import { fixedMessages, linkedIds, recordCheckIssues } from "./record-checks.js";
import { readVersion, validateRecordChange } from "./record-versions.js";
import { sql } from "./sql.js";

/** The most entries one read of the Deleted list returns. */
export const MAX_DELETED_LISTED = 200;

/** One record in the Deleted list. */
export interface DeletedRecord {
  readonly recordId: RecordId;
  /** Its title, kind and home site as deleted. */
  readonly title: string;
  readonly kind: string;
  readonly siteId: SiteId | null;
  /** Its deletion version's number. */
  readonly version: number;
  /** Who deleted it (`user:<id>` or `system:<name>`) and why, if said. */
  readonly actor: string;
  readonly reason?: string;
  /** When it was deleted, and the last moment it can be restored, in core's form. */
  readonly deletedAt: string;
  readonly restoreUntil: string;
  /** The scans deleted together with it, and every file the deletion took (S-929): back with it. */
  readonly scans: number;
  readonly files: number;
}

/** A restored record, and what could not come back with it. */
export interface RestoredRecord {
  readonly record: CatalogRecord;
  /** The restore version's number (one past the deletion's). */
  readonly version: number;
  readonly recordedAt: string;
  /** The deletion version it undid. */
  readonly deletedVersion: number;
  /** Fields whose links named records deleted since, and how many were dropped from each. */
  readonly droppedLinks: readonly { readonly field: string; readonly count: number }[];
}

function refused(path: readonly (string | number)[], code: string, message: string) {
  return { ok: false as const, issues: [issue(path, code, message)] };
}

/** The days a deletion can be undone, as the database counts them (0586). */
export async function deletedRecordDays(db: Queryable): Promise<number> {
  const [row] = await db.rows<{ days: number }>(sql`SELECT public.deleted_record_days() AS days`);
  return row?.days ?? 30;
}

/**
 * The organization's records that can still be restored, newest deletion
 * first: on `sites` (their home site as deleted), or every one with
 * `"all"` (a system manager, who also sees records on no site). `before`
 * pages: the `deletedAt` and record ID of the last entry of the page before.
 */
export async function listDeletedRecords(
  db: Queryable,
  organizationId: OrganizationId,
  options: {
    readonly sites: readonly SiteId[] | "all";
    readonly limit?: number;
    readonly before?: { readonly deletedAt: string; readonly recordId: RecordId };
  },
): Promise<readonly DeletedRecord[]> {
  if (!isOrganizationId(organizationId)) return [];
  const limit = Math.min(Math.max(Math.trunc(options.limit ?? 50), 1), MAX_DELETED_LISTED);
  const all = options.sites === "all";
  const sites = all ? [] : [...options.sites];
  if (!all && sites.length === 0) return [];
  const before = options.before;
  const rows = await db.rows<{
    record_id: RecordId;
    title: string | null;
    kind: string | null;
    site_id: string | null;
    version: number;
    actor: string;
    reason: string | null;
    deleted_at: string;
    restore_until: string;
    scans: number;
    files: number;
  }>(sql`
    SELECT v.record_id::text AS record_id, v.record ->> 'title' AS title,
           v.record ->> 'kind' AS kind, v.record ->> 'siteId' AS site_id, v.version, v.actor,
           v.reason,
           to_char(v.recorded_at AT TIME ZONE 'UTC', 'YYYY-MM-DD"T"HH24:MI:SS.MS"Z"') AS deleted_at,
           to_char((v.recorded_at + make_interval(days => public.deleted_record_days()))
                     AT TIME ZONE 'UTC', 'YYYY-MM-DD"T"HH24:MI:SS.MS"Z"') AS restore_until,
           (SELECT count(*)::integer FROM public.deletion_sets s
            WHERE s.organization_id = v.organization_id AND s.item_id = v.record_id
              AND s.item_version = v.version) AS scans,
           (SELECT count(*)::integer FROM public.deletion_files x
            WHERE x.organization_id = v.organization_id
              AND ((x.record_id = v.record_id AND x.deletion_version = v.version)
                OR (x.record_id, x.deletion_version) IN (
                  SELECT s.scan_id, s.scan_version FROM public.deletion_sets s
                  WHERE s.organization_id = v.organization_id AND s.item_id = v.record_id
                    AND s.item_version = v.version))) AS files
    FROM public.record_versions v
    WHERE v.organization_id = ${organizationId}::uuid
      AND v.action = 'delete'
      AND v.recorded_at >= now() - make_interval(days => public.deleted_record_days())
      AND NOT EXISTS (SELECT 1 FROM public.final_deletions f
                      WHERE f.organization_id = v.organization_id
                        AND f.record_id = v.record_id AND f.deletion_version = v.version)
      AND NOT EXISTS (SELECT 1 FROM public.record_versions w
                      WHERE w.organization_id = v.organization_id
                        AND w.record_id = v.record_id AND w.version > v.version)
      -- A scan deleted with its item comes back with it (S-929), so it is
      -- listed on its own only once the item is back without it.
      AND NOT EXISTS (SELECT 1 FROM public.deletion_sets s
                      WHERE s.organization_id = v.organization_id
                        AND s.scan_id = v.record_id AND s.scan_version = v.version
                        AND NOT EXISTS (SELECT 1 FROM public.record_versions i
                                        WHERE i.organization_id = s.organization_id
                                          AND i.record_id = s.item_id
                                          AND i.version > s.item_version))
      AND (${all}::boolean OR (v.record ->> 'siteId') = ANY (${sites}::text[]))
      AND (${before?.deletedAt ?? null}::timestamptz IS NULL
           OR (v.recorded_at, v.record_id) < (${before?.deletedAt ?? null}::timestamptz,
                                              ${before?.recordId ?? null}::uuid))
    ORDER BY v.recorded_at DESC, v.record_id DESC
    LIMIT ${limit}`);
  return rows.map((r) =>
    Object.freeze({
      recordId: r.record_id,
      title: r.title ?? "",
      kind: r.kind ?? "",
      siteId: (r.site_id ?? null) as SiteId | null,
      version: r.version,
      actor: r.actor,
      ...(r.reason === null ? {} : { reason: r.reason }),
      deletedAt: r.deleted_at,
      restoreUntil: r.restore_until,
      scans: r.scans,
      files: r.files,
    }),
  );
}

/** Whether the purge (S-052) deleted the copy of `removed_files` row `f` and nothing keeps it. */
const COPY_PURGED = sql`EXISTS (
        SELECT 1 FROM (
          SELECT p.kind FROM public.file_purge_steps p
          WHERE p.organization_id = f.organization_id AND p.sha256 = f.sha256
          ORDER BY p.occurred_at DESC, p.id DESC LIMIT 1) newest
        WHERE newest.kind = 'deleted'
          AND NOT public.stored_content_kept(f.organization_id, f.sha256))`;

/**
 * Whether `removed_files` row `f` can never be taken back (S-1010), by
 * `returnableFiles`' rules: its copy is purged; its record holds the content
 * again, or let go of it again later (then that one is offered); or it was
 * taken off over the install's days ago and its record's latest deletion
 * doesn't offer it: none within the days after, or one that is final. A file
 * a deletion took waits for that deletion instead while it can be undone.
 */
const NEVER_BACK = sql`NOT EXISTS (
          SELECT 1 FROM public.deletion_files t
          WHERE t.organization_id = f.organization_id AND t.file_id = f.file_id
            AND NOT EXISTS (SELECT 1 FROM public.record_versions w
                            WHERE w.organization_id = t.organization_id
                              AND w.record_id = t.record_id AND w.version > t.deletion_version))
        AND (${COPY_PURGED}
          OR EXISTS (SELECT 1 FROM public.stored_files s
                     WHERE s.organization_id = f.organization_id AND s.record_id = f.record_id
                       AND s.sha256 = f.sha256)
          OR EXISTS (SELECT 1 FROM public.removed_files g
                     WHERE g.organization_id = f.organization_id AND g.record_id = f.record_id
                       AND g.sha256 = f.sha256 AND g.removed_at > f.removed_at)
          OR (f.removed_at < now() - make_interval(days => public.deleted_record_days())
              AND NOT EXISTS (
                SELECT 1 FROM (
                  SELECT v.version, v.recorded_at FROM public.record_versions v
                  WHERE v.organization_id = f.organization_id AND v.record_id = f.record_id
                    AND v.action = 'delete'
                  ORDER BY v.version DESC LIMIT 1) d
                WHERE f.removed_at < d.recorded_at + interval '1 millisecond'
                  AND f.removed_at >=
                      d.recorded_at - make_interval(days => public.deleted_record_days())
                  AND NOT EXISTS (SELECT 1 FROM public.final_deletions x
                                  WHERE x.organization_id = f.organization_id
                                    AND x.record_id = f.record_id
                                    AND x.deletion_version = d.version))))`;

/**
 * Marks every deletion past the days as final (S-584, D-589, 0616): the
 * hourly cleanup's step, so raising `deletedRecordDays` later never brings
 * one back and the database refuses its restore. A deletion is marked only
 * while it is its record's latest version (a restored record isn't deleted).
 * In the cleanup's batches (S-170); returns how many were marked. History
 * stays whole (D-067); only what was kept of its files' texts, captions and
 * tags for a restore goes (S-929).
 */
export async function markFinalDeletions(
  db: Queryable,
  batches: CleanupBatches = {},
): Promise<number> {
  const marked = await deleteInBatches(
    db,
    (limit) => sql`
      INSERT INTO public.final_deletions (organization_id, record_id, deletion_version)
      SELECT v.organization_id, v.record_id, v.version
      FROM public.record_versions v
      WHERE v.action = 'delete'
        AND v.recorded_at < now() - make_interval(days => public.deleted_record_days())
        AND NOT EXISTS (SELECT 1 FROM public.final_deletions f
                        WHERE f.organization_id = v.organization_id
                          AND f.record_id = v.record_id AND f.deletion_version = v.version)
        AND NOT EXISTS (SELECT 1 FROM public.record_versions w
                        WHERE w.organization_id = v.organization_id
                          AND w.record_id = v.record_id AND w.version > v.version)
      LIMIT ${limit}
      ON CONFLICT DO NOTHING`,
    batches,
  );
  // What was kept of the files a final deletion took (S-929) goes with it.
  await deleteInBatches(
    db,
    (limit) => sql`
      DELETE FROM public.deletion_file_parts p
      WHERE (p.organization_id, p.file_id, p.kind, p.part) IN (
        SELECT q.organization_id, q.file_id, q.kind, q.part
        FROM public.deletion_file_parts q
        JOIN public.deletion_files d
          ON d.organization_id = q.organization_id AND d.file_id = q.file_id
        JOIN public.final_deletions f
          ON f.organization_id = d.organization_id AND f.record_id = d.record_id
         AND f.deletion_version = d.deletion_version
        LIMIT ${limit})`,
    batches,
  );
  // Or of one taken off by itself (S-1010) that can't be taken back any more.
  await deleteInBatches(
    db,
    (limit) => sql`
      DELETE FROM public.deletion_file_parts p
      WHERE (p.organization_id, p.file_id, p.kind, p.part) IN (
        SELECT q.organization_id, q.file_id, q.kind, q.part
        FROM public.deletion_file_parts q
        JOIN public.removed_files f
          ON f.organization_id = q.organization_id AND f.file_id = q.file_id
        WHERE ${NEVER_BACK}
        LIMIT ${limit})`,
    batches,
  );
  // And what was kept of the record's own (S-953).
  await deleteInBatches(
    db,
    (limit) => sql`
      DELETE FROM public.deletion_record_parts p
      WHERE (p.organization_id, p.record_id, p.kind, p.part) IN (
        SELECT q.organization_id, q.record_id, q.kind, q.part
        FROM public.deletion_record_parts q
        JOIN public.final_deletions f
          ON f.organization_id = q.organization_id AND f.record_id = q.record_id
        LIMIT ${limit})`,
    batches,
  );
  return marked;
}

/**
 * The deletion a restore would undo: the record's latest version, if it is
 * its deletion and still within the days (module header). `undefined` for
 * a record not in the Deleted list; `too_late` once past the days.
 */
export async function readDeletion(
  db: Queryable,
  organizationId: OrganizationId,
  recordId: RecordId,
): Promise<
  | { readonly ok: true; readonly version: number; readonly siteId: SiteId | null }
  | { readonly ok: false; readonly code: "not_deleted" }
  | { readonly ok: false; readonly code: "too_late"; readonly siteId: SiteId | null }
> {
  if (!isOrganizationId(organizationId) || !isRecordId(recordId)) {
    return { ok: false, code: "not_deleted" };
  }
  const [last] = await db.rows<{
    version: number;
    action: string;
    site_id: string | null;
    in_time: boolean;
    living: boolean;
  }>(sql`
    SELECT v.version, v.action, v.record ->> 'siteId' AS site_id,
           v.recorded_at >= now() - make_interval(days => public.deleted_record_days())
             AND NOT EXISTS (SELECT 1 FROM public.final_deletions f
                             WHERE f.organization_id = v.organization_id
                               AND f.record_id = v.record_id
                               AND f.deletion_version = v.version) AS in_time,
           EXISTS (SELECT 1 FROM public.records r
                   WHERE r.organization_id = v.organization_id AND r.id = v.record_id) AS living
    FROM public.record_versions v
    WHERE v.organization_id = ${organizationId}::uuid AND v.record_id = ${recordId}::uuid
    ORDER BY v.version DESC
    LIMIT 1`);
  if (last?.action !== "delete" || last.living) {
    return { ok: false, code: "not_deleted" };
  }
  if (!last.in_time) {
    return { ok: false, code: "too_late", siteId: (last.site_id ?? null) as SiteId | null };
  }
  return { ok: true, version: last.version, siteId: (last.site_id ?? null) as SiteId | null };
}

const NOT_DELETED =
  "This record is not in the Deleted list (restored already, or never deleted). Read the list again.";
const TOO_LATE =
  "This record was deleted longer ago than the days a deletion can be undone; it is gone for good.";

/**
 * Puts the deleted record back as a draft (module header), stored as a
 * `restore` version by `change.actor`, with an optional `change.reason`.
 */
export async function restoreDeletedRecord(
  db: Queryable,
  organizationId: OrganizationId,
  recordId: RecordId,
  change: { readonly actor: string; readonly reason?: string },
  options: { readonly now?: Date } = {},
): Promise<Validated<RestoredRecord>> {
  if (!isOrganizationId(organizationId)) {
    return refused(
      ["organizationId"],
      "invalid_organization",
      "The organization ID must be a lowercase version 4 UUID.",
    );
  }
  if (!isRecordId(recordId)) {
    return refused(["recordId"], "invalid_id", "The record ID must be a lowercase version 4 UUID.");
  }
  const who = validateRecordChange({
    actor: change.actor,
    ...(change.reason === undefined ? {} : { reason: change.reason }),
  });
  if (!who.ok) {
    return {
      ok: false,
      issues: who.issues.map((i) => issue(["change", ...i.path], i.code, i.message)),
    };
  }
  const now = options.now ?? new Date();
  if (Number.isNaN(now.getTime())) {
    return refused(["now"], "invalid_time", "The clock gave an invalid time.");
  }
  const org = organizationId;
  return inSavepoint(db, "restore", async (): Promise<Validated<RestoredRecord>> => {
    // Restores and moves take turns (module header): Read Committed, so
    // each statement after the lock sees what committed while it waited.
    await db.execute(sql`SELECT public.arrangement_require_read_committed()`);
    await db.execute(sql`SELECT public.arrangement_lock(${org}::uuid)`);
    const deletion = await readDeletion(db, org, recordId);
    if (!deletion.ok) {
      return deletion.code === "too_late"
        ? refused(["recordId"], "too_late", TOO_LATE)
        : refused(["recordId"], "not_deleted", NOT_DELETED);
    }
    const stored = await readVersion(db, org, recordId, deletion.version);
    if (stored === undefined) return refused(["recordId"], "not_deleted", NOT_DELETED);
    if (!stored.ok) return { ok: false, issues: fixedMessages(stored.issues, []) };
    const was = stored.value.record;

    // What it points at, as it is now; locked so none goes before COMMIT.
    const parentId =
      was.kind === "archival_unit" || was.kind === "object" ? was.parentId : undefined;
    const represents = was.kind === "digital_asset" ? was.represents : undefined;
    const pointed = [
      ...new Set([
        ...linkedIds(was),
        ...(parentId === undefined ? [] : [parentId]),
        ...(represents === undefined ? [] : [represents]),
      ]),
    ]
      .filter((id) => id !== recordId)
      .sort();
    const living = new Set(
      (
        await db.rows<{ id: string }>(sql`
          SELECT id::text AS id FROM public.records
          WHERE organization_id = ${org}::uuid AND id = ANY (${pointed}::uuid[])
          ORDER BY id
          FOR KEY SHARE`)
      ).map((r) => r.id),
    );
    living.add(recordId);
    if (parentId !== undefined && !living.has(parentId)) {
      return refused(
        ["parentId"],
        "parent_gone",
        "The unit or collection this record was filed in was deleted too. Restore that first.",
      );
    }
    if (represents !== undefined && !living.has(represents)) {
      return refused(
        ["represents"],
        "represented_gone",
        "The record this was a scan or recording of was deleted too. Restore that first.",
      );
    }
    // A place's name was written for the person who reads it: only its link goes.
    const template = await readTemplate(db, org, was.templateKey);
    const places = new Set(
      template?.ok === true
        ? template.value.template.fields.filter((f) => f.kind === "place").map((f) => f.key)
        : [],
    );
    const { fields, dropped } = withoutLinksTo(was.fields, living, places);
    const candidate = {
      ...was,
      fields,
      updatedAt: later(was.updatedAt, now.toISOString()),
    } as CatalogRecord;
    const r = candidate;
    const c = columnsOf(r);
    const version = deletion.version + 1;
    await db.execute(sql`
      INSERT INTO public.records (
        id, organization_id, site_id, kind, template_key, record_type_key, title,
        level, parent_id, media_type, represents_id, agent_type, latitude, longitude,
        fields, created_at, updated_at, version, workflow_state
      ) VALUES (
        ${r.id}::uuid, ${r.organizationId}::uuid, ${r.siteId ?? null}::uuid, ${r.kind},
        ${r.templateKey}, ${r.recordTypeKey ?? null}, ${r.title},
        ${c.level}, ${c.parentId}::uuid, ${c.mediaType}, ${c.represents}::uuid, ${c.agentType},
        ${c.lat}::double precision, ${c.lng}::double precision,
        ${JSON.stringify(r.fields)}::jsonb, ${r.createdAt}::timestamptz,
        ${r.updatedAt}::timestamptz, ${version}, 'draft'
      )`);
    // Its numbers back (S-717): a record deleted with its numbers (an
    // import's undo, or a person who confirmed it) held them in the version
    // before its deletion. Each must still be free.
    const numbers = await putNumbersBack(db, org, recordId, deletion.version);
    if (!numbers.ok) return numbers;
    // Today's checks, with the row and its numbers back (its identifier
    // fields are read against the numbers it holds). A refusal rolls the row
    // and the numbers back with the savepoint.
    // A calculated field comes back as it was (S-1651): its template's sums
    // may have changed since, for this record as for every living one, and
    // the next save fills it in again. Nobody can type it, so a refusal
    // would lose the record for good.
    const problems: Issue[] = (
      await recordCheckIssues(db, candidate, undefined, {
        messages: "fixed",
        identifierFields: true,
      })
    ).filter((i) => i.code !== "calculated_mismatch");
    if (problems.length > 0) return { ok: false, issues: problems };
    const [written] = await db.rows<{ version: number; recorded_at: string }>(sql`
      INSERT INTO public.record_versions (organization_id, record_id, version, record, actor,
                                          reason, action)
      SELECT organization_id, id, version, public.record_snapshot(rec), ${who.value.actor},
             ${who.value.reason ?? null}, 'restore'
      FROM public.records rec
      WHERE organization_id = ${org}::uuid AND id = ${recordId}::uuid
      RETURNING version,
        to_char(recorded_at AT TIME ZONE 'UTC', 'YYYY-MM-DD"T"HH24:MI:SS.MS"Z"') AS recorded_at`);
    if (written === undefined) throw new Error("The restore version was not stored.");
    await restoreLabels(db, org, recordId, who.value.actor);
    await restoreNagpraMark(db, org, recordId, who.value.actor);
    // Its community records (T-174), each waiting for its review again.
    await (await import("./deletion-files.js")).putRecordPartsBack(db, org, recordId);
    await (
      await import("./community-records.js")
    ).restoreCommunityRecords(db, org, recordId, who.value.actor);
    return {
      ok: true,
      value: Object.freeze({
        record: r,
        version: written.version,
        recordedAt: written.recorded_at,
        deletedVersion: deletion.version,
        droppedLinks: Object.freeze(dropped),
      }),
    };
  });
}

const NUMBER_TAKEN =
  "One of this record's numbers was given to another record after it was deleted. Take the number off that record first, then restore this one.";
const NUMBERS_CHANGED =
  "This record's numbers don't pass today's identifier rules (a type was changed or removed since). Fix the identifier types first, then restore it.";

/** A version's `identifiers` snapshot (0123) as an identifier save's lists. */
export function numbersOfSnapshot(snapshot: unknown): {
  readonly current: readonly { type: string; value: string; primary: boolean }[];
  readonly former: readonly { type: string; value: string; retiredAt?: string; note?: string }[];
} {
  const current: { type: string; value: string; primary: boolean }[] = [];
  const former: { type: string; value: string; retiredAt?: string; note?: string }[] = [];
  if (typeof snapshot !== "object" || snapshot === null || Array.isArray(snapshot)) {
    return { current, former };
  }
  for (const type of Object.keys(snapshot).sort()) {
    const held = (snapshot as Record<string, unknown>)[type];
    if (typeof held !== "object" || held === null) continue;
    const { current: now, former: before } = held as { current?: unknown; former?: unknown };
    for (const item of Array.isArray(now) ? (now as unknown[]) : []) {
      const { value, primary } = (item ?? {}) as { value?: unknown; primary?: unknown };
      if (typeof value === "string") current.push({ type, value, primary: primary === true });
    }
    for (const item of Array.isArray(before) ? (before as unknown[]) : []) {
      const { value, retiredAt, note } = (item ?? {}) as Record<string, unknown>;
      if (typeof value !== "string") continue;
      former.push({
        type,
        value,
        ...(typeof retiredAt === "string" ? { retiredAt } : {}),
        ...(typeof note === "string" ? { note } : {}),
      });
    }
  }
  return { current, former };
}

/**
 * The numbers the record held in the version before its deletion, saved
 * again (S-717). None to put back (taken off before the deletion, or held
 * before versions kept numbers, 0123) is nothing to do. Refused with a fixed
 * message, never quoting a number: `number_taken` when another record holds
 * one now, `numbers_changed` when they no longer pass the types' rules.
 */
async function putNumbersBack(
  db: Queryable,
  organizationId: OrganizationId,
  recordId: RecordId,
  deletionVersion: number,
): Promise<Validated<number>> {
  const [before] = await db.rows<{ identifiers: unknown }>(sql`
    SELECT identifiers FROM public.record_versions
    WHERE organization_id = ${organizationId}::uuid AND record_id = ${recordId}::uuid
      AND version = ${deletionVersion - 1}`);
  const { current, former } = numbersOfSnapshot(before?.identifiers);
  if (current.length === 0 && former.length === 0) return { ok: true, value: 0 };
  const { saveRecordIdentifiers } = await import("./identifiers.js");
  const saved = await saveRecordIdentifiers(db, { organizationId, recordId, current, former });
  if (saved.ok) return { ok: true, value: current.length + former.length };
  return saved.issues.some((i) => i.code === "not_unique")
    ? refused(["identifiers"], "number_taken", NUMBER_TAKEN)
    : refused(["identifiers"], "numbers_changed", NUMBERS_CHANGED);
}

/**
 * The record's TK and BC Labels and Notices (T-173a) as its label log last
 * set them, put back: they went with the row at its deletion (their foreign
 * key), and the log outlives it. Logged as a change by the restorer (or, for
 * a job, by whoever set them last).
 */
async function restoreLabels(
  db: Queryable,
  organizationId: OrganizationId,
  recordId: RecordId,
  actor: string,
): Promise<void> {
  const [last] = await db.rows<{ labels: unknown; actor_id: string }>(sql`
    SELECT labels, actor_id::text AS actor_id FROM public.record_label_events
    WHERE organization_id = ${organizationId}::uuid AND record_id = ${recordId}::uuid
    ORDER BY occurred_at DESC, id DESC
    LIMIT 1`);
  if (last === undefined || !Array.isArray(last.labels) || last.labels.length === 0) return;
  const text = (x: unknown): string => (typeof x === "string" ? x : "");
  const maybe = (x: unknown): string | null => (typeof x === "string" ? x : null);
  const labels: StoredCulturalLabel[] = [];
  for (const item of last.labels as unknown[]) {
    if (typeof item !== "object" || item === null || Array.isArray(item)) continue;
    const v = item as Record<string, unknown>;
    if (typeof v.code !== "string") continue;
    labels.push({
      code: v.code,
      community: text(v.community),
      text: text(v.text),
      language: maybe(v.language),
      projectId: maybe(v.projectId),
    });
  }
  const user = actor.startsWith("user:") ? actor.slice(5) : last.actor_id;
  await writeRecordLabels(db, organizationId, recordId, labels, user as UserId);
}

/**
 * The NAGPRA mark the record carried when it was deleted (S-942), put back
 * from its log's last entry (0595: the log outlives the row, and a deletion
 * writes nothing to it), as a new change by the person restoring it. None
 * (never marked, or unmarked before the deletion) is nothing to do.
 */
async function restoreNagpraMark(
  db: Queryable,
  organizationId: OrganizationId,
  recordId: RecordId,
  actor: string,
): Promise<void> {
  const [last] = await db.rows<{
    category: string | null;
    note: string | null;
    handling: string | null;
    actor_id: string;
  }>(sql`
    SELECT category, note, handling, actor_id::text AS actor_id
    FROM public.record_nagpra_events
    WHERE organization_id = ${organizationId}::uuid AND record_id = ${recordId}::uuid
    ORDER BY occurred_at DESC, id DESC
    LIMIT 1`);
  if (last === undefined || last.category === null) return;
  const user = actor.startsWith("user:") ? actor.slice(5) : last.actor_id;
  await writeNagpraMark(
    db,
    organizationId,
    recordId,
    { category: last.category, note: last.note ?? "", handling: last.handling ?? "" },
    user as UserId,
  );
}

/**
 * `fields` without the link values (`{ recordId }` items, single or in a
 * list, at a field's top level as `linkedIds` reads them) whose record is
 * not in `living`. A field left with no value at all is left out. In the
 * fields `places` names, a value with a name keeps it and loses its
 * `recordId` only (S-1652), unless the list holds that name already.
 */
export function withoutLinksTo(
  fields: CatalogRecord["fields"],
  living: ReadonlySet<string>,
  places: ReadonlySet<string> = new Set(),
): {
  readonly fields: CatalogRecord["fields"];
  readonly dropped: { readonly field: string; readonly count: number }[];
} {
  const out: Record<string, unknown> = {};
  const dropped: { field: string; count: number }[] = [];
  const dead = (item: unknown): boolean => {
    if (typeof item !== "object" || item === null || Array.isArray(item)) return false;
    const id = (item as Readonly<Record<string, unknown>>).recordId;
    return isRecordId(id) && !living.has(id);
  };
  /** A place without its link: its name, and its address if it has one. */
  const unlinked = (item: unknown): unknown => {
    const { label, uri } = item as Readonly<Record<string, unknown>>;
    return uri === undefined ? { label } : { label, uri };
  };
  for (const [key, value] of Object.entries(fields)) {
    if (Array.isArray(value)) {
      const list = value as readonly unknown[];
      const count = list.filter(dead).length;
      if (count > 0) dropped.push({ field: key, count });
      const kept: unknown[] = [];
      for (const item of list) {
        if (!dead(item)) kept.push(item);
        else if (places.has(key)) {
          const place = unlinked(item) as CatalogRecord["fields"][string];
          const twice = [...list.filter((other) => !dead(other)), ...kept].some((other) =>
            sameJson(other as CatalogRecord["fields"][string], place),
          );
          if (!twice) kept.push(place);
        }
      }
      if (kept.length > 0) out[key] = kept;
    } else if (dead(value)) {
      dropped.push({ field: key, count: 1 });
      if (places.has(key)) out[key] = unlinked(value);
    } else {
      out[key] = value;
    }
  }
  dropped.sort((a, b) => (a.field < b.field ? -1 : a.field > b.field ? 1 : 0));
  return { fields: out as CatalogRecord["fields"], dropped };
}

function later(a: string, b: string): string {
  return a > b ? a : b;
}

/** A file removed from a record in the days before its deletion (S-582). */
export interface ReturnableFile {
  /** The removed row's ID. */
  readonly fileId: string;
  readonly sha256: string;
  readonly size: number;
  readonly mediaType: string;
  readonly claimedType: string | null;
  readonly name: string;
  readonly createdBy: string;
  readonly removedAt: string;
}

/** The most files one restored record is offered back. */
export const MAX_RETURNABLE_FILES = 100;

/**
 * The files a restored record may take back (S-582, D-591, 0617): those
 * removed from it in the install's days (`deletedRecordDays`) before the
 * deletion its newest restore undid, as `removed_files` kept them, whose
 * content it doesn't hold again since and whose copy S-052's purge hasn't
 * deleted (a copy in the trash still counts: an attach puts it back). The
 * copy on disk is checked again when one is taken back (the service).
 * Empty for a record never restored, or one deleted again since.
 */
export async function returnableFiles(
  db: Queryable,
  organizationId: OrganizationId,
  recordId: RecordId,
): Promise<readonly ReturnableFile[]> {
  if (!isOrganizationId(organizationId) || !isRecordId(recordId)) return [];
  const rows = await db.rows<{
    file_id: string;
    sha256: string;
    size: number;
    media_type: string;
    claimed_type: string | null;
    name: string;
    created_by: string;
    removed_at: string;
  }>(sql`
    WITH restored AS (
      SELECT d.recorded_at AS deleted_at
      FROM public.record_versions r
      JOIN public.record_versions d
        ON d.organization_id = r.organization_id AND d.record_id = r.record_id
       AND d.version = r.version - 1 AND d.action = 'delete'
      WHERE r.organization_id = ${organizationId}::uuid AND r.record_id = ${recordId}::uuid
        AND r.action = 'restore'
        AND EXISTS (SELECT 1 FROM public.records x
                    WHERE x.organization_id = r.organization_id AND x.id = r.record_id)
      ORDER BY r.version DESC
      LIMIT 1
    )
    SELECT DISTINCT ON (f.sha256) f.file_id::text AS file_id, f.sha256,
           f.byte_size::float8 AS size, f.media_type, f.claimed_type, f.original_name AS name,
           f.created_by,
           to_char(f.removed_at AT TIME ZONE 'UTC', 'YYYY-MM-DD"T"HH24:MI:SS.MS"Z"') AS removed_at
    FROM public.removed_files f, restored
    WHERE f.organization_id = ${organizationId}::uuid AND f.record_id = ${recordId}::uuid
      -- The deletion's time is cut to milliseconds (0005): a removal in
      -- the same millisecond, just before it, counts.
      AND f.removed_at < restored.deleted_at + interval '1 millisecond'
      AND f.removed_at >= restored.deleted_at - make_interval(days => public.deleted_record_days())
      AND NOT EXISTS (SELECT 1 FROM public.stored_files s
                      WHERE s.organization_id = f.organization_id AND s.record_id = f.record_id
                        AND s.sha256 = f.sha256)
      AND NOT ${COPY_PURGED}
    ORDER BY f.sha256, f.removed_at DESC
    LIMIT ${MAX_RETURNABLE_FILES}`);
  return Object.freeze(
    rows
      .map((r) =>
        Object.freeze({
          fileId: r.file_id,
          sha256: r.sha256,
          size: r.size,
          mediaType: r.media_type,
          claimedType: r.claimed_type,
          name: r.name,
          createdBy: r.created_by,
          removedAt: r.removed_at,
        }),
      )
      .sort((a, b) => (a.removedAt < b.removedAt ? 1 : a.removedAt > b.removedAt ? -1 : 0)),
  );
}
