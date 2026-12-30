// The role an invitation gives when it is accepted (S-473, D-693): checked
// as any grant when it is sent, with the recent sign-in every invitation
// needs; given in the same step as the membership, as from the inviter, and
// logged; never given when the inviter may no longer give it or its unit is
// gone (the person still joins); and never hung on an invitation already
// sent. Every person, address, site and record is invented.
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { csrfTokenFor, type OrganizationId, type UserId } from "@oculus/core";
import {
  acceptInvitation,
  acceptInvitationForUser,
  loadAccess,
  sql,
  type InvitationMessage,
} from "@oculus/db";
import type { FastifyInstance } from "fastify";
import { testKeyring } from "../../db/src/second-factor.fixtures.js";
import { OCULUS_COOKIES } from "./cookies.js";
import { buildServer } from "./server.js";
import { CSRF_HEADER, staffApiRoutes } from "./staff-api.js";
import {
  actorOf,
  fullSession,
  makeAs,
  makeObject,
  makeWorld,
  ok,
  staleReauth,
  type World,
} from "./staff-api.fixtures.js";
import { SAME_ORIGIN, TEST_ENV } from "./test-server.fixtures.js";

let w: World;
let app: FastifyInstance;
const tokens: Record<string, string> = {};
const box: InvitationMessage[] = [];
let n = 0;
const email = () => `joining-${String((n += 1))}@example.org`;

async function invite(as: string, body: Record<string, unknown>) {
  const token = tokens[as] ?? "";
  const r = await app.inject({
    method: "POST",
    url: "/api/invitations",
    headers: {
      origin: SAME_ORIGIN.origin,
      cookie: `${OCULUS_COOKIES.session}=${token}`,
      [CSRF_HEADER]: csrfTokenFor(token) ?? "",
    },
    payload: body,
  });
  return { status: r.statusCode, json: r.json<Record<string, unknown>>() };
}

/** Accepts the newest invitation as a new person; their ID. */
async function join(): Promise<UserId> {
  const message = box.at(-1);
  if (message === undefined) throw new Error("not delivered");
  return ok(
    await acceptInvitation(w.db, {
      token: message.token,
      email: message.email,
      displayName: "Invented Newcomer",
      password: "An invented passphrase for joining",
    }),
  ).userId;
}

const grantsOf = async (userId: UserId, org: OrganizationId = w.a) =>
  (await loadAccess(w.db, org, userId))?.grants.map((g) => [g.role, g.siteId, g.scope]);

async function granted(userId: UserId) {
  return w.db.rows<{ actor: string; role: string }>(sql`
    SELECT actor_id::text AS actor, role FROM public.people_events
    WHERE kind = 'role_granted' AND subject_id = ${userId}::uuid`);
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
        deliverInvitation: (message) => {
          box.push(message);
          return Promise.resolve();
        },
      },
    }),
  });
  for (const [name, user] of [
    ["root", w.root],
    ["manager", w.manager],
    ["other", w.other],
  ] as const) {
    tokens[name] = (await fullSession(w.db, user, w.a)).token;
  }
}, 120_000);

afterAll(async () => {
  await app.close();
  await w.db.close();
  await w.testDb.drop();
});

describe("an invitation that gives a role (S-473)", () => {
  it("gives a new person the role as they join, from whoever invited them, and logs it", async () => {
    const grant = { role: "cataloger", siteId: w.a1, scope: null };
    const sent = await invite("root", { email: email(), grant });
    expect(sent.status, JSON.stringify(sent.json)).toBe(201);
    expect(sent.json.grant).toEqual(grant);
    const userId = await join();
    expect(await grantsOf(userId)).toEqual([["cataloger", w.a1, null]]);
    expect(await granted(userId)).toEqual([{ actor: w.root, role: "cataloger" }]);
  });

  it("gives it to someone who already has an account, limited to one unit", async () => {
    const unit = await makeAs(w, w.a, w.a1, {
      kind: "archival_unit",
      level: "series",
      title: "Invented series",
      templateKey: "t-unit",
      fields: {},
    });
    const [row] = await w.db.rows<{ email: string }>(
      sql`SELECT email FROM public.users WHERE id = ${w.stranger}::uuid`,
    );
    const sent = await invite("root", {
      email: row?.email,
      grant: { role: "cataloger", siteId: w.a1, scope: unit },
    });
    expect(sent.status).toBe(201);
    ok(
      await acceptInvitationForUser(w.db, {
        token: box.at(-1)?.token ?? "",
        userId: w.stranger,
      }),
    );
    expect(await grantsOf(w.stranger)).toEqual([["cataloger", w.a1, unit]]);
  });

  it("still gives none when it names none", async () => {
    const sent = await invite("root", { email: email() });
    expect([sent.status, sent.json.grant]).toEqual([201, undefined]);
    const userId = await join();
    expect(await grantsOf(userId)).toEqual([]);
    expect(await granted(userId)).toEqual([]);
  });

  it("is refused, and nothing is sent, for a role, site or unit that can't be given", async () => {
    const lamp = (await makeObject(w, w.a, w.a1, "An invented lamp")).id;
    const farUnit = await makeAs(w, w.a, w.a2, {
      kind: "archival_unit",
      level: "series",
      title: "Invented far series",
      templateKey: "t-unit",
      fields: {},
    });
    const before = box.length;
    const base = { role: "cataloger", siteId: w.a1, scope: null };
    for (const [grant, code] of [
      [{ ...base, role: "emperor" }, "unknown_role"],
      [{ ...base, role: 3 }, "unknown_role"],
      [{ role: "cataloger", siteId: w.a1 }, "invalid_request"],
      [{ ...base, extra: 1 }, "invalid_request"],
      ["cataloger", "invalid_request"],
      [{ ...base, siteId: w.b1 }, "unknown_site"],
      [{ ...base, siteId: "x" }, "invalid_id"],
      [{ ...base, scope: "x" }, "invalid_id"],
      [{ ...base, scope: farUnit }, "unknown_record"],
      [{ ...base, scope: lamp }, "not_a_unit"],
      [{ role: "site_manager", siteId: w.a1, scope: farUnit }, "whole_catalog_only"],
    ] as const) {
      const r = await invite("root", { email: email(), grant });
      expect(r.status, JSON.stringify(grant)).toBe(422);
      expect((r.json.issues as { code: string; path: string[] }[])[0]).toMatchObject({ code });
    }
    // A role in it opens nothing to someone who manages no site (a site
    // manager's own invitations: site-manager-invitations.test.ts, D-1504).
    expect((await invite("other", { email: email(), grant: base })).status).toBe(403);
    expect(box).toHaveLength(before);
  });

  it("needs a recent sign-in", async () => {
    const session = await fullSession(w.db, w.root, w.a);
    tokens.stale = session.token;
    await staleReauth(w.db, session.sessionId, 11 * 60);
    const before = box.length;
    const r = await invite("stale", {
      email: email(),
      grant: { role: "cataloger", siteId: w.a1, scope: null },
    });
    expect([r.status, r.json.error]).toEqual([403, "reauthentication_required"]);
    expect(box).toHaveLength(before);
  });

  it("lets someone join without the role when its unit is gone, and doesn't keep the unit from being deleted", async () => {
    const unit = await makeAs(w, w.a, w.a1, {
      kind: "archival_unit",
      level: "series",
      title: "Invented doomed series",
      templateKey: "t-unit",
      fields: {},
    });
    const sent = await invite("root", {
      email: email(),
      grant: { role: "cataloger", siteId: w.a1, scope: unit },
    });
    expect(sent.status).toBe(201);
    ok(
      await w.service.deleteRecord({ organizationId: w.a, actor: actorOf(w.root) }, unit as never, {
        expectedVersion: 1,
      }),
    );
    const userId = await join();
    expect(await grantsOf(userId)).toEqual([]);
    expect(await granted(userId)).toEqual([]);
  });

  it("can't be hung on an invitation already sent, changed or taken off, by any writer", async () => {
    const sent = await invite("root", { email: email() });
    const id = String(sent.json.invitationId);
    await expect(
      w.db.execute(sql`
        INSERT INTO public.invitation_roles (organization_id, invitation_id, role)
        VALUES (${w.a}::uuid, ${id}::uuid, 'site_manager')`),
    ).rejects.toMatchObject({ constraint: "invitation_roles_new" });
    const carrying = await invite("root", {
      email: email(),
      grant: { role: "read_only", siteId: w.a1, scope: null },
    });
    const other = String(carrying.json.invitationId);
    await expect(
      w.db.execute(sql`UPDATE public.invitation_roles SET role = 'site_manager'
        WHERE invitation_id = ${other}::uuid`),
    ).rejects.toMatchObject({ constraint: "invitation_roles_fixed" });
    await expect(
      w.db.execute(sql`DELETE FROM public.invitation_roles WHERE invitation_id = ${other}::uuid`),
    ).rejects.toMatchObject({ constraint: "invitation_roles_fixed" });
  });

  // Last: it turns off the guards on who is a system manager, to move time on.
  it("isn't given once the inviter is no longer a system manager", async () => {
    await w.db.execute(sql`ALTER TABLE public.users DISABLE TRIGGER USER`);
    const setAdmin = (on: boolean) =>
      w.db.execute(sql`UPDATE public.users SET system_admin = ${on} WHERE id = ${w.other}::uuid`);
    await setAdmin(true);
    const sent = await invite("other", {
      email: email(),
      grant: { role: "site_manager", siteId: null, scope: null },
    });
    expect(sent.status, JSON.stringify(sent.json)).toBe(201);
    await setAdmin(false);
    const userId = await join();
    expect(await grantsOf(userId)).toEqual([]);
    expect(await granted(userId)).toEqual([]);
  });
});
