/**
 * A way out when the secret key is truly lost (S-034g, D-129; migration
 * 0117). Two-step set-ups are sealed with `OCULUS_SECRET_KEY` (D-077); a set-up
 * sealed with a key nobody has can never check a code again, and an admin
 * reset needs a system admin's own second step. `revokeLostKeySecondFactors`
 * revokes every live set-up sealed with a key not in `keptKeyIds` (their
 * recovery codes stop working with them: a code passes only for a factor
 * that isn't revoked, 0014), ends **every** session, clears the revoked
 * people's code counters and unexplained wrong codes (as an admin reset
 * does, S-054a), and logs it in the change log (`system_events`,
 * `second_factors_key_lost`). Everyone whose set-up was revoked sets up
 * two-step sign-in again at their next sign-in, with their password (no
 * enrolment link is made: there may be no email, and D-077 already lets an
 * account with no set-up set one up with its password).
 *
 * It must run as the database's **owner**: the factor guard lets a live
 * set-up be revoked without an admin's pass only in a transaction that
 * wrote a `second_factor_key_losses` row, and the writer can't write one
 * (roles.ts gives it SELECT only). Run by `npm run desktop:two-step-reset`.
 */
import { randomUUID } from "node:crypto";
import type { Database, Queryable } from "./client.js";
import { sql } from "./sql.js";

/** A key fingerprint as it appears in a sealed secret: 8 bytes, as 16 hex digits. */
const KEY_ID = /^[0-9a-f]{16}$/;

/** At most this many kept keys (the current one and the previous ones). */
export const MAX_KEPT_KEYS = 16;

/** How many live set-ups each key fingerprint seals (revoked ones never open again). */
export async function secondFactorKeyUse(
  db: Queryable,
): Promise<ReadonlyMap<string, { readonly factors: number; readonly people: number }>> {
  const [table] = await db.rows<{ present: boolean }>(
    sql`SELECT to_regclass('public.second_factors') IS NOT NULL AS present`,
  );
  const use = new Map<string, { readonly factors: number; readonly people: number }>();
  if (table?.present !== true) return use;
  const rows = await db.rows<{ id: string; factors: number; people: number }>(sql`
    SELECT encode(substring(secret_box FROM 2 FOR 8), 'hex') AS id,
           count(*)::int AS factors, count(DISTINCT user_id)::int AS people
    FROM public.second_factors
    WHERE state <> 'revoked' AND kind = 'totp'
    GROUP BY 1
    ORDER BY 1`);
  for (const r of rows) use.set(r.id, Object.freeze({ factors: r.factors, people: r.people }));
  return use;
}

/** What `revokeLostKeySecondFactors` did. */
export interface KeyLossResult {
  /** Live set-ups revoked (pending and active). */
  readonly revoked: number;
  /** The people they belonged to. */
  readonly people: number;
  /** Sessions ended (everyone's). */
  readonly sessionsEnded: number;
}

/**
 * Revokes every live two-step set-up not sealed with one of `keptKeyIds`
 * (fingerprints as `SecretKeyring.currentKeyId` gives them), ends every
 * session and logs it, in one transaction (see the module header). Locks
 * the user rows (in ID order), then the sessions, then the factor rows, the
 * order every other path takes. Nothing changes and nothing is logged when
 * no live set-up is sealed with another key. Throws a `TypeError` for a
 * malformed `keptKeyIds`; database errors are thrown (an operator's
 * command), `42501` among them when run as the writer instead of the owner.
 */
export async function revokeLostKeySecondFactors(
  owner: Database,
  keptKeyIds: readonly string[],
): Promise<KeyLossResult> {
  if (
    !Array.isArray(keptKeyIds) ||
    keptKeyIds.length > MAX_KEPT_KEYS ||
    !keptKeyIds.every((id) => typeof id === "string" && KEY_ID.test(id))
  ) {
    throw new TypeError("revokeLostKeySecondFactors: keptKeyIds are key fingerprints.");
  }
  const kept = [...new Set(keptKeyIds)].sort();
  return owner.transaction(async (tx) => {
    // Everyone is signed out, so every user row is locked first, in ID order.
    await tx.rows(sql`SELECT 1 FROM public.users ORDER BY id FOR NO KEY UPDATE`);
    await tx.rows(sql`SELECT 1 FROM public.sessions ORDER BY id FOR UPDATE`);
    const lost = await tx.rows<{ id: string; user_id: string }>(sql`
      SELECT id::text AS id, user_id::text AS user_id
      FROM public.second_factors
      WHERE state <> 'revoked' AND kind = 'totp'
        AND encode(substring(secret_box FROM 2 FOR 8), 'hex') <> ALL (${kept}::text[])
      ORDER BY id
      FOR UPDATE`);
    if (lost.length === 0) return Object.freeze({ revoked: 0, people: 0, sessionsEnded: 0 });
    const people = [...new Set(lost.map((f) => f.user_id))].sort();
    const [counted] = await tx.rows<{ n: number }>(
      sql`SELECT count(*)::int AS n FROM public.sessions`,
    );
    // The guard's permission for this transaction (owner only).
    const lossId = randomUUID();
    await tx.execute(sql`
      INSERT INTO public.second_factor_key_losses (id, kept_key_ids)
      VALUES (${lossId}::uuid, ${kept}::text[])`);
    const revoked = await tx.execute(sql`
      UPDATE public.second_factors SET state = 'revoked'
      WHERE id = ANY (${lost.map((f) => f.id)}::uuid[]) AND state <> 'revoked'`);
    await tx.execute(sql`
      UPDATE public.second_factor_key_losses SET revoked_count = ${revoked}
      WHERE id = ${lossId}::uuid`);
    // Everyone signed out: the time first, so 0010's triggers delete their
    // sessions, then whatever is left (a time already ahead of the clock).
    await tx.execute(sql`
      UPDATE public.users
      SET sessions_valid_after = greatest(sessions_valid_after, clock_timestamp())`);
    await tx.execute(sql`DELETE FROM public.sessions`);
    // The revoked people's code counters and unexplained wrong codes, in key
    // order (as an admin reset, S-054a): codes typed against a set-up no key
    // could check are not told later as someone else's.
    const keys = people.flatMap((id) => [`user:${id}`, `wrong:${id}`]).sort();
    await tx.rows(sql`
      SELECT 1 FROM public.second_step_throttles
      WHERE key = ANY (${keys}::text[]) ORDER BY key FOR UPDATE`);
    await tx.execute(sql`
      DELETE FROM public.second_step_throttles WHERE key = ANY (${keys}::text[])`);
    await tx.execute(sql`
      INSERT INTO public.system_events (id, actor_id, kind, factor_count)
      VALUES (${randomUUID()}::uuid, NULL, 'second_factors_key_lost', ${revoked}::integer)`);
    return Object.freeze({
      revoked,
      people: people.length,
      sessionsEnded: counted?.n ?? 0,
    });
  });
}
