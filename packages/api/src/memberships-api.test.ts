// Membership levels and memberships over HTTP (T-142b, D-338): levels made
// by system managers only, their dues shown only with finances.view; an
// agent's memberships made, read and changed with If-Match where the
// person's donor sites reach the agent; an agent or membership out of
// reach, another organization's and a missing one all answer 404 alike;
// people with no donor permission get 403; nothing without a session.
// Everything is invented.
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { csrfTokenFor, newRecordId, type OrganizationId, type UserId } from "@oculus/core";
import type { FastifyInstance } from "fastify";
import { OCULUS_COOKIES } from "./cookies.js";
import { buildServer } from "./server.js";
import { CSRF_HEADER, SITE_HEADER, staffApiRoutes } from "./staff-api.js";
import { fullSession, makeWorld, type World } from "./staff-api.fixtures.js";
import { SAME_ORIGIN, TEST_ENV } from "./test-server.fixtures.js";

let w: World;
let app: FastifyInstance;
const tokens: Record<string, string> = {};
let ada = "";
let bob = "";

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
  await make("donor", w.donor, w.a);
  await make("stranger", w.stranger, w.b);
  const me = { organizationId: w.a, actor: `user:${w.root}` };
  const saved = await w.service.saveTemplate(
    me,
    {
      key: "t-people",
      label: "People",
      appliesTo: ["agent"],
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
  const create = async (siteId: typeof w.a1, title: string) => {
    const made = await w.service.createRecord(
      { ...me, siteId },
      { kind: "agent", agentType: "person", title, templateKey: "t-people", fields: {} },
    );
    if (!made.ok) throw new Error(JSON.stringify(made.issues));
    return made.value.record.id;
  };
  ada = await create(w.a1, "Invented Ada Member");
  bob = await create(w.a2, "Invented Bob Member");
}, 120_000);

afterAll(async () => {
  await app.close();
  await w.db.close();
  await w.testDb.drop();
});

async function call(
  method: "GET" | "POST" | "PUT",
  url: string,
  as: string | undefined,
  body?: unknown,
  ifMatch?: string,
) {
  const token = as === undefined ? undefined : (tokens[as] ?? "");
  const res = await app.inject({
    method,
    url,
    headers: {
      origin: SAME_ORIGIN.origin,
      [SITE_HEADER]: w.a1,
      ...(token === undefined
        ? {}
        : {
            cookie: `${OCULUS_COOKIES.session}=${token}`,
            [CSRF_HEADER]: csrfTokenFor(token) ?? "",
          }),
      ...(body === undefined ? {} : { "content-type": "application/json" }),
      ...(ifMatch === undefined ? {} : { "if-match": ifMatch }),
    },
    ...(body === undefined ? {} : { payload: JSON.stringify(body) }),
  });
  return {
    status: res.statusCode,
    body: res.body,
    etag: res.headers.etag,
    json: res.json<Record<string, unknown>>(),
  };
}

const LEVEL = { label: "Family", dues: { amount: "35.00", currency: "USD" }, months: 12 };
const membership = (agentId: string, extra: Record<string, unknown> = {}) => ({
  agentId,
  levelKey: "family",
  joinedOn: "2026-03-01",
  status: "active",
  ...extra,
});

describe("the membership routes (T-142b)", () => {
  it("levels: system managers make them; dues only for those who may see amounts", async () => {
    expect(
      (await call("POST", "/api/membership-levels", "manager", { key: "family", level: LEVEL }))
        .status,
    ).toBe(403);
    expect(
      (await call("POST", "/api/membership-levels", "donor", { key: "family", level: LEVEL }))
        .status,
    ).toBe(403);
    const made = await call("POST", "/api/membership-levels", "root", {
      key: "family",
      level: LEVEL,
    });
    expect(made.status).toBe(201);
    expect(made.etag).toBe('"v1"');
    const changed = await call(
      "PUT",
      "/api/membership-levels/family",
      "root",
      { level: { ...LEVEL, label: "Families" } },
      '"v1"',
    );
    expect(changed.status).toBe(200);
    expect(changed.etag).toBe('"v2"');
    expect(
      (await call("PUT", "/api/membership-levels/family", "root", { level: LEVEL }, '"v1"')).status,
    ).toBe(412);
    const seen = await call("GET", "/api/membership-levels", "donor");
    expect(seen.status).toBe(200);
    expect(seen.body).toContain("Families");
    // In what is said, times aside: a clock at 18:32:35.004 has the amount's figures too.
    const said = (body: string) => body.replace(/"\d{4}-\d\d-\d\dT[\d:.]+Z"/g, '"a time"');
    expect(said(seen.body)).not.toContain("35.00");
    const whole = await call("GET", "/api/membership-levels", "root");
    expect(said(whole.body)).toContain("35.00");
    expect((await call("GET", "/api/membership-levels", "cataloger")).status).toBe(403);
    expect((await call("GET", "/api/membership-levels", undefined)).status).toBe(401);
  });

  it("memberships: made, read, changed and their history, within the donor sites only", async () => {
    const made = await call("POST", "/api/memberships", "donor", { membership: membership(ada) });
    expect(made.status).toBe(201);
    const id = (made.json.membership as { id: string }).id;
    const list = await call("GET", `/api/records/${ada}/memberships`, "donor");
    expect(list.status).toBe(200);
    expect(list.body).toContain(id);
    const put = await call(
      "PUT",
      `/api/memberships/${id}`,
      "donor",
      { membership: membership(ada, { status: "lapsed" }) },
      '"v1"',
    );
    expect(put.status).toBe(200);
    expect(put.etag).toBe('"v2"');
    const history = await call("GET", `/api/memberships/${id}/history`, "donor");
    expect((history.json.versions as unknown[]).length).toBe(2);
    // Out of reach and missing: 404 alike, saying nothing. Someone of another
    // organization with no donor permission there is refused before anything is read.
    const missing = await call("GET", `/api/records/${newRecordId()}/memberships`, "donor");
    const outOfReach = await call("GET", `/api/records/${bob}/memberships`, "donor");
    const stranger = await call("GET", `/api/records/${ada}/memberships`, "stranger");
    expect(stranger.status).toBe(403);
    for (const r of [missing, outOfReach]) {
      expect(r.status).toBe(404);
      expect(r.body).toBe(missing.body);
    }
    expect((await call("GET", `/api/memberships/${id}/history`, "stranger")).status).toBe(403);
    expect((await call("GET", `/api/memberships/${id}/history`, "manager")).status).toBe(200);
    expect((await call("GET", `/api/memberships/${newRecordId()}/history`, "donor")).status).toBe(
      404,
    );
    expect(
      (
        await call(
          "PUT",
          `/api/memberships/${id}`,
          "stranger",
          { membership: membership(ada) },
          '"v2"',
        )
      ).status,
    ).toBe(403);
    // A cataloger holds no donor permission.
    expect((await call("GET", `/api/records/${ada}/memberships`, "cataloger")).status).toBe(403);
    // Anything but the membership in the body is refused.
    expect(
      (
        await call("POST", "/api/memberships", "donor", {
          membership: membership(ada),
          organizationId: w.b,
        })
      ).status,
    ).toBe(422);
    // Nothing without a session.
    expect(
      (await call("POST", "/api/memberships", undefined, { membership: membership(ada) })).status,
    ).toBe(401);
  });
});
