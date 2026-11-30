/**
 * A published record's files, as the public sites read them (T-058a,
 * D-131; migration 0076).
 *
 * Read through the public reader only (D-080), by `public_record_files`,
 * which answers a digital asset's files only while the record is public on
 * the site asked for, and an empty list otherwise. The caller reads the
 * record's public output first (`readPublicRecord`, which applies every
 * other rule) and serves a file only after both. Never a file's original
 * name, who added it or when: those are staff data.
 */
import {
  isOrganizationId,
  isRecordId,
  isSha256Hex,
  isSiteId,
  type OrganizationId,
  type RecordId,
  type SiteId,
} from "@oculus/core";
import type { Database } from "./client.js";
import { SCAN_FAILURES, SCAN_STATES, type StoredScan } from "./file-scans.js";
import { sql } from "./sql.js";
import { MAX_PUBLIC_READ_TIME_LIMIT_MS, PUBLIC_READ_TIME_LIMIT_MS } from "./workflow.js";

/** One file of a published record, as the public sites see it. */
export interface PublicFile {
  readonly id: string;
  readonly sha256: string;
  readonly size: number;
  /** The sniffed type (D-086). */
  readonly mediaType: string;
  /**
   * Its content's virus scan result (D-113), in the shape the service's
   * `shownScanState` reads; `undefined` when it was never scanned.
   */
  readonly scan: StoredScan | undefined;
}

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/;
const MEDIA_TYPE = /^[a-z0-9][a-z0-9!#$&^_.+-]{0,126}\/[a-z0-9][a-z0-9!#$&^_.+-]{0,126}$/;

function fileOf(value: unknown): PublicFile {
  const v = (typeof value === "object" && value !== null ? value : {}) as Record<string, unknown>;
  const { id, sha256, size, mediaType, scanState, scanFailure, scanQueued, rescanRequested } = v;
  const { released } = v;
  if (
    typeof id !== "string" ||
    !UUID.test(id) ||
    !isSha256Hex(sha256) ||
    typeof size !== "number" ||
    !Number.isSafeInteger(size) ||
    size < 1 ||
    typeof mediaType !== "string" ||
    !MEDIA_TYPE.test(mediaType) ||
    (scanState !== null && !(SCAN_STATES as readonly unknown[]).includes(scanState)) ||
    (scanFailure !== null && !(SCAN_FAILURES as readonly unknown[]).includes(scanFailure))
  ) {
    throw new Error("A public file doesn't read as one.");
  }
  const scan: StoredScan | undefined =
    scanState === null
      ? undefined
      : Object.freeze({
          sha256,
          state: scanState as StoredScan["state"],
          failure: scanFailure as StoredScan["failure"],
          // Not read by the public side: only the verdict matters there.
          signature: null,
          attempts: 0,
          scannedAt: null,
          // Only whether it is queued matters (`shownScanState`).
          nextAttemptAt: scanQueued === true ? "queued" : null,
          rescanRequested: rescanRequested === true,
          // Released from quarantine and not found clean since (S-040a,
          // 0118): anything but a plain "no" reads as released, so it
          // isn't sent.
          released: released !== false,
        });
  return Object.freeze({ id, sha256, size, mediaType, scan });
}

/**
 * The files of record `recordId` while it is public on `siteId` of
 * `organizationId`, oldest first; an empty list for anything else. One
 * read-only statement under `timeLimitMs` (S-037), through the public
 * reader's pool.
 */
export async function readPublicRecordFiles(
  db: Database,
  organizationId: OrganizationId,
  siteId: SiteId,
  recordId: RecordId,
  options: { readonly timeLimitMs?: number } = {},
): Promise<readonly PublicFile[]> {
  if (!isOrganizationId(organizationId) || !isSiteId(siteId) || !isRecordId(recordId)) {
    return Object.freeze([]);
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
    const rows = await tx.rows<{ files: unknown }>(sql`
      SELECT public.public_record_files(${organizationId}::uuid, ${siteId}::uuid,
        ${recordId}::uuid) AS files`);
    const files = rows[0]?.files;
    if (!Array.isArray(files)) throw new Error("Public files don't read as a list.");
    return Object.freeze(files.map(fileOf));
  });
}
