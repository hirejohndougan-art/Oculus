/**
 * Thumbnails of an adjusted picture (S-437b3, D-430).
 *
 * A file's recipe (rotate, flip, crop, tone) is applied to its thumbnails
 * as the image service applies it to renderings: the original is never
 * changed, and a thumbnail is cached under the recipe's own name
 * (`thumbnailAdjustKey`), so a changed recipe never meets an old
 * thumbnail and nothing has to be cleared by hand.
 *
 * - **No recipe:** the thumbnail is made as before (`render`), and cached
 *   under the content's plain name.
 * - **Orientation and tone only:** the same `render`, with the recipe's
 *   post steps (`imagePostSteps`) done by the decoder.
 * - **A crop:** a region job of the original (the crop mapped back by
 *   `imageSourceRegion`), fitted to the box, turned and toned by the
 *   decoder. It needs the original's size, read from the file's header; a
 *   crop that doesn't fit the file (a recipe moved to another file) makes
 *   no thumbnail (`bad_adjustment`), never a guess, and nothing is
 *   remembered for it (markers stay per content).
 * - **A watermark (T-158d2):** drawn last by the decoder, laid out on the
 *   thumbnail's own size (read from the header), and named with the
 *   recipe (`thumbnailAdjustKey`'s mark key).
 */
import { createHash } from "node:crypto";
import { type OrganizationId } from "@oculus/core";
import {
  adjustedImageSize,
  imageAdjustmentKey,
  imagePostSteps,
  imageSourceRegion,
  NO_IMAGE_ADJUSTMENT,
  type ImageAdjustment,
} from "@oculus/core/image-adjustments";
import type { FileStore, ThumbnailMark } from "./file-store.js";
import {
  fitInBox,
  imageDimensions,
  THUMBNAIL_HEADER_BYTES,
  THUMBNAIL_LIMITS,
  withinLimits,
  type MarkStep,
} from "./thumbnail-worker.js";
import type { RenderResult, ThumbnailRenderer } from "./thumbnails.js";

/**
 * The name part a thumbnail of this recipe is cached under: `""` for none
 * (or a recipe that changes nothing), otherwise `k` and 24 hex digits of
 * the SHA-256 of the recipe's key, so a file name stays short and fixed in
 * form whatever the recipe holds.
 */
export function thumbnailAdjustKey(
  adjust: ImageAdjustment | undefined,
  /** A watermark's key (T-158d2, core's `watermarkKey`), named with the recipe's. */
  markKey = "",
): string {
  const recipe = adjust === undefined ? "" : imageAdjustmentKey(adjust);
  if (recipe === "" && markKey === "") return "";
  const key = markKey === "" ? recipe : `${recipe}\n${markKey}`;
  return `k${createHash("sha256").update(key).digest("hex").slice(0, 24)}`;
}

/** What `renderAdjustedThumbnail` gives: the renderer's answer, or a recipe that doesn't fit. */
export type AdjustedRenderResult =
  RenderResult | { readonly ok: false; readonly code: "bad_adjustment" };

/**
 * Renders a thumbnail of a stored image fitted to `box`, with its recipe
 * applied (see the module's notes) and a watermark drawn on it (T-158d2,
 * laid out on the thumbnail itself). `fd` is open on the copy (the caller
 * closes it); the header is read through the store only for a crop, a
 * straightening or a watermark.
 */
export async function renderAdjustedThumbnail(input: {
  readonly renderer: ThumbnailRenderer;
  readonly store: FileStore;
  readonly organizationId: OrganizationId;
  readonly sha256: string;
  readonly bytes: number;
  readonly mediaType: string;
  readonly fd: number;
  readonly box: number;
  readonly adjust?: ImageAdjustment | undefined;
  readonly mark?: ThumbnailMark | undefined;
}): Promise<AdjustedRenderResult> {
  const { renderer, adjust, mark } = input;
  const recipePost = adjust === undefined ? undefined : imagePostSteps(adjust);
  const region = adjust !== undefined && (adjust.crop !== undefined || (adjust.angle ?? 0) !== 0);
  // No crop, straightening or watermark: a plain thumbnail, no header read.
  if (!region && mark === undefined) {
    return renderer.render(input.mediaType, { fd: input.fd }, input.box, recipePost);
  }
  const head = await input.store.readContent(
    input.organizationId,
    input.sha256,
    input.bytes,
    THUMBNAIL_HEADER_BYTES,
  );
  if (head === undefined) return { ok: false, code: "failed" };
  const original = imageDimensions(input.mediaType, head);
  if (original === undefined || original.width < 1 || original.height < 1) {
    return { ok: false, code: "refused" };
  }
  if (!withinLimits(original, THUMBNAIL_LIMITS)) return { ok: false, code: "refused" };
  const recipe = adjust ?? NO_IMAGE_ADJUSTMENT;
  const adjusted = adjustedImageSize(recipe, original);
  if (adjusted === undefined) return { ok: false, code: "bad_adjustment" };
  const fitted = fitInBox(adjusted.width, adjusted.height, input.box);
  // The watermark, laid out on the finished thumbnail (loaded only for one).
  let markStep: MarkStep | undefined;
  if (mark !== undefined) {
    const { markLayout } = await import("@oculus/core/watermark");
    // The logo's cells when the mark is a logo's and they are made (T-158d2b2b2).
    const layout = markLayout(mark.text, mark.mark, fitted, mark.logo?.cells);
    if (layout !== undefined) {
      markStep = {
        cells: layout.cells,
        x: layout.x,
        y: layout.y,
        dotX: layout.dot,
        dotY: layout.dot,
        opacity: layout.opacity,
      };
    }
  }
  const base = recipePost ?? { turns: 0 as const, flip: false, greyscale: false };
  if (!region) {
    return renderer.render(
      input.mediaType,
      { fd: input.fd },
      input.box,
      markStep === undefined ? recipePost : { ...base, mark: markStep },
    );
  }
  const mapped = imageSourceRegion(
    recipe,
    original,
    { x: 0, y: 0, width: adjusted.width, height: adjusted.height },
    fitted.width,
    fitted.height,
  );
  if (mapped === undefined) return { ok: false, code: "bad_adjustment" };
  // A renderer without region jobs can't crop: no thumbnail rather than an uncropped one.
  if (renderer.renderRegion === undefined) return { ok: false, code: "failed" };
  const post =
    mapped.straighten === undefined && markStep === undefined
      ? recipePost
      : {
          ...base,
          ...(mapped.straighten === undefined ? {} : { straighten: mapped.straighten }),
          ...(markStep === undefined ? {} : { mark: markStep }),
        };
  return renderer.renderRegion(
    input.mediaType,
    { fd: input.fd },
    {
      x: mapped.region.x,
      y: mapped.region.y,
      w: mapped.region.width,
      h: mapped.region.height,
      width: mapped.width,
      height: mapped.height,
    },
    undefined,
    post,
  );
}
