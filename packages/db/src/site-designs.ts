/**
 * A site's design drafts and their publishing log (T-084b, D-149; migration
 * 0156). Reads return the stored JSON as it is; the service checks a draft
 * whole (as the live part's own check does) before it writes one, and again
 * before it publishes it.
 *
 * Nothing here decides who may do what: the service does, in the same
 * transaction.
 */
import { randomUUID } from "node:crypto";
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

/** The parts of a site's design a draft can hold (0156's CHECK). */
export const DESIGN_PARTS = Object.freeze([
  "theme",
  "menus",
  "pages",
  "page_templates",
  "header_footer",
] as const);
export type DesignPart = (typeof DESIGN_PARTS)[number];

/** The writer's grants on the draft tables (D-067 allow-list, roles.ts). */
export const SITE_DESIGN_TABLE_PRIVILEGES: Readonly<Record<string, readonly string[]>> =
  Object.freeze({
    // Saved, saved again, and deleted when published or discarded.
    site_design_drafts: Object.freeze(["INSERT", "UPDATE", "DELETE"]),
    // The last version of each deleted draft, kept by 1450's trigger (S-1459a).
    site_design_draft_versions: Object.freeze(["INSERT", "UPDATE"]),
    // The change log: insert only.
    site_design_publications: Object.freeze(["INSERT"]),
  });

/** A stored draft of one part. */
export interface StoredDesignDraft {
  readonly part: DesignPart;
  readonly document: unknown;
  /** The live part's version it started from (0: none yet). */
  readonly basedOn: number;
  /** The draft's own version: pass it as the expected version of the next save. */
  readonly version: number;
  readonly changedBy: UserId;
  readonly changedAt: string;
}

/** The site's drafts, by part; `lock`: FOR UPDATE (publishing and discarding). */
export async function readDesignDrafts(
  db: Queryable,
  organizationId: OrganizationId,
  siteId: SiteId,
  options: { readonly lock?: boolean } = {},
): Promise<readonly StoredDesignDraft[]> {
  if (!isOrganizationId(organizationId) || !isSiteId(siteId)) return [];
  const rows = await db.rows<{
    part: DesignPart;
    document: unknown;
    based_on: number;
    version: number;
    changed_by: UserId;
    changed_at: string;
  }>(
    options.lock === true
      ? sql`
        SELECT part, document, based_on, version, changed_by::text AS changed_by,
               to_char(changed_at AT TIME ZONE 'UTC', 'YYYY-MM-DD"T"HH24:MI:SS.MS"Z"') AS changed_at
        FROM public.site_design_drafts
        WHERE organization_id = ${organizationId}::uuid AND site_id = ${siteId}::uuid
        ORDER BY part FOR UPDATE`
      : sql`
        SELECT part, document, based_on, version, changed_by::text AS changed_by,
               to_char(changed_at AT TIME ZONE 'UTC', 'YYYY-MM-DD"T"HH24:MI:SS.MS"Z"') AS changed_at
        FROM public.site_design_drafts
        WHERE organization_id = ${organizationId}::uuid AND site_id = ${siteId}::uuid
        ORDER BY part`,
  );
  return Object.freeze(
    rows.map((r) =>
      Object.freeze({
        part: r.part,
        document: r.document,
        basedOn: r.based_on,
        version: r.version,
        changedBy: r.changed_by,
        changedAt: r.changed_at,
      }),
    ),
  );
}

/**
 * Saves a part's draft (already checked by the caller): a new one when
 * `expectedVersion` is 0 (starting from the live part's `basedOn`; its
 * version is one no earlier draft of the part had, S-1459a), or the
 * next version of the stored one at `expectedVersion`; `version_conflict`
 * otherwise. Returns the draft's new version.
 */
export async function writeDesignDraft(
  db: Queryable,
  organizationId: OrganizationId,
  siteId: SiteId,
  part: DesignPart,
  draft: { readonly document: object; readonly basedOn: number },
  expectedVersion: number,
  changedBy: UserId,
): Promise<Validated<{ readonly version: number; readonly basedOn: number }>> {
  const json = JSON.stringify(draft.document);
  const [row] =
    expectedVersion === 0
      ? await db.rows<{ version: number; based_on: number }>(sql`
          INSERT INTO public.site_design_drafts
            (organization_id, site_id, part, document, based_on, version, changed_by)
          VALUES (${organizationId}::uuid, ${siteId}::uuid, ${part}, ${json}::jsonb,
                  ${draft.basedOn}, 1, ${changedBy}::uuid)
          ON CONFLICT (organization_id, site_id, part) DO NOTHING
          RETURNING version, based_on`)
      : await db.rows<{ version: number; based_on: number }>(sql`
          UPDATE public.site_design_drafts
          SET document = ${json}::jsonb, version = version + 1, changed_by = ${changedBy}::uuid,
              changed_at = clock_timestamp()
          WHERE organization_id = ${organizationId}::uuid AND site_id = ${siteId}::uuid
            AND part = ${part} AND version = ${expectedVersion}
          RETURNING version, based_on`);
  if (row === undefined) {
    return {
      ok: false,
      issues: [
        issue(
          ["expectedVersion"],
          "version_conflict",
          expectedVersion === 0
            ? "This site has a draft of that already; read it and change that."
            : "The draft was changed by someone else meanwhile. Read it again.",
        ),
      ],
    };
  }
  return { ok: true, value: Object.freeze({ version: row.version, basedOn: row.based_on }) };
}

/** Deletes the site's drafts (all, or `parts`); returns the parts deleted. */
export async function deleteDesignDrafts(
  db: Queryable,
  organizationId: OrganizationId,
  siteId: SiteId,
  parts?: readonly DesignPart[],
): Promise<readonly DesignPart[]> {
  const rows = await db.rows<{ part: DesignPart }>(
    parts === undefined
      ? sql`
        DELETE FROM public.site_design_drafts
        WHERE organization_id = ${organizationId}::uuid AND site_id = ${siteId}::uuid
        RETURNING part`
      : sql`
        DELETE FROM public.site_design_drafts
        WHERE organization_id = ${organizationId}::uuid AND site_id = ${siteId}::uuid
          AND part = ANY (${[...parts]}::text[])
        RETURNING part`,
  );
  return Object.freeze(rows.map((r) => r.part).sort());
}

/** Logs an exhibit published, taken down or its draft thrown away (T-207b, migration 1061). */
export async function insertExhibitPublication(
  db: Queryable,
  event: {
    readonly organizationId: OrganizationId;
    readonly siteId: SiteId;
    readonly actorId: UserId;
    readonly exhibitId: string;
    readonly action: "published" | "unpublished" | "discarded";
  },
): Promise<void> {
  await db.execute(sql`
    INSERT INTO public.site_design_publications
      (organization_id, id, actor_id, site_id, action, parts, exhibit_id)
    VALUES (${event.organizationId}::uuid, ${randomUUID()}::uuid, ${event.actorId}::uuid,
            ${event.siteId}::uuid, ${event.action}, '{exhibit}', ${event.exhibitId}::uuid)`);
}

/** Logs a publishing or a discarding of `parts` (at least one). */
export async function insertDesignPublication(
  db: Queryable,
  event: {
    readonly organizationId: OrganizationId;
    readonly siteId: SiteId;
    readonly actorId: UserId;
    readonly action: "published" | "discarded";
    readonly parts: readonly DesignPart[];
  },
): Promise<void> {
  await db.execute(sql`
    INSERT INTO public.site_design_publications
      (organization_id, id, actor_id, site_id, action, parts)
    VALUES (${event.organizationId}::uuid, ${randomUUID()}::uuid, ${event.actorId}::uuid,
            ${event.siteId}::uuid, ${event.action}, ${[...event.parts]}::text[])`);
}
