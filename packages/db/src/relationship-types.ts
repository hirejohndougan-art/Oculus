/**
 * Stored relationship types (T-155b1, D-318): the rows of
 * `0320_relationship_types.sql`. Core checks each type and the whole list
 * (`validateRelationshipType`, `indexRelationshipTypes`); who may change
 * them is the service's. These functions only read and write, in the
 * caller's transaction, within one organization.
 */
import { isOrganizationId, type OrganizationId } from "@oculus/core";
import type { Queryable } from "./client.js";
import { sql } from "./sql.js";

/** The writer's privileges (roles.ts): types are made and changed, never deleted. */
export const RELATIONSHIP_TYPE_TABLE_PRIVILEGES: Readonly<Record<string, readonly string[]>> =
  Object.freeze({ relationship_types: ["INSERT", "UPDATE"] });

export interface StoredRelationshipType {
  readonly definition: unknown;
  readonly version: number;
}

/** The organization's types, by key, as stored. */
export async function readRelationshipTypes(
  db: Queryable,
  organizationId: OrganizationId,
  options: {
    /** Keep them as read until the transaction ends (a record save checks links against them). */
    readonly lock?: boolean;
  } = {},
): Promise<readonly StoredRelationshipType[]> {
  if (!isOrganizationId(organizationId)) return [];
  const rows = await db.rows<{ definition: unknown; version: number }>(
    options.lock === true
      ? sql`
          SELECT definition, version FROM public.relationship_types
          WHERE organization_id = ${organizationId}::uuid
          ORDER BY key COLLATE "C"
          FOR SHARE`
      : sql`
          SELECT definition, version FROM public.relationship_types
          WHERE organization_id = ${organizationId}::uuid
          ORDER BY key COLLATE "C"`,
  );
  return Object.freeze(rows.map((r) => Object.freeze({ ...r })));
}

/** Saves one type (a new one when `expectedVersion` is 0); `undefined` on a version conflict. */
export async function saveRelationshipType(
  db: Queryable,
  organizationId: OrganizationId,
  key: string,
  definition: unknown,
  userId: string,
  expectedVersion: number,
): Promise<number | undefined> {
  const rows =
    expectedVersion === 0
      ? await db.rows<{ version: number }>(sql`
          INSERT INTO public.relationship_types (organization_id, key, definition, updated_by)
          VALUES (${organizationId}::uuid, ${key}, ${JSON.stringify(definition)}::jsonb,
                  ${userId}::uuid)
          ON CONFLICT (organization_id, key) DO NOTHING
          RETURNING version`)
      : await db.rows<{ version: number }>(sql`
          UPDATE public.relationship_types
          SET definition = ${JSON.stringify(definition)}::jsonb, version = version + 1,
              updated_by = ${userId}::uuid
          WHERE organization_id = ${organizationId}::uuid AND key = ${key}
            AND version = ${expectedVersion}
          RETURNING version`);
  return rows[0]?.version;
}
