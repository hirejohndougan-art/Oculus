/**
 * What staff send to choose the main picture on the card of a person,
 * family, organization, place or event (S-2880, D-1440); the part of it that
 * shows is main-picture-parts.ts's. Nothing here decides who may choose one:
 * the service does. Never throws.
 */
import { type Validated } from "./issues.js";
import { IssueList } from "./plain-data.js";
import { validateTagRegion, type TagRegion } from "./photo-tags.js";
import { isRecordId } from "./record-id.js";

/** A main picture as chosen: the file, and the part of it shown (null: the middle). */
export interface MainPictureInput {
  readonly fileId: string;
  readonly part: TagRegion | null;
}

/** Checks `{ fileId, part }`: a file's ID, and a box or null. */
export function validateMainPicture(input: unknown): Validated<MainPictureInput> {
  const issues = new IssueList();
  if (typeof input !== "object" || input === null || Array.isArray(input)) {
    issues.add([], "invalid_main_picture", "A main picture is { fileId, part }.");
    return { ok: false, issues: issues.items };
  }
  const d = input as Record<string, unknown>;
  for (const key of Object.keys(d)) {
    if (key !== "fileId" && key !== "part") {
      issues.add([key], "unknown_property", "Not part of a main picture.");
    }
  }
  if (!isRecordId(d.fileId)) issues.add(["fileId"], "invalid_id", "Name the picture by its ID.");
  let part: TagRegion | null = null;
  if (d.part !== null) {
    const checked = validateTagRegion(d.part);
    if (checked.ok) part = checked.value;
    else for (const i of checked.issues) issues.add(["part", ...i.path], i.code, i.message);
  }
  if (issues.count > 0) return { ok: false, issues: issues.items };
  return { ok: true, value: Object.freeze({ fileId: d.fileId as string, part }) };
}
