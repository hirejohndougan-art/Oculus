/**
 * A photo's recipe in the admin (S-437c, S-2790): what is sent to keep one,
 * the name it is cached under, and turning by hand. The rest is core's
 * (image-adjustments.ts).
 */
import type { ImageAdjustment } from "@oculus/core/image-adjustments";

export const imageAdjustmentsKey = (recordId: string) =>
  ["record", recordId, "image-adjustments"] as const;

/** The recipe as the server stores it: only what differs from no change. */
export function recipeJson(a: ImageAdjustment): Record<string, unknown> {
  const out: Record<string, unknown> = {};
  if (a.turns !== 0) out.turns = a.turns;
  if (a.flip) out.flip = true;
  if (a.angle !== undefined && a.angle !== 0) out.angle = a.angle;
  if (a.crop !== undefined) out.crop = { ...a.crop };
  if (a.greyscale) out.greyscale = true;
  if (a.levels !== undefined) out.levels = { ...a.levels };
  if (a.brightness !== 0) out.brightness = a.brightness;
  if (a.contrast !== 0) out.contrast = a.contrast;
  if (a.invert) out.invert = true;
  return out;
}

/** `a` turned by hand to `angle`: a turned photo is cut again, so its crop comes off (S-437d). */
export function turnedTo(a: ImageAdjustment, angle: number): ImageAdjustment {
  const rounded = Math.round(angle * 100) / 100;
  return {
    turns: a.turns,
    flip: a.flip,
    ...(rounded === 0 ? {} : { angle: rounded }),
    brightness: a.brightness,
    contrast: a.contrast,
    invert: a.invert,
    greyscale: a.greyscale,
    ...(a.levels === undefined ? {} : { levels: a.levels }),
  };
}
