/**
 * Thumbnails a visitor's page wanted, made in the background (S-194, D-270).
 *
 * The public sites' picture cards (Browse, Recent additions, the home
 * page's cards) show a record's image at about 480 pixels: the staff
 * "medium" thumbnail (M-003's cache, `THUMBNAIL_BOXES.medium`), the same
 * rendering of the same content, cached beside the copies. A visitor's
 * request never makes one: on a miss it is served the original file and
 * leaves a note (`FileStore.wantThumbnail`). This pass, run by the
 * background job (the cron run in one-request mode, a timer on a server
 * that stays up), makes the wanted ones a few at a time with the staff
 * renderer (a decoder process where the host allows one, in Oculus's own
 * process otherwise, never in a request) and caches each result the way
 * the staff thumbnail route does:
 *
 * - a JPEG: cached, the note dropped;
 * - refused, or killed past the memory cap: `none` (never tried again);
 * - too slow or lost: `timeout`; too large to make in process: `not_here`
 *   (both tried again after `THUMBNAIL_RETRY_MS`, when a visitor's page
 *   asks again);
 * - busy: the note stays for the next pass, and the pass stops for that
 *   organization (the renderer is full);
 * - a decoder process that never started: as busy, not counted;
 * - failed after starting, for a reason that says nothing about the image
 *   (a crash, an allocation): the note counts the attempt and stays, and
 *   the pass stops for that organization; after `WANTED_ATTEMPTS` passes it
 *   is cached as `timeout` (tried again after `THUMBNAIL_RETRY_MS`), so one
 *   content that always fails is neither decoded every pass for ever nor
 *   holds up the others for more than a few passes (independent review).
 *
 * A site logo's watermark cells (T-158d2b2b2) are made the same way too:
 * a note for the size `logo` (`LOGO_CELLS_SIZE`) is decoded with its
 * transparency (`renderLogo`), reduced to cells (core's `logoCells`) and
 * kept beside the thumbnails (`writeLogoCells`); one that draws nothing
 * is remembered as `none`, and the name is drawn instead.
 *
 * Capped public copies (T-158c) are made the same way: a note for the
 * size `cap<side>` (`cappedCopySize`) is the whole adjusted picture fitted
 * to the cap, kept beside the thumbnails under the same names.
 *
 * A note whose copy has gone, or whose thumbnail is already cached, is
 * dropped. Nothing here decides what is public: the card's route checks
 * that before it serves a cached thumbnail, and a thumbnail of a content
 * is the same for every record that holds it.
 */
import { closeSync } from "node:fs";
import type { OrganizationId } from "@oculus/core";
import { LOGO_CELLS_SIZE, thumbnailAdjustKeyOf, type FileStore } from "./file-store.js";
import { cappedCopySide, MAX_THUMBNAIL_SOURCE_BYTES, THUMBNAIL_RETRY_MS } from "./files.js";
import { THUMBNAIL_BOXES, THUMBNAIL_TYPES } from "./thumbnail-worker.js";
import type { RenderResult, ThumbnailRenderer } from "./thumbnails.js";

/** The size a public card shows (S-194): the staff medium thumbnail, a 480-pixel box. */
export const CARD_THUMBNAIL_SIZE = "medium";

/** The most wanted thumbnails one pass makes for one organization. */
export const WANTED_PER_PASS = 24;

/** Failed attempts on one note before it waits as a timeout (S-194). */
export const WANTED_ATTEMPTS = 3;

export interface WantedThumbnailsPass {
  /** Made and cached. */
  readonly made: number;
  /** Cached as none, timeout or not here (each a placeholder for a while or for good). */
  readonly marked: number;
  /** Left for a later pass (busy, or a failure that says nothing about the image). */
  readonly left: number;
}

export interface WantedThumbnailsOptions {
  readonly store: FileStore;
  readonly renderer: ThumbnailRenderer;
  readonly organizations: readonly OrganizationId[];
  /** At most this many for each organization (default `WANTED_PER_PASS`). */
  readonly perOrganization?: number;
  /** Stops between images when aborted (the job closing). */
  readonly signal?: AbortSignal;
  /** Tests only: the clock. */
  readonly now?: () => number;
}

/** A logo decoded for its cells (T-158d2b2b2); a renderer without the job never gets here. */
async function logoPixels(
  renderer: ThumbnailRenderer,
  mediaType: string,
  fd: number,
): Promise<RenderResult> {
  return renderer.renderLogo === undefined
    ? { ok: false, code: "failed" }
    : renderer.renderLogo(mediaType, { fd });
}

/** Makes the wanted thumbnails of each organization, a few at a time (S-194). */
export async function makeWantedThumbnails(
  options: WantedThumbnailsOptions,
): Promise<WantedThumbnailsPass> {
  const { store, renderer } = options;
  const now = options.now ?? Date.now;
  const max = options.perOrganization ?? WANTED_PER_PASS;
  let made = 0;
  let marked = 0;
  let left = 0;
  // Read afresh each time (a pass is long; the job may close meanwhile).
  const aborted = (): boolean => options.signal?.aborted === true;
  for (const organizationId of new Set(options.organizations)) {
    if (aborted()) break;
    const wanted = await store.wantedThumbnails(organizationId, max);
    let stopped = false;
    for (const want of wanted) {
      // Closing, or the renderer busy or failing: the rest wait for the next pass.
      if (stopped || aborted()) {
        left++;
        continue;
      }
      const drop = (): Promise<void> =>
        store
          .dropWantedThumbnail(organizationId, want.sha256, want.size, want.adjust, want.mark)
          .catch(() => undefined);
      // A site logo's watermark cells (T-158d2b2b2): no recipe, no mark.
      const logo = want.size === LOGO_CELLS_SIZE;
      // Named with the note's recipe (S-437b3).
      const adjustKey = logo ? "" : await thumbnailAdjustKeyOf(want.adjust, want.mark);
      // A capped public copy (T-158c) is the whole adjusted picture fitted to its cap.
      const box = logo
        ? 0
        : Object.hasOwn(THUMBNAIL_BOXES, want.size)
          ? THUMBNAIL_BOXES[want.size as keyof typeof THUMBNAIL_BOXES]
          : cappedCopySide(want.size);
      if (
        (logo &&
          (want.adjust !== undefined ||
            want.mark !== undefined ||
            store.readLogoCells === undefined ||
            store.writeLogoCells === undefined ||
            renderer.renderLogo === undefined)) ||
        box === undefined ||
        !THUMBNAIL_TYPES.has(want.mediaType) ||
        want.bytes > MAX_THUMBNAIL_SOURCE_BYTES
      ) {
        await drop();
        continue;
      }
      if (
        logo &&
        (await store.readLogoCells?.(organizationId, want.sha256).catch(() => undefined))
      ) {
        // Made already.
        await drop();
        continue;
      }
      const cached = await store
        .readThumbnail(organizationId, want.sha256, want.size, adjustKey)
        .catch(() => undefined);
      // Made already, or a placeholder that still holds: nothing to do.
      if (
        cached instanceof Uint8Array ||
        cached === "none" ||
        (cached !== undefined && now() - cached.timedOutAt < THUMBNAIL_RETRY_MS)
      ) {
        await drop();
        continue;
      }
      const fd = await store
        .openContentDescriptor(organizationId, want.sha256, want.bytes)
        .catch(() => undefined);
      if (fd === undefined) {
        // The copy has gone (or isn't right): nothing to make it from.
        await drop();
        continue;
      }
      // Loaded only when a thumbnail is made (never at start-up).
      const { renderAdjustedThumbnail } = await import("./adjusted-thumbnails.js");
      let result: Awaited<ReturnType<typeof renderAdjustedThumbnail>>;
      try {
        result = logo
          ? await logoPixels(renderer, want.mediaType, fd)
          : await renderAdjustedThumbnail({
              renderer,
              store,
              organizationId,
              sha256: want.sha256,
              bytes: want.bytes,
              mediaType: want.mediaType,
              fd,
              box,
              adjust: want.adjust,
              mark: want.mark,
            });
      } catch {
        result = { ok: false, code: "failed" };
      } finally {
        closeSync(fd);
      }
      const keep = async (what: Uint8Array | "none" | "timeout" | "not_here"): Promise<void> => {
        const bytes = typeof what === "string" ? 0 : what.byteLength;
        // Not when the disk is down to the uploads' reserve (S-079b).
        if (await store.lowOnSpace(bytes).catch(() => true)) return;
        await store
          .writeThumbnail(organizationId, want.sha256, want.size, what, adjustKey)
          .catch(() => undefined);
      };
      if (result.ok && logo) {
        // The logo's cells (core's `logoCells`, loaded only here); a logo
        // that draws nothing is remembered as such, and the name is drawn.
        const { logoCells } = await import("@oculus/core/watermark");
        const pixels = result.pixels;
        const cells =
          pixels === undefined ? [] : logoCells(pixels.width, pixels.height, pixels.data);
        if (cells.length === 0) {
          await keep("none");
        } else if (!(await store.lowOnSpace(4096).catch(() => true))) {
          await store.writeLogoCells?.(organizationId, want.sha256, cells).catch(() => undefined);
        }
        await drop();
        made++;
        continue;
      }
      if (result.ok) {
        await keep(result.jpeg);
        await drop();
        made++;
        continue;
      }
      switch (result.code) {
        case "bad_adjustment":
          // A crop that doesn't fit the file: nothing to make, nothing remembered.
          await drop();
          marked++;
          break;
        case "refused":
        case "killed":
          await keep("none");
          await drop();
          marked++;
          break;
        case "timeout":
        case "lost":
          await keep("timeout");
          await drop();
          marked++;
          break;
        case "not_here":
          await keep("not_here");
          await drop();
          marked++;
          break;
        case "busy":
          // Full: tried again on the next pass, and nothing more is started in this one.
          left++;
          stopped = true;
          break;
        default:
          // A decoder process that never started is the host's trouble, not
          // this image's: not counted, as busy (review).
          if (result.notStarted === true) {
            left++;
            stopped = true;
            break;
          }
          // Failed after starting, saying nothing about the image: counted,
          // and after a few passes it waits as a timeout does. Nothing more
          // is started in this pass, so a passing trouble costs one attempt
          // on one note, never on every note (review).
          if (want.attempts + 1 >= WANTED_ATTEMPTS) {
            await keep("timeout");
            await drop();
            marked++;
          } else {
            await store
              .failedWantedThumbnail(organizationId, want.sha256, want.size, want)
              .catch(() => undefined);
            left++;
          }
          stopped = true;
      }
    }
  }
  return { made, marked, left };
}
