// A site manager invites people to their own site (S-3330, D-1504; John,
// 2026-12-29), with a role below site manager there and nothing else: never
// another site, another organization, every site, a site manager, or the
// organization alone; never over someone else's invitation; and nobody joins
// by it once they can't give the role any more. Withdrawing follows the same
// rule, and the database holds every writer to it. All invented.
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { csrfTokenFor, newRecordId, type OrganizationId, type UserId } from "@oculus/core";
import {
  acceptInvitation,
  createInvitation,
  loadAccess,
  revokeInvitation,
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
const email = () => `helper-${String((n += 1))}@example.org`;

async function call(method: "GET" | "POST" | "DELETE", url: string, as: string, body?: object) {
  const token = tokens[as] ?? "";
  const r = await app.inject({
    method,
    url,
    headers: {
      origin: SAME_ORIGIN.origin,
      cookie: `${OCULUS_COOKIES.session}=${token}`,
      ...(method === "GET" ? {} : { [CSRF_HEADER]: csrfTokenFor(token) ?? "" }),
    },
    ...(body === undefined ? {} : { payload: body }),
  });
  return { status: r.statusCode, json: r.json<Record<string, unknown>>() };
}
const invite = (as: string, body: object) => call("POST", "/api/invitations", as, body);
const waiting = async (as: string) =>
  ((await call("GET", "/api/invitations", as)).json.invitations as { email: string }[]).map(
    (i) => i.email,
  );
const joinWith = (message: InvitationMessage | undefined) =>
  acceptInvitation(w.db, {
    token: message?.token ?? "",
    email: message?.email ?? "",
    displayName: "Invented Helper",
    password: "An invented passphrase for joining",
  });
const codes = (r: { ok: boolean; issues?: readonly { code: string }[] }) =>
  r.ok ? [] : (r.issues ?? []).map((i) => i.code);
const onA1 = (role = "cataloger") => ({ role, siteId: w.a1, scope: null });

async function member(role?: { role: string; siteId: string | null }): Promise<UserId> {
  const address = email();
  const messages: InvitationMessage[] = [];
  ok(
    await createInvitation(
      w.db,
      {
        organizationId: w.a,
        email: address,
        invitedBy: w.root,
        ...(role === undefined ? {} : { role: { ...role, scope: null } as never }),
      },
      (m) => {
        messages.push(m);
        return Promise.resolve();
      },
    ),
  );
  return ok(await joinWith(messages[0])).userId;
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
    ["cataloger", w.cataloger],
  ] as const) {
    tokens[name] = (await fullSession(w.db, user, w.a)).token;
  }
}, 120_000);

afterAll(async () => {
  await app.close();
  await w.db.close();
  await w.testDb.drop();
});

describe("a site manager's invitation (S-3330)", () => {
  it("brings someone new to their site with the role, from the site manager, and logs it", async () => {
    const address = email();
    const sent = await invite("manager", { email: address, grant: onA1() });
    expect(sent.status, JSON.stringify(sent.json)).toBe(201);
    expect(sent.json.grant).toEqual(onA1());
    expect(JSON.stringify(sent.json)).not.toContain(box.at(-1)?.token);
    expect(await waiting("manager")).toContain(address);
    const { userId } = ok(await joinWith(box.at(-1)));
    expect(
      (await loadAccess(w.db, w.a, userId))?.grants.map((g) => [g.role, g.siteId, g.scope]),
    ).toEqual([["cataloger", w.a1, null]]);
    expect(await waiting("manager")).not.toContain(address);
    const logged = await w.db.rows<{ kind: string; actor: string }>(sql`
      SELECT kind, actor_id::text AS actor FROM public.people_events
      WHERE subject_id = ${userId}::uuid OR invitation_id = ${String(sent.json.invitationId)}::uuid
      ORDER BY occurred_at`);
    expect(logged).toEqual([
      { kind: "invited", actor: w.manager },
      { kind: "role_granted", actor: w.manager },
    ]);
    // Seen by the site manager with their details, as anyone with a role there is.
    expect((await call("GET", `/api/people/${userId}`, "manager")).json.person).toMatchObject({
      email: address,
    });
  });

  it("can be limited to one collection of their site, never another site's", async () => {
    const unit = (site: typeof w.a1) =>
      makeAs(w, w.a, site, {
        kind: "archival_unit",
        level: "series",
        title: "Invented series",
        templateKey: "t-unit",
        fields: {},
      });
    const mine = await unit(w.a1);
    const theirs = await unit(w.a2);
    expect(
      (await invite("manager", { email: email(), grant: { ...onA1(), scope: mine } })).status,
    ).toBe(201);
    const far = await invite("manager", { email: email(), grant: { ...onA1(), scope: theirs } });
    expect(far.status).toBe(422);
    expect(far.json.issues).toMatchObject([{ code: "unknown_record" }]);
  });

  it("is refused for anything beyond a role below site manager on a site they manage", async () => {
    const before = box.length;
    for (const grant of [
      onA1("site_manager"),
      { ...onA1(), siteId: null },
      { ...onA1(), siteId: w.a2 },
      { ...onA1(), siteId: w.b1 },
      { ...onA1(), siteId: newRecordId() },
      undefined,
      null,
      "cataloger",
    ]) {
      const r = await invite("manager", {
        email: email(),
        ...(grant === undefined ? {} : { grant }),
      });
      expect([r.status, r.json.error], JSON.stringify(grant)).toEqual([403, "not_permitted"]);
    }
    expect((await invite("cataloger", { email: email(), grant: onA1() })).status).toBe(403);
    expect((await call("GET", "/api/invitations", "cataloger")).status).toBe(403);
    expect(box).toHaveLength(before);
  });

  it("isn't a custom role's to send, though that role manages people", async () => {
    await w.db.execute(sql`
      INSERT INTO public.custom_roles
        (organization_id, key, label, description, permissions, updated_by)
      VALUES (${w.a}::uuid, 'people_helper', 'People helper', 'Invented',
        ARRAY['records.view', 'site.people'], ${w.root}::uuid)`);
    const helper = await member({ role: "people_helper", siteId: w.a1 });
    tokens.helper = (await fullSession(w.db, helper, w.a)).token;
    const list = await call("GET", "/api/people", "helper");
    expect(list.json.rights).toMatchObject({ manageSites: [w.a1], inviteSites: [] });
    expect((await invite("helper", { email: email(), grant: onA1("read_only") })).status).toBe(403);
  });

  it("needs a recent sign-in, asked only after the permission", async () => {
    const session = await fullSession(w.db, w.manager, w.a);
    tokens.stale = session.token;
    await staleReauth(w.db, session.sessionId, 11 * 60);
    expect((await invite("stale", { email: email(), grant: onA1() })).json.error).toBe(
      "reauthentication_required",
    );
    expect((await invite("stale", { email: email() })).json.error).toBe("not_permitted");
  });

  it("never replaces or shows an invitation that isn't for their site", async () => {
    const elsewhere = email();
    const higher = email();
    for (const [address, grant] of [
      [elsewhere, { ...onA1(), siteId: w.a2 }],
      [higher, onA1("site_manager")],
    ] as const) {
      expect((await invite("root", { email: address, grant })).status).toBe(201);
      const theirs = box.at(-1);
      const r = await invite("manager", { email: address, grant: onA1() });
      expect([r.status, r.json.error]).toEqual([409, "already_invited"]);
      expect(await waiting("manager")).not.toContain(address);
      expect(await waiting("root")).toContain(address);
      // It still works.
      ok(await joinWith(theirs));
    }
    // One for their site, whoever sent it, they send again.
    const here = email();
    expect((await invite("root", { email: here, grant: onA1() })).status).toBe(201);
    const first = box.at(-1);
    expect(await waiting("manager")).toContain(here);
    expect((await invite("manager", { email: here, grant: onA1("scanner") })).status).toBe(201);
    expect(codes(await joinWith(first))).toEqual(["invalid_invitation"]);
    ok(await joinWith(box.at(-1)));
    // Someone here already is said to be.
    expect((await invite("manager", { email: here, grant: onA1() })).json.error).toBe(
      "already_member",
    );
  });

  it("is withdrawn by whoever could have sent it, and nobody else", async () => {
    const mine = await invite("manager", { email: email(), grant: onA1() });
    const letter = box.at(-1);
    const far = await invite("root", { email: email(), grant: { ...onA1(), siteId: w.a2 } });
    const path = (r: { json: Record<string, unknown> }) =>
      `/api/invitations/${String(r.json.invitationId)}`;
    expect((await call("DELETE", path(mine), "cataloger")).status).toBe(403);
    expect((await call("DELETE", path(mine), "stale")).json.error).toBe(
      "reauthentication_required",
    );
    // One out of reach, a missing one and a malformed one are the same.
    for (const url of [path(far), `/api/invitations/${newRecordId()}`, "/api/invitations/x"]) {
      expect((await call("DELETE", url, "manager")).status, url).toBe(404);
    }
    expect((await call("DELETE", path(mine), "manager")).json).toEqual({ withdrawn: true });
    expect(codes(await joinWith(letter))).toEqual(["invalid_invitation"]);
    expect((await call("DELETE", path(mine), "manager")).status).toBe(404);
    expect((await call("DELETE", path(far), "root")).status).toBe(200);
    const kinds = await w.db.rows<{ kind: string }>(sql`
      SELECT kind FROM public.people_events
      WHERE invitation_id = ${String(mine.json.invitationId)}::uuid ORDER BY occurred_at`);
    expect(kinds.map((k) => k.kind)).toEqual(["invited", "invitation_withdrawn"]);
  });

  it("opens nothing in another organization they don't manage", async () => {
    const r = await createInvitation(
      w.db,
      {
        organizationId: w.b,
        email: email(),
        invitedBy: w.manager,
        role: { role: "cataloger", siteId: w.b1, scope: null },
      },
      () => Promise.resolve(),
    );
    expect(codes(r)).toEqual(["not_permitted"]);
    const sent = await invite("root", { email: email(), grant: { ...onA1(), siteId: w.a2 } });
    expect(
      codes(
        await revokeInvitation(w.db, {
          organizationId: w.a,
          invitationId: String(sent.json.invitationId) as never,
          by: w.manager,
        }),
      ),
    ).toEqual(["not_permitted"]);
  });

  it("lets nobody in once its sender no longer manages the site", async () => {
    const sender = await member({ role: "site_manager", siteId: w.a1 });
    tokens.sender = (await fullSession(w.db, sender, w.a)).token;
    const address = email();
    expect((await invite("sender", { email: address, grant: onA1() })).status).toBe(201);
    const letter = box.at(-1);
    const [held] = await w.db.rows<{ id: string }>(sql`
      SELECT id::text AS id FROM public.role_assignments WHERE user_id = ${sender}::uuid`);
    ok(await w.service.revokeRole({ organizationId: w.a, actor: actorOf(w.root) }, held?.id ?? ""));
    expect(codes(await joinWith(letter))).toEqual(["invalid_invitation"]);
    const [row] = await w.db.rows<{ n: string }>(
      sql`SELECT count(*) AS n FROM public.users WHERE email = ${address}`,
    );
    expect(row?.n).toBe("0");
    // It is still theirs to send who manage the site.
    expect(await waiting("manager")).toContain(address);
    expect((await invite("manager", { email: address, grant: onA1() })).status).toBe(201);
    ok(await joinWith(box.at(-1)));
  });
});

describe("the database's own guards (1504)", () => {
  const insert = (org: OrganizationId, by: UserId, role?: { role: string; site: string | null }) =>
    w.db.transaction(async (tx) => {
      const id = newRecordId();
      await tx.execute(sql`
        INSERT INTO public.invitations
          (organization_id, id, email, token_hash, invited_by, expires_at)
        VALUES (${org}::uuid, ${id}::uuid, ${email()}, decode(md5(${id}) || md5(${id}), 'hex'),
          ${by}::uuid, now() + interval '7 days')`);
      if (role !== undefined) {
        await tx.execute(sql`
          INSERT INTO public.invitation_roles (organization_id, invitation_id, role, site_id)
          VALUES (${org}::uuid, ${id}::uuid, ${role.role}, ${role.site}::uuid)`);
      }
      return id;
    });
  it("hold any writer to the same rule", async () => {
    await insert(w.a, w.manager, { role: "cataloger", site: w.a1 });
    for (const [org, by, role, constraint] of [
      [w.a, w.cataloger, { role: "read_only", site: w.a1 }, "invitations_invited_by_admin"],
      [w.b, w.manager, { role: "read_only", site: w.b1 }, "invitations_invited_by_admin"],
      [w.a, w.manager, undefined, "invitations_role_required"],
      [w.a, w.manager, { role: "site_manager", site: w.a1 }, "invitation_roles_given_by"],
      [w.a, w.manager, { role: "cataloger", site: null }, "invitation_roles_given_by"],
      [w.a, w.manager, { role: "cataloger", site: w.a2 }, "invitation_roles_given_by"],
    ] as const) {
      await expect(insert(org, by, role), constraint).rejects.toMatchObject({ constraint });
    }
    const far = await insert(w.a, w.root, { role: "cataloger", site: w.a2 });
    await expect(
      w.db.execute(sql`UPDATE public.invitations SET revoked_at = now(),
        revoked_by = ${w.manager}::uuid WHERE id = ${far}::uuid`),
    ).rejects.toMatchObject({ constraint: "invitations_revoked_by_admin" });
    await expect(
      w.db.execute(sql`UPDATE public.invitations SET by_site_manager = true
        WHERE id = ${far}::uuid`),
    ).rejects.toMatchObject({ constraint: "invitations_settled" });
  });
});
