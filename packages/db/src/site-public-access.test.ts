// A site's public access and visitors' unlocks (T-080f2, D-152, migration
// 0152) on one migrated database: the setting and its log; `password` with
// no password set is closed; a visitor's try is counted before the password
// is checked, by address and by site, apart from staff's counters; the
// right password gives a token that unlocks only that site, only under the
// current password, only while the site is `password`, for 7 days; the
// cleanup and the database's own guards. Every name and password is
// invented.
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import {
  MAX_CONCURRENT_HASHES,
  MAX_QUEUED_HASHES,
  VISITOR_UNLOCK_SECONDS,
  hashPassword,
  hashVisitorToken,
  newOrganizationId,
  newSiteId,
  newVisitorToken,
  siteThrottleKey,
  siteThrottlePublicKey,
  visitorThrottleKey,
  type OrganizationId,
  type SiteId,
  type UserId,
  type Validated,
} from "@oculus/core";
import { createFirstSystemAdmin, deleteExpiredSignInThrottles } from "./accounts.js";
import { insertOrganization } from "./catalog.js";
import { openDatabase, type Database } from "./client.js";
import { migrate } from "./migrate.js";
import { insertSite } from "./permissions.js";
import { WRITER_PRIVILEGES } from "./roles.js";
import { runCleanup } from "./sessions.js";
import {
  SITE_PUBLIC_ACCESS_TABLE_PRIVILEGES,
  readPublicAccess,
  unlockSiteForVisitor,
  visitorUnlocked,
  writePublicAccess,
} from "./site-public-access.js";
import { sql } from "./sql.js";
import { freshDatabase, type TestDatabase } from "./test-database.fixtures.js";

const SITE_PASSWORD = "harbor kettle orchard 1909";

let testDb: TestDatabase;
let db: Database;
let admin: UserId;

beforeAll(async () => {
  testDb = await freshDatabase();
  await migrate({ connectionString: testDb.url });
  db = openDatabase(testDb.url, { max: 6 });
  const made = await createFirstSystemAdmin(db, {
    email: "public.admin@example.org",
    displayName: "Public Admin",
    password: "a first admin passphrase, invented",
  });
  admin = ok(made).userId;
}, 120_000);

afterAll(async () => {
  await db.close();
  await testDb.drop();
});

function ok<T>(result: Validated<T>): T {
  if (!result.ok) throw new Error(JSON.stringify(result.issues));
  return result.value;
}

let counter = 0;
function next(): number {
  counter += 1;
  return counter;
}
/** A visitor address of its own (a private range, RFC 1918). */
function address(): string {
  return `10.92.${String(Math.floor(next() / 250))}.${String(1 + (counter % 250))}`;
}

async function place(): Promise<{ organizationId: OrganizationId; siteId: SiteId }> {
  const organizationId = newOrganizationId();
  ok(
    await insertOrganization(db, {
      id: organizationId,
      name: `Invented Society ${String(next())}`,
    }),
  );
  const siteId = newSiteId();
  ok(
    await insertSite(db, {
      id: siteId,
      organizationId,
      name: `Invented Archive ${String(next())}`,
    }),
  );
  return { organizationId, siteId };
}

/** Gives the site a password (as D-128's setSitePassword stores it). */
async function givePassword(
  organizationId: OrganizationId,
  siteId: SiteId,
  password = SITE_PASSWORD,
) {
  const hash = await hashPassword(password);
  await db.execute(sql`
    INSERT INTO public.site_passwords (organization_id, site_id, password_hash, version, set_by)
    VALUES (${organizationId}::uuid, ${siteId}::uuid, ${hash}, 1, ${admin}::uuid)
    ON CONFLICT (organization_id, site_id) DO UPDATE
      SET password_hash = EXCLUDED.password_hash, version = public.site_passwords.version + 1,
          set_at = clock_timestamp()`);
}

async function setAccess(
  where: { organizationId: OrganizationId; siteId: SiteId },
  access: "open" | "password" | "restricted",
): Promise<number> {
  const now = await readPublicAccess(db, where.organizationId, where.siteId);
  return ok(
    await db.transaction((tx) =>
      writePublicAccess(tx, where.organizationId, where.siteId, access, now?.version ?? 0, admin),
    ),
  ).version;
}

describe("the public access setting", () => {
  it("is open until set, logs every change, and is closed when password has no password", async () => {
    const where = await place();
    expect(await readPublicAccess(db, where.organizationId, where.siteId)).toEqual({
      access: "open",
      version: 0,
      passwordSet: false,
      effective: "open",
    });
    expect(await setAccess(where, "password")).toBe(1);
    expect(await readPublicAccess(db, where.organizationId, where.siteId)).toEqual({
      access: "password",
      version: 1,
      passwordSet: false,
      effective: "restricted",
    });
    await givePassword(where.organizationId, where.siteId);
    expect((await readPublicAccess(db, where.organizationId, where.siteId))?.effective).toBe(
      "password",
    );
    expect(await setAccess(where, "restricted")).toBe(2);
    // A stale version is a conflict.
    const stale = await db.transaction((tx) =>
      writePublicAccess(tx, where.organizationId, where.siteId, "open", 1, admin),
    );
    expect(stale.ok ? "" : stale.issues[0]?.code).toBe("version_conflict");
    const log = await db.rows<{ access: string; version: number }>(sql`
      SELECT access, version FROM public.site_public_access_events
      WHERE site_id = ${where.siteId}::uuid ORDER BY version`);
    expect(log).toEqual([
      { access: "password", version: 1 },
      { access: "restricted", version: 2 },
    ]);
    // Another organization's ID with this site: no such site.
    expect(await readPublicAccess(db, newOrganizationId(), where.siteId)).toBeUndefined();
  });
});

describe("a visitor unlocking a site", () => {
  it("unlocks a password site with the right password, for that site only", async () => {
    const where = await place();
    const other = await place();
    await givePassword(where.organizationId, where.siteId);
    await givePassword(other.organizationId, other.siteId);
    await setAccess(where, "password");
    await setAccess(other, "password");
    const from = address();
    const wrong = await unlockSiteForVisitor(db, {
      ...where,
      password: "copper meadow",
      address: from,
    });
    expect(wrong).toEqual({ ok: false, code: "wrong_password" });
    const right = await unlockSiteForVisitor(db, {
      ...where,
      password: SITE_PASSWORD,
      address: from,
    });
    if (!right.ok) throw new Error(JSON.stringify(right));
    expect(right.token).toMatch(/^[A-Za-z0-9_-]{43}$/);
    expect(Date.parse(right.expiresAt) - Date.now()).toBeGreaterThan(6.9 * 24 * 3600 * 1000);
    expect(await visitorUnlocked(db, where.organizationId, where.siteId, right.token)).toBe(true);
    // Not another site, not another token, not a malformed one.
    expect(await visitorUnlocked(db, other.organizationId, other.siteId, right.token)).toBe(false);
    expect(await visitorUnlocked(db, where.organizationId, where.siteId, newVisitorToken())).toBe(
      false,
    );
    expect(await visitorUnlocked(db, where.organizationId, where.siteId, "x")).toBe(false);
    // Only the hash is stored.
    const [row] = await db.rows<{ hash: Uint8Array }>(sql`
      SELECT token_hash AS hash FROM public.site_visitor_unlocks WHERE site_id = ${where.siteId}::uuid`);
    expect(Buffer.from(row?.hash ?? []).equals(Buffer.from(hashVisitorToken(right.token)))).toBe(
      true,
    );
    // The visitor's counter starts again after the right password.
    expect(
      await db.rows(
        sql`SELECT 1 FROM public.sign_in_throttles WHERE key = ${visitorThrottleKey(from)}`,
      ),
    ).toEqual([]);
  });

  it("ends when the password changes, when the setting leaves password, or after 7 days", async () => {
    const where = await place();
    await givePassword(where.organizationId, where.siteId);
    await setAccess(where, "password");
    const unlock = async () => {
      const r = await unlockSiteForVisitor(db, {
        ...where,
        password: SITE_PASSWORD,
        address: address(),
      });
      if (!r.ok) throw new Error(JSON.stringify(r));
      return r.token;
    };
    const first = await unlock();
    await givePassword(where.organizationId, where.siteId, "a new invented passphrase 2026");
    expect(await visitorUnlocked(db, where.organizationId, where.siteId, first)).toBe(false);
    // The old password no longer opens it; the new one does.
    expect(
      (await unlockSiteForVisitor(db, { ...where, password: SITE_PASSWORD, address: address() }))
        .ok,
    ).toBe(false);
    const second = await unlockSiteForVisitor(db, {
      ...where,
      password: "a new invented passphrase 2026",
      address: address(),
    });
    if (!second.ok) throw new Error(JSON.stringify(second));
    await setAccess(where, "open");
    expect(await visitorUnlocked(db, where.organizationId, where.siteId, second.token)).toBe(false);
    expect(
      await db.rows(
        sql`SELECT 1 FROM public.site_visitor_unlocks WHERE site_id = ${where.siteId}::uuid`,
      ),
    ).toEqual([]);
    // Back to password: a new unlock, then aged past its end.
    await setAccess(where, "password");
    const third = await unlockSiteForVisitor(db, {
      ...where,
      password: "a new invented passphrase 2026",
      address: address(),
    });
    if (!third.ok) throw new Error(JSON.stringify(third));
    await db.transaction(async (q) => {
      await q.execute(
        sql`ALTER TABLE public.site_visitor_unlocks DISABLE TRIGGER site_visitor_unlocks_fixed`,
      );
      await q.execute(sql`
        UPDATE public.site_visitor_unlocks
        SET created_at = created_at - interval '8 days', expires_at = expires_at - interval '8 days'
        WHERE token_hash = ${hashVisitorToken(third.token)}`);
      await q.execute(
        sql`ALTER TABLE public.site_visitor_unlocks ENABLE ALWAYS TRIGGER site_visitor_unlocks_fixed`,
      );
    });
    expect(await visitorUnlocked(db, where.organizationId, where.siteId, third.token)).toBe(false);
    // The cleanup deletes ended unlocks (aged, and the first one's old version).
    const before = await db.rows(sql`SELECT 1 FROM public.site_visitor_unlocks`);
    const cleaned = await runCleanup(db);
    expect(cleaned.visitorUnlocks).toBeGreaterThanOrEqual(1);
    expect((await db.rows(sql`SELECT 1 FROM public.site_visitor_unlocks`)).length).toBeLessThan(
      before.length,
    );
  });

  it("counts nothing on an open or a closed site, and says which", async () => {
    const open = await place();
    expect(
      await unlockSiteForVisitor(db, { ...open, password: SITE_PASSWORD, address: address() }),
    ).toEqual({ ok: false, code: "not_locked" });
    const closed = await place();
    await setAccess(closed, "restricted");
    expect(
      await unlockSiteForVisitor(db, { ...closed, password: SITE_PASSWORD, address: address() }),
    ).toEqual({ ok: false, code: "restricted" });
    // password with no password set: closed too.
    const unset = await place();
    await setAccess(unset, "password");
    expect(
      await unlockSiteForVisitor(db, { ...unset, password: SITE_PASSWORD, address: address() }),
    ).toEqual({ ok: false, code: "restricted" });
    expect(
      await unlockSiteForVisitor(db, {
        organizationId: open.organizationId,
        siteId: newSiteId(),
        password: SITE_PASSWORD,
        address: address(),
      }),
    ).toEqual({ ok: false, code: "unknown_site" });
    expect(await unlockSiteForVisitor(db, { ...open, password: 12, address: address() })).toEqual({
      ok: false,
      code: "invalid_request",
    });
    for (const s of [open, closed, unset]) {
      expect(
        await db.rows(sql`
          SELECT 1 FROM public.sign_in_throttles WHERE key = ${siteThrottlePublicKey(s.siteId)}`),
      ).toEqual([]);
    }
  });

  it("unlocks every time: the unlock's end is exactly seven days from its start", async () => {
    // The end was once worked out from a second reading of the clock, a
    // moment after the row's start, and the table's check refused it now
    // and then (found by the merge train's gate).
    const where = await place();
    await givePassword(where.organizationId, where.siteId);
    await setAccess(where, "password");
    for (let i = 0; i < 25; i++) {
      const unlocked = await unlockSiteForVisitor(db, {
        ...where,
        password: SITE_PASSWORD,
        address: address(),
      });
      expect(unlocked.ok).toBe(true);
    }
    expect(
      await db.rows(sql`
        SELECT 1 FROM public.site_visitor_unlocks
        WHERE site_id = ${where.siteId}::uuid
          AND expires_at <> created_at + make_interval(secs => ${VISITOR_UNLOCK_SECONDS})`),
    ).toEqual([]);
  });

  it("doesn't count a right password as a try on the site, nor start its wait again", async () => {
    const where = await place();
    await givePassword(where.organizationId, where.siteId);
    await setAccess(where, "password");
    const key = siteThrottlePublicKey(where.siteId);
    // Forty wrong tries by strangers, the last ten minutes ago.
    await db.execute(sql`
      INSERT INTO public.sign_in_throttles (key, failures, last_failure_at)
      VALUES (${key}, 40, clock_timestamp() - interval '10 minutes')`);
    for (let i = 0; i < 2; i++) {
      expect(
        await unlockSiteForVisitor(db, { ...where, password: SITE_PASSWORD, address: address() }),
      ).toMatchObject({ ok: true });
    }
    const [counter] = await db.rows<{ failures: number; age: number }>(sql`
      SELECT failures, extract(epoch FROM clock_timestamp() - last_failure_at)::float8 AS age
      FROM public.sign_in_throttles WHERE key = ${key}`);
    expect(counter?.failures).toBe(40);
    expect(counter?.age).toBeGreaterThan(590);
  });

  it("gives a try back that couldn't be checked, or whose password changed meanwhile", async () => {
    const where = await place();
    await givePassword(where.organizationId, where.siteId);
    await setAccess(where, "password");
    const from = address();
    const keys = [siteThrottlePublicKey(where.siteId), visitorThrottleKey(from)];
    /** The database, doing `then` once the try has been counted. */
    const afterCounting = (then: () => Promise<void>): Database => {
      let counted = false;
      return {
        rows: (query) => db.rows(query),
        execute: (query) => db.execute(query),
        close: () => db.close(),
        transaction: async (work) => {
          const result = await db.transaction(work);
          if (!counted) {
            counted = true;
            await then();
          }
          return result;
        },
      };
    };
    const nothingCounted = async () => {
      expect(
        await db.rows(sql`
          SELECT failures, last_failure_at AS last FROM public.sign_in_throttles
          WHERE key = ANY (${keys}::text[]) ORDER BY key`),
      ).toEqual([
        { failures: 0, last: null },
        { failures: 0, last: null },
      ]);
    };

    let flood: Promise<string>[] = [];
    const full = afterCounting(() => {
      flood = Array.from({ length: MAX_CONCURRENT_HASHES + MAX_QUEUED_HASHES }, () =>
        hashPassword("filling the queue for a test"),
      );
      return Promise.resolve();
    });
    const asked = { ...where, password: SITE_PASSWORD, address: from };
    expect(await unlockSiteForVisitor(full, asked)).toEqual({ ok: false, code: "busy" });
    await Promise.all(flood);
    await nothingCounted();

    const changing = afterCounting(() =>
      givePassword(where.organizationId, where.siteId, "a new invented passphrase 2026"),
    );
    expect(await unlockSiteForVisitor(changing, asked)).toEqual({
      ok: false,
      code: "password_changed",
    });
    await nothingCounted();
  }, 120_000);

  it("remembers an address's wrong tries for a day, and the site's for an hour", async () => {
    const where = await place();
    const visitor = visitorThrottleKey(address());
    const old = visitorThrottleKey(address());
    const site = siteThrottlePublicKey(where.siteId);
    await db.execute(sql`
      INSERT INTO public.sign_in_throttles (key, failures, last_failure_at) VALUES
        (${visitor}, 9, clock_timestamp() - interval '2 hours'),
        (${old}, 9, clock_timestamp() - interval '25 hours'),
        (${site}, 9, clock_timestamp() - interval '2 hours')`);
    await deleteExpiredSignInThrottles(db);
    const left = await db.rows<{ key: string }>(sql`
      SELECT key FROM public.sign_in_throttles WHERE key = ANY (${[visitor, old, site]}::text[])`);
    expect(left.map((r) => r.key)).toEqual([visitor]);
  });

  it("makes an address wait after five wrong tries, without touching staff's counter", async () => {
    const where = await place();
    await givePassword(where.organizationId, where.siteId);
    await setAccess(where, "password");
    const from = address();
    for (let i = 0; i < 5; i++) {
      expect(
        (
          await unlockSiteForVisitor(db, {
            ...where,
            password: `wrong ${String(i)}`,
            address: from,
          })
        ).ok,
      ).toBe(false);
    }
    const waiting = await unlockSiteForVisitor(db, {
      ...where,
      password: SITE_PASSWORD,
      address: from,
    });
    expect(waiting).toMatchObject({ ok: false, code: "throttled" });
    expect("retryAfterSeconds" in waiting && waiting.retryAfterSeconds > 0).toBe(true);
    // Another address still gets in; staff's site counter is untouched.
    expect(
      (await unlockSiteForVisitor(db, { ...where, password: SITE_PASSWORD, address: address() }))
        .ok,
    ).toBe(true);
    expect(
      await db.rows(
        sql`SELECT 1 FROM public.sign_in_throttles WHERE key = ${siteThrottleKey(where.siteId)}`,
      ),
    ).toEqual([]);
    const [site] = await db.rows<{ failures: number }>(sql`
      SELECT failures FROM public.sign_in_throttles WHERE key = ${siteThrottlePublicKey(where.siteId)}`);
    expect(site?.failures).toBe(5);
  });
});

describe("the database's own guards (0152)", () => {
  it("refuses an unlock of a site that isn't password, or under an old version", async () => {
    const where = await place();
    await givePassword(where.organizationId, where.siteId);
    await givePassword(where.organizationId, where.siteId, "a second invented passphrase");
    const insert = (version: number) =>
      db.execute(sql`
        INSERT INTO public.site_visitor_unlocks
          (token_hash, organization_id, site_id, password_version, expires_at)
        VALUES (${hashVisitorToken(newVisitorToken())}, ${where.organizationId}::uuid,
                ${where.siteId}::uuid, ${version}, clock_timestamp() + interval '1 day')`);
    await expect(insert(2)).rejects.toMatchObject({ constraint: "site_visitor_unlocks_access" });
    await setAccess(where, "password");
    await expect(insert(1)).rejects.toMatchObject({ constraint: "site_visitor_unlocks_version" });
    await insert(2);
    await expect(
      db.execute(sql`
        INSERT INTO public.site_visitor_unlocks
          (token_hash, organization_id, site_id, password_version, expires_at)
        VALUES (${hashVisitorToken(newVisitorToken())}, ${where.organizationId}::uuid,
                ${where.siteId}::uuid, 2, clock_timestamp() + interval '30 days')`),
    ).rejects.toMatchObject({ code: "23514" });
    await expect(
      db.execute(sql`UPDATE public.site_public_access SET version = version + 2, changed_at = clock_timestamp()
                     WHERE site_id = ${where.siteId}::uuid`),
    ).rejects.toMatchObject({ constraint: "site_public_access_version" });
    await expect(
      db.execute(
        sql`DELETE FROM public.site_public_access_events WHERE site_id = ${where.siteId}::uuid`,
      ),
    ).rejects.toMatchObject({ constraint: "site_public_access_events_append_only" });
    const triggers = await db.rows<{ enabled: string }>(sql`
      SELECT t.tgenabled::text AS enabled FROM pg_trigger t JOIN pg_class c ON c.oid = t.tgrelid
      WHERE NOT t.tgisinternal
        AND c.relname IN ('site_public_access', 'site_public_access_events', 'site_visitor_unlocks')`);
    expect(triggers).toHaveLength(6);
    expect(triggers.every((t) => t.enabled === "A")).toBe(true);
  });

  it("gives the writer exactly these grants", () => {
    for (const [table, privileges] of Object.entries(SITE_PUBLIC_ACCESS_TABLE_PRIVILEGES)) {
      expect(WRITER_PRIVILEGES[table]).toEqual(privileges);
    }
  });
});
