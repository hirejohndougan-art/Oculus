/**
 * What a public site looks like, read through the public reader only
 * (T-080a, D-147; migration 0086): its name, its theme and adjustments as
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
  /** The site's live menus as stored, unchecked (T-084d3, 0101); `null` before any. */
  readonly menus?: unknown;
  /** The site's live header and footer as stored, unchecked (T-084f, 0102); `null` before any. */
  readonly headerFooter?: unknown;
  /** Each live page's ID and address, as stored (for menu links to pages). */
  readonly pageAddresses?: Readonly<Record<string, string>>;
  /** Which records the menus link to are public on the site. */
  readonly publicRecords?: readonly string[];
}

/** One of a site's own pages, for its public host (T-084d3, 0101). */
export interface PublicSitePage {
  /** The page as stored, unchecked (the caller checks it with core). */
  readonly page: unknown;
  readonly pageAddresses: Readonly<Record<string, string>>;
  /** Which records the page uses are public on the site. */
  readonly publicRecords: readonly string[];
  /**
   * The exhibit the page is the cover or one of the pages of (T-088i1,
   * migration 0111): the stored exhibit, unchecked (the caller checks it
   * with core), and its live pages in order, the cover first.
   */
  readonly exhibit?: { readonly exhibit: unknown; readonly parts: readonly ExhibitPart[] };
}

/** One page of an exhibit as the public pages need it: where it is and what it's called. */
export interface ExhibitPart {
  readonly id: string;
  readonly title: string;
  readonly address: string;
}

function exhibitEntry(value: unknown): Pick<PublicSitePage, "exhibit"> {
  const exhibit = exhibitOf(value);
  return exhibit === undefined ? {} : { exhibit };
}

function exhibitOf(value: unknown): PublicSitePage["exhibit"] {
  if (typeof value !== "object" || value === null || Array.isArray(value)) return undefined;
  const found = value as { exhibit?: unknown; parts?: unknown };
  if (found.exhibit === undefined || !Array.isArray(found.parts)) return undefined;
  const parts: ExhibitPart[] = [];
  for (const part of found.parts as unknown[]) {
    if (typeof part !== "object" || part === null) continue;
    const { id, title, address } = part as Record<string, unknown>;
    if (typeof id === "string" && typeof title === "string" && typeof address === "string") {
      parts.push(Object.freeze({ id, title, address }));
    }
  }
  return Object.freeze({ exhibit: found.exhibit, parts: Object.freeze(parts) });
}

function addressesOf(value: unknown): Readonly<Record<string, string>> {
  if (typeof value !== "object" || value === null || Array.isArray(value)) return {};
  const out: Record<string, string> = {};
  for (const [id, address] of Object.entries(value as Record<string, unknown>)) {
    if (typeof address === "string") out[id] = address;
  }
  return Object.freeze(out);
}

function idsOf(value: unknown): readonly string[] {
  return Object.freeze(
    Array.isArray(value) ? value.filter((v): v is string => typeof v === "string") : [],
  );
}

function logoOf(value: unknown): PublicSiteLook["logo"] {
  if (value === null || value === undefined) return null;
  const v = value as Record<string, unknown>;
  const { sha256, size, mediaType, width, height, description, version } = v;
  const { scanState, scanFailure, scanQueued, rescanRequested } = v;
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
      menus: look.menus ?? null,
      headerFooter: look.headerFooter ?? null,
      pageAddresses: addressesOf(look.pageAddresses),
      publicRecords: idsOf(look.publicRecords),
    });
  });
}

/**
 * The site's live page at `address` (as stored: lower case, no trailing
 * slash), or `undefined` when there is none or the site isn't the
 * organization's.
 */
export async function readPublicSitePage(
  db: Database,
  organizationId: OrganizationId,
  siteId: SiteId,
  address: string,
  options: { readonly timeLimitMs?: number } = {},
): Promise<PublicSitePage | undefined> {
  if (!isOrganizationId(organizationId) || !isSiteId(siteId)) return undefined;
  if (address.length > 200) return undefined;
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
    const rows = await tx.rows<{ found: Record<string, unknown> | null }>(sql`
      SELECT public.public_site_page(${organizationId}::uuid, ${siteId}::uuid, ${address}) AS found`);
    const found = rows[0]?.found;
    if (found === null || found === undefined) return undefined;
    return Object.freeze({
      page: found.page,
      pageAddresses: addressesOf(found.pageAddresses),
      publicRecords: idsOf(found.publicRecords),
      ...exhibitEntry(found.exhibit),
    });
  });
}
