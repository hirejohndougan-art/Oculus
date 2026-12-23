/**
 * Links that show one report to someone without an account (T-176b2,
 * D-681): the rows of `report_shares` and `report_share_events` (migration
 * 0691). Nothing here decides who may do what: the service does. Loaded
 * through `@oculus/db/on-demand`, never at start-up.
 *
 * STAFF ONLY, but for `findOpenReportShare`: a link's page finds it by its
 * secret's hash, in whatever organization made it. No secret is kept.
 */
import { randomUUID } from "node:crypto";
import type { ReportShareKind } from "@oculus/core/report-shares";
import { isOrganizationId, isRecordId, isUserId, type OrganizationId } from "@oculus/core";
import type { Queryable } from "./client.js";
import { sql } from "./sql.js";

/** The most links one record or container lists, the newest first. */
export const MAX_REPORT_SHARES = 200;

const HASH = /^[0-9a-f]{64}$/;
const ISO = 'YYYY-MM-DD"T"HH24:MI:SS.MS"Z"';

export interface StoredReportShare {
  readonly id: string;
  readonly kind: ReportShareKind;
  readonly reportId: string;
  readonly recordId: string | null;
  readonly locationId: string | null;
  readonly note: string | null;
  /** Its reader may send recommendations and photographs back (T-176c). */
  readonly allowReply: boolean;
  readonly createdBy: string;
  readonly createdByName: string;
  readonly createdAt: string;
  readonly expiresAt: string;
  readonly revokedAt: string | null;
  readonly revokedByName: string | null;
  /** By the database's clock. */
  readonly open: boolean;
  /** How many times it was opened (at most once an hour is counted), and when last. */
  readonly opened: number;
  readonly lastOpenedAt: string | null;
  readonly downloaded: number;
}

/** What a link is about: a record, or a container. */
export type ReportShareTarget = { readonly recordId: string } | { readonly locationId: string };

const COLUMNS = sql`s.id::text AS id, s.kind, s.report_id::text AS "reportId",
  s.record_id::text AS "recordId", s.location_id::text AS "locationId", s.note,
  s.allow_reply AS "allowReply",
  s.created_by::text AS "createdBy", c.display_name AS "createdByName",
  to_char(s.created_at AT TIME ZONE 'UTC', ${ISO}) AS "createdAt",
  to_char(s.expires_at AT TIME ZONE 'UTC', ${ISO}) AS "expiresAt",
  to_char(s.revoked_at AT TIME ZONE 'UTC', ${ISO}) AS "revokedAt",
  r.display_name AS "revokedByName",
  (s.revoked_at IS NULL AND s.expires_at > clock_timestamp()) AS open,
  e.opened::integer AS opened, e.downloaded::integer AS downloaded,
  to_char(e.last_opened AT TIME ZONE 'UTC', ${ISO}) AS "lastOpenedAt"`;
const FROM = sql`FROM public.report_shares s
  JOIN public.users c ON c.id = s.created_by
  LEFT JOIN public.users r ON r.id = s.revoked_by
  CROSS JOIN LATERAL (
    SELECT count(*) FILTER (WHERE x.what = 'opened') AS opened,
      count(*) FILTER (WHERE x.what = 'downloaded') AS downloaded,
      max(x.at) FILTER (WHERE x.what = 'opened') AS last_opened
    FROM public.report_share_events x
    WHERE x.organization_id = s.organization_id AND x.share_id = s.id) e`;

/** Writes that something happened to a link: made and revoked name who, opened and downloaded never do. */
async function addEvent(
  db: Queryable,
  organizationId: OrganizationId,
  shareId: string,
  what: "made" | "revoked",
  by: string,
): Promise<void> {
  await db.execute(sql`
    INSERT INTO public.report_share_events (organization_id, id, share_id, what, by_user)
    VALUES (${organizationId}::uuid, ${randomUUID()}::uuid, ${shareId}::uuid, ${what}, ${by}::uuid)`);
}

/** Notes that a link was opened, or its PDF taken: at most once an hour each. */
export async function noteReportShareUse(
  db: Queryable,
  organizationId: OrganizationId,
  shareId: string,
  what: "opened" | "downloaded",
): Promise<void> {
  if (!isOrganizationId(organizationId) || !isRecordId(shareId)) return;
  await db.execute(sql`
    INSERT INTO public.report_share_events (organization_id, id, share_id, what)
    SELECT ${organizationId}::uuid, ${randomUUID()}::uuid, ${shareId}::uuid, ${what}
    WHERE NOT EXISTS (
      SELECT 1 FROM public.report_share_events e
      WHERE e.organization_id = ${organizationId}::uuid AND e.share_id = ${shareId}::uuid
        AND e.what = ${what} AND e.at > clock_timestamp() - interval '1 hour')`);
}

/** Inserts a new, open link. The service has checked the person and the report. */
export async function insertReportShare(
  db: Queryable,
  share: {
    readonly organizationId: OrganizationId;
    readonly id: string;
    readonly kind: ReportShareKind;
    readonly reportId: string;
    readonly target: ReportShareTarget;
    readonly tokenHash: string;
    readonly note: string | null;
    readonly lifetimeDays: number;
    readonly allowReply: boolean;
    readonly createdBy: string;
  },
): Promise<void> {
  if (!HASH.test(share.tokenHash)) throw new TypeError("Not a token hash.");
  if (!isUserId(share.createdBy)) throw new TypeError("Not a user.");
  const recordId = "recordId" in share.target ? share.target.recordId : null;
  const locationId = "locationId" in share.target ? share.target.locationId : null;
  await db.execute(sql`
    INSERT INTO public.report_shares (organization_id, id, kind, report_id, record_id, location_id,
      token_hash, note, allow_reply, created_by, created_at, expires_at)
    SELECT ${share.organizationId}::uuid, ${share.id}::uuid, ${share.kind},
      ${share.reportId}::uuid, ${recordId}::uuid, ${locationId}::uuid, ${share.tokenHash},
      ${share.note}, ${share.allowReply}, ${share.createdBy}::uuid, n.at,
      n.at + make_interval(days => ${share.lifetimeDays}::integer)
    FROM (SELECT clock_timestamp() AS at) n`);
  await addEvent(db, share.organizationId, share.id, "made", share.createdBy);
}

/** A record's or container's links, the newest first. */
export async function listReportShares(
  db: Queryable,
  organizationId: OrganizationId,
  target: ReportShareTarget,
): Promise<readonly StoredReportShare[]> {
  const id = "recordId" in target ? target.recordId : target.locationId;
  if (!isOrganizationId(organizationId) || !isRecordId(id)) return Object.freeze([]);
  const about = "recordId" in target ? sql`s.record_id` : sql`s.location_id`;
  return Object.freeze(
    await db.rows<StoredReportShare>(sql`
      SELECT ${COLUMNS} ${FROM}
      WHERE s.organization_id = ${organizationId}::uuid AND ${about} = ${id}::uuid
      ORDER BY s.created_at DESC, s.id
      LIMIT ${MAX_REPORT_SHARES}::integer`),
  );
}

export async function readReportShare(
  db: Queryable,
  organizationId: OrganizationId,
  shareId: string,
): Promise<StoredReportShare | undefined> {
  if (!isOrganizationId(organizationId) || !isRecordId(shareId)) return undefined;
  const [row] = await db.rows<StoredReportShare>(sql`
    SELECT ${COLUMNS} ${FROM}
    WHERE s.organization_id = ${organizationId}::uuid AND s.id = ${shareId}::uuid`);
  return row;
}

/** Revokes a link that isn't revoked already; whether it did. */
export async function revokeReportShare(
  db: Queryable,
  organizationId: OrganizationId,
  shareId: string,
  by: string,
): Promise<boolean> {
  if (!isRecordId(shareId) || !isUserId(by)) return false;
  const rows = await db.rows(sql`
    UPDATE public.report_shares SET revoked_at = clock_timestamp(), revoked_by = ${by}::uuid
    WHERE organization_id = ${organizationId}::uuid AND id = ${shareId}::uuid
      AND revoked_at IS NULL
    RETURNING id`);
  if (rows.length === 0) return false;
  await addEvent(db, organizationId, shareId, "revoked", by);
  return true;
}

/**
 * The open link with this secret's hash, whichever organization made it:
 * not revoked, not expired by the database's clock. An unknown, revoked or
 * expired one is `undefined`, all alike.
 */
export async function findOpenReportShare(
  db: Queryable,
  tokenHash: string,
): Promise<(StoredReportShare & { readonly organizationId: OrganizationId }) | undefined> {
  if (!HASH.test(tokenHash)) return undefined;
  const [row] = await db.rows<StoredReportShare & { organizationId: OrganizationId }>(sql`
    SELECT s.organization_id::text AS "organizationId", ${COLUMNS} ${FROM}
    WHERE s.token_hash = ${tokenHash}
      AND s.revoked_at IS NULL AND s.expires_at > clock_timestamp()`);
  return row;
}

/** What a report is about, by its ID: a link request names only the report. */
export async function reportTarget(
  db: Queryable,
  organizationId: OrganizationId,
  kind: ReportShareKind,
  reportId: string,
): Promise<ReportShareTarget | undefined> {
  if (!isOrganizationId(organizationId) || !isRecordId(reportId)) return undefined;
  const from = {
    condition_check: sql`SELECT record_id::text AS "recordId", NULL::text AS "locationId"
      FROM public.condition_checks`,
    treatment: sql`SELECT record_id::text AS "recordId", NULL::text AS "locationId"
      FROM public.conservation_treatments`,
    assessment: sql`SELECT record_id::text AS "recordId", location_id::text AS "locationId"
      FROM public.collection_assessments`,
  }[kind];
  const [row] = await db.rows<{ recordId: string | null; locationId: string | null }>(sql`
    ${from} WHERE organization_id = ${organizationId}::uuid AND id = ${reportId}::uuid LIMIT 1`);
  if (row === undefined) return undefined;
  if (row.recordId !== null) return { recordId: row.recordId };
  return row.locationId === null ? undefined : { locationId: row.locationId };
}
