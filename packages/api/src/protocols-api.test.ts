// Visitor groups and cultural protocols over HTTP (T-172d, D-507): a site's
// managers make, change and remove groups and protocols; a site they can't
// manage, or a group or protocol the address names that isn't there,
// answers 404 alike; editors list protocols to choose from and put a record
// under one, but only a publisher takes it off. Everything is invented.
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { csrfTokenFor, type OrganizationId, type UserId } from "@oculus/core";
import type { FastifyInstance } from "fastify";
import { OCULUS_COOKIES } from "./cookies.js";
import { buildServer } from "./server.js";
import { CSRF_HEADER, SITE_HEADER, staffApiRoutes } from "./staff-api.js";
import { fullSession, makeWorld, type World } from "./staff-api.fixtures.js";
import { SAME_ORIGIN, TEST_ENV } from "./test-server.fixtures.js";

let w: World;
let app: FastifyInstance;
const tokens: Record<string, string> = {};
let vase = "";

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
  await make("reader", w.reader, w.a);
  await make("stranger", w.stranger, w.b);
  const me = { organizationId: w.a, actor: `user:${w.root}` };
  const saved = await w.service.saveTemplate(
    me,
    {
      key: "t-cp",
      label: "Any",
      appliesTo: ["object"],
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
  );
  if (!saved.ok) throw new Error(JSON.stringify(saved.issues));
  const made = await w.service.createRecord(
    { ...me, siteId: w.a1 },
    { kind: "object", title: "Invented basket", templateKey: "t-cp", fields: {} },
  );
  if (!made.ok) throw new Error(JSON.stringify(made.issues));
  vase = made.value.record.id;
}, 120_000);

afterAll(async () => {
  await app.close();
  await w.db.close();
  await w.testDb.drop();
});

async function call(
  method: "GET" | "POST" | "PUT" | "DELETE",
  url: string,
  as: string,
  body?: unknown,
) {
  const token = tokens[as] ?? "";
  const res = await app.inject({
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
  return { status: res.statusCode, json: res.json<Record<string, unknown>>() };
}

const codes = (r: { json: Record<string, unknown> }) =>
  ((r.json.issues ?? []) as { code: string }[]).map((i) => i.code);

describe("visitor groups and cultural protocols over HTTP (T-172d)", () => {
  it("are managed by the site's managers, and 404 for everyone else alike", async () => {
    const groups = `/api/sites/${w.a1}/visitor-groups`;
    const made = await call("POST", groups, "manager", {
      name: "Invented Clan",
      kind: "community",
    });
    expect(made.status).toBe(201);
    const list = made.json.groups as { id: string; name: string }[];
    expect(list.map((g) => g.name)).toEqual(["Invented Clan"]);
    const clan = list[0]?.id ?? "";
    const renamed = await call("PUT", `${groups}/${clan}`, "manager", {
      name: "Invented Clan Council",
      kind: "community",
    });
    expect(renamed.status).toBe(200);
    // A cataloger, a reader and another organization's person: as if no site.
    for (const who of ["cataloger", "reader", "stranger"]) {
      expect((await call("GET", groups, who)).status).toBe(404);
    }
    // A group the address names that isn't there: 404.
    const missing = "00000000-0000-4000-8000-000000000000";
    expect((await call("DELETE", `${groups}/${missing}`, "manager")).status).toBe(404);
    // A strict protocol names the group; a group not the site's is a field error.
    const protocols = `/api/sites/${w.a1}/cultural-protocols`;
    expect(
      codes(
        await call("POST", protocols, "manager", {
          name: "Council only",
          access: "strict",
          groupIds: [missing],
        }),
      ),
    ).toEqual(["unknown_group"]);
    const strict = await call("POST", protocols, "manager", {
      name: "Council only",
      access: "strict",
      groupIds: [clan],
    });
    expect(strict.status).toBe(201);
    const protocol = (strict.json.protocols as { id: string }[])[0]?.id ?? "";
    expect(codes(await call("DELETE", `${groups}/${clan}`, "manager"))).toEqual(["group_in_use"]);
    // Editors list protocols to choose from, but don't change them.
    expect((await call("GET", protocols, "cataloger")).json.protocols).toHaveLength(1);
    expect(
      (await call("PUT", `${protocols}/${protocol}`, "cataloger", { name: "X", access: "open" }))
        .status,
    ).toBe(404);
    // A record under it: an editor puts it there; only a publisher takes it off.
    const at = `/api/records/${vase}/cultural-protocol`;
    expect((await call("GET", at, "cataloger")).json).toMatchObject({
      protocol: null,
      canSet: true,
      canChange: false,
    });
    const set = await call("PUT", at, "cataloger", { protocolId: protocol });
    expect(set.status).toBe(200);
    expect(set.json).toMatchObject({ protocol: { id: protocol, name: "Council only" } });
    expect((await call("PUT", at, "cataloger", { protocolId: null })).status).toBe(403);
    expect(codes(await call("PUT", at, "cataloger", { protocol }))).toEqual(["unknown_property"]);
    expect(codes(await call("DELETE", `${protocols}/${protocol}`, "manager"))).toEqual([
      "protocol_in_use",
    ]);
    expect((await call("PUT", at, "manager", { protocolId: null })).json).toMatchObject({
      protocol: null,
    });
    expect((await call("DELETE", `${protocols}/${protocol}`, "manager")).json).toEqual({
      removed: true,
    });
    expect((await call("DELETE", `${groups}/${clan}`, "manager")).json).toEqual({ removed: true });
    // Another organization's record: as a missing one.
    expect((await call("GET", at, "stranger")).status).toBe(404);
  });
});
