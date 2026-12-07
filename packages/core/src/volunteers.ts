/**
 * Volunteers and their hours (roadmap T-142e, D-338).
 *
 * ===========================================================================
 * STAFF ONLY: who volunteers, what they can do and the hours they gave.
 * Volunteers are real people (D-001): nothing here reaches public output.
 * ===========================================================================
 *
 * A **volunteer** is an agent's volunteer profile: skills (short words or
 * phrases), since when, active or not, and a note. An **hours entry** is one
 * day's work: the day, the hours (a quarter of an hour at least, at most 24,
 * in quarters), the task, optionally the event record it was for, and a note.
 * Both are kept as the donor register's other rows: checked whole here,
 * versioned, never deleted (an entry recorded in error is voided).
 */
import { randomUUID } from "node:crypto";
import { type Validated } from "./issues.js";
import { checkDonorDay, checkDonorLine, checkDonorNote } from "./memberships.js";
import { isOrganizationId, type OrganizationId } from "./organizations.js";
import { IssueList, type JsonValue } from "./plain-data.js";
import { isRecordId, type RecordId } from "./record-id.js";
import { MAX_STORAGE_NOTE_LENGTH, guarded, readTop, unknownKeys } from "./storage.js";

declare const hoursIdBrand: unique symbol;
export type VolunteerHoursId = string & { readonly [hoursIdBrand]: true };

export const VOLUNTEER_STATUSES = ["active", "inactive"] as const;
export type VolunteerStatus = (typeof VOLUNTEER_STATUSES)[number];
export const MAX_VOLUNTEER_SKILLS = 20;
export const MAX_SKILL_LENGTH = 100;
/** The most hours entries one volunteer's page reads (the newest). */
export const MAX_VOLUNTEER_ENTRIES = 500;

export interface Volunteer {
  readonly organizationId: OrganizationId;
  /** The volunteer: an agent record (a person). */
  readonly agentId: RecordId;
  readonly skills: readonly string[];
  /** `YYYY-MM-DD`. */
  readonly since?: string;
  readonly status: VolunteerStatus;
  readonly note?: string;
}

export interface VolunteerHours {
  readonly id: VolunteerHoursId;
  readonly organizationId: OrganizationId;
  readonly agentId: RecordId;
  /** `YYYY-MM-DD`. */
  readonly workedOn: string;
  /** 0.25 to 24, in quarters of an hour. */
  readonly hours: number;
  readonly task: string;
  /** The event record the work was for, if any. */
  readonly eventId?: RecordId;
  /** Recorded in error: kept, but counted in no total. */
  readonly voided?: true;
  readonly note?: string;
}

const VOLUNTEER_KEYS = ["organizationId", "agentId", "skills", "since", "status", "note"] as const;
const HOURS_KEYS = [
  "id",
  "organizationId",
  "agentId",
  "workedOn",
  "hours",
  "task",
  "eventId",
  "voided",
  "note",
] as const;

const LIMITS = {
  maxDepth: 2,
  maxValues: 60,
  maxStringLength: MAX_STORAGE_NOTE_LENGTH,
  maxKeyLength: 64,
  maxTotalChars: 10_000,
} as const;

export function newVolunteerHoursId(): VolunteerHoursId {
  return randomUUID() as VolunteerHoursId;
}

export function isVolunteerHoursId(value: unknown): value is VolunteerHoursId {
  return isRecordId(value);
}

function checkOrgAndAgent(d: Readonly<Record<string, unknown>>, what: string, issues: IssueList) {
  if (!isOrganizationId(d.organizationId)) {
    issues.add(
      ["organizationId"],
      "invalid_organization",
      `Every ${what} belongs to one organization: organizationId must be an organization ID.`,
    );
  }
  if (!isRecordId(d.agentId)) {
    issues.add(["agentId"], "invalid_id", "agentId must be the record ID of an agent.");
  }
}

/** Checks one volunteer profile whole (D-338). */
export function validateVolunteer(input: unknown): Validated<Volunteer> {
  return guarded(() => {
    const issues = new IssueList();
    const view = readTop(input, "A volunteer must be a plain object.", LIMITS, issues);
    if (view === undefined) return { ok: false, issues: issues.items };
    const d = view.data;
    unknownKeys(d, VOLUNTEER_KEYS, "a volunteer", issues);
    checkOrgAndAgent(d, "volunteer", issues);
    const skills = d.skills;
    if (!Array.isArray(skills)) {
      issues.add(
        ["skills"],
        "not_a_list",
        "skills is a list of words or short phrases (or empty).",
      );
    } else {
      if (skills.length > MAX_VOLUNTEER_SKILLS) {
        issues.add(["skills"], "too_many", `At most ${String(MAX_VOLUNTEER_SKILLS)} skills.`);
      }
      const seen = new Set<string>();
      (skills as readonly JsonValue[]).forEach((skill, i) => {
        checkDonorLine(skill, ["skills", i], "skill", true, issues);
        if (typeof skill === "string" && skill.length > MAX_SKILL_LENGTH) {
          issues.add(
            ["skills", i],
            "too_long",
            `A skill is at most ${String(MAX_SKILL_LENGTH)} characters.`,
          );
        }
        const key = typeof skill === "string" ? skill.toLowerCase() : "";
        if (seen.has(key)) issues.add(["skills", i], "duplicate", "A skill is listed once.");
        seen.add(key);
      });
    }
    checkDonorDay(d.since, ["since"], false, issues);
    if (!(VOLUNTEER_STATUSES as readonly unknown[]).includes(d.status)) {
      issues.add(
        ["status"],
        "invalid_status",
        `status is one of: ${VOLUNTEER_STATUSES.join(", ")}.`,
      );
    }
    checkDonorNote(d.note, ["note"], "The note", issues);
    if (issues.count > 0) return { ok: false, issues: issues.items };
    return { ok: true, value: Object.freeze(view.copy) as unknown as Volunteer };
  }, "The volunteer could not be read as plain data.");
}

/** Checks one hours entry whole (D-338). */
export function validateVolunteerHours(input: unknown): Validated<VolunteerHours> {
  return guarded(() => {
    const issues = new IssueList();
    const view = readTop(input, "An hours entry must be a plain object.", LIMITS, issues);
    if (view === undefined) return { ok: false, issues: issues.items };
    const d = view.data;
    unknownKeys(d, HOURS_KEYS, "an hours entry", issues);
    if (!isVolunteerHoursId(d.id)) {
      issues.add(["id"], "invalid_id", "The entry's ID must be a lowercase version 4 UUID.");
    }
    checkOrgAndAgent(d, "hours entry", issues);
    checkDonorDay(d.workedOn, ["workedOn"], true, issues);
    const h = d.hours;
    if (typeof h !== "number" || !Number.isInteger(h * 4) || h < 0.25 || h > 24) {
      issues.add(
        ["hours"],
        "invalid_hours",
        "Hours are a quarter of an hour to 24, in quarters (1.5, 2.25).",
      );
    }
    checkDonorLine(d.task, ["task"], "task", true, issues);
    if (d.eventId !== undefined && !isRecordId(d.eventId)) {
      issues.add(["eventId"], "invalid_id", "eventId is the record ID of an event.");
    }
    if (d.voided !== undefined && d.voided !== true) {
      issues.add(["voided"], "invalid_flag", "voided is true, or left out.");
    }
    checkDonorNote(d.note, ["note"], "The note", issues);
    if (issues.count > 0) return { ok: false, issues: issues.items };
    return { ok: true, value: Object.freeze(view.copy) as unknown as VolunteerHours };
  }, "The hours entry could not be read as plain data.");
}

/** The hours of `entries` not voided, added exactly (in quarters). */
export function totalHours(entries: readonly Pick<VolunteerHours, "hours" | "voided">[]): number {
  let quarters = 0;
  for (const e of entries) if (e.voided !== true) quarters += Math.round(e.hours * 4);
  return quarters / 4;
}
