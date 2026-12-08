// Making a system manager needs a second one while there are two (S-290,
// D-388, migration 0428): the only system manager makes a second alone;
// after that one asks and a different one, of a week's standing, confirms by
// making them one with their own code; the one who asked can't confirm, a
// request can be cancelled, and every active system manager is told when one
// is made or asked to be made or removed. The database refuses a grant
// without a confirmed request while another system manager exists, for any
// writer and in replica mode. Every person and address is invented
// (example.org).
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { csrfTokenFor, newRecordId, type UserId } from "@oculus/core";
import { sql, type Queryable } from "@oculus/db";
import type { FastifyInstance } from "fastify";
import { OCULUS_COOKIES } from "./cookies.js";
import type { SystemManagerNotice } from "./people-api.js";
import { buildServer } from "./server.js";
import { CSRF_HEADER, staffApiRoutes } from "./staff-api.js";
import { fullSession, makeWorld, spareRecoveryCode, type World } from "./staff-api.fixtures.js";
import { testKeyring } from "../../db/src/second-factor.fixtures.js";
import { SAME_ORIGIN, TEST_ENV } from "./test-server.fixtures.js";

let w: World;
let app: FastifyInstance;
const tokens: Record<string, string> = {};
const sessionIds: Record<string, string> = {};
const notices: SystemManagerNotice[] = [];
let deputy: UserId;
let third: UserId;
let fourth: UserId;

async function signIn(name: string, user: UserId): Promise<void> {
  const s = await fullSession(w.db, user, w.a);
  tokens[name] = s.token;
  sessionIds[name] = s.sessionId;
}

async function send(method: "GET" | "POST", path: string, as: string, body?: unknown) {
  const token = tokens[as] ?? "";
  const res = await app.inject({
    method,
    url: path,
    headers: {
      origin: SAME_ORIGIN.origin,
      cookie: `${OCULUS_COOKIES.session}=${token}`,
      ...(method === "POST"
        ? { [CSRF_HEADER]: csrfTokenFor(token) ?? "", "content-type": "application/json" }
        : {}),
    },
    ...(method === "POST" ? { payload: JSON.stringify(body ?? {}) } : {}),
  });
  return { status: res.statusCode, body: res.body };
}

async function isSystemAdmin(user: UserId): Promise<boolean> {
  const [row] = await w.db.rows<{ s: boolean }>(
    sql`SELECT system_admin AS s FROM public.users WHERE id = ${user}::uuid`,
  );
  return row?.s === true;
}

function make(user: UserId, as: string, code: string) {
  return send("POST", `/api/people/${user}/system-manager`, as, {
    confirm: true,
    recoveryCode: code,
  });
}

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
        notifySystemManagers: (notice) => {
          notices.push(notice);
          return Promise.resolve();
        },
      },
    }),
  });
  deputy = await w.member(w.a, "Deputy");
  third = await w.member(w.a, "Third");
  fourth = await w.member(w.a, "Fourth");
  await signIn("root", w.root);
}, 180_000);

afterAll(async () => {
  await app.close();
  await w.db.close();
  await w.testDb.drop();
});

describe("making a system manager with two (S-290)", () => {
  it("lets the only system manager make a second alone, and tells them", async () => {
    const lists = await send("GET", "/api/system-manager-requests", "root");
    expect(JSON.parse(lists.body)).toEqual({ requests: [], secondNeeded: false });
    // Nobody to ask yet.
    const nobody = await send("POST", `/api/people/${deputy}/system-manager-request`, "root", {
      confirm: true,
    });
    expect(nobody.status).toBe(409);
    expect(nobody.body).toContain("no_second_system_manager");
    const made = await make(deputy, "root", spareRecoveryCode(w.root));
    expect(made.status, made.body).toBe(200);
    expect(notices.at(-1)).toEqual({ what: "made", subjectId: deputy, byId: w.root });
  });

  it("then needs one to ask and another to confirm", async () => {
    await signIn("deputy", deputy);
    // Making alone is refused now, without using up the code.
    const alone = await make(third, "root", spareRecoveryCode(w.root));
    expect(alone.status).toBe(409);
    expect(alone.body).toContain("ask_another_system_manager");
    expect(await isSystemAdmin(third)).toBe(false);
    expect(
      JSON.parse((await send("GET", "/api/system-manager-requests", "root")).body),
    ).toMatchObject({ secondNeeded: true });
    // The deputy asks; everyone is told.
    const asked = await send("POST", `/api/people/${third}/system-manager-request`, "deputy", {
      confirm: true,
    });
    expect(asked.status, asked.body).toBe(201);
    expect(notices.at(-1)).toEqual({ what: "grant_asked", subjectId: third, byId: deputy });
    // Asking twice is refused.
    const twice = await send("POST", `/api/people/${third}/system-manager-request`, "root", {
      confirm: true,
    });
    expect(twice.status).toBe(409);
    // The one who asked can't confirm.
    const own = await make(third, "deputy", spareRecoveryCode(deputy));
    expect(own.status).toBe(403);
    expect(await isSystemAdmin(third)).toBe(false);
    // The first account confirms by making them one.
    const confirmed = await make(third, "root", spareRecoveryCode(w.root));
    expect(confirmed.status, confirmed.body).toBe(200);
    expect(await isSystemAdmin(third)).toBe(true);
    const [request] = await w.db.rows<{ by: string; confirmed: string }>(sql`
      SELECT requested_by::text AS by, confirmed_by::text AS confirmed
      FROM public.system_manager_grant_requests WHERE user_id = ${third}::uuid`);
    expect(request).toEqual({ by: deputy, confirmed: w.root });
    const events = await w.db.rows<{ kind: string }>(sql`
      SELECT kind FROM public.people_events WHERE subject_id = ${third}::uuid ORDER BY occurred_at`);
    expect(events.map((e) => e.kind)).toEqual([
      "system_manager_grant_asked",
      "system_manager_made",
    ]);
  });

  it("refuses a confirmer who became a system manager less than a week before the request", async () => {
    await signIn("root", w.root);
    const asked = await send("POST", `/api/people/${fourth}/system-manager-request`, "root", {
      confirm: true,
    });
    expect(asked.status, asked.body).toBe(201);
    await signIn("deputy", deputy);
    const early = await make(fourth, "deputy", spareRecoveryCode(deputy));
    expect(early.status).toBe(403);
    expect(await isSystemAdmin(fourth)).toBe(false);
  });

  it("cancels an open request", async () => {
    const list = JSON.parse((await send("GET", "/api/system-manager-requests", "root")).body) as {
      requests: { id: string; userId: string }[];
    };
    const open = list.requests.find((r) => r.userId === fourth);
    if (open === undefined) throw new Error("no open request");
    const cancelled = await send(
      "POST",
      `/api/system-manager-requests/${open.id}/cancel`,
      "deputy",
      {},
    );
    expect(cancelled.status, cancelled.body).toBe(200);
    const after = JSON.parse((await send("GET", "/api/system-manager-requests", "root")).body) as {
      requests: unknown[];
    };
    expect(after.requests).toEqual([]);
    // Without a request, making them one is refused again.
    const alone = await make(fourth, "root", spareRecoveryCode(w.root));
    expect(alone.status).toBe(409);
  });

  it("lets a request left past its seven days be asked again", async () => {
    await signIn("root", w.root);
    const asked = await send("POST", `/api/people/${fourth}/system-manager-request`, "root", {
      confirm: true,
    });
    expect(asked.status, asked.body).toBe(201);
    const id = (JSON.parse(asked.body) as { requestId: string }).requestId;
    // Eight days old (the owner moves it back, the guard off for that only).
    await w.db.transaction(async (q) => {
      await q.execute(sql`ALTER TABLE public.system_manager_grant_requests
        DISABLE TRIGGER system_manager_grant_requests_check_change`);
      await q.execute(sql`UPDATE public.system_manager_grant_requests
        SET requested_at = requested_at - interval '8 days' WHERE id = ${id}::uuid`);
      await q.execute(sql`ALTER TABLE public.system_manager_grant_requests
        ENABLE ALWAYS TRIGGER system_manager_grant_requests_check_change`);
    });
    // A confirmation of the lapsed one is refused in the database.
    await expect(
      w.db.execute(sql`UPDATE public.system_manager_grant_requests
        SET confirmed_by = ${w.root}::uuid, confirmed_at = now() WHERE id = ${id}::uuid`),
    ).rejects.toMatchObject({ constraint: "system_manager_grant_requests_expired" });
    await signIn("deputy", deputy);
    const again = await send("POST", `/api/people/${fourth}/system-manager-request`, "deputy", {
      confirm: true,
    });
    expect(again.status, again.body).toBe(201);
    const [old] = await w.db.rows<{ cancelled: boolean }>(sql`
      SELECT cancelled_at IS NOT NULL AS cancelled
      FROM public.system_manager_grant_requests WHERE id = ${id}::uuid`);
    expect(old).toEqual({ cancelled: true });
    // A confirmation by hand without the confirmer's pass is refused too.
    const fresh = (JSON.parse(again.body) as { requestId: string }).requestId;
    await expect(
      w.db.execute(sql`UPDATE public.system_manager_grant_requests
        SET confirmed_by = ${w.root}::uuid, confirmed_at = now() WHERE id = ${fresh}::uuid`),
    ).rejects.toMatchObject({ constraint: "system_manager_grant_requests_confirmer" });
    expect(
      (await send("POST", `/api/system-manager-requests/${fresh}/cancel`, "root", {})).status,
    ).toBe(200);
  });

  it("is refused to anyone but a system manager", async () => {
    await signIn("manager", w.manager);
    expect(
      (
        await send("POST", `/api/people/${fourth}/system-manager-request`, "manager", {
          confirm: true,
        })
      ).status,
    ).toBe(403);
    expect((await send("GET", "/api/system-manager-requests", "manager")).status).toBe(403);
  });

  it("tells every system manager when a removal is asked for", async () => {
    await signIn("root", w.root);
    const asked = await send("POST", `/api/people/${third}/system-manager-removal`, "root", {
      action: "demote",
      confirm: true,
    });
    expect(asked.status, asked.body).toBe(201);
    expect(notices.at(-1)).toEqual({
      what: "removal_asked",
      subjectId: third,
      byId: w.root,
      action: "demote",
    });
  });
});

describe("the database's guard on a second system manager (0428)", () => {
  it("refuses a grant with the maker's own pass but no confirmed request, for every writer", async () => {
    await signIn("root", w.root);
    const factor = await w.db.rows<{ id: string }>(sql`
      SELECT id::text AS id FROM public.second_factors
      WHERE user_id = ${w.root}::uuid AND state = 'active'`);
    const statement = (q: Queryable) =>
      q.execute(sql`
        WITH pass AS (
          INSERT INTO public.second_step_passes
            (id, user_id, factor_id, session_id, purpose, method, target_user_id,
             created_at, created_xact)
          VALUES (${newRecordId()}::uuid, ${w.root}::uuid, ${factor[0]?.id ?? ""}::uuid,
                  ${sessionIds.root ?? ""}::uuid, 'system_manager', 'recovery', ${fourth}::uuid,
                  clock_timestamp(), pg_current_xact_id())
          RETURNING 1)
        SELECT 1 FROM pass`);
    for (const replica of [false, true]) {
      await expect(
        w.db.transaction(async (q) => {
          if (replica) await q.execute(sql`SET LOCAL session_replication_role = replica`);
          // The pass's own guard is set aside here only to reach the grant's.
          await q.execute(sql`ALTER TABLE public.second_step_passes
            DISABLE TRIGGER second_step_passes_check_new`);
          await statement(q);
          await q.execute(sql`
            INSERT INTO public.system_manager_grants (id, user_id, granted_by)
            VALUES (${newRecordId()}::uuid, ${fourth}::uuid, ${w.root}::uuid)`);
        }),
      ).rejects.toMatchObject({ constraint: "system_manager_grants_second" });
    }
    expect(await isSystemAdmin(fourth)).toBe(false);
  });

  it("never deletes a request and changes it once", async () => {
    for (const statement of [
      sql`DELETE FROM public.system_manager_grant_requests`,
      sql`TRUNCATE public.system_manager_grant_requests`,
    ]) {
      await expect(w.db.transaction((q) => q.execute(statement))).rejects.toMatchObject({
        constraint: "system_manager_grant_requests_append_only",
      });
    }
    await expect(
      w.db.execute(sql`
        UPDATE public.system_manager_grant_requests
        SET cancelled_by = ${w.root}::uuid, cancelled_at = now()
        WHERE user_id = ${third}::uuid`),
    ).rejects.toMatchObject({ constraint: "system_manager_grant_requests_once" });
  });

  it("has every 0428 trigger enabled ALWAYS", async () => {
    const rows = await w.db.rows<{ enabled: string }>(sql`
      SELECT tgenabled AS enabled FROM pg_catalog.pg_trigger
      WHERE tgname LIKE 'system_manager_grant_requests_%'`);
    expect(rows).toHaveLength(4);
    for (const r of rows) expect(r.enabled).toBe("A");
  });
});
