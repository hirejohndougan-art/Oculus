// The page builder's library over the staff API (T-131l, D-511): a site's
// saved sections and pages, listed, saved (checked like any builder page)
// and deleted by its managers only, everyone else 404; CSRF on changes.
// Every name is invented.
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { csrfTokenFor, newSiteId, type OrganizationId, type UserId } from "@oculus/core";

import type { FastifyInstance } from "fastify";
import { OCULUS_COOKIES } from "./cookies.js";
import { buildServer } from "./server.js";
import { CSRF_HEADER, staffApiRoutes } from "./staff-api.js";
import { fullSession, makeWorld, type World } from "./staff-api.fixtures.js";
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
  await make("manager", w.manager, w.a);
  await make("cataloger", w.cataloger, w.a);
  await make("stranger", w.stranger, w.b);
}, 120_000);

afterAll(async () => {
  await app.close();
  await w.db.close();
  await w.testDb.drop();
});

async function call(
  method: string,
  url: string,
  c: { as?: string; body?: unknown; csrf?: boolean } = {},
) {
  const token = c.as === undefined ? undefined : tokens[c.as];
  const headers: Record<string, string> = { origin: SAME_ORIGIN.origin };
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
  return { status: res.statusCode, json };
}

const section = (id: string, text: string) => ({
  id: `sec${id}`,
  kind: "section",
  children: [
    {
      id: `col${id}`,
      kind: "column",
      span: { desktop: 12 },
      children: [
        { id: `wid${id}`, kind: "widget", widget: "heading", settings: { level: 2, text } },
      ],
    },
  ],
});

describe("the page builder's library over HTTP", () => {
  it("saves, lists and deletes a site's sections and pages", async () => {
    const base = `/api/sites/${w.a1}/builder-templates`;
    const saved = await call("POST", base, {
      as: "manager",
      body: {
        name: "Opening hours",
        kind: "section",
        layout: { sections: [section("001", "Hours")] },
      },
    });
    expect(saved.status).toBe(201);
    const page = await call("POST", base, {
      as: "manager",
      body: {
        name: "Visit page",
        kind: "page",
        layout: { sections: [section("001", "Visit"), section("002", "Find us")] },
      },
    });
    expect(page.status).toBe(201);
    const list = await call("GET", base, { as: "manager" });
    expect(list.status).toBe(200);
    const templates = list.json.templates as { id: string; name: string; kind: string }[];
    expect(templates.map((t) => [t.name, t.kind])).toEqual([
      ["Visit page", "page"],
      ["Opening hours", "section"],
    ]);
    const gone = await call("DELETE", `${base}/${String(saved.json.id)}`, { as: "manager" });
    expect([gone.status, gone.json]).toEqual([200, { deleted: true }]);
    expect(
      (await call("DELETE", `${base}/${String(saved.json.id)}`, { as: "manager" })).status,
    ).toBe(404);
    const after = await call("GET", base, { as: "manager" });
    expect((after.json.templates as unknown[]).length).toBe(1);
  });

  it("checks a template as it checks any builder page", async () => {
    const base = `/api/sites/${w.a1}/builder-templates`;
    // Words are only ever text; an unknown widget or a style outside the theme's is refused.
    const widget = section("003", "Hours");
    const bad = JSON.parse(JSON.stringify(widget)) as typeof widget;
    (bad.children[0]?.children[0] as Record<string, unknown>).widget = "script";
    const markup = await call("POST", base, {
      as: "manager",
      body: { name: "Bad", kind: "section", layout: { sections: [bad] } },
    });
    expect(markup.status).toBe(422);
    const two = await call("POST", base, {
      as: "manager",
      body: {
        name: "Two",
        kind: "section",
        layout: { sections: [section("004", "A"), section("005", "B")] },
      },
    });
    expect(two.status).toBe(422);
    const badName = await call("POST", base, {
      as: "manager",
      body: { name: "a\u0000b", kind: "page", layout: { sections: [section("006", "A")] } },
    });
    expect(badName.status).toBe(422);
    const style = await call("POST", base, {
      as: "manager",
      body: {
        name: "Extra",
        kind: "page",
        layout: { sections: [{ ...section("007", "A"), style: { desktop: { css: "x" } } }] },
      },
    });
    expect(style.status).toBe(422);
  });

  it("answers 404 for anyone else and another site; needs CSRF", async () => {
    for (const [who, site] of [
      ["cataloger", w.a1],
      ["manager", w.a2],
      ["stranger", w.a1],
      ["manager", newSiteId()],
    ] as const) {
      const url = `/api/sites/${site}/builder-templates`;
      expect([who, site, (await call("GET", url, { as: who })).status]).toEqual([who, site, 404]);
    }
    const noCsrf = await call("POST", `/api/sites/${w.a1}/builder-templates`, {
      as: "manager",
      body: { name: "X", kind: "page", layout: { sections: [section("008", "A")] } },
      csrf: false,
    });
    expect(noCsrf.status).toBe(403);
  });
});
