// Read-only API keys (T-162b1, D-350): made and revoked by system managers
// only, after a recent sign-in, the secret shown once and only its hash
// kept; on the public record routes a valid key is counted per key at its
// scale, an unknown, malformed or other organization's key is 401, and a
// revoked key stops at the next read of the keys. Everything is invented.
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { csrfTokenFor, newSiteId } from "@oculus/core";
import {
  grantPublicReaderRole,
  openDatabase,
  sql,
  type Database,
  type Queryable,
} from "@oculus/db";
import type { FastifyInstance } from "fastify";
import { testServerUrl } from "../../db/src/test-database.fixtures.js";
import { OCULUS_COOKIES } from "./cookies.js";
import { ApiKeyBook, publicApiRoutes } from "./public-api.js";
import { checkPublicSites } from "./public-sites.js";
import { buildServer } from "./server.js";
import { CSRF_HEADER, SITE_HEADER, staffApiRoutes } from "./staff-api.js";
import {
  actorOf,
  fullSession,
  makeObject,
  makeWorld,
  ok,
  publishAs,
  staleReauth,
  type World,
} from "./staff-api.fixtures.js";
import { SAME_ORIGIN, TEST_ENV } from "./test-server.fixtures.js";

let w: World;
let staff: FastifyInstance;
let reader: Database;
let readerRole: string;
let published: string;
const tokens: Record<string, string> = {};
const logs: string[] = [];
const sessions: Record<string, string> = {};

async function withRole(q: Queryable, statement: string, role: string): Promise<void> {
  await q.rows(sql`SELECT set_config('oculus_test.role', ${role}, true),
                          set_config('oculus_test.statement', ${statement}, true)`);
  await q.execute(sql`DO $$ BEGIN
    EXECUTE format(current_setting('oculus_test.statement'), current_setting('oculus_test.role'));
  END $$`);
}

beforeAll(async () => {
  w = await makeWorld();
  staff = await buildServer({
    env: TEST_ENV,
    routes: staffApiRoutes({
      db: w.db,
      service: w.service,
      log: (r) => logs.push(JSON.stringify(r)),
    }),
  });
  for (const [name, user, org] of [
    ["root", w.root, w.a],
    ["rootB", w.root, w.b],
    ["cataloger", w.cataloger, w.a],
  ] as const) {
    const s = await fullSession(w.db, user, org);
    tokens[name] = s.token;
    sessions[name] = s.sessionId;
  }
  readerRole = `oculus_t162b_reader_${newSiteId().slice(0, 8)}`;
  const server = openDatabase(testServerUrl(), { max: 1 });
  try {
    await server.transaction((q) => withRole(q, "CREATE ROLE %I LOGIN", readerRole));
  } finally {
    await server.close();
  }
  await w.db.transaction((q) => grantPublicReaderRole(q, readerRole));
  const url = new URL(w.testDb.url);
  url.username = readerRole;
  reader = openDatabase(url.toString(), { max: 2 });
  ok(
    await w.service.saveDublinCoreMapping(
      { organizationId: w.a, actor: actorOf(w.root) },
      "t-object",
      { entries: [{ field: "rights", term: "rights" }] },
      { expectedVersion: 0 },
    ),
  );
  published = (await makeObject(w, w.a, w.a1, "An invented keyed lantern")).id;
  await publishAs(w, w.a, published);
}, 120_000);

afterAll(async () => {
  await staff.close();
  await reader.close();
  await w.db.close();
  await w.testDb.drop();
  const server = openDatabase(testServerUrl(), { max: 1 });
  try {
    await server.transaction((q) => withRole(q, "DROP ROLE IF EXISTS %I", readerRole));
  } finally {
    await server.close();
  }
});

async function call(method: "GET" | "POST", url: string, as: string, body?: unknown) {
  const token = tokens[as] ?? "";
  const res = await staff.inject({
    method,
    url,
    headers: {
      origin: SAME_ORIGIN.origin,
      [SITE_HEADER]: w.a1,
      cookie: `${OCULUS_COOKIES.session}=${token}`,
      [CSRF_HEADER]: csrfTokenFor(token) ?? "",
      ...(body === undefined ? {} : { "content-type": "application/json" }),
    },
    ...(body === undefined ? {} : { payload: JSON.stringify(body) }),
  });
  return { status: res.statusCode, json: res.json<Record<string, unknown>>(), body: res.body };
}

describe("API keys (T-162b1)", () => {
  let secret = "";
  let keyId = "";

  it("are made by a system manager only, after a recent sign-in; the secret shown once", async () => {
    expect((await call("GET", "/api/system/api-keys", "cataloger")).status).toBe(403);
    expect(
      (await call("POST", "/api/system/api-keys", "cataloger", { name: "Invented", confirm: true }))
        .status,
    ).toBe(403);
    expect(
      (await call("POST", "/api/system/api-keys", "root", { name: "Invented project" })).status,
    ).toBe(422);
    // A character the database can't keep is refused, not a fault (S-1500).
    const nul = { name: "Invented\u0000project", confirm: true };
    expect((await call("POST", "/api/system/api-keys", "root", nul)).status).toBe(422);
    const made = await call("POST", "/api/system/api-keys", "root", {
      name: "Invented county portal",
      rateScale: 2,
      confirm: true,
    });
    expect([made.status, made.body, logs]).toEqual([201, made.body, []]);
    secret = made.json.secret as string;
    keyId = (made.json.key as { id: string }).id;
    expect(secret).toMatch(/^ok_[A-Za-z0-9_-]{43}$/);
    const list = await call("GET", "/api/system/api-keys", "root");
    expect(list.status).toBe(200);
    expect(list.body).not.toContain(secret);
    expect(list.body).not.toContain(secret.slice(3, 20));
    expect((list.json.keys as { hint: string }[])[0]?.hint).toBe(secret.slice(-4));
    // Only the hash is kept.
    const [row] = await w.db.rows<{ key_hash: string }>(
      sql`SELECT key_hash FROM public.api_keys WHERE id = ${keyId}::uuid`,
    );
    expect(row?.key_hash).toMatch(/^[0-9a-f]{64}$/);
    expect(row?.key_hash).not.toContain(secret);
    // An old sign-in must sign in again first.
    await staleReauth(w.db, sessions.root ?? "", 3600);
    expect(
      (await call("POST", "/api/system/api-keys", "root", { name: "Late", confirm: true })).status,
    ).toBe(403);
    const fresh = await fullSession(w.db, w.root, w.a);
    tokens.root = fresh.token;
    sessions.root = fresh.sessionId;
  });

  it("on the public routes, count per key at its scale; a bad or other organization's key is 401", async () => {
    const sites = await checkPublicSites(w.db, reader, [
      { origin: "http://127.0.0.1", siteId: w.a1 },
    ]);
    let now = 1_000_000;
    const book = new ApiKeyBook({ db: w.db, limits: { public: 2 }, clock: () => now });
    // Before the keys are read, a key is ignored (counted by address).
    const app = await buildServer({
      env: { OCULUS_ORIGINS: "http://127.0.0.1" },
      routes: publicApiRoutes({
        db: reader,
        sites,
        rateLimits: { public: 2 },
        clock: () => now,
        apiKeys: book,
      }),
    });
    const get = (auth?: string) =>
      app.inject({
        method: "GET",
        url: `/records/${published}`,
        headers: { host: "127.0.0.1", ...(auth === undefined ? {} : { "x-oculus-api-key": auth }) },
      });
    try {
      expect((await get(secret)).statusCode).toBe(200);
      expect(await book.refresh()).toBe(true);
      // The address's two are used up; the key has its own four (scale 2).
      expect((await get()).statusCode).toBe(200);
      expect((await get()).statusCode).toBe(429);
      const keyed: number[] = [];
      for (let i = 0; i < 5; i++) keyed.push((await get(secret)).statusCode);
      expect(keyed).toEqual([200, 200, 200, 200, 429]);
      // A bad key is counted by its address first: once that is used up, 429.
      expect((await get("nonsense")).statusCode).toBe(429);
      now += 61_000;
      expect(await book.refresh()).toBe(true);
      for (const bad of [
        "ok_" + "A".repeat(43),
        "nonsense",
        `Bearer ${secret}`,
        `${secret} extra`,
      ]) {
        now += 61_000;
        const r = await get(bad);
        expect([bad, r.statusCode]).toEqual([bad, 401]);
        expect(r.body).not.toContain("lantern");
      }
      // Another organization's key on this site: 401.
      const other = await call("POST", "/api/system/api-keys", "rootB", {
        name: "Invented other library",
        confirm: true,
      });
      expect(other.status).toBe(201);
      await book.refresh();
      now += 61_000;
      await book.refresh();
      expect((await get(other.json.secret as string)).statusCode).toBe(401);
      // Revoked: 401 from the next read of the keys; revoking twice is 404.
      expect(
        (await call("POST", `/api/system/api-keys/${keyId}/revoke`, "root", { confirm: true }))
          .status,
      ).toBe(200);
      expect(
        (await call("POST", `/api/system/api-keys/${keyId}/revoke`, "root", { confirm: true }))
          .status,
      ).toBe(404);
      now += 61_000;
      await book.refresh();
      expect((await get(secret)).statusCode).toBe(401);
      // Not read for over five minutes: no key is trusted or refused, the
      // address counts (a revoked key can't live on while reads fail).
      now += 400_000;
      expect((await get(secret)).statusCode).toBe(200);
    } finally {
      await app.close();
    }
  });

  it("the database keeps keys: never deleted, only revoked once, never restored", async () => {
    await expect(
      w.db.execute(sql`DELETE FROM public.api_keys WHERE id = ${keyId}::uuid`),
    ).rejects.toThrow();
    await expect(
      w.db.execute(
        sql`UPDATE public.api_keys SET revoked_at = NULL, revoked_by = NULL WHERE id = ${keyId}::uuid`,
      ),
    ).rejects.toThrow();
    await expect(
      w.db.execute(sql`UPDATE public.api_keys SET rate_scale = 10 WHERE id = ${keyId}::uuid`),
    ).rejects.toThrow();
  });

  it("are in the organization's change log, for system managers only (S-356)", async () => {
    const made = await call("POST", "/api/system/api-keys", "root", {
      name: "Invented audit portal",
      confirm: true,
    });
    expect(made.status).toBe(201);
    const id = (made.json.key as { id: string }).id;
    const secretMade = made.json.secret as string;
    expect(
      (await call("POST", `/api/system/api-keys/${id}/revoke`, "root", { confirm: true })).status,
    ).toBe(200);
    const page = ok(
      await w.service.auditTrail({ organizationId: w.a, actor: actorOf(w.root) }, {}),
    );
    const trail = { body: JSON.stringify(page) };
    const mine = page.entries
      .filter((e) => e.type === "api_key" && e.eventId === id)
      .map((e) => (e.type === "api_key" ? [e.kind, e.name, e.hint] : []));
    expect(mine).toEqual([
      ["revoked", "Invented audit portal", secretMade.slice(-4)],
      ["made", "Invented audit portal", secretMade.slice(-4)],
    ]);
    // Never the secret or its hash.
    expect(trail.body).not.toContain(secretMade);
    const [row] = await w.db.rows<{ key_hash: string }>(
      sql`SELECT key_hash FROM public.api_keys WHERE id = ${id}::uuid`,
    );
    expect(trail.body).not.toContain(row?.key_hash ?? "none");
    // Paging past a key's entry works (review): one entry a page, from the newest.
    const first = ok(
      await w.service.auditTrail({ organizationId: w.a, actor: actorOf(w.root) }, { limit: 1 }),
    );
    expect(first.entries[0]?.type).toBe("api_key");
    expect(first.next).not.toBeNull();
    const second = ok(
      await w.service.auditTrail(
        { organizationId: w.a, actor: actorOf(w.root) },
        { limit: 1, after: first.next },
      ),
    );
    const next = second.entries[0];
    expect(next?.type === "api_key" ? next.kind : undefined).toBe("made");
    // Not for anyone else, and not in another organization's log.
    const cataloger = await w.service.auditTrail(
      { organizationId: w.a, actor: actorOf(w.cataloger) },
      {},
    );
    expect(JSON.stringify(cataloger)).not.toContain(id);
    const other = ok(
      await w.service.auditTrail({ organizationId: w.b, actor: actorOf(w.root) }, {}),
    );
    expect(JSON.stringify(other)).not.toContain(id);
  });
});
