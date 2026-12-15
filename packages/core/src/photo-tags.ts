/**
 * People tagged in a photo (roadmap T-195, D-471): a box drawn on one file
 * (one page of it, for a document) linked to an agent record, or to a plain
 * name when there is no record yet, or marked unidentified with a short note
 * ("man, second from left"). Staff draw them by hand; there is no face
 * detection (D-004).
 *
 * The box is in fractions of the image's width and height (0 to 1, at most
 * four decimals), so it stays put at any size the image is shown and maps
 * straight onto IIIF's `xywh` once the image's pixel size is known
 * (`tagRegionPixels`). Which file, record and person a tag names, and who
 * may see or change it, is the service's. Never throws.
 */
import { type Validated } from "./issues.js";
import { IssueList } from "./plain-data.js";
import { isRecordId, type RecordId } from "./record-id.js";

export const MAX_TAG_NAME = 200;
export const MAX_TAG_NOTE = 500;
/** The most tags one file holds. */
export const MAX_TAGS_PER_FILE = 200;
/** The highest page number a tag may name. */
export const MAX_TAG_PAGE = 10_000;

/** A box in fractions of the image: left, top, width, height. */
export interface TagRegion {
  readonly x: number;
  readonly y: number;
  readonly w: number;
  readonly h: number;
}

/** Who a tag names: an agent record, a plain name, or nobody known yet. */
export type TagSubject =
  { readonly personId: RecordId } | { readonly name: string } | { readonly unidentified: true };

/** A tag as sent and stored. */
export interface PhotoTagInput {
  readonly fileId: string;
  /** For a document: the page (1 up); left out for an image. */
  readonly page?: number;
  readonly region: TagRegion;
  readonly subject: TagSubject;
  /** Public on an unidentified tag ("man, second from left"); a staff note on others. */
  readonly note?: string;
  /** Never shown publicly (a living person, a family's request). */
  readonly staffOnly: boolean;
}

const CONTROL = /\p{Cc}/u;

function line(value: unknown, max: number): string | undefined {
  if (typeof value !== "string") return undefined;
  const text = value.replace(/\s+/g, " ").trim();
  if (text === "" || text.length > max || CONTROL.test(text)) return undefined;
  return text;
}

function fraction(value: unknown): number | undefined {
  if (typeof value !== "number" || !Number.isFinite(value) || value < 0 || value > 1) {
    return undefined;
  }
  // Four decimals: a tenth of a pixel on a 10,000-pixel scan.
  return Math.abs(Math.round(value * 10_000) / 10_000 - value) < 1e-9 ? value : undefined;
}

/** Checks a tag's box: four fractions, a width and height above zero, inside the image. */
export function validateTagRegion(input: unknown): Validated<TagRegion> {
  const issues = new IssueList();
  if (typeof input !== "object" || input === null || Array.isArray(input)) {
    issues.add([], "invalid_region", "A box is { x, y, w, h }, each a fraction of the image.");
    return { ok: false, issues: issues.items };
  }
  const d = input as Record<string, unknown>;
  for (const key of Object.keys(d)) {
    if (!["x", "y", "w", "h"].includes(key)) {
      issues.add([key], "unknown_property", "Not part of a box.");
    }
  }
  const v: Partial<Record<"x" | "y" | "w" | "h", number>> = {};
  for (const key of ["x", "y", "w", "h"] as const) {
    const n = fraction(d[key]);
    if (n === undefined) {
      issues.add([key], "invalid_fraction", "A number from 0 to 1 with at most four decimals.");
    } else v[key] = n;
  }
  if (issues.count > 0) return { ok: false, issues: issues.items };
  const { x = 0, y = 0, w = 0, h = 0 } = v;
  if (w <= 0 || h <= 0) issues.add(["w"], "empty_region", "A box has a width and a height.");
  if (x + w > 1.000_000_1 || y + h > 1.000_000_1) {
    issues.add([], "outside_image", "The box goes past the edge of the image.");
  }
  if (issues.count > 0) return { ok: false, issues: issues.items };
  return { ok: true, value: Object.freeze({ x, y, w, h }) };
}

/**
 * Checks a tag as sent: `{ fileId, page?, region, personId? | name? |
 * unidentified?, note?, staffOnly }`, exactly one of `personId`, `name` and
 * `unidentified: true`.
 */
export function validatePhotoTag(input: unknown): Validated<PhotoTagInput> {
  const issues = new IssueList();
  if (typeof input !== "object" || input === null || Array.isArray(input)) {
    issues.add([], "invalid_tag", "A tag is { fileId, region, personId | name | unidentified }.");
    return { ok: false, issues: issues.items };
  }
  const d = input as Record<string, unknown>;
  const allowed = [
    "fileId",
    "page",
    "region",
    "personId",
    "name",
    "unidentified",
    "note",
    "staffOnly",
  ];
  for (const key of Object.keys(d)) {
    if (!allowed.includes(key)) issues.add([key], "unknown_property", "Not part of a tag.");
  }
  if (!isRecordId(d.fileId)) issues.add(["fileId"], "invalid_id", "Name the file by its ID.");
  if (
    d.page !== undefined &&
    (typeof d.page !== "number" || !Number.isInteger(d.page) || d.page < 1 || d.page > MAX_TAG_PAGE)
  ) {
    issues.add(["page"], "invalid_page", "A page is a whole number from 1.");
  }
  const region = validateTagRegion(d.region);
  if (!region.ok) {
    for (const i of region.issues) issues.add(["region", ...i.path], i.code, i.message);
  }
  const given = [
    d.personId !== undefined,
    d.name !== undefined,
    d.unidentified !== undefined,
  ].filter(Boolean).length;
  let subject: TagSubject | undefined;
  if (given !== 1) {
    issues.add(
      [],
      "one_subject",
      "A tag names a person record, or a name, or is marked unidentified: exactly one.",
    );
  } else if (d.personId !== undefined) {
    if (!isRecordId(d.personId)) issues.add(["personId"], "invalid_id", "Not a record ID.");
    else subject = { personId: d.personId };
  } else if (d.name !== undefined) {
    const name = line(d.name, MAX_TAG_NAME);
    if (name === undefined) {
      issues.add(["name"], "invalid_name", "A name is one line of 1 to 200 characters.");
    } else subject = { name };
  } else if (d.unidentified !== true) {
    issues.add(["unidentified"], "invalid_flag", "unidentified is true, or left out.");
  } else subject = { unidentified: true };
  let note: string | undefined;
  if (d.note !== undefined) {
    note = line(d.note, MAX_TAG_NOTE);
    if (note === undefined) {
      issues.add(
        ["note"],
        "invalid_note",
        "A note is one line of at most 500 characters; leave it out when there is none.",
      );
    }
  }
  if (typeof d.staffOnly !== "boolean") {
    issues.add(["staffOnly"], "invalid_flag", "staffOnly is true or false.");
  }
  if (issues.count > 0 || !region.ok || subject === undefined) {
    return { ok: false, issues: issues.items };
  }
  return {
    ok: true,
    value: Object.freeze({
      fileId: d.fileId as string,
      ...(d.page === undefined ? {} : { page: d.page as number }),
      region: region.value,
      subject: Object.freeze(subject),
      ...(note === undefined ? {} : { note }),
      staffOnly: d.staffOnly as boolean,
    }),
  };
}

/** The box in whole pixels of an image `width` × `height` (IIIF `xywh`), at least 1 × 1. */
export function tagRegionPixels(
  region: TagRegion,
  width: number,
  height: number,
): { readonly x: number; readonly y: number; readonly w: number; readonly h: number } {
  const x = Math.min(width - 1, Math.max(0, Math.floor(region.x * width)));
  const y = Math.min(height - 1, Math.max(0, Math.floor(region.y * height)));
  const w = Math.max(1, Math.min(width - x, Math.round(region.w * width)));
  const h = Math.max(1, Math.min(height - y, Math.round(region.h * height)));
  return Object.freeze({ x, y, w, h });
}
