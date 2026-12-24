/**
 * A shared host's writer that may CREATE (D-226, amends D-067): SiteGround
 * grants every database user CREATE on the database and on schema `public`
 * and won't take it away, so `checkWriterConnection` would refuse every
 * writer there. `OCULUS_ALLOW_HOST_WRITER_CREATE=on` lets the writer keep
 * exactly those two grants (its own, never PUBLIC's, and on no other
 * schema), with these in their place:
 *
 * - the writer still may own nothing (`owns_object`): anything it creates
 *   stops the site at the next request;
 * - every owner command (`npm run setup`, `db:migrate`, `grant-cli`, the
 *   update's migrations) first refuses if anything in the database belongs
 *   to a role other than the role running it, the database's owner or
 *   `public`'s owner (`foreignOwnedObjects`), checked inside each
 *   migration's own transaction just before the file runs;
 * - migrations run with `search_path` set to `pg_catalog, public`, so a
 *   schema named after the owner (`"$user"`, which the writer could create)
 *   is never searched.
 *
 * What remains: someone holding the writer's access could create an object
 * in `public` in the moment between that check and the migration using it.
 * Oculus's own functions pin `search_path = pg_catalog, pg_temp`, so the
 * running site never looks in `public` for an unqualified name.
 */
import type { Queryable } from "./client.js";
import { sql } from "./sql.js";

/** A shared host owns schema `public` (D-225): setup and restore (S-887) accept it. */
export const HOST_MANAGED_SCHEMA_VARIABLE = "OCULUS_HOST_MANAGED_SCHEMA";

/** `OCULUS_HOST_MANAGED_SCHEMA`'s value: true, false, or undefined when it isn't `on` or `off`. */
export function hostManagedSchemaFrom(
  env: Readonly<Record<string, string | undefined>>,
): boolean | undefined {
  const value = (env[HOST_MANAGED_SCHEMA_VARIABLE] ?? "").trim().toLowerCase();
  if (value === "" || value === "off") return false;
  if (value === "on") return true;
  return undefined;
}

export const HOST_WRITER_CREATE_VARIABLE = "OCULUS_ALLOW_HOST_WRITER_CREATE";

/** The setting's value: true for `on`, false for `off` or unset, undefined otherwise. */
export function hostWriterCreateFrom(
  env: Readonly<Record<string, string | undefined>>,
): boolean | undefined {
  const value = (env[HOST_WRITER_CREATE_VARIABLE] ?? "").trim().toLowerCase();
  if (value === "" || value === "off") return false;
  if (value === "on") return true;
  return undefined;
}

/**
 * Every object in this database owned by a role other than the role asking,
 * the database's owner and `public`'s owner (from `pg_shdepend`, which
 * records every owner but the bootstrap superuser's), as
 * `<type> <identity> (owner <role>)`, sorted. Temporary objects of other
 * sessions are left out: only their own session can see or call them.
 */
export async function foreignOwnedObjects(db: Queryable): Promise<string[]> {
  const rows = await db.rows<{ found: string }>(sql`
    WITH here AS (SELECT oid, datdba FROM pg_catalog.pg_database
                   WHERE datname = pg_catalog.current_database()),
         allowed AS (
           SELECT r.oid FROM pg_catalog.pg_roles r WHERE r.rolname = current_user
           UNION SELECT datdba FROM here
           UNION SELECT n.nspowner FROM pg_catalog.pg_namespace n WHERE n.nspname = 'public'
         ),
         owned AS (
           SELECT d.refobjid AS owner, o.type, o.schema, o.identity
             FROM pg_catalog.pg_shdepend d
            CROSS JOIN LATERAL pg_catalog.pg_identify_object(d.classid, d.objid, d.objsubid) o
            WHERE d.dbid = (SELECT oid FROM here)
              AND d.deptype = 'o'
              AND d.refclassid = 'pg_catalog.pg_authid'::pg_catalog.regclass
              AND d.refobjid NOT IN (SELECT oid FROM allowed)
         )
    SELECT o.type || ' ' || o.identity || ' (owner '
           || pg_catalog.quote_ident(pg_catalog.pg_get_userbyid(o.owner)::pg_catalog.text) || ')' AS found
      FROM owned o
     WHERE COALESCE(o.schema, '') OPERATOR(pg_catalog.!~) '^pg_(toast_)?temp_[0-9]+$'
       AND NOT (o.type = 'schema' AND o.identity OPERATOR(pg_catalog.~) '^pg_(toast_)?temp_[0-9]+$')`);
  return rows.map((row) => row.found).sort((a, b) => (a < b ? -1 : a > b ? 1 : 0));
}

/** The refusal for owner commands when `foreignOwnedObjects` finds anything (D-226). */
export function foreignOwnedRefusal(found: readonly string[]): string {
  const shown = found.slice(0, 10).map((f) => f.replace(/[\p{C}\p{Zl}\p{Zp}]/gu, "?"));
  const more = found.length > 10 ? ` and ${String(found.length - 10)} more` : "";
  return `With ${HOST_WRITER_CREATE_VARIABLE}=on, owner commands refuse a database holding anything owned by another role (the writer may create objects there, and one could run with the owner's rights). Found: ${shown.join(", ")}${more}. Find out who made it before dropping it; if it was the writer, treat the site as compromised.`;
}
