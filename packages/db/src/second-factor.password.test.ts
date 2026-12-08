// Sign-in rules with the password alone (S-309, D-342, 0363): while the
// stored rule allows `password`, someone with no two-step set-up signs in
// and re-enters the password without a code; someone who set one up still
// uses it; once the rule no longer allows it, the database refuses every
// password-only pass, whoever writes it, even a change of the rule still
// being committed; the password alone resets neither an authenticator nor a
// system manager; and every change of the rule is in the change log. Every
// person and address is invented (example.org, RFC 2606).
import { randomUUID } from "node:crypto";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import {
  hashSessionToken,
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
  completeDesktopSignIn,
  completePasswordOnlySignIn,
  completeSecondStep,
  passwordOnlyFor,
  reauthenticate,
  regenerateRecoveryCodes,
  resetSecondFactor,
} from "./second-factor.js";
import { giveTestFactor, testKeyring } from "./second-factor.fixtures.js";
import { resolveSession } from "./sessions.js";
import { pendingSignInState } from "./sign-in-screens.js";
import { sql } from "./sql.js";
import { freshDatabase, testServerUrl, type TestDatabase } from "./test-database.fixtures.js";

const ADMIN_EMAIL = "rules.admin@example.org";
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
  const email = `rules.person${String(counter)}@example.org`;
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

/** A password-only pass as the writer with direct SQL. */
function passwordPass(
  userId: UserId,
  sessionId: SessionId,
  purpose = "sign_in",
  target?: UserId,
  id: string = randomUUID(),
) {
  return sql`
    INSERT INTO public.second_step_passes
      (id, user_id, factor_id, session_id, purpose, method, target_user_id,
       created_at, created_xact)
    VALUES (${id}::uuid, ${userId}::uuid, NULL, ${sessionId}::uuid, ${purpose}, 'password',
            ${target ?? null}::uuid, clock_timestamp(), pg_current_xact_id())`;
}

/** Promotes a waiting session as the writer with direct SQL, with a password pass. */
async function writerPromotes(userId: UserId, sessionId: SessionId): Promise<void> {
  const pass = randomUUID();
  await writer.transaction(async (tx) => {
    await tx.execute(passwordPass(userId, sessionId, "sign_in", undefined, pass));
    await tx.execute(sql`
      UPDATE public.sessions
      SET stage = 'full', token_hash = ${hashSessionToken(newSessionToken())},
          rotated_at = clock_timestamp(), second_step_at = clock_timestamp(),
          last_seen_at = clock_timestamp(), second_step_pass = ${pass}::uuid,
          expires_at = signed_in_at + make_interval(secs => absolute_seconds)
      WHERE id = ${sessionId}::uuid`);
  });
}

async function writerDatabase(): Promise<Database> {
  const role = `oculus_test_s309w_${String(process.pid)}`;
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
  ok(await insertOrganization(db, { id: org, name: "Invented Rules Society" }));
  writer = await writerDatabase();
}, 120_000);

afterAll(async () => {
  await writer.close();
  await db.close();
  await testDb.drop();
  for (const cleanup of cleanups) await cleanup();
});

describe("the older rules (and none stored)", () => {
  it("never let the password alone in, whoever asks", async () => {
    const person = await member();
    for (const rule of [undefined, "either", "authenticator", "email"] as const) {
      if (rule !== undefined) await setRule(db, rule);
      const p = await pending(person.userId);
      expect(await completePasswordOnlySignIn(db, p.token, { source: source() })).toMatchObject({
        code: "code_required",
      });
      expect(await pendingSignInState(db, p.token)).toMatchObject({ passwordOnly: false });
      await expect(writerPromotes(person.userId, p.sessionId)).rejects.toMatchObject({
        constraint: "second_step_passes_password",
      });
      expect(await passwordOnlyFor(db, person.userId)).toBe(false);
    }
    // Nor does a list without `password`, stored by the writer directly.
    await writer.execute(sql`
      UPDATE public.system_settings
      SET settings = settings || '{"secondStepMethods": ["email", "authenticator"]}'::jsonb,
          version = version + 1, changed_by = ${admin}::uuid, changed_at = now()`);
    const p = await pending(person.userId);
    await expect(writerPromotes(person.userId, p.sessionId)).rejects.toMatchObject({
      constraint: "second_step_passes_password",
    });
    // The desktop's route stays the desktop's: this is no desktop install.
    expect(await completeDesktopSignIn(db, p.token, { source: source() })).toMatchObject({
      code: "code_required",
    });
  });
});

describe("a rule that allows the password alone", () => {
  it("signs in and re-enters the password without a code for someone with no set-up", async () => {
    await setRule(db, ["password", "authenticator"]);
    const person = await member();
    expect(await passwordOnlyFor(db, person.userId)).toBe(true);
    const p = await pending(person.userId);
    expect(await pendingSignInState(db, p.token)).toMatchObject({
      next: "set_up",
      passwordOnly: true,
      rule: ["password", "authenticator"],
    });
    const done = await completePasswordOnlySignIn(db, p.token, { source: source() });
    expect(done).toMatchObject({ ok: true });
    if (!done.ok) return;
    expect(
      await db.rows(sql`SELECT method, factor_id FROM public.second_step_passes
                        WHERE session_id = ${p.sessionId}::uuid`),
    ).toEqual([{ method: "password", factor_id: null }]);
    // The old token stopped; the new one is a full session.
    expect((await resolveSession(db, p.token)).ok).toBe(false);
    expect((await resolveSession(db, done.token)).ok).toBe(true);
    const again = await reauthenticate(db, keys, done.token, {
      password: PASSWORD,
      source: source(),
    });
    expect(again).toMatchObject({ ok: true });
    if (!again.ok) return;
    // The password is still checked.
    expect(
      await reauthenticate(db, keys, again.token, {
        password: "not the invented passphrase",
        source: source(),
      }),
    ).toMatchObject({ ok: false, code: "invalid_credentials" });
    // No recovery codes, move or new system manager on the password alone.
    expect(
      await regenerateRecoveryCodes(db, keys, again.token, { source: source(), code: "123456" }),
    ).toMatchObject({ ok: false });
    const sessionId = (
      await db.rows<{ id: SessionId }>(sql`
        SELECT id::text AS id FROM public.sessions WHERE user_id = ${person.userId}::uuid`)
    )[0]?.id;
    if (sessionId === undefined) throw new Error("no session");
    for (const purpose of ["recovery_codes", "move"]) {
      await expect(
        writer.transaction(async (tx) => {
          await tx.execute(passwordPass(person.userId, sessionId, purpose));
        }),
      ).rejects.toMatchObject({ constraint: "second_step_passes_password" });
    }
  });

  it("lets the writer's own password-only pass through only while the rule allows it", async () => {
    await setRule(db, ["password"]);
    const person = await member();
    const p = await pending(person.userId);
    await writerPromotes(person.userId, p.sessionId);
    expect(
      await db.rows(sql`SELECT stage FROM public.sessions WHERE id = ${p.sessionId}::uuid`),
    ).toEqual([{ stage: "full" }]);
  });

  it("still asks for the code of someone who set up a second step", async () => {
    await setRule(db, ["password", "authenticator", "email"]);
    const person = await member();
    const factor = await giveTestFactor(db, keys, person.userId, 3);
    expect(await passwordOnlyFor(db, person.userId)).toBe(false);
    const p = await pending(person.userId);
    expect(await pendingSignInState(db, p.token)).toMatchObject({
      next: "code",
      passwordOnly: false,
    });
    expect(await completePasswordOnlySignIn(db, p.token, { source: source() })).toMatchObject({
      code: "code_required",
    });
    await expect(writerPromotes(person.userId, p.sessionId)).rejects.toMatchObject({
      constraint: "second_step_passes_password",
    });
    const done = await completeSecondStep(db, keys, p.token, {
      source: source(),
      recoveryCode: factor.codes.pop() ?? "",
    });
    expect(done).toMatchObject({ ok: true });
    if (!done.ok) return;
    expect(
      await reauthenticate(db, keys, done.token, { password: PASSWORD, source: source() }),
    ).toMatchObject({ code: "code_required" });
  });

  it("lets someone whose method is unticked in with the password alone, and asks again once it is ticked (S-366)", async () => {
    // John's case: an authenticator set up, then the rule changed to Password only.
    await setRule(db, ["password"]);
    const person = await member();
    const factor = await giveTestFactor(db, keys, person.userId, 3);
    expect(await passwordOnlyFor(db, person.userId)).toBe(true);
    const p = await pending(person.userId);
    expect(await pendingSignInState(db, p.token)).toMatchObject({
      next: "code",
      method: "authenticator",
      passwordOnly: true,
    });
    const done = await completePasswordOnlySignIn(db, p.token, { source: source() });
    expect(done).toMatchObject({ ok: true });
    if (!done.ok) return;
    expect(
      await db.rows(sql`SELECT method, factor_id FROM public.second_step_passes
                        WHERE session_id = ${p.sessionId}::uuid`),
    ).toEqual([{ method: "password", factor_id: null }]);
    const again = await reauthenticate(db, keys, done.token, {
      password: PASSWORD,
      source: source(),
    });
    expect(again).toMatchObject({ ok: true });
    // Their set-up is kept, untouched.
    expect(
      await db.rows(
        sql`SELECT state FROM public.second_factors WHERE id = ${factor.factorId}::uuid`,
      ),
    ).toEqual([{ state: "active" }]);
    // Still never new recovery codes or a move on the password alone.
    const sessionId = (
      await db.rows<{ id: SessionId }>(sql`
        SELECT id::text AS id FROM public.sessions
        WHERE user_id = ${person.userId}::uuid AND stage = 'full'`)
    )[0]?.id;
    if (sessionId === undefined) throw new Error("no session");
    for (const purpose of ["recovery_codes", "move"]) {
      await expect(
        writer.transaction(async (tx) => {
          await tx.execute(passwordPass(person.userId, sessionId, purpose));
        }),
      ).rejects.toMatchObject({ constraint: "second_step_passes_password" });
    }
    // The authenticator ticked again: the code again, in the app and the database.
    await setRule(db, ["password", "authenticator"]);
    expect(await passwordOnlyFor(db, person.userId)).toBe(false);
    const q = await pending(person.userId);
    expect(await completePasswordOnlySignIn(db, q.token, { source: source() })).toMatchObject({
      code: "code_required",
    });
    await expect(writerPromotes(person.userId, q.sessionId)).rejects.toMatchObject({
      constraint: "second_step_passes_password",
    });
    // Ticking only the other code method leaves theirs out: the password alone again.
    await setRule(db, ["password", "email"]);
    expect(await passwordOnlyFor(db, person.userId)).toBe(true);
    const r = await pending(person.userId);
    await writerPromotes(person.userId, r.sessionId);
  });

  it("lets a password-only system manager reset someone with no authenticator, never an authenticator or a system manager", async () => {
    await setRule(db, ["password", "authenticator"]);
    const p = await pending(admin);
    const signedIn = await completePasswordOnlySignIn(db, p.token, { source: source() });
    if (!signedIn.ok) throw new Error(JSON.stringify(signedIn));
    const deliver = () => Promise.resolve();
    // Someone with an emailed-code factor, and someone with none: allowed.
    const plain = await member();
    expect(
      await resetSecondFactor(
        db,
        keys,
        signedIn.token,
        plain.userId,
        { source: source() },
        deliver,
      ),
    ).toMatchObject({ ok: true });
    // Someone with an authenticator: refused, here and in the database.
    const withApp = await member();
    await giveTestFactor(db, keys, withApp.userId, 2);
    expect(
      await resetSecondFactor(
        db,
        keys,
        signedIn.token,
        withApp.userId,
        { source: source() },
        deliver,
      ),
    ).toMatchObject({ ok: false, issues: [{ code: "not_permitted" }] });
    const adminSession = (await resolveSession(db, signedIn.token)) as {
      ok: true;
      session: { sessionId: SessionId };
    };
    await expect(
      writer.transaction(async (tx) => {
        await tx.execute(
          passwordPass(admin, adminSession.session.sessionId, "admin_reset", withApp.userId),
        );
      }),
    ).rejects.toMatchObject({ constraint: "second_step_passes_target" });
    // A system manager (themselves, the only one here): refused too.
    await expect(
      writer.transaction(async (tx) => {
        await tx.execute(passwordPass(admin, adminSession.session.sessionId, "admin_reset", admin));
      }),
    ).rejects.toMatchObject({ constraint: "second_step_passes_target" });
    // Making a system manager always needs a code of their own.
    await expect(
      writer.transaction(async (tx) => {
        await tx.execute(
          passwordPass(admin, adminSession.session.sessionId, "system_manager", plain.userId),
        );
      }),
    ).rejects.toMatchObject({ constraint: "second_step_passes_password" });
  });
});

describe("a rule that no longer allows the password alone", () => {
  it("refuses a password-only sign-in and re-entry, whoever asks", async () => {
    await setRule(db, ["password", "email", "authenticator"]);
    const person = await member();
    const first = await pending(person.userId);
    const done = await completePasswordOnlySignIn(db, first.token, { source: source() });
    if (!done.ok) throw new Error(JSON.stringify(done));
    await setRule(db, ["email", "authenticator"]);
    const p = await pending(person.userId);
    expect(await pendingSignInState(db, p.token)).toMatchObject({
      next: "set_up",
      passwordOnly: false,
    });
    expect(await completePasswordOnlySignIn(db, p.token, { source: source() })).toMatchObject({
      code: "code_required",
    });
    await expect(writerPromotes(person.userId, p.sessionId)).rejects.toMatchObject({
      constraint: "second_step_passes_password",
    });
    // A session from before ended with the change (S-317), so it can't
    // re-enter the password alone either.
    expect((await resolveSession(db, done.token)).ok).toBe(false);
    expect(
      await reauthenticate(db, keys, done.token, { password: PASSWORD, source: source() }),
    ).toMatchObject({ ok: false, code: "invalid_request" });
  });

  it("refuses the pass in the same transaction that drops the password alone", async () => {
    await setRule(db, ["password", "authenticator"]);
    const person = await member();
    const p = await pending(person.userId);
    await expect(
      writer.transaction(async (tx) => {
        await setRule(tx, ["authenticator"]);
        await tx.execute(passwordPass(person.userId, p.sessionId));
      }),
    ).rejects.toMatchObject({ constraint: "second_step_passes_password" });
    // Rolled back: the rule still allows it.
    expect(
      ok(await readSystemSettings(db)).settings.secondStepMethods as readonly string[],
    ).toEqual(["password", "authenticator"]);
  });

  it("waits for a change of the rule still being committed, then refuses", async () => {
    await setRule(db, ["password", "authenticator"]);
    const person = await member();
    const p = await pending(person.userId);
    let release: () => void = () => undefined;
    const gate = new Promise<void>((resolve) => {
      release = resolve;
    });
    let changed: () => void = () => undefined;
    const didChange = new Promise<void>((resolve) => {
      changed = resolve;
    });
    const change = db.transaction(async (q) => {
      await setRule(q, ["authenticator"]);
      changed();
      await gate;
    });
    await didChange;
    const promote = writerPromotes(person.userId, p.sessionId);
    const settled = await Promise.race([
      promote.then(
        () => "done",
        () => "refused",
      ),
      new Promise((resolve) => {
        setTimeout(() => {
          resolve("waiting");
        }, 300);
      }),
    ]);
    expect(settled).toBe("waiting");
    release();
    await change;
    await expect(promote).rejects.toMatchObject({ constraint: "second_step_passes_password" });
  });

  it("records every change of the rule in the change log", async () => {
    await setRule(db, ["password"]);
    await setRule(db, ["email", "authenticator"]);
    const rows = await db.rows<{ before: unknown; after: unknown }>(sql`
      SELECT before -> 'settings' -> 'secondStepMethods' AS before,
             after -> 'settings' -> 'secondStepMethods' AS after
      FROM public.definition_events
      WHERE subject = 'system_settings'
      ORDER BY occurred_at DESC LIMIT 2`);
    expect(rows).toEqual([
      { before: ["password"], after: ["email", "authenticator"] },
      { before: expect.anything() as unknown, after: ["password"] },
    ]);
  });
});

describe("sessions let in by the password alone when the rule narrows (S-317, 0412)", () => {
  async function passwordSession(userId: UserId): Promise<{ token: string; sessionId: SessionId }> {
    const p = await pending(userId);
    const done = await completePasswordOnlySignIn(db, p.token, { source: source() });
    if (!done.ok) throw new Error(JSON.stringify(done));
    return { token: done.token, sessionId: p.sessionId };
  }

  async function live(token: string): Promise<boolean> {
    return (await resolveSession(db, token)).ok;
  }

  it("ends them, in the change's own transaction, when the password alone leaves the rule", async () => {
    await setRule(db, ["password", "authenticator"]);
    const a = await member();
    const b = await member();
    const sa = await passwordSession(a.userId);
    const sb = await passwordSession(b.userId);
    // Someone signed in with a code keeps theirs.
    const c = await member();
    const factor = await giveTestFactor(db, keys, c.userId, 3);
    const pc = await pending(c.userId);
    const withCode = await completeSecondStep(db, keys, pc.token, {
      source: source(),
      recoveryCode: factor.codes.pop() ?? "",
    });
    if (!withCode.ok) throw new Error(JSON.stringify(withCode));
    // And someone still waiting for their second step is left to the pass guard.
    const waiting = await pending(a.userId);
    // A change that rolls back ends nothing.
    await expect(
      db.transaction(async (q) => {
        await setRule(q, ["authenticator"]);
        expect(
          await q.rows(sql`SELECT count(*)::int AS n FROM public.sessions
                           WHERE user_id IN (${a.userId}::uuid, ${b.userId}::uuid)
                             AND stage = 'full'`),
        ).toEqual([{ n: 0 }]);
        throw new Error("roll back");
      }),
    ).rejects.toThrow("roll back");
    expect(await live(sa.token)).toBe(true);
    // Saving the session limits alone, the rule unchanged, ends nothing.
    await setRule(db, ["password", "authenticator"]);
    expect(await live(sa.token)).toBe(true);
    // Narrowed: their sessions end, the code one stays, the waiting one stays waiting.
    await setRule(db, ["authenticator"]);
    expect(await live(sa.token)).toBe(false);
    expect(await live(sb.token)).toBe(false);
    expect(await live(withCode.token)).toBe(true);
    expect(
      await db.rows(sql`SELECT stage FROM public.sessions WHERE id = ${waiting.sessionId}::uuid`),
    ).toEqual([{ stage: "second_step" }]);
    // The narrowing by the writer role directly does the same.
    await setRule(db, ["password", "authenticator"]);
    const sd = await passwordSession(a.userId);
    await writer.execute(sql`
      UPDATE public.system_settings
      SET settings = settings || '{"secondStepMethods": ["email", "authenticator"]}'::jsonb,
          version = version + 1, changed_by = ${admin}::uuid, changed_at = now()`);
    expect(await live(sd.token)).toBe(false);
  });

  it("ends a password re-entry's session too, and keeps sessions the new rule still lets in", async () => {
    await setRule(db, ["password", "email", "authenticator"]);
    const plain = await member();
    const s = await passwordSession(plain.userId);
    const again = await reauthenticate(db, keys, s.token, { password: PASSWORD, source: source() });
    if (!again.ok) throw new Error(JSON.stringify(again));
    // Dropping a code method the person doesn't use leaves them let in.
    await setRule(db, ["password", "authenticator"]);
    expect(await live(again.token)).toBe(true);
    await setRule(db, ["email"]);
    expect(await live(again.token)).toBe(false);
  });

  it("ends the sessions of someone whose own method is ticked again (S-366)", async () => {
    await setRule(db, ["password"]);
    const person = await member();
    await giveTestFactor(db, keys, person.userId, 3);
    const s = await passwordSession(person.userId);
    // Ticking the other code method leaves them on the password alone.
    await setRule(db, ["password", "email"]);
    expect(await live(s.token)).toBe(true);
    // Their own method ticked again: the password alone no longer lets them in.
    await setRule(db, ["password", "email", "authenticator"]);
    expect(await live(s.token)).toBe(false);
    // Someone with no set-up, under the same rule, is still let in.
    const plain = await member();
    const t = await passwordSession(plain.userId);
    await setRule(db, ["password", "authenticator"]);
    expect(await live(t.token)).toBe(true);
  });

  it("ends a session promoted while the change was waiting for it", async () => {
    await setRule(db, ["password", "authenticator"]);
    const person = await member();
    const p = await pending(person.userId);
    // The promotion holds the rule FOR SHARE until it commits.
    let release: () => void = () => undefined;
    const gate = new Promise<void>((resolve) => {
      release = resolve;
    });
    let promoted: () => void = () => undefined;
    const didPromote = new Promise<void>((resolve) => {
      promoted = resolve;
    });
    const promotion = writer.transaction(async (tx) => {
      const pass = randomUUID();
      await tx.execute(passwordPass(person.userId, p.sessionId, "sign_in", undefined, pass));
      await tx.execute(sql`
        UPDATE public.sessions
        SET stage = 'full', token_hash = ${hashSessionToken(newSessionToken())},
            rotated_at = clock_timestamp(), second_step_at = clock_timestamp(),
            last_seen_at = clock_timestamp(), second_step_pass = ${pass}::uuid,
            expires_at = signed_in_at + make_interval(secs => absolute_seconds)
        WHERE id = ${p.sessionId}::uuid`);
      promoted();
      await gate;
    });
    await didPromote;
    const change = setRule(db, ["authenticator"]);
    const settled = await Promise.race([
      change.then(() => "done"),
      new Promise((resolve) => {
        setTimeout(() => {
          resolve("waiting");
        }, 300);
      }),
    ]);
    expect(settled).toBe("waiting");
    release();
    await promotion;
    await change;
    expect(
      await db.rows(sql`SELECT id FROM public.sessions WHERE id = ${p.sessionId}::uuid`),
    ).toEqual([]);
  });

  it("refuses a copy of such a session once the rule no longer lets its person in", async () => {
    await setRule(db, ["password", "authenticator"]);
    const person = await member();
    const s = await passwordSession(person.userId);
    // The ending is switched off here only to reach the copy guard on its own.
    await expect(
      db.transaction(async (q) => {
        await q.execute(sql`ALTER TABLE public.system_settings
                            DISABLE TRIGGER system_settings_end_password_only_sessions`);
        await setRule(q, ["authenticator"]);
        await q.execute(sql`
          INSERT INTO public.sessions
            (id, token_hash, user_id, organization_id, stage, signed_in_at, created_at,
             last_seen_at, rotated_at, password_at, second_step_at, second_step_pass,
             idle_seconds, absolute_seconds, expires_at)
          SELECT ${newSessionId()}::uuid, ${hashSessionToken(newSessionToken())}, o.user_id,
                 o.organization_id, 'full', o.signed_in_at, c.t, c.t, c.t, o.signed_in_at,
                 o.second_step_at, o.second_step_pass, o.idle_seconds, o.absolute_seconds,
                 o.expires_at
          FROM public.sessions o, (SELECT clock_timestamp() AS t) c
          WHERE o.user_id = ${person.userId}::uuid AND o.stage = 'full'`);
      }),
    ).rejects.toMatchObject({ constraint: "sessions_password_only" });
    expect(await live(s.token)).toBe(true);
  });
});
