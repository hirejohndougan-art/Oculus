/**
 * Replies to a shared report (T-176c, D-682): the rows of
 * `report_share_replies`, their photographs and the log of those copies for
 * the purge (migration 0812). Nothing here decides who may do what: the
 * service does. Loaded through `@oculus/db/on-demand`, never at start-up.
 *
 * STAFF ONLY: nothing here may reach a public reply.
 */
import { randomUUID } from "node:crypto";
import type { ReportShareKind } from "@oculus/core/report-shares";
import { isOrganizationId, isRecordId, isSha256Hex, type OrganizationId } from "@oculus/core";
import type { Queryable } from "./client.js";
import { isActorId } from "./record-versions.js";
import type { ReportShareTarget } from "./report-shares.js";
import { sql } from "./sql.js";

const ISO = 'YYYY-MM-DD"T"HH24:MI:SS.MS"Z"';

export interface StoredReplyFile {
  readonly id: string;
  readonly position: number;
  readonly sha256: string;
  readonly size: number;
  readonly mediaType: string;
  readonly name: string;
}

export interface StoredReportReply {
  readonly id: string;
  readonly shareId: string;
  readonly kind: ReportShareKind;
  readonly reportId: string;
  readonly recordId: string | null;
  readonly locationId: string | null;
  readonly senderName: string;
  readonly recommendations: string;
  readonly receivedAt: string;
  /** The organization's day it came, `YYYY-MM-DD`. */
  readonly receivedOn: string;
  readonly state: "waiting" | "accepted" | "dismissed";
  readonly decidedByName: string | null;
  readonly decidedAt: string | null;
  readonly becameKind: ReportShareKind | null;
  readonly files: readonly StoredReplyFile[];
}

const REPLY = sql`p.id::text AS id, p.share_id::text AS "shareId", s.kind,
  s.report_id::text AS "reportId", s.record_id::text AS "recordId",
  s.location_id::text AS "locationId", p.sender_name AS "senderName", p.recommendations,
  to_char(p.received_at AT TIME ZONE 'UTC', ${ISO}) AS "receivedAt",
  to_char(p.received_at AT TIME ZONE coalesce(o.time_zone, 'UTC'), 'YYYY-MM-DD') AS "receivedOn",
  p.state, u.display_name AS "decidedByName",
  to_char(p.decided_at AT TIME ZONE 'UTC', ${ISO}) AS "decidedAt", p.became_kind AS "becameKind"
  FROM public.report_share_replies p
  JOIN public.organizations o ON o.id = p.organization_id
  JOIN public.report_shares s ON s.organization_id = p.organization_id AND s.id = p.share_id
  LEFT JOIN public.users u ON u.id = p.decided_by`;

async function withFiles(
  db: Queryable,
  organizationId: OrganizationId,
  replies: readonly Omit<StoredReportReply, "files">[],
): Promise<readonly StoredReportReply[]> {
  if (replies.length === 0) return Object.freeze([]);
  const files = await db.rows<StoredReplyFile & { replyId: string; bytes: string }>(sql`
    SELECT f.id::text AS id, f.reply_id::text AS "replyId", f.position, f.sha256,
      f.byte_size AS bytes, f.media_type AS "mediaType", f.original_name AS name
    FROM public.report_share_reply_files f
    WHERE f.organization_id = ${organizationId}::uuid
      AND f.reply_id = ANY (${replies.map((r) => r.id)}::uuid[])
    ORDER BY f.position`);
  return Object.freeze(
    replies.map((r) =>
      Object.freeze({
        ...r,
        files: Object.freeze(
          files
            .filter((f) => f.replyId === r.id)
            .map(({ id, position, sha256, bytes, mediaType, name }) =>
              Object.freeze({ id, position, sha256, size: Number(bytes), mediaType, name }),
            ),
        ),
      }),
    ),
  );
}

/** The replies to a record's or container's links, the newest first. */
export async function listReportReplies(
  db: Queryable,
  organizationId: OrganizationId,
  target: ReportShareTarget,
): Promise<readonly StoredReportReply[]> {
  const id = "recordId" in target ? target.recordId : target.locationId;
  if (!isOrganizationId(organizationId) || !isRecordId(id)) return Object.freeze([]);
  const about = "recordId" in target ? sql`s.record_id` : sql`s.location_id`;
  return withFiles(
    db,
    organizationId,
    await db.rows<Omit<StoredReportReply, "files">>(sql`
      SELECT ${REPLY}
      WHERE p.organization_id = ${organizationId}::uuid AND ${about} = ${id}::uuid
      ORDER BY p.received_at DESC, p.id
      LIMIT 200`),
  );
}

export async function readReportReply(
  db: Queryable,
  organizationId: OrganizationId,
  replyId: string,
): Promise<StoredReportReply | undefined> {
  if (!isOrganizationId(organizationId) || !isRecordId(replyId)) return undefined;
  const rows = await db.rows<Omit<StoredReportReply, "files">>(sql`
    SELECT ${REPLY}
    WHERE p.organization_id = ${organizationId}::uuid AND p.id = ${replyId}::uuid`);
  return (await withFiles(db, organizationId, rows))[0];
}

/** How many replies a link has had, its row held so two at once can't pass the limit. */
export async function countReportReplies(
  db: Queryable,
  organizationId: OrganizationId,
  shareId: string,
): Promise<number> {
  await db.rows(sql`
    SELECT 1 FROM public.report_shares
    WHERE organization_id = ${organizationId}::uuid AND id = ${shareId}::uuid FOR UPDATE`);
  const [row] = await db.rows<{ n: string }>(sql`
    SELECT count(*) AS n FROM public.report_share_replies
    WHERE organization_id = ${organizationId}::uuid AND share_id = ${shareId}::uuid`);
  return Number(row?.n ?? 0);
}

export async function insertReportReply(
  db: Queryable,
  organizationId: OrganizationId,
  reply: {
    readonly id: string;
    readonly shareId: string;
    readonly name: string;
    readonly recommendations: string;
  },
): Promise<void> {
  await db.execute(sql`
    INSERT INTO public.report_share_replies (organization_id, id, share_id, sender_name,
      recommendations)
    VALUES (${organizationId}::uuid, ${reply.id}::uuid, ${reply.shareId}::uuid, ${reply.name},
      ${reply.recommendations})`);
}

export async function insertReplyFile(
  db: Queryable,
  organizationId: OrganizationId,
  replyId: string,
  file: StoredReplyFile,
): Promise<void> {
  if (!isSha256Hex(file.sha256)) throw new TypeError("not a file");
  await db.execute(sql`
    INSERT INTO public.report_share_reply_files (organization_id, id, reply_id, position, sha256,
      byte_size, media_type, original_name)
    VALUES (${organizationId}::uuid, ${file.id}::uuid, ${replyId}::uuid,
      ${file.position}::integer, ${file.sha256}, ${file.size}::bigint, ${file.mediaType},
      ${file.name})`);
}

/** Decides a waiting reply, once; false when it was decided already. */
export async function decideReportReply(
  db: Queryable,
  organizationId: OrganizationId,
  replyId: string,
  decision:
    | { readonly state: "dismissed" }
    | { readonly state: "accepted"; readonly kind: ReportShareKind; readonly id: string },
  by: string,
): Promise<boolean> {
  const became = decision.state === "accepted" ? decision : undefined;
  const rows = await db.rows(sql`
    UPDATE public.report_share_replies
    SET state = ${decision.state}, decided_by = ${by}::uuid, decided_at = clock_timestamp(),
        became_kind = ${became?.kind ?? null}, became_id = ${became?.id ?? null}::uuid
    WHERE organization_id = ${organizationId}::uuid AND id = ${replyId}::uuid
      AND state = 'waiting'
    RETURNING id`);
  return rows.length === 1;
}

/** Takes a decided reply's photographs off it (their removal is logged beside this, for the purge). */
export async function deleteReplyFiles(
  db: Queryable,
  organizationId: OrganizationId,
  replyId: string,
): Promise<void> {
  await db.execute(sql`
    DELETE FROM public.report_share_reply_files
    WHERE organization_id = ${organizationId}::uuid AND reply_id = ${replyId}::uuid`);
}

/** Logs what happened to a photograph's copy, for the purge. */
export async function insertReplyFileEvent(
  db: Queryable,
  organizationId: OrganizationId,
  kind: "placing" | "attached" | "removed",
  file: { readonly id: string; readonly sha256: string; readonly size: number },
  actor: string,
  options: { readonly copyMtimeNs?: bigint | undefined; readonly touchFailed?: boolean } = {},
): Promise<void> {
  if (!isActorId(actor)) throw new TypeError("Not an actor.");
  if (!isRecordId(file.id) || !isSha256Hex(file.sha256)) throw new TypeError("Not a file.");
  const mtime = kind === "removed" ? (options.copyMtimeNs?.toString() ?? null) : null;
  await db.execute(sql`
    INSERT INTO public.report_share_reply_file_events (organization_id, id, kind, file_id, sha256,
      byte_size, actor, copy_mtime_ns, touch_failed)
    VALUES (${organizationId}::uuid, ${randomUUID()}::uuid, ${kind}, ${file.id}::uuid,
      ${file.sha256}, ${file.size}::bigint, ${actor}, ${mtime}::bigint,
      ${options.touchFailed ?? false}::boolean)`);
}
