/**
 * Public record reads (T-050d, D-100, D-034, D-080, D-096): a public host's
 * published records, as their public output only.
 *
 * `GET /records/:id` on a host `OCULUS_PUBLIC_SITES` maps to a site
 * (public-sites.ts) answers with the record's `id` (its public URL),
 * `dublinCore` and `jsonLd`, and nothing else of `publicOutput`'s result:
 * never `staffWarnings` (S-011c). It reads through the public reader pool
 * only (`readPublicRecord`, D-080), with the template's stored Dublin Core
 * mapping (D-096), so it can reach no table and no unpublished record.
 *
 * An item another site (possibly another organization's) shared into the
 * host's site and the site's manager accepted (D-074, D-094) answers too,
 * as its home site shows it (`readSharedPublicRecord`, T-041f, D-111), with
 * `sharedFrom` naming its home site and organization. Its `id` and links
 * are its home site's URLs when that site is one of `OCULUS_PUBLIC_SITES`,
 * so a record has one identity; otherwise this host's. It ends when the
 * share ends or the item leaves publication, and then answers as any
 * unknown record does.
 *
 * Every refusal a public visitor could tell apart is one reply: a host that
 * isn't a public site (the admin's included), a malformed ID, a record that
 * doesn't exist, isn't published, is another site's or organization's, has
 * no mapping, or whose output core refuses all answer `404 not_found`,
 * exactly as an unknown path does. A database fault is `503 unavailable`.
 * Nothing about the record or the request is logged but a fixed code.
 *
 * Each client address may read `DEFAULT_RATE_LIMITS.public` records a
 * minute (rate-limit.ts; IPv6 addresses counted by their /64, which one
 * client usually holds whole), the T-042 note's brake on a public read that
 * can touch up to 10,000 records. And at most `maxConcurrent` reads run at
 * once (the public pool's size): past that a read is refused at once with
 * `503 busy`, so requests never queue for a connection behind slow reads.
 * Each read also has time limits of its own (S-037): its statements run
 * under `readPublicRecord`'s `statement_timeout`, and the pool waits at most
 * `PUBLIC_POOL_WAIT_MS` for a connection (`publicPoolOptions`); either
 * running out is `503 busy` too.
 * A record whose read ran out of time is
 * remembered (`SlowReads`, S-043b) and read with the larger
 * `SLOW_READ_TIME_LIMIT_MS` from then on, so a record that is merely slow
 * is answered on the next try instead of being `busy` for good.
 *
 * **Files (T-058a, D-131).** With `files` given, a published digital
 * asset's reply also lists the files it serves (`files`: ID, URL, size,
 * sniffed type; never the original name, who added it or when; left out
 * when there are none), and
 * `GET /records/:id/files/:fileId` sends one full size (Q-12) as a
 * download (`application/octet-stream`, `attachment`, fileReply's headers,
 * named `<file ID>.<extension of its sniffed type>`). Only after the
 * record's public output reads (every rule of `GET /records/:id`), then
 * its files through `public_record_files` (0076: only while it is public
 * on the host's site), and only a file the virus scan rules let staff read
 * (D-113): with a scanner, clean (or stored before scanning was turned on
 * and not scanned yet, or too large to scan); without one, anything but
 * infected. A file that isn't served is left out of the list and answers
 * the same 404 as an unknown record. Each client address may have
 * `MAX_PUBLIC_DOWNLOADS` streams open at once (`429 too_many_downloads`),
 * and each must keep up the staff side's minimum rate (S-035). An item
 * shared in from another site (T-041f) lists and sends its files as its
 * home site does (T-058e): read for its home organization and site, under
 * its home site's URL when that is one of this server's public hosts.
 *
 * **IIIF manifests (T-058b, D-131).** `GET /iiif/:id/manifest` answers a
 * IIIF Presentation 3.0 manifest (`application/ld+json`, iiif.ts) for a
 * published digital asset with at least one listed JPEG, PNG, GIF or WebP
 * whose size its header tells (read once per content and remembered): the
 * same reads and rules as the file list, and the unknown path's 404 for
 * anything else. Any web page may fetch a manifest (`anyOrigin`: its
 * successful replies carry `Access-Control-Allow-Origin: *`, T-058f), so
 * other sites' IIIF viewers can show it. An
 * item shared in from another site has no manifest here yet (its home
 * site's host has it).
 *
 * **IIIF Image API (T-058c3, D-136).** With `files.iiif` given, each served
 * image file (JPEG, PNG, GIF or WebP within the decoders' limits) is an
 * image service at `/records/:id/files/:fileId/iiif`: that path redirects
 * (303) to its `info.json`, and `/<region>/<size>/<rotation>/<quality>.<format>`
 * answers a rendering (core iiif-image.ts; service iiif-images.ts). Every
 * request first passes exactly the download route's checks (the host's
 * site, a per-minute limit per address (the IIIF routes' own,
 * `DEFAULT_RATE_LIMITS.iiif`, so tiles and record pages don't use up each
 * other's, S-089b1), the record's public output, the file
 * listed and served), so a withdrawn record's images stop at once. A file
 * with no image service, and everything a visitor isn't shown, is the same
 * 404 as an unknown path; a request the spec refuses is its 400 or 501
 * (`{"error": <reason>}`), decided before anything is decoded; a busy
 * decoder is `503 busy`, and an address already waiting for
 * `MAX_PUBLIC_IIIF_RENDERINGS` renderings is `429 too_many_downloads`
 * (the decoder is shared by every visitor), as is one with
 * `MAX_PUBLIC_IIIF_READS` IIIF requests already reading the record
 * (S-089b2). Replies go out through `iiifImageReply` and `iiifInfoReply`,
 * which another site may load (CORS, D-136) and a viewer's browser may keep
 * for five minutes; the routes are marked `imageService`, so their 303 and
 * the spec's 400 and 501 carry CORS too (S-089b2). An item
 * shared in from another site has its image service here too, read by its
 * home site's rules as its download is (S-089a: both go through
 * `publicFile`), named under its home site's host when that is one of
 * this server's.
 */
import type { SlowRecord } from "@oculus/db/on-demand";
import type { PublicCommunityRecord } from "@oculus/core/community-records";
import type { UsageCounter } from "./usage-counter.js";
import {
  isRecordId,
  isSitePageAddress,
  MAX_EAD_EXPORT_BYTES,
  writeEad,
  type MarcFileFormat,
  withEadSettings,
  type BookPlaceKey,
  type PublicOutput,
  type PublicPlaceHistory,
  type PublicTranslation,
  type DublinCoreValues,
  type PublicCulturalLabel,
  type PublicLinkRelation,
  type RecordId,
  agentToEacCpf,
  writeEacCpf,
} from "@oculus/core";
import {
  asAnyone,
  asVisitor,
  isDatabaseTimeout,
  MAX_PUBLIC_READ_BUDGET_MS,
  MAX_PUBLIC_READ_TIME_LIMIT_MS,
  readPublicFindingAid,
  PUBLIC_READ_TIME_LIMIT_MS,
  TimeLimitError,
  readPublicExhibit,
  readPublicPageAddresses,
  readPublicRecord,
  listScanCandidates,
  readPublicHiddenAsset,
  readPublicPageTexts,
  readPublicCommunityRecords,
  readPublicPhotoTags,
  readPublicRelationLabels,
  readPublicRecordFiles,
  readSharedScanFiles,
  representedCandidate,
  readSharedPublicRecord,
  type Database,
  type PublicFile,
  type PublicPageText,
  type PublicPhotoTag,
  type SharedHome,
  readEadSettings,
  readPublicAgent,
  readPublicSiteLook,
  sql,
  type PublicSiteMedia,
} from "@oculus/db";
import type { PublicWordHit } from "@oculus/db/on-demand";
import {
  cappedCopySize,
  findingAidPdf,
  iiifImage,
  iiifInformation,
  MAX_THUMBNAIL_SOURCE_BYTES,
  PLAY_TYPES,
  shownScanState,
  thumbnailAdjustKeyOf,
  THUMBNAIL_RETRY_MS,
  THUMBNAIL_TYPES,
  viewDimensions,
  VIEW_HEADER_BYTES,
  VIEW_LIMITS,
  type FileStore,
  type IiifResult,
  type ThumbnailMark,
  type ThumbnailRenderer,
} from "@oculus/service";
import {
  MIN_DOWNLOAD_BYTES,
  MIN_DOWNLOAD_WINDOW_MS,
  StreamCounter,
  WaitTimeout,
  HungChecks,
  releaseWhenAbandoned,
  within,
} from "./download-limits.js";
import { createHash } from "node:crypto";
import type { DiskPdfCache } from "./pdf-cache.js";
import { readActiveApiKeys, type ActiveApiKey } from "@oculus/db";
import { OCULUS_COOKIES } from "./cookies.js";
import { Refusal } from "./errors.js";
import {
  fileReply,
  iiifImageReply,
  iiifInfoReply,
  vttReply,
  type ByteSlice,
} from "./file-replies.js";
import { wantsPage, type PageReply } from "./pages.js";
import { itemTabOf, type ItemTab } from "./public-item-parts.js";
import type {
  AdjustedDrawing,
  ImageAdjustment,
  adjustedBox as AdjustedBoxFn,
} from "@oculus/core/image-adjustments";
import {
  buildManifest,
  contentSearchPage,
  MANIFEST_IMAGE_TYPES,
  MAX_CONTENT_SEARCH_HITS,
  MAX_CONTENT_SEARCH_QUERY,
  MAX_MANIFEST_CANVASES,
  type ManifestImage,
} from "./iiif.js";
import type { PublicSite } from "./public-sites.js";
import { DEFAULT_RATE_LIMITS, SessionRateLimiter, type RateBucket } from "./rate-limit.js";
import type { OculusReply, OculusRequest, OculusRoute } from "./routes.js";
import type { ApiLogRecord } from "./staff-api.js";

/** The public reader pool's connections, and so the public routes' read slots. */
export const PUBLIC_POOL_SIZE = 4;

/** How long the public reader pool waits for a connection, in milliseconds (S-037). */
export const PUBLIC_POOL_WAIT_MS = 5_000;

/**
 * The client-side limit on any one query of the public routes' pools
 * (S-051): above every statement limit they use (at most 60 s), so it only
 * fires when the server or network has stopped answering.
 */
export const PUBLIC_QUERY_TIMEOUT_MS = 90_000;

/**
 * The options every process opens the public reader pool with (S-037):
 * `max` connections, at most `PUBLIC_POOL_WAIT_MS` waiting for one. A
 * route's `maxConcurrent` (or its `ReadSlots`) must not exceed `max`.
 */

export function publicPoolOptions(max = PUBLIC_POOL_SIZE): {
  applicationName: string;
  max: number;
  connectionTimeoutMillis: number;
  queryTimeoutMillis: number;
} {
  return {
    applicationName: "oculus-public",
    max,
    connectionTimeoutMillis: PUBLIC_POOL_WAIT_MS,
    queryTimeoutMillis: PUBLIC_QUERY_TIMEOUT_MS,
  };
}

/** What a public record's page shows (T-080b): its public output and listed files. */
export interface PublicItemView {
  readonly id: string;
  readonly recordId: string;
  readonly dublinCore: DublinCoreValues;
  readonly files: readonly {
    readonly id: string;
    readonly url: string;
    readonly size: number;
    readonly mediaType: string;
    /**
     * The file's IIIF image service on this host (T-058c3), for the page's
     * picture and deep zoom (T-058d, D-163): only for the site's own items,
     * only with the Image API on, and only for an image the decoders take.
     */
    readonly image?: PublicImageService;
  }[];
  readonly sharedFrom?: { readonly site: string; readonly organization: string };
  /** For a scan, the published item it belongs to on this site (S-182), linked from its page. */
  readonly partOf?: { readonly url: string; readonly title: string };
  /** The page of its contents asked for (`?page=`, from 1), for an archival unit (T-080c). */
  readonly contentsPage?: number;
  /** Its contents as a list (`?view=list`, S-2102); as picture cards when left out. */
  readonly contentsView?: "list";
  /** The item page's tab asked for (`?tab=details`, S-204); About when left out. */
  readonly tab?: ItemTab;
  /** The picture asked for as an old map over today's (`?oldmap=<file>`, T-215). */
  readonly oldMap?: string;
  /**
   * The book view asked for (`?book=<page>`, T-157d): the page to open at
   * (from 1), or `found` for the first page with a place found for `?q=`.
   */
  readonly book?: number | "found";
  /**
   * The text of its shown files' pages staff published (T-117e, D-402), in
   * file and page order: "Text of this page", marked when a machine read it.
   */
  readonly pageTexts?: readonly PublicPageText[];
  /**
   * The words a visitor looked for on its pictures (`?q=`, T-157c): where
   * each is on its shown picture, as fractions of it (left, top, width,
   * height), in file and reading order. Present when it was asked and the
   * page has text; `hits` empty when no place is marked.
   */
  readonly wordHits?: {
    readonly query: string;
    readonly hits: readonly {
      readonly fileId: string;
      readonly box: readonly [number, number, number, number];
      readonly word: string;
    }[];
  };
  /**
   * A published asset standing for it (itself, or a scan of it) is hidden
   * from the public (T-132c, D-404): with no picture to show, the page draws
   * "Available to view in person".
   */
  readonly inPerson?: boolean;
  /**
   * A book's "Where to find it" (T-149e): its public call numbers, copy and
   * shelf, from the public output (minus the fields the site hides).
   */
  readonly bookPlace?: Readonly<Partial<Record<BookPlaceKey, string>>>;
  /** When a place stood (T-212). */
  readonly placeHistory?: PublicPlaceHistory;
  /** A place's JSON-LD, which says where the larger places it is in are (T-210j). */
  readonly placeJsonLd?: PublicOutput["jsonLd"];
  /** Its values in other languages (S-468): the page shows the visitor's. */
  readonly translations?: readonly PublicTranslation[];
  /**
   * Its public record links' relationship labels (T-155b3b, D-524): the
   * Dublin Core term, the value's place in that term's list, and the label
   * read from this record ("photographed"). Only links its public output
   * writes, labels through the public reader's 0573.
   */
  readonly relations?: readonly {
    readonly term: string;
    readonly index: number;
    readonly label: string;
  }[];
  /**
   * Shown to this signed-in visitor for their groups (T-172c, D-658), and to
   * no one else: the page says so, and offers nothing a record must be
   * public for.
   */
  readonly membersOnly?: true;
  /** Its TK and BC Labels and Notices (T-173b, D-600), from its public output. */
  readonly culturalLabels?: readonly PublicCulturalLabel[];
  /** Other people's descriptions of it (T-174, D-661): the site's own items only. */
  readonly communityRecords?: readonly PublicCommunityRecord[];
}

/** The most published page text an item page shows, in characters (T-117e). */
export const MAX_ITEM_PAGE_TEXT = 50_000;
/** The most places an item page marks for the words looked for (T-157c). */
export const MAX_ITEM_WORD_HITS = 200;

/**
 * At most `max` of `hits`, in their order, shared out so every picture's
 * first is kept before any picture's second (S-618): an item's scans are
 * read one asset at a time, and the first ones would use them all up.
 */
export function sharedHits<Hit extends { readonly fileId: string }>(
  hits: readonly Hit[],
  max: number,
): readonly Hit[] {
  if (hits.length <= max) return hits;
  const seen = new Map<string, number>();
  const turns = hits.map((hit, order) => {
    const turn = seen.get(hit.fileId) ?? 0;
    seen.set(hit.fileId, turn + 1);
    return { hit, turn, order };
  });
  return turns
    .sort((a, b) => a.turn - b.turn || a.order - b.order)
    .slice(0, max)
    .sort((a, b) => a.order - b.order)
    .map((t) => t.hit);
}
/** The most pages of text an item page shows (T-117e). */
export const MAX_ITEM_TEXT_PAGES = 50;

/** A file's IIIF image service as an item page shows it (T-058d, D-163). */
export interface PublicImageService {
  /** The service's base URI, as a path on the page's own host. */
  readonly service: string;
  readonly width: number;
  readonly height: number;
  /** Its tile width and scale factors, as its info.json lists them. */
  readonly tileWidth: number;
  readonly scaleFactors: readonly number[];
  /** Its listed sizes, smallest first (every one a rendering the service answers). */
  readonly sizes: readonly { readonly width: number; readonly height: number }[];
  /**
   * Images are made in process here (a shared host, T-111f), where a page
   * scan's listed size is past the decode budget: the page shows the
   * original file itself and asks for no zoom tiles (S-185).
   */
  readonly direct?: boolean;
  /**
   * Shown directly with a recipe (S-437b4): how the page draws the original
   * turned, mirrored, cropped and toned (the size above is the original's).
   */
  readonly drawn?: AdjustedDrawing;
  /**
   * Shown directly with a watermark (T-158d2b): the mark the page draws
   * over the picture (core's `watermarkPaths`, in the drawing's view box).
   */
  readonly marked?: { readonly white: string; readonly shadow: string; readonly opacity: number };
}

/**
 * The most images an item page shows (T-058d): the rest are download links only.
 * Raised from 12 to 100 (S-436, John 2026-12-10): items with many scans (a
 * church's 50 photos, a 20-page set) showed only their first 12. Each image's
 * service is read from its remembered header size, and every picture after the
 * first is loaded lazily, so the cost stays small; the cap still guards an
 * item with hundreds of files.
 */
export const MAX_PAGE_IMAGES = 100;

/** The server-built pages these routes answer with when a page is asked for (T-080b, D-147). */
export interface PublicPageHooks {
  /** A public record's page. */
  item(site: PublicSite, view: PublicItemView): Promise<PageReply | undefined>;
  /** The site's page-not-found page (the same bytes as for any unknown path). */
  notFound(site: PublicSite): Promise<PageReply | undefined>;
  /**
   * A picture the page would show can't be shown yet (S-1421): its public
   * copy isn't made, or its file can't be read just now. A page drawn then
   * isn't kept for the next visitors, or they would miss it for hours.
   */
  pictureMissed?(): void;
}

export interface PublicApiOptions {
  /** The public reader's pool (D-080), checked at startup (public-sites.ts). */
  readonly db: Database;
  /**
   * The server's staff connection, for the EAD export's list of candidate
   * units only (T-059b's review: never a listing function for the public
   * reader, D-095, D-105); every value is read through `db`. Left out, there
   * is no public EAD route.
   */
  readonly staffDb?: Database;
  /** The public hosts and their sites, resolved at startup (`checkPublicSites`). */
  readonly sites: readonly PublicSite[];
  /**
   * The install's portal site (T-161, D-489; `OCULUS_PORTAL_SITE`): only its
   * host answers `GET /portal.json`, which searches the sites organizations
   * put in the portal. Left out, no host does.
   */
  readonly portalSiteId?: string;
  readonly log?: (record: ApiLogRecord) => void;
  readonly rateLimits?: Partial<Record<RateBucket, number>>;
  readonly clock?: () => number;
  /** A limiter shared with the public pages (T-080a, D-147); left out, one made from `rateLimits`. */
  readonly limiter?: SessionRateLimiter;
  /**
   * The API keys the record, file and IIIF routes accept (T-162b1, D-350):
   * a request with a valid key in `X-Oculus-Api-Key` is counted per
   * key, at its scale of the per-address limits, instead of per address.
   * Left out, keys are ignored and every request is counted by address.
   */
  readonly apiKeys?: ApiKeyBook;
  /** Usage statistics (T-151, D-631): page views and downloads counted, never who. */
  readonly usage?: UsageCounter;
  /** Reads allowed at once, at most the public pool's size (default 4, as `admin-cli.ts` opens it). */
  readonly maxConcurrent?: number;
  /** Slots shared with the OAI-PMH routes (T-050c), in place of `maxConcurrent`. */
  readonly slots?: ReadSlots;
  /** Each read's statement time limit (S-037); `readPublicRecord`'s default when left out. */
  readonly timeLimitMs?: number;
  /** Records known to be slow (S-043b), shared with the OAI-PMH routes; one of its own when left out. */
  readonly slowReads?: SlowReads;
  /** Server-built pages for requests that ask for a page (T-080b); left out, JSON only. */
  readonly pages?: PublicPageHooks;
  /**
   * Where public finding aid PDFs are kept on disk (S-353, D-480): a folder
   * of the server's own, under the files folder, made when first written
   * (`pdf-cache.ts`). Left out, they are kept in memory only.
   */
  readonly pdfCacheDir?: string;
  /**
   * Published files (T-058a, D-131): the files folder, and the virus
   * scanner's limit when scanning is on (undefined: off). Left out, no
   * record lists files and every file path is 404.
   */
  readonly files?: {
    readonly store: FileStore;
    readonly scanLimitBytes?: number;
    /**
     * The IIIF Image API's decoder (T-058c3, D-136): a thumbnail renderer of
     * the public routes' own, so visitors never wait behind (or hold up)
     * staff thumbnails. Left out, every IIIF path is 404.
     */
    readonly iiif?: ThumbnailRenderer;
    /**
     * Downloads per client address (default `MAX_PUBLIC_DOWNLOADS`; the
     * admin's server takes it from `OCULUS_PUBLIC_DOWNLOADS_PER_ADDRESS`),
     * the minimum rate (64 KiB every 10 s) and how long the files folder
     * may take to check a copy before a download (`PUBLIC_FILE_OPEN_MS`);
     * tests change the rest.
     */
    readonly downloads?: {
      readonly openMs?: number;
      readonly perClient?: number;
      /**
       * Downloads for every address together (default
       * `MAX_PUBLIC_DOWNLOADS_TOTAL`; the admin's server takes it from
       * `OCULUS_PUBLIC_DOWNLOADS_TOTAL`): past it a download is `503 busy`.
       */
      readonly total?: number;
      /** Given-up checks of the files folder still running before no new one starts (default 2). */
      readonly hungChecks?: number;
      /** IIIF renderings one client address may be waiting for at once (default 4); tests change it. */
      readonly iiifPerClient?: number;
      /** IIIF requests one client address may have reading the record at once (default 2); tests change it. */
      readonly iiifReadsPerClient?: number;
      readonly minBytes?: number;
      readonly windowMs?: number;
    };
    /** Manifests reading image headers at once (default `MAX_MANIFEST_SIZINGS`); tests change it. */
    readonly manifestSizings?: number;
  };
}

/** The time limit a record known to be slow is read with (S-043b), per statement and gap. */
export const SLOW_READ_TIME_LIMIT_MS = 10_000;
/**
 * The whole time a known-slow record's read may take (S-043b): with the
 * staff connection's reads around it, it stays inside the server's 30 s
 * reply time (`SERVER_TIMEOUTS.handler`), so a slow read ends as `busy`, never cut off.
 */
export const SLOW_READ_BUDGET_MS = 18_000;
/** The whole time any other public request's reads may take (S-043b). */
export const PUBLIC_READ_BUDGET_MS = 15_000;
/** How long a record stays known as slow after its last read that ran out of time. */
export const SLOW_READ_MEMORY_MS = 24 * 60 * 60 * 1000;
/** The most records remembered as slow; the longest unseen is forgotten first. */
export const SLOW_READ_MAX_RECORDS = 1_000;
/**
 * The most IDs remembered as slow that nothing has vouched for (S-105): no
 * list named them and no read of them has answered. Kept apart, so IDs made
 * up by a client during a slow spell can't push real records' marks out.
 */
export const SLOW_READ_MAX_UNLISTED = 100;
/** Strikes against a record count at most this often (S-043b), so one slow spell is one strike. */
export const SLOW_READ_STRIKE_GAP_MS = 5 * 60_000;
/** The most records remembered as stepped past by the lists, or read again since (S-105). */
export const SLOW_READ_MAX_SKIPPED = 1_000;

interface SlowMark {
  strikes: number;
  at: number;
  struckAt?: number;
}

/**
 * The records whose public reads ran out of time (S-043b), in this
 * process's memory. A record whose read timed out is read with the larger
 * `limitMs` (and `budgetMs`) from then on: a larger limit for single
 * reads, the record's own. `strike` counts the OAI-PMH lists' reads at
 * that larger limit that ran out of time, at most one per
 * `SLOW_READ_STRIKE_GAP_MS`, so the lists step past a record that is
 * always too slow and not one caught in a short slow spell; a read at the
 * larger limit that answers clears them. Forgotten `SLOW_READ_MEMORY_MS`
 * after its last timeout, or on restart; only a site and a record ID are
 * kept.
 *
 * S-105: the lists strike only when another record of the site read in time
 * right then (the routes ask; `strikeDue`, `quickOne`), so a database that
 * is slow for everything costs no record its place in a harvest. An ID
 * nothing has vouched for (the request's own, never read and never listed)
 * is kept among at most `SLOW_READ_MAX_UNLISTED` of its kind. A record the
 * lists stepped past is remembered (`skipped`) until a read of it answers:
 * the background pass then gives it a new datestamp (`take`), so a
 * harvester asking with `from` meets it.
 *
 * S-1469: a process that ends with its answer takes the site's from the
 * database before a harvest's request and gives back what changed
 * (`restore`, `changes`; slow-reads-kept.ts). An ID nothing has vouched for
 * is never given.
 */
export class SlowReads {
  readonly limitMs: number;
  readonly budgetMs: number;
  private readonly clock: () => number;
  private readonly marks = new Map<string, SlowMark>();
  /** Marks for IDs nothing has vouched for (S-105). */
  private readonly unlisted = new Map<string, SlowMark>();
  /** Records the lists stepped past that haven't read since (S-105). */
  private readonly steppedPast = new Set<string>();
  /** Stepped-past records that read again: waiting for a new datestamp (S-105). */
  private readonly recovered = new Set<string>();
  /** Vouched-for records whose state changed since `restore` or `changes` (S-1469). */
  private readonly touched = new Set<string>();
  /** Per site, the last record that read within the normal limit (S-105). */
  private readonly quick = new Map<string, string>();
  constructor(options: { limitMs?: number; budgetMs?: number; clock?: () => number } = {}) {
    this.limitMs = options.limitMs ?? SLOW_READ_TIME_LIMIT_MS;
    checkTimeLimit(this.limitMs);
    this.budgetMs = options.budgetMs ?? Math.max(SLOW_READ_BUDGET_MS, this.limitMs);
    if (
      !Number.isInteger(this.budgetMs) ||
      this.budgetMs < this.limitMs ||
      this.budgetMs > MAX_PUBLIC_READ_BUDGET_MS
    ) {
      throw new RangeError("budgetMs must be a whole number from limitMs to 120000");
    }
    this.clock = options.clock ?? Date.now;
  }
  private mark(key: string): SlowMark | undefined {
    for (const kept of [this.marks, this.unlisted]) {
      const found = kept.get(key);
      if (found === undefined) continue;
      if (this.clock() - found.at > SLOW_READ_MEMORY_MS) {
        kept.delete(key);
        return undefined;
      }
      return found;
    }
    return undefined;
  }
  /** Whether the record's read ran out of time (and isn't forgotten yet). */
  isSlow(key: string): boolean {
    return this.mark(key) !== undefined;
  }
  /** The strikes against it so far (0 when none, or not known slow). */
  strikes(key: string): number {
    return this.mark(key)?.strikes ?? 0;
  }
  /**
   * A read of the record ran out of time: known slow from now on. `listed`
   * says the ID is a real record's (an OAI-PMH list named it); otherwise an
   * ID not yet vouched for stays among the `SLOW_READ_MAX_UNLISTED` (S-105).
   */
  timedOut(key: string, listed = false): void {
    const found = this.mark(key) ?? { strikes: 0, at: 0 };
    found.at = this.clock();
    const vouched = listed || this.marks.has(key);
    // Re-inserted, so each Map's order is least recently timed out first.
    this.marks.delete(key);
    this.unlisted.delete(key);
    const kept = vouched ? this.marks : this.unlisted;
    kept.set(key, found);
    if (vouched) this.touch(key);
    const most = vouched ? SLOW_READ_MAX_RECORDS : SLOW_READ_MAX_UNLISTED;
    while (kept.size > most) {
      const oldest = kept.keys().next().value;
      if (oldest === undefined) break;
      kept.delete(oldest);
    }
  }
  /**
   * Whether a list's read at the larger limit that ran out of time now
   * would count as a strike (S-105): none yet, or the last at least
   * `SLOW_READ_STRIKE_GAP_MS` ago. The lists then check that another record
   * reads in time before they call `strike`.
   */
  strikeDue(key: string): boolean {
    const found = this.mark(key);
    if (found === undefined) return false;
    return found.struckAt === undefined || this.clock() - found.struckAt >= SLOW_READ_STRIKE_GAP_MS;
  }
  /**
   * A list's read at the larger limit ran out of time (after `timedOut`):
   * a strike, unless the last came less than `SLOW_READ_STRIKE_GAP_MS` ago.
   * Gives the strikes.
   */
  strike(key: string): number {
    const found = this.mark(key);
    if (found === undefined) return 0;
    const now = this.clock();
    if (found.struckAt === undefined || now - found.struckAt >= SLOW_READ_STRIKE_GAP_MS) {
      found.strikes += 1;
      found.struckAt = now;
      this.touch(key);
    }
    return found.strikes;
  }
  /**
   * A read of the record came back in time. `quick` says it came within the
   * normal limit, `shown` that it gave the record's public output (not "not
   * available"). Called for every read (S-105); it does nothing for a
   * record that is neither known slow nor stepped past by the lists.
   *
   * Known slow: no strikes any more; and, when quick, not known slow at
   * all, so a short slow spell doesn't mark records for a day. Not quick,
   * its ID is vouched for from now on. Stepped past by the lists and shown
   * now: it waits for a new datestamp (`take`).
   */
  answered(key: string, quick = false, shown = true): void {
    if (shown) {
      if (quick) this.quick.set(siteOfKey(key), key);
      if (this.steppedPast.delete(key)) {
        this.recovered.add(key);
        trim(this.recovered, SLOW_READ_MAX_SKIPPED);
        this.touch(key);
      }
    }
    const found = this.mark(key);
    if (found === undefined) return;
    if (quick) {
      if (this.marks.has(key)) this.touch(key);
      this.marks.delete(key);
      this.unlisted.delete(key);
      return;
    }
    if (this.marks.has(key)) this.touch(key);
    found.strikes = 0;
    delete found.struckAt;
    if (shown && this.unlisted.delete(key)) {
      this.marks.set(key, found);
      this.touch(key);
      while (this.marks.size > SLOW_READ_MAX_RECORDS) {
        const oldest = this.marks.keys().next().value;
        if (oldest === undefined) break;
        this.marks.delete(oldest);
      }
    }
  }
  /** The last record of `key`'s site that read within the normal limit, if not `key` itself (S-105). */
  quickOne(key: string): string | undefined {
    const found = this.quick.get(siteOfKey(key));
    return found === undefined || found === key
      ? undefined
      : found.slice(found.lastIndexOf(":") + 1);
  }
  /** A list stepped past the record (S-105): remembered until a read of it answers. */
  skipped(key: string): void {
    this.recovered.delete(key);
    this.steppedPast.add(key);
    trim(this.steppedPast, SLOW_READ_MAX_SKIPPED);
    this.touch(key);
  }
  /**
   * The site's records the lists stepped past that have read again since
   * (S-105), for the background pass to give new datestamps; forgotten here
   * (at most `MAX_OAI_RESTAMPS` are ever kept). `putBack` returns them when
   * the write failed; `pending` says whether any wait.
   */
  pending(site: { readonly organizationId: string; readonly siteId: string }): boolean {
    const prefix = `${site.organizationId}:${site.siteId}:`;
    for (const key of this.recovered) if (key.startsWith(prefix)) return true;
    return false;
  }
  take(site: { readonly organizationId: string; readonly siteId: string }): string[] {
    const prefix = `${site.organizationId}:${site.siteId}:`;
    const ids: string[] = [];
    for (const key of this.recovered) {
      if (!key.startsWith(prefix)) continue;
      this.recovered.delete(key);
      this.touch(key);
      ids.push(key.slice(prefix.length));
    }
    return ids;
  }
  putBack(
    site: { readonly organizationId: string; readonly siteId: string },
    ids: readonly string[],
  ): void {
    for (const id of ids) {
      const key = `${site.organizationId}:${site.siteId}:${id}`;
      // Stepped past again meanwhile: it waits for its next read instead.
      if (!this.steppedPast.has(key)) this.recovered.add(key);
      this.touch(key);
    }
    trim(this.recovered, SLOW_READ_MAX_SKIPPED);
  }

  private touch(key: string): void {
    this.touched.add(key);
    trim(this.touched, SLOW_READ_MAX_RECORDS);
  }
  /**
   * The site's records as another process left them (S-1469), in place of
   * what is remembered here, but for what changed here since.
   */
  restore(
    site: { readonly organizationId: string; readonly siteId: string },
    records: readonly SlowRecord[],
  ): void {
    const prefix = `${site.organizationId}:${site.siteId}:`;
    for (const kept of [this.marks, this.steppedPast, this.recovered]) {
      for (const key of [...kept.keys()]) {
        if (key.startsWith(prefix) && !this.touched.has(key)) kept.delete(key);
      }
    }
    // The last seen comes first, and goes in last.
    for (const r of [...records].reverse()) {
      const key = prefix + r.recordId;
      if (this.touched.has(key)) continue;
      if (r.slow) {
        this.marks.set(key, {
          strikes: r.strikes,
          at: r.seenAt,
          ...(r.struckAt === null ? {} : { struckAt: r.struckAt }),
        });
      }
      if (r.steppedPast) this.steppedPast.add(key);
      if (r.readAgain) this.recovered.add(key);
    }
  }
  /** What changed of the site's records since (S-1469), for another process; asked once. */
  changes(site: { readonly organizationId: string; readonly siteId: string }): {
    readonly records: readonly SlowRecord[];
    readonly gone: readonly string[];
    readonly now: number;
  } {
    const prefix = `${site.organizationId}:${site.siteId}:`;
    const now = this.clock();
    const records: SlowRecord[] = [];
    const gone: string[] = [];
    for (const key of [...this.touched]) {
      if (!key.startsWith(prefix)) continue;
      this.touched.delete(key);
      const recordId = key.slice(prefix.length);
      const mark = this.marks.get(key);
      const steppedPast = this.steppedPast.has(key);
      const readAgain = this.recovered.has(key);
      if (mark === undefined && !steppedPast && !readAgain) gone.push(recordId);
      else {
        records.push({
          recordId,
          slow: mark !== undefined,
          strikes: mark?.strikes ?? 0,
          struckAt: mark?.struckAt ?? null,
          seenAt: mark?.at ?? now,
          steppedPast,
          readAgain,
        });
      }
    }
    return { records, gone, now };
  }
}

/** The site part of a `slowKey`. */
/** A picture shown adjusted by its recipe (S-437), with its original's size. */
interface AdjustedPicture {
  readonly adjust: ImageAdjustment;
  readonly size: { readonly width: number; readonly height: number };
}

/**
 * A word found on an adjusted picture, moved onto the adjusted picture
 * (S-453): its box scaled from the page image it was read on to the
 * original's pixels (the recipe's), moved by the recipe, and given in the
 * adjusted picture's size (the canvas's, which the search page scales to).
 * Undefined when the word is cropped away.
 */
export function adjustedHit(
  hit: PublicWordHit,
  picture: AdjustedPicture,
  move: typeof AdjustedBoxFn,
): PublicWordHit | undefined {
  const sx = picture.size.width / hit.width;
  const sy = picture.size.height / hit.height;
  const x = hit.x * sx;
  const y = hit.y * sy;
  const moved = move(picture.adjust, picture.size, {
    x,
    y,
    width: Math.min(hit.w * sx, picture.size.width - x),
    height: Math.min(hit.h * sy, picture.size.height - y),
  });
  if (moved === undefined) return undefined;
  return {
    ...hit,
    width: moved.size.width,
    height: moved.size.height,
    x: moved.box.x,
    y: moved.box.y,
    w: moved.box.width,
    h: moved.box.height,
  };
}

function siteOfKey(key: string): string {
  return key.slice(0, Math.max(0, key.lastIndexOf(":")));
}

/** Drops a set's oldest entries past `most`. */
function trim(set: Set<string>, most: number): void {
  while (set.size > most) {
    const oldest = set.values().next().value;
    if (oldest === undefined) break;
    set.delete(oldest);
  }
}

/** The key `SlowReads` remembers a site's record under. */
export function slowKey(site: PublicSite, id: string): string {
  return `${site.organizationId}:${site.siteId}:${id}`;
}

/**
 * Files one client address may be downloading at once from the public
 * sites (T-058a; D-182 raised it from 4 to 8 once a request counted from
 * its arrival, and made it a setting).
 */
export const MAX_PUBLIC_DOWNLOADS = 8;

/** The setting for it (D-182): a whole number from 1 to `MAX_PUBLIC_DOWNLOADS_SETTING`. */
export const PUBLIC_DOWNLOADS_ENV = "OCULUS_PUBLIC_DOWNLOADS_PER_ADDRESS";
export const MAX_PUBLIC_DOWNLOADS_SETTING = 256;

/**
 * `OCULUS_PUBLIC_DOWNLOADS_PER_ADDRESS` (D-182): how many files one client
 * address may be downloading at once, for a host whose visitors share an
 * address (a reading room or a school behind one router). `undefined` when
 * unset or empty (the default applies); anything but a whole number from 1
 * to 256 throws, so the server refuses to start.
 */
export function publicDownloadsFromEnv(
  env: Readonly<Record<string, string | undefined>>,
): number | undefined {
  const value = env[PUBLIC_DOWNLOADS_ENV]?.trim() ?? "";
  if (value === "") return undefined;
  const count = /^[1-9][0-9]{0,2}$/.test(value) ? Number(value) : 0;
  if (count < 1 || count > MAX_PUBLIC_DOWNLOADS_SETTING) {
    throw new Error(
      `refusing to start: ${PUBLIC_DOWNLOADS_ENV} must be a whole number from 1 to ${String(MAX_PUBLIC_DOWNLOADS_SETTING)}.`,
    );
  }
  return count;
}

/**
 * Files being downloaded from the public sites at once, whatever their
 * address (S-101b, D-182): the per-address cap bounds one client, and
 * nothing bounded many addresses together, each within its own cap. Past it
 * a download is `503 busy` (not the visitor's doing, so not a 429) and is
 * tried again. A setting, as the per-address cap is.
 */
export const MAX_PUBLIC_DOWNLOADS_TOTAL = 64;
export const PUBLIC_DOWNLOADS_TOTAL_ENV = "OCULUS_PUBLIC_DOWNLOADS_TOTAL";
export const MAX_PUBLIC_DOWNLOADS_TOTAL_SETTING = 4096;

/**
 * `OCULUS_PUBLIC_DOWNLOADS_TOTAL` (S-101b): `undefined` when unset or empty
 * (the default applies); anything but a whole number from 1 to 4096 throws,
 * so the server refuses to start.
 */
export function publicDownloadsTotalFromEnv(
  env: Readonly<Record<string, string | undefined>>,
): number | undefined {
  const value = env[PUBLIC_DOWNLOADS_TOTAL_ENV]?.trim() ?? "";
  if (value === "") return undefined;
  const count = /^[1-9][0-9]{0,3}$/.test(value) ? Number(value) : 0;
  if (count < 1 || count > MAX_PUBLIC_DOWNLOADS_TOTAL_SETTING) {
    throw new Error(
      `refusing to start: ${PUBLIC_DOWNLOADS_TOTAL_ENV} must be a whole number from 1 to ${String(MAX_PUBLIC_DOWNLOADS_TOTAL_SETTING)}.`,
    );
  }
  return count;
}

/**
 * Given-up checks of the files folder that may still be running before no
 * new one is started (S-101b): half of Node's four file threads.
 */
export const MAX_HUNG_FILE_CHECKS = 2;

/** The key every public download is counted under, beside its address's. */
const ALL_DOWNLOADS = "all";

/**
 * The longest the files folder may take to check a stored copy before a
 * public download (S-081): past it the request is `503 busy`, so a hung
 * storage mount can't keep visitors waiting for the handler timeout.
 */
export const PUBLIC_FILE_OPEN_MS = 10_000;

/**
 * IIIF renderings one client address may be waiting for at once (T-058c3's
 * review): the public decoder runs one job with eight waiting for everyone,
 * so without a share per address one client asking for sizes that are never
 * cached could keep every other visitor at `503 busy`.
 */
export const MAX_PUBLIC_IIIF_RENDERINGS = 4;

/**
 * IIIF requests one client address may have reading the record at once
 * (S-089b2): every IIIF request reads the record's public output under the
 * public read slots, and a viewer may ask 900 times a minute, so without a
 * share one address could hold every slot and leave others at `503 busy`.
 * Past it: `429 too_many_downloads`.
 */
export const MAX_PUBLIC_IIIF_READS = 2;

/** The extension a public file is named with, by its sniffed type (anything else: `bin`). */
const EXTENSIONS: Readonly<Record<string, string>> = Object.freeze({
  "image/jpeg": "jpg",
  "image/png": "png",
  "image/gif": "gif",
  "image/webp": "webp",
  "image/tiff": "tif",
  "image/avif": "avif",
  "application/pdf": "pdf",
  "audio/mpeg": "mp3",
  "audio/wav": "wav",
  "audio/flac": "flac",
  "video/mp4": "mp4",
  "text/plain": "txt",
});

/** A public file's download name: its ID and its sniffed type's extension (never the original name). */
export function publicFileName(file: { readonly id: string; readonly mediaType: string }): string {
  const ext = Object.hasOwn(EXTENSIONS, file.mediaType) ? EXTENSIONS[file.mediaType] : undefined;
  return `${file.id}.${ext ?? "bin"}`;
}

/**
 * The text a site's watermark draws (T-158d): the site's name (read at
 * start-up), else its host. Decision (N3, 2026-12-14): the public site's
 * name rather than the organization's, which the public reader doesn't
 * read; on a shared item, the showing site's name.
 */
export function watermarkTextOf(site: {
  readonly siteName?: string;
  readonly origin: string;
}): string {
  const name = site.siteName?.trim() ?? "";
  if (name !== "") return name;
  try {
    return new URL(site.origin).host;
  } catch {
    return "";
  }
}

/**
 * Whether the public sites may send a file in this scan state: as staff
 * may read it (D-113), never pending, failed or infected.
 */
export function publicFileServed(file: PublicFile, scanLimitBytes: number | undefined): boolean {
  const state = shownScanState(
    scanLimitBytes !== undefined,
    file.scan,
    scanLimitBytes === undefined ? undefined : { bytes: file.size, scanLimit: scanLimitBytes },
  );
  return (
    state === "clean" ||
    state === "not_scanned" ||
    state === "not_yet_scanned" ||
    state === "too_large_to_scan"
  );
}

/** How long a site's logo is kept once read, for a logo watermark (T-158d2b2b2): a minute. */
const SITE_LOGO_KEPT_MS = 60_000;

/** Image sizes remembered per content (contents never change), at most this many. */
const DIMENSIONS_KEPT = 10_000;

/**
 * Manifests reading image headers from storage at once (each up to 100
 * reads of 1 MiB): past this a manifest that still needs a size is `503
 * busy`, as past the read slots. One whose sizes are all remembered reads
 * nothing and doesn't count.
 */
export const MAX_MANIFEST_SIZINGS = 2;

/** A stored copy that is missing or isn't right, met while sizing an image. */
class MissingCopy extends Error {}

/** `?page=N` (1 to 10,000) for an archival unit's contents; 1 when absent or not a page. */
/** The book view asked for (`?book=`, T-157d): a page from 1, `found`, or none. */
function bookOf(request: OculusRequest): number | "found" | undefined {
  const raw = request.query.book;
  if (raw === "found") return "found";
  if (typeof raw !== "string" || !/^[1-9][0-9]{0,4}$/.test(raw)) return undefined;
  return Math.min(Number(raw), 10_000);
}

/** The old map asked for (`?oldmap=`, T-215); "" for one that is no file's ID, which no page has. */
function oldMapOf(request: OculusRequest): string | undefined {
  const raw = request.query.oldmap;
  if (raw === undefined) return undefined;
  return typeof raw === "string" && FILE_ID.test(raw) ? raw : "";
}

function contentsPageOf(request: OculusRequest): number {
  const raw = request.query.page;
  if (typeof raw !== "string" || !/^[1-9][0-9]{0,4}$/.test(raw)) return 1;
  return Math.min(Number(raw), 10_000);
}

const FILE_ID = /^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/;

/** How long a page's picture waits for a read slot, and how many may wait at once. */
export const SLOT_WAIT_MS = 10_000;
export const MAX_SLOT_WAITERS = 128;

/**
 * The public pool's connections, counted: a read takes a slot or is refused
 * at once, so requests never queue for a connection behind slow reads. The
 * record reads and OAI-PMH (T-050c, D-105) share one, as they share the pool.
 */
export class ReadSlots {
  private running = 0;
  private readonly waiting: (() => void)[] = [];
  constructor(readonly size: number) {
    if (!Number.isInteger(size) || size < 1 || size > 100) {
      throw new RangeError("maxConcurrent must be a whole number from 1 to 100");
    }
  }
  /** Takes a slot, or false when every slot is in use. */
  take(): boolean {
    if (this.running >= this.size) return false;
    this.running += 1;
    return true;
  }
  give(): void {
    // A waiting picture gets the slot itself, so it is never free in between.
    const next = this.waiting.shift();
    if (next !== undefined) {
      next();
      return;
    }
    if (this.running > 0) this.running -= 1;
  }
  /**
   * Takes a slot, waiting up to `waitMs` for one, in turn; false when none
   * came free or `MAX_SLOT_WAITERS` already wait. For a page's pictures: a
   * browser asks for several at once, and one refused stays a broken image
   * until the page is loaded again.
   */
  async wait(waitMs = SLOT_WAIT_MS): Promise<boolean> {
    if (this.take()) return true;
    if (this.waiting.length >= MAX_SLOT_WAITERS) return false;
    return new Promise((resolve) => {
      const mine = (): void => {
        clearTimeout(timer);
        resolve(true);
      };
      const timer = setTimeout(() => {
        const at = this.waiting.indexOf(mine);
        if (at >= 0) this.waiting.splice(at, 1);
        resolve(false);
      }, waitMs);
      this.waiting.push(mine);
    });
  }
}

/**
 * A read's `timeLimitMs` and `budgetMs` (S-043b): the routes' own limit
 * (or `readPublicRecord`'s default) with at most `PUBLIC_READ_BUDGET_MS` in
 * all, or for a record known to be slow `slowReads`'s larger limit (never
 * below the routes' own) and its budget. `idleLimitMs` (S-104) is the
 * largest limit any read beside it may run under: `beside`'s larger limit
 * when the routes keep slow records (they always do), so a read waiting
 * between two statements while a known-slow record's output is worked out
 * doesn't have its connection ended by the server.
 */
export function readLimit(
  timeLimitMs: number | undefined,
  slowReads: SlowReads | undefined,
  beside: SlowReads | undefined = slowReads,
): { timeLimitMs: number; budgetMs: number; idleLimitMs: number } {
  const own = timeLimitMs ?? PUBLIC_READ_TIME_LIMIT_MS;
  const idleLimitMs = Math.max(own, beside?.limitMs ?? 0);
  if (slowReads === undefined) {
    return { timeLimitMs: own, budgetMs: Math.min(3 * own, PUBLIC_READ_BUDGET_MS), idleLimitMs };
  }
  const limit = Math.max(slowReads.limitMs, own);
  return {
    timeLimitMs: limit,
    budgetMs: Math.max(slowReads.budgetMs, Math.min(limit, PUBLIC_READ_BUDGET_MS)),
    idleLimitMs: Math.max(limit, idleLimitMs),
  };
}

/**
 * Whether a read ran out of time on its own (S-043b): a statement or a gap
 * past its limit (SQLSTATE 57014, `TimeLimitError` included), never the
 * pool's wait for a connection (nor a budget that wait used up, S-104) or a
 * connection the server ended while another read held the event loop
 * (`IdleLimitError`, S-104), which say nothing about the record.
 */
export function ownTimeout(thrown: unknown): boolean {
  return (
    isDatabaseTimeout(thrown) &&
    (thrown as { code?: unknown }).code === "57014" &&
    !(thrown instanceof TimeLimitError && !thrown.own)
  );
}

/** What is left of `budgetMs` since `started`; none left is a time limit (S-043b). */
function leftOf(budgetMs: number, started: number): number {
  const left = budgetMs - (Date.now() - started);
  if (left < 1) throw new TimeLimitError();
  return Math.floor(left);
}

/**
 * Nothing is left of a request's budget for one more scan (S-270): a time
 * limit (busy, as any other), but not the scan's own (no strike on it).
 */
class NoBudgetLeft extends TimeLimitError {
  constructor() {
    super("Nothing is left of this request's time for another read.", { own: false });
  }
}

/** The request's budget is spent: no more scans are read (S-270). */
function spentBudget(error: unknown): boolean {
  return error instanceof TimeLimitError && !error.own;
}

/** What is left of a request's reads (S-270): its budget, from when it started. */
interface RequestBudget {
  readonly budgetMs: number;
  readonly started: number;
}

/**
 * The most scans a shared item's page reads (S-270): each costs two reads
 * there (where it lives and its files; its output at home), against one
 * on its home site's page (`MAX_ITEM_SCANS`).
 */
export const MAX_SHARED_PAGE_SCANS = 20;

/** Refuses at build time a time limit `readPublicRecord` would refuse on every read. */
export function checkTimeLimit(timeLimitMs: number | undefined): void {
  if (timeLimitMs === undefined) return;
  if (
    !Number.isInteger(timeLimitMs) ||
    timeLimitMs < 1 ||
    timeLimitMs > MAX_PUBLIC_READ_TIME_LIMIT_MS
  ) {
    throw new RangeError(
      `timeLimitMs must be a whole number from 1 to ${String(MAX_PUBLIC_READ_TIME_LIMIT_MS)}`,
    );
  }
}

/** The key a client is braked by: an IPv4 address, or an IPv6 address's /64. */
export function clientKey(ip: string): string {
  if (!ip.includes(":")) return ip;
  const mapped = /^::ffff:(\d{1,3}(?:\.\d{1,3}){3})$/i.exec(ip);
  if (mapped?.[1] !== undefined) return mapped[1];
  // Expand "::" so the first four groups are the /64.
  const [head = "", tail = ""] = ip.toLowerCase().split("%")[0]?.split("::") ?? [];
  const left = head === "" ? [] : head.split(":");
  const right = tail === "" ? [] : tail.split(":");
  const groups = ip.includes("::")
    ? [...left, ...Array<string>(Math.max(0, 8 - left.length - right.length)).fill("0"), ...right]
    : left;
  return `${groups
    .slice(0, 4)
    .map((g) => g.replace(/^0+(?=.)/, ""))
    .join(":")}::/64`;
}

/** The request's origin as `URL.origin` writes it, or undefined. */
export function originOf(request: OculusRequest): string | undefined {
  try {
    const url = new URL(`${request.protocol}://${request.host}`);
    if (url.username !== "" || url.password !== "" || url.pathname !== "/") return undefined;
    return url.origin;
  } catch {
    return undefined;
  }
}

const NOT_FOUND = (): Refusal => new Refusal(404, "not_found");

/** What other sites add to an address they share: it says where a visitor came from, nothing else. */
const SHARED_LINK_TAG = /^(?:utm_[a-z_]+|gclid|gbraid|wbraid|fbclid|msclkid)$/;

/** The public read routes, for `buildServer({ routes })` beside the admin's. */
/** An API key's secret: `ok_` and 43 base64url characters (32 random bytes). */
const API_KEY_SECRET = /^ok_[A-Za-z0-9_-]{43}$/;

/**
 * The API keys the public routes accept (T-162b1, D-350), kept in memory
 * and read again from the database every `refreshMs` (a revoked key stops
 * within that). Before the first read finishes, and when no read has
 * succeeded for `5 × refreshMs` (so a revoked key can't live on while the
 * database is unreachable), no key is known and every request is counted
 * by address: a key is ignored then, never refused. One read at a time.
 * One-request mode makes no book at all (D-350). Looked up by the SHA-256
 * of the secret, compared as whole map keys (no timing difference by
 * prefix that a visitor could use).
 */
export class ApiKeyBook {
  private keys: ReadonlyMap<string, ActiveApiKey> | undefined;
  private readAt = 0;
  private reading: Promise<boolean> | undefined;
  private readonly limiters = new Map<number, SessionRateLimiter>();
  private timer: ReturnType<typeof setInterval> | undefined;

  constructor(
    private readonly options: {
      readonly db: Database;
      readonly refreshMs?: number;
      readonly limits?: Partial<Record<RateBucket, number>>;
      readonly clock?: () => number;
      readonly log?: (record: ApiLogRecord) => void;
    },
  ) {}

  /** Reads the keys now (or waits for the read under way); true when it did. */
  refresh(): Promise<boolean> {
    this.reading ??= this.read().finally(() => {
      this.reading = undefined;
    });
    return this.reading;
  }

  private now(): number {
    return (this.options.clock ?? Date.now)();
  }

  private async read(): Promise<boolean> {
    try {
      const rows = await readActiveApiKeys(this.options.db);
      this.keys = new Map(rows.map((k) => [k.keyHash, k]));
      this.readAt = this.now();
      return true;
    } catch (error) {
      this.options.log?.({
        event: "service_error",
        operation: "apiKeys",
        name: error instanceof Error ? error.constructor.name.slice(0, 40) : "unknown",
      });
      return false;
    }
  }

  /** Reads now and then every `refreshMs` (default a minute), not keeping the process alive. */
  start(): void {
    void this.refresh();
    if (this.timer !== undefined) return;
    this.timer = setInterval(() => void this.refresh(), this.options.refreshMs ?? 60_000);
    this.timer.unref();
  }

  stop(): void {
    if (this.timer !== undefined) clearInterval(this.timer);
    this.timer = undefined;
  }

  /**
   * The key a request sends for a site of `organizationId`: undefined when it
   * sends none (or before the keys were first read); a refusal (401) when it
   * sends one this book doesn't hold for that organization.
   */
  forRequest(request: OculusRequest, organizationId: string): ActiveApiKey | undefined {
    const secret = request.headers["x-oculus-api-key"];
    if (typeof secret !== "string" || secret === "") return undefined;
    if (this.keys === undefined) return undefined;
    // Not read for too long: the keys may have been revoked since.
    if (this.now() - this.readAt > 5 * (this.options.refreshMs ?? 60_000)) return undefined;
    if (!API_KEY_SECRET.test(secret)) {
      throw new Refusal(401, "invalid_key");
    }
    const key = this.keys.get(createHash("sha256").update(secret, "utf8").digest("hex"));
    if (key?.organizationId !== organizationId) throw new Refusal(401, "invalid_key");
    return key;
  }

  /** Counts one request of the key in `bucket`, at its scale of the per-address limits. */
  take(key: ActiveApiKey, bucket: RateBucket): boolean {
    const scale = Math.max(1, Math.min(10, Math.floor(key.rateScale)));
    let limiter = this.limiters.get(scale);
    if (limiter === undefined) {
      const base: Record<RateBucket, number> = { ...DEFAULT_RATE_LIMITS, ...this.options.limits };
      const scaled = Object.fromEntries(
        Object.entries(base).map(([b, n]) => [b, Math.min(1_000_000, n * scale)]),
      ) as Record<RateBucket, number>;
      limiter = new SessionRateLimiter(scaled, this.options.clock);
      this.limiters.set(scale, limiter);
    }
    return limiter.take(`key:${key.id}`, bucket);
  }
}

export function publicApiRoutes(options: PublicApiOptions): OculusRoute[] {
  const byOrigin = new Map(options.sites.map((site) => [site.origin, site]));
  const limiter =
    options.limiter ??
    new SessionRateLimiter({ ...DEFAULT_RATE_LIMITS, ...options.rateLimits }, options.clock);
  const log = options.log ?? (() => undefined);
  const slots = options.slots ?? new ReadSlots(options.maxConcurrent ?? PUBLIC_POOL_SIZE);
  checkTimeLimit(options.timeLimitMs);
  const slowReads =
    options.slowReads ?? new SlowReads(options.clock === undefined ? {} : { clock: options.clock });
  /** A shared item's home site's public origin, when it is one of this server's public sites. */
  const homeOrigin = (home: Pick<SharedHome, "organizationId" | "siteId">): string | undefined =>
    options.sites.find((s) => s.siteId === home.siteId && s.organizationId === home.organizationId)
      ?.origin;
  /** Counts a page view or download for the site's statistics (T-151): how many, never who. */
  const counted = (
    request: OculusRequest,
    site: PublicSite,
    kind: "view" | "download" | "scan",
    subject: string,
  ): void => {
    options.usage?.count(
      request,
      { organizationId: site.organizationId, siteId: site.siteId, kind, subject },
      site.origin,
    );
  };
  const files = options.files;
  const perClient = files?.downloads?.perClient ?? MAX_PUBLIC_DOWNLOADS;
  const allClients = files?.downloads?.total ?? MAX_PUBLIC_DOWNLOADS_TOTAL;
  if (!Number.isSafeInteger(allClients) || allClients < 1) {
    throw new RangeError("the total of public downloads must be a whole number, at least 1");
  }
  const hungChecks = new HungChecks(files?.downloads?.hungChecks ?? MAX_HUNG_FILE_CHECKS);
  const openMs = files?.downloads?.openMs ?? PUBLIC_FILE_OPEN_MS;
  if (!Number.isSafeInteger(openMs) || openMs < 1) {
    throw new RangeError("openMs must be a whole number of milliseconds");
  }
  const streams = new StreamCounter({
    minBytes: files?.downloads?.minBytes ?? MIN_DOWNLOAD_BYTES,
    windowMs: files?.downloads?.windowMs ?? MIN_DOWNLOAD_WINDOW_MS,
  });
  const timeLimit = options.timeLimitMs === undefined ? {} : { timeLimitMs: options.timeLimitMs };
  /**
   * The limits a record's output is read with on the file, manifest and IIIF
   * routes: as `GET /records/:id` reads it, so a record known to be slow
   * (S-043b) serves its files too instead of answering `busy` for good.
   * `timedOut` marks it when its read ran out of time here.
   */
  const outputLimits = (site: PublicSite, id: string) => {
    const key = slowKey(site, id);
    const slow = slowReads.isSlow(key);
    const limit = readLimit(options.timeLimitMs, slow ? slowReads : undefined, slowReads);
    const started = Date.now();
    return {
      limit,
      started,
      /** The record's own output read in time: no strikes, and no longer slow if within the normal limit. */
      answered: (): void => {
        const quickMs = readLimit(options.timeLimitMs, undefined).timeLimitMs;
        slowReads.answered(key, Date.now() - started <= quickMs);
      },
      timedOut: (operation: string, error: unknown): void => {
        // The files' list has its own limit: its timeout says nothing of the record's output.
        if (operation !== "readPublicRecordFiles" && ownTimeout(error)) slowReads.timedOut(key);
      },
    };
  };
  /** Each image content's size as its header tells it (null: it can't be told). */
  const dimensions = new Map<string, { width: number; height: number } | null>();
  /** Header reads under way, shared by every manifest waiting on the same content. */
  const sizing = new Map<string, Promise<{ width: number; height: number } | null>>();
  let sizings = 0;
  const maxSizings = files?.manifestSizings ?? MAX_MANIFEST_SIZINGS;
  // The sniffed type is part of the key: it picks the header reader.
  const sizeKey = (site: PublicSite, file: PublicFile): string =>
    `${site.organizationId}/${file.sha256}/${file.mediaType}`;
  const readSize = async (
    store: FileStore,
    site: PublicSite,
    file: PublicFile,
    key: string,
  ): Promise<{ width: number; height: number } | null> => {
    const head = await store.readContent(
      site.organizationId,
      file.sha256,
      file.size,
      Math.min(file.size, VIEW_HEADER_BYTES),
    );
    // A missing copy isn't remembered: it may be put right.
    if (head === undefined) throw new MissingCopy();
    const read = viewDimensions(file.mediaType, head, file.size);
    const found =
      read !== undefined &&
      Number.isInteger(read.width) &&
      Number.isInteger(read.height) &&
      read.width > 0 &&
      read.height > 0 &&
      read.width <= VIEW_LIMITS.maxSide &&
      read.height <= VIEW_LIMITS.maxSide &&
      read.width * read.height <= VIEW_LIMITS.maxPixels
        ? { width: read.width, height: read.height }
        : null;
    if (dimensions.size >= DIMENSIONS_KEPT) {
      const oldest = dimensions.keys().next().value;
      if (oldest !== undefined) dimensions.delete(oldest);
    }
    dimensions.set(key, found);
    return found;
  };
  /** A file's size: remembered, or read once however many manifests ask together. Throws `MissingCopy`. */
  const sizeOf = async (
    site: PublicSite,
    file: PublicFile,
  ): Promise<{ width: number; height: number } | undefined> => {
    if (files === undefined) return undefined;
    const key = sizeKey(site, file);
    const known = dimensions.get(key);
    if (known !== undefined) return known ?? undefined;
    let reading = sizing.get(key);
    if (reading === undefined) {
      reading = readSize(files.store, site, file, key).finally(() => sizing.delete(key));
      sizing.set(key, reading);
    }
    return (await reading) ?? undefined;
  };

  // Each site's logo as last read (T-158d2b2b2), for a logo watermark: one
  // entry a site this server serves, kept a minute, timed by the process's
  // own steady clock.
  const siteLogos = new Map<
    string,
    { readonly at: number; readonly logo: PublicSiteMedia | null }
  >();
  const siteLogoOf = async (site: PublicSite): Promise<PublicSiteMedia | null | undefined> => {
    const kept = siteLogos.get(site.siteId);
    if (kept !== undefined && performance.now() - kept.at < SITE_LOGO_KEPT_MS) return kept.logo;
    const look = await readPublicSiteLook(
      options.db,
      site.organizationId,
      site.siteId,
      readLimit(options.timeLimitMs, undefined),
    );
    if (look === undefined) return undefined;
    siteLogos.set(site.siteId, { at: performance.now(), logo: look.logo });
    return look.logo;
  };

  /**
   * The watermark a public picture of `owner`'s is drawn with on `site`
   * (T-158d, T-158d2b2b2): the site's name, or its logo when the mark is
   * the logo's and its cells are made (`logo-watermark.ts`, loaded only then).
   */
  const markOf = async (
    site: PublicSite,
    file: PublicFile,
    owner: PublicSite["organizationId"],
  ): Promise<ThumbnailMark | undefined> => {
    if (file.watermark === undefined) return undefined;
    const text = watermarkTextOf(site);
    if (file.watermark.kind !== "logo" || files === undefined) {
      return { text, mark: file.watermark };
    }
    const { pictureMarkOf } = await import("./logo-watermark.js");
    return pictureMarkOf({
      store: files.store,
      text,
      mark: file.watermark,
      organizationId: site.organizationId,
      owner,
      logo: () => siteLogoOf(site),
      scanLimitBytes: files.scanLimitBytes,
    });
  };

  /**
   * A picture's capped public copy (T-158c): the whole adjusted picture at
   * the file's largest public side, a JPEG the background job makes from
   * the decoder and keeps beside the thumbnails (by content, recipe and
   * cap). `"made"` when it is there (its bytes with `read`), else
   * `undefined`, and a note left for the job (best effort; never a decode
   * here), unless an earlier attempt said it can't be made (for good, or
   * for a while).
   */
  const cappedCopy = async (
    organizationId: PublicSite["organizationId"],
    file: PublicFile,
    read: boolean,
    /** The watermark (T-158d2, `markOf`): the site's name or its logo. */
    mark: ThumbnailMark | undefined,
  ): Promise<Uint8Array | "made" | undefined> => {
    if (
      files === undefined ||
      file.largestSide === undefined ||
      !THUMBNAIL_TYPES.has(file.mediaType) ||
      file.size > MAX_THUMBNAIL_SOURCE_BYTES
    ) {
      return undefined;
    }
    const size = cappedCopySize(file.largestSide);
    // A watermark is drawn on the copy too (T-158d2).
    const key = await thumbnailAdjustKeyOf(file.adjust, mark);
    const store = files.store;
    if (!read && store.hasThumbnail !== undefined) {
      const there = await store
        .hasThumbnail(organizationId, file.sha256, size, key)
        .catch(() => false);
      if (there) return "made";
    }
    const cached = await store
      .readThumbnail(organizationId, file.sha256, size, key)
      .catch(() => undefined);
    if (cached instanceof Uint8Array) return read ? cached : "made";
    if (cached !== "none") options.pages?.pictureMissed?.();
    const waiting =
      cached === "none" ||
      (cached !== undefined && Date.now() - cached.timedOutAt < THUMBNAIL_RETRY_MS);
    if (!waiting) {
      await store
        .wantThumbnail(organizationId, file.sha256, size, {
          mediaType: file.mediaType,
          bytes: file.size,
          adjust: file.adjust,
          mark,
        })
        .catch(() => undefined);
    }
    return undefined;
  };

  /** `imageServiceOf` for one of an item's scans: one that fails leaves the others, and the page isn't kept. */
  const scanImageOf = (
    site: PublicSite,
    id: string,
    file: PublicFile,
  ): Promise<PublicImageService | undefined> =>
    imageServiceOf(site, id, file).catch(() => {
      options.pages?.pictureMissed?.();
      return undefined;
    });

  /**
   * A file's image service as the item page shows it (T-058d, D-163): what
   * its info.json says, or undefined when it has none (not an image, past
   * the decoders' limits, or no Image API). Read through the same service
   * call as info.json, so the page never offers a picture the route refuses.
   */
  const imageServiceOf = async (
    site: PublicSite,
    id: string,
    file: PublicFile,
  ): Promise<PublicImageService | undefined> => {
    if (files?.iiif === undefined || !THUMBNAIL_TYPES.has(file.mediaType)) return undefined;
    const service = `/records/${id}/files/${file.id}/iiif`;
    const where = await files.iiif.where?.().catch(() => undefined);
    // Made in process (a shared host): the page shows the original file
    // itself, so its size is the original's, never the adjusted one's (a
    // turned picture would be drawn stretched), and the page draws it
    // adjusted (`drawn`, S-437b4). Elsewhere the image service shows it
    // adjusted (S-437b2, D-430).
    const adjust =
      where === "in-process" && file.largestSide === undefined ? undefined : file.adjust;
    // Under a largest public side (T-158b, D-432) the original is never
    // shown publicly: where pictures are shown directly, the picture is the
    // capped copy (T-158c), already adjusted, served at the file's own
    // address, and none until it is made.
    const capped = where === "in-process" && file.largestSide !== undefined;
    if (
      capped &&
      (await cappedCopy(
        site.organizationId,
        file,
        false,
        await markOf(site, file, site.organizationId),
      )) === undefined
    ) {
      return undefined;
    }
    const info = await iiifInformation(
      files.store,
      {
        organizationId: site.organizationId,
        sha256: file.sha256,
        size: file.size,
        mediaType: file.mediaType,
        ...(adjust === undefined ? {} : { adjust }),
        ...(file.largestSide === undefined ? {} : { largestSide: file.largestSide }),
      },
      `${site.origin}${service}`,
    );
    if (!info.ok) {
      if (info.problem === "missing_copy" || info.problem === "busy") {
        options.pages?.pictureMissed?.();
      }
      return undefined;
    }
    const tile = info.value.tiles[0];
    if (tile === undefined) return undefined;
    // Loaded only for a picture with a recipe shown directly (never at start-up).
    // Shown directly with a recipe or a watermark (S-437b4, T-158d2b): the
    // page draws it (loaded only then, never at start-up).
    const draws =
      where === "in-process" &&
      !capped &&
      (file.adjust !== undefined || file.watermark !== undefined);
    const math = draws ? await import("@oculus/core/image-adjustments") : undefined;
    const drawn = math?.adjustedDrawing(file.adjust ?? math.NO_IMAGE_ADJUSTMENT, {
      width: info.value.width,
      height: info.value.height,
    });
    let marked: PublicImageService["marked"];
    const pictureMark =
      drawn !== undefined ? await markOf(site, file, site.organizationId) : undefined;
    if (drawn !== undefined && pictureMark !== undefined) {
      const { markLayout, watermarkPaths } = await import("@oculus/core/watermark");
      const layout = markLayout(pictureMark.text, pictureMark.mark, drawn, pictureMark.logo?.cells);
      if (layout !== undefined) {
        const [vx = 0, vy = 0] = drawn.viewBox.split(" ").map(Number);
        marked = { ...watermarkPaths(layout, vx, vy), opacity: layout.opacity };
      }
    }
    return {
      service,
      width: info.value.width,
      height: info.value.height,
      tileWidth: tile.width,
      scaleFactors: [...tile.scaleFactors],
      sizes: info.value.sizes.map((z) => ({ width: z.width, height: z.height })),
      ...(where === "in-process" ? { direct: true } : {}),
      ...(drawn === undefined ? {} : { drawn }),
      ...(marked === undefined ? {} : { marked }),
    };
  };

  /** A database fault, logged by class only, as the record read does. */
  const fault = (operation: string, error: unknown): Refusal => {
    if (isDatabaseTimeout(error)) {
      log({ event: "service_error", operation, name: "timeout" });
      return new Refusal(503, "busy");
    }
    log({
      event: "service_error",
      operation,
      name: error instanceof Error ? error.constructor.name.slice(0, 40) : "unknown",
    });
    return new Refusal(503, "unavailable");
  };

  /** The site a request's public host maps to, braked per client; else the unknown path's 404. */
  const siteFor = (request: OculusRequest, bucket: "public" | "iiif" = "public"): PublicSite => {
    const origin = originOf(request);
    const site = origin === undefined ? undefined : byOrigin.get(origin);
    if (site === undefined) throw NOT_FOUND();
    // An API key (T-162b1, D-350): counted per key, at its own scale; a
    // key the book doesn't hold for this site's organization is 401, after
    // counting it by address (bad keys never escape the address's brake).
    let key: ActiveApiKey | undefined;
    try {
      key = options.apiKeys?.forRequest(request, site.organizationId);
    } catch (refusal) {
      if (!limiter.take(clientKey(request.ip), bucket)) throw new Refusal(429, "rate_limited");
      throw refusal;
    }
    if (key !== undefined) {
      if (!options.apiKeys?.take(key, bucket)) throw new Refusal(429, "rate_limited");
      return site;
    }
    if (!limiter.take(clientKey(request.ip), bucket)) {
      throw new Refusal(429, "rate_limited");
    }
    return site;
  };

  /**
   * The canvases of a record's manifest (T-058b) from its served files: the
   * pictures a browser decodes, each at its size (read from its header, only
   * a few at once), painted with the image service's whole picture where it
   * has a recipe or a cap. Shared by the manifest and its search (T-157b).
   * Throws `NOT_FOUND` when no picture can be shown.
   */
  const manifestPictures = async (
    site: PublicSite,
    id: string,
    listed: readonly PublicFile[],
  ): Promise<{ images: ManifestImage[]; adjusted: ReadonlyMap<string, AdjustedPicture> }> => {
    const pictures = listed.filter((file) => MANIFEST_IMAGE_TYPES.has(file.mediaType));
    if (pictures.length === 0) throw NOT_FOUND();
    // Reading headers from storage is the costly part and an anonymous
    // visitor can ask for it: only a few manifests do it at once.
    const reads = pictures.some((file) => !dimensions.has(sizeKey(site, file)));
    if (reads && sizings >= maxSizings) throw new Refusal(503, "busy");
    const images: ManifestImage[] = [];
    // Pictures painted adjusted by their recipe (S-437), with the
    // original's size, for the search's boxes (S-453).
    const adjusted = new Map<string, AdjustedPicture>();
    if (reads) sizings += 1;
    try {
      for (const file of pictures) {
        if (images.length >= MAX_MANIFEST_CANVASES) break;
        const size = await sizeOf(site, file);
        if (size === undefined) continue;
        // A picture with a recipe or under a largest public side (S-437b4,
        // T-158b): painted with the image service's whole picture, at its
        // size (adjusted, capped), never the original. Where pictures are
        // shown directly there is no such service: a recipe leaves the
        // original as it is; a cap paints the capped copy once it is made
        // (T-158c), and leaves the picture out until then.
        if (file.adjust !== undefined || file.largestSide !== undefined) {
          const service = await imageServiceOf(site, id, file);
          if (service !== undefined && service.direct !== true) {
            // Only here is the canvas the adjusted picture; shown directly,
            // a canvas is the original as stored, and so are its words.
            if (file.adjust !== undefined) adjusted.set(file.id, { adjust: file.adjust, size });
            images.push({
              id: file.id,
              url: `${site.origin}${service.service}/full/max/0/default.jpg`,
              mediaType: "image/jpeg",
              width: service.width,
              height: service.height,
              service: `${site.origin}${service.service}`,
            });
            continue;
          }
          if (file.largestSide !== undefined) {
            // Shown directly: the capped copy, at the file's address, once made (T-158c).
            if (service?.direct === true) {
              images.push({
                id: file.id,
                url: `${site.origin}/records/${id}/files/${file.id}`,
                mediaType: "image/jpeg",
                width: service.width,
                height: service.height,
              });
            }
            continue;
          }
        }
        images.push({
          id: file.id,
          url: `${site.origin}/records/${id}/files/${file.id}`,
          mediaType: file.mediaType,
          ...size,
        });
      }
    } catch (error) {
      // The stored copy is missing or isn't right, or storage failed: a
      // fault, not the visitor's, and never a manifest with pages missing.
      log({
        event: "service_error",
        operation: "publicManifest",
        name:
          error instanceof MissingCopy
            ? "missing_copy"
            : error instanceof Error
              ? error.constructor.name.slice(0, 40)
              : "unknown",
      });
      throw new Refusal(503, "unavailable");
    } finally {
      if (reads) sizings -= 1;
    }
    return { images, adjusted };
  };

  /** The files the public may have of a record public on the site (its output already read). */
  const servedFiles = async (
    where: {
      readonly organizationId: PublicSite["organizationId"];
      readonly siteId: PublicSite["siteId"];
    },
    id: string,
  ): Promise<readonly PublicFile[]> => {
    if (files === undefined || !isRecordId(id)) return [];
    const listed = await readPublicRecordFiles(
      options.db,
      where.organizationId,
      where.siteId,
      id,
      timeLimit,
    );
    return listed.filter((f) => publicFileServed(f, files.scanLimitBytes));
  };

  /**
   * A scan's read limits within a request (S-270): the scan's own
   * (`outputLimits`: the larger limit once it was slow, S-043b), cut to
   * what is left of the request's budget; `NoBudgetLeft` when nothing is
   * left, so the caller stops reading scans.
   */
  const scanLimits = (site: PublicSite, scanId: string, request: RequestBudget) => {
    const own = outputLimits(site, scanId);
    const left = Math.floor(request.budgetMs - (Date.now() - request.started));
    if (left < 1) throw new NoBudgetLeft();
    return {
      ...own,
      limit: {
        timeLimitMs: Math.min(own.limit.timeLimitMs, left),
        budgetMs: Math.min(own.limit.budgetMs, left),
        idleLimitMs: own.limit.idleLimitMs,
      },
    };
  };

  /**
   * An item's published scans and the files the public may have of each, in
   * the order its page shows them (S-182), for its manifest (T-215). The staff
   * connection only lists candidates; each is read as its own page is (its
   * deed, restriction and rights too, S-177). One that can't be read is a
   * fault, never a manifest with pages missing.
   */
  const scansOf = async (
    site: PublicSite,
    id: RecordId,
    request: RequestBudget,
  ): Promise<{ readonly id: string; readonly listed: readonly PublicFile[] }[]> => {
    if (options.staffDb === undefined) return [];
    const found: { readonly id: string; readonly listed: readonly PublicFile[] }[] = [];
    let pictures = 0;
    for (const scanId of await listScanCandidates(
      options.staffDb,
      site.organizationId,
      site.siteId,
      id,
    )) {
      if (pictures >= MAX_MANIFEST_CANVASES) break;
      const scanRead = scanLimits(site, scanId, request);
      let scan: Awaited<ReturnType<typeof readPublicRecord>>;
      try {
        scan = await readPublicRecord(options.db, site.organizationId, site.siteId, scanId, {
          baseUrl: `${site.origin}/records/`,
          ...scanRead.limit,
        });
      } catch (error) {
        scanRead.timedOut("readPublicRecord", error);
        throw error;
      }
      scanRead.answered();
      if (!scan.ok) continue;
      const listed = await servedFiles(site, scanId);
      pictures += listed.filter((file) => MANIFEST_IMAGE_TYPES.has(file.mediaType)).length;
      found.push({ id: scanId, listed });
    }
    return found;
  };

  /**
   * A scan's files when it represents an item shared into `site` (S-190,
   * D-314), as its home site serves them; `undefined` otherwise. Beyond the
   * database's rule (`shared_scan_home`: published, the share accepted, the
   * item published at home), the scan's public output must read on its home
   * site, as its home host asks before sending a file (the publish check:
   * an unsigned deed or an access restriction in force, rights, the
   * mapping), and, with `item`, the shared item's own output must read here
   * (`readSharedPublicRecord`, the same check its page passes). The page
   * has just read the item, so it leaves `item` out.
   */
  const sharedScanFiles = async (
    site: PublicSite,
    id: string,
    check: { readonly item: boolean },
    /** The request's budget (S-270): the reads stay inside what is left of it. */
    request: RequestBudget,
  ): Promise<Awaited<ReturnType<typeof readSharedScanFiles>>> => {
    if (files === undefined || !isRecordId(id)) return undefined;
    // The scan's own limit (a slow one gets the larger one next time,
    // S-043b), within what is left of the request's budget (S-270).
    const scanRead = scanLimits(site, id, request);
    const found = await readSharedScanFiles(options.db, site.organizationId, site.siteId, id, {
      timeLimitMs: scanRead.limit.timeLimitMs,
    });
    if (found === undefined) return undefined;
    let atHome: Awaited<ReturnType<typeof readPublicRecord>>;
    try {
      atHome = await readPublicRecord(
        options.db,
        found.home.organizationId,
        found.home.siteId,
        id,
        { baseUrl: `${site.origin}/records/`, ...scanLimits(site, id, request).limit },
      );
    } catch (error) {
      scanRead.timedOut("readPublicRecord", error);
      throw error;
    }
    scanRead.answered();
    if (!atHome.ok) return undefined;
    if (check.item) {
      const left = scanLimits(site, found.home.itemId, request).limit;
      const item = await readSharedPublicRecord(
        options.db,
        site.organizationId,
        site.siteId,
        found.home.itemId,
        {
          baseUrlFor: () => `${site.origin}/records/`,
          timeLimitMs: left.timeLimitMs,
          budgetMs: left.budgetMs,
          idleLimitMs: left.idleLimitMs,
        },
      );
      if (!item.ok) return undefined;
    }
    return {
      home: found.home,
      files: found.files.filter((f) => publicFileServed(f, files.scanLimitBytes)),
    };
  };

  /** A file request's site, record and file IDs, checked; the unknown path's 404 otherwise. */
  const fileRequest = (
    request: OculusRequest,
    bucket: "public" | "iiif" = "public",
  ): { readonly site: PublicSite; readonly id: RecordId; readonly fileId: string } => {
    const site = siteFor(request, bucket);
    if (files === undefined) throw NOT_FOUND();
    const id = request.params.id ?? "";
    const fileId = request.params.fileId ?? "";
    if (!isRecordId(id) || !FILE_ID.test(fileId)) throw NOT_FOUND();
    return { site, id, fileId };
  };

  /**
   * A file the public may have on `site`: the one check the download route
   * and the IIIF routes share (S-089a). The record's public output reads
   * first (the site's own, else an item shared into it, T-041f/T-058e, read
   * for its home site by its rules), then the file must be listed and
   * served by the scan rules. `owner` is whose stored copy it is and
   * `origin` the host its URLs are named under (a shared item's home site's,
   * when that is one of this server's). The unknown path's 404 otherwise.
   */
  const publicFile = async (
    site: PublicSite,
    id: RecordId,
    fileId: string,
  ): Promise<{
    readonly file: PublicFile;
    readonly owner: PublicSite["organizationId"];
    readonly origin: string;
  }> => {
    if (!slots.take()) throw new Refusal(503, "busy");
    let file: PublicFile | undefined;
    let owner = site.organizationId;
    let origin = site.origin;
    let operation = "readPublicRecord";
    const limits = outputLimits(site, id);
    try {
      const result = await readPublicRecord(options.db, site.organizationId, site.siteId, id, {
        baseUrl: `${site.origin}/records/`,
        ...limits.limit,
      });
      if (result.ok) {
        limits.answered();
        operation = "readPublicRecordFiles";
        file = (await servedFiles(site, id)).find((f) => f.id === fileId);
      } else {
        // An item shared into the site: its home site's files, by its rules.
        operation = "readSharedPublicRecord";
        const shared = await readSharedPublicRecord(
          options.db,
          site.organizationId,
          site.siteId,
          id,
          {
            baseUrlFor: (home) => `${homeOrigin(home) ?? site.origin}/records/`,
            timeLimitMs: limits.limit.timeLimitMs,
            budgetMs: leftOf(limits.limit.budgetMs, limits.started),
            idleLimitMs: limits.limit.idleLimitMs,
          },
        );
        if (shared.ok) {
          operation = "readPublicRecordFiles";
          owner = shared.value.home.organizationId;
          origin = homeOrigin(shared.value.home) ?? site.origin;
          file = (await servedFiles(shared.value.home, id)).find((f) => f.id === fileId);
        } else {
          // A scan of an item shared into the site (S-190, D-314): its home
          // site's files, while the item's share and both records' public
          // state hold.
          operation = "readSharedScanFiles";
          const scan = await sharedScanFiles(
            site,
            id,
            { item: true },
            { budgetMs: limits.limit.budgetMs, started: limits.started },
          );
          if (scan !== undefined) {
            owner = scan.home.organizationId;
            // Named under this host, as the item page names them.
            origin = site.origin;
            file = scan.files.find((f) => f.id === fileId);
          }
        }
      }
    } catch (error) {
      limits.timedOut(operation, error);
      throw fault(operation, error);
    } finally {
      slots.give();
    }
    if (file === undefined) throw NOT_FOUND();
    return { file, owner, origin };
  };

  /**
   * `publicFile` for whoever asks (T-172c, D-658): as anyone first; a file
   * no one else may have, for a signed-in visitor, as that visitor
   * (`membersOnly`: then nothing may keep a copy of the answer, and it
   * isn't counted). Everyone else gets the same 404.
   */
  const askedFile = async (
    request: OculusRequest,
    site: PublicSite,
    id: RecordId,
    fileId: string,
  ): Promise<Awaited<ReturnType<typeof publicFile>> & { readonly membersOnly: boolean }> => {
    try {
      return { ...(await publicFile(site, id, fileId)), membersOnly: false };
    } catch (error) {
      const token = request.cookies[OCULUS_COOKIES.visitorSession];
      if (token === undefined || !(error instanceof Refusal) || error.statusCode !== 404) {
        throw error;
      }
      const found = await asVisitor(token, () => publicFile(site, id, fileId));
      return { ...found, membersOnly: true };
    }
  };

  /** A IIIF answer's refusal as the reply: the spec's 400/501, a 404 for no image service. */
  const iiifRefusal = (
    result: Exclude<IiifResult<unknown>, { ok: true }>,
    reply: OculusReply,
  ): unknown => {
    switch (result.problem) {
      case "bad_request":
        reply.status(result.status);
        return { error: result.code };
      case "busy":
        // Why a piece wasn't made, when the decoder said (S-3820): the
        // Problems list only ever counted it.
        if (result.renderCode !== undefined) {
          log({ event: "service_error", operation: "iiif", name: `busy:${result.renderCode}` });
        }
        throw new Refusal(503, "busy");
      case "missing_copy":
        log({ event: "service_error", operation: "iiif", name: "missing_copy" });
        throw new Refusal(503, "unavailable");
      default:
        // Not an image, past the decoders' limits, or one the decoder refuses.
        // A decoder's refusal is logged with its reason (S-308): the visitor
        // still gets the 404, the install's log says why.
        if (result.problem === "unrenderable") {
          log({
            event: "service_error",
            operation: "iiif",
            name: `unrenderable:${result.renderCode ?? "unknown"}`,
          });
        }
        throw NOT_FOUND();
    }
  };

  const iiif = files?.iiif;
  const iiifPerClient = files?.downloads?.iiifPerClient ?? MAX_PUBLIC_IIIF_RENDERINGS;
  /** Renderings being waited for, by client address (no stream: only `count` and `hold`). */
  const renderings = new StreamCounter({ minBytes: 1, windowMs: MIN_DOWNLOAD_WINDOW_MS });
  const iiifReadsPerClient = files?.downloads?.iiifReadsPerClient ?? MAX_PUBLIC_IIIF_READS;
  /** IIIF requests reading the record, by client address (S-089b2). */
  const iiifReads = new StreamCounter({ minBytes: 1, windowMs: MIN_DOWNLOAD_WINDOW_MS });
  /** `publicFile` for the IIIF routes: an address holds at most its share of the read slots. */
  const iiifFile = async (
    request: OculusRequest,
    site: PublicSite,
    id: RecordId,
    fileId: string,
  ): ReturnType<typeof askedFile> => {
    const client = `client:${clientKey(request.ip)}`;
    if (iiifReads.count(client) >= iiifReadsPerClient) {
      throw new Refusal(429, "too_many_downloads");
    }
    const release = iiifReads.hold([client]);
    try {
      return await askedFile(request, site, id, fileId);
    } finally {
      release();
    }
  };
  /**
   * Whether this server offers visitors an image service at all (S-172,
   * D-251): not where images are made in Oculus's own process, which makes
   * no zoom regions for visitors (T-111f) and, since S-191, no whole image
   * either. There the service's addresses answer 404 as for a file with
   * none, so an outside IIIF viewer isn't offered tiles that all fail; the
   * item page shows the original file (S-185), and the manifest paints its
   * canvases with the files themselves.
   */
  const imageServiceHere = async (): Promise<boolean> =>
    (await iiif?.where?.().catch(() => undefined)) !== "in-process";
  const iiifRoutes: OculusRoute[] =
    files === undefined || iiif === undefined
      ? []
      : [
          {
            // The image service's base URI: to its information (level 1).
            method: "GET",
            path: "/records/:id/files/:fileId/iiif",
            imageService: true,
            handler: async (request, reply) => {
              const { site, id, fileId } = fileRequest(request, "iiif");
              if (!(await imageServiceHere())) throw NOT_FOUND();
              const { file } = await iiifFile(request, site, id, fileId);
              reply.status(303);
              reply.header("location", `/records/${id}/files/${file.id}/iiif/info.json`);
              return { location: `/records/${id}/files/${file.id}/iiif/info.json` };
            },
          },
          {
            method: "GET",
            path: "/records/:id/files/:fileId/iiif/info.json",
            imageService: true,
            handler: async (request, reply) => {
              const { site, id, fileId } = fileRequest(request, "iiif");
              if (!(await imageServiceHere())) throw NOT_FOUND();
              const { file, owner, origin, membersOnly } = await iiifFile(
                request,
                site,
                id,
                fileId,
              );
              const info = await iiifInformation(
                files.store,
                {
                  organizationId: owner,
                  sha256: file.sha256,
                  size: file.size,
                  mediaType: file.mediaType,
                  ...(file.adjust === undefined ? {} : { adjust: file.adjust }),
                  // A largest public side (T-158b, D-432): the image service caps it.
                  ...(file.largestSide === undefined ? {} : { largestSide: file.largestSide }),
                },
                `${origin}/records/${id}/files/${file.id}/iiif`,
              );
              if (!info.ok) return iiifRefusal(info, reply);
              // For this visitor only (T-172c): plain JSON, kept by no one, for this site's page.
              if (membersOnly) return info.value;
              return iiifInfoReply(info.value as unknown as Readonly<Record<string, unknown>>);
            },
          },
          {
            method: "GET",
            path: "/records/:id/files/:fileId/iiif/:region/:size/:rotation/:image",
            imageService: true,
            handler: async (request, reply) => {
              const image = request.params.image ?? "";
              const dot = image.lastIndexOf(".");
              const quality = dot < 0 ? image : image.slice(0, dot);
              const format = dot < 0 ? "" : image.slice(dot + 1);
              // Counted from here until the rendering is made (or refused).
              // If the client goes (or the handler's time is up) while its
              // job still waits, the job leaves the decoder's queue
              // (S-089b2); one already decoding runs to its end, and stays
              // this address's until it has.
              const { site, id, fileId } = fileRequest(request, "iiif");
              if (!(await imageServiceHere())) throw NOT_FOUND();
              const client = `client:${clientKey(request.ip)}`;
              if (renderings.count(client) >= iiifPerClient) {
                throw new Refusal(429, "too_many_downloads");
              }
              const release = renderings.hold([client]);
              try {
                const { file, owner, membersOnly } = await iiifFile(request, site, id, fileId);
                const mark = await markOf(site, file, owner);
                const answer = await iiifImage(
                  files.store,
                  iiif,
                  {
                    organizationId: owner,
                    sha256: file.sha256,
                    size: file.size,
                    mediaType: file.mediaType,
                    ...(file.adjust === undefined ? {} : { adjust: file.adjust }),
                    // A largest public side (T-158b, D-432): the image service caps it.
                    ...(file.largestSide === undefined ? {} : { largestSide: file.largestSide }),
                    // A watermark (T-158d): the site's name or logo, on every rendering.
                    ...(mark === undefined
                      ? {}
                      : {
                          watermark: {
                            text: mark.text,
                            mark: mark.mark,
                            ...(mark.logo === undefined ? {} : { logo: mark.logo.cells }),
                          },
                        }),
                  },
                  {
                    region: request.params.region ?? "",
                    size: request.params.size ?? "",
                    rotation: request.params.rotation ?? "",
                    quality,
                    format,
                  },
                  request.signal,
                );
                if (!answer.ok) return iiifRefusal(answer, reply);
                // For this visitor only (T-172c): kept by no one, for this site's page.
                if (membersOnly) {
                  return fileReply({
                    body: answer.value.jpeg,
                    size: answer.value.jpeg.byteLength,
                    mediaType: "image/jpeg",
                    fileName: "image",
                    disposition: "inline",
                  });
                }
                return iiifImageReply(answer.value.jpeg);
              } finally {
                release();
              }
            },
          },
        ];

  // One public EAD export at a time per process (T-059b): each reads up to
  // MAX_PUBLIC_FINDING_AID_UNITS records, so they never take every slot.
  const eadSlots = new ReadSlots(1);

  const staffDb = options.staffDb;
  const eadRoutes: OculusRoute[] =
    staffDb === undefined
      ? []
      : [
          {
            // A finding aid's "Download EAD" (T-059b, D-107, D-120): the archival
            // unit and the published units below it, only what this site shows
            // (readPublicFindingAid, through the public reader). `?version=ead3`
            // for EAD3; EAD 2002 otherwise. Everything a visitor could tell apart
            // answers 404 as an unknown record does; a download, never rendered.
            method: "GET",
            path: "/records/:id/ead",
            handler: async (request) => {
              const origin = originOf(request);
              const site = origin === undefined ? undefined : byOrigin.get(origin);
              if (site === undefined) throw NOT_FOUND();
              if (!limiter.take(clientKey(request.ip), "ead")) {
                throw new Refusal(429, "rate_limited");
              }
              const id = request.params.id ?? "";
              if (!isRecordId(id)) throw NOT_FOUND();
              const asked = request.query.version;
              if (asked !== undefined && asked !== "ead2002" && asked !== "ead3") throw NOT_FOUND();
              const version = asked ?? "ead2002";
              if (!eadSlots.take()) throw new Refusal(503, "busy");
              if (!slots.take()) {
                eadSlots.give();
                throw new Refusal(503, "busy");
              }
              let xml: string | undefined;
              let timedOut: boolean;
              try {
                const read = await readPublicFindingAid(
                  options.db,
                  site.organizationId,
                  site.siteId,
                  id,
                  {
                    staffDb,
                    baseUrl: `${site.origin}/records/`,
                    ...(options.timeLimitMs === undefined
                      ? {}
                      : { timeLimitMs: options.timeLimitMs }),
                  },
                );
                timedOut = !read.ok && read.issues.some((i) => i.code === "timeout");
                const generatedAt = new Date(options.clock?.() ?? Date.now()).toISOString();
                // Written while the slots are still held, so they bound this work too.
                const written = read.ok
                  ? writeEad(
                      // The organization's EAD settings and how the file was made (S-071b).
                      withEadSettings(read.value.findingAid, read.value.settings, generatedAt),
                      { version, generatedAt },
                    )
                  : undefined;
                if (
                  written?.ok === true &&
                  Buffer.byteLength(written.value.xml, "utf8") <= MAX_EAD_EXPORT_BYTES
                ) {
                  xml = written.value.xml;
                }
              } catch (error) {
                if (isDatabaseTimeout(error)) {
                  log({
                    event: "service_error",
                    operation: "readPublicFindingAid",
                    name: "timeout",
                  });
                  throw new Refusal(503, "busy");
                }
                log({
                  event: "service_error",
                  operation: "readPublicFindingAid",
                  name: error instanceof Error ? error.constructor.name.slice(0, 40) : "unknown",
                });
                throw new Refusal(503, "unavailable");
              } finally {
                slots.give();
                eadSlots.give();
              }
              if (timedOut) throw new Refusal(503, "busy");
              if (xml === undefined) throw NOT_FOUND();
              const bytes = new TextEncoder().encode(xml);
              return fileReply({
                body: bytes,
                size: bytes.byteLength,
                mediaType: "application/xml",
                fileName: `${id}-${version}.xml`,
                disposition: "attachment",
              });
            },
          },
        ];

  // A collection's MARC record (T-135a, D-291): the archival unit alone, as
  // its public finding aid reads it (readPublicFindingAid, top unit only,
  // through the public reader), `?format=marcxml` (default) or `mrc`. Shares
  // the EAD download's brake and slot; everything else answers 404 as an
  // unknown record does. A download, never rendered.
  if (staffDb !== undefined) {
    eadRoutes.push({
      method: "GET",
      path: "/records/:id/marc",
      handler: async (request) => {
        const origin = originOf(request);
        const site = origin === undefined ? undefined : byOrigin.get(origin);
        if (site === undefined) throw NOT_FOUND();
        if (!limiter.take(clientKey(request.ip), "ead")) {
          throw new Refusal(429, "rate_limited");
        }
        const id = request.params.id ?? "";
        if (!isRecordId(id)) throw NOT_FOUND();
        const asked = request.query.format;
        if (asked !== undefined && asked !== "marcxml" && asked !== "mrc") throw NOT_FOUND();
        const format: MarcFileFormat = asked ?? "marcxml";
        if (!eadSlots.take()) throw new Refusal(503, "busy");
        if (!slots.take()) {
          eadSlots.give();
          throw new Refusal(503, "busy");
        }
        let file: { bytes: Uint8Array; mediaType: string; extension: string } | undefined;
        let timedOut: boolean;
        try {
          const read = await readPublicFindingAid(
            options.db,
            site.organizationId,
            site.siteId,
            id,
            {
              staffDb,
              baseUrl: `${site.origin}/records/`,
              topOnly: true,
              ...(options.timeLimitMs === undefined ? {} : { timeLimitMs: options.timeLimitMs }),
            },
          );
          timedOut = !read.ok && read.issues.some((i) => i.code === "timeout");
          const generatedAt = new Date(options.clock?.() ?? Date.now()).toISOString();
          const agencyCode = read.ok ? read.value.settings.agencyCode : undefined;
          // Loaded here, not at start-up (S-188b).
          const marc = await import("@oculus/core/marc");
          const made = read.ok
            ? marc.marcFromFindingAid(read.value.findingAid, {
                audience: "public",
                recordId: id,
                generatedAt,
                findingAidUrl: `${site.origin}/records/${id}`,
                ...(agencyCode === undefined ? {} : { agencyCode }),
              })
            : undefined;
          const written = made?.ok === true ? marc.writeMarc(made.value.record, format) : undefined;
          if (written?.ok === true) file = written.value;
        } catch (error) {
          log({
            event: "service_error",
            operation: "readPublicFindingAid",
            name: isDatabaseTimeout(error)
              ? "timeout"
              : error instanceof Error
                ? error.constructor.name.slice(0, 40)
                : "unknown",
          });
          throw new Refusal(503, isDatabaseTimeout(error) ? "busy" : "unavailable");
        } finally {
          slots.give();
          eadSlots.give();
        }
        if (timedOut) throw new Refusal(503, "busy");
        if (file === undefined) throw NOT_FOUND();
        return fileReply({
          body: file.bytes,
          size: file.bytes.byteLength,
          mediaType: file.mediaType,
          fileName: `${id}-marc.${file.extension}`,
          disposition: "attachment",
        });
      },
    });
  }

  // A collection's finding aid as a printable PDF (T-152b, D-358): the
  // archival unit and the published units below it, only what this site
  // shows (readPublicFindingAid, through the public reader, as the EAD
  // download), drawn by findingAidPdf with nothing internal. Shares the EAD
  // download's brake and slot; everything else answers 404 as an unknown
  // record does. Kept by the running server until the collection changes:
  // keyed by a hash of what was read and the day, so any change, or the
  // next day, makes a new one (one-request mode makes it each time). A
  // download, never rendered.
  if (staffDb !== undefined) {
    const made = new FindingAidPdfCache();
    // Kept on disk too, so one-request mode (no memory between requests) and
    // a restart don't draw a large collection again (S-353, D-480).
    // Loaded on the first download, not at start-up (the one-request start-up
    // budget): pdf-cache.ts is a dynamic import.
    let diskCache: DiskPdfCache | undefined;
    const openDisk = async (): Promise<DiskPdfCache | undefined> => {
      if (options.pdfCacheDir === undefined) return undefined;
      if (diskCache === undefined) {
        const { DiskPdfCache: Disk } = await import("./pdf-cache.js");
        diskCache = new Disk(options.pdfCacheDir);
      }
      return diskCache;
    };
    eadRoutes.push({
      method: "GET",
      path: "/records/:id/finding-aid.pdf",
      handler: async (request) => {
        const origin = originOf(request);
        const site = origin === undefined ? undefined : byOrigin.get(origin);
        if (site === undefined) throw NOT_FOUND();
        if (!limiter.take(clientKey(request.ip), "ead")) {
          throw new Refusal(429, "rate_limited");
        }
        const id = request.params.id ?? "";
        if (!isRecordId(id)) throw NOT_FOUND();
        // What a shared link picks up on the way (Facebook's `fbclid`) changes nothing.
        if (Object.keys(request.query).some((name) => !SHARED_LINK_TAG.test(name))) {
          throw NOT_FOUND();
        }
        if (!eadSlots.take()) throw new Refusal(503, "busy");
        if (!slots.take()) {
          eadSlots.give();
          throw new Refusal(503, "busy");
        }
        let pdf: Uint8Array | undefined;
        let timedOut: boolean;
        try {
          const read = await readPublicFindingAid(
            options.db,
            site.organizationId,
            site.siteId,
            id,
            {
              staffDb,
              baseUrl: `${site.origin}/records/`,
              ...(options.timeLimitMs === undefined ? {} : { timeLimitMs: options.timeLimitMs }),
            },
          );
          timedOut = !read.ok && read.issues.some((i) => i.code === "timeout");
          // Drawn while the slots are still held, so they bound this work too.
          if (read.ok && !read.value.findingAid.archdesc.internal) {
            const now = new Date(options.clock?.() ?? Date.now());
            const key = createHash("sha256")
              .update(
                `${site.siteId} ${id} ${now.toISOString().slice(0, 10)} ${JSON.stringify(site.siteName ?? "")} `,
              )
              .update(JSON.stringify(read.value.findingAid))
              .digest("hex");
            pdf = made.get(key);
            const onDisk = pdf === undefined ? await openDisk() : undefined;
            if (pdf === undefined && onDisk !== undefined) {
              pdf = await onDisk.get(key);
              if (pdf !== undefined) made.set(key, pdf);
            }
            if (pdf === undefined) {
              pdf = (
                await findingAidPdf({
                  findingAid: read.value.findingAid,
                  audience: "public",
                  madeAt: now,
                  ...(site.siteName === undefined ? {} : { holder: site.siteName }),
                })
              ).pdf;
              // As the EAD download: nothing past its byte limit (D-358 bounds it well below).
              if (pdf.byteLength > MAX_EAD_EXPORT_BYTES) pdf = undefined;
              else {
                made.set(key, pdf);
                await (await openDisk())?.set(key, pdf);
              }
            }
          }
        } catch (error) {
          log({
            event: "service_error",
            operation: "readPublicFindingAid",
            name: isDatabaseTimeout(error)
              ? "timeout"
              : error instanceof Error
                ? error.constructor.name.slice(0, 40)
                : "unknown",
          });
          throw new Refusal(503, isDatabaseTimeout(error) ? "busy" : "unavailable");
        } finally {
          slots.give();
          eadSlots.give();
        }
        if (timedOut) throw new Refusal(503, "busy");
        if (pdf === undefined) throw NOT_FOUND();
        return fileReply({
          body: pdf,
          size: pdf.byteLength,
          mediaType: "application/pdf",
          fileName: `${id}-finding-aid.pdf`,
          disposition: "attachment",
        });
      },
    });
  }

  // A published person, family or organization as EAC-CPF (T-136c2, D-328),
  // beside the finding aid's EAD: `?version=2` (default) or `1`. Only what
  // the agent's public output holds (readPublicAgent, through the public
  // reader), related agents named only when public on this site. Shares the
  // EAD download's brake and slot; everything else answers 404 as an
  // unknown record does. A download, never rendered.
  if (staffDb !== undefined) {
    eadRoutes.push({
      method: "GET",
      path: "/records/:id/eac-cpf",
      handler: async (request) => {
        const origin = originOf(request);
        const site = origin === undefined ? undefined : byOrigin.get(origin);
        if (site === undefined) throw NOT_FOUND();
        if (!limiter.take(clientKey(request.ip), "ead")) {
          throw new Refusal(429, "rate_limited");
        }
        const id = request.params.id ?? "";
        if (!isRecordId(id)) throw NOT_FOUND();
        const version = request.query.version ?? "2";
        if (version !== "1" && version !== "2") throw NOT_FOUND();
        if (!eadSlots.take()) throw new Refusal(503, "busy");
        if (!slots.take()) {
          eadSlots.give();
          throw new Refusal(503, "busy");
        }
        let xml: string | undefined;
        try {
          const agent = await readPublicAgent(options.db, site.organizationId, site.siteId, id, {
            baseUrl: `${site.origin}/records/`,
            ...(options.timeLimitMs === undefined ? {} : { timeLimitMs: options.timeLimitMs }),
          });
          if (agent !== undefined) {
            // The organization's name as its EAD settings give it (S-071b), read
            // on the staff connection (the public reader has no right to it).
            const settings = await staffDb.transaction(async (q) => {
              await q.execute(
                sql`SELECT pg_catalog.set_config('statement_timeout', ${String(options.timeLimitMs ?? 5_000)}, true)`,
              );
              return readEadSettings(q, site.organizationId);
            });
            const model = agentToEacCpf(agent, agent.template, {
              publicOnly: true,
              titleOf: (other) => agent.related.get(other),
              functions: agent.functions,
            });
            xml = writeEacCpf(model, {
              version,
              agencyName: settings?.settings.agencyName ?? "Oculus",
              now: new Date(options.clock?.() ?? Date.now()).toISOString(),
              ...(agent.partial
                ? {
                    note: "Some relationships to other people, families and organizations, or some functions, are left out.",
                  }
                : {}),
            });
          }
        } catch (error) {
          log({
            event: "service_error",
            operation: "readPublicAgent",
            name: isDatabaseTimeout(error)
              ? "timeout"
              : error instanceof Error
                ? error.constructor.name.slice(0, 40)
                : "unknown",
          });
          throw new Refusal(503, isDatabaseTimeout(error) ? "busy" : "unavailable");
        } finally {
          slots.give();
          eadSlots.give();
        }
        if (xml === undefined) throw NOT_FOUND();
        const bytes = new TextEncoder().encode(xml);
        return fileReply({
          body: bytes,
          size: bytes.byteLength,
          mediaType: "application/xml",
          fileName: `agent-${id}-eac-cpf${version === "1" ? "-1" : ""}.xml`,
          disposition: "attachment",
        });
      },
    });
  }

  // A published record as MODS 3.8 (T-160a, D-483): `GET /records/:id/mods`,
  // written from the same public Dublin Core values the record's page and OAI-PMH
  // record are written from (readPublicRecord, the public reader), so it holds
  // nothing a site keeps staff-only. Shares the EAD download's brake and slot;
  // everything else answers 404 as an unknown record does. A download, never rendered.
  eadRoutes.push({
    method: "GET",
    path: "/records/:id/mods",
    handler: async (request) => {
      const origin = originOf(request);
      const site = origin === undefined ? undefined : byOrigin.get(origin);
      if (site === undefined) throw NOT_FOUND();
      if (!limiter.take(clientKey(request.ip), "ead")) {
        throw new Refusal(429, "rate_limited");
      }
      const id = request.params.id ?? "";
      if (!isRecordId(id)) throw NOT_FOUND();
      if (!eadSlots.take()) throw new Refusal(503, "busy");
      if (!slots.take()) {
        eadSlots.give();
        throw new Refusal(503, "busy");
      }
      let xml: string | undefined;
      try {
        const read = await readPublicRecord(options.db, site.organizationId, site.siteId, id, {
          baseUrl: `${site.origin}/records/`,
          ...(options.timeLimitMs === undefined ? {} : { timeLimitMs: options.timeLimitMs }),
        });
        if (read.ok) {
          const mods = await import("@oculus/core/mods");
          const made = mods.modsFromDublinCore(read.value.dublinCore, {
            url: `${site.origin}/records/${id}`,
          });
          if (made.ok) xml = made.value;
        }
      } catch (error) {
        log({
          event: "service_error",
          operation: "readPublicRecord",
          name: isDatabaseTimeout(error)
            ? "timeout"
            : error instanceof Error
              ? error.constructor.name.slice(0, 40)
              : "unknown",
        });
        throw new Refusal(503, isDatabaseTimeout(error) ? "busy" : "unavailable");
      } finally {
        slots.give();
        eadSlots.give();
      }
      if (xml === undefined) throw NOT_FOUND();
      const bytes = new TextEncoder().encode(xml);
      return fileReply({
        body: bytes,
        size: bytes.byteLength,
        mediaType: "application/xml",
        fileName: `record-${id}-mods.xml`,
        disposition: "attachment",
      });
    },
  });

  /**
   * A route whose "not here" (404) is the site's page-not-found page when the
   * request asks for a page (D-133, D-147), byte for byte the same as an
   * unknown path's; data requests keep the JSON 404.
   */
  /**
   * One published file (T-058a, D-131): full size as a download, or, for
   * `play` (T-141e1, D-523), a recording of `PLAY_TYPES` inline with byte
   * ranges for the item page's player. The same checks and counts either way.
   */
  /**
   * The relationship labels of a public output's links (T-155b3b, D-524),
   * read through the public reader's 0573 for the keys the output names
   * only: each as the term, the value's place and the label read from the
   * record holding the link. A key the organization lacks, or a read that
   * fails, leaves the value without a label (the page still shows it).
   */
  const relationLabelsOf = async (
    site: PublicSite,
    named: readonly PublicLinkRelation[] | undefined,
    limit: { readonly timeLimitMs?: number },
  ): Promise<{ term: string; index: number; label: string }[]> => {
    if (named === undefined || named.length === 0) return [];
    try {
      const labels = await readPublicRelationLabels(
        options.db,
        site.organizationId,
        named.map((r) => r.relation),
        limit,
      );
      return named.flatMap((r) => {
        const found = labels.get(r.relation);
        return found === undefined ? [] : [{ term: r.term, index: r.index, label: found.label }];
      });
    } catch (error) {
      log({
        event: "service_error",
        operation: "readPublicRelationLabels",
        name: error instanceof Error ? error.constructor.name.slice(0, 40) : "unknown",
      });
      return [];
    }
  };

  /** Whether anyone at all may read the record on the site now (T-172c). */
  const readAsAnyone = async (
    site: PublicSite,
    id: RecordId,
    limit: ReturnType<typeof readLimit>,
  ): Promise<boolean> => {
    if (!slots.take()) return false;
    try {
      const read = await asAnyone(() =>
        readPublicRecord(options.db, site.organizationId, site.siteId, id, {
          baseUrl: `${site.origin}/records/`,
          ...limit,
        }),
      );
      return read.ok;
    } catch {
      return false;
    } finally {
      slots.give();
    }
  };

  const servePublicFile = async (
    request: OculusRequest,
    use: "download" | "play",
  ): Promise<unknown> => {
    const { site, id, fileId } = fileRequest(request);
    // Played inline only for a recording a browser plays (T-141e1, D-523), by sniffed type.
    const play = use === "play";
    if (files === undefined) throw NOT_FOUND();
    const client = `client:${clientKey(request.ip)}`;
    if (streams.count(client) >= perClient) throw new Refusal(429, "too_many_downloads");
    // Every address together (S-101b): busy, and tried again.
    if (streams.count(ALL_DOWNLOADS) >= allClients) throw new Refusal(503, "busy");
    // Counted from here, before any waiting, until the reply is over
    // (the server calls `ended`), so requests arriving together can't
    // all pass the checks above, and a small file a slow client leaves
    // in the server's buffers still counts while its connection is open.
    const release = streams.hold([client, ALL_DOWNLOADS]);
    // Freed too if the request ends while this handler still waits
    // (S-081), but only once what it was waiting for has settled
    // (S-101b): a client that leaves and comes back can't have more
    // lookups running than its cap.
    const lookedUp = releaseWhenAbandoned(request.signal, release);
    let stillChecking: Promise<unknown> | undefined;
    try {
      let found: Awaited<ReturnType<typeof askedFile>>;
      let open: Awaited<ReturnType<FileStore["openContent"]>>;
      try {
        found = await askedFile(request, site, id, fileId);
        // The client has gone meanwhile: nothing more is started for it
        // (the answer goes nowhere).
        if (request.signal.aborted) throw new Refusal(503, "busy");
        // While earlier checks hang, no new one starts (S-101b): each
        // would hold another of Node's few file threads.
        if (!hungChecks.free) {
          log({ event: "service_error", operation: "publicFile", name: "checks_hung" });
          throw new Refusal(503, "busy");
        }
      } catch (error) {
        lookedUp();
        throw error;
      }
      const { file, owner, membersOnly } = found;
      if (play && !PLAY_TYPES.has(file.mediaType)) {
        lookedUp();
        throw NOT_FOUND();
      }
      // Under a largest public side (T-158b, D-432) the original stays
      // staff-only: the download is the capped copy (T-158c), and there
      // is none until the background job has made it.
      if (file.largestSide !== undefined && file.mediaType.startsWith("image/")) {
        if (play) {
          lookedUp();
          throw NOT_FOUND();
        }
        let copy: Awaited<ReturnType<typeof cappedCopy>>;
        try {
          copy = await cappedCopy(owner, file, true, await markOf(site, file, owner));
        } finally {
          lookedUp();
        }
        if (!(copy instanceof Uint8Array)) throw NOT_FOUND();
        if (!membersOnly) counted(request, site, "download", id);
        return fileReply({
          body: copy,
          size: copy.byteLength,
          mediaType: "image/jpeg",
          fileName: publicFileName({ id: file.id, mediaType: "image/jpeg" }),
          disposition: "attachment",
          ended: release,
        });
      }
      const checking = files.store.openContent(owner, file.sha256, file.size);
      // Settled when the check itself is, not when the wait is given up.
      checking.then(lookedUp, lookedUp);
      try {
        // Within a time limit (S-081): a storage mount that has stopped
        // answering is busy, not a handler left waiting.
        open = await within(checking, openMs);
      } catch (error) {
        const late = error instanceof WaitTimeout;
        if (late) {
          hungChecks.gaveUp(checking);
          // Its count is kept until the check comes back, as its file
          // thread is (S-101b).
          stillChecking = checking;
        }
        log({
          event: "service_error",
          operation: "publicFile",
          // The class name only, as `fault` logs it: never the message (a path).
          name: late
            ? "timeout"
            : error instanceof Error
              ? error.constructor.name.slice(0, 40)
              : "unknown",
        });
        throw new Refusal(503, late ? "busy" : "unavailable");
      }
      if (open === undefined) {
        // The stored copy is missing or isn't right: a fault, not the visitor's.
        log({ event: "service_error", operation: "publicFile", name: "missing_copy" });
        throw new Refusal(503, "unavailable");
      }
      // No longer than a file of its size can take at the minimum rate (S-081).
      const deadlineMs = streams.deadlineMs(file.size);
      const opener = open;
      // A download (not a recording played on its page) counted (T-151).
      if (!play && !membersOnly) counted(request, site, "download", id);
      return fileReply({
        // Kept to the minimum rate; the count is `release`'s.
        body: streams.wrap([], () => opener()),
        size: file.size,
        mediaType: file.mediaType,
        fileName: publicFileName(file),
        disposition: play ? "inline" : "attachment",
        ended: release,
        ...(deadlineMs === undefined ? {} : { deadlineMs }),
        // One byte range of a played recording (T-141a's D-356 rules:
        // one range, at most MAX_RANGE_REPLY_BYTES, 206 or 416), kept to
        // the same minimum rate.
        ...(play
          ? {
              ranges: {
                range: request.headers.range,
                ifRange: request.headers["if-range"],
                openSlice: (slice: ByteSlice) => streams.wrap([], () => opener(slice))(),
              },
            }
          : {}),
      });
    } catch (error) {
      if (stillChecking === undefined) release();
      else stillChecking.then(release, release);
      throw error;
    }
  };

  /**
   * Reads the whole answer as the visitor signed in on this site (T-172c,
   * D-658), when one asks: the record and everything its page draws from
   * it. Nothing read inside is kept for anyone else.
   */
  const asAsked =
    (handler: (request: OculusRequest) => Promise<unknown>) =>
    (request: OculusRequest): Promise<unknown> =>
      asVisitor(request.cookies[OCULUS_COOKIES.visitorSession], () => handler(request));

  /** Where the page or exhibit a printed code names is for visitors now (T-207r); undefined for any other. */
  const pageOfCode = async (site: PublicSite, id: string): Promise<string | undefined> => {
    if (!slots.take()) throw new Refusal(503, "busy");
    try {
      const limit = options.timeLimitMs === undefined ? {} : { timeLimitMs: options.timeLimitMs };
      const pages = await readPublicPageAddresses(
        options.db,
        site.organizationId,
        site.siteId,
        [id],
        limit,
      );
      const address =
        pages[id] ??
        // An exhibit's own code follows its main page, whichever that is.
        (await readPublicExhibit(options.db, site.organizationId, site.siteId, id, limit))?.cover
          .address;
      return address !== undefined && isSitePageAddress(address) ? address : undefined;
    } catch (error) {
      throw fault("pageOfCode", error);
    } finally {
      slots.give();
    }
  };

  const pageOr404 =
    (handler: (request: OculusRequest, reply: OculusReply) => Promise<unknown>) =>
    async (request: OculusRequest, reply: OculusReply): Promise<unknown> => {
      try {
        return await handler(request, reply);
      } catch (error) {
        const pages = options.pages;
        if (
          pages !== undefined &&
          error instanceof Refusal &&
          error.statusCode === 404 &&
          wantsPage(request.headers.accept)
        ) {
          const origin = originOf(request);
          const site = origin === undefined ? undefined : byOrigin.get(origin);
          const page = site === undefined ? undefined : await pages.notFound(site);
          if (page !== undefined) return page;
        }
        throw error;
      }
    };

  return [
    ...iiifRoutes,
    ...eadRoutes,
    {
      // The short, permanent address a label's QR code holds (T-166, D-498):
      // to the record's page, which answers 404 for anything not public
      // (D-133), so the redirect says nothing of whether a record exists.
      method: "GET",
      path: "/r/:id",
      // An exhibit's or a page's code (T-207r) goes to where it is now; one that
      // isn't published goes where an unknown one does.
      handler: pageOr404(async (request, reply) => {
        const site = siteFor(request);
        const id = request.params.id ?? "";
        if (!isRecordId(id)) throw NOT_FOUND();
        const location = (await pageOfCode(site, id)) ?? `/records/${id}`;
        // Counted as a label scan for the site's statistics (T-166): how many, never who.
        counted(request, site, "scan", id);
        // 302, not 301: the address a record's page lives at may change; this one doesn't.
        reply.status(302);
        reply.header("location", location);
        return { location };
      }),
    },
    {
      // The install's portal (T-161, D-489): on the portal site's host only,
      // the published records of the sites organizations put in it, each
      // read through the public reader for its own site, linking there and
      // naming its organization and site. Candidates come from the public
      // search index on the staff connection (D-095), as a site's search.
      method: "GET",
      path: "/portal.json",
      handler: async (request) => {
        const site = siteFor(request);
        const staffDb = options.staffDb;
        if (options.portalSiteId === undefined || site.siteId !== options.portalSiteId) {
          throw NOT_FOUND();
        }
        if (staffDb === undefined) throw NOT_FOUND();
        const { portalQuery, readPortal } = await import("./public-portal.js");
        const asked = portalQuery(request.query.q, request.query.page);
        if (asked === undefined) throw NOT_FOUND();
        if (!slots.take()) throw new Refusal(503, "busy");
        try {
          const found = await readPortal(
            { reader: options.db, staffDb, sites: options.sites, ...timeLimit },
            asked.q,
            asked.page,
          );
          return { q: asked.q, page: asked.page, results: found.results, more: found.more };
        } catch (error) {
          if (error instanceof Refusal) throw error;
          throw fault("searchPortal", error);
        } finally {
          slots.give();
        }
      },
    },
    {
      method: "GET",
      path: "/records/:id",
      handler: pageOr404(
        asAsked(async (request) => {
          // Not a public host (the admin's or an unlisted one): an unknown path.
          const site = siteFor(request);
          const id = request.params.id ?? "";
          if (!isRecordId(id)) throw NOT_FOUND();
          if (!slots.take()) throw new Refusal(503, "busy");
          let result: Awaited<ReturnType<typeof readPublicRecord>>;
          let shared: Awaited<ReturnType<typeof readSharedPublicRecord>> | undefined;
          let listed: readonly PublicFile[] | undefined;
          let operation = "readPublicRecord";
          // A record whose read ran out of time before gets the larger limit (S-043b).
          const key = slowKey(site, id);
          const slow = slowReads.isSlow(key);
          const limit = readLimit(options.timeLimitMs, slow ? slowReads : undefined, slowReads);
          // Both reads below share one budget, so the request ends inside the server's reply time.
          const started = Date.now();
          const quickMs = readLimit(options.timeLimitMs, undefined).timeLimitMs;
          let filesMs = 0;
          try {
            result = await readPublicRecord(options.db, site.organizationId, site.siteId, id, {
              baseUrl: `${site.origin}/records/`,
              ...limit,
            });
            // A digital asset's files (T-058a), only once its output reads.
            if (result.ok && files !== undefined) {
              operation = "readPublicRecordFiles";
              const listing = Date.now();
              listed = await servedFiles(site, id);
              filesMs += Date.now() - listing;
            }
            if (!result.ok) {
              // Not the site's own: maybe an item shared into it (T-041f).
              operation = "readSharedPublicRecord";
              shared = await readSharedPublicRecord(
                options.db,
                site.organizationId,
                site.siteId,
                id,
                {
                  baseUrlFor: (home) => `${homeOrigin(home) ?? site.origin}/records/`,
                  timeLimitMs: limit.timeLimitMs,
                  budgetMs: leftOf(limit.budgetMs, started),
                  idleLimitMs: limit.idleLimitMs,
                },
              );
              // A shared item's files, as its home site serves them (T-058e).
              if (shared.ok && files !== undefined) {
                operation = "readPublicRecordFiles";
                const listing = Date.now();
                listed = await servedFiles(shared.value.home, id);
                filesMs += Date.now() - listing;
              }
            }
            // The output's own time: the files' list isn't the record's slowness.
            // (A shared item's or an unknown ID's answer vouches for nothing, S-105.)
            slowReads.answered(key, Date.now() - started - filesMs <= quickMs, result.ok);
          } catch (error) {
            // A time limit that ran out (S-037) is busy, as when every slot is
            // taken, and the record is read with the larger limit next time
            // (S-043b; not when it was the files' list that ran out, which has
            // its own limit); anything else is unavailable (`fault` logs both).
            if (
              isDatabaseTimeout(error) &&
              operation !== "readPublicRecordFiles" &&
              ownTimeout(error)
            ) {
              slowReads.timedOut(key);
            }
            throw fault(operation, error);
          } finally {
            slots.give();
          }
          // `?format=json` (S-204's "JSON-LD and Dublin Core" link): the
          // record's public JSON, as for a request that doesn't ask for a page.
          const asJson = request.query.format === "json";
          const pages = wantsPage(request.headers.accept) && !asJson ? options.pages : undefined;
          const tab = itemTabOf(request.query.tab);
          const book = bookOf(request);
          const oldMap = oldMapOf(request);
          if (result.ok) {
            const out = result.value;
            // Other people's descriptions of it (T-174, D-661), by their own
            // read: never part of the record's output, and one that can't be
            // read leaves the record's page as it is.
            let communityRecords: readonly PublicCommunityRecord[] = [];
            try {
              communityRecords = await readPublicCommunityRecords(
                options.db,
                site.organizationId,
                site.siteId,
                id,
                limit,
              );
            } catch (error) {
              log({
                event: "service_error",
                operation: "readPublicCommunityRecords",
                name: error instanceof Error ? error.constructor.name.slice(0, 40) : "unknown",
              });
            }
            if (pages !== undefined) {
              // Only for this visitor's groups (T-172c)? Whether anyone else
              // may read it, asked as anyone; one that can't be asked is
              // taken as theirs only, which offers less, never more.
              const membersOnly =
                request.cookies[OCULUS_COOKIES.visitorSession] !== undefined &&
                !(await readAsAnyone(site, id, limit));
              // The first images' services (T-058d), for the picture and its zoom.
              const shownFiles = [];
              // Pictures with a recipe (S-437): words aren't marked on them yet (S-453).
              const adjustedIds = new Set<string>();
              let images = 0;
              for (const f of listed ?? []) {
                let image: PublicImageService | undefined;
                if (images < MAX_PAGE_IMAGES) {
                  try {
                    image = await imageServiceOf(site, id, f);
                  } catch (error) {
                    // Unreadable now: the page still lists it to download.
                    log({
                      event: "service_error",
                      operation: "iiifInformation",
                      name:
                        error instanceof Error ? error.constructor.name.slice(0, 40) : "unknown",
                    });
                    image = undefined;
                  }
                  if (image !== undefined) images++;
                }
                if (f.adjust !== undefined) adjustedIds.add(f.id);
                shownFiles.push({
                  id: f.id,
                  url: `${site.origin}/records/${id}/files/${f.id}`,
                  size: f.size,
                  mediaType: f.mediaType,
                  ...(image === undefined ? {} : { image }),
                });
              }
              // The item's own scans (S-182, T-119): an object's or unit's page
              // shows its published scans' pictures and files. The staff
              // connection only lists candidates; each scan's files are read
              // through the public reader, which answers none for a scan that
              // isn't public on this site. And a scan's page names its item.
              let partOf: PublicItemView["partOf"];
              // A read slot for the scans' reads (S-412), as the record's own
              // read held one: none free, the page shows the record without them.
              const scanSlot = staffDb !== undefined && slots.take();
              if (staffDb !== undefined && scanSlot) {
                try {
                  const scanIds = await listScanCandidates(
                    staffDb,
                    site.organizationId,
                    site.siteId,
                    id,
                  );
                  for (const scanId of scanIds) {
                    // The page's pictures are all found (S-412): no more reads.
                    if (images >= MAX_PAGE_IMAGES) break;
                    // S-177: the scan's own output first, as every other path
                    // does (publicImages, publicFile, sharedScanFiles): the
                    // files' reader checks only that it is published on the
                    // site, not its deed, restriction or rights, so a held
                    // scan's files, sizes and picture would otherwise show.
                    // Each scan by its own limit within what is left of the
                    // request's budget, and one that fails leaves the others
                    // (S-270); nothing left of the budget ends the list.
                    let scanFiles: readonly PublicFile[];
                    try {
                      const scanRead = scanLimits(site, scanId, {
                        budgetMs: limit.budgetMs,
                        started,
                      });
                      let scan: Awaited<ReturnType<typeof readPublicRecord>>;
                      try {
                        scan = await readPublicRecord(
                          options.db,
                          site.organizationId,
                          site.siteId,
                          scanId,
                          { baseUrl: `${site.origin}/records/`, ...scanRead.limit },
                        );
                      } catch (error) {
                        scanRead.timedOut("readPublicRecord", error);
                        throw error;
                      }
                      scanRead.answered();
                      if (!scan.ok) continue;
                      scanFiles = await servedFiles(site, scanId);
                    } catch (error) {
                      if (spentBudget(error)) break;
                      log({
                        event: "service_error",
                        operation: "itemScan",
                        name:
                          error instanceof Error ? error.constructor.name.slice(0, 40) : "unknown",
                      });
                      continue;
                    }
                    for (const f of scanFiles) {
                      let image: PublicImageService | undefined;
                      if (images < MAX_PAGE_IMAGES) {
                        image = await scanImageOf(site, scanId, f);
                        if (image !== undefined) images++;
                      }
                      if (f.adjust !== undefined) adjustedIds.add(f.id);
                      shownFiles.push({
                        id: f.id,
                        url: `${site.origin}/records/${scanId}/files/${f.id}`,
                        size: f.size,
                        mediaType: f.mediaType,
                        ...(image === undefined ? {} : { image }),
                      });
                    }
                  }
                  const itemId = await representedCandidate(
                    staffDb,
                    site.organizationId,
                    site.siteId,
                    id,
                  );
                  if (itemId !== undefined) {
                    // Within what is left of the request's budget (S-412).
                    const item = await readPublicRecord(
                      options.db,
                      site.organizationId,
                      site.siteId,
                      itemId,
                      {
                        baseUrl: `${site.origin}/records/`,
                        ...scanLimits(site, itemId, { budgetMs: limit.budgetMs, started }).limit,
                      },
                    );
                    if (item.ok) {
                      partOf = {
                        url: `${site.origin}/records/${itemId}`,
                        title: item.value.dublinCore.title?.[0] ?? "Untitled",
                      };
                    }
                  }
                } catch (error) {
                  // The page still shows the record itself.
                  log({
                    event: "service_error",
                    operation: "itemScans",
                    name: error instanceof Error ? error.constructor.name.slice(0, 40) : "unknown",
                  });
                } finally {
                  slots.give();
                }
              }
              // The text of its pages staff published (T-117e, D-402), of the
              // files the page shows: read through the public reader, by the
              // record each file belongs to (itself, or one of its scans).
              const pageTexts: PublicPageText[] = [];
              const shownIds = new Set(shownFiles.map((f) => f.id));
              // Each file's record is in the address this code just made for it
              // (`<origin>/records/<record>/files/<file>`).
              const owners = [
                ...new Set(
                  shownFiles.map((f) => /\/records\/([^/]+)\/files\//.exec(f.url)?.[1] ?? ""),
                ),
              ].filter((r) => isRecordId(r));
              try {
                let left = MAX_ITEM_PAGE_TEXT;
                for (const owner of owners) {
                  if (left < 1 || pageTexts.length >= MAX_ITEM_TEXT_PAGES) break;
                  for (const t of await readPublicPageTexts(
                    options.db,
                    site.organizationId,
                    site.siteId,
                    owner,
                    { maxChars: left, timeLimitMs: limit.timeLimitMs },
                  )) {
                    if (!shownIds.has(t.fileId) || pageTexts.length >= MAX_ITEM_TEXT_PAGES)
                      continue;
                    pageTexts.push(t);
                    left -= t.text.length;
                  }
                }
              } catch (error) {
                // The page still shows the record and its files.
                log({
                  event: "service_error",
                  operation: "readPublicPageTexts",
                  name: error instanceof Error ? error.constructor.name.slice(0, 40) : "unknown",
                });
              }
              // `?q=` (T-157c): where those words are on the shown pictures,
              // from the boxes OCR kept (T-157a), by the same read as the IIIF
              // search; only asked when the page has text to look in.
              const askedWords =
                typeof request.query.q === "string"
                  ? request.query.q.slice(0, MAX_CONTENT_SEARCH_QUERY).trim()
                  : "";
              let wordHits: PublicItemView["wordHits"];
              if (askedWords !== "" && pageTexts.length > 0) {
                try {
                  const { readPublicWordHits } = await import("@oculus/db/on-demand");
                  const pictured = new Set(
                    shownFiles.filter((f) => f.image !== undefined).map((f) => f.id),
                  );
                  // The pictures marked: shown, and not adjusted. The rest never
                  // use up the read's hits (S-618).
                  const marked = [...pictured].filter((file) => !adjustedIds.has(file));
                  const read: PublicWordHit[] = [];
                  for (const owner of owners) {
                    read.push(
                      ...(await readPublicWordHits(
                        options.db,
                        site.organizationId,
                        site.siteId,
                        owner,
                        askedWords,
                        {
                          files: marked,
                          maxHits: MAX_ITEM_WORD_HITS,
                          timeLimitMs: limit.timeLimitMs,
                        },
                      )),
                    );
                  }
                  const hits = sharedHits(read, MAX_ITEM_WORD_HITS).map((hit) => ({
                    fileId: hit.fileId,
                    box: [
                      hit.x / hit.width,
                      hit.y / hit.height,
                      hit.w / hit.width,
                      hit.h / hit.height,
                    ] as const,
                    word: hit.word,
                  }));
                  wordHits = { query: askedWords, hits };
                } catch (error) {
                  // The page still shows the record, its files and its text.
                  log({
                    event: "service_error",
                    operation: "readPublicWordHits",
                    name: error instanceof Error ? error.constructor.name.slice(0, 40) : "unknown",
                  });
                }
              }
              // No picture to show: "Available to view in person" when a
              // published asset standing for it is hidden (T-132c, D-404),
              // that asset's own public output read first (a held scan is
              // never hinted at).
              let inPerson = false;
              if (!shownFiles.some((f) => f.image !== undefined)) {
                try {
                  const assetId = await readPublicHiddenAsset(
                    options.db,
                    site.organizationId,
                    site.siteId,
                    id,
                    limit,
                  );
                  inPerson =
                    assetId !== undefined &&
                    (assetId === id ||
                      (
                        await readPublicRecord(
                          options.db,
                          site.organizationId,
                          site.siteId,
                          assetId,
                          {
                            baseUrl: `${site.origin}/records/`,
                            ...limit,
                          },
                        )
                      ).ok);
                } catch (error) {
                  // The page still shows the record itself.
                  log({
                    event: "service_error",
                    operation: "itemInPerson",
                    name: error instanceof Error ? error.constructor.name.slice(0, 40) : "unknown",
                  });
                }
              }
              // Its links' relationship labels (T-155b3b), only for the
              // relations its public output names; none when they can't be read.
              const relations = await relationLabelsOf(site, out.relations, limit);
              const shown = await pages.item(site, {
                id: out.id,
                recordId: id,
                contentsPage: contentsPageOf(request),
                ...(request.query.view === "list" ? { contentsView: "list" as const } : {}),
                dublinCore: out.dublinCore,
                ...(out.translations === undefined ? {} : { translations: out.translations }),
                files: shownFiles,
                ...(tab === undefined ? {} : { tab }),
                ...(book === undefined ? {} : { book }),
                ...(oldMap === undefined ? {} : { oldMap }),
                ...(partOf === undefined ? {} : { partOf }),
                ...(pageTexts.length === 0 ? {} : { pageTexts }),
                ...(wordHits === undefined ? {} : { wordHits }),
                ...(inPerson ? { inPerson } : {}),
                ...(out.bookPlace === undefined ? {} : { bookPlace: out.bookPlace }),
                ...(out.placeHistory === undefined ? {} : { placeHistory: out.placeHistory }),
                ...([out.jsonLd["@type"]].flat().includes("dcterms:Location")
                  ? { placeJsonLd: out.jsonLd }
                  : {}),
                ...(relations.length === 0 ? {} : { relations }),
                ...(out.culturalLabels === undefined ? {} : { culturalLabels: out.culturalLabels }),
                ...(communityRecords.length === 0 ? {} : { communityRecords }),
                ...(membersOnly ? { membersOnly: true as const } : {}),
              });
              if (shown !== undefined) {
                // A page shown to a visitor: counted (T-151), never who. One
                // its protocols keep from everyone else isn't (T-172c).
                if (!membersOnly && shown.status === 200) counted(request, site, "view", id);
                return shown;
              }
            }
            return {
              id: out.id,
              dublinCore: out.dublinCore,
              jsonLd: out.jsonLd,
              // Beside the record's own description, never inside it (T-174).
              ...(communityRecords.length === 0 ? {} : { communityRecords }),
              // Only a digital asset has files (0076 answers none for the rest).
              ...(listed === undefined || listed.length === 0
                ? {}
                : {
                    files: listed.map((f) => ({
                      id: f.id,
                      url: `${site.origin}/records/${id}/files/${f.id}`,
                      size: f.size,
                      mediaType: f.mediaType,
                    })),
                  }),
            };
          }
          if (shared?.ok === true) {
            const out = shared.value.output;
            const home = shared.value.home;
            // Its files' URLs are its home site's when that is one of ours (one identity, D-111).
            const base = homeOrigin(home) ?? site.origin;
            if (pages !== undefined) {
              const shownFiles: PublicItemView["files"][number][] = (listed ?? []).map((f) => ({
                id: f.id,
                url: `${base}/records/${id}/files/${f.id}`,
                size: f.size,
                mediaType: f.mediaType,
              }));
              // Its scans (S-190, D-314), as its home site's page shows them
              // (S-182): the staff connection lists its home site's published
              // scans of it as candidates only; each is read again through the
              // public reader by the rule the file routes use here
              // (`shared_scan_home`), so the page shows only what this host
              // then serves. Named under this host: it sends them (and a
              // picture from another host would meet its same-origin header).
              // A read slot for the scans' reads (S-412); none free, none shown.
              if (staffDb !== undefined && files !== undefined && slots.take()) {
                try {
                  let images = 0;
                  const scanIds = await listScanCandidates(
                    staffDb,
                    home.organizationId,
                    home.siteId,
                    id,
                    // Two reads a scan here (S-270): fewer than at home.
                    MAX_SHARED_PAGE_SCANS,
                  );
                  for (const scanId of scanIds) {
                    if (images >= MAX_PAGE_IMAGES) break;
                    // One scan that fails or runs out of time leaves the others
                    // (S-270); nothing left of the budget ends the list.
                    let scan: Awaited<ReturnType<typeof sharedScanFiles>>;
                    try {
                      scan = await sharedScanFiles(
                        site,
                        scanId,
                        { item: false },
                        { budgetMs: limit.budgetMs, started },
                      );
                    } catch (error) {
                      if (spentBudget(error)) break;
                      log({
                        event: "service_error",
                        operation: "sharedItemScan",
                        name:
                          error instanceof Error ? error.constructor.name.slice(0, 40) : "unknown",
                      });
                      continue;
                    }
                    if (scan?.home.itemId !== id) continue;
                    const store = { ...site, organizationId: scan.home.organizationId };
                    for (const f of scan.files) {
                      let image: PublicImageService | undefined;
                      if (images < MAX_PAGE_IMAGES) {
                        image = await scanImageOf(store, scanId, f);
                        if (image !== undefined) images++;
                      }
                      shownFiles.push({
                        id: f.id,
                        url: `${site.origin}/records/${scanId}/files/${f.id}`,
                        size: f.size,
                        mediaType: f.mediaType,
                        ...(image === undefined ? {} : { image }),
                      });
                    }
                  }
                } catch (error) {
                  // The page still shows the item itself.
                  log({
                    event: "service_error",
                    operation: "sharedItemScans",
                    name: error instanceof Error ? error.constructor.name.slice(0, 40) : "unknown",
                  });
                } finally {
                  slots.give();
                }
              }
              const shown = await pages.item(site, {
                id: out.id,
                recordId: id,
                dublinCore: out.dublinCore,
                ...(out.translations === undefined ? {} : { translations: out.translations }),
                files: shownFiles,
                sharedFrom: { site: home.siteName, organization: home.organizationName },
                ...(tab === undefined ? {} : { tab }),
                // A shared item's Labels are its home site's, carried with its output.
                ...(out.culturalLabels === undefined ? {} : { culturalLabels: out.culturalLabels }),
              });
              if (shown !== undefined) {
                // A page shown to a visitor: counted (T-151), never who.
                counted(request, site, "view", id);
                return shown;
              }
            }
            return {
              id: out.id,
              dublinCore: out.dublinCore,
              jsonLd: out.jsonLd,
              sharedFrom: { site: home.siteName, organization: home.organizationName },
              ...(listed === undefined || listed.length === 0
                ? {}
                : {
                    files: listed.map((f) => ({
                      id: f.id,
                      url: `${base}/records/${id}/files/${f.id}`,
                      size: f.size,
                      mediaType: f.mediaType,
                    })),
                  }),
            };
          }
          // Staff-only reasons (D-016, S-007) never leave; the public sees "not found".
          throw NOT_FOUND();
        }),
      ),
    },
    {
      // A IIIF Presentation 3.0 manifest of a published asset's images (T-058b, D-131).
      method: "GET",
      path: "/iiif/:id/manifest",
      // Other sites' IIIF viewers fetch manifests (T-058f, D-131).
      anyOrigin: true,
      handler: pageOr404(async (request, reply) => {
        const started = Date.now();
        const site = siteFor(request);
        if (files === undefined) throw NOT_FOUND();
        const id = request.params.id ?? "";
        if (!isRecordId(id)) throw NOT_FOUND();
        if (!slots.take()) throw new Refusal(503, "busy");
        let scans: readonly { readonly id: string; readonly listed: readonly PublicFile[] }[] = [];
        let output: { id: string; dublinCore: DublinCoreValues } | undefined;
        let listed: readonly PublicFile[] = [];
        let tags: readonly PublicPhotoTag[] = [];
        let searchable = false;
        let operation = "readPublicRecord";
        const limits = outputLimits(site, id);
        try {
          const result = await readPublicRecord(options.db, site.organizationId, site.siteId, id, {
            baseUrl: `${site.origin}/records/`,
            ...limits.limit,
          });
          if (result.ok) {
            limits.answered();
            output = { id: result.value.id, dublinCore: result.value.dublinCore };
            operation = "readPublicRecordFiles";
            listed = await servedFiles(site, id);
            // An item's pictures are its scans' (T-215): its page shows them
            // and links here, which answered "not found".
            scans = await scansOf(site, id, { budgetMs: limits.limit.budgetMs, started });
            // The people tagged in its images (T-195b): public tags only. A
            // failed read leaves them out; the manifest is still made.
            try {
              tags = await readPublicPhotoTags(
                options.db,
                site.organizationId,
                site.siteId,
                id,
                limits.limit,
              );
            } catch (error) {
              log({
                event: "service_error",
                operation: "readPublicPhotoTags",
                name: error instanceof Error ? error.constructor.name.slice(0, 40) : "unknown",
              });
            }
            // A search inside the item (T-157b) is offered where it has text
            // marked public. A failed read leaves it out.
            try {
              searchable =
                (
                  await readPublicPageTexts(options.db, site.organizationId, site.siteId, id, {
                    maxChars: 1,
                    timeLimitMs: limits.limit.timeLimitMs,
                  })
                ).length > 0;
            } catch (error) {
              log({
                event: "service_error",
                operation: "readPublicPageTexts",
                name: error instanceof Error ? error.constructor.name.slice(0, 40) : "unknown",
              });
            }
          }
        } catch (error) {
          limits.timedOut(operation, error);
          throw fault(operation, error);
        } finally {
          slots.give();
        }
        if (output === undefined) throw NOT_FOUND();
        const images: ManifestImage[] = [];
        for (const held of [{ id, listed }, ...scans]) {
          if (images.length >= MAX_MANIFEST_CANVASES) break;
          if (!held.listed.some((file) => MANIFEST_IMAGE_TYPES.has(file.mediaType))) continue;
          images.push(...(await manifestPictures(site, held.id, held.listed)).images);
        }
        if (images.length === 0) throw NOT_FOUND();
        // Without IIIF's optional `profile` parameter: replies take only simple parameters (routes.ts).
        reply.type("application/ld+json; charset=utf-8");
        // The tags' pixel boxes (T-195b): loaded only when there are tags.
        const tagPixels =
          tags.length === 0 ? undefined : (await import("@oculus/core/photo-tags")).tagRegionPixels;
        return buildManifest({
          manifestUrl: `${site.origin}/iiif/${id}/manifest`,
          recordUrl: output.id,
          dublinCore: output.dublinCore,
          images,
          ...(searchable ? { searchUrl: `${site.origin}/iiif/${id}/search` } : {}),
          tagPixels,
          tags: tags
            .filter((t) => t.page === undefined)
            .map((t) => ({
              id: t.id,
              fileId: t.fileId,
              x: t.x,
              y: t.y,
              w: t.w,
              h: t.h,
              ...(t.personTitle !== undefined
                ? { label: t.personTitle }
                : t.name !== undefined
                  ? { label: t.name }
                  : {}),
              ...(t.personId === undefined
                ? {}
                : { personUrl: `${site.origin}/records/${t.personId}` }),
              ...(t.note === undefined ? {} : { note: t.note }),
            })),
        });
      }),
    },
    {
      // IIIF Content Search 2.0 inside one published item (T-157b): the
      // words of `q` on its pages marked public, each where it is on its
      // canvas, from the boxes OCR kept (T-157a). The manifest names it
      // where the item has text marked public.
      method: "GET",
      path: "/iiif/:id/search",
      anyOrigin: true,
      handler: pageOr404(async (request, reply) => {
        const site = siteFor(request);
        if (files === undefined) throw NOT_FOUND();
        const id = request.params.id ?? "";
        if (!isRecordId(id)) throw NOT_FOUND();
        const asked = request.query.q;
        const q = typeof asked === "string" ? asked.slice(0, MAX_CONTENT_SEARCH_QUERY) : "";
        if (!slots.take()) throw new Refusal(503, "busy");
        let found = false;
        let listed: readonly PublicFile[] = [];
        let hits: readonly PublicWordHit[] = [];
        let operation = "readPublicRecord";
        const limits = outputLimits(site, id);
        try {
          const result = await readPublicRecord(options.db, site.organizationId, site.siteId, id, {
            baseUrl: `${site.origin}/records/`,
            ...limits.limit,
          });
          if (result.ok) {
            limits.answered();
            found = true;
            operation = "readPublicRecordFiles";
            listed = await servedFiles(site, id);
            if (q.trim() !== "") {
              operation = "readPublicWordHits";
              const { readPublicWordHits } = await import("@oculus/db/on-demand");
              hits = await readPublicWordHits(options.db, site.organizationId, site.siteId, id, q, {
                // Only pictures are canvases: a long PDF beside them uses up
                // none of the hits, shared out among the pictures (S-618).
                files: listed
                  .filter((file) => MANIFEST_IMAGE_TYPES.has(file.mediaType))
                  .slice(0, 2 * MAX_MANIFEST_CANVASES)
                  .map((file) => file.id),
                maxHits: MAX_CONTENT_SEARCH_HITS,
                timeLimitMs: limits.limit.timeLimitMs,
              });
            }
          }
        } catch (error) {
          limits.timedOut(operation, error);
          throw fault(operation, error);
        } finally {
          slots.give();
        }
        if (!found) throw NOT_FOUND();
        // Only a picture painted whole on its own canvas has its words there:
        // a single image's page (a TIFF's or a PDF's pages are no canvases).
        // A picture whose canvas is painted turned, straightened or cropped
        // by its recipe has its words' boxes moved with it (S-453), and a
        // word cropped away left out; one shown directly is the original.
        // The read answers first pages only (S-618).
        let shown = hits;
        let canvases = new Map<string, ManifestImage>();
        if (shown.length > 0) {
          const pictures = await manifestPictures(site, id, listed);
          canvases = new Map(pictures.images.map((image) => [image.id, image]));
          if (shown.some((hit) => pictures.adjusted.has(hit.fileId))) {
            const { adjustedBox } = await import("@oculus/core/image-adjustments");
            shown = shown.flatMap((hit) => {
              const picture = pictures.adjusted.get(hit.fileId);
              if (picture === undefined) return [hit];
              const moved = adjustedHit(hit, picture, adjustedBox);
              return moved === undefined ? [] : [moved];
            });
          }
        }
        reply.type("application/ld+json; charset=utf-8");
        return contentSearchPage({
          searchUrl: `${site.origin}/iiif/${id}/search`,
          canvasBase: `${site.origin}/iiif/${id}/canvas/`,
          query: q,
          hits: shown,
          canvases,
        });
      }),
    },
    {
      // One published file, full size, as a download (T-058a, D-131).
      method: "GET",
      path: "/records/:id/files/:fileId",
      handler: pageOr404((request) => servePublicFile(request, "download")),
    },
    {
      // A published recording played on its item page (T-141e1, D-523).
      method: "GET",
      path: "/records/:id/files/:fileId/play",
      handler: pageOr404((request) => servePublicFile(request, "play")),
    },
    {
      // One track of a published recording, for its player's `<track>`
      // (T-141e1, D-523): only after the file was found public on this site
      // (the same check as its download), read with the staff connection
      // (the public reader has no right to recording_tracks, D-363) and sent
      // as core wrote it out (vttReply). Anything else is the unknown 404.
      method: "GET",
      path: "/records/:id/files/:fileId/tracks/:trackId",
      handler: pageOr404(async (request) => {
        const { site, id, fileId } = fileRequest(request);
        const trackId = request.params.trackId ?? "";
        const staffDb = options.staffDb;
        if (staffDb === undefined || !FILE_ID.test(trackId)) throw NOT_FOUND();
        const { file, owner } = await askedFile(request, site, id, fileId);
        // The site's own items only, as the item page plays them (a shared
        // item's recordings stay on its home site's page).
        if (!PLAY_TYPES.has(file.mediaType) || owner !== site.organizationId) throw NOT_FOUND();
        if (!slots.take()) throw new Refusal(503, "busy");
        let vtt: string | undefined;
        try {
          const { readFileTrack } = await import("@oculus/db/on-demand");
          vtt = await staffDb.transaction(async (q) => {
            await q.execute(
              sql`SELECT pg_catalog.set_config('statement_timeout', ${String(options.timeLimitMs ?? 5_000)}, true)`,
            );
            return (await readFileTrack(q, owner, id, fileId, trackId))?.vtt;
          });
        } catch (error) {
          throw fault("readRecordingTrack", error);
        } finally {
          slots.give();
        }
        if (vtt === undefined) throw NOT_FOUND();
        return vttReply(vtt);
      }),
    },
  ];
}

/**
 * Finding aid PDFs a running server has made (T-152b, D-358), by a hash of
 * what was read: at most FINDING_AID_PDF_CACHE_ENTRIES of them and
 * FINDING_AID_PDF_CACHE_BYTES in all, the least recently used dropped first.
 */
export const FINDING_AID_PDF_CACHE_ENTRIES = 50;
export const FINDING_AID_PDF_CACHE_BYTES = 32 * 1024 * 1024;

export class FindingAidPdfCache {
  private readonly entries = new Map<string, Uint8Array>();
  private bytes = 0;

  get(key: string): Uint8Array | undefined {
    const pdf = this.entries.get(key);
    if (pdf !== undefined) {
      this.entries.delete(key);
      this.entries.set(key, pdf);
    }
    return pdf;
  }

  set(key: string, pdf: Uint8Array): void {
    if (pdf.byteLength > FINDING_AID_PDF_CACHE_BYTES) return;
    const old = this.entries.get(key);
    if (old !== undefined) {
      this.entries.delete(key);
      this.bytes -= old.byteLength;
    }
    this.entries.set(key, pdf);
    this.bytes += pdf.byteLength;
    for (const [k, v] of this.entries) {
      if (
        this.entries.size <= FINDING_AID_PDF_CACHE_ENTRIES &&
        this.bytes <= FINDING_AID_PDF_CACHE_BYTES
      ) {
        break;
      }
      this.entries.delete(k);
      this.bytes -= v.byteLength;
    }
  }

  get size(): number {
    return this.entries.size;
  }
}
