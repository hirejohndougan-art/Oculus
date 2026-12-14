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
 * STAFF ONLY: nothing here is ever public.
 */
import { isRecordId, issue, permits, type OrganizationId, type RecordId } from "@oculus/core";
import {
  newTreatmentId,
  newValuationId,
  treatmentChange,
  validateObjectValuation,
  validateTreatment,
  withoutCost,
  type ObjectValuation,
  type Treatment,
} from "@oculus/core/treatments";
import { readRecordPlace, sql, type Queryable } from "@oculus/db";
import {
  insertTreatmentVersion,
  insertValuation,
  readRecordTreatments,
  readRecordValuations,
  readTreatment,
  readTreatmentHistory,
  type StoredTreatment,
  type StoredValuation,
} from "@oculus/db/on-demand";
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

export interface TreatmentOperations {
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
const CONFLICT = (): ServiceRefusal =>
  refusal(
    ["expectedVersion"],
    "version_conflict",
    "Someone saved this treatment since you read it. Read it again.",
  );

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

  return {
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
        const keys = ["recordId", "valuedOn", "valuer", "amount", "currency", "purpose", "note"];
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
          if (expected !== 0) return CONFLICT();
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
          if (found.stored.version !== expected) return CONFLICT();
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
          if (sent !== undefined && JSON.stringify(sent) !== JSON.stringify(stored)) {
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
        if (!saved.ok) return saved.code === "conflict" ? CONFLICT() : UNKNOWN_RECORD();
        const view = viewOf(saved.value, held.has("finances.view"));
        if (view === undefined) throw new Error("A saved treatment doesn't read back.");
        return { ok: true, value: view };
      });
    },
  };
}
