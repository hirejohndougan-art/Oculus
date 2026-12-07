// More than one system manager (T-150a, D-301, migration 0321), over HTTP
// and against the database directly: only a system manager with a recent
// sign-in makes another, with a confirmation, in the change log; the
// person's sessions end; and the database refuses every other way in, for
// any writer and in replica mode: setting the flag by hand, a grant by
// someone who isn't a system manager or hasn't signed in again, a new
// account made one at birth, a system manager made an ordinary account, a
// change to the grants. The last active system manager still can't be
// disabled. Every person and address is invented (example.org).
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { csrfTokenFor, newRecordId, type UserId } from "@oculus/core";
import { resolveSession, setAccountDisabled, sql, type Queryable } from "@oculus/db";
import type { FastifyInstance } from "fastify";
import { OCULUS_COOKIES } from "./cookies.js";
import { buildServer } from "./server.js";
import { CSRF_HEADER, staffApiRoutes } from "./staff-api.js";
import {
  fullSession,
  makeWorld,
  spareRecoveryCode,
  staleReauth,
  type World,
} from "./staff-api.fixtures.js";
import { grant } from "../../service/src/people.fixtures.js";
import { testKeyring } from "../../db/src/second-factor.fixtures.js";
import { SAME_ORIGIN, TEST_ENV } from "./test-server.fixtures.js";

let w: World;
let app: FastifyInstance;
const tokens: Record<string, string> = {};
const sessionIds: Record<string, string> = {};
let deputy: UserId;
let third: UserId;

beforeAll(async () => {
  w = await makeWorld();
  app = await buildServer({
    env: TEST_ENV,
    routes: staffApiRoutes({
      db: w.db,
      service: w.service,
      log: () => undefined,
      people: {
        keys: testKeyring(),
        deliverInvitation: () => Promise.resolve(),
        deliverEnrolment: () => Promise.resolve(),
        deliverReset: () => Promise.resolve(),
      },
    }),
  });
  deputy = await w.member(w.a, "Deputy");
  third = await w.member(w.a, "Third");
  await grant(w.service, w.root, w.a, { userId: deputy, role: "cataloger", siteId: w.a1 });
  const make = async (name: string, user: UserId, org = w.a) => {
    const s = await fullSession(w.db, user, org);
    tokens[name] = s.token;
    sessionIds[name] = s.sessionId;
  };
  await make("root", w.root);
  await make("manager", w.manager);
  await make("deputy", deputy);
  await make("stale", w.root);
  await staleReauth(w.db, sessionIds.stale ?? "", 3600);
}, 180_000);

afterAll(async () => {
  await app.close();
  await w.db.close();
  await w.testDb.drop();
});

async function post(path: string, as: string, body: unknown) {
  const token = tokens[as] ?? "";
  const res = await app.inject({
    method: "POST",
    url: path,
    headers: {
      origin: SAME_ORIGIN.origin,
      cookie: `${OCULUS_COOKIES.session}=${token}`,
      [CSRF_HEADER]: csrfTokenFor(token) ?? "",
      "content-type": "application/json",
    },
    payload: JSON.stringify(body),
  });
  return { status: res.statusCode, body: res.body };
}

async function isSystemAdmin(user: UserId): Promise<boolean> {
  const [row] = await w.db.rows<{ s: boolean }>(
    sql`SELECT system_admin AS s FROM public.users WHERE id = ${user}::uuid`,
  );
  return row?.s === true;
}

/** Runs a statement as the owner, then in replica mode, expecting both refused with `constraint`. */
async function refusedEverywhere(statement: ReturnType<typeof sql>, constraint: string) {
  await expect(w.db.transaction((q) => q.execute(statement))).rejects.toMatchObject({
    constraint,
  });
  await expect(
    w.db.transaction(async (q: Queryable) => {
      await q.execute(sql`SET LOCAL session_replication_role = replica`);
      await q.execute(statement);
    }),
  ).rejects.toMatchObject({ constraint });
}

describe("POST /api/people/:id/system-manager (T-150a)", () => {
  it("refuses anyone but a system manager, a missing confirmation or code, and a stale sign-in", async () => {
    const path = `/api/people/${deputy}/system-manager`;
    const code = () => spareRecoveryCode(w.root);
    const manager = await post(path, "manager", { confirm: true, recoveryCode: "x" });
    expect(manager.status, manager.body).toBe(403);
    expect((await post(path, "deputy", { confirm: true, recoveryCode: "x" })).status).toBe(403);
    expect([400, 422]).toContain((await post(path, "root", { recoveryCode: code() })).status);
    expect([400, 422]).toContain(
      (await post(path, "root", { confirm: "yes", recoveryCode: code() })).status,
    );
    expect((await post(path, "root", { confirm: true, more: 1 })).status).toBeGreaterThanOrEqual(
      400,
    );
    expect([400, 422]).toContain((await post(path, "root", { confirm: true })).status);
    expect(
      (await post(path, "root", { confirm: true, code: "000000" })).status,
    ).toBeGreaterThanOrEqual(400);
    const stale = await post(path, "stale", { confirm: true, recoveryCode: code() });
    expect(stale.status).toBe(403);
    expect(stale.body).toContain("reauthentication_required");
    expect(await isSystemAdmin(deputy)).toBe(false);
  });

  it("makes a member a system manager, logs it and ends their sessions", async () => {
    const before = await resolveSession(w.db, tokens.deputy ?? "", { activity: false });
    expect(before.ok).toBe(true);
    const made = await post(`/api/people/${deputy}/system-manager`, "root", {
      confirm: true,
      recoveryCode: spareRecoveryCode(w.root),
    });
    expect(made.status).toBe(200);
    expect(await isSystemAdmin(deputy)).toBe(true);
    const after = await resolveSession(w.db, tokens.deputy ?? "", { activity: false });
    expect(after.ok).toBe(false);
    const events = await w.db.rows<{ kind: string; actor: string }>(sql`
      SELECT kind, actor_id::text AS actor FROM public.people_events
      WHERE subject_id = ${deputy}::uuid AND kind = 'system_manager_made'`);
    expect(events).toEqual([{ kind: "system_manager_made", actor: w.root }]);
    const grants = await w.db.rows<{ by: string }>(sql`
      SELECT granted_by::text AS by FROM public.system_manager_grants
      WHERE user_id = ${deputy}::uuid`);
    expect(grants).toEqual([{ by: w.root }]);
    // Again: already one.
    expect(
      (
        await post(`/api/people/${deputy}/system-manager`, "root", {
          confirm: true,
          recoveryCode: spareRecoveryCode(w.root),
        })
      ).status,
    ).toBe(409);
  });

  it("lets either system manager be disabled while two are active, never the last", async () => {
    const two = await w.db.transaction((q) => setAccountDisabled(q, deputy, true));
    expect(two.ok).toBe(true);
    const last = await w.db.transaction((q) => setAccountDisabled(q, w.root, true));
    expect(last.ok).toBe(false);
    if (!last.ok) expect(last.issues[0]?.code).toBe("last_system_manager");
    const back = await w.db.transaction((q) => setAccountDisabled(q, deputy, false));
    expect(back.ok).toBe(true);
  });
});

describe("the database's guards on system managers (0321)", () => {
  it("refuses the flag set by hand, without a grant, for every writer", async () => {
    await refusedEverywhere(
      sql`UPDATE public.users SET system_admin = true WHERE id = ${third}::uuid`,
      "users_system_admin_made",
    );
    expect(await isSystemAdmin(third)).toBe(false);
  });

  it("refuses a grant by someone who isn't a system manager, or for themselves", async () => {
    const manager = w.manager;
    await refusedEverywhere(
      sql`INSERT INTO public.system_manager_grants (id, user_id, granted_by)
          VALUES (${newRecordId()}::uuid, ${third}::uuid, ${manager}::uuid)`,
      "system_manager_grants_by",
    );
    await expect(
      w.db.execute(sql`INSERT INTO public.system_manager_grants (id, user_id, granted_by)
          VALUES (${newRecordId()}::uuid, ${w.root}::uuid, ${w.root}::uuid)`),
    ).rejects.toThrow();
  });

  it("refuses a grant by a system manager who just signed in but passed no second step for it", async () => {
    // A fresh sign-in (its password just given) alone is not enough: the review's attack.
    const s = await fullSession(w.db, w.root, w.a);
    tokens.root = s.token;
    sessionIds.root = s.sessionId;
    await refusedEverywhere(
      sql`INSERT INTO public.system_manager_grants (id, user_id, granted_by)
          VALUES (${newRecordId()}::uuid, ${third}::uuid, ${w.root}::uuid)`,
      "system_manager_grants_by",
    );
    expect(await isSystemAdmin(third)).toBe(false);
  });

  it("refuses a grant for a disabled account or one already a system manager", async () => {
    await refusedEverywhere(
      sql`INSERT INTO public.system_manager_grants (id, user_id, granted_by)
          VALUES (${newRecordId()}::uuid, ${deputy}::uuid, ${w.root}::uuid)`,
      "system_manager_grants_subject",
    );
  });

  it("never turns a system manager back into an ordinary account here", async () => {
    await refusedEverywhere(
      sql`UPDATE public.users SET system_admin = false WHERE id = ${deputy}::uuid`,
      "users_system_admin_kept",
    );
  });

  it("refuses a new account made a system manager at birth", async () => {
    await refusedEverywhere(
      sql`INSERT INTO public.users (id, email, display_name, password_hash, system_admin, bootstrap)
          SELECT ${newRecordId()}::uuid, 'born@example.org', 'Invented Born', password_hash, true, false
          FROM public.users WHERE id = ${w.root}::uuid`,
      "users_system_admin_made",
    );
  });

  it("never changes or empties the grants", async () => {
    for (const statement of [
      sql`UPDATE public.system_manager_grants SET granted_by = ${w.manager}::uuid`,
      sql`DELETE FROM public.system_manager_grants`,
      sql`TRUNCATE public.system_manager_grants`,
    ]) {
      await refusedEverywhere(statement, "system_manager_grants_append_only");
    }
  });

  it("has every 0321 trigger enabled ALWAYS", async () => {
    const rows = await w.db.rows<{ name: string; enabled: string }>(sql`
      SELECT tgname AS name, tgenabled AS enabled FROM pg_catalog.pg_trigger
      WHERE tgname IN ('system_manager_grants_check_new', 'system_manager_grants_append_only',
                       'system_manager_grants_no_truncate', 'users_system_admin_change',
                       'users_system_admin_at_birth', 'zzzz_users_keep_identity')
      ORDER BY tgname`);
    expect(rows).toHaveLength(6);
    for (const r of rows) expect(r.enabled).toBe("A");
  });
});
