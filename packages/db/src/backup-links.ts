/**
 * Download links for backups (T-130b, D-285; migration 0296). A link is
 * for one backup, one system manager and the session that made it, for at
 * most 15 minutes; only the SHA-256 of its random token is stored. The
 * backup is sent in parts; a part sent whole is never sent again, and once
 * every part is sent the link is finished. Making a link writes
 * `backup_link_made` to the change log, its first use `backup_downloaded`.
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
  | { readonly ok: false; readonly code: "not_found" | "removed" | "changed" };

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
              ${partCount}::integer, clock_timestamp(),
              clock_timestamp() + make_interval(mins => ${BACKUP_LINK_MINUTES}::integer))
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

export type BackupLinkRefusal =
  | "not_found"
  | "expired"
  | "finished"
  | "part_sent"
  | "bad_part"
  | "removed";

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
    }
  | { readonly ok: false; readonly code: BackupLinkRefusal };

/**
 * Checks a link for one part, for the person and session that made it, and
 * records its first use (`backup_downloaded`). Another person or session
 * finds no link at all.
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
      expired: boolean;
      finished: boolean;
      first_used: boolean;
      parts_sent: number[];
      byte_count: string;
      part_bytes: string;
      part_count: number;
      file_name: string | null;
      removed: boolean;
    }>(sql`
      SELECT l.id::text AS id, l.expires_at <= clock_timestamp() AS expired,
             l.finished_at IS NOT NULL AS finished, l.first_used_at IS NOT NULL AS first_used,
             l.parts_sent, l.byte_count::text AS byte_count, l.part_bytes::text AS part_bytes,
             l.part_count, r.file_name, r.removed_at IS NOT NULL AS removed
      FROM public.backup_links l JOIN public.backup_runs r ON r.id = l.run_id
      WHERE l.token_hash = ${hash} AND l.user_id = ${who.userId}::uuid
        AND l.session_id = ${who.sessionId}::uuid
      FOR UPDATE OF l`);
    const link = rows[0];
    if (link === undefined || link.file_name === null || !isBackupFileName(link.file_name)) {
      return { ok: false, code: "not_found" } as const;
    }
    if (link.finished) return { ok: false, code: "finished" } as const;
    if (link.expired) return { ok: false, code: "expired" } as const;
    if (link.removed) return { ok: false, code: "removed" } as const;
    if (!Number.isSafeInteger(part) || part < 1 || part > link.part_count) {
      return { ok: false, code: "bad_part" } as const;
    }
    if (link.parts_sent.includes(part)) return { ok: false, code: "part_sent" } as const;
    const bytes = Number(link.byte_count);
    const partBytes = Number(link.part_bytes);
    if (!link.first_used) {
      await tx.execute(sql`
        UPDATE public.backup_links SET first_used_at = clock_timestamp() WHERE id = ${link.id}::uuid`);
      await insertBackupEvent(tx, { kind: "backup_downloaded", actorId: who.userId, bytes });
    }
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
    } as const;
  });
}

/** Records a part sent whole; the link is finished once every part has been. */
export async function markBackupPartSent(
  db: Queryable,
  linkId: string,
  part: number,
): Promise<void> {
  if (!isUserId(linkId) || !Number.isSafeInteger(part) || part < 1) {
    throw new TypeError("a malformed part");
  }
  await db.execute(sql`
    UPDATE public.backup_links
      SET parts_sent = CASE WHEN ${part}::integer = ANY (parts_sent) THEN parts_sent
                            ELSE parts_sent || ${part}::integer END,
        finished_at = CASE
          WHEN cardinality(array(SELECT DISTINCT unnest(parts_sent || ${part}::integer)))
               >= part_count
          THEN clock_timestamp() END
    WHERE id = ${linkId}::uuid AND finished_at IS NULL AND ${part}::integer <= part_count`);
}
