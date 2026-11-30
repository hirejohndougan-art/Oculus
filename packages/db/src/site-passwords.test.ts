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
    });
    const [row] = await db.rows<{ hash: string }>(sql`
      SELECT password_hash AS hash FROM public.site_passwords WHERE site_id = ${siteId}::uuid`);
    expect(row?.hash).toMatch(/^\$scrypt\$ln=14,r=8,p=5\$/);
    expect(row?.hash).not.toContain(SITE_PASSWORD);
    // Never on the site row, and never in the change log.
    const logged = await db.rows<{ row: string }>(sql`
      SELECT to_jsonb(e)::text AS row FROM public.definition_events e
      UNION ALL SELECT to_jsonb(e)::text FROM public.site_password_events e`);
    expect(logged.some((r) => r.row.includes("$scrypt$"))).toBe(false);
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
    const counters = await db.rows<{ failures: number }>(sql`
      SELECT failures FROM public.sign_in_throttles
      WHERE key IN (${siteThrottleUserKey(siteId, person)}, ${siteThrottleKey(siteId)})`);
    expect(counters.map((c) => c.failures)).toEqual([0, 0]);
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
  });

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
