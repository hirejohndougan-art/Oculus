/**
 * IIIF Image API renderings of a stored image (T-058c2, D-136): what the
 * public routes (T-058c3) answer for a file they have already decided may
 * be shown. Nothing here checks who may see the file: the caller does,
 * exactly as for the file itself (T-058a, D-131).
 *
 * - **The image's size** comes from its header only (as thumbnails', T-072
 *   review B2): the sniffed type's own header, within the decoders' limits
 *   (`THUMBNAIL_LIMITS`, the same as a thumbnail's source), or no image
 *   service at all (`not_an_image`, `too_large`).
 * - **The request** is checked by core (`iiifImageRequest`): the spec's
 *   400 or 501, before anything is read or decoded.
 * - **Rendering** is the thumbnail decoder process's (`renderRegion`): the
 *   same queue, time limit and memory cap, the job checked again there. A
 *   JPEG too large to decode whole is read at 1/2, 1/4 or 1/8 for a region
 *   asked for at half its size or less (T-074b3); one asked for at more is
 *   `unrenderable`.
 * - **The cache** keeps only renderings `info.json` lists (`iiifListed`:
 *   its sizes and tiles), by the content and the request's canonical form,
 *   beside the copies, moved to the trash with them (file-store.ts).
 *   Anything else is rendered every time it is asked for, and the decoder's
 *   queue (`busy`) bounds how often.
 * - **Remembered in memory** (S-089b2), by organization, content and type
 *   (content-addressed, so never stale), at most `REMEMBERED` of each: the
 *   image's size, so `info.json` and each tile don't read the header again;
 *   and a decode the decoder refused or that passed the memory cap twice
 *   (no image service from then on, until the server restarts), or that
 *   timed out or was killed by something else (`busy` for
 *   `RETRY_FAILED_MS`, without decoding). A process crash or a full queue
 *   is never remembered. A JPEG too large to decode whole is remembered as
 *   just that (S-1570): only regions asked for at more than half their size
 *   have no rendering, and the rest of its zoom goes on.
 * - **A request that ends** (its client gone, or the handler's time up)
 *   takes its job out of the decoder's queue if it hasn't started
 *   (`signal`); one already decoding runs to its end.
 * - **A largest public side** (T-158a, D-432): the image service shows a
 *   copy of the (adjusted) image scaled down to it: `info.json` gives the
 *   smaller size, and every region of it is rendered from the matching
 *   region of the full image at no more than its own size.
 * - **Adjustments** (S-437, D-430): a file with a recipe (rotate, flip,
 *   crop, tone) has the adjusted image's size in `info.json`, and every
 *   request is of the adjusted image: its region is mapped back to the
 *   original's (core's `imageSourceRegion`) and the decoder turns and tones
 *   the rendering. The recipe's key is part of the cache key, so a changed
 *   recipe never meets an old rendering. The original is never changed.
 */
import { closeSync } from "node:fs";
import { createHash } from "node:crypto";
import {
  iiifImageInformation,
  iiifImageRequest,
  iiifListed,
  IIIF_OUTPUT_LIMITS,
  IIIF_TILE_WIDTH,
  type IiifImageInformation,
  type IiifImageRequest,
  type ImageSize,
  type OrganizationId,
} from "@oculus/core";
import type { ImageAdjustment } from "@oculus/core/image-adjustments";
import type * as ImageAdjustmentMath from "@oculus/core/image-adjustments";
import type { ImageWatermark } from "@oculus/core/image-rights";
import type { FileStore } from "./file-store.js";
import {
  imageDimensions,
  JPEG_SCALES,
  regionScales,
  RENDERING_VERSION,
  THUMBNAIL_HEADER_BYTES,
  THUMBNAIL_LIMITS,
  THUMBNAIL_TYPES,
  withinLimits,
} from "./thumbnail-worker.js";
import type { ThumbnailRenderer } from "./thumbnails.js";

/** A stored file the caller may show: its content and sniffed type. */
export interface IiifSource {
  readonly organizationId: OrganizationId;
  readonly sha256: string;
  readonly size: number;
  readonly mediaType: string;
  /** The file's adjustments (S-437); absent: none. */
  readonly adjust?: ImageAdjustment;
  /**
   * The largest side the public may be shown (T-158a, D-432), in pixels:
   * the image service describes and renders a copy scaled down to it, so
   * no tile shows more detail. Absent: full size (Q-12's default).
   */
  readonly largestSide?: number;
  /**
   * A watermark to draw on every rendering (T-158d): the text (the
   * public site's name) and the mark (where, how strongly). It is laid out
   * on the whole public picture, so each region shows its own part of it.
   */
  readonly watermark?: {
    readonly text: string;
    readonly mark: ImageWatermark;
    /** A logo watermark's cells (T-158d2b2b2), drawn instead of the text when the mark is the logo's. */
    readonly logo?: readonly string[];
  };
}

/** Why there is no image service for a file, or no rendering of one request. */
export type IiifProblem =
  /** Not a JPEG, PNG, GIF or WebP, or its header doesn't say its size. */
  | "not_an_image"
  /** Past the decoders' limits: no image service. */
  | "too_large"
  /** The stored copy is missing or not right. */
  | "missing_copy"
  /** The decoder refused or couldn't decode this image. */
  | "unrenderable"
  /** The decoder is busy, too slow or failed: try again later. */
  | "busy";

export type IiifResult<T> =
  | { readonly ok: true; readonly value: T }
  | {
      readonly ok: false;
      readonly problem: IiifProblem;
      /**
       * Why the decoder didn't make it, for the server's log only (`killed`,
       * `refused`, `not_here`, `failed`, …): a 404 alone said nothing on the
       * live site, where every rendering failed (S-308).
       */
      readonly renderCode?: string;
    }
  | {
      readonly ok: false;
      readonly problem: "bad_request";
      readonly status: 400 | 501;
      readonly code: string;
    };

/** How many sizes, and how many failed decodes, are remembered (each). */
export const REMEMBERED = 2000;
/** How long a decode that timed out or was killed by something else answers `busy` (1 hour). */
export const RETRY_FAILED_MS = 60 * 60 * 1000;

/** Sizes read from headers, by `memoKey` (oldest first). */
const sizes = new Map<string, ImageSize>();
/** Decodes that failed, by `memoKey`: for good (`unrenderable`), or until `until`. */
const failures = new Map<string, { readonly until: number }>();

/**
 * JPEGs too large to decode whole, by `memoKey` (S-1570), each with how many
 * of the decoder's scales weren't enough: 0, when only the whole picture
 * wouldn't fit; 1, when 1/2 of it wouldn't either; 2, when 1/4 wouldn't.
 */
const scaledOnly = new Map<string, number>();

const memoKey = (source: IiifSource): string =>
  `${source.organizationId}/${source.sha256}/${source.mediaType}`;

function remember<T>(map: Map<string, T>, key: string, value: T): void {
  map.delete(key);
  if (map.size >= REMEMBERED) {
    const oldest = map.keys().next().value;
    if (oldest !== undefined) map.delete(oldest);
  }
  map.set(key, value);
}

/** A remembered failed decode of this content, if any (an expired one is forgotten). */
function failedBefore(source: IiifSource, now: number): IiifProblem | undefined {
  const key = memoKey(source);
  const failed = failures.get(key);
  if (failed === undefined) return undefined;
  if (failed.until === Infinity) return "unrenderable";
  if (now < failed.until) return "busy";
  failures.delete(key);
  return undefined;
}

/** Tests only: forgets every remembered size and failure. */
export function forgetIiifMemory(): void {
  sizes.clear();
  failures.clear();
  scaledOnly.clear();
}

/** The image's full size from its header, or why there is none. */
async function sizeOf(store: FileStore, source: IiifSource): Promise<IiifResult<ImageSize>> {
  if (!THUMBNAIL_TYPES.has(source.mediaType)) return { ok: false, problem: "not_an_image" };
  const known = sizes.get(memoKey(source));
  if (known !== undefined) return { ok: true, value: known };
  const head = await store.readContent(
    source.organizationId,
    source.sha256,
    source.size,
    THUMBNAIL_HEADER_BYTES,
  );
  if (head === undefined) return { ok: false, problem: "missing_copy" };
  const size = imageDimensions(source.mediaType, head);
  if (size === undefined || size.width < 1 || size.height < 1) {
    return { ok: false, problem: "not_an_image" };
  }
  if (!withinLimits(size, THUMBNAIL_LIMITS)) return { ok: false, problem: "too_large" };
  const value = Object.freeze({ width: size.width, height: size.height });
  remember(sizes, memoKey(source), value);
  return { ok: true, value };
}

/** The original's size, the adjusted image's, and the size the public is shown. */
interface ShownSizes {
  readonly original: ImageSize;
  readonly adjusted: ImageSize;
  readonly shown: ImageSize;
  /**
   * Core's recipe and cap arithmetic, loaded only for a file with a recipe
   * or a largest side (never at one-request start-up); none for neither.
   */
  readonly math: typeof ImageAdjustmentMath | undefined;
}

/**
 * The size the image service shows: the adjusted image's (S-437), scaled
 * down to the largest public side (T-158a). A crop that doesn't fit the
 * image (a recipe for another file), or a cap that isn't one, has none:
 * never the full size by mistake.
 */
async function shownSizeOf(store: FileStore, source: IiifSource): Promise<IiifResult<ShownSizes>> {
  const size = await sizeOf(store, source);
  if (!size.ok) return size;
  const math =
    source.adjust === undefined && source.largestSide === undefined
      ? undefined
      : await import("@oculus/core/image-adjustments");
  const adjusted =
    source.adjust === undefined || math === undefined
      ? size.value
      : math.adjustedImageSize(source.adjust, size.value);
  if (adjusted === undefined) {
    return { ok: false, problem: "unrenderable", renderCode: "bad_adjustment" };
  }
  if (source.largestSide !== undefined && math?.isLargestPublicSide(source.largestSide) !== true) {
    return { ok: false, problem: "unrenderable", renderCode: "bad_cap" };
  }
  return {
    ok: true,
    value: {
      original: size.value,
      adjusted,
      shown: math === undefined ? adjusted : math.cappedImageSize(adjusted, source.largestSide),
      math,
    },
  };
}

/** `info.json` for the file served at `id` (the image service's base URI). */
export async function iiifInformation(
  store: FileStore,
  source: IiifSource,
  id: string,
): Promise<IiifResult<IiifImageInformation>> {
  const sizes = await shownSizeOf(store, source);
  if (!sizes.ok) return sizes;
  // An image the decoder can't render has no image service (a viewer
  // would ask for every tile in vain); one that timed out still has.
  if (failedBefore(source, Date.now()) === "unrenderable") {
    return { ok: false, problem: "unrenderable" };
  }
  const information = iiifImageInformation(id, sizes.value.shown, IIIF_OUTPUT_LIMITS);
  // Known to be too large for its closest tiles (S-1570): not offered, so a
  // viewer draws the next ones instead of asking in vain.
  const [tiles] = information.tiles;
  const refused = scaledOnly.get(memoKey(source));
  const closer = tiles?.scaleFactors.filter((factor) => factor > 2 ** (refused ?? 0)) ?? [];
  if (
    tiles === undefined ||
    closer.length === 0 ||
    refused === undefined ||
    sizes.value.shown.width !== sizes.value.adjusted.width
  ) {
    return { ok: true, value: information };
  }
  return {
    ok: true,
    value: Object.freeze({
      ...information,
      tiles: Object.freeze([Object.freeze({ ...tiles, scaleFactors: Object.freeze(closer) })]),
    }),
  };
}

/**
 * The cache key of a rendering: 32 hex digits of the SHA-256 of the
 * rendering version and its canonical form (S-079b: a new encoder or quality
 * never meets an old rendering), and the file's adjustments' key when it
 * has any (S-437: a changed recipe never meets an old rendering).
 */
export function iiifCacheKey(canonical: string, adjustmentKey = ""): string {
  const adjusted = adjustmentKey === "" ? "" : `\n${adjustmentKey}`;
  return createHash("sha256")
    .update(`${RENDERING_VERSION}\n${canonical}${adjusted}`, "utf8")
    .digest("hex")
    .slice(0, 32);
}

/** One rendering: its JPEG bytes and the request's canonical form (for a `Link` header). */
export interface IiifImage {
  readonly jpeg: Uint8Array;
  readonly canonical: string;
  readonly cached: boolean;
}

/**
 * Renders (or reads from the cache) one Image API request of the file.
 * `signal`: the request ended, so a job still waiting for the decoder is
 * taken out of its queue (`busy`).
 */
export async function iiifImage(
  store: FileStore,
  renderer: ThumbnailRenderer,
  source: IiifSource,
  request: IiifImageRequest,
  signal?: AbortSignal,
): Promise<IiifResult<IiifImage>> {
  const sizes = await shownSizeOf(store, source);
  if (!sizes.ok) return sizes;
  const size = { value: sizes.value.shown };
  const answer = iiifImageRequest(request, size.value, IIIF_OUTPUT_LIMITS);
  if (!answer.ok) {
    return {
      ok: false,
      problem: "bad_request",
      status: answer.refusal.status,
      code: answer.refusal.code,
    };
  }
  const rendering = answer.value;
  const listed = iiifListed(rendering, size.value, IIIF_OUTPUT_LIMITS);
  const adjust = source.adjust;
  const math = sizes.value.math;
  // The watermark, laid out on the whole public picture and cut to this
  // region (T-158d); its module is loaded only for a picture with one.
  const marking =
    source.watermark === undefined ? undefined : await import("@oculus/core/watermark");
  const layout =
    marking === undefined || source.watermark === undefined
      ? undefined
      : marking.markLayout(
          source.watermark.text,
          source.watermark.mark,
          size.value,
          source.watermark.logo,
        );
  const variant = [
    adjust === undefined || math === undefined ? "" : math.imageAdjustmentKey(adjust),
    source.largestSide === undefined ? "" : `cap${String(source.largestSide)}`,
    layout === undefined || marking === undefined || source.watermark === undefined
      ? ""
      : marking.markKey(source.watermark.text, source.watermark.mark, source.watermark.logo),
  ]
    .filter((part) => part !== "")
    .join("-");
  const key = iiifCacheKey(rendering.canonical, variant);
  // The region of the adjusted image the capped copy's region shows (T-158a).
  const shownRegion = {
    x: rendering.region.x,
    y: rendering.region.y,
    width: rendering.region.w,
    height: rendering.region.h,
  };
  const region =
    math === undefined
      ? shownRegion
      : math.uncappedRegion(sizes.value.adjusted, source.largestSide, shownRegion);
  // The region of the original that makes it.
  const job =
    adjust === undefined || math === undefined
      ? {
          x: region.x,
          y: region.y,
          w: region.width,
          h: region.height,
          width: rendering.size.width,
          height: rendering.size.height,
        }
      : (() => {
          const mapped = math.imageSourceRegion(
            adjust,
            sizes.value.original,
            region,
            rendering.size.width,
            rendering.size.height,
          );
          return mapped === undefined
            ? undefined
            : {
                x: mapped.region.x,
                y: mapped.region.y,
                w: mapped.region.width,
                h: mapped.region.height,
                width: mapped.width,
                height: mapped.height,
                ...(mapped.straighten === undefined ? {} : { straighten: mapped.straighten }),
              };
        })();
  if (job === undefined)
    return { ok: false, problem: "unrenderable", renderCode: "bad_adjustment" };
  const recipeSteps =
    adjust === undefined || math === undefined ? undefined : math.imagePostSteps(adjust);
  // A straightened recipe's rendering is turned and cut by the decoder (S-437d).
  const straightening = "straighten" in job ? job.straighten : undefined;
  const steps =
    straightening === undefined
      ? recipeSteps
      : {
          ...(recipeSteps ?? { turns: 0 as const, flip: false, greyscale: false }),
          straighten: straightening,
        };
  const mark =
    layout === undefined || marking === undefined
      ? undefined
      : marking.watermarkStep(layout, shownRegion, rendering.size);
  const post =
    mark === undefined
      ? steps
      : { ...(steps ?? { turns: 0 as const, flip: false, greyscale: false }), mark };
  if (listed) {
    const cached = await store
      .readIiifImage(source.organizationId, source.sha256, key)
      .catch(() => undefined);
    if (cached !== undefined) {
      return { ok: true, value: { jpeg: cached, canonical: rendering.canonical, cached: true } };
    }
  }
  const failed = failedBefore(source, Date.now());
  if (failed !== undefined) return { ok: false, problem: failed };
  // The scales the decoder may read this region at, when it can't read the whole picture.
  const scales = source.mediaType === "image/jpeg" ? regionScales(job).length : undefined;
  if (scales !== undefined && scales <= (scaledOnly.get(memoKey(source)) ?? -1)) {
    return { ok: false, problem: "unrenderable", renderCode: "too_large" };
  }
  if (renderer.renderRegion === undefined || signal?.aborted === true) {
    return { ok: false, problem: "busy" };
  }
  const fd = await store.openContentDescriptor(source.organizationId, source.sha256, source.size);
  if (fd === undefined) return { ok: false, problem: "missing_copy" };
  let result: Awaited<ReturnType<NonNullable<ThumbnailRenderer["renderRegion"]>>>;
  try {
    result = await renderer.renderRegion(source.mediaType, { fd }, job, signal, post);
  } catch {
    result = { ok: false, code: "failed" };
  } finally {
    closeSync(fd);
  }
  if (!result.ok) {
    // A JPEG too large to decode whole has its smaller renderings all the
    // same (T-074b3): one refused at this size says nothing of them (S-1570),
    // unless every scale was tried.
    const tooFine =
      result.code === "refused" &&
      result.why === "too_large" &&
      scales !== undefined &&
      scales < JPEG_SCALES.length;
    // A picture larger than a tile may be what didn't fit, not its scale.
    if (tooFine && (scales === 0 || job.width * job.height <= IIIF_TILE_WIDTH ** 2)) {
      const key = memoKey(source);
      remember(scaledOnly, key, Math.max(scales, scaledOnly.get(key) ?? 0));
    }
    const forGood = !tooFine && (result.code === "refused" || result.code === "killed");
    // Too large to make in process (T-111f): no rendering of this region
    // here, and not remembered, since it says nothing about the image's
    // other regions (a deep-zoom tile mustn't stop its smaller ones).
    const notHere = tooFine || result.code === "not_here";
    if (forGood || result.code === "timeout" || result.code === "lost") {
      remember(failures, memoKey(source), {
        until: forGood ? Infinity : Date.now() + RETRY_FAILED_MS,
      });
    }
    return {
      ok: false,
      problem: forGood || notHere ? "unrenderable" : "busy",
      renderCode: tooFine ? "too_large" : result.code,
    };
  }
  // Kept only while the disk has room above the uploads' reserve (S-079b):
  // a rendering is never worth an upload refused for space.
  if (listed && !(await store.lowOnSpace(result.jpeg.length).catch(() => true))) {
    await store
      .writeIiifImage(source.organizationId, source.sha256, key, result.jpeg)
      .catch(() => undefined);
  }
  return { ok: true, value: { jpeg: result.jpeg, canonical: rendering.canonical, cached: false } };
}
