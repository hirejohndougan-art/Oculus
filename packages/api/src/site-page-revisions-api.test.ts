// A builder page's revisions over the staff API (T-131c2, D-247): listed
// newest first, read with what changed since, restored into the pages'
// draft from the draft's version read (never live); the site's managers
// only, everyone else 404; CSRF and a precondition. Every name is invented.
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { csrfTokenFor, newSiteId, type OrganizationId, type UserId } from "@oculus/core";

import type { FastifyInstance } from "fastify";
import { OCULUS_COOKIES } from "./cookies.js";
import { buildServer } from "./server.js";
import { CSRF_HEADER, staffApiRoutes } from "./staff-api.js";
import {
  actorOf,
  ageSession,
  fullSession,
  makeWorld,
  ok,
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

const PAGE = "3c4f4c1e-3b5d-4e7f-8a9b-0c1d2e3f4a5b";

const layoutWith = (text: string) => ({
  sections: [
    {
      id: "sec001",
      kind: "section",
      children: [
        {
          id: "col001",
          kind: "column",
          span: { desktop: 12 },
          children: [
            { id: "wid001", kind: "widget", widget: "heading", settings: { level: 2, text } },
          ],
        },
      ],
    },
  ],
});

async function publish(text: string): Promise<void> {
  const as = { organizationId: w.a, actor: actorOf(w.root) };
  const draft = ok(await w.service.readSiteDesignDraft(as, w.a1));
  ok(
    await w.service.saveSitePagesDraft(
      as,
      w.a1,
      {
        pages: [
          { id: PAGE, title: "Visit", address: "/visit", blocks: [], layout: layoutWith(text) },
        ],
      },
      { expectedVersion: draft.pages?.version ?? 0 },
    ),
  );
  ok(await w.service.publishSiteDesign(as, w.a1));
}

describe("a builder page's revisions over HTTP", () => {
  it("lists, reads with its changes, and restores into the draft from the version read", async () => {
    await publish("Our hours");
    await publish("Opening hours");
    const base = `/api/sites/${w.a1}/pages/${PAGE}/revisions`;
    const list = await call("GET", base, { as: "manager" });
    expect(list.status).toBe(200);
    expect((list.json.revisions as { revision: number }[]).map((r) => r.revision)).toEqual([2, 1]);
    const one = await call("GET", `${base}/1`, { as: "manager" });
    expect([one.status, one.json.changes]).toEqual([
      200,
      [{ change: "changed", id: "wid001", kind: "widget", widget: "heading" }],
    ]);
    expect((await call("POST", `${base}/1/restore`, { as: "manager" })).status).toBe(428);
    const restored = await call("POST", `${base}/1/restore`, {
      as: "manager",
      headers: { "if-match": '"v2"' },
    });
    // The page's own version (T-208c).
    expect([restored.status, restored.json, restored.res.headers.etag]).toEqual([
      200,
      { version: 3 },
      '"v3"',
    ]);
    const again = await call("POST", `${base}/1/restore`, {
      as: "manager",
      headers: { "if-match": '"v2"' },
    });
    expect(again.status).toBe(412);
  });

  it("answers 404 for anyone else, another site, and a revision that isn't there; needs CSRF", async () => {
    for (const [who, site] of [
      ["cataloger", w.a1],
      ["manager", w.a2],
      ["stranger", w.a1],
      ["manager", newSiteId()],
    ] as const) {
      const url = `/api/sites/${site}/pages/${PAGE}/revisions`;
      expect([who, site, (await call("GET", url, { as: who })).status]).toEqual([who, site, 404]);
    }
    expect(
      (await call("GET", `/api/sites/${w.a1}/pages/${PAGE}/revisions/9`, { as: "manager" })).status,
    ).toBe(404);
    const noCsrf = await call("POST", `/api/sites/${w.a1}/pages/${PAGE}/revisions/1/restore`, {
      as: "manager",
      headers: { "if-match": '"v1"' },
      csrf: false,
    });
    expect(noCsrf.status).toBe(403);
  });
});
