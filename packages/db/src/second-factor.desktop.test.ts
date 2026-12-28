// The desktop version without two-step sign-in (T-105a, D-216, 0265): on a
// server database (no mark) nobody skips the second step, the writer role
// included; the owner's mark lets someone with no set-up sign in, re-enter
// the password and, as a system manager, reset someone, without a code;
// someone who turned a second step on must still use it; the writer can't
// make or remove the mark; and removing it ends every session. Every person
// and address is invented (example.org, RFC 2606).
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
import { markDesktopInstall, unmarkDesktopInstall } from "./desktop-install.js";
import { runRequireTwoStepCli } from "./require-two-step-cli.js";
import { migrate } from "./migrate.js";
import { checkWriterConnection, grantWriterRole } from "./roles.js";
import {
  completeDesktopSignIn,
  completeSecondStep,
  desktopInstall,
  reauthenticate,
  regenerateRecoveryCodes,
  resetSecondFactor,
} from "./second-factor.js";
import { giveTestFactor, testKeyring } from "./second-factor.fixtures.js";
import { resolveSession } from "./sessions.js";
import { sql } from "./sql.js";
import { freshDatabase, testServerUrl, type TestDatabase } from "./test-database.fixtures.js";

const ADMIN_EMAIL = "desktop.admin@example.org";
const ADMIN_PASSWORD = "a desktop admin passphrase, invented";
const PASSWORD = "an invented passphrase for the desktop";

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
  return `10.43.0.${String(1 + (counter % 250))}`;
}

async function member(): Promise<{ userId: UserId; email: string }> {
  counter += 1;
  const email = `desktop.person${String(counter)}@example.org`;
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
      displayName: "Invented Desktop Person",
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

async function writerDatabase(): Promise<Database> {
  const role = `oculus_test_t105w_${String(process.pid)}`;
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
      displayName: "Desktop Admin",
      password: ADMIN_PASSWORD,
    }),
  ).userId;
  org = newOrganizationId();
  ok(await insertOrganization(db, { id: org, name: "Invented Desktop Society" }));
  writer = await writerDatabase();
}, 120_000);

afterAll(async () => {
  await writer.close();
  await db.close();
  await testDb.drop();
  for (const cleanup of cleanups) await cleanup();
});

/** A pass as the writer with direct SQL, for the person's waiting session. */
function desktopPass(userId: UserId, sessionId: SessionId, purpose = "sign_in") {
  return sql`
    INSERT INTO public.second_step_passes
      (id, user_id, factor_id, session_id, purpose, method, created_at, created_xact)
    VALUES (gen_random_uuid(), ${userId}::uuid, NULL, ${sessionId}::uuid, ${purpose}, 'desktop',
            clock_timestamp(), pg_current_xact_id())`;
}

describe("a server database (no desktop mark)", () => {
  it("never skips the second step, whoever asks", async () => {
    expect(await desktopInstall(db)).toBe(false);
    const person = await member();
    const p = await pending(person.userId);
    expect(await completeDesktopSignIn(db, p.token, { source: source() })).toMatchObject({
      code: "code_required",
    });
    // The writer can't write the pass, or promote with it.
    await expect(
      writer.transaction(async (tx) => {
        await tx.execute(desktopPass(person.userId, p.sessionId));
      }),
    ).rejects.toMatchObject({ constraint: "second_step_passes_desktop" });
    // Nor make the mark, change it or remove it.
    await expect(
      writer.execute(sql`INSERT INTO public.desktop_install DEFAULT VALUES`),
    ).rejects.toMatchObject({ code: "42501" });
    await expect(writer.execute(sql`DELETE FROM public.desktop_install`)).rejects.toMatchObject({
      code: "42501",
    });
    await expect(markDesktopInstall(writer)).rejects.toMatchObject({ code: "42501" });
    expect(await desktopInstall(db)).toBe(false);
  });
});

describe("a desktop database (the owner's mark)", () => {
  it("lets someone with no set-up sign in and re-enter the password without a code", async () => {
    expect(await markDesktopInstall(db)).toBe(true);
    expect(await markDesktopInstall(db)).toBe(false);
    expect(await desktopInstall(db)).toBe(true);
    const person = await member();
    const p = await pending(person.userId);
    const done = await completeDesktopSignIn(db, p.token, { source: source() });
    expect(done).toMatchObject({ ok: true });
    if (!done.ok) return;
    expect(
      await db.rows(sql`SELECT method, factor_id FROM public.second_step_passes
                        WHERE session_id = ${p.sessionId}::uuid`),
    ).toEqual([{ method: "desktop", factor_id: null }]);
    const again = await reauthenticate(db, keys, done.token, {
      password: PASSWORD,
      source: source(),
    });
    expect(again).toMatchObject({ ok: true });
    if (!again.ok) return;
    expect((await resolveSession(db, again.token)).ok).toBe(true);
    // The password is still checked.
    expect(
      await reauthenticate(db, keys, again.token, {
        password: "not the invented passphrase",
        source: source(),
      }),
    ).toMatchObject({ ok: false, code: "invalid_credentials" });
    // There are no recovery codes to make without a set-up, by any route.
    expect(
      await regenerateRecoveryCodes(db, keys, again.token, { source: source(), code: "123456" }),
    ).toMatchObject({ ok: false });
    const s = await db.rows<{ id: string }>(sql`
      SELECT id::text AS id FROM public.sessions WHERE user_id = ${person.userId}::uuid`);
    await expect(
      writer.transaction(async (tx) => {
        await tx.execute(desktopPass(person.userId, s[0]?.id as SessionId, "recovery_codes"));
      }),
    ).rejects.toMatchObject({ constraint: "second_step_passes_desktop" });
  });

  it("still asks for the code of someone who turned a second step on", async () => {
    const person = await member();
    const factor = await giveTestFactor(db, keys, person.userId, 3);
    const p = await pending(person.userId);
    expect(await completeDesktopSignIn(db, p.token, { source: source() })).toMatchObject({
      code: "code_required",
    });
    await expect(
      writer.transaction(async (tx) => {
        await tx.execute(desktopPass(person.userId, p.sessionId));
      }),
    ).rejects.toMatchObject({ constraint: "second_step_passes_desktop" });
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

  it("lets a system manager with no set-up reset someone without a code", async () => {
    const target = await member();
    await giveTestFactor(db, keys, target.userId, 2);
    const p = await pending(admin);
    const signedIn = await completeDesktopSignIn(db, p.token, { source: source() });
    if (!signedIn.ok) throw new Error(JSON.stringify(signedIn));
    const reset = await resetSecondFactor(
      db,
      keys,
      signedIn.token,
      target.userId,
      { source: source() },
      () => Promise.resolve(),
    );
    expect(reset).toMatchObject({ ok: true, value: { reset: true } });
    // Reset, they have no set-up in use, so on the desktop they now sign in
    // with the password alone, with no set-up link and no new set-up (D-216).
    const theirs = await pending(target.userId);
    expect(await completeDesktopSignIn(db, theirs.token, { source: source() })).toMatchObject({
      ok: true,
    });
  });

  it("lets a lone system manager reset their own set-up with a recovery code, then sign in without one", async () => {
    // The install's only system manager, who set up an authenticator.
    const me = { userId: admin };
    const factor = await giveTestFactor(db, keys, me.userId, 3);
    const p = await pending(me.userId);
    const signedIn = await completeSecondStep(db, keys, p.token, {
      source: source(),
      recoveryCode: factor.codes.pop() ?? "",
    });
    if (!signedIn.ok) throw new Error(JSON.stringify(signedIn));
    const reset = await resetSecondFactor(
      db,
      keys,
      signedIn.token,
      me.userId,
      { source: source(), recoveryCode: factor.codes.pop() ?? "" },
      () => Promise.resolve(),
    );
    expect(reset).toMatchObject({ ok: true, value: { reset: true } });
    const next = await pending(me.userId);
    expect(await completeDesktopSignIn(db, next.token, { source: source() })).toMatchObject({
      ok: true,
    });
  });

  it("removing the mark ends every session and asks everyone for a second step again", async () => {
    const person = await member();
    const p = await pending(person.userId);
    const done = await completeDesktopSignIn(db, p.token, { source: source() });
    if (!done.ok) throw new Error(JSON.stringify(done));
    await expect(unmarkDesktopInstall(writer)).rejects.toMatchObject({ code: "42501" });
    expect(await unmarkDesktopInstall(db)).toBe(true);
    expect(await unmarkDesktopInstall(db)).toBe(false);
    expect((await resolveSession(db, done.token)).ok).toBe(false);
    const q = await pending(person.userId);
    expect(await completeDesktopSignIn(db, q.token, { source: source() })).toMatchObject({
      code: "code_required",
    });
  });

  it("npm run db:require-two-step removes the mark as the owner, and only as the owner", async () => {
    expect(await markDesktopInstall(db)).toBe(true);
    const lines: string[] = [];
    const errors: string[] = [];
    const writerUrl = new URL(testDb.url);
    writerUrl.username = `oculus_test_t105w_${String(process.pid)}`;
    expect(
      await runRequireTwoStepCli(
        { OCULUS_DATABASE_URL: writerUrl.toString() },
        (l) => lines.push(l),
        (l) => errors.push(l),
      ),
    ).toBe(1);
    expect(errors.join("\n")).toContain("Only the database owner");
    expect(await desktopInstall(db)).toBe(true);
    expect(
      await runRequireTwoStepCli(
        { OCULUS_DATABASE_URL: testDb.url },
        (l) => lines.push(l),
        (l) => errors.push(l),
      ),
    ).toBe(0);
    expect(lines.at(-1)).toContain("required again");
    expect(await desktopInstall(db)).toBe(false);
    expect(
      await runRequireTwoStepCli(
        { OCULUS_DATABASE_URL: testDb.url },
        (l) => lines.push(l),
        (l) => errors.push(l),
      ),
    ).toBe(0);
    expect(lines.at(-1)).toContain("Nothing to do");
    expect(
      await runRequireTwoStepCli(
        {},
        () => undefined,
        () => undefined,
      ),
    ).toBe(2);
    // An address that can't be used is said, not thrown.
    expect(
      await runRequireTwoStepCli(
        { OCULUS_DATABASE_URL: "http://invented.example.org/oculus" },
        (l) => lines.push(l),
        (l) => errors.push(l),
      ),
    ).toBe(2);
    expect(errors.at(-1)).toContain("not a usable postgresql:// URL");
    expect([...lines, ...errors].join("\n")).not.toContain("invented.example.org");
    // The URL is never printed.
    expect([...lines, ...errors].join("\n")).not.toContain(testDb.url);
  });
});
