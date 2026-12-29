/**
 * Conservation treatments through the service (T-170a, D-466; core:
 * `@oculus/core/treatments`; db: treatments.ts). Loaded on first use.
 *
 * **Who.** An object's or archival unit's treatments are read by people who
 * may view the record and proposed, changed, completed and cancelled by
 * people who may edit it. Approving one (proposed → approved) also takes
 * `records.publish` there: the people who decide (as deaccessions, D-339);
 * the approval names the person saving it. Another organization's
 * record, a missing one and one the person can't see answer alike.
 *
 * **Money (D-338).** The cost is shown only to people who hold
 * `finances.view` where the record is, and set or changed only with
 * `finances.edit` there; a save by someone who may not change it keeps the
 * stored cost (one who can't see it sends none), and a different cost from
 * them is refused.
 *
 * **Photographs.** Before and after photographs are digital asset records
 * of the organization the person may view.
 *
 * **Versions.** Every save is a new version (`expectedVersion` is the one
 * read; 0 for a new treatment); the versions are the change log.
 *
 * **Valuations (T-170b, D-467).** What an object is worth, each with its
 * day, valuer, amount and purpose, the newest the current one; read with
 * `records.view` and `finances.view` where the record is, added with
 * `records.edit` and `finances.edit` there; never changed or deleted.
 *
 * **Insurance policies (T-170c1, D-468).** A policy names objects and
 * units; it is read only by people holding `finances.view` for the whole
 * catalog of every named record's site, and saved only with
 * `finances.edit` there, before and after the save. Every save a version.
 *
 * **Loans and value at risk (T-170c2a, D-469).** A policy may name loans as
 * well; every record a named loan names counts as named, so the same
 * Finances rule holds for each. `valueAtRisk` totals the current
 * valuations (D-467) by where the records are stored now, or by the open
 * exhibition showing them, counting only records on sites where the person
 * holds `finances.view` for the whole catalog.
 *
 * STAFF ONLY: nothing here is ever public.
 */
import {
  DEFAULT_STORAGE_LEVELS,
  indexLocations,
  indexMoves,
  whereabouts,
  holdsForWholeCatalog,
  isRecordId,
  issue,
  permits,
  type Access,
  type OrganizationId,
  type RecordId,
  type SiteId,
} from "@oculus/core";
import {
  newPolicyId,
  newTreatmentId,
  sameCost,
  sumAmounts,
  newValuationId,
  treatmentChange,
  validateInsurancePolicy,
  validateObjectValuation,
  validateTreatment,
  withoutCost,
  type InsurancePolicy,
  type ObjectValuation,
  type Treatment,
} from "@oculus/core/treatments";
import {
  listMembers,
  loadAccess,
  readRecordPlace,
  readStorage,
  sql,
  type Queryable,
} from "@oculus/db";
import {
  MAX_REMINDER_POLICIES,
  insertPolicyReminderBatch,
  insertPolicyVersion,
  insertTreatmentVersion,
  lastPolicyReminders,
  readPolicyReminderBatches,
  insertValuation,
  readCurrentValuations,
  readLoanRecordIds,
  readOpenExhibitionObjects,
  readPolicies,
  readPolicy,
  readPolicyHistory,
  MAX_VALUED_RECORDS,
  readRecordSites,
  readRecordTreatments,
  readRecordValuations,
  readTreatment,
  readTreatmentHistory,
  type StoredTreatment,
  type StoredValuation,
} from "@oculus/db/on-demand";
import { holdsDonorPermission } from "./accessions.js";
import { NOT_PERMITTED_MESSAGE, RecordAccess, readAccess } from "./access.js";
import { hasOnly, own } from "./admin.js";
import type { SiteRunner } from "./authorities.js";
import type { ServiceRefusal, ServiceResult } from "./service.js";

/** One treatment as staff see it. */
export interface TreatmentView {
  readonly treatment: Treatment;
  /** Pass it as `expectedVersion` with the next save. */
  readonly version: number;
  /** True when the treatment has a cost this person may not see. */
  readonly costHidden: boolean;
  readonly savedBy: string;
  readonly savedAt: string;
}

/** One valuation as people with Finances see it (T-170b, D-467). */
export interface ValuationView {
  readonly valuation: ObjectValuation;
  readonly recordedBy: string;
  readonly recordedAt: string;
}

/** One insurance policy as people with Finances see it (T-170c1, D-468). */
export interface PolicyView {
  readonly policy: InsurancePolicy;
  /** Pass it as `expectedVersion` with the next save. */
  readonly version: number;
  readonly savedBy: string;
  readonly savedAt: string;
  /** When staff were last reminded of its renewal (T-170c2b); only in `policiesDue`. */
  readonly remindedAt?: string;
}

/** One policy in a renewal reminder: never its cover, objects or loans (T-170c2b). */
export interface PolicyReminderLine {
  readonly policyId: string;
  readonly insurer: string;
  readonly policyNumber: string;
  readonly endsOn: string;
}

/** Why a policy in a batch of reminders is left out (T-170c2b). */
export type PolicyReminderSkip = "not_found" | "not_due" | "recently_reminded" | "no_recipient";

/** Who a batch of policy reminders goes to (T-170c2b, D-469). */
export interface PolicyReminderPlan {
  readonly organizationName: string;
  /**
   * One per member of staff: their account's address and the policies of
   * the batch they may read (Finances for every named record's site).
   */
  readonly recipients: readonly {
    readonly email: string;
    readonly policies: readonly PolicyReminderLine[];
  }[];
  readonly skipped: readonly { readonly policyId: string; readonly why: PolicyReminderSkip }[];
}

/** One batch of policy reminders sent, as a person with Finances sees it. */
export interface PolicyReminderBatchView {
  readonly sentBy: string;
  readonly sentAt: string;
  /** How many policies it named. */
  readonly policies: number;
  /** Those of them this person may read now. */
  readonly policyIds: readonly string[];
  /** How many people were emailed. */
  readonly recipients: number;
}

/** One group of value at risk: a storage place or an exhibition (T-170c2a). */
export interface RiskGroup {
  /** The place's path ("Archive room › Shelf A") or the exhibition's number and title; "" for records never placed. */
  readonly label: string;
  /** How many valued records are in it. */
  readonly records: number;
  /** Their current valuations summed, per currency (decimal text). */
  readonly totals: Readonly<Record<string, string>>;
}

/** Value at risk by place or by exhibition (T-170c2a, D-469). */
export interface ValueAtRisk {
  readonly by: "location" | "exhibition";
  /** Largest first (by the number of records). */
  readonly groups: readonly RiskGroup[];
  /** Every counted record's current valuation summed, per currency. */
  readonly totals: Readonly<Record<string, string>>;
  /** How many sites' records were counted: those the person holds Finances for. */
  readonly sitesCounted: number;
  /** More valued records than one total reads: the totals are short. */
  readonly more: boolean;
}

export interface TreatmentOperations {
  /**
   * The current valuations (D-467) summed by where each record is stored now
   * (`by: "location"`) or by the planned or installed exhibition showing it
   * (`"exhibition"`), only for records on sites where the person holds
   * `finances.view` for the whole catalog (none: `not_permitted`).
   */
  valueAtRisk(context: unknown, by: unknown): Promise<ServiceResult<ValueAtRisk>>;
  /**
   * Insurance policies (T-170c1): the organization's, or with `recordId`
   * (or `loanId`, T-170c2a) those naming it, each only when the person holds `finances.view` for
   * the whole catalog of every named record's home site; ending soonest first.
   */
  listPolicies(context: unknown, options?: unknown): Promise<ServiceResult<readonly PolicyView[]>>;
  /**
   * A policy's saved versions, oldest first (T-170d3): for someone who may
   * read it now; a version naming records (or loans) the person holds no
   * Finances for is left out and counted in `hidden`.
   */
  policyHistory(
    context: unknown,
    policyId: unknown,
  ): Promise<ServiceResult<{ readonly versions: readonly PolicyView[]; readonly hidden: number }>>;
  /** Policies the person may read that end within `withinDays` (0 to 366) of today: due for renewal. */
  policiesDue(context: unknown, withinDays: unknown): Promise<ServiceResult<readonly PolicyView[]>>;
  /**
   * Who renewal reminders for `policyIds` (1 to 100, each once) go to
   * (T-170c2b): for each policy the sender holds `finances.edit` for, ending
   * from today to 366 days on, not reminded in the last 7 days, the active
   * members of staff who may read it; one entry per person, listing their
   * policies. Nothing is sent or recorded here.
   */
  policyReminderPlan(
    context: unknown,
    policyIds: unknown,
  ): Promise<ServiceResult<PolicyReminderPlan>>;
  /**
   * Records that reminders for `policyIds` went to `recipients` people
   * (T-170c2b): `finances.edit` for each. Neither note nor addresses kept.
   */
  recordPolicyReminders(
    context: unknown,
    policyIds: unknown,
    recipients: unknown,
  ): Promise<ServiceResult<true>>;
  /** The latest batches of policy reminders (T-170c2b): for people holding `finances.view` anywhere. */
  policyReminderBatches(
    context: unknown,
  ): Promise<ServiceResult<readonly PolicyReminderBatchView[]>>;
  /**
   * Makes a policy (`policyId` null, `expectedVersion` 0) or saves its next
   * version: `finances.edit` for every record it names, before and after.
   */
  savePolicy(
    context: unknown,
    policyId: unknown,
    input: unknown,
    options?: unknown,
  ): Promise<ServiceResult<PolicyView>>;
  /**
   * A record's valuations, the current one first (T-170b): for people who
   * may view the record and hold `finances.view` there.
   */
  valuations(context: unknown, recordId: unknown): Promise<ServiceResult<readonly ValuationView[]>>;
  /** Adds a valuation of its `recordId`: `records.edit` and `finances.edit` there. */
  addValuation(context: unknown, input: unknown): Promise<ServiceResult<ValuationView>>;
  /** A record's treatments, each as it now stands, the latest proposed first. */
  treatments(context: unknown, recordId: unknown): Promise<ServiceResult<readonly TreatmentView[]>>;
  /** One treatment as it now stands. */
  readTreatment(context: unknown, treatmentId: unknown): Promise<ServiceResult<TreatmentView>>;
  /** Every saved version of one treatment, oldest first: its change log. */
  treatmentHistory(
    context: unknown,
    treatmentId: unknown,
  ): Promise<ServiceResult<readonly TreatmentView[]>>;
  /**
   * Proposes a treatment (`treatmentId` null, `expectedVersion` 0) of the
   * input's `recordId`, or saves the next version of one.
   */
  saveTreatment(
    context: unknown,
    treatmentId: unknown,
    input: unknown,
    options?: unknown,
  ): Promise<ServiceResult<TreatmentView>>;
}

/** What a person sends: the treatment less what the service sets. */
const INPUT_KEYS = [
  "recordId",
  "status",
  "proposedOn",
  "proposal",
  "approval",
  "conservator",
  "startedOn",
  "completedOn",
  "materials",
  "methods",
  "beforePhotos",
  "afterPhotos",
  "cost",
  "recommendations",
  "recallOn",
  "note",
];

function refusal(path: (string | number)[], code: string, message: string): ServiceRefusal {
  return { ok: false, issues: [issue(path, code, message)] };
}

const NOT_PERMITTED = (): ServiceRefusal => refusal([], "not_permitted", NOT_PERMITTED_MESSAGE);
const UNKNOWN_RECORD = (): ServiceRefusal =>
  refusal(["recordId"], "unknown_record", "There is no such object or unit here.");
const UNKNOWN_TREATMENT = (): ServiceRefusal =>
  refusal(["treatmentId"], "unknown_treatment", "There is no such treatment here.");
const UNKNOWN_POLICY = (): ServiceRefusal =>
  refusal(["policyId"], "unknown_policy", "There is no such policy here.");
const CONFLICT = (what: "treatment" | "policy"): ServiceRefusal =>
  refusal(
    ["expectedVersion"],
    "version_conflict",
    `Someone saved this ${what} since you read it. Read it again.`,
  );

/** A policy is reminded again only this many days after its last reminder (as S-303). */
export const REMIND_POLICY_AGAIN_DAYS = 7;

/** `policyIds` as 1 to `MAX_REMINDER_POLICIES` different policy IDs, or undefined. */
function reminderIds(policyIds: unknown): string[] | undefined {
  if (
    !Array.isArray(policyIds) ||
    policyIds.length < 1 ||
    policyIds.length > MAX_REMINDER_POLICIES ||
    new Set(policyIds).size !== policyIds.length ||
    !policyIds.every((p) => isRecordId(p))
  ) {
    return undefined;
  }
  return policyIds;
}

const BAD_REMINDER_LIST = (): ServiceRefusal =>
  refusal(
    ["policyIds"],
    "invalid_list",
    `Give 1 to ${String(MAX_REMINDER_POLICIES)} different policy IDs.`,
  );

/** What of a policy says who may read it. */
interface NamedByPolicy {
  readonly recordIds: readonly string[];
  readonly loanIds?: readonly string[];
}

type Need = "records.view" | "records.edit" | "records.publish" | "finances.view" | "finances.edit";

export function treatmentOperations(run: SiteRunner): TreatmentOperations {
  /**
   * What the person holds on the treated record, or undefined when it isn't
   * an object or unit of the organization they may view.
   */
  async function holds(
    tx: Queryable,
    org: OrganizationId,
    checker: RecordAccess,
    recordId: RecordId,
  ): Promise<ReadonlySet<Need> | undefined> {
    const place = await readRecordPlace(tx, org, recordId);
    if (place === undefined) return undefined;
    // Only objects and archival units are treated.
    if (place.kind !== "object" && place.kind !== "archival_unit") return undefined;
    const target = await checker.target({
      kind: place.kind,
      id: recordId,
      parentId: place.parentId,
      represents: place.represents,
      siteId: place.siteId,
    });
    const held = new Set<Need>();
    for (const need of [
      "records.view",
      "records.edit",
      "records.publish",
      "finances.view",
      "finances.edit",
    ] as const) {
      if (permits(checker.access, need, target)) held.add(need);
    }
    // Viewing through a share never lets anyone change the record (T-041b).
    if (place.siteId === null || !held.has("records.view")) return undefined;
    return held;
  }

  /** Whether every photograph is a digital asset of the organization the person may view. */
  async function photosVisible(
    tx: Queryable,
    org: OrganizationId,
    checker: RecordAccess,
    ids: readonly RecordId[],
  ): Promise<boolean> {
    for (const id of ids) {
      const place = await readRecordPlace(tx, org, id);
      if (place?.kind !== "digital_asset") return false;
      const refused = await checker.onRecord(
        {
          id,
          kind: place.kind,
          parentId: place.parentId,
          represents: place.represents,
          siteId: place.siteId,
        },
        [],
      );
      if (refused !== undefined) return false;
    }
    return true;
  }

  async function today(tx: Queryable, org: OrganizationId): Promise<string> {
    const [row] = await tx.rows<{ today: string | null }>(
      sql`SELECT public.organization_local_day(${org}::uuid) AS today`,
    );
    return row?.today ?? new Date().toISOString().slice(0, 10);
  }

  function viewOf(stored: StoredTreatment, seesCost: boolean): TreatmentView | undefined {
    // Read back as stored; a far-future `today` only skips the date check.
    const valid = validateTreatment(stored.definition, "9999-12-31");
    if (!valid.ok) return undefined;
    return Object.freeze({
      treatment: seesCost ? valid.value : withoutCost(valid.value),
      version: stored.version,
      costHidden: !seesCost && valid.value.cost !== undefined,
      savedBy: stored.savedBy,
      savedAt: stored.savedAt,
    });
  }

  /** The stored treatment and what the person holds on its record, or a refusal. */
  async function readable(
    tx: Queryable,
    org: OrganizationId,
    checker: RecordAccess,
    treatmentId: unknown,
  ): Promise<
    | { ok: true; stored: StoredTreatment; treatment: Treatment; held: ReadonlySet<Need> }
    | ServiceRefusal
  > {
    if (!isRecordId(treatmentId)) return UNKNOWN_TREATMENT();
    const stored = await readTreatment(tx, org, treatmentId);
    if (stored === undefined) return UNKNOWN_TREATMENT();
    const valid = validateTreatment(stored.definition, "9999-12-31");
    if (!valid.ok) return UNKNOWN_TREATMENT();
    const held = await holds(tx, org, checker, valid.value.recordId);
    if (held === undefined) return UNKNOWN_TREATMENT();
    return { ok: true, stored, treatment: valid.value, held };
  }

  function valuationView(stored: StoredValuation): ValuationView | undefined {
    const valid = validateObjectValuation(stored.definition, "9999-12-31");
    if (!valid.ok) return undefined;
    return Object.freeze({
      valuation: valid.value,
      recordedBy: stored.recordedBy,
      recordedAt: stored.recordedAt,
    });
  }

  /**
   * For each policy, the home sites of every record it names, directly or
   * through a named loan (T-170c2a), or undefined when a named record isn't an
   * object or unit of the organization or a named loan isn't the
   * organization's. Two or three questions however many policies (S-1974).
   */
  async function sitesOfPolicies(
    tx: Queryable,
    org: OrganizationId,
    policies: readonly NamedByPolicy[],
  ): Promise<readonly (ReadonlySet<string | null> | undefined)[]> {
    const loans = await readLoanRecordIds(tx, org, [
      ...new Set(policies.flatMap((p) => p.loanIds ?? [])),
    ]);
    const sites = await readRecordSites(tx, org, [
      ...new Set([...policies.flatMap((p) => p.recordIds), ...[...loans.values()].flat()]),
    ]);
    return policies.map((policy) => {
      const out = new Set<string | null>();
      for (const id of policy.recordIds) {
        const at = sites.get(id);
        if (at?.kind !== "object" && at?.kind !== "archival_unit") return undefined;
        out.add(at.siteId);
      }
      for (const loanId of policy.loanIds ?? []) {
        const named = loans.get(loanId);
        if (named === undefined) return undefined;
        for (const id of named) {
          const at = sites.get(id);
          if (at === undefined) return undefined;
          out.add(at.siteId);
        }
      }
      return out;
    });
  }

  /** `sitesOfPolicies` for one. */
  async function policySites(
    tx: Queryable,
    org: OrganizationId,
    policy: NamedByPolicy,
  ): Promise<ReadonlySet<string | null> | undefined> {
    return (await sitesOfPolicies(tx, org, [policy]))[0];
  }

  /** Whether `access` holds `permission` for the whole catalog of every one of `sites`. */
  function holdsOnSites(
    access: Access,
    sites: ReadonlySet<string | null>,
    permission: "finances.view" | "finances.edit",
  ): boolean {
    if (access.systemManager) return true;
    for (const siteId of sites) {
      if (siteId === null || !holdsForWholeCatalog(access, permission, siteId as SiteId)) {
        return false;
      }
    }
    return true;
  }

  /**
   * Whether `access` holds `permission` for every record the policy names,
   * directly or through a named loan (T-170c2a): each named loan must be the
   * organization's, and each record it names on a site where the person
   * holds the permission for the whole catalog.
   */
  async function coversPolicy(
    tx: Queryable,
    org: OrganizationId,
    access: Access,
    policy: NamedByPolicy,
    permission: "finances.view" | "finances.edit",
  ): Promise<boolean> {
    const sites = await policySites(tx, org, policy);
    return sites !== undefined && holdsOnSites(access, sites, permission);
  }

  function policyView(stored: StoredTreatment): PolicyView | undefined {
    const valid = validateInsurancePolicy(stored.definition);
    if (!valid.ok) return undefined;
    return Object.freeze({
      policy: valid.value,
      version: stored.version,
      savedBy: stored.savedBy,
      savedAt: stored.savedAt,
    });
  }

  async function readablePolicies(
    tx: Queryable,
    org: OrganizationId,
    access: Access,
    recordId: string | undefined,
    loanId?: string,
  ): Promise<PolicyView[]> {
    const views = (await readPolicies(tx, org, recordId, loanId)).flatMap(
      (stored) => policyView(stored) ?? [],
    );
    const sites = await sitesOfPolicies(
      tx,
      org,
      views.map((v) => v.policy),
    );
    return views.filter((_, i) => {
      const at = sites[i];
      return at !== undefined && holdsOnSites(access, at, "finances.view");
    });
  }

  return {
    valueAtRisk(context, by) {
      return run("valueAtRisk", context, async (tx, who) => {
        const org = who.organizationId;
        const access = await readAccess(tx, org, who.actor);
        if (!access.ok) return access;
        if (by !== "location" && by !== "exhibition") {
          return refusal(["by"], "invalid_request", 'Total by "location" or by "exhibition".');
        }
        const sees = (siteId: string | null): boolean =>
          access.value.systemManager ||
          (siteId !== null &&
            holdsForWholeCatalog(access.value, "finances.view", siteId as SiteId));
        if (!holdsDonorPermission(access.value, "finances.view")) return NOT_PERMITTED();
        const read = await readCurrentValuations(tx, org);
        const more = read.length > MAX_VALUED_RECORDS;
        const valued = read.slice(0, MAX_VALUED_RECORDS).filter((v) => sees(v.siteId));
        const byRecord = new Map(valued.map((v) => [v.recordId, v]));
        const groups = new Map<
          string,
          { label: string; amounts: { amount: string; currency: string }[] }
        >();
        const add = (key: string, label: string, recordId: string) => {
          const v = byRecord.get(recordId);
          if (v === undefined) return;
          let group = groups.get(key);
          if (group === undefined) {
            group = { label, amounts: [] };
            groups.set(key, group);
          }
          group.amounts.push(v);
        };
        if (by === "exhibition") {
          for (const row of await readOpenExhibitionObjects(tx, org)) {
            add(row.exhibitionId, row.label, row.recordId);
          }
        } else {
          const stored = await readStorage(tx, org);
          const index = indexLocations(
            stored.levels?.definition ?? {
              organizationId: org,
              levels: [...DEFAULT_STORAGE_LEVELS],
            },
            stored.locations.map((l) => l.definition),
            stored.profiles.map((p) => p.definition),
          );
          const log = index.ok ? indexMoves(index.value, stored.moves) : undefined;
          for (const v of valued) {
            const where =
              log?.ok === true ? whereabouts(log.value, v.recordId as RecordId) : undefined;
            const now = where?.ok === true ? where.value : null;
            if (now === null) add("", "", v.recordId);
            else add(now.current.id, now.currentLabel, v.recordId);
          }
        }
        const list: RiskGroup[] = [...groups.values()]
          .map((g) =>
            Object.freeze({
              label: g.label,
              records: g.amounts.length,
              totals: sumAmounts(g.amounts).totals,
            }),
          )
          .sort((a, b) => b.records - a.records || a.label.localeCompare(b.label));
        const sites = new Set(valued.map((v) => v.siteId));
        return {
          ok: true,
          value: Object.freeze({
            by,
            groups: Object.freeze(list),
            totals: sumAmounts(valued).totals,
            sitesCounted: sites.size,
            more,
          }),
        };
      });
    },

    policyHistory(context, policyId) {
      return run("policyHistory", context, async (tx, who) => {
        const org = who.organizationId;
        const access = await readAccess(tx, org, who.actor);
        if (!access.ok) return access;
        if (!isRecordId(policyId)) return UNKNOWN_POLICY();
        const newest = await readPolicy(tx, org, policyId);
        const now = newest === undefined ? undefined : policyView(newest);
        if (
          now === undefined ||
          !(await coversPolicy(tx, org, access.value, now.policy, "finances.view"))
        ) {
          return UNKNOWN_POLICY();
        }
        const stored = await readPolicyHistory(tx, org, policyId);
        const views = stored.flatMap((v) => policyView(v) ?? []);
        const sites = await sitesOfPolicies(
          tx,
          org,
          views.map((v) => v.policy),
        );
        const versions = views.filter((_, i) => {
          const at = sites[i];
          return at !== undefined && holdsOnSites(access.value, at, "finances.view");
        });
        const hidden = stored.length - versions.length;
        return { ok: true, value: Object.freeze({ versions: Object.freeze(versions), hidden }) };
      });
    },

    listPolicies(context, options) {
      return run("listPolicies", context, async (tx, who) => {
        const org = who.organizationId;
        const access = await readAccess(tx, org, who.actor);
        if (!access.ok) return access;
        if (options !== undefined && !hasOnly(options, ["recordId", "loanId"])) {
          return refusal(
            ["options"],
            "invalid_request",
            "Policies are listed by { recordId } or { loanId }.",
          );
        }
        const recordId = own(options, "recordId");
        const loanId = own(options, "loanId");
        if (recordId !== undefined && loanId !== undefined) {
          return refusal(["options"], "invalid_request", "List by a record or by a loan.");
        }
        if (recordId !== undefined && !isRecordId(recordId)) return UNKNOWN_RECORD();
        if (loanId !== undefined && !isRecordId(loanId)) {
          return refusal(["loanId"], "unknown_loan", "There is no such loan here.");
        }
        return {
          ok: true,
          value: Object.freeze(await readablePolicies(tx, org, access.value, recordId, loanId)),
        };
      });
    },

    policiesDue(context, withinDays) {
      return run("policiesDue", context, async (tx, who) => {
        const org = who.organizationId;
        const access = await readAccess(tx, org, who.actor);
        if (!access.ok) return access;
        if (
          typeof withinDays !== "number" ||
          !Number.isInteger(withinDays) ||
          withinDays < 0 ||
          withinDays > 366
        ) {
          return refusal(["withinDays"], "invalid_days", "Give a number of days, 0 to 366.");
        }
        const day = await today(tx, org);
        const until = new Date(`${day}T00:00:00Z`);
        until.setUTCDate(until.getUTCDate() + withinDays);
        const last = until.toISOString().slice(0, 10);
        const due = (await readablePolicies(tx, org, access.value, undefined)).filter(
          (v) => v.policy.endsOn >= day && v.policy.endsOn <= last,
        );
        const reminded = await lastPolicyReminders(
          tx,
          org,
          due.map((v) => v.policy.id),
        );
        return {
          ok: true,
          value: Object.freeze(
            due.map((v) => {
              const at = reminded.get(v.policy.id);
              return at === undefined ? v : Object.freeze({ ...v, remindedAt: at });
            }),
          ),
        };
      });
    },

    policyReminderPlan(context, policyIds) {
      return run("policyReminderPlan", context, async (tx, who) => {
        const org = who.organizationId;
        const access = await readAccess(tx, org, who.actor);
        if (!access.ok) return access;
        const ids = reminderIds(policyIds);
        if (ids === undefined) return BAD_REMINDER_LIST();
        const day = await today(tx, org);
        const until = new Date(`${day}T00:00:00Z`);
        until.setUTCDate(until.getUTCDate() + 366);
        const last = until.toISOString().slice(0, 10);
        const reminded = await lastPolicyReminders(tx, org, ids);
        const weekAgo = new Date(Date.now() - REMIND_POLICY_AGAIN_DAYS * 86_400_000).toISOString();
        const skipped: { policyId: string; why: PolicyReminderSkip }[] = [];
        const due: { line: PolicyReminderLine; sites: ReadonlySet<string | null> }[] = [];
        for (const policyId of ids) {
          const stored = await readPolicy(tx, org, policyId);
          const view = stored === undefined ? undefined : policyView(stored);
          const sites = view === undefined ? undefined : await policySites(tx, org, view.policy);
          if (
            view === undefined ||
            sites === undefined ||
            !holdsOnSites(access.value, sites, "finances.edit")
          ) {
            skipped.push({ policyId, why: "not_found" });
            continue;
          }
          const { insurer, policyNumber, endsOn } = view.policy;
          if (endsOn < day || endsOn > last) {
            skipped.push({ policyId, why: "not_due" });
            continue;
          }
          const at = reminded.get(policyId);
          if (at !== undefined && at > weekAgo) {
            skipped.push({ policyId, why: "recently_reminded" });
            continue;
          }
          due.push({ line: Object.freeze({ policyId, insurer, policyNumber, endsOn }), sites });
        }
        // The staff who may read each policy: active members, each person's
        // access read once (a system manager holds Finances everywhere).
        const byEmail = new Map<string, PolicyReminderLine[]>();
        const reached = new Set<string>();
        if (due.length > 0) {
          const { members } = await listMembers(tx, org);
          for (const member of members) {
            if (member.disabled || member.email === "") continue;
            const held = await loadAccess(tx, org, member.userId, { lock: false });
            if (held === undefined || (!held.systemManager && held.grants.length === 0)) continue;
            const lines = due
              .filter((d) => holdsOnSites(held, d.sites, "finances.view"))
              .map((d) => d.line);
            if (lines.length === 0) continue;
            const key = member.email.toLowerCase();
            const list = byEmail.get(key) ?? [];
            for (const line of lines) {
              if (!list.includes(line)) list.push(line);
              reached.add(line.policyId);
            }
            byEmail.set(key, list);
          }
        }
        for (const d of due) {
          if (!reached.has(d.line.policyId)) {
            skipped.push({ policyId: d.line.policyId, why: "no_recipient" });
          }
        }
        const [row] = await tx.rows<{ name: string }>(sql`
          SELECT name FROM public.organizations WHERE id = ${org}::uuid`);
        return {
          ok: true,
          value: Object.freeze({
            organizationName: row?.name ?? "Your historical society",
            recipients: Object.freeze(
              [...byEmail].map(([email, policies]) =>
                Object.freeze({ email, policies: Object.freeze(policies) }),
              ),
            ),
            skipped: Object.freeze(skipped),
          }),
        };
      });
    },

    recordPolicyReminders(context, policyIds, recipients) {
      return run("recordPolicyReminders", context, async (tx, who) => {
        const org = who.organizationId;
        const access = await readAccess(tx, org, who.actor);
        if (!access.ok) return access;
        const ids = reminderIds(policyIds);
        if (ids === undefined) return BAD_REMINDER_LIST();
        if (
          typeof recipients !== "number" ||
          !Number.isInteger(recipients) ||
          recipients < 1 ||
          recipients > 2_000
        ) {
          return refusal(["recipients"], "invalid_count", "Give how many people, 1 to 2,000.");
        }
        for (const policyId of ids) {
          const stored = await readPolicy(tx, org, policyId);
          const view = stored === undefined ? undefined : policyView(stored);
          if (
            view === undefined ||
            !(await coversPolicy(tx, org, access.value, view.policy, "finances.edit"))
          ) {
            return UNKNOWN_POLICY();
          }
        }
        await insertPolicyReminderBatch(tx, org, newPolicyId(), access.userId, ids, recipients);
        return { ok: true, value: true as const };
      });
    },

    policyReminderBatches(context) {
      return run("policyReminderBatches", context, async (tx, who) => {
        const org = who.organizationId;
        const access = await readAccess(tx, org, who.actor);
        if (!access.ok) return access;
        if (!holdsDonorPermission(access.value, "finances.view")) return NOT_PERMITTED();
        const batches = await readPolicyReminderBatches(tx, org);
        // Each policy named is shown only to someone who may read it now.
        const readable = new Map<string, boolean>();
        const out: PolicyReminderBatchView[] = [];
        for (const batch of batches) {
          const shown: string[] = [];
          for (const policyId of batch.policyIds) {
            let may = readable.get(policyId);
            if (may === undefined) {
              const stored = await readPolicy(tx, org, policyId);
              const view = stored === undefined ? undefined : policyView(stored);
              may =
                view !== undefined &&
                (await coversPolicy(tx, org, access.value, view.policy, "finances.view"));
              readable.set(policyId, may);
            }
            if (may) shown.push(policyId);
          }
          out.push(
            Object.freeze({
              sentBy: batch.sentBy,
              sentAt: batch.sentAt,
              policies: batch.policyIds.length,
              policyIds: Object.freeze(shown),
              recipients: batch.recipients,
            }),
          );
        }
        return { ok: true, value: Object.freeze(out) };
      });
    },

    savePolicy(context, policyId, input, options) {
      return run("savePolicy", context, async (tx, who) => {
        const org = who.organizationId;
        const access = await readAccess(tx, org, who.actor);
        if (!access.ok) return access;
        const keys = [
          "kind",
          "insurer",
          "policyNumber",
          "beginsOn",
          "endsOn",
          "cover",
          "recordIds",
          "loanIds",
          "note",
        ];
        if (!hasOnly(input, keys)) {
          return refusal(["policy"], "invalid_request", `A policy is given as ${keys.join(", ")}.`);
        }
        const expected = own(options, "expectedVersion");
        if (typeof expected !== "number" || !Number.isInteger(expected) || expected < 0) {
          return refusal(
            ["expectedVersion"],
            "invalid_version",
            "Give the version you read (0 for a new policy).",
          );
        }
        let before: PolicyView | undefined;
        if (policyId !== null) {
          if (!isRecordId(policyId)) return UNKNOWN_POLICY();
          const stored = await readPolicy(tx, org, policyId);
          before = stored === undefined ? undefined : policyView(stored);
          if (
            before === undefined ||
            !(await coversPolicy(tx, org, access.value, before.policy, "finances.view"))
          ) {
            return UNKNOWN_POLICY();
          }
          if (!(await coversPolicy(tx, org, access.value, before.policy, "finances.edit"))) {
            return NOT_PERMITTED();
          }
          if (before.version !== expected) return CONFLICT("policy");
        } else if (expected !== 0) {
          return CONFLICT("policy");
        }
        const fields: Record<string, unknown> = {
          id: before?.policy.id ?? newPolicyId(),
          organizationId: org,
        };
        for (const key of keys) {
          const value = own(input, key);
          if (value !== undefined) fields[key] = value;
        }
        const checked = validateInsurancePolicy(fields);
        if (!checked.ok) return { ok: false, issues: checked.issues };
        if (!(await coversPolicy(tx, org, access.value, checked.value, "finances.edit"))) {
          return refusal(
            ["recordIds"],
            "not_permitted",
            "A policy names only objects, units and loans of this organization, whose records are on sites where you hold the Finances permission.",
          );
        }
        const saved = await insertPolicyVersion(
          tx,
          checked.value,
          (before?.version ?? 0) + 1,
          access.userId,
        );
        if (!saved.ok) return CONFLICT("policy");
        const view = policyView(saved.value);
        if (view === undefined) throw new Error("A saved policy doesn't read back.");
        return { ok: true, value: view };
      });
    },

    valuations(context, recordId) {
      return run("valuations", context, async (tx, who) => {
        const org = who.organizationId;
        const access = await readAccess(tx, org, who.actor);
        if (!access.ok) return access;
        if (!isRecordId(recordId)) return UNKNOWN_RECORD();
        const checker = new RecordAccess(tx, org, access.value, "read");
        const held = await holds(tx, org, checker, recordId);
        if (held === undefined) return UNKNOWN_RECORD();
        // What an object is worth is money (D-338, Q-16).
        if (!held.has("finances.view")) return NOT_PERMITTED();
        const out: ValuationView[] = [];
        for (const stored of await readRecordValuations(tx, org, recordId)) {
          const view = valuationView(stored);
          if (view !== undefined) out.push(view);
        }
        return { ok: true, value: Object.freeze(out) };
      });
    },

    addValuation(context, input) {
      return run("addValuation", context, async (tx, who) => {
        const org = who.organizationId;
        const access = await readAccess(tx, org, who.actor);
        if (!access.ok) return access;
        const keys = [
          "recordId",
          "valuedOn",
          "valuer",
          "amount",
          "currency",
          "purpose",
          "revalueOn",
          "note",
        ];
        if (!hasOnly(input, keys)) {
          return refusal(
            ["valuation"],
            "invalid_request",
            `A valuation is given as ${keys.join(", ")}.`,
          );
        }
        const recordId = own(input, "recordId");
        if (!isRecordId(recordId)) return UNKNOWN_RECORD();
        const checker = new RecordAccess(tx, org, access.value, "write");
        const held = await holds(tx, org, checker, recordId);
        if (held === undefined) return UNKNOWN_RECORD();
        if (!held.has("records.edit") || !held.has("finances.edit")) return NOT_PERMITTED();
        const fields: Record<string, unknown> = { id: newValuationId(), organizationId: org };
        for (const key of keys) {
          const value = own(input, key);
          if (value !== undefined) fields[key] = value;
        }
        const checked = validateObjectValuation(fields, await today(tx, org));
        if (!checked.ok) return { ok: false, issues: checked.issues };
        const saved = await insertValuation(tx, checked.value, access.userId);
        if (!saved.ok) return UNKNOWN_RECORD();
        const view = valuationView(saved.value);
        if (view === undefined) throw new Error("A saved valuation doesn't read back.");
        return { ok: true, value: view };
      });
    },

    treatments(context, recordId) {
      return run("treatments", context, async (tx, who) => {
        const org = who.organizationId;
        const access = await readAccess(tx, org, who.actor);
        if (!access.ok) return access;
        if (!isRecordId(recordId)) return UNKNOWN_RECORD();
        const checker = new RecordAccess(tx, org, access.value, "read");
        const held = await holds(tx, org, checker, recordId);
        if (held === undefined) return UNKNOWN_RECORD();
        const out: TreatmentView[] = [];
        for (const stored of await readRecordTreatments(tx, org, recordId)) {
          const view = viewOf(stored, held.has("finances.view"));
          if (view !== undefined) out.push(view);
        }
        return { ok: true, value: Object.freeze(out) };
      });
    },

    readTreatment(context, treatmentId) {
      return run("readTreatment", context, async (tx, who) => {
        const org = who.organizationId;
        const access = await readAccess(tx, org, who.actor);
        if (!access.ok) return access;
        const checker = new RecordAccess(tx, org, access.value, "read");
        const found = await readable(tx, org, checker, treatmentId);
        if (!found.ok) return found;
        const view = viewOf(found.stored, found.held.has("finances.view"));
        return view === undefined ? UNKNOWN_TREATMENT() : { ok: true, value: view };
      });
    },

    treatmentHistory(context, treatmentId) {
      return run("treatmentHistory", context, async (tx, who) => {
        const org = who.organizationId;
        const access = await readAccess(tx, org, who.actor);
        if (!access.ok) return access;
        const checker = new RecordAccess(tx, org, access.value, "read");
        const found = await readable(tx, org, checker, treatmentId);
        if (!found.ok) return found;
        const sees = found.held.has("finances.view");
        const out: TreatmentView[] = [];
        for (const stored of await readTreatmentHistory(tx, org, found.treatment.id)) {
          const view = viewOf(stored, sees);
          if (view !== undefined) out.push(view);
        }
        return { ok: true, value: Object.freeze(out) };
      });
    },

    saveTreatment(context, treatmentId, input, options) {
      return run("saveTreatment", context, async (tx, who) => {
        const org = who.organizationId;
        const access = await readAccess(tx, org, who.actor);
        if (!access.ok) return access;
        if (!hasOnly(input, INPUT_KEYS)) {
          return refusal(
            ["treatment"],
            "invalid_request",
            `A treatment is given as ${INPUT_KEYS.join(", ")}.`,
          );
        }
        const expected = own(options, "expectedVersion");
        if (typeof expected !== "number" || !Number.isInteger(expected) || expected < 0) {
          return refusal(
            ["expectedVersion"],
            "invalid_version",
            "Give the version you read (0 for a new treatment).",
          );
        }
        const checker = new RecordAccess(tx, org, access.value, "write");
        const isNew = treatmentId === null;
        let before: { stored: StoredTreatment; treatment: Treatment } | undefined;
        let held: ReadonlySet<Need> | undefined;
        if (isNew) {
          if (expected !== 0) return CONFLICT("treatment");
          const recordId = own(input, "recordId");
          if (!isRecordId(recordId)) return UNKNOWN_RECORD();
          held = await holds(tx, org, checker, recordId);
          if (held === undefined) return UNKNOWN_RECORD();
        } else {
          const found = await readable(tx, org, checker, treatmentId);
          if (!found.ok) return found;
          if (own(input, "recordId") !== found.treatment.recordId) {
            return refusal(["recordId"], "fixed", "What was treated doesn't change.");
          }
          before = { stored: found.stored, treatment: found.treatment };
          held = found.held;
          if (found.stored.version !== expected) return CONFLICT("treatment");
        }
        if (!held.has("records.edit")) return NOT_PERMITTED();
        // The fields as sent, with what the service sets.
        const fields: Record<string, unknown> = {
          id: before?.treatment.id ?? newTreatmentId(),
          organizationId: org,
          proposedBy: before?.treatment.proposedBy ?? access.userId,
        };
        for (const key of INPUT_KEYS) {
          const value = own(input, key);
          if (value !== undefined) fields[key] = value;
        }
        if (isNew && fields.status !== "proposed") {
          return refusal(["status"], "invalid_step", "A new treatment starts as proposed.");
        }
        // Money (D-338): kept as stored unless the person may change it.
        if (!held.has("finances.edit")) {
          const stored = before?.treatment.cost;
          const sent = fields.cost;
          if (sent !== undefined && !sameCost(sent, stored)) {
            return refusal(
              ["cost"],
              "not_permitted",
              "Recording what a treatment cost needs the Finances permission.",
            );
          }
          if (stored === undefined) delete fields.cost;
          else fields.cost = stored;
        }
        const checked = validateTreatment(fields, await today(tx, org));
        if (!checked.ok) return { ok: false, issues: checked.issues };
        const next = checked.value;
        if (before !== undefined) {
          const broken = treatmentChange(before.treatment, next);
          if (broken.length > 0) return { ok: false, issues: broken };
        }
        // Approving: the people who decide, in their own name.
        if (before?.treatment.approval === undefined && next.approval !== undefined) {
          if (!held.has("records.publish")) {
            return refusal(
              ["approval"],
              "not_permitted",
              "Approving a treatment needs the permission to publish this record.",
            );
          }
          if (next.approval.by !== access.userId) {
            return refusal(
              ["approval", "by"],
              "not_allowed",
              "An approval is recorded by the person saving it.",
            );
          }
          // Two people: one proposes, another approves (S-634, D-694).
          if (before?.treatment.proposedBy === access.userId) {
            return refusal(
              ["approval", "by"],
              "own_proposal",
              "You proposed this treatment, so someone else approves it.",
            );
          }
        }
        const photos = [...(next.beforePhotos ?? []), ...(next.afterPhotos ?? [])];
        const added = photos.filter(
          (id) =>
            !(before?.treatment.beforePhotos ?? []).includes(id) &&
            !(before?.treatment.afterPhotos ?? []).includes(id),
        );
        if (!(await photosVisible(tx, org, checker, added))) {
          return refusal(
            ["photos"],
            "unknown_photo",
            "Each photograph is a digital asset record you may see.",
          );
        }
        const saved = await insertTreatmentVersion(
          tx,
          next,
          (before?.stored.version ?? 0) + 1,
          access.userId,
        );
        if (!saved.ok) return saved.code === "conflict" ? CONFLICT("treatment") : UNKNOWN_RECORD();
        const view = viewOf(saved.value, held.has("finances.view"));
        if (view === undefined) throw new Error("A saved treatment doesn't read back.");
        return { ok: true, value: view };
      });
    },
  };
}
