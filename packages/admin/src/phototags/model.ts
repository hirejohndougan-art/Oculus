/**
 * People tagged in a photo, in the admin (T-195c; the routes are T-195a,
 * D-471): the shapes the staff API answers, the files a record's tags can
 * be drawn on, and the plain helpers the tagger uses (a box from two
 * corners, a box from percentages typed, what a save sends). The server
 * checks every tag again: these only shape what is shown and sent.
 *
 * STAFF ONLY. Every value is data, shown as text.
 */
import { api } from "../api";
import { servable, type FileListReply, type StoredFileEntry } from "../records/FilesPanel";
import type { ScanEntry } from "../records/ItemFiles";

export interface TagRegion {
  readonly x: number;
  readonly y: number;
  readonly w: number;
  readonly h: number;
}

/** A tag as `GET /api/records/:id/photo-tags` lists it. */
export interface PhotoTagView {
  readonly id: string;
  readonly fileId: string;
  readonly assetId: string;
  readonly page: number | null;
  readonly region: TagRegion;
  readonly person?: { readonly id: string; readonly title: string };
  readonly hiddenPerson?: true;
  readonly name: string | null;
  readonly unidentified: boolean;
  readonly note: string | null;
  readonly staffOnly: boolean;
  readonly version: number;
  readonly updatedAt: string;
  readonly canEdit: boolean;
}

export interface PhotoTagEvent {
  readonly occurredAt: string;
  readonly tagId: string;
  readonly assetId: string;
  readonly action: string;
  readonly actorName: string | null;
  readonly tag: Readonly<Record<string, unknown>>;
}

export interface PhotoTagList {
  readonly tags: readonly PhotoTagView[];
  readonly history: readonly PhotoTagEvent[];
}

export const photoTagsKey = (recordId: string) => ["photo-tags", recordId] as const;
export const taggableKey = (recordId: string) => ["photo-taggable", recordId] as const;

/** One file a tag can be drawn on: an image (drawn on), or a PDF (a page typed). */
export interface TaggableFile {
  readonly assetId: string;
  readonly assetTitle: string;
  readonly file: StoredFileEntry;
  readonly image: boolean;
}

/** Images the admin shows (D-097), and PDFs, whose pages are typed. */
const IMAGES = new Set(["image/jpeg", "image/png", "image/gif", "image/webp"]);
/** The most scans of an item whose files the tagger lists. */
export const MAX_TAGGER_SCANS = 20;

/**
 * The files of a record a tag can be drawn on: a digital asset's own; an
 * item's scans' (the first `MAX_TAGGER_SCANS`). Files that haven't passed
 * their scan, or that wait for approval, are left out.
 */
export async function taggableFiles(
  siteId: string,
  recordId: string,
  kind: string,
  title: string,
): Promise<readonly TaggableFile[]> {
  const filesOf = async (assetId: string, assetTitle: string): Promise<TaggableFile[]> => {
    const reply = await api<FileListReply>(`/api/records/${encodeURIComponent(assetId)}/files`, {
      site: siteId,
    });
    return reply.files
      .filter((f) => servable(f) && f.hold === undefined)
      .filter((f) => IMAGES.has(f.mediaType) || f.mediaType === "application/pdf")
      .map((file) => ({ assetId, assetTitle, file, image: IMAGES.has(file.mediaType) }));
  };
  if (kind === "digital_asset") return filesOf(recordId, title);
  const scans = await api<{ scans: ScanEntry[] }>(
    `/api/records/${encodeURIComponent(recordId)}/scans`,
    { site: siteId },
  );
  const out: TaggableFile[] = [];
  for (const scan of scans.scans.slice(0, MAX_TAGGER_SCANS)) {
    out.push(...(await filesOf(scan.id, scan.title)));
  }
  return out;
}

/** A fraction kept to four decimals, as the server takes it. */
export function fourPlaces(value: number): number {
  return Math.round(Math.min(1, Math.max(0, value)) * 10_000) / 10_000;
}

/**
 * The box between two points (fractions of the picture, in any order),
 * inside the picture, at least a hundredth across; undefined when the two
 * points are too close to mean a box.
 */
export function boxFromCorners(
  a: { readonly x: number; readonly y: number },
  b: { readonly x: number; readonly y: number },
): TagRegion | undefined {
  const clamp = (v: number) => Math.min(1, Math.max(0, v));
  const x1 = clamp(Math.min(a.x, b.x));
  const y1 = clamp(Math.min(a.y, b.y));
  const x2 = clamp(Math.max(a.x, b.x));
  const y2 = clamp(Math.max(a.y, b.y));
  if (x2 - x1 < 0.01 || y2 - y1 < 0.01) return undefined;
  const x = fourPlaces(x1);
  const y = fourPlaces(y1);
  return {
    x,
    y,
    w: fourPlaces(Math.min(x2 - x1, 1 - x)),
    h: fourPlaces(Math.min(y2 - y1, 1 - y)),
  };
}

/** A box's four numbers as percentages for the form ("12.5"). */
export function percentText(region: TagRegion): {
  x: string;
  y: string;
  w: string;
  h: string;
} {
  const p = (v: number) => String(Math.round(v * 10_000) / 100);
  return { x: p(region.x), y: p(region.y), w: p(region.w), h: p(region.h) };
}

/** The box the four percentages typed describe, or undefined when they don't fit the picture. */
export function boxFromPercent(text: {
  readonly x: string;
  readonly y: string;
  readonly w: string;
  readonly h: string;
}): TagRegion | undefined {
  const n = (s: string) => {
    const v = Number(s.trim().replace(",", "."));
    return s.trim() === "" || !Number.isFinite(v) ? undefined : v / 100;
  };
  const x = n(text.x);
  const y = n(text.y);
  const w = n(text.w);
  const h = n(text.h);
  if (x === undefined || y === undefined || w === undefined || h === undefined) return undefined;
  if (x < 0 || y < 0 || w <= 0 || h <= 0 || x + w > 1.00005 || y + h > 1.00005) return undefined;
  const fx = fourPlaces(x);
  const fy = fourPlaces(y);
  return { x: fx, y: fy, w: fourPlaces(Math.min(w, 1 - fx)), h: fourPlaces(Math.min(h, 1 - fy)) };
}

/** Who a tag names, as the form holds it. */
export type SubjectDraft =
  | { readonly kind: "person"; readonly person?: { readonly id: string; readonly title: string } }
  | { readonly kind: "name"; readonly name: string }
  | { readonly kind: "unidentified" };

/** What `PUT /api/photo-tags/:id` sends as the tag, or why it can't be sent yet. */
export function tagBody(input: {
  readonly fileId: string;
  readonly page?: number | undefined;
  readonly region: TagRegion;
  readonly subject: SubjectDraft;
  readonly note: string;
  readonly staffOnly: boolean;
}): Record<string, unknown> | "no_person" | "no_name" {
  const subject =
    input.subject.kind === "person"
      ? input.subject.person === undefined
        ? "no_person"
        : { personId: input.subject.person.id }
      : input.subject.kind === "name"
        ? input.subject.name.trim() === ""
          ? "no_name"
          : { name: input.subject.name.trim() }
        : { unidentified: true };
  if (typeof subject === "string") return subject;
  const note = input.note.trim();
  return {
    fileId: input.fileId,
    ...(input.page === undefined ? {} : { page: input.page }),
    region: input.region,
    ...subject,
    ...(note === "" ? {} : { note }),
    staffOnly: input.staffOnly,
  };
}

/** The form's subject for a tag as listed. */
export function subjectOf(tag: PhotoTagView): SubjectDraft {
  if (tag.person !== undefined) return { kind: "person", person: tag.person };
  if (tag.name !== null) return { kind: "name", name: tag.name };
  return { kind: "unidentified" };
}

/** A new tag's ID: a lowercase version 4 UUID. */
export function newTagId(): string {
  return crypto.randomUUID().toLowerCase();
}
