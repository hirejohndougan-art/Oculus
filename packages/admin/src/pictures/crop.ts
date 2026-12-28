/**
 * Turning, flipping and cropping one of the site's own pictures (S-2810):
 * where the kept part is, in the picture as it is after turning. Pure.
 */
export const SHAPES = Object.freeze({
  whole: undefined,
  square: 1,
  wide: 16 / 9,
  classic: 4 / 3,
  tall: 3 / 4,
});
export type Shape = keyof typeof SHAPES;

export interface Edit {
  /** Quarter turns to the right, 0 to 3. */
  readonly turns: number;
  readonly flipped: boolean;
  readonly shape: Shape;
  /** How much of the largest such shape is kept, 20 to 100. */
  readonly size: number;
  /** Where the kept part is, across and down: 0 to 100. */
  readonly across: number;
  readonly down: number;
}
export const UNCHANGED: Edit = Object.freeze({
  turns: 0,
  flipped: false,
  shape: "whole",
  size: 100,
  across: 50,
  down: 50,
});
export const isUnchanged = (edit: Edit): boolean =>
  edit.turns === 0 && !edit.flipped && edit.shape === "whole" && edit.size === 100;

export interface Kept {
  /** The turned picture's size, and the part of it that is kept, in whole pixels. */
  readonly width: number;
  readonly height: number;
  readonly x: number;
  readonly y: number;
  readonly w: number;
  readonly h: number;
}

export function keptPart(naturalWidth: number, naturalHeight: number, edit: Edit): Kept {
  const sideways = edit.turns % 2 === 1;
  const width = sideways ? naturalHeight : naturalWidth;
  const height = sideways ? naturalWidth : naturalHeight;
  const ratio = SHAPES[edit.shape] ?? width / height;
  const scale = Math.min(100, Math.max(20, edit.size)) / 100;
  const full = Math.min(width, height * ratio);
  const w = Math.max(1, Math.round(full * scale));
  const h = Math.max(1, Math.min(height, Math.round((full * scale) / ratio)));
  const place = (room: number, at: number) =>
    Math.round((room * Math.min(100, Math.max(0, at))) / 100);
  return {
    ...{ width, height, w, h },
    ...{ x: place(width - w, edit.across), y: place(height - h, edit.down) },
  };
}

/** Draws the kept part onto `canvas`, `most` pixels wide or high at the most. */
export function drawKept(
  canvas: HTMLCanvasElement,
  image: HTMLImageElement,
  edit: Edit,
  most = Infinity,
): void {
  const kept = keptPart(image.naturalWidth, image.naturalHeight, edit);
  const scale = Math.min(1, most / kept.w, most / kept.h);
  canvas.width = Math.max(1, Math.round(kept.w * scale));
  canvas.height = Math.max(1, Math.round(kept.h * scale));
  const pen = canvas.getContext("2d");
  if (pen === null) return;
  pen.scale(scale, scale);
  pen.translate(-kept.x, -kept.y);
  // Round the turned picture's middle: flipped as it is seen, after turning.
  pen.translate(kept.width / 2, kept.height / 2);
  if (edit.flipped) pen.scale(-1, 1);
  pen.rotate((edit.turns * Math.PI) / 2);
  pen.drawImage(image, -image.naturalWidth / 2, -image.naturalHeight / 2);
}
