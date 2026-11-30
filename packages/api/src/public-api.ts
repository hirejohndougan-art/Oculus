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
 * other sites' IIIF viewers can show it.
 *
 * **IIIF Image API (T-058c3, D-136).** With `files.iiif` given, each served
 * image file (JPEG, PNG, GIF or WebP within the decoders' limits) is an
 * image service at `/records/:id/files/:fileId/iiif`: that path redirects
 * (303) to its `info.json`, and `/<region>/<size>/<rotation>/<quality>.<format>`
 * answers a rendering (core iiif-image.ts; service iiif-images.ts). Every
 * request first passes exactly the download route's checks (the host's
 * site, the per-minute public limit, the record's public output, the file
 * listed and served), so a withdrawn record's images stop at once. A file
 * with no image service, and everything a visitor isn't shown, is the same
 * 404 as an unknown path; a request the spec refuses is its 400 or 501
 * (`{"error": <reason>}`), decided before anything is decoded; a busy
 * decoder is `503 busy`. Replies go out through `iiifImageReply` and
 * `iiifInfoReply`, which another site may load (CORS, D-136).
 */
import { isRecordId, type DublinCoreValues } from "@oculus/core";
import {
  isDatabaseTimeout,
  MAX_PUBLIC_READ_TIME_LIMIT_MS,
  readPublicRecord,
  readPublicRecordFiles,
  readSharedPublicRecord,
  type Database,
  type PublicFile,
  type SharedHome,
} from "@oculus/db";
import {
  iiifImage,
  iiifInformation,
  shownScanState,
  THUMBNAIL_TYPES,
  viewDimensions,
  VIEW_HEADER_BYTES,
  VIEW_LIMITS,
  type FileStore,
  type IiifResult,
  type ThumbnailRenderer,
} from "@oculus/service";
import { StreamCounter } from "./download-limits.js";
import { Refusal } from "./errors.js";
import { fileReply, iiifImageReply, iiifInfoReply } from "./file-replies.js";
import { wantsPage, type PageReply } from "./pages.js";
import { buildManifest, MANIFEST_IMAGE_TYPES, MAX_MANIFEST_CANVASES } from "./iiif.js";
import type { PublicSite } from "./public-sites.js";
import { DEFAULT_RATE_LIMITS, SessionRateLimiter, type RateBucket } from "./rate-limit.js";
import type { OculusReply, OculusRequest, OculusRoute } from "./routes.js";
import { MIN_DOWNLOAD_BYTES, MIN_DOWNLOAD_WINDOW_MS, type ApiLogRecord } from "./staff-api.js";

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
}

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
}

/** The most images an item page shows (T-058d): the rest are download links only. */
export const MAX_PAGE_IMAGES = 12;

/** The server-built pages these routes answer with when a page is asked for (T-080b, D-147). */
export interface PublicPageHooks {
  /** A public record's page. */
  item(site: PublicSite, view: PublicItemView): Promise<PageReply | undefined>;
  /** The site's page-not-found page (the same bytes as for any unknown path). */
  notFound(site: PublicSite): Promise<PageReply | undefined>;
}

export interface PublicApiOptions {
  /** The public reader's pool (D-080), checked at startup (public-sites.ts). */
  readonly db: Database;
  /** The public hosts and their sites, resolved at startup (`checkPublicSites`). */
  readonly sites: readonly PublicSite[];
  readonly log?: (record: ApiLogRecord) => void;
  readonly rateLimits?: Partial<Record<RateBucket, number>>;
  readonly clock?: () => number;
  /** Reads allowed at once, at most the public pool's size (default 4, as `admin-cli.ts` opens it). */
  readonly maxConcurrent?: number;
  /** Slots shared with the OAI-PMH routes (T-050c), in place of `maxConcurrent`. */
  readonly slots?: ReadSlots;
  /** Each read's statement time limit (S-037); `readPublicRecord`'s default when left out. */
  readonly timeLimitMs?: number;
  /** Server-built pages for requests that ask for a page (T-080b); left out, JSON only. */
  readonly pages?: PublicPageHooks;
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
    /** Streams per client address and the minimum rate (defaults: 4, 64 KiB every 10 s); tests change them. */
    readonly downloads?: {
      readonly perClient?: number;
      readonly minBytes?: number;
      readonly windowMs?: number;
    };
  };
}

/** Files one client address may be downloading at once from the public sites (T-058a). */
export const MAX_PUBLIC_DOWNLOADS = 4;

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

/** Image sizes remembered per content (contents never change), at most this many. */
const DIMENSIONS_KEPT = 10_000;

const FILE_ID = /^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/;

/**
 * The public pool's connections, counted: a read takes a slot or is refused
 * at once, so requests never queue for a connection behind slow reads. The
 * record reads and OAI-PMH (T-050c, D-105) share one, as they share the pool.
 */
export class ReadSlots {
  private running = 0;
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
    if (this.running > 0) this.running -= 1;
  }
}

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

/** The public read routes, for `buildServer({ routes })` beside the admin's. */
export function publicApiRoutes(options: PublicApiOptions): OculusRoute[] {
  const byOrigin = new Map(options.sites.map((site) => [site.origin, site]));
  const limiter = new SessionRateLimiter(
    { ...DEFAULT_RATE_LIMITS, ...options.rateLimits },
    options.clock,
  );
  const log = options.log ?? (() => undefined);
  const slots = options.slots ?? new ReadSlots(options.maxConcurrent ?? PUBLIC_POOL_SIZE);
  checkTimeLimit(options.timeLimitMs);
  /** A shared item's home site's public origin, when it is one of this server's public sites. */
  const homeOrigin = (home: SharedHome): string | undefined =>
    options.sites.find((s) => s.siteId === home.siteId && s.organizationId === home.organizationId)
      ?.origin;
  const files = options.files;
  const perClient = files?.downloads?.perClient ?? MAX_PUBLIC_DOWNLOADS;
  const streams = new StreamCounter({
    minBytes: files?.downloads?.minBytes ?? MIN_DOWNLOAD_BYTES,
    windowMs: files?.downloads?.windowMs ?? MIN_DOWNLOAD_WINDOW_MS,
  });
  const timeLimit = options.timeLimitMs === undefined ? {} : { timeLimitMs: options.timeLimitMs };
  /** Each image content's size as its header tells it (null: it can't be told). */
  const dimensions = new Map<string, { width: number; height: number } | null>();
  const sizeOf = async (
    site: PublicSite,
    file: PublicFile,
  ): Promise<{ width: number; height: number } | undefined> => {
    if (files === undefined) return undefined;
    const key = `${site.organizationId}/${file.sha256}`;
    const known = dimensions.get(key);
    if (known !== undefined) return known ?? undefined;
    const head = await files.store.readContent(
      site.organizationId,
      file.sha256,
      file.size,
      Math.min(file.size, VIEW_HEADER_BYTES),
    );
    const read = head === undefined ? undefined : viewDimensions(file.mediaType, head, file.size);
    const found =
      read !== undefined &&
      read.width > 0 &&
      read.height > 0 &&
      read.width <= VIEW_LIMITS.maxSide &&
      read.height <= VIEW_LIMITS.maxSide &&
      read.width * read.height <= VIEW_LIMITS.maxPixels
        ? { width: read.width, height: read.height }
        : null;
    // A missing copy isn't remembered: it may be put right.
    if (head !== undefined) {
      if (dimensions.size >= DIMENSIONS_KEPT) {
        const oldest = dimensions.keys().next().value;
        if (oldest !== undefined) dimensions.delete(oldest);
      }
      dimensions.set(key, found);
    }
    return found ?? undefined;
  };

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
    const info = await iiifInformation(
      files.store,
      {
        organizationId: site.organizationId,
        sha256: file.sha256,
        size: file.size,
        mediaType: file.mediaType,
      },
      `${site.origin}${service}`,
    );
    if (!info.ok) return undefined;
    const tile = info.value.tiles[0];
    if (tile === undefined) return undefined;
    return {
      service,
      width: info.value.width,
      height: info.value.height,
      tileWidth: tile.width,
      scaleFactors: [...tile.scaleFactors],
      sizes: info.value.sizes.map((z) => ({ width: z.width, height: z.height })),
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
  const siteFor = (request: OculusRequest): PublicSite => {
    const origin = originOf(request);
    const site = origin === undefined ? undefined : byOrigin.get(origin);
    if (site === undefined) throw NOT_FOUND();
    if (!limiter.take(clientKey(request.ip), "public")) {
      throw new Refusal(429, "rate_limited");
    }
    return site;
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
   * A route whose "not here" (404) is the site's page-not-found page when the
   * request asks for a page (D-133, D-147), byte for byte the same as an
   * unknown path's; data requests keep the JSON 404.
   */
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

  /**
   * A file the public may have, by every check the download route makes
   * (the host's site and the public limit, the record's public output, the
   * file listed and served); the unknown path's 404 otherwise.
   */
  const publicFile = async (
    request: OculusRequest,
  ): Promise<{ readonly site: PublicSite; readonly id: string; readonly file: PublicFile }> => {
    const site = siteFor(request);
    if (files === undefined) throw NOT_FOUND();
    const id = request.params.id ?? "";
    const fileId = request.params.fileId ?? "";
    if (!isRecordId(id) || !FILE_ID.test(fileId)) throw NOT_FOUND();
    if (!slots.take()) throw new Refusal(503, "busy");
    let file: PublicFile | undefined;
    let operation = "readPublicRecord";
    try {
      const result = await readPublicRecord(options.db, site.organizationId, site.siteId, id, {
        baseUrl: `${site.origin}/records/`,
        ...timeLimit,
      });
      if (result.ok) {
        operation = "readPublicRecordFiles";
        file = (await servedFiles(site, id)).find((f) => f.id === fileId);
      }
    } catch (error) {
      throw fault(operation, error);
    } finally {
      slots.give();
    }
    if (file === undefined) throw NOT_FOUND();
    return { site, id, file };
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
        throw new Refusal(503, "busy");
      case "missing_copy":
        log({ event: "service_error", operation: "iiif", name: "missing_copy" });
        throw new Refusal(503, "unavailable");
      default:
        // Not an image, past the decoders' limits, or one the decoder refuses.
        throw NOT_FOUND();
    }
  };

  const iiif = files?.iiif;
  const iiifRoutes: OculusRoute[] =
    files === undefined || iiif === undefined
      ? []
      : [
          {
            // The image service's base URI: to its information (level 1).
            method: "GET",
            path: "/records/:id/files/:fileId/iiif",
            handler: async (request, reply) => {
              const { id, file } = await publicFile(request);
              reply.status(303);
              reply.header("location", `/records/${id}/files/${file.id}/iiif/info.json`);
              return { location: `/records/${id}/files/${file.id}/iiif/info.json` };
            },
          },
          {
            method: "GET",
            path: "/records/:id/files/:fileId/iiif/info.json",
            handler: async (request, reply) => {
              const { site, id, file } = await publicFile(request);
              const info = await iiifInformation(
                files.store,
                {
                  organizationId: site.organizationId,
                  sha256: file.sha256,
                  size: file.size,
                  mediaType: file.mediaType,
                },
                `${site.origin}/records/${id}/files/${file.id}/iiif`,
              );
              if (!info.ok) return iiifRefusal(info, reply);
              return iiifInfoReply(info.value as unknown as Readonly<Record<string, unknown>>);
            },
          },
          {
            method: "GET",
            path: "/records/:id/files/:fileId/iiif/:region/:size/:rotation/:image",
            handler: async (request, reply) => {
              const image = request.params.image ?? "";
              const dot = image.lastIndexOf(".");
              const quality = dot < 0 ? image : image.slice(0, dot);
              const format = dot < 0 ? "" : image.slice(dot + 1);
              const { site, file } = await publicFile(request);
              const answer = await iiifImage(
                files.store,
                iiif,
                {
                  organizationId: site.organizationId,
                  sha256: file.sha256,
                  size: file.size,
                  mediaType: file.mediaType,
                },
                {
                  region: request.params.region ?? "",
                  size: request.params.size ?? "",
                  rotation: request.params.rotation ?? "",
                  quality,
                  format,
                },
              );
              if (!answer.ok) return iiifRefusal(answer, reply);
              return iiifImageReply(answer.value.jpeg);
            },
          },
        ];

  return [
    ...iiifRoutes,
    {
      method: "GET",
      path: "/records/:id",
      handler: pageOr404(async (request) => {
        // Not a public host (the admin's or an unlisted one): an unknown path.
        const site = siteFor(request);
        const id = request.params.id ?? "";
        if (!isRecordId(id)) throw NOT_FOUND();
        if (!slots.take()) throw new Refusal(503, "busy");
        let result: Awaited<ReturnType<typeof readPublicRecord>>;
        let shared: Awaited<ReturnType<typeof readSharedPublicRecord>> | undefined;
        let listed: readonly PublicFile[] | undefined;
        let operation = "readPublicRecord";
        try {
          result = await readPublicRecord(options.db, site.organizationId, site.siteId, id, {
            baseUrl: `${site.origin}/records/`,
            ...(options.timeLimitMs === undefined ? {} : { timeLimitMs: options.timeLimitMs }),
          });
          // A digital asset's files (T-058a), only once its output reads.
          if (result.ok && files !== undefined) {
            operation = "readPublicRecordFiles";
            listed = await servedFiles(site, id);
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
                ...(options.timeLimitMs === undefined ? {} : { timeLimitMs: options.timeLimitMs }),
              },
            );
            // A shared item's files, as its home site serves them (T-058e).
            if (shared.ok && files !== undefined) {
              operation = "readPublicRecordFiles";
              listed = await servedFiles(shared.value.home, id);
            }
          }
        } catch (error) {
          if (isDatabaseTimeout(error)) {
            // A time limit ran out (S-037): busy, as when every slot is taken.
            log({ event: "service_error", operation, name: "timeout" });
            throw new Refusal(503, "busy");
          }
          // The class name only (a database fault and a bug look different), never the message.
          log({
            event: "service_error",
            operation,
            name: error instanceof Error ? error.constructor.name.slice(0, 40) : "unknown",
          });
          throw new Refusal(503, "unavailable");
        } finally {
          slots.give();
        }
        const pages = wantsPage(request.headers.accept) ? options.pages : undefined;
        if (result.ok) {
          const out = result.value;
          if (pages !== undefined) {
            // The first images' services (T-058d), for the picture and its zoom.
            const shownFiles = [];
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
                    name: error instanceof Error ? error.constructor.name.slice(0, 40) : "unknown",
                  });
                  image = undefined;
                }
                if (image !== undefined) images++;
              }
              shownFiles.push({
                id: f.id,
                url: `${site.origin}/records/${id}/files/${f.id}`,
                size: f.size,
                mediaType: f.mediaType,
                ...(image === undefined ? {} : { image }),
              });
            }
            const shown = await pages.item(site, {
              id: out.id,
              recordId: id,
              dublinCore: out.dublinCore,
              files: shownFiles,
            });
            if (shown !== undefined) return shown;
          }
          return {
            id: out.id,
            dublinCore: out.dublinCore,
            jsonLd: out.jsonLd,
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
            const shown = await pages.item(site, {
              id: out.id,
              recordId: id,
              dublinCore: out.dublinCore,
              files: (listed ?? []).map((f) => ({
                id: f.id,
                url: `${base}/records/${id}/files/${f.id}`,
                size: f.size,
                mediaType: f.mediaType,
              })),
              sharedFrom: { site: home.siteName, organization: home.organizationName },
            });
            if (shown !== undefined) return shown;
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
    },
    {
      // A IIIF Presentation 3.0 manifest of a published asset's images (T-058b, D-131).
      method: "GET",
      path: "/iiif/:id/manifest",
      // Other sites' IIIF viewers fetch manifests (T-058f, D-131).
      anyOrigin: true,
      handler: pageOr404(async (request, reply) => {
        const site = siteFor(request);
        if (files === undefined) throw NOT_FOUND();
        const id = request.params.id ?? "";
        if (!isRecordId(id)) throw NOT_FOUND();
        if (!slots.take()) throw new Refusal(503, "busy");
        let output: { id: string; dublinCore: DublinCoreValues } | undefined;
        let listed: readonly PublicFile[] = [];
        let operation = "readPublicRecord";
        try {
          const result = await readPublicRecord(options.db, site.organizationId, site.siteId, id, {
            baseUrl: `${site.origin}/records/`,
            ...timeLimit,
          });
          if (result.ok) {
            output = { id: result.value.id, dublinCore: result.value.dublinCore };
            operation = "readPublicRecordFiles";
            listed = await servedFiles(site, id);
          }
        } catch (error) {
          throw fault(operation, error);
        } finally {
          slots.give();
        }
        if (output === undefined) throw NOT_FOUND();
        const images = [];
        for (const file of listed) {
          if (images.length >= MAX_MANIFEST_CANVASES) break;
          if (!MANIFEST_IMAGE_TYPES.has(file.mediaType)) continue;
          const size = await sizeOf(site, file);
          if (size === undefined) continue;
          images.push({
            id: file.id,
            url: `${site.origin}/records/${id}/files/${file.id}`,
            mediaType: file.mediaType,
            ...size,
          });
        }
        if (images.length === 0) throw NOT_FOUND();
        reply.type("application/ld+json; charset=utf-8");
        return buildManifest({
          manifestUrl: `${site.origin}/iiif/${id}/manifest`,
          recordUrl: output.id,
          dublinCore: output.dublinCore,
          images,
        });
      }),
    },
    {
      // One published file, full size, as a download (T-058a, D-131).
      method: "GET",
      path: "/records/:id/files/:fileId",
      handler: pageOr404(async (request) => {
        const site = siteFor(request);
        if (files === undefined) throw NOT_FOUND();
        const id = request.params.id ?? "";
        const fileId = request.params.fileId ?? "";
        if (!isRecordId(id) || !FILE_ID.test(fileId)) throw NOT_FOUND();
        const client = `client:${clientKey(request.ip)}`;
        if (streams.count(client) >= perClient) throw new Refusal(429, "too_many_downloads");
        if (!slots.take()) throw new Refusal(503, "busy");
        let file: PublicFile | undefined;
        /** Whose file it is: the site's own, or a shared item's home organization's (T-058e). */
        let owner = site.organizationId;
        let operation = "readPublicRecord";
        try {
          const result = await readPublicRecord(options.db, site.organizationId, site.siteId, id, {
            baseUrl: `${site.origin}/records/`,
            ...timeLimit,
          });
          if (result.ok) {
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
                ...timeLimit,
              },
            );
            if (shared.ok) {
              operation = "readPublicRecordFiles";
              owner = shared.value.home.organizationId;
              file = (await servedFiles(shared.value.home, id)).find((f) => f.id === fileId);
            }
          }
        } catch (error) {
          throw fault(operation, error);
        } finally {
          slots.give();
        }
        if (file === undefined) throw NOT_FOUND();
        const open = await files.store.openContent(owner, file.sha256, file.size);
        if (open === undefined) {
          // The stored copy is missing or isn't right: a fault, not the visitor's.
          log({ event: "service_error", operation: "publicFile", name: "missing_copy" });
          throw new Refusal(503, "unavailable");
        }
        return fileReply({
          body: streams.wrap([client], open),
          size: file.size,
          mediaType: file.mediaType,
          fileName: publicFileName(file),
          disposition: "attachment",
        });
      }),
    },
  ];
}
