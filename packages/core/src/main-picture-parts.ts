/**
 * The part of a picture that stands in a card's frame (S-2880, D-1440). The
 * frame is upright, four wide to five high, like a photo print. A part is a
 * box in fractions of the picture as it is shown (turned and cropped by its
 * recipe, D-430), four decimals at most, as a tag's box is.
 *
 * Imports nothing at run time, so the admin's bundle can use it; what staff
 * send is checked by main-pictures.ts. Never throws.
 */
import type { TagRegion } from "./photo-tags.js";

/** The frame's width over its height. */
export const MAIN_PICTURE_SHAPE = 4 / 5;

/** How much wider than a tagged person's box the part shown around them is. */
const AROUND = 1.8;

interface Size {
  readonly width: number;
  readonly height: number;
}

const four = (value: number): number =>
  Math.round(Math.min(1, Math.max(0, value)) * 10_000) / 10_000;

/**
 * The part `width` pixels wide with the frame's shape, its middle as near
 * (`x`, `y`) as the picture allows; never wider or higher than the picture.
 */
export function partAt(size: Size, x: number, y: number, width: number): TagRegion {
  const most = Math.min(size.width, size.height * MAIN_PICTURE_SHAPE);
  const w = Math.max(1, Math.min(most, width));
  const h = w / MAIN_PICTURE_SHAPE;
  const left = Math.min(size.width - w, Math.max(0, x - w / 2));
  const top = Math.min(size.height - h, Math.max(0, y - h / 2));
  const fx = four(left / size.width);
  const fy = four(top / size.height);
  return Object.freeze({
    x: fx,
    y: fy,
    w: Math.min(four(w / size.width), four(1 - fx)),
    h: Math.min(four(h / size.height), four(1 - fy)),
  });
}

/** The part shown when nobody chose one: as much as the frame holds, from the middle. */
export function middlePart(size: Size): TagRegion {
  return partAt(size, size.width / 2, size.height / 2, size.width);
}

/** The part shown around a tagged person's box (in fractions of the same picture). */
export function partAround(size: Size, box: TagRegion): TagRegion {
  const w = box.w * size.width;
  const h = box.h * size.height;
  return partAt(
    size,
    (box.x + box.w / 2) * size.width,
    (box.y + box.h / 2) * size.height,
    AROUND * Math.max(w, h * MAIN_PICTURE_SHAPE),
  );
}
