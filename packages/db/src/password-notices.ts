/**
 * The people to email about a password that stopped working (S-139, D-870).
 *
 * Whoever still had a scrypt hash when 0891 ended them has no password
 * (`users.password_hash` NULL) and must choose a new one. They were told
 * before that update (0890) and are told once more after it.
 * `users.password_notice_at` says who was told since.
 *
 * Addresses only ever go to the mailer: nothing here is logged or shown.
 */
import type { UserId } from "@oculus/core";
import type { Queryable } from "./client.js";
import { sql } from "./sql.js";

/** The most people one look claims: a batch well inside the mailer's queue. */
export const MAX_PASSWORD_NOTICES = 50;

/** One person to tell. */
export interface PasswordNotice {
  readonly userId: UserId;
  readonly email: string;
}

/**
 * Claims up to `limit` people to tell and marks them told, so no one is
 * told twice, by this server or another. Only people who could sign in: an
 * account that isn't disabled, with an organization or a system manager's.
 */
export async function claimPasswordNotices(
  db: Queryable,
  limit: number = MAX_PASSWORD_NOTICES,
): Promise<readonly PasswordNotice[]> {
  const most = Math.min(Math.max(0, Math.floor(limit)), MAX_PASSWORD_NOTICES);
  if (most === 0) return [];
  const rows = await db.rows<{ user_id: UserId; email: string }>(sql`
    UPDATE public.users SET password_notice_at = clock_timestamp()
    WHERE id IN (
      SELECT u.id FROM public.users u
      WHERE u.password_hash IS NULL AND u.password_notice_at IS NULL
        AND u.disabled_at IS NULL
        AND (u.system_admin OR EXISTS (
          SELECT 1 FROM public.organization_members m WHERE m.user_id = u.id))
      ORDER BY u.id LIMIT ${most}
      FOR NO KEY UPDATE SKIP LOCKED)
    RETURNING id::text AS user_id, email`);
  return rows.map((r) => Object.freeze({ userId: r.user_id, email: r.email }));
}

/** Takes a claim back when the email couldn't be handed over, so it is tried again. */
export async function returnPasswordNotice(db: Queryable, userId: UserId): Promise<void> {
  await db.execute(
    sql`UPDATE public.users SET password_notice_at = NULL WHERE id = ${userId}::uuid`,
  );
}
