/**
 * What a public site looks like, read through the public reader only
 * (T-080a, D-147; migration 0150): its name, its theme and adjustments as
 * stored (the caller checks them with core before drawing anything), and its
 * logo with its public text and its content's scan result. Nothing
 * staff-only.
 */
import {
  isOrganizationId,
  isSha256Hex,
  isSiteId,
  type OrganizationId,
  type SiteId,
} from "@oculus/core";
import type { Database } from "./client.js";
import { SCAN_FAILURES, SCAN_STATES, type StoredScan } from "./file-scans.js";
import { sql } from "./sql.js";
import { MAX_PUBLIC_READ_TIME_LIMIT_MS, PUBLIC_READ_TIME_LIMIT_MS } from "./workflow.js";

export interface PublicSiteLook {
  readonly siteName: string;
  /** The stored theme JSON, unchecked; `null` while the site has chosen none. */
  readonly theme: unknown;
  /** The site's stored adjustments, unchecked; `null` with no theme. */
  readonly adjustments: unknown;
  readonly logo: {
    readonly sha256: string;
    readonly size: number;
    readonly mediaType: string;
    readonly width: number;
    readonly height: number;
    readonly description: string;
    readonly version: number;
    /** The content's scan result (D-113); `undefined` when never scanned. */
    readonly scan: StoredScan | undefined;
  } | null;
}

function logoOf(value: unknown): PublicSiteLook["logo"] {
  if (value === null || value === undefined) return null;
  const v = value as Record<string, unknown>;
  const { sha256, size, mediaType, width, height, description, version } = v;
  const { scanState, scanFailure, scanQueued, rescanRequested, released } = v;
  if (
    !isSha256Hex(sha256) ||
    typeof size !== "number" ||
    typeof mediaType !== "string" ||
    typeof width !== "number" ||
    typeof height !== "number" ||
    typeof description !== "string" ||
    typeof version !== "number" ||
    (scanState !== null && !(SCAN_STATES as readonly unknown[]).includes(scanState)) ||
    (scanFailure !== null && !(SCAN_FAILURES as readonly unknown[]).includes(scanFailure))
  ) {
    throw new Error("A site's logo doesn't read as one.");
  }
  return Object.freeze({
    sha256,
    size,
    mediaType,
    width,
    height,
    description,
    version,
    scan:
      scanState === null
        ? undefined
        : Object.freeze({
            sha256,
            state: scanState as StoredScan["state"],
            failure: scanFailure as StoredScan["failure"],
            signature: null,
            attempts: 0,
            scannedAt: null,
            nextAttemptAt: scanQueued === true ? "queued" : null,
            rescanRequested: rescanRequested === true,
            // Released from quarantine and not found clean since (S-040a,
            // 0142): anything but a plain "no" reads as released, so the
            // logo isn't sent or shown.
            released: released !== false,
          }),
  });
}

/** The site's look, or `undefined` for a site that isn't the organization's. */
export async function readPublicSiteLook(
  db: Database,
  organizationId: OrganizationId,
  siteId: SiteId,
  options: { readonly timeLimitMs?: number } = {},
): Promise<PublicSiteLook | undefined> {
  if (!isOrganizationId(organizationId) || !isSiteId(siteId)) return undefined;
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
    const rows = await tx.rows<{ look: Record<string, unknown> | null }>(sql`
      SELECT public.public_site_look(${organizationId}::uuid, ${siteId}::uuid) AS look`);
    const look = rows[0]?.look;
    if (look === null || look === undefined) return undefined;
    if (typeof look.siteName !== "string") throw new Error("A site's look doesn't read as one.");
    return Object.freeze({
      siteName: look.siteName,
      theme: look.theme ?? null,
      adjustments: look.adjustments ?? null,
      logo: logoOf(look.logo),
    });
  });
}
