/**
 * What the tests of conditions, care and emergencies share (S-555 and its
 * neighbours): the staff API over a test world, a caller for each invented
 * person, and invented records and storage places.
 */
import { csrfTokenFor, type OrganizationId, type UserId } from "@oculus/core";
import type { FastifyInstance } from "fastify";
import { OCULUS_COOKIES } from "./cookies.js";
import { buildServer } from "./server.js";
import { CSRF_HEADER, SITE_HEADER, staffApiRoutes, type StaffApiOptions } from "./staff-api.js";
import { fullSession, makeWorld, ok, type World } from "./staff-api.fixtures.js";
import { SAME_ORIGIN, TEST_ENV } from "./test-server.fixtures.js";

export type PersonName = "root" | "manager" | "cataloger" | "reader" | "other" | "stranger";

export interface Reply {
  readonly status: number;
  readonly body: string;
  readonly headers: Readonly<Record<string, unknown>>;
  readonly json: Record<string, unknown>;
}

export interface CareWorld {
  readonly w: World;
  call(method: "GET" | "POST" | "PUT", url: string, as: PersonName, body?: unknown): Promise<Reply>;
  /** The same, on a server with these options (mail, say). */
  callOn(
    app: FastifyInstance,
    method: "GET" | "POST" | "PUT",
    url: string,
    as: PersonName,
    body?: unknown,
  ): Promise<Reply>;
  server(options: Partial<StaffApiOptions>): Promise<FastifyInstance>;
  record(siteId: World["a1"], title: string, extra?: Record<string, unknown>): Promise<string>;
  place(name: string, extra?: Record<string, unknown>): Promise<string>;
  /** Moves a record into a place today. */
  put(recordId: string, locationId: string): Promise<void>;
  today(): Promise<string>;
  close(): Promise<void>;
}

export async function makeCareWorld(): Promise<CareWorld> {
  const w = await makeWorld();
  const apps: FastifyInstance[] = [];
  const server = async (options: Partial<StaffApiOptions>) => {
    const app = await buildServer({
      env: TEST_ENV,
      routes: staffApiRoutes({ db: w.db, service: w.service, log: () => undefined, ...options }),
    });
    apps.push(app);
    return app;
  };
  const app = await server({});
  const tokens: Record<string, string> = {};
  const signIn = async (name: PersonName, user: UserId, org: OrganizationId) => {
    tokens[name] = (await fullSession(w.db, user, org)).token;
  };
  await signIn("root", w.root, w.a);
  await signIn("manager", w.manager, w.a);
  await signIn("cataloger", w.cataloger, w.a);
  await signIn("reader", w.reader, w.a);
  await signIn("other", w.other, w.a);
  await signIn("stranger", w.stranger, w.b);
  const me = { organizationId: w.a, actor: `user:${w.root}` };
  ok(
    await w.service.saveTemplate(
      me,
      {
        key: "t-care",
        label: "Any",
        appliesTo: ["object", "agent", "digital_asset", "archival_unit"],
        fields: [
          {
            key: "note",
            label: "Note",
            kind: "text",
            visibility: "public",
            required: false,
            repeatable: false,
            inherited: false,
          },
        ],
      },
      { expectedVersion: 0 },
    ),
  );

  const callOn: CareWorld["callOn"] = async (on, method, url, as, body) => {
    const token = tokens[as] ?? "";
    const res = await on.inject({
      method,
      url,
      headers: {
        origin: SAME_ORIGIN.origin,
        [SITE_HEADER]: as === "other" ? w.a2 : as === "stranger" ? w.b1 : w.a1,
        cookie: `${OCULUS_COOKIES.session}=${token}`,
        [CSRF_HEADER]: csrfTokenFor(token) ?? "",
        ...(body === undefined ? {} : { "content-type": "application/json" }),
      },
      ...(body === undefined ? {} : { payload: JSON.stringify(body) }),
    });
    let json: Record<string, unknown> = {};
    try {
      json = res.json<Record<string, unknown>>();
    } catch {
      // A PDF or a CSV.
    }
    return { status: res.statusCode, body: res.body, headers: res.headers, json };
  };

  return {
    w,
    server,
    callOn,
    call: (method, url, as, body) => callOn(app, method, url, as, body),
    record: async (siteId, title, extra = {}) =>
      ok(
        await w.service.createRecord(
          { ...me, siteId },
          {
            templateKey: "t-care",
            fields: {},
            kind: "object",
            title,
            ...extra,
          },
        ),
      ).record.id,
    place: async (name, extra = {}) =>
      ok(
        await w.service.saveStorageLocation(
          me,
          null,
          { siteId: w.a1, kind: "storage", level: 0, name, ...extra },
          { expectedVersion: 0 },
        ),
      ).location.id,
    put: async (recordId, locationId) => {
      ok(
        await w.service.recordMove(me, {
          recordId,
          locationId,
          movedOn: "2026-01-02",
          reason: "placement",
        }),
      );
    },
    today: async () => {
      const list = await callOn(app, "GET", "/api/care-tasks", "root");
      return list.json.today as string;
    },
    close: async () => {
      for (const a of apps) await a.close();
      await w.db.close();
      await w.testDb.drop();
    },
  };
}

export const codesOf = (r: Reply): string[] =>
  ((r.json.issues ?? []) as { code: string }[]).map((i) => i.code);
