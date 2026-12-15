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
 */
import { createHash } from "node:crypto";
import { type OrganizationId } from "@oculus/core";
import {
  adjustedImageSize,
  imageAdjustmentKey,
  imagePostSteps,
  imageSourceRegion,
  type ImageAdjustment,
} from "@oculus/core/image-adjustments";
import type { FileStore } from "./file-store.js";
import {
  fitInBox,
  imageDimensions,
  THUMBNAIL_HEADER_BYTES,
  THUMBNAIL_LIMITS,
  withinLimits,
} from "./thumbnail-worker.js";
import type { RenderResult, ThumbnailRenderer } from "./thumbnails.js";

/**
 * The name part a thumbnail of this recipe is cached under: `""` for none
 * (or a recipe that changes nothing), otherwise `k` and 24 hex digits of
 * the SHA-256 of the recipe's key, so a file name stays short and fixed in
 * form whatever the recipe holds.
 */
export function thumbnailAdjustKey(adjust: ImageAdjustment | undefined): string {
  if (adjust === undefined) return "";
  const key = imageAdjustmentKey(adjust);
  if (key === "") return "";
  return `k${createHash("sha256").update(key).digest("hex").slice(0, 24)}`;
}

/** What `renderAdjustedThumbnail` gives: the renderer's answer, or a recipe that doesn't fit. */
export type AdjustedRenderResult =
  RenderResult | { readonly ok: false; readonly code: "bad_adjustment" };

/**
 * Renders a thumbnail of a stored image fitted to `box`, with its recipe
 * applied (see the module's notes). `fd` is open on the copy (the caller
 * closes it); the header is read through the store only for a crop.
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
}): Promise<AdjustedRenderResult> {
  const { renderer, adjust } = input;
  const post = adjust === undefined ? undefined : imagePostSteps(adjust);
  // A crop or a straightening (S-437d) is a region job; anything else a plain thumbnail.
  if (adjust === undefined || (adjust.crop === undefined && (adjust.angle ?? 0) === 0)) {
    return renderer.render(input.mediaType, { fd: input.fd }, input.box, post);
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
  const adjusted = adjustedImageSize(adjust, original);
  if (adjusted === undefined) return { ok: false, code: "bad_adjustment" };
  const fitted = fitInBox(adjusted.width, adjusted.height, input.box);
  const mapped = imageSourceRegion(
    adjust,
    original,
    { x: 0, y: 0, width: adjusted.width, height: adjusted.height },
    fitted.width,
    fitted.height,
  );
  if (mapped === undefined) return { ok: false, code: "bad_adjustment" };
  // A renderer without region jobs can't crop: no thumbnail rather than an uncropped one.
  if (renderer.renderRegion === undefined) return { ok: false, code: "failed" };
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
    mapped.straighten === undefined
      ? post
      : {
          ...(post ?? { turns: 0, flip: false, greyscale: false }),
          straighten: mapped.straighten,
        },
  );
}
