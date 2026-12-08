/**
 * Sync keys between installs (T-162c2a, D-361; migration 0395): made and
 * revoked by system managers, kept as the SHA-256 of their secret, for one
 * saved set of records. Loaded on demand (`@oculus/db/on-demand`, D-273).
 *
 * STAFF ONLY: a key's row never carries its secret or hash out of here,
 * except `readSyncKeyByHash`, which finds the key a request presents.
 */
import { isOrganizationId, isRecordId, type OrganizationId } from "@oculus/core";
import type { Queryable } from "./client.js";
import { sql } from "./sql.js";

// The writer's grants for this module's table (D-067: made, and revoked
// once, 0395's guard) are written in roles.ts, which every request loads:
// this module loads on demand (S-362).

/** The most sync keys in use (not revoked) in one organization. */
export const MAX_SYNC_KEYS = 100;
/** The most sync keys one organization ever keeps, revoked ones included. */
export const MAX_SYNC_KEYS_KEPT = 5000;

/** A sync key as staff see it: never its secret or hash. */
export interface SyncKeyRow {
  readonly id: string;
  readonly name: string;
  readonly setId: string;
  readonly hint: string;
  readonly createdBy: string;
  readonly createdAt: string;
  readonly revokedBy: string | null;
  readonly revokedAt: string | null;
}

/** A live key a request presented: whose it is and what it reaches. */
export interface ActiveSyncKey {
  readonly id: string;
  readonly organizationId: string;
  readonly setId: string;
  readonly createdBy: string;
  /** Its name: the other install it was made for (T-162c2b2's change log). */
  readonly name: string;
}

const COLUMNS = sql`id::text AS id, name, set_id::text AS "setId", hint,
  created_by::text AS "createdBy",
  to_char(created_at AT TIME ZONE 'UTC', 'YYYY-MM-DD"T"HH24:MI:SS.MS"Z"') AS "createdAt",
  revoked_by::text AS "revokedBy",
  to_char(revoked_at AT TIME ZONE 'UTC', 'YYYY-MM-DD"T"HH24:MI:SS.MS"Z"') AS "revokedAt"`;

/** The organization's sync keys, newest first. */
export async function listSyncKeys(
  db: Queryable,
  organizationId: OrganizationId,
): Promise<readonly SyncKeyRow[]> {
  if (!isOrganizationId(organizationId)) return Object.freeze([]);
  const rows = await db.rows<SyncKeyRow>(sql`
    SELECT ${COLUMNS} FROM public.sync_keys
    WHERE organization_id = ${organizationId}::uuid
    ORDER BY created_at DESC, id
    LIMIT ${MAX_SYNC_KEYS_KEPT}::integer`);
  return Object.freeze(rows.map((r) => Object.freeze({ ...r })));
}

/** Saves a new key (its hash only); undefined when the organization has `MAX_SYNC_KEYS` in use already. */
export async function insertSyncKey(
  db: Queryable,
  key: {
    readonly organizationId: OrganizationId;
    readonly id: string;
    readonly name: string;
    readonly setId: string;
    readonly keyHash: string;
    readonly hint: string;
    readonly createdBy: string;
  },
): Promise<SyncKeyRow | undefined> {
  // One maker at a time per organization, so the count holds (D-361).
  await db.rows(sql`SELECT pg_advisory_xact_lock(361, hashtext(${key.organizationId}::text))`);
  const [count] = await db.rows<{ live: number; kept: number }>(sql`
    SELECT count(*) FILTER (WHERE revoked_at IS NULL)::integer AS live,
           count(*)::integer AS kept
    FROM public.sync_keys
    WHERE organization_id = ${key.organizationId}::uuid`);
  if ((count?.live ?? 0) >= MAX_SYNC_KEYS || (count?.kept ?? 0) >= MAX_SYNC_KEYS_KEPT) {
    return undefined;
  }
  const [row] = await db.rows<SyncKeyRow>(sql`
    INSERT INTO public.sync_keys
      (organization_id, id, name, set_id, key_hash, hint, created_by)
    VALUES (${key.organizationId}::uuid, ${key.id}::uuid, ${key.name}, ${key.setId}::uuid,
            ${key.keyHash}, ${key.hint}, ${key.createdBy}::uuid)
    RETURNING ${COLUMNS}`);
  if (row === undefined) throw new Error("the key was not saved");
  return Object.freeze({ ...row });
}

/** Revokes the organization's key; undefined when there is no such key, or it is revoked already. */
export async function revokeSyncKey(
  db: Queryable,
  organizationId: OrganizationId,
  id: string,
  userId: string,
): Promise<SyncKeyRow | undefined> {
  if (!isOrganizationId(organizationId) || !isRecordId(id)) return undefined;
  const [row] = await db.rows<SyncKeyRow>(sql`
    UPDATE public.sync_keys SET revoked_by = ${userId}::uuid, revoked_at = clock_timestamp()
    WHERE organization_id = ${organizationId}::uuid AND id = ${id}::uuid AND revoked_at IS NULL
    RETURNING ${COLUMNS}`);
  return row === undefined ? undefined : Object.freeze({ ...row });
}

/** The live key with this hash, of any organization; undefined when none (or revoked). */
export async function readSyncKeyByHash(
  db: Queryable,
  keyHash: string,
): Promise<ActiveSyncKey | undefined> {
  if (!/^[0-9a-f]{64}$/.test(keyHash)) return undefined;
  const [row] = await db.rows<ActiveSyncKey>(sql`
    SELECT id::text AS id, organization_id::text AS "organizationId", set_id::text AS "setId",
           created_by::text AS "createdBy", name
    FROM public.sync_keys WHERE key_hash = ${keyHash} AND revoked_at IS NULL`);
  return row === undefined ? undefined : Object.freeze({ ...row });
}
