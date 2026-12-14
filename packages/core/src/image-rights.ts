/**
 * Image rights (T-158, D-432): a largest public side and a watermark, both
 * optional, set for a site, a collection or a record. With nothing set the
 * public sees full size and no watermark (Q-12's default).
 *
 * - `largestSide`: the longer side, in pixels, of the largest picture the
 *   public is shown (200 to 30,000, `isLargestPublicSide`); the original
 *   stays staff-only.
 * - `watermark`: the organization's name or logo drawn on public pictures,
 *   at a corner or the centre, with an opacity from 10 to 100 percent
 *   (drawn by T-158d).
 *
 * Checked from outside (a request, a stored setting): every key known,
 * every value in range, nothing else.
 */
import { isLargestPublicSide } from "./image-adjustments.js";
import { isPlainObject, issue, type Issue, type Validated } from "./issues.js";

export const WATERMARK_KINDS = Object.freeze(["name", "logo"] as const);
export type WatermarkKind = (typeof WATERMARK_KINDS)[number];

export const WATERMARK_POSITIONS = Object.freeze([
  "bottom_right",
  "bottom_left",
  "top_right",
  "top_left",
  "center",
] as const);
export type WatermarkPosition = (typeof WATERMARK_POSITIONS)[number];

/** A watermark: what is drawn, where, and how strongly. */
export interface ImageWatermark {
  readonly kind: WatermarkKind;
  readonly position: WatermarkPosition;
  /** Percent, 10 to 100. */
  readonly opacity: number;
}

/** A site's, collection's or record's image rights; an empty object sets nothing. */
export interface ImageRights {
  readonly largestSide?: number;
  readonly watermark?: ImageWatermark;
}

/** Checks a watermark from outside. */
export function parseImageWatermark(value: unknown): Validated<ImageWatermark> {
  if (!isPlainObject(value)) {
    return { ok: false, issues: [issue([], "bad_watermark", "A watermark is an object.")] };
  }
  const issues: Issue[] = [];
  for (const key of Object.keys(value)) {
    if (!["kind", "position", "opacity"].includes(key)) {
      issues.push(issue([key], "unknown_field", `Unknown watermark setting "${key}".`));
    }
  }
  const { kind, position, opacity } = value;
  if (!(WATERMARK_KINDS as readonly unknown[]).includes(kind)) {
    issues.push(issue(["kind"], "bad_watermark", "A watermark is the name or the logo."));
  }
  if (!(WATERMARK_POSITIONS as readonly unknown[]).includes(position)) {
    issues.push(
      issue(
        ["position"],
        "bad_watermark",
        `A watermark's place is ${WATERMARK_POSITIONS.join(", ")}.`,
      ),
    );
  }
  if (
    typeof opacity !== "number" ||
    !Number.isSafeInteger(opacity) ||
    opacity < 10 ||
    opacity > 100
  ) {
    issues.push(issue(["opacity"], "bad_watermark", "Opacity is a whole percent from 10 to 100."));
  }
  if (issues.length > 0) return { ok: false, issues };
  return {
    ok: true,
    value: Object.freeze({
      kind: kind as WatermarkKind,
      position: position as WatermarkPosition,
      opacity: opacity as number,
    }),
  };
}

/** Checks image rights from outside; `null` values (from a request) mean "not set". */
export function parseImageRights(value: unknown): Validated<ImageRights> {
  if (!isPlainObject(value)) {
    return { ok: false, issues: [issue([], "not_an_object", "Image rights are an object.")] };
  }
  const issues: Issue[] = [];
  for (const key of Object.keys(value)) {
    if (key !== "largestSide" && key !== "watermark") {
      issues.push(issue([key], "unknown_field", `Unknown image rights setting "${key}".`));
    }
  }
  const v = value;
  let largestSide: number | undefined;
  if (v.largestSide !== undefined && v.largestSide !== null) {
    if (isLargestPublicSide(v.largestSide)) largestSide = v.largestSide;
    else {
      issues.push(
        issue(
          ["largestSide"],
          "bad_largest_side",
          "The largest public side is a whole number of pixels from 200 to 30,000.",
        ),
      );
    }
  }
  let watermark: ImageWatermark | undefined;
  if (v.watermark !== undefined && v.watermark !== null) {
    const parsed = parseImageWatermark(v.watermark);
    if (parsed.ok) watermark = parsed.value;
    else issues.push(...parsed.issues.map((i) => ({ ...i, path: ["watermark", ...i.path] })));
  }
  if (issues.length > 0) return { ok: false, issues };
  return {
    ok: true,
    value: Object.freeze({
      ...(largestSide === undefined ? {} : { largestSide }),
      ...(watermark === undefined ? {} : { watermark }),
    }),
  };
}

/** Whether rights set nothing (full size, no watermark). */
export function isNoImageRights(r: ImageRights): boolean {
  return r.largestSide === undefined && r.watermark === undefined;
}
