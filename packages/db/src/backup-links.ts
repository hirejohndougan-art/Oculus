/**
 * Download links for backups (T-130b, D-285; migration 0296). A link is
 * for one backup, one system manager and the session that made it; it must
 * be first used within 15 minutes and lasts 6 hours from then. Only the
 * SHA-256 of its random token is stored. The backup is sent in parts, each
 * started at most 3 times. Making a link writes `backup_link_made` to the
 * change log, its first use `backup_downloaded`.
 */
import { randomUUID } from "node:crypto";
import { isUserId, type UserId } from "@oculus/core";
import type { Queryable } from "./client.js";
import { insertBackupEvent, isBackupFileName, type TransactionalDb } from "./scheduled-backups.js";
import { sql } from "./sql.js";

/** Exactly what the writer may do (roles.ts). */
export const BACKUP_LINK_TABLE_PRIVILEGES: Readonly<Record<string, readonly string[]>> =
  Object.freeze({
    backup_links: Object.freeze(["INSERT", "UPDATE"]),
  });

/** How long a link lasts, in minutes (the database allows at most 15). */
export const BACKUP_LINK_MINUTES = 15;

export interface NewBackupLink {
  readonly runId: string;
  readonly userId: UserId;
  readonly sessionId: string;
  /** SHA-256 of the token (32 bytes). */
  readonly tokenHash: Uint8Array;
  /** The size of the file as it is now; must be the size the run recorded. */
  readonly bytes: number;
  readonly partBytes: number;
}

export type BackupLinkMade =
  | {
      readonly ok: true;
      readonly id: string;
      readonly expiresAt: Date;
      readonly partCount: number;
      readonly fileName: string;
    }
  | { readonly ok: false; readonly code: "not_found" | "removed" | "changed" | "too_many_parts" };

/** The most parts a link may have (the database's limit too). */
export const MAX_BACKUP_PARTS = 100_000;

function checkHash(hash: Uint8Array): Buffer {
  if (!(hash instanceof Uint8Array) || hash.byteLength !== 32) {
    throw new TypeError("a token hash is 32 bytes");
  }
  return Buffer.from(hash);
}

/** Whether the person has a two-step method in use (an app or emailed codes). */
export async function hasActiveSecondFactor(db: Queryable, userId: UserId): Promise<boolean> {
  if (!isUserId(userId)) return false;
  const rows = await db.rows(sql`
    SELECT 1 FROM public.second_factors WHERE user_id = ${userId}::uuid AND state = 'active'`);
  return rows.length > 0;
}

/** Makes a link for one good backup, with `backup_link_made` in the change log. */
export async function createBackupLink(
  db: TransactionalDb,
  input: NewBackupLink,
): Promise<BackupLinkMade> {
  const hash = checkHash(input.tokenHash);
  if (!isUserId(input.runId) || !isUserId(input.userId) || !isUserId(input.sessionId)) {
    return { ok: false, code: "not_found" };
  }
  if (
    !Number.isSafeInteger(input.bytes) ||
    input.bytes < 0 ||
    !Number.isSafeInteger(input.partBytes) ||
    input.partBytes < 1024 * 1024
  ) {
    throw new TypeError("a malformed link");
  }
  const partCount = Math.max(1, Math.ceil(input.bytes / input.partBytes));
  if (partCount > MAX_BACKUP_PARTS) return { ok: false, code: "too_many_parts" };
  return db.transaction(async (tx) => {
    const runs = await tx.rows<{
      outcome: string | null;
      removed: boolean;
      byte_count: string | null;
      file_name: string | null;
    }>(sql`
      SELECT outcome, removed_at IS NOT NULL AS removed, byte_count::text AS byte_count, file_name
      FROM public.backup_runs WHERE id = ${input.runId}::uuid FOR SHARE`);
    const run = runs[0];
    if (run?.outcome !== "ok" || run.file_name === null || !isBackupFileName(run.file_name)) {
      return { ok: false, code: "not_found" } as const;
    }
    if (run.removed) return { ok: false, code: "removed" } as const;
    if (run.byte_count !== String(input.bytes)) return { ok: false, code: "changed" } as const;
    const id = randomUUID();
    const made = await tx.rows<{ expires_ms: string }>(sql`
      INSERT INTO public.backup_links
        (id, token_hash, run_id, user_id, session_id, byte_count, part_bytes, part_count,
         created_at, expires_at)
      VALUES (${id}::uuid, ${hash}, ${input.runId}::uuid, ${input.userId}::uuid,
              ${input.sessionId}::uuid, ${input.bytes}::bigint, ${input.partBytes}::bigint,
              ${partCount}::integer, now(),
              now() + make_interval(mins => ${BACKUP_LINK_MINUTES}::integer))
      RETURNING (extract(epoch FROM expires_at) * 1000)::bigint::text AS expires_ms`);
    await insertBackupEvent(tx, {
      kind: "backup_link_made",
      actorId: input.userId,
      bytes: input.bytes,
    });
    return {
      ok: true,
      id,
      expiresAt: new Date(Number(made[0]?.expires_ms ?? "0")),
      partCount,
      fileName: run.file_name,
    } as const;
  });
}

export type BackupLinkRefusal = "not_found" | "expired" | "too_many_tries" | "bad_part" | "removed";

/** How many times one part may be started: a part cut off can be asked for again. */
export const BACKUP_PART_TRIES = 3;
/** How long a link lasts after its first use, in hours (the database allows at most 6). */
export const BACKUP_LINK_USE_HOURS = 6;

export type BackupLinkUse =
  | {
      readonly ok: true;
      readonly linkId: string;
      readonly fileName: string;
      readonly bytes: number;
      readonly partBytes: number;
      readonly partCount: number;
      /** The byte range of the part asked for: from, and the number of bytes. */
      readonly from: number;
      readonly length: number;
      /** Whether no part of this link was sent before (then `recordBackupDownload`). */
      readonly firstUse: boolean;
    }
  | { readonly ok: false; readonly code: BackupLinkRefusal };

/**
 * Checks a link for one part, for the person and session that made it, and
 * counts the start of that part. Another person or session finds no link at
 * all. A link not used within 15 minutes, or used more than 6 hours ago,
 * has expired; a part already started 3 times is refused.
 */
export async function useBackupLink(
  db: TransactionalDb,
  tokenHash: Uint8Array,
  who: { readonly userId: UserId; readonly sessionId: string },
  part: number,
): Promise<BackupLinkUse> {
  const hash = checkHash(tokenHash);
  if (!isUserId(who.userId) || !isUserId(who.sessionId)) return { ok: false, code: "not_found" };
  return db.transaction(async (tx) => {
    const rows = await tx.rows<{
      id: string;
      usable: boolean;
      first_used: boolean;
      part_tries: number[];
      byte_count: string;
      part_bytes: string;
      part_count: number;
      file_name: string | null;
      removed: boolean;
    }>(sql`
      SELECT l.id::text AS id,
             CASE WHEN l.first_used_at IS NULL THEN l.expires_at > clock_timestamp()
                  ELSE l.used_until > clock_timestamp() END AS usable,
             l.first_used_at IS NOT NULL AS first_used,
             l.part_tries, l.byte_count::text AS byte_count, l.part_bytes::text AS part_bytes,
             l.part_count, r.file_name, r.removed_at IS NOT NULL AS removed
      FROM public.backup_links l JOIN public.backup_runs r ON r.id = l.run_id
      WHERE l.token_hash = ${hash} AND l.user_id = ${who.userId}::uuid
        AND l.session_id = ${who.sessionId}::uuid
      FOR UPDATE OF l`);
    const link = rows[0];
    if (link === undefined || link.file_name === null || !isBackupFileName(link.file_name)) {
      return { ok: false, code: "not_found" } as const;
    }
    if (!link.usable) return { ok: false, code: "expired" } as const;
    if (link.removed) return { ok: false, code: "removed" } as const;
    if (!Number.isSafeInteger(part) || part < 1 || part > link.part_count) {
      return { ok: false, code: "bad_part" } as const;
    }
    if (link.part_tries.filter((p) => p === part).length >= BACKUP_PART_TRIES) {
      return { ok: false, code: "too_many_tries" } as const;
    }
    const bytes = Number(link.byte_count);
    const partBytes = Number(link.part_bytes);
    const from = (part - 1) * partBytes;
    return {
      ok: true,
      linkId: link.id,
      fileName: link.file_name,
      bytes,
      partBytes,
      partCount: link.part_count,
      from,
      length: Math.max(0, Math.min(partBytes, bytes - from)),
      firstUse: !link.first_used,
    } as const;
  });
}

/**
 * Counts the start of one part, once its file was found and is about to go
 * out (a refusal before that counts nothing). False when the part has
 * already been started `BACKUP_PART_TRIES` times (two requests at once).
 */
export async function startBackupPart(
  db: Queryable,
  linkId: string,
  part: number,
): Promise<boolean> {
  if (!isUserId(linkId) || !Number.isSafeInteger(part) || part < 1) {
    throw new TypeError("a malformed part");
  }
  const n = await db.execute(sql`
    UPDATE public.backup_links SET part_tries = part_tries || ${part}::integer
    WHERE id = ${linkId}::uuid AND ${part}::integer <= part_count
      AND cardinality(array_positions(part_tries, ${part}::integer)) < ${BACKUP_PART_TRIES}::integer`);
  return n === 1;
}

/**
 * Records a link's first use, once its file was found and is being sent:
 * from now it lasts 6 hours, and `backup_downloaded` is in the change log.
 */
export async function recordBackupDownload(
  db: TransactionalDb,
  linkId: string,
  userId: UserId,
): Promise<void> {
  if (!isUserId(linkId) || !isUserId(userId)) throw new TypeError("a malformed link");
  await db.transaction(async (tx) => {
    const rows = await tx.rows<{ byte_count: string }>(sql`
      UPDATE public.backup_links
        SET first_used_at = now(),
          used_until = now() + make_interval(hours => ${BACKUP_LINK_USE_HOURS}::integer)
      WHERE id = ${linkId}::uuid AND user_id = ${userId}::uuid AND first_used_at IS NULL
      RETURNING byte_count::text AS byte_count`);
    const row = rows[0];
    if (row === undefined) return;
    await insertBackupEvent(tx, {
      kind: "backup_downloaded",
      actorId: userId,
      bytes: Number(row.byte_count),
    });
  });
}
