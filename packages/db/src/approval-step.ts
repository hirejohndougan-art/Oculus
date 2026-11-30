/**
 * The optional approval step (T-035a, D-137): an organization setting, off
 * by default. While it is on, a record is published only from
 * `ready_for_review` (core `applyWorkflowAction`'s option, checked under the
 * record's row lock by `changeWorkflowState`, and by migration 0080's
 * trigger). Every change goes in `approval_step_events`, written by the
 * database. Setting it is a System settings change: the service lets only
 * system managers make it (D-072).
 */
import type { OrganizationId, UserId, Validated } from "@oculus/core";
import type { Queryable } from "./client.js";
import { sql } from "./sql.js";

export interface ApprovalStep {
  readonly required: boolean;
  /** Who turned it on or off last, and when; null before the first change. */
  readonly changedBy: string | null;
  readonly changedAt: string | null;
}

/** The organization's approval step; `undefined` for an unknown organization. */
export async function readApprovalStep(
  db: Queryable,
  organizationId: OrganizationId,
): Promise<ApprovalStep | undefined> {
  const [row] = await db.rows<{
    approval_required: boolean;
    approval_changed_by: string | null;
    changed_at: string | null;
  }>(sql`
    SELECT approval_required, approval_changed_by::text AS approval_changed_by,
      to_char(approval_changed_at AT TIME ZONE 'UTC', 'YYYY-MM-DD"T"HH24:MI:SS.MS"Z"') AS changed_at
    FROM public.organizations WHERE id = ${organizationId}::uuid`);
  return row === undefined
    ? undefined
    : {
        required: row.approval_required,
        changedBy: row.approval_changed_by,
        changedAt: row.changed_at,
      };
}

/** Turns the approval step on or off, in the caller's transaction (logged by 0080's trigger). */
export async function writeApprovalStep(
  db: Queryable,
  organizationId: OrganizationId,
  required: unknown,
  changedBy: UserId,
): Promise<Validated<ApprovalStep>> {
  if (typeof required !== "boolean") {
    return {
      ok: false,
      issues: [{ path: ["required"], code: "invalid_value", message: "Say true or false." }],
    };
  }
  await db.execute(sql`
    UPDATE public.organizations
    SET approval_required = ${required}::boolean, approval_changed_by = ${changedBy}::uuid,
        approval_changed_at = clock_timestamp()
    WHERE id = ${organizationId}::uuid AND approval_required IS DISTINCT FROM ${required}::boolean`);
  const now = await readApprovalStep(db, organizationId);
  if (now === undefined) {
    return {
      ok: false,
      issues: [
        {
          path: ["organizationId"],
          code: "unknown_organization",
          message: "No such organization.",
        },
      ],
    };
  }
  return { ok: true, value: now };
}

/**
 * Whether the organization's approval step is on, read in the caller's
 * transaction with the organization's row locked `FOR SHARE` until it ends:
 * turning the step on or off (an UPDATE of that row) waits for every change
 * of state that has read it, so no publish that read "off" commits after the
 * step went on. Other readers and other changes of state are not held up.
 */
export async function approvalRequired(
  db: Queryable,
  organizationId: OrganizationId,
): Promise<boolean> {
  const [row] = await db.rows<{ on: boolean }>(sql`
    SELECT approval_required AS on FROM public.organizations
    WHERE id = ${organizationId}::uuid FOR SHARE`);
  return row?.on === true;
}
