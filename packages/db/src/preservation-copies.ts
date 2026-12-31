/**
 * Preservation and access copies' tables (T-144b4, D-546, migration 0574;
 * S-592, D-772, migration 0854): a copy made from a record file as its
 * format's rule says (Oculus's own: a baseline TIFF of an image whose format
 * is at risk), one per original content and role, kept in the files store
 * beside it. The background
 * pass asks for the originals waiting (`contentsToCopy`), notes those it
 * couldn't copy (`notePreservationCopyWait`), and the service places each
 * copy under the organization's file lock as every other kind of file is
 * placed (`insertPreservationCopy`, `insertPreservationCopyEvent`), then
 * lets go of copies whose original no record file holds any more
 * (`orphanedPreservationCopies`, `deletePreservationCopy`). Loaded through
 * `@oculus/db/on-demand`, never at start-up.
 *
 * STAFF ONLY: nothing here is ever public.
 */
import { isOrganizationId, type OrganizationId } from "@oculus/core";
import type { Queryable } from "./client.js";
import type { AccessKind, CopyRole, CopyTarget, MasterKind } from "@oculus/core/normalization";
import { COUNTED_RISK, FORMAT_KEY } from "./file-formats.js";
import { sql } from "./sql.js";

/** Why an original has no copy yet. */
export type PreservationCopyWaitReason =
  "unsupported" | "too_large" | "damaged" | "unreadable" | "no_room" | "no_tool" | "tool_failed";

const WAIT_REASONS: ReadonlySet<string> = new Set([
  "unsupported",
  "too_large",
  "damaged",
  "unreadable",
  "no_room",
  "no_tool",
  "tool_failed",
]);

/** Reasons a newer copier may answer, never time: tried again only then. */
const LASTING: ReadonlySet<string> = new Set(["unsupported", "too_large", "damaged", "no_tool"]);

/** An original waiting for its copy. */
export interface ContentToCopy {
  readonly organizationId: OrganizationId;
  readonly sha256: string;
  readonly bytes: number;
  /** As the format pass found it (T-144b1). */
  readonly mediaType: string;
  readonly puid: string | null;
  /** What the copy is for, and what it is made as (S-592). */
  readonly role: CopyRole;
  readonly target: CopyTarget;
}

/** A preservation copy, as kept. */
export interface PreservationCopy {
  readonly organizationId: OrganizationId;
  readonly sourceSha256: string;
  readonly role: CopyRole;
  readonly sha256: string;
  readonly size: number;
  readonly mediaType: string;
  /** Pixels; null for a document. */
  readonly width: number | null;
  readonly height: number | null;
  readonly madeWith: string;
  readonly madeBy: string;
  /** ISO 8601, UTC, microseconds. */
  readonly madeAt: string;
}

/** The most originals one call hands out. */
export const MAX_COPY_BATCH = 200;

// Given to to_char as a value, so with no quotes round it: with them the times
// came back quoted, and the screens could show no day (S-3710).
const STAMP = `YYYY-MM-DD"T"HH24:MI:SS.US"Z"`;
const SHA = /^[0-9a-f]{64}$/;
const AGENT = /^[ -~]{1,120}$/;
const SYSTEM = /^system:[a-z][a-z0-9_-]{0,63}$/;
const ACTOR =
  /^(user:[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}|system:[a-z][a-z0-9_-]{0,63})$/;

function checkAgent(agent: string): void {
  if (!AGENT.test(agent) || agent.trim() !== agent) throw new TypeError("Not a copier's name.");
}

/** Each target's media type, as the rows hold it. */
const TARGET_TYPE = sql`CASE t.target WHEN 'tiff' THEN 'image/tiff' WHEN 'pdfa' THEN 'application/pdf'
      WHEN 'jpeg' THEN 'image/jpeg' ELSE 'image/webp' END`;

/**
 * Originals waiting for a copy, at most `limit`, preservation copies first:
 * a record file's identified content whose format's rule asks for a copy it
 * hasn't got (S-592; with no rule, a TIFF of an image whose format counts as
 * at risk, S-590's marks first), and no wait still standing for `copier`
 * (what this server can convert with: an original an older copier couldn't
 * read, or had no program for, is tried again by a newer one). A copy of
 * another kind than the rule asks for now is waiting to be replaced. Never
 * one a virus scan hasn't found clean while scanning is on, as the format
 * pass (D-543).
 */
export async function contentsToCopy(
  db: Queryable,
  limit: number,
  copier: string,
): Promise<readonly ContentToCopy[]> {
  checkAgent(copier);
  const n = Math.max(1, Math.min(MAX_COPY_BATCH, Math.trunc(limit)));
  const rows = await db.rows<{
    organization_id: string;
    sha256: string;
    media_type: string;
    puid: string | null;
    byte_size: string | number;
    role: CopyRole;
    target: CopyTarget;
  }>(sql`
    SELECT ff.organization_id::text AS organization_id, ff.sha256, ff.media_type, ff.puid,
           sf.byte_size, t.role, t.target
    FROM public.file_formats ff
    LEFT JOIN public.normalization_rules r
      ON r.organization_id = ff.organization_id AND r.format_key = ${FORMAT_KEY}
    CROSS JOIN LATERAL (VALUES
      ('preservation', coalesce(r.master, CASE WHEN ff.media_type LIKE 'image/%'
         AND ${COUNTED_RISK} = 'at_risk' THEN 'tiff' ELSE 'none' END)),
      ('access', coalesce(r.access, 'none'))) AS t (role, target)
    CROSS JOIN LATERAL (SELECT f.byte_size FROM public.stored_files f
                        WHERE f.organization_id = ff.organization_id AND f.sha256 = ff.sha256
                        LIMIT 1) sf
    WHERE ff.risk <> 'unidentified' AND t.target <> 'none'
      AND NOT EXISTS (SELECT 1 FROM public.preservation_copies p
                      WHERE p.organization_id = ff.organization_id AND p.source_sha256 = ff.sha256
                        AND p.role = t.role AND p.media_type = ${TARGET_TYPE})
      AND NOT EXISTS (SELECT 1 FROM public.preservation_copy_waits w
                      WHERE w.organization_id = ff.organization_id AND w.source_sha256 = ff.sha256
                        AND w.role = t.role AND w.target = t.target
                        AND w.retry_at > clock_timestamp()
                        AND NOT (w.reason IN ('unsupported', 'too_large', 'damaged', 'no_tool')
                                 AND w.copier <> ${copier}))
      AND NOT EXISTS (SELECT 1 FROM public.file_scans fs
                      WHERE fs.organization_id = ff.organization_id AND fs.sha256 = ff.sha256
                        AND NOT (fs.state = 'clean' AND fs.released_at IS NULL))
    ORDER BY t.role DESC, ff.identified_at, ff.organization_id, ff.sha256
    LIMIT ${n}`);
  const out: ContentToCopy[] = [];
  for (const row of rows) {
    if (!isOrganizationId(row.organization_id)) continue;
    out.push(
      Object.freeze({
        organizationId: row.organization_id,
        sha256: row.sha256,
        bytes: Number(row.byte_size),
        mediaType: row.media_type,
        puid: row.puid,
        role: row.role,
        target: row.target,
      }),
    );
  }
  return Object.freeze(out);
}

/**
 * Notes why an original has no copy. An image the copier can't read, too
 * large, or damaged waits until a newer copier (`retry_at` far ahead, and
 * `contentsToCopy` asks again when `copier` changes); a copy that couldn't
 * be read now, or no room, is tried again after an hour, then two, doubling
 * to a week.
 */
export async function notePreservationCopyWait(
  db: Queryable,
  organizationId: OrganizationId,
  sourceSha256: string,
  reason: PreservationCopyWaitReason,
  copier: string,
  as: { readonly role: CopyRole; readonly target: CopyTarget } = {
    role: "preservation",
    target: "tiff",
  },
): Promise<void> {
  if (!isOrganizationId(organizationId)) throw new TypeError("Not an organization ID.");
  if (!SHA.test(sourceSha256)) throw new TypeError("Not a SHA-256.");
  if (!WAIT_REASONS.has(reason)) throw new TypeError("Not a reason.");
  checkAgent(copier);
  const lasting = LASTING.has(reason);
  await db.execute(sql`
    INSERT INTO public.preservation_copy_waits AS w
      (organization_id, source_sha256, role, target, reason, copier, attempts, retry_at)
    VALUES (${organizationId}::uuid, ${sourceSha256}, ${as.role}, ${as.target}, ${reason},
            ${copier}, 1,
            CASE WHEN ${lasting}::boolean THEN 'infinity'::timestamptz
                 ELSE clock_timestamp() + interval '1 hour' END)
    ON CONFLICT (organization_id, source_sha256, role) DO UPDATE SET
      target = EXCLUDED.target, reason = EXCLUDED.reason, copier = EXCLUDED.copier,
      attempts = least(w.attempts + 1, 1000000),
      noted_at = clock_timestamp(),
      retry_at = CASE WHEN ${lasting}::boolean THEN 'infinity'::timestamptz
                      ELSE clock_timestamp()
                        + least(interval '7 days', interval '1 hour' * power(2, least(w.attempts, 8)))
                 END`);
}

/** Drops the waits of originals no record file holds any more; returns how many. */
export async function dropGoneCopyWaits(db: Queryable, limit: number): Promise<number> {
  const n = Math.max(1, Math.min(MAX_COPY_BATCH, Math.trunc(limit)));
  const rows = await db.rows<{ n: string | number }>(sql`
    WITH gone AS (
      DELETE FROM public.preservation_copy_waits w
      WHERE (w.organization_id, w.source_sha256) IN (
        SELECT w2.organization_id, w2.source_sha256 FROM public.preservation_copy_waits w2
        WHERE NOT EXISTS (SELECT 1 FROM public.stored_files f
                          WHERE f.organization_id = w2.organization_id
                            AND f.sha256 = w2.source_sha256)
        LIMIT ${n})
      RETURNING 1)
    SELECT count(*) AS n FROM gone`);
  return Number(rows[0]?.n ?? 0);
}

/** Clears an original's wait (its copy was made). */
export async function clearPreservationCopyWait(
  db: Queryable,
  organizationId: OrganizationId,
  sourceSha256: string,
  role: CopyRole,
): Promise<void> {
  await db.execute(sql`
    DELETE FROM public.preservation_copy_waits
    WHERE organization_id = ${organizationId}::uuid AND source_sha256 = ${sourceSha256}
      AND role = ${role}`);
}

interface CopyRow {
  organization_id: string;
  source_sha256: string;
  role: CopyRole;
  sha256: string;
  byte_size: string | number;
  media_type: string;
  width: number | null;
  height: number | null;
  made_with: string;
  made_by: string;
  made_at: string;
}

const COPY_COLUMNS = sql`organization_id::text AS organization_id, source_sha256, role, sha256,
  byte_size, media_type, width, height, made_with, made_by,
  to_char(made_at AT TIME ZONE 'UTC', ${STAMP}) AS made_at`;

function copyOf(row: CopyRow): PreservationCopy {
  if (!isOrganizationId(row.organization_id)) throw new TypeError("Not an organization ID.");
  return Object.freeze({
    organizationId: row.organization_id,
    sourceSha256: row.source_sha256,
    role: row.role,
    sha256: row.sha256,
    size: Number(row.byte_size),
    mediaType: row.media_type,
    width: row.width,
    height: row.height,
    madeWith: row.made_with,
    madeBy: row.made_by,
    madeAt: row.made_at,
  });
}

/** The copy made from an original, if there is one. */
export async function readPreservationCopy(
  db: Queryable,
  organizationId: OrganizationId,
  sourceSha256: string,
  role: CopyRole = "preservation",
): Promise<PreservationCopy | undefined> {
  if (!SHA.test(sourceSha256)) return undefined;
  const rows = await db.rows<CopyRow>(sql`
    SELECT ${COPY_COLUMNS} FROM public.preservation_copies
    WHERE organization_id = ${organizationId}::uuid AND source_sha256 = ${sourceSha256}
      AND role = ${role}`);
  const row = rows[0];
  return row === undefined ? undefined : copyOf(row);
}

/** Whether a record file of the organization holds the content now. */
export async function recordFilesHold(
  db: Queryable,
  organizationId: OrganizationId,
  sha256: string,
): Promise<boolean> {
  const rows = await db.rows<{ held: boolean }>(sql`
    SELECT EXISTS (SELECT 1 FROM public.stored_files
                   WHERE organization_id = ${organizationId}::uuid AND sha256 = ${sha256}) AS held`);
  return rows[0]?.held === true;
}

/** Saves a copy made (the caller holds the organization's file lock). */
export async function insertPreservationCopy(
  db: Queryable,
  copy: {
    readonly organizationId: OrganizationId;
    readonly sourceSha256: string;
    readonly role: CopyRole;
    readonly sha256: string;
    readonly size: number;
    readonly mediaType: string;
    readonly width: number | null;
    readonly height: number | null;
    readonly madeWith: string;
    readonly madeBy: string;
  },
): Promise<PreservationCopy> {
  checkAgent(copy.madeWith);
  if (!SYSTEM.test(copy.madeBy)) throw new TypeError("A copy is made by a system job.");
  const rows = await db.rows<CopyRow>(sql`
    INSERT INTO public.preservation_copies
      (organization_id, source_sha256, role, sha256, byte_size, media_type, width, height,
       made_with, made_by)
    VALUES (${copy.organizationId}::uuid, ${copy.sourceSha256}, ${copy.role}, ${copy.sha256},
            ${copy.size}, ${copy.mediaType}, ${copy.width}, ${copy.height}, ${copy.madeWith}, ${copy.madeBy})
    RETURNING ${COPY_COLUMNS}`);
  const row = rows[0];
  if (row === undefined) throw new Error("The copy wasn't saved.");
  return copyOf(row);
}

/** Logs a copy placed, attached or removed (as site_media_events, 0232), for the purge. */
export async function insertPreservationCopyEvent(
  db: Queryable,
  organizationId: OrganizationId,
  kind: "placing" | "attached" | "removed",
  copy: {
    readonly sourceSha256: string;
    readonly sha256: string;
    readonly size: number;
  },
  actor: string,
  copyMtimeNs?: bigint,
  touchFailed = false,
): Promise<void> {
  if (!["placing", "attached", "removed"].includes(kind)) throw new TypeError("Not an event kind.");
  if (!ACTOR.test(actor)) throw new TypeError("Not an actor.");
  if (copyMtimeNs !== undefined && (kind !== "removed" || copyMtimeNs < 0n)) {
    throw new TypeError("A copy's time goes with its removal.");
  }
  await db.execute(sql`
    INSERT INTO public.preservation_copy_events
      (organization_id, id, kind, source_sha256, sha256, byte_size, actor, copy_mtime_ns,
       touch_failed)
    VALUES (${organizationId}::uuid, gen_random_uuid(), ${kind}, ${copy.sourceSha256},
            ${copy.sha256}, ${copy.size}, ${actor},
            ${copyMtimeNs === undefined ? null : copyMtimeNs.toString()}::bigint, ${touchFailed})`);
}

/** Records the copy's making in the original's preservation history (PREMIS "migration", D-545). */
export async function insertMigrationEvent(
  db: Queryable,
  organizationId: OrganizationId,
  sourceSha256: string,
  copySha256: string,
  agent: string,
  note: string,
): Promise<void> {
  checkAgent(agent);
  await db.execute(sql`
    INSERT INTO public.file_preservation_events
      (organization_id, sha256, event_type, outcome, agent, related_sha256, note)
    VALUES (${organizationId}::uuid, ${sourceSha256}, 'migration', 'success', ${agent},
            ${copySha256}, ${note.slice(0, 500)})`);
}

/**
 * Copies whose original no record file holds any more, at most `limit`,
 * oldest first: the pass lets them go (their original was removed; the
 * same bytes uploaded again get a new copy).
 */
export async function orphanedPreservationCopies(
  db: Queryable,
  limit: number,
): Promise<readonly PreservationCopy[]> {
  const n = Math.max(1, Math.min(MAX_COPY_BATCH, Math.trunc(limit)));
  const rows = await db.rows<CopyRow>(sql`
    SELECT ${COPY_COLUMNS} FROM public.preservation_copies p
    WHERE NOT EXISTS (SELECT 1 FROM public.stored_files f
                      WHERE f.organization_id = p.organization_id AND f.sha256 = p.source_sha256)
    ORDER BY p.made_at, p.organization_id, p.source_sha256
    LIMIT ${n}`);
  return Object.freeze(rows.map(copyOf));
}

/** Deletes a copy's row (the caller logs its removal under the file lock). */
export async function deletePreservationCopy(
  db: Queryable,
  organizationId: OrganizationId,
  sourceSha256: string,
  role: CopyRole,
): Promise<PreservationCopy | undefined> {
  const rows = await db.rows<CopyRow>(sql`
    DELETE FROM public.preservation_copies
    WHERE organization_id = ${organizationId}::uuid AND source_sha256 = ${sourceSha256}
      AND role = ${role}
    RETURNING ${COPY_COLUMNS}`);
  const row = rows[0];
  return row === undefined ? undefined : copyOf(row);
}

/** The Formats report's line on copies: made, their bytes, and originals waiting by reason. */
export interface PreservationCopySummary {
  /** Baseline TIFFs. */
  readonly copies: number;
  readonly bytes: number;
  /** PDF/A copies of documents, and access copies of pictures (S-592). */
  readonly documents: number;
  readonly access: number;
  readonly otherBytes: number;
  /** TIFFs the operator's JHOVE has checked, and those it calls not valid (S-538). */
  readonly validated: number;
  readonly notValid: number;
  readonly waiting: Readonly<Record<PreservationCopyWaitReason, number>>;
}

export async function preservationCopySummary(
  db: Queryable,
  organizationId: OrganizationId,
): Promise<PreservationCopySummary> {
  const made = await db.rows<{
    n: string | number;
    bytes: string | number | null;
    documents: string | number;
    access: string | number;
    other_bytes: string | number | null;
  }>(sql`
    SELECT count(*) FILTER (WHERE media_type = 'image/tiff') AS n,
           sum(byte_size) FILTER (WHERE media_type = 'image/tiff') AS bytes,
           count(*) FILTER (WHERE media_type = 'application/pdf') AS documents,
           count(*) FILTER (WHERE role = 'access') AS access,
           sum(byte_size) FILTER (WHERE media_type <> 'image/tiff') AS other_bytes
    FROM public.preservation_copies
    WHERE organization_id = ${organizationId}::uuid`);
  const checked = await db.rows<{ validated: string | number; not_valid: string | number }>(sql`
    SELECT count(*) FILTER (WHERE verdict <> 'not_checked') AS validated,
           count(*) FILTER (WHERE verdict IN ('not_valid', 'not_well_formed')) AS not_valid
    FROM public.preservation_copy_validations
    WHERE organization_id = ${organizationId}::uuid`);
  const waits = await db.rows<{ reason: string; n: string | number }>(sql`
    SELECT w.reason, count(*) AS n FROM public.preservation_copy_waits w
    WHERE w.organization_id = ${organizationId}::uuid
      AND EXISTS (SELECT 1 FROM public.stored_files f
                  WHERE f.organization_id = w.organization_id AND f.sha256 = w.source_sha256)
      AND NOT EXISTS (SELECT 1 FROM public.preservation_copies p
                      WHERE p.organization_id = w.organization_id
                        AND p.source_sha256 = w.source_sha256 AND p.role = w.role)
    GROUP BY w.reason`);
  const waiting: Record<PreservationCopyWaitReason, number> = {
    unsupported: 0,
    too_large: 0,
    damaged: 0,
    unreadable: 0,
    no_room: 0,
    no_tool: 0,
    tool_failed: 0,
  };
  for (const w of waits) {
    if (WAIT_REASONS.has(w.reason)) waiting[w.reason as PreservationCopyWaitReason] = Number(w.n);
  }
  return Object.freeze({
    copies: Number(made[0]?.n ?? 0),
    bytes: Number(made[0]?.bytes ?? 0),
    documents: Number(made[0]?.documents ?? 0),
    access: Number(made[0]?.access ?? 0),
    otherBytes: Number(made[0]?.other_bytes ?? 0),
    validated: Number(checked[0]?.validated ?? 0),
    notValid: Number(checked[0]?.not_valid ?? 0),
    waiting: Object.freeze(waiting),
  });
}

/** What a system manager chose to make from a format (S-592, 0854). */
export interface NormalizationRule {
  readonly key: string;
  readonly master: MasterKind;
  readonly access: AccessKind;
}

export async function normalizationRules(
  db: Queryable,
  organizationId: OrganizationId,
): Promise<readonly NormalizationRule[]> {
  const rows = await db.rows<{ format_key: string; master: MasterKind; access: AccessKind }>(sql`
    SELECT format_key, master, access FROM public.normalization_rules
    WHERE organization_id = ${organizationId}::uuid ORDER BY format_key`);
  return Object.freeze(
    rows.map((r) => Object.freeze({ key: r.format_key, master: r.master, access: r.access })),
  );
}

export async function setNormalizationRule(
  db: Queryable,
  organizationId: OrganizationId,
  rule: NormalizationRule,
  actor: string,
): Promise<void> {
  await db.execute(sql`
    INSERT INTO public.normalization_rules (organization_id, format_key, master, access, set_by)
    VALUES (${organizationId}::uuid, ${rule.key}, ${rule.master}, ${rule.access}, ${actor})
    ON CONFLICT (organization_id, format_key) DO UPDATE SET
      master = EXCLUDED.master, access = EXCLUDED.access, set_by = EXCLUDED.set_by,
      set_at = clock_timestamp()`);
}

/** Takes a format's rule away: Oculus's own counts again. */
export async function dropNormalizationRule(
  db: Queryable,
  organizationId: OrganizationId,
  key: string,
): Promise<void> {
  await db.execute(sql`
    DELETE FROM public.normalization_rules
    WHERE organization_id = ${organizationId}::uuid AND format_key = ${key}`);
}
