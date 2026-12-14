// Conservation treatments (T-170a, D-466) over HTTP: proposed through a
// record's address, read, saved at a version, its history; a missing,
// unseen or other organization's record or treatment answers 404 alike; the
// cost only with the Finances permission (D-338). Everything is invented.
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
  await make("root", w.root, w.a);
  await make("cataloger", w.cataloger, w.a);
  await make("reader", w.reader, w.a);
  await make("other", w.other, w.a);
  await make("stranger", w.stranger, w.b);
  const me = { organizationId: w.a, actor: `user:${w.root}` };
  const saved = await w.service.saveTemplate(
    me,
    {
      key: "t-tr",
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
    { templateKey: "t-tr", fields: {}, kind: "object", title: "Invented vase" },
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
  method: "GET" | "POST" | "PUT",
  url: string,
  as: string | undefined,
  body?: unknown,
  site = w.a1,
) {
  const token = as === undefined ? undefined : (tokens[as] ?? "");
  const res = await app.inject({
    method,
    url,
    headers: {
      origin: SAME_ORIGIN.origin,
      [SITE_HEADER]: site,
      ...(token === undefined
        ? {}
        : {
            cookie: `${OCULUS_COOKIES.session}=${token}`,
            [CSRF_HEADER]: csrfTokenFor(token) ?? "",
          }),
      ...(body === undefined ? {} : { "content-type": "application/json" }),
    },
    ...(body === undefined ? {} : { payload: JSON.stringify(body) }),
  });
  let json: Record<string, unknown> = {};
  try {
    json = res.json<Record<string, unknown>>();
  } catch {
    // A CSV.
  }
  return { status: res.statusCode, body: res.body, headers: res.headers, json };
}

const PROPOSAL = {
  status: "proposed",
  proposedOn: "2026-11-02",
  proposal: "A crack across the base; propose consolidation.",
};

describe("conservation treatments over HTTP (T-170a)", () => {
  it("proposes, reads, saves at a version and lists the history", async () => {
    const made = await call("POST", `/api/records/${vase}/treatments`, "cataloger", {
      treatment: PROPOSAL,
    });
    expect(made.status).toBe(201);
    const id = (made.json.treatment as { id: string }).id;
    expect(made.json.version).toBe(1);
    // The record is the address's.
    const named = await call("POST", `/api/records/${vase}/treatments`, "cataloger", {
      treatment: { ...PROPOSAL, recordId: vase },
    });
    expect(named.status).toBe(422);
    const list = await call("GET", `/api/records/${vase}/treatments`, "reader");
    expect((list.json.treatments as unknown[]).length).toBe(1);
    const saved = await call("PUT", `/api/treatments/${id}`, "cataloger", {
      treatment: { ...PROPOSAL, recordId: vase, conservator: "Invented Conservator" },
      expectedVersion: 1,
    });
    expect(saved.status).toBe(200);
    const stale = await call("PUT", `/api/treatments/${id}`, "cataloger", {
      treatment: { ...PROPOSAL, recordId: vase },
      expectedVersion: 1,
    });
    expect(stale.status).toBe(412);
    const history = await call("GET", `/api/treatments/${id}/history`, "reader");
    expect((history.json.versions as { version: number }[]).map((v) => v.version)).toEqual([1, 2]);
    // A cataloger may not record a cost (Finances, D-338).
    const cost = await call("PUT", `/api/treatments/${id}`, "cataloger", {
      treatment: { ...PROPOSAL, recordId: vase, cost: { amount: "10", currency: "USD" } },
      expectedVersion: 2,
    });
    expect(cost.status).toBe(403);
  });

  it("answers 404 alike for another site's, another organization's and a missing record", async () => {
    const made = await call("POST", `/api/records/${vase}/treatments`, "root", {
      treatment: PROPOSAL,
    });
    const id = (made.json.treatment as { id: string }).id;
    for (const [url, as] of [
      [`/api/records/${vase}/treatments`, "other"],
      [`/api/records/${vase}/treatments`, "stranger"],
      ["/api/records/11111111-1111-4111-8111-111111111111/treatments", "root"],
      [`/api/treatments/${id}`, "other"],
      [`/api/treatments/${id}/history`, "stranger"],
      ["/api/treatments/11111111-1111-4111-8111-111111111111", "root"],
    ] as const) {
      const site = as === "stranger" ? w.b1 : as === "other" ? w.a2 : w.a1;
      expect((await call("GET", url, as, undefined, site)).status, `${as} ${url}`).toBe(404);
    }
  });

  it("adds and lists valuations only with the Finances permission (T-170b)", async () => {
    const valuation = {
      valuedOn: "2026-03-01",
      valuer: "Invented Appraisals",
      amount: "1200",
      currency: "USD",
      purpose: "insurance",
    };
    // The system manager holds every permission.
    const made = await call("POST", `/api/records/${vase}/valuations`, "root", { valuation });
    expect(made.status).toBe(201);
    const list = await call("GET", `/api/records/${vase}/valuations`, "root");
    expect((list.json.valuations as unknown[]).length).toBe(1);
    expect((await call("GET", `/api/records/${vase}/valuations`, "cataloger")).status).toBe(403);
    expect(
      (await call("POST", `/api/records/${vase}/valuations`, "cataloger", { valuation })).status,
    ).toBe(403);
    expect(
      (
        await call("POST", `/api/records/${vase}/valuations`, "root", {
          valuation: { ...valuation, recordId: vase },
        })
      ).status,
    ).toBe(422);
  });

  it("lists and saves insurance policies with the Finances permission (T-170c1)", async () => {
    const policy = {
      kind: "insurance",
      insurer: "Invented Mutual",
      policyNumber: "FA-0009",
      beginsOn: "2026-01-01",
      endsOn: "2026-12-31",
      recordIds: [vase],
    };
    const made = await call("POST", "/api/insurance-policies", "root", { policy });
    expect(made.status).toBe(201);
    const id = (made.json.policy as { id: string }).id;
    const list = await call("GET", `/api/insurance-policies?recordId=${vase}`, "root");
    expect((list.json.policies as unknown[]).length).toBe(1);
    expect(
      ((await call("GET", "/api/insurance-policies", "cataloger")).json.policies as unknown[])
        .length,
    ).toBe(0);
    expect((await call("POST", "/api/insurance-policies", "cataloger", { policy })).status).toBe(
      403,
    );
    const saved = await call("PUT", `/api/insurance-policies/${id}`, "root", {
      policy: { ...policy, endsOn: "2027-06-30" },
      expectedVersion: 1,
    });
    expect(saved.status).toBe(200);
    const policyVersions = await call("GET", `/api/insurance-policies/${id}/history`, "root");
    expect((policyVersions.json.versions as unknown[]).length).toBe(2);
    expect((await call("GET", `/api/insurance-policies/${id}/history`, "cataloger")).status).toBe(
      404,
    );
    expect(
      (
        await call("PUT", `/api/insurance-policies/${id}`, "cataloger", {
          policy,
          expectedVersion: 2,
        })
      ).status,
    ).toBe(404);
    expect((await call("GET", "/api/insurance-policies?dueWithin=999", "root")).status).toBe(422);
  });

  it("totals the value at risk with the Finances permission (T-170c2a)", async () => {
    const at = await call("GET", "/api/value-at-risk?by=location", "root");
    expect(at.status).toBe(200);
    expect(at.json.by).toBe("location");
    expect(Array.isArray(at.json.groups)).toBe(true);
    expect((await call("GET", "/api/value-at-risk?by=exhibition", "root")).status).toBe(200);
    expect((await call("GET", "/api/value-at-risk?by=shelf", "root")).status).toBe(422);
    expect((await call("GET", "/api/value-at-risk", "root")).status).toBe(400);
    expect((await call("GET", "/api/value-at-risk?by=location", "cataloger")).status).toBe(403);
  });
});
