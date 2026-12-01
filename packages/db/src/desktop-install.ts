/**
 * The desktop install's mark (T-105a, D-216, migration 0265): one row in
 * `desktop_install` that only the database owner writes. While it is
 * there, someone with no two-step set-up in use signs in, and re-enters the
 * password, without a second step (`completeDesktopSignIn`, and
 * `reauthenticate` with no code). `npm run desktop:database` makes it; the
 * owner's command removes it when the database moves to a server, after
 * which everyone sets up two-step sign-in at their next sign-in. `npm run
 * setup` and a server install never make it, and nothing in the admin can.
 *
 * Both functions take the **owner's** connection: the writer role has no
 * INSERT or DELETE on the table, so with it they fail (`42501`).
 */
import type { Database } from "./client.js";
import { sql } from "./sql.js";

/** Marks this database as a desktop install's; false if it was already. Owner only. */
export async function markDesktopInstall(owner: Database): Promise<boolean> {
  const made = await owner.execute(sql`
    INSERT INTO public.desktop_install (singleton, marked_at) VALUES (true, clock_timestamp())
    ON CONFLICT (singleton) DO NOTHING`);
  return made === 1;
}

/**
 * Removes the desktop mark, for a database moving to a server: two-step
 * sign-in is required again for everyone from their next sign-in, and
 * every session ends now (they were signed in without it). False if there
 * was no mark. Owner only.
 */
export async function unmarkDesktopInstall(owner: Database): Promise<boolean> {
  return owner.transaction(async (tx) => {
    const removed = await tx.execute(sql`DELETE FROM public.desktop_install`);
    if (removed === 0) return false;
    // Everyone signed out, as a key-loss reset does: the time first, so the
    // session triggers delete their sessions, then whatever is left.
    await tx.rows(sql`SELECT 1 FROM public.users ORDER BY id FOR NO KEY UPDATE`);
    await tx.execute(sql`
      UPDATE public.users
      SET sessions_valid_after = greatest(sessions_valid_after, clock_timestamp())`);
    await tx.execute(sql`DELETE FROM public.sessions`);
    return true;
  });
}
