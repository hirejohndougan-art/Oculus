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
    const code =
      typeof error === "object" && error !== null ? (error as { code?: unknown }).code : undefined;
    if (code === "23505") return { ok: false, code: "conflict" };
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
    if (
      typeof error === "object" &&
      error !== null &&
      (error as { code?: unknown }).code === "23505"
    ) {
      return { ok: false, code: "conflict" };
    }
    throw error;
  }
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
 * first; with `recordId`, only those whose newest version names it.
 */
export async function readPolicies(
  db: Queryable,
  organizationId: OrganizationId,
  recordId?: string,
): Promise<readonly StoredTreatment[]> {
  if (!isOrganizationId(organizationId)) return Object.freeze([]);
  if (recordId !== undefined && !isRecordId(recordId)) return Object.freeze([]);
  const naming =
    recordId === undefined ? sql`TRUE` : sql`definition -> 'recordIds' ? ${recordId}::text`;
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
