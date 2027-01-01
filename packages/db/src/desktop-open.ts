/**
 * Opening Oculus on a desktop install without signing in (S-3760, D-1510;
 * John, 2027-01-01: "bypass logging in", and of the ways offered, "Never
 * ask at all"). Only where the database carries the owner's desktop mark
 * (0265), exactly one account can be used, and that person hasn't turned on
 * a second step for themselves: with more people, who is at the keyboard is
 * theirs to say.
 *
 * No password was typed, so the session says so the way a provider's
 * sign-in does (0834): `signed_in_with` holds a fixed ID that is no
 * provider's, and the password counts as entered a day ago. Every step that
 * asks for a password just entered still asks for it.
 */
import { clientLabel, hashSessionToken, newSessionId, newSessionToken } from "@oculus/core";
import type { UserId } from "@oculus/core";
import type { Database } from "./client.js";
import { completeDesktopSignIn } from "./second-factor.js";
import {
  callOptions,
  failureFor,
  inTransaction,
  policyFromSettings,
  type FullSession,
  type IssuedSession,
  type SessionCallOptions,
  type SessionFailure,
} from "./sessions.js";
import { sql } from "./sql.js";

/** In `signed_in_with`: this computer itself, never a provider's ID. */
export const THIS_COMPUTER = "00000000-0000-4000-8000-00000000c0de";

export interface DesktopNotOpened {
  readonly ok: false;
  readonly code: "sign_in_needed";
}
const SIGN_IN_NEEDED: DesktopNotOpened = Object.freeze({ ok: false, code: "sign_in_needed" });

/** A full session for the one person who uses this computer's Oculus. */
export async function openDesktop(
  db: Database,
  input: { readonly source: string; readonly clientLabel?: string },
  options: SessionCallOptions = {},
): Promise<IssuedSession<FullSession> | DesktopNotOpened | SessionFailure> {
  const call = callOptions(options);
  const token = newSessionToken();
  try {
    const limits = await policyFromSettings(db);
    const made = await inTransaction(db, async (tx) => {
      const people = await tx.rows<{ id: UserId; second: boolean }>(sql`
        SELECT u.id::text AS id,
               EXISTS (SELECT 1 FROM public.second_factors f
                       WHERE f.user_id = u.id AND f.state = 'active') AS second
        FROM public.users u
        WHERE u.disabled_at IS NULL AND public.desktop_install_marked()
        ORDER BY u.id
        LIMIT 2
        FOR SHARE OF u`);
      const [person] = people;
      if (people.length !== 1 || person === undefined || person.second) return false;
      await tx.execute(sql`
        INSERT INTO public.sessions
          (id, token_hash, user_id, organization_id, stage, signed_in_at, created_at,
           last_seen_at, rotated_at, password_at, idle_seconds, absolute_seconds, expires_at,
           client_label, signed_in_with)
        SELECT ${newSessionId()}::uuid, ${hashSessionToken(token)}, ${person.id}::uuid, NULL,
               'second_step', t, t, t, t, t - interval '24 hours',
               ${limits.idleSeconds}, ${limits.absoluteSeconds}, t + interval '10 minutes',
               ${clientLabel(input.clientLabel) ?? null}, ${THIS_COMPUTER}::uuid
        FROM (SELECT clock_timestamp() AS t) c`);
      return true;
    });
    if (!made) return SIGN_IN_NEEDED;
    const done = await completeDesktopSignIn(db, token, { source: input.source }, options);
    if (done.ok) return done;
    // Anything about the person, such as an organization to choose, is the sign-in screen's.
    return done.code === "timeout" ||
      done.code === "database_unavailable" ||
      done.code === "retry" ||
      done.code === "internal_error"
      ? done
      : SIGN_IN_NEEDED;
  } catch (error) {
    return failureFor(error, call) as SessionFailure;
  }
}
