/**
 * Physical exhibitions (roadmap T-154a, decision D-316): an exhibition in
 * the building or at another venue, with the objects shown, each with its
 * section, case or position and the days it was on display.
 *
 * Designed from Spectrum 5.0's "Use of collections" procedure (Collections
 * Trust, 2017: a use has a reference number, title, type, begin and end
 * dates, the organiser inside the museum, an off-site venue, a status and
 * the objects used; every use can be found from the object; the time a
 * light-sensitive object spends on display is recorded; an object can't be
 * booked for two uses at once) and from what CollectionSpace's Exhibition
 * procedure is known to record (venues with opening and closing dates, an
 * exhibited object's section, case and order). No text of either is copied
 * here (D-002).
 *
 * **The shape.** `validateExhibition` checks one exhibition whole:
 * `id`, `organizationId`, `number` (the organization's exhibition number,
 * unique per organization by `exhibitionNumberKey`), `title`, `type`
 * (`permanent`, `temporary` or `travelling`), `status` (`planned`,
 * `installed`, `closed`, `cancelled`), `venue` (where; the organization's
 * own building when left out), `gallery`, `opensOn` and `closesOn` (days,
 * `YYYY-MM-DD`; it closes on or after it opens), `curatorIds` (agent
 * records of the organization, checked by the service), `onlineExhibit`
 * (the address of the online exhibit of the same name, T-088i: a path on
 * the organization's sites or an http(s) address), `notes`, and `objects`:
 * each `{ recordId, section?, case?, position?, onDisplayFrom?,
 * onDisplayUntil?, note? }`, an object at most once.
 *
 * **Overlaps.** `exhibitionOverlaps` lists the objects of an exhibition
 * that are also in another one whose display days overlap (Spectrum's "not
 * booked for two uses at once"): a warning for staff, never a refusal,
 * since a museum may show one object in two places of one building.
 *
 * STAFF ONLY: curators, notes and positions are never public. What an
 * object's public page may show of its exhibition history is T-154b's to
 * decide.
 */
import { randomUUID } from "node:crypto";
import { type Validated } from "./issues.js";
import { isOrganizationId, type OrganizationId } from "./organizations.js";
import { IssueList, type JsonValue } from "./plain-data.js";
import { isRecordId, type RecordId } from "./record-id.js";
import {
  MAX_STORAGE_NOTE_LENGTH,
  fold,
  guarded,
  isIsoDay,
  isLocationId,
  readTop,
  type LocationId,
  unknownKeys,
} from "./storage.js";

declare const exhibitionIdBrand: unique symbol;
export type ExhibitionId = string & { readonly [exhibitionIdBrand]: true };

export const EXHIBITION_TYPES = ["permanent", "temporary", "travelling"] as const;
export type ExhibitionType = (typeof EXHIBITION_TYPES)[number];
export const EXHIBITION_STATUSES = ["planned", "installed", "closed", "cancelled"] as const;
export type ExhibitionStatus = (typeof EXHIBITION_STATUSES)[number];

export const MAX_EXHIBITION_OBJECTS = 1_000;
export const MAX_EXHIBITION_CURATORS = 20;
export const MAX_EXHIBITION_LINE = 200;
export const MAX_ONLINE_EXHIBIT_LENGTH = 500;

/** One object shown. */
export interface ExhibitedObject {
  readonly recordId: RecordId;
  /** The part of the exhibition it is in ("Main gallery", "Railroad room"). */
  readonly section?: string;
  /** The case, wall or plinth. */
  readonly case?: string;
  /** Its place in the case or the order of the visit. */
  readonly position?: string;
  /** The days it was on display, when they differ from the exhibition's (light-sensitive objects rotated out). */
  readonly onDisplayFrom?: string;
  readonly onDisplayUntil?: string;
  readonly note?: string;
}

export interface Exhibition {
  readonly id: ExhibitionId;
  readonly organizationId: OrganizationId;
  readonly number: string;
  readonly title: string;
  readonly type: ExhibitionType;
  readonly status: ExhibitionStatus;
  readonly venue?: string;
  readonly gallery?: string;
  readonly opensOn?: string;
  readonly closesOn?: string;
  readonly curatorIds: readonly RecordId[];
  /**
   * The storage location the objects go to when it is installed (T-154c):
   * installing records each object's move there, closing its move back.
   */
  readonly locationId?: LocationId;
  readonly onlineExhibit?: string;
  readonly notes?: string;
  readonly objects: readonly ExhibitedObject[];
}

const EXHIBITION_KEYS = [
  "id",
  "organizationId",
  "number",
  "title",
  "type",
  "status",
  "venue",
  "gallery",
  "opensOn",
  "closesOn",
  "curatorIds",
  "locationId",
  "onlineExhibit",
  "notes",
  "objects",
] as const;

const OBJECT_KEYS = [
  "recordId",
  "section",
  "case",
  "position",
  "onDisplayFrom",
  "onDisplayUntil",
  "note",
] as const;

const OBJECT_CHARS = 4 * MAX_EXHIBITION_LINE + MAX_STORAGE_NOTE_LENGTH + 200;
const LIMITS = {
  maxDepth: 3,
  maxValues: 40 + MAX_EXHIBITION_CURATORS + 9 * MAX_EXHIBITION_OBJECTS,
  maxStringLength: MAX_STORAGE_NOTE_LENGTH,
  maxKeyLength: 64,
  maxTotalChars: 20_000 + OBJECT_CHARS * MAX_EXHIBITION_OBJECTS,
} as const;

const ONE_LINE_BREAKS = /[\t\n\r\u2028\u2029]/;

export function newExhibitionId(): ExhibitionId {
  return randomUUID() as ExhibitionId;
}

export function isExhibitionId(value: unknown): value is ExhibitionId {
  return isRecordId(value);
}

/** The number as compared for uniqueness: folded as loan numbers are. */
export function exhibitionNumberKey(number: string): string {
  return fold(number);
}

function checkLine(
  value: JsonValue | undefined,
  path: readonly (string | number)[],
  what: string,
  required: boolean,
  issues: IssueList,
): void {
  if (value === undefined && !required) return;
  if (typeof value !== "string" || value.trim().length === 0) {
    issues.add(
      path,
      required ? "required" : "invalid_text",
      required ? `Give the ${what}.` : `The ${what} is text; leave it out when there is none.`,
    );
    return;
  }
  if (value !== value.trim())
    issues.add(path, "untrimmed", `The ${what} starts or ends with spaces.`);
  if (value.length > MAX_EXHIBITION_LINE) {
    issues.add(
      path,
      "too_long",
      `The ${what} can be at most ${String(MAX_EXHIBITION_LINE)} characters.`,
    );
  }
  if (ONE_LINE_BREAKS.test(value)) issues.add(path, "line_break", `The ${what} is one line.`);
}

function checkNote(
  value: JsonValue | undefined,
  path: readonly (string | number)[],
  what: string,
  issues: IssueList,
): void {
  if (value === undefined) return;
  if (typeof value !== "string" || value.trim().length === 0) {
    issues.add(path, "invalid_text", `${what} is text; leave it out when there is nothing to say.`);
  } else if (value.length > MAX_STORAGE_NOTE_LENGTH) {
    issues.add(
      path,
      "too_long",
      `${what} can be at most ${String(MAX_STORAGE_NOTE_LENGTH)} characters.`,
    );
  }
}

function checkDay(
  value: JsonValue | undefined,
  path: readonly (string | number)[],
  issues: IssueList,
): void {
  if (value !== undefined && !isIsoDay(value)) {
    issues.add(path, "invalid_date", "A day is written YYYY-MM-DD.");
  }
}

/** A path on the organization's sites (`/exhibits/railroads`) or an http(s) address. */
function isOnlineExhibit(value: string): boolean {
  if (value.length > MAX_ONLINE_EXHIBIT_LENGTH || /[\s<>"'`\\]/.test(value)) return false;
  if (/^\/(?!\/)[A-Za-z0-9._~!$&()*+,;=:@%/-]*$/.test(value)) return true;
  if (!/^https?:\/\/[^/\\]/i.test(value)) return false;
  try {
    const url = new URL(value);
    return (
      (url.protocol === "https:" || url.protocol === "http:") &&
      url.username === "" &&
      url.password === ""
    );
  } catch {
    return false;
  }
}

/** Checks one exhibition whole (D-316). */
export function validateExhibition(input: unknown): Validated<Exhibition> {
  return guarded(() => {
    const issues = new IssueList();
    const view = readTop(input, "An exhibition must be a plain object.", LIMITS, issues);
    if (view === undefined) return { ok: false, issues: issues.items };
    const d = view.data;
    unknownKeys(d, EXHIBITION_KEYS, "an exhibition", issues);
    if (!isExhibitionId(d.id)) {
      issues.add(["id"], "invalid_id", "The exhibition ID must be a lowercase version 4 UUID.");
    }
    if (!isOrganizationId(d.organizationId)) {
      issues.add(
        ["organizationId"],
        "invalid_organization",
        "Every exhibition belongs to one organization: organizationId must be an organization ID.",
      );
    }
    checkLine(d.number, ["number"], "exhibition number", true, issues);
    checkLine(d.title, ["title"], "title", true, issues);
    if (!(EXHIBITION_TYPES as readonly unknown[]).includes(d.type)) {
      issues.add(["type"], "invalid_type", `type is one of: ${EXHIBITION_TYPES.join(", ")}.`);
    }
    if (!(EXHIBITION_STATUSES as readonly unknown[]).includes(d.status)) {
      issues.add(
        ["status"],
        "invalid_status",
        `status is one of: ${EXHIBITION_STATUSES.join(", ")}.`,
      );
    }
    checkLine(d.venue, ["venue"], "venue", false, issues);
    checkLine(d.gallery, ["gallery"], "gallery", false, issues);
    checkDay(d.opensOn, ["opensOn"], issues);
    checkDay(d.closesOn, ["closesOn"], issues);
    if (isIsoDay(d.opensOn) && isIsoDay(d.closesOn) && d.closesOn < d.opensOn) {
      issues.add(["closesOn"], "closes_before_opens", "The exhibition closes before it opens.");
    }
    if (d.status === "installed" && !isIsoDay(d.opensOn)) {
      issues.add(["opensOn"], "required", "An installed exhibition has an opening day.");
    }
    if (d.status === "closed" && !isIsoDay(d.closesOn)) {
      issues.add(["closesOn"], "required", "A closed exhibition has a closing day.");
    }
    const curators = d.curatorIds;
    if (!Array.isArray(curators)) {
      issues.add(
        ["curatorIds"],
        "not_a_list",
        "curatorIds is a list of agent record IDs (or empty).",
      );
    } else {
      if (curators.length > MAX_EXHIBITION_CURATORS) {
        issues.add(
          ["curatorIds"],
          "too_many",
          `At most ${String(MAX_EXHIBITION_CURATORS)} curators are listed.`,
        );
      }
      const seen = new Set<string>();
      curators.forEach((c, i) => {
        if (!isRecordId(c)) {
          issues.add(["curatorIds", i], "invalid_id", "Each curator is an agent record ID.");
        } else if (seen.has(c)) {
          issues.add(["curatorIds", i], "duplicate", "A curator is listed once.");
        } else seen.add(c);
      });
    }
    if (d.locationId !== undefined && !isLocationId(d.locationId)) {
      issues.add(["locationId"], "invalid_location", "locationId is a storage location ID.");
    }
    if (d.onlineExhibit !== undefined) {
      if (typeof d.onlineExhibit !== "string" || !isOnlineExhibit(d.onlineExhibit)) {
        issues.add(
          ["onlineExhibit"],
          "invalid_address",
          "The online exhibit is a path on your sites (/exhibits/railroads) or a web address.",
        );
      }
    }
    checkNote(d.notes, ["notes"], "The notes", issues);
    const objects = d.objects;
    if (!Array.isArray(objects)) {
      issues.add(["objects"], "not_a_list", "objects is a list (or empty).");
    } else {
      if (objects.length > MAX_EXHIBITION_OBJECTS) {
        issues.add(
          ["objects"],
          "too_many",
          `At most ${String(MAX_EXHIBITION_OBJECTS)} objects are listed in one exhibition.`,
        );
      }
      const seen = new Set<string>();
      objects.forEach((o, i) => {
        const at = ["objects", i];
        if (typeof o !== "object" || o === null || Array.isArray(o)) {
          issues.add(at, "not_an_object", "Each object shown is { recordId, … }.");
          return;
        }
        const entry = o as Readonly<Record<string, JsonValue | undefined>>;
        for (const key of Object.keys(entry)) {
          if (!(OBJECT_KEYS as readonly string[]).includes(key)) {
            issues.add([...at, key], "unknown_property", "Not a property of an object shown.");
          }
        }
        if (!isRecordId(entry.recordId)) {
          issues.add([...at, "recordId"], "invalid_id", "Each object shown is a record ID.");
        } else if (seen.has(entry.recordId)) {
          issues.add(
            [...at, "recordId"],
            "duplicate",
            "An object is listed once in an exhibition.",
          );
        } else seen.add(entry.recordId);
        checkLine(entry.section, [...at, "section"], "section", false, issues);
        checkLine(entry.case, [...at, "case"], "case", false, issues);
        checkLine(entry.position, [...at, "position"], "position", false, issues);
        checkDay(entry.onDisplayFrom, [...at, "onDisplayFrom"], issues);
        checkDay(entry.onDisplayUntil, [...at, "onDisplayUntil"], issues);
        if (
          isIsoDay(entry.onDisplayFrom) &&
          isIsoDay(entry.onDisplayUntil) &&
          entry.onDisplayUntil < entry.onDisplayFrom
        ) {
          issues.add(
            [...at, "onDisplayUntil"],
            "until_before_from",
            "It comes off display before it goes on.",
          );
        }
        checkNote(entry.note, [...at, "note"], "The note", issues);
      });
    }
    if (issues.count > 0) return { ok: false, issues: issues.items };
    return { ok: true, value: Object.freeze(view.copy) as unknown as Exhibition };
  }, "The exhibition could not be read as plain data.");
}

/** The days an object was on display in an exhibition, as far as they are known. */
export function displayDays(
  exhibition: Exhibition,
  object: ExhibitedObject,
): { readonly from: string; readonly until: string } {
  return {
    from: object.onDisplayFrom ?? exhibition.opensOn ?? "0000-01-01",
    until: object.onDisplayUntil ?? exhibition.closesOn ?? "9999-12-31",
  };
}

/** An object of `exhibition` also in `other` on overlapping display days. */
export interface ExhibitionOverlap {
  readonly recordId: RecordId;
  readonly exhibitionId: ExhibitionId;
  readonly number: string;
  readonly title: string;
}

/**
 * The objects of `exhibition` that are also shown, on days that overlap,
 * in another of `others` (same organization, not cancelled). A warning only.
 */
export function exhibitionOverlaps(
  exhibition: Exhibition,
  others: readonly Exhibition[],
): readonly ExhibitionOverlap[] {
  if (exhibition.status === "cancelled") return [];
  // Without any day, its own or its exhibition's, there is nothing to compare: no warning.
  const dated = (e: Exhibition, o: ExhibitedObject) =>
    (o.onDisplayFrom ?? o.onDisplayUntil ?? e.opensOn ?? e.closesOn) !== undefined;
  const out: ExhibitionOverlap[] = [];
  for (const other of others) {
    if (
      other.id === exhibition.id ||
      other.organizationId !== exhibition.organizationId ||
      other.status === "cancelled"
    ) {
      continue;
    }
    const there = new Map(other.objects.map((o) => [o.recordId, o]));
    for (const o of exhibition.objects) {
      const t = there.get(o.recordId);
      if (t === undefined || !dated(exhibition, o) || !dated(other, t)) continue;
      const a = displayDays(exhibition, o);
      const b = displayDays(other, t);
      if (a.from <= b.until && b.from <= a.until) {
        out.push(
          Object.freeze({
            recordId: o.recordId,
            exhibitionId: other.id,
            number: other.number,
            title: other.title,
          }),
        );
      }
    }
  }
  return Object.freeze(out);
}
