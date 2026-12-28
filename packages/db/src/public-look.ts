/**
 * What a public site looks like, read through the public reader only
 * (T-080a, D-147; migration 0150): its name, its theme and adjustments as
 * stored (the caller checks them with core before drawing anything), and its
 * logo with its public text and its content's scan result. Nothing
 * staff-only.
 */
import { createHash } from "node:crypto";
import {
  SITE_CHECK_VERSION,
  isOrganizationId,
  isRecordId,
  isSha256Hex,
  isSiteId,
  sitePartText,
  type OrganizationId,
  type SiteId,
  type SitePartKind,
} from "@oculus/core";
import type { PictureCitation } from "@oculus/core/picture-citation";
import type { Database, Queryable } from "./client.js";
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
  /** The site's live menus as stored, unchecked (T-084d3, 0159); `null` before any. */
  readonly menus?: unknown;
  /** The site's live header and footer as stored, unchecked (T-084f, 0230); `null` before any. */
  readonly headerFooter?: unknown;
  /** The marks of what passed today's checks on the site (S-551); none before any. */
  readonly passed?: ReadonlySet<string>;
  /**
   * The IDs and addresses of the live pages its menus, header and footer
   * link to, and of its standard pages (T-208b): never the site's whole list.
   */
  readonly pageAddresses?: Readonly<Record<string, string>>;
  /** The standard pages the site hides (T-205a, 1020), as stored; none when left out. */
  readonly hiddenPages?: readonly string[];
  /** Which records the menus link to are public on the site. */
  readonly publicRecords?: readonly string[];
  /** The site's search and sharing settings as stored, unchecked (T-088c2, 0234); `null` before any. */
  readonly search?: unknown;
  /** Whether the footer shows "Powered by Oculus" (T-108, 0267): true unless the site turned it off. */
  readonly footerCredit?: boolean;
  /**
   * The site's languages as stored (T-139a4b, 0592): offered and default,
   * unchecked (the caller keeps only those with a reviewed catalog);
   * `null` for a site that never changed them (English alone).
   */
  readonly languages?: { readonly offered: readonly string[]; readonly default: string } | null;
  /** Whether visitors may sign in on the site (T-172c, 0660): off until a site manager turns it on. */
  readonly visitorSignIn?: boolean;
  /** What its pages count and tell Google Analytics (T-203); left out when nothing is on. */
  readonly insights?: PublicSiteInsights;
}

/** The mark of a part's exact contents, for its check and that check's version (S-551, D-761). */
export function sitePartMark(kind: SitePartKind, value: unknown): string {
  return createHash("sha256").update(sitePartText(kind, value), "utf8").digest("base64url");
}

/**
 * Whether a part, as read, is one that passed today's full check: its own
 * mark is among the site's. False for anything else, never an error (a
 * document nested too deep to hash is checked in full instead).
 */
export function sitePartPassed(
  kind: SitePartKind,
  value: unknown,
  passed: ReadonlySet<string> | undefined,
): boolean {
  if (passed === undefined || passed.size === 0) return false;
  try {
    return passed.has(sitePartMark(kind, value));
  } catch {
    return false;
  }
}

/** The marks `public_site_checks` gave for one document, if of today's checks. */
function passedOf(value: unknown, part: "header_footer"): ReadonlySet<string> {
  const none = new Set<string>();
  if (typeof value !== "object" || value === null || !Object.hasOwn(value, part)) return none;
  const row = (value as Record<string, unknown>)[part];
  if (typeof row !== "object" || row === null) return none;
  const { version, marks } = row as { version?: unknown; marks?: unknown };
  if (version !== SITE_CHECK_VERSION || !Array.isArray(marks)) return none;
  return new Set(marks.filter((m): m is string => typeof m === "string"));
}

/** The marks `public_site_page` gave for a page and what it shows, if of today's checks (T-208a). */
function pageMarksOf(value: unknown): ReadonlySet<string> {
  const marks = new Set<string>();
  for (const row of Array.isArray(value) ? (value as unknown[]) : []) {
    if (!Array.isArray(row)) continue;
    const [version, mark] = row as unknown[];
    if (version === SITE_CHECK_VERSION && typeof mark === "string") marks.add(mark);
  }
  return marks;
}

function languagesOf(
  value: unknown,
): { readonly offered: readonly string[]; readonly default: string } | null {
  if (typeof value !== "object" || value === null || Array.isArray(value)) return null;
  const { offered, default: chosen } = value as { offered?: unknown; default?: unknown };
  if (!Array.isArray(offered) || typeof chosen !== "string") return null;
  const tags = offered.filter((l): l is string => typeof l === "string");
  return Object.freeze({ offered: Object.freeze(tags), default: chosen });
}

/** One of a site's own pages, for its public host (T-084d3, 0159). */
export interface PublicSitePage {
  /** The page as stored, unchecked (the caller checks it with core). */
  readonly page: unknown;
  /**
   * The global blocks the page places (T-088f1, D-172), by ID, as stored
   * and unchecked; never one it doesn't place.
   */
  readonly globals: Readonly<Record<string, unknown>>;
  /** The marks of what passed today's checks on the site (S-551); none before any. */
  readonly passed?: ReadonlySet<string>;
  /** The live pages it and its global blocks name, by ID (T-208b). */
  readonly pageAddresses: Readonly<Record<string, string>>;
  /**
   * The live pages above it, for breadcrumbs (T-200d2), or every one, in the
   * site's order, on a page that lists them (T-208b).
   */
  readonly pages?: readonly PublicPageName[];
  /** Which records the page uses are public on the site. */
  readonly publicRecords: readonly string[];
  /**
   * The exhibit the page is the cover or one of the pages of (T-088i1,
   * T-208b): its own words as stored, unchecked (the caller checks them with
   * core).
   */
  readonly exhibit?: PageInExhibit;
}

/** Where a page is in its exhibit. */
export interface PageInExhibit {
  readonly exhibit: unknown;
  /** Which of its pages this is; 0 for the cover. */
  readonly at: number;
  /** How many pages it leads through, its cover not one of them. */
  readonly of: number;
  /**
   * In order, the cover first: on the cover, all of its pages; on another,
   * the one before it and the one after.
   */
  readonly parts: readonly ExhibitPart[];
  /** The exhibit with what its own header and menus need; left out when it has none (T-207c). */
  readonly own?: PublicExhibit;
}

/** One of a site's live exhibits (T-207c, 1062). */
export interface PublicExhibit {
  /** Its own words, header and menus as stored, unchecked (the caller checks them with core). */
  readonly exhibit: unknown;
  /** The mark of the checks it passed, if of today's; none before any. */
  readonly passed: ReadonlySet<string>;
  /** Its main page. */
  readonly cover: PublicPageName;
  /** The live pages its header and menus name, by ID. */
  readonly pageAddresses: Readonly<Record<string, string>>;
  /** Which records they name are public on the site. */
  readonly publicRecords: readonly string[];
}

/** One of the site's live pages, as breadcrumbs and a sitemap name it. */
export interface PublicPageName {
  readonly title: string;
  readonly address: string;
}

function pageNamesOf(value: unknown): readonly PublicPageName[] {
  const out: PublicPageName[] = [];
  for (const page of Array.isArray(value) ? (value as unknown[]) : []) {
    const { title, address } = (page ?? {}) as Record<string, unknown>;
    if (typeof title === "string" && typeof address === "string")
      out.push(Object.freeze({ title, address }));
  }
  return Object.freeze(out);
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
  const found = value as { exhibit?: unknown; at?: unknown; of?: unknown; parts?: unknown };
  const { at, of } = found;
  if (found.exhibit === undefined || !Array.isArray(found.parts)) return undefined;
  if (typeof at !== "number" || typeof of !== "number") return undefined;
  const parts: ExhibitPart[] = [];
  for (const part of found.parts as unknown[]) {
    if (typeof part !== "object" || part === null) continue;
    const { id, title, address } = part as Record<string, unknown>;
    if (typeof id === "string" && typeof title === "string" && typeof address === "string") {
      parts.push(Object.freeze({ id, title, address }));
    }
  }
  const own = ownOf((value as { own?: unknown }).own);
  return Object.freeze({
    exhibit: found.exhibit,
    at,
    of,
    parts: Object.freeze(parts),
    ...(own === undefined ? {} : { own }),
  });
}

function ownOf(value: unknown): PublicExhibit | undefined {
  if (typeof value !== "object" || value === null || Array.isArray(value)) return undefined;
  const found = value as Record<string, unknown>;
  const [cover] = pageNamesOf([found.cover]);
  if (cover === undefined) return undefined;
  return Object.freeze({
    exhibit: found.exhibit,
    passed: pageMarksOf(found.checks),
    cover,
    pageAddresses: addressesOf(found.pageAddresses),
    publicRecords: idsOf(found.publicRecords),
  });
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

/** A site's visitor analytics as its public pages need them (T-203, D-970). */
export interface PublicSiteInsights {
  readonly counting: boolean;
  readonly heatmaps: boolean;
  /** Nothing is counted until the visitor accepts; else counted unless they decline. */
  readonly ask: boolean;
  /** The site's own words for the notice; null for Oculus's. */
  readonly words: string | null;
  /** Google Analytics measurement IDs: the one every site shares, then the site's own. */
  readonly google: readonly string[];
}

/** A Google Analytics measurement ID, as stored. */
export const GOOGLE_ID = /^G-[A-Z0-9]{4,20}$/;

function insightsOf(value: unknown): PublicSiteInsights | undefined {
  if (value === null || value === undefined) return undefined;
  const v = value as Record<string, unknown>;
  const google = Array.isArray(v.google)
    ? v.google.filter((id): id is string => typeof id === "string" && GOOGLE_ID.test(id))
    : [];
  return Object.freeze({
    counting: v.counting === true,
    heatmaps: v.heatmaps === true,
    ask: v.ask === true,
    words: typeof v.words === "string" ? v.words : null,
    google: Object.freeze(google),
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
    const rows = await tx.rows<{ look: Record<string, unknown> | null; checks: unknown }>(sql`
      SELECT public.public_site_look(${organizationId}::uuid, ${siteId}::uuid) AS look,
             public.public_site_checks(${organizationId}::uuid, ${siteId}::uuid) AS checks`);
    const look = rows[0]?.look;
    if (look === null || look === undefined) return undefined;
    if (typeof look.siteName !== "string") throw new Error("A site's look doesn't read as one.");
    // Its search and sharing settings (T-088c2, D-169), in the same snapshot.
    const search = await tx.rows<{ search: unknown }>(sql`
      SELECT public.public_site_search(${organizationId}::uuid, ${siteId}::uuid) AS search`);
    // "Powered by Oculus" (T-108, D-218): only a stored false turns it off.
    const credit = await tx.rows<{ credit: boolean | null }>(sql`
      SELECT public.public_site_footer_credit(${organizationId}::uuid, ${siteId}::uuid) AS credit`);
    // Its languages (T-139a4b, D-611): NULL until a site manager changes them.
    const languages = await tx.rows<{ languages: unknown }>(sql`
      SELECT public.public_site_languages(${organizationId}::uuid, ${siteId}::uuid) AS languages`);
    // Whether visitors may sign in here (T-172c, 0660): off until a site manager turns it on.
    const visitors = await tx.rows<{ on: boolean | null }>(sql`
      SELECT public.public_visitor_sign_in(${organizationId}::uuid, ${siteId}::uuid) AS on`);
    // Its visitor analytics and Google Analytics IDs (T-203, 0980): NULL when nothing is on.
    const counted = await tx.rows<{ insights: unknown }>(sql`
      SELECT public.public_site_insights(${organizationId}::uuid, ${siteId}::uuid) AS insights`);
    const insights = insightsOf(counted[0]?.insights);
    return Object.freeze({
      siteName: look.siteName,
      theme: look.theme ?? null,
      adjustments: look.adjustments ?? null,
      logo: logoOf(look.logo),
      menus: look.menus ?? null,
      headerFooter: look.headerFooter ?? null,
      passed: passedOf(rows[0]?.checks, "header_footer"),
      pageAddresses: addressesOf(look.pageAddresses),
      hiddenPages: idsOf(look.hiddenPages),
      publicRecords: idsOf(look.publicRecords),
      search: search[0]?.search ?? null,
      footerCredit: credit[0]?.credit !== false,
      languages: languagesOf(languages[0]?.languages),
      visitorSignIn: visitors[0]?.on === true,
      ...(insights === undefined ? {} : { insights }),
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
    return sitePageOf(found);
  });
}

/** What `public_site_page`, or an open preview link (T-207l), answers for one page. */
export function sitePageOf(found: Readonly<Record<string, unknown>>): PublicSitePage {
  const globals: Record<string, unknown> = {};
  const stored = found.globals;
  if (typeof stored === "object" && stored !== null && !Array.isArray(stored)) {
    for (const [id, global] of Object.entries(stored as Record<string, unknown>)) {
      globals[id] = global;
    }
  }
  return Object.freeze({
    page: found.page,
    globals: Object.freeze(globals),
    passed: pageMarksOf(found.checks),
    pageAddresses: addressesOf(found.pageAddresses),
    pages: pageNamesOf(found.pages),
    publicRecords: idsOf(found.publicRecords),
    ...exhibitEntry(found.exhibit),
  });
}

/** Runs one read as the public reader does: one snapshot, read only, under the time limit. */
export async function publicRead<T>(
  db: Database,
  options: { readonly timeLimitMs?: number },
  read: (tx: Queryable) => Promise<T>,
): Promise<T> {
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
    return read(tx);
  });
}

/** Where these of the site's live pages are, by ID; one that isn't live is left out (T-208b). */
export async function readPublicPageAddresses(
  db: Database,
  organizationId: OrganizationId,
  siteId: SiteId,
  ids: readonly string[],
  options: { readonly timeLimitMs?: number } = {},
): Promise<Readonly<Record<string, string>>> {
  const wanted = ids.filter((id) => isRecordId(id));
  if (!isOrganizationId(organizationId) || !isSiteId(siteId) || wanted.length === 0) return {};
  return publicRead(db, options, async (tx) => {
    const rows = await tx.rows<{ found: unknown }>(sql`
      SELECT public.public_site_page_addresses(${organizationId}::uuid, ${siteId}::uuid,
                                               ${wanted}::uuid[]) AS found`);
    return addressesOf(rows[0]?.found);
  });
}

/** One of the site's live exhibits; undefined for one that isn't live, whatever it is (T-207c). */
export async function readPublicExhibit(
  db: Database,
  organizationId: OrganizationId,
  siteId: SiteId,
  exhibitId: string,
  options: { readonly timeLimitMs?: number } = {},
): Promise<PublicExhibit | undefined> {
  if (!isOrganizationId(organizationId) || !isSiteId(siteId) || !isRecordId(exhibitId)) {
    return undefined;
  }
  return publicRead(db, options, async (tx) => {
    const rows = await tx.rows<{ found: unknown }>(sql`
      SELECT public.public_site_exhibit(${organizationId}::uuid, ${siteId}::uuid,
                                        ${exhibitId}::uuid) AS found`);
    return ownOf(rows[0]?.found);
  });
}

/** The most records one read asks about (T-207j). */
export const MAX_BORROWED_ASKED = 200;

/**
 * Of these records, those a published exhibit of the site shows from another
 * site of the organization, each with that site's ID (T-207j, 1080): not
 * public on this one, public now on their own.
 */
export async function readBorrowedRecords(
  db: Database,
  organizationId: OrganizationId,
  siteId: SiteId,
  recordIds: readonly string[],
  options: { readonly timeLimitMs?: number } = {},
): Promise<Readonly<Record<string, string>>> {
  const ids = recordIds.filter((id) => isRecordId(id)).slice(0, MAX_BORROWED_ASKED);
  if (!isOrganizationId(organizationId) || !isSiteId(siteId) || ids.length === 0) return {};
  return publicRead(db, options, async (tx) => {
    const rows = await tx.rows<{ found: unknown }>(sql`
      SELECT public.public_site_borrowed_records(${organizationId}::uuid, ${siteId}::uuid,
                                                 ${ids}::uuid[]) AS found`);
    const found = rows[0]?.found;
    return typeof found !== "object" || found === null
      ? {}
      : Object.fromEntries(
          Object.entries(found).filter((e): e is [string, string] => typeof e[1] === "string"),
        );
  });
}

/** A published exhibit that uses a record (T-207k). */
export interface RecordExhibit {
  /** The site it is on, one of the organization's. */
  readonly siteId: string;
  readonly title: string;
  /** Its main page's address there, as stored. */
  readonly address: string;
}

/** The published exhibits that use a record public on the site, this site's first (T-207k, 1081). */
export async function readRecordExhibits(
  db: Database,
  organizationId: OrganizationId,
  siteId: SiteId,
  recordId: string,
  options: { readonly timeLimitMs?: number } = {},
): Promise<readonly RecordExhibit[]> {
  if (!isOrganizationId(organizationId) || !isSiteId(siteId) || !isRecordId(recordId)) return [];
  return publicRead(db, options, async (tx) => {
    const rows = await tx.rows<{ found: unknown }>(sql`
      SELECT public.public_site_record_exhibits(${organizationId}::uuid, ${siteId}::uuid,
                                                ${recordId}::uuid) AS found`);
    const found = rows[0]?.found;
    return (Array.isArray(found) ? (found as unknown[]) : []).flatMap((one) => {
      const { siteId: on, title, address } = one as Record<string, unknown>;
      return typeof on === "string" && typeof title === "string" && typeof address === "string"
        ? [{ siteId: on, title, address }]
        : [];
    });
  });
}

/** How many live pages a site has, and some of them by address, for its sitemap (T-208b). */
export async function listPublicPages(
  db: Database,
  organizationId: OrganizationId,
  siteId: SiteId,
  range: { readonly offset: number; readonly limit: number },
  options: { readonly timeLimitMs?: number } = {},
): Promise<{
  readonly count: number;
  readonly pages: readonly { readonly id: string; readonly address: string }[];
}> {
  if (!isOrganizationId(organizationId) || !isSiteId(siteId)) return { count: 0, pages: [] };
  return publicRead(db, options, async (tx) => {
    const rows = await tx.rows<{ found: { count?: unknown; pages?: unknown } | null }>(sql`
      SELECT public.public_site_page_list(${organizationId}::uuid, ${siteId}::uuid,
                                          ${range.offset}, ${range.limit}) AS found`);
    const found = rows[0]?.found;
    const pages: { id: string; address: string }[] = [];
    for (const row of Array.isArray(found?.pages) ? (found.pages as unknown[]) : []) {
      const [id, address] = Array.isArray(row) ? (row as unknown[]) : [];
      if (typeof id === "string" && typeof address === "string") pages.push({ id, address });
    }
    return { count: typeof found?.count === "number" ? found.count : 0, pages };
  });
}

/** One image of a site's own media, as its public host sends and draws it (T-088e2, 0235). */
export type PublicSiteMedia = NonNullable<PublicSiteLook["logo"]> & {
  /** Where it came from (1425), without the answer to whether it may be shown: it may. A logo has none. */
  readonly citation?: PictureCitation;
};

function mediaOf(value: unknown): PublicSiteMedia | undefined {
  const image = logoOf(value);
  if (image === null) return undefined;
  const { citation } = value as { readonly citation?: PictureCitation };
  return Object.freeze({ ...image, citation: Object.freeze(citation ?? {}) });
}

/**
 * One image of the site's media (D-171), or `undefined` when the site has no
 * such image (another site's included) or the ID isn't one.
 */
export async function readPublicSiteMedia(
  db: Database,
  organizationId: OrganizationId,
  siteId: SiteId,
  mediaId: string,
  options: { readonly timeLimitMs?: number } = {},
): Promise<PublicSiteMedia | undefined> {
  if (!isOrganizationId(organizationId) || !isSiteId(siteId) || !isRecordId(mediaId)) {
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
    const rows = await tx.rows<{ found: unknown }>(sql`
      SELECT public.public_site_media(${organizationId}::uuid, ${siteId}::uuid,
                                      ${mediaId}::uuid) AS found`);
    return mediaOf(rows[0]?.found ?? null);
  });
}

/**
 * Several images of the site's media at once (S-1120): those of `mediaIds`
 * the site has, by ID, as `readPublicSiteMedia` gives each.
 */
export async function readPublicSiteMediaList(
  db: Database,
  organizationId: OrganizationId,
  siteId: SiteId,
  mediaIds: readonly string[],
  options: { readonly timeLimitMs?: number } = {},
): Promise<ReadonlyMap<string, PublicSiteMedia>> {
  const out = new Map<string, PublicSiteMedia>();
  const ids = [...new Set(mediaIds)].filter((id) => isRecordId(id));
  if (!isOrganizationId(organizationId) || !isSiteId(siteId) || ids.length === 0) return out;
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
    const rows = await tx.rows<{ id: string; found: unknown }>(sql`
      SELECT a.id::text AS id,
             public.public_site_media(${organizationId}::uuid, ${siteId}::uuid, a.id) AS found
      FROM unnest(${ids}::uuid[]) AS a(id)`);
    for (const row of rows) {
      const image = mediaOf(row.found ?? null);
      if (image !== undefined) out.set(row.id, image);
    }
    return out;
  });
}

/**
 * The install's map tile provider as the System settings hold it (T-086b1,
 * migration 0238): `{ set: false }` when they don't name one (the default
 * applies), else the stored value, unchecked (the caller checks it with
 * core), `null` meaning no maps.
 */
export async function readPublicMapTiles(
  db: Database,
  options: { readonly timeLimitMs?: number } = {},
): Promise<{ readonly set: false } | { readonly set: true; readonly tiles: unknown }> {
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
    const rows = await tx.rows<{ found: { set?: unknown; tiles?: unknown } | null }>(
      sql`SELECT public.public_map_tiles() AS found`,
    );
    const found = rows[0]?.found;
    if (found?.set !== true) return Object.freeze({ set: false as const });
    return Object.freeze({ set: true as const, tiles: found.tiles ?? null });
  });
}

/** A place's public position on a map (T-086b1). */
export interface PublicPlacePoint {
  readonly id: string;
  readonly lat: number;
  readonly lng: number;
  /** Its position isn't marked exact (T-210b, 1172). */
  readonly approximate?: true;
}

/**
 * Of `ids` (at most 50 are looked at), the places public on the site with
 * both coordinates, by ID (migration 0238). Anything else is left out.
 */
export async function readPublicPlacePoints(
  db: Database,
  organizationId: OrganizationId,
  siteId: SiteId,
  ids: readonly string[],
  options: { readonly timeLimitMs?: number } = {},
): Promise<readonly PublicPlacePoint[]> {
  if (!isOrganizationId(organizationId) || !isSiteId(siteId)) return [];
  const wanted = ids.filter((id) => isRecordId(id)).slice(0, 50);
  if (wanted.length === 0) return [];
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
    const rows = await tx.rows<{ found: unknown }>(sql`
      SELECT public.public_place_points(${organizationId}::uuid, ${siteId}::uuid,
                                        ${wanted}::uuid[]) AS found`);
    const found = rows[0]?.found;
    if (!Array.isArray(found)) return [];
    const out: PublicPlacePoint[] = [];
    for (const item of found as unknown[]) {
      if (typeof item !== "object" || item === null) continue;
      const { id, lat, lng, approximate } = item as Record<string, unknown>;
      if (
        typeof id === "string" &&
        typeof lat === "number" &&
        typeof lng === "number" &&
        Number.isFinite(lat) &&
        Number.isFinite(lng)
      ) {
        out.push(
          Object.freeze({
            id,
            lat,
            lng,
            ...(approximate === true ? { approximate: true as const } : {}),
          }),
        );
      }
    }
    return Object.freeze(out);
  });
}

/** A public place of a site, with where it is (T-211, 1173). */
export interface PublicSitePlace {
  readonly id: string;
  readonly lat?: number;
  readonly lng?: number;
  /** Its position isn't marked exact. */
  readonly approximate?: true;
  /** A town, street or neighborhood, not one spot. */
  readonly area?: true;
}

/** Every place public on the site, by title (at most 1,000). */
export async function readPublicSitePlaces(
  db: Database,
  organizationId: OrganizationId,
  siteId: SiteId,
  options: { readonly timeLimitMs?: number } = {},
): Promise<readonly PublicSitePlace[]> {
  if (!isOrganizationId(organizationId) || !isSiteId(siteId)) return [];
  return publicRead(db, options, async (tx) => {
    const rows = await tx.rows<{ found: unknown }>(
      sql`SELECT public.public_site_places(${organizationId}::uuid, ${siteId}::uuid) AS found`,
    );
    const found = rows[0]?.found;
    return (Array.isArray(found) ? (found as Record<string, unknown>[]) : []).flatMap((p) => {
      if (!isRecordId(p.id)) return [];
      const at =
        typeof p.lat === "number" && typeof p.lng === "number" ? { lat: p.lat, lng: p.lng } : {};
      return [
        {
          id: p.id,
          ...at,
          ...(p.approximate === true ? { approximate: true as const } : {}),
          ...(p.area === true ? { area: true as const } : {}),
        },
      ];
    });
  });
}
