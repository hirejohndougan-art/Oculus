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
import type { ImageAdjustment } from "@oculus/core/image-adjustments";
import type * as ImageAdjustments from "@oculus/core/image-adjustments";
import type { ImageWatermark } from "@oculus/core/image-rights";
import type * as ImageRightsReader from "@oculus/core/image-rights";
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
  /**
   * The file's adjustments (S-437b, D-430; migration 0450): the public
   * image service and thumbnails show it adjusted. Absent for none, or for
   * a stored recipe that doesn't read as one (the original is shown).
   */
  readonly adjust?: ImageAdjustment;
  /**
   * The image rights that apply (T-158b, D-432; migration 0451): a largest
   * public side (the original is then never served publicly) and a
   * watermark. Absent: none (full size, no watermark), or settings that no
   * longer read, which are read as the strictest there is (a cap of the
   * smallest side), never as none.
   */
  readonly largestSide?: number;
  readonly watermark?: ImageWatermark;
}

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/;
const MEDIA_TYPE = /^[a-z0-9][a-z0-9!#$&^_.+-]{0,126}\/[a-z0-9][a-z0-9!#$&^_.+-]{0,126}$/;

/**
 * Core's readers of a file's recipe (S-437) and image rights (T-158),
 * loaded only when a file read has either: never at one-request start-up.
 */
interface ImageReaders {
  readonly adjustments: typeof ImageAdjustments;
  readonly rights: typeof ImageRightsReader;
}

/** The readers `fileOf` needs for these files, or none when no file has a recipe or rights. */
async function imageReadersFor(files: readonly unknown[]): Promise<ImageReaders | undefined> {
  const needed = files.some((f) => {
    if (typeof f !== "object" || f === null) return false;
    const v = f as Record<string, unknown>;
    return (v.adjust ?? null) !== null || (v.rights ?? null) !== null;
  });
  if (!needed) return undefined;
  const [adjustments, rights] = await Promise.all([
    import("@oculus/core/image-adjustments"),
    import("@oculus/core/image-rights"),
  ]);
  return { adjustments, rights };
}

function fileOf(value: unknown, readers: ImageReaders | undefined): PublicFile {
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
          // 0142): anything but a plain "no" reads as released, so it
          // isn't sent.
          released: released !== false,
        });
  const hasAdjust = v.adjust !== null && v.adjust !== undefined;
  const hasRights = v.rights !== null && v.rights !== undefined;
  if ((hasAdjust || hasRights) && readers === undefined) {
    throw new Error("A public file's recipe or rights read without their readers.");
  }
  const parsed =
    hasAdjust && readers !== undefined
      ? readers.adjustments.parseImageAdjustment(v.adjust)
      : undefined;
  const adjust =
    parsed?.ok === true && readers?.adjustments.isNoImageAdjustment(parsed.value) === false
      ? parsed.value
      : undefined;
  // Rights that don't read (a newer Oculus's, say) are the strictest cap,
  // never full size by mistake.
  const rights =
    hasRights && readers !== undefined
      ? readers.rights.parseImageRights(v.rights)
      : { ok: true as const, value: {} };
  const largestSide = rights.ok
    ? rights.value.largestSide
    : (readers?.adjustments.MIN_PUBLIC_SIDE ?? 200); // readers are there whenever rights are
  const watermark = rights.ok ? rights.value.watermark : undefined;
  return Object.freeze({
    id,
    sha256,
    size,
    mediaType,
    scan,
    ...(adjust === undefined ? {} : { adjust }),
    ...(largestSide === undefined ? {} : { largestSide }),
    ...(watermark === undefined ? {} : { watermark }),
  });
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
    const readers = await imageReadersFor(files);
    return Object.freeze(files.map((f) => fileOf(f, readers)));
  });
}

/** The most records one batched files read answers (a page of a unit's parts). */
export const MAX_FILES_BATCH = 200;

/**
 * The files of several records at once (S-427): what `readPublicRecordFiles`
 * answers for each, in one read-only transaction under `timeLimitMs`, so a
 * page of a unit's parts costs one read for its pictures, not one a part.
 * The same public reader's rules apply to each (a record not public on the
 * site has no files here). Records without files are left out of the map.
 */
export async function readPublicRecordsFiles(
  db: Database,
  organizationId: OrganizationId,
  siteId: SiteId,
  recordIds: readonly RecordId[],
  options: { readonly timeLimitMs?: number } = {},
): Promise<ReadonlyMap<RecordId, readonly PublicFile[]>> {
  if (!isOrganizationId(organizationId) || !isSiteId(siteId)) return new Map();
  const wanted = [...new Set(recordIds.filter((id) => isRecordId(id)))];
  if (wanted.length === 0) return new Map();
  if (wanted.length > MAX_FILES_BATCH) throw new RangeError("Too many records.");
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
    const rows = await tx.rows<{ id: string; files: unknown }>(sql`
      SELECT w.id::text AS id,
        public.public_record_files(${organizationId}::uuid, ${siteId}::uuid, w.id) AS files
      FROM unnest(${wanted}::uuid[]) AS w(id)`);
    const out = new Map<RecordId, readonly PublicFile[]>();
    const readers = await imageReadersFor(
      rows.flatMap((row) => (Array.isArray(row.files) ? (row.files as unknown[]) : [])),
    );
    for (const row of rows) {
      if (!isRecordId(row.id) || !Array.isArray(row.files) || row.files.length === 0) continue;
      out.set(row.id, Object.freeze(row.files.map((f) => fileOf(f, readers))));
    }
    return out;
  });
}

/** Where a scan of an item shared into a public site lives (S-190, D-314). */
export interface SharedScanHome {
  readonly organizationId: OrganizationId;
  readonly siteId: SiteId;
  /** The shared item the scan represents. */
  readonly itemId: RecordId;
}

/**
 * The files of a scan (a digital asset) that represents an item shared into
 * `siteId` of `organizationId` (S-190, D-314), as its home site serves
 * them, with where it lives; `undefined` unless `shared_scan_home` (0322)
 * answers: the scan public on its own home site, its item's share into the
 * site accepted and the item public at home (D-111's rules), the scan's
 * home the item's, its ID unambiguous. Its files are then
 * `public_record_files` for the home organization and site, the home
 * site's own rules. Both from one Repeatable Read, read-only transaction
 * (a share ended or an item withdrawn meanwhile can't answer half), each
 * statement under `timeLimitMs` (S-037), through the public reader.
 */
export async function readSharedScanFiles(
  db: Database,
  organizationId: OrganizationId,
  siteId: SiteId,
  scanId: RecordId,
  options: { readonly timeLimitMs?: number } = {},
): Promise<{ readonly home: SharedScanHome; readonly files: readonly PublicFile[] } | undefined> {
  if (!isOrganizationId(organizationId) || !isSiteId(siteId) || !isRecordId(scanId)) {
    return undefined;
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
    const [found] = await tx.rows<{ home: Record<string, unknown> | null }>(sql`
      SELECT public.shared_scan_home(${organizationId}::uuid, ${siteId}::uuid,
        ${scanId}::uuid) AS home`);
    const raw = found?.home ?? null;
    if (raw === null) return undefined;
    const homeOrg = raw.organizationId;
    const homeSite = raw.siteId;
    const itemId = raw.itemId;
    if (!isOrganizationId(homeOrg) || !isSiteId(homeSite) || !isRecordId(itemId)) {
      return undefined;
    }
    const rows = await tx.rows<{ files: unknown }>(sql`
      SELECT public.public_record_files(${homeOrg}::uuid, ${homeSite}::uuid,
        ${scanId}::uuid) AS files`);
    const files = rows[0]?.files;
    if (!Array.isArray(files)) throw new Error("Public files don't read as a list.");
    const readers = await imageReadersFor(files);
    return Object.freeze({
      home: Object.freeze({ organizationId: homeOrg, siteId: homeSite, itemId }),
      files: Object.freeze(files.map((f) => fileOf(f, readers))),
    });
  });
}

/** A page's text as the public may see it (T-117e, D-402). */
export interface PublicPageText {
  readonly fileId: string;
  readonly page: number;
  readonly text: string;
  /** Read by a machine and not yet checked by a person: shown with "may contain mistakes". */
  readonly machine: boolean;
}

/**
 * The page text staff marked public of record `recordId`'s files public on
 * `siteId` (0435's `public_page_texts`: the files `public_record_files`
 * answers, found clean or stored with no scanner), in file and page order,
 * at most `maxChars` characters in all. Through the public reader, one
 * read-only statement under `timeLimitMs` (S-037). The caller has read the
 * record's public output first, and shows only the pages of files it shows.
 */
export async function readPublicPageTexts(
  db: Database,
  organizationId: OrganizationId,
  siteId: SiteId,
  recordId: RecordId,
  options: { readonly maxChars: number; readonly timeLimitMs?: number },
): Promise<readonly PublicPageText[]> {
  if (!isOrganizationId(organizationId) || !isSiteId(siteId) || !isRecordId(recordId)) {
    return Object.freeze([]);
  }
  const timeLimitMs = options.timeLimitMs ?? PUBLIC_READ_TIME_LIMIT_MS;
  if (
    !Number.isInteger(timeLimitMs) ||
    timeLimitMs < 1 ||
    timeLimitMs > MAX_PUBLIC_READ_TIME_LIMIT_MS ||
    !Number.isInteger(options.maxChars) ||
    options.maxChars < 1 ||
    options.maxChars > 1_000_000
  ) {
    throw new RangeError("Not a limit.");
  }
  return db.transaction(async (tx) => {
    await tx.execute(sql`SET TRANSACTION ISOLATION LEVEL REPEATABLE READ, READ ONLY`);
    await tx.execute(
      sql`SELECT pg_catalog.set_config('statement_timeout', ${String(timeLimitMs)}, true)`,
    );
    const rows = await tx.rows<{ file_id: string; page: number; text: string; machine: boolean }>(
      sql`SELECT p.file_id::text AS file_id, p.page, p.text, p.machine
          FROM public.public_page_texts(${organizationId}::uuid, ${siteId}::uuid,
            ${recordId}::uuid, ${options.maxChars}::integer) AS p`,
    );
    return Object.freeze(
      rows
        .filter((r) => UUID.test(r.file_id) && typeof r.text === "string")
        .map((r) =>
          Object.freeze({ fileId: r.file_id, page: r.page, text: r.text, machine: r.machine }),
        ),
    );
  });
}

/**
 * The published digital asset hidden from the public that stands for
 * `recordId` on the site (T-132c, D-404; `public_hidden_asset_for`, 0436):
 * the record itself when it is one, else the first such asset representing
 * it; `undefined` when there is none (or an ID is malformed). Its files are
 * never served (D-391); the public pages draw "Available to view in person"
 * in their place, after reading the asset's own public output
 * (`readPublicRecord`), as they do before its files. One statement through
 * the public reader, under `timeLimitMs`.
 */
export async function readPublicHiddenAsset(
  db: Database,
  organizationId: OrganizationId,
  siteId: SiteId,
  recordId: RecordId,
  options: { readonly timeLimitMs?: number } = {},
): Promise<RecordId | undefined> {
  if (!isOrganizationId(organizationId) || !isSiteId(siteId) || !isRecordId(recordId)) {
    return undefined;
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
    await tx.execute(sql`SET TRANSACTION READ ONLY`);
    await tx.execute(
      sql`SELECT pg_catalog.set_config('statement_timeout', ${String(timeLimitMs)}, true)`,
    );
    const rows = await tx.rows<{ id: string | null }>(sql`
      SELECT public.public_hidden_asset_for(${organizationId}::uuid, ${siteId}::uuid,
        ${recordId}::uuid)::text AS id`);
    const id = rows[0]?.id;
    return typeof id === "string" && isRecordId(id) ? id : undefined;
  });
}

/**
 * The hidden assets that stand for each of `recordIds` (S-416, 0445's
 * `public_hidden_assets_for`): record ID to asset ID, by the rule of
 * `readPublicHiddenAsset`, for a page of cards in one statement through
 * the public reader, under `timeLimitMs`. At most `MAX_HIDDEN_ASSET_IDS`
 * IDs; malformed ones are left out.
 */
export async function readPublicHiddenAssets(
  db: Database,
  organizationId: OrganizationId,
  siteId: SiteId,
  recordIds: readonly string[],
  options: { readonly timeLimitMs?: number } = {},
): Promise<ReadonlyMap<RecordId, RecordId>> {
  const ids = [...new Set(recordIds.filter((id): id is RecordId => isRecordId(id)))];
  if (!isOrganizationId(organizationId) || !isSiteId(siteId) || ids.length === 0) {
    return new Map();
  }
  if (ids.length > MAX_HIDDEN_ASSET_IDS) throw new RangeError("Too many records at once.");
  const timeLimitMs = options.timeLimitMs ?? PUBLIC_READ_TIME_LIMIT_MS;
  if (
    !Number.isInteger(timeLimitMs) ||
    timeLimitMs < 1 ||
    timeLimitMs > MAX_PUBLIC_READ_TIME_LIMIT_MS
  ) {
    throw new RangeError("Not a time limit.");
  }
  return db.transaction(async (tx) => {
    await tx.execute(sql`SET TRANSACTION READ ONLY`);
    await tx.execute(
      sql`SELECT pg_catalog.set_config('statement_timeout', ${String(timeLimitMs)}, true)`,
    );
    const rows = await tx.rows<{ record_id: string; asset_id: string }>(sql`
      SELECT record_id::text AS record_id, asset_id::text AS asset_id
      FROM public.public_hidden_assets_for(${organizationId}::uuid, ${siteId}::uuid,
        ${ids}::uuid[])`);
    const found = new Map<RecordId, RecordId>();
    for (const row of rows) {
      if (isRecordId(row.record_id) && isRecordId(row.asset_id)) {
        found.set(row.record_id, row.asset_id);
      }
    }
    return found;
  });
}

/** The most record IDs `readPublicHiddenAssets` takes at once (0445 looks at 100). */
export const MAX_HIDDEN_ASSET_IDS = 100;
