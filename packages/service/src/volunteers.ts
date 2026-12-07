/**
 * Volunteers and their hours through the service (T-142e, D-338; core:
 * volunteers.ts; db: volunteers.ts). Loaded when first used (D-273).
 *
 * **Who.** As the donor register (S-059a): an agent's volunteer profile and
 * hours are read with `donors.view` and saved with `donors.edit`, where the
 * person's donor sites reach the agent (`reaches`); out of reach, another
 * organization's, a record that isn't an agent and a missing one answer
 * alike. The organization's hours by year (for grant reports) only for
 * people holding `donors.view` on every site (or system managers), since they
 * add up every volunteer's.
 *
 * An entry's volunteer never changes; it may name an event record of the
 * organization (any other ID is refused alike). Nothing is deleted: an entry
 * recorded in error is voided, and counted in no total.
 *
 * STAFF ONLY: volunteers are real people; nothing here is ever public.
 */
import {
  isRecordId,
  isVolunteerHoursId,
  issue,
  newVolunteerHoursId,
  validateVolunteer,
  validateVolunteerHours,
  type Volunteer,
  type VolunteerHours,
  type RecordId,
} from "@oculus/core";
import { readRecordPlace } from "@oculus/db";
import {
  readVolunteer,
  readVolunteerHours,
  readVolunteerHoursEntry,
  saveVolunteer,
  saveVolunteerHoursEntry,
  volunteerHoursByYear,
  volunteerHoursTotal,
} from "@oculus/db/on-demand";
import { NOT_PERMITTED_MESSAGE, readAccess } from "./access.js";
import { donorSites, holdsDonorPermission } from "./accessions.js";
import { hasOnly, own, type Runner } from "./admin.js";
import { reaches } from "./memberships.js";
import type { ServiceRefusal, ServiceResult } from "./service.js";

export interface VolunteerPage {
  readonly profile?: {
    readonly volunteer: Volunteer;
    readonly version: number;
    readonly updatedAt: string;
  };
  readonly hours: readonly {
    readonly entry: VolunteerHours;
    readonly version: number;
    readonly updatedAt: string;
  }[];
  /** Every entry's hours, not voided (past the newest 500 too). */
  readonly totalHours: number;
}

export interface VolunteerOperations {
  readVolunteer(context: unknown, agentId: unknown): Promise<ServiceResult<VolunteerPage>>;
  /** Makes (`expectedVersion` 0) or changes an agent's volunteer profile. */
  saveVolunteer(
    context: unknown,
    agentId: unknown,
    volunteer: unknown,
    options?: unknown,
  ): Promise<ServiceResult<NonNullable<VolunteerPage["profile"]>>>;
  /** Makes (`entryId` null, `expectedVersion` 0) or changes an hours entry. */
  saveVolunteerHours(
    context: unknown,
    entryId: unknown,
    entry: unknown,
    options?: unknown,
  ): Promise<ServiceResult<VolunteerPage["hours"][number]>>;
  /** The organization's hours by year, newest first. */
  volunteerTotals(
    context: unknown,
  ): Promise<
    ServiceResult<
      readonly { readonly year: string; readonly hours: number; readonly volunteers: number }[]
    >
  >;
}

function refusal(path: (string | number)[], code: string, message: string): ServiceRefusal {
  return { ok: false, issues: [issue(path, code, message)] };
}

const NOT_PERMITTED = (): ServiceRefusal => refusal([], "not_permitted", NOT_PERMITTED_MESSAGE);
const UNKNOWN_MEMBER = (): ServiceRefusal =>
  refusal(["agentId"], "unknown_member", "There is no such agent here.");
const UNKNOWN_ENTRY = (): ServiceRefusal =>
  refusal(["entryId"], "unknown_hours", "There is no such hours entry here.");
const BAD_VERSION = (): ServiceRefusal =>
  refusal(
    ["options", "expectedVersion"],
    "invalid_version",
    "Give the version you edited (a whole number; 0 for a new one) as expectedVersion.",
  );
const CONFLICT = (): ServiceRefusal =>
  refusal(
    ["options", "expectedVersion"],
    "version_conflict",
    "It was changed by someone else since you opened it (or is already there). Read it again.",
  );

const VOLUNTEER_INPUT_KEYS = ["skills", "since", "status", "note"] as const;
const HOURS_INPUT_KEYS = [
  "agentId",
  "workedOn",
  "hours",
  "task",
  "eventId",
  "voided",
  "note",
] as const;

function expectedOf(options: unknown): number | undefined {
  const value = own(options, "expectedVersion");
  return typeof value === "number" && Number.isSafeInteger(value) && value >= 0 ? value : undefined;
}

export function volunteerOperations(run: Runner): VolunteerOperations {
  return {
    async readVolunteer(context, agentId) {
      return run("readVolunteer", context, async (tx, who) => {
        const access = await readAccess(tx, who.organizationId, who.actor);
        if (!access.ok) return access;
        if (!holdsDonorPermission(access.value, "donors.view")) return NOT_PERMITTED();
        if (!(await reaches(tx, who.organizationId, access.value, "donors.view", agentId))) {
          return UNKNOWN_MEMBER();
        }
        const agent = agentId as RecordId;
        const profile = await readVolunteer(tx, who.organizationId, agent);
        const hours = await readVolunteerHours(tx, who.organizationId, agent);
        const total = await volunteerHoursTotal(tx, who.organizationId, agent);
        return {
          ok: true,
          value: Object.freeze({
            ...(profile === undefined
              ? {}
              : {
                  profile: Object.freeze({
                    volunteer: profile.definition as Volunteer,
                    version: profile.version,
                    updatedAt: profile.updatedAt,
                  }),
                }),
            hours: Object.freeze(
              hours.map((h) =>
                Object.freeze({
                  entry: h.definition as VolunteerHours,
                  version: h.version,
                  updatedAt: h.updatedAt,
                }),
              ),
            ),
            totalHours: total,
          }),
        };
      });
    },

    async saveVolunteer(context, agentId, input, options) {
      return run("saveVolunteer", context, async (tx, who) => {
        const access = await readAccess(tx, who.organizationId, who.actor);
        if (!access.ok) return access;
        if (!holdsDonorPermission(access.value, "donors.edit")) return NOT_PERMITTED();
        const expected = expectedOf(options);
        if (expected === undefined) return BAD_VERSION();
        if (!(await reaches(tx, who.organizationId, access.value, "donors.edit", agentId))) {
          return UNKNOWN_MEMBER();
        }
        if (!hasOnly(input, VOLUNTEER_INPUT_KEYS)) {
          return refusal(
            ["volunteer"],
            "invalid_request",
            `A volunteer is ${VOLUNTEER_INPUT_KEYS.join(", ")}.`,
          );
        }
        const candidate: Record<string, unknown> = {
          organizationId: who.organizationId,
          agentId,
        };
        for (const k of VOLUNTEER_INPUT_KEYS) {
          const value = own(input, k);
          if (value !== undefined) candidate[k] = value;
        }
        const checked = validateVolunteer(candidate);
        if (!checked.ok) return checked;
        const saved = await saveVolunteer(tx, checked.value, access.userId, expected);
        if (!saved.ok) return saved.code === "missing_record" ? UNKNOWN_MEMBER() : CONFLICT();
        return {
          ok: true,
          value: Object.freeze({
            volunteer: saved.value.definition as Volunteer,
            version: saved.value.version,
            updatedAt: saved.value.updatedAt,
          }),
        };
      });
    },

    async saveVolunteerHours(context, entryId, input, options) {
      return run("saveVolunteerHours", context, async (tx, who) => {
        const access = await readAccess(tx, who.organizationId, who.actor);
        if (!access.ok) return access;
        if (!holdsDonorPermission(access.value, "donors.edit")) return NOT_PERMITTED();
        const expected = expectedOf(options);
        if (expected === undefined) return BAD_VERSION();
        if (!hasOnly(input, HOURS_INPUT_KEYS)) {
          return refusal(
            ["entry"],
            "invalid_request",
            `An hours entry is ${HOURS_INPUT_KEYS.join(", ")}.`,
          );
        }
        const making = entryId === null;
        if (making !== (expected === 0)) return BAD_VERSION();
        if (!making) {
          if (typeof entryId !== "string" || !isVolunteerHoursId(entryId)) return UNKNOWN_ENTRY();
          const row = await readVolunteerHoursEntry(tx, who.organizationId, entryId);
          if (row === undefined) return UNKNOWN_ENTRY();
          const was = row.definition as VolunteerHours;
          if (!(await reaches(tx, who.organizationId, access.value, "donors.edit", was.agentId))) {
            return UNKNOWN_ENTRY();
          }
          if (own(input, "agentId") !== was.agentId) {
            return refusal(
              ["entry", "agentId"],
              "volunteer_changed",
              "An entry's volunteer never changes: void it and record a new one instead.",
            );
          }
        }
        const agentId = own(input, "agentId");
        if (!(await reaches(tx, who.organizationId, access.value, "donors.edit", agentId))) {
          return refusal(
            ["entry", "agentId"],
            "unknown_agent",
            "An hours entry belongs to an agent record you can see.",
          );
        }
        const candidate: Record<string, unknown> = {
          id: making ? newVolunteerHoursId() : entryId,
          organizationId: who.organizationId,
        };
        for (const k of HOURS_INPUT_KEYS) {
          const value = own(input, k);
          if (value !== undefined) candidate[k] = value;
        }
        const checked = validateVolunteerHours(candidate);
        if (!checked.ok) return checked;
        const eventId = checked.value.eventId;
        if (eventId !== undefined) {
          const place = isRecordId(eventId)
            ? await readRecordPlace(tx, who.organizationId, eventId)
            : undefined;
          if (place?.kind !== "event") {
            return refusal(
              ["entry", "eventId"],
              "unknown_event",
              "Choose one of your event records.",
            );
          }
        }
        const saved = await saveVolunteerHoursEntry(tx, checked.value, access.userId, expected);
        if (!saved.ok) {
          return saved.code === "missing_record"
            ? refusal(["entry"], "unknown_agent", "The volunteer or event is no longer there.")
            : CONFLICT();
        }
        return {
          ok: true,
          value: Object.freeze({
            entry: saved.value.definition as VolunteerHours,
            version: saved.value.version,
            updatedAt: saved.value.updatedAt,
          }),
        };
      });
    },

    async volunteerTotals(context) {
      return run("volunteerTotals", context, async (tx, who) => {
        const access = await readAccess(tx, who.organizationId, who.actor);
        if (!access.ok) return access;
        if (donorSites(access.value, "donors.view") !== "all") return NOT_PERMITTED();
        return { ok: true, value: await volunteerHoursByYear(tx, who.organizationId) };
      });
    },
  };
}
