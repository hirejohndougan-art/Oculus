// Setting up two-step sign-in from a signed-in account (S-318, D-380,
// 0422): with Password only ticked, nobody is offered a set-up at sign-in,
// so a person with none starts one from their own full session with a
// recent password, by an authenticator app or an emailed code as the rule
// allows; the database takes it only from such a session, only for someone
// with no set-up in use, and an `enrol` pass only confirms a set-up started
// in that session by its own code. Every person and address is invented
// (example.org, RFC 2606).
import { randomUUID } from "node:crypto";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import {
  decodeBase32,
  hashSessionToken,
  hotp,
  newOrganizationId,
  newSessionId,
  newSessionToken,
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
import { openDatabase, type Database, type Queryable } from "./client.js";
import { migrate } from "./migrate.js";
import { readSystemSettings, writeSystemSettings } from "./permissions.js";
import { checkWriterConnection, grantWriterRole } from "./roles.js";
import {
  completePasswordOnlySignIn,
  accountEnrolmentLinkRequired,
  accountEnrolmentMethods,
  completeSecondStep,
  confirmAccountEnrolment,
  passwordOnlyFor,
  resetSecondFactor,
  startAccountEmailEnrolment,
  startAccountEnrolment,
  startEnrolment,
  type EmailCodeMessage,
} from "./second-factor.js";
import { giveTestFactor, testKeyring } from "./second-factor.fixtures.js";
import { resolveSession } from "./sessions.js";
import { sql } from "./sql.js";
import { freshDatabase, testServerUrl, type TestDatabase } from "./test-database.fixtures.js";

const ADMIN_EMAIL = "enrol.admin@example.org";
const ADMIN_PASSWORD = "a rules admin passphrase, invented";
const PASSWORD = "an invented passphrase for the sign-in rules";

const keys = testKeyring();
let testDb: TestDatabase;
let db: Database;
let writer: Database;
let admin: UserId;
let org: OrganizationId;
const cleanups: (() => Promise<void>)[] = [];

function ok<T>(result: Validated<T>): T {
  if (!result.ok) throw new Error(JSON.stringify(result.issues));
  return result.value;
}

let counter = 0;
function source(): string {
  counter += 1;
  return `10.44.0.${String(1 + (counter % 250))}`;
}

async function member(): Promise<{ userId: UserId; email: string }> {
  counter += 1;
  const email = `enrol.person${String(counter)}@example.org`;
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
      displayName: "Invented Rules Person",
      password: PASSWORD,
    }),
  ).userId;
  return { userId, email };
}

/** A session waiting for its second step, inserted as the owner (no scrypt run). */
async function pending(userId: UserId): Promise<{ token: string; sessionId: SessionId }> {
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

/** Sets the sign-in rule as the system manager would (the service's write). */
async function setRule(q: Queryable, rule: unknown): Promise<void> {
  const current = ok(await readSystemSettings(q, { lock: true }));
  ok(
    await writeSystemSettings(
      q,
      { sessionIdleMinutes: 30, sessionAbsoluteMinutes: 720, secondStepMethods: rule },
      current.version,
      admin,
    ),
  );
}

async function writerDatabase(): Promise<Database> {
  const role = `oculus_test_s318w_${String(process.pid)}`;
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
      await s.transaction((q) => run("DROP ROLE IF EXISTS %I", q));
    } finally {
      await s.close();
    }
  });
  await db.transaction((q) => grantWriterRole(q, role));
  const url = new URL(testDb.url);
  url.username = role;
  const w = openDatabase(url.toString(), { max: 2 });
  expect(await checkWriterConnection(w)).toEqual([]);
  return w;
}

beforeAll(async () => {
  testDb = await freshDatabase();
  await migrate({ connectionString: testDb.url });
  db = openDatabase(testDb.url, { max: 4 });
  admin = ok(
    await createFirstSystemAdmin(db, {
      email: ADMIN_EMAIL,
      displayName: "Rules Admin",
      password: ADMIN_PASSWORD,
    }),
  ).userId;
  org = newOrganizationId();
  ok(await insertOrganization(db, { id: org, name: "Invented Enrol Society" }));
  writer = await writerDatabase();
}, 120_000);

afterAll(async () => {
  await writer.close();
  await db.close();
  await testDb.drop();
  for (const cleanup of cleanups) await cleanup();
});

async function codeAt(secret: Uint8Array, offset = 0n): Promise<string> {
  const rows = await db.rows<{ s: string }>(sql`SELECT public.totp_step_now()::text AS s`);
  return hotp(secret, BigInt(rows[0]?.s ?? "0") + offset);
}

/** A full session let in by the password alone (the password just entered). */
async function signedIn(userId: UserId): Promise<{ token: string; sessionId: SessionId }> {
  const p = await pending(userId);
  const done = await completePasswordOnlySignIn(db, p.token, { source: source() });
  if (!done.ok) throw new Error(JSON.stringify(done));
  return { token: done.token, sessionId: p.sessionId };
}

async function ageSession(sessionId: SessionId, seconds: number): Promise<void> {
  await db.transaction(async (q) => {
    await q.execute(sql`ALTER TABLE public.sessions DISABLE TRIGGER sessions_check_change`);
    await q.execute(sql`ALTER TABLE public.sessions DISABLE TRIGGER zzzz_sessions_keep_identity`);
    await q.execute(sql`UPDATE public.sessions SET
        password_at = password_at - make_interval(secs => ${seconds}),
        signed_in_at = signed_in_at - make_interval(secs => ${seconds}),
        created_at = created_at - make_interval(secs => ${seconds}),
        rotated_at = rotated_at - make_interval(secs => ${seconds}),
        second_step_at = second_step_at - make_interval(secs => ${seconds}),
        expires_at = expires_at - make_interval(secs => ${seconds})
      WHERE id = ${sessionId}::uuid`);
    await q.execute(sql`ALTER TABLE public.sessions ENABLE ALWAYS TRIGGER sessions_check_change`);
    await q.execute(
      sql`ALTER TABLE public.sessions ENABLE ALWAYS TRIGGER zzzz_sessions_keep_identity`,
    );
  });
}

function mailbox(): { sent: EmailCodeMessage[]; deliver: (m: EmailCodeMessage) => Promise<void> } {
  const sent: EmailCodeMessage[] = [];
  return {
    sent,
    deliver: (m) => {
      sent.push(m);
      return Promise.resolve();
    },
  };
}

describe("setting up from a signed-in account", () => {
  it("sets up an authenticator, gives recovery codes, keeps this session and ends the others", async () => {
    await setRule(db, ["password", "authenticator"]);
    const person = await member();
    const other = await signedIn(person.userId);
    const s = await signedIn(person.userId);
    const start = await startAccountEnrolment(db, keys, s.token, { issuer: "Invented Society" });
    if (!start.ok) throw new Error(JSON.stringify(start));
    const secret = decodeBase32(start.secret);
    if (secret === undefined) throw new Error("not base32");
    // A wrong code confirms nothing.
    const right = await codeAt(secret);
    const wrong = String((Number(right) + 1) % 1_000_000).padStart(6, "0");
    expect(
      await confirmAccountEnrolment(db, keys, s.token, { code: wrong, source: source() }),
    ).toMatchObject({ ok: false, code: "invalid_code" });
    const done = await confirmAccountEnrolment(db, keys, s.token, {
      code: right,
      source: source(),
    });
    expect(done).toMatchObject({ ok: true, method: "authenticator", ended: 1 });
    if (!done.ok) return;
    expect(done.recoveryCodes).toHaveLength(10);
    expect(await resolveSession(db, s.token)).toMatchObject({ ok: true });
    expect((await resolveSession(db, other.token)).ok).toBe(false);
    expect(
      await db.rows(sql`SELECT purpose, method FROM public.second_step_passes
                        WHERE session_id = ${s.sessionId}::uuid AND purpose = 'enrol'`),
    ).toEqual([{ purpose: "enrol", method: "totp" }]);
    // Now set up, the password alone no longer lets them in while the app is ticked.
    expect(await passwordOnlyFor(db, person.userId)).toBe(false);
    const next = await pending(person.userId);
    expect(await completePasswordOnlySignIn(db, next.token, { source: source() })).toMatchObject({
      code: "code_required",
    });
    const signIn = await completeSecondStep(db, keys, next.token, {
      source: source(),
      code: await codeAt(secret, 1n),
    });
    expect(signIn).toMatchObject({ ok: true });
    // And a second set-up is refused.
    expect(await startAccountEnrolment(db, keys, s.token)).toMatchObject({
      code: "already_enrolled",
    });
  });

  it("sets up emailed codes when the rule allows them", async () => {
    await setRule(db, ["password", "email"]);
    const person = await member();
    const s = await signedIn(person.userId);
    expect(await startAccountEnrolment(db, keys, s.token)).toMatchObject({
      code: "method_not_allowed",
    });
    const box = mailbox();
    const sent = await startAccountEmailEnrolment(db, s.token, box.deliver);
    expect(sent).toMatchObject({ ok: true });
    expect(box.sent).toHaveLength(1);
    expect(box.sent[0]).toMatchObject({ email: person.email, purpose: "enrol" });
    const done = await confirmAccountEnrolment(db, keys, s.token, {
      code: box.sent[0]?.code ?? "",
      source: source(),
    });
    expect(done).toMatchObject({ ok: true, method: "email", ended: 0 });
    expect(
      await db.rows(sql`SELECT kind, state FROM public.second_factors
                        WHERE user_id = ${person.userId}::uuid AND state = 'active'`),
    ).toEqual([{ kind: "email", state: "active" }]);
  });

  it("needs the password entered in the last 10 minutes, here and in the database", async () => {
    await setRule(db, ["password", "authenticator"]);
    const person = await member();
    const s = await signedIn(person.userId);
    await ageSession(s.sessionId, 11 * 60);
    expect(await startAccountEnrolment(db, keys, s.token)).toMatchObject({
      code: "reauthentication_required",
    });
    await expect(
      writer.execute(sql`
        INSERT INTO public.second_factors
          (id, user_id, kind, state, secret_box, ratchet_anchor, ratchet_generation,
           chain_length, last_step, enrol_session_id, created_at, email)
        VALUES (${randomUUID()}::uuid, ${person.userId}::uuid, 'email', 'pending', NULL, NULL, 0,
                1, -1, ${s.sessionId}::uuid, clock_timestamp(), ${person.email})`),
    ).rejects.toMatchObject({ constraint: "second_factors_new_session" });
  });

  it("refuses, in the database, a set-up beside one in use and an enrol pass for anything else", async () => {
    await setRule(db, ["password", "authenticator", "email"]);
    const person = await member();
    const factor = await giveTestFactor(db, keys, person.userId, 3);
    const p = await pending(person.userId);
    const done = await completeSecondStep(db, keys, p.token, {
      source: source(),
      recoveryCode: factor.codes.pop() ?? "",
    });
    if (!done.ok) throw new Error(JSON.stringify(done));
    expect(await startAccountEnrolment(db, keys, done.token)).toMatchObject({
      code: "already_enrolled",
    });
    await expect(
      writer.execute(sql`
        INSERT INTO public.second_factors
          (id, user_id, kind, state, secret_box, ratchet_anchor, ratchet_generation,
           chain_length, last_step, enrol_session_id, created_at, email)
        VALUES (${randomUUID()}::uuid, ${person.userId}::uuid, 'email', 'pending', NULL, NULL, 0,
                1, -1, ${p.sessionId}::uuid, clock_timestamp(), ${person.email})`),
    ).rejects.toMatchObject({ constraint: "second_factors_one_active" });
    // An enrol pass on the factor in use, by a recovery code: refused.
    await expect(
      writer.execute(sql`
        INSERT INTO public.second_step_passes
          (id, user_id, factor_id, session_id, purpose, method, created_at, created_xact,
           recovery_code)
        VALUES (${randomUUID()}::uuid, ${person.userId}::uuid, ${factor.factorId}::uuid,
                ${p.sessionId}::uuid, 'enrol', 'recovery', clock_timestamp(),
                pg_current_xact_id(), ${factor.codes.pop() ?? ""})`),
    ).rejects.toMatchObject({ constraint: "second_step_passes_factor" });
    // Nor the password alone or the desktop mark for a set-up.
    const plain = await member();
    const s = await signedIn(plain.userId);
    for (const method of ["password", "desktop"]) {
      await expect(
        writer.execute(sql`
          INSERT INTO public.second_step_passes
            (id, user_id, factor_id, session_id, purpose, method, created_at, created_xact)
          VALUES (${randomUUID()}::uuid, ${plain.userId}::uuid, NULL, ${s.sessionId}::uuid,
                  'enrol', ${method}, clock_timestamp(), pg_current_xact_id())`),
      ).rejects.toMatchObject({
        constraint: expect.stringMatching(/^second_step_passes_/) as unknown,
      });
    }
  });

  it("confirms only the set-up started in the same session", async () => {
    await setRule(db, ["password", "authenticator"]);
    const person = await member();
    const a = await signedIn(person.userId);
    const b = await signedIn(person.userId);
    const start = await startAccountEnrolment(db, keys, a.token);
    if (!start.ok) throw new Error(JSON.stringify(start));
    const secret = decodeBase32(start.secret);
    if (secret === undefined) throw new Error("not base32");
    expect(
      await confirmAccountEnrolment(db, keys, b.token, {
        code: await codeAt(secret),
        source: source(),
      }),
    ).toMatchObject({ ok: false, code: "enrolment_required" });
    // The waiting-session set-up stays the waiting session's: a sign-in's
    // start from a full session token is no session.
    expect(await startEnrolment(db, keys, a.token)).toMatchObject({ ok: false });
  });

  it("refuses, in the database, an enrol pass for another session's set-up or by a recovery code", async () => {
    await setRule(db, ["password", "authenticator"]);
    const person = await member();
    const a = await signedIn(person.userId);
    const b = await signedIn(person.userId);
    const start = await startAccountEnrolment(db, keys, a.token);
    if (!start.ok) throw new Error(JSON.stringify(start));
    const factor = (
      await db.rows<{ id: string }>(sql`
        SELECT id::text AS id FROM public.second_factors
        WHERE user_id = ${person.userId}::uuid AND state = 'pending'`)
    )[0]?.id;
    for (const [session, method, extra] of [
      [b.sessionId, "totp", sql`1, ${Buffer.alloc(32, 7)}, NULL`],
      [a.sessionId, "recovery", sql`NULL, NULL, ${"AAAA-BBBB-CCCC-DDDD-EEEE-FFFF"}`],
    ] as const) {
      await expect(
        writer.execute(sql`
          INSERT INTO public.second_step_passes
            (id, user_id, factor_id, session_id, purpose, method, step, reveal, recovery_code,
             created_at, created_xact)
          VALUES (${randomUUID()}::uuid, ${person.userId}::uuid, ${factor ?? ""}::uuid,
                  ${session}::uuid, 'enrol', ${method}, ${extra}, clock_timestamp(),
                  pg_current_xact_id())`),
      ).rejects.toMatchObject({ constraint: "second_step_passes_factor" });
    }
  });

  it("after a reset, is offered with the set-up code from the link, and only with it (S-390)", async () => {
    await setRule(db, ["password", "authenticator"]);
    const person = await member();
    expect(await accountEnrolmentMethods(db, person.userId, false)).toEqual(["authenticator"]);
    expect(await accountEnrolmentLinkRequired(db, person.userId)).toBe(false);
    // A system manager signed in with the password alone resets them.
    const adminSession = await signedIn(admin);
    const links: string[] = [];
    const reset = await resetSecondFactor(
      db,
      keys,
      adminSession.token,
      person.userId,
      { source: source() },
      (m) => {
        links.push(m.token);
        return Promise.resolve();
      },
    );
    expect(reset).toMatchObject({ ok: true });
    const link = links[0] ?? "";
    expect(link).not.toBe("");
    expect(await accountEnrolmentMethods(db, person.userId, false)).toEqual(["authenticator"]);
    expect(await accountEnrolmentLinkRequired(db, person.userId)).toBe(true);
    const s = await signedIn(person.userId);
    // Without the code, or with a wrong one, refused.
    for (const enrolmentToken of [undefined, "an-invented-wrong-set-up-code", link + "x"]) {
      expect(
        await startAccountEnrolment(
          db,
          keys,
          s.token,
          enrolmentToken === undefined ? {} : { enrolmentToken },
        ),
      ).toMatchObject({ code: "enrolment_token_required" });
    }
    // Another person's link is no use to them.
    const other = await member();
    const otherLinks: string[] = [];
    expect(
      await resetSecondFactor(
        db,
        keys,
        adminSession.token,
        other.userId,
        { source: source() },
        (m) => {
          otherLinks.push(m.token);
          return Promise.resolve();
        },
      ),
    ).toMatchObject({ ok: true });
    expect(
      await startAccountEnrolment(db, keys, s.token, { enrolmentToken: otherLinks[0] ?? "" }),
    ).toMatchObject({ code: "enrolment_token_required" });
    // With the code from their own link: set up, and the link used up.
    const start = await startAccountEnrolment(db, keys, s.token, { enrolmentToken: link });
    if (!start.ok) throw new Error(JSON.stringify(start));
    const secret = decodeBase32(start.secret);
    if (secret === undefined) throw new Error("not base32");
    const done = await confirmAccountEnrolment(db, keys, s.token, {
      code: await codeAt(secret),
      source: source(),
    });
    expect(done).toMatchObject({ ok: true, method: "authenticator" });
    expect(await accountEnrolmentLinkRequired(db, person.userId)).toBe(false);
    expect(await accountEnrolmentMethods(db, person.userId, false)).toEqual([]);
  });

  it("needs a session at all", async () => {
    expect(await startAccountEnrolment(db, keys, newSessionToken())).toMatchObject({
      ok: false,
      code: "no_session",
    });
    expect(
      await confirmAccountEnrolment(db, keys, newSessionToken(), {
        code: "123456",
        source: source(),
      }),
    ).toMatchObject({ ok: false, code: "no_session" });
  });
});
