// A public site's languages over the staff API (T-139a4b, D-611): English
// alone by default (version 0); changed by the site's manager or a system
// manager from the version read, logged in the audit trail; anyone else,
// another site and none answer 404 alike; only languages with a catalog, the
// default among them; CSRF and a precondition. And what the public side
// reads: nothing until a site changes them, then the languages and default
// only. Every name is invented.
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { csrfTokenFor, newSiteId, type OrganizationId, type UserId } from "@oculus/core";
import { readAuditTrail, readPublicSiteLook, sql } from "@oculus/db";
import type { FastifyInstance } from "fastify";
import { OCULUS_COOKIES } from "./cookies.js";
import { buildServer } from "./server.js";
import { CSRF_HEADER, staffApiRoutes } from "./staff-api.js";
import { ageSession, fullSession, makeWorld, type World } from "./staff-api.fixtures.js";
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
  const make = async (name: string, user: UserId, org: OrganizationId) => {
    tokens[name] = (await fullSession(w.db, user, org)).token;
  };
  await make("root", w.root, w.a);
  await make("manager", w.manager, w.a);
  await make("cataloger", w.cataloger, w.a);
  await make("stranger", w.stranger, w.b);
  const stale = await fullSession(w.db, w.manager, w.a);
  await ageSession(w.db, stale.sessionId, 11 * 60);
  tokens.stale = stale.token;
}, 120_000);

afterAll(async () => {
  await app.close();
  await w.db.close();
  await w.testDb.drop();
});

async function call(
  method: string,
  url: string,
  c: { as?: string; body?: unknown; headers?: Record<string, string>; csrf?: boolean } = {},
) {
  const token = c.as === undefined ? undefined : tokens[c.as];
  const headers: Record<string, string> = { origin: SAME_ORIGIN.origin, ...c.headers };
  if (token !== undefined) headers.cookie = `${OCULUS_COOKIES.session}=${token}`;
  if ((c.csrf ?? method !== "GET") && token !== undefined) {
    headers[CSRF_HEADER] = csrfTokenFor(token) ?? "";
  }
  let payload: string | undefined;
  if (c.body !== undefined) {
    payload = JSON.stringify(c.body);
    headers["content-type"] = "application/json";
  }
  const res = await app.inject({
    method: method as "GET",
    url,
    headers,
    ...(payload === undefined ? {} : { payload }),
  });
  let json: Record<string, unknown> = {};
  try {
    json = JSON.parse(res.body) as Record<string, unknown>;
  } catch {
    // Not JSON.
  }
  return { status: res.statusCode, json, res };
}

describe("a site's languages over HTTP", () => {
  it("are English alone by default, and changed by the site's manager or a system manager from the version read, logged", async () => {
    const url = `/api/sites/${w.a1}/languages`;
    const first = await call("GET", url, { as: "manager" });
    expect([first.status, first.json]).toEqual([
      200,
      { offered: ["en"], default: "en", version: 0, choices: ["en", "es"], awaitingReview: ["es"] },
    ]);
    expect((await readPublicSiteLook(w.db, w.a, w.a1))?.languages).toBeNull();
    const body = { offered: ["en", "es"], default: "es" };
    expect((await call("PUT", url, { as: "manager", body })).status).toBe(428);
    // A setting of the site's own pages: no recent sign-in needed.
    const saved = await call("PUT", url, { as: "stale", headers: { "if-none-match": "*" }, body });
    expect([saved.status, saved.json, saved.res.headers.etag]).toEqual([
      200,
      {
        offered: ["en", "es"],
        default: "es",
        version: 1,
        choices: ["en", "es"],
        awaitingReview: ["es"],
      },
      '"v1"',
    ]);
    expect((await readPublicSiteLook(w.db, w.a, w.a1))?.languages).toEqual({
      offered: ["en", "es"],
      default: "es",
    });
    // The other site keeps its own (none).
    expect((await readPublicSiteLook(w.db, w.a, w.a2))?.languages).toBeNull();
    const conflict = await call("PUT", url, {
      as: "manager",
      headers: { "if-match": '"v7"' },
      body: { offered: ["en"], default: "en" },
    });
    expect(conflict.status).toBe(412);
    for (const bad of [
      { offered: ["fr"], default: "fr" },
      { offered: ["en", "en"], default: "en" },
      { offered: ["en"], default: "es" },
      { offered: [], default: "en" },
      { offered: "en", default: "en" },
      { offered: ["en"], default: "en", extra: 1 },
      {},
    ]) {
      const refused = await call("PUT", url, {
        as: "manager",
        headers: { "if-match": '"v1"' },
        body: bad,
      });
      expect([JSON.stringify(bad), refused.status]).toEqual([JSON.stringify(bad), 422]);
    }
    const back = await call("PUT", url, {
      as: "root",
      headers: { "if-match": '"v1"' },
      body: { offered: ["en"], default: "en" },
    });
    expect([back.status, back.res.headers.etag]).toEqual([200, '"v2"']);
    expect((await readPublicSiteLook(w.db, w.a, w.a1))?.languages).toEqual({
      offered: ["en"],
      default: "en",
    });
    const trail = await readAuditTrail(w.db, w.a, { records: "all", people: "all" }, { limit: 50 });
    const lines = trail.entries.flatMap((e) =>
      e.type === "site_languages" ? [[e.offered, e.default, e.siteId, e.version]] : [],
    );
    expect(lines).toEqual([
      [["en"], "en", w.a1, 2],
      [["en", "es"], "es", w.a1, 1],
    ]);
    // A page of one line, then the next by its cursor (`sl`).
    const one = await readAuditTrail(w.db, w.a, { records: "all", people: "all" }, { limit: 1 });
    expect(one.entries[0]?.type).toBe("site_languages");
    expect(one.next).toBeDefined();
    const next = await readAuditTrail(
      w.db,
      w.a,
      { records: "all", people: "all" },
      { limit: 1, ...(typeof one.next === "string" ? { after: one.next } : {}) },
    );
    expect(next.entries[0]?.type).toBe("site_languages");
    const scoped = await readAuditTrail(
      w.db,
      w.a,
      { records: [w.a1], people: [w.a1] },
      { limit: 50 },
    );
    expect(scoped.entries.some((e) => e.type === "site_languages")).toBe(false);
  });

  it("answers 404 for anyone else, another site and none, and needs CSRF", async () => {
    for (const [who, site] of [
      ["cataloger", w.a1],
      ["manager", w.a2],
      ["stranger", w.a1],
      ["manager", newSiteId()],
    ] as const) {
      const url = `/api/sites/${site}/languages`;
      expect([who, site, (await call("GET", url, { as: who })).status]).toEqual([who, site, 404]);
      const put = await call("PUT", url, {
        as: who,
        headers: { "if-none-match": "*" },
        body: { offered: ["en"], default: "en" },
      });
      expect([who, site, put.status]).toEqual([who, site, 404]);
    }
    const noCsrf = await call("PUT", `/api/sites/${w.a1}/languages`, {
      as: "manager",
      headers: { "if-match": '"v2"' },
      body: { offered: ["en"], default: "en" },
      csrf: false,
    });
    expect(noCsrf.status).toBe(403);
  });

  it("the database keeps only well-formed tags, the log can't be changed, and the public function gives the languages only", async () => {
    await expect(
      w.db.execute(
        sql`UPDATE public.site_languages SET offered = ARRAY['EN']::text[], default_language = 'EN', version = version + 1, changed_at = clock_timestamp()`,
      ),
    ).rejects.toThrow(/site_languages_tags/);
    await expect(
      w.db.execute(
        sql`UPDATE public.site_languages SET default_language = 'es', version = version + 1, changed_at = clock_timestamp()`,
      ),
    ).rejects.toThrow(/site_languages_tags/);
    await expect(
      w.db.execute(sql`UPDATE public.site_language_events SET default_language = 'en'`),
    ).rejects.toThrow(/never changed or emptied/);
    await expect(w.db.execute(sql`DELETE FROM public.site_language_events`)).rejects.toThrow(
      /never changed or emptied/,
    );
    const [none] = await w.db.rows<{ languages: unknown }>(
      sql`SELECT public.public_site_languages(${w.a}::uuid, ${w.a2}::uuid) AS languages`,
    );
    expect(none?.languages).toBeNull();
    const [some] = await w.db.rows<{ languages: unknown }>(
      sql`SELECT public.public_site_languages(${w.a}::uuid, ${w.a1}::uuid) AS languages`,
    );
    expect(some?.languages).toEqual({ offered: ["en"], default: "en" });
  });
});
