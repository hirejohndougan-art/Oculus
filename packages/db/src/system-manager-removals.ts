/**
 * Requests to demote or disable a system manager (T-150b, D-330; migration
 * 0329). One system manager asks; another confirms with a second step
 * (`confirmSystemManagerRemovalWithSecondStep`, second-factor.ts), which
 * makes the change; or someone cancels. The database checks who may ask,
 * cancel and confirm for every writer. Install-wide, as system managers
 * are (D-019): the list is shown to system managers only.
 */
import { randomUUID } from "node:crypto";
import { isUserId, issue, type UserId, type Validated } from "@oculus/core";
import type { Queryable } from "./client.js";
import { sql } from "./sql.js";

/** What the writer needs on 0329's table, beyond SELECT: asked, then confirmed or cancelled once. */
export const SYSTEM_MANAGER_REMOVAL_TABLE_PRIVILEGES: Readonly<Record<string, readonly string[]>> =
  Object.freeze({ system_manager_removals: Object.freeze(["INSERT", "UPDATE"]) });

/** How long a request stays open (0329). */
export const REMOVAL_OPEN_DAYS = 7;

export const REMOVAL_ACTIONS = Object.freeze(["demote", "disable"] as const);
export type RemovalAction = (typeof REMOVAL_ACTIONS)[number];

export interface OpenRemoval {
  readonly id: string;
  readonly userId: UserId;
  readonly userName: string;
  readonly userEmail: string;
  readonly action: RemovalAction;
  readonly requestedBy: UserId;
  readonly requestedByName: string;
  readonly requestedAt: string;
  readonly expiresAt: string;
}

function refused<T>(code: string, message: string): Validated<T> {
  return { ok: false, issues: [issue([], code, message)] };
}

function constraintOf(error: unknown): string | undefined {
  if (typeof error !== "object" || error === null) return undefined;
  const d = Object.getOwnPropertyDescriptor(error, "constraint");
  return d !== undefined && typeof d.value === "string" ? d.value : undefined;
}

/**
 * Asks for `userId` to be demoted or disabled, by `requestedBy` (an active
 * system manager; the caller has checked the recent sign-in). One open
 * request per person and action (`already_asked`).
 */
export async function insertRemovalRequest(
  tx: Queryable,
  requestedBy: UserId,
  userId: UserId,
  action: RemovalAction,
): Promise<Validated<{ readonly id: string }>> {
  const id = randomUUID();
  try {
    await tx.execute(sql`
      INSERT INTO public.system_manager_removals (id, user_id, action, requested_by)
      VALUES (${id}::uuid, ${userId}::uuid, ${action}, ${requestedBy}::uuid)`);
    return { ok: true, value: Object.freeze({ id }) };
  } catch (error) {
    const lost = constraintOf(error);
    if (lost === "system_manager_removals_open") {
      return refused(
        "already_asked",
        "This has been asked for already and waits for a confirmation.",
      );
    }
    if (lost === "system_manager_removals_subject") {
      return refused(
        "cannot_remove",
        action === "demote"
          ? "Only a system manager can stop being one, and the first account always is one."
          : "Only an active system manager is disabled this way.",
      );
    }
    if (lost === "system_manager_removals_by") {
      return refused("not_permitted", "Only an active system manager may ask for this.");
    }
    throw error;
  }
}

/** Cancels an open request; `unknown_removal` when there is no open one. */
export async function cancelRemovalRequest(
  tx: Queryable,
  removalId: string,
  cancelledBy: UserId,
): Promise<Validated<{ readonly userId: UserId; readonly action: RemovalAction }>> {
  if (!isUserId(removalId)) return refused("unknown_removal", "There is no such request.");
  const own = await tx.rows<{ mine: boolean }>(sql`
    SELECT user_id = ${cancelledBy}::uuid AND requested_by <> ${cancelledBy}::uuid AS mine
    FROM public.system_manager_removals WHERE id = ${removalId}::uuid`);
  if (own[0]?.mine === true) {
    return refused(
      "not_permitted",
      "Another system manager asked for this about you, so another must cancel it.",
    );
  }
  const rows = await tx.rows<{ user_id: UserId; action: RemovalAction }>(sql`
    UPDATE public.system_manager_removals
    SET cancelled_by = ${cancelledBy}::uuid, cancelled_at = now()
    WHERE id = ${removalId}::uuid AND confirmed_at IS NULL AND cancelled_at IS NULL
    RETURNING user_id::text AS user_id, action`);
  const row = rows[0];
  if (row === undefined) return refused("unknown_removal", "There is no such open request.");
  return { ok: true, value: Object.freeze({ userId: row.user_id, action: row.action }) };
}

/** The open requests, oldest first (at most 100; there are rarely more than a few). */
export async function listOpenRemovals(q: Queryable): Promise<readonly OpenRemoval[]> {
  const rows = await q.rows<{
    id: string;
    user_id: UserId;
    user_name: string;
    user_email: string;
    action: RemovalAction;
    requested_by: UserId;
    requested_by_name: string;
    requested_at: string;
    expires_at: string;
  }>(sql`
    SELECT r.id::text AS id, r.user_id::text AS user_id, u.display_name AS user_name,
           u.email AS user_email, r.action, r.requested_by::text AS requested_by,
           a.display_name AS requested_by_name,
           to_char(r.requested_at AT TIME ZONE 'UTC', 'YYYY-MM-DD"T"HH24:MI:SS.MS"Z"') AS requested_at,
           to_char((r.requested_at + make_interval(days => ${REMOVAL_OPEN_DAYS}))
                   AT TIME ZONE 'UTC', 'YYYY-MM-DD"T"HH24:MI:SS.MS"Z"') AS expires_at
    FROM public.system_manager_removals r
    JOIN public.users u ON u.id = r.user_id
    JOIN public.users a ON a.id = r.requested_by
    WHERE r.confirmed_at IS NULL AND r.cancelled_at IS NULL
      AND r.requested_at > now() - make_interval(days => ${REMOVAL_OPEN_DAYS})
    ORDER BY r.requested_at, r.id
    LIMIT 100`);
  return Object.freeze(
    rows.map((r) =>
      Object.freeze({
        id: r.id,
        userId: r.user_id,
        userName: r.user_name,
        userEmail: r.user_email,
        action: r.action,
        requestedBy: r.requested_by,
        requestedByName: r.requested_by_name,
        requestedAt: r.requested_at,
        expiresAt: r.expires_at,
      }),
    ),
  );
}
