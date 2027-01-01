/**
 * Storage locations and moves (Spectrum "Location and movement control";
 * decision D-040).
 *
 * Where things physically are, and how they got there. **Everything here is
 * staff-only.** None of it is a catalog record or a record field, nothing in
 * `effective.ts` or `public-output.ts` reads it, and no public output can be
 * made from it: shelf and box locations tell a thief where to look, and moves
 * name conservators, borrowers and dates.
 *
 * - **Storage levels** are the names an organization gives the levels of its
 *   storage, top down, e.g. Room › Shelf › Box › Folder (mockup Settings,
 *   "Storage levels"). At most `MAX_STORAGE_LEVELS`.
 * - A **location** is one place at one level: a room, a shelf, a box, a
 *   folder, a display case. Each is filed under a location at a higher level
 *   (levels can be skipped, as in D-007: a flat file can sit straight in a
 *   room). A **container** is a location that can itself be moved (a box, a
 *   folder, a flat-file drawer): moving it is an edit of its `parentId`, and
 *   everything in it moves with it. An **external** location is somewhere
 *   outside the organization (a conservator, a digitization vendor, a
 *   borrowing museum), optionally linked to the agent record of who holds it.
 * - A **move** says one record went to one location on one day, why, and (for
 *   a temporary move) when it is expected back. The log of moves is the only
 *   truth: a record's current location, its normal location and its history
 *   are all worked out from the log and never stored on their own (Spectrum
 *   asks for one location entry per object, so the two can't disagree).
 *   `placement` and `rehousing` moves set the normal location; a `return`
 *   must go back to it. A `departure` (a borrowed record going back to its
 *   lender, decision D-044) goes to an outside location and ends the normal
 *   location: the record is no longer in the organization's care, so it is
 *   not "away". It may only leave from inside the organization while the
 *   record is not away, and only a placement (the record borrowed again) may
 *   follow it, so neither a departure nor one back-dated before later moves
 *   can hide a loan out or other temporary move that is still outstanding.
 *   The one exception puts right a departure to the wrong place: a
 *   `correction` to another outside location, written down after the
 *   departure, which leaves the record departed.
 *   An expected return date stays outstanding until a `return`: a
 *   correction, placement or rehousing while it is out keeps the record away
 *   and on the overdue list. While it is outstanding, only an extension (a
 *   temporary move with the same reason to the same location) can move the
 *   date; any other dated move keeps the earlier date.
 *
 * Every location, move and set of levels carries a required `organizationId`
 * and any set mixing organizations is refused (D-030). Like `indexTemplates`
 * and `indexRecords`, `indexLocations` and `indexMoves` validate a whole list
 * once into a frozen, opaque snapshot (recognised by a WeakMap, never by
 * shape) that the query functions read; rebuild it after a change. Check a
 * new move with `withMove`, and an edit to the levels or locations with
 * `reindexLocations`, before saving either, so an edit that would make the
 * history unreadable is refused rather than locking staff out of it.
 *
 * **What this can't know.** A move's `recordId` and an outside location's
 * `agentId` are only checked for being IDs: this module holds no records, so
 * the service layer (T-032) must check they are records of the same
 * organization, and resolve them only through that organization's records.
 * A container's own moves are location edits, so they show in the change log
 * (Phase 2), not in a record's move history; the records inside follow it,
 * and a box put in a display case does not make its records "away". Record
 * each item's move when that matters. `container` marks what can be labelled
 * and moved as a unit; nothing here refuses re-filing another location.
 * Nothing here throws on bad input.
 *
 * **Containers** (T-133a, D-290). A location marked `container` may also
 * say what kind of container it is (`containerType`: Box, Folder, Map drawer
 * or the organization's own word), its `indicator` ("12" in "Box 12"), a
 * `barcode` (unique in the organization, ignoring case, so a scan finds one
 * container) and the container profile it is made to (`profileId`). A
 * **container profile** is a named size of container ("Hollinger 15 x 10 x
 * 5", inside dimensions in inches or centimetres), kept with the
 * organization's storage and used by the shelf report and "calculate
 * extent". A move may say where in its container the record sits
 * (`position`: "Folder 3", "Item 5"), so many records share one box, each
 * with its own folder. A container is still a location: moving it is still
 * an edit of its `parentId`, and every record inside reads its current
 * location through it. Like the rest, containers, profiles and positions
 * are staff-only.
 */
import { randomUUID } from "node:crypto";
import { types } from "node:util";
import { daysInMonth } from "./edtf.js";
import { issue, isPlainObject, type Issue, type Validated } from "./issues.js";
import {
  isOrganizationId,
  isSiteId,
  mixedOrganizationsIssue,
  oneOrganization,
  type OrganizationId,
  type SiteId,
} from "./organizations.js";
import { IssueList, readPlainData, shown, type JsonValue, type ReadLimits } from "./plain-data.js";
import { isRecordId, type RecordId } from "./record-id.js";

declare const locationIdBrand: unique symbol;
declare const moveIdBrand: unique symbol;

/** A lowercase version 4 UUID that identifies one storage location forever. */
export type LocationId = string & { readonly [locationIdBrand]: true };

/** A lowercase version 4 UUID that identifies one move forever. */
export type MoveId = string & { readonly [moveIdBrand]: true };

declare const profileIdBrand: unique symbol;

/** A lowercase version 4 UUID that identifies one container profile forever. */
export type ContainerProfileId = string & { readonly [profileIdBrand]: true };

/**
 * `storage`: shelves, boxes, cabinets. `display`: exhibit cases and walls.
 * `external`: anywhere outside the organization (a conservator, a vendor, a
 * borrower).
 */
export const LOCATION_KINDS = ["storage", "display", "external"] as const;
export type LocationKind = (typeof LOCATION_KINDS)[number];

/**
 * Why a record moved. `placement` (first housing) and `rehousing` (a new
 * permanent home) set the record's normal location. `return` goes back to
 * it. `correction` records where a record really is (found elsewhere in a
 * shelf audit) without changing its normal location. `departure` sends a
 * record out of the organization's care for good (a loan in going back to its
 * lender): it goes to an outside location and clears the normal location.
 * The rest are temporary and may give an expected return date.
 */
export const MOVE_REASONS = [
  "placement",
  "rehousing",
  "return",
  "correction",
  "departure",
  "exhibition",
  "loan_out",
  "conservation",
  "digitization",
  "photography",
  "research",
  "other",
] as const;
export type MoveReason = (typeof MOVE_REASONS)[number];

/** Reasons that make the move's location the record's normal location. */
export const NORMAL_LOCATION_REASONS: readonly MoveReason[] = Object.freeze([
  "placement",
  "rehousing",
]);

/** Reasons for a temporary move, the only ones that may give `expectedReturnOn`. */
export const TEMPORARY_MOVE_REASONS: readonly MoveReason[] = Object.freeze([
  "exhibition",
  "loan_out",
  "conservation",
  "digitization",
  "photography",
  "research",
  "other",
]);

/** The levels first-run setup offers (mockup Settings). */
export const DEFAULT_STORAGE_LEVELS: readonly string[] = Object.freeze([
  "Room",
  "Shelf",
  "Box",
  "Folder",
]);

/**
 * The container types the admin suggests (ArchivesSpace's common ones). An
 * organization may use its own words too: `containerType` is any one line.
 */
export const DEFAULT_CONTAINER_TYPES: readonly string[] = Object.freeze([
  "Box",
  "Folder",
  "Oversize folder",
  "Map drawer",
  "Shelf",
]);

/** Units a container profile's inside dimensions are measured in. */
export const PROFILE_UNITS = ["in", "cm"] as const;
export type ProfileUnit = (typeof PROFILE_UNITS)[number];

/**
 * A named size of container, e.g. "Hollinger 15 x 10 x 5": its inside
 * dimensions, so the shelf report can show space and "calculate extent" can
 * add up a collection's boxes. Staff-only, like every location.
 */
export interface ContainerProfile {
  readonly id: ContainerProfileId;
  readonly organizationId: OrganizationId;
  /** One line, unique in the organization (ignoring case). */
  readonly name: string;
  /** Inside width, height and depth, each more than 0 and at most `MAX_PROFILE_DIMENSION`. */
  readonly width: number;
  readonly height: number;
  readonly depth: number;
  readonly unit: ProfileUnit;
  readonly note?: string;
}

/** An organization's storage level names, top down. */
export interface StorageLevels {
  readonly organizationId: OrganizationId;
  /** e.g. `["Room", "Shelf", "Box", "Folder"]`; a location's `level` indexes this. */
  readonly levels: readonly string[];
}

/** One place things can be: a room, a shelf, a box, a display case, a conservator. */
export interface StorageLocation {
  readonly id: LocationId;
  readonly organizationId: OrganizationId;
  /**
   * The site it belongs to (S-3540): each site keeps its own storage. The
   * service gives every location one; a place sits only in a place of the
   * same site.
   */
  readonly siteId?: SiteId;
  readonly kind: LocationKind;
  /** e.g. "Shelf A", "Box 001", "Case 2". One line. Unique among its siblings. */
  readonly name: string;
  /**
   * Index into the organization's storage levels (0 = the top level, e.g.
   * Room). Required for `storage` and `display`, never given for `external`.
   */
  readonly level?: number;
  /** The location this one sits in, at a higher level. Missing for a top-level one. */
  readonly parentId?: LocationId;
  /** True for something that can itself be moved: a box, a folder, a drawer. */
  readonly container?: true;
  /** A container's kind, e.g. "Box" (see `DEFAULT_CONTAINER_TYPES`). Containers only. */
  readonly containerType?: string;
  /** A container's number or letter, e.g. "12" in "Box 12". Containers only. */
  readonly indicator?: string;
  /**
   * A container's barcode: letters, digits, `.`, `_` and `-`, at most
   * `MAX_BARCODE_LENGTH`; unique in the organization, ignoring case.
   * Containers only.
   */
  readonly barcode?: string;
  /** The container profile it is made to. Containers only. */
  readonly profileId?: ContainerProfileId;
  /** For an `external` location: the agent record of who holds things there. */
  readonly agentId?: RecordId;
  /**
   * Its environment (S-634): light, heat, damp, air, and how it is watched.
   * Never on an outside location.
   */
  readonly environment?: string;
  /** Its security (S-634): locks, alarms, who holds the key. Staff only. */
  readonly security?: string;
  /** Staff notes. */
  readonly note?: string;
}

/** One record going to one location. */
export interface StorageMove {
  readonly id: MoveId;
  readonly organizationId: OrganizationId;
  /** The record (an object, an archival unit …) that moved. */
  readonly recordId: RecordId;
  /** Where it went. */
  readonly locationId: LocationId;
  /** Where in that location it sits, e.g. "Folder 3" (T-133a). One line. */
  readonly position?: string;
  /** The day it moved, `YYYY-MM-DD` (an EDTF day, D-008). */
  readonly movedOn: string;
  readonly reason: MoveReason;
  /** For a temporary move: the day it is due back, `YYYY-MM-DD`. */
  readonly expectedReturnOn?: string;
  /** Who authorised the move: a name, one line (S-634). */
  readonly authorisedBy?: string;
  readonly note?: string;
  /** When the move was written down, ISO 8601 UTC. Orders moves on the same day. */
  readonly recordedAt: string;
}

/** A validated, frozen snapshot of one organization's locations. Opaque. */
export interface LocationIndex {
  readonly organizationId: OrganizationId;
  readonly levels: readonly string[];
  readonly size: number;
}

/** A validated, frozen snapshot of one organization's moves. Opaque. */
export interface MoveLog {
  readonly organizationId: OrganizationId;
  /** How many moves. */
  readonly size: number;
  /** How many records have moved at least once. */
  readonly records: number;
}

/** Where one record is, worked out from the move log. */
export interface Whereabouts {
  readonly recordId: RecordId;
  /** Where it is now: the location of its latest move. */
  readonly current: StorageLocation;
  /** The current location's path, e.g. "Archive room › Shelf A › Box 001". */
  readonly currentLabel: string;
  /**
   * Where in its current location it sits ("Folder 3"): the latest move's,
   * or for a return that gives none, the one its normal location was given
   * with. Null when none was given.
   */
  readonly position: string | null;
  /** The day it got there. */
  readonly since: string;
  /** Why it went there. */
  readonly reason: MoveReason;
  /** Its normal location, or null when no placement or rehousing was recorded. */
  readonly normal: StorageLocation | null;
  readonly normalLabel: string | null;
  /**
   * True while an expected return date is outstanding (given since the last
   * `return`), and otherwise when it is somewhere other than its normal
   * location, or, when no normal location was ever recorded, when its
   * latest move was temporary. False once it has departed.
   */
  readonly away: boolean;
  /**
   * When it is due back, if it is away: the expected return date given since
   * its last `return`. Only a return clears it, so a later correction,
   * placement, rehousing or dateless move keeps it, and a record out on loan
   * can't leave the overdue list without coming back. A later dated move
   * replaces it only as an extension (the same reason, to the same location
   * as the move that gave it); any other dated move keeps the earlier date.
   */
  readonly expectedReturnOn: string | null;
  /** The latest move. */
  readonly lastMove: StorageMove;
}

export const MAX_STORAGE_LEVELS = 8;
export const MAX_LEVEL_NAME_LENGTH = 60;
export const MAX_LOCATION_NAME_LENGTH = 200;
export const MAX_STORAGE_NOTE_LENGTH = 2000;
export const MAX_CONTAINER_TYPE_LENGTH = 60;

/**
 * The condition scale (T-018; mockup record "Condition"): `good` and `fair`
 * are fit to move unless the checker says otherwise; `needs_conservation` is
 * not. Kept here, beside the storage notes both use, so collection
 * assessments (T-134) can use it without importing the condition checks,
 * which only the package index may import (loans.attacks.test.ts), and
 * without a module of its own at one-request start-up (S-545, D-550).
 */
export const CONDITIONS = ["good", "fair", "needs_conservation"] as const;
export type Condition = (typeof CONDITIONS)[number];
export const MAX_INDICATOR_LENGTH = 60;
export const MAX_BARCODE_LENGTH = 64;
export const MAX_POSITION_LENGTH = 100;
/** Who authorised a move: a name, one line (S-634). */
export const MAX_MOVE_AUTHORISER_LENGTH = 200;
export const MAX_PROFILE_NAME_LENGTH = 200;
/** The largest inside dimension a profile may give (inches or centimetres). */
export const MAX_PROFILE_DIMENSION = 10_000;
/** The most container profiles one organization may have. */
export const MAX_CONTAINER_PROFILES = 1000;
/** The most locations one index may hold. */
export const MAX_LOCATIONS = 200_000;
/** The most moves one log may hold. */
export const MAX_MOVES = 1_000_000;
/** Between two path parts in a location label. */
export const LOCATION_SEPARATOR = " › ";

/** How far a new move's `recordedAt` may be ahead of the clock (servers drift). */
const RECORDED_AT_SLACK_MS = 5 * 60_000;
const UUID_V4 = /^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/;
const ISO_UTC = /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}\.\d{3}Z$/;
const ISO_DAY = /^(\d{4})-(\d{2})-(\d{2})$/;
const ONE_LINE_BREAKS = /[\t\n\r\u2028\u2029]/;
const BARCODE = /^[A-Za-z0-9](?:[A-Za-z0-9._-]*[A-Za-z0-9])?$/;

const FLAT_LIMITS = {
  maxDepth: 1,
  maxValues: 30,
  maxStringLength: MAX_STORAGE_NOTE_LENGTH,
  maxKeyLength: 64,
  // A location's note, environment and security, and its short fields.
  maxTotalChars: 3 * MAX_STORAGE_NOTE_LENGTH + 2000,
} as const;
const LEVEL_LIMITS = {
  maxDepth: 2,
  maxValues: 10 + MAX_STORAGE_LEVELS,
  maxStringLength: 100,
  maxKeyLength: 64,
  maxTotalChars: 2000,
} as const;

const LOCATION_KEYS = [
  "id",
  "organizationId",
  "siteId",
  "kind",
  "name",
  "level",
  "parentId",
  "container",
  "containerType",
  "indicator",
  "barcode",
  "profileId",
  "agentId",
  "environment",
  "security",
  "note",
] as const;
const CONTAINER_KEYS = ["containerType", "indicator", "barcode", "profileId"] as const;
const CONTAINER_FIELD_NAMES: Readonly<Record<(typeof CONTAINER_KEYS)[number], string>> = {
  containerType: "a container type",
  indicator: "an indicator",
  barcode: "a barcode",
  profileId: "a container profile",
};
const PROFILE_KEYS = [
  "id",
  "organizationId",
  "name",
  "width",
  "height",
  "depth",
  "unit",
  "note",
] as const;
const MOVE_KEYS = [
  "id",
  "organizationId",
  "recordId",
  "locationId",
  "position",
  "movedOn",
  "reason",
  "expectedReturnOn",
  "authorisedBy",
  "note",
  "recordedAt",
] as const;

// ---------------------------------------------------------------------------
// IDs and days

/** Make a new random location ID. */
export function newLocationId(): LocationId {
  return randomUUID() as LocationId;
}

/** True if `value` is a well-formed location ID (lowercase version 4 UUID). */
export function isLocationId(value: unknown): value is LocationId {
  return typeof value === "string" && UUID_V4.test(value);
}

/** Make a new random container profile ID. */
export function newContainerProfileId(): ContainerProfileId {
  return randomUUID() as ContainerProfileId;
}

/** True if `value` is a well-formed container profile ID (lowercase version 4 UUID). */
export function isContainerProfileId(value: unknown): value is ContainerProfileId {
  return typeof value === "string" && UUID_V4.test(value);
}

/**
 * A barcode as compared and looked up: trimmed and upper-cased, so a scan
 * finds a container whatever case its label was typed in. `undefined` when
 * it isn't a well-formed barcode.
 */
export function barcodeKey(value: unknown): string | undefined {
  if (typeof value !== "string") return undefined;
  const trimmed = value.trim();
  if (trimmed.length === 0 || trimmed.length > MAX_BARCODE_LENGTH || !BARCODE.test(trimmed)) {
    return undefined;
  }
  return trimmed.toUpperCase();
}

/** Make a new random move ID. */
export function newMoveId(): MoveId {
  return randomUUID() as MoveId;
}

/** True if `value` is a well-formed move ID (lowercase version 4 UUID). */
export function isMoveId(value: unknown): value is MoveId {
  return typeof value === "string" && UUID_V4.test(value);
}

/**
 * True for a real calendar day written `YYYY-MM-DD`, years 1000 to 9999, so
 * that comparing two as text compares them as days.
 */
export function isIsoDay(value: unknown): value is string {
  if (typeof value !== "string") return false;
  const m = ISO_DAY.exec(value);
  if (m === null) return false;
  const year = Number(m[1]);
  const month = Number(m[2]);
  const day = Number(m[3]);
  return year >= 1000 && month >= 1 && month <= 12 && day >= 1 && day <= daysInMonth(year, month);
}

// ---------------------------------------------------------------------------
// Validators for one value

/**
 * Check an organization's storage levels from untrusted input: 1 to
 * `MAX_STORAGE_LEVELS` one-line names, no two the same (ignoring case).
 * Returns a fresh, frozen copy, or every problem found. Never throws.
 */
export function validateStorageLevels(input: unknown): Validated<StorageLevels> {
  return guarded(() => {
    const issues = new IssueList();
    const view = readTop(input, "Storage levels must be a plain object.", LEVEL_LIMITS, issues);
    if (view === undefined) return { ok: false, issues: issues.items };
    unknownKeys(view.data, ["organizationId", "levels"], "storage levels", issues);
    checkOrganization(view.data.organizationId, "Storage levels", issues);
    const levels = view.data.levels;
    if (!Array.isArray(levels) || levels.length === 0) {
      issues.add(["levels"], "required", "Give at least one storage level, such as Room.");
    } else if (levels.length > MAX_STORAGE_LEVELS) {
      issues.add(
        ["levels"],
        "too_many",
        `There can be at most ${String(MAX_STORAGE_LEVELS)} storage levels.`,
      );
    } else {
      const seen = new Set<string>();
      (levels as readonly JsonValue[]).forEach((name, i) => {
        if (!checkOneLine(name, ["levels", i], "storage level", MAX_LEVEL_NAME_LENGTH, issues)) {
          return;
        }
        const folded = fold(name as string);
        if (seen.has(folded)) {
          issues.add(
            ["levels", i],
            "duplicate_level",
            `Two storage levels are called ${shown(name)}.`,
          );
        }
        seen.add(folded);
      });
    }
    if (issues.count > 0) return { ok: false, issues: issues.items };
    return { ok: true, value: view.copy as unknown as StorageLevels };
  }, "These storage levels could not be read as plain data.");
}

/**
 * Check one location from untrusted input, on its own (its parent and level
 * are checked against the others by `indexLocations`). Returns a fresh,
 * frozen copy, or every problem found. Never throws.
 */
export function validateStorageLocation(input: unknown): Validated<StorageLocation> {
  return guarded(() => {
    const issues = new IssueList();
    const view = readTop(input, "A location must be a plain object.", FLAT_LIMITS, issues);
    if (view === undefined) return { ok: false, issues: issues.items };
    const d = view.data;
    unknownKeys(d, LOCATION_KEYS, "a location", issues);
    if (!isLocationId(d.id)) {
      issues.add(["id"], "invalid_id", "The location ID must be a lowercase version 4 UUID.");
    }
    checkOrganization(d.organizationId, "Every location", issues);
    if (d.siteId !== undefined && !isSiteId(d.siteId)) {
      issues.add(["siteId"], "invalid_id", "siteId must be a site ID.");
    }
    checkOneLine(d.name, ["name"], "location", MAX_LOCATION_NAME_LENGTH, issues);
    checkNote(d.note, issues);
    const kind = d.kind;
    if (!(LOCATION_KINDS as readonly unknown[]).includes(kind)) {
      issues.add(["kind"], "invalid_kind", `Kind must be one of: ${LOCATION_KINDS.join(", ")}.`);
    }
    if (d.container !== true) {
      for (const key of CONTAINER_KEYS) {
        if (d[key] !== undefined) {
          issues.add(
            [key],
            "not_a_container",
            `Only a container (a box, a folder, a drawer) has ${CONTAINER_FIELD_NAMES[key]}.`,
          );
        }
      }
    }
    if (kind === "external") {
      if (d.level !== undefined) {
        issues.add(["level"], "external_level", "An outside location has no storage level.");
      }
      if (d.parentId !== undefined) {
        issues.add(["parentId"], "external_parent", "An outside location can't sit in another.");
      }
      if (d.container !== undefined) {
        issues.add(["container"], "external_container", "An outside location isn't a container.");
      }
      if (d.agentId !== undefined && !isRecordId(d.agentId)) {
        issues.add(["agentId"], "invalid_id", "agentId must be a record ID.");
      }
      for (const key of ["environment", "security"] as const) {
        if (d[key] !== undefined) {
          issues.add(
            [key],
            "external_conditions",
            "An outside location's environment and security are its keeper's: put what you know in the note.",
          );
        }
      }
    } else {
      checkCare(d.environment, "environment", issues);
      checkCare(d.security, "security", issues);
      const level = d.level;
      if (
        typeof level !== "number" ||
        !Number.isInteger(level) ||
        level < 0 ||
        level >= MAX_STORAGE_LEVELS
      ) {
        issues.add(
          ["level"],
          "invalid_level",
          `level must be a whole number from 0 (the top storage level) to ${String(MAX_STORAGE_LEVELS - 1)}.`,
        );
      }
      if (d.parentId !== undefined) {
        if (!isLocationId(d.parentId)) {
          issues.add(["parentId"], "invalid_id", "parentId must be a location ID.");
        } else if (d.parentId === d.id) {
          issues.add(["parentId"], "self_reference", "A location can't sit in itself.");
        }
      }
      if (d.container !== undefined && d.container !== true) {
        issues.add(["container"], "invalid_container", "container is true, or left out.");
      }
      if (d.container === true) checkContainerFields(d, issues);
      if (d.agentId !== undefined) {
        issues.add(
          ["agentId"],
          "agent_not_external",
          "Only an outside location names who holds things there.",
        );
      }
    }
    if (issues.count > 0) return { ok: false, issues: issues.items };
    return { ok: true, value: view.copy as unknown as StorageLocation };
  }, "This location could not be read as plain data.");
}

/**
 * Check one move from untrusted input, on its own (its location and its
 * place in the record's history are checked by `indexMoves` and
 * `withMove`). Returns a fresh, frozen copy, or every problem found. Never
 * throws.
 */
export function validateStorageMove(input: unknown): Validated<StorageMove> {
  return guarded(() => {
    const issues = new IssueList();
    const view = readTop(input, "A move must be a plain object.", FLAT_LIMITS, issues);
    if (view === undefined) return { ok: false, issues: issues.items };
    const d = view.data;
    unknownKeys(d, MOVE_KEYS, "a move", issues);
    if (!isMoveId(d.id)) {
      issues.add(["id"], "invalid_id", "The move ID must be a lowercase version 4 UUID.");
    }
    checkOrganization(d.organizationId, "Every move", issues);
    if (!isRecordId(d.recordId)) {
      issues.add(["recordId"], "invalid_id", "recordId must be a record ID.");
    }
    if (!isLocationId(d.locationId)) {
      issues.add(["locationId"], "invalid_id", "locationId must be a location ID.");
    }
    if (d.position !== undefined) {
      checkLine(d.position, ["position"], "A position", MAX_POSITION_LENGTH, issues);
    }
    if (d.authorisedBy !== undefined) {
      checkLine(
        d.authorisedBy,
        ["authorisedBy"],
        "The name of who authorized it",
        MAX_MOVE_AUTHORISER_LENGTH,
        issues,
      );
    }
    const reason = d.reason;
    const knownReason = (MOVE_REASONS as readonly unknown[]).includes(reason);
    if (!knownReason) {
      issues.add(
        ["reason"],
        "invalid_reason",
        `Reason must be one of: ${MOVE_REASONS.join(", ")}.`,
      );
    }
    const movedOn = d.movedOn;
    if (!isIsoDay(movedOn)) {
      issues.add(["movedOn"], "invalid_date", "movedOn must be a day written YYYY-MM-DD.");
    }
    const recorded = parseUtc(d.recordedAt);
    if (recorded === undefined) {
      issues.add(
        ["recordedAt"],
        "invalid_timestamp",
        "recordedAt must be an ISO 8601 UTC timestamp like 2026-11-20T16:05:00.000Z.",
      );
    } else if (isIsoDay(movedOn) && movedOn > dayAfter(recorded)) {
      // A day of slack for time zones; a move planned for later isn't a move yet.
      issues.add(
        ["movedOn"],
        "future_move",
        "A move can't be dated after the day it was written down. Record it when it happens.",
      );
    }
    const back = d.expectedReturnOn;
    if (back !== undefined) {
      if (!isIsoDay(back)) {
        issues.add(
          ["expectedReturnOn"],
          "invalid_date",
          "expectedReturnOn must be a day written YYYY-MM-DD.",
        );
      } else if (knownReason && !TEMPORARY_MOVE_REASONS.includes(reason as MoveReason)) {
        issues.add(
          ["expectedReturnOn"],
          "unexpected_return_date",
          `A ${reason as MoveReason} move isn't temporary, so it has no expected return date.`,
        );
      } else if (isIsoDay(movedOn) && back < movedOn) {
        issues.add(
          ["expectedReturnOn"],
          "return_before_move",
          "The expected return date is before the day it moved.",
        );
      }
    }
    checkNote(d.note, issues);
    if (issues.count > 0) return { ok: false, issues: issues.items };
    return { ok: true, value: view.copy as unknown as StorageMove };
  }, "This move could not be read as plain data.");
}

/**
 * Check one container profile from untrusted input: an ID, the
 * organization, a one-line name, three inside dimensions (numbers more than
 * 0, at most `MAX_PROFILE_DIMENSION`) and their unit. Returns a fresh,
 * frozen copy, or every problem found. Never throws.
 */
export function validateContainerProfile(input: unknown): Validated<ContainerProfile> {
  return guarded(() => {
    const issues = new IssueList();
    const view = readTop(input, "A container profile must be a plain object.", FLAT_LIMITS, issues);
    if (view === undefined) return { ok: false, issues: issues.items };
    const d = view.data;
    unknownKeys(d, PROFILE_KEYS, "a container profile", issues);
    if (!isContainerProfileId(d.id)) {
      issues.add(["id"], "invalid_id", "The profile ID must be a lowercase version 4 UUID.");
    }
    checkOrganization(d.organizationId, "Every container profile", issues);
    checkOneLine(d.name, ["name"], "container profile", MAX_PROFILE_NAME_LENGTH, issues);
    for (const key of ["width", "height", "depth"] as const) {
      const value = d[key];
      if (
        typeof value !== "number" ||
        !Number.isFinite(value) ||
        value <= 0 ||
        value > MAX_PROFILE_DIMENSION
      ) {
        issues.add(
          [key],
          "invalid_dimension",
          `The ${key} must be a number more than 0 and at most ${String(MAX_PROFILE_DIMENSION)}.`,
        );
      }
    }
    if (!(PROFILE_UNITS as readonly unknown[]).includes(d.unit)) {
      issues.add(["unit"], "invalid_unit", `The unit must be one of: ${PROFILE_UNITS.join(", ")}.`);
    }
    checkNote(d.note, issues);
    if (issues.count > 0) return { ok: false, issues: issues.items };
    return { ok: true, value: view.copy as unknown as ContainerProfile };
  }, "This container profile could not be read as plain data.");
}

/**
 * Make a new move with a fresh ID, recorded now, then validate it. `now` is
 * for tests; it defaults to the current time.
 */
export function createStorageMove(
  input: Omit<StorageMove, "id" | "recordedAt">,
  now: Date = new Date(),
): Validated<StorageMove> {
  let time: number;
  try {
    time = Date.prototype.getTime.call(now);
  } catch {
    time = Number.NaN;
  }
  if (Number.isNaN(time)) {
    return refused([], "invalid_time", "The time the move was recorded is not a valid date.");
  }
  try {
    if (types.isProxy(input) || !isPlainObject(input)) {
      return refused([], "not_an_object", "A move must be a plain object.");
    }
    const issues = new IssueList();
    const copy = readPlainData(input, [], FLAT_LIMITS, issues);
    if (copy === undefined || !isPlainObject(copy)) return { ok: false, issues: issues.items };
    return validateStorageMove({
      ...copy,
      id: newMoveId(),
      recordedAt: new Date(time).toISOString(),
    });
  } catch {
    return refused([], "unreadable", "This move could not be read as plain data.");
  }
}

// ---------------------------------------------------------------------------
// Locations

interface IndexData {
  readonly organizationId: OrganizationId;
  readonly levels: readonly string[];
  readonly byId: ReadonlyMap<LocationId, StorageLocation>;
  readonly children: ReadonlyMap<LocationId, readonly LocationId[]>;
  readonly labels: ReadonlyMap<LocationId, string>;
  /** Containers by `barcodeKey`. */
  readonly barcodes: ReadonlyMap<string, LocationId>;
  /** The profiles given to `indexLocations`, by ID (empty when none were given). */
  readonly profiles: ReadonlyMap<ContainerProfileId, ContainerProfile>;
}

const LOCATION_INDEXES = new WeakMap<object, IndexData>();

/**
 * Validate an organization's storage levels and all its locations once, and
 * index them. Refuses the whole list when any location is invalid, two share
 * an ID, a parent is missing, outside or not at a higher level, a level has
 * no name, two siblings share a name (ignoring case), or anything belongs to
 * another organization (`mixed_organizations`). Never throws.
 */
export function indexLocations(
  levels: unknown,
  locations: unknown,
  profiles?: unknown,
): Validated<LocationIndex> {
  try {
    const checkedLevels = validateStorageLevels(levels);
    if (!checkedLevels.ok) return prefixed(["levels"], checkedLevels.issues);
    const list = readList(locations, MAX_LOCATIONS, "locations");
    if (!list.ok) return list;
    const checkedProfiles = profiles === undefined ? undefined : indexProfiles(profiles);
    if (checkedProfiles !== undefined && !checkedProfiles.ok) {
      return prefixed(["profiles"], checkedProfiles.issues);
    }
    const issues = new IssueList();
    const valid: StorageLocation[] = [];
    list.value.forEach((given, i) => {
      if (issues.full) return;
      const checked = validateStorageLocation(given);
      if (!checked.ok) {
        for (const found of checked.issues)
          issues.add([i, ...found.path], found.code, found.message);
      } else {
        valid.push(checked.value);
      }
    });
    if (issues.count > 0) return { ok: false, issues: issues.items };
    const organizationId = checkedLevels.value.organizationId;
    const profileList = checkedProfiles === undefined ? [] : [...checkedProfiles.value.values()];
    if (oneOrganization([checkedLevels.value, ...valid, ...profileList]) === "mixed") {
      return { ok: false, issues: [mixedOrganizationsIssue([], "These locations and levels")] };
    }
    const levelNames = checkedLevels.value.levels;
    const byId = new Map<LocationId, StorageLocation>();
    valid.forEach((loc, i) => {
      if (byId.has(loc.id)) {
        issues.add([i, "id"], "duplicate_id", "Two locations have the same ID.");
      } else {
        byId.set(loc.id, loc);
      }
    });
    // With two locations under one ID, parents and names can't be checked reliably.
    if (issues.count > 0) return { ok: false, issues: issues.items };
    const children = new Map<LocationId, LocationId[]>();
    const siblingNames = new Map<string, Set<string>>();
    const barcodes = new Map<string, LocationId>();
    valid.forEach((loc, i) => {
      if (loc.barcode !== undefined) {
        // validateStorageLocation checked its form, so it has a key.
        const key = barcodeKey(loc.barcode) ?? loc.barcode;
        if (barcodes.has(key)) {
          issues.add(
            [i, "barcode"],
            "duplicate_barcode",
            `Two containers have the barcode ${shown(loc.barcode)}. Each barcode finds one container.`,
          );
        } else {
          barcodes.set(key, loc.id);
        }
      }
      if (
        loc.profileId !== undefined &&
        checkedProfiles !== undefined &&
        !checkedProfiles.value.has(loc.profileId)
      ) {
        issues.add(
          [i, "profileId"],
          "unknown_profile",
          `${shown(loc.name)} is made to a container profile that doesn't exist.`,
        );
      }
      if (loc.level !== undefined && loc.level >= levelNames.length) {
        issues.add(
          [i, "level"],
          "unknown_level",
          `${shown(loc.name)} is at level ${String(loc.level)}, but only ${String(levelNames.length)} storage levels are named.`,
        );
      }
      if (loc.parentId !== undefined) {
        const parent = byId.get(loc.parentId);
        if (parent === undefined) {
          issues.add(
            [i, "parentId"],
            "unknown_parent",
            `${shown(loc.name)} sits in a location that doesn't exist.`,
          );
        } else if (parent.kind === "external") {
          issues.add(
            [i, "parentId"],
            "external_parent",
            `${shown(loc.name)} can't sit in an outside location.`,
          );
        } else if (parent.siteId !== loc.siteId) {
          issues.add(
            [i, "parentId"],
            "other_site",
            `${shown(loc.name)} can't sit in another site's storage.`,
          );
        } else if (
          parent.level === undefined ||
          loc.level === undefined ||
          parent.level >= loc.level
        ) {
          // Strictly deeper levels also make a loop impossible.
          issues.add(
            [i, "parentId"],
            "level_order",
            `${shown(loc.name)} must be at a lower storage level than ${shown(parent.name)}, the location it sits in.`,
          );
        } else {
          const kids = children.get(parent.id) ?? [];
          kids.push(loc.id);
          children.set(parent.id, kids);
        }
      }
      // A site's top-level rooms and outside places share one list, so they share one name space.
      const group = loc.parentId ?? `top:${loc.siteId ?? ""}`;
      const names = siblingNames.get(group) ?? new Set<string>();
      const folded = fold(loc.name);
      if (names.has(folded)) {
        issues.add(
          [i, "name"],
          "duplicate_name",
          `Two locations in the same place are called ${shown(loc.name)}.`,
        );
      }
      names.add(folded);
      siblingNames.set(group, names);
    });
    if (issues.count > 0) return { ok: false, issues: issues.items };
    const labels = new Map<LocationId, string>();
    for (const loc of valid) labels.set(loc.id, makeLabel(loc, byId));
    const frozenChildren = new Map<LocationId, readonly LocationId[]>();
    for (const [id, kids] of children) frozenChildren.set(id, Object.freeze(kids));
    const index: LocationIndex = Object.freeze({
      organizationId,
      levels: levelNames,
      size: byId.size,
    });
    LOCATION_INDEXES.set(index, {
      organizationId,
      levels: levelNames,
      byId,
      children: frozenChildren,
      labels,
      barcodes,
      profiles: checkedProfiles?.value ?? new Map(),
    });
    return { ok: true, value: index };
  } catch {
    return refused([], "unreadable", "The locations could not be read as plain data.");
  }
}

/** Check a list of container profiles: each valid, IDs and names (ignoring case) unique. */
function indexProfiles(
  input: unknown,
): Validated<ReadonlyMap<ContainerProfileId, ContainerProfile>> {
  const list = readList(input, MAX_CONTAINER_PROFILES, "container profiles");
  if (!list.ok) return list;
  const issues = new IssueList();
  const byId = new Map<ContainerProfileId, ContainerProfile>();
  const names = new Set<string>();
  list.value.forEach((given, i) => {
    if (issues.full) return;
    const checked = validateContainerProfile(given);
    if (!checked.ok) {
      for (const found of checked.issues) issues.add([i, ...found.path], found.code, found.message);
      return;
    }
    const profile = checked.value;
    if (byId.has(profile.id)) {
      issues.add([i, "id"], "duplicate_id", "Two container profiles have the same ID.");
    }
    const folded = fold(profile.name);
    if (names.has(folded)) {
      issues.add(
        [i, "name"],
        "duplicate_name",
        `Two container profiles are called ${shown(profile.name)}.`,
      );
    }
    names.add(folded);
    byId.set(profile.id, profile);
  });
  if (issues.count > 0) return { ok: false, issues: issues.items };
  if (oneOrganization([...byId.values()]) === "mixed") {
    return { ok: false, issues: [mixedOrganizationsIssue([], "These container profiles")] };
  }
  return { ok: true, value: byId };
}

/**
 * The container with this barcode (compared ignoring case and surrounding
 * spaces, as a scanner or a person types it), or `undefined`.
 */
export function locationByBarcode(
  index: LocationIndex,
  barcode: unknown,
): StorageLocation | undefined {
  const data = indexData(index);
  const key = barcodeKey(barcode);
  if (data === undefined || key === undefined) return undefined;
  const id = data.barcodes.get(key);
  return id === undefined ? undefined : data.byId.get(id);
}

/** One container profile given to `indexLocations`, or `undefined`. */
export function containerProfile(index: LocationIndex, id: unknown): ContainerProfile | undefined {
  const data = indexData(index);
  return data !== undefined && isContainerProfileId(id) ? data.profiles.get(id) : undefined;
}

/** Every container profile given to `indexLocations`, by name. */
export function containerProfiles(index: LocationIndex): readonly ContainerProfile[] {
  const data = indexData(index);
  if (data === undefined) return Object.freeze([]);
  return Object.freeze(
    [...data.profiles.values()].sort(
      (a, b) => a.name.localeCompare(b.name, "en", { numeric: true }) || (a.id < b.id ? -1 : 1),
    ),
  );
}

/**
 * Where a record is, as EAD `<container>`s (T-133e1): each container on its
 * current location's path, outermost first, typed by its container type (or
 * its storage level's name) and valued by its indicator (or its name), then
 * the record's position. Empty when it is in no container. Never throws.
 */
export function containerTrail(
  log: MoveLog,
  recordId: RecordId,
): readonly { readonly type?: string; readonly value: string }[] {
  const data = logData(log);
  const history = data?.byRecord.get(recordId);
  const last = history?.[history.length - 1];
  if (data === undefined || last === undefined) return Object.freeze([]);
  const trail: { type?: string; value: string }[] = [];
  let at = data.index.byId.get(last.locationId);
  for (let i = 0; at !== undefined && i <= MAX_STORAGE_LEVELS; i += 1) {
    if (at.container === true) {
      const type =
        at.containerType ?? (at.level === undefined ? undefined : data.index.levels[at.level]);
      trail.unshift(
        type === undefined
          ? { value: at.indicator ?? at.name }
          : { type, value: at.indicator ?? at.name },
      );
    }
    at = at.parentId === undefined ? undefined : data.index.byId.get(at.parentId);
  }
  if (trail.length === 0) return Object.freeze([]);
  const position = positionOf(history ?? [], last);
  if (position !== null) trail.push({ value: position });
  return Object.freeze(trail.map((c) => Object.freeze(c)));
}

/** A container profile's inside volume in cubic feet (T-133f3). */
export function profileCubicFeet(
  profile: Pick<ContainerProfile, "width" | "height" | "depth" | "unit">,
): number {
  const inch = profile.unit === "cm" ? 1 / 2.54 : 1;
  return (profile.width * inch * (profile.height * inch) * (profile.depth * inch)) / 1728;
}

/** "1 cubic foot", "2.5 cubic feet". */
function feetWords(value: number): string {
  return `${String(value)} cubic ${value === 1 ? "foot" : "feet"}`;
}

/** What "calculate extent" found (T-133f3, D-290). */
export interface ExtentFound {
  /** The outermost containers the records sit in. */
  readonly containers: number;
  /** Of those, how many have no profile, so their space is unknown. */
  readonly withoutProfile: number;
  /** The space the profiled ones take, in cubic feet, rounded to 0.01. */
  readonly cubicFeet: number;
  /** How many of the records have no current location in a container. */
  readonly notInContainers: number;
  /** A draft for the extent field, e.g. "3.5 cubic feet (12 boxes)", or null when nothing was found. */
  readonly draft: string | null;
}

/**
 * Calculate extent (ArchivesSpace's name): the outermost containers the
 * given records are in now (folders count with their box), and the space
 * their profiles take. Records not in any container are counted apart.
 * Never throws.
 */
export function calculateExtent(log: MoveLog, recordIds: readonly RecordId[]): ExtentFound {
  const data = logData(log);
  const empty = { containers: 0, withoutProfile: 0, cubicFeet: 0, notInContainers: 0, draft: null };
  if (data === undefined) return Object.freeze(empty);
  const outer = new Set<LocationId>();
  let loose = 0;
  for (const recordId of new Set(recordIds)) {
    const history = data.byRecord.get(recordId);
    const last = history?.[history.length - 1];
    let at = last === undefined ? undefined : data.index.byId.get(last.locationId);
    let box: StorageLocation | undefined;
    for (let i = 0; at !== undefined && i <= MAX_STORAGE_LEVELS; i += 1) {
      if (at.container === true) box = at;
      at = at.parentId === undefined ? undefined : data.index.byId.get(at.parentId);
    }
    if (box === undefined) loose += 1;
    else outer.add(box.id);
  }
  let feet = 0;
  let unknown = 0;
  for (const id of outer) {
    const box = data.index.byId.get(id);
    const profile =
      box?.profileId === undefined ? undefined : data.index.profiles.get(box.profileId);
    if (profile === undefined) unknown += 1;
    else feet += profileCubicFeet(profile);
  }
  const cubicFeet = Math.round(feet * 100) / 100;
  const count = outer.size;
  const boxes = `${String(count)} ${count === 1 ? "container" : "containers"}`;
  const draft =
    count === 0
      ? null
      : unknown === count
        ? boxes
        : `${feetWords(Math.max(Math.round(feet * 10) / 10, 0.1))} (${boxes}${unknown > 0 ? `, ${String(unknown)} of unknown size` : ""})`;
  return Object.freeze({
    containers: count,
    withoutProfile: unknown,
    cubicFeet,
    notInContainers: loose,
    draft,
  });
}

/** True if `value` is an index made by `indexLocations`. */
export function isLocationIndex(value: unknown): value is LocationIndex {
  return typeof value === "object" && value !== null && LOCATION_INDEXES.has(value);
}

/** One location from an index, or `undefined`. */
export function storageLocation(index: LocationIndex, id: unknown): StorageLocation | undefined {
  const data = indexData(index);
  return data !== undefined && isLocationId(id) ? data.byId.get(id) : undefined;
}

/**
 * A location and the ones it sits in, top first: Archive room, Shelf A,
 * Box 001. `undefined` for an unknown location or something not an index.
 */
export function locationPath(
  index: LocationIndex,
  id: unknown,
): readonly StorageLocation[] | undefined {
  const data = indexData(index);
  if (data === undefined || !isLocationId(id)) return undefined;
  const path: StorageLocation[] = [];
  let at = data.byId.get(id);
  // The levels strictly rise toward the top, so this ends within MAX_STORAGE_LEVELS steps.
  while (at !== undefined && path.length <= MAX_STORAGE_LEVELS) {
    path.unshift(at);
    at = at.parentId === undefined ? undefined : data.byId.get(at.parentId);
  }
  return path.length === 0 ? undefined : Object.freeze(path);
}

/** A location's path as one line, e.g. "Archive room › Shelf A › Box 001". */
export function locationLabel(index: LocationIndex, id: unknown): string | undefined {
  const data = indexData(index);
  return data !== undefined && isLocationId(id) ? data.labels.get(id) : undefined;
}

/** The locations directly inside one location (or the top-level ones, for `undefined`), by name. */
export function locationChildren(
  index: LocationIndex,
  id: LocationId | undefined,
): readonly StorageLocation[] {
  const data = indexData(index);
  if (data === undefined) return Object.freeze([]);
  const found =
    id === undefined
      ? [...data.byId.values()].filter((loc) => loc.parentId === undefined)
      : (data.children.get(id) ?? []).flatMap((kid) => data.byId.get(kid) ?? []);
  return Object.freeze(found.sort(byName));
}

// ---------------------------------------------------------------------------
// Moves

interface LogData {
  readonly index: IndexData;
  readonly ids: ReadonlySet<MoveId>;
  /** Each record's moves, oldest first. */
  readonly byRecord: ReadonlyMap<RecordId, readonly StorageMove[]>;
  readonly size: number;
}

const MOVE_LOGS = new WeakMap<object, LogData>();

/**
 * Validate an organization's moves once, against its location index, and
 * index them by record. Refuses the whole log when a move is invalid, two
 * share an ID, a move goes to a location not in the index, a placement or
 * rehousing goes to an outside location (`external_normal_location`), a
 * return doesn't go to the record's normal location at the time
 * (`not_normal_location`), a departure leaves while the record is away or
 * outside (`departure_while_away`), a move other than a placement (or a
 * correction to an outside location, written down after the departure)
 * follows a departure (`move_after_departure`), or any move belongs to another
 * organization than the index (`mixed_organizations`). Never throws.
 */
export function indexMoves(index: LocationIndex, moves: unknown): Validated<MoveLog> {
  try {
    const data = indexData(index);
    if (data === undefined) return notAnIndex();
    const list = readList(moves, MAX_MOVES, "moves");
    if (!list.ok) return list;
    const issues = new IssueList();
    const valid: { move: StorageMove; at: number }[] = [];
    list.value.forEach((given, i) => {
      if (issues.full) return;
      const checked = validateStorageMove(given);
      if (!checked.ok) {
        for (const found of checked.issues)
          issues.add([i, ...found.path], found.code, found.message);
      } else {
        valid.push({ move: checked.value, at: i });
      }
    });
    if (issues.count > 0) return { ok: false, issues: issues.items };
    return buildLog(data, valid);
  } catch {
    return refused([], "unreadable", "The moves could not be read as plain data.");
  }
}

/**
 * Check an edit to the storage levels or locations (a rename, a box moved
 * to another shelf, a level removed in Settings, a location deleted)
 * against the moves before saving it: the new levels and locations are
 * indexed, and every move already in `log` is checked again against them.
 * Returns the new index and the log rebuilt on it, or every problem, so an
 * edit that would make the history unreadable (a used location deleted, a
 * normal location turned into an outside one, a level still in use
 * removed) is refused instead of saved. Never throws.
 */
export function reindexLocations(
  log: MoveLog,
  levels: unknown,
  locations: unknown,
  profiles?: unknown,
): Validated<{ readonly index: LocationIndex; readonly log: MoveLog }> {
  try {
    const data = logData(log);
    if (data === undefined) return notALog();
    const index = indexLocations(levels, locations, profiles);
    if (!index.ok) return index;
    const next = indexData(index.value);
    if (next === undefined) return notAnIndex();
    const moves: { move: StorageMove; at: string | number }[] = [];
    for (const history of data.byRecord.values()) {
      for (const move of history) moves.push({ move, at: move.id });
    }
    const rebuilt = buildLog(next, moves);
    if (!rebuilt.ok) return rebuilt;
    return { ok: true, value: Object.freeze({ index: index.value, log: rebuilt.value }) };
  } catch {
    return refused([], "unreadable", "The locations could not be read as plain data.");
  }
}

/** Index already validated moves; `at` is where each came from, for issue paths. */
function buildLog(
  data: IndexData,
  valid: readonly { readonly move: StorageMove; readonly at: string | number }[],
): Validated<MoveLog> {
  const issues = new IssueList();
  if (valid.some(({ move }) => move.organizationId !== data.organizationId)) {
    return { ok: false, issues: [mixedOrganizationsIssue([], "These moves and locations")] };
  }
  const where = new Map<MoveId, string | number>();
  const ids = new Set<MoveId>();
  const byRecord = new Map<RecordId, StorageMove[]>();
  for (const { move, at } of valid) {
    if (issues.full) break;
    if (ids.has(move.id)) {
      issues.add([at, "id"], "duplicate_id", "Two moves have the same ID.");
      continue;
    }
    ids.add(move.id);
    where.set(move.id, at);
    if (!data.byId.has(move.locationId)) {
      issues.add(
        [at, "locationId"],
        "unknown_location",
        "This move goes to a location that doesn't exist.",
      );
      continue;
    }
    if (move.position !== undefined && data.byId.get(move.locationId)?.kind === "external") {
      issues.add(
        [at, "position"],
        "position_outside",
        "A position is a place in one of the organization's own boxes or shelves, not outside.",
      );
      continue;
    }
    const list = byRecord.get(move.recordId) ?? [];
    list.push(move);
    byRecord.set(move.recordId, list);
  }
  if (issues.count > 0) return { ok: false, issues: issues.items };
  const sorted = new Map<RecordId, readonly StorageMove[]>();
  for (const [recordId, list] of byRecord) {
    const history = Object.freeze(list.sort(byWhen));
    for (const found of historyIssues(data, history, (m) => [where.get(m.id) ?? m.id])) {
      issues.add(found.path, found.code, found.message);
    }
    sorted.set(recordId, history);
  }
  if (issues.count > 0) return { ok: false, issues: issues.items };
  return { ok: true, value: makeLog({ index: data, ids, byRecord: sorted, size: ids.size }) };
}

/** True if `value` is a log made by `indexMoves` or `withMove`. */
export function isMoveLog(value: unknown): value is MoveLog {
  return typeof value === "object" && value !== null && MOVE_LOGS.has(value);
}

/**
 * Check a new move against a log before saving it, and return the log with
 * it added. The new move is checked as `indexMoves` would check it, in its
 * place in its record's history (so a back-dated move must fit too), and its
 * `recordedAt` can't be later than `now` (a few minutes of clock slack):
 * moves on one day are ordered by `recordedAt`, so a move stamped in the
 * future would stay "latest" for ever. Make new moves with
 * `createStorageMove`, which stamps the real time; never take `recordedAt`
 * from a client. The given log is not changed. Each call copies the log's
 * indexes, so add moves in bulk (an import) with `indexMoves`, not one
 * `withMove` at a time. `now` is for tests. Never throws.
 */
export function withMove(log: MoveLog, move: unknown, now: Date = new Date()): Validated<MoveLog> {
  try {
    const data = logData(log);
    if (data === undefined) return notALog();
    const checked = validateStorageMove(move);
    if (!checked.ok) return checked;
    const next = checked.value;
    const time = Date.prototype.getTime.call(now);
    if (Number.isNaN(time))
      return refused([], "invalid_time", "The current time is not a valid date.");
    if (Date.parse(next.recordedAt) > time + RECORDED_AT_SLACK_MS) {
      return refused(
        ["recordedAt"],
        "future_recorded",
        "This move says it was written down later than now. Make new moves with createStorageMove.",
      );
    }
    if (next.organizationId !== data.index.organizationId) {
      return { ok: false, issues: [mixedOrganizationsIssue([], "This move and the move log")] };
    }
    if (data.ids.has(next.id))
      return refused(["id"], "duplicate_id", "A move with this ID is already in the log.");
    if (data.size >= MAX_MOVES)
      return refused([], "too_many", `A log can hold at most ${String(MAX_MOVES)} moves.`);
    if (!data.index.byId.has(next.locationId)) {
      return refused(
        ["locationId"],
        "unknown_location",
        "This move goes to a location that doesn't exist.",
      );
    }
    const history = Object.freeze([...(data.byRecord.get(next.recordId) ?? []), next].sort(byWhen));
    const problems = historyIssues(data.index, history, (m) => (m.id === next.id ? [] : [m.id]));
    if (problems.length > 0) return { ok: false, issues: problems };
    const byRecord = new Map(data.byRecord);
    byRecord.set(next.recordId, history);
    const ids = new Set(data.ids);
    ids.add(next.id);
    return { ok: true, value: makeLog({ index: data.index, ids, byRecord, size: data.size + 1 }) };
  } catch {
    return refused([], "unreadable", "The move could not be read as plain data.");
  }
}

/** One record's moves, oldest first (an empty list when it never moved). */
export function moveHistory(log: MoveLog, recordId: RecordId): Validated<readonly StorageMove[]> {
  const data = logData(log);
  if (data === undefined) return notALog();
  return { ok: true, value: data.byRecord.get(recordId) ?? Object.freeze([]) };
}

/**
 * Where one record is now, where it normally lives, and whether it is
 * away. `null` when it has never moved (its location was never recorded).
 */
export function whereabouts(log: MoveLog, recordId: RecordId): Validated<Whereabouts | null> {
  const data = logData(log);
  if (data === undefined) return notALog();
  const history = data.byRecord.get(recordId);
  return {
    ok: true,
    value: history === undefined ? null : (summarize(data.index, recordId, history) ?? null),
  };
}

/**
 * Every record that is away (see `Whereabouts.away`: with an expected return
 * date outstanding, somewhere other than its normal location, or out on a
 * temporary move before it was ever placed; mockup Whereabouts), soonest due
 * back first, those with no date last. While a date is outstanding only a
 * `return` brings a record back: one never placed needs a placement to give
 * it a home and then a return there.
 */
export function awayFromNormal(log: MoveLog): Validated<readonly Whereabouts[]> {
  const data = logData(log);
  if (data === undefined) return notALog();
  const away: Whereabouts[] = [];
  for (const [recordId, history] of data.byRecord) {
    const where = summarize(data.index, recordId, history);
    if (where?.away === true) away.push(where);
  }
  return { ok: true, value: Object.freeze(away.sort(byDue)) };
}

/**
 * Every record that is away and was expected back before `today`
 * (`YYYY-MM-DD`, the organization's own date: the caller decides the time
 * zone). Most overdue first.
 */
export function overdueReturns(log: MoveLog, today: unknown): Validated<readonly Whereabouts[]> {
  if (!isIsoDay(today))
    return refused([], "invalid_date", "Today must be a day written YYYY-MM-DD.");
  const away = awayFromNormal(log);
  if (!away.ok) return away;
  return {
    ok: true,
    value: Object.freeze(
      away.value.filter((w) => w.expectedReturnOn !== null && w.expectedReturnOn < today),
    ),
  };
}

/**
 * The records now in one location (a box's contents list), and with
 * `within: true` also in every location inside it. Sorted by record ID.
 */
export function locationContents(
  log: MoveLog,
  locationId: unknown,
  options: { readonly within?: boolean } = {},
): Validated<readonly RecordId[]> {
  const data = logData(log);
  if (data === undefined) return notALog();
  if (!isLocationId(locationId) || !data.index.byId.has(locationId)) {
    return refused([], "unknown_location", "There is no such location.");
  }
  const places = new Set<LocationId>([locationId]);
  if (options.within === true) {
    const queue: LocationId[] = [locationId];
    for (let next = queue.pop(); next !== undefined; next = queue.pop()) {
      for (const kid of data.index.children.get(next) ?? []) {
        if (!places.has(kid)) {
          places.add(kid);
          queue.push(kid);
        }
      }
    }
  }
  const found: RecordId[] = [];
  for (const [recordId, history] of data.byRecord) {
    const last = history[history.length - 1];
    if (last !== undefined && places.has(last.locationId)) found.push(recordId);
  }
  return { ok: true, value: Object.freeze(found.sort()) };
}

/**
 * Whether a location can be deleted. It can't while other locations sit in
 * it (`has_children`), or while any move ever went to it (`in_history`):
 * a record's history must stay complete, so a closed room or a used box is
 * renamed or left empty, never deleted. Never throws.
 */
export function checkLocationDeletion(log: MoveLog, locationId: unknown): Validated<true> {
  const data = logData(log);
  if (data === undefined) return notALog();
  if (!isLocationId(locationId) || !data.index.byId.has(locationId)) {
    return refused([], "unknown_location", "There is no such location.");
  }
  const issues: Issue[] = [];
  const kids = data.index.children.get(locationId)?.length ?? 0;
  if (kids > 0) {
    issues.push(
      issue(
        [],
        "has_children",
        `${String(kids)} other location(s) sit in this one. Move or delete them first.`,
      ),
    );
  }
  let used = 0;
  for (const history of data.byRecord.values()) {
    for (const move of history) if (move.locationId === locationId) used += 1;
  }
  if (used > 0) {
    issues.push(
      issue(
        [],
        "in_history",
        `${String(used)} move(s) went to this location. It stays so every record's history stays complete.`,
      ),
    );
  }
  return issues.length > 0 ? { ok: false, issues } : { ok: true, value: true };
}

/**
 * One location of the index a log was built on, or `undefined`. Lets the
 * loans module (D-044) see where a past move went without a second index
 * that could disagree with the log.
 */
export function logLocation(log: MoveLog, id: unknown): StorageLocation | undefined {
  const data = logData(log);
  return data !== undefined && isLocationId(id) ? data.index.byId.get(id) : undefined;
}

/**
 * Every `departure` move in a log, oldest first, so the loans module can
 * report any that no loan in explains (D-044).
 */
export function departures(log: MoveLog): Validated<readonly StorageMove[]> {
  return movesWithReason(log, "departure");
}

/**
 * Every move with one reason in a log, oldest first: for the loans module,
 * which reports `loan_out` moves no loan out explains (D-044).
 */
export function movesWithReason(
  log: MoveLog,
  reason: MoveReason,
): Validated<readonly StorageMove[]> {
  const data = logData(log);
  if (data === undefined) return notALog();
  const found: StorageMove[] = [];
  for (const history of data.byRecord.values()) {
    for (const move of history) if (move.reason === reason) found.push(move);
  }
  return { ok: true, value: Object.freeze(found.sort(byWhen)) };
}

// ---------------------------------------------------------------------------
// Helpers. The exported ones are shared with the other staff-only modules
// (loans.ts, condition-checks.ts) and are not part of the package's API.

/**
 * What the log says about a record after some of its moves: the one walk
 * that both `summarize` and `historyIssues` use, so they can't disagree.
 */
interface HistoryState {
  /** The latest placement's or rehousing's location, cleared by a departure. */
  normal: LocationId | undefined;
  /**
   * The outstanding due date, given by a temporary move since the last
   * `return` (or departure). Only a `return` ends it; a correction, a
   * placement, a rehousing or a dateless move never clears it, so a record
   * out on a loan can't drop off the overdue list by being "found" at home
   * or given a new home on paper (review fix). Bring it back with a return.
   * While it is outstanding, a later dated move replaces it only as an
   * extension (the same reason, to the same location as `dueFrom`); any
   * other dated move keeps the earlier of the two dates, so a research trip
   * dated 2099 can't push a loan out off the overdue list (review fix).
   */
  due: string | null;
  /** The move that gave `due`. */
  dueFrom: StorageMove | undefined;
  /**
   * True after a departure until the next placement: only a placement, or a
   * correction to an outside location written down after the departure, may
   * follow.
   */
  departed: boolean;
  /** The departure, while `departed`. */
  departure: StorageMove | undefined;
  last: StorageMove | undefined;
}

function startState(): HistoryState {
  return {
    normal: undefined,
    due: null,
    dueFrom: undefined,
    departed: false,
    departure: undefined,
    last: undefined,
  };
}

function step(state: HistoryState, move: StorageMove): void {
  if (NORMAL_LOCATION_REASONS.includes(move.reason)) state.normal = move.locationId;
  else if (move.reason === "departure") state.normal = undefined;
  if (move.reason === "return" || move.reason === "departure") {
    state.due = null;
    state.dueFrom = undefined;
  } else if (move.expectedReturnOn !== undefined) {
    const from = state.dueFrom;
    const extension =
      from === undefined || (from.reason === move.reason && from.locationId === move.locationId);
    if (state.due === null || extension || move.expectedReturnOn < state.due) {
      state.due = move.expectedReturnOn;
      state.dueFrom = move;
    }
  }
  if (move.reason === "departure") {
    state.departed = true;
    state.departure = move;
  } else if (move.reason === "placement") {
    state.departed = false;
    state.departure = undefined;
  }
  state.last = move;
}

/** Problems with one record's history, oldest move first. */
function historyIssues(
  index: IndexData,
  history: readonly StorageMove[],
  pathOf: (move: StorageMove) => readonly (string | number)[],
): Issue[] {
  const problems: Issue[] = [];
  // What `summarize` would say just before each move.
  const state = startState();
  for (const move of history) {
    const { normal } = state;
    const place = index.byId.get(move.locationId);
    const before = problems.length;
    if (move.reason === "departure" && !inCare(index, state)) {
      // A departure would wipe the normal location and the due date, so a
      // record out on loan (or anywhere temporary) could vanish from the
      // overdue list (found in review). It must be home, inside, first.
      problems.push(
        issue(
          pathOf(move),
          "departure_while_away",
          "A record can only depart from a location inside the organization, while it is not away on a temporary move. Record its return first.",
        ),
      );
    }
    if (NORMAL_LOCATION_REASONS.includes(move.reason)) {
      if (place?.kind === "external") {
        problems.push(
          issue(
            pathOf(move),
            "external_normal_location",
            "A record's normal location must be inside the organization; use a temporary reason such as loan_out or conservation.",
          ),
        );
      }
    } else if (move.reason === "departure") {
      if (place?.kind !== "external") {
        problems.push(
          issue(
            pathOf(move),
            "departure_not_external",
            "A departure leaves the organization's care, so it goes to an outside location (the lender).",
          ),
        );
      }
    } else if (move.reason === "return" && move.locationId !== normal) {
      problems.push(
        issue(
          pathOf(move),
          "not_normal_location",
          normal === undefined
            ? "This record has no normal location yet, so it can't be returned. Record a placement to give it a home, then a return there: while an expected return date is outstanding, only a return brings it back."
            : "A return must go back to the record's normal location at the time.",
        ),
      );
    }
    // A departure recorded to the wrong outside location may be put right by
    // a correction to another outside location: the record stays departed
    // (not in care, no normal location), only its whereabouts change. The
    // correction must be written down after the departure, so a departure
    // back-dated before a correction can't make a record found outside
    // vanish from the away list.
    const fixesDeparture =
      move.reason === "correction" &&
      place?.kind === "external" &&
      state.departure !== undefined &&
      move.recordedAt > state.departure.recordedAt;
    if (
      state.departed &&
      move.reason !== "placement" &&
      !fixesDeparture &&
      problems.length === before
    ) {
      // A departed record is no longer here: only a placement (borrowed
      // again) can follow. So a departure back-dated before a later move
      // (a loan out still outstanding) makes the history invalid instead of
      // wiping the normal location while the record is out (review fix).
      problems.push(
        issue(
          pathOf(move),
          "move_after_departure",
          "This record departed before this move. Only a placement, or a correction to another outside location, can follow a departure; check the departure's date.",
        ),
      );
    }
    step(state, move);
  }
  return problems;
}

/**
 * True when a record is inside the organization and not away (the same rule
 * as `Whereabouts.away`): the only state it may depart from.
 */
function inCare(index: IndexData, state: HistoryState): boolean {
  const { last } = state;
  if (last === undefined || state.departed) return false;
  const kind = index.byId.get(last.locationId)?.kind;
  if (kind === undefined || kind === "external") return false;
  return !isAway(state);
}

/** `Whereabouts.away` for a state with at least one move. */
function isAway(state: HistoryState): boolean {
  const { last } = state;
  if (last === undefined || state.departed) return false;
  // An outstanding due date keeps it away, even at its normal location,
  // until a return is recorded.
  if (state.due !== null) return true;
  if (state.normal !== undefined) return last.locationId !== state.normal;
  // With no normal location recorded, a record is away while its latest
  // stretch is temporary: sent out for digitization before it was ever placed.
  return TEMPORARY_MOVE_REASONS.includes(last.reason);
}

function summarize(
  index: IndexData,
  recordId: RecordId,
  history: readonly StorageMove[],
): Whereabouts | undefined {
  // A log only holds non-empty histories of locations in its index, so the
  // `undefined` answers below can't happen; they keep the types honest.
  const last = history[history.length - 1];
  if (last === undefined) return undefined;
  // Walk the history: the normal location is the latest placement or
  // rehousing; the due date is the latest one given since the last return,
  // so a later correction, placement or dateless move doesn't drop it.
  const state = startState();
  for (const move of history) step(state, move);
  const normalId = state.normal;
  const current = index.byId.get(last.locationId);
  const currentLabel = index.labels.get(last.locationId);
  if (current === undefined || currentLabel === undefined) return undefined;
  const normal = normalId === undefined ? undefined : index.byId.get(normalId);
  const normalLabel = normalId === undefined ? undefined : index.labels.get(normalId);
  if (normalId !== undefined && (normal === undefined || normalLabel === undefined)) {
    return undefined;
  }
  // A record that departed is no longer the organization's to have away.
  const away = isAway(state);
  return Object.freeze({
    recordId,
    current,
    currentLabel,
    position: positionOf(history, last),
    since: last.movedOn,
    reason: last.reason,
    normal: normal ?? null,
    normalLabel: normalLabel ?? null,
    away,
    expectedReturnOn: away ? state.due : null,
    lastMove: last,
  });
}

/**
 * The latest move's position; for a `return` that gives none, the position
 * of the placement or rehousing that made that location normal (a record
 * coming back from a loan goes back into its own folder).
 */
function positionOf(history: readonly StorageMove[], last: StorageMove): string | null {
  if (last.position !== undefined) return last.position;
  if (last.reason !== "return") return null;
  for (let i = history.length - 2; i >= 0; i -= 1) {
    const move = history[i];
    if (move !== undefined && NORMAL_LOCATION_REASONS.includes(move.reason)) {
      return move.locationId === last.locationId ? (move.position ?? null) : null;
    }
  }
  return null;
}

function makeLabel(loc: StorageLocation, byId: ReadonlyMap<LocationId, StorageLocation>): string {
  const names: string[] = [];
  let at: StorageLocation | undefined = loc;
  while (at !== undefined && names.length <= MAX_STORAGE_LEVELS) {
    names.unshift(at.name);
    at = at.parentId === undefined ? undefined : byId.get(at.parentId);
  }
  return names.join(LOCATION_SEPARATOR);
}

function makeLog(data: LogData): MoveLog {
  const log: MoveLog = Object.freeze({
    organizationId: data.index.organizationId,
    size: data.size,
    records: data.byRecord.size,
  });
  MOVE_LOGS.set(log, data);
  return log;
}

function indexData(index: unknown): IndexData | undefined {
  return typeof index === "object" && index !== null ? LOCATION_INDEXES.get(index) : undefined;
}

function logData(log: unknown): LogData | undefined {
  return typeof log === "object" && log !== null ? MOVE_LOGS.get(log) : undefined;
}

/** Oldest first: by day moved, then by when it was written down, then by ID. */
function byWhen(a: StorageMove, b: StorageMove): number {
  if (a.movedOn !== b.movedOn) return a.movedOn < b.movedOn ? -1 : 1;
  if (a.recordedAt !== b.recordedAt) return a.recordedAt < b.recordedAt ? -1 : 1;
  return a.id < b.id ? -1 : a.id > b.id ? 1 : 0;
}

/** Soonest due first, no date last, then by record ID. */
function byDue(a: Whereabouts, b: Whereabouts): number {
  const ad = a.expectedReturnOn;
  const bd = b.expectedReturnOn;
  if (ad !== bd) {
    if (ad === null) return 1;
    if (bd === null) return -1;
    return ad < bd ? -1 : 1;
  }
  return a.recordId < b.recordId ? -1 : a.recordId > b.recordId ? 1 : 0;
}

function byName(a: StorageLocation, b: StorageLocation): number {
  return a.name.localeCompare(b.name, "en", { numeric: true }) || (a.id < b.id ? -1 : 1);
}

/** Case- and form-insensitive comparison key for names. */
export function fold(text: string): string {
  return text.normalize("NFC").toLowerCase();
}

/**
 * Read a caller's list once into a frozen shallow copy: Proxies, non-arrays,
 * holes and getters are refused, so nothing reads differently twice.
 */
export function readList(input: unknown, max: number, what: string): Validated<readonly unknown[]> {
  if (types.isProxy(input) || !Array.isArray(input)) {
    return refused([], "not_a_list", `The ${what} must be given as a list.`);
  }
  const length = input.length;
  if (length > max) return refused([], "too_many", `At most ${String(max)} ${what} are allowed.`);
  const copy: unknown[] = [];
  for (let i = 0; i < length; i += 1) {
    const slot = Object.getOwnPropertyDescriptor(input, i);
    if (slot === undefined || !("value" in slot)) {
      return refused(
        [i],
        "unreadable_entry",
        `Entry ${String(i)} of the ${what} can't be read as plain data.`,
      );
    }
    copy.push(slot.value);
  }
  return { ok: true, value: Object.freeze(copy) };
}

export interface TopView {
  readonly copy: Readonly<Record<string, JsonValue>>;
  readonly data: Readonly<Record<string, JsonValue | undefined>>;
}

export function readTop(
  input: unknown,
  notObject: string,
  limits: ReadLimits,
  issues: IssueList,
): TopView | undefined {
  if (types.isProxy(input) || !isPlainObject(input)) {
    issues.add([], "not_an_object", notObject);
    return undefined;
  }
  const read = readPlainData(input, [], limits, issues);
  if (read === undefined || !isPlainObject(read)) return undefined;
  // The copy the validators return has no prototype at any depth (S-012), so
  // an optional field left out (a loan item's `departureMoveId`, a move's
  // `expectedReturnOn`, a location's `parentId`) reads as undefined even when
  // `Object.prototype` has been polluted, wherever the copy is read later.
  const copy = withoutPrototypes(read) as Readonly<Record<string, JsonValue>>;
  // Read only the copy's own properties, never anything inherited.
  const data = Object.create(null) as Record<string, JsonValue | undefined>;
  for (const key of Object.keys(copy)) data[key] = copy[key];
  return { copy, data };
}

/**
 * A frozen copy of plain data whose objects have a null prototype, so a
 * missing key never finds an inherited value. Arrays stay arrays (indexes
 * are read below their length only, and plain data has no holes).
 */
function withoutPrototypes(value: JsonValue): JsonValue {
  if (Array.isArray(value)) {
    return Object.freeze((value as readonly JsonValue[]).map(withoutPrototypes));
  }
  if (typeof value === "object" && value !== null) {
    const out = Object.create(null) as Record<string, JsonValue>;
    for (const key of Object.keys(value)) {
      const item = Object.getOwnPropertyDescriptor(value, key)?.value as JsonValue;
      out[key] = withoutPrototypes(item);
    }
    return Object.freeze(out);
  }
  return value;
}

function checkOrganization(value: JsonValue | undefined, what: string, issues: IssueList): void {
  if (!isOrganizationId(value)) {
    issues.add(
      ["organizationId"],
      "invalid_organization",
      `${what} belongs to one organization: organizationId must be an organization ID.`,
    );
  }
}

/** True when `value` is a usable one-line name; otherwise adds the issues. */
function checkOneLine(
  value: JsonValue | undefined,
  path: readonly (string | number)[],
  what: string,
  max: number,
  issues: IssueList,
): boolean {
  if (typeof value !== "string" || value.trim().length === 0) {
    issues.add(path, "required", `Every ${what} needs a name.`);
    return false;
  }
  const before = issues.count;
  if (value !== value.trim()) {
    issues.add(path, "untrimmed", `The ${what} name starts or ends with spaces.`);
  }
  if (value.length > max) {
    issues.add(path, "too_long", `A ${what} name can be at most ${String(max)} characters.`);
  }
  if (value.includes("\u203a")) {
    issues.add(
      path,
      "separator_in_name",
      `A ${what} name can't contain "\u203a", which separates the parts of a location's path.`,
    );
  }
  if (ONE_LINE_BREAKS.test(value)) {
    issues.add(
      path,
      "control_characters",
      `A ${what} name must be one line, with no tabs or line breaks.`,
    );
  }
  return issues.count === before;
}

/** A one-line optional text field (not a name): trimmed, no breaks, not too long. */
function checkLine(
  value: JsonValue | undefined,
  path: readonly (string | number)[],
  what: string,
  max: number,
  issues: IssueList,
): void {
  if (typeof value !== "string" || value.trim().length === 0) {
    issues.add(
      path,
      "invalid_text",
      `${what} is one line of text; leave it out when there is none.`,
    );
    return;
  }
  if (value !== value.trim()) {
    issues.add(path, "untrimmed", `${what} starts or ends with spaces.`);
  }
  if (value.length > max) {
    issues.add(path, "too_long", `${what} can be at most ${String(max)} characters.`);
  }
  if (ONE_LINE_BREAKS.test(value)) {
    issues.add(
      path,
      "control_characters",
      `${what} must be one line, with no tabs or line breaks.`,
    );
  }
}

/** A container's type, indicator, barcode and profile. */
function checkContainerFields(
  d: Readonly<Record<string, JsonValue | undefined>>,
  issues: IssueList,
): void {
  if (d.containerType !== undefined) {
    checkLine(
      d.containerType,
      ["containerType"],
      "A container type",
      MAX_CONTAINER_TYPE_LENGTH,
      issues,
    );
  }
  if (d.indicator !== undefined) {
    checkLine(d.indicator, ["indicator"], "An indicator", MAX_INDICATOR_LENGTH, issues);
  }
  if (d.barcode !== undefined) {
    if (
      typeof d.barcode !== "string" ||
      d.barcode !== d.barcode.trim() ||
      barcodeKey(d.barcode) === undefined
    ) {
      issues.add(
        ["barcode"],
        "invalid_barcode",
        `A barcode is letters and digits, with ".", "_" or "-" between them, at most ${String(MAX_BARCODE_LENGTH)} characters.`,
      );
    }
  }
  if (d.profileId !== undefined && !isContainerProfileId(d.profileId)) {
    issues.add(["profileId"], "invalid_id", "profileId must be a container profile ID.");
  }
}

/** A location's environment or security (S-634): text, as long as a note. */
function checkCare(
  value: JsonValue | undefined,
  key: "environment" | "security",
  issues: IssueList,
): void {
  if (value === undefined) return;
  if (typeof value !== "string" || value.trim().length === 0) {
    issues.add(
      [key],
      "invalid_text",
      `The ${key} is text; leave it out when there is nothing to say.`,
    );
  } else if (value.length > MAX_STORAGE_NOTE_LENGTH) {
    issues.add(
      [key],
      "too_long",
      `The ${key} can be at most ${String(MAX_STORAGE_NOTE_LENGTH)} characters.`,
    );
  }
}

export function checkNote(value: JsonValue | undefined, issues: IssueList): void {
  if (value === undefined) return;
  if (typeof value !== "string" || value.trim().length === 0) {
    issues.add(
      ["note"],
      "invalid_note",
      "A note is text; leave it out when there is nothing to say.",
    );
  } else if (value.length > MAX_STORAGE_NOTE_LENGTH) {
    issues.add(
      ["note"],
      "too_long",
      `A note can be at most ${String(MAX_STORAGE_NOTE_LENGTH)} characters.`,
    );
  }
}

export function unknownKeys(
  view: Readonly<Record<string, JsonValue | undefined>>,
  allowed: readonly string[],
  what: string,
  issues: IssueList,
): void {
  const ok = new Set(allowed);
  for (const key of Object.keys(view)) {
    if (!ok.has(key)) {
      issues.add([key], "unknown_property", `${shown(key)} is not a property of ${what}.`);
    }
  }
}

/** Milliseconds since 1970, or undefined if not a real ISO 8601 UTC timestamp. */
export function parseUtc(value: unknown): number | undefined {
  if (typeof value !== "string" || !ISO_UTC.test(value)) return undefined;
  const ms = Date.parse(value);
  if (Number.isNaN(ms)) return undefined;
  return new Date(ms).toISOString() === value ? ms : undefined;
}

/** The UTC day after the one `ms` falls on, as `YYYY-MM-DD`. */
export function dayAfter(ms: number): string {
  const day = new Date(ms + 86_400_000).toISOString().slice(0, 10);
  // Past year 9999 the ISO form grows a sign; every allowed day is earlier.
  return ISO_DAY.test(day) ? day : "9999-12-31";
}

function prefixed(
  path: readonly (string | number)[],
  found: readonly Issue[],
): { readonly ok: false; readonly issues: readonly Issue[] } {
  return { ok: false, issues: found.map((f) => issue([...path, ...f.path], f.code, f.message)) };
}

function notAnIndex(): { readonly ok: false; readonly issues: readonly Issue[] } {
  return refused([], "not_a_location_index", "Give the location index made by indexLocations.");
}

function notALog(): { readonly ok: false; readonly issues: readonly Issue[] } {
  return refused([], "not_a_move_log", "Give the move log made by indexMoves or withMove.");
}

export function refused(
  path: readonly (string | number)[],
  code: string,
  message: string,
): { readonly ok: false; readonly issues: readonly Issue[] } {
  return { ok: false, issues: [issue(path, code, message)] };
}

export function guarded<T>(run: () => Validated<T>, message: string): Validated<T> {
  try {
    return run();
  } catch {
    return refused([], "unreadable", message);
  }
}

// ---------------------------------------------------------------------------
// Box and folder text into containers (T-133e2, T-133e3), kept in this
// module so one-request mode loads no module more (D-273).
/**
 * Box and folder text into containers (T-133e2, T-133e3; D-290).
 *
 * Records imported from EAD, or typed before containers existed, say where
 * they are as text in the staff storage-location field: "Box 1; Folder 2".
 * `parseContainerText` reads such text as a chain of containers, outermost
 * first; `planContainerLinks` matches each chain under one chosen place
 * (a shelf, a room) to the containers already there, lists the ones to
 * make, and the placement of each record, or says why a record can't be
 * placed. Nothing here saves anything: the service checks the plan with the
 * whole storage and writes it under the storage lock.
 *
 * The rules, chosen to be safe rather than clever:
 * - The text is split at `;`. Each part is a container type (letters and
 *   spaces: "Box", "Oversize folder") and an indicator (one word of
 *   letters, digits, `.`, `_`, `/` or `-`: "12", "3A", "2-3"). Any part that
 *   isn't (a shelf mark with commas, a sentence) leaves the whole record
 *   unplaced (`unreadable`), listed for staff.
 * - A container matches when its type and indicator are the same ignoring
 *   case, or, with no type and indicator recorded, its name is "Type
 *   Indicator". Two matches are `ambiguous`; the record is listed, not
 *   guessed.
 * - A record that has ever moved is left alone (`already_placed`): its
 *   history says where it is.
 * - A new container is filed one storage level below the place or box it
 *   goes in; past the last level the record is listed (`too_deep`). A new
 *   name already used by another place there is listed (`name_taken`).
 */

/** One container named in the text: "Box 12" is `{ type: "Box", indicator: "12" }`. */
export interface TextContainer {
  readonly type: string;
  readonly indicator: string;
}

const TYPE = /^[A-Za-z][A-Za-z ]{0,58}[A-Za-z]$|^[A-Za-z]$/;
const INDICATOR = /^[A-Za-z0-9][A-Za-z0-9._/-]{0,59}$/;

/** The most records one plan looks at. */
export const MAX_LINK_RECORDS = 2000;
/** The most new containers one plan may make. */
export const MAX_NEW_CONTAINERS = 500;

/** "Box 1; Folder 2" as a chain, outermost first, or undefined when it can't be read. */
export function parseContainerText(text: unknown): readonly TextContainer[] | undefined {
  if (typeof text !== "string") return undefined;
  const parts = text
    .split(";")
    .map((p) => p.trim().replace(/\s+/g, " "))
    .filter((p) => p !== "");
  if (parts.length === 0 || parts.length > 8) return undefined;
  const chain: TextContainer[] = [];
  for (const part of parts) {
    const at = part.lastIndexOf(" ");
    if (at < 1) return undefined;
    const type = part.slice(0, at);
    const indicator = part.slice(at + 1);
    if (!TYPE.test(type) || !INDICATOR.test(indicator)) return undefined;
    // "Box 1; Box 2" is two boxes side by side, not one in the other: not guessed.
    if (chain.some((c) => fold(c.type) === fold(type))) return undefined;
    chain.push({ type, indicator });
  }
  return chain;
}

/** Every location under `id`, at any depth. */
function below(index: LocationIndex, id: LocationId): StorageLocation[] {
  const out: StorageLocation[] = [];
  const queue = [id];
  for (let next = queue.pop(); next !== undefined; next = queue.pop()) {
    for (const kid of locationChildren(index, next)) {
      out.push(kid);
      queue.push(kid.id);
    }
  }
  return out;
}

/** The containers in some places, by what box and folder text calls them, and those places' names. */
interface ContainerLookup {
  /** Those whose type and indicator, or else whose name, are the ones asked for. */
  readonly matching: (type: string, indicator: string, name: string) => readonly StorageLocation[];
  readonly hasName: (name: string) => boolean;
}

function containerLookup(places: readonly StorageLocation[]): ContainerLookup {
  const byText = new Map<string, StorageLocation[]>();
  const names = new Set<string>();
  const marked = (type: string, indicator: string) => `${fold(type)}\u0000${fold(indicator)}`;
  for (const place of places) {
    names.add(fold(place.name));
    if (place.container !== true) continue;
    const key =
      place.containerType !== undefined && place.indicator !== undefined
        ? marked(place.containerType, place.indicator)
        : fold(place.name);
    byText.set(key, [...(byText.get(key) ?? []), place]);
  }
  return {
    matching: (type, indicator, name) => [
      ...(byText.get(marked(type, indicator)) ?? []),
      ...(byText.get(fold(name)) ?? []),
    ],
    hasName: (name) => names.has(fold(name)),
  };
}

/** A container the plan makes. `parent` is an existing location or an earlier new one's `key`. */
export interface NewContainer {
  readonly key: string;
  readonly parent: { readonly existing: LocationId } | { readonly made: string };
  readonly name: string;
  readonly containerType: string;
  readonly indicator: string;
  readonly level: number;
}

export type LinkTarget = { readonly existing: LocationId } | { readonly made: string };

export type UnplacedReason =
  "unreadable" | "ambiguous" | "already_placed" | "too_deep" | "name_taken" | "too_many" | "away";

export interface ContainerLinkPlan {
  readonly make: readonly NewContainer[];
  readonly place: readonly { readonly recordId: RecordId; readonly into: LinkTarget }[];
  readonly unplaced: readonly {
    readonly recordId: RecordId;
    readonly text: string;
    readonly reason: UnplacedReason;
  }[];
  /** With `rehouse`: the records already in the container their text names. */
  readonly same?: readonly RecordId[];
}

/**
 * Plan placing each record in the containers its text names, under
 * `placeId`. `undefined` when the place isn't in the index or is outside
 * the organization. Records with empty text are skipped. Never throws.
 *
 * With `rehouse` (a spreadsheet's box and folder columns, T-116) a record
 * placed before is planned into its new container too; one already there is
 * listed in `same`, and one away from its place (on loan, on show) is left
 * (`away`).
 */
export function planContainerLinks(
  index: LocationIndex,
  log: MoveLog,
  placeId: LocationId,
  items: readonly { readonly recordId: RecordId; readonly text: string }[],
  options: { readonly rehouse?: boolean } = {},
): ContainerLinkPlan | undefined {
  const place = storageLocation(index, placeId);
  if (place === undefined || place.kind === "external" || place.level === undefined) {
    return undefined;
  }
  const levels = index.levels.length;
  const make: NewContainer[] = [];
  const madeByKey = new Map<string, NewContainer>();
  const place_: { recordId: RecordId; into: LinkTarget }[] = [];
  const unplaced: { recordId: RecordId; text: string; reason: UnplacedReason }[] = [];
  const same: RecordId[] = [];
  // Each place's containers are gone over once, not once a record (S-1705).
  let anywhere: ContainerLookup | undefined;
  const inside = new Map<LocationId, ContainerLookup>();
  const directlyIn = (id: LocationId): ContainerLookup => {
    const found = inside.get(id) ?? containerLookup(locationChildren(index, id));
    inside.set(id, found);
    return found;
  };
  for (const { recordId, text } of items.slice(0, MAX_LINK_RECORDS)) {
    if (text.trim() === "") continue;
    const where = whereabouts(log, recordId);
    if (!where.ok || (where.value !== null && options.rehouse !== true)) {
      unplaced.push({ recordId, text, reason: "already_placed" });
      continue;
    }
    if (where.value?.away === true) {
      unplaced.push({ recordId, text, reason: "away" });
      continue;
    }
    const chain = parseContainerText(text);
    if (chain === undefined) {
      unplaced.push({ recordId, text, reason: "unreadable" });
      continue;
    }
    let at: LinkTarget = { existing: place.id };
    let atLevel = place.level;
    let atKey = place.id as string;
    let problem: UnplacedReason | undefined;
    const pending: NewContainer[] = [];
    for (const [step, c] of chain.entries()) {
      const key = `${atKey}\u0000${fold(c.type)}\u0000${fold(c.indicator)}`;
      const name = `${c.type} ${c.indicator}`;
      const made = madeByKey.get(key) ?? pending.find((p) => p.key === key);
      if (made !== undefined) {
        at = { made: made.key };
        atLevel = made.level;
        atKey = key;
        continue;
      }
      if ("existing" in at) {
        const kids = directlyIn(at.existing);
        // The outermost box may sit anywhere under the place (on a shelf in
        // the room chosen); the ones inside it, directly in it.
        if (step === 0) anywhere ??= containerLookup(below(index, place.id));
        const matches = (step === 0 && anywhere !== undefined ? anywhere : kids).matching(
          c.type,
          c.indicator,
          name,
        );
        if (matches.length > 1) {
          problem = "ambiguous";
          break;
        }
        const found = matches[0];
        if (found !== undefined) {
          at = { existing: found.id };
          atLevel = found.level ?? atLevel + 1;
          atKey = key;
          continue;
        }
        if (kids.hasName(name)) {
          problem = "name_taken";
          break;
        }
      }
      // At the level named for its type ("Box"), when that is below; else one down.
      const named = index.levels.findIndex((l) => fold(l) === fold(c.type));
      const level = named > atLevel ? named : atLevel + 1;
      if (level >= levels) {
        problem = "too_deep";
        break;
      }
      const fresh: NewContainer = {
        key,
        parent: at,
        name,
        containerType: c.type,
        indicator: c.indicator,
        level,
      };
      pending.push(fresh);
      at = { made: key };
      atLevel = fresh.level;
      atKey = key;
    }
    if (problem === undefined && make.length + pending.length > MAX_NEW_CONTAINERS) {
      problem = "too_many";
    }
    if (problem !== undefined) {
      unplaced.push({ recordId, text, reason: problem });
      continue;
    }
    if ("existing" in at && at.existing === where.value?.current.id) {
      same.push(recordId);
      continue;
    }
    for (const p of pending) {
      madeByKey.set(p.key, p);
      make.push(p);
    }
    place_.push({ recordId, into: at });
  }
  return Object.freeze({
    make: Object.freeze(make),
    place: Object.freeze(place_),
    unplaced: Object.freeze(unplaced),
    ...(options.rehouse === true ? { same: Object.freeze(same) } : {}),
  });
}
