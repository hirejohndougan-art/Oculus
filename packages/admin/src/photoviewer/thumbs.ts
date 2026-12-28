/**
 * The address of a picture's small copy (S-2780). The server makes it with
 * the picture's recipe, at the same address whatever the recipe, so the
 * recipe's own name goes on the end: once a turn is saved the browser asks
 * for the picture again instead of showing the one it kept.
 */
import { imageAdjustmentKey, type ImageAdjustment } from "@oculus/core/image-adjustments";
import { fileUrl } from "../records/FileViewer";

export function thumbUrl(
  recordId: string,
  fileId: string,
  adjust: ImageAdjustment | undefined,
): string {
  const shown = adjust === undefined ? "" : imageAdjustmentKey(adjust);
  return `${fileUrl(recordId, fileId, "thumbnail")}?size=medium${
    shown === "" ? "" : `&as=${encodeURIComponent(shown)}`
  }`;
}
