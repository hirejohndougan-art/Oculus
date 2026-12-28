/**
 * Signed deed forms stored (T-067b, D-151; migration 0205). STAFF ONLY:
 * every row holds a donor's personal details and signatures. Nothing here
 * decides who may do what; the service checks every answer with core
 * before it stores it.
 */
import {
  isOrganizationId,
  isSiteId,
  type OrganizationId,
  type SiteId,
  type UserId,
} from "@oculus/core";
import type { Queryable } from "./client.js";
import { sql } from "./sql.js";

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/;
const STAMP = 'YYYY-MM-DD"T"HH24:MI:SS.MS"Z"';

export type DeedSubmissionState = "waiting_review" | "reviewed" | "rejected";

export interface StoredDeedSubmission {
  readonly id: string;
  readonly siteId: string;
  readonly templateId: string;
  readonly templateVersion: number;
  readonly merged: unknown;
  readonly answers: unknown;
  readonly consentText: string;
  readonly signedAt: string;
  readonly clientAddress: string | null;
  readonly userAgent: string | null;
  readonly digest: string;
  readonly state: DeedSubmissionState;
  readonly accessionId: string | null;
  readonly reviewedAt: string | null;
}

interface Row {
  id: string;
  site_id: string;
  template_id: string;
  template_version: number;
  merged: unknown;
  answers: unknown;
  consent_text: string;
  signed_at: string;
  client_address: string | null;
  user_agent: string | null;
  digest: string;
  state: DeedSubmissionState;
  accession_id: string | null;
  reviewed_at: string | null;
}

function stored(row: Row): StoredDeedSubmission {
  return Object.freeze({
    id: row.id,
    siteId: row.site_id,
    templateId: row.template_id,
    templateVersion: row.template_version,
    merged: row.merged,
    answers: row.answers,
    consentText: row.consent_text,
    signedAt: row.signed_at,
    clientAddress: row.client_address,
    userAgent: row.user_agent,
    digest: row.digest,
    state: row.state,
    accessionId: row.accession_id,
    reviewedAt: row.reviewed_at,
  });
}

/** What the form on a site needs about one template, or `undefined` when it isn't offered there approved. */
export interface DeedFormSource {
  readonly templateId: string;
  readonly approvedVersion: number;
  readonly definition: unknown;
  readonly organizationName: string;
  readonly siteName: string;
}

/**
 * The approved version of `templateId` if the site offers it (or another
 * member of its family, D-146) and it is approved and not retired.
 */
export async function readDeedFormSource(
  db: Queryable,
  organizationId: OrganizationId,
  siteId: SiteId,
  templateId: string,
): Promise<DeedFormSource | undefined> {
  if (!isOrganizationId(organizationId) || !isSiteId(siteId) || !UUID.test(templateId)) {
    return undefined;
  }
  const [row] = await db.rows<{
    approved_version: number;
    definition: unknown;
    organization_name: string;
    site_name: string;
  }>(sql`
    SELECT t.approved_version, v.definition, o.name AS organization_name, s.name AS site_name
    FROM public.deed_templates t
    JOIN public.deed_template_versions v
      ON v.organization_id = t.organization_id AND v.template_id = t.id
     AND v.version = t.approved_version
    JOIN public.organizations o ON o.id = t.organization_id
    JOIN public.sites s ON s.organization_id = t.organization_id AND s.id = ${siteId}::uuid
    WHERE t.organization_id = ${organizationId}::uuid AND t.id = ${templateId}::uuid
      AND t.status = 'approved'
      AND EXISTS (
        SELECT 1 FROM public.deed_template_sites o2
        JOIN public.deed_templates member
          ON member.organization_id = o2.organization_id AND member.id = o2.template_id
        WHERE o2.organization_id = t.organization_id AND o2.site_id = ${siteId}::uuid
          AND member.family_id = t.family_id)`);
  if (row === undefined) return undefined;
  return Object.freeze({
    templateId,
    approvedVersion: row.approved_version,
    definition: row.definition,
    organizationName: row.organization_name,
    siteName: row.site_name,
  });
}

/** The approved deed forms the site offers (T-205c), each as its approved version has it. */
export async function listOfferedDeedForms(
  db: Queryable,
  organizationId: OrganizationId,
  siteId: SiteId,
): Promise<readonly DeedFormLanguage[]> {
  if (!isOrganizationId(organizationId) || !isSiteId(siteId)) return [];
  const rows = await db.rows<{ id: string; language: string; definition: unknown }>(sql`
    SELECT t.id::text AS id, t.language, v.definition
    FROM public.deed_template_sites o
    JOIN public.deed_templates t
      ON t.organization_id = o.organization_id AND t.id = o.template_id
    JOIN public.deed_template_versions v
      ON v.organization_id = t.organization_id AND v.template_id = t.id
     AND v.version = t.approved_version
    WHERE o.organization_id = ${organizationId}::uuid AND o.site_id = ${siteId}::uuid
      AND t.status = 'approved'
    ORDER BY t.id`);
  return Object.freeze(
    rows.map((r) =>
      Object.freeze({ templateId: r.id, language: r.language, definition: r.definition }),
    ),
  );
}

/** One language a site's form is offered in: an approved member of the template's family (D-146). */
export interface DeedFormLanguage {
  readonly templateId: string;
  readonly language: string;
  readonly definition: unknown;
}

/**
 * The approved members of `templateId`'s family (itself included) with their
 * approved versions, by language, when the site offers the family; empty
 * otherwise (T-067c2b, D-146).
 */
export async function listDeedFormLanguages(
  db: Queryable,
  organizationId: OrganizationId,
  siteId: SiteId,
  templateId: string,
): Promise<readonly DeedFormLanguage[]> {
  if (!isOrganizationId(organizationId) || !isSiteId(siteId) || !UUID.test(templateId)) {
    return [];
  }
  const rows = await db.rows<{ id: string; language: string; definition: unknown }>(sql`
    SELECT m.id::text AS id, m.language, v.definition
    FROM public.deed_templates t
    JOIN public.deed_templates m
      ON m.organization_id = t.organization_id AND m.family_id = t.family_id
    JOIN public.deed_template_versions v
      ON v.organization_id = m.organization_id AND v.template_id = m.id
     AND v.version = m.approved_version
    WHERE t.organization_id = ${organizationId}::uuid AND t.id = ${templateId}::uuid
      AND m.status = 'approved'
      AND EXISTS (
        SELECT 1 FROM public.deed_template_sites o
        JOIN public.deed_templates offered
          ON offered.organization_id = o.organization_id AND offered.id = o.template_id
        WHERE o.organization_id = t.organization_id AND o.site_id = ${siteId}::uuid
          AND offered.family_id = t.family_id)
    ORDER BY m.language, m.id`);
  return Object.freeze(
    rows.map((r) =>
      Object.freeze({ templateId: r.id, language: r.language, definition: r.definition }),
    ),
  );
}

/** The database's time now, to the millisecond, in UTC (what `signed_at` stores). */
export async function deedSigningTime(db: Queryable): Promise<string> {
  const [row] = await db.rows<{ now: string }>(
    sql`SELECT to_char(now() AT TIME ZONE 'UTC', ${STAMP}) AS now`,
  );
  if (row === undefined) throw new Error("no time");
  return row.now;
}

/** Stores a signed form (already checked), waiting for staff review. */
export async function insertDeedSubmission(
  db: Queryable,
  organizationId: OrganizationId,
  submission: {
    readonly id: string;
    readonly siteId: string;
    readonly templateId: string;
    readonly templateVersion: number;
    readonly merged: unknown;
    readonly answers: unknown;
    readonly consentText: string;
    readonly signedAt: string;
    readonly clientAddress: string | null;
    readonly userAgent: string | null;
    readonly digest: string;
  },
): Promise<void> {
  await db.execute(sql`
    INSERT INTO public.deed_submissions
      (organization_id, id, site_id, template_id, template_version, merged, answers,
       consent_text, signed_at, client_address, user_agent, digest)
    VALUES (${organizationId}::uuid, ${submission.id}::uuid, ${submission.siteId}::uuid,
            ${submission.templateId}::uuid, ${submission.templateVersion}::integer,
            ${JSON.stringify(submission.merged)}::jsonb, ${JSON.stringify(submission.answers)}::jsonb,
            ${submission.consentText}, ${submission.signedAt}::timestamptz,
            ${submission.clientAddress}, ${submission.userAgent}, ${submission.digest})`);
}

const COLUMNS = sql`id::text AS id, site_id::text AS site_id, template_id::text AS template_id,
  template_version, merged, answers, consent_text,
  to_char(signed_at AT TIME ZONE 'UTC', 'YYYY-MM-DD"T"HH24:MI:SS.MS"Z"') AS signed_at,
  client_address, user_agent, digest, state, accession_id::text AS accession_id,
  to_char(reviewed_at AT TIME ZONE 'UTC', 'YYYY-MM-DD"T"HH24:MI:SS"Z"') AS reviewed_at`;

/** A signed form as a list shows it: nothing of its answers or signatures but the donor's name. */
export interface StoredDeedSubmissionSummary {
  readonly id: string;
  readonly siteId: string;
  readonly templateId: string;
  readonly templateVersion: number;
  readonly signedAt: string;
  readonly state: DeedSubmissionState;
  readonly accessionId: string | null;
  readonly donorName: string;
}

/**
 * The organization's submissions, those waiting for review first, then
 * newest first (at most 500). The answers, with every stroke of a drawn
 * signature, stay in the database: a list and the bell read this (S-1743).
 */
export async function listDeedSubmissions(
  db: Queryable,
  organizationId: OrganizationId,
): Promise<readonly StoredDeedSubmissionSummary[]> {
  if (!isOrganizationId(organizationId)) return [];
  const rows = await db.rows<{
    id: string;
    site_id: string;
    template_id: string;
    template_version: number;
    signed_at: string;
    state: DeedSubmissionState;
    accession_id: string | null;
    donor_name: string | null;
  }>(sql`
    SELECT id::text AS id, site_id::text AS site_id, template_id::text AS template_id,
           template_version, to_char(signed_at AT TIME ZONE 'UTC', ${STAMP}) AS signed_at,
           state, accession_id::text AS accession_id, merged ->> 'donor.name' AS donor_name
    FROM public.deed_submissions d
    WHERE organization_id = ${organizationId}::uuid
    ORDER BY (d.state = 'waiting_review') DESC, d.signed_at DESC, d.id LIMIT 500`);
  return Object.freeze(
    rows.map((r) =>
      Object.freeze({
        id: r.id,
        siteId: r.site_id,
        templateId: r.template_id,
        templateVersion: r.template_version,
        signedAt: r.signed_at,
        state: r.state,
        accessionId: r.accession_id,
        donorName: r.donor_name ?? "",
      }),
    ),
  );
}

/** One submission, or `undefined`; `lock` takes it FOR UPDATE. */
export async function readDeedSubmission(
  db: Queryable,
  organizationId: OrganizationId,
  id: string,
  options: { readonly lock?: boolean } = {},
): Promise<StoredDeedSubmission | undefined> {
  if (!isOrganizationId(organizationId) || !UUID.test(id)) return undefined;
  const [row] =
    options.lock === true
      ? await db.rows<Row>(sql`
          SELECT ${COLUMNS} FROM public.deed_submissions
          WHERE organization_id = ${organizationId}::uuid AND id = ${id}::uuid FOR UPDATE`)
      : await db.rows<Row>(sql`
          SELECT ${COLUMNS} FROM public.deed_submissions
          WHERE organization_id = ${organizationId}::uuid AND id = ${id}::uuid`);
  return row === undefined ? undefined : stored(row);
}

/** Records the review of a submission still waiting for one; false if it was reviewed meanwhile. */
export async function reviewDeedSubmissionRow(
  db: Queryable,
  organizationId: OrganizationId,
  id: string,
  review: {
    readonly state: "reviewed" | "rejected";
    readonly accessionId: string | null;
    readonly by: UserId;
  },
): Promise<boolean> {
  const rows = await db.rows<{ one: number }>(sql`
    UPDATE public.deed_submissions
    SET state = ${review.state}, accession_id = ${review.accessionId}::uuid,
        reviewed_by = ${review.by}::uuid, reviewed_at = now()
    WHERE organization_id = ${organizationId}::uuid AND id = ${id}::uuid
      AND state = 'waiting_review'
    RETURNING 1 AS one`);
  return rows.length > 0;
}

/** Whether `accessionId` is one of the organization's accessions. */
export async function accessionOfOrganization(
  db: Queryable,
  organizationId: OrganizationId,
  accessionId: string,
): Promise<boolean> {
  if (!isOrganizationId(organizationId) || !UUID.test(accessionId)) return false;
  const rows = await db.rows<{ one: number }>(sql`
    SELECT 1 AS one FROM public.accessions
    WHERE organization_id = ${organizationId}::uuid AND id = ${accessionId}::uuid`);
  return rows.length > 0;
}
