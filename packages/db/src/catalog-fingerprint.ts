/**
 * A fingerprint of everything in `public` that PostgreSQL's catalog holds
 * (S-080, D-190), so setup can tell a migrated, still empty Oculus database
 * from one someone has changed in ways `foreignPublicObjects` can't read out
 * of the migration files: a CHECK constraint or column default of someone
 * else's on an Oculus table (a constraint that calls `pg_notify` with each
 * new row would send out the first system manager's password hash), an added
 * column or index, a dropped constraint, row security switched on, a view
 * with other text, a function with other argument types, a trigger whose
 * condition groups differently.
 *
 * `catalogFingerprint` reads the catalog and gives one SHA-256 per part
 * (`FINGERPRINT_PARTS`). `catalog-fingerprints.ts` holds what each migration
 * leaves, made by `catalog-fingerprint.test.ts` from a real run of the
 * migrations and checked in; `catalogDifferences` compares the two and names
 * the parts that differ. Nothing is read from the migration SQL.
 *
 * What is compared, per part:
 *
 * - `tables`: every table, view, sequence and composite type: its kind,
 *   persistence, row security (on, forced), replica identity, partitioning,
 *   being in another tablespace, storage options (a view's `security_barrier` and `security_invoker`
 *   among them) and parents;
 * - `columns`: every column in order: name, type, NOT NULL, identity,
 *   generated, collation and its default or generation expression;
 * - `constraints`: every constraint of a table or domain, as
 *   `pg_get_constraintdef` writes it (NOT NULL constraints aside: PostgreSQL
 *   18 lists them, earlier versions don't, and `columns` has them);
 * - `indexes`: every index, as `pg_get_indexdef` writes it, and whether it
 *   is valid and ready;
 * - `views`: every view's text;
 * - `functions`: every function: language, kind, arguments with their names,
 *   types and defaults, result, body, `SECURITY DEFINER`, `SET` options,
 *   volatility, strictness, leakproof, parallel safety;
 * - `triggers`: every trigger, as `pg_get_triggerdef` writes it, and whether
 *   it is enabled; and every table with a switched-off internal trigger (a
 *   foreign key that is no longer enforced);
 * - `types`: every enum (labels in order), domain (base type, NOT NULL,
 *   default) and range;
 * - `sequences`: every sequence's type, start, step, limits, cache, cycle
 *   and the column that owns it.
 *
 * Owners and grants aren't part of the fingerprint: role names are each
 * install's own. `otherOwnersAndOpenGrants` checks what needs no names (one
 * owner for everything; nothing granted to PUBLIC); what a named role other
 * than the owner holds is `namedRoleGrants`' (S-102). Not compared at all: comments, statistics
 * targets, storage and compression settings, and a sequence's current value.
 *
 * The texts PostgreSQL writes depend on the session, so the catalog is read
 * in a transaction with a fixed `search_path` (only `pg_catalog`: every name
 * in `public` is written with its schema), time zone, date and interval
 * styles and quoting. They can also change between PostgreSQL versions; CI
 * runs the comparison on every supported version (D-190).
 */
import { createHash } from "node:crypto";
import type { Database, Queryable } from "./client.js";
import { sql, type Sql } from "./sql.js";

/** The parts of a fingerprint, in the order they are reported. */
export const FINGERPRINT_PARTS = [
  "tables",
  "columns",
  "constraints",
  "indexes",
  "views",
  "functions",
  "triggers",
  "types",
  "sequences",
] as const;

export type FingerprintPart = (typeof FINGERPRINT_PARTS)[number];

/** One SHA-256 (hex) per part. */
export type CatalogFingerprint = Readonly<Record<FingerprintPart, string>>;

/** What a migration leaves: its own file's SHA-256 and the catalog's fingerprint after it. */
export type StoredFingerprint = CatalogFingerprint & { readonly file: string };

/** What a person is told for each part that differs. */
const PART_NAMES: Readonly<Record<FingerprintPart, string>> = {
  tables: "tables (kind, row security, options)",
  columns: "columns or their defaults",
  constraints: "constraints",
  indexes: "indexes",
  views: "views",
  functions: "functions",
  triggers: "triggers",
  types: "types",
  sequences: "sequences",
};

const PUB = sql`(SELECT oid FROM pg_catalog.pg_namespace WHERE nspname = 'public')`;

/** One query per part; each row is one line of that part, as JSON text. */
const QUERIES: Readonly<Record<FingerprintPart, Sql>> = {
  tables: sql`
    SELECT jsonb_build_array(
             c.relname, c.relkind, c.relpersistence, c.relrowsecurity, c.relforcerowsecurity,
             c.relreplident, c.relispartition,
             coalesce(pg_catalog.pg_get_partkeydef(c.oid), ''),
             coalesce(pg_catalog.pg_get_expr(c.relpartbound, c.oid), ''),
             coalesce(to_jsonb(c.reloptions), '[]'::jsonb),
             c.reloftype <> 0, c.reltablespace <> 0,
             (SELECT coalesce(jsonb_agg(p.relname ORDER BY i.inhseqno), '[]'::jsonb)
                FROM pg_catalog.pg_inherits i
                JOIN pg_catalog.pg_class p ON p.oid = i.inhparent
               WHERE i.inhrelid = c.oid))::text AS line
      FROM pg_catalog.pg_class c
     WHERE c.relnamespace = ${PUB} AND c.relkind IN ('r', 'p', 'v', 'm', 'f', 'c', 'S')`,
  columns: sql`
    SELECT jsonb_build_array(
             c.relname, a.attnum, a.attname,
             pg_catalog.format_type(a.atttypid, a.atttypmod),
             a.attnotnull, a.attidentity, a.attgenerated,
             CASE WHEN a.attcollation = t.typcollation THEN ''
                  ELSE (SELECT n.nspname || '.' || l.collname
                          FROM pg_catalog.pg_collation l
                          JOIN pg_catalog.pg_namespace n ON n.oid = l.collnamespace
                         WHERE l.oid = a.attcollation) END,
             coalesce(pg_catalog.pg_get_expr(d.adbin, d.adrelid), ''),
             a.attislocal, a.attinhcount)::text AS line
      FROM pg_catalog.pg_attribute a
      JOIN pg_catalog.pg_class c ON c.oid = a.attrelid
      JOIN pg_catalog.pg_type t ON t.oid = a.atttypid
      LEFT JOIN pg_catalog.pg_attrdef d ON d.adrelid = a.attrelid AND d.adnum = a.attnum
     WHERE c.relnamespace = ${PUB} AND c.relkind IN ('r', 'p', 'v', 'm', 'f', 'c')
       AND a.attnum > 0 AND NOT a.attisdropped`,
  constraints: sql`
    SELECT jsonb_build_array(
             coalesce(c.relname, ''), coalesce(t.typname, ''), con.conname, con.contype,
             pg_catalog.pg_get_constraintdef(con.oid), con.conislocal, con.coninhcount)::text AS line
      FROM pg_catalog.pg_constraint con
      LEFT JOIN pg_catalog.pg_class c ON c.oid = con.conrelid
      LEFT JOIN pg_catalog.pg_type t ON t.oid = con.contypid
     WHERE con.connamespace = ${PUB} AND con.contype <> 'n'`,
  indexes: sql`
    SELECT jsonb_build_array(
             t.relname, i.relname, pg_catalog.pg_get_indexdef(x.indexrelid),
             x.indisvalid, x.indisready, x.indislive, x.indisreplident,
             i.reltablespace <> 0)::text AS line
      FROM pg_catalog.pg_index x
      JOIN pg_catalog.pg_class i ON i.oid = x.indexrelid
      JOIN pg_catalog.pg_class t ON t.oid = x.indrelid
     WHERE t.relnamespace = ${PUB} OR i.relnamespace = ${PUB}`,
  views: sql`
    SELECT jsonb_build_array(c.relname, c.relkind, pg_catalog.pg_get_viewdef(c.oid))::text AS line
      FROM pg_catalog.pg_class c
     WHERE c.relnamespace = ${PUB} AND c.relkind IN ('v', 'm')`,
  functions: sql`
    SELECT jsonb_build_array(
             p.proname, l.lanname, p.prokind,
             pg_catalog.pg_get_function_arguments(p.oid),
             coalesce(pg_catalog.pg_get_function_result(p.oid), ''),
             p.prosrc, coalesce(pg_catalog.pg_get_function_sqlbody(p.oid), ''),
             coalesce(p.probin::text, ''),
             p.prosecdef, coalesce(to_jsonb(p.proconfig), '[]'::jsonb),
             p.provolatile, p.proisstrict, p.proleakproof, p.proparallel, p.proretset)::text AS line
      FROM pg_catalog.pg_proc p
      JOIN pg_catalog.pg_language l ON l.oid = p.prolang
     WHERE p.pronamespace = ${PUB}`,
  triggers: sql`
    SELECT jsonb_build_array(
             c.relname, tg.tgname, pg_catalog.pg_get_triggerdef(tg.oid), tg.tgenabled)::text AS line
      FROM pg_catalog.pg_trigger tg
      JOIN pg_catalog.pg_class c ON c.oid = tg.tgrelid
     WHERE c.relnamespace = ${PUB} AND NOT tg.tgisinternal
    UNION ALL
    SELECT DISTINCT jsonb_build_array(c.relname, '', 'internal trigger switched off', '')::text
      FROM pg_catalog.pg_trigger tg
      JOIN pg_catalog.pg_class c ON c.oid = tg.tgrelid
     WHERE c.relnamespace = ${PUB} AND tg.tgisinternal AND tg.tgenabled <> 'O'`,
  types: sql`
    SELECT jsonb_build_array(
             t.typname, t.typtype,
             CASE WHEN t.typtype = 'd'
                  THEN pg_catalog.format_type(t.typbasetype, t.typtypmod) ELSE '' END,
             t.typnotnull, coalesce(t.typdefault, ''),
             (SELECT coalesce(jsonb_agg(e.enumlabel ORDER BY e.enumsortorder), '[]'::jsonb)
                FROM pg_catalog.pg_enum e WHERE e.enumtypid = t.oid),
             coalesce((SELECT pg_catalog.format_type(r.rngsubtype, NULL)
                         FROM pg_catalog.pg_range r WHERE r.rngtypid = t.oid), ''))::text AS line
      FROM pg_catalog.pg_type t
     WHERE t.typnamespace = ${PUB} AND t.typtype IN ('d', 'e', 'r', 'm', 'p')`,
  sequences: sql`
    SELECT jsonb_build_array(
             c.relname, pg_catalog.format_type(s.seqtypid, NULL),
             s.seqstart::text, s.seqincrement::text, s.seqmax::text, s.seqmin::text,
             s.seqcache::text, s.seqcycle,
             (SELECT coalesce(jsonb_agg(jsonb_build_array(o.relname, a.attname, d.deptype)
                                         ORDER BY o.relname, a.attname, d.deptype), '[]'::jsonb)
                FROM pg_catalog.pg_depend d
                JOIN pg_catalog.pg_class o ON o.oid = d.refobjid
                JOIN pg_catalog.pg_attribute a ON a.attrelid = d.refobjid AND a.attnum = d.refobjsubid
               WHERE d.classid = 'pg_catalog.pg_class'::pg_catalog.regclass AND d.objid = c.oid
                 AND d.refclassid = 'pg_catalog.pg_class'::pg_catalog.regclass
                 AND d.deptype IN ('a', 'i')))::text AS line
      FROM pg_catalog.pg_sequence s
      JOIN pg_catalog.pg_class c ON c.oid = s.seqrelid
     WHERE c.relnamespace = ${PUB}`,
};

/**
 * Sets, for the rest of the transaction `tx` is in, what PostgreSQL's
 * written texts depend on (expressions, definitions, types), so they read
 * the same from any session; and `search_path` to `pg_catalog` alone, so no
 * name in a query can resolve to something in `public`.
 */
export async function fixedCatalogSettings(tx: Queryable): Promise<void> {
  await tx.rows(sql`
    SELECT pg_catalog.set_config('search_path', 'pg_catalog', true),
           pg_catalog.set_config('quote_all_identifiers', 'off', true),
           pg_catalog.set_config('TimeZone', 'UTC', true),
           pg_catalog.set_config('DateStyle', 'ISO, YMD', true),
           pg_catalog.set_config('IntervalStyle', 'postgres', true),
           pg_catalog.set_config('extra_float_digits', '1', true),
           pg_catalog.set_config('bytea_output', 'hex', true)`);
}

/**
 * `catalogLines` within a transaction the caller holds (S-102: setup's
 * whole check is one transaction). Changes the transaction's settings
 * (`fixedCatalogSettings`).
 */
export async function catalogLinesIn(tx: Queryable): Promise<Record<FingerprintPart, string[]>> {
  await fixedCatalogSettings(tx);
  const lines = {} as Record<FingerprintPart, string[]>;
  for (const part of FINGERPRINT_PARTS) {
    const rows = await tx.rows<{ line: string }>(QUERIES[part]);
    // Sorted here, by code unit: the server's collation is the install's own.
    lines[part] = rows.map((row) => row.line).sort((a, b) => (a < b ? -1 : a > b ? 1 : 0));
  }
  return lines;
}

/** The lines of each part, sorted: what the hashes are made from (also for a test to show a difference). */
export async function catalogLines(db: Database): Promise<Record<FingerprintPart, string[]>> {
  return db.transaction(catalogLinesIn);
}

/** `catalogFingerprint` within a transaction the caller holds. */
export async function catalogFingerprintIn(tx: Queryable): Promise<CatalogFingerprint> {
  return fingerprintOf(await catalogLinesIn(tx));
}

/** The catalog's fingerprint: what is in `public`, as one hash per part. */
export async function catalogFingerprint(db: Database): Promise<CatalogFingerprint> {
  return fingerprintOf(await catalogLines(db));
}

/**
 * Each part's lines by what they belong to (S-141): a table, view,
 * sequence or composite type by name for every part but these: a domain's
 * constraints by the domain's name, a function by its name (overloads
 * together), a type by its name. One short hash (16 hex digits) per name,
 * over that name's lines in order. Only to say *where* a part differs:
 * whether it does is the part's whole hash.
 */
export type CatalogDetail = Readonly<Record<FingerprintPart, Readonly<Record<string, string>>>>;

/** What a line of a part belongs to: its first non-empty name (a constraint's table, else its domain). */
function ownerOf(line: string): string {
  const parsed: unknown = JSON.parse(line);
  if (!Array.isArray(parsed)) return "";
  const [first, second] = parsed as unknown[];
  if (typeof first === "string" && first !== "") return first;
  return typeof second === "string" ? second : "";
}

/** The per-name hashes of each part's lines (`CatalogDetail`). */
export function catalogDetailOf(
  lines: Readonly<Record<FingerprintPart, readonly string[]>>,
): CatalogDetail {
  const out = {} as Record<FingerprintPart, Record<string, string>>;
  for (const part of FINGERPRINT_PARTS) {
    const byName = new Map<string, string[]>();
    for (const line of lines[part]) {
      const name = ownerOf(line);
      const list = byName.get(name);
      if (list === undefined) byName.set(name, [line]);
      else list.push(line);
    }
    const hashes: Record<string, string> = {};
    for (const name of [...byName.keys()].sort((a, b) => (a < b ? -1 : a > b ? 1 : 0))) {
      hashes[name] = createHash("sha256")
        .update((byName.get(name) ?? []).join("\n"), "utf8")
        .digest("hex")
        .slice(0, 16);
    }
    out[part] = hashes;
  }
  return out;
}

/** The fingerprint and its per-name detail, from one reading of the catalog, in a transaction the caller holds. */
export async function catalogFingerprintAndDetailIn(
  tx: Queryable,
): Promise<{ fingerprint: CatalogFingerprint; detail: CatalogDetail }> {
  const lines = await catalogLinesIn(tx);
  return { fingerprint: fingerprintOf(lines), detail: catalogDetailOf(lines) };
}

function fingerprintOf(lines: Record<FingerprintPart, string[]>): CatalogFingerprint {
  const out = {} as Record<FingerprintPart, string>;
  for (const part of FINGERPRINT_PARTS) {
    out[part] = createHash("sha256").update(lines[part].join("\n"), "utf8").digest("hex");
  }
  return out;
}

/** The most names one difference lists before "and N more". */
export const MAX_NAMED_DIFFERENCES = 3;

/**
 * The parts of `is` that aren't what `expected` says, as a person reads them
 * (`different constraints`); empty when they are the same. Given both
 * sides' detail (S-141: the checked-in detail is the last migration's), each
 * names where: `different constraints (users)`, `different indexes (sites,
 * users and 2 more)`, a name on one side only included.
 */
export function catalogDifferences(
  is: CatalogFingerprint,
  expected: CatalogFingerprint,
  detail?: { readonly is: CatalogDetail; readonly expected: CatalogDetail },
): string[] {
  return FINGERPRINT_PARTS.filter((part) => is[part] !== expected[part]).map((part) => {
    const what = `different ${PART_NAMES[part]}`;
    if (detail === undefined) return what;
    const mine = detail.is[part];
    const theirs = detail.expected[part];
    const names = [...new Set([...Object.keys(mine), ...Object.keys(theirs)])]
      .filter(
        (name) =>
          !Object.hasOwn(mine, name) || !Object.hasOwn(theirs, name) || mine[name] !== theirs[name],
      )
      .sort((a, b) => (a < b ? -1 : a > b ? 1 : 0))
      .map((name) => (name === "" ? "(unnamed)" : name));
    if (names.length === 0) return what;
    const shown = names.slice(0, MAX_NAMED_DIFFERENCES).join(", ");
    const more = names.length - MAX_NAMED_DIFFERENCES;
    return more > 0 ? `${what} (${shown} and ${String(more)} more)` : `${what} (${shown})`;
  });
}

/**
 * The tables in `public`, other than the migrations' own, that already hold
 * a row (`rows in sites`). The migrations put rows nowhere else, so a
 * migrated database with no people yet has none: setup would otherwise adopt
 * settings or sites someone else wrote. Four tables are left out, because
 * Oculus itself writes them with nobody signed in, before setup: the
 * sign-in counters (`sign_in_throttles`: a visitor's wrong guess, keyed by a
 * hash or an address), the file store's binding and its log
 * (`file_store_binding`, `file_store_epochs`: a started server ties the
 * database to its files folder and renews that every hour) and the log of
 * installs and rollbacks (`system_events`: an update installed from the
 * command line). Refusing those would let a visitor, or just starting the
 * server, block setup for good. But the binding and the epochs are written
 * together (a first start writes both in one transaction), so one without
 * the other is refused (S-141): an epoch planted before the first start
 * would stop it writing its own (`firstBinding` writes one only into an
 * empty log), leaving the folder's marker and the database apart, so the
 * purge never runs. Reads one row at most from each table. Call it only on a database whose tables are known to be the
 * migrations' (no rules, no foreign tables).
 */
export async function tablesWithRows(db: Database): Promise<string[]> {
  return db.transaction(tablesWithRowsIn);
}

/** `tablesWithRows` within a transaction the caller holds (S-102). */
export async function tablesWithRowsIn(tx: Queryable): Promise<string[]> {
  // Table names can't be parameters, so the server builds each statement
  // itself (`format('%I')`) and hands back the names through a setting that
  // lasts for this transaction only.
  const found = await (async () => {
    await tx.execute(sql`DO $$
      DECLARE
        t record;
        n integer;
        epochs integer;
        bound integer;
        found text[] := '{}';
      BEGIN
        FOR t IN SELECT c.relname FROM pg_catalog.pg_class c
                  WHERE c.relnamespace = (SELECT oid FROM pg_catalog.pg_namespace
                                           WHERE nspname = 'public')
                    AND c.relkind IN ('r', 'p')
                    AND c.relname NOT IN ('oculus_migrations', 'sign_in_throttles',
                                          'file_store_binding', 'file_store_epochs',
                                          'system_events')
        LOOP
          EXECUTE pg_catalog.format(
            'SELECT pg_catalog.count(*)::int FROM (SELECT 1 FROM public.%I LIMIT 1) one',
            t.relname) INTO n;
          IF n > 0 THEN found := pg_catalog.array_append(found, t.relname::text); END IF;
        END LOOP;
        -- The file store's binding and its first epoch are written together,
        -- in one transaction (S-141): one without the other was put there by
        -- hand, and a planted epoch would stop a first start writing its own.
        IF pg_catalog.to_regclass('public.file_store_epochs') IS NOT NULL
           AND pg_catalog.to_regclass('public.file_store_binding') IS NOT NULL THEN
          EXECUTE 'SELECT pg_catalog.count(*)::int FROM (SELECT 1 FROM public.file_store_epochs LIMIT 1) e'
            INTO epochs;
          EXECUTE 'SELECT pg_catalog.count(*)::int FROM (SELECT 1 FROM public.file_store_binding LIMIT 1) b'
            INTO bound;
          IF epochs > 0 AND bound = 0 THEN
            found := pg_catalog.array_append(found, 'file_store_epochs');
          ELSIF bound > 0 AND epochs = 0 THEN
            found := pg_catalog.array_append(found, 'file_store_binding');
          END IF;
        END IF;
        PERFORM pg_catalog.set_config('oculus.tables_with_rows',
                                      pg_catalog.array_to_json(found)::text, true);
      END $$`);
    const [row] = await tx.rows<{ found: string }>(
      sql`SELECT pg_catalog.current_setting('oculus.tables_with_rows') AS found`,
    );
    return row?.found ?? "[]";
  })();
  const names: unknown = JSON.parse(found);
  if (!Array.isArray(names)) throw new Error("tablesWithRows: unreadable answer.");
  return names
    .map(String)
    .sort((a, b) => (a < b ? -1 : a > b ? 1 : 0))
    .map((name) => `rows in ${name}`);
}

/**
 * What in `public` belongs to another role than the migrations' own table
 * does (`owner of users`), whether that one owner is neither the role
 * asking nor the database's owner (`owner of oculus_migrations`: someone
 * else ran the migrations, and owns every table setup would write to),
 * whether the schema itself is someone else's, and what every role has been let into
 * (`granted to PUBLIC: users`, `PUBLIC may create in public`), and whether
 * the database has settings of its own for every role. The
 * migrations run as one role and grant nothing to PUBLIC on a table, a
 * column or a sequence (roles.ts): a table's owner can read and change it
 * whatever else is checked, and a grant to PUBLIC opens it to every login on
 * the server. Functions and types keep PostgreSQL's default (EXECUTE and
 * USAGE to PUBLIC), which the migrations leave. Grants to named roles are
 * `namedRoleGrants`' (S-102): the writer's and the public reader's are made
 * before setup on the desktop, under names only that install knows.
 *
 * With `hostManagedSchema` (D-222), the schema itself may belong to another
 * role (a shared host's, as on SiteGround): `owner of schema public` isn't
 * reported. Everything in it must still have the one owner, and PUBLIC still
 * may not create there.
 */
export async function otherOwnersAndOpenGrants(
  db: Queryable,
  options: HostManagedSchemaOption = {},
): Promise<string[]> {
  const hostManaged = options.hostManagedSchema === true;
  const rows = await db.rows<{ found: string }>(sql`
    WITH pub AS (SELECT oid FROM pg_catalog.pg_namespace WHERE nspname = 'public'),
         own AS (SELECT c.relowner AS owner FROM pg_catalog.pg_class c
                  WHERE c.relnamespace = (SELECT oid FROM pub) AND c.relname = 'oculus_migrations')
    SELECT 'owner of ' || c.relname AS found
      FROM pg_catalog.pg_class c
     WHERE c.relnamespace = (SELECT oid FROM pub)
       AND c.relowner IS DISTINCT FROM (SELECT owner FROM own)
    UNION ALL
    -- The one owner is the role asking or the database's owner, never a third.
    SELECT 'owner of oculus_migrations'
      FROM own
     WHERE owner NOT IN (
             (SELECT r.oid FROM pg_catalog.pg_roles r WHERE r.rolname = current_user),
             (SELECT d.datdba FROM pg_catalog.pg_database d
               WHERE d.datname = pg_catalog.current_database()))
    UNION ALL
    -- The schema's owner can drop or replace anything in it: PostgreSQL's
    -- own (pg_database_owner, or the first superuser in a database made
    -- before PostgreSQL 15), the database's owner or the role asking.
    SELECT 'owner of schema public'
      FROM pg_catalog.pg_namespace n
     WHERE n.nspname = 'public'
       AND NOT ${hostManaged}::pg_catalog.bool
       AND n.nspowner NOT IN (
             10, 'pg_database_owner'::pg_catalog.regrole,
             (SELECT r.oid FROM pg_catalog.pg_roles r WHERE r.rolname = current_user),
             (SELECT d.datdba FROM pg_catalog.pg_database d
               WHERE d.datname = pg_catalog.current_database()))
    UNION ALL
    SELECT 'owner of function ' || p.proname
      FROM pg_catalog.pg_proc p
     WHERE p.pronamespace = (SELECT oid FROM pub)
       AND p.proowner IS DISTINCT FROM (SELECT owner FROM own)
    UNION ALL
    SELECT 'owner of type ' || t.typname
      FROM pg_catalog.pg_type t
     WHERE t.typnamespace = (SELECT oid FROM pub) AND t.typtype IN ('d', 'e', 'r', 'm')
       AND t.typowner IS DISTINCT FROM (SELECT owner FROM own)
    UNION ALL
    SELECT DISTINCT 'granted to PUBLIC: ' || c.relname
      FROM pg_catalog.pg_class c
     CROSS JOIN LATERAL pg_catalog.aclexplode(c.relacl) a
     WHERE c.relnamespace = (SELECT oid FROM pub) AND a.grantee = 0
    UNION ALL
    SELECT DISTINCT 'granted to PUBLIC: ' || c.relname || '.' || at.attname
      FROM pg_catalog.pg_attribute at
      JOIN pg_catalog.pg_class c ON c.oid = at.attrelid
     CROSS JOIN LATERAL pg_catalog.aclexplode(at.attacl) a
     WHERE c.relnamespace = (SELECT oid FROM pub) AND a.grantee = 0
    UNION ALL
    -- For every role at once (a search path, a role, a replication role):
    -- it would shape every later migration and all the app stores. One
    -- role's own settings in this database are a deployment's to give (S-102).
    SELECT DISTINCT 'settings on the database (ALTER DATABASE SET)'
      FROM pg_catalog.pg_db_role_setting s
     WHERE s.setrole = 0
       AND s.setdatabase = (SELECT d.oid FROM pg_catalog.pg_database d
                             WHERE d.datname = pg_catalog.current_database())
    UNION ALL
    SELECT DISTINCT 'PUBLIC may create in public'
      FROM pg_catalog.pg_namespace n
     CROSS JOIN LATERAL pg_catalog.aclexplode(n.nspacl) a
     WHERE n.nspname = 'public' AND a.grantee = 0 AND a.privilege_type = 'CREATE'`);
  return rows.map((row) => row.found).sort((a, b) => (a < b ? -1 : a > b ? 1 : 0));
}

/**
 * Setup's opt-in for a `public` schema a shared host owns (D-222,
 * `OCULUS_HOST_MANAGED_SCHEMA=on`): the schema's owner and its grants to the
 * host's own roles aren't counted against the database.
 */
export interface HostManagedSchemaOption {
  readonly hostManagedSchema?: boolean;
}

/** The roles setup is told about (S-102, D-205): their grants are expected. */
export interface ExpectedRoles {
  /** The writer (`grantWriterRole`): USAGE on `public`, SELECT on every table, and `writerPrivileges`. */
  readonly writer?: string;
  /** The public sites' reader (`grantPublicReaderRole`): USAGE on `public` and nothing else. */
  readonly reader?: string;
}

/**
 * What a named role other than the one owner holds or can do in this
 * database (S-102, D-205), for setup: `otherOwnersAndOpenGrants` sees only
 * owners and PUBLIC. Found, by role name:
 * - `granted to <role>: <privilege> on <table>`: any privilege on a table,
 *   view or sequence in `public`, except the writer's own (SELECT and
 *   `writerPrivileges` for that table, without the grant option);
 * - `granted to <role>: <privilege> on <table>.<column>`: any column grant;
 * - `granted to <role>: EXECUTE on function <name>` and `… on type <name>`:
 *   the migrations grant no function or type to a named role;
 * - `granted to <role>: <privilege> on schema public`: anything on the
 *   schema but its owner's and the writer's and reader's USAGE; with
 *   `hostManagedSchema` (D-222), USAGE and CREATE without the grant option
 *   are also accepted for the database's owner, the role asking, the
 *   migrations' owner, the writer and the reader (a shared host grants
 *   every linked user both). The writer's CREATE is still refused when it
 *   connects (`checkWriterConnection`, D-067), which names the REVOKE to
 *   ask the host for; any other role holding anything is still found;
 * - `member of the owner: <role>`: a role that can act as the owner
 *   (`SET ROLE`, or inherit its rights), other than the role asking; and
 *   `member of <writer or reader>: <role>`, which holds their rights;
 * - `settings for <role> in this database`: an `ALTER ROLE … IN DATABASE
 *   … SET` other than `allowedSettings` (time limits and the name shown).
 * Roles that don't exist hold nothing. Run in a transaction whose
 * `search_path` is `pg_catalog` (`fixedCatalogSettings`).
 */
export async function namedRoleGrants(
  tx: Queryable,
  roles: ExpectedRoles,
  writerPrivileges: Readonly<Record<string, readonly string[]>>,
  allowedSettings: readonly string[],
  options: HostManagedSchemaOption = {},
): Promise<string[]> {
  const hostManaged = options.hostManagedSchema === true;
  const writerMay = JSON.stringify(
    Object.fromEntries(
      Object.entries(writerPrivileges).map(([table, privileges]) => [
        table,
        ["SELECT", ...privileges],
      ]),
    ),
  );
  const rows = await tx.rows<{ found: string }>(sql`
    WITH pub AS (SELECT oid FROM pg_catalog.pg_namespace WHERE nspname = 'public'),
         own AS (SELECT c.relowner AS owner FROM pg_catalog.pg_class c
                  WHERE c.relnamespace = (SELECT oid FROM pub) AND c.relname = 'oculus_migrations'),
         asking AS (SELECT r.oid FROM pg_catalog.pg_roles r WHERE r.rolname = current_user),
         writer AS (SELECT r.oid FROM pg_catalog.pg_roles r WHERE r.rolname = ${roles.writer ?? null}),
         reader AS (SELECT r.oid FROM pg_catalog.pg_roles r WHERE r.rolname = ${roles.reader ?? null}),
         may AS (SELECT key AS rel, value AS privileges
                   FROM pg_catalog.jsonb_each(${writerMay}::pg_catalog.jsonb))
    SELECT DISTINCT 'granted to ' || pg_catalog.pg_get_userbyid(a.grantee) || ': '
             || a.privilege_type || ' on ' || c.relname AS found
      FROM pg_catalog.pg_class c
     CROSS JOIN LATERAL pg_catalog.aclexplode(c.relacl) a
     WHERE c.relnamespace = (SELECT oid FROM pub)
       AND a.grantee <> 0
       AND a.grantee IS DISTINCT FROM (SELECT owner FROM own)
       AND NOT (COALESCE(a.grantee = (SELECT oid FROM writer), false)
                AND NOT a.is_grantable
                AND (a.privilege_type = 'SELECT'
                     OR EXISTS (SELECT 1 FROM may
                                 WHERE may.rel = c.relname::text
                                   AND may.privileges ? a.privilege_type)))
    UNION ALL
    SELECT DISTINCT 'granted to ' || pg_catalog.pg_get_userbyid(a.grantee) || ': '
             || a.privilege_type || ' on ' || c.relname || '.' || at.attname
      FROM pg_catalog.pg_attribute at
      JOIN pg_catalog.pg_class c ON c.oid = at.attrelid
     CROSS JOIN LATERAL pg_catalog.aclexplode(at.attacl) a
     WHERE c.relnamespace = (SELECT oid FROM pub)
       AND a.grantee <> 0 AND a.grantee IS DISTINCT FROM (SELECT owner FROM own)
    UNION ALL
    SELECT DISTINCT 'granted to ' || pg_catalog.pg_get_userbyid(a.grantee) || ': '
             || a.privilege_type || ' on function ' || p.proname
      FROM pg_catalog.pg_proc p
     CROSS JOIN LATERAL pg_catalog.aclexplode(p.proacl) a
     WHERE p.pronamespace = (SELECT oid FROM pub)
       AND a.grantee <> 0 AND a.grantee IS DISTINCT FROM (SELECT owner FROM own)
    UNION ALL
    SELECT DISTINCT 'granted to ' || pg_catalog.pg_get_userbyid(a.grantee) || ': '
             || a.privilege_type || ' on type ' || t.typname
      FROM pg_catalog.pg_type t
     CROSS JOIN LATERAL pg_catalog.aclexplode(t.typacl) a
     WHERE t.typnamespace = (SELECT oid FROM pub)
       AND a.grantee <> 0 AND a.grantee IS DISTINCT FROM (SELECT owner FROM own)
    UNION ALL
    SELECT DISTINCT 'granted to ' || pg_catalog.pg_get_userbyid(a.grantee) || ': '
             || a.privilege_type || ' on schema public'
      FROM pg_catalog.pg_namespace n
     CROSS JOIN LATERAL pg_catalog.aclexplode(n.nspacl) a
     WHERE n.nspname = 'public'
       AND a.grantee <> 0 AND a.grantee <> n.nspowner
       AND NOT (a.grantee IN (SELECT oid FROM writer UNION ALL SELECT oid FROM reader)
                AND a.privilege_type = 'USAGE' AND NOT a.is_grantable)
       -- A shared host's own layout (D-222): every linked user may use and
       -- create in the schema the host owns.
       AND NOT (${hostManaged}::pg_catalog.bool
                AND a.privilege_type IN ('USAGE', 'CREATE') AND NOT a.is_grantable
                AND a.grantee IN (SELECT oid FROM writer
                                  UNION ALL SELECT oid FROM reader
                                  UNION ALL SELECT oid FROM asking
                                  UNION ALL SELECT owner FROM own
                                  UNION ALL SELECT d.datdba FROM pg_catalog.pg_database d
                                             WHERE d.datname = pg_catalog.current_database()))
    UNION ALL
    SELECT DISTINCT 'member of the owner: ' || pg_catalog.pg_get_userbyid(m.member)
      FROM pg_catalog.pg_auth_members m
     WHERE m.roleid = (SELECT owner FROM own)
       AND m.member IS DISTINCT FROM (SELECT oid FROM asking)
    UNION ALL
    -- A member of the writer or reader holds whatever they hold.
    SELECT DISTINCT 'member of ' || pg_catalog.pg_get_userbyid(m.roleid) || ': '
             || pg_catalog.pg_get_userbyid(m.member)
      FROM pg_catalog.pg_auth_members m
     WHERE m.roleid IN (SELECT oid FROM writer UNION ALL SELECT oid FROM reader)
    UNION ALL
    SELECT DISTINCT 'settings for ' || pg_catalog.pg_get_userbyid(s.setrole) || ' in this database'
      FROM pg_catalog.pg_db_role_setting s
     CROSS JOIN LATERAL pg_catalog.unnest(s.setconfig) AS setting(text)
     WHERE s.setrole <> 0
       AND s.setdatabase = (SELECT d.oid FROM pg_catalog.pg_database d
                             WHERE d.datname = pg_catalog.current_database())
       AND pg_catalog.lower(pg_catalog.split_part(setting.text, '=', 1))
           <> ALL (${[...allowedSettings]}::pg_catalog.text[])`);
  return rows.map((row) => row.found).sort((a, b) => (a < b ? -1 : a > b ? 1 : 0));
}
