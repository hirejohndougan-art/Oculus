/**
 * Deed of gift templates stored (T-069c, D-145; migration 0203). Reads
 * return stored JSON as it is: the service checks every definition with
 * core (`validateDeedTemplate`) before it saves and again when it reads.
 * Nothing here decides who may do what.
 */
import {
  isOrganizationId,
  isSiteId,
  issue,
  type OrganizationId,
  type SiteId,
  type UserId,
  type Validated,
} from "@oculus/core";
import type { Queryable } from "./client.js";
import { sql } from "./sql.js";

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/;

export type DeedTemplateStatus = "draft" | "approved" | "retired";

/** A template's row. */
export interface StoredDeedTemplate {
  readonly id: string;
  readonly status: DeedTemplateStatus;
  readonly currentVersion: number;
  readonly approvedVersion: number | null;
  readonly copiedFrom: string | null;
  readonly changedAt: string;
  /** The family's first template: its translations share it (T-069f, D-146). */
  readonly familyId: string;
  /** The template's language, fixed for its life. */
  readonly language: string;
}

const STAMP = 'YYYY-MM-DD"T"HH24:MI:SS"Z"';

interface Row {
  id: string;
  status: DeedTemplateStatus;
  current_version: number;
  approved_version: number | null;
  copied_from: string | null;
  changed_at: string;
  family_id: string;
  language: string;
}

function stored(row: Row): StoredDeedTemplate {
  return Object.freeze({
    id: row.id,
    status: row.status,
    currentVersion: row.current_version,
    approvedVersion: row.approved_version,
    copiedFrom: row.copied_from,
    changedAt: row.changed_at,
    familyId: row.family_id,
    language: row.language,
  });
}

/** A template's row with its current version's title, or null if that can't be read. */
export interface ListedDeedTemplate extends StoredDeedTemplate {
  readonly title: string | null;
}

/**
 * The organization's templates, newest change first (at most 500), with
 * their titles: never their wording, which no list shows (S-1785).
 */
export async function listDeedTemplates(
  db: Queryable,
  organizationId: OrganizationId,
): Promise<readonly ListedDeedTemplate[]> {
  if (!isOrganizationId(organizationId)) return [];
  const rows = await db.rows<Row & { title: string | null }>(sql`
    SELECT t.id::text AS id, t.status, t.current_version, t.approved_version, t.copied_from,
           t.family_id::text AS family_id, t.language,
           to_char(t.changed_at AT TIME ZONE 'UTC', ${STAMP}) AS changed_at,
           v.definition ->> 'title' AS title
    FROM public.deed_templates t
    LEFT JOIN public.deed_template_versions v
      ON v.organization_id = t.organization_id AND v.template_id = t.id
         AND v.version = t.current_version
    WHERE t.organization_id = ${organizationId}::uuid
    ORDER BY t.changed_at DESC, t.id LIMIT 500`);
  return Object.freeze(rows.map((row) => Object.freeze({ ...stored(row), title: row.title })));
}

/** One template's row, or `undefined`; `lock` takes it FOR UPDATE. */
export async function readDeedTemplateRow(
  db: Queryable,
  organizationId: OrganizationId,
  id: string,
  options: { readonly lock?: boolean } = {},
): Promise<StoredDeedTemplate | undefined> {
  if (!isOrganizationId(organizationId) || !UUID.test(id)) return undefined;
  const query =
    options.lock === true
      ? sql`SELECT id::text AS id, status, current_version, approved_version, copied_from,
           family_id::text AS family_id, language,
                   to_char(changed_at AT TIME ZONE 'UTC', ${STAMP}) AS changed_at
            FROM public.deed_templates
            WHERE organization_id = ${organizationId}::uuid AND id = ${id}::uuid FOR UPDATE`
      : sql`SELECT id::text AS id, status, current_version, approved_version, copied_from,
           family_id::text AS family_id, language,
                   to_char(changed_at AT TIME ZONE 'UTC', ${STAMP}) AS changed_at
            FROM public.deed_templates
            WHERE organization_id = ${organizationId}::uuid AND id = ${id}::uuid`;
  const [row] = await db.rows<Row>(query);
  return row === undefined ? undefined : stored(row);
}

/** A saved version's definition as stored, or `undefined`. */
export async function readDeedTemplateVersion(
  db: Queryable,
  organizationId: OrganizationId,
  id: string,
  version: number,
): Promise<unknown> {
  if (!isOrganizationId(organizationId) || !UUID.test(id) || !Number.isSafeInteger(version)) {
    return undefined;
  }
  const [row] = await db.rows<{ definition: unknown }>(sql`
    SELECT definition FROM public.deed_template_versions
    WHERE organization_id = ${organizationId}::uuid AND template_id = ${id}::uuid
      AND version = ${version}::integer`);
  return row?.definition;
}

async function event(
  db: Queryable,
  organizationId: OrganizationId,
  id: string,
  action: "created" | "saved" | "approved" | "retired",
  version: number,
  actor: UserId,
): Promise<void> {
  await db.execute(sql`
    INSERT INTO public.deed_template_events (organization_id, template_id, action, version, actor)
    VALUES (${organizationId}::uuid, ${id}::uuid, ${action}, ${version}::integer, ${actor}::uuid)`);
}

/** Makes a draft template at version 1 with `definition` (already checked by core). */
export async function insertDeedTemplate(
  db: Queryable,
  organizationId: OrganizationId,
  input: {
    readonly id: string;
    readonly definition: unknown;
    readonly copiedFrom: string | null;
    readonly actor: UserId;
    /** The definition's language. */
    readonly language: string;
    /** For a translation, the family it joins; otherwise the template starts its own. */
    readonly familyId?: string;
  },
): Promise<void> {
  await db.execute(sql`
    INSERT INTO public.deed_templates
      (organization_id, id, status, current_version, copied_from, created_by, family_id, language)
    VALUES (${organizationId}::uuid, ${input.id}::uuid, 'draft', 1, ${input.copiedFrom},
            ${input.actor}::uuid, ${input.familyId ?? input.id}::uuid, ${input.language})`);
  await db.execute(sql`
    INSERT INTO public.deed_template_versions (organization_id, template_id, version, definition, saved_by)
    VALUES (${organizationId}::uuid, ${input.id}::uuid, 1, ${JSON.stringify(input.definition)}::jsonb,
            ${input.actor}::uuid)`);
  await event(db, organizationId, input.id, "created", 1, input.actor);
}

function conflict(message: string): Validated<never> {
  return {
    ok: false,
    issues: [issue(["options", "expectedVersion"], "version_conflict", message)],
  };
}

/**
 * Saves `definition` (already checked) as the template's next version, if
 * its current version is still `expectedVersion` and it isn't retired.
 * Its status and approved version stay as they were.
 */
export async function saveDeedTemplateVersion(
  db: Queryable,
  organizationId: OrganizationId,
  id: string,
  expectedVersion: number,
  definition: unknown,
  actor: UserId,
): Promise<Validated<{ readonly version: number }>> {
  const [row] = await db.rows<{ version: number }>(sql`
    UPDATE public.deed_templates
    SET current_version = current_version + 1, changed_at = now()
    WHERE organization_id = ${organizationId}::uuid AND id = ${id}::uuid
      AND current_version = ${expectedVersion}::integer AND status <> 'retired'
    RETURNING current_version AS version`);
  if (row === undefined) return conflict("The template was changed meanwhile. Read it again.");
  await db.execute(sql`
    INSERT INTO public.deed_template_versions (organization_id, template_id, version, definition, saved_by)
    VALUES (${organizationId}::uuid, ${id}::uuid, ${row.version}::integer,
            ${JSON.stringify(definition)}::jsonb, ${actor}::uuid)`);
  await event(db, organizationId, id, "saved", row.version, actor);
  return { ok: true, value: Object.freeze({ version: row.version }) };
}

/**
 * Approves the template's current version (it must still be
 * `expectedVersion`), or retires the template; logged either way.
 */
export async function changeDeedTemplateStatus(
  db: Queryable,
  organizationId: OrganizationId,
  id: string,
  expectedVersion: number,
  to: "approved" | "retired",
  actor: UserId,
): Promise<Validated<StoredDeedTemplate>> {
  const [row] =
    to === "approved"
      ? await db.rows<Row>(sql`
          UPDATE public.deed_templates
          SET status = 'approved', approved_version = current_version, changed_at = now()
          WHERE organization_id = ${organizationId}::uuid AND id = ${id}::uuid
            AND current_version = ${expectedVersion}::integer AND status <> 'retired'
          RETURNING id::text AS id, status, current_version, approved_version, copied_from,
           family_id::text AS family_id, language,
                    to_char(changed_at AT TIME ZONE 'UTC', ${STAMP}) AS changed_at`)
      : await db.rows<Row>(sql`
          UPDATE public.deed_templates
          SET status = 'retired', changed_at = now()
          WHERE organization_id = ${organizationId}::uuid AND id = ${id}::uuid
            AND current_version = ${expectedVersion}::integer AND status <> 'retired'
          RETURNING id::text AS id, status, current_version, approved_version, copied_from,
           family_id::text AS family_id, language,
                    to_char(changed_at AT TIME ZONE 'UTC', ${STAMP}) AS changed_at`);
  if (row === undefined) return conflict("The template was changed meanwhile. Read it again.");
  await event(db, organizationId, id, to, row.current_version, actor);
  return { ok: true, value: stored(row) };
}

/** The templates a site offers, by ID. */
export async function readSiteDeedTemplates(
  db: Queryable,
  organizationId: OrganizationId,
  siteId: SiteId,
): Promise<readonly string[]> {
  if (!isOrganizationId(organizationId) || !isSiteId(siteId)) return [];
  const rows = await db.rows<{ id: string }>(sql`
    SELECT template_id::text AS id FROM public.deed_template_sites
    WHERE organization_id = ${organizationId}::uuid AND site_id = ${siteId}::uuid
    ORDER BY template_id`);
  return Object.freeze(rows.map((r) => r.id));
}

/** Replaces the templates a site offers (IDs already checked to be the organization's). */
export async function replaceSiteDeedTemplates(
  db: Queryable,
  organizationId: OrganizationId,
  siteId: SiteId,
  templateIds: readonly string[],
): Promise<void> {
  await db.execute(sql`
    DELETE FROM public.deed_template_sites
    WHERE organization_id = ${organizationId}::uuid AND site_id = ${siteId}::uuid`);
  for (const id of templateIds) {
    await db.execute(sql`
      INSERT INTO public.deed_template_sites (organization_id, site_id, template_id)
      VALUES (${organizationId}::uuid, ${siteId}::uuid, ${id}::uuid)`);
  }
}

/** The templates of a family (a template and its translations), by language. */
export async function listDeedTemplateFamily(
  db: Queryable,
  organizationId: OrganizationId,
  familyId: string,
): Promise<readonly StoredDeedTemplate[]> {
  if (!isOrganizationId(organizationId) || !UUID.test(familyId)) return [];
  const rows = await db.rows<Row>(sql`
    SELECT id::text AS id, status, current_version, approved_version, copied_from,
           family_id::text AS family_id, language,
           to_char(changed_at AT TIME ZONE 'UTC', ${STAMP}) AS changed_at
    FROM public.deed_templates
    WHERE organization_id = ${organizationId}::uuid AND family_id = ${familyId}::uuid
    ORDER BY language`);
  return Object.freeze(rows.map(stored));
}
