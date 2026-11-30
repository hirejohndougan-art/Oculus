/**
 * The mark of a restore that hasn't finished (S-094a, D-183).
 *
 * A backup holds the sign-ins of its own moment: sessions since ended, reset
 * links since used or revoked. `restore` ends them (S-060c), but only after
 * pg_restore's one transaction has committed and the long check has passed,
 * so a restore killed in between used to leave a complete database in which
 * they all still worked, with nothing in it saying so.
 *
 * So before pg_restore runs, `restore` makes an empty schema of this name in
 * the (still empty) target, in its own committed statement. It is dropped in
 * the same transaction that ends the backup's sign-ins, and at no other time
 * once anything has been restored. A database that has it was therefore
 * restored without that last step: the server, the desktop launcher, the
 * migration runner, `db:backup`, the files commands and the desktop's
 * password and two-step reset commands refuse it. Any role can see whether it is
 * there; making or dropping it takes the database's owner.
 */
import type { Queryable } from "./client.js";
import { sql } from "./sql.js";

export const RESTORE_MARK_SCHEMA = "oculus_restore_unfinished";

/** What to tell a person whose database carries the mark. */
export const RESTORE_UNFINISHED_MESSAGE =
  "A restore into this database did not finish: it may be incomplete or unchecked, and sign-ins and password reset links from the backup may still work in it. (If db:restore is still running on it, wait for it to end.) Otherwise do not use it: stop any Oculus server pointed at it, drop it, create a new empty database (CREATE DATABASE ... TEMPLATE template0) and run db:restore again.";

/** Whether the database carries the mark of an unfinished restore. */
export async function restoreUnfinished(db: Queryable): Promise<boolean> {
  const [row] = await db.rows<{ marked: boolean }>(sql`
    SELECT EXISTS (SELECT 1 FROM pg_catalog.pg_namespace
                   WHERE nspname = ${RESTORE_MARK_SCHEMA}) AS marked`);
  if (row === undefined) throw new Error("the catalog query returned no row");
  return row.marked;
}
