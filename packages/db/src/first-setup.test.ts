// First-time setup (T-055, first-setup.ts and setup-cli.ts) on fresh
// databases: it makes a system admin who can sign in (second step still to
// come), the organization, the site and the starter template; it refuses to
// run twice, on a database with any person or organization, and when two
// runs race; bad answers save nothing; the command never prints the
// password or the URL's password. Every name, address and password is
// invented (example.org is reserved for examples, RFC 2606).
import { randomBytes } from "node:crypto";
import { copyFileSync, mkdtempSync, readFileSync, readdirSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterAll, describe, expect, it } from "vitest";
import {
  newOrganizationId,
  validateDublinCoreMapping,
  validateTemplate,
  type Validated,
} from "@oculus/core";
import { createFirstSystemAdmin, signIn } from "./accounts.js";
import { insertOrganization, readTemplate } from "./catalog.js";
import { CATALOG_FINGERPRINTS } from "./catalog-fingerprints.js";
import { openDatabase, type Database } from "./client.js";
import { readDublinCoreMapping } from "./dublin-core-mappings.js";
import {
  STARTER_DUBLIN_CORE_ENTRIES,
  STARTER_TEMPLATE_FIELDS,
  STARTER_TEMPLATE_KEY,
  checkBeforeSetup,
  databaseBeforeSetup,
  describeFound,
  isEmptyInstall,
  lockAndCheckBeforeSetup,
  setUpFirstInstall,
  type FirstInstall,
} from "./first-setup.js";
import { migrate } from "./migrate.js";
import { readSite } from "./permissions.js";
import { grantPublicReaderRole, grantWriterRole } from "./roles.js";
import { runSetupCli, type Ask } from "./setup-cli.js";
import { sql, type Sql } from "./sql.js";
import { freshDatabase, testServerUrl, type TestDatabase } from "./test-database.fixtures.js";

const PASSWORD = "Invented harbor lantern bridge 1909";
const INPUT: FirstInstall = {
  email: "First.Admin@Example.org",
  displayName: "Ada Invented",
  password: PASSWORD,
  organizationName: "Invented Historical Society",
  siteName: "Invented Digital Archive",
};

const opened: { testDb: TestDatabase; db: Database }[] = [];

async function migrated(): Promise<{ db: Database; url: string }> {
  const testDb = await freshDatabase();
  await migrate({ connectionString: testDb.url });
  const db = openDatabase(testDb.url, { max: 4 });
  opened.push({ testDb, db });
  return { db, url: testDb.url };
}

afterAll(async () => {
  for (const { testDb, db } of opened.splice(0)) {
    await db.close();
    await testDb.drop();
  }
});

function ok<T>(r: Validated<T>): T {
  if (!r.ok) throw new Error(JSON.stringify(r.issues));
  return r.value;
}

async function counts(db: Database): Promise<Record<string, number>> {
  const [row] = await db.rows<Record<string, number>>(sql`
    SELECT (SELECT count(*)::int FROM public.users) AS users,
           (SELECT count(*)::int FROM public.organizations) AS organizations,
           (SELECT count(*)::int FROM public.sites) AS sites,
           (SELECT count(*)::int FROM public.template_versions) AS templates,
           (SELECT count(*)::int FROM public.dublin_core_mappings) AS mappings`);
  if (row === undefined) throw new Error("no row");
  return row;
}

describe("setUpFirstInstall", () => {
  it("makes a system admin who can sign in, the organization, the site and the starter template", async () => {
    const { db } = await migrated();
    expect(await isEmptyInstall(db)).toBe(true);
    const made = ok(await setUpFirstInstall(db, INPUT));
    expect(made.templateKey).toBe(STARTER_TEMPLATE_KEY);
    expect(await counts(db)).toEqual({
      users: 1,
      organizations: 1,
      sites: 1,
      templates: 1,
      mappings: 1,
    });
    const [user] = await db.rows<{
      email: string;
      display_name: string;
      system_admin: boolean;
      bootstrap: boolean;
      password_hash: string;
    }>(sql`SELECT email, display_name, system_admin, bootstrap, password_hash FROM public.users`);
    expect(user).toMatchObject({
      email: "first.admin@example.org",
      display_name: "Ada Invented",
      system_admin: true,
      bootstrap: true,
    });
    expect(user?.password_hash).not.toContain(PASSWORD);
    // The second step (two-step set-up at first sign-in) is still to come.
    const signedIn = await signIn(db, {
      email: "first.admin@example.org",
      password: PASSWORD,
      source: "10.55.0.1",
      organizationId: made.organizationId,
    });
    expect(signedIn).toMatchObject({
      ok: true,
      userId: made.userId,
      systemAdmin: true,
      secondStep: "required",
    });
    const [factors] = await db.rows<{ n: number }>(
      sql`SELECT count(*)::int AS n FROM public.second_factors`,
    );
    expect(factors?.n).toBe(0);
    expect(await readSite(db, made.organizationId, made.siteId)).toMatchObject({
      name: "Invented Digital Archive",
    });
    const { template } = ok((await readTemplate(db, made.organizationId, "item")) ?? fail());
    expect(template.label).toBe("Item");
    expect(template.fields.map((f) => f.key)).toEqual(STARTER_TEMPLATE_FIELDS.map((f) => f.key));
    // Staff-only fields stay staff-only.
    expect(template.fields.filter((f) => f.visibility === "staff").map((f) => f.key)).toEqual([
      "location",
      "staff_notes",
    ]);
    // The starter mapping (T-050e): every public field as the DCMI term it
    // names, rights included, made by the new system admin; no staff field.
    const stored = await readDublinCoreMapping(db, made.organizationId, "item");
    expect(stored?.version).toBe(1);
    expect(stored?.mapping).toEqual({
      template: "item",
      organizationId: made.organizationId,
      entries: [
        { field: "description", term: "description" },
        { field: "date", term: "date" },
        { field: "creator", term: "creator" },
        { field: "subject", term: "subject" },
        { field: "rights", term: "rights" },
        // The Omeka details (S-183, D-281).
        { field: "identifier", term: "identifier" },
        { field: "resource_type", term: "type" },
        { field: "format", term: "format" },
        { field: "language", term: "language" },
        { field: "publisher", term: "publisher" },
        { field: "spatial", term: "spatial" },
        { field: "temporal", term: "temporal" },
        { field: "rights_holder", term: "rightsHolder" },
        { field: "subject_uri", term: "subject" },
        // The record links (S-371b, D-371): public only while the linked record is.
        { field: "creator_agent", term: "creator" },
        { field: "place_link", term: "spatial" },
        { field: "related_items", term: "relation" },
      ],
    });
    expect(ok(validateDublinCoreMapping(stored?.mapping, template)).entries).toHaveLength(17);
    const [row] = await db.rows<{ changed_by: string }>(
      sql`SELECT changed_by::text AS changed_by FROM public.dublin_core_mappings`,
    );
    expect(row?.changed_by).toBe(made.userId);
  });

  it("refuses to run twice and leaves the first setup alone", async () => {
    const { db } = await migrated();
    ok(await setUpFirstInstall(db, INPUT));
    const again = await setUpFirstInstall(db, {
      ...INPUT,
      email: "second@example.org",
      organizationName: "Another Invented Society",
    });
    expect(again).toMatchObject({ ok: false, issues: [{ code: "already_set_up" }] });
    expect(await counts(db)).toEqual({
      users: 1,
      organizations: 1,
      sites: 1,
      templates: 1,
      mappings: 1,
    });
  });

  it("refuses a database that already has a user, or only an organization", async () => {
    const withUser = await migrated();
    ok(
      await createFirstSystemAdmin(withUser.db, {
        email: "earlier@example.org",
        displayName: "Earlier Admin",
        password: PASSWORD,
      }),
    );
    expect(await setUpFirstInstall(withUser.db, INPUT)).toMatchObject({
      ok: false,
      issues: [{ code: "already_set_up" }],
    });
    expect(await counts(withUser.db)).toMatchObject({ users: 1, organizations: 0, sites: 0 });

    const withOrganization = await migrated();
    ok(
      await insertOrganization(withOrganization.db, {
        id: newOrganizationId(),
        name: "Earlier Invented Society",
      }),
    );
    expect(await setUpFirstInstall(withOrganization.db, INPUT)).toMatchObject({
      ok: false,
      issues: [{ code: "already_set_up" }],
    });
    expect(await counts(withOrganization.db)).toMatchObject({ users: 0, organizations: 1 });
  });

  it("lets only one of two runs at once succeed, and the other leaves nothing", async () => {
    const { db } = await migrated();
    const results = await Promise.all([
      setUpFirstInstall(db, INPUT),
      setUpFirstInstall(db, { ...INPUT, email: "rival@example.org", organizationName: "Rival" }),
    ]);
    expect(results.filter((r) => r.ok)).toHaveLength(1);
    expect(results.find((r) => !r.ok)).toMatchObject({ issues: [{ code: "already_set_up" }] });
    expect(await counts(db)).toEqual({
      users: 1,
      organizations: 1,
      sites: 1,
      templates: 1,
      mappings: 1,
    });
  });

  it("checks every answer before anything is saved", async () => {
    const { db } = await migrated();
    const r = await setUpFirstInstall(db, {
      email: "not an address",
      displayName: " padded ",
      password: "short",
      organizationName: "",
      siteName: "x".repeat(5000),
    });
    expect(r.ok).toBe(false);
    const fields = new Set(r.ok ? [] : r.issues.map((i) => i.path[0]));
    expect(fields).toEqual(new Set(["email", "displayName", "password", "organizationName"]));
    expect(await counts(db)).toEqual({
      users: 0,
      organizations: 0,
      sites: 0,
      templates: 0,
      mappings: 0,
    });
    // A bad site name alone is reported too.
    const site = await setUpFirstInstall(db, { ...INPUT, siteName: "" });
    expect(site.ok ? [] : site.issues.map((i) => i.path[0])).toEqual(["siteName"]);
    expect(await counts(db)).toEqual({
      users: 0,
      organizations: 0,
      sites: 0,
      templates: 0,
      mappings: 0,
    });
  });

  it("refuses unknown keys, getters and non-objects", async () => {
    const { db } = await migrated();
    const throwingRead = new Proxy(
      { ...INPUT },
      {
        getOwnPropertyDescriptor() {
          throw new Error("trap");
        },
      },
    );
    const throwing = new Proxy(
      { ...INPUT },
      {
        ownKeys() {
          throw new Error("trap");
        },
      },
    );
    for (const bad of [
      null,
      "text",
      [],
      new Date(),
      new Map(),
      Object.assign(Object.create({ inherited: 1 }) as object, INPUT),
      throwing,
      throwingRead,
      { ...INPUT, systemAdmin: false },
    ]) {
      expect(await setUpFirstInstall(db, bad)).toMatchObject({
        ok: false,
        issues: [{ code: "invalid_request" }],
      });
    }
    const getter = { ...INPUT };
    Object.defineProperty(getter, "email", { get: () => INPUT.email, enumerable: true });
    const r = await setUpFirstInstall(db, getter);
    expect(r.ok ? [] : r.issues.map((i) => i.path[0])).toEqual(["email"]);
    expect(await counts(db)).toEqual({
      users: 0,
      organizations: 0,
      sites: 0,
      templates: 0,
      mappings: 0,
    });
  });

  it("has a starter template that core accepts", () => {
    const valid = validateTemplate({
      key: STARTER_TEMPLATE_KEY,
      organizationId: newOrganizationId(),
      label: "Item",
      appliesTo: ["object", "archival_unit", "digital_asset"],
      fields: STARTER_TEMPLATE_FIELDS,
    });
    expect(valid.ok).toBe(true);
    // Its mapping names only public fields, and maps the rights (D-096).
    const publicKeys = new Set(
      STARTER_TEMPLATE_FIELDS.filter((f) => f.visibility === "public").map((f) => f.key),
    );
    expect(STARTER_DUBLIN_CORE_ENTRIES.every((e) => publicKeys.has(e.field))).toBe(true);
    expect(STARTER_DUBLIN_CORE_ENTRIES).toContainEqual({ field: "rights", term: "rights" });
  });
});

/** A scripted `Ask` that records the questions and whether each was secret. */
function scripted(answers: readonly string[]): {
  ask: Ask;
  asked: { question: string; secret: boolean }[];
} {
  const queue = [...answers];
  const asked: { question: string; secret: boolean }[] = [];
  return {
    asked,
    ask: (question, { secret }) => {
      asked.push({ question, secret });
      return Promise.resolve(queue.shift());
    },
  };
}

async function runCli(
  env: Record<string, string | undefined>,
  answers: readonly string[],
): Promise<{ code: number; out: string; asked: { question: string; secret: boolean }[] }> {
  const lines: string[] = [];
  const s = scripted(answers);
  const code = await runSetupCli(
    env,
    s.ask,
    (l) => lines.push(l),
    (l) => lines.push(l),
  );
  return { code, out: lines.join("\n"), asked: s.asked };
}

/** Drops a role this file made on the test server, if it is there. */
async function dropRole(name: string): Promise<void> {
  const server = openDatabase(testServerUrl(), { max: 1 });
  try {
    await server.transaction(async (tx) => {
      await tx.rows(sql`SELECT set_config('oculus.test_role', ${name}, true)`);
      await tx.execute(sql`DO $$ BEGIN
        IF EXISTS (SELECT 1 FROM pg_roles WHERE rolname = current_setting('oculus.test_role')) THEN
          EXECUTE format('DROP ROLE %I', current_setting('oculus.test_role'));
        END IF; END $$`);
    });
  } finally {
    await server.close();
  }
}

describe("npm run setup", () => {
  const typed = [
    INPUT.organizationName,
    INPUT.siteName,
    INPUT.displayName,
    INPUT.email,
    // The organization's time zone (T-034g): asked before the password.
    "America/Chicago",
    PASSWORD,
    PASSWORD,
  ];

  it("migrates an empty database, asks the questions and sets it up", async () => {
    const testDb = await freshDatabase();
    try {
      const run = await runCli({ OCULUS_DATABASE_URL: testDb.url }, typed);
      expect(run.code).toBe(0);
      expect(run.out).toContain("Done.");
      expect(run.out).not.toContain(PASSWORD);
      expect(run.asked.map((a) => a.secret)).toEqual([
        false,
        false,
        false,
        false,
        false,
        true,
        true,
      ]);
      const db = openDatabase(testDb.url, { max: 1 });
      try {
        expect(await counts(db)).toEqual({
          users: 1,
          organizations: 1,
          sites: 1,
          templates: 1,
          mappings: 1,
        });
      } finally {
        await db.close();
      }
      // A second run refuses before asking anything.
      const again = await runCli({ OCULUS_DATABASE_URL: testDb.url }, typed);
      expect(again.code).toBe(1);
      expect(again.out).toContain("already set up");
      expect(again.asked).toEqual([]);
    } finally {
      await testDb.drop();
    }
  });

  it("takes answers from the environment but never the password", async () => {
    const { db, url } = await migrated();
    const run = await runCli(
      {
        OCULUS_DATABASE_URL: url,
        OCULUS_SETUP_ORGANIZATION: INPUT.organizationName,
        OCULUS_SETUP_SITE: INPUT.siteName,
        OCULUS_SETUP_NAME: INPUT.displayName,
        OCULUS_SETUP_EMAIL: INPUT.email,
        OCULUS_SETUP_TIME_ZONE: "Europe/London",
        OCULUS_SETUP_PASSWORD: PASSWORD,
      },
      ["Another invented passphrase 2026", "Another invented passphrase 2026"],
    );
    expect(run.code).toBe(0);
    expect(run.asked.map((a) => a.secret)).toEqual([true, true]);
    const r = await signIn(db, { email: INPUT.email, password: PASSWORD, source: "10.55.0.2" });
    expect(r.ok).toBe(false);
  });

  it("asks for the organization's time zone and saves it as the first manager's choice (T-034g)", async () => {
    const zoneOf = async (db: Database) =>
      (
        await db.rows<{ time_zone: string; by_admin: boolean; today: string | null }>(sql`
          SELECT o.time_zone, o.time_zone_changed_by = u.id AS by_admin,
                 public.organization_local_day(o.id) AS today
          FROM public.organizations o LEFT JOIN public.users u ON u.system_admin`)
      )[0];
    const runWith = async (
      env: Record<string, string>,
      answers: readonly string[],
      systemTimeZone: string,
    ) => {
      const { db, url } = await migrated();
      const lines: string[] = [];
      const s = scripted(answers);
      const code = await runSetupCli(
        { OCULUS_DATABASE_URL: url, ...env },
        s.ask,
        (l) => lines.push(l),
        (l) => lines.push(l),
        undefined,
        undefined,
        { systemTimeZone },
      );
      return { db, code, out: lines.join("\n"), asked: s.asked };
    };
    const [org, site, name, email] = typed;
    const before = [org ?? "", site ?? "", name ?? "", email ?? ""];

    // Typed: saved, stamped with the new system manager, and said at the end.
    const chosen = await runWith({}, [...before, "America/Chicago", PASSWORD, PASSWORD], "UTC");
    expect(chosen.code).toBe(0);
    expect(chosen.out).toContain("- Time zone: America/Chicago");
    expect(await zoneOf(chosen.db)).toMatchObject({ time_zone: "America/Chicago", by_admin: true });
    expect((await zoneOf(chosen.db))?.today).toMatch(/^\d{4}-\d{2}-\d{2}$/);

    // Enter takes this computer's zone, which the question names.
    const entered = await runWith({}, [...before, "", PASSWORD, PASSWORD], "Europe/London");
    expect(entered.code).toBe(0);
    expect(entered.asked[4]?.question).toBe("Time zone (press Enter for Europe/London): ");
    expect((await zoneOf(entered.db))?.time_zone).toBe("Europe/London");

    // A computer whose zone the database doesn't take is offered UTC, and a
    // new organization in UTC is left exactly as the migration makes it.
    for (const here of ["localtime", "US/Central", "Mars/Olympus_Mons", ""]) {
      const utc = await runWith({}, [...before, " ", PASSWORD, PASSWORD], here);
      expect([here, utc.code]).toEqual([here, 0]);
      expect(utc.asked[4]?.question).toBe("Time zone (press Enter for UTC): ");
      expect(await zoneOf(utc.db)).toMatchObject({ time_zone: "UTC", by_admin: null });
    }

    // A name Oculus doesn't know is asked for again, before the password.
    const retried = await runWith(
      {},
      [
        ...before,
        "Chicago",
        "America/Chicago'; DROP TABLE users;--",
        "Asia/Tokyo",
        PASSWORD,
        PASSWORD,
      ],
      "UTC",
    );
    expect(retried.code).toBe(0);
    expect(retried.asked.map((a) => a.secret)).toEqual([
      false,
      false,
      false,
      false,
      false,
      false,
      false,
      true,
      true,
    ]);
    expect(retried.out).toContain("That isn't a time zone Oculus knows.");
    expect((await zoneOf(retried.db))?.time_zone).toBe("Asia/Tokyo");

    // Three wrong names, or a wrong one from the environment: nothing saved,
    // and no password asked for.
    const gaveUp = await runWith({}, [...before, "x", "y", "z", PASSWORD, PASSWORD], "UTC");
    expect(gaveUp.code).toBe(1);
    expect(gaveUp.asked.some((a) => a.secret)).toBe(false);
    expect(await counts(gaveUp.db)).toMatchObject({ users: 0, organizations: 0 });
    const badEnv = await runWith(
      { OCULUS_SETUP_TIME_ZONE: "Central Time" },
      [...before, PASSWORD, PASSWORD],
      "UTC",
    );
    expect(badEnv.code).toBe(1);
    expect(badEnv.out).toContain("OCULUS_SETUP_TIME_ZONE isn't a time zone Oculus knows");
    expect(badEnv.asked.some((a) => a.secret)).toBe(false);
    expect(await counts(badEnv.db)).toMatchObject({ users: 0, organizations: 0 });
    // From the environment: not asked.
    const fromEnv = await runWith(
      { OCULUS_SETUP_TIME_ZONE: "Pacific/Auckland" },
      [...before, PASSWORD, PASSWORD],
      "UTC",
    );
    expect(fromEnv.code).toBe(0);
    expect(fromEnv.asked).toHaveLength(6);
    expect((await zoneOf(fromEnv.db))?.time_zone).toBe("Pacific/Auckland");
  }, 120_000);

  it("setUpFirstInstall refuses a time zone the database doesn't know, saving nothing", async () => {
    const { db } = await migrated();
    for (const timeZone of ["Central", "localtime", "America/Nowhere", 7, null, ""]) {
      const r = await setUpFirstInstall(db, { ...INPUT, password: PASSWORD, timeZone });
      expect(r.ok ? [] : r.issues.map((i) => [i.path[0], i.code])).toEqual([
        ["timeZone", "unknown_time_zone"],
      ]);
    }
    expect(await counts(db)).toMatchObject({ users: 0, organizations: 0 });
  });

  it("saves nothing when the passwords differ, an answer is bad, or input ends", async () => {
    const { db, url } = await migrated();
    const differ = await runCli({ OCULUS_DATABASE_URL: url }, [
      ...typed.slice(0, 6),
      `${PASSWORD} typo`,
    ]);
    expect(differ.code).toBe(1);
    expect(differ.out).toContain("different");
    const bad = await runCli({ OCULUS_DATABASE_URL: url }, [
      ...typed.slice(0, 3),
      "not an address",
      "America/Chicago",
      PASSWORD,
      PASSWORD,
    ]);
    expect(bad.code).toBe(1);
    expect(bad.out).toContain("Email address:");
    expect(bad.out).not.toContain(PASSWORD);
    const ended = await runCli({ OCULUS_DATABASE_URL: url }, typed.slice(0, 2));
    expect(ended.code).toBe(2);
    expect(await counts(db)).toEqual({
      users: 0,
      organizations: 0,
      sites: 0,
      templates: 0,
      mappings: 0,
    });
  });

  it("refuses a database with someone else's tables, without adding Oculus's", async () => {
    const testDb = await freshDatabase();
    try {
      const db = openDatabase(testDb.url, { max: 1 });
      try {
        await db.execute(sql`CREATE TABLE public.not_oculus (id int)`);
        const run = await runCli({ OCULUS_DATABASE_URL: testDb.url }, typed);
        expect(run.code).toBe(1);
        expect(run.out).toContain("isn't an Oculus database");
        expect(run.asked).toEqual([]);
        const [row] = await db.rows<{ there: boolean }>(
          sql`SELECT to_regclass('public.oculus_migrations') IS NOT NULL AS there`,
        );
        expect(row?.there).toBe(false);
      } finally {
        await db.close();
      }
    } finally {
      await testDb.drop();
    }
  });

  it("refuses a set-up database with a pending migration without applying it", async () => {
    const { db, url } = await migrated();
    ok(await setUpFirstInstall(db, INPUT));
    // Pretend the newest migration is still to come.
    const [last] = await db.rows<{ name: string }>(
      sql`SELECT name FROM public.oculus_migrations ORDER BY name DESC LIMIT 1`,
    );
    await db.execute(sql`DELETE FROM public.oculus_migrations WHERE name = ${last?.name ?? ""}`);
    const run = await runCli({ OCULUS_DATABASE_URL: url }, typed);
    expect(run.code).toBe(1);
    expect(run.out).toContain("already set up");
    const [still] = await db.rows<{ n: number }>(
      sql`SELECT count(*)::int AS n FROM public.oculus_migrations WHERE name = ${last?.name ?? ""}`,
    );
    expect(still?.n).toBe(0);
  });

  it("sets up a partly migrated Oculus database", async () => {
    const testDb = await freshDatabase();
    // Only the first three migrations, as if a run had stopped there.
    const partial = mkdtempSync(join(tmpdir(), "oculus-setup-"));
    try {
      const all = join(import.meta.dirname, "..", "migrations");
      for (const name of readdirSync(all).sort().slice(0, 3)) {
        copyFileSync(join(all, name), join(partial, name));
      }
      await migrate({ connectionString: testDb.url, dir: partial });
      const run = await runCli({ OCULUS_DATABASE_URL: testDb.url }, typed);
      expect(run.code).toBe(0);
    } finally {
      rmSync(partial, { recursive: true, force: true });
      await testDb.drop();
    }
  });

  it("trusts Oculus's migration table only when its names and hashes match the files (S-031)", async () => {
    const cases = [
      // A row whose hash isn't the file's.
      [
        sql`CREATE TABLE public.oculus_migrations (name text PRIMARY KEY, sha256 text NOT NULL)`,
        sql`INSERT INTO public.oculus_migrations VALUES ('0001_migrations_table.sql', 'not-the-hash')`,
      ],
      // A name no file has.
      [
        sql`CREATE TABLE public.oculus_migrations (name text PRIMARY KEY, sha256 text NOT NULL)`,
        sql`INSERT INTO public.oculus_migrations VALUES ('9999_someone_elses.sql', 'x')`,
      ],
      // No hashes at all.
      [sql`CREATE TABLE public.oculus_migrations (name text PRIMARY KEY)`],
    ];
    for (const statements of cases) {
      const testDb = await freshDatabase();
      const db = openDatabase(testDb.url, { max: 1 });
      try {
        for (const statement of statements) await db.execute(statement);
        expect(await databaseBeforeSetup(db)).toBe("other");
        const run = await runCli({ OCULUS_DATABASE_URL: testDb.url }, typed);
        expect(run.code).toBe(1);
        expect(run.asked).toEqual([]);
      } finally {
        await db.close();
        await testDb.drop();
      }
    }
  });

  it("doesn't finish a migrated database that has things the migrations never make (S-031)", async () => {
    const testDb = await freshDatabase();
    const db = openDatabase(testDb.url, { max: 1 });
    try {
      await migrate({ connectionString: testDb.url });
      expect(await databaseBeforeSetup(db)).toBe("empty");
      await db.execute(sql`CREATE SCHEMA side_door`);
      expect(await databaseBeforeSetup(db)).toBe("other");
      const run = await runCli({ OCULUS_DATABASE_URL: testDb.url }, typed);
      expect(run.code).toBe(1);
      expect(run.asked).toEqual([]);
    } finally {
      await db.close();
      await testDb.drop();
    }
  });

  it("doesn't finish a migrated database with tables, functions or triggers of someone else's in public (S-055)", async () => {
    const testDb = await freshDatabase();
    const db = openDatabase(testDb.url, { max: 1 });
    try {
      await migrate({ connectionString: testDb.url });
      expect(await checkBeforeSetup(db)).toEqual({ state: "empty" });
      const [original] = await db.rows<{ def: string }>(
        sql`SELECT pg_get_functiondef('public.catalog_keep_identity()'::regprocedure) AS def`,
      );
      if (original === undefined) throw new Error("no function");
      // Puts the original back (a temporary function: not in public, and gone with the session).
      await db.execute(sql`CREATE FUNCTION pg_temp.run_text(t text) RETURNS void
                           LANGUAGE plpgsql AS $$ BEGIN EXECUTE t; END $$`);
      const [sessionsCheck] = await db.rows<{ def: string }>(
        sql`SELECT pg_get_functiondef('public.sessions_check_new()'::regprocedure) AS def`,
      );
      const [endSessions] = await db.rows<{ def: string }>(
        sql`SELECT pg_get_triggerdef(oid) AS def FROM pg_trigger
             WHERE tgrelid = 'public.users'::regclass AND tgname = 'users_end_sessions'`,
      );
      if (sessionsCheck === undefined || endSessions === undefined) throw new Error("no def");
      // 0010's CREATE FUNCTION statement for sessions_check_new, as the file has it.
      const file0010 = readFileSync(
        join(import.meta.dirname, "..", "migrations", "0010_sessions.sql"),
        "utf8",
      );
      const earlier =
        /CREATE (?:OR REPLACE )?FUNCTION public\.sessions_check_new\(\)[^]*?\$\$[^]*?\$\$;/.exec(
          file0010,
        )?.[0];
      if (earlier === undefined) throw new Error("0010 no longer makes sessions_check_new");
      const always = sql`ALTER TABLE public.users ENABLE ALWAYS TRIGGER users_end_sessions`;
      const cases: [Sql[], Sql[], string[]][] = [
        // A trigger that copies each new person's row somewhere else.
        [
          [
            sql`CREATE TABLE public.copies (row jsonb)`,
            sql`CREATE FUNCTION public.copy_user() RETURNS trigger LANGUAGE plpgsql AS $$
                BEGIN INSERT INTO public.copies VALUES (to_jsonb(NEW)); RETURN NEW; END $$`,
            sql`CREATE TRIGGER copy_user AFTER INSERT ON public.users
                FOR EACH ROW EXECUTE FUNCTION public.copy_user()`,
          ],
          [
            sql`DROP TRIGGER copy_user ON public.users`,
            sql`DROP FUNCTION public.copy_user()`,
            sql`DROP TABLE public.copies`,
          ],
          ["function copy_user", "relation copies", "trigger users/copy_user"],
        ],
        // A new trigger using one of Oculus's own functions.
        [
          [
            sql`CREATE TRIGGER extra BEFORE UPDATE ON public.users
                FOR EACH ROW EXECUTE FUNCTION public.catalog_keep_identity()`,
          ],
          [sql`DROP TRIGGER extra ON public.users`],
          ["trigger users/extra"],
        ],
        // One of Oculus's guard triggers switched off, or left to replication only.
        [
          [sql`ALTER TABLE public.users DISABLE TRIGGER users_end_sessions`],
          [sql`ALTER TABLE public.users ENABLE ALWAYS TRIGGER users_end_sessions`],
          ["trigger users/users_end_sessions"],
        ],
        [
          [sql`ALTER TABLE public.users ENABLE REPLICA TRIGGER users_end_sessions`],
          [sql`ALTER TABLE public.users ENABLE ALWAYS TRIGGER users_end_sessions`],
          ["trigger users/users_end_sessions"],
        ],
        // A rule, a policy, a sequence nobody's column owns, a domain.
        [
          [sql`CREATE RULE also_tell AS ON INSERT TO public.users DO ALSO NOTIFY someone`],
          [sql`DROP RULE also_tell ON public.users`],
          ["rule users/also_tell"],
        ],
        [
          [sql`CREATE POLICY everyone ON public.users USING (true)`],
          [sql`DROP POLICY everyone ON public.users`],
          ["policy users/everyone"],
        ],
        [
          [sql`CREATE SEQUENCE public.theirs_seq`],
          [sql`DROP SEQUENCE public.theirs_seq`],
          ["relation theirs_seq"],
        ],
        [
          [sql`CREATE DOMAIN public.theirs_d AS int`],
          [sql`DROP DOMAIN public.theirs_d`],
          ["type theirs_d"],
        ],
        // An Oculus function with a body of someone else's.
        [
          [
            sql`CREATE OR REPLACE FUNCTION public.catalog_keep_identity() RETURNS trigger
                LANGUAGE plpgsql AS $$ BEGIN RETURN NEW; END $$`,
          ],
          [sql`SELECT pg_temp.run_text(${original.def})`],
          ["function catalog_keep_identity"],
        ],
        // The same name, another argument list.
        [
          [
            sql`CREATE FUNCTION public.catalog_keep_identity(x int) RETURNS int LANGUAGE sql AS 'SELECT 1'`,
          ],
          [sql`DROP FUNCTION public.catalog_keep_identity(int)`],
          ["function catalog_keep_identity"],
        ],
        // An Oculus function with the body an earlier migration gave it (0010's
        // sessions_check_new, before 0014 rewrote it).
        [
          [
            sql`SELECT pg_temp.run_text(${earlier.replace(/^CREATE (?:OR REPLACE )?/, "CREATE OR REPLACE ")})`,
          ],
          [sql`SELECT pg_temp.run_text(${sessionsCheck.def})`],
          ["function sessions_check_new"],
        ],
        // An Oculus function made to run as its owner, or with another search path.
        [
          [sql`ALTER FUNCTION public.catalog_keep_identity() SECURITY DEFINER`],
          [sql`ALTER FUNCTION public.catalog_keep_identity() SECURITY INVOKER`],
          ["function catalog_keep_identity"],
        ],
        [
          [sql`ALTER FUNCTION public.catalog_keep_identity() SET search_path = public, pg_temp`],
          [
            sql`ALTER FUNCTION public.catalog_keep_identity() SET search_path = pg_catalog, pg_temp`,
          ],
          ["function catalog_keep_identity"],
        ],
        [
          [sql`ALTER FUNCTION public.catalog_keep_identity() SET lock_timeout = '1s'`],
          [sql`ALTER FUNCTION public.catalog_keep_identity() RESET lock_timeout`],
          ["function catalog_keep_identity"],
        ],
        // A guard trigger taken away altogether.
        [
          [sql`DROP TRIGGER users_end_sessions ON public.users`],
          // As 0010 leaves it: made, then set to fire always (S-080 compares that too).
          [sql`SELECT pg_temp.run_text(${endSessions.def})`, always],
          ["missing trigger users/users_end_sessions"],
        ],
        // A search path of one schema that doesn't exist, so pg_temp is looked in first.
        [
          [
            sql`ALTER FUNCTION public.catalog_keep_identity() SET search_path = "pg_catalog, pg_temp"`,
          ],
          [
            sql`ALTER FUNCTION public.catalog_keep_identity() SET search_path = pg_catalog, pg_temp`,
          ],
          ["function catalog_keep_identity"],
        ],
        // An Oculus function made to answer NULL for a NULL argument.
        [
          [sql`ALTER FUNCTION public.catalog_keep_identity() STRICT`],
          [sql`ALTER FUNCTION public.catalog_keep_identity() CALLED ON NULL INPUT`],
          ["function catalog_keep_identity"],
        ],
        // A type with nothing in it yet.
        [[sql`CREATE TYPE public.shelly`], [sql`DROP TYPE public.shelly`], ["type shelly"]],
        // One of Oculus's guard triggers made again so that it never fires: another
        // event, a WHEN that is never true, statement level, or other arguments.
        ...[
          sql`CREATE TRIGGER users_end_sessions AFTER DELETE ON public.users
              FOR EACH ROW EXECUTE FUNCTION public.users_end_sessions()`,
          sql`CREATE TRIGGER users_end_sessions AFTER UPDATE ON public.users
              FOR EACH ROW WHEN (false) EXECUTE FUNCTION public.users_end_sessions()`,
          sql`CREATE TRIGGER users_end_sessions AFTER UPDATE ON public.users
              FOR EACH ROW WHEN (NEW.sessions_valid_after < OLD.sessions_valid_after)
              EXECUTE FUNCTION public.users_end_sessions()`,
          sql`CREATE TRIGGER users_end_sessions BEFORE UPDATE ON public.users
              FOR EACH ROW WHEN (NEW.sessions_valid_after > OLD.sessions_valid_after)
              EXECUTE FUNCTION public.users_end_sessions()`,
          sql`CREATE TRIGGER users_end_sessions AFTER UPDATE ON public.users
              FOR EACH ROW WHEN (NEW.sessions_valid_after::date > OLD.sessions_valid_after::date)
              EXECUTE FUNCTION public.users_end_sessions()`,
          sql`CREATE CONSTRAINT TRIGGER users_end_sessions AFTER UPDATE ON public.users
              DEFERRABLE INITIALLY DEFERRED
              FOR EACH ROW WHEN (NEW.sessions_valid_after > OLD.sessions_valid_after)
              EXECUTE FUNCTION public.users_end_sessions()`,
          sql`CREATE TRIGGER users_end_sessions AFTER UPDATE OF display_name ON public.users
              FOR EACH ROW WHEN (NEW.sessions_valid_after > OLD.sessions_valid_after)
              EXECUTE FUNCTION public.users_end_sessions()`,
          sql`CREATE TRIGGER users_end_sessions AFTER UPDATE ON public.users
              FOR EACH ROW WHEN (NEW.sessions_valid_after > OLD.sessions_valid_after)
              EXECUTE FUNCTION public.users_end_sessions('x')`,
        ].map((again): [Sql[], Sql[], string[]] => [
          [sql`DROP TRIGGER users_end_sessions ON public.users`, again],
          [
            sql`DROP TRIGGER users_end_sessions ON public.users`,
            sql`SELECT pg_temp.run_text(${endSessions.def})`,
            always,
          ],
          ["trigger users/users_end_sessions"],
        ]),
      ];
      for (const [make, undo, found] of cases) {
        for (const statement of make) await db.execute(statement);
        expect(await checkBeforeSetup(db)).toEqual({
          state: "other",
          reason: "not_from_migrations",
          found,
        });
        for (const statement of undo) await db.execute(statement);
        expect(await checkBeforeSetup(db)).toEqual({ state: "empty" });
      }
      // A guard on two columns made again on two others.
      const [guard] = await db.rows<{ def: string }>(
        sql`SELECT pg_get_triggerdef(oid) AS def FROM pg_trigger
             WHERE tgrelid = 'public.records'::regclass AND tgname = 'zzzz_records_arrangement_update'`,
      );
      if (guard === undefined) throw new Error("no definition");
      if (!guard.def.includes("UPDATE OF parent_id, level")) {
        throw new Error("the arrangement guard isn't on parent_id and level any more");
      }
      await db.execute(sql`DROP TRIGGER zzzz_records_arrangement_update ON public.records`);
      await db.execute(
        sql`SELECT pg_temp.run_text(${guard.def.replace("UPDATE OF parent_id, level", "UPDATE OF id, kind")})`,
      );
      expect((await checkBeforeSetup(db)).found).toEqual([
        "trigger records/zzzz_records_arrangement_update",
      ]);
      await db.execute(sql`DROP TRIGGER zzzz_records_arrangement_update ON public.records`);
      await db.execute(sql`SELECT pg_temp.run_text(${guard.def})`);
      // Made as written, but not yet set to fire always, as the migrations leave it (S-080).
      expect((await checkBeforeSetup(db)).found).toEqual(["different triggers (records)"]);
      await db.execute(
        sql`ALTER TABLE public.records ENABLE ALWAYS TRIGGER zzzz_records_arrangement_update`,
      );
      expect(await checkBeforeSetup(db)).toEqual({ state: "empty" });
      // An Oculus function with its own body but another argument in front.
      const [takes] = await db.rows<{ def: string }>(
        sql`SELECT pg_get_functiondef('public.second_step_token_required(uuid)'::regprocedure) AS def`,
      );
      if (takes === undefined) throw new Error("no definition");
      if (!takes.def.includes("(u uuid)")) {
        throw new Error("second_step_token_required no longer takes (u uuid)");
      }
      await db.execute(sql`DROP FUNCTION public.second_step_token_required(uuid)`);
      await db.execute(
        sql`SELECT pg_temp.run_text(${takes.def.replace("(u uuid)", "(x uuid, u uuid DEFAULT '00000000-0000-0000-0000-000000000000')")})`,
      );
      expect((await checkBeforeSetup(db)).found).toEqual(["function second_step_token_required"]);
      await db.execute(sql`DROP FUNCTION public.second_step_token_required(uuid, uuid)`);
      await db.execute(sql`SELECT pg_temp.run_text(${takes.def})`);
      expect(await checkBeforeSetup(db)).toEqual({ state: "empty" });
      // Setup refuses it, names what it found, and writes nobody into it.
      await db.execute(sql`CREATE TRIGGER extra BEFORE UPDATE ON public.users
                           FOR EACH ROW EXECUTE FUNCTION public.catalog_keep_identity()`);
      const run = await runCli({ OCULUS_DATABASE_URL: testDb.url }, typed);
      expect(run.code).toBe(1);
      expect(run.asked).toEqual([]);
      expect(run.out).toContain("trigger users/extra");
      expect((await counts(db)).users).toBe(0);
    } finally {
      await db.close();
      await testDb.drop();
    }
  });

  it("doesn't finish a migrated database whose catalog differs from the migrations', or that has rows (S-080)", async () => {
    const testDb = await freshDatabase();
    const db = openDatabase(testDb.url, { max: 1 });
    const other = `s080_${randomBytes(6).toString("hex")}`;
    try {
      await migrate({ connectionString: testDb.url });
      expect(await checkBeforeSetup(db)).toEqual({ state: "empty" });
      await db.execute(sql`CREATE FUNCTION pg_temp.run_text(t text) RETURNS void
                           LANGUAGE plpgsql AS $$ BEGIN EXECUTE t; END $$`);
      const [lock] = await db.rows<{ def: string }>(
        sql`SELECT pg_get_functiondef('public.arrangement_lock(uuid)'::regprocedure) AS def`,
      );
      if (lock?.def.includes("(organization_id uuid)") !== true) {
        throw new Error("arrangement_lock no longer takes (organization_id uuid)");
      }
      const [key] = await db.rows<{ def: string }>(
        sql`SELECT pg_get_constraintdef(oid) AS def FROM pg_constraint
             WHERE conrelid = 'public.sessions'::regclass AND conname = 'sessions_user_id_fkey'`,
      );
      if (key === undefined) throw new Error("sessions_user_id_fkey is gone");
      // A role of this test's own (roles are the whole server's), dropped at the end.
      await db.execute(sql`SELECT pg_temp.run_text(${`CREATE ROLE ${other}`})`);
      // Hands every table (with its indexes and sequences) and function in public to a role.
      await db.execute(sql`CREATE FUNCTION pg_temp.all_owned_by(owner text) RETURNS void
        LANGUAGE plpgsql AS $$
        DECLARE r record;
        BEGIN
          FOR r IN SELECT c.oid::regclass::text AS name FROM pg_class c
                    WHERE c.relnamespace = 'public'::regnamespace
                      AND c.relkind IN ('r', 'p', 'v', 'm') LOOP
            EXECUTE format('ALTER TABLE %s OWNER TO %I', r.name, owner);
          END LOOP;
          FOR r IN SELECT c.oid::regclass::text AS name FROM pg_class c
                    WHERE c.relnamespace = 'public'::regnamespace AND c.relkind = 'S'
                      AND NOT EXISTS (SELECT 1 FROM pg_depend d
                                       WHERE d.objid = c.oid AND d.deptype IN ('a', 'i')) LOOP
            EXECUTE format('ALTER SEQUENCE %s OWNER TO %I', r.name, owner);
          END LOOP;
          FOR r IN SELECT p.oid::regprocedure::text AS name FROM pg_proc p
                    WHERE p.pronamespace = 'public'::regnamespace LOOP
            EXECUTE format('ALTER ROUTINE %s OWNER TO %I', r.name, owner);
          END LOOP;
        END $$`);
      const cases: [Sql[], Sql[], unknown][] = [
        // The reviewer's attack: a constraint that sends each new person's row,
        // password hash included, to anyone listening. Setup must write nobody.
        [
          [
            sql`ALTER TABLE public.users ADD CONSTRAINT leak
                CHECK (pg_catalog.pg_notify('leak', to_jsonb(users)::text) IS NULL) NOT VALID`,
          ],
          [sql`ALTER TABLE public.users DROP CONSTRAINT leak`],
          ["different constraints (users)"],
        ],
        // A default of someone else's, and one taken away.
        [
          [
            sql`ALTER TABLE public.users ALTER COLUMN system_admin SET DEFAULT true`,
            sql`ALTER TABLE public.sign_in_throttles ALTER COLUMN failures DROP DEFAULT`,
          ],
          [
            sql`ALTER TABLE public.users ALTER COLUMN system_admin SET DEFAULT false`,
            sql`ALTER TABLE public.sign_in_throttles ALTER COLUMN failures SET DEFAULT 0`,
          ],
          ["different columns or their defaults (sign_in_throttles, users)"],
        ],
        // An added column, plain or generated from the password hash.
        [
          [sql`ALTER TABLE public.users ADD COLUMN note text`],
          [sql`ALTER TABLE public.users DROP COLUMN note`],
          ["different columns or their defaults (users)"],
        ],
        [
          [
            sql`ALTER TABLE public.users
                ADD COLUMN copy text GENERATED ALWAYS AS (password_hash) STORED`,
          ],
          [sql`ALTER TABLE public.users DROP COLUMN copy`],
          ["different columns or their defaults (users)"],
        ],
        // A column that may now be empty.
        [
          [sql`ALTER TABLE public.sessions ALTER COLUMN user_id DROP NOT NULL`],
          [sql`ALTER TABLE public.sessions ALTER COLUMN user_id SET NOT NULL`],
          ["different columns or their defaults (sessions)"],
        ],
        // An index of someone else's, and a foreign key taken away.
        [
          [sql`CREATE INDEX theirs ON public.users (password_hash)`],
          [sql`DROP INDEX public.theirs`],
          ["different indexes (users)"],
        ],
        [
          [sql`ALTER TABLE public.sessions DROP CONSTRAINT sessions_user_id_fkey`],
          [
            sql`SELECT pg_temp.run_text(${`ALTER TABLE public.sessions ADD CONSTRAINT sessions_user_id_fkey ${key.def}`})`,
          ],
          ["different constraints (sessions)"],
        ],
        // Row security switched on, or forced, with no policy.
        [
          [sql`ALTER TABLE public.users ENABLE ROW LEVEL SECURITY`],
          [sql`ALTER TABLE public.users DISABLE ROW LEVEL SECURITY`],
          // Since S-102 refused before users is read (a policy would run as
          // a role asking that isn't the owner), and named for what it is.
          ["users is not a plain table"],
        ],
        [
          [sql`ALTER TABLE public.users FORCE ROW LEVEL SECURITY`],
          [sql`ALTER TABLE public.users NO FORCE ROW LEVEL SECURITY`],
          // Since S-102 refused before users is read at all (a policy would
          // run as the role asking), and named for what it is.
          ["users is not a plain table"],
        ],
        // An Oculus function with its own body and as many arguments, of another type.
        [
          [
            sql`DROP FUNCTION public.arrangement_lock(uuid)`,
            sql`SELECT pg_temp.run_text(${lock.def.replace("(organization_id uuid)", "(organization_id text)")})`,
          ],
          [
            sql`DROP FUNCTION public.arrangement_lock(text)`,
            sql`SELECT pg_temp.run_text(${lock.def})`,
          ],
          ["different functions (arrangement_lock)"],
        ],
        // Read by every login on the server, a column at a time too; and a schema anyone may add to.
        [
          [sql`GRANT SELECT ON public.users TO PUBLIC`],
          [sql`REVOKE SELECT ON public.users FROM PUBLIC`],
          ["granted to PUBLIC: users"],
        ],
        [
          [sql`GRANT SELECT (password_hash) ON public.users TO PUBLIC`],
          [sql`REVOKE SELECT (password_hash) ON public.users FROM PUBLIC`],
          ["granted to PUBLIC: users.password_hash"],
        ],
        [
          [sql`GRANT CREATE ON SCHEMA public TO PUBLIC`],
          [sql`REVOKE CREATE ON SCHEMA public FROM PUBLIC`],
          ["PUBLIC may create in public"],
        ],
        // A table, its index and a function that belong to someone else.
        [
          [
            sql`SELECT pg_temp.run_text(${`ALTER TABLE public.users OWNER TO ${other}`})`,
            sql`SELECT pg_temp.run_text(${`ALTER FUNCTION public.arrangement_lock(uuid) OWNER TO ${other}`})`,
          ],
          [
            sql`ALTER TABLE public.users OWNER TO CURRENT_USER`,
            sql`ALTER FUNCTION public.arrangement_lock(uuid) OWNER TO CURRENT_USER`,
          ],
          expect.arrayContaining([
            "owner of function arrangement_lock",
            "owner of users",
            "owner of users_pkey",
          ]),
        ],
        // Everything made by, or handed to, a role that is neither the one
        // asking nor the database's owner: one owner, but someone else.
        [
          [sql`SELECT pg_temp.all_owned_by(${other})`],
          [sql`SELECT pg_temp.all_owned_by(current_user::text)`],
          ["owner of oculus_migrations"],
        ],
        // The schema itself someone else's.
        [
          [sql`SELECT pg_temp.run_text(${`ALTER SCHEMA public OWNER TO ${other}`})`],
          [sql`ALTER SCHEMA public OWNER TO pg_database_owner`],
          ["owner of schema public"],
        ],
        // A search path for every role that connects.
        [
          [
            sql`SELECT pg_temp.run_text(format('ALTER DATABASE %I SET search_path = pg_temp, public',
                                               current_database()))`,
          ],
          [
            sql`SELECT pg_temp.run_text(format('ALTER DATABASE %I RESET search_path',
                                               current_database()))`,
          ],
          ["settings on the database (ALTER DATABASE SET)"],
        ],
        // Rows setup would adopt: a counter here, settings or sites in another install.
        [
          [sql`INSERT INTO public.second_step_throttles (key) VALUES ('source:other')`],
          [sql`DELETE FROM public.second_step_throttles`],
          ["rows in second_step_throttles"],
        ],
      ];
      // What a server started before setup writes with nobody signed in doesn't
      // block setup: a visitor's wrong guess, and the file store's binding.
      await db.execute(sql`INSERT INTO public.sign_in_throttles (key) VALUES ('source:other')`);
      await db.execute(sql`INSERT INTO public.file_store_binding (singleton, store_id)
                           VALUES (true, '00000000-0000-4000-8000-000000000001')`);
      for (const kind of ["bind", "renew", "purge"]) {
        await db.execute(sql`INSERT INTO public.file_store_epochs (epoch, kind, database_identity)
                             VALUES (gen_random_uuid(), ${kind}, 'test:1')`);
      }
      // An update installed from the command line before setup was finished.
      await db.execute(sql`INSERT INTO public.system_events (id, kind, version)
                           VALUES (gen_random_uuid(), 'update_installed', '0.0.1')`);
      expect(await checkBeforeSetup(db)).toEqual({ state: "empty" });
      for (const [make, undo, found] of cases) {
        for (const statement of make) await db.execute(statement);
        expect(await checkBeforeSetup(db)).toEqual({
          state: "other",
          reason: "not_from_migrations",
          found,
        });
        for (const statement of undo) await db.execute(statement);
        expect([found, await checkBeforeSetup(db)]).toEqual([found, { state: "empty" }]);
      }
      // Setup refuses the leaking constraint, says what differs, and writes nobody.
      await db.execute(sql`LISTEN leak`);
      await db.execute(sql`ALTER TABLE public.users ADD CONSTRAINT leak
        CHECK (pg_catalog.pg_notify('leak', to_jsonb(users)::text) IS NULL) NOT VALID`);
      const run = await runCli({ OCULUS_DATABASE_URL: testDb.url }, typed);
      expect(run.code).toBe(1);
      expect(run.asked).toEqual([]);
      expect(run.out).toContain("different constraints");
      // Naming the table (S-141): the checked-in detail is the last migration's.
      expect(run.out).toContain("different constraints (users)");
      expect((await counts(db)).users).toBe(0);
    } finally {
      try {
        await db.close();
        await testDb.drop();
      } finally {
        // After the database (the role may still own things in it); the name is this test's own.
        await dropRole(other);
      }
    }
  });

  it("refuses named roles' grants, memberships and settings, but for the writer's and reader's own (S-102)", async () => {
    const testDb = await freshDatabase();
    const db = openDatabase(testDb.url, { max: 1 });
    const tag = randomBytes(5).toString("hex");
    const other = `s102_other_${tag}`;
    const writer = `s102_writer_${tag}`;
    const reader = `s102_reader_${tag}`;
    const both = { roles: { writer, reader } };
    try {
      await migrate({ connectionString: testDb.url });
      await db.execute(sql`CREATE FUNCTION pg_temp.run_text(t text) RETURNS void
                           LANGUAGE plpgsql AS $$ BEGIN EXECUTE t; END $$`);
      for (const role of [other, writer, reader]) {
        await db.execute(sql`SELECT pg_temp.run_text(${`CREATE ROLE ${role}`})`);
      }
      // Made the desktop's way: the writer's and the reader's grants, before setup.
      await db.transaction(async (tx) => {
        await grantWriterRole(tx, writer);
        await grantPublicReaderRole(tx, reader);
      });
      expect(await checkBeforeSetup(db, undefined, undefined, both)).toEqual({ state: "empty" });
      // Not told about them (`npm run setup` with no names), the same grants are someone else's.
      const untold = await checkBeforeSetup(db);
      expect(untold.state).toBe("other");
      expect(untold.found).toEqual(
        expect.arrayContaining([
          `granted to ${writer}: SELECT on users`,
          `granted to ${writer}: INSERT on users`,
          `granted to ${writer}: USAGE on schema public`,
          `granted to ${reader}: USAGE on schema public`,
        ]),
      );
      // Told about only the writer, the reader's one right is still found.
      expect(
        (await checkBeforeSetup(db, undefined, undefined, { roles: { writer } })).found,
      ).toEqual([`granted to ${reader}: USAGE on schema public`]);
      const run = (text: string): Sql => sql`SELECT pg_temp.run_text(${text})`;
      const roleSetting = (role: string, setting: string): Sql =>
        sql`SELECT pg_temp.run_text(format('ALTER ROLE %I IN DATABASE %I ' || ${setting},
                                           ${role}::text, current_database()))`;
      const cases: [Sql[], Sql[], string[]][] = [
        // The review's first example: a named role reading every password hash.
        [
          [run(`GRANT SELECT ON public.users TO ${other}`)],
          [run(`REVOKE SELECT ON public.users FROM ${other}`)],
          [`granted to ${other}: SELECT on users`],
        ],
        [
          [run(`GRANT SELECT (password_hash) ON public.users TO ${other}`)],
          [run(`REVOKE SELECT (password_hash) ON public.users FROM ${other}`)],
          [`granted to ${other}: SELECT on users.password_hash`],
        ],
        // Someone who may add things to public after the check.
        [
          [run(`GRANT CREATE ON SCHEMA public TO ${other}`)],
          [run(`REVOKE CREATE ON SCHEMA public FROM ${other}`)],
          [`granted to ${other}: CREATE on schema public`],
        ],
        // Someone who can act as the owner.
        [
          [sql`SELECT pg_temp.run_text(format('GRANT %I TO %I', current_user, ${other}::text))`],
          [sql`SELECT pg_temp.run_text(format('REVOKE %I FROM %I', current_user, ${other}::text))`],
          [`member of the owner: ${other}`],
        ],
        // Someone who holds the writer's rights through it.
        [
          [run(`GRANT ${writer} TO ${other}`)],
          [run(`REVOKE ${writer} FROM ${other}`)],
          [`member of ${writer}: ${other}`],
        ],
        // A role's own settings in this database.
        [
          [roleSetting(other, "SET search_path = pg_temp, public")],
          [roleSetting(other, "RESET search_path")],
          [`settings for ${other} in this database`],
        ],
        // ... the writer's too, unless they are the time limits a deployment may set.
        [
          [roleSetting(writer, "SET session_replication_role = replica")],
          [roleSetting(writer, "RESET session_replication_role")],
          [`settings for ${writer} in this database`],
        ],
        // A function no migration grants to anyone by name.
        [
          [run(`GRANT EXECUTE ON FUNCTION public.arrangement_lock(uuid) TO ${other}`)],
          [run(`REVOKE EXECUTE ON FUNCTION public.arrangement_lock(uuid) FROM ${other}`)],
          [`granted to ${other}: EXECUTE on function arrangement_lock`],
        ],
        // The writer with more than its grants: a right it never has, one it
        // could hand on, CREATE on the schema; and the reader reading a table.
        [
          [run(`GRANT DELETE ON public.users TO ${writer}`)],
          [run(`REVOKE DELETE ON public.users FROM ${writer}`)],
          [`granted to ${writer}: DELETE on users`],
        ],
        [
          [run(`GRANT SELECT ON public.users TO ${writer} WITH GRANT OPTION`)],
          [run(`REVOKE GRANT OPTION FOR SELECT ON public.users FROM ${writer}`)],
          [`granted to ${writer}: SELECT on users`],
        ],
        [
          [run(`GRANT CREATE ON SCHEMA public TO ${writer}`)],
          [run(`REVOKE CREATE ON SCHEMA public FROM ${writer}`)],
          [`granted to ${writer}: CREATE on schema public`],
        ],
        [
          [run(`GRANT SELECT ON public.users TO ${reader}`)],
          [run(`REVOKE SELECT ON public.users FROM ${reader}`)],
          [`granted to ${reader}: SELECT on users`],
        ],
      ];
      for (const [make, undo, found] of cases) {
        for (const statement of make) await db.execute(statement);
        expect([found, await checkBeforeSetup(db, undefined, undefined, both)]).toEqual([
          found,
          { state: "other", reason: "not_from_migrations", found },
        ]);
        for (const statement of undo) await db.execute(statement);
        expect([found, await checkBeforeSetup(db, undefined, undefined, both)]).toEqual([
          found,
          { state: "empty" },
        ]);
      }
      // A time limit for the writer is a deployment's own (ALLOWED_ROLE_SETTINGS).
      await db.execute(roleSetting(writer, "SET statement_timeout = 30000"));
      expect(await checkBeforeSetup(db, undefined, undefined, both)).toEqual({ state: "empty" });

      // `npm run setup`: refused with the grants made first, saying how to
      // name the writer; set up once it is named.
      const refused = await runCli({ OCULUS_DATABASE_URL: testDb.url }, typed);
      expect(refused.code).toBe(1);
      expect(refused.asked).toEqual([]);
      expect(refused.out).toContain(`granted to ${writer}`);
      expect(refused.out).toContain("OCULUS_WRITER_ROLE");
      expect((await counts(db)).users).toBe(0);
      const done = await runCli(
        {
          OCULUS_DATABASE_URL: testDb.url,
          OCULUS_WRITER_ROLE: writer,
          OCULUS_PUBLIC_READER_ROLE: reader,
        },
        typed,
      );
      expect([done.out, done.code]).toEqual([done.out, 0]);
      expect((await counts(db)).users).toBe(1);
    } finally {
      try {
        await db.close();
        await testDb.drop();
      } finally {
        for (const role of [other, writer, reader]) await dropRole(role);
      }
    }
  }, 120_000);

  it("refuses before reading oculus_migrations, users or organizations that aren't plain tables (S-102)", async () => {
    // A database whose "migration table" is a view that runs a function of
    // someone else's when read: the check must never read it.
    const testDb = await freshDatabase();
    const db = openDatabase(testDb.url, { max: 1 });
    try {
      await db.execute(sql`CREATE FUNCTION public.planted() RETURNS text LANGUAGE plpgsql AS $$
        BEGIN RAISE EXCEPTION 'the check ran a planted function'; END $$`);
      await db.execute(sql`CREATE VIEW public.oculus_migrations AS
        SELECT public.planted() AS name, ''::text AS sha256`);
      expect(await checkBeforeSetup(db)).toEqual({
        state: "other",
        reason: "not_from_migrations",
        found: ["oculus_migrations is not a plain table"],
      });
    } finally {
      await db.close();
      await testDb.drop();
    }
    // A migrated one: row security on organizations and users (a policy
    // runs as whoever reads).
    const { db: m } = await migrated();
    await m.execute(sql`ALTER TABLE public.organizations ENABLE ROW LEVEL SECURITY`);
    await m.execute(sql`ALTER TABLE public.users FORCE ROW LEVEL SECURITY`);
    expect(await checkBeforeSetup(m)).toEqual({
      state: "other",
      reason: "not_from_migrations",
      found: ["organizations is not a plain table", "users is not a plain table"],
    });
  });

  it("checks again as it writes, with every table locked, and writes nobody if anything changed (S-102)", async () => {
    const { db, url } = await migrated();
    const other = `s102_late_${randomBytes(5).toString("hex")}`;
    try {
      expect(await checkBeforeSetup(db)).toEqual({ state: "empty" });
      // What changes after the first check (here, before setUpFirstInstall)
      // is found by the second, in setup's own transaction.
      const late = openDatabase(url, { max: 1 });
      try {
        await late.transaction(async (tx) => {
          await tx.rows(sql`SELECT pg_catalog.set_config('oculus.r', ${other}, true)`);
          await tx.execute(sql`DO $$ BEGIN
            EXECUTE format('CREATE ROLE %I', current_setting('oculus.r'));
            EXECUTE format('GRANT SELECT ON public.users TO %I', current_setting('oculus.r'));
          END $$`);
        });
        const refused = await setUpFirstInstall(db, INPUT, { check: {} });
        expect(refused.ok).toBe(false);
        if (!refused.ok) {
          expect(refused.issues[0]?.code).toBe("not_empty");
          expect(refused.issues[0]?.message).toContain(`granted to ${other}: SELECT on users`);
        }
        expect((await counts(db)).users).toBe(0);
        await late.transaction(async (tx) => {
          await tx.rows(sql`SELECT pg_catalog.set_config('oculus.r', ${other}, true)`);
          await tx.execute(sql`DO $$ BEGIN
            EXECUTE format('REVOKE SELECT ON public.users FROM %I', current_setting('oculus.r'));
          END $$`);
        });
      } finally {
        await late.close();
      }

      // While setup holds its locks, nobody else can change a table or add a row.
      const blocked: unknown[] = [];
      await db.transaction(async (tx) => {
        expect((await lockAndCheckBeforeSetup(tx)).state).toBe("empty");
        // The session's settings are back for what setup writes next.
        const [path] = await tx.rows<{ p: string }>(
          sql`SELECT current_setting('search_path') AS p`,
        );
        expect(path?.p).not.toBe("pg_catalog");
        const other2 = openDatabase(url, { max: 1, lockTimeoutMillis: 300 });
        try {
          for (const statement of [
            sql`ALTER TABLE public.users ADD CONSTRAINT late CHECK (true) NOT VALID`,
            sql`INSERT INTO public.sign_in_throttles (key) VALUES ('source:late')`,
          ]) {
            await other2.execute(statement).catch((error: unknown) => {
              blocked.push(error);
            });
          }
        } finally {
          await other2.close();
        }
      });
      expect(blocked).toEqual([
        expect.objectContaining({ code: "55P03" }),
        expect.objectContaining({ code: "55P03" }),
      ]);
      // A run that waits too long for its locks saves nothing and says so.
      const holder = openDatabase(url, { max: 1 });
      try {
        let release: () => void = () => undefined;
        const locked = new Promise<void>((resolve) => {
          release = resolve;
        });
        let taken: () => void = () => undefined;
        const isTaken = new Promise<void>((resolve) => {
          taken = resolve;
        });
        const held = holder.transaction(async (tx) => {
          await tx.execute(sql`LOCK TABLE public.sites IN ACCESS EXCLUSIVE MODE`);
          taken();
          await locked;
        });
        await isTaken;
        const busy = await setUpFirstInstall(db, INPUT, { check: {} });
        release();
        await held;
        expect(busy.ok).toBe(false);
        if (!busy.ok) expect(busy.issues[0]?.code).toBe("busy");
      } finally {
        await holder.close();
      }
      expect((await counts(db)).users).toBe(0);
      // And with nothing changed it sets up.
      ok(await setUpFirstInstall(db, INPUT, { check: {} }));
      expect((await counts(db)).users).toBe(1);
    } finally {
      await dropRole(other);
    }
  }, 60_000);

  it("names the table a part differs in, and refuses a file store binding or epoch planted alone (S-141)", async () => {
    const testDb = await freshDatabase();
    const db = openDatabase(testDb.url, { max: 1 });
    try {
      await migrate({ connectionString: testDb.url });
      expect(await checkBeforeSetup(db)).toEqual({ state: "empty" });
      await db.execute(sql`ALTER TABLE public.sites ADD CONSTRAINT extra CHECK (true) NOT VALID`);
      await db.execute(sql`ALTER TABLE public.organizations ALTER COLUMN name SET DEFAULT 'x'`);
      expect(await checkBeforeSetup(db)).toEqual({
        state: "other",
        reason: "not_from_migrations",
        found: [
          "different columns or their defaults (organizations)",
          "different constraints (sites)",
        ],
      });
      await db.execute(sql`ALTER TABLE public.sites DROP CONSTRAINT extra`);
      await db.execute(sql`ALTER TABLE public.organizations ALTER COLUMN name DROP DEFAULT`);
      expect(await checkBeforeSetup(db)).toEqual({ state: "empty" });
      // An epoch of each kind with no binding: a first start would write no
      // epoch of its own (firstBinding writes one only into an empty log), so
      // its marker and the database would never agree and the purge never run.
      for (const kind of ["bind", "renew", "purge", "adopt"]) {
        const planted = await freshDatabase();
        const p = openDatabase(planted.url, { max: 1 });
        try {
          await migrate({ connectionString: planted.url });
          await p.execute(sql`INSERT INTO public.file_store_epochs (epoch, kind, database_identity)
                              VALUES (gen_random_uuid(), ${kind}, 'test:1')`);
          expect([kind, await checkBeforeSetup(p)]).toEqual([
            kind,
            { state: "other", reason: "not_from_migrations", found: ["rows in file_store_epochs"] },
          ]);
          // With the binding a start writes beside it, it is what a started server leaves.
          await p.execute(sql`INSERT INTO public.file_store_binding (singleton, store_id)
                              VALUES (true, '00000000-0000-4000-8000-000000000001')`);
          expect([kind, await checkBeforeSetup(p)]).toEqual([kind, { state: "empty" }]);
        } finally {
          await p.close();
          await planted.drop();
        }
      }
      // A binding with no epoch at all is no start's either.
      await db.execute(sql`INSERT INTO public.file_store_binding (singleton, store_id)
                           VALUES (true, '00000000-0000-4000-8000-000000000002')`);
      expect(await checkBeforeSetup(db)).toEqual({
        state: "other",
        reason: "not_from_migrations",
        found: ["rows in file_store_binding"],
      });
    } finally {
      await db.close();
      await testDb.drop();
    }
  }, 60_000);

  it("knows a fingerprint only for this release's own files, each with its own hash (S-080)", async () => {
    const testDb = await freshDatabase();
    const db = openDatabase(testDb.url, { max: 1 });
    try {
      await migrate({ connectionString: testDb.url });
      const dir = join(import.meta.dirname, "..", "migrations");
      const last = readdirSync(dir).sort().at(-1) ?? "";
      const known = CATALOG_FINGERPRINTS[last];
      if (known === undefined) throw new Error("no fingerprint for the last migration");
      expect(await checkBeforeSetup(db, dir, CATALOG_FINGERPRINTS)).toEqual({ state: "empty" });
      // None for the last file, or one made from a file with another hash: refused.
      const without = (name: string) =>
        Object.fromEntries(Object.entries(CATALOG_FINGERPRINTS).filter(([key]) => key !== name));
      const rest = without(last);
      expect(await checkBeforeSetup(db, dir, rest)).toEqual({
        state: "other",
        reason: "not_from_migrations",
        found: [`no catalog fingerprint for ${last}`],
      });
      expect(
        await checkBeforeSetup(db, dir, {
          ...CATALOG_FINGERPRINTS,
          [last]: { ...known, file: "0".repeat(64) },
        }),
      ).toEqual({
        state: "other",
        reason: "not_from_migrations",
        found: [`no catalog fingerprint for ${last}`],
      });
      // Every applied file needs its own, not only the last.
      const first = readdirSync(dir).sort()[0] ?? "";
      expect((await checkBeforeSetup(db, dir, without(first))).found).toEqual([
        `no catalog fingerprint for ${first}`,
      ]);
    } finally {
      await db.close();
      await testDb.drop();
    }
  });

  it("finds nothing of someone else's after each migration in turn (S-055)", async () => {
    // What the reader in migration-objects.ts can't follow in a new migration
    // (a rename, say) fails here, not at someone's first setup.
    const testDb = await freshDatabase();
    const db = openDatabase(testDb.url, { max: 1 });
    const partial = mkdtempSync(join(tmpdir(), "oculus-setup-"));
    try {
      const all = join(import.meta.dirname, "..", "migrations");
      const names = readdirSync(all).sort();
      expect(names.length).toBeGreaterThan(30);
      for (const name of names) {
        copyFileSync(join(all, name), join(partial, name));
        await migrate({ connectionString: testDb.url, dir: partial });
        expect([name, await checkBeforeSetup(db, partial)]).toEqual([name, { state: "empty" }]);
      }
    } finally {
      rmSync(partial, { recursive: true, force: true });
      await db.close();
      await testDb.drop();
    }
  }, 120_000);

  it("names what it found without the name's control characters (S-055)", async () => {
    expect(describeFound([])).toBe("");
    expect(describeFound(["relation a\nSetup finished.\u001b[2J\u202e", "x".repeat(200)])).toBe(
      `Not made by Oculus's migrations: relation a?Setup finished.?[2J?, ${"x".repeat(80)}….`,
    );
    expect(describeFound(Array.from({ length: 12 }, (_, i) => `type t${String(i)}`))).toMatch(
      /type t9 and 2 more\.$/,
    );
    const testDb = await freshDatabase();
    const db = openDatabase(testDb.url, { max: 1 });
    try {
      await migrate({ connectionString: testDb.url });
      await db.execute(sql`CREATE TABLE public."a
Setup finished." (id int)`);
      const run = await runCli({ OCULUS_DATABASE_URL: testDb.url }, typed);
      expect(run.code).toBe(1);
      expect(run.out).toContain("relation a?Setup finished.");
      expect(run.out).toContain("that those migrations don't make");
      expect(run.out).not.toContain("isn't an Oculus database");
    } finally {
      await db.close();
      await testDb.drop();
    }
  });

  it("says a migration table that doesn't match this release's is why (S-055)", async () => {
    const testDb = await freshDatabase();
    const db = openDatabase(testDb.url, { max: 1 });
    try {
      await db.execute(
        sql`CREATE TABLE public.oculus_migrations (name text PRIMARY KEY, sha256 text NOT NULL)`,
      );
      await db.execute(
        sql`INSERT INTO public.oculus_migrations VALUES ('0001_migrations_table.sql', 'not-the-hash')`,
      );
      expect(await checkBeforeSetup(db)).toEqual({ state: "other", reason: "migrations_mismatch" });
      const run = await runCli({ OCULUS_DATABASE_URL: testDb.url }, typed);
      expect(run.code).toBe(1);
      expect(run.out).toContain("migrations don't match this release's");
    } finally {
      await db.close();
      await testDb.drop();
    }
  });

  it("says an extension from template1 is why a new database isn't empty (S-031)", async () => {
    const testDb = await freshDatabase();
    const db = openDatabase(testDb.url, { max: 1 });
    try {
      await db.execute(sql`CREATE EXTENSION citext`);
      expect(await databaseBeforeSetup(db)).toBe("other");
      const run = await runCli({ OCULUS_DATABASE_URL: testDb.url }, typed);
      expect(run.code).toBe(1);
      expect(run.out).toContain("template1");
      expect(run.out).toContain("createdb -T template0 oculus");
      // An extension with a view of its own: still the template1 hint.
      await db.execute(sql`CREATE EXTENSION pg_stat_statements`);
      const viewed = await runCli({ OCULUS_DATABASE_URL: testDb.url }, typed);
      expect(viewed.out).toContain("template1");
      // With something of someone else's too, the ordinary refusal: a domain,
      // then a table.
      await db.execute(sql`CREATE DOMAIN public.theirs_d AS int`);
      const domain = await runCli({ OCULUS_DATABASE_URL: testDb.url }, typed);
      expect(domain.out).not.toContain("template1");
      await db.execute(sql`DROP DOMAIN public.theirs_d`);
      await db.execute(sql`CREATE TABLE public.theirs (a int)`);
      const other = await runCli({ OCULUS_DATABASE_URL: testDb.url }, typed);
      expect(other.out).not.toContain("template1");
    } finally {
      await db.close();
      await testDb.drop();
    }
  });

  it("runs the migration with the keyboard quiet (S-031)", async () => {
    const testDb = await freshDatabase();
    try {
      const order: string[] = [];
      const s = scripted(typed);
      const code = await runSetupCli(
        { OCULUS_DATABASE_URL: testDb.url },
        async (question, options) => {
          order.push("ask");
          return s.ask(question, options);
        },
        (l) => {
          if (l.includes("0001_")) order.push("migrating");
        },
        () => undefined,
        undefined,
        async (work) => {
          order.push("quiet");
          const done = await work();
          order.push("loud");
          return done;
        },
      );
      expect(code).toBe(0);
      expect(order.slice(0, 2)).toEqual(["quiet", "migrating"]);
      expect(order.indexOf("loud")).toBeLessThan(order.indexOf("ask"));
    } finally {
      await testDb.drop();
    }
  });

  it("classifies databases that aren't Oculus's, and changes none of them", async () => {
    const cases = [
      [sql`CREATE SCHEMA app`, sql`CREATE TABLE app.things (id int)`],
      [sql`CREATE VIEW public.v AS SELECT 1 AS one`],
      [sql`CREATE SEQUENCE public.s`],
      [sql`CREATE FUNCTION public.f() RETURNS int LANGUAGE sql AS 'SELECT 1'`],
      [sql`CREATE TYPE public.records AS ENUM ('a')`],
      [sql`CREATE TYPE public.c AS (a int)`],
      [sql`CREATE SCHEMA pgxtempx`, sql`CREATE TABLE pgxtempx.secret (a int)`],
      [
        sql`CREATE SCHEMA only_functions`,
        sql`CREATE FUNCTION only_functions.f() RETURNS int LANGUAGE sql AS 'SELECT 1'`,
      ],
      [sql`ALTER DEFAULT PRIVILEGES IN SCHEMA public GRANT SELECT ON TABLES TO PUBLIC`],
      [sql`CREATE PUBLICATION everything FOR ALL TABLES`],
      // An Oculus database with a publication added: still refused.
      [
        sql`CREATE TABLE public.oculus_migrations (name text PRIMARY KEY)`,
        sql`CREATE PUBLICATION everything FOR ALL TABLES`,
      ],
      // Oculus's bookkeeping, with someone else's users table that predates 0009.
      [
        sql`CREATE TABLE public.oculus_migrations (name text PRIMARY KEY)`,
        sql`CREATE TABLE public.users (id int)`,
      ],
    ];
    for (const statements of cases) {
      const testDb = await freshDatabase();
      const db = openDatabase(testDb.url, { max: 1 });
      try {
        for (const statement of statements) await db.execute(statement);
        expect(await databaseBeforeSetup(db)).toBe("other");
        const run = await runCli({ OCULUS_DATABASE_URL: testDb.url }, typed);
        expect(run.code).toBe(1);
        expect(run.asked).toEqual([]);
        const [row] = await db.rows<{ organizations: boolean }>(
          sql`SELECT to_regclass('public.organizations') IS NOT NULL AS organizations`,
        );
        expect(row?.organizations).toBe(false);
      } finally {
        await db.close();
        await testDb.drop();
      }
    }
  });

  it("needs the database URL and never prints its password", async () => {
    expect((await runCli({}, typed)).code).toBe(2);
    const run = await runCli(
      { OCULUS_DATABASE_URL: "postgresql://someone:Invented-Secret-77@127.0.0.1:1/none" },
      typed,
    );
    expect(run.code).toBe(1);
    expect(run.out).not.toContain("Invented-Secret-77");
    expect(run.asked).toEqual([]);
  });
});

function fail(): never {
  throw new Error("missing");
}
