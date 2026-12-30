/**
 * Rights records through the service (S-629, D-710; core:
 * `@oculus/core/rights-records`; db: rights-records.ts). Loaded on first use.
 *
 * **Who.** A rights record is one site's. It is read by people who may view
 * the site's whole catalog and recorded and changed by those who may edit it.
 * A record, person or group is named only by someone who may view it; one the
 * reader can't see is listed without its title. Out of reach answers like
 * missing.
 *
 * **Reminders** (`rightsReminderPlan`) go to everyone who may edit the site,
 * for one that ends within its own number of days, or has ended with nobody
 * marking it so; sent by a person, the same one again only a week later.
 *
 * Nothing here changes a record's public rights statement (D-011), or what
 * the public sees. Every save is a version; nothing is deleted. STAFF ONLY.
 */
import {
  isRecordId,
  issue,
  newRecordId,
  type Access,
  type OrganizationId,
  type SiteId,
} from "@oculus/core";
import {
  RIGHTS_KEYS,
  checkRightsRecord,
  rightsState,
  type RightsRecord,
  type RightsState,
} from "@oculus/core/rights-records";
import { readSite, type Queryable } from "@oculus/db";
import {
  insertRightsRecord,
  lastCareReminders,
  listRightsRecords,
  readRecordSites,
  readRightsVersions,
  type StoredRightsRecord,
} from "@oculus/db/on-demand";
import { NOT_PERMITTED_MESSAGE, readAccess } from "./access.js";
import { hasOnly, own } from "./admin.js";
import type { SiteRunner } from "./authorities.js";
import {
  mayEditSite,
  mayViewSite,
  organizationDay,
  readableSites,
  type CareReminderPlan,
} from "./care-tasks.js";
import {
  planDateReminders,
  recordDateReminders,
  reminderIdList,
  visibleTitles,
  type DatedItem,
} from "./date-reminders.js";
import type { ServiceRefusal, ServiceResult } from "./service.js";

/** What a rights record can be about. */
const OBJECT_KINDS = ["object", "archival_unit", "digital_asset"] as const;

/** One rights record in a list. */
export interface RightsSummary {
  readonly id: string;
  readonly siteId: string;
  readonly kind: RightsRecord["kind"];
  readonly type: RightsRecord["type"];
  readonly status: RightsRecord["status"];
  readonly holder: RightsRecord["holder"];
  readonly state: RightsState;
  readonly party: string;
  readonly reference: string;
  readonly endsOn: string | null;
  /** How many days before its end it is told of. */
  readonly remindDays: number;
  readonly objects: number;
  readonly remindedAt: string | null;
  readonly mayEdit: boolean;
}

export interface RightsList {
  /** The soonest to end first, those with no end last. */
  readonly rights: readonly RightsSummary[];
  /** Whether this person may record one at the site asked for, or the record's site. */
  readonly mayAdd: boolean;
}

export interface RightsView {
  readonly id: string;
  readonly siteId: string;
  readonly rights: RightsRecord;
  readonly state: RightsState;
  /** Pass it as `expectedVersion` with a change. */
  readonly version: number;
  readonly mayEdit: boolean;
  /** The titles of the records and the person or group this person may see, by ID. */
  readonly titles: Readonly<Record<string, string>>;
  readonly remindedAt: string | null;
  /** When each version was saved and by whom, the newest first. */
  readonly history: readonly {
    readonly version: number;
    readonly savedBy: string;
    readonly savedAt: string;
  }[];
}

export interface RightsRecordOperations {
  /**
   * Rights records of every site the person may read, of `{ siteId }`, or
   * naming `{ recordId }`; `{ due: true }` only those about to end or past it.
   */
  listRightsRecords(context: unknown, query?: unknown): Promise<ServiceResult<RightsList>>;
  readRightsRecord(context: unknown, rightsId: unknown): Promise<ServiceResult<RightsView>>;
  /** Records one at a site. */
  addRightsRecord(
    context: unknown,
    siteId: unknown,
    input: unknown,
  ): Promise<ServiceResult<RightsView>>;
  /** Saves its next version, if it is still at `expectedVersion`. */
  changeRightsRecord(
    context: unknown,
    rightsId: unknown,
    input: unknown,
    expectedVersion: unknown,
  ): Promise<ServiceResult<RightsView>>;
  /** Who reminders of `ids` go to; nothing is sent or recorded here. */
  rightsReminderPlan(context: unknown, ids: unknown): Promise<ServiceResult<CareReminderPlan>>;
  /** Records that reminders of `ids` went to `recipients` people. */
  recordRightsReminders(
    context: unknown,
    ids: unknown,
    recipients: unknown,
  ): Promise<ServiceResult<true>>;
}

function refusal(path: (string | number)[], code: string, message: string): ServiceRefusal {
  return { ok: false, issues: [issue(path, code, message)] };
}
const NOT_PERMITTED = (): ServiceRefusal => refusal([], "not_permitted", NOT_PERMITTED_MESSAGE);
const UNKNOWN_SITE = (): ServiceRefusal =>
  refusal(["siteId"], "unknown_site", "There is no such site.");
const UNKNOWN_RIGHTS = (): ServiceRefusal =>
  refusal(["rightsId"], "unknown_rights", "There is no such rights record here.");

const STALE = (): ServiceRefusal =>
  refusal(
    ["expectedVersion"],
    "version_conflict",
    "Someone else changed this rights record since you opened it: open it again.",
  );

/** A rights record as stored now, read back through core. */
export function rightsOf(stored: StoredRightsRecord): RightsRecord | undefined {
  const valid = checkRightsRecord(stored.definition as never, "2999-12-31");
  return valid.ok ? valid.value : undefined;
}

/** What ends, in the English of a reminder. */
function endingWords(r: RightsRecord): string {
  const who = r.party === "" ? "" : `: ${r.party}`;
  if (r.kind === "right") return `A right ends${who}`;
  return r.kind === "received" ? `A permission ends${who}` : `A license ends${who}`;
}

export function rightsRecordOperations(run: SiteRunner): RightsRecordOperations {
  async function viewOf(
    tx: Queryable,
    org: OrganizationId,
    access: Access,
    rightsId: string,
  ): Promise<RightsView> {
    const versions = await readRightsVersions(tx, org, rightsId);
    const now = versions[0];
    const rights = now === undefined ? undefined : rightsOf(now);
    if (now === undefined || rights === undefined) {
      throw new Error("A rights record doesn't read back.");
    }
    const titles = await visibleTitles(tx, org, access, [
      ...rights.objects,
      ...(rights.partyId === null ? [] : [rights.partyId]),
    ]);
    return Object.freeze({
      id: now.id,
      siteId: now.siteId,
      rights,
      state: rightsState(rights, await organizationDay(tx, org)),
      version: now.version,
      mayEdit: mayEditSite(access, now.siteId),
      titles: Object.freeze(Object.fromEntries(titles)),
      remindedAt: (await lastCareReminders(tx, org, [now.id])).get(now.id) ?? null,
      history: Object.freeze(
        versions.map(({ version, savedBy, savedAt }) =>
          Object.freeze({ version, savedBy, savedAt }),
        ),
      ),
    });
  }

  /** Checks one as sent; what `before` didn't name must be records the person may view. */
  async function checked(
    tx: Queryable,
    org: OrganizationId,
    access: Access,
    input: unknown,
    before: RightsRecord | undefined,
  ): Promise<{ ok: true; value: RightsRecord } | ServiceRefusal> {
    if (!hasOnly(input, RIGHTS_KEYS)) {
      return refusal(
        ["rights"],
        "invalid_request",
        `A rights record is given as ${RIGHTS_KEYS.join(", ")}.`,
      );
    }
    const valid = checkRightsRecord(
      input as Readonly<Record<string, unknown>>,
      await organizationDay(tx, org),
    );
    if (!valid.ok) return { ok: false, issues: valid.issues };
    const { objects, partyId } = valid.value;
    const had = new Set(before?.objects);
    const added = objects.filter((id) => !had.has(id));
    const seen = await visibleTitles(tx, org, access, added, OBJECT_KINDS);
    const issues = objects.flatMap((id, i) =>
      had.has(id) || seen.has(id)
        ? []
        : [issue(["objects", i], "unknown_record", "There is no such record here.")],
    );
    if (
      partyId !== null &&
      partyId !== before?.partyId &&
      (await visibleTitles(tx, org, access, [partyId], ["agent"])).size === 0
    ) {
      issues.push(issue(["partyId"], "unknown_record", "There is no such person or group here."));
    }
    return issues.length > 0 ? { ok: false, issues } : { ok: true, value: valid.value };
  }

  /** What each of `ids` that this person may edit would be reminded of. */
  async function dated(
    tx: Queryable,
    org: OrganizationId,
    access: Access,
    ids: readonly string[],
  ): Promise<ReadonlyMap<string, DatedItem>> {
    const today = await organizationDay(tx, org);
    const rows = (await listRightsRecords(tx, org, { sites: "all", ids })).filter((r) =>
      mayEditSite(access, r.siteId),
    );
    const out = new Map<string, DatedItem>();
    for (const row of rows) {
      const r = rightsOf(row);
      if (r === undefined) continue;
      const state = rightsState(r, today);
      // Only a record of the site itself is named: its other editors may not see one elsewhere.
      const homes = await readRecordSites(tx, org, r.objects);
      const mine = r.objects.find((id) => homes.get(id)?.siteId === row.siteId);
      const titles = await visibleTitles(tx, org, access, mine === undefined ? [] : [mine]);
      const first = titles.get(mine ?? "") ?? "A record";
      const more = r.objects.length - 1;
      out.set(row.id, {
        siteId: row.siteId,
        line:
          r.endsOn === null || (state !== "ending" && state !== "expired")
            ? undefined
            : Object.freeze({
                itemId: row.id,
                what: endingWords(r),
                target: more === 0 ? first : `${first} and ${String(more)} more`,
                dueOn: r.endsOn,
              }),
      });
    }
    return out;
  }

  return {
    listRightsRecords(context, query) {
      return run("listRightsRecords", context, async (tx, who) => {
        const org = who.organizationId;
        const access = await readAccess(tx, org, who.actor);
        if (!access.ok) return access;
        const q = query ?? {};
        if (!hasOnly(q, ["siteId", "recordId", "due"])) {
          return refusal(["query"], "invalid_query", "Ask by siteId, recordId or due.");
        }
        const [siteId, recordId, due] = ["siteId", "recordId", "due"].map((k) => own(q, k));
        if (due !== undefined && typeof due !== "boolean") {
          return refusal(["due"], "invalid_query", "due is true or false.");
        }
        let sites = await readableSites(tx, org, access.value);
        let mayAdd = false;
        if (siteId !== undefined) {
          if (
            !isRecordId(siteId) ||
            !mayViewSite(access.value, siteId) ||
            (await readSite(tx, org, siteId as unknown as SiteId)) === undefined
          ) {
            return UNKNOWN_SITE();
          }
          sites = [siteId];
          mayAdd = mayEditSite(access.value, siteId);
        }
        if (
          recordId !== undefined &&
          (typeof recordId !== "string" ||
            (await visibleTitles(tx, org, access.value, [recordId], OBJECT_KINDS)).size === 0)
        ) {
          return refusal(["recordId"], "unknown_record", "There is no such record here.");
        }
        if (sites !== "all" && sites.length === 0) return NOT_PERMITTED();
        if (siteId === undefined && typeof recordId === "string") {
          const home = (await readRecordSites(tx, org, [recordId])).get(recordId)?.siteId;
          mayAdd = home != null && mayEditSite(access.value, home);
        }
        const list = await listRightsRecords(tx, org, {
          sites,
          ...(typeof recordId === "string" ? { recordIds: [recordId] } : {}),
          ...(due === true ? { active: true } : {}),
        });
        const today = await organizationDay(tx, org);
        const reminded = await lastCareReminders(
          tx,
          org,
          list.map((r) => r.id),
        );
        const rights = list.flatMap((stored) => {
          const r = rightsOf(stored);
          if (r === undefined) return [];
          const state = rightsState(r, today);
          if (due === true && state !== "ending" && state !== "expired") return [];
          return [
            Object.freeze({
              id: stored.id,
              siteId: stored.siteId,
              kind: r.kind,
              type: r.type,
              status: r.status,
              holder: r.holder,
              state,
              party: r.party,
              reference: r.reference,
              endsOn: r.endsOn,
              remindDays: r.remindDays,
              objects: r.objects.length,
              remindedAt: reminded.get(stored.id) ?? null,
              mayEdit: mayEditSite(access.value, stored.siteId),
            }),
          ];
        });
        return { ok: true, value: Object.freeze({ rights: Object.freeze(rights), mayAdd }) };
      });
    },

    readRightsRecord(context, rightsId) {
      return run("readRightsRecord", context, async (tx, who) => {
        const org = who.organizationId;
        const access = await readAccess(tx, org, who.actor);
        if (!access.ok) return access;
        if (typeof rightsId !== "string") return UNKNOWN_RIGHTS();
        const [now] = await readRightsVersions(tx, org, rightsId);
        if (now === undefined || !mayViewSite(access.value, now.siteId)) return UNKNOWN_RIGHTS();
        return { ok: true, value: await viewOf(tx, org, access.value, now.id) };
      });
    },

    addRightsRecord(context, siteId, input) {
      return run("addRightsRecord", context, async (tx, who) => {
        const org = who.organizationId;
        const access = await readAccess(tx, org, who.actor);
        if (!access.ok) return access;
        if (
          !isRecordId(siteId) ||
          !mayViewSite(access.value, siteId) ||
          (await readSite(tx, org, siteId as unknown as SiteId)) === undefined
        ) {
          return UNKNOWN_SITE();
        }
        if (!mayEditSite(access.value, siteId)) return NOT_PERMITTED();
        const valid = await checked(tx, org, access.value, input, undefined);
        if (!valid.ok) return valid;
        const id = newRecordId();
        await insertRightsRecord(
          tx,
          org,
          { id, siteId, version: 1, definition: valid.value },
          access.userId,
        );
        return { ok: true, value: await viewOf(tx, org, access.value, id) };
      });
    },

    changeRightsRecord(context, rightsId, input, expectedVersion) {
      return run("changeRightsRecord", context, async (tx, who) => {
        const org = who.organizationId;
        const access = await readAccess(tx, org, who.actor);
        if (!access.ok) return access;
        const [now] =
          typeof rightsId === "string" ? await readRightsVersions(tx, org, rightsId) : [];
        if (now === undefined || !mayViewSite(access.value, now.siteId)) return UNKNOWN_RIGHTS();
        if (!mayEditSite(access.value, now.siteId)) return NOT_PERMITTED();
        if (now.version !== expectedVersion) return STALE();
        const valid = await checked(tx, org, access.value, input, rightsOf(now));
        if (!valid.ok) return valid;
        const saved = await insertRightsRecord(
          tx,
          org,
          { id: now.id, siteId: now.siteId, version: now.version + 1, definition: valid.value },
          access.userId,
        );
        if (!saved) return STALE();
        return { ok: true, value: await viewOf(tx, org, access.value, now.id) };
      });
    },

    rightsReminderPlan(context, ids) {
      return run("rightsReminderPlan", context, async (tx, who) => {
        const org = who.organizationId;
        const access = await readAccess(tx, org, who.actor);
        if (!access.ok) return access;
        const list = reminderIdList(ids);
        if (!list.ok) return list;
        const items = await dated(tx, org, access.value, list.ids);
        return {
          ok: true,
          value: await planDateReminders(tx, org, access.value, list.ids, items),
        };
      });
    },

    recordRightsReminders(context, ids, recipients) {
      return run("recordRightsReminders", context, async (tx, who) => {
        const org = who.organizationId;
        const access = await readAccess(tx, org, who.actor);
        if (!access.ok) return access;
        const list = reminderIdList(ids);
        if (!list.ok) return list;
        const items = await dated(tx, org, access.value, list.ids);
        if (list.ids.some((id) => !items.has(id))) return UNKNOWN_RIGHTS();
        return recordDateReminders(tx, org, access.userId, list.ids, recipients);
      });
    },
  };
}
