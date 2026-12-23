/**
 * The preservation history of one record file (T-144b3, D-545; migration
 * 0565): what happened to its content, as PREMIS 3 events, read from the
 * logs where each thing was kept when it happened, insert-only:
 *
 * - ingestion: the file's attaches to this record (`stored_file_events`);
 * - virus check: each scan of the content (`file_scan_events`);
 * - fixity check: every failure (`file_fixity_failures`) and the last check
 *   that found the copy right (`file_fixity.last_ok_at`, kept through later
 *   failures);
 * - format identification, replication, migration, validation:
 *   `file_preservation_events`; a validation of the preservation copy made
 *   from it (S-538), too.
 *
 * Attaches of the same content to other records, accessions or sites are
 * left out: the person asking may not be allowed to know of them. The rest
 * belongs to the content itself, wherever it is held.
 *
 * Loaded through `@oculus/db/on-demand`, never at start-up. STAFF ONLY.
 */
import { isOrganizationId, isRecordId, type OrganizationId, type RecordId } from "@oculus/core";
import { archivematicaLinksOf, type ArchivematicaLink } from "./archivematica.js";
import type { Queryable } from "./client.js";
import { COUNTED_RISK } from "./file-formats.js";
import { sql } from "./sql.js";
import { storedFileById, type StoredFile } from "./stored-files.js";

/** The most events one history lists, newest first. */
export const MAX_HISTORY_EVENTS = 500;

export type HistoryEventType =
  | "ingestion"
  | "virus check"
  | "format identification"
  | "fixity check"
  | "replication"
  | "migration"
  | "validation";

export type HistoryOutcome = "success" | "failure" | "error";

/** One event of a content's history. */
export interface HistoryEvent {
  /**
   * Unique within the history, and the same in every export: its log and its
   * row there (`attach:<uuid>`, `fixity-failure:12`, `fixity-ok:primary:<time>`…).
   */
  readonly id: string;
  readonly type: HistoryEventType;
  /** ISO 8601, UTC, microseconds. */
  readonly at: string;
  readonly outcome: HistoryOutcome;
  /** Who or what did it: `user:<uuid>`, `system:<name>`, or a program as it names itself. */
  readonly agent: string;
  /** The person's name, for a `user:` agent still known. */
  readonly agentName: string | null;
  /** What it found, in Oculus's codes: a fixity failure (`mismatch`), a scan failure (`timeout`)… */
  readonly code: string | null;
  /** The copy checked: `primary` or `second` (fixity checks only). */
  readonly location: string | null;
  /** A virus scan's signature found. */
  readonly signature: string | null;
  /** A format reading. */
  readonly format: {
    readonly puid: string | null;
    readonly name: string;
    readonly version: string | null;
    readonly risk: string;
  } | null;
  /** A migration's preservation copy, or the copy a validation checked (its SHA-256). */
  readonly relatedSha256: string | null;
  readonly note: string | null;
}

/** A copy made from the content. */
export interface HistoryCopy {
  readonly sha256: string;
  readonly size: number;
  readonly mediaType: string;
  /** Pixels; null for a document. */
  readonly width: number | null;
  readonly height: number | null;
  readonly madeWith: string;
  readonly madeAt: string;
}

/** The content's format and its fixity, now. */
export interface FileHistory {
  readonly file: StoredFile;
  readonly format: {
    readonly puid: string | null;
    readonly name: string;
    readonly version: string | null;
    readonly mediaType: string;
    readonly risk: string;
    readonly identifier: string;
    readonly identifiedAt: string;
  } | null;
  readonly fixity: {
    readonly outcome: string;
    readonly checkedAt: string;
    readonly lastOkAt: string | null;
  } | null;
  /**
   * The second location's copy (T-144b7, D-549), as last checked or made;
   * null when none was ever made. `missing` after the copy was found gone
   * (the copy pass makes it again).
   */
  readonly secondFixity: {
    readonly outcome: string;
    readonly checkedAt: string;
    readonly lastOkAt: string | null;
  } | null;
  /** The preservation copy made from the content (T-144b4, D-546; S-592), if one was. */
  readonly preservationCopy: HistoryCopy | null;
  /** The access copy made from it (S-592), if one was. */
  readonly accessCopy: HistoryCopy | null;
  /**
   * What the organization's Archivematica preserved of the content, as
   * linked from this record (T-144b6, D-548): the AIP's and the file's
   * UUIDs and the DIP's when known, newest first.
   */
  readonly archivematica: readonly ArchivematicaLink[];
  /** Newest first, at most MAX_HISTORY_EVENTS. */
  readonly events: readonly HistoryEvent[];
  /** True when older events were left out. */
  readonly more: boolean;
}

const ACTOR_USER = /^user:([0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12})$/;

interface EventRow {
  id: string;
  type: HistoryEventType;
  at: string;
  outcome: HistoryOutcome;
  agent: string;
  agent_name: string | null;
  code: string | null;
  location: string | null;
  signature: string | null;
  format_puid: string | null;
  format_name: string | null;
  format_version: string | null;
  format_risk: string | null;
  related_sha256: string | null;
  note: string | null;
}

/**
 * STAFF ONLY: one record file's preservation history, or `undefined` when
 * the record has no such file. The caller checks the person may see the
 * record's files.
 */
export async function fileHistory(
  db: Queryable,
  organizationId: OrganizationId,
  recordId: RecordId,
  fileId: string,
): Promise<FileHistory | undefined> {
  if (!isOrganizationId(organizationId)) throw new TypeError("Not an organization ID.");
  if (!isRecordId(recordId) || !isRecordId(fileId)) return undefined;
  const file = await storedFileById(db, organizationId, recordId, fileId);
  if (file === undefined) return undefined;
  const org = sql`${organizationId}::uuid`;
  const sha = file.sha256;

  const formats = await db.rows<{
    puid: string | null;
    name: string;
    version: string | null;
    media_type: string;
    risk: string;
    identifier: string;
    identified_at: string;
  }>(sql`
    SELECT ff.puid, ff.name, ff.version, ff.media_type, ${COUNTED_RISK} AS risk, ff.identifier,
           to_char(ff.identified_at AT TIME ZONE 'UTC', 'YYYY-MM-DD"T"HH24:MI:SS.US"Z"') AS identified_at
    FROM public.file_formats ff WHERE ff.organization_id = ${org} AND ff.sha256 = ${sha}`);
  const fixities = await db.rows<{
    location: string;
    outcome: string;
    checked_at: string;
    last_ok_at: string | null;
  }>(
    sql`
    SELECT location, outcome, to_char(checked_at AT TIME ZONE 'UTC', 'YYYY-MM-DD"T"HH24:MI:SS.US"Z"') AS checked_at, to_char(last_ok_at AT TIME ZONE 'UTC', 'YYYY-MM-DD"T"HH24:MI:SS.US"Z"') AS last_ok_at
    FROM public.file_fixity
    WHERE organization_id = ${org} AND sha256 = ${sha} AND location IN ('primary', 'second')`,
  );

  const copies = await db.rows<{
    role: string;
    sha256: string;
    byte_size: string | number;
    media_type: string;
    width: number | null;
    height: number | null;
    made_with: string;
    made_at: string;
  }>(sql`
    SELECT role, sha256, byte_size, media_type, width, height, made_with,
           to_char(made_at AT TIME ZONE 'UTC', 'YYYY-MM-DD"T"HH24:MI:SS.US"Z"') AS made_at
    FROM public.preservation_copies
    WHERE organization_id = ${org} AND source_sha256 = ${sha}`);

  // Every source, newest first; one more than the cap, to know there are more.
  const rows = await db.rows<EventRow>(sql`
    WITH events AS (
      SELECT 'attach:' || e.id::text AS id, 'ingestion' AS type, e.occurred_at AS sort_at,
             'success' AS outcome, e.actor AS agent, NULL::text AS code, NULL::text AS location,
             NULL::text AS signature, NULL::text AS format_puid, NULL::text AS format_name,
             NULL::text AS format_version, NULL::text AS format_risk,
             NULL::text AS related_sha256, NULL::text AS note
      FROM public.stored_file_events e
      WHERE e.organization_id = ${org} AND e.sha256 = ${sha} AND e.kind = 'attached'
        AND e.record_id = ${recordId}::uuid
      UNION ALL
      SELECT 'scan:' || s.id::text, 'virus check', s.occurred_at,
             CASE s.kind WHEN 'clean' THEN 'success' WHEN 'infected' THEN 'failure' ELSE 'error' END,
             s.actor, s.failure, NULL, s.signature, NULL, NULL, NULL, NULL, NULL, NULL
      FROM public.file_scan_events s
      WHERE s.organization_id = ${org} AND s.sha256 = ${sha} AND s.kind IN ('clean', 'infected', 'failed')
      UNION ALL
      SELECT 'fixity-failure:' || x.id::text, 'fixity check', x.checked_at,
             CASE x.outcome WHEN 'unreadable' THEN 'error' ELSE 'failure' END,
             'system:fixity', x.outcome, x.location, NULL, NULL, NULL, NULL, NULL, NULL, NULL
      FROM public.file_fixity_failures x
      WHERE x.organization_id = ${org} AND x.sha256 = ${sha}
      UNION ALL
      SELECT 'fixity-ok:' || x.location || ':'
               || to_char(x.last_ok_at AT TIME ZONE 'UTC', 'YYYYMMDD"T"HH24MISSUS"Z"'),
             'fixity check', x.last_ok_at, 'success',
             'system:fixity', NULL, x.location, NULL, NULL, NULL, NULL, NULL, NULL, NULL
      FROM public.file_fixity x
      WHERE x.organization_id = ${org} AND x.sha256 = ${sha} AND x.last_ok_at IS NOT NULL
      UNION ALL
      SELECT 'event:' || p.id::text, p.event_type, p.occurred_at, p.outcome, p.agent, NULL, NULL,
             NULL, p.format_puid, p.format_name, p.format_version, p.format_risk,
             p.related_sha256, p.note
      FROM public.file_preservation_events p
      WHERE p.organization_id = ${org} AND p.sha256 = ${sha}
      UNION ALL
      -- A check of the copy made from it (S-538): shown here, naming the copy.
      SELECT 'event:' || p.id::text, p.event_type, p.occurred_at, p.outcome, p.agent, NULL, NULL,
             NULL, NULL, NULL, NULL, NULL, p.sha256, p.note
      FROM public.file_preservation_events p
      JOIN public.preservation_copies c
        ON c.organization_id = p.organization_id AND c.sha256 = p.sha256
      WHERE p.organization_id = ${org} AND c.source_sha256 = ${sha} AND p.sha256 <> ${sha}
        AND p.event_type = 'validation')
    SELECT ev.id, ev.type, to_char(ev.sort_at AT TIME ZONE 'UTC', 'YYYY-MM-DD"T"HH24:MI:SS.US"Z"') AS at, ev.outcome,
           ev.agent, u.display_name AS agent_name, ev.code, ev.location, ev.signature,
           ev.format_puid, ev.format_name, ev.format_version, ev.format_risk,
           ev.related_sha256, ev.note
    FROM events ev
    LEFT JOIN public.users u
      ON u.id = CASE WHEN ev.agent ~ '^user:[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$'
                     THEN substr(ev.agent, 6)::uuid END
    ORDER BY ev.sort_at DESC, ev.id DESC
    LIMIT ${MAX_HISTORY_EVENTS + 1}`);

  const more = rows.length > MAX_HISTORY_EVENTS;
  const events = rows.slice(0, MAX_HISTORY_EVENTS).map((r) =>
    Object.freeze({
      id: r.id,
      type: r.type,
      at: r.at,
      outcome: r.outcome,
      agent: r.agent,
      agentName: ACTOR_USER.test(r.agent) ? r.agent_name : null,
      code: r.code,
      location: r.location,
      signature: r.signature,
      format:
        r.format_name === null || r.format_risk === null
          ? null
          : Object.freeze({
              puid: r.format_puid,
              name: r.format_name,
              version: r.format_version,
              risk: r.format_risk,
            }),
      relatedSha256: r.related_sha256,
      note: r.note,
    }),
  );
  const f = formats[0];
  const x = fixities.find((r) => r.location === "primary");
  const second = fixities.find((r) => r.location === "second");
  const copyOf = (role: string): HistoryCopy | null => {
    const c = copies.find((row) => row.role === role);
    return c === undefined
      ? null
      : Object.freeze({
          sha256: c.sha256,
          size: Number(c.byte_size),
          mediaType: c.media_type,
          width: c.width,
          height: c.height,
          madeWith: c.made_with,
          madeAt: c.made_at,
        });
  };
  return Object.freeze({
    file,
    format:
      f === undefined
        ? null
        : Object.freeze({
            puid: f.puid,
            name: f.name,
            version: f.version,
            mediaType: f.media_type,
            risk: f.risk,
            identifier: f.identifier,
            identifiedAt: f.identified_at,
          }),
    fixity:
      x === undefined
        ? null
        : Object.freeze({ outcome: x.outcome, checkedAt: x.checked_at, lastOkAt: x.last_ok_at }),
    secondFixity:
      second === undefined
        ? null
        : Object.freeze({
            outcome: second.outcome,
            checkedAt: second.checked_at,
            lastOkAt: second.last_ok_at,
          }),
    preservationCopy: copyOf("preservation"),
    accessCopy: copyOf("access"),
    archivematica: Object.freeze(await archivematicaLinksOf(db, organizationId, recordId, sha)),
    events: Object.freeze(events),
    more,
  });
}
