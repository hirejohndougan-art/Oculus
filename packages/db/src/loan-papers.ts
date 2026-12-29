/**
 * Loan agreement wording and loan reminders, stored (S-472, D-690;
 * `0700_loan_agreements_and_reminders.sql`). Both are insert only: each save
 * of the wording is a new version, each batch of reminders a row naming the
 * loans. Core checks the wording (loan-agreements.ts); who may do what is
 * the service's (loan-papers.ts there). STAFF ONLY.
 */
import { isOrganizationId, isRecordId, type OrganizationId } from "@oculus/core";
import type { Queryable } from "./client.js";
import { sql } from "./sql.js";

/** The organization's current wording for one direction. */
export interface StoredAgreementWording {
  readonly direction: "in" | "out";
  readonly version: number;
  readonly body: string;
  readonly savedBy: string;
  readonly savedAt: string;
}

/** The newest wording for each direction that has one. */
export async function readAgreementWordings(
  db: Queryable,
  organizationId: OrganizationId,
): Promise<readonly StoredAgreementWording[]> {
  if (!isOrganizationId(organizationId)) return Object.freeze([]);
  const rows = await db.rows<{
    direction: "in" | "out";
    version: number;
    body: string;
    saved_by: string;
    saved_at: string;
  }>(sql`
    SELECT DISTINCT ON (w.direction) w.direction, w.version, w.body, u.display_name AS saved_by,
           to_char(w.saved_at AT TIME ZONE 'UTC', 'YYYY-MM-DD"T"HH24:MI:SS.MS"Z"') AS saved_at
    FROM public.loan_agreement_wordings w
    JOIN public.users u ON u.id = w.saved_by
    WHERE w.organization_id = ${organizationId}::uuid
    ORDER BY w.direction, w.version DESC`);
  return Object.freeze(
    rows.map((r) =>
      Object.freeze({
        direction: r.direction,
        version: r.version,
        body: r.body,
        savedBy: r.saved_by,
        savedAt: r.saved_at,
      }),
    ),
  );
}

/** Saves the wording as version `expectedVersion + 1`; `false` when someone saved meanwhile. */
export async function insertAgreementWording(
  db: Queryable,
  organizationId: OrganizationId,
  direction: "in" | "out",
  body: string,
  expectedVersion: number,
  userId: string,
): Promise<boolean> {
  try {
    await db.execute(sql`
      INSERT INTO public.loan_agreement_wordings (organization_id, direction, version, body, saved_by)
      VALUES (${organizationId}::uuid, ${direction}, ${expectedVersion + 1}::integer, ${body},
              ${userId}::uuid)`);
    return true;
  } catch (error) {
    if ((error as { code?: unknown } | null)?.code === "23505") return false;
    throw error;
  }
}

/** What a link to a loan is checked against (S-474): its direction and every record it names. */
export interface LoanLinks {
  readonly direction: "in" | "out";
  readonly agentId: string;
  readonly recordIds: readonly string[];
}

/** The links of each of `loanIds` in one read; a missing one or another organization's is left out. */
export async function readLoansLinks(
  db: Queryable,
  organizationId: OrganizationId,
  loanIds: readonly string[],
): Promise<ReadonlyMap<string, LoanLinks>> {
  const ids = [...new Set(loanIds)].filter((id) => isRecordId(id));
  if (!isOrganizationId(organizationId) || ids.length === 0) return new Map();
  const rows = await db.rows<{
    id: string;
    direction: "in" | "out";
    agent_id: string;
    records: string[];
  }>(sql`
    SELECT l.id::text AS id, l.direction, l.agent_id::text AS agent_id,
           ARRAY(SELECT r.record_id::text FROM public.loan_records r
                 WHERE r.organization_id = l.organization_id AND r.loan_id = l.id) AS records
    FROM public.loans l
    WHERE l.organization_id = ${organizationId}::uuid AND l.id = ANY(${ids}::uuid[])`);
  return new Map(
    rows.map((row) => [
      row.id,
      Object.freeze({
        direction: row.direction,
        agentId: row.agent_id,
        recordIds: Object.freeze(row.records),
      }),
    ]),
  );
}

/** One loan's links, or undefined for a missing one or another organization's. */
export async function readLoanLinks(
  db: Queryable,
  organizationId: OrganizationId,
  loanId: string,
): Promise<LoanLinks | undefined> {
  return (await readLoansLinks(db, organizationId, [loanId])).get(loanId);
}

/** The most loans one batch of reminders names. */
export const MAX_REMINDER_LOANS = 100;

/** Records a batch of loan reminders sent by `userId` to `recipients` people. */
export async function insertLoanReminderBatch(
  db: Queryable,
  organizationId: OrganizationId,
  id: string,
  userId: string,
  loanIds: readonly string[],
  recipients: number,
): Promise<void> {
  if (!isOrganizationId(organizationId) || !isRecordId(id)) throw new TypeError("Bad batch.");
  if (
    loanIds.length < 1 ||
    loanIds.length > MAX_REMINDER_LOANS ||
    !loanIds.every((l) => isRecordId(l))
  ) {
    throw new TypeError(`A batch names 1 to ${String(MAX_REMINDER_LOANS)} loans.`);
  }
  await db.execute(sql`
    INSERT INTO public.loan_reminders (organization_id, id, sent_by, loan_ids, recipients)
    VALUES (${organizationId}::uuid, ${id}::uuid, ${userId}::uuid, ${[...loanIds]}::uuid[],
            ${recipients}::integer)`);
}

/** When each of `loanIds` was last reminded, by ID (those never reminded left out). */
export async function lastLoanReminders(
  db: Queryable,
  organizationId: OrganizationId,
  loanIds: readonly string[],
): Promise<ReadonlyMap<string, string>> {
  const ids = [...new Set(loanIds)].filter((l) => isRecordId(l));
  if (!isOrganizationId(organizationId) || ids.length === 0) return new Map();
  const rows = await db.rows<{ id: string; at: string }>(sql`
    SELECT l.id::text AS id,
           to_char(max(r.sent_at) AT TIME ZONE 'UTC', 'YYYY-MM-DD"T"HH24:MI:SS.MS"Z"') AS at
    FROM public.loan_reminders r
    CROSS JOIN LATERAL unnest(r.loan_ids) AS l(id)
    WHERE r.organization_id = ${organizationId}::uuid
      AND r.loan_ids && ${ids}::uuid[]
      AND l.id = ANY(${ids}::uuid[])
    GROUP BY l.id`);
  return new Map(rows.map((r) => [r.id, r.at]));
}
