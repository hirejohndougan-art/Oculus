// The desktop version's sign-in without a code over HTTP (T-105b, D-216):
// only from the launcher's server (`desktop: true`), only on a database with
// the owner's mark, only for someone with no two-step set-up; re-entering
// the password without a code likewise. Every person is invented.
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import type { UserId } from "@oculus/core";
import { markDesktopInstall, sql, unmarkDesktopInstall } from "@oculus/db";
import type { FastifyInstance, LightMyRequestResponse } from "fastify";
import { TEST_PASSWORD } from "../../service/src/people.fixtures.js";
import { giveTestFactor, testKeyring } from "../../db/src/second-factor.fixtures.js";
import { OCULUS_COOKIES } from "./cookies.js";
import { buildServer } from "./server.js";
import { signInRoutes } from "./sign-in-api.js";
import { CSRF_HEADER, staffApiRoutes } from "./staff-api.js";
import { makeWorld, type World } from "./staff-api.fixtures.js";
import { SAME_ORIGIN, TEST_ENV } from "./test-server.fixtures.js";

const keys = testKeyring();
let w: World;
let desktop: FastifyInstance;
let server: FastifyInstance;
let nextAddress = 0;

function address(): string {
  nextAddress += 1;
  return `203.0.113.${String(1 + (nextAddress % 250))}`;
}

function post(
  app: FastifyInstance,
  path: string,
  body: unknown,
  call: { cookie?: string; csrf?: string } = {},
): Promise<LightMyRequestResponse> {
  const headers: Record<string, string> = {
    "content-type": "application/json",
    origin: SAME_ORIGIN.origin,
  };
  if (call.cookie !== undefined) headers.cookie = `${OCULUS_COOKIES.session}=${call.cookie}`;
  if (call.csrf !== undefined) headers[CSRF_HEADER] = call.csrf;
  return app.inject({
    method: "POST",
    url: path,
    headers,
    payload: JSON.stringify(body),
    remoteAddress: address(),
  });
}

function cookieOf(response: LightMyRequestResponse): string | undefined {
  const header = response.headers["set-cookie"];
  const text = Array.isArray(header) ? header[0] : header;
  return /^__Host-oculus_session=([A-Za-z0-9_-]+);/.exec(text ?? "")?.[1];
}

async function password(app: FastifyInstance, userId: UserId) {
  const rows = await w.db.rows<{ email: string }>(
    sql`SELECT email FROM public.users WHERE id = ${userId}::uuid`,
  );
  const response = await post(app, "/api/sign-in", {
    email: rows[0]?.email ?? "",
    password: TEST_PASSWORD,
  });
  expect(response.statusCode).toBe(200);
  return {
    cookie: cookieOf(response) ?? "",
    csrf: response.json<{ csrfToken: string }>().csrfToken,
    next: response.json<{ next: string }>().next,
  };
}

beforeAll(async () => {
  w = await makeWorld();
  const routes = (isDesktop: boolean) => [
    ...staffApiRoutes({ db: w.db, service: w.service, log: () => undefined }),
    ...signInRoutes({
      db: w.db,
      keys,
      service: w.service,
      deliverReset: () => Promise.resolve(),
      log: () => undefined,
      ...(isDesktop ? { desktop: true } : {}),
    }),
  ];
  desktop = await buildServer({ env: TEST_ENV, routes: routes(true) });
  server = await buildServer({ env: TEST_ENV, routes: routes(false) });
}, 120_000);

afterAll(async () => {
  await desktop.close();
  await server.close();
  await w.db.close();
  await w.testDb.drop();
});

describe("signing in on the desktop version", () => {
  it("asks for two-step sign-in while the database has no desktop mark, even from the launcher", async () => {
    const person = await w.member(w.a, "Invented Unmarked Person");
    const waiting = await password(desktop, person);
    expect(waiting.next).toBe("set_up");
    const refused = await post(desktop, "/api/sign-in/desktop", {}, waiting);
    expect(refused.statusCode).toBe(409);
    expect(refused.json()).toEqual({ error: "code_required" });
  });

  it("signs in someone with no set-up with the password alone, only from the launcher", async () => {
    await markDesktopInstall(w.db);
    try {
      const person = await w.member(w.a, "Invented Desktop Person");
      // npm run admin's routes never skip it, mark or not.
      const onServer = await password(server, person);
      expect(onServer.next).toBe("set_up");
      expect((await post(server, "/api/sign-in/desktop", {}, onServer)).statusCode).toBe(404);

      const waiting = await password(desktop, person);
      expect(waiting.next).toBe("desktop");
      const done = await post(desktop, "/api/sign-in/desktop", {}, waiting);
      expect(done.statusCode).toBe(200);
      const cookie = cookieOf(done) ?? "";
      const csrf = done.json<{ session: { csrfToken: string } }>().session.csrfToken;
      // Re-entering the password: no code from the launcher, a 400 elsewhere.
      expect(
        (await post(server, "/api/reauthenticate", { password: TEST_PASSWORD }, { cookie, csrf }))
          .statusCode,
      ).toBe(400);
      const again = await post(
        desktop,
        "/api/reauthenticate",
        { password: TEST_PASSWORD },
        { cookie, csrf },
      );
      expect(again.statusCode).toBe(200);

      // Someone who set up a second step is asked for it.
      const careful = await w.member(w.a, "Invented Careful Person");
      await giveTestFactor(w.db, keys, careful, 2);
      const asked = await password(desktop, careful);
      expect(asked.next).toBe("code");
      const refused = await post(desktop, "/api/sign-in/desktop", {}, asked);
      expect(refused.statusCode).toBe(409);
      expect(refused.json()).toEqual({ error: "code_required" });
    } finally {
      await unmarkDesktopInstall(w.db);
    }
  });
});
