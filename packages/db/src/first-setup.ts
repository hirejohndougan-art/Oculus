/**
 * First-time setup (T-055): everything a new install needs before
 * anyone can sign in, made in one transaction so Oculus can run on one
 * computer without typing SQL. `setUpFirstInstall` makes:
 *
 * - the install's one bootstrap system admin (the same row
 *   `createFirstSystemAdmin` makes; they set up two-step sign-in at their
 *   first sign-in, as every account does, D-052);
 * - the first organization;
 * - its first site;
 * - a starter template, `item` (STARTER_TEMPLATE), that the system admin
 *   can change or replace later;
 * - the starter template's Dublin Core mapping (T-050e, D-096): each public
 *   field goes out as the DCMI term it names in its `standards`, so records
 *   published with it can be shown on a public site, which needs a stored
 *   mapping (D-096 has no fallback).
 *
 * It refuses with `already_set_up` if the database has any user or any
 * organization, so it can't run twice, and two runs at once can't both
 * succeed: the second waits on `users_one_bootstrap` and rolls back whole.
 * Every input is checked before anything is written, and a failure part way
 * leaves nothing behind.
 */
import {
  DEFAULT_STARTER_THEME_KEY,
  STARTER_THEMES,
  PasswordWorkBusyError,
  checkNewPassword,
  hashPassword,
  isPlainObject,
  newOrganizationId,
  newSiteId,
  newUserId,
  starterTheme,
  normalizeEmail,
  validateDisplayName,
  validateOrganization,
  validateSite,
  isDublinCoreTerm,
  validateDublinCoreMapping,
  validateTemplate,
  OMEKA_DETAIL_FIELDS,
  STARTER_LINK_FIELDS,
  omekaDetailFieldDefinition,
  type DublinCoreEntry,
  type DublinCoreMapping,
  type FieldDefinition,
  type Issue,
  type OrganizationId,
  type SiteId,
  type UserId,
  type Validated,
} from "@oculus/core";
import { contentsOf } from "./backup-catalog.js";
import type { Database, Queryable } from "./client.js";
import { insertOrganization, insertTemplateVersion } from "./catalog.js";
import { writeDublinCoreMapping } from "./dublin-core-mappings.js";
import {
  defaultMigrationsDir,
  MigrationError,
  pendingMigrations,
  readMigrations,
  type MigrationFile,
} from "./migrate.js";
import {
  catalogDifferences,
  catalogFingerprintAndDetailIn,
  fixedCatalogSettings,
  namedRoleGrants,
  otherOwnersAndOpenGrants,
  tablesWithRowsIn,
  type ExpectedRoles,
  type StoredFingerprint,
} from "./catalog-fingerprint.js";
import { CATALOG_DETAIL, CATALOG_DETAIL_MIGRATION } from "./catalog-fingerprint-detail.js";
import { CATALOG_FINGERPRINTS } from "./catalog-fingerprints.js";
import { foreignPublicObjects, madeByMigrations } from "./migration-objects.js";
import {
  UNKNOWN_TIME_ZONE,
  isKnownTimeZone,
  writeOrganizationTimeZone,
} from "./organization-time-zone.js";
import { insertSite } from "./permissions.js";
import { ALLOWED_ROLE_SETTINGS, WRITER_PRIVILEGES } from "./roles.js";
import { inTransaction } from "./sessions.js";
import { sql } from "./sql.js";

/** What `setUpFirstInstall` takes. */
export interface FirstInstall {
  readonly email: string;
  readonly displayName: string;
  readonly password: string;
  readonly organizationName: string;
  readonly siteName: string;
  /** The organization's time zone (D-103); UTC when left out. */
  readonly timeZone?: string;
}

/** What `setUpFirstInstall` made. */
export interface FirstInstallResult {
  readonly userId: UserId;
  readonly organizationId: OrganizationId;
  readonly siteId: SiteId;
  readonly templateKey: string;
}

/**
 * Installs every designed theme (core's twenty starters, Reading Room, the
 * default, first) as Oculus's own install (`installed_by` NULL, the change
 * log's actor `system:oculus`), each unless a theme with its key is already
 * installed (T-110b, D-217; all twenty, D-222). Only on a schema at 0266 or
 * later, where `installed_by` may be NULL.
 */
export async function installStarterThemes(tx: Queryable): Promise<void> {
  const [column] = await tx.rows<{ nullable: boolean }>(sql`
    SELECT NOT a.attnotnull AS nullable FROM pg_catalog.pg_attribute a
    WHERE a.attrelid = pg_catalog.to_regclass('public.themes')
      AND a.attname = 'installed_by' AND NOT a.attisdropped`);
  if (column?.nullable !== true) return;
  const first = starterTheme(DEFAULT_STARTER_THEME_KEY);
  if (first === undefined) throw new Error("No default starter theme in core.");
  const themes = [first, ...STARTER_THEMES.filter((t) => t.key !== first.key)];
  await tx.rows(sql`SELECT pg_catalog.set_config('oculus.actor', 'system:oculus', true)`);
  for (const theme of themes) {
    await tx.execute(sql`
      INSERT INTO public.themes (key, revision, theme, installed_by)
      VALUES (${theme.key}, 1, ${JSON.stringify(theme)}::jsonb, NULL)
      ON CONFLICT (key) DO NOTHING`);
  }
}

/** The starter template's key. */
export const STARTER_TEMPLATE_KEY = "item";

const dc = (element: string) => [
  { standard: "dcterms", element, uri: `http://purl.org/dc/terms/${element}` },
];

/** Visibility is always given: like core, no field is public by default. */
function field(
  key: string,
  label: string,
  kind: FieldDefinition["kind"],
  visibility: FieldDefinition["visibility"],
  extra: Partial<FieldDefinition> = {},
): FieldDefinition {
  return {
    key,
    label,
    kind,
    required: false,
    repeatable: false,
    inherited: false,
    ...extra,
    visibility,
  };
}

/**
 * The starter template's fields: the Dublin Core elements (DCMI Metadata
 * Terms) that suit most objects, photographs and documents, among them
 * those an Omeka S item carries (identifier, type, format, language,
 * publisher, coverage, rights holder, LCSH subject addresses; S-183), links
 * to creator, place and related records (S-371b), and two staff-only fields
 * that never leave the staff catalog.
 */
export const STARTER_TEMPLATE_FIELDS: readonly FieldDefinition[] = Object.freeze([
  field("description", "Description", "long_text", "public", { standards: dc("description") }),
  field("date", "Date", "date", "public", {
    help: "An exact or approximate date, such as 1909, 1909~ or 1900/1910.",
    standards: dc("date"),
  }),
  field("creator", "Creator", "text", "public", { repeatable: true, standards: dc("creator") }),
  field("subject", "Subject", "text", "public", { repeatable: true, standards: dc("subject") }),
  field("rights", "Rights statement", "rights", "public", {
    help: "A rightsstatements.org or Creative Commons address.",
    standards: dc("rights"),
  }),
  // The rest of the Dublin Core details an Omeka item carries (S-183, D-281).
  ...OMEKA_DETAIL_FIELDS.map(omekaDetailFieldDefinition),
  // Links to person, family, organization and place records, and to other
  // items (S-371b, D-371): public only while the linked record is.
  ...STARTER_LINK_FIELDS,
  field("location", "Shelf location", "text", "staff"),
  field("staff_notes", "Staff notes", "long_text", "staff"),
]);

/**
 * The starter template's Dublin Core entries: each public field as the DCMI
 * term its `standards` name (`dcterms`). Staff-only fields never appear.
 */
export const STARTER_DUBLIN_CORE_ENTRIES: readonly DublinCoreEntry[] = Object.freeze(
  STARTER_TEMPLATE_FIELDS.flatMap((f) =>
    f.visibility !== "public"
      ? []
      : (f.standards ?? [])
          .filter((s) => s.standard === "dcterms" && isDublinCoreTerm(s.element))
          .map((s) => Object.freeze({ field: f.key, term: s.element }) as DublinCoreEntry),
  ),
);

function refused<T>(code: string, message: string, path: (string | number)[] = []): Validated<T> {
  return { ok: false, issues: [{ path, code, message }] };
}

const ALREADY_SET_UP =
  "This database is already set up: it has people or organizations. Setup only runs on an empty database.";

/** Reads an own data property, never a getter or an inherited one. */
function own(input: object, key: string): unknown {
  const d = Object.getOwnPropertyDescriptor(input, key);
  return d !== undefined && "value" in d ? (d.value as unknown) : undefined;
}

const KEYS = [
  "email",
  "displayName",
  "password",
  "organizationName",
  "siteName",
  // Optional (T-034g, D-103): left out, the organization starts in UTC.
  "timeZone",
] as const;

/**
 * Database-wide settings Oculus's migrations never make, which would copy or
 * open up everything setup then stores (password hashes, sessions,
 * staff-only fields) or run code during the migrations.
 */
const NEVER_OCULUS = ["default_privileges", "publications", "subscriptions", "event_triggers"];

/**
 * Kinds of object Oculus's migrations never make (S-031): no schema of
 * their own, no extension, language, cast, operator, collation, text search
 * object, foreign server or the like. A database that has Oculus's
 * migration table but no people or organizations yet, and has any of these,
 * isn't treated as an empty Oculus install that setup may finish.
 */
const NOT_FROM_MIGRATIONS = [
  "schemas",
  "extensions",
  "languages",
  "casts",
  "transforms",
  "conversions",
  "collations",
  "operators",
  "operator_classes",
  "operator_families",
  "access_methods",
  "text_search_configurations",
  "text_search_dictionaries",
  "text_search_parsers",
  "text_search_templates",
  "statistics_objects",
  "foreign_data_wrappers",
  "foreign_servers",
  "large_objects",
];

/**
 * The applied migrations' files if they are exactly a first run of this
 * release's files (S-031): every applied name is one of the files, with the
 * same SHA-256, and none is out of order (`pendingMigrations`' own checks).
 */
async function appliedFiles(
  applied: readonly { name: string; sha256: string }[],
  dir: string,
): Promise<MigrationFile[] | undefined> {
  try {
    const files = await readMigrations(dir);
    pendingMigrations(files, applied);
    const names = new Set(applied.map((row) => row.name));
    return files.filter((file) => names.has(file.name));
  } catch (error) {
    if (error instanceof MigrationError) return undefined;
    throw error;
  }
}

/** What a database is before setup, and why it is `"other"`. */
export interface BeforeSetup {
  state: "empty" | "set_up" | "other";
  /**
   * Only for `"other"`: `not_empty` (no Oculus migration table, and not as
   * CREATE DATABASE made it), `not_oculus` (settings Oculus never makes, or
   * tables that predate the migration that makes them), `not_from_migrations`
   * (objects the applied migrations don't account for, S-031 and S-055; a
   * catalog that differs from theirs, or rows already there, S-080) or
   * `migrations_mismatch` (Oculus's migration table, but its names or hashes
   * aren't this release's files).
   */
  reason?: "not_empty" | "not_oculus" | "not_from_migrations" | "migrations_mismatch";
  /**
   * For `not_from_migrations` in `public`: what was found (`trigger users/x`,
   * `different constraints`, `rows in sites`).
   */
  found?: string[];
}

/**
 * One line naming what `checkBeforeSetup` found in `public` that the
 * migrations don't make, for a person at a terminal: the first ten, each
 * with control and formatting characters replaced (the names come from the
 * database, where a quoted name may hold a line break or a terminal escape)
 * and cut to 80 characters. Empty when nothing was found.
 */
export function describeFound(found: readonly string[] = []): string {
  if (found.length === 0) return "";
  const shown = found.slice(0, 10).map((name) => {
    const safe = name.replace(/[\p{C}\p{Zl}\p{Zp}]/gu, "?");
    return safe.length > 80 ? `${safe.slice(0, 80)}…` : safe;
  });
  const more = found.length > 10 ? ` and ${String(found.length - 10)} more` : "";
  return `Not made by Oculus's migrations: ${shown.join(", ")}${more}.`;
}

/**
 * What a database is before setup migrates it: `"empty"`, `"set_up"` (Oculus's,
 * with people or organizations) or `"other"` (anything else). Setup migrates
 * only an `"empty"` one, so it never changes a database it then refuses.
 * `checkBeforeSetup` says why a database is `"other"`.
 */
export async function databaseBeforeSetup(
  db: Database,
  dir: string = defaultMigrationsDir(),
  options: SetupCheckOptions = {},
): Promise<"empty" | "set_up" | "other"> {
  return (await checkBeforeSetup(db, dir, CATALOG_FINGERPRINTS, options)).state;
}

/**
 * `databaseBeforeSetup`'s check, with the reason. Without Oculus's
 * migration table, a database is empty only if it is exactly as CREATE
 * DATABASE made it (`contentsOf`, the check restore uses: any schema,
 * relation, function, type, operator, extension, default privilege,
 * publication, event trigger, large object, setting … counts). With it, a
 * database is not Oculus's if it has default privileges, publications,
 * subscriptions or event triggers, or if `users` or `organizations` exist
 * before the migration that makes them was applied. And it is `"empty"`
 * (setup may migrate it) only if its applied migrations' names and hashes
 * match this release's files (`dir`, the default migrations folder), it has
 * nothing the migrations never make (`NOT_FROM_MIGRATIONS`, S-031), and
 * everything in `public` is something the applied migrations make, as they
 * make it (`foreignPublicObjects`, S-055: no table, function or trigger of
 * someone else's), the catalog's fingerprint is the one the applied files
 * were seen to leave (`fingerprints`, S-080 and D-190: no constraint,
 * default, column, index, row security or view text of someone else's),
 * everything in `public` has the one owner and nothing there is granted to
 * PUBLIC (`otherOwnersAndOpenGrants`), and no table holds a row but the
 * migrations' own and the few Oculus writes before setup (`tablesWithRows`). Those checks don't make a database with people
 * `"other"`: an install may have gained an extension or be behind this
 * release, and migrating it says what is wrong.
 */
export async function checkBeforeSetup(
  db: Database,
  dir: string = defaultMigrationsDir(),
  fingerprints: Readonly<Record<string, StoredFingerprint>> = CATALOG_FINGERPRINTS,
  options: SetupCheckOptions = {},
): Promise<BeforeSetup> {
  // One snapshot for the whole check (S-102): nothing another session
  // commits meanwhile can make one part see a database the others don't.
  // Read only: whatever the check runs can't write.
  return db.transaction(async (tx) => {
    await tx.execute(sql`SET TRANSACTION ISOLATION LEVEL REPEATABLE READ, READ ONLY`);
    await checkSettings(tx);
    return checkBeforeSetupIn(tx, dir, fingerprints, options);
  });
}

/** What `checkBeforeSetup` is told besides the database (S-102, D-205). */
export interface SetupCheckOptions {
  /**
   * The roles granted their rights before setup: on the desktop, the
   * writer and the public reader `npm run desktop:database` made; for
   * `npm run setup`, those named in `OCULUS_WRITER_ROLE` and
   * `OCULUS_PUBLIC_READER_ROLE` when `npm run db:grant` ran first. Any
   * other role holding anything, or these holding more than their grants,
   * makes the database `"other"`.
   */
  readonly roles?: ExpectedRoles;
  /**
   * A `public` schema a shared host owns and grants to its own roles
   * (D-225, `OCULUS_HOST_MANAGED_SCHEMA=on`; SiteGround): its owner, comment
   * and grants to the database's owner, the role asking, the writer and the
   * reader aren't counted. Everything Oculus makes must still have the one
   * owner, nothing may be granted to PUBLIC, and PUBLIC may not create in
   * `public`. Off by default.
   */
  readonly hostManagedSchema?: boolean;
}

/** The longest a check waits for a lock before failing (S-102). */
export const SETUP_LOCK_TIMEOUT = "5s";

/** The check's own settings, for the rest of its transaction. */
async function checkSettings(tx: Queryable): Promise<void> {
  await fixedCatalogSettings(tx);
  await tx.rows(sql`SELECT pg_catalog.set_config('lock_timeout', ${SETUP_LOCK_TIMEOUT}, true)`);
}

/**
 * The tables read by name before anything else is known about them
 * (S-102): each must be a plain table (not a view, whose query runs as it
 * is read, nor a foreign or partitioned table) with no row security (a
 * policy runs as whoever reads), so reading it runs nothing of anyone's as
 * the role asking. A rule on a plain table can't act on a read; any other
 * rule is found later (`foreignPublicObjects`).
 */
const READ_FIRST = ["oculus_migrations", "users", "organizations"];

/** `checkBeforeSetup`'s check in a transaction the caller holds, with `checkSettings` applied. */
async function checkBeforeSetupIn(
  tx: Queryable,
  dir: string,
  fingerprints: Readonly<Record<string, StoredFingerprint>>,
  options: SetupCheckOptions,
): Promise<BeforeSetup> {
  const hostManaged = { hostManagedSchema: options.hostManagedSchema === true };
  const contents = await contentsOf(tx, hostManaged);
  const present = await tx.rows<{ name: string; plain: boolean }>(sql`
    SELECT c.relname::text AS name,
           c.relkind = 'r' AND NOT c.relrowsecurity AND NOT c.relforcerowsecurity AS plain
      FROM pg_catalog.pg_class c
     WHERE c.relnamespace = (SELECT oid FROM pg_catalog.pg_namespace WHERE nspname = 'public')
       AND c.relname = ANY (${READ_FIRST}::pg_catalog.text[])`);
  const has = (name: string): boolean => present.some((r) => r.name === name);
  const notPlain = present.filter((r) => !r.plain).map((r) => `${r.name} is not a plain table`);
  if (!has("oculus_migrations")) {
    return Object.keys(contents).length === 0
      ? { state: "empty" }
      : { state: "other", reason: "not_empty" };
  }
  if (notPlain.length > 0) {
    return { state: "other", reason: "not_from_migrations", found: notPlain.sort() };
  }
  if (NEVER_OCULUS.some((kind) => (contents[kind] ?? 0) > 0)) {
    return { state: "other", reason: "not_oculus" };
  }
  const rows = await tx.rows<{ name: string; sha256: string | null }>(sql`
    SELECT name, pg_catalog.to_jsonb(m) ->> 'sha256' AS sha256 FROM public.oculus_migrations m`);
  const applied = new Set(rows.map((r) => r.name));
  if (has("organizations") && !applied.has("0002_catalog.sql")) {
    return { state: "other", reason: "not_oculus" };
  }
  if (has("users") && !applied.has("0009_users.sql")) {
    return { state: "other", reason: "not_oculus" };
  }
  if (has("users") && (await tx.rows(sql`SELECT 1 FROM public.users LIMIT 1`)).length > 0) {
    return { state: "set_up" };
  }
  if (
    has("organizations") &&
    (await tx.rows(sql`SELECT 1 FROM public.organizations LIMIT 1`)).length > 0
  ) {
    return { state: "set_up" };
  }
  if (NOT_FROM_MIGRATIONS.some((kind) => (contents[kind] ?? 0) > 0)) {
    return { state: "other", reason: "not_from_migrations" };
  }
  // The table must be the one the first migration makes (its hash column included).
  const [shape] = await tx.rows<{ hashed: boolean }>(sql`
    SELECT EXISTS (SELECT 1 FROM pg_catalog.pg_attribute
                   WHERE attrelid = 'public.oculus_migrations'::pg_catalog.regclass
                     AND attname = 'sha256' AND NOT attisdropped) AS hashed`);
  if (shape?.hashed !== true) return { state: "other", reason: "migrations_mismatch" };
  const hashed = rows.map((r) => ({ name: r.name, sha256: r.sha256 ?? "" }));
  const files = await appliedFiles(hashed, dir);
  if (files === undefined) return { state: "other", reason: "migrations_mismatch" };
  const found = await foreignPublicObjects(tx, madeByMigrations(files.map((f) => f.text)));
  if (found.length > 0) return { state: "other", reason: "not_from_migrations", found };
  // What the migration files can't be read for (S-080): the catalog itself
  // against what these files were seen to leave, then rows nobody has made yet.
  const changed = await catalogChanges(tx, files, fingerprints);
  if (changed.length > 0) return { state: "other", reason: "not_from_migrations", found: changed };
  const open = await otherOwnersAndOpenGrants(tx, hostManaged);
  if (open.length > 0) return { state: "other", reason: "not_from_migrations", found: open };
  // Named roles (S-102): only the ones setup was told about, holding no more
  // than their own grants.
  const named = await namedRoleGrants(
    tx,
    options.roles ?? {},
    WRITER_PRIVILEGES,
    ALLOWED_ROLE_SETTINGS,
    hostManaged,
  );
  if (named.length > 0) return { state: "other", reason: "not_from_migrations", found: named };
  const rowsIn = await tablesWithRowsIn(tx);
  if (rowsIn.length > 0) return { state: "other", reason: "not_from_migrations", found: rowsIn };
  return { state: "empty" };
}

/**
 * For setup's own transaction, before it writes anything (S-102): takes
 * every table in `public` in SHARE ROW EXCLUSIVE mode (no other session can
 * then change a table's definition, add a trigger or write a row until
 * setup commits; setup's own writes are not blocked), waiting at most
 * `SETUP_LOCK_TIMEOUT`, and runs `checkBeforeSetup`'s check again in the
 * same transaction. So what setup checked is what it writes into. Changes
 * the transaction's settings (`checkSettings`): call it first.
 */
export async function lockAndCheckBeforeSetup(
  tx: Queryable,
  options: SetupCheckOptions = {},
  dir: string = defaultMigrationsDir(),
  fingerprints: Readonly<Record<string, StoredFingerprint>> = CATALOG_FINGERPRINTS,
): Promise<BeforeSetup> {
  // The check's settings last for the transaction; setup's own writes
  // after it get the session's back.
  const [saved] = await tx.rows<Record<string, string>>(sql`
    SELECT pg_catalog.current_setting('search_path') AS search_path,
           pg_catalog.current_setting('quote_all_identifiers') AS quote_all_identifiers,
           pg_catalog.current_setting('TimeZone') AS "TimeZone",
           pg_catalog.current_setting('DateStyle') AS "DateStyle",
           pg_catalog.current_setting('IntervalStyle') AS "IntervalStyle",
           pg_catalog.current_setting('extra_float_digits') AS extra_float_digits,
           pg_catalog.current_setting('bytea_output') AS bytea_output`);
  await checkSettings(tx);
  // Table names can't be parameters: the server quotes each (`%I`).
  await tx.execute(sql`DO $$
    DECLARE t record;
    BEGIN
      FOR t IN SELECT c.relname FROM pg_catalog.pg_class c
                WHERE c.relnamespace = (SELECT oid FROM pg_catalog.pg_namespace
                                         WHERE nspname = 'public')
                  AND c.relkind IN ('r', 'p')
                ORDER BY c.relname
      LOOP
        EXECUTE pg_catalog.format('LOCK TABLE public.%I IN SHARE ROW EXCLUSIVE MODE', t.relname);
      END LOOP;
    END $$`);
  const result = await checkBeforeSetupIn(tx, dir, fingerprints, options);
  for (const [name, value] of Object.entries(saved ?? {})) {
    await tx.rows(sql`SELECT pg_catalog.set_config(${name}, ${value}, true)`);
  }
  return result;
}

/**
 * How the catalog differs from what the applied files leave (S-080, D-190):
 * `different constraints` and the like, or that no fingerprint is known for
 * these files (they aren't this release's own, each with the hash the
 * fingerprint was made from). Empty when the catalog is the migrations'.
 */
async function catalogChanges(
  db: Queryable,
  files: readonly MigrationFile[],
  fingerprints: Readonly<Record<string, StoredFingerprint>>,
): Promise<string[]> {
  const last = files.at(-1);
  if (last === undefined) return ["no applied migration"];
  for (const file of files) {
    const known = Object.hasOwn(fingerprints, file.name) ? fingerprints[file.name] : undefined;
    if (known?.file !== file.sha256) return [`no catalog fingerprint for ${file.name}`];
  }
  const expected = fingerprints[last.name];
  if (expected === undefined) return [`no catalog fingerprint for ${last.name}`];
  const now = await catalogFingerprintAndDetailIn(db);
  // The checked-in detail is the last migration's (S-141): with it, each
  // difference names its tables.
  const detail =
    last.name === CATALOG_DETAIL_MIGRATION && expected === CATALOG_FINGERPRINTS[last.name]
      ? { is: now.detail, expected: CATALOG_DETAIL }
      : undefined;
  return catalogDifferences(now.fingerprint, expected, detail);
}

/**
 * Kinds of object an extension can bring with it (`contentsOf`'s names):
 * a database with anything else besides them isn't explained by an
 * extension in `template1`.
 */
const EXTENSION_KINDS = new Set([
  "extensions",
  "schemas",
  "relations",
  "functions",
  "types",
  "constraints",
  "operators",
  "operator_classes",
  "operator_families",
  "casts",
  "collations",
  "conversions",
  "languages",
  "transforms",
  "access_methods",
  "text_search_configurations",
  "text_search_dictionaries",
  "text_search_parsers",
  "text_search_templates",
  "foreign_data_wrappers",
]);

/**
 * Whether a database's only contents are extensions and what they bring
 * (S-031): CREATE DATABASE copies `template1`, so an extension installed
 * there is in every new database, and setup's refusal can say so.
 */
export async function onlyExtensionsBeforeSetup(db: Database): Promise<boolean> {
  const contents = await contentsOf(db);
  if ((contents.extensions ?? 0) === 0) return false;
  if (Object.keys(contents).some((kind) => !EXTENSION_KINDS.has(kind))) return false;
  return (await objectsOutsideExtensions(db)) === 0;
}

/**
 * How many schemas, functions, tables, views, sequences, domains, enums and
 * composite types no extension owns (an extension's own indexes, TOAST
 * tables and row types belong to its tables, so aren't counted).
 */
async function objectsOutsideExtensions(db: Database): Promise<number> {
  const [row] = await db.rows<{ n: number }>(sql`
    WITH ext AS (
      SELECT classid, objid FROM pg_catalog.pg_depend WHERE deptype = 'e'
    )
    SELECT (
      (SELECT count(*) FROM pg_catalog.pg_namespace n WHERE n.oid >= 16384
         AND n.nspname NOT LIKE 'pg\\_temp\\_%' AND n.nspname NOT LIKE 'pg\\_toast\\_temp\\_%'
         AND (n.oid) NOT IN (SELECT objid FROM ext WHERE classid = 'pg_catalog.pg_namespace'::regclass))
      + (SELECT count(*) FROM pg_catalog.pg_proc p WHERE p.oid >= 16384
         AND p.oid NOT IN (SELECT objid FROM ext WHERE classid = 'pg_catalog.pg_proc'::regclass))
      + (SELECT count(*) FROM pg_catalog.pg_class c WHERE c.oid >= 16384
         AND c.relkind IN ('r', 'p', 'v', 'm', 'f', 'S', 'c')
         AND c.relnamespace::regnamespace::text NOT LIKE 'pg\\_%'
         AND c.oid NOT IN (SELECT objid FROM ext WHERE classid = 'pg_catalog.pg_class'::regclass)
         -- a sequence owned by an extension's table column
         AND NOT EXISTS (SELECT 1 FROM pg_catalog.pg_depend d
                         WHERE d.classid = 'pg_catalog.pg_class'::regclass AND d.objid = c.oid
                           AND d.deptype IN ('a', 'i')
                           AND d.refobjid IN (SELECT objid FROM ext
                                              WHERE classid = 'pg_catalog.pg_class'::regclass)))
      + (SELECT count(*) FROM pg_catalog.pg_type t WHERE t.oid >= 16384 AND t.typtype IN ('d', 'e', 'r', 'm')
         AND t.oid NOT IN (SELECT objid FROM ext WHERE classid = 'pg_catalog.pg_type'::regclass))
    )::int AS n`);
  return row?.n ?? 1;
}

/** Whether the database has no users and no organizations. */
export async function isEmptyInstall(db: Database): Promise<boolean> {
  const rows = await db.rows(sql`
    SELECT 1 FROM public.users
    UNION ALL SELECT 1 FROM public.organizations
    LIMIT 1`);
  return rows.length === 0;
}

/** Makes the first system admin, organization, site and starter template. */
export async function setUpFirstInstall(
  db: Database,
  input: unknown,
  /**
   * `check` (S-102): before writing, in the same transaction, lock every
   * table and run `checkBeforeSetup`'s check again with these options
   * (`lockAndCheckBeforeSetup`); refused with `not_empty` (naming what was
   * found) unless the database is still empty. `npm run setup` and the
   * desktop's setup pass it; left out, only "already set up" is checked.
   */
  options: { readonly check?: SetupCheckOptions } = {},
): Promise<Validated<FirstInstallResult>> {
  // Each answer is read once, into a plain copy; any trap or getter that
  // throws on the way is a malformed request, not an exception.
  let answers: Record<(typeof KEYS)[number], unknown>;
  try {
    if (
      !isPlainObject(input) ||
      !Reflect.ownKeys(input).every((k) => (KEYS as readonly PropertyKey[]).includes(k))
    ) {
      return refused("invalid_request", `Give ${KEYS.join(", ")} only.`);
    }
    answers = {
      email: own(input, "email"),
      displayName: own(input, "displayName"),
      password: own(input, "password"),
      organizationName: own(input, "organizationName"),
      siteName: own(input, "siteName"),
      timeZone: own(input, "timeZone"),
    };
  } catch {
    return refused("invalid_request", `Give ${KEYS.join(", ")} only.`);
  }
  const issues: Issue[] = [];
  const email = normalizeEmail(answers.email);
  if (email === undefined) {
    issues.push({
      path: ["email"],
      code: "invalid_email",
      message: "That isn't an email address Oculus accepts.",
    });
  }
  const displayName = validateDisplayName(answers.displayName);
  if (displayName === undefined) {
    issues.push({
      path: ["displayName"],
      code: "invalid_display_name",
      message: "A name is 1–200 characters, with no line breaks or spaces at either end.",
    });
  }
  const password = checkNewPassword(answers.password, {
    ...(email === undefined ? {} : { email }),
    ...(displayName === undefined ? {} : { displayName }),
  });
  if (!password.ok) {
    issues.push(...password.issues.map((i) => ({ ...i, path: ["password", ...i.path] })));
  }
  const organization = validateOrganization({
    id: newOrganizationId(),
    name: answers.organizationName,
  });
  if (!organization.ok) {
    issues.push(
      ...organization.issues.map((i) => ({ ...i, path: ["organizationName", ...i.path.slice(1)] })),
    );
  }
  const site = organization.ok
    ? validateSite(
        { id: newSiteId(), organizationId: organization.value.id, name: answers.siteName },
        [organization.value],
      )
    : undefined;
  if (site !== undefined && !site.ok) {
    issues.push(...site.issues.map((i) => ({ ...i, path: ["siteName", ...i.path.slice(1)] })));
  }
  const template = organization.ok
    ? validateTemplate({
        key: STARTER_TEMPLATE_KEY,
        organizationId: organization.value.id,
        label: "Item",
        description: "A starter template for objects, photographs and documents.",
        appliesTo: ["object", "archival_unit", "digital_asset"],
        fields: STARTER_TEMPLATE_FIELDS,
      })
    : undefined;
  if (template !== undefined && !template.ok) {
    // The starter template is fixed; a refusal here is a bug, not bad input.
    throw new Error("The starter template does not pass validateTemplate.");
  }
  let mapping: DublinCoreMapping | undefined;
  if (template !== undefined) {
    const checked = validateDublinCoreMapping(
      {
        template: STARTER_TEMPLATE_KEY,
        organizationId: template.value.organizationId,
        entries: STARTER_DUBLIN_CORE_ENTRIES,
      },
      template.value,
    );
    // Fixed too: a refusal is a bug.
    if (!checked.ok)
      throw new Error("The starter mapping does not pass validateDublinCoreMapping.");
    mapping = checked.value;
  }
  if (
    issues.length > 0 ||
    email === undefined ||
    displayName === undefined ||
    !password.ok ||
    !organization.ok ||
    site === undefined ||
    !site.ok ||
    template === undefined ||
    mapping === undefined
  ) {
    return { ok: false, issues };
  }
  // Checked before the password work too, so a second run answers at once.
  if (!(await isEmptyInstall(db))) return refused("already_set_up", ALREADY_SET_UP);
  // The organization's time zone (T-034g, D-103): a name this PostgreSQL
  // knows, checked before anything is saved.
  const timeZone = answers.timeZone;
  if (timeZone !== undefined && !(await isKnownTimeZone(db, timeZone))) {
    return {
      ok: false,
      issues: [{ path: ["timeZone"], code: "unknown_time_zone", message: UNKNOWN_TIME_ZONE }],
    };
  }
  let hash: string;
  try {
    hash = await hashPassword(password.value);
  } catch (error) {
    if (error instanceof PasswordWorkBusyError) {
      return refused("busy", "Oculus is busy checking passwords. Try again in a moment.");
    }
    throw error;
  }
  const userId = newUserId();
  const organizationId = organization.value.id;
  try {
    await inTransaction(db, async (tx) => {
      if (options.check !== undefined) {
        const now = await lockAndCheckBeforeSetup(tx, options.check);
        if (now.state === "set_up") throw new AlreadySetUp();
        if (now.state !== "empty") throw new NoLongerEmpty(now.found ?? []);
      }
      const any = await tx.rows(sql`
        SELECT 1 FROM public.users
        UNION ALL SELECT 1 FROM public.organizations
        LIMIT 1`);
      if (any.length > 0) throw new AlreadySetUp();
      await tx.execute(sql`
        INSERT INTO public.users (id, email, display_name, password_hash, system_admin, bootstrap)
        VALUES (${userId}::uuid, ${email}, ${displayName}, ${hash}, true, true)`);
      must(await insertOrganization(tx, organization.value));
      // Stamped as the first system manager's choice, like a later change.
      // (UTC is what a new organization has: nothing to write. Setup runs
      // after every migration; on a schema from before 0029 a zone other
      // than UTC fails here and nothing is saved.)
      if (timeZone !== undefined && timeZone !== "UTC") {
        must(await writeOrganizationTimeZone(tx, organizationId, timeZone, userId));
      }
      must(await insertSite(tx, site.value));
      must(await insertTemplateVersion(tx, template.value));
      // Setup runs after every migration (setup-cli, the desktop helper), so
      // the table is there. A database at a schema from before migration
      // 0022 (as the launcher's own update test makes) gets no mapping, as
      // the setup of that time made none.
      const [table] = await tx.rows<{ present: boolean }>(sql`
        SELECT to_regclass('public.dublin_core_mappings') IS NOT NULL AS present`);
      if (table?.present === true) must(await writeDublinCoreMapping(tx, mapping, 0, userId));
      // Reading Room, the default theme, always installed (T-110b, D-217):
      // by Oculus itself, as migration 0266 installs it on an existing
      // install. Last, as it sets the change log's actor for the rest of
      // this transaction. A schema from before 0266 (installed_by still
      // required) gets none, as the setup of that time installed none.
      await installStarterThemes(tx);
    });
  } catch (error) {
    if (error instanceof AlreadySetUp || sqlState(error) === "23505") {
      return refused("already_set_up", ALREADY_SET_UP);
    }
    if (error instanceof NoLongerEmpty) {
      const found = describeFound(error.found);
      return refused(
        "not_empty",
        `The database changed while setup ran, or holds things Oculus's migrations don't make. Nothing was saved.${found === "" ? "" : ` ${found}`}`,
      );
    }
    if (sqlState(error) === "55P03") {
      return refused(
        "busy",
        "Something else is using Oculus's database right now. Nothing was saved; try again in a moment.",
      );
    }
    throw error;
  }
  return {
    ok: true,
    value: { userId, organizationId, siteId: site.value.id, templateKey: STARTER_TEMPLATE_KEY },
  };
}

class AlreadySetUp extends Error {}

class NoLongerEmpty extends Error {
  constructor(readonly found: readonly string[]) {
    super("The database is no longer empty.");
  }
}

/** Every value here was checked above; a refusal now is a bug, so roll back. */
function must(result: Validated<unknown>): void {
  if (!result.ok) throw new Error("First-time setup: a checked value was refused.");
}

function sqlState(error: unknown): string | undefined {
  const code = typeof error === "object" && error !== null ? own(error, "code") : undefined;
  return typeof code === "string" ? code : undefined;
}
