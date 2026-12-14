// Gifts, funds and campaigns over HTTP (T-142c, D-338): funds and campaigns
// changed with finances.edit; an agent's gifts recorded with donors.edit and
// finances.edit, read with donors.view and their amounts only with
// finances.view; a gift or giver out of reach, another organization's and a
// missing one answer 404 alike; nothing without a session. Everything is
// invented.
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { csrfTokenFor, newRecordId, type OrganizationId, type UserId } from "@oculus/core";
import { sql } from "@oculus/db";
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
  await w.db.execute(sql`
    INSERT INTO public.custom_roles (organization_id, key, label, permissions, updated_by)
    VALUES (${w.a}::uuid, 'treasurer', 'Invented treasurer',
            ARRAY['donors.view', 'donors.edit', 'finances.view', 'finances.edit'],
            ${w.root}::uuid)`);
  const granted = await w.service.grantRole(
    { organizationId: w.a, actor: `user:${w.root}` },
    { userId: w.reader, role: "treasurer", siteId: w.a1, scope: null },
  );
  if (!granted.ok) throw new Error(JSON.stringify(granted.issues));
  await make("treasurer", w.reader, w.a);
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

const gift = (agentId: string, extra: Record<string, unknown> = {}) => ({
  agentId,
  receivedOn: "2026-03-01",
  amount: { amount: "250.00", currency: "USD" },
  method: "card",
  fundKey: "general",
  ...extra,
});

describe("the gift routes (T-142c)", () => {
  it("funds: made with finances.edit only (a site manager holds it, D-462)", async () => {
    expect(
      (
        await call("POST", "/api/gift-funds", "donor", {
          key: "general",
          fund: { label: "General" },
        })
      ).status,
    ).toBe(403);
    // A site manager holds Finances on their sites since S-302 (D-462), and
    // so may make a fund; the cataloger, who holds no Finances, still may not.
    expect(
      (
        await call("POST", "/api/gift-funds", "cataloger", {
          key: "general",
          fund: { label: "General" },
        })
      ).status,
    ).toBe(403);
    expect(
      (
        await call("POST", "/api/gift-funds", "manager", {
          key: "building",
          fund: { label: "Building" },
        })
      ).status,
    ).toBe(201);
    const made = await call("POST", "/api/gift-funds", "treasurer", {
      key: "general",
      fund: { label: "General" },
    });
    expect(made.status).toBe(201);
    expect(
      (
        await call(
          "PUT",
          "/api/gift-funds/general",
          "treasurer",
          { fund: { label: "General fund" } },
          '"v1"',
        )
      ).status,
    ).toBe(200);
    expect((await call("GET", "/api/gift-funds", "donor")).body).toContain("General fund");
    const campaign = await call("POST", "/api/gift-campaigns", "root", {
      key: "roof",
      campaign: { label: "Roof", goal: { amount: "9000", currency: "USD" } },
    });
    expect(campaign.status).toBe(201);
    expect((await call("GET", "/api/gift-campaigns", "donor")).body).not.toContain("9000");
    expect((await call("GET", "/api/gift-campaigns", "treasurer")).body).toContain("9000");
  });

  it("gifts: recorded, read without amounts for donor relations, 404 when out of reach", async () => {
    const made = await call("POST", "/api/gifts", "treasurer", { gift: gift(ada) });
    expect(made.status).toBe(201);
    const id = (made.json.gift as { id: string }).id;
    expect((await call("POST", "/api/gifts", "donor", { gift: gift(ada) })).status).toBe(403);
    const listed = await call("GET", `/api/records/${ada}/gifts`, "donor");
    expect(listed.status).toBe(200);
    expect(listed.body).toContain(id);
    expect(listed.body).not.toContain("250.00");
    expect((await call("GET", `/api/records/${ada}/gifts`, "treasurer")).body).toContain("250.00");
    const put = await call(
      "PUT",
      `/api/gifts/${id}`,
      "treasurer",
      { gift: gift(ada, { acknowledgedOn: "2026-03-02" }) },
      '"v1"',
    );
    expect(put.status).toBe(200);
    expect((await call("GET", `/api/gifts/${id}/history`, "donor")).body).not.toContain("250.00");
    const missing = await call("GET", `/api/gifts/${newRecordId()}/history`, "donor");
    const outOfReach = await call("GET", `/api/records/${bob}/gifts`, "donor");
    expect(missing.status).toBe(404);
    expect(outOfReach.status).toBe(404);
    expect(outOfReach.body).toBe(missing.body);
    expect((await call("POST", "/api/gifts", "treasurer", { gift: gift(bob) })).status).toBe(422);
    expect((await call("GET", `/api/records/${ada}/gifts`, "cataloger")).status).toBe(403);
    expect((await call("GET", `/api/records/${ada}/gifts`, undefined)).status).toBe(401);
  });
});

describe("the pledge routes (T-142d)", () => {
  it("made, read with their standing for the treasurer, 404 when out of reach", async () => {
    const pledge = {
      agentId: ada,
      pledgedOn: "2026-01-15",
      total: { amount: "300.00", currency: "USD" },
      schedule: "once",
      installments: 1,
      firstDueOn: "2026-02-01",
      status: "open",
    };
    const made = await call("POST", "/api/pledges", "treasurer", { pledge });
    expect(made.status).toBe(201);
    const id = (made.json.pledge as { id: string }).id;
    expect((await call("POST", "/api/pledges", "donor", { pledge })).status).toBe(403);
    expect((await call("GET", `/api/records/${ada}/pledges`, "treasurer")).body).toContain(
      "remaining",
    );
    const plain = await call("GET", `/api/records/${ada}/pledges`, "donor");
    expect(plain.status).toBe(200);
    expect(plain.body).not.toContain("300.00");
    expect(
      (
        await call(
          "PUT",
          `/api/pledges/${id}`,
          "treasurer",
          { pledge: { ...pledge, status: "fulfilled" } },
          '"v1"',
        )
      ).status,
    ).toBe(200);
    expect((await call("GET", `/api/pledges/${newRecordId()}/history`, "donor")).status).toBe(404);
    expect((await call("GET", `/api/records/${bob}/pledges`, "donor")).status).toBe(404);
  });
});

describe("the volunteer routes (T-142e)", () => {
  it("saves a profile and hours, reads them back, 404 when out of reach", async () => {
    const put = await call("PUT", `/api/records/${ada}/volunteer`, "donor", {
      volunteer: { skills: ["Scanning"], status: "active" },
    });
    expect(put.status).toBe(200);
    expect(put.etag).toBe('"v1"');
    const made = await call("POST", "/api/volunteer-hours", "donor", {
      entry: { agentId: ada, workedOn: "2026-11-30", hours: 3, task: "Scanning" },
    });
    expect(made.status).toBe(201);
    const page = await call("GET", `/api/records/${ada}/volunteer`, "donor");
    expect(page.json.totalHours).toBe(3);
    expect((await call("GET", `/api/records/${bob}/volunteer`, "donor")).status).toBe(404);
    expect(
      (
        await call(
          "PUT",
          `/api/volunteer-hours/${newRecordId()}`,
          "donor",
          { entry: { agentId: ada, workedOn: "2026-11-30", hours: 3, task: "Scanning" } },
          '"v1"',
        )
      ).status,
    ).toBe(404);
    expect((await call("GET", "/api/volunteer-hours/by-year", "donor")).status).toBe(403);
    expect((await call("GET", "/api/volunteer-hours/by-year", "root")).status).toBe(200);
  });
});
