/**
 * Test databases (D-049, D-057). `npm run gate` starts a throwaway server and
 * sets OCULUS_TEST_DATABASE_URL; CI points it at a service container. Each
 * test file makes its own fresh databases on that server and drops them
 * afterwards. With no server, database tests fail; they are never skipped.
 */
import { randomBytes, scrypt } from "node:crypto";
import {
  createDatabase,
  dropDatabase,
  withDatabaseName,
  type Database,
  type Queryable,
} from "./client.js";
import { setUpFirstInstall } from "./first-setup.js";
import { saveRecordIdentifiers } from "./identifiers.js";
import { sql, type Sql } from "./sql.js";

export const TEST_URL_VARIABLE = "OCULUS_TEST_DATABASE_URL";

export function testServerUrl(): string {
  const url = process.env[TEST_URL_VARIABLE];
  if (url === undefined || url.trim() === "") {
    throw new Error(
      `${TEST_URL_VARIABLE} is not set, so database tests can't run. Run \`npm run gate\`, which starts a throwaway PostgreSQL, or set ${TEST_URL_VARIABLE} to a server where you may create databases.`,
    );
  }
  return url;
}

export interface TestDatabase {
  name: string;
  url: string;
  drop(): Promise<void>;
}

/** Creates a new, empty database on the test server. */
export async function freshDatabase(): Promise<TestDatabase> {
  const server = testServerUrl();
  const name = `oculus_test_${randomBytes(8).toString("hex")}`;
  await createDatabase(server, name);
  return {
    name,
    url: withDatabaseName(server, name),
    drop: () => dropDatabase(server, name),
  };
}

/**
 * Stores the version the database requires after a direct INSERT or UPDATE of
 * a record (T-029, D-063): the row as it now is, as its current version, by
 * the invented actor `system:direct_sql`. A direct UPDATE must also add 1 to
 * `version`. Run it in the same transaction as the write.
 */
export async function storeDirectVersion(
  q: Queryable,
  organizationId: string,
  recordId: string,
): Promise<void> {
  await q.execute(sql`
    INSERT INTO public.record_versions (organization_id, record_id, version, record, actor)
    SELECT organization_id, id, version, public.record_snapshot(r), 'system:direct_sql'
    FROM public.records r
    WHERE organization_id = ${organizationId}::uuid AND id = ${recordId}::uuid`);
}

/**
 * Runs a direct INSERT or UPDATE of one record and stores its version, in
 * one transaction, as any direct SQL writer must since T-029. Returns the
 * number of rows the statement touched.
 */
export function writeRecordDirectly(
  db: Database,
  statement: Sql,
  organizationId: string,
  recordId: string,
): Promise<number> {
  return db.transaction(async (q) => {
    const touched = await q.execute(statement);
    await storeDirectVersion(q, organizationId, recordId);
    return touched;
  });
}

/**
 * Deletes a record by direct SQL as any writer must since 0008 (T-032,
 * D-067): its deletion version first (the row as it is, one past its
 * version, by `system:direct_sql`), then the DELETE. Run in a transaction.
 */
export async function deleteRecordDirectly(
  q: Queryable,
  organizationId: string,
  recordId: string,
): Promise<number> {
  await q.execute(sql`
    INSERT INTO public.record_versions (organization_id, record_id, version, record, actor, action)
    SELECT organization_id, id, version + 1, public.record_snapshot(r), 'system:direct_sql', 'delete'
    FROM public.records r
    WHERE organization_id = ${organizationId}::uuid AND id = ${recordId}::uuid`);
  return q.execute(sql`
    DELETE FROM public.records
    WHERE organization_id = ${organizationId}::uuid AND id = ${recordId}::uuid`);
}

/**
 * Saves a record's identifiers as any direct writer must since 0141 (S-092):
 * `saveRecordIdentifiers`, then the record's next version (the row with 1
 * added to `version`, by `system:direct_sql`), whose snapshot holds the new
 * numbers. A refused save writes no version. Run in a transaction.
 */
export async function saveIdentifiersDirectly(
  q: Queryable,
  input: unknown,
): ReturnType<typeof saveRecordIdentifiers> {
  const saved = await saveRecordIdentifiers(q, input);
  if (!saved.ok) return saved;
  const { organizationId, recordId } = saved.value;
  await q.execute(sql`
    UPDATE public.records SET version = version + 1
    WHERE organization_id = ${organizationId}::uuid AND id = ${recordId}::uuid`);
  await storeDirectVersion(q, organizationId, recordId);
  return saved;
}

/** A scrypt hash as every release before U-004 made one (ln=14, r=8, p=5; D-052). */
export function scryptHashAsBefore(password: string): Promise<string> {
  const salt = randomBytes(16);
  return new Promise((resolve, reject) => {
    scrypt(
      Buffer.from(password.normalize("NFC"), "utf8"),
      salt,
      32,
      { N: 2 ** 14, r: 8, p: 5, maxmem: 64 * 1024 * 1024 },
      (error, key) => {
        if (error) reject(error);
        else {
          const b64 = (b: Buffer) => b.toString("base64").replace(/=+$/, "");
          resolve(`$scrypt$ln=14,r=8,p=5$${b64(salt)}$${b64(key)}`);
        }
      },
    );
  });
}

/** An Argon2id hash of nothing anyone could type, in the one form stored since 0891. */
export const PLACEHOLDER_ARGON2ID =
  "$argon2id$v=19$m=19456,t=2,p=1$" + "A".repeat(22) + "$" + "A".repeat(43);

/**
 * Everyone with a scrypt hash as if they had signed in with a release after
 * U-004: for a test that upgrades an old database past 0891 (S-139), which
 * refuses one whose system managers never did.
 */
export async function signedInSinceScrypt(db: Database): Promise<void> {
  await db.execute(sql`
    UPDATE public.users SET password_hash = ${PLACEHOLDER_ARGON2ID}
    WHERE password_hash LIKE '$scrypt$%'`);
}

/** Takes a person's password away, as 0891 did for whoever still had a scrypt hash (S-139). */
export async function endPassword(db: Database, userId: string): Promise<void> {
  await db.transaction(async (tx) => {
    await tx.execute(sql`ALTER TABLE public.users DISABLE TRIGGER users_password_kept`);
    await tx.execute(sql`
      UPDATE public.users
      SET password_hash = NULL, password_notice_at = NULL,
          sessions_valid_after = greatest(sessions_valid_after, clock_timestamp())
      WHERE id = ${userId}::uuid`);
    await tx.execute(sql`ALTER TABLE public.users ENABLE ALWAYS TRIGGER users_password_kept`);
  });
}

/**
 * `setUpFirstInstall` on a database migrated with an older release's files.
 * Before 0252 (U-004) the database stores only scrypt hashes, as that
 * release wrote them; today's code writes Argon2id. So on such a database
 * the first admin's hash is stored as that release would have stored it
 * (the CHECK set aside for the setup, then put back exactly as 0009 made
 * it), and the password still signs in after an update.
 */
export async function setUpFirstInstallAsBefore(
  db: Database,
  input: { password: string } & Record<string, unknown>,
): ReturnType<typeof setUpFirstInstall> {
  const probe = "$argon2id$v=19$m=19456,t=2,p=1$" + "A".repeat(22) + "$" + "A".repeat(43);
  const [row] = await db.rows<{ ok: boolean }>(sql`SELECT public.password_hash_ok(${probe}) AS ok`);
  if (row?.ok === true) return setUpFirstInstall(db, input);
  await db.execute(sql`ALTER TABLE public.users DROP CONSTRAINT users_password_hash_check`);
  try {
    const result = await setUpFirstInstall(db, input);
    if (result.ok) {
      await db.execute(sql`
        UPDATE public.users SET password_hash = ${await scryptHashAsBefore(input.password)}
        WHERE id = ${result.value.userId}::uuid`);
    }
    return result;
  } finally {
    await db.execute(sql`ALTER TABLE public.users ADD CONSTRAINT users_password_hash_check
      CHECK (public.password_hash_ok(password_hash))`);
  }
}
