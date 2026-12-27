/**
 * Emails kept for the next run of the background jobs (S-1412, D-1190),
 * where each request is its own process and the outbox ends with it. Only
 * sealed text is stored: the caller's message, encrypted with the server's
 * key and bound to its row.
 */
import { randomUUID } from "node:crypto";
import type { Queryable } from "./client.js";
import { openSecret, sealSecret, type SecretKeyring } from "./secret-key.js";
import { sql } from "./sql.js";

export const UNSENT_MAIL_TABLE_PRIVILEGES: Readonly<Record<string, readonly string[]>> =
  Object.freeze({
    unsent_mail: Object.freeze(["INSERT", "DELETE"]),
  });

/** Most emails kept at once: past it a new one is dropped, as from a full outbox. */
export const MAX_UNSENT_MAIL = 500;
/** The largest message kept (a deed's copy has a PDF). */
export const MAX_UNSENT_MAIL_BYTES = 11_000_000;

/** One message, as its sender writes and reads it. */
export interface UnsentMail {
  readonly message: string;
  /** How often it has been tried. */
  readonly attempts: number;
  /** When to try again, and when it is pointless: milliseconds since the epoch. */
  readonly nextAt: number;
  readonly notAfter: number;
}

const contextOf = (id: string): string => `unsent mail ${id}`;

/** Keeps a message; false when there is no room for it. */
export async function keepUnsentMail(
  db: Queryable,
  keys: SecretKeyring,
  mail: UnsentMail,
): Promise<boolean> {
  const bytes = new TextEncoder().encode(mail.message);
  if (bytes.length > MAX_UNSENT_MAIL_BYTES) return false;
  const id = randomUUID();
  const kept = await db.execute(sql`
    INSERT INTO public.unsent_mail (id, sealed, attempts, next_at, not_after)
    SELECT ${id}::uuid, ${sealSecret(keys, bytes, contextOf(id))}, ${mail.attempts}::smallint,
           to_timestamp(${mail.nextAt / 1000}::float8), to_timestamp(${mail.notAfter / 1000}::float8)
    WHERE (SELECT count(*) FROM public.unsent_mail) < ${MAX_UNSENT_MAIL}`);
  return kept === 1;
}

/**
 * Takes out the messages whose time has come, at most `limit`, and drops
 * those too late to send. They are gone from the table before they are
 * tried, so two runs never send one twice (the second finds it deleted). One sealed with a key the server
 * no longer has is dropped.
 */
export async function takeUnsentMail(
  db: Queryable,
  keys: SecretKeyring,
  limit = 100,
): Promise<readonly UnsentMail[]> {
  await db.execute(sql`DELETE FROM public.unsent_mail WHERE not_after <= clock_timestamp()`);
  const rows = await db.rows<{
    id: string;
    sealed: Buffer;
    attempts: number;
    next_at: number;
    not_after: number;
  }>(sql`
    DELETE FROM public.unsent_mail m
    WHERE m.id IN (
      SELECT d.id FROM public.unsent_mail d WHERE d.next_at <= clock_timestamp()
      ORDER BY d.next_at, d.id LIMIT ${limit})
    RETURNING m.id::text AS id, m.sealed, m.attempts::int4 AS attempts,
              (extract(epoch FROM m.next_at) * 1000)::float8 AS next_at,
              (extract(epoch FROM m.not_after) * 1000)::float8 AS not_after`);
  return rows.flatMap((row) => {
    const opened = openSecret(keys, row.sealed, contextOf(row.id));
    if (opened === undefined) return [];
    return [
      {
        message: new TextDecoder().decode(opened),
        attempts: row.attempts,
        nextAt: row.next_at,
        notAfter: row.not_after,
      },
    ];
  });
}
