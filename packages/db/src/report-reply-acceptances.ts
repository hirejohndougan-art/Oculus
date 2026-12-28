/**
 * A reply to a shared report being accepted (S-1463; migration 1451): who is
 * at it, and the IDs of what it becomes, given before any of it is saved, so
 * a try after one that stopped carries on and saves nothing twice. Loaded
 * through `@oculus/db/on-demand`, never at start-up.
 */
import type { OrganizationId } from "@oculus/core";
import type { Queryable } from "./client.js";
import { sql } from "./sql.js";

/** How long a try holds a reply between two steps; it holds it again at each. */
export const REPLY_CLAIM_MINUTES = 10;

export interface ReplyAcceptance {
  readonly claim: string;
  /** The records its photographs become, in their order. */
  readonly photoIds: readonly string[];
  /** The check or assessment it becomes. */
  readonly becameId: string;
  /** The treatment's version before the reply was added to it, once that was tried. */
  readonly treatmentVersion: number | null;
}

const COLUMNS = sql`claim::text AS claim, photo_ids::text[] AS "photoIds",
  became_id::text AS "becameId", treatment_version AS "treatmentVersion"`;

/**
 * Takes the reply for one try: with these IDs the first time, else with the
 * ones it has. Undefined while another try holds it.
 */
export async function claimReplyAcceptance(
  db: Queryable,
  organizationId: OrganizationId,
  replyId: string,
  fresh: Omit<ReplyAcceptance, "treatmentVersion">,
): Promise<ReplyAcceptance | undefined> {
  const [row] = await db.rows<{
    claim: string;
    photoIds: readonly string[];
    becameId: string;
    treatmentVersion: number | null;
  }>(sql`
    INSERT INTO public.report_reply_acceptances AS a
      (organization_id, reply_id, claim, claimed_until, photo_ids, became_id)
    VALUES (${organizationId}::uuid, ${replyId}::uuid, ${fresh.claim}::uuid,
      clock_timestamp() + make_interval(mins => ${REPLY_CLAIM_MINUTES}::integer),
      ${[...fresh.photoIds]}::uuid[], ${fresh.becameId}::uuid)
    ON CONFLICT (organization_id, reply_id) DO UPDATE
      SET claim = EXCLUDED.claim, claimed_until = EXCLUDED.claimed_until
      WHERE a.claimed_until <= clock_timestamp()
    RETURNING ${COLUMNS}`);
  return row;
}

/** Holds the reply on for its next step; false when another try has it, or it was decided. */
export async function keepReplyClaim(
  db: Queryable,
  organizationId: OrganizationId,
  replyId: string,
  claim: string,
  treatmentVersion?: number,
): Promise<boolean> {
  const n = await db.execute(sql`
    UPDATE public.report_reply_acceptances
    SET claimed_until =
          clock_timestamp() + make_interval(mins => ${REPLY_CLAIM_MINUTES}::integer),
        treatment_version = coalesce(${treatmentVersion ?? null}::integer, treatment_version)
    WHERE organization_id = ${organizationId}::uuid AND reply_id = ${replyId}::uuid
      AND claim = ${claim}::uuid`);
  return n > 0;
}

/** Lets the reply go for the next try, what was saved so far kept. */
export async function releaseReplyClaim(
  db: Queryable,
  organizationId: OrganizationId,
  replyId: string,
  claim: string,
): Promise<void> {
  await db.execute(sql`
    UPDATE public.report_reply_acceptances SET claimed_until = clock_timestamp()
    WHERE organization_id = ${organizationId}::uuid AND reply_id = ${replyId}::uuid
      AND claim = ${claim}::uuid`);
}

/**
 * Ends it with the reply's decision: false while a try other than `claim`
 * holds the reply.
 */
export async function endReplyAcceptance(
  db: Queryable,
  organizationId: OrganizationId,
  replyId: string,
  claim?: string,
): Promise<boolean> {
  await db.execute(sql`
    DELETE FROM public.report_reply_acceptances
    WHERE organization_id = ${organizationId}::uuid AND reply_id = ${replyId}::uuid
      AND (claim = ${claim ?? null}::uuid OR claimed_until <= clock_timestamp())`);
  const left = await db.rows(sql`
    SELECT 1 FROM public.report_reply_acceptances
    WHERE organization_id = ${organizationId}::uuid AND reply_id = ${replyId}::uuid`);
  return left.length === 0;
}

/** A record a try made: its version, and whether it has its file; undefined when it isn't there. */
export async function madePhotoRecord(
  db: Queryable,
  organizationId: OrganizationId,
  recordId: string,
): Promise<{ readonly version: number; readonly filed: boolean } | undefined> {
  const [row] = await db.rows<{ version: number; filed: boolean }>(sql`
    SELECT r.version, EXISTS (
      SELECT 1 FROM public.stored_files f
      WHERE f.organization_id = r.organization_id AND f.record_id = r.id) AS filed
    FROM public.records r
    WHERE r.organization_id = ${organizationId}::uuid AND r.id = ${recordId}::uuid`);
  return row;
}

/** Whether a try made the check or assessment of this ID. */
export async function madeReport(
  db: Queryable,
  organizationId: OrganizationId,
  id: string,
): Promise<boolean> {
  const rows = await db.rows(sql`
    SELECT 1 FROM public.condition_checks
    WHERE organization_id = ${organizationId}::uuid AND id = ${id}::uuid
    UNION ALL
    SELECT 1 FROM public.collection_assessments
    WHERE organization_id = ${organizationId}::uuid AND id = ${id}::uuid`);
  return rows.length > 0;
}
