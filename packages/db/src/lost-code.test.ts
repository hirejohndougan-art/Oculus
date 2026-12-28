// "Lost your code?" (S-422, D-414, migration 0567): a reset link emailed
// from a sign-in waiting for its second step, used once from that sign-in
// (or a later one of the same person) to revoke the set-up and start a new
// one that must present the link's token. The cases the task names: an
// expired link, a reused link, another account's link, a link opened
// without the password step, the setting off, the old authenticator and
// recovery codes stopping, and the writer role refused every shortcut.
// Every person and address is invented (example.org, RFC 2606).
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
import {
  lostCodeLinkOffered,
  requestLostCodeLink,
  useLostCodeLink,
  type LostCodeLinkMessage,
  type LostCodeResetMessage,
} from "./lost-code.js";
import { migrate } from "./migrate.js";
import { readAuditTrail } from "./people.js";
import { readSystemSettings, writeSystemSettings } from "./permissions.js";
import { checkWriterConnection, grantWriterRole } from "./roles.js";
import { completeSecondStep, confirmEnrolment, startEnrolment } from "./second-factor.js";
import { giveTestFactor, testKeyring, type TestFactor } from "./second-factor.fixtures.js";
import { resolveSession } from "./sessions.js";
import { beginProviderSession, writeSignInProvider } from "./sign-in-providers.js";
import { sql } from "./sql.js";
import { freshDatabase, testServerUrl, type TestDatabase } from "./test-database.fixtures.js";

const ADMIN_EMAIL = "lost.admin@example.org";
const ADMIN_PASSWORD = "a lost-code admin passphrase, invented";
const PASSWORD = "an invented passphrase for lost codes";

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
  return `10.45.0.${String(1 + (counter % 250))}`;
}

async function member(): Promise<{ userId: UserId; email: string; factor: TestFactor }> {
  counter += 1;
  const email = `lost.person${String(counter)}@example.org`;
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
      displayName: "Invented Lost Person",
      password: PASSWORD,
    }),
  ).userId;
  return { userId, email, factor: await giveTestFactor(db, keys, userId, 5) };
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

async function setLostCode(q: Queryable, on: boolean | undefined): Promise<void> {
  const current = ok(await readSystemSettings(q, { lock: true }));
  ok(
    await writeSystemSettings(
      q,
      {
        sessionIdleMinutes: 30,
        sessionAbsoluteMinutes: 720,
        ...(on === undefined ? {} : { lostCodeByEmail: on }),
      },
      current.version,
      admin,
    ),
  );
}

async function writerDatabase(): Promise<Database> {
  const role = `oculus_test_s422w_${String(process.pid)}`;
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
      displayName: "Lost Admin",
      password: ADMIN_PASSWORD,
    }),
  ).userId;
  org = newOrganizationId();
  ok(await insertOrganization(db, { id: org, name: "Invented Lost Code Society" }));
  writer = await writerDatabase();
}, 120_000);

afterAll(async () => {
  await writer.close();
  await db.close();
  await testDb.drop();
  for (const cleanup of cleanups) await cleanup();
});

async function codeAt(secret: Uint8Array): Promise<string> {
  const rows = await db.rows<{ s: string }>(sql`SELECT public.totp_step_now()::text AS s`);
  return hotp(secret, BigInt(rows[0]?.s ?? "0"));
}

/** Asks for a link from `token`; the message that went, if any. */
async function ask(token: string): Promise<LostCodeLinkMessage | undefined> {
  const box: LostCodeLinkMessage[] = [];
  const asked = await requestLostCodeLink(db, token, (m) => {
    box.push(m);
    return Promise.resolve();
  });
  expect(asked).toEqual({ ok: true });
  return box[0];
}

const notices: LostCodeResetMessage[] = [];
const notify = (m: LostCodeResetMessage): Promise<void> => {
  notices.push(m);
  return Promise.resolve();
};

/** Moves a link's times back, as the owner (the guards off in this transaction only). */
async function ageLinks(userId: UserId, seconds: number): Promise<void> {
  await db.transaction(async (q) => {
    await q.execute(sql`ALTER TABLE public.second_step_lost_code_links
      DISABLE TRIGGER second_step_lost_code_links_check_change`);
    await q.execute(sql`ALTER TABLE public.second_step_lost_code_links
      DISABLE TRIGGER zzzz_second_step_lost_code_links_keep_identity`);
    await q.execute(sql`UPDATE public.second_step_lost_code_links SET
        created_at = created_at - make_interval(secs => ${seconds}),
        expires_at = expires_at - make_interval(secs => ${seconds})
      WHERE user_id = ${userId}::uuid`);
    await q.execute(sql`ALTER TABLE public.second_step_lost_code_links
      ENABLE ALWAYS TRIGGER second_step_lost_code_links_check_change`);
    await q.execute(sql`ALTER TABLE public.second_step_lost_code_links
      ENABLE ALWAYS TRIGGER zzzz_second_step_lost_code_links_keep_identity`);
  });
}

async function factorStates(userId: UserId): Promise<string[]> {
  const rows = await db.rows<{ state: string }>(sql`
    SELECT state FROM public.second_factors WHERE user_id = ${userId}::uuid ORDER BY created_at`);
  return rows.map((r) => r.state);
}

// Full review run F03 (S-1525): the link needs the password and the mailbox
// (D-414). A sign-in a provider began has no password, and the provider is
// often the mailbox's own, so the mailbox alone would have been enough.
describe("lost code: a sign-in a provider began", () => {
  it("is offered no link, is sent none, and can't use one", async () => {
    const p = await member();
    const provider = await db.transaction((tx) =>
      writeSignInProvider(
        tx,
        {
          fields: {
            label: "Invented Workspace",
            issuer: "https://accounts.example.org",
            clientId: "invented-lost-code-client",
            emailDomains: ["example.org"],
            trustUnverifiedEmail: false,
            enabled: true,
          },
          secret: { value: "an-invented-client-secret", keyring: keys },
        },
        admin,
      ),
    );
    if (!provider.ok) throw new Error(provider.code);
    const begun = await beginProviderSession(db, {
      providerId: provider.provider.id,
      email: p.email,
      subject: "sub-lost-code",
    });
    if (!begun.ok) throw new Error(begun.code);
    const { token, session } = begun;
    expect(await lostCodeLinkOffered(db, token)).toBe(false);
    expect(await ask(token)).toBeUndefined();
    // Nor one asked for after the password, opened here.
    const typed = await pending(p.userId);
    const sent = await ask(typed.token);
    expect(sent).toBeDefined();
    expect(await useLostCodeLink(db, token, sent?.token, notify)).toMatchObject({
      ok: false,
      code: "link_not_valid",
    });
    expect(await factorStates(p.userId)).toEqual(["active"]);
    // The database holds both, whoever writes.
    await expect(
      writer.execute(sql`
        UPDATE public.second_step_lost_code_links
        SET used_at = clock_timestamp(), used_session_id = ${session.sessionId}::uuid
        WHERE user_id = ${p.userId}::uuid`),
    ).rejects.toMatchObject({ constraint: "second_step_lost_code_links_use" });
    await ageLinks(p.userId, 120);
    await expect(
      writer.execute(sql`
        INSERT INTO public.second_step_lost_code_links
          (id, user_id, session_id, token_hash, created_at, created_xact, expires_at)
        VALUES (gen_random_uuid(), ${p.userId}::uuid, ${session.sessionId}::uuid,
                sha256('provider'::bytea), now(), pg_current_xact_id(), now())`),
    ).rejects.toMatchObject({ constraint: "second_step_lost_code_links_session" });
    // The password's own sign-in still uses its link.
    expect(await useLostCodeLink(db, typed.token, sent?.token, notify)).toMatchObject({ ok: true });
  });
});

describe("lost code: asking for the link", () => {
  it("emails a link to the account's own address, only from a waiting sign-in", async () => {
    const p = await member();
    const s = await pending(p.userId);
    expect(await lostCodeLinkOffered(db, s.token)).toBe(true);
    const sent = await ask(s.token);
    expect(sent?.email).toBe(p.email);
    expect(sent?.token).toMatch(/^[A-Za-z0-9_-]{43}$/);
    // Stored only as its hash.
    const stored = await db.rows<{ n: number }>(sql`
      SELECT count(*)::int AS n FROM public.second_step_lost_code_links
      WHERE user_id = ${p.userId}::uuid
        AND token_hash = sha256(convert_to(${sent?.token ?? ""}, 'UTF8'))`);
    expect(stored[0]?.n).toBe(1);
    // No session, or a made-up token: no link, and the caller is told so.
    expect(await requestLostCodeLink(db, newSessionToken(), () => Promise.resolve())).toMatchObject(
      { ok: false, code: "no_session" },
    );
  });

  it("throttles: a second ask at once sends nothing, with the same answer", async () => {
    const p = await member();
    const s = await pending(p.userId);
    expect(await ask(s.token)).toBeDefined();
    expect(await ask(s.token)).toBeUndefined();
  });

  it("supersedes the older link: one live link per person", async () => {
    const p = await member();
    const s = await pending(p.userId);
    const first = await ask(s.token);
    await ageLinks(p.userId, 120);
    const second = await ask(s.token);
    expect(second).toBeDefined();
    expect(await useLostCodeLink(db, s.token, first?.token, notify)).toMatchObject({
      ok: false,
      code: "link_not_valid",
    });
    expect(await useLostCodeLink(db, s.token, second?.token, notify)).toMatchObject({ ok: true });
  });

  it("is off, for everyone, when the sign-in rules say so", async () => {
    const p = await member();
    const s = await pending(p.userId);
    const before = await ask(s.token);
    await db.transaction((q) => setLostCode(q, false));
    try {
      expect(await lostCodeLinkOffered(db, s.token)).toBe(false);
      await ageLinks(p.userId, 120);
      expect(await ask(s.token)).toBeUndefined();
      // A link sent before stops working too.
      expect(await useLostCodeLink(db, s.token, before?.token, notify)).toMatchObject({
        ok: false,
        code: "link_not_valid",
      });
      // The writer can't make one either.
      await expect(
        writer.execute(sql`
          INSERT INTO public.second_step_lost_code_links
            (id, user_id, session_id, token_hash, created_at, created_xact, expires_at)
          VALUES (gen_random_uuid(), ${p.userId}::uuid, ${s.sessionId}::uuid,
                  sha256('x'::bytea), now(), pg_current_xact_id(), now())`),
      ).rejects.toMatchObject({ constraint: "second_step_lost_code_links_off" });
    } finally {
      await db.transaction((q) => setLostCode(q, undefined));
    }
    expect(await factorStates(p.userId)).toEqual(["active"]);
  });

  it("isn't made for someone with no set-up, nor from a full session", async () => {
    counter += 1;
    const email = `lost.none${String(counter)}@example.org`;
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
        displayName: "Invented Unset Person",
        password: PASSWORD,
      }),
    ).userId;
    const s = await pending(userId);
    expect(await lostCodeLinkOffered(db, s.token)).toBe(false);
    expect(await ask(s.token)).toBeUndefined();
  });
});

describe("lost code: not right after a password reset the person asked for", () => {
  it("refuses for 7 days, so the mailbox alone can't replace both factors", async () => {
    const p = await member();
    const s = await pending(p.userId);
    const sent = await ask(s.token);
    // A self-asked password reset link, used (as the owner, past 0015's guard).
    await db.transaction(async (q) => {
      await q.execute(
        sql`ALTER TABLE public.password_resets DISABLE TRIGGER password_resets_check_new`,
      );
      await q.execute(sql`
        INSERT INTO public.password_resets (id, user_id, token_hash, created_at, expires_at, used_at)
        VALUES (gen_random_uuid(), ${p.userId}::uuid, sha256(gen_random_uuid()::text::bytea),
                clock_timestamp(), clock_timestamp() + interval '30 minutes', clock_timestamp())`);
      await q.execute(
        sql`ALTER TABLE public.password_resets ENABLE ALWAYS TRIGGER password_resets_check_new`,
      );
    });
    expect(await lostCodeLinkOffered(db, s.token)).toBe(false);
    expect(await useLostCodeLink(db, s.token, sent?.token, notify)).toMatchObject({
      code: "link_not_valid",
    });
    await ageLinks(p.userId, 120);
    expect(await ask(s.token)).toBeUndefined();
    expect(await factorStates(p.userId)).toEqual(["active"]);
  });
});

describe("lost code: using the link", () => {
  it("revokes the set-up, ends other sessions, and the new set-up needs the link's token", async () => {
    const p = await member();
    const other = await pending(p.userId);
    const s = await pending(p.userId);
    const sent = await ask(s.token);
    notices.length = 0;
    const used = await useLostCodeLink(db, s.token, sent?.token, notify);
    expect(used).toMatchObject({ ok: true, reset: true, ended: 1 });
    expect(await factorStates(p.userId)).toEqual(["revoked"]);
    expect((await resolveSession(db, other.token)).ok).toBe(false);
    // Told: the person, and the system manager, by address.
    expect(notices).toEqual([
      expect.objectContaining({ to: "person", email: p.email }),
      expect.objectContaining({ to: "system_admin", email: ADMIN_EMAIL, person: p.email }),
    ]);
    // The old recovery codes and authenticator no longer work.
    const again = await pending(p.userId);
    const byRecovery = await completeSecondStep(db, keys, again.token, {
      recoveryCode: p.factor.codes[0] ?? "",
      source: source(),
    });
    expect(byRecovery.ok).toBe(false);
    const byApp = await completeSecondStep(db, keys, again.token, {
      code: await codeAt(p.factor.secret),
      source: source(),
    });
    expect(byApp.ok).toBe(false);
    // Reused: refused.
    expect(await useLostCodeLink(db, s.token, sent?.token, notify)).toMatchObject({
      code: "link_not_valid",
    });
    // Setting up again: without the token, refused; with it, a new set-up.
    expect(await startEnrolment(db, keys, s.token)).toMatchObject({
      ok: false,
      code: "enrolment_token_required",
    });
    const started = await startEnrolment(db, keys, s.token, { enrolmentToken: sent?.token ?? "" });
    if (!started.ok) throw new Error(JSON.stringify(started));
    const done = await confirmEnrolment(db, keys, s.token, {
      code: await codeAt(decodeBase32(started.secret) ?? new Uint8Array()),
      source: source(),
    });
    expect(done).toMatchObject({ ok: true });
    expect(await factorStates(p.userId)).toEqual(["revoked", "active"]);
    // In the change log, for system managers only, by the person.
    const trail = await readAuditTrail(
      db,
      org,
      { records: "all", people: "all", system: true },
      { actorId: p.userId },
    );
    expect(trail.entries).toEqual([
      expect.objectContaining({
        type: "two_step_reset",
        kind: "lost_code_link",
        actor: `user:${p.userId}`,
      }),
    ]);
    const hidden = await readAuditTrail(
      db,
      org,
      { records: "all", people: "all" },
      {
        actorId: p.userId,
      },
    );
    expect(hidden.entries.filter((e) => e.type === "two_step_reset")).toEqual([]);
  });

  it("refuses an expired link", async () => {
    const p = await member();
    const s = await pending(p.userId);
    const sent = await ask(s.token);
    await ageLinks(p.userId, 31 * 60);
    expect(await useLostCodeLink(db, s.token, sent?.token, notify)).toMatchObject({
      code: "link_not_valid",
    });
    expect(await factorStates(p.userId)).toEqual(["active"]);
  });

  it("refuses another account's link", async () => {
    const a = await member();
    const b = await member();
    const sa = await pending(a.userId);
    const sb = await pending(b.userId);
    const sent = await ask(sa.token);
    expect(await useLostCodeLink(db, sb.token, sent?.token, notify)).toMatchObject({
      code: "link_not_valid",
    });
    expect(await factorStates(a.userId)).toEqual(["active"]);
    expect(await factorStates(b.userId)).toEqual(["active"]);
  });

  it("needs the password step: no session, or a full one, isn't enough", async () => {
    const p = await member();
    const s = await pending(p.userId);
    const sent = await ask(s.token);
    expect(await useLostCodeLink(db, undefined, sent?.token, notify)).toMatchObject({
      code: "no_session",
    });
    expect(await useLostCodeLink(db, newSessionToken(), sent?.token, notify)).toMatchObject({
      code: "no_session",
    });
    // A full session of the person (signed in elsewhere) can't use it, even as the writer.
    const other = await pending(p.userId);
    const signed = await completeSecondStep(db, keys, other.token, {
      code: await codeAt(p.factor.secret),
      source: source(),
    });
    if (!signed.ok) throw new Error(JSON.stringify(signed));
    expect(await useLostCodeLink(db, signed.token, sent?.token, notify)).toMatchObject({
      code: "no_session",
    });
    await expect(
      writer.execute(sql`
        UPDATE public.second_step_lost_code_links
        SET used_at = now(), used_session_id = ${other.sessionId}::uuid
        WHERE user_id = ${p.userId}::uuid`),
    ).rejects.toMatchObject({ constraint: "second_step_lost_code_links_use" });
    expect(await factorStates(p.userId)).toEqual(["active"]);
  });

  it("works from a later sign-in of the same person, not an earlier one", async () => {
    const p = await member();
    const earlier = await pending(p.userId);
    const s = await pending(p.userId);
    const sent = await ask(s.token);
    expect(await useLostCodeLink(db, earlier.token, sent?.token, notify)).toMatchObject({
      code: "link_not_valid",
    });
    const later = await pending(p.userId);
    expect(await useLostCodeLink(db, later.token, sent?.token, notify)).toMatchObject({
      ok: true,
    });
  });

  it("can be asked again while a reset's set-up is still to finish", async () => {
    const p = await member();
    const s = await pending(p.userId);
    const first = await ask(s.token);
    expect(await useLostCodeLink(db, s.token, first?.token, notify)).toMatchObject({ ok: true });
    await ageLinks(p.userId, 120);
    expect(await lostCodeLinkOffered(db, s.token)).toBe(true);
    const second = await ask(s.token);
    // No set-up in use (so no factor trigger fires): the use itself still
    // ends the person's other sessions by time (S-441).
    const other = await pending(p.userId);
    const timeBefore = await db.rows<{ t: string }>(sql`
      SELECT sessions_valid_after::text AS t FROM public.users WHERE id = ${p.userId}::uuid`);
    expect(await useLostCodeLink(db, s.token, second?.token, notify)).toMatchObject({
      ok: true,
      reset: false,
      ended: 1,
    });
    const timeAfter = await db.rows<{ moved: boolean }>(sql`
      SELECT sessions_valid_after > ${timeBefore[0]?.t ?? ""}::timestamptz AS moved
      FROM public.users WHERE id = ${p.userId}::uuid`);
    expect(timeAfter[0]?.moved).toBe(true);
    expect((await resolveSession(db, other.token)).ok).toBe(false);
    // The first link's token no longer starts a set-up: only the newest does.
    expect(
      await startEnrolment(db, keys, s.token, { enrolmentToken: first?.token ?? "" }),
    ).toMatchObject({ ok: false });
    expect(
      await startEnrolment(db, keys, s.token, { enrolmentToken: second?.token ?? "" }),
    ).toMatchObject({ ok: true });
  });
});

describe("lost code: the database's guards (the writer role)", () => {
  it("never revokes a set-up or makes a token without a link used in that transaction", async () => {
    const p = await member();
    const s = await pending(p.userId);
    await ask(s.token);
    await expect(
      writer.execute(sql`
        UPDATE public.second_factors SET state = 'revoked'
        WHERE user_id = ${p.userId}::uuid AND state = 'active'`),
    ).rejects.toMatchObject({ constraint: "second_factors_state" });
    const links = await db.rows<{ id: string }>(sql`
      SELECT id::text AS id FROM public.second_step_lost_code_links
      WHERE user_id = ${p.userId}::uuid`);
    await expect(
      writer.execute(sql`
        INSERT INTO public.second_step_enrolment_tokens
          (user_id, token_hash, created_by_link, created_at, expires_at)
        SELECT user_id, sha256(token_hash), id, now(), now() + interval '10 minutes'
        FROM public.second_step_lost_code_links WHERE id = ${links[0]?.id ?? ""}::uuid`),
    ).rejects.toMatchObject({ constraint: "second_step_enrolment_tokens_new" });
    // A link is never deleted by the writer, and never changed but by use.
    await expect(
      writer.execute(sql`DELETE FROM public.second_step_lost_code_links`),
    ).rejects.toMatchObject({ code: "42501" });
    await expect(
      writer.execute(sql`
        UPDATE public.second_step_lost_code_links SET session_id = gen_random_uuid()
        WHERE user_id = ${p.userId}::uuid`),
    ).rejects.toBeDefined();
    expect(await factorStates(p.userId)).toEqual(["active"]);
  });

  it("keeps only a hash of the set-up code's proof; the stored hash itself presents nothing (S-410)", async () => {
    const p = await member();
    const s = await pending(p.userId);
    const sent = await ask(s.token);
    expect(await useLostCodeLink(db, s.token, sent?.token, notify)).toMatchObject({ ok: true });
    const rows = await db.rows<{ plain: boolean; proof: boolean; hash: Buffer }>(sql`
      SELECT token_hash = sha256(convert_to(${sent?.token ?? ""}, 'UTF8')) AS plain,
             token_hash = sha256(sha256(convert_to(${sent?.token ?? ""}, 'UTF8'))) AS proof,
             token_hash AS hash
      FROM public.second_step_enrolment_tokens WHERE user_id = ${p.userId}::uuid`);
    expect(rows.map((r) => [r.plain, r.proof])).toEqual([[false, true]]);
    // The writer, reading the table, can't present it: the proof is stored nowhere.
    await expect(
      writer.execute(sql`
        UPDATE public.second_step_enrolment_tokens SET presented_proof = token_hash
        WHERE user_id = ${p.userId}::uuid`),
    ).rejects.toMatchObject({ constraint: "second_step_enrolment_tokens_use" });
    await expect(
      writer.execute(sql`
        UPDATE public.second_step_enrolment_tokens SET presented_proof = ${rows[0]?.hash ?? null}
        WHERE user_id = ${p.userId}::uuid`),
    ).rejects.toMatchObject({ constraint: "second_step_enrolment_tokens_use" });
  });

  it("refuses a link for a session that isn't the person's, or isn't waiting", async () => {
    const a = await member();
    const b = await member();
    const sb = await pending(b.userId);
    await expect(
      writer.execute(sql`
        INSERT INTO public.second_step_lost_code_links
          (id, user_id, session_id, token_hash, created_at, created_xact, expires_at)
        VALUES (gen_random_uuid(), ${a.userId}::uuid, ${sb.sessionId}::uuid,
                sha256('y'::bytea), now(), pg_current_xact_id(), now())`),
    ).rejects.toMatchObject({ constraint: "second_step_lost_code_links_session" });
  });
});

describe("lost code: the sessions end by time (S-441, D-561)", () => {
  it("moves sessions_valid_after, so an older password reset link stops working, and keeps the waiting sign-in", async () => {
    const p = await member();
    const other = await pending(p.userId);
    const s = await pending(p.userId);
    const sent = await ask(s.token);
    // A password reset link made now would be usable (0015's rule).
    const made = (await db.rows<{ t: string }>(sql`SELECT clock_timestamp()::text AS t`))[0]?.t;
    const usable = async (): Promise<boolean | undefined> =>
      (
        await db.rows<{ ok: boolean }>(
          sql`SELECT public.password_reset_user_ok(${p.userId}::uuid, ${made ?? ""}::timestamptz) AS ok`,
        )
      )[0]?.ok;
    expect(await usable()).toBe(true);
    const before = await db.rows<{ signed_in_at: string }>(sql`
      SELECT signed_in_at::text FROM public.sessions WHERE id = ${s.sessionId}::uuid`);
    expect(await useLostCodeLink(db, s.token, sent?.token, notify)).toMatchObject({
      ok: true,
      reset: true,
      ended: 1,
    });
    // The time moved: the older link is dead, and so is any session signed
    // in before it, even one another transaction made unseen.
    expect(await usable()).toBe(false);
    const rows = await db.rows<{ ok: boolean; stage: string; after: boolean; n: string }>(sql`
      SELECT public.session_access_ok(s.user_id, s.organization_id,
               ${before[0]?.signed_in_at ?? ""}::timestamptz) AS ok,
             s.stage, s.signed_in_at > u.sessions_valid_after AS after,
             (SELECT count(*) FROM public.sessions x WHERE x.user_id = s.user_id)::text AS n
      FROM public.sessions s JOIN public.users u ON u.id = s.user_id
      WHERE s.id = ${s.sessionId}::uuid`);
    // The sign-in that used the link is there again, after the time, still waiting.
    expect(rows).toEqual([{ ok: false, stage: "second_step", after: true, n: "1" }]);
    expect((await resolveSession(db, other.token)).ok).toBe(false);
    // And it still sets up, with the link's token.
    const started = await startEnrolment(db, keys, s.token, { enrolmentToken: sent?.token ?? "" });
    expect(started.ok).toBe(true);
  });

  it("is refused to the writer outside a link's own transaction", async () => {
    const p = await member();
    await pending(p.userId);
    await expect(
      writer.rows(sql`SELECT public.second_step_lost_code_end_sessions(${p.userId}::uuid)`),
    ).rejects.toMatchObject({ constraint: "second_step_lost_code_links_use" });
  });
});
