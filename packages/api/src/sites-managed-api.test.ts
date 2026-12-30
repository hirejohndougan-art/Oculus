// A site manager's own sites (S-3340, D-1505) and deleting one (S-3350,
// D-1506; John, 2026-12-29) over HTTP: made without approval and theirs,
// renamed and addressed; deleted only when a system manager approves, then in
// the trash, closed and whole, and put back; refused while anything outside
// it depends on it; nobody else, no other site and no other organization
// reached; and the database holding every writer to it. All invented.
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { csrfTokenFor, newRecordId, type RecordId, type SiteId, type UserId } from "@oculus/core";
import { loadAccess, readPublicAccess, sql } from "@oculus/db";
import type { FastifyInstance } from "fastify";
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
let n = 0;

async function call(
  method: "GET" | "POST" | "PUT" | "DELETE",
  url: string,
  as: string,
  body?: object,
) {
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

interface Shown {
  siteId: string;
  name: string;
  manages: boolean;
  managers: string[];
  records: number;
  deletion: { state: string; reason: string; keptUntil: string | null } | null;
}
const screen = async (as: string) => (await call("GET", "/api/managed-sites", as)).json;
const shown = async (as: string, siteId: string) =>
  ((await screen(as)).sites as Shown[]).find((s) => s.siteId === siteId);
const siteNames = async () =>
  ok(await w.service.listMySites({ organizationId: w.a, actor: actorOf(w.manager) })).map(
    (s) => s.siteId,
  );
const codes = (r: { json: Record<string, unknown> }) =>
  ((r.json.issues ?? []) as { code: string }[]).map((i) => i.code);

/** A site the site manager makes; its ID and name. */
async function made(as = "manager"): Promise<{ id: SiteId; name: string }> {
  const name = `Invented branch ${String((n += 1))}`;
  const r = await call("POST", "/api/sites", as, { name });
  expect(r.status, JSON.stringify(r.json)).toBe(201);
  return { id: (r.json.site as { id: SiteId }).id, name };
}
const ask = (site: { id: string; name: string }, as = "manager", reason = "It was a test.") =>
  call("POST", `/api/managed-sites/${site.id}/deletion`, as, { name: site.name, reason });
const answer = (site: { id: string }, approve: boolean, as = "root") =>
  call("PUT", `/api/managed-sites/${site.id}/deletion`, as, { approve });
const restore = (site: { id: string }, as: string) =>
  call("POST", `/api/managed-sites/${site.id}/restore`, as);
const access = async (site: { id: SiteId }) => (await readPublicAccess(w.db, w.a, site.id))?.access;

beforeAll(async () => {
  w = await makeWorld();
  app = await buildServer({
    env: TEST_ENV,
    routes: staffApiRoutes({ db: w.db, service: w.service, log: () => undefined }),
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

describe("a site manager's own sites (S-3340)", () => {
  it("makes one without approval, theirs to manage and closed to visitors", async () => {
    const site = await made();
    expect(
      (await loadAccess(w.db, w.a, w.manager))?.grants.map((g) => [g.role, g.siteId]),
    ).toContainEqual(["site_manager", site.id]);
    expect(await access(site)).toBe("restricted");
    const seen = await shown("manager", site.id);
    expect(seen).toMatchObject({ name: site.name, manages: true, records: 0, deletion: null });
    // Nobody who works on their other site got anything on it.
    expect(
      (await loadAccess(w.db, w.a, w.cataloger))?.grants.some((g) => g.siteId === site.id),
    ).toBe(false);
    const logged = await w.db.rows<{ actor: string; subject: string }>(sql`
      SELECT actor_id::text AS actor, subject_id::text AS subject FROM public.people_events
      WHERE kind = 'role_granted' AND role = 'site_manager' AND site_id = ${site.id}::uuid`);
    expect(logged).toEqual([{ actor: w.manager, subject: w.manager }]);
    // Opened by them, as any site they manage.
    const open = await w.service.setSitePublicAccess(
      { organizationId: w.a, actor: actorOf(w.manager) },
      site.id,
      "open",
      { expectedVersion: 1 },
    );
    expect(open.ok).toBe(true);
  });

  it("isn't for anyone else, nor in another organization", async () => {
    expect((await call("POST", "/api/sites", "cataloger", { name: "No" })).status).toBe(403);
    expect(
      (await call("POST", "/api/sites", "manager", { name: "No", organizationId: w.b })).status,
    ).toBe(403);
    expect((await call("GET", "/api/managed-sites", "cataloger")).status).toBe(403);
  });

  it("renames and addresses their own sites, never another's", async () => {
    const site = await made();
    const renamed = await call("PUT", `/api/sites/${site.id}`, "manager", { name: "Renamed one" });
    expect(renamed.status).toBe(200);
    const path = await call("PUT", `/api/sites/${site.id}/public-path`, "manager", {
      publicPath: "renamed-one",
    });
    expect(path.json).toMatchObject({ publicPath: "renamed-one" });
    for (const [url, body] of [
      [`/api/sites/${w.a2}`, { name: "Taken" }],
      [`/api/sites/${w.b1}`, { name: "Taken", organizationId: w.b }],
      [`/api/sites/${w.b1}`, { name: "Taken" }],
      [`/api/sites/${w.a2}/public-path`, { publicPath: "taken" }],
      [`/api/sites/${newRecordId()}/public-path`, { publicPath: "taken" }],
    ] as const) {
      const r = await call("PUT", url, "manager", body);
      expect(r.status, url).toBe(404);
    }
    expect((await call("PUT", `/api/sites/${w.a1}`, "cataloger", { name: "No" })).status).toBe(403);
  });

  it("asks for a recent sign-in, and only someone who may do it", async () => {
    for (const [as, user] of [
      ["stale", w.manager],
      ["staleCataloger", w.cataloger],
    ] as const) {
      const session = await fullSession(w.db, user, w.a);
      tokens[as] = session.token;
      await staleReauth(w.db, session.sessionId, 11 * 60);
    }
    const site = await made();
    for (const [method, url, body] of [
      ["POST", "/api/sites", { name: "Later" }],
      ["PUT", `/api/sites/${site.id}`, { name: "Later" }],
      ["POST", `/api/managed-sites/${site.id}/deletion`, { name: site.name, reason: "x" }],
      ["DELETE", `/api/managed-sites/${site.id}/deletion`, undefined],
      ["POST", `/api/managed-sites/${site.id}/restore`, undefined],
    ] as const) {
      expect((await call(method, url, "stale", body)).json.error, url).toBe(
        "reauthentication_required",
      );
      expect((await call(method, url, "staleCataloger", body)).json.error, url).toBe(
        "not_permitted",
      );
    }
  });
});

describe("deleting a site (S-3350)", () => {
  it("waits for a system manager, then closes it, whole, until either puts it back", async () => {
    const site = await made();
    ok(
      await w.service.setSitePublicAccess(
        { organizationId: w.a, actor: actorOf(w.manager) },
        site.id,
        "open",
        { expectedVersion: 1 },
      ),
    );
    const lamp = (await makeObject(w, w.a, site.id, "An invented lamp")).id;
    const asked = await ask(site);
    expect(asked.status, JSON.stringify(asked.json)).toBe(200);
    expect((await shown("manager", site.id))?.deletion).toMatchObject({
      state: "asked",
      reason: "It was a test.",
      keptUntil: null,
    });
    // Nothing changed yet; the site manager can't answer it, or ask twice.
    expect(await access(site)).toBe("open");
    expect((await answer(site, true, "manager")).status).toBe(403);
    expect((await ask(site)).json.error).toBe("already_asked");
    expect(
      (
        (await call("GET", "/api/notifications", "root")).json.notifications as { kind: string }[]
      ).some((i) => i.kind === "site_deletions_asked"),
    ).toBe(true);

    expect((await answer(site, true)).status).toBe(200);
    const trashed = await shown("manager", site.id);
    expect(trashed?.deletion?.state).toBe("trash");
    const days = (Date.parse(trashed?.deletion?.keptUntil ?? "") - Date.now()) / 86_400_000;
    expect(Math.round(days)).toBe(30);
    // Closed to visitors and to its people at once, their other site untouched.
    expect(await access(site)).toBe("restricted");
    const grants = (await loadAccess(w.db, w.a, w.manager))?.grants.map((g) => g.siteId);
    expect(grants).not.toContain(site.id);
    expect(grants).toContain(w.a1);
    const at = { organizationId: w.a, actor: actorOf(w.manager), siteId: site.id };
    expect((await w.service.readRecord(at, lamp as RecordId)).ok).toBe(false);
    expect(
      (await w.service.setSitePublicAccess(at, site.id, "open", { expectedVersion: 3 })).ok,
    ).toBe(false);
    expect((await call("PUT", `/api/sites/${site.id}`, "manager", { name: "x" })).status).not.toBe(
      200,
    );
    expect(await siteNames()).not.toContain(site.id);
    // Every row is still there.
    const kept = await w.db.rows(sql`SELECT 1 FROM public.records WHERE id = ${lamp}::uuid`);
    expect(kept).toHaveLength(1);

    expect((await restore(site, "manager")).status).toBe(200);
    expect(await access(site)).toBe("open");
    expect((await w.service.readRecord(at, lamp as RecordId)).ok).toBe(true);
    expect((await shown("manager", site.id))?.deletion).toBeNull();
    expect((await restore(site, "manager")).json.error).toBe("not_in_trash");
    // And by a system manager.
    await ask(site);
    await answer(site, true);
    expect((await restore(site, "root")).status).toBe(200);
  });

  it("is taken back by the site manager, or turned down, and can be asked for again", async () => {
    const site = await made();
    await ask(site);
    expect((await call("DELETE", `/api/managed-sites/${site.id}/deletion`, "manager")).status).toBe(
      200,
    );
    expect((await answer(site, true)).json.error).toBe("not_asked");
    await ask(site, "manager", "Really.");
    expect((await answer(site, false)).status).toBe(200);
    expect((await shown("manager", site.id))?.deletion?.state).toBe("refused");
    expect(await access(site)).toBe("restricted");
    expect((await ask(site)).status).toBe(200);
  });

  it("needs the name typed and a reason, from someone who manages that site", async () => {
    const site = await made();
    expect(codes(await ask({ ...site, name: "Something else" }))).toEqual(["name_differs"]);
    expect(codes(await ask(site, "manager", " "))).toEqual(["invalid_reason"]);
    const far = { id: w.a2, name: "x" };
    for (const other of [far, { id: w.b1, name: "x" }, { id: "nope", name: "x" }]) {
      expect((await ask(other)).status, other.id).toBe(404);
      expect((await restore(other, "manager")).status, other.id).toBe(404);
    }
    expect((await ask(site, "cataloger")).status).toBe(403);
    // Another organization's site isn't a system manager's from here either.
    expect((await ask({ id: w.b1, name: "x" }, "root")).status).toBe(404);
  });

  it("goes to the trash at once when a system manager asks", async () => {
    const site = await made();
    expect((await ask(site, "root")).status).toBe(200);
    expect((await shown("root", site.id))?.deletion?.state).toBe("trash");
    // Its site manager puts it back.
    expect((await restore(site, "manager")).status).toBe(200);
  });

  it("is a person's own to make and to delete, never Claude's", async () => {
    const site = await made();
    const at = {
      organizationId: w.a,
      actor: actorOf(w.manager),
      assistant: true,
      assistantVia: "connector",
    } as const;
    const before = (await siteNames()).length;
    expect(
      ok(await w.service.managedSites({ organizationId: w.a, actor: at.actor })).sites,
    ).not.toEqual([]);
    for (const refused of [
      await w.service.createSite(at, { name: "By Claude" }),
      await w.service.renameSite(at, { siteId: site.id, name: "By Claude" }),
      await w.service.askSiteDeletion(at, site.id, { name: site.name, reason: "x" }),
    ]) {
      expect(refused.ok).toBe(false);
    }
    expect((await siteNames()).length).toBe(before);
  });

  it("stays closed while it is in the trash, whoever opens it", async () => {
    const site = await made();
    await ask(site, "root");
    const at = { organizationId: w.a, actor: actorOf(w.root) };
    const now = ok(await w.service.readSitePublicAccess(at, site.id));
    const opened = await w.service.setSitePublicAccess(at, site.id, "open", {
      expectedVersion: now.version,
    });
    expect(opened).toMatchObject({ ok: false, issues: [{ code: "in_trash" }] });
    // And past the service, the database holds it.
    await expect(
      w.db.execute(sql`UPDATE public.site_public_access
        SET access = 'open', version = version + 1, changed_at = clock_timestamp()
        WHERE site_id = ${site.id}::uuid`),
    ).rejects.toMatchObject({ constraint: "site_public_access_trash" });
    expect(await access(site)).toBe("restricted");
  });

  it("is refused, saying why, while something outside the site depends on it", async () => {
    const site = await made();
    const series = await makeAs(w, w.a, site.id, {
      kind: "archival_unit",
      level: "series",
      title: "Invented series",
      templateKey: "t-unit",
      fields: {},
    });
    // Asked for while free, and checked again when it is approved: a loan, and
    // a record offered to another site.
    expect((await ask(site)).status).toBe(200);
    const loan = newRecordId();
    await w.db.transaction(async (q) => {
      await q.execute(sql`SET LOCAL session_replication_role = replica`);
      await q.execute(sql`
        INSERT INTO public.loans (organization_id, id, definition, number_key, created_by, updated_by)
        VALUES (${w.a}::uuid, ${loan}::uuid, ${JSON.stringify({
          id: loan,
          organizationId: w.a,
          direction: "out",
          status: "agreed",
          agentId: newRecordId(),
          items: [],
        })}::jsonb, 'invented-1', ${w.root}::uuid, ${w.root}::uuid)`);
      await q.execute(sql`
        INSERT INTO public.loan_records (organization_id, loan_id, record_id)
        VALUES (${w.a}::uuid, ${loan}::uuid, ${series}::uuid)`);
      await q.execute(sql`
        INSERT INTO public.record_shares
          (id, organization_id, record_id, target_organization_id, target_site_id, offered_by)
        VALUES (${newRecordId()}::uuid, ${w.a}::uuid, ${series}::uuid, ${w.a}::uuid,
          ${w.a2}::uuid, ${w.root}::uuid)`);
    });
    const no = await answer(site, true);
    expect(no.status).toBe(409);
    expect(codes(no).sort()).toEqual(["loans_open", "shared_elsewhere"]);
    expect((await shown("manager", site.id))?.deletion?.state).toBe("asked");
    expect((await ask(site, "root")).json.error).toBe("already_asked");
    // The loan closed and the sharing stopped, it goes.
    await w.db.transaction(async (q) => {
      await q.execute(sql`SET LOCAL session_replication_role = replica`);
      await q.execute(sql`UPDATE public.loans
        SET version = version + 1,
          definition = jsonb_set(definition, '{status}', '"closed"') WHERE id = ${loan}::uuid`);
      await q.execute(
        sql`UPDATE public.record_shares SET state = 'withdrawn', ended_by = ${w.root}::uuid,
          ended_at = clock_timestamp() WHERE record_id = ${series}::uuid`,
      );
    });
    expect((await answer(site, true)).status).toBe(200);
  });

  it("never takes the only site left open", async () => {
    // Organization B has one site.
    const db = w.db;
    await expect(
      (async () => {
        const { siteDeletionBlocks } = await import("@oculus/db/on-demand");
        return siteDeletionBlocks(db, w.b, w.b1);
      })(),
    ).resolves.toMatchObject({ last: true, loans: 0, shared: 0 });
  });

  it("leaves a role on every site with every other site, and nothing on this one", async () => {
    const site = await made();
    const everywhere = await w.member(w.a, `everywhere-${String((n += 1))}`);
    ok(
      await w.service.grantRole(
        { organizationId: w.a, actor: actorOf(w.root) },
        { userId: everywhere, role: "reviewer", siteId: null, scope: null },
      ),
    );
    const before = (await loadAccess(w.db, w.a, everywhere))?.grants.map((g) => g.siteId) ?? [];
    expect(before.includes(null) || before.includes(site.id)).toBe(true);
    await ask(site, "root");
    const open = (await loadAccess(w.db, w.a, everywhere))?.grants.map((g) => g.siteId) ?? [];
    expect(open).not.toContain(null);
    expect(open).not.toContain(site.id);
    expect(open).toEqual(expect.arrayContaining([w.a1, w.a2]));
    // Asked about in someone else's request, the same.
    expect(
      (await loadAccess(w.db, w.a, everywhere, { standing: true }))?.grants.some(
        (g) => g.siteId === null || g.siteId === site.id,
      ),
    ).toBe(false);
  });
});

describe("the database's own guards (1505, 1506)", () => {
  const deletion = (site: SiteId, by: UserId, state = "asked", decided: UserId | null = null) =>
    w.db.execute(sql`
      INSERT INTO public.site_deletions (organization_id, site_id, state, reason, asked_by,
        decided_by, decided_at, trashed_at, access_before)
      VALUES (${w.a}::uuid, ${site}::uuid, ${state}, 'Invented', ${by}::uuid, ${decided}::uuid,
        CASE WHEN ${decided}::uuid IS NOT NULL THEN clock_timestamp() END,
        CASE WHEN ${state} = 'trash' THEN clock_timestamp() END,
        CASE WHEN ${state} = 'trash' THEN 'open' END)`);
  it("hold any writer to who asks, who approves and the order", async () => {
    const site = await made();
    await expect(deletion(site.id, w.cataloger)).rejects.toMatchObject({
      constraint: "site_deletions_asked_by",
    });
    await expect(deletion(w.a2, w.manager)).rejects.toMatchObject({
      constraint: "site_deletions_asked_by",
    });
    await expect(deletion(site.id, w.manager, "trash", w.manager)).rejects.toMatchObject({
      constraint: "site_deletions_approved_by",
    });
    await deletion(site.id, w.manager);
    const move = (set: ReturnType<typeof sql>) =>
      w.db.execute(sql`UPDATE public.site_deletions SET ${set} WHERE site_id = ${site.id}::uuid`);
    await expect(
      move(sql`state = 'trash', decided_by = ${w.manager}::uuid, decided_at = clock_timestamp(),
        trashed_at = clock_timestamp(), access_before = 'open'`),
    ).rejects.toMatchObject({ constraint: "site_deletions_approved_by" });
    // Never back-dated, so the 30 days are 30 days.
    await expect(
      move(sql`state = 'trash', decided_by = ${w.root}::uuid, decided_at = clock_timestamp(),
        trashed_at = now() - interval '29 days', access_before = 'open'`),
    ).rejects.toMatchObject({ constraint: "site_deletions_trashed_now" });
    await move(sql`state = 'trash', decided_by = ${w.root}::uuid, decided_at = clock_timestamp(),
      trashed_at = clock_timestamp(), access_before = 'open'`);
    await expect(
      move(sql`trashed_at = clock_timestamp() - interval '31 days'`),
    ).rejects.toMatchObject({ constraint: "site_deletions_order" });
    await expect(
      w.db.execute(sql`DELETE FROM public.site_deletions WHERE site_id = ${site.id}::uuid`),
    ).rejects.toMatchObject({ constraint: "site_deletions_kept" });
  });

  it("let nobody make themselves site manager of a site they didn't just make", async () => {
    const site = await made();
    const grant = (siteId: SiteId, user: UserId) =>
      w.db.execute(sql`
        INSERT INTO public.role_assignments (organization_id, id, user_id, role, site_id, granted_by)
        VALUES (${w.a}::uuid, ${newRecordId()}::uuid, ${user}::uuid, 'site_manager',
          ${siteId}::uuid, ${w.manager}::uuid)`);
    for (const [siteId, user] of [
      [w.a2, w.manager],
      [w.a1, w.cataloger],
      // Theirs, but made in an earlier transaction.
      [site.id, w.cataloger],
    ] as const) {
      await expect(grant(siteId, user)).rejects.toMatchObject({
        constraint: "role_assignments_granted_by",
      });
    }
    await expect(
      w.db.execute(sql`INSERT INTO public.site_creations (organization_id, site_id, created_by)
        VALUES (${w.a}::uuid, ${w.a2}::uuid, ${w.manager}::uuid)`),
    ).rejects.toMatchObject({ constraint: "site_creations_now" });
    // Once removed, they don't put themselves back.
    const [held] = await w.db.rows<{ id: string }>(sql`
      SELECT id::text AS id FROM public.role_assignments
      WHERE user_id = ${w.manager}::uuid AND site_id = ${site.id}::uuid`);
    ok(await w.service.revokeRole({ organizationId: w.a, actor: actorOf(w.root) }, held?.id ?? ""));
    await expect(grant(site.id, w.manager)).rejects.toMatchObject({
      constraint: "role_assignments_granted_by",
    });
  });
});

// Last: it turns off the guards on records, to file one site's under another's.
describe("a site another site's records use (S-3350)", () => {
  it("is refused until they don't", async () => {
    const site = await made();
    const unit = (level: string, title: string, parentId?: string) =>
      makeAs(w, w.a, site.id, {
        kind: "archival_unit",
        level,
        title,
        templateKey: "t-unit",
        fields: {},
        ...(parentId === undefined ? {} : { parentId }),
      });
    const series = await unit("series", "Invented series");
    const child = await unit("file", "Invented folder", series);
    await w.db.execute(sql`ALTER TABLE public.records DISABLE TRIGGER USER`);
    const moveTo = (siteId: SiteId) =>
      w.db.execute(sql`UPDATE public.records SET site_id = ${siteId}::uuid
        WHERE id = ${child}::uuid`);
    await moveTo(w.a2);
    const refused = await ask(site);
    expect([refused.status, refused.json.error]).toEqual([409, "site_in_use"]);
    expect(codes(refused)).toEqual(["used_elsewhere"]);
    expect((await shown("manager", site.id))?.deletion).toBeNull();
    await moveTo(site.id);
    expect((await ask(site)).status).toBe(200);
  });
});
