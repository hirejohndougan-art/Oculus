/**
 * The staff API over a test world with a caller for each invented person
 * (chat L2's tests: S-633, T-176b2, T-176c): sessions, CSRF and origin
 * headers in place, so a test says only who asks for what.
 */
import { csrfTokenFor, type OrganizationId, type UserId } from "@oculus/core";
import type { FastifyInstance } from "fastify";
import { OCULUS_COOKIES } from "./cookies.js";
import { buildServer } from "./server.js";
import { CSRF_HEADER, SITE_HEADER, staffApiRoutes, type StaffApiOptions } from "./staff-api.js";
import { fullSession, makeWorld, type World } from "./staff-api.fixtures.js";
import { SAME_ORIGIN, TEST_ENV } from "./test-server.fixtures.js";

export type PersonName =
  "root" | "manager" | "cataloger" | "reader" | "other" | "stranger" | "donor";

/** A reply, its JSON as the parts (`J`) a test file reads, checked by its expectations. */
export interface StaffReply<J = unknown> {
  readonly status: number;
  readonly body: string;
  readonly headers: Readonly<Record<string, unknown>>;
  readonly json: J;
}

export interface StaffCaller<J = unknown> {
  readonly w: World;
  readonly app: FastifyInstance;
  call(
    method: "GET" | "POST" | "PUT" | "DELETE",
    url: string,
    as: PersonName,
    body?: unknown,
  ): Promise<StaffReply<J>>;
  close(): Promise<void>;
}

export async function makeStaffCaller<J = unknown>(
  options: Partial<StaffApiOptions> | ((w: World) => Partial<StaffApiOptions>) = {},
): Promise<StaffCaller<J>> {
  const w = await makeWorld();
  const app = await buildServer({
    env: TEST_ENV,
    routes: staffApiRoutes({
      db: w.db,
      service: w.service,
      log: () => undefined,
      ...(typeof options === "function" ? options(w) : options),
    }),
  });
  const people: readonly [PersonName, UserId, OrganizationId, string][] = [
    ["root", w.root, w.a, w.a1],
    ["manager", w.manager, w.a, w.a1],
    ["cataloger", w.cataloger, w.a, w.a1],
    ["reader", w.reader, w.a, w.a1],
    ["other", w.other, w.a, w.a2],
    ["donor", w.donor, w.a, w.a1],
    ["stranger", w.stranger, w.b, w.b1],
  ];
  const sessions = new Map<PersonName, { token: string; site: string }>();
  for (const [name, user, org, site] of people) {
    sessions.set(name, { token: (await fullSession(w.db, user, org)).token, site });
  }
  return {
    w,
    app,
    async call(method, url, as, body) {
      const { token, site } = sessions.get(as) ?? { token: "", site: "" };
      const res = await app.inject({
        method,
        url,
        headers: {
          origin: SAME_ORIGIN.origin,
          [SITE_HEADER]: site,
          cookie: `${OCULUS_COOKIES.session}=${token}`,
          [CSRF_HEADER]: csrfTokenFor(token) ?? "",
          ...(body === undefined ? {} : { "content-type": "application/json" }),
        },
        ...(body === undefined ? {} : { payload: JSON.stringify(body) }),
      });
      let json: unknown;
      try {
        json = res.json();
      } catch {
        // A page, a PDF or a picture.
      }
      return { status: res.statusCode, body: res.body, headers: res.headers, json: json as J };
    },
    async close() {
      await app.close();
      await w.db.close();
      await w.testDb.drop();
    },
  };
}

export const codesOf = (r: StaffReply): string[] =>
  ((r.json as { issues?: { code: string }[] }).issues ?? []).map((i) => i.code);
