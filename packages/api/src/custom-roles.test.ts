// Custom roles (T-041a, D-036, D-121): system managers make, change and
// delete an organization's roles from the permission list; nobody else
// may. A custom role can't hold a system power; one that manages people
// (S-067) grants only roles within its own; another
// organization's role can't be granted; sensitive permissions and people
// affected are confirmed first; a role people hold is deleted only by
// moving them, after which its access is gone; a change takes effect on the
// next write; every change is logged; and the database refuses a grant of
// an unknown role and the deletion of a role in use. Every person, site and
// record here is invented.
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { csrfTokenFor, type Issue } from "@oculus/core";
import { sql } from "@oculus/db";
import type { ServiceResult } from "@oculus/service";
import type { FastifyInstance } from "fastify";
import { OCULUS_COOKIES } from "./cookies.js";
import { buildServer } from "./server.js";
import { CSRF_HEADER, staffApiRoutes } from "./staff-api.js";
import {
  actorOf,
  fullSession,
  makeObject,
  makeWorld,
  objectDraft,
  type World,
} from "./staff-api.fixtures.js";
import { SAME_ORIGIN, TEST_ENV } from "./test-server.fixtures.js";

let w: World;
let app: FastifyInstance;
const tokens: Record<string, string> = {};

beforeAll(async () => {
  w = await makeWorld();
  app = await buildServer({
    env: TEST_ENV,
    routes: staffApiRoutes({ db: w.db, service: w.service, log: () => undefined }),
  });
  tokens.root = (await fullSession(w.db, w.root, w.a)).token;
  tokens.manager = (await fullSession(w.db, w.manager, w.a)).token;
}, 120_000);

afterAll(async () => {
  await app.close();
  await w.db.close();
  await w.testDb.drop();
});

function ok<T>(result: ServiceResult<T>): T {
  if (!result.ok) throw new Error(JSON.stringify(result.issues));
  return result.value;
}
const codes = (result: { ok: boolean; issues?: readonly Issue[] }) =>
  result.ok ? [] : (result.issues ?? []).map((i) => i.code);

const rootIn = (org = w.a) => ({ organizationId: org, actor: actorOf(w.root) });
const asUser = (user: string, siteId?: string): never =>
  ({
    organizationId: w.a,
    actor: actorOf(user as never),
    ...(siteId === undefined ? {} : { siteId }),
  }) as never;

async function call(method: string, url: string, as: string, body?: unknown, headers = {}) {
  const token = tokens[as] ?? "";
  const res = await app.inject({
    method: method as "GET",
    url,
    headers: {
      ...SAME_ORIGIN,
      cookie: `${OCULUS_COOKIES.session}=${token}`,
      ...(method === "GET" ? {} : { [CSRF_HEADER]: csrfTokenFor(token) ?? "" }),
      ...(body === undefined ? {} : { "content-type": "application/json" }),
      ...headers,
    },
    ...(body === undefined ? {} : { payload: JSON.stringify(body) }),
  });
  return {
    status: res.statusCode,
    json: JSON.parse(res.body || "null") as Record<string, unknown>,
  };
}

describe("making and changing custom roles", () => {
  it("only a system manager may, and never with a system power", async () => {
    const role = { key: "describer", label: "Describer", permissions: ["records.view"] };
    expect(
      codes(await w.service.saveCustomRole(asUser(w.manager), role, { expectedVersion: 0 })),
    ).toEqual(["not_permitted"]);
    expect(codes(await w.service.listCustomRoles(asUser(w.manager)))).toEqual(["not_permitted"]);
    for (const p of ["system.settings", "system.users", "catalog.definitions"]) {
      expect(
        codes(
          await w.service.saveCustomRole(
            rootIn(),
            { ...role, permissions: ["records.view", p] },
            { expectedVersion: 0 },
          ),
        ),
      ).toEqual(["permission_not_allowed"]);
    }
    expect(
      codes(
        await w.service.saveCustomRole(
          rootIn(),
          { ...role, key: "cataloger" },
          { expectedVersion: 0 },
        ),
      ),
    ).toEqual(["invalid_key"]);
    // An action on records or donors comes with seeing them (the Stage 2
    // review: the review queue and the audit trail check only the action's
    // permission, so publish or history alone would list records the
    // holder can't open).
    for (const alone of [
      ["records.publish"],
      ["records.history"],
      ["records.create", "records.edit"],
      ["media.attach"],
      ["donors.edit"],
      ["records.view", "donors.edit"],
    ]) {
      expect(
        codes(
          await w.service.saveCustomRole(
            rootIn(),
            { ...role, permissions: alone },
            { expectedVersion: 0 },
          ),
        ),
      ).toEqual(["view_permission_required"]);
      await expect(
        w.db.execute(sql`
          INSERT INTO public.custom_roles (organization_id, key, label, permissions, updated_by)
          VALUES (${w.a}::uuid, 'half', 'Half', ${alone}::text[], ${w.root}::uuid)`),
      ).rejects.toThrow();
    }
    // Seeing alone, or settings alone, needs nothing else.
    for (const [key, permissions] of [
      ["sees_donors", ["donors.view"]],
      ["settings_only", ["site.settings"]],
    ] as const) {
      ok(
        await w.service.saveCustomRole(
          rootIn(),
          { key, label: key, permissions },
          { expectedVersion: 0, confirm: permissions.filter((p) => p === "donors.view") },
        ),
      );
    }
    // The database refuses one put there by hand too.
    await expect(
      w.db.execute(sql`
        INSERT INTO public.custom_roles (organization_id, key, label, permissions, updated_by)
        VALUES (${w.a}::uuid, 'sneaky', 'Sneaky', ARRAY['system.settings'], ${w.root}::uuid)`),
    ).rejects.toThrow();
    const made = ok(await w.service.saveCustomRole(rootIn(), role, { expectedVersion: 0 }));
    expect(made.role).toMatchObject({
      key: "describer",
      version: 1,
      permissions: ["records.view"],
    });
    expect(codes(await w.service.saveCustomRole(rootIn(), role, { expectedVersion: 0 }))).toEqual([
      "key_taken",
    ]);
    // The change log's own name for one exhibit given to edit (T-207f).
    expect(
      codes(
        await w.service.saveCustomRole(
          rootIn(),
          { ...role, key: "exhibit_editor", label: "Exhibit editor" },
          { expectedVersion: 0 },
        ),
      ),
    ).toEqual(["key_taken"]);
  });

  it("asks before adding publishing or donor data, and then exactly those", async () => {
    const role = {
      key: "publisher",
      label: "Publisher",
      permissions: ["records.view", "records.publish", "donors.view"],
    };
    const asked = await w.service.saveCustomRole(rootIn(), role, { expectedVersion: 0 });
    expect(codes(asked)).toEqual(["needs_confirmation", "needs_confirmation"]);
    expect(
      codes(
        await w.service.saveCustomRole(rootIn(), role, {
          expectedVersion: 0,
          confirm: ["records.publish"],
        }),
      ),
    ).toEqual(["needs_confirmation", "needs_confirmation"]);
    const made = ok(
      await w.service.saveCustomRole(rootIn(), role, {
        expectedVersion: 0,
        confirm: ["records.publish", "donors.view"],
      }),
    );
    expect(made.role.permissions).toEqual(["records.view", "records.publish", "donors.view"]);
    // Kept, not added: nothing to confirm.
    ok(
      await w.service.saveCustomRole(
        rootIn(),
        { ...role, label: "Publisher and donor reader" },
        { expectedVersion: 1 },
      ),
    );
  });

  it("another organization's role can't be granted, seen or changed", async () => {
    ok(
      await w.service.saveCustomRole(
        rootIn(w.b),
        { key: "lender", label: "Lender", permissions: ["records.view"] },
        { expectedVersion: 0 },
      ),
    );
    const person = await w.member(w.a, "Borrower");
    expect(
      codes(
        await w.service.grantRole(rootIn(), {
          userId: person,
          role: "lender",
          siteId: w.a1,
          scope: null,
        }),
      ),
    ).toEqual(["unknown_role"]);
    expect(codes(await w.service.customRoleHolders(rootIn(), "lender"))).toEqual(["unknown_role"]);
    expect(
      codes(
        await w.service.saveCustomRole(
          rootIn(),
          { key: "lender", label: "Mine now", permissions: ["records.view", "records.edit"] },
          { expectedVersion: 1 },
        ),
      ),
    ).toEqual(["unknown_role"]);
    expect(
      (await w.service.listCustomRoles(rootIn())).ok &&
        ok(await w.service.listCustomRoles(rootIn())).some((v) => v.role.key === "lender"),
    ).toBe(false);
    // And the database refuses a grant naming it, whoever writes it.
    await expect(
      w.db.execute(sql`
        INSERT INTO public.role_assignments (organization_id, id, user_id, role, site_id, granted_by)
        VALUES (${w.a}::uuid, gen_random_uuid(), ${person}::uuid, 'lender', ${w.a1}::uuid,
                ${w.root}::uuid)`),
    ).rejects.toThrow(/role_assignments_known_role|organization's own/);
  });
});

describe("holding a custom role", () => {
  it("grants exactly its permissions, a change takes effect at once, and deleting it moves its holders", async () => {
    ok(
      await w.service.saveCustomRole(
        rootIn(),
        { key: "editor", label: "Editor", permissions: ["records.view", "records.edit"] },
        { expectedVersion: 0 },
      ),
    );
    const person = await w.member(w.a, "Editor");
    // Seen by the site manager once they hold a role on A1 (Q-10)…
    const seen = ok(
      await w.service.grantRole(rootIn(), {
        userId: person,
        role: "read_only",
        siteId: w.a1,
        scope: null,
      }),
    );
    // …then a site manager may grant it: it holds nothing beyond theirs.
    ok(
      await w.service.grantRole(asUser(w.manager), {
        userId: person,
        role: "editor",
        siteId: w.a1,
        scope: null,
      }),
    );
    const object = await makeObject(w, w.a, w.a1, "An invented lamp");
    const me = asUser(person, w.a1);
    ok(
      await w.service.updateRecord(me, object.id as never, objectDraft("An invented oil lamp"), {
        expectedVersion: object.version,
      }),
    );
    expect(codes(await w.service.createRecord(me, objectDraft("New")))).toEqual(["not_permitted"]);
    expect(codes(await w.service.publish(me, object.id as never, { expectedVersion: 2 }))).toEqual([
      "not_permitted",
    ]);

    // Taking edit away needs the holders confirmed, then applies to the next write.
    const narrower = { key: "editor", label: "Editor", permissions: ["records.view"] };
    const asked = await w.service.saveCustomRole(rootIn(), narrower, { expectedVersion: 1 });
    expect(codes(asked)).toEqual(["affects_people", "holder"]);
    ok(
      await w.service.saveCustomRole(rootIn(), narrower, {
        expectedVersion: 1,
        confirmHolders: 1,
      }),
    );
    expect(
      codes(
        await w.service.updateRecord(me, object.id as never, objectDraft("Again"), {
          expectedVersion: 2,
        }),
      ),
    ).toEqual(["not_permitted"]);

    // Deleting it: refused while held, then moved, then gone.
    expect(
      codes(await w.service.deleteCustomRole(rootIn(), "editor", { expectedVersion: 2 })),
    ).toEqual(["role_in_use", "holder"]);
    await expect(
      w.db.execute(sql`DELETE FROM public.custom_roles WHERE organization_id = ${w.a}::uuid
                       AND key = 'editor'`),
    ).rejects.toThrow(/custom_roles_in_use|people hold/);
    expect(
      codes(
        await w.service.deleteCustomRole(rootIn(), "editor", {
          expectedVersion: 2,
          moveTo: "site_manager",
          confirmHolders: 1,
        }),
      ),
    ).toEqual(["not_allowed"]);
    expect(
      codes(
        await w.service.deleteCustomRole(rootIn(), "editor", {
          expectedVersion: 2,
          moveTo: "read_only",
        }),
      ),
    ).toEqual(["affects_people", "holder"]);
    const gone = ok(
      await w.service.deleteCustomRole(rootIn(), "editor", {
        expectedVersion: 2,
        moveTo: "read_only",
        confirmHolders: 1,
      }),
    );
    // Already read-only there: the moved grant is the one they had.
    expect(gone).toEqual({ key: "editor", moved: 1, movedTo: "read_only" });
    expect(seen.role).toBe("read_only");
    const left = await w.db.rows<{ role: string }>(sql`
      SELECT role FROM public.role_assignments WHERE user_id = ${person}::uuid`);
    expect(left.map((r) => r.role)).toEqual(["read_only"]);
    // A role of that name made again doesn't bring the old grant back.
    ok(
      await w.service.saveCustomRole(
        rootIn(),
        { key: "editor", label: "Editor", permissions: ["records.view", "records.edit"] },
        { expectedVersion: 0 },
      ),
    );
    expect(
      codes(
        await w.service.updateRecord(me, object.id as never, objectDraft("Again"), {
          expectedVersion: 2,
        }),
      ),
    ).toEqual(["not_permitted"]);

    // Every change is in the change log.
    const history = ok(await w.service.customRoleHistory(rootIn()));
    const editor = history.filter((e) => e.roleKey === "editor").map((e) => e.kind);
    expect(editor).toEqual(["role_created", "role_deleted", "role_changed", "role_created"]);
    expect(history.find((e) => e.kind === "role_deleted")).toMatchObject({
      grants: 1,
      movedTo: "read_only",
    });
    const moved = await w.db.rows<{ kind: string; role: string }>(sql`
      SELECT kind, role FROM public.people_events
      WHERE subject_id = ${person}::uuid AND (kind = 'role_revoked' OR role = 'read_only')
      ORDER BY occurred_at`);
    // Moved onto a grant they already held: only the revoke is logged.
    expect(moved.map((m) => `${m.kind}:${m.role}`)).toEqual(["role_revoked:editor"]);
  });

  it("moving holders to a role that publishes is confirmed first, and the change log can't be changed", async () => {
    ok(
      await w.service.saveCustomRole(
        rootIn(),
        { key: "viewer", label: "Viewer", permissions: ["records.view"] },
        { expectedVersion: 0 },
      ),
    );
    const person = await w.member(w.a, "Viewer");
    ok(
      await w.service.grantRole(rootIn(), {
        userId: person,
        role: "viewer",
        siteId: w.a1,
        scope: null,
      }),
    );
    const asked = await w.service.deleteCustomRole(rootIn(), "viewer", {
      expectedVersion: 1,
      moveTo: "reviewer",
      confirmHolders: 1,
    });
    expect(codes(asked)).toEqual(["needs_confirmation"]);
    expect(asked.ok ? [] : asked.issues.map((i) => i.path)).toEqual([
      ["confirm", "records.publish"],
    ]);
    expect(
      ok(
        await w.service.deleteCustomRole(rootIn(), "viewer", {
          expectedVersion: 1,
          moveTo: "reviewer",
          confirmHolders: 1,
          confirm: ["records.publish"],
        }),
      ),
    ).toEqual({ key: "viewer", moved: 1, movedTo: "reviewer" });
    const granted = await w.db.rows<{ role: string }>(sql`
      SELECT role FROM public.people_events
      WHERE subject_id = ${person}::uuid AND kind = 'role_granted' AND role = 'reviewer'`);
    expect(granted).toHaveLength(1);
    // Append only, for every writer; a version goes up by one.
    await expect(
      w.db.execute(sql`UPDATE public.custom_role_events SET label = 'x'
                       WHERE organization_id = ${w.a}::uuid`),
    ).rejects.toThrow(/never changed/);
    await expect(
      w.db.execute(sql`DELETE FROM public.custom_role_events WHERE organization_id = ${w.a}::uuid`),
    ).rejects.toThrow(/never changed/);
    await expect(
      w.db.execute(sql`UPDATE public.custom_roles SET version = version + 5
                       WHERE organization_id = ${w.a}::uuid AND key = 'describer'`),
    ).rejects.toThrow(/up by one/);
  });

  it("the role list shows custom roles to those who grant roles", async () => {
    const catalog = ok(await w.service.roleCatalog(asUser(w.manager)));
    expect(catalog.find((r) => r.role === "describer")).toMatchObject({
      label: "Describer",
      permissions: ["records.view"],
      grantable: true,
      custom: true,
    });
    expect(catalog.some((r) => r.role === "lender")).toBe(false);
  });
});

// T-041g2 (T-041a's Stage 2 review): custom role changes were only in
// GET /api/custom-roles/history, which stops at 100 and isn't the audit trail.
describe("custom role changes in the audit trail", () => {
  /** Every entry of the trail the context may read, page by page. */
  async function wholeTrail(context: never, filter: Record<string, unknown> = {}) {
    const entries = [];
    let after: string | undefined;
    for (let page = 0; page < 200; page++) {
      const one = ok(
        await w.service.auditTrail(context, {
          limit: 100,
          ...filter,
          ...(after === undefined ? {} : { after }),
        }),
      );
      entries.push(...one.entries);
      if (one.next === null) break;
      after = one.next;
    }
    return entries;
  }

  it("shows making, changing and deleting a role to system managers, in the trail's own pages", async () => {
    const before = (await wholeTrail(rootIn() as never)).filter(
      (e) => e.type === "custom_role",
    ).length;
    ok(
      await w.service.saveCustomRole(
        rootIn(),
        { key: "trail_role", label: "Trail role", permissions: ["records.view"] },
        { expectedVersion: 0 },
      ),
    );
    ok(
      await w.service.saveCustomRole(
        rootIn(),
        {
          key: "trail_role",
          label: "Trail role, renamed",
          permissions: ["records.view", "records.edit"],
        },
        { expectedVersion: 1 },
      ),
    );
    const person = await w.member(w.a, "TrailHolder");
    ok(
      await w.service.grantRole(rootIn(), {
        userId: person,
        role: "trail_role",
        siteId: w.a1,
        scope: null,
      }),
    );
    ok(
      await w.service.deleteCustomRole(rootIn(), "trail_role", {
        expectedVersion: 2,
        moveTo: "cataloger",
        confirmHolders: 1,
      }),
    );
    const trail = await wholeTrail(rootIn() as never);
    const roles = trail.filter(
      (e): e is Extract<typeof e, { type: "custom_role" }> =>
        e.type === "custom_role" && e.roleKey === "trail_role",
    );
    // Newest first, each with the role as the change left it.
    expect(roles.map((e) => [e.kind, e.label, [...e.permissions], e.grants, e.movedTo])).toEqual([
      ["role_deleted", "Trail role, renamed", ["records.view", "records.edit"], 1, "cataloger"],
      ["role_changed", "Trail role, renamed", ["records.view", "records.edit"], 0, null],
      ["role_created", "Trail role", ["records.view"], 0, null],
    ]);
    for (const e of roles) {
      expect(e.actor).toBe(actorOf(w.root));
      expect(typeof e.actorName).toBe("string");
    }
    expect(trail.filter((e) => e.type === "custom_role").length).toBe(before + 3);

    // In the trail's own paging: one entry a page reaches them all, once each.
    const seen: string[] = [];
    let after: string | undefined;
    for (let page = 0; page < 500; page++) {
      const one = ok(
        await w.service.auditTrail(rootIn(), {
          limit: 1,
          ...(after === undefined ? {} : { after }),
        }),
      );
      for (const e of one.entries) {
        if (e.type === "custom_role" && e.roleKey === "trail_role") seen.push(e.kind);
      }
      if (one.next === null) break;
      after = one.next;
    }
    expect(seen).toEqual(["role_deleted", "role_changed", "role_created"]);

    // By who did it, as the rest of the trail; and never under a record's filter.
    const byRoot = await wholeTrail(rootIn() as never, { person: w.root });
    expect(byRoot.some((e) => e.type === "custom_role")).toBe(true);
    const byOther = await wholeTrail(rootIn() as never, { person });
    expect(byOther.some((e) => e.type === "custom_role")).toBe(false);
  });

  it("shows them to nobody but system managers, and never another organization's", async () => {
    ok(
      await w.service.saveCustomRole(
        rootIn(),
        { key: "trail_private", label: "Trail private", permissions: ["records.view"] },
        { expectedVersion: 0 },
      ),
    );
    // A site manager reads the trail of their own site, without the roles' changes.
    const asManager = await wholeTrail(asUser(w.manager, w.a1));
    expect(asManager.length).toBeGreaterThan(0);
    expect(asManager.some((e) => e.type === "custom_role")).toBe(false);
    // The other organization's trail, read by the same system manager, has none of this one's.
    const other = await wholeTrail(rootIn(w.b) as never);
    expect(other.some((e) => e.type === "custom_role" && e.roleKey === "trail_private")).toBe(
      false,
    );
  });
});

describe("over HTTP", () => {
  it("system managers only, a fresh sign-in, If-None-Match to make and If-Match to change", async () => {
    const role = { label: "Cataloger plus", permissions: ["records.view", "records.create"] };
    expect((await call("GET", "/api/custom-roles", "manager")).status).toBe(403);
    expect(
      (
        await call(
          "PUT",
          "/api/custom-roles/cat_plus",
          "manager",
          { role },
          {
            "if-none-match": "*",
          },
        )
      ).status,
    ).toBe(403);
    const made = await call(
      "PUT",
      "/api/custom-roles/cat_plus",
      "root",
      { role },
      {
        "if-none-match": "*",
      },
    );
    expect(made.status).toBe(201);
    expect(made.json.role).toMatchObject({ key: "cat_plus", version: 1, grants: 0 });
    const stale = await call(
      "PUT",
      "/api/custom-roles/cat_plus",
      "root",
      { role: { ...role, label: "Renamed" } },
      { "if-match": '"v7"' },
    );
    expect(stale.status).toBe(412);
    const list = await call("GET", "/api/custom-roles", "root");
    expect((list.json.roles as { key: string }[]).map((r) => r.key)).toContain("cat_plus");
    // Deleting a held role by moving its holders to one that publishes: the
    // service asks for that to be confirmed, and the route must take the
    // answer (the Stage 2 review: it refused `confirm` as an unknown property).
    const held = await call(
      "PUT",
      "/api/custom-roles/http_viewer",
      "root",
      { role: { label: "Viewer over HTTP", permissions: ["records.view"] } },
      { "if-none-match": "*" },
    );
    expect(held.status).toBe(201);
    const holder = await w.member(w.a, "HttpViewer");
    ok(
      await w.service.grantRole(rootIn(), {
        userId: holder,
        role: "http_viewer",
        siteId: w.a1,
        scope: null,
      }),
    );
    const asked = await call(
      "POST",
      "/api/custom-roles/http_viewer/delete",
      "root",
      { moveTo: "reviewer", confirmHolders: 1 },
      { "if-match": '"v1"' },
    );
    expect(asked.status).not.toBe(200);
    expect(JSON.stringify(asked.json)).toContain("needs_confirmation");
    const confirmed = await call(
      "POST",
      "/api/custom-roles/http_viewer/delete",
      "root",
      { moveTo: "reviewer", confirmHolders: 1, confirm: ["records.publish"] },
      { "if-match": '"v1"' },
    );
    expect([confirmed.status, confirmed.json]).toEqual([
      200,
      { key: "http_viewer", moved: 1, movedTo: "reviewer" },
    ]);
    const missing = await call("POST", "/api/custom-roles/nope/delete", "root", undefined, {
      "if-match": '"v1"',
    });
    expect(missing.status).toBe(404);
    const deleted = await call("POST", "/api/custom-roles/cat_plus/delete", "root", undefined, {
      "if-match": '"v1"',
    });
    expect([deleted.status, deleted.json]).toEqual([
      200,
      { key: "cat_plus", moved: 0, movedTo: null },
    ]);
  });
});

describe("custom roles: a lock when making one, and batched moves (T-041g3)", () => {
  it("making a role re-reads the system manager under their row's lock", async () => {
    // Someone holds the system manager's row as a change of their roles or
    // account would (FOR NO KEY UPDATE; the role's own foreign key needs only
    // FOR KEY SHARE, so without the lock the role would be made at once).
    let release: () => void = () => undefined;
    const held = new Promise<void>((resolve) => {
      release = resolve;
    });
    let locked: () => void = () => undefined;
    const lockTaken = new Promise<void>((resolve) => {
      locked = resolve;
    });
    const holder = w.db.transaction(async (q) => {
      await q.rows(sql`SELECT 1 FROM public.users WHERE id = ${w.root}::uuid FOR NO KEY UPDATE`);
      locked();
      await held;
    });
    await lockTaken;
    const making = w.service.saveCustomRole(
      rootIn(),
      { key: "late_maker", label: "Late", permissions: ["records.view"] },
      { expectedVersion: 0 },
    );
    const early = await Promise.race([
      making.then(() => "settled"),
      new Promise((resolve) =>
        setTimeout(() => {
          resolve("waiting");
        }, 300),
      ),
    ]);
    expect(early).toBe("waiting");
    release();
    await holder;
    expect(ok(await making).role.key).toBe("late_maker");
  });

  it("moves a role's holders a batch at a time, logging each, keeping a grant already held", async () => {
    ok(
      await w.service.saveCustomRole(
        rootIn(),
        { key: "batched", label: "Batched", permissions: ["records.view"] },
        { expectedVersion: 0 },
      ),
    );
    const people: string[] = [];
    for (let i = 0; i < 5; i++) people.push(await w.member(w.a, `Batched${String(i)}`));
    const grants: string[] = [];
    for (const userId of people) {
      grants.push(
        ok(
          await w.service.grantRole(rootIn(), {
            userId: userId as never,
            role: "batched",
            siteId: w.a1,
            scope: null,
          }),
        ).id,
      );
    }
    // One of them already reads A1.
    ok(
      await w.service.grantRole(rootIn(), {
        userId: people[0] as never,
        role: "read_only",
        siteId: w.a1,
        scope: null,
      }),
    );
    const { moveRoleAssignments } = await import("@oculus/db");
    const moved = await w.db.transaction((q) =>
      moveRoleAssignments(q, w.a, grants, { from: "batched", to: "read_only", actor: w.root }, 2),
    );
    expect(moved).toEqual({ removed: 5, granted: 4 });
    const held = await w.db.rows<{ user: string; role: string }>(sql`
      SELECT user_id::text AS user, role FROM public.role_assignments
      WHERE organization_id = ${w.a}::uuid AND user_id = ANY(${people}::uuid[])
      ORDER BY user_id, role`);
    expect(held.map((h) => h.role)).toEqual(Array.from({ length: 5 }, () => "read_only"));
    const logged = await w.db.rows<{ kind: string; n: number }>(sql`
      SELECT kind, count(*)::integer AS n FROM public.people_events
      WHERE organization_id = ${w.a}::uuid AND subject_id = ANY(${people}::uuid[])
        AND role IN ('batched', 'read_only') AND actor_id = ${w.root}::uuid
        AND (kind = 'role_revoked' AND role = 'batched' OR kind = 'role_granted' AND role = 'read_only')
      GROUP BY kind ORDER BY kind`);
    // Granted: the five batched grants and the read-only grant made above, then four moved.
    expect(logged).toEqual([
      { kind: "role_granted", n: 4 },
      { kind: "role_revoked", n: 5 },
    ]);
  });
});

describe("custom roles that manage people (S-067, D-194)", () => {
  /** The holder of the role that manages people on A1, and a volunteer there (made by the first test). */
  let cora = "";
  let vic = "";
  const coordinator = {
    key: "coordinator",
    label: "Volunteer coordinator",
    permissions: [
      "records.view",
      "records.create",
      "records.edit",
      "records.history",
      "media.attach",
      "site.people",
    ],
  };

  it("are confirmed first, and their holders grant and revoke only roles within theirs, on their site", async () => {
    // Managing people is confirmed like publishing (D-036).
    const asked = await w.service.saveCustomRole(rootIn(), coordinator, { expectedVersion: 0 });
    expect(codes(asked)).toEqual(["needs_confirmation"]);
    expect(asked.ok ? "" : asked.issues[0]?.message).toContain("grant and revoke roles");
    ok(
      await w.service.saveCustomRole(rootIn(), coordinator, {
        expectedVersion: 0,
        confirm: ["site.people"],
      }),
    );
    cora = await w.member(w.a, "Cora");
    ok(
      await w.service.grantRole(rootIn(), {
        userId: cora,
        role: "coordinator",
        siteId: w.a1,
        scope: null,
      }),
    );
    // A volunteer with a read-only role on A1 (so seen by those who manage people there).
    vic = await w.member(w.a, "Vic");
    const seen = ok(
      await w.service.grantRole(rootIn(), {
        userId: vic,
        role: "read_only",
        siteId: w.a1,
        scope: null,
      }),
    );
    const asCora = asUser(cora);
    const grant = (role: string, siteId: string = w.a1, scope: string | null = null) =>
      w.service.grantRole(asCora, { userId: vic, role, siteId, scope });
    // Within hers: the cataloger's and the scanner's permissions.
    const cataloging = ok(await grant("cataloger"));
    ok(await grant("scanner"));
    // Beyond hers: publishing, deleting, donors, a site manager's, another
    // role that manages people (even her own), every site, another site.
    for (const role of ["reviewer", "donor_relations", "site_manager", "coordinator"]) {
      expect(codes(await grant(role)), role).toEqual(["not_permitted"]);
    }
    expect(
      codes(
        await w.service.grantRole(asCora, {
          userId: vic,
          role: "read_only",
          siteId: null,
          scope: null,
        }),
      ),
    ).toEqual(["not_permitted"]);
    expect(codes(await grant("read_only", w.a2))).toEqual(["not_permitted"]);
    // She revokes what she could grant, not more.
    ok(await w.service.revokeRole(asCora, cataloging.id));
    const reviewing = ok(
      await w.service.grantRole(rootIn(), {
        userId: vic,
        role: "reviewer",
        siteId: w.a1,
        scope: null,
      }),
    );
    expect(codes(await w.service.revokeRole(asCora, reviewing.id))).toEqual(["unknown_assignment"]);
    ok(await w.service.revokeRole(asCora, seen.id));
    // A site manager still grants the role that manages people, for a whole site only.
    const other = await w.member(w.a, "Otto");
    ok(
      await w.service.grantRole(rootIn(), {
        userId: other,
        role: "read_only",
        siteId: w.a1,
        scope: null,
      }),
    );
    ok(
      await w.service.grantRole(asUser(w.manager), {
        userId: other,
        role: "coordinator",
        siteId: w.a1,
        scope: null,
      }),
    );
    const unit = await makeObject(w, w.a, w.a1, "An invented box");
    expect(
      codes(
        await w.service.grantRole(asUser(w.manager), {
          userId: other,
          role: "coordinator",
          siteId: w.a1,
          scope: unit.id,
        }),
      ),
    ).toEqual(["whole_catalog_only"]);
  });

  it("the database refuses a grant recorded by a people manager beyond their role, and knows every role's permissions", async () => {
    const insert = (role: string, siteId: string) =>
      w.db.execute(sql`
        INSERT INTO public.role_assignments (organization_id, id, user_id, role, site_id, granted_by)
        VALUES (${w.a}::uuid, gen_random_uuid(), ${vic}::uuid, ${role}, ${siteId}::uuid, ${cora}::uuid)`);
    for (const [role, siteId] of [
      ["reviewer", w.a1],
      ["coordinator", w.a1],
      ["site_manager", w.a1],
      ["read_only", w.a2],
    ] as const) {
      await expect(insert(role, siteId), `${role} on ${siteId}`).rejects.toMatchObject({
        constraint: "role_assignments_granted_by",
      });
    }
    await insert("read_only", w.a1);
    // 0202's built-in list is core's.
    const { ROLE_PERMISSIONS } = await import("@oculus/core");
    for (const [role, permissions] of Object.entries(ROLE_PERMISSIONS)) {
      const [row] = await w.db.rows<{ p: string[] }>(
        sql`SELECT public.role_permissions(${w.a}::uuid, ${role}) AS p`,
      );
      expect([...(row?.p ?? [])].sort(), role).toEqual([...permissions].sort());
    }
    const [mine] = await w.db.rows<{ p: string[] | null }>(
      sql`SELECT public.role_permissions(${w.b}::uuid, 'coordinator') AS p`,
    );
    expect(mine?.p).toBeNull();
  });
});
