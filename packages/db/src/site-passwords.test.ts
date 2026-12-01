// Site passwords (T-019d1, site-passwords.ts, migration 0072) on one
// migrated database: only a recently re-authenticated system manager sets,
// changes or removes one; the right password unlocks the site in the
// session with a new token; a change of password ends every unlock; wrong
// tries are counted and logged and the throttle refuses before checking;
// the database's own guards refuse what the module never does. Every name,
// address and password is invented (example.org is reserved, RFC 2606).
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import {
  MAX_CONCURRENT_HASHES,
  MAX_QUEUED_HASHES,
  SITE_THROTTLE,
  SITE_USER_THROTTLE,
  hashPassword,
  newOrganizationId,
  newSiteId,
  siteThrottleKey,
  siteThrottleUserKey,
  type OrganizationId,
  type SessionId,
  type SiteId,
  type UserId,
  type Validated,
} from "@oculus/core";
import {
  acceptInvitation,
  createFirstSystemAdmin,
  createInvitation,
  deleteExpiredSignInThrottles,
  giveBack,
  takeAttempt,
  type InvitationMessage,
} from "./accounts.js";
import { insertOrganization } from "./catalog.js";
import { openDatabase, type Database, type Queryable } from "./client.js";
import { migrate } from "./migrate.js";
import { isAuditCursor, readAuditTrail } from "./people.js";
import { insertRoleAssignment, insertSite } from "./permissions.js";
import { WRITER_PRIVILEGES, checkWriterConnection, grantWriterRole } from "./roles.js";
import { completeSecondStep } from "./second-factor.js";
import { giveTestFactor, testKeyring, type TestFactor } from "./second-factor.fixtures.js";
import { NO_SESSION, beginSession, resolveSession } from "./sessions.js";
import {
  SITE_PASSWORD_TABLE_PRIVILEGES,
  UNUSABLE_SITE_PASSWORD,
  WRONG_SITE_PASSWORD,
  lockedSites,
  readSiteProtection,
  removeSitePassword,
  setSitePassword,
  siteUnlocked,
  unlockSite,
} from "./site-passwords.js";
import { sql } from "./sql.js";
import { freshDatabase, testServerUrl, type TestDatabase } from "./test-database.fixtures.js";

const ADMIN_EMAIL = "site.admin@example.org";
const ADMIN_PASSWORD = "a first admin passphrase, invented";
const PASSWORD = "an invented passphrase for tests";
const SITE_PASSWORD = "harbor kettle orchard 1909";
const OTHER_SITE_PASSWORD = "copper meadow ferry 1887";

const keys = testKeyring();
const factors = new Map<UserId, TestFactor>();
let testDb: TestDatabase;
let db: Database;
let admin: UserId;

beforeAll(async () => {
  testDb = await freshDatabase();
  await migrate({ connectionString: testDb.url });
  db = openDatabase(testDb.url, { max: 6 });
  const made = await createFirstSystemAdmin(db, {
    email: ADMIN_EMAIL,
    displayName: "Site Admin",
    password: ADMIN_PASSWORD,
  });
  admin = ok(made).userId;
  factors.set(admin, await giveTestFactor(db, keys, admin));
}, 120_000);

const dropRoles: (() => Promise<void>)[] = [];

afterAll(async () => {
  await db.close();
  await testDb.drop();
  for (const drop of dropRoles) await drop();
});

function ok<T>(result: Validated<T>): T {
  if (!result.ok) throw new Error(JSON.stringify(result.issues));
  return result.value;
}

function codeOf(result: Validated<unknown>): string | undefined {
  return result.ok ? undefined : result.issues[0]?.code;
}

let counter = 0;
function unique(): number {
  counter += 1;
  return counter;
}

async function place(): Promise<{ organizationId: OrganizationId; siteId: SiteId }> {
  const organizationId = newOrganizationId();
  ok(
    await insertOrganization(db, {
      id: organizationId,
      name: `Invented Society ${String(unique())}`,
    }),
  );
  const siteId = newSiteId();
  ok(
    await insertSite(db, {
      id: siteId,
      organizationId,
      name: `Invented Reading Room ${String(unique())}`,
    }),
  );
  return { organizationId, siteId };
}

async function secondSite(organizationId: OrganizationId): Promise<SiteId> {
  const siteId = newSiteId();
  ok(
    await insertSite(db, {
      id: siteId,
      organizationId,
      name: `Invented Annex ${String(unique())}`,
    }),
  );
  return siteId;
}

/** A member of `organizationId` with a cataloger role on `siteId` (or none). */
async function member(organizationId: OrganizationId, siteId: SiteId | null): Promise<UserId> {
  const address = `site.person${String(unique())}@example.org`;
  const box: InvitationMessage[] = [];
  ok(
    await createInvitation(db, { organizationId, email: address, invitedBy: admin }, (m) => {
      box.push(m);
      return Promise.resolve();
    }),
  );
  const userId = ok(
    await acceptInvitation(db, {
      token: box[0]?.token ?? "",
      organizationId,
      email: address,
      displayName: "Invented Person",
      password: PASSWORD,
    }),
  ).userId;
  factors.set(userId, await giveTestFactor(db, keys, userId));
  if (siteId !== null) {
    ok(
      await insertRoleAssignment(db, {
        id: crypto.randomUUID(),
        organizationId,
        userId,
        role: "cataloger",
        siteId,
        scope: null,
        grantedBy: admin,
      }),
    );
  }
  return userId;
}

/** Dates every time of the person's full sessions back by `seconds` (as the owner). */
async function ageSessions(q: Queryable, userId: UserId, seconds: number): Promise<void> {
  await q.execute(sql`ALTER TABLE public.sessions DISABLE TRIGGER sessions_check_change`);
  await q.execute(sql`ALTER TABLE public.sessions DISABLE TRIGGER zzzz_sessions_keep_identity`);
  await q.execute(sql`
      UPDATE public.sessions SET password_at = password_at - make_interval(secs => ${seconds}),
        signed_in_at = signed_in_at - make_interval(secs => ${seconds}),
        created_at = created_at - make_interval(secs => ${seconds}),
        rotated_at = rotated_at - make_interval(secs => ${seconds}),
        second_step_at = second_step_at - make_interval(secs => ${seconds}),
        expires_at = expires_at - make_interval(secs => ${seconds}),
        last_seen_at = last_seen_at - make_interval(secs => ${seconds})
      WHERE user_id = ${userId}::uuid AND stage = 'full'`);
  await q.execute(sql`ALTER TABLE public.sessions ENABLE ALWAYS TRIGGER sessions_check_change`);
  await q.execute(
    sql`ALTER TABLE public.sessions ENABLE ALWAYS TRIGGER zzzz_sessions_keep_identity`,
  );
}

/** A full session; `passwordAgo` seconds dates the password back (as the owner). */
async function session(
  userId: UserId,
  organizationId: OrganizationId,
  passwordAgo = 0,
): Promise<string> {
  const [row] = await db.rows<{ email: string }>(sql`
    SELECT email FROM public.users WHERE id = ${userId}::uuid`);
  const address = row?.email ?? "";
  const started = await beginSession(db, {
    email: address,
    password: address === ADMIN_EMAIL ? ADMIN_PASSWORD : PASSWORD,
    source: `10.72.0.${String(1 + (unique() % 250))}`,
    organizationId,
  });
  if (!started.ok) throw new Error(JSON.stringify(started));
  const code = factors.get(userId)?.codes.pop();
  if (code === undefined) throw new Error("no test recovery code left");
  const r = await completeSecondStep(db, keys, started.token, {
    recoveryCode: code,
    source: "10.72.1.1",
  });
  if (!r.ok) throw new Error(JSON.stringify(r));
  if (passwordAgo > 0) await db.transaction((q) => ageSessions(q, userId, passwordAgo));
  return r.token;
}

async function sessionId(token: string): Promise<SessionId> {
  const r = await resolveSession(db, token);
  if (!r.ok) throw new Error("no session");
  return r.session.sessionId;
}

async function eventsOf(
  siteId: SiteId,
): Promise<{ kind: string; version: number; actor: string }[]> {
  return db.rows(sql`
    SELECT kind, password_version AS version, actor_id::text AS actor
    FROM public.site_password_events WHERE site_id = ${siteId}::uuid
    ORDER BY occurred_at, kind`);
}

describe("setting and removing a site's password", () => {
  it("is for a recently re-authenticated system manager, and stores only a hash", async () => {
    const { organizationId, siteId } = await place();
    const adminToken = await session(admin, organizationId);
    const set = await setSitePassword(db, adminToken, {
      organizationId,
      siteId,
      password: SITE_PASSWORD,
    });
    expect(set).toEqual({ ok: true, value: { version: 1 } });
    expect(JSON.stringify(set)).not.toContain(SITE_PASSWORD);
    expect(await readSiteProtection(db, organizationId, siteId)).toEqual({
      protected: true,
      version: 1,
      stored: "current",
    });
    const [row] = await db.rows<{ hash: string }>(sql`
      SELECT password_hash AS hash FROM public.site_passwords WHERE site_id = ${siteId}::uuid`);
    // Argon2id since U-004 (D-202).
    expect(row?.hash).toMatch(/^\$argon2id\$v=19\$m=19456,t=2,p=1\$/);
    expect(row?.hash).not.toContain(SITE_PASSWORD);
    // Never on the site row, and never in the change log.
    const logged = await db.rows<{ row: string }>(sql`
      SELECT to_jsonb(e)::text AS row FROM public.definition_events e
      UNION ALL SELECT to_jsonb(e)::text FROM public.site_password_events e`);
    expect(logged.some((r) => r.row.includes("$scrypt$") || r.row.includes("$argon2"))).toBe(false);
    expect(await eventsOf(siteId)).toEqual([{ kind: "password_set", version: 1, actor: admin }]);
  });

  it("refuses others, a stale password, a weak password, unknown sites and stray keys", async () => {
    const { organizationId, siteId } = await place();
    const person = await member(organizationId, siteId);
    const input = { organizationId, siteId, password: SITE_PASSWORD };
    expect(codeOf(await setSitePassword(db, await session(person, organizationId), input))).toBe(
      "not_permitted",
    );
    const stale = await session(admin, organizationId, 11 * 60);
    expect(codeOf(await setSitePassword(db, stale, input))).toBe("reauthentication_required");
    expect(codeOf(await removeSitePassword(db, stale, { organizationId, siteId }))).toBe(
      "reauthentication_required",
    );
    const adminToken = await session(admin, organizationId);
    expect(codeOf(await setSitePassword(db, "not a token", input))).toBe(NO_SESSION.code);
    expect(
      codeOf(await setSitePassword(db, adminToken, { ...input, password: "only 14 chars!" })),
    ).toBe("too_short");
    // Long only because of the site's own name.
    const [named] = await db.rows<{ name: string }>(sql`
      SELECT name FROM public.sites WHERE id = ${siteId}::uuid`);
    expect(
      codeOf(
        await setSitePassword(db, adminToken, { ...input, password: `${named?.name ?? ""} 1` }),
      ),
    ).toBe("context_words");
    expect(codeOf(await setSitePassword(db, adminToken, { ...input, siteId: newSiteId() }))).toBe(
      "unknown_site",
    );
    // Another organization's ID with this site's: no such site.
    expect(
      codeOf(
        await setSitePassword(db, adminToken, { ...input, organizationId: newOrganizationId() }),
      ),
    ).toBe("unknown_site");
    expect(codeOf(await setSitePassword(db, adminToken, { ...input, extra: 1 }))).toBe(
      "invalid_request",
    );
    expect(codeOf(await removeSitePassword(db, adminToken, { organizationId, siteId }))).toBe(
      "not_protected",
    );
    expect(await readSiteProtection(db, organizationId, siteId)).toEqual({
      protected: false,
      version: 0,
      stored: "none",
    });
    expect(await eventsOf(siteId)).toEqual([]);
  });
});

describe("unlocking a site", () => {
  it("unlocks with the right password, with a new token, and logs both kinds of try", async () => {
    const { organizationId, siteId } = await place();
    const other = await secondSite(organizationId);
    ok(
      await setSitePassword(db, await session(admin, organizationId), {
        organizationId,
        siteId,
        password: SITE_PASSWORD,
      }),
    );
    const person = await member(organizationId, null);
    // A role on every site of the organization counts for this one.
    ok(
      await insertRoleAssignment(db, {
        id: crypto.randomUUID(),
        organizationId,
        userId: person,
        role: "read_only",
        siteId: null,
        scope: null,
        grantedBy: admin,
      }),
    );
    const token = await session(person, organizationId);
    const id = await sessionId(token);
    expect(await siteUnlocked(db, id, organizationId, siteId)).toBe(false);
    expect(await siteUnlocked(db, id, organizationId, other)).toBe(true); // no password
    expect(await lockedSites(db, id, organizationId)).toEqual([siteId]);

    const wrong = await unlockSite(db, token, { siteId, password: OTHER_SITE_PASSWORD });
    expect(wrong).toEqual({ ok: false, code: "wrong_password", message: WRONG_SITE_PASSWORD });
    expect(await siteUnlocked(db, id, organizationId, siteId)).toBe(false);

    const right = await unlockSite(db, token, { siteId, password: SITE_PASSWORD });
    if (!right.ok) throw new Error(JSON.stringify(right));
    expect(right.token).not.toBe(token);
    expect(right.session.sessionId).toBe(id);
    expect(await resolveSession(db, token)).toBe(NO_SESSION);
    expect(await siteUnlocked(db, id, organizationId, siteId)).toBe(true);
    expect(await lockedSites(db, id, organizationId)).toEqual([]);
    expect((await eventsOf(siteId)).map((e) => [e.kind, e.actor])).toEqual([
      ["password_set", admin],
      ["unlock_failed", person],
      ["unlocked", person],
    ]);
    // The person's counter for the site starts again.
    const counters = await db.rows(sql`
      SELECT 1 FROM public.sign_in_throttles WHERE key = ${siteThrottleUserKey(siteId, person)}`);
    expect(counters).toEqual([]);
    // Another session of the same person isn't unlocked.
    const second = await session(person, organizationId);
    expect(await siteUnlocked(db, await sessionId(second), organizationId, siteId)).toBe(false);
  });

  it("ends every unlock when the password changes or is removed, for good", async () => {
    const { organizationId, siteId } = await place();
    const adminToken = await session(admin, organizationId);
    const input = { organizationId, siteId, password: SITE_PASSWORD };
    ok(await setSitePassword(db, adminToken, input));
    const person = await member(organizationId, siteId);
    const unlocked = await unlockSite(db, await session(person, organizationId), {
      siteId,
      password: SITE_PASSWORD,
    });
    if (!unlocked.ok) throw new Error(JSON.stringify(unlocked));
    const id = unlocked.session.sessionId;
    expect(await siteUnlocked(db, id, organizationId, siteId)).toBe(true);

    // Changed: version 2, the unlock is gone.
    expect(
      await setSitePassword(db, adminToken, { ...input, password: OTHER_SITE_PASSWORD }),
    ).toEqual({ ok: true, value: { version: 2 } });
    expect(await siteUnlocked(db, id, organizationId, siteId)).toBe(false);
    const rows = await db.rows(sql`
      SELECT 1 FROM public.session_site_unlocks WHERE site_id = ${siteId}::uuid`);
    expect(rows).toEqual([]);
    // The old password no longer opens it.
    expect((await unlockSite(db, unlocked.token, { siteId, password: SITE_PASSWORD })).ok).toBe(
      false,
    );
    const again = await unlockSite(db, unlocked.token, { siteId, password: OTHER_SITE_PASSWORD });
    if (!again.ok) throw new Error(JSON.stringify(again));

    // Removed: open to all, version 3; set again: version 4, and the old unlock doesn't come back.
    expect(await removeSitePassword(db, adminToken, { organizationId, siteId })).toEqual({
      ok: true,
      value: { version: 3 },
    });
    expect(await siteUnlocked(db, id, organizationId, siteId)).toBe(true);
    expect(
      await unlockSite(db, again.token, { siteId, password: OTHER_SITE_PASSWORD }),
    ).toMatchObject({
      ok: false,
      code: "not_protected",
    });
    expect(await setSitePassword(db, adminToken, input)).toEqual({
      ok: true,
      value: { version: 4 },
    });
    expect(await siteUnlocked(db, id, organizationId, siteId)).toBe(false);
    expect((await eventsOf(siteId)).map((e) => [e.kind, e.version])).toEqual([
      ["password_set", 1],
      ["unlocked", 1],
      ["password_set", 2],
      ["unlock_failed", 2],
      ["unlocked", 2],
      ["password_removed", 3],
      ["password_set", 4],
    ]);
  });

  it("is the same unknown_site for a site the person can't open, another organization's, or none", async () => {
    const { organizationId, siteId } = await place();
    const elsewhere = await place();
    const adminToken = await session(admin, organizationId);
    ok(await setSitePassword(db, adminToken, { organizationId, siteId, password: SITE_PASSWORD }));
    ok(
      await setSitePassword(db, await session(admin, elsewhere.organizationId), {
        ...elsewhere,
        password: SITE_PASSWORD,
      }),
    );
    const annex = await secondSite(organizationId);
    const person = await member(organizationId, annex); // a role on the annex only
    const token = await session(person, organizationId);
    for (const target of [siteId, elsewhere.siteId, newSiteId()]) {
      expect(
        await unlockSite(db, token, { siteId: target, password: SITE_PASSWORD }),
      ).toMatchObject({
        ok: false,
        code: "unknown_site",
      });
    }
    expect(await unlockSite(db, token, { siteId: annex, password: SITE_PASSWORD })).toMatchObject({
      ok: false,
      code: "not_protected",
    });
    expect(await unlockSite(db, "not a token", { siteId, password: SITE_PASSWORD })).toMatchObject({
      ok: false,
      code: "no_session",
    });
    for (const bad of [{ siteId }, { siteId: "x", password: "y" }, { siteId, password: 1 }, null]) {
      expect(await unlockSite(db, token, bad)).toMatchObject({
        ok: false,
        code: "invalid_request",
      });
    }
    // A system manager may open any site of the organization.
    const managed = await unlockSite(db, adminToken, { siteId, password: SITE_PASSWORD });
    expect(managed.ok).toBe(true);
    // Nothing was counted or logged for the refusals above.
    expect((await eventsOf(siteId)).map((e) => e.kind)).toEqual(["password_set", "unlocked"]);
  });

  it("counts every try and refuses during a wait without checking the password", async () => {
    const { organizationId, siteId } = await place();
    ok(
      await setSitePassword(db, await session(admin, organizationId), {
        organizationId,
        siteId,
        password: SITE_PASSWORD,
      }),
    );
    const person = await member(organizationId, siteId);
    const token = await session(person, organizationId);
    for (let i = 0; i < 5; i++) {
      expect(
        (await unlockSite(db, token, { siteId, password: `${OTHER_SITE_PASSWORD} ${String(i)}` }))
          .ok,
      ).toBe(false);
    }
    // The sixth waits, even with the right password.
    const waiting = await unlockSite(db, token, { siteId, password: SITE_PASSWORD });
    expect(waiting).toMatchObject({ ok: false, code: "throttled" });
    expect(
      !waiting.ok && "retryAfterSeconds" in waiting ? waiting.retryAfterSeconds : 0,
    ).toBeGreaterThan(0);
    const [site] = await db.rows<{ failures: number }>(sql`
      SELECT failures FROM public.sign_in_throttles WHERE key = ${siteThrottleKey(siteId)}`);
    expect(site?.failures).toBe(5);
    // Another person on the same site isn't kept waiting by the first one's tries.
    const colleague = await member(organizationId, siteId);
    const theirs = await unlockSite(db, await session(colleague, organizationId), {
      siteId,
      password: SITE_PASSWORD,
    });
    expect(theirs.ok).toBe(true);
    expect((await eventsOf(siteId)).filter((e) => e.kind === "unlock_failed")).toHaveLength(5);
  });

  it("gives the try back when the password couldn't be checked (busy)", async () => {
    const { organizationId, siteId } = await place();
    ok(
      await setSitePassword(db, await session(admin, organizationId), {
        organizationId,
        siteId,
        password: SITE_PASSWORD,
      }),
    );
    const person = await member(organizationId, siteId);
    const token = await session(person, organizationId);
    // The password queue fills the moment the try has been counted
    // (`takeAttempt`'s transaction starts with a statement, not a read).
    let flood: Promise<string>[] | undefined;
    const busyAfterCounting: Database = {
      rows: (query) => db.rows(query),
      execute: (query) => db.execute(query),
      close: () => db.close(),
      transaction: async (work) => {
        const seen = { first: true, counting: false };
        const result = await db.transaction((tx) =>
          work({
            rows: (query) => {
              seen.first = false;
              return tx.rows(query);
            },
            execute: (query) => {
              if (seen.first) seen.counting = true;
              seen.first = false;
              return tx.execute(query);
            },
          }),
        );
        if (seen.counting && flood === undefined) {
          flood = Array.from({ length: MAX_CONCURRENT_HASHES + MAX_QUEUED_HASHES }, () =>
            hashPassword("filling the queue for a test"),
          );
        }
        return result;
      },
    };
    const r = await unlockSite(busyAfterCounting, token, { siteId, password: SITE_PASSWORD });
    expect(r).toMatchObject({ ok: false, code: "busy" });
    await Promise.all(flood ?? []);
    const counters = await db.rows<{ failures: number; last: string | null }>(sql`
      SELECT failures, last_failure_at::text AS last FROM public.sign_in_throttles
      WHERE key IN (${siteThrottleUserKey(siteId, person)}, ${siteThrottleKey(siteId)})`);
    expect(counters.map((c) => c.failures)).toEqual([0, 0]);
    // The try's time is taken back too (S-091): it starts no wait.
    expect(counters.map((c) => c.last)).toEqual([null, null]);
    expect(await eventsOf(siteId)).toEqual([{ kind: "password_set", version: 1, actor: admin }]);
    // The same token still works, and unlocks once the queue has room.
    expect((await unlockSite(db, token, { siteId, password: SITE_PASSWORD })).ok).toBe(true);
  }, 120_000);

  it("answers no_session when the session ends as the unlock is recorded", async () => {
    const { organizationId, siteId } = await place();
    ok(
      await setSitePassword(db, await session(admin, organizationId), {
        organizationId,
        siteId,
        password: SITE_PASSWORD,
      }),
    );
    const person = await member(organizationId, siteId);
    const token = await session(person, organizationId);
    const id = await sessionId(token);
    // The session reaches its end after the token's rotation and before the
    // unlock's row: the unlock transaction is the one that starts with two
    // reads (the version, the rotation). The clock can't be moved, so the
    // session's times are, in that transaction.
    let ended = false;
    const endedMeanwhile: Database = {
      rows: (query) => db.rows(query),
      execute: (query) => db.execute(query),
      close: () => db.close(),
      transaction: (work) =>
        db.transaction((tx) => {
          let reads = 0;
          let startedWithRead: boolean | undefined;
          return work({
            rows: (query) => {
              startedWithRead ??= true;
              reads += 1;
              return tx.rows(query);
            },
            execute: async (query) => {
              startedWithRead ??= false;
              if (startedWithRead && reads >= 2 && !ended) {
                ended = true;
                await ageSessions(tx, person, 400 * 24 * 60 * 60);
              }
              return tx.execute(query);
            },
          });
        }),
    };
    const r = await unlockSite(endedMeanwhile, token, { siteId, password: SITE_PASSWORD });
    expect(ended).toBe(true);
    expect(r).toEqual({ ok: false, code: NO_SESSION.code, message: NO_SESSION.message });
    // Nothing of the unlock was kept: no row, no new token, no "unlocked" event.
    expect(
      await db.rows(sql`
        SELECT 1 FROM public.session_site_unlocks WHERE session_id = ${id}::uuid`),
    ).toHaveLength(0);
    expect((await eventsOf(siteId)).map((e) => e.kind)).toEqual(["password_set"]);
    // The password was right: neither counter keeps the try or its time (S-114).
    const counters = await db.rows<{ failures: number; last: string | null }>(sql`
      SELECT failures, last_failure_at::text AS last FROM public.sign_in_throttles
      WHERE key IN (${siteThrottleUserKey(siteId, person)}, ${siteThrottleKey(siteId)})`);
    expect(counters.map((c) => [c.failures, c.last])).toEqual([
      [0, null],
      [0, null],
    ]);
  });

  it("gives a right password back when the site's password changed as it was checked (S-114)", async () => {
    const { organizationId, siteId } = await place();
    const adminToken = await session(admin, organizationId);
    ok(await setSitePassword(db, adminToken, { organizationId, siteId, password: SITE_PASSWORD }));
    const person = await member(organizationId, siteId);
    const token = await session(person, organizationId);
    const secondAdminToken = await session(admin, organizationId);
    // Someone made 35 wrong tries; the last was 40 minutes ago.
    const key = siteThrottleKey(siteId);
    await db.execute(sql`
      INSERT INTO public.sign_in_throttles (key, failures, last_failure_at)
      VALUES (${key}, 35, clock_timestamp() - interval '40 minutes')
      ON CONFLICT (key) DO UPDATE SET failures = 35,
        last_failure_at = clock_timestamp() - interval '40 minutes'`);
    const site = async () => {
      const [row] = await db.rows<{ failures: number; last: string | null }>(sql`
        SELECT failures, last_failure_at::text AS last
        FROM public.sign_in_throttles WHERE key = ${key}`);
      return row;
    };
    const before = await site();
    // The password's version moves on after the try was counted and before
    // the unlock is recorded (the unlock's transaction starts with a read).
    let changed = false;
    const changedMeanwhile: Database = {
      rows: (query) => db.rows(query),
      execute: (query) => db.execute(query),
      close: () => db.close(),
      transaction: async (work) => {
        let first = true;
        return db.transaction((tx) =>
          work({
            rows: async (query) => {
              if (first && !changed) {
                changed = true;
                ok(
                  await setSitePassword(db, secondAdminToken, {
                    organizationId,
                    siteId,
                    password: OTHER_SITE_PASSWORD,
                  }),
                );
              }
              first = false;
              return tx.rows(query);
            },
            execute: (query) => {
              first = false;
              return tx.execute(query);
            },
          }),
        );
      },
    };
    const r = await unlockSite(changedMeanwhile, token, { siteId, password: SITE_PASSWORD });
    expect(changed).toBe(true);
    expect(r).toMatchObject({ ok: false, code: "password_changed" });
    // The site's counter is as it was, and the person's holds nothing.
    const after = await site();
    expect(after?.failures).toBe(35);
    expect(after?.last?.slice(0, 19)).toBe(before?.last?.slice(0, 19));
    const [own] = await db.rows<{ failures: number; last: string | null }>(sql`
      SELECT failures, last_failure_at::text AS last FROM public.sign_in_throttles
      WHERE key = ${siteThrottleUserKey(siteId, person)}`);
    expect([own?.failures, own?.last]).toEqual([0, null]);
  }, 120_000);

  it("doesn't count a right password against the site, or start its wait or its hour again (S-091)", async () => {
    const { organizationId, siteId } = await place();
    ok(
      await setSitePassword(db, await session(admin, organizationId), {
        organizationId,
        siteId,
        password: SITE_PASSWORD,
      }),
    );
    // Someone made 35 wrong tries; the last was 40 minutes ago, so its 32
    // second wait is long over and the counter is 20 minutes from forgotten.
    const key = siteThrottleKey(siteId);
    await db.execute(sql`
      INSERT INTO public.sign_in_throttles (key, failures, last_failure_at)
      VALUES (${key}, 35, clock_timestamp() - interval '40 minutes')`);
    const site = async () => {
      const [row] = await db.rows<{ failures: number; last: string | null; age: number }>(sql`
        SELECT failures, last_failure_at::text AS last,
               extract(epoch FROM clock_timestamp() - last_failure_at)::float8 AS age
        FROM public.sign_in_throttles WHERE key = ${key}`);
      return row;
    };
    const before = await site();
    // Three colleagues enter the right password one after another: none
    // waits for the one before, and the site's counter stays as it was.
    for (let i = 0; i < 3; i++) {
      const colleague = await member(organizationId, siteId);
      const r = await unlockSite(db, await session(colleague, organizationId), {
        siteId,
        password: SITE_PASSWORD,
      });
      expect(r.ok ? "unlocked" : r.code).toBe("unlocked");
      const now = await site();
      expect(now?.failures).toBe(35);
      expect(Math.abs((now?.age ?? 0) - 40 * 60)).toBeLessThan(60);
      // The same time to the second (it is read and written as milliseconds).
      expect(now?.last?.slice(0, 19)).toBe(before?.last?.slice(0, 19));
    }
    // A wrong try still counts, stamps the site now and makes the next
    // person wait, right password or not.
    const guesser = await member(organizationId, siteId);
    expect(
      await unlockSite(db, await session(guesser, organizationId), {
        siteId,
        password: OTHER_SITE_PASSWORD,
      }),
    ).toMatchObject({ ok: false, code: "wrong_password" });
    const counted = await site();
    expect(counted?.failures).toBe(36);
    expect(counted?.age).toBeLessThan(60);
    const next = await member(organizationId, siteId);
    expect(
      await unlockSite(db, await session(next, organizationId), {
        siteId,
        password: SITE_PASSWORD,
      }),
    ).toMatchObject({ ok: false, code: "throttled" });
  }, 120_000);

  it("keeps a later try's time when an earlier one is given back (S-091)", async () => {
    const site = newSiteId();
    const key = siteThrottleKey(site);
    const person = () => siteThrottleUserKey(site, crypto.randomUUID());
    const rules = { account: SITE_USER_THROTTLE, source: SITE_THROTTLE };
    await db.execute(sql`
      INSERT INTO public.sign_in_throttles (key, failures, last_failure_at)
      VALUES (${key}, 3, clock_timestamp() - interval '10 minutes')`);
    const read = async () => {
      const [row] = await db.rows<{ failures: number; ms: number }>(sql`
        SELECT failures, (extract(epoch FROM last_failure_at) * 1000)::float8 AS ms
        FROM public.sign_in_throttles WHERE key = ${key}`);
      return row;
    };
    const start = await read();
    const first = await takeAttempt(db, person(), key, rules);
    const second = await takeAttempt(db, person(), key, rules);
    if (!first.allowed || !second.allowed) throw new Error("both tries are within the free ones");
    const onSite = (a: typeof first) => {
      const found = a.counted.find((c) => c.key === key);
      if (found === undefined) throw new Error("the site's counter was counted on");
      return found;
    };
    expect(onSite(first).previousAt).toBeCloseTo(start?.ms ?? 0, 2);
    expect(onSite(second).previousAt).toBeCloseTo(onSite(first).stampedAt, 2);
    expect((await read())?.failures).toBe(5);
    // The first try turns out right while the second isn't known yet: its
    // failure comes off, and the second try's time stays.
    await db.transaction((tx) => giveBack(tx, onSite(first)));
    const afterFirst = await read();
    expect(afterFirst?.failures).toBe(4);
    expect(afterFirst?.ms).toBeCloseTo(onSite(second).stampedAt, 2);
    // Given back twice by mistake, a try never moves the time again.
    await db.transaction((tx) => giveBack(tx, onSite(first)));
    expect((await read())?.ms).toBeCloseTo(onSite(second).stampedAt, 2);
    await db.execute(sql`UPDATE public.sign_in_throttles SET failures = 4 WHERE key = ${key}`);
    // The second is right too: the time goes back to the one before it.
    await db.transaction((tx) => giveBack(tx, onSite(second)));
    const afterSecond = await read();
    expect(afterSecond?.failures).toBe(3);
    expect(afterSecond?.ms).toBeCloseTo(onSite(first).stampedAt, 2);
  });

  it("refuses every unlock, uncounted, when the stored hash can't be checked any more (S-091)", async () => {
    const { organizationId, siteId } = await place();
    ok(
      await setSitePassword(db, await session(admin, organizationId), {
        organizationId,
        siteId,
        password: SITE_PASSWORD,
      }),
    );
    // A hash made with settings today's rules don't accept (as after a
    // later release drops them), put in place as the owner.
    await db.execute(sql`
      UPDATE public.site_passwords
      SET password_hash = '$scrypt$ln=10,r=8,p=1$' || repeat('A', 22) || '$' || repeat('A', 43),
          version = version + 1, set_at = clock_timestamp()
      WHERE site_id = ${siteId}::uuid`);
    expect(await readSiteProtection(db, organizationId, siteId)).toEqual({
      protected: true,
      version: 2,
      stored: "unusable",
    });
    const person = await member(organizationId, siteId);
    const token = await session(person, organizationId);
    expect(await unlockSite(db, token, { siteId, password: SITE_PASSWORD })).toEqual({
      ok: false,
      code: "password_unusable",
      message: UNUSABLE_SITE_PASSWORD,
    });
    expect(
      await db.rows(sql`
        SELECT 1 FROM public.sign_in_throttles
        WHERE key IN (${siteThrottleUserKey(siteId, person)}, ${siteThrottleKey(siteId)})`),
    ).toHaveLength(0);
    expect((await eventsOf(siteId)).map((e) => e.kind)).toEqual(["password_set"]);
    expect(await siteUnlocked(db, await sessionId(token), organizationId, siteId)).toBe(false);
    // Setting it again makes it work.
    ok(
      await setSitePassword(db, await session(admin, organizationId), {
        organizationId,
        siteId,
        password: OTHER_SITE_PASSWORD,
      }),
    );
    expect((await readSiteProtection(db, organizationId, siteId))?.stored).toBe("current");
    expect((await unlockSite(db, token, { siteId, password: OTHER_SITE_PASSWORD })).ok).toBe(true);
  }, 120_000);

  it("keeps unlocking with a scrypt hash set before U-004, shows it as outdated, and never re-hashes it in place (D-202)", async () => {
    const { organizationId, siteId } = await place();
    ok(
      await setSitePassword(db, await session(admin, organizationId), {
        organizationId,
        siteId,
        password: SITE_PASSWORD,
      }),
    );
    // The hash a site got before U-004: scrypt at ln=14, r=8, p=5, put in
    // place as the owner, as a version change.
    const { scrypt } = await import("node:crypto");
    const salt = Buffer.alloc(16, 9);
    const key = await new Promise<Buffer>((resolve, reject) => {
      scrypt(
        SITE_PASSWORD,
        salt,
        32,
        { N: 2 ** 14, r: 8, p: 5, maxmem: 64 * 1024 * 1024 },
        (e, k) => {
          if (e) reject(e);
          else resolve(k);
        },
      );
    });
    const b64 = (b: Buffer) => b.toString("base64").replace(/=+$/, "");
    const legacy = `$scrypt$ln=14,r=8,p=5$${b64(salt)}$${b64(key)}`;
    await db.execute(sql`
      UPDATE public.site_passwords
      SET password_hash = ${legacy}, version = version + 1, set_at = clock_timestamp()
      WHERE site_id = ${siteId}::uuid`);
    expect(await readSiteProtection(db, organizationId, siteId)).toEqual({
      protected: true,
      version: 2,
      stored: "outdated",
    });
    const person = await member(organizationId, siteId);
    const token = await session(person, organizationId);
    expect(await unlockSite(db, token, { siteId, password: OTHER_SITE_PASSWORD })).toEqual({
      ok: false,
      code: "wrong_password",
      message: WRONG_SITE_PASSWORD,
    });
    const right = await unlockSite(db, token, { siteId, password: SITE_PASSWORD });
    if (!right.ok) throw new Error(JSON.stringify(right));
    expect(await siteUnlocked(db, right.session.sessionId, organizationId, siteId)).toBe(true);
    // Not re-hashed: the same hash and version, so nobody else's unlock ended.
    expect(
      await db.rows<{ hash: string; version: number }>(sql`
        SELECT password_hash AS hash, version FROM public.site_passwords
        WHERE site_id = ${siteId}::uuid`),
    ).toEqual([{ hash: legacy, version: 2 }]);
    expect((await readSiteProtection(db, organizationId, siteId))?.stored).toBe("outdated");
    // A system manager setting it again makes it Argon2id and current.
    ok(
      await setSitePassword(db, await session(admin, organizationId), {
        organizationId,
        siteId,
        password: SITE_PASSWORD,
      }),
    );
    expect((await readSiteProtection(db, organizationId, siteId))?.stored).toBe("current");
    // The database still refuses what isn't scrypt or Argon2id.
    for (const bad of ["$argon2i$v=19$m=19456,t=2,p=1$x$y", "$pbkdf2$x", "plain"]) {
      await expect(
        db.execute(sql`
          UPDATE public.site_passwords
          SET password_hash = ${bad}, version = version + 1, set_at = clock_timestamp()
          WHERE site_id = ${siteId}::uuid`),
      ).rejects.toMatchObject({ code: "23514" });
    }
  }, 120_000);

  it("lets the cleanup forget old site counters by their own rules", async () => {
    const site = newSiteId();
    const user = crypto.randomUUID();
    await db.execute(sql`
      INSERT INTO public.sign_in_throttles (key, failures, last_failure_at) VALUES
        (${siteThrottleKey(site)}, 3, clock_timestamp() - interval '2 hours'),
        (${siteThrottleUserKey(site, user)}, 3, clock_timestamp() - interval '2 hours')`);
    await deleteExpiredSignInThrottles(db);
    const left = await db.rows<{ key: string }>(sql`
      SELECT key FROM public.sign_in_throttles
      WHERE key IN (${siteThrottleKey(site)}, ${siteThrottleUserKey(site, user)})`);
    // The site's is forgotten after an hour; the person's after 24.
    expect(left.map((r) => r.key)).toEqual([siteThrottleUserKey(site, user)]);
  });
});

describe("the audit trail (T-019d3)", () => {
  it("shows site password events to whole-organization viewers only, never the password", async () => {
    const { organizationId, siteId } = await place();
    ok(
      await setSitePassword(db, await session(admin, organizationId), {
        organizationId,
        siteId,
        password: SITE_PASSWORD,
      }),
    );
    const person = await member(organizationId, siteId);
    const token = await session(person, organizationId);
    await unlockSite(db, token, { siteId, password: OTHER_SITE_PASSWORD });
    const all = await readAuditTrail(
      db,
      organizationId,
      { records: "all", people: "all" },
      { limit: 50 },
    );
    const lines = all.entries.flatMap((e) =>
      e.type === "site_password" ? [[e.kind, e.siteId, e.version]] : [],
    );
    expect(lines).toEqual([
      ["unlock_failed", siteId, 1],
      ["password_set", siteId, 1],
    ]);
    expect(JSON.stringify(all)).not.toContain(SITE_PASSWORD);
    expect(JSON.stringify(all)).not.toContain("$scrypt$");
    // Someone who sees only this site's records: none of it.
    const scoped = await readAuditTrail(
      db,
      organizationId,
      { records: [siteId], people: [siteId] },
      { limit: 50 },
    );
    expect(scoped.entries.some((e) => e.type === "site_password")).toBe(false);
    // Filtered by person.
    const theirs = await readAuditTrail(
      db,
      organizationId,
      { records: "all", people: "all" },
      { limit: 50, actorId: person },
    );
    expect(theirs.entries.filter((e) => e.type === "site_password")).toHaveLength(1);
    // Paging goes past a site password line: its `next` is a cursor the
    // trail accepts (one line a page, to the end).
    const paged: string[] = [];
    let after: string | undefined;
    for (let page = 0; page < 20; page++) {
      const one = await readAuditTrail(
        db,
        organizationId,
        { records: "all", people: "all" },
        { limit: 1, ...(after === undefined ? {} : { after }) },
      );
      paged.push(...one.entries.map((e) => (e.type === "site_password" ? e.kind : e.type)));
      if (one.next === null) break;
      expect(isAuditCursor(one.next)).toBe(true);
      after = one.next;
    }
    expect(paged.filter((k) => k === "unlock_failed" || k === "password_set")).toEqual([
      "unlock_failed",
      "password_set",
    ]);
    expect(paged.length).toBeGreaterThan(2);
  });
});

describe("the database's own guards (0072)", () => {
  it("refuses an unlock under an old version, for another organization or an ended session", async () => {
    const { organizationId, siteId } = await place();
    const adminToken = await session(admin, organizationId);
    ok(await setSitePassword(db, adminToken, { organizationId, siteId, password: SITE_PASSWORD }));
    ok(
      await setSitePassword(db, adminToken, {
        organizationId,
        siteId,
        password: OTHER_SITE_PASSWORD,
      }),
    );
    const person = await member(organizationId, siteId);
    const id = await sessionId(await session(person, organizationId));
    const insert = (version: number, org = organizationId, sid = id) =>
      db.execute(sql`
        INSERT INTO public.session_site_unlocks (session_id, organization_id, site_id, password_version)
        VALUES (${sid}::uuid, ${org}::uuid, ${siteId}::uuid, ${version})`);
    await expect(insert(1)).rejects.toMatchObject({ constraint: "session_site_unlocks_version" });
    const elsewhere = await place();
    const outsider = await member(elsewhere.organizationId, elsewhere.siteId);
    const outsiderSession = await sessionId(await session(outsider, elsewhere.organizationId));
    await expect(insert(2, organizationId, outsiderSession)).rejects.toMatchObject({
      constraint: "session_site_unlocks_session",
    });
    await insert(2);
    await expect(
      db.execute(
        sql`UPDATE public.session_site_unlocks SET password_version = 3 WHERE session_id = ${id}::uuid`,
      ),
    ).rejects.toMatchObject({ constraint: "session_site_unlocks_fixed" });
    // Ending the session takes its unlocks with it.
    await db.execute(sql`DELETE FROM public.sessions WHERE id = ${id}::uuid`);
    expect(
      await db.rows(sql`SELECT 1 FROM public.session_site_unlocks WHERE session_id = ${id}::uuid`),
    ).toEqual([]);
  });

  it("raises the version by exactly one, starts at one, and keeps the change log append-only", async () => {
    const { organizationId, siteId } = await place();
    ok(
      await setSitePassword(db, await session(admin, organizationId), {
        organizationId,
        siteId,
        password: SITE_PASSWORD,
      }),
    );
    await expect(
      db.execute(
        sql`UPDATE public.site_passwords SET version = version + 2, set_at = clock_timestamp() WHERE site_id = ${siteId}::uuid`,
      ),
    ).rejects.toMatchObject({ constraint: "site_passwords_version" });
    await expect(
      db.execute(
        sql`UPDATE public.site_passwords SET password_hash = NULL, set_at = clock_timestamp() WHERE site_id = ${siteId}::uuid`,
      ),
    ).rejects.toMatchObject({ constraint: "site_passwords_version" });
    const other = await secondSite(organizationId);
    await expect(
      db.execute(sql`
        INSERT INTO public.site_passwords (organization_id, site_id, password_hash, version, set_by)
        VALUES (${organizationId}::uuid, ${other}::uuid, '$scrypt$x', 2, ${admin}::uuid)`),
    ).rejects.toMatchObject({ constraint: "site_passwords_version" });
    await expect(
      db.execute(
        sql`UPDATE public.site_password_events SET kind = 'unlocked' WHERE site_id = ${siteId}::uuid`,
      ),
    ).rejects.toMatchObject({ constraint: "site_password_events_append_only" });
    await expect(
      db.execute(sql`DELETE FROM public.site_password_events WHERE site_id = ${siteId}::uuid`),
    ).rejects.toMatchObject({ constraint: "site_password_events_append_only" });
    const triggers = await db.rows<{ enabled: string }>(sql`
      SELECT t.tgenabled::text AS enabled FROM pg_trigger t JOIN pg_class c ON c.oid = t.tgrelid
      WHERE NOT t.tgisinternal
        AND c.relname IN ('site_passwords', 'session_site_unlocks', 'site_password_events')`);
    expect(triggers).toHaveLength(6);
    expect(triggers.every((t) => t.enabled === "A")).toBe(true);
  });

  it("work with the writer's grants alone: set, unlock, change, remove", async () => {
    const role = `oculus_test_t019d1_${String(unique())}_${String(process.pid)}`;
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
    let writer: Database | undefined;
    try {
      await db.transaction((q) => grantWriterRole(q, role));
      const url = new URL(testDb.url);
      url.username = role;
      writer = openDatabase(url.toString(), { max: 3 });
      expect(await checkWriterConnection(writer)).toEqual([]);
      const { organizationId, siteId } = await place();
      const adminToken = await session(admin, organizationId);
      const input = { organizationId, siteId, password: SITE_PASSWORD };
      expect(await setSitePassword(writer, adminToken, input)).toEqual({
        ok: true,
        value: { version: 1 },
      });
      const person = await member(organizationId, siteId);
      const token = await session(person, organizationId);
      expect((await unlockSite(writer, token, { siteId, password: OTHER_SITE_PASSWORD })).ok).toBe(
        false,
      );
      const opened = await unlockSite(writer, token, { siteId, password: SITE_PASSWORD });
      if (!opened.ok) throw new Error(JSON.stringify(opened));
      expect(await siteUnlocked(writer, opened.session.sessionId, organizationId, siteId)).toBe(
        true,
      );
      ok(await setSitePassword(writer, adminToken, { ...input, password: OTHER_SITE_PASSWORD }));
      ok(await removeSitePassword(writer, adminToken, { organizationId, siteId }));
      // Nothing beyond: the writer can't delete a password row or an event.
      await expect(
        writer.execute(sql`DELETE FROM public.site_passwords WHERE site_id = ${siteId}::uuid`),
      ).rejects.toMatchObject({ code: "42501" });
      await expect(
        writer.execute(
          sql`DELETE FROM public.site_password_events WHERE site_id = ${siteId}::uuid`,
        ),
      ).rejects.toMatchObject({ code: "42501" });
    } finally {
      await writer?.close();
      // Dropped once the database holding its grants is gone (afterAll).
      dropRoles.push(async () => {
        const s = openDatabase(testServerUrl(), { max: 1 });
        try {
          await s.transaction((q) => run("DROP ROLE IF EXISTS %I", q));
        } finally {
          await s.close();
        }
      });
    }
  });

  it("gives the writer exactly these grants", () => {
    for (const [table, privileges] of Object.entries(SITE_PASSWORD_TABLE_PRIVILEGES)) {
      expect(WRITER_PRIVILEGES[table]).toEqual(privileges);
    }
    expect(SITE_PASSWORD_TABLE_PRIVILEGES).toEqual({
      site_passwords: ["INSERT", "UPDATE"],
      session_site_unlocks: ["INSERT", "DELETE"],
      site_password_events: ["INSERT"],
    });
  });
});
