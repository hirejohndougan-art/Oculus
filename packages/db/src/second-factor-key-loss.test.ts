// The way out when the secret key is truly lost (S-034g, D-129, migration
// 0073): set-ups sealed with a key nobody has are revoked by the owner, with
// a key-loss row in the same transaction; everyone is signed out and the
// change log says so. The writer role can't do any of it. Every person,
// address and key is invented.
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import {
  hashSessionToken,
  newOrganizationId,
  newSessionId,
  newSessionToken,
  type OrganizationId,
  type UserId,
  type Validated,
} from "@oculus/core";
import {
  acceptInvitation,
  createFirstSystemAdmin,
  createInvitation,
  signIn,
  type InvitationMessage,
} from "./accounts.js";
import { insertOrganization } from "./catalog.js";
import { openDatabase, type Database, type Queryable } from "./client.js";
import { migrate } from "./migrate.js";
import { readAuditTrail } from "./people.js";
import { grantWriterRole } from "./roles.js";
import { FAKE_TEST_SECRET_KEY_2, giveTestFactor, testKeyring } from "./second-factor.fixtures.js";
import { revokeLostKeySecondFactors, secondFactorKeyUse } from "./second-factor-key-loss.js";
import { loadSecretKeyring } from "./secret-key.js";
import { sql } from "./sql.js";
import { freshDatabase, testServerUrl, type TestDatabase } from "./test-database.fixtures.js";

const PASSWORD = "an invented passphrase for key loss tests";
const KEPT = testKeyring();
const LOST = loadSecretKeyring({ OCULUS_SECRET_KEY: FAKE_TEST_SECRET_KEY_2 });

let testDb: TestDatabase;
let db: Database;
let admin: UserId;
let org: OrganizationId;
const cleanups: (() => Promise<void>)[] = [];
let setup: Promise<void> | undefined;
let counter = 0;

function ok<T>(result: Validated<T>): T {
  if (!result.ok) throw new Error(JSON.stringify(result.issues));
  return result.value;
}

async function ready(): Promise<void> {
  setup ??= (async () => {
    testDb = await freshDatabase();
    await migrate({ connectionString: testDb.url });
    db = openDatabase(testDb.url, { max: 4 });
    admin = ok(
      await createFirstSystemAdmin(db, {
        email: "keyloss.admin@example.org",
        displayName: "Key Loss Admin",
        password: PASSWORD,
      }),
    ).userId;
    org = newOrganizationId();
    ok(await insertOrganization(db, { id: org, name: "Invented Key Loss Society" }));
  })();
  await setup;
}

beforeAll(() => ready().catch(() => undefined));

afterAll(async () => {
  await setup?.catch(() => undefined);
  await db.close();
  await testDb.drop();
  for (const cleanup of cleanups) await cleanup();
});

async function person(): Promise<{ userId: UserId; email: string }> {
  counter += 1;
  const email = `keyloss.person${String(counter)}@example.org`;
  const box: InvitationMessage[] = [];
  ok(
    await createInvitation(db, { organizationId: org, email, invitedBy: admin }, (m) => {
      box.push(m);
      return Promise.resolve();
    }),
  );
  const userId = ok(
    await acceptInvitation(db, {
      token: box[0]?.token ?? "",
      organizationId: org,
      email,
      displayName: `Invented Person ${String(counter)}`,
      password: PASSWORD,
    }),
  ).userId;
  return { userId, email };
}

/** A session waiting for its second step, inserted as the owner (no scrypt run). */
async function session(userId: UserId): Promise<void> {
  await db.execute(sql`
    INSERT INTO public.sessions (id, token_hash, user_id, organization_id, stage, signed_in_at,
      created_at, last_seen_at, rotated_at, password_at, idle_seconds, absolute_seconds, expires_at)
    SELECT ${newSessionId()}::uuid, ${hashSessionToken(newSessionToken())}, ${userId}::uuid,
      ${org}::uuid, 'second_step', t, t, t, t, t, 14400, 43200, t + interval '10 minutes'
    FROM (SELECT clock_timestamp() AS t) c`);
}

async function signsIn(email: string): Promise<boolean> {
  return (await signIn(db, { email, password: PASSWORD, source: "10.73.0.1" })).ok;
}

async function stateOf(factorId: string) {
  const [row] = await db.rows<{ state: string; revoked: boolean; by_pass: string | null }>(sql`
    SELECT state, revoked_at IS NOT NULL AS revoked, revoked_by_pass::text AS by_pass
    FROM public.second_factors WHERE id = ${factorId}::uuid`);
  return row;
}

async function sessionCount(): Promise<number> {
  const [row] = await db.rows<{ n: number }>(sql`SELECT count(*)::int AS n FROM public.sessions`);
  return row?.n ?? -1;
}

async function writerDatabase(): Promise<Database> {
  counter += 1;
  const role = `oculus_test_s034gw_${String(counter)}_${String(process.pid)}`;
  const run = async (statement: string, q: Queryable): Promise<void> => {
    await q.rows(sql`SELECT set_config('oculus_test.role', ${role}, true),
                            set_config('oculus_test.statement', ${statement}, true)`);
    await q.execute(sql`DO $$ BEGIN
      EXECUTE format(current_setting('oculus_test.statement'), current_setting('oculus_test.role'));
    END $$`);
  };
  const server = openDatabase(testServerUrl(), { max: 1 });
  try {
    await server.transaction((q) => run("CREATE ROLE %I LOGIN", q));
  } finally {
    await server.close();
  }
  cleanups.push(async () => {
    const s = openDatabase(testServerUrl(), { max: 1 });
    try {
      await s.transaction((q) => run("DROP OWNED BY %I", q)).catch(() => undefined);
      await s.transaction((q) => run("DROP ROLE IF EXISTS %I", q));
    } finally {
      await s.close();
    }
  });
  await db.transaction((q) => grantWriterRole(q, role));
  const url = new URL(testDb.url);
  url.username = role;
  const writer = openDatabase(url.toString(), { max: 1 });
  cleanups.unshift(() => writer.close());
  return writer;
}

async function keyLossEvents(): Promise<number> {
  const [row] = await db.rows<{ n: number }>(sql`
    SELECT count(*)::int AS n FROM public.system_events WHERE kind = 'second_factors_key_lost'`);
  return row?.n ?? -1;
}

describe("revokeLostKeySecondFactors", () => {
  it("revokes only set-ups sealed with a lost key, signs everyone out and logs it", async () => {
    await ready();
    const keptPerson = await person();
    const lostPerson = await person();
    const noFactor = await person();
    const kept = await giveTestFactor(db, KEPT, keptPerson.userId, 2, 10);
    const lost = await giveTestFactor(db, LOST, lostPerson.userId, 2, 10);
    await session(noFactor.userId);
    await session(keptPerson.userId);
    await session(lostPerson.userId);
    await db.execute(sql`
      INSERT INTO public.second_step_throttles (key, failures, last_failure_at)
      VALUES (${`wrong:${lostPerson.userId}`}, 3, clock_timestamp())
      ON CONFLICT DO NOTHING`);
    expect(await sessionCount()).toBe(3);

    const use = await secondFactorKeyUse(db);
    expect(use.get(LOST.currentKeyId)).toEqual({ factors: 1, people: 1 });

    const result = await revokeLostKeySecondFactors(db, [KEPT.currentKeyId]);
    expect(result.revoked).toBe(1);
    expect(result.people).toBe(1);
    expect(result.sessionsEnded).toBe(3);
    expect(await stateOf(lost.factorId)).toEqual({
      state: "revoked",
      revoked: true,
      by_pass: null,
    });
    expect((await stateOf(kept.factorId))?.state).toBe("active");
    // Everyone is signed out, the person with no set-up too.
    expect(await sessionCount()).toBe(0);
    const throttles = await db.rows(sql`
      SELECT 1 FROM public.second_step_throttles WHERE key = ${`wrong:${lostPerson.userId}`}`);
    expect(throttles).toEqual([]);
    const [loss] = await db.rows<{ kept: string[]; revoked: number }>(sql`
      SELECT kept_key_ids AS kept, revoked_count AS revoked FROM public.second_factor_key_losses`);
    expect(loss).toEqual({ kept: [KEPT.currentKeyId], revoked: 1 });

    // The change log, for system managers.
    const trail = await readAuditTrail(
      db,
      org,
      { records: [], people: [], system: true },
      { limit: 50 },
    );
    const entry = trail.entries.find(
      (e) => e.type === "system" && e.kind === "second_factors_key_lost",
    );
    expect(entry).toMatchObject({ actor: "command_line", factors: 1, files: null });

    // The person signs in again with their password alone (and sets up anew).
    expect(await signsIn(lostPerson.email)).toBe(true);

    // Nothing left: a second run changes and logs nothing.
    expect(await revokeLostKeySecondFactors(db, [KEPT.currentKeyId])).toEqual({
      revoked: 0,
      people: 0,
      sessionsEnded: 0,
    });
    const losses = await db.rows(sql`SELECT 1 FROM public.second_factor_key_losses`);
    expect(losses).toHaveLength(1);
  });

  it("refuses malformed key fingerprints before touching the database", async () => {
    await ready();
    for (const bad of [["not hex"], ["ABCDEF0123456789"], Array(17).fill("0123456789abcdef")]) {
      await expect(revokeLostKeySecondFactors(db, bad as string[])).rejects.toThrow(TypeError);
    }
  });

  it("lets a set-up be revoked only in the transaction that recorded the loss", async () => {
    await ready();
    const p = await person();
    const factor = await giveTestFactor(db, LOST, p.userId, 2, 10);
    // A key-loss row from an earlier transaction gives nothing.
    await db.execute(sql`
      INSERT INTO public.second_factor_key_losses (id, kept_key_ids)
      VALUES (gen_random_uuid(), ARRAY[]::text[])`);
    await expect(
      db.execute(sql`UPDATE public.second_factors SET state = 'revoked'
                     WHERE id = ${factor.factorId}::uuid`),
    ).rejects.toMatchObject({ constraint: "second_factors_state" });
    expect((await stateOf(factor.factorId))?.state).toBe("active");
    // The recorded loss can't be changed or removed afterwards.
    await expect(
      db.execute(sql`UPDATE public.second_factor_key_losses SET revoked_count = 5`),
    ).rejects.toMatchObject({ constraint: "second_factor_key_losses_append_only" });
    await expect(
      db.execute(sql`DELETE FROM public.second_factor_key_losses`),
    ).rejects.toMatchObject({ constraint: "second_factor_key_losses_append_only" });
    // Nor back-dated.
    await expect(
      db.execute(sql`
        INSERT INTO public.second_factor_key_losses (id, kept_key_ids, occurred_at)
        VALUES (gen_random_uuid(), ARRAY[]::text[], now() - interval '1 day')`),
    ).rejects.toMatchObject({ constraint: "second_factor_key_losses_now" });
  });

  it("can't be done by the writer role, with direct SQL or through the function", async () => {
    await ready();
    const p = await person();
    const factor = await giveTestFactor(db, LOST, p.userId, 2, 10);
    const writer = await writerDatabase();
    await expect(
      writer.transaction(async (tx) => {
        await tx.execute(sql`
          INSERT INTO public.second_factor_key_losses (id, kept_key_ids)
          VALUES (gen_random_uuid(), ARRAY[]::text[])`);
        await tx.execute(sql`UPDATE public.second_factors SET state = 'revoked'
                             WHERE id = ${factor.factorId}::uuid`);
      }),
    ).rejects.toMatchObject({ code: "42501" });
    await expect(revokeLostKeySecondFactors(writer, [])).rejects.toMatchObject({
      code: "42501",
    });
    // A false change-log line is refused (review): only a reset writes one.
    const before = await keyLossEvents();
    await expect(
      writer.execute(sql`
        INSERT INTO public.system_events (id, kind, factor_count)
        VALUES (gen_random_uuid(), 'second_factors_key_lost', 1)`),
    ).rejects.toMatchObject({ constraint: "system_events_key_loss" });
    await expect(
      db.execute(sql`
        INSERT INTO public.system_events (id, kind, factor_count)
        VALUES (gen_random_uuid(), 'second_factors_key_lost', 1)`),
    ).rejects.toMatchObject({ constraint: "system_events_key_loss" });
    expect(await keyLossEvents()).toBe(before);
    expect((await stateOf(factor.factorId))?.state).toBe("active");
    // Clean up for the next tests: the owner revokes it properly.
    await revokeLostKeySecondFactors(db, [KEPT.currentKeyId]);
  });

  it("keeps the change log's shape: a key loss has a count and no actor or version", async () => {
    await ready();
    await expect(
      db.execute(sql`
        INSERT INTO public.system_events (id, kind, factor_count, actor_id)
        VALUES (gen_random_uuid(), 'second_factors_key_lost', 1, ${admin}::uuid)`),
    ).rejects.toMatchObject({ constraint: "system_events_shape" });
    await expect(
      db.execute(sql`
        INSERT INTO public.system_events (id, kind, version, factor_count)
        VALUES (gen_random_uuid(), 'update_installed', '1.0.0', 1)`),
    ).rejects.toMatchObject({ constraint: "system_events_shape" });
    await expect(
      db.execute(sql`
        INSERT INTO public.system_events (id, kind)
        VALUES (gen_random_uuid(), 'second_factors_key_lost')`),
    ).rejects.toMatchObject({ constraint: "system_events_shape" });
  });
});
