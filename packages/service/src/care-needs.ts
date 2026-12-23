/**
 * What a record needs and its planned condition checks, through the service
 * (S-632, D-671; core: `@oculus/core/care-tasks`; db: care-needs.ts). Loaded
 * on first use.
 *
 * Read by people who may view the whole catalog of the record's home site,
 * changed by those who may edit it, as its condition checks are (D-118). A
 * planned check is done by an ordinary condition check, from any screen, made
 * once it was due: nothing else marks it. Every save is a version.
 *
 * STAFF ONLY: nothing here is ever public.
 */
import { isRecordId, issue, type OrganizationId, type SiteId } from "@oculus/core";
import {
  CARE_NEED_KEYS,
  CARE_SOON_DAYS,
  NO_CARE_NEEDS,
  careState,
  checkCareNeeds,
  daysAfter,
  plannedCheckState,
  type CareNeeds,
  type CareState,
} from "@oculus/core/care-tasks";
import { readSite, type Queryable } from "@oculus/db";
import {
  insertCareNeeds,
  lastCareReminders,
  lastConditionCheckOn,
  listPlannedChecks,
  readCareNeeds,
  type StoredCareNeeds,
} from "@oculus/db/on-demand";
import { readAccess } from "./access.js";
import { hasOnly, own } from "./admin.js";
import type { SiteRunner } from "./authorities.js";
import {
  careRecordSite,
  mayEditSite,
  mayViewSite,
  organizationDay,
  readableSites,
} from "./care-tasks.js";
import type { ServiceRefusal, ServiceResult } from "./service.js";

export interface CareNeedsView {
  readonly needs: CareNeeds;
  /** 0 when nothing was ever saved; pass it as `expectedVersion`. */
  readonly version: number;
  /** Where the planned condition check stands; null when none is planned or it was made. */
  readonly checkState: CareState | null;
  readonly mayEdit: boolean;
  /** Every saved version, the newest first. */
  readonly history: readonly StoredCareNeeds[];
}

/** A record whose planned condition check hasn't been made. */
export interface PlannedCheckView {
  readonly recordId: string;
  readonly title: string;
  readonly siteId: string;
  readonly nextCheckOn: string;
  readonly lastCheckOn: string | null;
  readonly state: CareState;
  readonly mayEdit: boolean;
  readonly remindedAt: string | null;
}

export interface CareNeedsOperations {
  /** What a record needs, with its change log. */
  careNeeds(context: unknown, recordId: unknown): Promise<ServiceResult<CareNeedsView>>;
  /** Saves what a record needs, if it is still at `expectedVersion`. */
  saveCareNeeds(
    context: unknown,
    recordId: unknown,
    input: unknown,
    expectedVersion: unknown,
  ): Promise<ServiceResult<CareNeedsView>>;
  /**
   * Planned condition checks not made yet, the soonest first: of every site
   * the person may read or of `{ siteId }`; `{ due: true }` only those
   * overdue or due soon.
   */
  plannedChecks(
    context: unknown,
    query?: unknown,
  ): Promise<ServiceResult<readonly PlannedCheckView[]>>;
}

function refusal(path: (string | number)[], code: string, message: string): ServiceRefusal {
  return { ok: false, issues: [issue(path, code, message)] };
}

export function careNeedsOperations(run: SiteRunner): CareNeedsOperations {
  async function viewOf(
    tx: Queryable,
    org: OrganizationId,
    recordId: string,
    mayEdit: boolean,
  ): Promise<CareNeedsView> {
    const history = await readCareNeeds(tx, org, recordId);
    const now = history[0];
    const needs: CareNeeds =
      now === undefined
        ? NO_CARE_NEEDS
        : Object.freeze({
            hazards: now.hazards,
            handling: now.handling,
            packing: now.packing,
            storage: now.storage,
            display: now.display,
            nextCheckOn: now.nextCheckOn,
          });
    return Object.freeze({
      needs,
      version: now?.version ?? 0,
      checkState: plannedCheckState(
        needs.nextCheckOn,
        await lastConditionCheckOn(tx, org, recordId),
        await organizationDay(tx, org),
      ),
      mayEdit,
      history,
    });
  }

  return {
    careNeeds(context, recordId) {
      return run("careNeeds", context, async (tx, who) => {
        const org = who.organizationId;
        const access = await readAccess(tx, org, who.actor);
        if (!access.ok) return access;
        const record = await careRecordSite(tx, org, access.value, recordId, "view");
        if (!record.ok) return record;
        const mayEdit = mayEditSite(access.value, record.siteId);
        return { ok: true, value: await viewOf(tx, org, record.recordId, mayEdit) };
      });
    },

    saveCareNeeds(context, recordId, input, expectedVersion) {
      return run("saveCareNeeds", context, async (tx, who) => {
        const org = who.organizationId;
        const access = await readAccess(tx, org, who.actor);
        if (!access.ok) return access;
        const record = await careRecordSite(tx, org, access.value, recordId, "edit");
        if (!record.ok) return record;
        const keys = [...CARE_NEED_KEYS, "nextCheckOn"];
        if (!hasOnly(input, keys)) {
          return refusal(
            ["needs"],
            "invalid_request",
            `What a record needs is given as ${keys.join(", ")}.`,
          );
        }
        const needs = checkCareNeeds(input as Readonly<Record<string, unknown>>);
        if (!needs.ok) return { ok: false, issues: needs.issues };
        const now = (await readCareNeeds(tx, org, record.recordId))[0]?.version ?? 0;
        if (
          now !== expectedVersion ||
          !(await insertCareNeeds(tx, org, record.recordId, now + 1, needs.value, access.userId))
        ) {
          return refusal(
            ["expectedVersion"],
            "version_conflict",
            "Someone else changed what this record needs since you opened it: open it again.",
          );
        }
        return { ok: true, value: await viewOf(tx, org, record.recordId, true) };
      });
    },

    plannedChecks(context, query) {
      return run("plannedChecks", context, async (tx, who) => {
        const org = who.organizationId;
        const access = await readAccess(tx, org, who.actor);
        if (!access.ok) return access;
        const q = query ?? {};
        const siteId = own(q, "siteId");
        const due = own(q, "due") ?? false;
        if (!hasOnly(q, ["siteId", "due"]) || typeof due !== "boolean") {
          return refusal(["query"], "invalid_query", "Ask by siteId, or due true or false.");
        }
        if (
          siteId !== undefined &&
          (!isRecordId(siteId) ||
            !mayViewSite(access.value, siteId) ||
            (await readSite(tx, org, siteId as unknown as SiteId)) === undefined)
        ) {
          return refusal(["siteId"], "unknown_site", "There is no such site.");
        }
        const today = await organizationDay(tx, org);
        const found = await listPlannedChecks(tx, org, {
          sites: typeof siteId === "string" ? [siteId] : await readableSites(tx, org, access.value),
          ...(due ? { dueBy: daysAfter(today, CARE_SOON_DAYS) } : {}),
        });
        const reminded = await lastCareReminders(
          tx,
          org,
          found.map((c) => c.recordId),
        );
        return {
          ok: true,
          value: Object.freeze(
            found.map((c) =>
              Object.freeze({
                recordId: c.recordId,
                title: c.title,
                siteId: c.siteId ?? "",
                nextCheckOn: c.nextCheckOn,
                lastCheckOn: c.lastCheckOn,
                state: careState(c.nextCheckOn, today),
                mayEdit: mayEditSite(access.value, c.siteId),
                remindedAt: reminded.get(c.recordId) ?? null,
              }),
            ),
          ),
        };
      });
    },
  };
}
