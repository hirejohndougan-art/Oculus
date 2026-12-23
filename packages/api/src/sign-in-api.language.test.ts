// A person's own language in the admin (T-139a4, D-406): `PUT
// /api/me/language` keeps one Oculus has a catalog for, or null to follow
// the browser, for the signed-in person only; `/api/me` gives it back. A
// tag Oculus has no catalog for, a malformed one, extra keys, no session
// and no CSRF token are refused. Everything is invented.
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { csrfTokenFor } from "@oculus/core";
import type { FastifyInstance } from "fastify";
import { languageOfAddress, sql } from "@oculus/db";
import { testKeyring } from "../../db/src/second-factor.fixtures.js";
import { OCULUS_COOKIES } from "./cookies.js";
import { buildServer } from "./server.js";
import { signInRoutes } from "./sign-in-api.js";
import { CSRF_HEADER } from "./staff-api.js";
import { fullSession, makeWorld, type World } from "./staff-api.fixtures.js";
import { SAME_ORIGIN, TEST_ENV } from "./test-server.fixtures.js";

let w: World;
let app: FastifyInstance;
let token = "";
let otherToken = "";
let n = 0;

beforeAll(async () => {
  w = await makeWorld();
  app = await buildServer({
    env: TEST_ENV,
    routes: signInRoutes({
      db: w.db,
      keys: testKeyring(),
      service: w.service,
      deliverReset: () => Promise.resolve(),
      log: () => undefined,
    }),
  });
  token = (await fullSession(w.db, w.cataloger, w.a)).token;
  otherToken = (await fullSession(w.db, w.reader, w.a)).token;
}, 120_000);

afterAll(async () => {
  await app.close();
  await w.db.close();
  await w.testDb.drop();
});

function put(body: unknown, as = token, csrf = true) {
  n += 1;
  return app.inject({
    method: "PUT",
    url: "/api/me/language",
    remoteAddress: `192.0.2.${String(n % 250)}`,
    headers: {
      origin: SAME_ORIGIN.origin,
      "content-type": "application/json",
      ...(as === "" ? {} : { cookie: `${OCULUS_COOKIES.session}=${as}` }),
      ...(csrf && as !== "" ? { [CSRF_HEADER]: csrfTokenFor(as) ?? "" } : {}),
    },
    payload: JSON.stringify(body),
  });
}

async function meLanguage(as = token): Promise<unknown> {
  n += 1;
  const r = await app.inject({
    method: "GET",
    url: "/api/me",
    remoteAddress: `198.51.100.${String(n % 250)}`,
    headers: { cookie: `${OCULUS_COOKIES.session}=${as}` },
  });
  expect(r.statusCode).toBe(200);
  return r.json<{ language: unknown }>().language;
}

describe("a person's own language (PUT /api/me/language)", () => {
  it("follows the browser until chosen, then keeps the person's choice", async () => {
    expect(await meLanguage()).toBeNull();
    const r = await put({ language: "en" });
    expect(r.statusCode).toBe(200);
    expect(r.json()).toEqual({ language: "en" });
    expect(await meLanguage()).toBe("en");
    // Only their own: someone else still follows the browser.
    expect(await meLanguage(otherToken)).toBeNull();
    expect((await put({ language: null })).statusCode).toBe(200);
    expect(await meLanguage()).toBeNull();
  });

  it("refuses a language without a catalog, a malformed tag and extra keys", async () => {
    for (const language of ["xx", "EN", "en_US", "fr", "", 7, "en-" + "a".repeat(30)]) {
      const r = await put({ language });
      expect(r.statusCode, String(language)).toBe(422);
      expect(r.json<{ issues: { code: string }[] }>().issues[0]?.code).toBe("unknown_language");
    }
    expect((await put({})).statusCode).toBe(400);
    expect((await put({ language: "en", userId: w.reader })).statusCode).toBe(400);
    expect((await put(["en"])).statusCode).toBe(400);
  });

  it("takes a draft language only on a reviewer's install, and gives it for the person's emails (S-467)", async () => {
    expect((await put({ language: "es" })).statusCode).toBe(422);
    const main = app;
    app = await buildServer({
      env: TEST_ENV,
      routes: signInRoutes({
        db: w.db,
        keys: testKeyring(),
        service: w.service,
        deliverReset: () => Promise.resolve(),
        log: () => undefined,
        draftLanguages: true,
      }),
    });
    try {
      expect((await put({ language: "es" })).json()).toEqual({ language: "es" });
      expect((await put({ language: "fr" })).statusCode).toBe(422);
      expect(await meLanguage()).toBe("es");
      const [person] = await w.db.rows<{ email: string }>(
        sql`SELECT email FROM public.users WHERE id = ${w.cataloger}::uuid`,
      );
      expect(await languageOfAddress(w.db, person?.email ?? "")).toBe("es");
      expect(await languageOfAddress(w.db, "nobody@example.org")).toBeNull();
      expect((await put({ language: null })).statusCode).toBe(200);
      expect(await languageOfAddress(w.db, person?.email ?? "")).toBeNull();
    } finally {
      await app.close();
      app = main;
    }
  });

  it("needs a session and its CSRF token", async () => {
    expect((await put({ language: "en" }, "")).statusCode).toBe(401);
    expect((await put({ language: "en" }, token, false)).statusCode).toBe(403);
  });

  it("keeps only a language tag in the database", async () => {
    await expect(
      w.db.rows(sql`UPDATE public.users SET language = 'not a tag' WHERE id = ${w.reader}::uuid`),
    ).rejects.toThrow(/users_language_tag/);
  });
});
