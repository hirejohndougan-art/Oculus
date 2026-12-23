/**
 * What the operator's JHOVE said of each preservation copy (S-538, D-774;
 * migration 0784): the TIFFs still to be checked, and each verdict, kept
 * here and as a PREMIS `validation` event in the copy's history. Loaded
 * through `@oculus/db/on-demand`, never at start-up. STAFF ONLY.
 */
import { isOrganizationId, type OrganizationId } from "@oculus/core";
import type { Queryable } from "./client.js";
import { sql } from "./sql.js";

export type CopyVerdict = "valid" | "not_valid" | "not_well_formed";

export interface CopyToValidate {
  readonly organizationId: OrganizationId;
  readonly sha256: string;
  readonly bytes: number;
}

/**
 * Preservation TIFFs with no verdict and no wait still standing, at most
 * `limit`, newest first (a new copy, then those made before JHOVE was set
 * up). Never one a virus scan hasn't found clean while scanning is on.
 */
export async function copiesToValidate(
  db: Queryable,
  limit: number,
): Promise<readonly CopyToValidate[]> {
  const rows = await db.rows<{
    organization_id: string;
    sha256: string;
    byte_size: string | number;
  }>(sql`
    SELECT p.organization_id::text AS organization_id, p.sha256, p.byte_size
    FROM public.preservation_copies p
    WHERE p.role = 'preservation' AND p.media_type = 'image/tiff'
      -- Two originals can have the same pixels, so the same copy: once.
      AND p.source_sha256 = (SELECT min(q.source_sha256) FROM public.preservation_copies q
                             WHERE q.organization_id = p.organization_id AND q.sha256 = p.sha256
                               AND q.role = 'preservation')
      AND NOT EXISTS (SELECT 1 FROM public.preservation_copy_validations v
                      WHERE v.organization_id = p.organization_id AND v.sha256 = p.sha256
                        AND (v.verdict <> 'not_checked' OR v.retry_at > clock_timestamp()))
      AND NOT EXISTS (SELECT 1 FROM public.file_scans fs
                      WHERE fs.organization_id = p.organization_id AND fs.sha256 = p.sha256
                        AND NOT (fs.state = 'clean' AND fs.released_at IS NULL))
    ORDER BY p.made_at DESC, p.organization_id, p.sha256
    LIMIT ${Math.max(1, Math.min(200, Math.trunc(limit)))}`);
  return Object.freeze(
    rows.flatMap((r) =>
      isOrganizationId(r.organization_id)
        ? [
            Object.freeze({
              organizationId: r.organization_id,
              sha256: r.sha256,
              bytes: Number(r.byte_size),
            }),
          ]
        : [],
    ),
  );
}

/** Saves a verdict, and says it in the copy's history. In a transaction. */
export async function saveCopyVerdict(
  db: Queryable,
  copy: CopyToValidate,
  found: { readonly verdict: CopyVerdict; readonly validator: string; readonly note: string },
): Promise<void> {
  await db.execute(sql`
    INSERT INTO public.preservation_copy_validations AS v
      (organization_id, sha256, verdict, validator)
    VALUES (${copy.organizationId}::uuid, ${copy.sha256}, ${found.verdict}, ${found.validator})
    ON CONFLICT (organization_id, sha256) DO UPDATE SET
      verdict = EXCLUDED.verdict, validator = EXCLUDED.validator,
      attempts = least(v.attempts + 1, 1000000), checked_at = clock_timestamp(), retry_at = NULL`);
  await db.execute(sql`
    INSERT INTO public.file_preservation_events
      (organization_id, sha256, event_type, outcome, agent, note)
    VALUES (${copy.organizationId}::uuid, ${copy.sha256}, 'validation',
            ${found.verdict === "valid" ? "success" : "failure"}, ${found.validator},
            ${found.note.slice(0, 500)})`);
}

/** Notes that JHOVE gave no verdict: tried again in an hour, doubling to a week. */
export async function noteCopyNotValidated(
  db: Queryable,
  copy: CopyToValidate,
  validator: string,
): Promise<void> {
  await db.execute(sql`
    INSERT INTO public.preservation_copy_validations AS v
      (organization_id, sha256, verdict, validator, retry_at)
    VALUES (${copy.organizationId}::uuid, ${copy.sha256}, 'not_checked', ${validator},
            clock_timestamp() + interval '1 hour')
    ON CONFLICT (organization_id, sha256) DO UPDATE SET
      verdict = 'not_checked', validator = EXCLUDED.validator,
      attempts = least(v.attempts + 1, 1000000), checked_at = clock_timestamp(),
      retry_at = clock_timestamp()
        + least(interval '7 days', interval '1 hour' * power(2, least(v.attempts, 8)))`);
}

/** Drops the verdicts of copies that are gone; returns how many. */
export async function dropGoneCopyVerdicts(db: Queryable): Promise<number> {
  return db.execute(sql`
    DELETE FROM public.preservation_copy_validations v
    WHERE NOT EXISTS (SELECT 1 FROM public.preservation_copies p
                      WHERE p.organization_id = v.organization_id AND p.sha256 = v.sha256)`);
}
