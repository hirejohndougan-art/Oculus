/**
 * Documentation plans, collections reviews and audits (S-633, D-680;
 * migration 0690). Nothing here decides who may do what: the service does,
 * after core's checks (`@oculus/core/documentation`). Every read names one
 * organization. Loaded through `@oculus/db/on-demand`, never at start-up.
 *
 * STAFF ONLY: nothing here may reach a public reply.
 */
import type {
  AuditArea,
  AuditFields,
  BacklogMeasure,
  PlanFields,
  ProjectFields,
  ReviewFields,
  ReviewResultFields,
} from "@oculus/core/documentation";
import { isOrganizationId, isRecordId, isUserId, type OrganizationId } from "@oculus/core";
import type { Queryable } from "./client.js";
import { sql } from "./sql.js";

/** The most plans, reviews or audits one site's list reads, the newest first. */
export const MAX_DOCUMENTATION_LISTED = 200;
/** The most projects one plan holds. */
export const MAX_PLAN_PROJECTS = 200;
/** The most records one review's results read. */
export const MAX_REVIEW_RESULTS = 5_000;

const ISO = 'YYYY-MM-DD"T"HH24:MI:SS.MS"Z"';

export interface StoredProject extends ProjectFields {
  readonly id: string;
  readonly planId: string;
  /** The backlog when it was chosen; 0 without one. */
  readonly startCount: number;
  readonly ownerName: string | null;
  readonly version: number;
}

export interface StoredPlan extends PlanFields {
  readonly id: string;
  readonly siteId: string;
  readonly projects: readonly StoredProject[];
  readonly version: number;
}

export interface StoredReview extends ReviewFields {
  readonly id: string;
  readonly siteId: string;
  readonly finishedOn: string | null;
  /** How many records have each recommendation now. */
  readonly keep: number;
  readonly conserve: number;
  readonly deaccession: number;
  readonly version: number;
}

export interface StoredReviewResult extends ReviewResultFields {
  readonly id: string;
  /** Null once the record is deleted. */
  readonly title: string | null;
  readonly recordedBy: string;
  readonly recordedAt: string;
}

export interface StoredAudit extends AuditFields {
  readonly id: string;
  readonly siteId: string;
  readonly sample: "random" | "chosen";
  readonly sampledFrom: number | null;
  readonly findings: string;
  readonly finishedOn: string | null;
  readonly startedBy: string;
  readonly pending: number;
  readonly right: number;
  readonly discrepancies: number;
  /** Discrepancies not fixed yet. */
  readonly open: number;
  readonly version: number;
}

export interface StoredAuditCheck {
  readonly recordId: string;
  readonly title: string | null;
  readonly outcome: "pending" | "right" | "discrepancy";
  readonly finding: string;
  readonly checkedBy: string | null;
  readonly checkedAt: string | null;
  readonly fix: string;
  readonly fixedOn: string | null;
  readonly fixedBy: string | null;
}

function known(organizationId: OrganizationId, ...ids: readonly string[]): boolean {
  return isOrganizationId(organizationId) && ids.every((id) => isRecordId(id));
}
function actorId(actor: string): string {
  if (!isUserId(actor)) throw new TypeError("not an ID");
  return actor;
}

const PROJECT = sql`p.id::text AS id, p.plan_id::text AS "planId", p.title, p.procedure, p.note,
  p.measure, p.start_count AS "startCount", p.target, p.done_count AS "doneCount",
  p.owner_id::text AS "ownerId", u.display_name AS "ownerName",
  to_char(p.due_on, 'YYYY-MM-DD') AS "dueOn", p.state, p.version`;
const PLAN = sql`d.id::text AS id, d.site_id::text AS "siteId", d.title, d.objectives,
  to_char(d.starts_on, 'YYYY-MM-DD') AS "startsOn", to_char(d.ends_on, 'YYYY-MM-DD') AS "endsOn",
  d.closed, d.version`;

async function withProjects(
  db: Queryable,
  organizationId: OrganizationId,
  plans: readonly Omit<StoredPlan, "projects">[],
): Promise<readonly StoredPlan[]> {
  if (plans.length === 0) return Object.freeze([]);
  const projects = await db.rows<StoredProject>(sql`
    SELECT ${PROJECT} FROM public.documentation_projects p
    LEFT JOIN public.users u ON u.id = p.owner_id
    WHERE p.organization_id = ${organizationId}::uuid
      AND p.plan_id = ANY (${plans.map((p) => p.id)}::uuid[])
    ORDER BY p.due_on NULLS LAST, p.created_at, p.id`);
  return Object.freeze(
    plans.map((plan) =>
      Object.freeze({
        ...plan,
        projects: Object.freeze(projects.filter((p) => p.planId === plan.id)),
      }),
    ),
  );
}

/** A site's plans with their projects, open ones first, then the newest. */
export async function listDocumentationPlans(
  db: Queryable,
  organizationId: OrganizationId,
  siteId: string,
): Promise<readonly StoredPlan[]> {
  if (!known(organizationId, siteId)) return Object.freeze([]);
  const plans = await db.rows<Omit<StoredPlan, "projects">>(sql`
    SELECT ${PLAN} FROM public.documentation_plans d
    WHERE d.organization_id = ${organizationId}::uuid AND d.site_id = ${siteId}::uuid
    ORDER BY d.closed, d.starts_on DESC, d.id
    LIMIT ${MAX_DOCUMENTATION_LISTED}::integer`);
  return withProjects(db, organizationId, plans);
}

/** One plan with its projects; `lock` holds the plan until the transaction ends. */
export async function readDocumentationPlan(
  db: Queryable,
  organizationId: OrganizationId,
  planId: string,
  options: { readonly lock?: boolean } = {},
): Promise<StoredPlan | undefined> {
  if (!known(organizationId, planId)) return undefined;
  const plans = await db.rows<Omit<StoredPlan, "projects">>(sql`
    SELECT ${PLAN} FROM public.documentation_plans d
    WHERE d.organization_id = ${organizationId}::uuid AND d.id = ${planId}::uuid
    ${options.lock === true ? sql`FOR UPDATE` : sql``}`);
  return (await withProjects(db, organizationId, plans))[0];
}

/** The plan a project is in. */
export async function planOfProject(
  db: Queryable,
  organizationId: OrganizationId,
  projectId: string,
): Promise<string | undefined> {
  if (!known(organizationId, projectId)) return undefined;
  const [row] = await db.rows<{ id: string }>(sql`
    SELECT plan_id::text AS id FROM public.documentation_projects
    WHERE organization_id = ${organizationId}::uuid AND id = ${projectId}::uuid`);
  return row?.id;
}

export async function insertDocumentationPlan(
  db: Queryable,
  organizationId: OrganizationId,
  siteId: string,
  id: string,
  plan: PlanFields,
  actor: string,
): Promise<void> {
  await db.execute(sql`
    INSERT INTO public.documentation_plans (organization_id, id, site_id, title, objectives,
      starts_on, ends_on, closed, created_by, changed_by)
    VALUES (${organizationId}::uuid, ${id}::uuid, ${siteId}::uuid, ${plan.title},
      ${plan.objectives}, ${plan.startsOn}::date, ${plan.endsOn}::date, ${plan.closed},
      ${actorId(actor)}::uuid, ${actor}::uuid)`);
}

/** Changes a plan still at `expectedVersion`; false when it moved on. */
export async function updateDocumentationPlan(
  db: Queryable,
  organizationId: OrganizationId,
  id: string,
  expectedVersion: number,
  plan: PlanFields,
  actor: string,
): Promise<boolean> {
  const rows = await db.rows(sql`
    UPDATE public.documentation_plans
    SET title = ${plan.title}, objectives = ${plan.objectives},
        starts_on = ${plan.startsOn}::date, ends_on = ${plan.endsOn}::date,
        closed = ${plan.closed}, version = version + 1, changed_by = ${actorId(actor)}::uuid
    WHERE organization_id = ${organizationId}::uuid AND id = ${id}::uuid
      AND version = ${expectedVersion}::integer
    RETURNING id`);
  return rows.length === 1;
}

export async function insertDocumentationProject(
  db: Queryable,
  organizationId: OrganizationId,
  planId: string,
  id: string,
  project: ProjectFields & { readonly startCount: number },
  actor: string,
): Promise<void> {
  await db.execute(sql`
    INSERT INTO public.documentation_projects (organization_id, id, plan_id, title, procedure,
      note, measure, start_count, target, done_count, owner_id, due_on, state, created_by,
      changed_by)
    VALUES (${organizationId}::uuid, ${id}::uuid, ${planId}::uuid, ${project.title},
      ${project.procedure}, ${project.note}, ${project.measure}, ${project.startCount}::integer,
      ${project.target}::integer, ${project.doneCount}::integer, ${project.ownerId}::uuid,
      ${project.dueOn}::date, ${project.state}, ${actorId(actor)}::uuid, ${actor}::uuid)`);
}

/** Changes a project still at `expectedVersion`; false when it moved on. */
export async function updateDocumentationProject(
  db: Queryable,
  organizationId: OrganizationId,
  id: string,
  expectedVersion: number,
  project: ProjectFields & { readonly startCount: number },
  actor: string,
): Promise<boolean> {
  const rows = await db.rows(sql`
    UPDATE public.documentation_projects
    SET title = ${project.title}, procedure = ${project.procedure}, note = ${project.note},
        measure = ${project.measure}, start_count = ${project.startCount}::integer,
        target = ${project.target}::integer, done_count = ${project.doneCount}::integer,
        owner_id = ${project.ownerId}::uuid, due_on = ${project.dueOn}::date,
        state = ${project.state}, version = version + 1, changed_by = ${actorId(actor)}::uuid
    WHERE organization_id = ${organizationId}::uuid AND id = ${id}::uuid
      AND version = ${expectedVersion}::integer
    RETURNING id`);
  return rows.length === 1;
}

/**
 * How many of a site's objects each procedure has still to reach, and how
 * many objects there are. An object borrowed now, or waiting on an intake,
 * isn't counted as lacking an accession: it isn't the organization's.
 */
export async function countBacklog(
  db: Queryable,
  organizationId: OrganizationId,
  siteId: string,
): Promise<{
  readonly objects: number;
  readonly counts: Readonly<Record<BacklogMeasure, number>>;
}> {
  if (!known(organizationId, siteId)) throw new TypeError("not an ID");
  const org = organizationId;
  const [row] = await db.rows<Record<BacklogMeasure | "objects", string>>(sql`
    WITH o AS (
      SELECT r.organization_id, r.id, r.workflow_state FROM public.records r
      WHERE r.organization_id = ${org}::uuid AND r.site_id = ${siteId}::uuid AND r.kind = 'object')
    SELECT count(*) AS objects,
      count(*) FILTER (WHERE o.workflow_state <> 'published') AS not_published,
      count(*) FILTER (WHERE NOT EXISTS (
        SELECT 1 FROM public.record_identifiers i
        WHERE i.organization_id = o.organization_id AND i.record_id = o.id)) AS no_number,
      count(*) FILTER (WHERE NOT EXISTS (
        SELECT 1 FROM public.storage_moves m
        WHERE m.organization_id = o.organization_id AND m.record_id = o.id)) AS no_place,
      count(*) FILTER (WHERE NOT EXISTS (
          SELECT 1 FROM public.accession_records a
          WHERE a.organization_id = o.organization_id AND a.record_id = o.id)
        AND NOT EXISTS (
          SELECT 1 FROM public.loan_records lr
          JOIN public.loans l ON l.organization_id = lr.organization_id AND l.id = lr.loan_id
          WHERE lr.organization_id = o.organization_id AND lr.record_id = o.id
            AND l.direction = 'in' AND l.definition ->> 'status' = 'agreed')
        AND NOT EXISTS (
          SELECT 1 FROM public.intake_records ir
          JOIN public.intakes n ON n.organization_id = ir.organization_id AND n.id = ir.intake_id
          WHERE ir.organization_id = o.organization_id AND ir.record_id = o.id
            AND ir.role = 'object' AND n.definition ->> 'status' = 'open')) AS no_accession,
      count(*) FILTER (WHERE NOT EXISTS (
        SELECT 1 FROM public.condition_checks c
        WHERE c.organization_id = o.organization_id AND c.record_id = o.id)) AS never_checked,
      count(*) FILTER (WHERE NOT EXISTS (
        SELECT 1 FROM public.records d
        WHERE d.organization_id = o.organization_id AND d.represents_id = o.id)) AS no_picture,
      count(*) FILTER (WHERE NOT EXISTS (
        SELECT 1 FROM public.inventory_entries e
        JOIN public.inventories v ON v.organization_id = e.organization_id AND v.id = e.inventory_id
        WHERE e.organization_id = o.organization_id AND e.record_id = o.id
          AND v.state = 'finished')) AS never_inventoried,
      count(*) FILTER (WHERE NOT EXISTS (
        SELECT 1 FROM public.collection_review_results q
        WHERE q.organization_id = o.organization_id AND q.record_id = o.id)) AS never_reviewed
    FROM o`);
  const n = (key: BacklogMeasure | "objects") => Number(row?.[key] ?? 0);
  return Object.freeze({
    objects: n("objects"),
    counts: Object.freeze({
      no_accession: n("no_accession"),
      no_place: n("no_place"),
      never_inventoried: n("never_inventoried"),
      no_number: n("no_number"),
      not_published: n("not_published"),
      never_checked: n("never_checked"),
      no_picture: n("no_picture"),
      never_reviewed: n("never_reviewed"),
    }),
  });
}

/** Each record's latest result in a review (its results before it are kept, not counted). */
const LATEST = sql`
  SELECT DISTINCT ON (q.organization_id, q.review_id, q.record_id) q.*
  FROM public.collection_review_results q`;

const REVIEW = sql`v.id::text AS id, v.site_id::text AS "siteId", v.title, v.method, v.criteria,
  to_char(v.starts_on, 'YYYY-MM-DD') AS "startsOn", v.recommendations,
  to_char(v.finished_on, 'YYYY-MM-DD') AS "finishedOn", v.version,
  coalesce(n.keep, 0)::integer AS keep, coalesce(n.conserve, 0)::integer AS conserve,
  coalesce(n.deaccession, 0)::integer AS deaccession`;
const REVIEW_COUNTS = sql`LEFT JOIN LATERAL (
    SELECT count(*) FILTER (WHERE x.recommendation = 'keep') AS keep,
      count(*) FILTER (WHERE x.recommendation = 'conserve') AS conserve,
      count(*) FILTER (WHERE x.recommendation = 'deaccession') AS deaccession
    FROM (${LATEST} WHERE q.organization_id = v.organization_id AND q.review_id = v.id
          ORDER BY q.organization_id, q.review_id, q.record_id, q.recorded_at DESC, q.id) x
  ) n ON true`;

/** A site's reviews, those not finished first, then the newest. */
export async function listCollectionReviews(
  db: Queryable,
  organizationId: OrganizationId,
  siteId: string,
): Promise<readonly StoredReview[]> {
  if (!known(organizationId, siteId)) return Object.freeze([]);
  return Object.freeze(
    await db.rows<StoredReview>(sql`
      SELECT ${REVIEW} FROM public.collection_reviews v ${REVIEW_COUNTS}
      WHERE v.organization_id = ${organizationId}::uuid AND v.site_id = ${siteId}::uuid
      ORDER BY v.finished_on DESC NULLS FIRST, v.starts_on DESC, v.id
      LIMIT ${MAX_DOCUMENTATION_LISTED}::integer`),
  );
}

export async function readCollectionReview(
  db: Queryable,
  organizationId: OrganizationId,
  reviewId: string,
  options: { readonly lock?: boolean } = {},
): Promise<StoredReview | undefined> {
  if (!known(organizationId, reviewId)) return undefined;
  const [row] = await db.rows<StoredReview>(sql`
    SELECT ${REVIEW} FROM public.collection_reviews v ${REVIEW_COUNTS}
    WHERE v.organization_id = ${organizationId}::uuid AND v.id = ${reviewId}::uuid
    ${options.lock === true ? sql`FOR UPDATE OF v` : sql``}`);
  return row;
}

export async function insertCollectionReview(
  db: Queryable,
  organizationId: OrganizationId,
  siteId: string,
  id: string,
  review: ReviewFields,
  actor: string,
): Promise<void> {
  await db.execute(sql`
    INSERT INTO public.collection_reviews (organization_id, id, site_id, title, method, criteria,
      starts_on, recommendations, created_by, changed_by)
    VALUES (${organizationId}::uuid, ${id}::uuid, ${siteId}::uuid, ${review.title},
      ${review.method}, ${JSON.stringify(review.criteria)}::jsonb, ${review.startsOn}::date,
      ${review.recommendations}, ${actorId(actor)}::uuid, ${actor}::uuid)`);
}

/** Changes, or finishes (`finishedOn`), a review still at `expectedVersion`. */
export async function updateCollectionReview(
  db: Queryable,
  organizationId: OrganizationId,
  id: string,
  expectedVersion: number,
  review: ReviewFields & { readonly finishedOn: string | null },
  actor: string,
): Promise<boolean> {
  const rows = await db.rows(sql`
    UPDATE public.collection_reviews
    SET title = ${review.title}, method = ${review.method},
        criteria = ${JSON.stringify(review.criteria)}::jsonb, starts_on = ${review.startsOn}::date,
        recommendations = ${review.recommendations}, finished_on = ${review.finishedOn}::date,
        version = version + 1, changed_by = ${actorId(actor)}::uuid
    WHERE organization_id = ${organizationId}::uuid AND id = ${id}::uuid
      AND version = ${expectedVersion}::integer
    RETURNING id`);
  return rows.length === 1;
}

/** Records one record's result (insert only; the latest counts). */
export async function insertReviewResult(
  db: Queryable,
  organizationId: OrganizationId,
  reviewId: string,
  id: string,
  result: ReviewResultFields,
  actor: string,
): Promise<void> {
  await db.execute(sql`
    INSERT INTO public.collection_review_results (organization_id, id, review_id, record_id,
      scores, recommendation, note, reviewed_on, recorded_by)
    VALUES (${organizationId}::uuid, ${id}::uuid, ${reviewId}::uuid, ${result.recordId}::uuid,
      ${[...result.scores]}::integer[], ${result.recommendation}, ${result.note},
      ${result.reviewedOn}::date, ${actorId(actor)}::uuid)`);
}

/** Each record's latest result, by title. */
export async function readReviewResults(
  db: Queryable,
  organizationId: OrganizationId,
  reviewId: string,
): Promise<readonly StoredReviewResult[]> {
  if (!known(organizationId, reviewId)) return Object.freeze([]);
  return Object.freeze(
    await db.rows<StoredReviewResult>(sql`
      SELECT x.id::text AS id, x.record_id::text AS "recordId", r.title, x.scores,
        x.recommendation, x.note, to_char(x.reviewed_on, 'YYYY-MM-DD') AS "reviewedOn",
        u.display_name AS "recordedBy",
        to_char(x.recorded_at AT TIME ZONE 'UTC', ${ISO}) AS "recordedAt"
      FROM (${LATEST} WHERE q.organization_id = ${organizationId}::uuid
              AND q.review_id = ${reviewId}::uuid
            ORDER BY q.organization_id, q.review_id, q.record_id, q.recorded_at DESC, q.id) x
      JOIN public.users u ON u.id = x.recorded_by
      LEFT JOIN public.records r ON r.organization_id = x.organization_id AND r.id = x.record_id
      ORDER BY lower(coalesce(r.title, '')), x.record_id
      LIMIT ${MAX_REVIEW_RESULTS}::integer`),
  );
}

const AUDIT = sql`a.id::text AS id, a.site_id::text AS "siteId", a.title, a.area, a.scope,
  a.sample, a.sampled_from AS "sampledFrom", a.findings,
  to_char(a.finished_on, 'YYYY-MM-DD') AS "finishedOn", s.display_name AS "startedBy", a.version,
  n.pending::integer AS pending, n.fine::integer AS "right",
  n.discrepancies::integer AS discrepancies, n.open::integer AS open`;
const AUDIT_FROM = sql`FROM public.collection_audits a
  JOIN public.users s ON s.id = a.created_by
  CROSS JOIN LATERAL (
    SELECT count(*) FILTER (WHERE c.outcome = 'pending') AS pending,
      count(*) FILTER (WHERE c.outcome = 'right') AS fine,
      count(*) FILTER (WHERE c.outcome = 'discrepancy') AS discrepancies,
      count(*) FILTER (WHERE c.outcome = 'discrepancy' AND c.fixed_on IS NULL) AS open
    FROM public.collection_audit_checks c
    WHERE c.organization_id = a.organization_id AND c.audit_id = a.id) n`;

/** A site's audits: those not finished, then those with something still to fix, then the newest. */
export async function listCollectionAudits(
  db: Queryable,
  organizationId: OrganizationId,
  siteId: string,
): Promise<readonly StoredAudit[]> {
  if (!known(organizationId, siteId)) return Object.freeze([]);
  return Object.freeze(
    await db.rows<StoredAudit>(sql`
      SELECT ${AUDIT} ${AUDIT_FROM}
      WHERE a.organization_id = ${organizationId}::uuid AND a.site_id = ${siteId}::uuid
      ORDER BY a.finished_on IS NOT NULL, n.open = 0, a.created_at DESC, a.id
      LIMIT ${MAX_DOCUMENTATION_LISTED}::integer`),
  );
}

export async function readCollectionAudit(
  db: Queryable,
  organizationId: OrganizationId,
  auditId: string,
  options: { readonly lock?: boolean } = {},
): Promise<StoredAudit | undefined> {
  if (!known(organizationId, auditId)) return undefined;
  const [row] = await db.rows<StoredAudit>(sql`
    SELECT ${AUDIT} ${AUDIT_FROM}
    WHERE a.organization_id = ${organizationId}::uuid AND a.id = ${auditId}::uuid
    ${options.lock === true ? sql`FOR UPDATE OF a` : sql``}`);
  return row;
}

/** An audit's sample, in the order it was drawn. */
export async function readAuditChecks(
  db: Queryable,
  organizationId: OrganizationId,
  auditId: string,
): Promise<readonly StoredAuditCheck[]> {
  if (!known(organizationId, auditId)) return Object.freeze([]);
  return Object.freeze(
    await db.rows<StoredAuditCheck>(sql`
      SELECT c.record_id::text AS "recordId", r.title, c.outcome, c.finding,
        k.display_name AS "checkedBy",
        to_char(c.checked_at AT TIME ZONE 'UTC', ${ISO}) AS "checkedAt",
        c.fix, to_char(c.fixed_on, 'YYYY-MM-DD') AS "fixedOn", f.display_name AS "fixedBy"
      FROM public.collection_audit_checks c
      LEFT JOIN public.records r ON r.organization_id = c.organization_id AND r.id = c.record_id
      LEFT JOIN public.users k ON k.id = c.checked_by
      LEFT JOIN public.users f ON f.id = c.fixed_by
      WHERE c.organization_id = ${organizationId}::uuid AND c.audit_id = ${auditId}::uuid
      ORDER BY c.position, c.record_id`),
  );
}

/** The site's objects and units that have the work an audit checks, `only` those named when given. */
function auditable(
  organizationId: OrganizationId,
  siteId: string,
  area: AuditArea,
  only: readonly string[] | undefined,
) {
  const has = {
    catalog: sql`true`,
    location: sql`EXISTS (SELECT 1 FROM public.storage_moves w
      WHERE w.organization_id = r.organization_id AND w.record_id = r.id)`,
    accession: sql`EXISTS (SELECT 1 FROM public.accession_records w
      WHERE w.organization_id = r.organization_id AND w.record_id = r.id)`,
    condition: sql`EXISTS (SELECT 1 FROM public.condition_checks w
      WHERE w.organization_id = r.organization_id AND w.record_id = r.id)`,
  }[area];
  return sql`FROM public.records r
    WHERE r.organization_id = ${organizationId}::uuid AND r.site_id = ${siteId}::uuid
      AND r.kind IN ('object', 'archival_unit') AND ${has}
      AND (${only === undefined}::boolean OR r.id = ANY (${[...(only ?? [])]}::uuid[]))`;
}

/** Up to `size` records drawn at random from those that can be audited, and how many there were. */
export async function drawAuditSample(
  db: Queryable,
  organizationId: OrganizationId,
  siteId: string,
  area: AuditArea,
  size: number,
  only?: readonly string[],
): Promise<{ readonly from: number; readonly recordIds: readonly string[] }> {
  const from = auditable(organizationId, siteId, area, only);
  const [count] = await db.rows<{ n: string }>(sql`SELECT count(*) AS n ${from}`);
  const rows = await db.rows<{ id: string }>(sql`
    SELECT r.id::text AS id ${from} ORDER BY random() LIMIT ${size}::integer`);
  return Object.freeze({
    from: Number(count?.n ?? 0),
    recordIds: Object.freeze(rows.map((r) => r.id)),
  });
}

export async function insertCollectionAudit(
  db: Queryable,
  organizationId: OrganizationId,
  siteId: string,
  id: string,
  audit: AuditFields & {
    readonly sample: "random" | "chosen";
    readonly sampledFrom: number | null;
  },
  recordIds: readonly string[],
  actor: string,
): Promise<void> {
  await db.execute(sql`
    INSERT INTO public.collection_audits (organization_id, id, site_id, title, area, scope,
      sample, sampled_from, created_by, changed_by)
    VALUES (${organizationId}::uuid, ${id}::uuid, ${siteId}::uuid, ${audit.title}, ${audit.area},
      ${audit.scope}, ${audit.sample}, ${audit.sampledFrom}::integer, ${actorId(actor)}::uuid,
      ${actor}::uuid)`);
  await db.execute(sql`
    INSERT INTO public.collection_audit_checks (organization_id, audit_id, record_id, position)
    SELECT ${organizationId}::uuid, ${id}::uuid, s.id, s.position::integer
    FROM unnest(${[...recordIds]}::uuid[]) WITH ORDINALITY AS s(id, position)`);
}

/** Finishes an audit still at `expectedVersion`, with what was found overall. */
export async function finishCollectionAudit(
  db: Queryable,
  organizationId: OrganizationId,
  id: string,
  expectedVersion: number,
  findings: string,
  finishedOn: string,
  actor: string,
): Promise<boolean> {
  const rows = await db.rows(sql`
    UPDATE public.collection_audits
    SET findings = ${findings}, finished_on = ${finishedOn}::date, version = version + 1,
        changed_by = ${actorId(actor)}::uuid
    WHERE organization_id = ${organizationId}::uuid AND id = ${id}::uuid
      AND version = ${expectedVersion}::integer
    RETURNING id`);
  return rows.length === 1;
}

/**
 * Who did the work an audit of `area` checks on a record: everyone who saved
 * its catalog entry; who recorded its latest move; who made or changed an
 * accession naming it; who recorded its latest condition check.
 */
export async function auditedWorkBy(
  db: Queryable,
  organizationId: OrganizationId,
  recordId: string,
  area: AuditArea,
): Promise<readonly string[]> {
  if (!known(organizationId, recordId)) return Object.freeze([]);
  const org = organizationId;
  const from = {
    catalog: sql`SELECT DISTINCT substr(v.actor, 6) AS id FROM public.record_versions v
      WHERE v.organization_id = ${org}::uuid AND v.record_id = ${recordId}::uuid
        AND v.actor LIKE 'user:%'`,
    location: sql`SELECT m.recorded_by::text AS id FROM public.storage_moves m
      WHERE m.organization_id = ${org}::uuid AND m.record_id = ${recordId}::uuid
      ORDER BY m.definition ->> 'movedOn' DESC, m.recorded_at DESC LIMIT 1`,
    accession: sql`SELECT DISTINCT v.saved_by::text AS id
      FROM public.accession_records ar
      JOIN public.accession_versions v
        ON v.organization_id = ar.organization_id AND v.accession_id = ar.accession_id
      WHERE ar.organization_id = ${org}::uuid AND ar.record_id = ${recordId}::uuid`,
    condition: sql`SELECT c.recorded_by::text AS id FROM public.condition_checks c
      WHERE c.organization_id = ${org}::uuid AND c.record_id = ${recordId}::uuid
      ORDER BY c.definition ->> 'checkedOn' DESC, c.recorded_at DESC LIMIT 1`,
  }[area];
  const rows = await db.rows<{ id: string }>(from);
  return Object.freeze(rows.map((r) => r.id));
}

/** Writes what was found on one sampled record of an open audit, or takes it back (`pending`). */
export async function saveAuditCheck(
  db: Queryable,
  organizationId: OrganizationId,
  auditId: string,
  recordId: string,
  check: {
    readonly outcome: StoredAuditCheck["outcome"];
    readonly finding: string;
    readonly doneBy: readonly string[];
  },
  actor: string,
): Promise<void> {
  const pending = check.outcome === "pending";
  await db.execute(sql`
    UPDATE public.collection_audit_checks
    SET outcome = ${check.outcome}, finding = ${check.finding},
        done_by = ${pending ? [] : [...check.doneBy]}::uuid[],
        checked_by = ${pending ? null : actorId(actor)}::uuid,
        checked_at = CASE WHEN ${pending}::boolean THEN NULL ELSE clock_timestamp() END
    WHERE organization_id = ${organizationId}::uuid AND audit_id = ${auditId}::uuid
      AND record_id = ${recordId}::uuid`);
}

/** Marks a discrepancy fixed, once. False when it isn't one, or already is. */
export async function saveAuditFix(
  db: Queryable,
  organizationId: OrganizationId,
  auditId: string,
  recordId: string,
  fix: string,
  fixedOn: string,
  actor: string,
): Promise<boolean> {
  const rows = await db.rows(sql`
    UPDATE public.collection_audit_checks
    SET fix = ${fix}, fixed_on = ${fixedOn}::date, fixed_by = ${actorId(actor)}::uuid
    WHERE organization_id = ${organizationId}::uuid AND audit_id = ${auditId}::uuid
      AND record_id = ${recordId}::uuid AND outcome = 'discrepancy' AND fixed_on IS NULL
    RETURNING record_id`);
  return rows.length === 1;
}

/** Who owns a record that isn't the organization's own. */
export interface OutsideOwner {
  readonly recordId: string;
  readonly from: "loan" | "intake";
  /** The lender's, or the owner's, record. */
  readonly agentId: string | null;
  readonly agentTitle: string | null;
  readonly agentSiteId: string | null;
  /** The name an intake gives without a record. */
  readonly name: string | null;
  /** The sites that decide who may be told the name: the loan's records' own, or the intake's. */
  readonly siteIds: readonly string[];
}

/**
 * Who owns each of `recordIds` when it isn't the organization: the lender of
 * a loan in it is on now (agreed, not gone back, kept or never come), or the
 * owner an open intake names. A record with neither is left out.
 */
export async function outsideOwners(
  db: Queryable,
  organizationId: OrganizationId,
  recordIds: readonly string[],
): Promise<readonly OutsideOwner[]> {
  const ids = [...new Set(recordIds)].filter((i) => isRecordId(i));
  if (!isOrganizationId(organizationId) || ids.length === 0) return Object.freeze([]);
  const rows = await db.rows<OutsideOwner>(sql`
    SELECT DISTINCT ON (o."recordId") o."recordId", o."from", o."agentId",
      g.title AS "agentTitle", g.site_id::text AS "agentSiteId", o.name, o."siteIds"
    FROM (
      SELECT i.value ->> 'recordId' AS "recordId", 'loan' AS "from", l.agent_id::text AS "agentId",
        NULL::text AS name, 1 AS rank, l.definition ->> 'beginOn' AS since,
        ARRAY(SELECT DISTINCT coalesce(x.site_id::text, '') FROM public.loan_records y
              JOIN public.records x ON x.organization_id = y.organization_id AND x.id = y.record_id
              WHERE y.organization_id = l.organization_id AND y.loan_id = l.id) AS "siteIds"
      FROM public.loan_records lr
      JOIN public.loans l ON l.organization_id = lr.organization_id AND l.id = lr.loan_id
      CROSS JOIN LATERAL jsonb_array_elements(l.definition -> 'items') AS i(value)
      WHERE lr.organization_id = ${organizationId}::uuid AND lr.record_id = ANY (${ids}::uuid[])
        AND l.direction = 'in' AND l.definition ->> 'status' = 'agreed'
        AND i.value ->> 'recordId' = lr.record_id::text
        AND NOT i.value ?| ARRAY['departureMoveId', 'notReceived', 'keptByAccessionId']
      UNION ALL
      SELECT ir.record_id::text, 'intake', n.definition -> 'owner' ->> 'recordId',
        n.definition -> 'owner' ->> 'name', 2, n.definition ->> 'enteredOn',
        ARRAY[n.site_id::text]
      FROM public.intake_records ir
      JOIN public.intakes n ON n.organization_id = ir.organization_id AND n.id = ir.intake_id
      WHERE ir.organization_id = ${organizationId}::uuid AND ir.record_id = ANY (${ids}::uuid[])
        AND ir.role = 'object' AND n.definition ->> 'status' = 'open') o
    LEFT JOIN public.records g
      ON g.organization_id = ${organizationId}::uuid AND g.id::text = o."agentId"
    ORDER BY o."recordId", o.rank, o.since DESC`);
  return Object.freeze(rows);
}
