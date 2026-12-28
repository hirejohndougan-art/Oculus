// Removing a system manager needs a second one (T-150b, D-330, migration
// 0339; Q-9), over HTTP and against the database directly: one system
// manager asks to demote or disable another (or themselves), with a recent
// sign-in and a confirmation; a different system manager confirms with
// their own code, which makes the change, ends the person's sessions and
// is logged; or anyone of them cancels. The first account is never
// demoted. The database refuses every other way, for any writer and in
// replica mode: the flag turned off or a system manager disabled by hand,
// a request confirmed by hand or by the one who asked, a request made
// already confirmed, a request changed twice or deleted. Every person and
// address is invented (example.org).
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
import { testKeyring } from "../../db/src/second-factor.fixtures.js";
import { SAME_ORIGIN, TEST_ENV } from "./test-server.fixtures.js";

let w: World;
let app: FastifyInstance;
const tokens: Record<string, string> = {};
const sessionIds: Record<string, string> = {};
let deputy: UserId;
let third: UserId;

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

async function state(user: UserId): Promise<{ admin: boolean; disabled: boolean }> {
  const [row] = await w.db.rows<{ admin: boolean; disabled: boolean }>(sql`
    SELECT system_admin AS admin, disabled_at IS NOT NULL AS disabled
    FROM public.users WHERE id = ${user}::uuid`);
  return row ?? { admin: false, disabled: false };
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

async function makeManager(user: UserId): Promise<void> {
  await signIn("root", w.root);
  const made = await send("POST", `/api/people/${user}/system-manager`, "root", {
    confirm: true,
    recoveryCode: spareRecoveryCode(w.root),
  });
  expect(made.status, made.body).toBe(200);
}

/** S-290: another active system manager asks, then the first account confirms by making them one. */
async function makeManagerAsked(user: UserId): Promise<void> {
  const [other] = await w.db.rows<{ id: UserId }>(sql`
    SELECT id::text AS id FROM public.users
    WHERE system_admin AND disabled_at IS NULL AND id <> ${w.root}::uuid ORDER BY id LIMIT 1`);
  if (other !== undefined) {
    await signIn("asker", other.id);
    const asked = await send("POST", `/api/people/${user}/system-manager-request`, "asker", {
      confirm: true,
    });
    expect(asked.status, asked.body).toBe(201);
  }
  await makeManager(user);
}

async function ask(as: string, user: UserId, action: string): Promise<string> {
  const asked = await send("POST", `/api/people/${user}/system-manager-removal`, as, {
    action,
    confirm: true,
  });
  expect(asked.status, asked.body).toBe(201);
  return (JSON.parse(asked.body) as { removalId: string }).removalId;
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
      },
    }),
  });
  deputy = await w.member(w.a, "Deputy");
  third = await w.member(w.a, "Third");
  await signIn("manager", w.manager);
  // Sessions for the two made system managers come after they are made
  // (making one ends their sessions).
  await signIn("deputy", deputy);
  await signIn("third", third);
  await makeManager(deputy);
  // S-290 (D-388): with two system managers, one asks and another confirms
  // making a third; the deputy asks and the first account confirms.
  await signIn("deputy", deputy);
  const asked = await send("POST", `/api/people/${third}/system-manager-request`, "deputy", {
    confirm: true,
  });
  expect(asked.status, asked.body).toBe(201);
  await makeManager(third);
  await signIn("deputy", deputy);
  await signIn("third", third);
  await signIn("stale", w.root);
  await staleReauth(w.db, sessionIds.stale ?? "", 3600);
}, 180_000);

afterAll(async () => {
  await app.close();
  await w.db.close();
  await w.testDb.drop();
});

describe("asking for a system manager's removal (T-150b)", () => {
  it("refuses anyone but a system manager, a bad action, no confirmation and a stale sign-in", async () => {
    const path = `/api/people/${third}/system-manager-removal`;
    expect((await send("POST", path, "manager", { action: "disable", confirm: true })).status).toBe(
      403,
    );
    expect([400, 422]).toContain(
      (await send("POST", path, "root", { action: "delete", confirm: true })).status,
    );
    expect([400, 422]).toContain((await send("POST", path, "root", { action: "disable" })).status);
    expect(
      (await send("POST", path, "root", { action: "disable", confirm: true, more: 1 })).status,
    ).toBeGreaterThanOrEqual(400);
    const stale = await send("POST", path, "stale", { action: "disable", confirm: true });
    expect(stale.status).toBe(403);
    expect(stale.body).toContain("reauthentication_required");
    expect((await send("GET", "/api/system-manager-removals", "manager")).status).toBe(403);
    const none = await send("GET", "/api/system-manager-removals", "root");
    expect(JSON.parse(none.body)).toEqual({ removals: [] });
  });

  it("never demotes the first account, and refuses someone who isn't a system manager", async () => {
    const root = await send("POST", `/api/people/${w.root}/system-manager-removal`, "deputy", {
      action: "demote",
      confirm: true,
    });
    // The first account may not be a member here (404); either way it stays one.
    expect([404, 409]).toContain(root.status);
    await refusedEverywhere(
      sql`INSERT INTO public.system_manager_removals (id, user_id, action, requested_by)
          VALUES (${newRecordId()}::uuid, ${w.root}::uuid, 'demote', ${deputy}::uuid)`,
      "system_manager_removals_subject",
    );
    const plain = await send("POST", `/api/people/${w.manager}/system-manager-removal`, "root", {
      action: "disable",
      confirm: true,
    });
    expect(plain.status).toBe(409);
  });

  it("no longer disables a system manager in one step", async () => {
    const direct = await send("POST", `/api/people/${third}/disable`, "root", {});
    expect(direct.status).toBe(409);
    expect(direct.body).toContain("second_manager_required");
    expect((await state(third)).disabled).toBe(false);
    const last = await w.db.transaction((q) => setAccountDisabled(q, third, true));
    expect(last.ok).toBe(false);
    if (!last.ok) expect(last.issues[0]?.code).toBe("second_manager_required");
  });

  it("is cancelled by any system manager, once, and asked for only once at a time", async () => {
    const id = await ask("root", third, "disable");
    const again = await send("POST", `/api/people/${third}/system-manager-removal`, "root", {
      action: "disable",
      confirm: true,
    });
    expect(again.status).toBe(409);
    expect(again.body).toContain("already_asked");
    const listed = JSON.parse(
      (await send("GET", "/api/system-manager-removals", "deputy")).body,
    ) as {
      removals: { id: string; userId: string; action: string; requestedBy: string }[];
    };
    expect(listed.removals.map((r) => [r.id, r.userId, r.action, r.requestedBy])).toEqual([
      [id, third, "disable", w.root],
    ]);
    expect(
      (await send("POST", `/api/system-manager-removals/${id}/cancel`, "manager")).status,
    ).toBe(403);
    expect((await send("POST", `/api/system-manager-removals/${id}/cancel`, "deputy")).status).toBe(
      200,
    );
    expect((await send("POST", `/api/system-manager-removals/${id}/cancel`, "deputy")).status).toBe(
      404,
    );
    const confirm = await send("POST", `/api/system-manager-removals/${id}/confirm`, "deputy", {
      recoveryCode: spareRecoveryCode(deputy),
    });
    expect(confirm.status).toBe(409);
    expect((await state(third)).disabled).toBe(false);
  });
});

describe("a removal nobody confirmed in its seven days (S-1612)", () => {
  /** Eight days old (the owner moves it back, the guard off for that only). */
  const lapse = (id: string) =>
    w.db.transaction(async (q) => {
      await q.execute(sql`ALTER TABLE public.system_manager_removals
        DISABLE TRIGGER system_manager_removals_check_change`);
      await q.execute(sql`UPDATE public.system_manager_removals
        SET requested_at = requested_at - interval '8 days' WHERE id = ${id}::uuid`);
      await q.execute(sql`ALTER TABLE public.system_manager_removals
        ENABLE ALWAYS TRIGGER system_manager_removals_check_change`);
    });
  const cancelled = async (id: string) =>
    (
      await w.db.rows<{ by: string | null }>(sql`
        SELECT cancelled_by::text AS by FROM public.system_manager_removals WHERE id = ${id}::uuid`)
    )[0]?.by;

  it("is closed when it is asked for again, by anyone who may ask", async () => {
    const first = await ask("root", third, "demote");
    await lapse(first);
    const listed = await send("GET", "/api/system-manager-removals", "root");
    expect(JSON.parse(listed.body)).toEqual({ removals: [] });
    const second = await ask("deputy", third, "demote");
    expect(await cancelled(first)).toBe(deputy);
    expect(await cancelled(second)).toBeNull();
    // The person it is about may ask to step down once it has lapsed too...
    await lapse(second);
    const own = await ask("third", third, "demote");
    expect(await cancelled(second)).toBe(third);
    expect((await send("POST", `/api/system-manager-removals/${own}/cancel`, "third")).status).toBe(
      200,
    );
    // ...but never closes one still open that somebody else asked for.
    const open = await ask("root", third, "demote");
    const again = await send("POST", `/api/people/${third}/system-manager-removal`, "third", {
      action: "demote",
      confirm: true,
    });
    expect(again.status).toBe(409);
    await refusedEverywhere(
      sql`UPDATE public.system_manager_removals
          SET cancelled_by = ${third}::uuid, cancelled_at = now() WHERE id = ${open}::uuid`,
      "system_manager_removals_own_cancel",
    );
    expect((await send("POST", `/api/system-manager-removals/${open}/cancel`, "root")).status).toBe(
      200,
    );
    expect((await state(third)).admin).toBe(true);
  });
});

describe("the database's guards on removals (0339)", () => {
  it("refuses the flag turned off or a system manager disabled by hand, for every writer", async () => {
    await refusedEverywhere(
      sql`UPDATE public.users SET system_admin = false WHERE id = ${deputy}::uuid`,
      "users_system_admin_kept",
    );
    await refusedEverywhere(
      sql`UPDATE public.users SET disabled_at = clock_timestamp() WHERE id = ${deputy}::uuid`,
      "users_system_admin_disabled",
    );
  });

  it("refuses a request made already confirmed, by someone who isn't one, or confirmed by hand", async () => {
    await refusedEverywhere(
      sql`INSERT INTO public.system_manager_removals
            (id, user_id, action, requested_by, confirmed_by, confirmed_at)
          VALUES (${newRecordId()}::uuid, ${deputy}::uuid, 'demote', ${w.root}::uuid,
                  ${third}::uuid, now())`,
      "system_manager_removals_new",
    );
    await refusedEverywhere(
      sql`INSERT INTO public.system_manager_removals (id, user_id, action, requested_by)
          VALUES (${newRecordId()}::uuid, ${deputy}::uuid, 'demote', ${w.manager}::uuid)`,
      "system_manager_removals_by",
    );
    // A request, then confirmed and the flag turned off in one transaction
    // without a second step: refused.
    const id = newRecordId();
    const confirmByHand = async (q: Queryable) => {
      await q.execute(sql`
        INSERT INTO public.system_manager_removals (id, user_id, action, requested_by)
        VALUES (${id}::uuid, ${deputy}::uuid, 'demote', ${w.root}::uuid)`);
      await q.execute(sql`
        UPDATE public.system_manager_removals
        SET confirmed_by = ${third}::uuid, confirmed_at = now() WHERE id = ${id}::uuid`);
      await q.execute(sql`UPDATE public.users SET system_admin = false WHERE id = ${deputy}::uuid`);
    };
    await expect(w.db.transaction(confirmByHand)).rejects.toMatchObject({
      constraint: "system_manager_removals_confirmer",
    });
    await expect(
      w.db.transaction(async (q: Queryable) => {
        await q.execute(sql`SET LOCAL session_replication_role = replica`);
        await confirmByHand(q);
      }),
    ).rejects.toMatchObject({ constraint: "system_manager_removals_confirmer" });
    // Even with a fresh sign-in of the confirmer: a pass for this is needed.
    await signIn("third", third);
    await expect(w.db.transaction(confirmByHand)).rejects.toMatchObject({
      constraint: "system_manager_removals_confirmer",
    });
    // Confirmed by the one who asked: the table's own check.
    await expect(
      w.db.transaction(async (q: Queryable) => {
        await q.execute(sql`
          INSERT INTO public.system_manager_removals (id, user_id, action, requested_by)
          VALUES (${id}::uuid, ${deputy}::uuid, 'demote', ${w.root}::uuid)`);
        await q.execute(sql`
          UPDATE public.system_manager_removals
          SET confirmed_by = ${w.root}::uuid, confirmed_at = now() WHERE id = ${id}::uuid`);
      }),
    ).rejects.toThrow();
    expect((await state(deputy)).admin).toBe(true);
  });

  it("never deletes a request or changes one twice", async () => {
    const id = await ask("root", deputy, "disable");
    await send("POST", `/api/system-manager-removals/${id}/cancel`, "root");
    for (const [statement, constraint] of [
      [
        sql`UPDATE public.system_manager_removals SET cancelled_at = NULL, cancelled_by = NULL
            WHERE id = ${id}::uuid`,
        "system_manager_removals_once",
      ],
      [sql`DELETE FROM public.system_manager_removals`, "system_manager_removals_append_only"],
      [sql`TRUNCATE public.system_manager_removals`, "system_manager_removals_append_only"],
    ] as const) {
      await refusedEverywhere(statement, constraint);
    }
  });

  it("has every 0339 trigger enabled ALWAYS", async () => {
    const rows = await w.db.rows<{ enabled: string }>(sql`
      SELECT tgenabled AS enabled FROM pg_catalog.pg_trigger
      WHERE tgname IN ('system_manager_removals_check_new', 'system_manager_removals_check_change',
                       'system_manager_removals_no_delete', 'system_manager_removals_no_truncate',
                       'users_system_admin_disabled', 'users_system_admin_change')`);
    expect(rows).toHaveLength(6);
    for (const r of rows) expect(r.enabled).toBe("A");
  });
});

describe("confirming a removal (T-150b)", () => {
  it("is never by the one who asked or someone made a system manager in the last week; then the person is disabled and demoted", async () => {
    await signIn("root", w.root);
    await signIn("deputy", deputy);
    await signIn("third", third);
    const id = await ask("deputy", third, "disable");
    // The person asked about can't cancel someone else's request.
    const cancel = await send("POST", `/api/system-manager-removals/${id}/cancel`, "third");
    expect(cancel.status).toBe(403);
    const own = await send("POST", `/api/system-manager-removals/${id}/confirm`, "deputy", {
      recoveryCode: spareRecoveryCode(deputy),
    });
    expect(own.status).toBe(403);
    // Third was made a system manager minutes ago: too new to confirm.
    const fresh = await send("POST", `/api/system-manager-removals/${id}/confirm`, "third", {
      recoveryCode: spareRecoveryCode(third),
    });
    expect(fresh.status).toBe(403);
    expect(fresh.body).toContain("not_permitted");
    expect(
      (await send("POST", `/api/system-manager-removals/${id}/confirm`, "root", {})).status,
    ).toBeGreaterThanOrEqual(400);
    expect(
      (
        await send("POST", `/api/system-manager-removals/${id}/confirm`, "manager", {
          recoveryCode: "x",
        })
      ).status,
    ).toBe(403);
    const before = await resolveSession(w.db, tokens.third ?? "", { activity: false });
    expect(before.ok).toBe(true);
    const done = await send("POST", `/api/system-manager-removals/${id}/confirm`, "root", {
      recoveryCode: spareRecoveryCode(w.root),
    });
    expect(done.status, done.body).toBe(200);
    expect(JSON.parse(done.body)).toMatchObject({
      removalId: id,
      userId: third,
      action: "disable",
    });
    expect(await state(third)).toEqual({ admin: false, disabled: true });
    const after = await resolveSession(w.db, tokens.third ?? "", { activity: false });
    expect(after.ok).toBe(false);
    const events = await w.db.rows<{ kind: string; actor: string }>(sql`
      SELECT kind, actor_id::text AS actor FROM public.people_events
      WHERE subject_id = ${third}::uuid AND kind IN ('system_manager_removal_asked', 'account_disabled')`);
    expect(events.map((e) => [e.kind, e.actor])).toContainEqual(["account_disabled", w.root]);
    expect(events.map((e) => [e.kind, e.actor])).toContainEqual([
      "system_manager_removal_asked",
      deputy,
    ]);
    const twice = await send("POST", `/api/system-manager-removals/${id}/confirm`, "root", {
      recoveryCode: spareRecoveryCode(w.root),
    });
    expect(twice.status).toBe(409);
  });

  it("demotes someone stepping down, when another confirms", async () => {
    await signIn("root", w.root);
    const id = await ask("deputy", deputy, "demote");
    const done = await send("POST", `/api/system-manager-removals/${id}/confirm`, "root", {
      recoveryCode: spareRecoveryCode(w.root),
    });
    expect(done.status, done.body).toBe(200);
    expect(await state(deputy)).toEqual({ admin: false, disabled: false });
    const events = await w.db.rows<{ actor: string }>(sql`
      SELECT actor_id::text AS actor FROM public.people_events
      WHERE subject_id = ${deputy}::uuid AND kind = 'system_manager_demoted'`);
    expect(events).toEqual([{ actor: w.root }]);
    // Now the first account is the only active one: never disabled.
    const last = await w.db.transaction((q) => setAccountDisabled(q, w.root, true));
    expect(last.ok).toBe(false);
    if (!last.ok) expect(last.issues[0]?.code).toBe("last_system_manager");
  });

  it("confirms two requests at once by the same system manager, with no deadlock (S-291)", async () => {
    const four = await w.member(w.a, "Fourth");
    const five = await w.member(w.a, "Fifth");
    const six = await w.member(w.a, "Sixth");
    for (const user of [four, five, six]) await makeManagerAsked(user);
    await signIn("four", four);
    // Two sign-ins of the same system manager, so nothing per session
    // serializes the two confirmations before their transactions.
    await signIn("root", w.root);
    await signIn("root2", w.root);
    const first = await ask("four", five, "disable");
    const second = await ask("four", six, "demote");
    const codes = [spareRecoveryCode(w.root), spareRecoveryCode(w.root)];
    // Deadlocks are retried (inTransaction), so the replies alone can't
    // tell: the database's own count must not move.
    const deadlocks = async (): Promise<number> => {
      await new Promise((r) => setTimeout(r, 1_500));
      const [row] = await w.db.transaction((q) =>
        q.rows<{ n: string }>(sql`
          SELECT pg_catalog.pg_stat_clear_snapshot()::text AS ignored,
                 (SELECT deadlocks FROM pg_catalog.pg_stat_database
                  WHERE datname = current_database())::text AS n`),
      );
      return Number(row?.n ?? "0");
    };
    const before = await deadlocks();
    const [a, b] = await Promise.all([
      send("POST", `/api/system-manager-removals/${first}/confirm`, "root", {
        recoveryCode: codes[0],
      }),
      send("POST", `/api/system-manager-removals/${second}/confirm`, "root2", {
        recoveryCode: codes[1],
      }),
    ]);
    expect([a.status, b.status], `${a.body} ${b.body}`).toEqual([200, 200]);
    expect(await deadlocks()).toBe(before);
    expect(await state(five)).toEqual({ admin: false, disabled: true });
    expect(await state(six)).toEqual({ admin: false, disabled: false });
  }, 60_000);
});
