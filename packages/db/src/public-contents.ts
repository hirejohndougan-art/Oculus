/**
 * A published archival unit's public parts, read through the public reader
 * only (T-080c, D-147; migration 0091): its level and one page of the
 * children public on the site (IDs only), each saying whether it has public
 * children itself. The caller reads each child's public output before
 * showing anything of it.
 */
import {
  isOrganizationId,
  isRecordId,
  isSiteId,
  type OrganizationId,
  type RecordId,
  type SiteId,
} from "@oculus/core";
import type { Database } from "./client.js";
import { sql } from "./sql.js";
import { MAX_PUBLIC_READ_TIME_LIMIT_MS, PUBLIC_READ_TIME_LIMIT_MS } from "./workflow.js";

/** The most children one call answers. */
export const MAX_CONTENTS_PAGE = 200;

export interface PublicContents {
  /** The unit's level (fonds, series, collection, file, item), or null. */
  readonly level: string | null;
  readonly children: readonly { readonly id: RecordId; readonly hasChildren: boolean }[];
  /** More children follow this page. */
  readonly more: boolean;
}

/** The unit's parts on one page, or `undefined` unless it is a published archival unit there. */
export async function readPublicRecordContents(
  db: Database,
  organizationId: OrganizationId,
  siteId: SiteId,
  recordId: RecordId,
  options: { readonly offset: number; readonly limit: number; readonly timeLimitMs?: number },
): Promise<PublicContents | undefined> {
  if (!isOrganizationId(organizationId) || !isSiteId(siteId) || !isRecordId(recordId)) {
    return undefined;
  }
  const { offset, limit } = options;
  if (!Number.isSafeInteger(offset) || offset < 0 || offset > 1_000_000) {
    throw new RangeError("Not an offset.");
  }
  if (!Number.isSafeInteger(limit) || limit < 1 || limit > MAX_CONTENTS_PAGE) {
    throw new RangeError("Not a page size.");
  }
  const timeLimitMs = options.timeLimitMs ?? PUBLIC_READ_TIME_LIMIT_MS;
  if (
    !Number.isInteger(timeLimitMs) ||
    timeLimitMs < 1 ||
    timeLimitMs > MAX_PUBLIC_READ_TIME_LIMIT_MS
  ) {
    throw new RangeError("Not a time limit.");
  }
  return db.transaction(async (tx) => {
    await tx.execute(sql`SET TRANSACTION ISOLATION LEVEL REPEATABLE READ, READ ONLY`);
    await tx.execute(
      sql`SELECT pg_catalog.set_config('statement_timeout', ${String(timeLimitMs)}, true)`,
    );
    const rows = await tx.rows<{ contents: Record<string, unknown> | null }>(sql`
      SELECT public.public_record_contents(${organizationId}::uuid, ${siteId}::uuid,
        ${recordId}::uuid, ${offset}::integer, ${limit}::integer) AS contents`);
    const contents = rows[0]?.contents;
    if (contents === null || contents === undefined) return undefined;
    const { level, children, more } = contents;
    if (
      (level !== null && typeof level !== "string") ||
      !Array.isArray(children) ||
      typeof more !== "boolean"
    ) {
      throw new Error("A unit's contents don't read as such.");
    }
    return Object.freeze({
      level,
      more,
      children: Object.freeze(
        children.map((c: unknown) => {
          const child = (c ?? {}) as Record<string, unknown>;
          if (!isRecordId(child.id) || typeof child.hasChildren !== "boolean") {
            throw new Error("A unit's part doesn't read as one.");
          }
          return Object.freeze({ id: child.id, hasChildren: child.hasChildren });
        }),
      ),
    });
  });
}

/** What names a person, group or place (T-080e; migration 0093). */
export interface PublicNaming {
  readonly kind: "agent" | "place";
  /** person, organization or family for an agent; null for a place. */
  readonly agentType: string | null;
  readonly records: readonly RecordId[];
  readonly more: boolean;
}

/**
 * One page of the records public on the site whose fields link to agent or
 * place `recordId` (IDs only), or `undefined` unless it is a published agent
 * or place there. The caller reads each record's public output and lists it
 * only when that output links to it (a link may sit in a staff-only field).
 */
export async function readPublicRecordsNaming(
  db: Database,
  organizationId: OrganizationId,
  siteId: SiteId,
  recordId: RecordId,
  options: { readonly offset: number; readonly limit: number; readonly timeLimitMs?: number },
): Promise<PublicNaming | undefined> {
  if (!isOrganizationId(organizationId) || !isSiteId(siteId) || !isRecordId(recordId)) {
    return undefined;
  }
  const { offset, limit } = options;
  if (!Number.isSafeInteger(offset) || offset < 0 || offset > 1_000_000) {
    throw new RangeError("Not an offset.");
  }
  if (!Number.isSafeInteger(limit) || limit < 1 || limit > MAX_CONTENTS_PAGE) {
    throw new RangeError("Not a page size.");
  }
  const timeLimitMs = options.timeLimitMs ?? PUBLIC_READ_TIME_LIMIT_MS;
  if (
    !Number.isInteger(timeLimitMs) ||
    timeLimitMs < 1 ||
    timeLimitMs > MAX_PUBLIC_READ_TIME_LIMIT_MS
  ) {
    throw new RangeError("Not a time limit.");
  }
  return db.transaction(async (tx) => {
    await tx.execute(sql`SET TRANSACTION ISOLATION LEVEL REPEATABLE READ, READ ONLY`);
    await tx.execute(
      sql`SELECT pg_catalog.set_config('statement_timeout', ${String(timeLimitMs)}, true)`,
    );
    const rows = await tx.rows<{ naming: Record<string, unknown> | null }>(sql`
      SELECT public.public_records_naming(${organizationId}::uuid, ${siteId}::uuid,
        ${recordId}::uuid, ${offset}::integer, ${limit}::integer) AS naming`);
    const naming = rows[0]?.naming;
    if (naming === null || naming === undefined) return undefined;
    const { kind, agentType, records, more } = naming;
    if (
      (kind !== "agent" && kind !== "place") ||
      (agentType !== null && typeof agentType !== "string") ||
      !Array.isArray(records) ||
      !records.every((id) => isRecordId(id)) ||
      typeof more !== "boolean"
    ) {
      throw new Error("What names a record doesn't read as such.");
    }
    return Object.freeze({
      kind,
      agentType,
      records: Object.freeze(records as RecordId[]),
      more,
    });
  });
}
