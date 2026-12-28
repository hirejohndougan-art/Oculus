/**
 * "Lost your code?" (S-422, D-414, migration 0567): starting over by an
 * emailed link. John (2026-12-09) chose only the reset by email link,
 * knowing that anyone who can read the person's email could then get in.
 *
 * - `requestLostCodeLink`: from a sign-in waiting for its second step (the
 *   right password typed), a single-use link to the account's **own**
 *   address, never one given in the request. 32 random bytes, stored only
 *   as SHA-256, good for 30 minutes, one live link per person (a new one
 *   supersedes the old), at most one a minute and 3 an hour per person and
 *   3 per sign-in (0567's guard). The answer is the same whether or not a
 *   link was made or the mail went out: only the caller's own session is
 *   checked out loud.
 * - `useLostCodeLink`: from the sign-in that asked for it, or a later one of
 *   the same person (the password typed again), in one transaction: the link
 *   is used, every other session of the person ends by time (S-441: their
 *   `sessions_valid_after` moves, and this waiting sign-in is made again
 *   after it, as at a move), their set-up is
 *   revoked (so their recovery codes stop working too), their wrong-code
 *   counters are cleared, and an enrolment token (D-077) is made from the
 *   link with the same hash, so every start of the new set-up must present
 *   the link's token: the password alone still sets nothing up. After the
 *   commit, the person is told and every other active system manager gets
 *   a notice. One refusal for every reason the link can't be used.
 * - **Only after a password.** A sign-in a provider began (D-417) has none,
 *   and the provider is often the mailbox's own, so it is offered and sent
 *   no link and can't use one (S-1525, D-1206): the mailbox alone would be
 *   enough otherwise.
 * - `lostCodeLinkOffered`: whether the code screen offers the link (the
 *   setting is on and the person has a set-up, or a reset's set-up to
 *   finish). Mail being set up is the caller's part.
 *
 * The database decides each of these again (0567): the setting, the
 * session, the token's hash, its life, its single use, and that a factor
 * is revoked and a token made only with a link used in that transaction.
 */
import { createHash, randomBytes, randomUUID } from "node:crypto";
import type { SessionId, UserId } from "@oculus/core";
import type { Database, Queryable } from "./client.js";
import {
  beganWithProvider,
  callOptions,
  failureFor,
  inTransaction,
  readPendingSession,
  type NoSession,
  type SessionCallOptions,
  type SessionFailure,
} from "./sessions.js";
import { sql } from "./sql.js";

/** How long a reset link works (0567's check). */
export const LOST_CODE_LINK_SECONDS = 30 * 60;

/** How long setting up after a used link may take before the link must be asked for again. */
export const LOST_CODE_SET_UP_SECONDS = 30 * 60;

const ISO = 'YYYY-MM-DD"T"HH24:MI:SS.MS"Z"';
const TOKEN = /^[A-Za-z0-9_-]{43}$/;

/** The reset link's message: to the account's own address only. */
export interface LostCodeLinkMessage {
  readonly email: string;
  /** 32 random bytes, base64url. **Secret to the person**: only in the message. */
  readonly token: string;
  readonly expiresAt: string;
}

/** Sends the reset link (the mailer's). Rejects if it wasn't queued. */
export type LostCodeLinkDelivery = (message: LostCodeLinkMessage) => Promise<void>;

/** After a reset by link: to the person, and to each other active system manager. */
export type LostCodeResetMessage =
  | { readonly to: "person"; readonly email: string; readonly at: string }
  | {
      readonly to: "system_admin";
      readonly email: string;
      readonly at: string;
      /** Whose two-step sign-in was reset (by address only, never the self-chosen name). */
      readonly person: string;
    };

/** Sends one of those notices. Rejects if it wasn't queued. */
export type LostCodeResetDelivery = (message: LostCodeResetMessage) => Promise<void>;

function sha256Text(text: string): Buffer {
  return createHash("sha256").update(text, "utf8").digest();
}

function constraintOf(error: unknown): string | undefined {
  if (typeof error !== "object" || error === null) return undefined;
  const { constraint } = error as { constraint?: unknown };
  return typeof constraint === "string" ? constraint : undefined;
}

/** A refusal by 0567's link guards (and the factor and token guards it amends). */
function linkGuardRefused(error: unknown): boolean {
  const c = constraintOf(error);
  return (
    c !== undefined &&
    (c.startsWith("second_step_lost_code_links_") ||
      c === "second_step_enrolment_tokens_new" ||
      c === "second_factors_state")
  );
}

/** Whether the stored sign-in rules allow it (on unless `lostCodeByEmail` is false). */
async function settingOn(q: Queryable): Promise<boolean> {
  const rows = await q.rows<{ on: boolean }>(sql`
    SELECT coalesce((SELECT s.settings -> 'lostCodeByEmail' FROM public.system_settings s),
                    'true'::jsonb) = 'true'::jsonb AS on`);
  return rows[0]?.on === true;
}

/**
 * Whether `userId` has something a link may reset (a set-up in use, or a
 * reset's set-up to finish) and hasn't used a password reset link they asked
 * for in the last 7 days (the mailbox alone must not replace both factors),
 * asked from a sign-in whose password was typed (`sessionId`; S-1525).
 */
async function resettable(q: Queryable, userId: UserId, sessionId: SessionId): Promise<boolean> {
  if (await beganWithProvider(q, sessionId)) return false;
  const rows = await q.rows<{ yes: boolean }>(sql`
    SELECT (EXISTS (SELECT 1 FROM public.second_factors
                    WHERE user_id = ${userId}::uuid AND state = 'active')
            OR public.second_step_token_required(${userId}::uuid))
           AND NOT public.second_step_lost_code_after_reset(${userId}::uuid) AS yes`);
  return rows[0]?.yes === true;
}

/**
 * Whether the code screen of the waiting sign-in `token` offers "Lost your
 * code?": the setting is on and the person has a set-up (or a reset's set-up
 * to finish). `false` for anything else, a database failure included.
 */
export async function lostCodeLinkOffered(
  db: Queryable,
  token: unknown,
  options: SessionCallOptions = {},
): Promise<boolean> {
  const call = callOptions(options);
  const pending = await readPendingSession(db, token, call);
  if (!pending.ok) return false;
  try {
    return (
      (await settingOn(db)) &&
      (await resettable(db, pending.session.userId, pending.session.sessionId))
    );
  } catch (error) {
    failureFor(error, call);
    return false;
  }
}

/** What `requestLostCodeLink` answers: the same whether or not a link went. */
export interface LostCodeRequested {
  readonly ok: true;
}

/**
 * Emails a reset link for the person whose sign-in `token` is waiting for
 * its second step. `NO_SESSION` only for the caller's own session; every
 * other outcome (the setting off, nothing to reset, too soon, too many,
 * mail refused) is the same `{ ok: true }`, so the reply tells nobody more
 * than the password step did.
 */
export async function requestLostCodeLink(
  db: Database,
  token: unknown,
  deliver: LostCodeLinkDelivery,
  options: SessionCallOptions = {},
): Promise<LostCodeRequested | NoSession | SessionFailure> {
  const call = callOptions(options);
  if (typeof deliver !== "function") throw new TypeError("deliver is a function.");
  const pending = await readPendingSession(db, token, call);
  if (!pending.ok) return pending;
  const { sessionId, userId } = pending.session;
  const linkToken = randomBytes(32).toString("base64url");
  let made: { email: string; expiresAt: string } | undefined;
  try {
    made = await inTransaction(db, async (tx) => {
      if (!(await settingOn(tx)) || !(await resettable(tx, userId, sessionId))) return undefined;
      const rows = await tx.rows<{ email: string; expires_at: string }>(sql`
        WITH link AS (
          INSERT INTO public.second_step_lost_code_links
            (id, user_id, session_id, token_hash, created_at, created_xact, expires_at)
          VALUES (${randomUUID()}::uuid, ${userId}::uuid, ${sessionId}::uuid,
                  ${sha256Text(linkToken)}, clock_timestamp(), pg_current_xact_id(),
                  clock_timestamp() + interval '30 minutes')
          RETURNING user_id, expires_at)
        SELECT u.email, to_char(l.expires_at AT TIME ZONE 'UTC', ${ISO}) AS expires_at
        FROM link l JOIN public.users u ON u.id = l.user_id`);
      const row = rows[0];
      return row === undefined ? undefined : { email: row.email, expiresAt: row.expires_at };
    });
  } catch (error) {
    // Too soon, too many, the setting turned off or the set-up gone
    // meanwhile: the same answer as a link sent.
    if (linkGuardRefused(error)) return { ok: true };
    return failureFor(error, call);
  }
  if (made !== undefined) {
    // Sent after the commit (as every other link); a failure is the same answer.
    try {
      await deliver(
        Object.freeze({ email: made.email, token: linkToken, expiresAt: made.expiresAt }),
      );
    } catch {
      // Dropped unread: the mailer logs what it refused.
    }
  }
  return { ok: true };
}

/** Every reason a link can't be used, as one answer. */
export interface LostCodeLinkRefused {
  readonly ok: false;
  readonly code: "link_not_valid";
  readonly message: string;
}

const LINK_NOT_VALID: LostCodeLinkRefused = Object.freeze({
  ok: false,
  code: "link_not_valid",
  message:
    "That link can't be used: it may have expired, been used already, or been replaced by a newer one. Sign in and ask for a new one.",
});

/** A used link: set up again now, presenting the same link's token (`setUpLink`). */
export interface LostCodeLinkUsed {
  readonly ok: true;
  /** How many other sessions of the person ended. */
  readonly ended: number;
  /** Whether a set-up in use was revoked (false when finishing a reset's set-up). */
  readonly reset: boolean;
  /** Until when the link's token works as the set-up code. */
  readonly setUpBy: string;
}

/**
 * Uses the reset link `linkToken` from the waiting sign-in `token` (the one
 * that asked for it, or a later one of the same person). See the module
 * comment for what happens in its transaction. `notify` gets the notices
 * after the commit; its failures are dropped.
 */
export async function useLostCodeLink(
  db: Database,
  token: unknown,
  linkToken: unknown,
  notify: LostCodeResetDelivery,
  options: SessionCallOptions = {},
): Promise<LostCodeLinkUsed | LostCodeLinkRefused | NoSession | SessionFailure> {
  const call = callOptions(options);
  if (typeof notify !== "function") throw new TypeError("notify is a function.");
  if (typeof linkToken !== "string" || !TOKEN.test(linkToken)) return LINK_NOT_VALID;
  const pending = await readPendingSession(db, token, call);
  if (!pending.ok) return pending;
  const { sessionId, userId } = pending.session;
  const hash = sha256Text(linkToken);
  let done:
    | {
        ended: number;
        reset: boolean;
        setUpBy: string;
        at: string;
        email: string;
        managers: string[];
      }
    | undefined;
  try {
    done = await inTransaction(db, async (tx) => {
      // The user row first, as every other path locks; then the sessions.
      const users = await tx.rows<{ email: string }>(sql`
        SELECT email FROM public.users
        WHERE id = ${userId}::uuid AND disabled_at IS NULL FOR NO KEY UPDATE`);
      const email = users[0]?.email;
      if (email === undefined) return undefined;
      // Then the settings row, before the sessions (S-441): the order a
      // sign-in rule change takes (users, settings, sessions; 0412), so the
      // two can't deadlock. The guard reads it again, already held.
      const allowed = await tx.rows<{ allowed: boolean }>(sql`
        SELECT public.sign_in_lost_code_by_email_allowed() AS allowed`);
      if (allowed[0]?.allowed !== true) return undefined;
      await tx.rows(sql`
        SELECT 1 FROM public.sessions WHERE user_id = ${userId}::uuid ORDER BY id FOR UPDATE`);
      // The link, by its hash, the person's own and live; the guard checks
      // its life, the setting, the session and that there is something to reset.
      const links = await tx.rows<{ id: string }>(sql`
        UPDATE public.second_step_lost_code_links
        SET used_at = clock_timestamp(), used_session_id = ${sessionId}::uuid
        WHERE token_hash = ${hash} AND user_id = ${userId}::uuid
          AND used_at IS NULL AND superseded_at IS NULL
        RETURNING id::text AS id`);
      const linkId = links[0]?.id;
      if (linkId === undefined) return undefined;
      // Every session ends by time (S-441, 0589), as at a move (0271): a
      // password reset link sent before stops working, and a session
      // another transaction made meanwhile is dead too. This waiting
      // sign-in is made again after the new time, with the same token.
      const ending = await tx.rows<{ ended: number }>(sql`
        SELECT public.second_step_lost_code_end_sessions(${userId}::uuid) AS ended`);
      const ended = ending[0]?.ended ?? 0;
      const reset = await tx.execute(sql`
        UPDATE public.second_factors SET state = 'revoked'
        WHERE user_id = ${userId}::uuid AND state = 'active'`);
      await tx.execute(sql`
        UPDATE public.second_factors SET state = 'revoked'
        WHERE user_id = ${userId}::uuid AND state = 'pending'`);
      const made = await tx.rows<{ expires_at: string; at: string }>(sql`
        INSERT INTO public.second_step_enrolment_tokens
          -- The token's stored hash is SHA-256 of its proof, which is the
          -- link's own hash (S-410, 0568).
          (user_id, token_hash, created_by_link, created_at, expires_at)
        VALUES (${userId}::uuid, sha256(${hash}), ${linkId}::uuid, clock_timestamp(),
                clock_timestamp() + make_interval(secs => ${LOST_CODE_SET_UP_SECONDS}))
        RETURNING to_char(expires_at AT TIME ZONE 'UTC', ${ISO}) AS expires_at,
                  to_char(created_at AT TIME ZONE 'UTC', ${ISO}) AS at`);
      // As a system manager's reset: the person's counters, then their
      // unexplained wrong codes (codes typed against the set-up just revoked).
      await tx.execute(sql`
        DELETE FROM public.second_step_throttles WHERE key = ${`user:${userId}`}`);
      await tx.execute(sql`
        DELETE FROM public.second_step_throttles WHERE key = ${`wrong:${userId}`}`);
      const managers = await tx.rows<{ email: string }>(sql`
        SELECT email FROM public.users
        WHERE system_admin AND disabled_at IS NULL AND id <> ${userId}::uuid
        ORDER BY email`);
      return {
        ended,
        reset: reset > 0,
        setUpBy: made[0]?.expires_at ?? "",
        at: made[0]?.at ?? "",
        email,
        managers: managers.map((m) => m.email),
      };
    });
  } catch (error) {
    if (linkGuardRefused(error)) return LINK_NOT_VALID;
    return failureFor(error, call);
  }
  if (done === undefined) return LINK_NOT_VALID;
  // After the commit; failures dropped unread (the mailer logs refusals).
  const send = async (message: LostCodeResetMessage): Promise<void> => {
    try {
      await notify(Object.freeze(message));
    } catch {
      // Nothing to undo: the reset stands.
    }
  };
  await send({ to: "person", email: done.email, at: done.at });
  for (const manager of done.managers) {
    await send({ to: "system_admin", email: manager, at: done.at, person: done.email });
  }
  return { ok: true, ended: done.ended, reset: done.reset, setUpBy: done.setUpBy };
}
