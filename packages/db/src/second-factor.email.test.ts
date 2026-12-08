// Emailed two-step codes (T-104a, D-215, 0264) on a freshly migrated
// database: setting up by email and signing in with a code, re-entering the
// password, new recovery codes and a system admin's reset by emailed code;
// the System settings' rule; and the attacks: a code used twice, an expired
// code, a code for another session, purpose or account, guessing past the
// limits, a send flood, an emailed code for someone with an authenticator,
// and the writer role with direct SQL. Every person and address is invented
// (example.org, RFC 2606); the key is a hash of a phrase saying it is fake.
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import {
  hashSessionToken,
  newOrganizationId,
  newSessionId,
  newSessionToken,
  normalizeRecoveryCode,
  type OrganizationId,
  type SessionId,
  type UserId,
  type Validated,
} from "@oculus/core";
import {
  acceptInvitation,
  createFirstSystemAdmin,
  createInvitation,
  type InvitationMessage,
} from "./accounts.js";
import { insertOrganization } from "./catalog.js";
import { openDatabase, type Database } from "./client.js";
import { migrate } from "./migrate.js";
import { readSystemSettings, writeSystemSettings } from "./permissions.js";
import { checkWriterConnection, grantWriterRole } from "./roles.js";
import {
  completeSecondStep,
  confirmEnrolment,
  reauthenticate,
  regenerateRecoveryCodes,
  resetSecondFactor,
  makeSystemManagerWithSecondStep,
  secondFactorStatus,
  sendSecondStepCode,
  startEmailEnrolment,
  startEnrolment,
  type EmailCodeMessage,
} from "./second-factor.js";
import { giveTestFactor, testKeyring } from "./second-factor.fixtures.js";
import { resolveSession } from "./sessions.js";
import { sql } from "./sql.js";
import { freshDatabase, testServerUrl, type TestDatabase } from "./test-database.fixtures.js";

const ADMIN_EMAIL = "email.admin@example.org";
const ADMIN_PASSWORD = "an emailed-code admin passphrase, invented";
const PASSWORD = "an invented passphrase for emailed codes";

const keys = testKeyring();
let setup: Promise<{ testDb: TestDatabase; db: Database; admin: UserId }> | undefined;
let db: Database;
let admin: UserId;
let testDb: TestDatabase;
const cleanups: (() => Promise<void>)[] = [];

async function ready(): Promise<void> {
  setup ??= (async () => {
    const t = await freshDatabase();
    await migrate({ connectionString: t.url });
    const d = openDatabase(t.url, { max: 6 });
    const made = await createFirstSystemAdmin(d, {
      email: ADMIN_EMAIL,
      displayName: "Email Admin",
      password: ADMIN_PASSWORD,
    });
    if (!made.ok) throw new Error("no admin");
    return { testDb: t, db: d, admin: made.value.userId };
  })();
  ({ db, admin, testDb } = await setup);
}

beforeAll(() => ready().catch(() => undefined));

afterAll(async () => {
  const done = await setup?.catch(() => undefined);
  if (done) {
    await done.db.close();
    await done.testDb.drop();
  }
  for (const cleanup of cleanups) await cleanup();
});

function ok<T>(result: Validated<T>): T {
  if (!result.ok) throw new Error(JSON.stringify(result.issues));
  return result.value;
}

let counter = 0;
function unique(): number {
  counter += 1;
  return counter;
}
function source(): string {
  const n = unique();
  return `10.42.${String(Math.floor(n / 250))}.${String(1 + (n % 250))}`;
}

async function organization(): Promise<OrganizationId> {
  const id = newOrganizationId();
  ok(await insertOrganization(db, { id, name: `Invented Society ${String(unique())}` }));
  return id;
}

/** A new person in `org`, with no two-step set-up. */
async function member(org: OrganizationId): Promise<{ userId: UserId; email: string }> {
  const email = `emailed.person${String(unique())}@example.org`;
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
      displayName: "Invented Person",
      password: PASSWORD,
    }),
  ).userId;
  return { userId, email };
}

/** A session waiting for its second step, inserted as the owner (no scrypt run). */
async function pending(
  userId: UserId,
  org: OrganizationId | null,
): Promise<{ token: string; sessionId: SessionId }> {
  const token = newSessionToken();
  const id = newSessionId();
  await db.execute(sql`
    INSERT INTO public.sessions (id, token_hash, user_id, organization_id, stage, signed_in_at,
      created_at, last_seen_at, rotated_at, password_at, idle_seconds, absolute_seconds, expires_at)
    SELECT ${id}::uuid, ${hashSessionToken(token)}, ${userId}::uuid, ${org}::uuid,
      'second_step', t, t, t, t, t, 14400, 43200, t + interval '10 minutes'
    FROM (SELECT clock_timestamp() AS t) c`);
  return { token, sessionId: id };
}

/** A mailbox: every emailed code message, newest last. */
function mailbox(): {
  readonly sent: EmailCodeMessage[];
  deliver: (m: EmailCodeMessage) => Promise<void>;
  last(): string;
} {
  const sent: EmailCodeMessage[] = [];
  return {
    sent,
    deliver: (m) => {
      sent.push(m);
      return Promise.resolve();
    },
    last: () => {
      const code = sent.at(-1)?.code;
      if (code === undefined) throw new Error("nothing was sent");
      return code;
    },
  };
}

/**
 * As the owner, moves a session's emailed codes back in time by `seconds`
 * (both stamps, so the 10 minutes hold), with the guards off inside this
 * transaction only: the sending limits and expiry can be tested without
 * waiting.
 */
async function age(sessionId: SessionId, seconds: number): Promise<void> {
  await db.transaction(async (q) => {
    await q.execute(sql`ALTER TABLE public.second_step_email_codes
      DISABLE TRIGGER second_step_email_codes_check_change`);
    await q.execute(sql`ALTER TABLE public.second_step_email_codes
      DISABLE TRIGGER zzzz_second_step_email_codes_keep_identity`);
    await q.execute(sql`
      UPDATE public.second_step_email_codes
      SET created_at = created_at - make_interval(secs => ${seconds}),
          expires_at = expires_at - make_interval(secs => ${seconds})
      WHERE session_id = ${sessionId}::uuid`);
    await q.execute(sql`ALTER TABLE public.second_step_email_codes
      ENABLE ALWAYS TRIGGER second_step_email_codes_check_change`);
    await q.execute(sql`ALTER TABLE public.second_step_email_codes
      ENABLE ALWAYS TRIGGER zzzz_second_step_email_codes_keep_identity`);
  });
}

/** Sets up two-step sign-in by email for a new person; their full session, mailbox and codes. */
async function emailPerson(org: OrganizationId): Promise<{
  userId: UserId;
  email: string;
  token: string;
  sessionId: SessionId;
  mail: ReturnType<typeof mailbox>;
  recoveryCodes: readonly string[];
}> {
  const person = await member(org);
  const mail = mailbox();
  const p = await pending(person.userId, org);
  const started = await startEmailEnrolment(db, p.token, mail.deliver);
  expect(started).toMatchObject({ ok: true });
  const done = await confirmEnrolment(db, keys, p.token, { code: mail.last(), source: source() });
  if (!done.ok) throw new Error(JSON.stringify(done));
  return {
    ...person,
    token: done.token,
    sessionId: p.sessionId,
    mail,
    recoveryCodes: done.recoveryCodes,
  };
}

async function setRule(rule: "authenticator" | "email" | "either" | undefined): Promise<void> {
  const current = ok(await readSystemSettings(db));
  const rest = Object.fromEntries(
    Object.entries(current.settings).filter(([key]) => key !== "secondStepMethods"),
  );
  ok(
    await writeSystemSettings(
      db,
      rule === undefined ? rest : { ...rest, secondStepMethods: rule },
      current.version,
      admin,
    ),
  );
}

async function writerDatabase(): Promise<Database> {
  const role = `oculus_test_t104w_${unique().toString()}_${String(process.pid)}`;
  const run = async (
    statement: string,
    q: Database | Parameters<Parameters<Database["transaction"]>[0]>[0],
  ): Promise<void> => {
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
      await s.transaction((q) => run("DROP ROLE IF EXISTS %I", q));
    } finally {
      await s.close();
    }
  });
  await db.transaction((q) => grantWriterRole(q, role));
  const url = new URL(testDb.url);
  url.username = role;
  const writer = openDatabase(url.toString(), { max: 3 });
  cleanups.unshift(() => writer.close());
  expect(await checkWriterConnection(writer)).toEqual([]);
  return writer;
}

// ---------------------------------------------------------------------------

describe("setting up and signing in by emailed code", () => {
  it("sets up by email: a code to the account's own address, confirmed for 10 recovery codes and a full session", async () => {
    await ready();
    const org = await organization();
    const person = await member(org);
    const mail = mailbox();
    const p = await pending(person.userId, org);
    const started = await startEmailEnrolment(db, p.token, mail.deliver);
    expect(started).toEqual({
      ok: true,
      sentTo: `e•••@example.org`,
      expiresAt: expect.stringMatching(/^\d{4}-\d\d-\d\dT\d\d:\d\d:\d\d\.\d{3}Z$/) as unknown,
    });
    expect(mail.sent).toHaveLength(1);
    const message = mail.sent[0];
    expect(message).toMatchObject({ email: person.email, purpose: "sign_in" });
    expect(message?.code).toMatch(/^[0-9]{6}$/);
    // The reply never holds the code.
    expect(JSON.stringify(started)).not.toContain(message?.code ?? "x");
    // Only its salted hash is stored.
    const stored = await db.rows<{ row: string }>(
      sql`SELECT to_jsonb(c)::text AS row FROM public.second_step_email_codes c
          WHERE user_id = ${person.userId}::uuid`,
    );
    expect(stored).toHaveLength(1);
    expect(stored[0]?.row).not.toContain(message?.code ?? "x");
    // Signing in with it before set-up is confirmed isn't the way.
    expect(
      await completeSecondStep(db, keys, p.token, { source: source(), code: mail.last() }),
    ).toMatchObject({ code: "enrolment_required" });
    const done = await confirmEnrolment(db, keys, p.token, { code: mail.last(), source: source() });
    expect(done).toMatchObject({ ok: true, session: { userId: expect.any(String) as unknown } });
    if (!done.ok) return;
    expect(done.recoveryCodes).toHaveLength(10);
    expect(await secondFactorStatus(db, done.token)).toMatchObject({
      enrolled: true,
      method: "email",
      recoveryCodesLeft: 10,
      totpPassesLeft: 0,
    });
    const factors = await db.rows(sql`
      SELECT kind, state, email, secret_box FROM public.second_factors
      WHERE user_id = ${person.userId}::uuid`);
    expect(factors).toEqual([
      { kind: "email", state: "active", email: person.email, secret_box: null },
    ]);
  });

  it("signs in with a new emailed code, which works once, for its own session only", async () => {
    await ready();
    const org = await organization();
    const person = await emailPerson(org);
    const a = await pending(person.userId, org);
    const b = await pending(person.userId, org);
    expect(await sendSecondStepCode(db, a.token, "sign_in", person.mail.deliver)).toMatchObject({
      ok: true,
      sentTo: "e•••@example.org",
    });
    const codeA = person.mail.last();
    // Session B can't use A's code.
    expect(
      await completeSecondStep(db, keys, b.token, { source: source(), code: codeA }),
    ).toMatchObject({
      code: expect.stringMatching(/^(invalid_code|enrolment_required)$/) as unknown,
    });
    const done = await completeSecondStep(db, keys, a.token, { source: source(), code: codeA });
    expect(done).toMatchObject({ ok: true, session: { userId: expect.any(String) as unknown } });
    // Used: B gets its own code; A's is refused there, and B's works.
    ok2(await sendSecondStepCode(db, b.token, "sign_in", person.mail.deliver));
    expect(
      await completeSecondStep(db, keys, b.token, { source: source(), code: codeA }),
    ).toMatchObject({ code: "invalid_code" });
    expect(
      await completeSecondStep(db, keys, b.token, { source: source(), code: person.mail.last() }),
    ).toMatchObject({ ok: true });
  });

  it("refuses a code used once already, a superseded code and an expired one", async () => {
    await ready();
    const org = await organization();
    const person = await emailPerson(org);
    const p = await pending(person.userId, org);
    ok2(await sendSecondStepCode(db, p.token, "sign_in", person.mail.deliver));
    const first = person.mail.last();
    // A new code replaces the old one (after the 30-second wait).
    expect(await sendSecondStepCode(db, p.token, "sign_in", person.mail.deliver)).toMatchObject({
      code: "throttled",
    });
    await age(p.sessionId, 31);
    ok2(await sendSecondStepCode(db, p.token, "sign_in", person.mail.deliver));
    const second = person.mail.last();
    if (first !== second) {
      expect(
        await completeSecondStep(db, keys, p.token, { source: source(), code: first }),
      ).toMatchObject({ code: "invalid_code" });
    }
    // Ten minutes on, the live one has expired too.
    await age(p.sessionId, 601);
    expect(
      await completeSecondStep(db, keys, p.token, { source: source(), code: second }),
    ).toMatchObject({ code: "invalid_code" });
  });

  it("ends a waiting session after 5 wrong codes, and counts them on the person as authenticator codes are", async () => {
    await ready();
    const org = await organization();
    const person = await emailPerson(org);
    const p = await pending(person.userId, org);
    ok2(await sendSecondStepCode(db, p.token, "sign_in", person.mail.deliver));
    const right = person.mail.last();
    const wrong = right === "000000" ? "000001" : "000000";
    for (let i = 1; i <= 4; i++) {
      expect(
        await completeSecondStep(db, keys, p.token, { source: source(), code: wrong }),
      ).toMatchObject({ code: "invalid_code" });
    }
    expect(
      await completeSecondStep(db, keys, p.token, { source: source(), code: wrong }),
    ).toMatchObject({ code: "too_many_attempts" });
    // The session is gone, and the right code with it.
    expect(
      await completeSecondStep(db, keys, p.token, { source: source(), code: right }),
    ).toMatchObject({ ok: false });
    const counted = await db.rows<{ n: number }>(sql`
      SELECT failures AS n FROM public.second_step_throttles
      WHERE key = ${`user:${person.userId}`}`);
    expect(counted[0]?.n).toBe(5);
    // The person's counter now makes the next guess wait.
    const q = await pending(person.userId, org);
    expect(
      await completeSecondStep(db, keys, q.token, { source: source(), code: wrong }),
    ).toMatchObject({ code: "throttled" });
  });

  it("re-enters the password and makes new recovery codes with codes for those purposes only", async () => {
    await ready();
    const org = await organization();
    const person = await emailPerson(org);
    // A re-entry code isn't a code for new recovery codes.
    ok2(await sendSecondStepCode(db, person.token, "reauth", person.mail.deliver));
    const reauthCode = person.mail.last();
    expect(person.mail.sent.at(-1)?.purpose).toBe("reauth");
    expect(
      await regenerateRecoveryCodes(db, keys, person.token, { source: source(), code: reauthCode }),
    ).toMatchObject({ code: "invalid_code" });
    const again = await reauthenticate(db, keys, person.token, {
      password: PASSWORD,
      source: source(),
      code: reauthCode,
    });
    expect(again).toMatchObject({ ok: true });
    if (!again.ok) return;
    // Used up.
    expect(
      await reauthenticate(db, keys, again.token, {
        password: PASSWORD,
        source: source(),
        code: reauthCode,
      }),
    ).toMatchObject({ code: "invalid_code" });
    expect(
      await regenerateRecoveryCodes(db, keys, again.token, { source: source(), code: reauthCode }),
    ).toMatchObject({ code: "invalid_code" });
    await age(person.sessionId, 31);
    ok2(await sendSecondStepCode(db, again.token, "recovery_codes", person.mail.deliver));
    const made = await regenerateRecoveryCodes(db, keys, again.token, {
      source: source(),
      code: person.mail.last(),
    });
    expect(made).toMatchObject({ ok: true });
    // Recovery codes still work for someone on email.
    const p = await pending(person.userId, org);
    const recovery = made.ok ? made.recoveryCodes[0] : person.recoveryCodes[0];
    expect(
      await completeSecondStep(db, keys, p.token, {
        source: source(),
        recoveryCode: recovery ?? "",
      }),
    ).toMatchObject({ ok: true });
  });

  it("lets a system admin on email reset someone with their own emailed code", async () => {
    await ready();
    const org = await organization();
    const target = await emailPerson(org);
    // The bootstrap admin sets up by email too.
    const mail = mailbox();
    const p = await pending(admin, org);
    ok2(await startEmailEnrolment(db, p.token, mail.deliver));
    const enrolled = await confirmEnrolment(db, keys, p.token, {
      code: mail.last(),
      source: source(),
    });
    if (!enrolled.ok) throw new Error(JSON.stringify(enrolled));
    ok2(await sendSecondStepCode(db, enrolled.token, "reauth", mail.deliver));
    const again = await reauthenticate(db, keys, enrolled.token, {
      password: ADMIN_PASSWORD,
      source: source(),
      code: mail.last(),
    });
    if (!again.ok) throw new Error(JSON.stringify(again));
    await age(p.sessionId, 31);
    ok2(await sendSecondStepCode(db, again.token, "admin_reset", mail.deliver));
    const reset = await resetSecondFactor(
      db,
      keys,
      again.token,
      target.userId,
      { source: source(), code: mail.last() },
      () => Promise.resolve(),
    );
    expect(reset).toMatchObject({ ok: true, value: { reset: true, delivered: true } });
    expect(
      await db.rows(
        sql`SELECT state FROM public.second_factors WHERE user_id = ${target.userId}::uuid`,
      ),
    ).toEqual([{ state: "revoked" }]);
    expect(await resolveSession(db, target.token)).toMatchObject({ ok: false });
  });
});

/** A send that must have gone. */
function ok2(result: { readonly ok: boolean }): void {
  if (!result.ok) throw new Error(JSON.stringify(result));
}

describe("the System settings' rule", () => {
  it("allows only the methods it names, and an authenticator while mail isn't working", async () => {
    await ready();
    const org = await organization();
    try {
      await setRule("authenticator");
      const a = await member(org);
      const pa = await pending(a.userId, org);
      expect(await startEmailEnrolment(db, pa.token, mailbox().deliver)).toMatchObject({
        code: "method_not_allowed",
      });
      expect(await startEnrolment(db, keys, pa.token, { mailAvailable: true })).toMatchObject({
        ok: true,
      });

      await setRule("email");
      const b = await member(org);
      const pb = await pending(b.userId, org);
      expect(await startEnrolment(db, keys, pb.token, { mailAvailable: true })).toMatchObject({
        code: "method_not_allowed",
      });
      // Without mail, an authenticator stands in, so nobody is shut out.
      expect(await startEnrolment(db, keys, pb.token, { mailAvailable: false })).toMatchObject({
        ok: true,
      });
      expect(await startEmailEnrolment(db, pb.token, mailbox().deliver)).toMatchObject({
        ok: true,
      });

      await setRule("either");
      const c = await member(org);
      const pc = await pending(c.userId, org);
      expect(await startEmailEnrolment(db, pc.token, mailbox().deliver)).toMatchObject({
        ok: true,
      });
    } finally {
      await setRule(undefined);
    }
  });

  it("can't be set to off", async () => {
    await ready();
    const current = ok(await readSystemSettings(db));
    for (const value of ["off", "none", null]) {
      const r = await writeSystemSettings(
        db,
        { ...current.settings, secondStepMethods: value },
        current.version,
        admin,
      );
      expect(r).toMatchObject({ ok: false, issues: [{ path: ["secondStepMethods"] }] });
    }
  });

  it("refuses to save a map template the origin rule refuses, though such a stored one reads (S-399)", async () => {
    await ready();
    const current = ok(await readSystemSettings(db));
    const r = await writeSystemSettings(
      db,
      {
        ...current.settings,
        mapTiles: {
          template: "https://[::1]/{z}/{x}/{y}.png",
          attribution: "Invented maps",
          maxZoom: 18,
        },
      },
      current.version,
      admin,
    );
    expect(r).toMatchObject({ ok: false, issues: [{ path: ["mapTiles", "template"] }] });
  });
});

describe("attacks", () => {
  it("never emails a code to someone with an authenticator, nor accepts one for them", async () => {
    await ready();
    const org = await organization();
    const person = await member(org);
    const factor = await giveTestFactor(db, keys, person.userId, 5);
    const p = await pending(person.userId, org);
    const mail = mailbox();
    expect(await sendSecondStepCode(db, p.token, "sign_in", mail.deliver)).toMatchObject({
      code: "not_by_email",
    });
    expect(await startEmailEnrolment(db, p.token, mail.deliver)).toMatchObject({
      code: "already_enrolled",
    });
    expect(mail.sent).toEqual([]);
    // The writer can't make one for them, nor pass with one.
    const writer = await writerDatabase();
    await expect(
      writer.execute(sql`
        INSERT INTO public.second_step_email_codes
          (id, user_id, factor_id, session_id, purpose, salt, code_hash, created_at, expires_at)
        VALUES (gen_random_uuid(), ${person.userId}::uuid, ${factor.factorId}::uuid,
                ${p.sessionId}::uuid, 'sign_in', ${Buffer.alloc(16)},
                sha256(${Buffer.alloc(16)} || convert_to('123456', 'UTF8')),
                clock_timestamp(), clock_timestamp() + interval '10 minutes')`),
    ).rejects.toMatchObject({ constraint: "second_step_email_codes_factor" });
    await expect(
      writer.execute(sql`
        INSERT INTO public.second_step_passes
          (id, user_id, factor_id, session_id, purpose, method, created_at, created_xact,
           email_code)
        VALUES (gen_random_uuid(), ${person.userId}::uuid, ${factor.factorId}::uuid,
                ${p.sessionId}::uuid, 'sign_in', 'email', clock_timestamp(), pg_current_xact_id(),
                '123456')`),
    ).rejects.toMatchObject({ constraint: "second_step_passes_factor" });
    // Nor set up an email factor beside the authenticator.
    await expect(
      writer.execute(sql`
        INSERT INTO public.second_factors
          (id, user_id, kind, state, ratchet_generation, chain_length, last_step,
           enrol_session_id, created_at, email)
        VALUES (gen_random_uuid(), ${person.userId}::uuid, 'email', 'pending', 0, 1, -1,
                ${p.sessionId}::uuid, clock_timestamp(), ${person.email})`),
    ).rejects.toMatchObject({ code: "23505" });
  });

  it("refuses the writer's direct SQL: a code for another session, purpose or person, a reuse, an expired code, a forged use", async () => {
    await ready();
    const org = await organization();
    const writer = await writerDatabase();
    const victim = await emailPerson(org);
    const other = await emailPerson(org);
    const factorOf = async (userId: UserId) =>
      (
        await db.rows<{ id: string }>(sql`
          SELECT id::text AS id FROM public.second_factors
          WHERE user_id = ${userId}::uuid AND state = 'active'`)
      )[0]?.id ?? "";
    const vf = await factorOf(victim.userId);
    const p = await pending(victim.userId, org);
    const q = await pending(other.userId, org);
    ok2(await sendSecondStepCode(db, p.token, "sign_in", victim.mail.deliver));
    const code = victim.mail.last();
    const pass = (
      userId: UserId,
      factorId: string,
      sessionId: SessionId,
      purpose: string,
      c: string,
    ) =>
      sql`
        INSERT INTO public.second_step_passes
          (id, user_id, factor_id, session_id, purpose, method, created_at, created_xact, email_code)
        VALUES (gen_random_uuid(), ${userId}::uuid, ${factorId}::uuid, ${sessionId}::uuid,
                ${purpose}, 'email', clock_timestamp(), pg_current_xact_id(), ${c})`;
    // Another person's session with the victim's code, factor or both.
    await expect(
      writer.execute(pass(other.userId, vf, q.sessionId, "sign_in", code)),
    ).rejects.toMatchObject({
      constraint: "second_step_passes_factor",
    });
    await expect(
      writer.execute(
        pass(other.userId, await factorOf(other.userId), q.sessionId, "sign_in", code),
      ),
    ).rejects.toMatchObject({ constraint: "second_step_passes_code" });
    // Another purpose (a re-entry from the victim's full session).
    await expect(
      writer.execute(pass(victim.userId, vf, victim.sessionId, "reauth", code)),
    ).rejects.toMatchObject({
      constraint: expect.stringMatching(/^second_step_passes_/) as unknown,
    });
    // A wrong code.
    await expect(
      writer.execute(
        pass(victim.userId, vf, p.sessionId, "sign_in", code === "999999" ? "999998" : "999999"),
      ),
    ).rejects.toMatchObject({ constraint: "second_step_email_codes_use" });
    // Marking it used without the code, or by changing what it is.
    await expect(
      writer.execute(sql`UPDATE public.second_step_email_codes SET used_at = clock_timestamp()
                         WHERE session_id = ${p.sessionId}::uuid`),
    ).rejects.toMatchObject({ constraint: "second_step_email_codes_use" });
    for (const change of [
      sql`UPDATE public.second_step_email_codes SET expires_at = expires_at + interval '1 day'
          WHERE session_id = ${p.sessionId}::uuid`,
      sql`UPDATE public.second_step_email_codes SET code_hash = sha256('x'::bytea)
          WHERE session_id = ${p.sessionId}::uuid`,
      sql`UPDATE public.second_step_email_codes SET session_id = ${q.sessionId}::uuid
          WHERE session_id = ${p.sessionId}::uuid`,
    ]) {
      await expect(writer.execute(change)).rejects.toMatchObject({
        code: expect.stringMatching(/^23/) as unknown,
      });
    }
    await expect(
      writer.execute(
        sql`DELETE FROM public.second_step_email_codes WHERE session_id = ${p.sessionId}::uuid`,
      ),
    ).rejects.toMatchObject({ code: "42501" });
    // The right one works once, then never again (a reuse).
    const promote = (c: string) =>
      writer.transaction(async (tx) => {
        await tx.execute(pass(victim.userId, vf, p.sessionId, "sign_in", c));
      });
    await promote(code);
    await expect(promote(code)).rejects.toMatchObject({ constraint: "second_step_passes_code" });
    // An expired code, even with the right digits.
    const r = await pending(victim.userId, org);
    ok2(await sendSecondStepCode(db, r.token, "sign_in", victim.mail.deliver));
    const late = victim.mail.last();
    await age(r.sessionId, 601);
    await expect(
      writer.execute(pass(victim.userId, vf, r.sessionId, "sign_in", late)),
    ).rejects.toMatchObject({ constraint: "second_step_email_codes_use" });
    // A code's expiry is fixed by the database, whatever the writer sends.
    const s = await pending(victim.userId, org);
    await writer.execute(sql`
      INSERT INTO public.second_step_email_codes
        (id, user_id, factor_id, session_id, purpose, salt, code_hash, created_at, expires_at)
      VALUES (gen_random_uuid(), ${victim.userId}::uuid, ${vf}::uuid, ${s.sessionId}::uuid,
              'sign_in', ${Buffer.alloc(16)}, sha256(${Buffer.alloc(16)}), now() - interval '1 day',
              now() + interval '1 year')`);
    expect(
      await db.rows(sql`
        SELECT expires_at - created_at AS life, created_at > clock_timestamp() - interval '1 minute' AS now
        FROM public.second_step_email_codes WHERE session_id = ${s.sessionId}::uuid`),
    ).toEqual([{ life: expect.anything() as unknown, now: true }]);
    expect(
      (
        await db.rows<{ ten: boolean }>(sql`
          SELECT expires_at - created_at = interval '10 minutes' AS ten
          FROM public.second_step_email_codes WHERE session_id = ${s.sessionId}::uuid`)
      )[0]?.ten,
    ).toBe(true);
  });

  it("documents what it can't keep: the writer passes the second step for someone on email, never beyond", async () => {
    await ready();
    const org = await organization();
    const writer = await writerDatabase();
    const victim = await emailPerson(org);
    const [vf] = await db.rows<{ id: string }>(sql`
      SELECT id::text AS id FROM public.second_factors
      WHERE user_id = ${victim.userId}::uuid AND state = 'active'`);
    const p = await pending(victim.userId, org);
    const salt = Buffer.alloc(16, 7);
    await writer.transaction(async (tx) => {
      await tx.execute(sql`
        INSERT INTO public.second_step_email_codes
          (id, user_id, factor_id, session_id, purpose, salt, code_hash, created_at, expires_at)
        VALUES (gen_random_uuid(), ${victim.userId}::uuid, ${vf?.id ?? ""}::uuid,
                ${p.sessionId}::uuid, 'sign_in', ${salt},
                sha256(${salt} || convert_to('424242', 'UTF8')),
                clock_timestamp(), clock_timestamp() + interval '10 minutes')`);
      await tx.execute(sql`
        INSERT INTO public.second_step_passes
          (id, user_id, factor_id, session_id, purpose, method, created_at, created_xact,
           email_code)
        VALUES (gen_random_uuid(), ${victim.userId}::uuid, ${vf?.id ?? ""}::uuid,
                ${p.sessionId}::uuid, 'sign_in', 'email', clock_timestamp(),
                pg_current_xact_id(), '424242')`);
    });
    // D-215: the cost of John's choice, as the admin guide says. The
    // authenticator case above is refused.
    expect(
      await db.rows(sql`
        SELECT method FROM public.second_step_passes WHERE session_id = ${p.sessionId}::uuid`),
    ).toEqual([{ method: "email" }]);
  });

  it("never resets an authenticator with an emailed code, even as the writer posing as an email-using system manager (review)", async () => {
    await ready();
    const org = await organization();
    const writer = await writerDatabase();
    const target = await member(org);
    await giveTestFactor(db, keys, target.userId, 3);
    // The writer makes the bootstrap admin's full session by email, as D-215 allows.
    const mail = mailbox();
    const p = await pending(admin, org);
    // (Through the real routes: the admin may already be on email from an earlier test.)
    const adminFactor = await db.rows<{ id: string; kind: string }>(sql`
      SELECT id::text AS id, kind FROM public.second_factors
      WHERE user_id = ${admin}::uuid AND state = 'active'`);
    let token: string;
    if (adminFactor[0]?.kind === "email") {
      ok2(await sendSecondStepCode(db, p.token, "sign_in", mail.deliver));
      const done = await completeSecondStep(db, keys, p.token, {
        source: source(),
        code: mail.last(),
      });
      if (!done.ok) throw new Error(JSON.stringify(done));
      token = done.token;
    } else {
      ok2(await startEmailEnrolment(db, p.token, mail.deliver));
      const done = await confirmEnrolment(db, keys, p.token, {
        code: mail.last(),
        source: source(),
      });
      if (!done.ok) throw new Error(JSON.stringify(done));
      token = done.token;
    }
    const [af] = await db.rows<{ id: string }>(sql`
      SELECT id::text AS id FROM public.second_factors
      WHERE user_id = ${admin}::uuid AND state = 'active'`);
    // The application refuses before any code is checked.
    ok2(await sendSecondStepCode(db, token, "admin_reset", mail.deliver));
    expect(
      await resetSecondFactor(
        db,
        keys,
        token,
        target.userId,
        { source: source(), code: mail.last() },
        () => Promise.resolve(),
      ),
    ).toMatchObject({ ok: false, issues: [{ code: "not_permitted" }] });
    // The database refuses the writer's own reset pass, with a code it chose.
    const [session] = await db.rows<{ id: string }>(sql`
      SELECT id::text AS id FROM public.sessions WHERE user_id = ${admin}::uuid AND stage = 'full'
      ORDER BY created_at DESC LIMIT 1`);
    const salt = Buffer.alloc(16, 9);
    // Past the 30 seconds since the application's own code, so only the guard can refuse.
    await age(session?.id as SessionId, 31);
    await expect(
      writer.transaction(async (tx) => {
        await tx.execute(sql`
          INSERT INTO public.second_step_email_codes
            (id, user_id, factor_id, session_id, purpose, salt, code_hash, created_at, expires_at)
          VALUES (gen_random_uuid(), ${admin}::uuid, ${af?.id ?? ""}::uuid, ${session?.id ?? ""}::uuid,
                  'admin_reset', ${salt}, sha256(${salt} || convert_to('111111', 'UTF8')),
                  clock_timestamp(), clock_timestamp() + interval '10 minutes')`);
        await tx.execute(sql`
          INSERT INTO public.second_step_passes
            (id, user_id, factor_id, session_id, purpose, method, target_user_id, created_at,
             created_xact, email_code)
          VALUES (gen_random_uuid(), ${admin}::uuid, ${af?.id ?? ""}::uuid, ${session?.id ?? ""}::uuid,
                  'admin_reset', 'email', ${target.userId}::uuid, clock_timestamp(),
                  pg_current_xact_id(), '111111')`);
      }),
    ).rejects.toMatchObject({ constraint: "second_step_passes_target" });
    expect(
      await db.rows(sql`SELECT state FROM public.second_factors
                        WHERE user_id = ${target.userId}::uuid`),
    ).toEqual([{ state: "active" }]);
  });

  it("emails a reset's code only to a system manager", async () => {
    await ready();
    const org = await organization();
    const person = await emailPerson(org);
    expect(
      await sendSecondStepCode(db, person.token, "admin_reset", person.mail.deliver),
    ).toMatchObject({ code: "invalid_request" });
  });

  it("limits sending: 30 seconds between two, 5 a session and 10 a person in an hour, whoever inserts", async () => {
    await ready();
    const org = await organization();
    const person = await emailPerson(org);
    const p = await pending(person.userId, org);
    for (let i = 0; i < 5; i++) {
      ok2(await sendSecondStepCode(db, p.token, "sign_in", person.mail.deliver));
      const again = await sendSecondStepCode(db, p.token, "sign_in", person.mail.deliver);
      expect(again).toMatchObject({ code: "throttled" });
      await age(p.sessionId, 31);
    }
    const sixth = await sendSecondStepCode(db, p.token, "sign_in", person.mail.deliver);
    expect(sixth).toMatchObject({ code: "throttled" });
    expect(
      sixth.ok ? 0 : (sixth as { retryAfterSeconds?: number }).retryAfterSeconds,
    ).toBeGreaterThan(3000);
    // The database refuses the writer's 6th too.
    const writer = await writerDatabase();
    const [vf] = await db.rows<{ id: string }>(sql`
      SELECT id::text AS id FROM public.second_factors
      WHERE user_id = ${person.userId}::uuid AND state = 'active'`);
    await expect(
      writer.execute(sql`
        INSERT INTO public.second_step_email_codes
          (id, user_id, factor_id, session_id, purpose, salt, code_hash, created_at, expires_at)
        VALUES (gen_random_uuid(), ${person.userId}::uuid, ${vf?.id ?? ""}::uuid,
                ${p.sessionId}::uuid, 'sign_in', ${Buffer.alloc(16)}, sha256(${Buffer.alloc(16)}),
                clock_timestamp(), clock_timestamp() + interval '10 minutes')`),
    ).rejects.toMatchObject({ constraint: "second_step_email_codes_limit" });
    // Across sessions, the person's 10 in an hour (the set-up's code is one).
    let sent = 6;
    let refused = false;
    for (let i = 0; i < 6 && !refused; i++) {
      const s = await pending(person.userId, org);
      const r = await sendSecondStepCode(db, s.token, "sign_in", person.mail.deliver);
      if (r.ok) sent += 1;
      else {
        expect(r).toMatchObject({ code: "throttled" });
        refused = true;
      }
    }
    expect(refused).toBe(true);
    expect(sent).toBe(10);
    expect(person.mail.sent).toHaveLength(10);
  });

  it("sends only to the account's own address, and only for a live session of theirs", async () => {
    await ready();
    const org = await organization();
    const person = await member(org);
    const p = await pending(person.userId, org);
    const writer = await writerDatabase();
    await expect(
      writer.execute(sql`
        INSERT INTO public.second_factors
          (id, user_id, kind, state, ratchet_generation, chain_length, last_step,
           enrol_session_id, created_at, email)
        VALUES (gen_random_uuid(), ${person.userId}::uuid, 'email', 'pending', 0, 1, -1,
                ${p.sessionId}::uuid, clock_timestamp(), 'attacker@example.org')`),
    ).rejects.toMatchObject({ constraint: "second_factors_new_email" });
    // A session that isn't theirs, or a full-session purpose from a waiting one.
    const mail = mailbox();
    ok2(await startEmailEnrolment(db, p.token, mail.deliver));
    expect(await sendSecondStepCode(db, p.token, "reauth", mail.deliver)).toMatchObject({
      ok: false,
    });
    expect(await sendSecondStepCode(db, newSessionToken(), "sign_in", mail.deliver)).toMatchObject({
      ok: false,
    });
    expect(mail.sent).toHaveLength(1);
    // A failed send says so, and the code isn't anywhere in the reply.
    await age(p.sessionId, 31);
    const failed = await sendSecondStepCode(db, p.token, "sign_in", () =>
      Promise.reject(new Error("mail server down")),
    );
    expect(failed).toMatchObject({ code: "delivery_failed" });
  });
});

// S-165's option B (T-150c, D-301, 0321): while another active system
// manager isn't on email, one on email resets no one's authenticator, no
// system manager's two-step (their own included) and makes no system
// manager, by any code; the database refuses the writer's pass too.
describe("a system manager on email, beside one who isn't (T-150c)", () => {
  /** Makes someone a system manager as the owner, past 0321's grant check (system-managers.test.ts tests it). */
  async function promote(userId: UserId): Promise<void> {
    await db.transaction(async (q) => {
      await q.execute(sql`ALTER TABLE public.users DISABLE TRIGGER users_system_admin_change`);
      await q.execute(sql`UPDATE public.users SET system_admin = true WHERE id = ${userId}::uuid`);
      await q.execute(
        sql`ALTER TABLE public.users ENABLE ALWAYS TRIGGER users_system_admin_change`,
      );
    });
  }

  it("can't reset an authenticator or a system manager, nor make one, while another can", async () => {
    await ready();
    await setRule("either");
    const org = await organization();
    const manager = await emailPerson(org);
    await promote(manager.userId);
    // Their sessions ended as they became one: a new one, by email.
    const p = await pending(manager.userId, org);
    ok2(await sendSecondStepCode(db, p.token, "sign_in", manager.mail.deliver));
    const signedIn = await completeSecondStep(db, keys, p.token, {
      source: source(),
      code: manager.mail.last(),
    });
    if (!signedIn.ok) throw new Error(JSON.stringify(signedIn));
    const reset = (target: UserId, recoveryCode: string) =>
      resetSecondFactor(db, keys, signedIn.token, target, { source: source(), recoveryCode }, () =>
        Promise.resolve(),
      );
    const target = await member(org);
    await giveTestFactor(db, keys, target.userId, 3);
    const plain = await emailPerson(org);
    // Every other system manager on email too (or none): option A, as built.
    const codes = [...manager.recoveryCodes];
    expect(await reset(plain.userId, codes.pop() ?? "")).toMatchObject({ ok: true });
    // A system manager with an authenticator of their own: option B from here.
    const keeper = await member(org);
    await giveTestFactor(db, keys, keeper.userId, 3);
    await promote(keeper.userId);
    expect(await reset(target.userId, codes.pop() ?? "")).toMatchObject({
      ok: false,
      issues: [{ code: "not_permitted" }],
    });
    // Themselves (their next set-up wouldn't be on email) and other system managers.
    expect(await reset(manager.userId, codes.pop() ?? "")).toMatchObject({
      ok: false,
      issues: [{ code: "not_permitted" }],
    });
    expect(await reset(keeper.userId, codes.pop() ?? "")).toMatchObject({
      ok: false,
      issues: [{ code: "not_permitted" }],
    });
    // Making a system manager.
    const newcomer = await member(org);
    expect(
      await makeSystemManagerWithSecondStep(db, keys, signedIn.token, newcomer.userId, {
        source: source(),
        recoveryCode: codes.pop() ?? "",
      }),
    ).toMatchObject({ ok: false, issues: [{ code: "not_permitted" }] });
    // Someone with no authenticator who isn't a system manager is still theirs to reset (D-215).
    const plain2 = await emailPerson(org);
    expect(await reset(plain2.userId, codes.pop() ?? "")).toMatchObject({ ok: true });
    // The writer's own passes with their recovery codes are refused too.
    const writer = await writerDatabase();
    const [mf] = await db.rows<{ id: string }>(sql`
      SELECT id::text AS id FROM public.second_factors
      WHERE user_id = ${manager.userId}::uuid AND state = 'active'`);
    for (const [purpose, who] of [
      ["admin_reset", target.userId],
      ["admin_reset", manager.userId],
      ["system_manager", newcomer.userId],
    ] as const) {
      await expect(
        writer.transaction((tx) =>
          tx.execute(sql`
            INSERT INTO public.second_step_passes
              (id, user_id, factor_id, session_id, purpose, method, target_user_id, created_at,
               created_xact, recovery_code)
            VALUES (gen_random_uuid(), ${manager.userId}::uuid, ${mf?.id ?? ""}::uuid,
                    ${p.sessionId}::uuid, ${purpose}, 'recovery', ${who}::uuid,
                    clock_timestamp(), pg_current_xact_id(),
                    ${normalizeRecoveryCode(codes.at(-1)) ?? ""})`),
        ),
      ).rejects.toMatchObject({ constraint: "second_step_passes_reset_by_email_manager" });
    }
    // S-254: nor by first disabling or demoting, in the same transaction, the
    // system manager who isn't on email: since T-150b (0339) only a confirmed
    // removal does that, which takes a second system manager's own code.
    for (const [change, constraint] of [
      [
        sql`UPDATE public.users SET disabled_at = now() WHERE id = ${keeper.userId}::uuid`,
        "users_system_admin_disabled",
      ],
      [
        sql`UPDATE public.users SET system_admin = false WHERE id = ${keeper.userId}::uuid`,
        "users_system_admin_kept",
      ],
    ] as const) {
      await expect(
        writer.transaction(async (tx) => {
          await tx.execute(change);
          await tx.execute(sql`
            INSERT INTO public.second_step_passes
              (id, user_id, factor_id, session_id, purpose, method, target_user_id, created_at,
               created_xact, recovery_code)
            VALUES (gen_random_uuid(), ${manager.userId}::uuid, ${mf?.id ?? ""}::uuid,
                    ${p.sessionId}::uuid, 'admin_reset', 'recovery', ${target.userId}::uuid,
                    clock_timestamp(), pg_current_xact_id(),
                    ${normalizeRecoveryCode(codes.at(-1)) ?? ""})`);
        }),
      ).rejects.toMatchObject({ constraint });
    }
    expect(
      await db.rows(sql`SELECT system_admin, disabled_at FROM public.users
                        WHERE id = ${keeper.userId}::uuid`),
    ).toEqual([{ system_admin: true, disabled_at: null }]);
    expect(
      await db.rows(sql`SELECT state FROM public.second_factors
                        WHERE user_id = ${target.userId}::uuid`),
    ).toEqual([{ state: "active" }]);
  });
});
