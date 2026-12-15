/**
 * A site logo as a watermark (T-158d2b2b2), for the public routes and pages.
 *
 * Loaded with `import()` only where a picture's watermark is the logo's,
 * never at one-request start-up.
 *
 * The logo is drawn from its watermark cells (core's `logoCells`), which the
 * background job's wanted-pictures pass makes from the logo's stored copy
 * with the decoder and keeps beside the thumbnails, by the logo's content.
 * A visitor's request never decodes anything: when the cells aren't made
 * yet it leaves a note for the job (best effort) and the name is drawn
 * meanwhile, as it is for a site with no logo, a logo the decoders can't
 * read, one that draws nothing, or one the public may not be sent (its scan
 * state, as `/site/logo`).
 */
import type { OrganizationId } from "@oculus/core";
import type { ImageWatermark } from "@oculus/core/image-rights";
import type { PublicSiteMedia } from "@oculus/db";
import {
  LOGO_CELLS_SIZE,
  shownScanState,
  THUMBNAIL_RETRY_MS,
  THUMBNAIL_TYPES,
  type FileStore,
  type LogoMark,
  type ThumbnailMark,
} from "@oculus/service";

/** Whether the public may be sent the logo: as staff may open a file (D-113), as `/site/logo`. */
function logoServed(logo: PublicSiteMedia, scanLimitBytes: number | undefined): boolean {
  const state = shownScanState(
    scanLimitBytes !== undefined,
    logo.scan,
    scanLimitBytes === undefined ? undefined : { bytes: logo.size, scanLimit: scanLimitBytes },
  );
  return (
    state === "clean" ||
    state === "not_scanned" ||
    state === "not_yet_scanned" ||
    state === "too_large_to_scan"
  );
}

/**
 * The site logo's watermark cells, or `undefined` (the name is drawn): read
 * from beside the thumbnails, or a note left for the background job when
 * they aren't made and no earlier attempt said they can't be (for good, or
 * for a while).
 */
export async function logoMarkOf(
  store: FileStore,
  organizationId: OrganizationId,
  logo: PublicSiteMedia | null | undefined,
  scanLimitBytes: number | undefined,
  now: number = Date.now(),
): Promise<LogoMark | undefined> {
  if (
    logo === null ||
    logo === undefined ||
    store.readLogoCells === undefined ||
    !THUMBNAIL_TYPES.has(logo.mediaType) ||
    !logoServed(logo, scanLimitBytes)
  ) {
    return undefined;
  }
  const cells = await store.readLogoCells(organizationId, logo.sha256).catch(() => undefined);
  if (cells !== undefined) return { sha256: logo.sha256, cells };
  const cached = await store
    .readThumbnail(organizationId, logo.sha256, LOGO_CELLS_SIZE)
    .catch(() => undefined);
  const waiting =
    cached === "none" ||
    (cached !== undefined &&
      !(cached instanceof Uint8Array) &&
      now - cached.timedOutAt < THUMBNAIL_RETRY_MS);
  if (!waiting) {
    await store
      .wantThumbnail(organizationId, logo.sha256, LOGO_CELLS_SIZE, {
        mediaType: logo.mediaType,
        bytes: logo.size,
      })
      .catch(() => undefined);
  }
  return undefined;
}

/**
 * The watermark a public picture is drawn with: the text (the site's
 * name) and the mark, with the logo's cells when the mark is the logo's
 * and they are made. A file another organization holds (a shared item)
 * gets the name: its thumbnails' notes are kept in that organization's
 * store, where the showing site's logo isn't (decision, N3, T-158d2b2b2).
 */
export async function pictureMarkOf(input: {
  readonly store: FileStore;
  readonly text: string;
  readonly mark: ImageWatermark;
  /** The showing site's organization, and the file's. */
  readonly organizationId: OrganizationId;
  readonly owner: OrganizationId;
  /** The showing site's logo, read only when the mark is the logo's. */
  readonly logo: () => Promise<PublicSiteMedia | null | undefined>;
  readonly scanLimitBytes: number | undefined;
}): Promise<ThumbnailMark> {
  const plain: ThumbnailMark = { text: input.text, mark: input.mark };
  if (input.mark.kind !== "logo" || input.owner !== input.organizationId) return plain;
  const logo = await logoMarkOf(
    input.store,
    input.organizationId,
    await input.logo().catch(() => undefined),
    input.scanLimitBytes,
  );
  return logo === undefined ? plain : { ...plain, logo };
}
