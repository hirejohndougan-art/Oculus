// Setup on a shared host that owns schema `public` (D-225), rebuilt as
// SiteGround lays a database out: a hidden admin role owns the database, a
// "root" role owns `public`, and every linked user (the owner Oculus migrates
// as, and the writer) is granted USAGE and CREATE on `public` and CONNECT,
// CREATE and TEMPORARY on the database, with nothing for PUBLIC. The owner
// is a plain login role with no memberships. With OCULUS_HOST_MANAGED_SCHEMA
// off (the default) setup refuses, as before; with it on, setup runs end to
// end as the plain owner, still refuses anything else (another role's
// grants or objects, CREATE for PUBLIC), and the writer's own CREATE is
// still refused by D-067, whose message names the REVOKE to ask the host for.
import { randomBytes } from "node:crypto";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { contentsOf } from "./backup-catalog.js";
import { openDatabase, type Database, type Queryable } from "./client.js";
import { checkBeforeSetup } from "./first-setup.js";
import { runGrantCli } from "./grant-cli.js";
import { foreignOwnedObjects } from "./host-writer-create.js";
import { migrate, MigrationError } from "./migrate.js";
import {
  checkPublicReaderConnection,
  checkWriterConnection,
  createRevokesFor,
  grantWriterRole,
} from "./roles.js";
import { runSetupCli, type Ask } from "./setup-cli.js";
import { sql } from "./sql.js";
import { freshDatabase, testServerUrl, type TestDatabase } from "./test-database.fixtures.js";

const PASSWORD = "Invented lighthouse orchard ferry 1911";
const TYPED = [
  "Invented County Historical Society",
  "Invented Digital Archive",
  "Ada Invented",
  "first.admin@example.org",
  "America/Chicago",
  PASSWORD,
  PASSWORD,
];

const tag = randomBytes(4).toString("hex");
const root = `d222_root_${tag}`;
const admin = `d222_admin_${tag}`;
const owner = `d222_owner_${tag}`;
const writer = `d222_writer_${tag}`;
const other = `d222_other_${tag}`;
const reader = `d222_reader_${tag}`;
const ROLES = [root, admin, owner, writer, other, reader];
const made: TestDatabase[] = [];

/** Runs one statement whose names (`%I`, in order) are quoted by format(). */
async function run(q: Queryable, statement: string, ...names: string[]): Promise<void> {
  await q.rows(sql`SELECT set_config('oculus_test.statement', ${statement}, true),
                          set_config('oculus_test.names', ${JSON.stringify(names)}, true)`);
  await q.execute(sql`DO $$
    DECLARE n text[] := ARRAY(SELECT jsonb_array_elements_text(current_setting('oculus_test.names')::jsonb));
    BEGIN
      EXECUTE format(current_setting('oculus_test.statement'), VARIADIC n);
    END $$`);
}

function urlAs(url: string, role: string): string {
  const u = new URL(url);
  u.username = role;
  u.password = "";
  return u.toString();
}

/** A new database laid out as SiteGround lays one out. */
async function siteGroundDatabase(): Promise<TestDatabase> {
  const testDb = await freshDatabase();
  made.push(testDb);
  const su = openDatabase(testDb.url, { max: 1 });
  try {
    await su.transaction(async (q) => {
      await run(q, "ALTER DATABASE %I OWNER TO %I", testDb.name, admin);
      await run(q, "REVOKE ALL ON DATABASE %I FROM PUBLIC", testDb.name);
      // Granted by the database's owner, the hidden admin.
      await run(
        q,
        "GRANT CONNECT, CREATE, TEMPORARY ON DATABASE %I TO %I, %I",
        testDb.name,
        owner,
        writer,
      );
      await run(q, "ALTER SCHEMA public OWNER TO %I", root);
      await run(q, "REVOKE ALL ON SCHEMA public FROM PUBLIC");
      // Granted by the schema's owner, root.
      await run(q, "GRANT USAGE, CREATE ON SCHEMA public TO %I, %I, %I", admin, owner, writer);
    });
    const [acl] = await su.rows<{ schema: string; database: string }>(sql`
      SELECT (SELECT nspacl::text FROM pg_namespace WHERE nspname = 'public') AS schema,
             (SELECT datacl::text FROM pg_database WHERE datname = current_database()) AS database`);
    // The layout seen on the real host.
    expect(acl?.schema).toBe(
      `{${root}=UC/${root},${admin}=UC/${root},${owner}=UC/${root},${writer}=UC/${root}}`,
    );
    expect(acl?.database).toBe(
      `{${admin}=CTc/${admin},${owner}=CTc/${admin},${writer}=CTc/${admin}}`,
    );
  } finally {
    await su.close();
  }
  return testDb;
}

async function setup(
  url: string,
  env: Record<string, string>,
): Promise<{ code: number; out: string; asked: number }> {
  const lines: string[] = [];
  const answers = [...TYPED];
  let asked = 0;
  const ask: Ask = () => {
    asked += 1;
    return Promise.resolve(answers.shift());
  };
  const code = await runSetupCli(
    { OCULUS_DATABASE_URL: url, ...env },
    ask,
    (l) => lines.push(l),
    (l) => lines.push(l),
  );
  return { code, out: lines.join("\n"), asked };
}

async function withDb<T>(url: string, work: (db: Database) => Promise<T>): Promise<T> {
  const db = openDatabase(url, { max: 1 });
  try {
    return await work(db);
  } finally {
    await db.close();
  }
}

beforeAll(async () => {
  await withDb(testServerUrl(), async (server) => {
    await server.transaction(async (q) => {
      await run(q, "CREATE ROLE %I NOLOGIN", root);
      await run(q, "CREATE ROLE %I NOLOGIN", admin);
      await run(q, "CREATE ROLE %I LOGIN", owner);
      await run(q, "CREATE ROLE %I LOGIN", writer);
      await run(q, "CREATE ROLE %I NOLOGIN", other);
      await run(q, "CREATE ROLE %I LOGIN", reader);
    });
  });
});

afterAll(async () => {
  for (const testDb of made.splice(0)) await testDb.drop();
  await withDb(testServerUrl(), async (server) => {
    for (const role of ROLES) {
      await server.transaction((q) => run(q, "DROP ROLE IF EXISTS %I", role));
    }
  });
});

describe("a public schema the host owns (D-225)", () => {
  it("leaves contentsOf's default (restore's check) as it was", async () => {
    const plain = await freshDatabase();
    made.push(plain);
    await withDb(plain.url, async (db) => {
      expect(await contentsOf(db)).toEqual({});
      expect(await contentsOf(db, { hostManagedSchema: true })).toEqual({});
    });
    const host = await siteGroundDatabase();
    await withDb(host.url, async (db) => {
      expect(await contentsOf(db)).toEqual({ public_schema_changes: 1 });
      expect(await contentsOf(db, { hostManagedSchema: true })).toEqual({});
    });
  });

  it("is refused by default, before anything is migrated, with a hint", async () => {
    const testDb = await siteGroundDatabase();
    const asOwner = urlAs(testDb.url, owner);
    const refused = await setup(asOwner, { OCULUS_WRITER_ROLE: writer });
    expect(refused.code).toBe(1);
    expect(refused.asked).toBe(0);
    expect(refused.out).toContain("OCULUS_HOST_MANAGED_SCHEMA=on");
    const migrated = await withDb(
      testDb.url,
      async (db) =>
        (await db.rows(sql`SELECT 1 FROM pg_class WHERE relname = 'oculus_migrations'`)).length,
    );
    expect(migrated).toBe(0);
    // Only on or off.
    expect((await setup(asOwner, { OCULUS_HOST_MANAGED_SCHEMA: "yes" })).code).toBe(2);
  });

  it("sets up end to end as the plain owner with the option on; the writer still needs the host's REVOKE", async () => {
    const testDb = await siteGroundDatabase();
    const asOwner = urlAs(testDb.url, owner);
    const done = await setup(asOwner, {
      OCULUS_HOST_MANAGED_SCHEMA: "on",
      OCULUS_WRITER_ROLE: writer,
    });
    expect([done.code, done.out]).toEqual([0, done.out]);
    expect(done.out).toContain("Done.");
    expect(done.out).not.toContain(PASSWORD);
    const revokes = [
      `REVOKE CREATE ON DATABASE ${testDb.name} FROM ${writer};`,
      `REVOKE CREATE ON SCHEMA public FROM ${writer};`,
    ];
    // Said once migrated, so the request to the host can go out at once.
    expect(done.out).toContain(revokes.join(" "));
    await withDb(asOwner, async (db) => {
      const [made] = await db.rows<{ users: number; owners: number }>(sql`
        SELECT (SELECT count(*)::int FROM public.users) AS users,
               (SELECT count(DISTINCT relowner)::int FROM pg_class
                 WHERE relnamespace = 'public'::regnamespace) AS owners`);
      expect(made).toEqual({ users: 1, owners: 1 });
      expect(await createRevokesFor(db, writer)).toEqual(revokes);
      // The writer's grants, made by the owner as db:grant does.
      await db.transaction((tx) => grantWriterRole(tx, writer).then(() => undefined));
    });
    // D-067 stays strict: the writer is refused, naming exactly what to revoke.
    const problems = await withDb(urlAs(testDb.url, writer), (db) => checkWriterConnection(db));
    expect(problems.map((p) => p.code)).toEqual(["database_create", "schema_create"]);
    expect(problems[0]?.message).toContain(revokes[0]);
    expect(problems[1]?.message).toContain(revokes[1]);
    // The owner can't take them away; the host (here, the superuser) can.
    await withDb(asOwner, async (db) => {
      await expect(
        db.transaction((q) => run(q, "REVOKE CREATE ON SCHEMA public FROM %I", writer)),
      ).resolves.toBeUndefined();
      expect(await createRevokesFor(db, writer)).toEqual(revokes);
    });
    await withDb(testDb.url, async (su) => {
      await su.transaction(async (q) => {
        await run(q, "REVOKE CREATE ON DATABASE %I FROM %I", testDb.name, writer);
        await run(q, "REVOKE CREATE ON SCHEMA public FROM %I", writer);
      });
    });
    expect(await withDb(urlAs(testDb.url, writer), (db) => checkWriterConnection(db))).toEqual([]);
  }, 120_000);

  it("still refuses other roles' grants and objects, and CREATE for PUBLIC", async () => {
    const testDb = await siteGroundDatabase();
    const asOwner = urlAs(testDb.url, owner);
    const options = { roles: { writer }, hostManagedSchema: true };
    await withDb(asOwner, async (db) => {
      expect(await checkBeforeSetup(db, undefined, undefined, options)).toEqual({ state: "empty" });
      await migrate({ connectionString: asOwner });
      expect(await checkBeforeSetup(db, undefined, undefined, options)).toEqual({ state: "empty" });
      // Off, the migrated database is refused for the host's schema.
      const off = await checkBeforeSetup(db, undefined, undefined, { roles: { writer } });
      expect(off.state).toBe("other");
      expect(off.found).toEqual(["owner of schema public"]);
    });
    await withDb(testDb.url, async (su) => {
      const cases: [string[], string, string[]][] = [
        [
          ["GRANT USAGE ON SCHEMA public TO %I"],
          "REVOKE USAGE ON SCHEMA public FROM %I",
          [`granted to ${other}: USAGE on schema public`],
        ],
        [
          ["GRANT CREATE ON SCHEMA public TO PUBLIC"],
          "REVOKE CREATE ON SCHEMA public FROM PUBLIC",
          ["PUBLIC may create in public"],
        ],
        [
          [
            "CREATE FUNCTION public.d222_planted() RETURNS int LANGUAGE sql AS 'SELECT 1'",
            "ALTER FUNCTION public.d222_planted() OWNER TO %I",
          ],
          "DROP FUNCTION public.d222_planted()",
          ["function d222_planted"],
        ],
        [
          ["ALTER TABLE public.sites OWNER TO %I"],
          "ALTER TABLE public.sites OWNER TO %2$I",
          ["owner of sites"],
        ],
      ];
      for (const [doIt, undo, found] of cases) {
        await su.transaction(async (q) => {
          for (const statement of doIt) await run(q, statement, other, owner);
        });
        const seen = await withDb(asOwner, (db) =>
          checkBeforeSetup(db, undefined, undefined, options),
        );
        expect(seen.state).toBe("other");
        expect(seen.found).toEqual(expect.arrayContaining(found));
        await su.transaction((q) => run(q, undo, other, owner));
      }
    });
    // Before migrating, CREATE for PUBLIC makes even a host's database not empty.
    const fresh = await siteGroundDatabase();
    await withDb(fresh.url, (su) =>
      su.transaction((q) => run(q, "GRANT CREATE ON SCHEMA public TO PUBLIC")),
    );
    expect(
      await withDb(urlAs(fresh.url, owner), (db) =>
        checkBeforeSetup(db, undefined, undefined, options),
      ),
    ).toEqual({ state: "other", reason: "not_empty" });
  }, 120_000);
});

describe("a writer the host lets CREATE (D-226)", () => {
  const ON = { OCULUS_ALLOW_HOST_WRITER_CREATE: "on" };

  it("lets the server run with the writer's own CREATE, but never when it owns anything", async () => {
    const testDb = await siteGroundDatabase();
    const asOwner = urlAs(testDb.url, owner);
    const asWriter = urlAs(testDb.url, writer);
    const done = await setup(asOwner, {
      OCULUS_HOST_MANAGED_SCHEMA: "on",
      OCULUS_WRITER_ROLE: writer,
      ...ON,
    });
    expect([done.code, done.out]).toEqual([0, done.out]);
    // With the writer's CREATE allowed, setup doesn't ask for the REVOKE.
    expect(done.out).not.toContain("REVOKE CREATE");
    const out: string[] = [];
    expect(
      await runGrantCli(
        [writer],
        { OCULUS_DATABASE_URL: asOwner, ...ON },
        (l) => out.push(l),
        (l) => out.push(l),
      ),
    ).toBe(0);
    await withDb(asWriter, async (db) => {
      // Off (the default): refused, as D-067 says.
      expect((await checkWriterConnection(db)).map((p) => p.code)).toEqual([
        "database_create",
        "schema_create",
      ]);
      expect(await checkWriterConnection(db, { allowHostCreate: true })).toEqual([]);
      // A temporary table of its own session is not "owning" anything.
      await db.transaction(async (q) => {
        await q.execute(sql`CREATE TEMPORARY TABLE d223_scratch (n int) ON COMMIT DROP`);
        expect(await checkWriterConnection(q, { allowHostCreate: true })).toEqual([]);
        expect(await withDb(asOwner, (o) => foreignOwnedObjects(o))).toEqual([]);
      });
      // Anything it makes stops it (and is named to the owner).
      await db.execute(
        sql`CREATE FUNCTION public.d223_planted() RETURNS int LANGUAGE sql AS 'SELECT 1'`,
      );
      expect(
        (await checkWriterConnection(db, { allowHostCreate: true })).map((p) => p.code),
      ).toEqual(["owner", "owns_object"]);
    });
    expect(await withDb(asOwner, (o) => foreignOwnedObjects(o))).toEqual([
      `function public.d223_planted() (owner ${writer})`,
    ]);
    // The owner's commands refuse while it is there.
    const refused: string[] = [];
    expect(
      await runGrantCli(
        [writer],
        { OCULUS_DATABASE_URL: asOwner, ...ON },
        (l) => refused.push(l),
        (l) => refused.push(l),
      ),
    ).toBe(1);
    expect(refused.join(" ")).toContain(`function public.d223_planted() (owner ${writer})`);
    expect(
      await runGrantCli(
        [writer],
        { OCULUS_DATABASE_URL: asOwner, OCULUS_ALLOW_HOST_WRITER_CREATE: "maybe" },
        () => undefined,
        () => undefined,
      ),
    ).toBe(2);
    // CREATE through PUBLIC, or on another schema, is still refused.
    await withDb(testDb.url, async (su) => {
      await su.execute(sql`DROP FUNCTION public.d223_planted()`);
      await su.transaction((q) => run(q, "CREATE SCHEMA d223_other AUTHORIZATION %I", root));
      await su.transaction((q) => run(q, "GRANT CREATE ON SCHEMA d223_other TO %I", writer));
    });
    expect(
      (await withDb(asWriter, (db) => checkWriterConnection(db, { allowHostCreate: true }))).map(
        (p) => p.message,
      ),
    ).toEqual(
      expect.arrayContaining([
        expect.stringContaining(`REVOKE CREATE ON SCHEMA d223_other FROM ${writer};`),
      ]),
    );
    await withDb(testDb.url, (su) => su.execute(sql`DROP SCHEMA d223_other`));
    await withDb(testDb.url, (su) =>
      su.transaction((q) => run(q, "GRANT CREATE ON SCHEMA public TO PUBLIC")),
    );
    expect(
      (await withDb(asWriter, (db) => checkWriterConnection(db, { allowHostCreate: true }))).map(
        (p) => p.message,
      ),
    ).toEqual([expect.stringContaining("REVOKE CREATE ON SCHEMA public FROM PUBLIC;")]);
  }, 120_000);

  it("gives the public reader its grant on the host's database, and lets it keep only the host's own CREATE (D-230)", async () => {
    const testDb = await siteGroundDatabase();
    const asOwner = urlAs(testDb.url, owner);
    const asReader = urlAs(testDb.url, reader);
    const done = await setup(asOwner, {
      OCULUS_HOST_MANAGED_SCHEMA: "on",
      OCULUS_WRITER_ROLE: writer,
      ...ON,
    });
    expect([done.code, done.out]).toEqual([0, done.out]);
    // The host links the reader as it linked the others: its grants come
    // from the database's owner and root, not from Oculus's owner.
    await withDb(testDb.url, (su) =>
      su.transaction(async (q) => {
        await run(q, "GRANT CONNECT, CREATE, TEMPORARY ON DATABASE %I TO %I", testDb.name, reader);
        await run(q, "GRANT USAGE, CREATE ON SCHEMA public TO %I", reader);
      }),
    );
    const out: string[] = [];
    expect(
      await runGrantCli(
        ["--reader", reader],
        { OCULUS_DATABASE_URL: asOwner, ...ON },
        (l) => out.push(l),
        (l) => out.push(l),
      ),
    ).toBe(0);
    expect(out).toEqual([`Done: the public reader's privileges granted to ${reader}.`]);
    expect(
      await runGrantCli(
        ["--reader"],
        { OCULUS_DATABASE_URL: asOwner },
        () => undefined,
        () => undefined,
      ),
    ).toBe(2);
    await withDb(asReader, async (db) => {
      // Off (the default): the host's CREATE is refused, as for the writer.
      expect((await checkPublicReaderConnection(db)).map((p) => p.code)).toEqual([
        "database_create",
        "schema_create",
      ]);
      expect(await checkPublicReaderConnection(db, { allowHostCreate: true })).toEqual([]);
      // Anything it makes stops it, and the owner's commands name it.
      await db.execute(
        sql`CREATE FUNCTION public.d230_planted() RETURNS int LANGUAGE sql AS 'SELECT 1'`,
      );
      expect(
        (await checkPublicReaderConnection(db, { allowHostCreate: true })).map((p) => p.code),
      ).toEqual(expect.arrayContaining(["owns_object"]));
    });
    expect(await withDb(asOwner, (o) => foreignOwnedObjects(o))).toEqual([
      `function public.d230_planted() (owner ${reader})`,
    ]);
    expect(
      await runGrantCli(
        ["--reader", reader],
        { OCULUS_DATABASE_URL: asOwner, ...ON },
        () => undefined,
        () => undefined,
      ),
    ).toBe(1);
    await withDb(testDb.url, (su) => su.execute(sql`DROP FUNCTION public.d230_planted()`));
  }, 120_000);

  it("refuses to migrate, before a file runs, while the writer owns anything", async () => {
    const testDb = await siteGroundDatabase();
    const asOwner = urlAs(testDb.url, owner);
    // A schema named after the owner: "$user" in a default search_path.
    await withDb(urlAs(testDb.url, writer), (db) =>
      db.transaction((q) => run(q, "CREATE SCHEMA %I", owner)),
    );
    const failure = await migrate({ connectionString: asOwner, hostWriterCreate: true }).catch(
      (error: unknown) => error,
    );
    expect(failure).toBeInstanceOf(MigrationError);
    expect((failure as MigrationError).code).toBe("foreign_owner");
    expect((failure as MigrationError).message).toContain(`schema ${owner} (owner ${writer})`);
    const tables = await withDb(
      testDb.url,
      async (db) =>
        (await db.rows(sql`SELECT 1 FROM pg_class WHERE relname = 'oculus_migrations'`)).length,
    );
    expect(tables).toBe(0);
    // Gone again, it migrates.
    await withDb(testDb.url, (su) => su.transaction((q) => run(q, "DROP SCHEMA %I", owner)));
    const result = await migrate({ connectionString: asOwner, hostWriterCreate: true });
    expect(result.applied.length).toBeGreaterThan(0);
  }, 120_000);
});
