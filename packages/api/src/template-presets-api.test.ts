// Starting a template from a built-in preset (T-137b, D-292):
// `GET /api/template-presets` lists them for anyone who may read templates;
// `POST /api/template-presets/:preset` makes a new template under a key with
// the preset's Dublin Core mapping beside it, for system managers only, with
// a recent sign-in, and never over an existing template. Every person is
// invented.
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { csrfTokenFor, STANDARD_PRESETS, type OrganizationId, type UserId } from "@oculus/core";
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
  const stale = await fullSession(w.db, w.root, w.a);
  await ageSession(w.db, stale.sessionId, 11 * 60);
  tokens.stale = stale.token;
}, 120_000);

afterAll(async () => {
  await app.close();
  await w.db.close();
  await w.testDb.drop();
});

async function call(method: "GET" | "POST", url: string, as: string, body?: unknown) {
  const token = tokens[as] ?? "";
  const res = await app.inject({
    method,
    url,
    headers: {
      origin: SAME_ORIGIN.origin,
      cookie: `${OCULUS_COOKIES.session}=${token}`,
      ...(method === "GET" ? {} : { [CSRF_HEADER]: csrfTokenFor(token) ?? "" }),
      ...(body === undefined ? {} : { "content-type": "application/json" }),
    },
    ...(body === undefined ? {} : { payload: JSON.stringify(body) }),
  });
  return { status: res.statusCode, json: res.json<Record<string, unknown>>(), res };
}

const codes = (r: { json: Record<string, unknown> }) =>
  ((r.json.issues ?? []) as { code: string }[]).map((i) => i.code);

describe("template presets", () => {
  it("lists every built-in preset, DACS first, for anyone signed in who reads templates", async () => {
    const r = await call("GET", "/api/template-presets", "cataloger");
    expect(r.status).toBe(200);
    const presets = r.json.presets as { key: string; label: string; fields: number }[];
    expect(presets.map((p) => p.key)).toEqual(STANDARD_PRESETS.map((p) => p.key));
    expect(presets[0]?.key).toBe("dacs-archival-unit");
    expect(presets.find((p) => p.key === "isadg-archival-unit")?.label).toBe(
      "Archival unit (ISAD(G))",
    );
    const signedOut = await app.inject({ method: "GET", url: "/api/template-presets" });
    expect(signedOut.statusCode).toBe(401);
  });

  it("makes a template and its Dublin Core mapping in one step", async () => {
    const r = await call("POST", "/api/template-presets/isadg-archival-unit", "root", {
      key: "isadg-units",
      label: "Our ISAD(G) units",
    });
    expect(r.status).toBe(201);
    expect(r.json).toMatchObject({ key: "isadg-units", version: 1, mappingVersion: 1 });
    const read = await call("GET", "/api/templates/isadg-units", "cataloger");
    expect(read.status).toBe(200);
    const template = read.json.template as {
      label: string;
      organizationId: string;
      fields: { key: string }[];
    };
    expect(template.label).toBe("Our ISAD(G) units");
    expect(template.organizationId).toBe(w.a);
    expect(template.fields.map((f) => f.key)).toContain("description_rules");
    const mapping = await call("GET", "/api/templates/isadg-units/dublin-core", "cataloger");
    expect(mapping.json.version).toBe(1);
    expect(mapping.json.mapping).toMatchObject({ template: "isadg-units", organizationId: w.a });
    // The other organization sees none of it.
    const other = await call("GET", "/api/templates/isadg-units", "stranger");
    expect(other.status).not.toBe(200);
  });

  it("keeps the preset's label when none is given", async () => {
    const r = await call("POST", "/api/template-presets/rad-archival-unit", "root", {
      key: "rad-units",
    });
    expect(r.status).toBe(201);
    expect((r.json.template as { label: string }).label).toBe("Archival unit (RAD)");
  });

  it("never replaces an existing template", async () => {
    const r = await call("POST", "/api/template-presets/spectrum-object", "root", {
      key: "isadg-units",
    });
    expect([r.status, codes(r)]).toEqual([422, ["template_exists"]]);
    const read = await call("GET", "/api/templates/isadg-units", "root");
    expect(read.json.version).toBe(1);
  });

  it("refuses an unknown preset, a bad key and unknown body keys", async () => {
    for (const preset of ["nope", "constructor", "__proto__", "DACS-archival-unit"]) {
      const r = await call("POST", `/api/template-presets/${preset}`, "root", { key: "x-one" });
      expect([preset, r.status, codes(r)]).toEqual([preset, 422, ["unknown_preset"]]);
    }
    for (const key of ["", "Has Spaces", "UPPER", 7, null, "../up"]) {
      const r = await call("POST", "/api/template-presets/dacs-archival-unit", "root", { key });
      expect([key, r.status, codes(r)]).toEqual([key, 422, ["invalid_key"]]);
    }
    const label = await call("POST", "/api/template-presets/dacs-archival-unit", "root", {
      key: "dacs-two",
      label: 5,
    });
    expect(codes(label)).toEqual(["invalid_label"]);
    const long = await call("POST", "/api/template-presets/dacs-archival-unit", "root", {
      key: "dacs-two",
      label: "x".repeat(5000),
    });
    expect(long.status).toBe(422);
    const extra = await call("POST", "/api/template-presets/dacs-archival-unit", "root", {
      key: "dacs-two",
      organizationId: w.b,
    });
    expect(extra.status).toBe(422);
    expect((await call("GET", "/api/templates/dacs-two", "root")).status).not.toBe(200);
  });

  it("only a system manager with a recent sign-in may make one", async () => {
    for (const who of ["manager", "cataloger", "stranger"]) {
      const r = await call("POST", "/api/template-presets/dacs-archival-unit", who, {
        key: `dacs-${who}`,
      });
      expect([who, r.status]).toEqual([who, 403]);
    }
    const stale = await call("POST", "/api/template-presets/dacs-archival-unit", "stale", {
      key: "dacs-stale",
    });
    expect(stale.status).toBe(403);
    expect((await call("GET", "/api/templates/dacs-stale", "root")).status).not.toBe(200);
  });
});
