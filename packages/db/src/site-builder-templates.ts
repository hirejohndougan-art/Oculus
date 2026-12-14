/**
 * The page builder's library (T-131l, D-511; migration 0513): a site's
 * saved sections and pages. Reads return the stored layout as it is; the
 * service checks it with core. Nothing here decides who may do what: the
 * service does.
 */
import { randomUUID } from "node:crypto";
import {
  isOrganizationId,
  isRecordId,
  isSiteId,
  type OrganizationId,
  type PageLayout,
  type SiteId,
  type UserId,
} from "@oculus/core";
import type { Queryable } from "./client.js";
import { sql } from "./sql.js";

/** The writer's grants on 0513's table (D-067 allow-list, roles.ts). */
export const SITE_BUILDER_TEMPLATE_TABLE_PRIVILEGES: Readonly<Record<string, readonly string[]>> =
  Object.freeze({
    // Saved and deleted, never changed.
    site_builder_templates: Object.freeze(["INSERT", "DELETE"]),
  });

export type BuilderTemplateKind = "section" | "page";

/** One saved template with its stored layout (unchecked). */
export interface StoredBuilderTemplate {
  readonly id: string;
  readonly name: string;
  readonly kind: BuilderTemplateKind;
  readonly layout: unknown;
  readonly savedBy: UserId;
  readonly savedAt: string;
}

/** A site's saved templates, newest first. */
export async function listBuilderTemplates(
  db: Queryable,
  organizationId: OrganizationId,
  siteId: SiteId,
): Promise<readonly StoredBuilderTemplate[]> {
  if (!isOrganizationId(organizationId) || !isSiteId(siteId)) return [];
  const rows = await db.rows<{
    id: string;
    name: string;
    kind: BuilderTemplateKind;
    layout: unknown;
    saved_by: UserId;
    saved_at: string;
  }>(sql`
    SELECT id::text AS id, name, kind, layout, saved_by::text AS saved_by,
           to_char(saved_at AT TIME ZONE 'UTC', 'YYYY-MM-DD"T"HH24:MI:SS.MS"Z"') AS saved_at
    FROM public.site_builder_templates
    WHERE organization_id = ${organizationId}::uuid AND site_id = ${siteId}::uuid
    ORDER BY saved_at DESC, id`);
  return Object.freeze(
    rows.map((r) =>
      Object.freeze({
        id: r.id,
        name: r.name,
        kind: r.kind,
        layout: r.layout,
        savedBy: r.saved_by,
        savedAt: r.saved_at,
      }),
    ),
  );
}

/** How many templates a site has. */
export async function countBuilderTemplates(
  db: Queryable,
  organizationId: OrganizationId,
  siteId: SiteId,
): Promise<number> {
  const [row] = await db.rows<{ n: number }>(sql`
    SELECT count(*)::int AS n FROM public.site_builder_templates
    WHERE organization_id = ${organizationId}::uuid AND site_id = ${siteId}::uuid`);
  return row?.n ?? 0;
}

/** Saves a template (its layout already checked); returns its new ID. */
export async function insertBuilderTemplate(
  tx: Queryable,
  template: {
    readonly organizationId: OrganizationId;
    readonly siteId: SiteId;
    readonly name: string;
    readonly kind: BuilderTemplateKind;
    readonly layout: PageLayout;
    readonly savedBy: UserId;
  },
): Promise<string> {
  const id = randomUUID();
  await tx.execute(sql`
    INSERT INTO public.site_builder_templates
      (organization_id, site_id, id, name, kind, layout, saved_by)
    VALUES (${template.organizationId}::uuid, ${template.siteId}::uuid, ${id}::uuid,
            ${template.name}, ${template.kind}, ${JSON.stringify(template.layout)}::jsonb,
            ${template.savedBy}::uuid)`);
  return id;
}

/** Deletes one of a site's templates; false when it isn't there. */
export async function deleteBuilderTemplate(
  tx: Queryable,
  organizationId: OrganizationId,
  siteId: SiteId,
  id: string,
): Promise<boolean> {
  if (!isRecordId(id)) return false;
  const deleted = await tx.execute(sql`
    DELETE FROM public.site_builder_templates
    WHERE organization_id = ${organizationId}::uuid AND site_id = ${siteId}::uuid
      AND id = ${id}::uuid`);
  return deleted === 1;
}
