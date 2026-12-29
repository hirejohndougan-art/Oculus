/**
 * Stored conservation treatments (T-170a, D-466): the rows of
 * `0476_conservation_treatments.sql`, one per saved version. Core checks
 * every treatment (`@oculus/core/treatments`); who may do what is the
 * service's (packages/service `treatments.ts`). Insert only; every read
 * names one organization. Loaded on demand (`@oculus/db/on-demand`, S-188's
 * start-up budget).
 *
 * STAFF ONLY: nothing here may reach a public reply.
 */
import { isOrganizationId, isRecordId, type OrganizationId } from "@oculus/core";
import type { Queryable } from "./client.js";
import { sql } from "./sql.js";

/** The most treatments one record's list reads (the newest proposed). */
export const MAX_RECORD_TREATMENTS = 200;
/** The most versions one treatment's history reads (the newest). */
export const MAX_TREATMENT_VERSIONS = 500;

export interface StoredTreatment {
  readonly definition: unknown;
  readonly version: number;
  readonly savedBy: string;
  readonly savedAt: string;
}

interface Row {
  definition: unknown;
  version: number;
  saved_by: string;
  saved_at: string;
}

const COLUMNS = sql`definition, version, saved_by::text AS saved_by,
  to_char(saved_at AT TIME ZONE 'UTC', 'YYYY-MM-DD"T"HH24:MI:SS.MS"Z"') AS saved_at`;

function stored(row: Row): StoredTreatment {
  return Object.freeze({
    definition: row.definition,
    version: row.version,
    savedBy: row.saved_by,
    savedAt: row.saved_at,
  });
}

/**
 * Writes one version of a treatment (already checked by core and the
 * service). `version` is 1 for a new one, otherwise the newest plus one:
 * another save at the same version first is `conflict`; a record deleted
 * meanwhile is `missing_record`.
 */
export async function insertTreatmentVersion(
  db: Queryable,
  treatment: { readonly id: string; readonly organizationId: string },
  version: number,
  userId: string,
): Promise<
  | { readonly ok: true; readonly value: StoredTreatment }
  | { readonly ok: false; readonly code: "conflict" | "missing_record" }
> {
  try {
    const [row] = await db.rows<Row>(sql`
      INSERT INTO public.conservation_treatments
        (organization_id, id, version, definition, saved_by)
      VALUES (${treatment.organizationId}::uuid, ${treatment.id}::uuid, ${version}::integer,
              ${JSON.stringify(treatment)}::jsonb, ${userId}::uuid)
      RETURNING ${COLUMNS}`);
    if (row === undefined) throw new Error("the treatment was not saved");
    return { ok: true, value: stored(row) };
  } catch (error) {
    const { code, constraint } =
      typeof error === "object" && error !== null
        ? (error as { code?: unknown; constraint?: unknown })
        : {};
    // The other save may still be open (the key) or done already (the guard).
    if (code === "23505" || constraint === "conservation_treatments_version_step") {
      return { ok: false, code: "conflict" };
    }
    if (code === "23503") return { ok: false, code: "missing_record" };
    throw error;
  }
}

/** A treatment's newest version, or undefined. */
export async function readTreatment(
  db: Queryable,
  organizationId: OrganizationId,
  treatmentId: string,
): Promise<StoredTreatment | undefined> {
  if (!isOrganizationId(organizationId) || !isRecordId(treatmentId)) return undefined;
  const [row] = await db.rows<Row>(sql`
    SELECT ${COLUMNS} FROM public.conservation_treatments
    WHERE organization_id = ${organizationId}::uuid AND id = ${treatmentId}::uuid
    ORDER BY version DESC LIMIT 1`);
  return row === undefined ? undefined : stored(row);
}

/** A record's treatments, each its newest version, the latest proposed first. */
export async function readRecordTreatments(
  db: Queryable,
  organizationId: OrganizationId,
  recordId: string,
): Promise<readonly StoredTreatment[]> {
  if (!isOrganizationId(organizationId) || !isRecordId(recordId)) return Object.freeze([]);
  const rows = await db.rows<Row>(sql`
    SELECT definition, version, saved_by, saved_at FROM (
      SELECT DISTINCT ON (id) ${COLUMNS}, id
      FROM public.conservation_treatments
      WHERE organization_id = ${organizationId}::uuid AND record_id = ${recordId}::uuid
      ORDER BY id, version DESC) latest
    ORDER BY definition ->> 'proposedOn' DESC, saved_at DESC
    LIMIT ${MAX_RECORD_TREATMENTS}::integer`);
  return Object.freeze(rows.map(stored));
}

/** A treatment's versions, oldest first (at most `MAX_TREATMENT_VERSIONS`, the newest). */
export async function readTreatmentHistory(
  db: Queryable,
  organizationId: OrganizationId,
  treatmentId: string,
): Promise<readonly StoredTreatment[]> {
  if (!isOrganizationId(organizationId) || !isRecordId(treatmentId)) return Object.freeze([]);
  const rows = await db.rows<Row>(sql`
    SELECT * FROM (
      SELECT ${COLUMNS} FROM public.conservation_treatments
      WHERE organization_id = ${organizationId}::uuid AND id = ${treatmentId}::uuid
      ORDER BY version DESC LIMIT ${MAX_TREATMENT_VERSIONS}::integer) newest
    ORDER BY version`);
  return Object.freeze(rows.map(stored));
}

/** The most valuations one record's history reads (the newest). */
export const MAX_RECORD_VALUATIONS = 500;

export interface StoredValuation {
  readonly definition: unknown;
  readonly recordedBy: string;
  readonly recordedAt: string;
}

interface ValuationRow {
  definition: unknown;
  recorded_by: string;
  recorded_at: string;
}

const VALUATION_COLUMNS = sql`definition, recorded_by::text AS recorded_by,
  to_char(recorded_at AT TIME ZONE 'UTC', 'YYYY-MM-DD"T"HH24:MI:SS.MS"Z"') AS recorded_at`;

function storedValuation(row: ValuationRow): StoredValuation {
  return Object.freeze({
    definition: row.definition,
    recordedBy: row.recorded_by,
    recordedAt: row.recorded_at,
  });
}

/** Writes one valuation (T-170b, D-467); a record deleted meanwhile is `missing_record`. */
export async function insertValuation(
  db: Queryable,
  valuation: { readonly id: string; readonly organizationId: string },
  userId: string,
): Promise<
  | { readonly ok: true; readonly value: StoredValuation }
  | { readonly ok: false; readonly code: "missing_record" }
> {
  try {
    const [row] = await db.rows<ValuationRow>(sql`
      INSERT INTO public.object_valuations (organization_id, id, definition, recorded_by)
      VALUES (${valuation.organizationId}::uuid, ${valuation.id}::uuid,
              ${JSON.stringify(valuation)}::jsonb, ${userId}::uuid)
      RETURNING ${VALUATION_COLUMNS}`);
    if (row === undefined) throw new Error("the valuation was not saved");
    return { ok: true, value: storedValuation(row) };
  } catch (error) {
    if (
      typeof error === "object" &&
      error !== null &&
      (error as { code?: unknown }).code === "23503"
    ) {
      return { ok: false, code: "missing_record" };
    }
    throw error;
  }
}

/** A record's valuations, the current (newest by its day) first. */
export async function readRecordValuations(
  db: Queryable,
  organizationId: OrganizationId,
  recordId: string,
): Promise<readonly StoredValuation[]> {
  if (!isOrganizationId(organizationId) || !isRecordId(recordId)) return Object.freeze([]);
  const rows = await db.rows<ValuationRow>(sql`
    SELECT ${VALUATION_COLUMNS} FROM public.object_valuations
    WHERE organization_id = ${organizationId}::uuid AND record_id = ${recordId}::uuid
    ORDER BY definition ->> 'valuedOn' DESC, recorded_at DESC, id
    LIMIT ${MAX_RECORD_VALUATIONS}::integer`);
  return Object.freeze(rows.map(storedValuation));
}

/** The most policies one list reads (the organization's, newest first). */
export const MAX_POLICIES = 1_000;

/** Writes one version of a policy (T-170c1, D-468); a save from the same version first is `conflict`. */
export async function insertPolicyVersion(
  db: Queryable,
  policy: { readonly id: string; readonly organizationId: string },
  version: number,
  userId: string,
): Promise<
  | { readonly ok: true; readonly value: StoredTreatment }
  | { readonly ok: false; readonly code: "conflict" }
> {
  try {
    const [row] = await db.rows<Row>(sql`
      INSERT INTO public.insurance_policies (organization_id, id, version, definition, saved_by)
      VALUES (${policy.organizationId}::uuid, ${policy.id}::uuid, ${version}::integer,
              ${JSON.stringify(policy)}::jsonb, ${userId}::uuid)
      RETURNING ${COLUMNS}`);
    if (row === undefined) throw new Error("the policy was not saved");
    return { ok: true, value: stored(row) };
  } catch (error) {
    const { code, constraint } =
      typeof error === "object" && error !== null
        ? (error as { code?: unknown; constraint?: unknown })
        : {};
    if (code === "23505" || constraint === "insurance_policies_version_step") {
      return { ok: false, code: "conflict" };
    }
    throw error;
  }
}

/** A policy's saved versions, oldest first (the newest `MAX_TREATMENT_VERSIONS`), T-170d3. */
export async function readPolicyHistory(
  db: Queryable,
  organizationId: OrganizationId,
  policyId: string,
): Promise<readonly StoredTreatment[]> {
  if (!isOrganizationId(organizationId) || !isRecordId(policyId)) return Object.freeze([]);
  const rows = await db.rows<Row>(sql`
    SELECT * FROM (
      SELECT ${COLUMNS} FROM public.insurance_policies
      WHERE organization_id = ${organizationId}::uuid AND id = ${policyId}::uuid
      ORDER BY version DESC LIMIT ${MAX_TREATMENT_VERSIONS}::integer) newest
    ORDER BY version`);
  return Object.freeze(rows.map(stored));
}

/** A policy's newest version, or undefined. */
export async function readPolicy(
  db: Queryable,
  organizationId: OrganizationId,
  policyId: string,
): Promise<StoredTreatment | undefined> {
  if (!isOrganizationId(organizationId) || !isRecordId(policyId)) return undefined;
  const [row] = await db.rows<Row>(sql`
    SELECT ${COLUMNS} FROM public.insurance_policies
    WHERE organization_id = ${organizationId}::uuid AND id = ${policyId}::uuid
    ORDER BY version DESC LIMIT 1`);
  return row === undefined ? undefined : stored(row);
}

/**
 * The organization's policies, each its newest version, ending soonest
 * first; with `recordId`, only those whose newest version names it (and
 * with `loanId`, that loan).
 */
export async function readPolicies(
  db: Queryable,
  organizationId: OrganizationId,
  recordId?: string,
  loanId?: string,
): Promise<readonly StoredTreatment[]> {
  if (!isOrganizationId(organizationId)) return Object.freeze([]);
  if (recordId !== undefined && !isRecordId(recordId)) return Object.freeze([]);
  if (loanId !== undefined && !isRecordId(loanId)) return Object.freeze([]);
  // With `loanId` (T-170c2a), only those whose newest version names that loan.
  const naming =
    recordId !== undefined
      ? sql`definition -> 'recordIds' ? ${recordId}::text`
      : loanId !== undefined
        ? sql`coalesce(definition -> 'loanIds', '[]'::jsonb) ? ${loanId}::text`
        : sql`TRUE`;
  const rows = await db.rows<Row>(sql`
    SELECT definition, version, saved_by, saved_at FROM (
      SELECT DISTINCT ON (id) ${COLUMNS}, id
      FROM public.insurance_policies
      WHERE organization_id = ${organizationId}::uuid
      ORDER BY id, version DESC) latest
    WHERE ${naming}
    ORDER BY definition ->> 'endsOn', id
    LIMIT ${MAX_POLICIES}::integer`);
  return Object.freeze(rows.map(stored));
}

/** Each named record's kind and home site (records of another organization or missing are left out). */
export async function readRecordSites(
  db: Queryable,
  organizationId: OrganizationId,
  recordIds: readonly string[],
): Promise<ReadonlyMap<string, { readonly kind: string; readonly siteId: string | null }>> {
  const ids = recordIds.filter((id) => isRecordId(id));
  if (!isOrganizationId(organizationId) || ids.length === 0) return new Map();
  const rows = await db.rows<{ id: string; kind: string; site_id: string | null }>(sql`
    SELECT id::text AS id, kind, site_id::text AS site_id FROM public.records
    WHERE organization_id = ${organizationId}::uuid AND id = ANY (${ids}::uuid[])`);
  return new Map(rows.map((r) => [r.id, { kind: r.kind, siteId: r.site_id }]));
}

/**
 * The records each named loan names (T-170c2a, D-469), by loan; a loan of
 * another organization, or missing, is left out.
 */
export async function readLoanRecordIds(
  db: Queryable,
  organizationId: OrganizationId,
  loanIds: readonly string[],
): Promise<ReadonlyMap<string, readonly string[]>> {
  const ids = loanIds.filter((id) => isRecordId(id));
  if (!isOrganizationId(organizationId) || ids.length === 0) return new Map();
  const rows = await db.rows<{ id: string; records: string[] | null }>(sql`
    SELECT l.id::text AS id,
           array_remove(array_agg(lr.record_id::text ORDER BY lr.record_id), NULL) AS records
    FROM public.loans l
    LEFT JOIN public.loan_records lr
      ON lr.organization_id = l.organization_id AND lr.loan_id = l.id
    WHERE l.organization_id = ${organizationId}::uuid AND l.id = ANY (${ids}::uuid[])
    GROUP BY l.id`);
  return new Map(rows.map((r) => [r.id, Object.freeze(r.records ?? [])]));
}

/** The most records one value-at-risk total reads (T-170c2a). */
export const MAX_VALUED_RECORDS = 20_000;

/**
 * Each valued record's current valuation (D-467: the newest by its day,
 * then the latest recorded) with its home site, at most `MAX_VALUED_RECORDS`.
 * STAFF ONLY, behind Finances: the service keeps only the sites the person
 * holds `finances.view` for.
 */
export async function readCurrentValuations(
  db: Queryable,
  organizationId: OrganizationId,
): Promise<
  readonly {
    readonly recordId: string;
    readonly siteId: string | null;
    readonly amount: string;
    readonly currency: string;
  }[]
> {
  if (!isOrganizationId(organizationId)) return Object.freeze([]);
  const rows = await db.rows<{
    record_id: string;
    site_id: string | null;
    amount: string;
    currency: string;
  }>(sql`
    SELECT v.record_id::text AS record_id, r.site_id::text AS site_id,
           v.definition ->> 'amount' AS amount, v.definition ->> 'currency' AS currency
    FROM (
      SELECT DISTINCT ON (record_id) record_id, definition
      FROM public.object_valuations
      WHERE organization_id = ${organizationId}::uuid
      ORDER BY record_id, definition ->> 'valuedOn' DESC, recorded_at DESC, id DESC) v
    JOIN public.records r ON r.organization_id = ${organizationId}::uuid AND r.id = v.record_id
    ORDER BY v.record_id
    LIMIT ${MAX_VALUED_RECORDS + 1}::integer`);
  return Object.freeze(
    rows.map((r) =>
      Object.freeze({
        recordId: r.record_id,
        siteId: r.site_id,
        amount: r.amount,
        currency: r.currency,
      }),
    ),
  );
}

/**
 * The objects shown in each exhibition that is planned or installed
 * (T-170c2a), with the exhibition's number and title.
 */
export async function readOpenExhibitionObjects(
  db: Queryable,
  organizationId: OrganizationId,
): Promise<
  readonly {
    readonly exhibitionId: string;
    readonly label: string;
    readonly recordId: string;
  }[]
> {
  if (!isOrganizationId(organizationId)) return Object.freeze([]);
  const rows = await db.rows<{ exhibition_id: string; label: string; record_id: string }>(sql`
    SELECT e.id::text AS exhibition_id,
           (e.definition ->> 'number') || ' ' || (e.definition ->> 'title') AS label,
           er.record_id::text AS record_id
    FROM public.exhibitions e
    JOIN public.exhibition_records er
      ON er.organization_id = e.organization_id AND er.exhibition_id = e.id
         AND er.role = 'object'
    WHERE e.organization_id = ${organizationId}::uuid
      AND e.definition ->> 'status' IN ('planned', 'installed')
    ORDER BY e.id, er.record_id
    LIMIT ${MAX_VALUED_RECORDS}::integer`);
  return Object.freeze(
    rows.map((r) =>
      Object.freeze({ exhibitionId: r.exhibition_id, label: r.label, recordId: r.record_id }),
    ),
  );
}

// ---------------------------------------------------------------------------
// Policy renewal reminders sent (T-170c2b, D-469; `0566_policy_reminders.sql`)

/** The most policies one batch of reminders names. */
export const MAX_REMINDER_POLICIES = 100;

/**
 * Records a batch of policy reminders sent by `userId` to `recipients`
 * people (insert only; neither the note nor the addresses are kept).
 */
export async function insertPolicyReminderBatch(
  db: Queryable,
  organizationId: OrganizationId,
  id: string,
  userId: string,
  policyIds: readonly string[],
  recipients: number,
): Promise<void> {
  if (!isOrganizationId(organizationId) || !isRecordId(id)) throw new TypeError("Bad batch.");
  if (
    policyIds.length < 1 ||
    policyIds.length > MAX_REMINDER_POLICIES ||
    !policyIds.every((p) => isRecordId(p))
  ) {
    throw new TypeError(`A batch names 1 to ${String(MAX_REMINDER_POLICIES)} policies.`);
  }
  if (!Number.isInteger(recipients) || recipients < 1 || recipients > 2_000) {
    throw new TypeError("A batch reaches 1 to 2,000 people.");
  }
  await db.execute(sql`
    INSERT INTO public.policy_reminders (organization_id, id, sent_by, policy_ids, recipients)
    VALUES (${organizationId}::uuid, ${id}::uuid, ${userId}::uuid, ${[...policyIds]}::uuid[],
            ${recipients}::integer)`);
}

/** When each of `policyIds` was last reminded, by ID (those never reminded left out). */
export async function lastPolicyReminders(
  db: Queryable,
  organizationId: OrganizationId,
  policyIds: readonly string[],
): Promise<ReadonlyMap<string, string>> {
  const ids = [...new Set(policyIds)].filter((p) => isRecordId(p)).slice(0, MAX_POLICIES);
  if (!isOrganizationId(organizationId) || ids.length === 0) return new Map();
  const rows = await db.rows<{ id: string; at: string }>(sql`
    SELECT p.id::text AS id,
           to_char(max(r.sent_at) AT TIME ZONE 'UTC', 'YYYY-MM-DD"T"HH24:MI:SS.MS"Z"') AS at
    FROM public.policy_reminders r
    CROSS JOIN LATERAL unnest(r.policy_ids) AS p(id)
    WHERE r.organization_id = ${organizationId}::uuid
      AND r.policy_ids && ${ids}::uuid[]
      AND p.id = ANY(${ids}::uuid[])
    GROUP BY p.id`);
  return new Map(rows.map((r) => [r.id, r.at]));
}

/** One batch of policy reminders as staff see it. */
export interface PolicyReminderBatch {
  readonly sentBy: string;
  readonly sentAt: string;
  readonly policyIds: readonly string[];
  readonly recipients: number;
}

/** The organization's latest batches of policy reminders (at most 50), newest first. */
export async function readPolicyReminderBatches(
  db: Queryable,
  organizationId: OrganizationId,
): Promise<readonly PolicyReminderBatch[]> {
  if (!isOrganizationId(organizationId)) return Object.freeze([]);
  const rows = await db.rows<{
    sent_by: string;
    sent_at: string;
    policy_ids: string[];
    recipients: number;
  }>(sql`
    SELECT u.display_name AS sent_by,
           to_char(r.sent_at AT TIME ZONE 'UTC', 'YYYY-MM-DD"T"HH24:MI:SS.MS"Z"') AS sent_at,
           r.policy_ids::text[] AS policy_ids, r.recipients
    FROM public.policy_reminders r
    JOIN public.users u ON u.id = r.sent_by
    WHERE r.organization_id = ${organizationId}::uuid
    ORDER BY r.sent_at DESC, r.id
    LIMIT 50`);
  return Object.freeze(
    rows.map((r) =>
      Object.freeze({
        sentBy: r.sent_by,
        sentAt: r.sent_at,
        policyIds: Object.freeze([...r.policy_ids]),
        recipients: r.recipients,
      }),
    ),
  );
}
