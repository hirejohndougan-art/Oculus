/**
 * Thumbnails and zoom images without a child process (T-111f, D-243), for
 * hosts that refuse to let Oculus start one (the host check's "Image work",
 * D-234). The same decoders, the same strict walk and plan
 * (thumbnail-worker.ts), run in Oculus's own process with **smaller
 * limits**, because nothing outside the plan holds the memory here: there
 * is no decoder process to kill past `DECODE_MEMORY_CAP_BYTES`.
 *
 * - **Smaller limits** (`IN_PROCESS_LIMITS`, `IN_PROCESS_SOURCE_MAX_BYTES`):
 *   a file of at most 12 MiB, at most 16 megapixels and 10,000 pixels a
 *   side, and a decode planned at no more than 64 MiB (the decoder
 *   process's budget is 320 MiB, under a 384 MiB hard cap). A plan that
 *   misses by as much as the decoder process's cap allows for still stays
 *   below a shared host's per-process limit (about 130 MB measured on
 *   SiteGround). A large JPEG is still decoded at a scale, which the
 *   smaller budget chooses more often (and which is faster).
 * - **JPEG, PNG and GIF only.** WebP's decoder is WebAssembly, whose memory
 *   reserves address space a shared host may refuse (as it refused worker
 *   threads, D-241) and never gives back to the server: no WebP here.
 * - **Anything else is answered `not_here`**: too large for these limits,
 *   or a WebP. The file gets a placeholder saying a preview can't be made
 *   on this host, and it is tried again later (a day; the host may change),
 *   unlike a refusal, which is the image's own and remembered.
 * - **No worker threads, no WebAssembly, no child process**, and the file's
 *   size is read (`fstat`) before a byte of it.
 * - **One job at a time**, a short queue (`busy` past it), as the decoder
 *   process's renderer; the next job starts on a later turn of the event
 *   loop, so requests in between are answered. A decode itself runs to its
 *   end: the smaller limits are what bound its time.
 */
import { fstatSync, readSync } from "node:fs";
import {
  ImageRefused,
  THUMBNAIL_LIMITS,
  renderLogoPixels,
  renderRegion,
  renderThumbnail,
  type ImageLimits,
  type PostSteps,
  type RegionJob,
} from "./thumbnail-worker.js";
import type { RenderResult, ThumbnailRenderer, ThumbnailSource } from "./thumbnails.js";

/** What an image made in process may be: 16 megapixels, 10,000 pixels a side, a 64 MiB plan. */
export const IN_PROCESS_LIMITS: Required<ImageLimits> = Object.freeze({
  maxPixels: 16_000_000,
  maxSide: 10_000,
  budgetBytes: 64 * 1024 * 1024,
  // 67,108,864 units of scan work for a whole decode (S-172, D-251): each
  // block a scan visits weighs 8 plus its band's coefficients. Hostile
  // files of a thousand scans held jpeg-js's whole decode for 1 to 2.7
  // seconds at 240 to 570 million; real photographs decoded whole here
  // (about 1,500² at most) take under 20 million. A scaled decode is held
  // by the same number as its AC work limit instead.
  scanWork: 2 ** 26,
});

/** The largest file an image is made from in process (12 MiB): it is read whole. */
export const IN_PROCESS_SOURCE_MAX_BYTES = 12 * 1024 * 1024;

/**
 * The largest zoom region made in process (1 megapixel, as 1,024 × 1,024
 * tiles): a viewer asks for tiles, and a larger output would add its own
 * scaling and encoding on top of the decode.
 */
export const IN_PROCESS_REGION_MAX_PIXELS = 1_048_576;

/** The formats made in process: not WebP (see above). */
export const IN_PROCESS_TYPES: ReadonlySet<string> = new Set([
  "image/jpeg",
  "image/png",
  "image/gif",
]);

export interface InProcessRendererOptions {
  /** Jobs that may wait behind the running one (default 1). */
  readonly maxQueued?: number;
  /** Tests only: smaller limits still (never larger than `IN_PROCESS_LIMITS`). */
  readonly limits?: ImageLimits;
  /** Tests only: a smaller largest file. */
  readonly sourceMaxBytes?: number;
  /**
   * Whether zoom regions (IIIF) are made (default true). The public image
   * service's renderer turns them off: a visitor could otherwise hold the
   * event loop again and again, and in process nothing can stop a decode.
   */
  readonly regions?: boolean;
}

/** Reads the whole file on `fd` by position, or undefined when it is over `max` or changes. */
function readWhole(fd: number, max: number): Uint8Array | undefined {
  const size = fstatSync(fd).size;
  if (size > max) return undefined;
  const bytes = new Uint8Array(size);
  let filled = 0;
  while (filled < size) {
    const read = readSync(fd, bytes, filled, size - filled, filled);
    if (read === 0) break;
    filled += read;
  }
  if (filled !== size) throw new ImageRefused("truncated");
  return bytes;
}

/** The smaller of two sets of limits, side by side. */
function narrower(a: Required<ImageLimits>, b: ImageLimits | undefined): Required<ImageLimits> {
  if (b === undefined) return a;
  return Object.freeze({
    maxPixels: Math.min(a.maxPixels, b.maxPixels, THUMBNAIL_LIMITS.maxPixels),
    maxSide: Math.min(a.maxSide, b.maxSide, THUMBNAIL_LIMITS.maxSide),
    // Not a positive number: nothing is allowed, never the default budget.
    budgetBytes:
      b.budgetBytes === undefined
        ? a.budgetBytes
        : Number.isFinite(b.budgetBytes) && b.budgetBytes > 0
          ? Math.min(a.budgetBytes, b.budgetBytes)
          : 0,
    scanWork:
      b.scanWork === undefined
        ? a.scanWork
        : Number.isFinite(b.scanWork) && b.scanWork > 0
          ? Math.min(a.scanWork, b.scanWork)
          : 0,
  });
}

interface Pending {
  readonly format: string;
  readonly source: ThumbnailSource;
  readonly box: number;
  readonly region?: RegionJob;
  readonly post?: PostSteps;
  /** A logo's pixels (T-158d2b2b2) instead of a JPEG. */
  readonly logo?: true;
  readonly done: (result: RenderResult) => void;
}

/** A renderer that makes images in this process, within the smaller limits (T-111f). */
export function createInProcessRenderer(options: InProcessRendererOptions = {}): ThumbnailRenderer {
  const maxQueued = options.maxQueued ?? 1;
  const limits = narrower(IN_PROCESS_LIMITS, options.limits);
  const sourceMax = Math.min(
    options.sourceMaxBytes ?? IN_PROCESS_SOURCE_MAX_BYTES,
    IN_PROCESS_SOURCE_MAX_BYTES,
  );
  const queue: Pending[] = [];
  let working = false;
  let closed = false;

  async function run(job: Pending): Promise<RenderResult> {
    if (!IN_PROCESS_TYPES.has(job.format)) return { ok: false, code: "not_here" };
    if (job.region !== undefined && options.regions === false) {
      return { ok: false, code: "not_here" };
    }
    if (
      job.region !== undefined &&
      !(job.region.width * job.region.height <= IN_PROCESS_REGION_MAX_PIXELS)
    ) {
      return { ok: false, code: "not_here" };
    }
    let bytes: Uint8Array | undefined;
    try {
      bytes = job.source instanceof Uint8Array ? job.source : readWhole(job.source.fd, sourceMax);
    } catch (error) {
      return error instanceof ImageRefused
        ? { ok: false, code: "refused" }
        : { ok: false, code: "failed" };
    }
    if (bytes === undefined || bytes.byteLength > sourceMax) return { ok: false, code: "not_here" };
    try {
      if (job.logo === true) {
        const pixels = await renderLogoPixels(job.format, bytes, "planned", limits);
        return { ok: true, jpeg: new Uint8Array(0), pixels };
      }
      const jpeg =
        job.region === undefined
          ? await renderThumbnail(job.format, bytes, job.box, "planned", limits, job.post)
          : await renderRegion(job.format, bytes, job.region, "planned", limits, job.post);
      return { ok: true, jpeg };
    } catch (error) {
      if (error instanceof ImageRefused) {
        // Too large for these limits (it may fit a decoder process's), or
        // the image's own fault (the same everywhere: remembered).
        return error.message === "too_large"
          ? { ok: false, code: "not_here" }
          : { ok: false, code: "refused" };
      }
      // An allocation that failed, say: nothing about the image.
      return { ok: false, code: "failed" };
    }
  }

  function next(): void {
    if (working || closed) return;
    const job = queue.shift();
    if (job === undefined) return;
    working = true;
    // A later turn of the event loop, so what waits in between is answered.
    setImmediate(() => {
      // Closed meanwhile: nothing more is decoded.
      const work: Promise<RenderResult> = closed
        ? Promise.resolve({ ok: false, code: "busy" })
        : run(job);
      void work
        .catch((): RenderResult => ({ ok: false, code: "failed" }))
        .then((result) => {
          working = false;
          job.done(closed ? { ok: false, code: "busy" } : result);
          next();
        });
    });
  }

  function enqueue(job: Omit<Pending, "done">, signal?: AbortSignal): Promise<RenderResult> {
    if (closed || queue.length >= maxQueued || signal?.aborted === true) {
      return Promise.resolve({ ok: false, code: "busy" });
    }
    return new Promise<RenderResult>((resolve) => {
      const pending: Pending = {
        ...job,
        done: (result) => {
          signal?.removeEventListener("abort", leave);
          resolve(result);
        },
      };
      function leave(): void {
        const at = queue.indexOf(pending);
        if (at < 0) return;
        queue.splice(at, 1);
        pending.done({ ok: false, code: "busy" });
      }
      signal?.addEventListener("abort", leave, { once: true });
      queue.push(pending);
      next();
    });
  }

  return Object.freeze({
    render: (format: string, source: ThumbnailSource, box: number, post?: PostSteps) =>
      enqueue({ format, source, box, ...(post === undefined ? {} : { post }) }),
    renderLogo: (format: string, source: ThumbnailSource) =>
      enqueue({ format, source, box: 0, logo: true }),
    renderRegion: (
      format: string,
      source: ThumbnailSource,
      region: RegionJob,
      signal?: AbortSignal,
      post?: PostSteps,
    ) =>
      // With regions off (visitors' IIIF), nothing is made, the whole image
      // at a listed size included: a decode in a visitor's request can't be
      // stopped, and since S-185 the item page shows the original file
      // there instead (S-191, D-250).
      options.regions === false
        ? Promise.resolve<RenderResult>({ ok: false, code: "not_here" })
        : enqueue(
            {
              format,
              source,
              box: 0,
              region: Object.freeze({ ...region }),
              ...(post === undefined ? {} : { post }),
            },
            signal,
          ),
    processesStarted: () => 0,
    where: () => Promise.resolve("in-process" as const),
    close(): Promise<void> {
      closed = true;
      for (const pending of queue.splice(0)) pending.done({ ok: false, code: "busy" });
      return Promise.resolve();
    },
  });
}

/** How images are made: in a decoder process (D-097) or in this process (T-111f). */
export type ImageWork = "process" | "in-process";

export interface ChosenRendererOptions {
  /** Which way, asked when the first job comes and again after `recheckMs`. */
  readonly choose: () => Promise<ImageWork>;
  readonly process: () => ThumbnailRenderer;
  readonly inProcess: () => ThumbnailRenderer;
  /** How long a choice holds (default 10 minutes). */
  readonly recheckMs?: number;
  /**
   * How long this process makes images in process after its own decoder
   * processes were refused twice in a row, whatever the saved check says
   * (default 1 hour; S-172, D-251).
   */
  readonly refusedHoldMs?: number;
  /** Tests only: the clock. */
  readonly now?: () => number;
}

/**
 * A renderer that asks which way images are made here (the host check's
 * saved result, D-239) and uses that one, asking again now and then, so a
 * host that starts or stops allowing child processes is followed. A choice
 * that can't be made (the database unreachable, say) keeps the last, or
 * the decoder process at first. Each renderer is made once, when first
 * chosen, and both are closed with it.
 *
 * The saved check is install-wide: where several hosts share one database,
 * the last host checked decides for all (S-172). So this process's own
 * finding comes first in one direction: when its decoder processes are
 * refused twice in a row (`notStarted`), it makes images in process for
 * `refusedHoldMs`, then tries a decoder process again. The other direction
 * (a host told "in process" that could start one) only costs the smaller
 * limits; `OCULUS_IMAGE_WORK=process` on that host chooses it (D-251).
 */
export function createChosenRenderer(options: ChosenRendererOptions): ThumbnailRenderer {
  const recheckMs = options.recheckMs ?? 10 * 60_000;
  const refusedHoldMs = options.refusedHoldMs ?? 60 * 60_000;
  const now = options.now ?? Date.now;
  /** Decoder processes refused in a row here, and until when that holds (S-172). */
  let refusedInARow = 0;
  let refusedUntil = Number.NEGATIVE_INFINITY;
  let chosen: ImageWork = "process";
  let chosenAt = Number.NEGATIVE_INFINITY;
  let choosing: Promise<void> | undefined;
  let processRenderer: ThumbnailRenderer | undefined;
  let inProcessRenderer: ThumbnailRenderer | undefined;
  let closed = false;

  async function current(): Promise<ThumbnailRenderer> {
    if (now() - chosenAt >= recheckMs) {
      choosing ??= options
        .choose()
        .then(
          (way) => {
            chosen = way === "in-process" ? "in-process" : "process";
          },
          () => undefined,
        )
        .finally(() => {
          chosenAt = now();
          choosing = undefined;
        });
      await choosing;
    }
    if (chosen === "in-process" || now() < refusedUntil) {
      return (inProcessRenderer ??= options.inProcess());
    }
    return (processRenderer ??= options.process());
  }

  /** Counts this process's own refused decoder processes (S-172). */
  const watched = (renderer: ThumbnailRenderer, result: RenderResult): RenderResult => {
    if (renderer !== processRenderer) return result;
    if (!result.ok && result.notStarted === true) {
      refusedInARow++;
      if (refusedInARow >= 2) {
        refusedInARow = 0;
        refusedUntil = now() + refusedHoldMs;
      }
    } else if (result.ok || result.code !== "busy") {
      refusedInARow = 0;
    }
    return result;
  };

  const busy: RenderResult = { ok: false, code: "busy" };
  const isClosed = (): boolean => closed;
  return Object.freeze({
    async render(
      format: string,
      source: ThumbnailSource,
      box: number,
      post?: PostSteps,
    ): Promise<RenderResult> {
      if (closed) return busy;
      const renderer = await current();
      // Closed while choosing: nothing more is started.
      return isClosed()
        ? busy
        : watched(renderer, await renderer.render(format, source, box, post));
    },
    async renderRegion(
      format: string,
      source: ThumbnailSource,
      region: RegionJob,
      signal?: AbortSignal,
      post?: PostSteps,
    ): Promise<RenderResult> {
      if (closed) return busy;
      const renderer = await current();
      if (isClosed() || renderer.renderRegion === undefined) return busy;
      return watched(renderer, await renderer.renderRegion(format, source, region, signal, post));
    },
    async renderLogo(format: string, source: ThumbnailSource): Promise<RenderResult> {
      if (closed) return busy;
      const renderer = await current();
      if (isClosed() || renderer.renderLogo === undefined) return busy;
      return watched(renderer, await renderer.renderLogo(format, source));
    },
    processesStarted: () => processRenderer?.processesStarted() ?? 0,
    // Chosen first if it hasn't been (a cached answer comes before any render).
    where: async () => {
      await current();
      return chosen === "in-process" || now() < refusedUntil ? "in-process" : "process";
    },
    async close(): Promise<void> {
      closed = true;
      await Promise.all([processRenderer?.close(), inProcessRenderer?.close()]);
    },
  });
}
