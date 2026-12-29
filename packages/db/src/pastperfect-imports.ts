/**
 * PastPerfect imports and what each made (S-554, D-720): the rows of
 * `0821_pastperfect_imports.sql`. Who may read and change them is the
 * service's (pastperfect-imports.ts there). Loaded on demand.
 *
 * STAFF ONLY.
 */
import type { OrganizationId, RecordId, SiteId, UserId } from "@oculus/core";
import type { Queryable } from "./client.js";
import { sql } from "./sql.js";

interface Place {
  readonly organizationId: OrganizationId;
  readonly siteId: SiteId;
}

export interface StoredPastPerfectImport {
  readonly id: string;
  readonly sha256: string;
  readonly startedAt: string;
  readonly undoneAt: string | null;
  readonly madeBy: string;
  /** Things made, and how many of those an undo has undone or had to leave. */
  readonly made: number;
  readonly undone: number;
  readonly left: number;
}

export interface PastPerfectStep {
  readonly key: string;
  readonly thing: string;
  readonly targetId: string | null;
  readonly made: boolean;
  readonly undone: "undone" | "left" | null;
}

interface ImportRow {
  id: string;
  sha256: string;
  started_at: string;
  undone_at: string | null;
  made_by: string;
  made: number;
  undone: number;
  left_here: number;
}

const COLUMNS = sql`i.id::text, i.sha256, i.made_by::text,
  to_char(i.started_at AT TIME ZONE 'UTC', 'YYYY-MM-DD"T"HH24:MI:SS.MS"Z"') AS started_at,
  to_char(i.undone_at AT TIME ZONE 'UTC', 'YYYY-MM-DD"T"HH24:MI:SS.MS"Z"') AS undone_at,
  (SELECT count(*)::integer FROM public.pastperfect_import_steps s
   WHERE s.organization_id = i.organization_id AND s.import_id = i.id AND s.made) AS made,
  (SELECT count(*)::integer FROM public.pastperfect_import_steps s
   WHERE s.organization_id = i.organization_id AND s.import_id = i.id AND s.made
     AND s.undone = 'undone') AS undone,
  (SELECT count(*)::integer FROM public.pastperfect_import_steps s
   WHERE s.organization_id = i.organization_id AND s.import_id = i.id AND s.made
     AND s.undone = 'left') AS left_here`;

const importOf = (row: ImportRow): StoredPastPerfectImport =>
  Object.freeze({
    id: row.id,
    sha256: row.sha256,
    startedAt: row.started_at,
    undoneAt: row.undone_at,
    madeBy: row.made_by,
    made: row.made,
    undone: row.undone,
    left: row.left_here,
  });

/** The site's imports, newest first, at most 50. */
export async function listPastPerfectImports(
  db: Queryable,
  at: Place,
): Promise<readonly StoredPastPerfectImport[]> {
  const rows = await db.rows<ImportRow>(sql`
    SELECT ${COLUMNS} FROM public.pastperfect_imports i
    WHERE i.organization_id = ${at.organizationId}::uuid AND i.site_id = ${at.siteId}::uuid
    ORDER BY i.started_at DESC, i.id LIMIT 50`);
  return Object.freeze(rows.map(importOf));
}

export async function readPastPerfectImport(
  db: Queryable,
  at: Place,
  id: string,
): Promise<StoredPastPerfectImport | undefined> {
  const [row] = await db.rows<ImportRow>(sql`
    SELECT ${COLUMNS} FROM public.pastperfect_imports i
    WHERE i.organization_id = ${at.organizationId}::uuid AND i.site_id = ${at.siteId}::uuid
      AND i.id = ${id}::uuid`);
  return row === undefined ? undefined : importOf(row);
}

/** Begins an import; one already there by that ID stays as it is. */
export async function insertPastPerfectImport(
  db: Queryable,
  at: Place,
  input: { readonly id: string; readonly sha256: string; readonly madeBy: UserId },
): Promise<void> {
  await db.execute(sql`
    INSERT INTO public.pastperfect_imports (organization_id, site_id, id, made_by, sha256)
    VALUES (${at.organizationId}::uuid, ${at.siteId}::uuid, ${input.id}::uuid,
            ${input.madeBy}::uuid, ${input.sha256})
    ON CONFLICT (organization_id, id) DO NOTHING`);
}

/** Says an undo has begun; the day it first did stays. */
export async function markPastPerfectUndone(db: Queryable, at: Place, id: string): Promise<void> {
  await db.execute(sql`
    UPDATE public.pastperfect_imports SET undone_at = coalesce(undone_at, clock_timestamp())
    WHERE organization_id = ${at.organizationId}::uuid AND site_id = ${at.siteId}::uuid
      AND id = ${id}::uuid`);
}

/** Everything an import made or matched, in the order it did. */
export async function readPastPerfectSteps(
  db: Queryable,
  organizationId: OrganizationId,
  importId: string,
): Promise<readonly PastPerfectStep[]> {
  const rows = await db.rows<{
    key: string;
    thing: string;
    target_id: string | null;
    made: boolean;
    undone: "undone" | "left" | null;
  }>(sql`
    SELECT key, thing, target_id::text, made, undone FROM public.pastperfect_import_steps
    WHERE organization_id = ${organizationId}::uuid AND import_id = ${importId}::uuid
    ORDER BY seq`);
  return Object.freeze(
    rows.map((r) =>
      Object.freeze({
        key: r.key,
        thing: r.thing,
        targetId: r.target_id,
        made: r.made,
        undone: r.undone,
      }),
    ),
  );
}

export async function insertPastPerfectStep(
  db: Queryable,
  organizationId: OrganizationId,
  importId: string,
  step: Omit<PastPerfectStep, "undone">,
): Promise<void> {
  await db.execute(sql`
    INSERT INTO public.pastperfect_import_steps
      (organization_id, import_id, key, thing, target_id, made)
    VALUES (${organizationId}::uuid, ${importId}::uuid, ${step.key}, ${step.thing},
            ${step.targetId}::uuid, ${step.made})
    ON CONFLICT (organization_id, import_id, key) DO NOTHING`);
}

export async function setPastPerfectStepUndone(
  db: Queryable,
  organizationId: OrganizationId,
  importId: string,
  key: string,
  undone: "undone" | "left",
): Promise<void> {
  await db.execute(sql`
    UPDATE public.pastperfect_import_steps SET undone = ${undone}
    WHERE organization_id = ${organizationId}::uuid AND import_id = ${importId}::uuid
      AND key = ${key}`);
}

export async function pastPerfectSiteName(db: Queryable, at: Place): Promise<string> {
  const [row] = await db.rows<{ name: string }>(sql`
    SELECT name FROM public.sites
    WHERE organization_id = ${at.organizationId}::uuid AND id = ${at.siteId}::uuid`);
  return row?.name ?? "";
}

/** A person or body already here that a contact may be. */
export interface AgentMatch {
  readonly recordId: RecordId;
  readonly title: string;
  readonly by: "name" | "email";
  /** What was looked for: the name (core's `nameKey`) or the email, in lower case. */
  readonly key: string;
  readonly hasContact: boolean;
}

/**
 * The organization's agents with one of these names (core's `nameKey`: lower
 * case, single spaces, without a full stop or a comma at a word's end, as
 * the names here are read too, S-1821) or saved emails (lower case).
 */
export async function agentsNamed(
  db: Queryable,
  organizationId: OrganizationId,
  names: readonly string[],
  emails: readonly string[],
): Promise<readonly AgentMatch[]> {
  const rows = await db.rows<{
    id: RecordId;
    title: string;
    by: "name" | "email";
    key: string;
    has_contact: boolean;
  }>(sql`
    WITH agents AS (
      SELECT r.id, r.title, d.agent_id IS NOT NULL AS has_contact,
             btrim(regexp_replace(regexp_replace(lower(normalize(r.title, NFC)),
               '[.,]+(?=\\s|$)', '', 'g'), '\\s+', ' ', 'g')) AS name,
             lower(btrim(d.definition ->> 'email')) AS email
      FROM public.records r
      LEFT JOIN public.donor_contacts d
        ON d.organization_id = r.organization_id AND d.agent_id = r.id
      WHERE r.organization_id = ${organizationId}::uuid AND r.kind = 'agent'
    )
    SELECT id::text AS id, title, 'name' AS by, name AS key, has_contact FROM agents
    WHERE name = ANY(${[...names]}::text[])
    UNION ALL
    SELECT id::text, title, 'email', email, has_contact FROM agents
    WHERE email = ANY(${[...emails]}::text[])
    ORDER BY by, key, id`);
  return Object.freeze(
    rows.map((r) =>
      Object.freeze({
        recordId: r.id,
        title: r.title,
        by: r.by,
        key: r.key,
        hasContact: r.has_contact,
      }),
    ),
  );
}
