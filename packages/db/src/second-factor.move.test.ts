// Moving from an emailed code to an authenticator app (T-104d, D-220, 0268)
// on a freshly migrated database: the move from a full session with a
// recent password and emailed code, its one transaction (the authenticator
// in use, the email factor revoked, new recovery codes, the other sessions
// ended), the System settings' rule, and the attacks: confirming without a
// code, revoking the email factor without the confirmed authenticator, two
// factors in use, a move for someone not on email or back to email, a
// code reused or from another session, and the writer role with direct
// SQL. Every person and address is invented (example.org, RFC 2606); the
// key is a hash of a phrase saying it is fake.
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import {
  decodeBase32,
  hashSessionToken,
  hotp,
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
import { openDatabase, type Database, type Queryable, type Row } from "./client.js";
import { migrate } from "./migrate.js";
import { readSystemSettings, writeSystemSettings } from "./permissions.js";
import { checkWriterConnection, grantWriterRole } from "./roles.js";
import {
  TOTP_CHAIN_LENGTH,
  authenticatorMoveFor,
  chainLink,
  completeSecondStep,
  confirmAuthenticatorMove,
  confirmEnrolment,
  reauthenticate,
  resetSecondFactor,
  secondFactorStatus,
  sendSecondStepCode,
  startAuthenticatorMove,
  startEmailEnrolment,
  type EmailCodeMessage,
  type EnrolmentMessage,
} from "./second-factor.js";
import { giveTestFactor, testKeyring } from "./second-factor.fixtures.js";
import { resolveSession, runCleanup } from "./sessions.js";
import { sql, type Sql } from "./sql.js";
import { freshDatabase, testServerUrl, type TestDatabase } from "./test-database.fixtures.js";

const ADMIN_EMAIL = "move.admin@example.org";
const ADMIN_PASSWORD = "a moving admin passphrase, invented";
const PASSWORD = "an invented passphrase for moving";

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
      displayName: "Move Admin",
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

function ok2(result: { readonly ok: boolean }): void {
  if (!result.ok) throw new Error(JSON.stringify(result));
}

let counter = 0;
function unique(): number {
  counter += 1;
  return counter;
}
function source(): string {
  const n = unique();
  return `10.43.${String(Math.floor(n / 250))}.${String(1 + (n % 250))}`;
}

async function organization(): Promise<OrganizationId> {
  const id = newOrganizationId();
  ok(await insertOrganization(db, { id, name: `Invented Society ${String(unique())}` }));
  return id;
}

/** A new person in `org`, with no two-step set-up. */
async function member(org: OrganizationId): Promise<{ userId: UserId; email: string }> {
  const email = `moving.person${String(unique())}@example.org`;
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

interface EmailPerson {
  readonly userId: UserId;
  readonly email: string;
  readonly org: OrganizationId;
  readonly mail: ReturnType<typeof mailbox>;
  readonly recoveryCodes: readonly string[];
}

/** Sets up two-step sign-in by email for a new person; their mailbox and recovery codes. */
async function emailPerson(org: OrganizationId): Promise<EmailPerson & { token: string }> {
  const person = await member(org);
  const mail = mailbox();
  const p = await pending(person.userId, org);
  ok2(await startEmailEnrolment(db, p.token, mail.deliver));
  const done = await confirmEnrolment(db, keys, p.token, { code: mail.last(), source: source() });
  if (!done.ok) throw new Error(JSON.stringify(done));
  return { ...person, org, mail, recoveryCodes: done.recoveryCodes, token: done.token };
}

/** Signs in with an emailed code: a full session, its password and code just entered. */
async function signInByEmail(
  person: EmailPerson,
): Promise<{ token: string; sessionId: SessionId }> {
  const p = await pending(person.userId, person.org);
  ok2(await sendSecondStepCode(db, p.token, "sign_in", person.mail.deliver));
  const done = await completeSecondStep(db, keys, p.token, {
    source: source(),
    code: person.mail.last(),
  });
  if (!done.ok) throw new Error(JSON.stringify(done));
  return { token: done.token, sessionId: p.sessionId };
}

/**
 * The system manager on emailed codes (set up once for this file), signed
 * in: their full session and a mailbox for their codes.
 */
async function emailAdmin(
  org: OrganizationId,
): Promise<{ token: string; sessionId: SessionId; mail: ReturnType<typeof mailbox> }> {
  const mail = mailbox();
  const rows = await db.rows<{ kind: string }>(sql`
    SELECT kind FROM public.second_factors WHERE user_id = ${admin}::uuid AND state = 'active'`);
  if (rows[0] === undefined) {
    const p = await pending(admin, org);
    ok2(await startEmailEnrolment(db, p.token, mail.deliver));
    const done = await confirmEnrolment(db, keys, p.token, { code: mail.last(), source: source() });
    if (!done.ok) throw new Error(JSON.stringify(done));
    return { token: done.token, sessionId: p.sessionId, mail };
  }
  const p = await pending(admin, org);
  ok2(await sendSecondStepCode(db, p.token, "sign_in", mail.deliver));
  const done = await completeSecondStep(db, keys, p.token, { source: source(), code: mail.last() });
  if (!done.ok) throw new Error(JSON.stringify(done));
  return { token: done.token, sessionId: p.sessionId, mail };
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

/** Moves a session's password and second step back in time (the owner, guards off in this transaction only). */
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

async function stepNow(q: Queryable = db): Promise<bigint> {
  const rows = await q.rows<{ s: string }>(sql`SELECT public.totp_step_now()::text AS s`);
  return BigInt(rows[0]?.s ?? "0");
}

/** The secret a move's start gave, as bytes. */
function secretOf(start: { readonly secret: string }): Uint8Array {
  const secret = decodeBase32(start.secret);
  if (secret === undefined) throw new Error("not base32");
  return secret;
}

async function codeNow(secret: Uint8Array): Promise<string> {
  return hotp(secret, await stepNow());
}

async function factorsOf(
  userId: UserId,
): Promise<{ id: string; kind: string; state: string; replaces: string | null }[]> {
  return db.rows(sql`
    SELECT id::text AS id, kind, state, replaces::text AS replaces FROM public.second_factors
    WHERE user_id = ${userId}::uuid ORDER BY created_at`);
}

async function writerDatabase(): Promise<Database> {
  const role = `oculus_test_t104d_${unique().toString()}_${String(process.pid)}`;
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

describe("moving from emailed codes to an authenticator", () => {
  it("sets up an authenticator beside the emailed codes, then swaps them in one transaction", async () => {
    await ready();
    const org = await organization();
    const person = await emailPerson(org);
    const here = await signInByEmail(person);
    const elsewhere = await signInByEmail(person);
    const waiting = await pending(person.userId, org);

    const start = await startAuthenticatorMove(db, keys, here.token);
    if (!start.ok) throw new Error(JSON.stringify(start));
    expect(start.otpauthUri).toMatch(/^otpauth:\/\/totp\//);
    const secret = secretOf(start);
    // A pending authenticator beside the email factor, which keeps working.
    const [email, totp] = await factorsOf(person.userId);
    expect(email).toMatchObject({ kind: "email", state: "active", replaces: null });
    expect(totp).toMatchObject({ kind: "totp", state: "pending", replaces: email?.id });
    expect(await secondFactorStatus(db, here.token)).toMatchObject({ method: "email" });
    ok2(await sendSecondStepCode(db, waiting.token, "sign_in", person.mail.deliver));
    const lastEmailed = person.mail.last();
    // The move's own emailed code, to this session.
    ok2(await sendSecondStepCode(db, here.token, "move", person.mail.deliver));
    const moveCode = person.mail.last();
    expect(person.mail.sent.at(-1)?.purpose).toBe("move");

    const right = await codeNow(secret);
    const wrong = right === "000000" ? "000001" : "000000";
    const otherDigits = moveCode === "000000" ? "000001" : "000000";
    // The review's attack: the session (a stolen cookie) and the new app,
    // but not the person's current emailed code. Nothing changes.
    expect(
      await confirmAuthenticatorMove(db, keys, here.token, { code: right, source: source() }),
    ).toMatchObject({ ok: false, code: "invalid_request" });
    expect(
      await confirmAuthenticatorMove(db, keys, here.token, {
        code: right,
        emailCode: otherDigits,
        source: source(),
      }),
    ).toMatchObject({ ok: false, code: "invalid_code" });
    expect(
      await confirmAuthenticatorMove(db, keys, here.token, {
        code: right,
        emailCode: lastEmailed,
        source: source(),
      }),
    ).toMatchObject({ ok: false, code: "invalid_code" });
    // A wrong app code changes nothing either.
    expect(
      await confirmAuthenticatorMove(db, keys, here.token, {
        code: wrong,
        emailCode: moveCode,
        source: source(),
      }),
    ).toMatchObject({ ok: false, code: "invalid_code" });
    expect((await factorsOf(person.userId)).map((f) => f.state)).toEqual(["active", "pending"]);

    const done = await confirmAuthenticatorMove(db, keys, here.token, {
      code: right,
      emailCode: moveCode,
      source: source(),
    });
    if (!done.ok) throw new Error(JSON.stringify(done));
    expect(done.recoveryCodes).toHaveLength(10);
    // The set-up's session, the other full one and the sign-in waiting for
    // its code: all by email.
    expect(done.ended).toBe(3);
    expect((await factorsOf(person.userId)).map((f) => [f.kind, f.state])).toEqual([
      ["email", "revoked"],
      ["totp", "active"],
    ]);
    // This session stays signed in; the others ended.
    expect(await resolveSession(db, here.token)).toMatchObject({ ok: true });
    expect(await resolveSession(db, elsewhere.token)).toMatchObject({ code: "no_session" });
    expect(
      await completeSecondStep(db, keys, waiting.token, { source: source(), code: lastEmailed }),
    ).toMatchObject({ ok: false });
    expect(await secondFactorStatus(db, here.token)).toMatchObject({
      method: "authenticator",
      recoveryCodesLeft: 10,
    });
    // No emailed code any more, and the old recovery codes stopped.
    const next = await pending(person.userId, org);
    expect(await sendSecondStepCode(db, next.token, "sign_in", person.mail.deliver)).toMatchObject({
      code: "not_by_email",
    });
    expect(
      await completeSecondStep(db, keys, next.token, {
        source: source(),
        recoveryCode: person.recoveryCodes[0] ?? "",
      }),
    ).toMatchObject({ code: "invalid_code" });
    // The new recovery codes and the app work.
    const third = await pending(person.userId, org);
    expect(
      await completeSecondStep(db, keys, third.token, {
        source: source(),
        recoveryCode: done.recoveryCodes[0] ?? "",
      }),
    ).toMatchObject({ ok: true });
    // The same code can't confirm again: there is no move left to confirm.
    expect(
      await confirmAuthenticatorMove(db, keys, here.token, {
        code: right,
        emailCode: moveCode,
        source: source(),
      }),
    ).toMatchObject({ code: "move_not_started" });
    // There is no way back to email by starting again.
    expect(await startAuthenticatorMove(db, keys, here.token)).toMatchObject({
      code: "not_by_email",
    });
    const back = await pending(person.userId, org);
    expect(await startEmailEnrolment(db, back.token, person.mail.deliver)).toMatchObject({
      code: "already_enrolled",
    });
  });

  it("needs the password and an emailed code from the last 10 minutes, and replaces an unconfirmed start", async () => {
    await ready();
    const org = await organization();
    const person = await emailPerson(org);
    const here = await signInByEmail(person);
    await ageSession(here.sessionId, 11 * 60);
    expect(await startAuthenticatorMove(db, keys, here.token)).toMatchObject({
      code: "reauthentication_required",
    });
    // Entering the password and an emailed code again.
    ok2(await sendSecondStepCode(db, here.token, "reauth", person.mail.deliver));
    const again = await reauthenticate(db, keys, here.token, {
      password: PASSWORD,
      source: source(),
      code: person.mail.last(),
    });
    if (!again.ok) throw new Error(JSON.stringify(again));
    const first = await startAuthenticatorMove(db, keys, again.token);
    if (!first.ok) throw new Error(JSON.stringify(first));
    const second = await startAuthenticatorMove(db, keys, again.token);
    if (!second.ok) throw new Error(JSON.stringify(second));
    ok2(await sendSecondStepCode(db, again.token, "move", person.mail.deliver));
    const moveCode = person.mail.last();
    // The first start's app no longer confirms; the second's does.
    expect(
      await confirmAuthenticatorMove(db, keys, again.token, {
        code: await codeNow(secretOf(first)),
        emailCode: moveCode,
        source: source(),
      }),
    ).toMatchObject({ code: "invalid_code" });
    expect((await factorsOf(person.userId)).map((f) => [f.kind, f.state])).toEqual([
      ["email", "active"],
      ["totp", "revoked"],
      ["totp", "pending"],
    ]);
    ok2(
      await confirmAuthenticatorMove(db, keys, again.token, {
        code: await codeNow(secretOf(second)),
        emailCode: moveCode,
        source: source(),
      }),
    );
  });

  it("is confirmed only from the session that started it", async () => {
    await ready();
    const org = await organization();
    const person = await emailPerson(org);
    const here = await signInByEmail(person);
    const other = await signInByEmail(person);
    const start = await startAuthenticatorMove(db, keys, here.token);
    if (!start.ok) throw new Error(JSON.stringify(start));
    expect(
      await confirmAuthenticatorMove(db, keys, other.token, {
        code: await codeNow(secretOf(start)),
        recoveryCode: person.recoveryCodes[0] ?? "",
        source: source(),
      }),
    ).toMatchObject({ code: "move_not_started" });
    // Nor is its emailed code sent to another session.
    expect(await sendSecondStepCode(db, other.token, "move", person.mail.deliver)).toMatchObject({
      code: "move_not_started",
    });
    expect((await factorsOf(person.userId)).map((f) => f.state)).toEqual(["active", "pending"]);
  });

  it("refuses someone with an authenticator or no set-up, and follows the rule", async () => {
    await ready();
    const org = await organization();
    // An authenticator: never moved (nor back to email).
    const withApp = await member(org);
    const factor = await giveTestFactor(db, keys, withApp.userId);
    const p = await pending(withApp.userId, org);
    const signed = await completeSecondStep(db, keys, p.token, {
      source: source(),
      recoveryCode: factor.codes[0] ?? "",
    });
    if (!signed.ok) throw new Error(JSON.stringify(signed));
    expect(await startAuthenticatorMove(db, keys, signed.token)).toMatchObject({
      code: "not_by_email",
    });
    expect(await authenticatorMoveFor(db, withApp.userId, true)).toBeNull();
    // On email: offered under "either", required under "authenticator only"
    // or while mail isn't working, refused under "email only".
    const person = await emailPerson(org);
    try {
      expect(await authenticatorMoveFor(db, person.userId, true)).toBe("offered");
      expect(await authenticatorMoveFor(db, person.userId, false)).toBe("required");
      await setRule("authenticator");
      expect(await authenticatorMoveFor(db, person.userId, true)).toBe("required");
      await setRule("email");
      expect(await authenticatorMoveFor(db, person.userId, true)).toBeNull();
      expect(await authenticatorMoveFor(db, person.userId, false)).toBe("required");
      const here = await signInByEmail(person);
      expect(
        await startAuthenticatorMove(db, keys, here.token, { mailAvailable: true }),
      ).toMatchObject({ code: "method_not_allowed" });
      expect(
        await startAuthenticatorMove(db, keys, here.token, { mailAvailable: false }),
      ).toMatchObject({ ok: true });
    } finally {
      await setRule(undefined);
    }
  });

  // Full review run F03 (S-1520): the two codes of one confirmation were
  // counted as two tries, the first right one included.
  it("takes the two right codes after four wrong ones, as any other code is", async () => {
    await ready();
    const org = await organization();
    const person = await emailPerson(org);
    const here = await signInByEmail(person);
    const start = await startAuthenticatorMove(db, keys, here.token);
    if (!start.ok) throw new Error(JSON.stringify(start));
    ok2(await sendSecondStepCode(db, here.token, "move", person.mail.deliver));
    const emailCode = person.mail.last();
    const confirm = async (which: "email" | "app" | "none") => {
      const code = await codeNow(secretOf(start));
      const not = (c: string): string => (c === "000000" ? "000001" : "000000");
      return confirmAuthenticatorMove(db, keys, here.token, {
        code: which === "app" ? not(code) : code,
        emailCode: which === "email" ? not(emailCode) : emailCode,
        source: source(),
      });
    };
    // Four wrong tries, whichever code was the wrong one.
    for (const which of ["email", "app", "email", "app"] as const) {
      expect(await confirm(which)).toMatchObject({ ok: false, code: "invalid_code" });
    }
    expect(await confirm("none")).toMatchObject({ ok: true });
    expect(await resolveSession(db, here.token)).toMatchObject({ ok: true });
  });

  it("still ends the session at the fifth wrong code, whichever one it is", async () => {
    await ready();
    const org = await organization();
    const person = await emailPerson(org);
    const here = await signInByEmail(person);
    const start = await startAuthenticatorMove(db, keys, here.token);
    if (!start.ok) throw new Error(JSON.stringify(start));
    ok2(await sendSecondStepCode(db, here.token, "move", person.mail.deliver));
    const emailCode = person.mail.last();
    for (let i = 1; i <= 5; i++) {
      const right = await codeNow(secretOf(start));
      expect(
        await confirmAuthenticatorMove(db, keys, here.token, {
          code: right === "000000" ? "000001" : "000000",
          emailCode,
          source: source(),
        }),
      ).toMatchObject({ ok: false, code: i < 5 ? "invalid_code" : "too_many_attempts" });
    }
    expect(await resolveSession(db, here.token)).toMatchObject({ code: "no_session" });
  });

  it("signs in by one last emailed code while the rule is authenticator only, then moves", async () => {
    await ready();
    const org = await organization();
    const person = await emailPerson(org);
    try {
      await setRule("authenticator");
      const here = await signInByEmail(person);
      expect(await authenticatorMoveFor(db, person.userId, true)).toBe("required");
      const start = await startAuthenticatorMove(db, keys, here.token, { mailAvailable: true });
      if (!start.ok) throw new Error(JSON.stringify(start));
      // With a recovery code instead of an emailed one.
      ok2(
        await confirmAuthenticatorMove(db, keys, here.token, {
          code: await codeNow(secretOf(start)),
          recoveryCode: person.recoveryCodes[0] ?? "",
          source: source(),
        }),
      );
      expect(await authenticatorMoveFor(db, person.userId, true)).toBeNull();
    } finally {
      await setRule(undefined);
    }
  });

  it("is undone by a system manager's reset while it waits, even one on emailed codes", async () => {
    await ready();
    const org = await organization();
    const person = await emailPerson(org);
    const here = await signInByEmail(person);
    ok2(await startAuthenticatorMove(db, keys, here.token));
    // The system manager, on emailed codes: the person mid-move is still on
    // email, so their emailed code may reset them (D-215's guard is about
    // an authenticator in use).
    const manager = await emailAdmin(org);
    const managerMail = manager.mail;
    ok2(await sendSecondStepCode(db, manager.token, "admin_reset", managerMail.deliver));
    const box: EnrolmentMessage[] = [];
    const reset = await resetSecondFactor(
      db,
      keys,
      manager.token,
      person.userId,
      { source: source(), code: managerMail.last() },
      (m) => {
        box.push(m);
        return Promise.resolve();
      },
    );
    expect(reset).toMatchObject({ ok: true, value: { reset: true } });
    expect((await factorsOf(person.userId)).map((f) => f.state)).toEqual(["revoked", "revoked"]);
  });
});

// ---------------------------------------------------------------------------

describe("the database's hold on a move (the writer role)", () => {
  it("refuses confirming without the code, revoking the email without the confirmation, and a second factor in use", async () => {
    await ready();
    const org = await organization();
    const writer = await writerDatabase();
    const person = await emailPerson(org);
    const here = await signInByEmail(person);
    const start = await startAuthenticatorMove(db, keys, here.token);
    if (!start.ok) throw new Error(JSON.stringify(start));
    const [email, totp] = await factorsOf(person.userId);
    const emailId = email?.id ?? "";
    const totpId = totp?.id ?? "";
    const secret = secretOf(start);
    // The next link back: what a code from the app proves.
    const link = chainLink(secret, totpId, TOTP_CHAIN_LENGTH - 1);
    const step = await stepNow();

    // 1. The authenticator into use without a code, or with a made-up link.
    await expect(
      writer.execute(
        sql`UPDATE public.second_factors SET state = 'active' WHERE id = ${totpId}::uuid`,
      ),
    ).rejects.toMatchObject({ constraint: "second_factors_state" });
    await expect(
      writer.execute(sql`UPDATE public.second_factors
        SET ratchet_anchor = ${Buffer.alloc(32, 7)}, ratchet_generation = 1,
            last_step = ${step.toString()}::bigint, state = 'active'
        WHERE id = ${totpId}::uuid`),
    ).rejects.toMatchObject({ constraint: "second_factors_ratchet" });
    // 2. The email factor revoked on its own, even with the right link.
    await expect(
      writer.execute(sql`UPDATE public.second_factors SET state = 'revoked'
        WHERE id = ${emailId}::uuid`),
    ).rejects.toMatchObject({ constraint: "second_factors_state" });
    // 2b. The authenticator into use with the right link but without the
    // person's emailed (or recovery) code passed for the move.
    await expect(
      writer.transaction(async (tx) => {
        await tx.execute(sql`SET CONSTRAINTS public.second_factors_one_active DEFERRED`);
        await tx.execute(sql`UPDATE public.second_factors
          SET ratchet_anchor = ${link}, ratchet_generation = 1,
              last_step = ${step.toString()}::bigint, state = 'active'
          WHERE id = ${totpId}::uuid`);
      }),
    ).rejects.toMatchObject({ constraint: "second_factors_move" });
    // 3. A replacement changed, two factors in use.
    await expect(
      writer.execute(sql`UPDATE public.second_factors SET replaces = NULL
        WHERE id = ${totpId}::uuid`),
    ).rejects.toMatchObject({ code: expect.stringMatching(/^23/) as unknown });
    await expect(
      writer.execute(sql`INSERT INTO public.second_factors (id, user_id, kind, state, secret_box,
          ratchet_anchor, ratchet_generation, chain_length, last_step, enrol_session_id,
          created_at, confirmed_at, confirmed_xact)
        VALUES (gen_random_uuid(), ${person.userId}::uuid, 'totp', 'active',
          ${Buffer.alloc(60, 4)}, ${Buffer.alloc(32, 5)}, 0, 100, -1, ${here.sessionId}::uuid,
          now(), now(), pg_current_xact_id())`),
    ).rejects.toMatchObject({ constraint: "second_factors_new" });
    // 4. A move pass for the factor in use from another session, by recovery
    // code on the authenticator, or the app's code from another session or
    // without the emailed (or recovery) code's pass (the review's stolen
    // cookie, in the database).
    const other = await signInByEmail(person);
    const movePass = (
      factorId: string,
      sessionId: SessionId,
      method: string,
      extra: { reveal?: Buffer; step?: bigint; recovery?: string },
    ) => sql`
      INSERT INTO public.second_step_passes
        (id, user_id, factor_id, session_id, purpose, method, step, created_at, created_xact,
         reveal, recovery_code)
      VALUES (gen_random_uuid(), ${person.userId}::uuid, ${factorId}::uuid, ${sessionId}::uuid,
              'move', ${method}, ${extra.step === undefined ? null : extra.step.toString()}::bigint,
              clock_timestamp(), pg_current_xact_id(), ${extra.reveal ?? null}::bytea,
              ${extra.recovery === undefined ? null : (normalizeRecoveryCode(extra.recovery) ?? "")})`;
    await expect(
      writer.execute(
        movePass(emailId, other.sessionId, "recovery", { recovery: person.recoveryCodes[1] ?? "" }),
      ),
    ).rejects.toMatchObject({ constraint: "second_step_passes_factor" });
    await expect(
      writer.execute(
        movePass(totpId, here.sessionId, "recovery", { recovery: person.recoveryCodes[1] ?? "" }),
      ),
    ).rejects.toMatchObject({ constraint: "second_step_passes_factor" });
    await expect(
      writer.execute(movePass(totpId, other.sessionId, "totp", { reveal: link, step })),
    ).rejects.toMatchObject({ constraint: "second_step_passes_factor" });
    await expect(
      writer.execute(movePass(totpId, here.sessionId, "totp", { reveal: link, step })),
    ).rejects.toMatchObject({ constraint: "second_step_passes_move_code" });
    // The emailed code's pass in another transaction doesn't count.
    await writer.execute(
      movePass(emailId, here.sessionId, "recovery", { recovery: person.recoveryCodes[2] ?? "" }),
    );
    await expect(
      writer.execute(movePass(totpId, here.sessionId, "totp", { reveal: link, step })),
    ).rejects.toMatchObject({ constraint: "second_step_passes_move_code" });
    // A sign-in pass doesn't confirm a move's authenticator either.
    const waiting = await pending(person.userId, org);
    await expect(
      writer.execute(sql`
        INSERT INTO public.second_step_passes
          (id, user_id, factor_id, session_id, purpose, method, step, created_at, created_xact,
           reveal)
        VALUES (gen_random_uuid(), ${person.userId}::uuid, ${totpId}::uuid,
                ${waiting.sessionId}::uuid, 'sign_in', 'totp', ${step.toString()}::bigint,
                clock_timestamp(), pg_current_xact_id(), ${link})`),
    ).rejects.toMatchObject({ constraint: "second_step_passes_factor" });
    // Nothing changed.
    expect((await factorsOf(person.userId)).map((f) => f.state)).toEqual(["active", "pending"]);
    // With a recovery code and the link (that is, the app's secret), in its
    // own session and one transaction, the move goes through, and both
    // changes come together.
    await writer.transaction(async (tx) => {
      await tx.execute(
        movePass(emailId, here.sessionId, "recovery", { recovery: person.recoveryCodes[3] ?? "" }),
      );
      await tx.execute(movePass(totpId, here.sessionId, "totp", { reveal: link, step }));
    });
    expect((await factorsOf(person.userId)).map((f) => f.state)).toEqual(["revoked", "active"]);
    // The link once used is used: a replay is refused.
    await expect(
      writer.execute(sql`
        INSERT INTO public.second_step_passes
          (id, user_id, factor_id, session_id, purpose, method, step, created_at, created_xact,
           reveal)
        VALUES (gen_random_uuid(), ${person.userId}::uuid, ${totpId}::uuid,
                ${here.sessionId}::uuid, 'move', 'totp', ${step.toString()}::bigint,
                clock_timestamp(), pg_current_xact_id(), ${link})`),
    ).rejects.toMatchObject({ constraint: "second_step_passes_factor" });
  });

  it("refuses a move for someone not on email, back to email, or from an old or waiting session", async () => {
    await ready();
    const org = await organization();
    const writer = await writerDatabase();
    const insertMove = (
      userId: UserId,
      kind: "totp" | "email",
      replaces: string,
      sessionId: SessionId,
      email: string | null,
    ) => sql`
      INSERT INTO public.second_factors (id, user_id, kind, state, secret_box, ratchet_anchor,
          ratchet_generation, chain_length, last_step, enrol_session_id, created_at, replaces, email)
      VALUES (gen_random_uuid(), ${userId}::uuid, ${kind}, 'pending',
        ${kind === "totp" ? Buffer.alloc(60, 4) : null}::bytea,
        ${kind === "totp" ? Buffer.alloc(32, 5) : null}::bytea, 0, ${kind === "totp" ? 100 : 1},
        -1, ${sessionId}::uuid, now(), ${replaces}::uuid, ${email})`;
    // Someone with an authenticator: nothing to move from.
    const withApp = await member(org);
    const app = await giveTestFactor(db, keys, withApp.userId);
    const ap = await pending(withApp.userId, org);
    const signed = await completeSecondStep(db, keys, ap.token, {
      source: source(),
      recoveryCode: app.codes[0] ?? "",
    });
    if (!signed.ok) throw new Error(JSON.stringify(signed));
    await expect(
      writer.execute(insertMove(withApp.userId, "totp", app.factorId, ap.sessionId, null)),
    ).rejects.toMatchObject({ constraint: "second_factors_move" });
    // Back to email beside an authenticator: never.
    await expect(
      writer.execute(
        insertMove(withApp.userId, "email", app.factorId, ap.sessionId, withApp.email),
      ),
    ).rejects.toMatchObject({ constraint: "second_factors_move" });
    // Someone on email, but from a session without a recent password and
    // code, or from a sign-in still waiting for its code.
    const person = await emailPerson(org);
    const [email] = await factorsOf(person.userId);
    const old = await signInByEmail(person);
    await ageSession(old.sessionId, 11 * 60);
    await expect(
      writer.execute(insertMove(person.userId, "totp", email?.id ?? "", old.sessionId, null)),
    ).rejects.toMatchObject({ constraint: "second_factors_move_session" });
    const waiting = await pending(person.userId, org);
    await expect(
      writer.execute(insertMove(person.userId, "totp", email?.id ?? "", waiting.sessionId, null)),
    ).rejects.toMatchObject({ constraint: "second_factors_move_session" });
    // Another person's email factor, from this person's session.
    const other = await emailPerson(org);
    const [otherEmail] = await factorsOf(other.userId);
    const fresh = await signInByEmail(person);
    await expect(
      writer.execute(
        insertMove(person.userId, "totp", otherEmail?.id ?? "", fresh.sessionId, null),
      ),
    ).rejects.toMatchObject({ code: expect.stringMatching(/^23/) as unknown });
    // A plain set-up beside the factor in use, from a waiting session.
    await expect(
      writer.execute(sql`
        INSERT INTO public.second_factors (id, user_id, kind, state, secret_box, ratchet_anchor,
            ratchet_generation, chain_length, last_step, enrol_session_id, created_at)
        VALUES (gen_random_uuid(), ${person.userId}::uuid, 'totp', 'pending',
          ${Buffer.alloc(60, 4)}, ${Buffer.alloc(32, 5)}, 0, 100, -1, ${waiting.sessionId}::uuid,
          now())`),
    ).rejects.toMatchObject({ code: "23505" });
    expect((await factorsOf(person.userId)).map((f) => f.state)).toEqual(["active"]);
  });
  it("never lets an emailed reset pass, let in while a move waited, revoke the authenticator once it is in use", async () => {
    await ready();
    const org = await organization();
    const writer = await writerDatabase();
    const person = await emailPerson(org);
    const here = await signInByEmail(person);
    const start = await startAuthenticatorMove(db, keys, here.token);
    if (!start.ok) throw new Error(JSON.stringify(start));
    const [, totp] = await factorsOf(person.userId);
    const manager = await emailAdmin(org);
    ok2(await sendSecondStepCode(db, manager.token, "admin_reset", manager.mail.deliver));
    const resetCode = manager.mail.last();
    const managerFactor =
      (
        await db.rows<{ id: string }>(sql`
          SELECT id::text AS id FROM public.second_factors
          WHERE user_id = ${admin}::uuid AND state = 'active'`)
      )[0]?.id ?? "";
    const refused = await writer
      .transaction(async (tx) => {
        // The writer's reset pass by the manager's emailed code: let in, as
        // the person is still on email.
        const [pass] = await tx.rows<{ id: string }>(sql`
          INSERT INTO public.second_step_passes
            (id, user_id, factor_id, session_id, purpose, method, target_user_id, created_at,
             created_xact, email_code)
          VALUES (gen_random_uuid(), ${admin}::uuid, ${managerFactor}::uuid,
                  ${manager.sessionId}::uuid, 'admin_reset', 'email', ${person.userId}::uuid,
                  clock_timestamp(), pg_current_xact_id(), ${resetCode})
          RETURNING id::text AS id`);
        // Meanwhile the person finishes the move on another connection.
        ok2(await sendSecondStepCode(db, here.token, "move", person.mail.deliver));
        ok2(
          await confirmAuthenticatorMove(db, keys, here.token, {
            code: await codeNow(secretOf(start)),
            emailCode: person.mail.last(),
            source: source(),
          }),
        );
        // Then the writer revokes the authenticator now in use with that pass.
        return tx
          .execute(
            sql`
            UPDATE public.second_factors SET state = 'revoked', revoked_by_pass = ${pass?.id ?? ""}::uuid
            WHERE id = ${totp?.id ?? ""}::uuid`,
          )
          .then(
            () => undefined,
            (error: unknown) => error,
          );
      })
      .catch((error: unknown) => error);
    expect(refused).toMatchObject({ constraint: "second_factors_state" });
    expect((await factorsOf(person.userId)).map((f) => [f.kind, f.state])).toEqual([
      ["email", "revoked"],
      ["totp", "active"],
    ]);
  });

  it("never revokes the email factor from a trigger of the writer's own, without a confirmation", async () => {
    await ready();
    const org = await organization();
    const writer = await writerDatabase();
    const person = await emailPerson(org);
    const here = await signInByEmail(person);
    ok2(await startAuthenticatorMove(db, keys, here.token));
    const [email] = await factorsOf(person.userId);
    // The review's way past a trigger-depth check: a temporary table with a
    // trigger whose function revokes the email factor, beside a pending
    // move of the writer's own whose chain it knows.
    const outcome = await writer
      .transaction(async (tx) => {
        await tx.execute(sql`UPDATE public.second_factors SET state = 'revoked'
          WHERE user_id = ${person.userId}::uuid AND state = 'pending'`);
        await tx.execute(sql`
          INSERT INTO public.second_factors (id, user_id, kind, state, secret_box, ratchet_anchor,
              ratchet_generation, chain_length, last_step, enrol_session_id, created_at, replaces)
          VALUES (gen_random_uuid(), ${person.userId}::uuid, 'totp', 'pending',
            ${Buffer.alloc(60, 4)}, sha256(${Buffer.alloc(32, 9)}), 0, 100, -1,
            ${here.sessionId}::uuid, now(), ${email?.id ?? ""}::uuid)`);
        await tx.execute(sql`CREATE TEMP TABLE poke (x integer)`);
        await tx.execute(sql`CREATE TEMP TABLE target (u uuid)`);
        await tx.execute(sql`INSERT INTO pg_temp.target VALUES (${person.userId}::uuid)`);
        await tx.execute(sql`
          CREATE FUNCTION pg_temp.revoke_it() RETURNS trigger LANGUAGE plpgsql AS $f$
          BEGIN
            UPDATE public.second_factors SET state = 'revoked'
            WHERE user_id IN (SELECT u FROM pg_temp.target) AND kind = 'email';
            RETURN NEW;
          END $f$`);
        await tx.execute(sql`CREATE TRIGGER poke_it BEFORE INSERT ON pg_temp.poke
          FOR EACH ROW EXECUTE FUNCTION pg_temp.revoke_it()`);
        await tx.execute(sql`INSERT INTO pg_temp.poke VALUES (1)`);
      })
      .then(
        () => undefined,
        (error: unknown) => error,
      );
    expect(outcome).toMatchObject({ constraint: "second_factors_state" });
    expect((await factorsOf(person.userId)).map((f) => f.state)).toEqual(["active", "pending"]);
  });
});

describe("T-104d's follow-ups (S-166)", () => {
  /** A connection on which every statement `match` picks fails first (a count that never came). */
  function failing(base: Database, match: (text: string) => boolean): Database {
    const gate = (query: Sql): Promise<void> =>
      match(query.text) ? Promise.reject(new Error("lock timeout")) : Promise.resolve();
    const wrap = (q: Queryable): Queryable => ({
      rows: async <R extends Row = Row>(query: Sql): Promise<R[]> => {
        await gate(query);
        return q.rows<R>(query);
      },
      execute: async (query: Sql): Promise<number> => {
        await gate(query);
        return q.execute(query);
      },
    });
    return {
      ...wrap(base),
      transaction: <T>(work: (tx: Queryable) => Promise<T>): Promise<T> =>
        base.transaction((tx) => work(wrap(tx))),
      close: () => base.close(),
    };
  }

  async function alertsOf(userId: UserId): Promise<number[]> {
    return (
      await db.rows<{ failures: number }>(sql`
        SELECT failures FROM public.second_step_alerts WHERE user_id = ${userId}::uuid
        ORDER BY created_at, id`)
    ).map((x) => x.failures);
  }

  /** Starts and confirms a move from `token`'s session. */
  async function move(person: EmailPerson, token: string): Promise<void> {
    const start = await startAuthenticatorMove(db, keys, token);
    if (!start.ok) throw new Error(JSON.stringify(start));
    ok2(await sendSecondStepCode(db, token, "move", person.mail.deliver));
    const done = await confirmAuthenticatorMove(db, keys, token, {
      code: await codeNow(secretOf(start)),
      emailCode: person.mail.last(),
      source: source(),
    });
    if (!done.ok) throw new Error(JSON.stringify(done));
  }

  it("still tells the person about wrong emailed codes typed just before a move", async () => {
    await ready();
    const org = await organization();
    const person = await emailPerson(org);
    const here = await signInByEmail(person);
    // Someone else, with the password, types a wrong emailed code whose count never comes.
    const guess = await pending(person.userId, org);
    ok2(await sendSecondStepCode(db, guess.token, "sign_in", person.mail.deliver));
    const right = person.mail.last();
    const wrong = right === "000000" ? "000001" : "000000";
    const base = openDatabase(testDb.url, { max: 1 });
    try {
      const busy = failing(base, (text) =>
        text.includes("DELETE FROM public.second_step_code_checks WHERE id"),
      );
      await completeSecondStep(busy, keys, guess.token, { source: source(), code: wrong }).catch(
        () => undefined,
      );
    } finally {
      await base.close();
    }
    const checks = await db.rows(sql`
      SELECT 1 FROM public.second_step_code_checks WHERE user_id = ${person.userId}::uuid`);
    expect(checks).toHaveLength(1);
    await move(person, here.token);
    const before = await alertsOf(person.userId);
    await db.execute(sql`
      UPDATE public.second_step_code_checks SET started_at = started_at - interval '2 hours'
      WHERE user_id = ${person.userId}::uuid`);
    await runCleanup(db);
    // The email factor was revoked by the move, not a reset: still told.
    expect(await alertsOf(person.userId)).toEqual([...before, 1]);
  });

  it("moves the time that ends the other sessions, and keeps the confirming one signed in", async () => {
    await ready();
    const org = await organization();
    const person = await emailPerson(org);
    const here = await signInByEmail(person);
    const elsewhere = await signInByEmail(person);
    const before = await db.rows<{ at: string; label: string | null; ends: string }>(sql`
      SELECT u.sessions_valid_after::text AS at, s.client_label AS label, s.expires_at::text AS ends
      FROM public.users u JOIN public.sessions s ON s.user_id = u.id
      WHERE u.id = ${person.userId}::uuid AND s.id = ${here.sessionId}::uuid`);
    await move(person, here.token);
    const after = await db.rows<{ moved: boolean; after: boolean; same_end: boolean }>(sql`
      SELECT u.sessions_valid_after > ${before[0]?.at ?? "-infinity"}::timestamptz AS moved,
             s.signed_in_at > u.sessions_valid_after AS after,
             abs(extract(epoch FROM s.expires_at - ${before[0]?.ends ?? ""}::timestamptz)) < 2
               AS same_end
      FROM public.users u JOIN public.sessions s ON s.user_id = u.id
      WHERE u.id = ${person.userId}::uuid`);
    // One session left, signed in after the new time, ending when it did.
    expect(after).toEqual([{ moved: true, after: true, same_end: true }]);
    // The same cookie still works, as the same session; the other ended.
    expect(await resolveSession(db, here.token)).toMatchObject({
      ok: true,
      session: { sessionId: here.sessionId },
    });
    expect(await resolveSession(db, elsewhere.token)).toMatchObject({ code: "no_session" });
    // A full session made again like that, without a move, is refused.
    const outcome = await db
      .execute(
        sql`
        INSERT INTO public.sessions (id, token_hash, user_id, organization_id, stage, signed_in_at,
          created_at, last_seen_at, rotated_at, password_at, second_step_at, second_step_pass,
          idle_seconds, absolute_seconds, expires_at)
        SELECT ${newSessionId()}::uuid, ${hashSessionToken(newSessionToken())}, s.user_id,
          s.organization_id, 'full', t, t, t, t, t, t, s.second_step_pass, s.idle_seconds,
          s.absolute_seconds, t + make_interval(secs => s.absolute_seconds)
        FROM public.sessions s, (SELECT clock_timestamp() AS t) c
        WHERE s.id = ${here.sessionId}::uuid`,
      )
      .then(
        () => ({ constraint: "none" }),
        (error: unknown) => ({ constraint: (error as { constraint?: string }).constraint }),
      );
    expect(outcome).toMatchObject({ constraint: "sessions_new_full" });
  });

  it("refuses a plain set-up beside a factor in use by the constraint, not only the trigger", async () => {
    await ready();
    const org = await organization();
    const person = await emailPerson(org);
    const waiting = await pending(person.userId, org);
    // As if two transactions both passed the trigger's check: the check off,
    // in this transaction only.
    const outcome = await db
      .transaction(async (q) => {
        await q.execute(
          sql`ALTER TABLE public.second_factors DISABLE TRIGGER second_factors_check_new`,
        );
        await q.execute(sql`
          INSERT INTO public.second_factors
            (id, user_id, kind, state, email, enrol_session_id, created_at, ratchet_generation,
             last_step, chain_length)
          VALUES (gen_random_uuid(), ${person.userId}::uuid, 'email', 'pending', ${person.email},
                  ${waiting.sessionId}::uuid, clock_timestamp(), 0, -1, 1)`);
      })
      .then(
        () => ({ constraint: "none" }),
        (error: unknown) => ({ constraint: (error as { constraint?: string }).constraint }),
      );
    expect(outcome).toMatchObject({ constraint: "second_factors_one_active" });
    expect((await factorsOf(person.userId)).map((f) => f.state)).toEqual(["active"]);
  });
});
