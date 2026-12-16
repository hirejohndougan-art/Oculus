// The NAGPRA switch and mark over HTTP (T-171b1, D-602): a system manager
// turns the tools on and marks a record; a cataloger can't read or set the
// mark; a bad category is a field error. Everything is invented.
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { csrfTokenFor, type OrganizationId, type UserId } from "@oculus/core";
import type { FastifyInstance } from "fastify";
import { OCULUS_COOKIES } from "./cookies.js";
import { buildServer } from "./server.js";
import { CSRF_HEADER, SITE_HEADER, fileRefusal, staffApiRoutes } from "./staff-api.js";
import { fullSession, makeWorld, type World } from "./staff-api.fixtures.js";
import { SAME_ORIGIN, TEST_ENV } from "./test-server.fixtures.js";

let w: World;
let app: FastifyInstance;
const tokens: Record<string, string> = {};
let basket = "";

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
  await make("stranger", w.stranger, w.b);
  const made = await w.service.createRecord(
    { organizationId: w.a, actor: `user:${w.root}`, siteId: w.a1 },
    {
      kind: "archival_unit",
      level: "item",
      title: "Invented woven basket",
      templateKey: "t-unit",
      fields: {},
    },
  );
  if (!made.ok) throw new Error(JSON.stringify(made.issues));
  basket = made.value.record.id;
}, 120_000);

afterAll(async () => {
  await app.close();
  await w.db.close();
  await w.testDb.drop();
});

async function call(
  method: "GET" | "PUT" | "POST" | "DELETE",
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

describe("the NAGPRA mark over HTTP (T-171b1)", () => {
  it("is turned on and set by a system manager, refused to a cataloger", async () => {
    const path = `/api/records/${basket}/nagpra`;
    expect((await call("PUT", "/api/nagpra/settings", "cataloger", { enabled: true })).status).toBe(
      403,
    );
    const on = await call("PUT", "/api/nagpra/settings", "root", { enabled: true });
    expect(on.status).toBe(200);
    expect(on.json).toEqual({ enabled: true, canChange: true });
    expect((await call("GET", "/api/nagpra/settings", "cataloger")).json).toMatchObject({
      enabled: true,
      canChange: false,
    });
    const bad = await call("PUT", path, "root", { mark: { category: "pottery" } });
    expect(bad.status).toBe(422);
    expect(codes(bad)).toEqual(["invalid_category"]);
    const set = await call("PUT", path, "root", {
      mark: { category: "human_remains", handling: "Keep covered." },
    });
    expect(set.status).toBe(200);
    expect(set.json).toMatchObject({ mark: { category: "human_remains" }, canChange: true });
    expect((await call("GET", path, "cataloger")).status).toBe(403);
    expect((await call("PUT", path, "cataloger", { mark: null })).status).toBe(403);
    // The handling instructions, for anyone who may see the record (T-171b3).
    expect((await call("GET", `${path}/handling`, "cataloger")).json).toEqual({
      recordId: basket,
      handling: "Keep covered.",
      canView: false,
    });
    const history = await call("GET", `${path}/history`, "root");
    expect((history.json.changes as unknown[]).length).toBe(1);
    expect((await call("PUT", path, "root", { mark: null, extra: 1 })).status).toBe(422);
  });
});

describe("NAGPRA consents over HTTP (T-171b2)", () => {
  it("are recorded and withdrawn by a NAGPRA editor, refused to a cataloger", async () => {
    const path = `/api/records/${basket}/nagpra/consents`;
    expect((await call("PUT", "/api/nagpra/settings", "root", { enabled: true })).status).toBe(200);
    expect(
      (
        await call("PUT", `/api/records/${basket}/nagpra`, "root", {
          mark: { category: "sacred_object" },
        })
      ).status,
    ).toBe(200);
    const consent = { parties: ["Invented Nation"], givenOn: "2026-01-10", uses: ["research"] };
    expect((await call("POST", path, "cataloger", { consent })).status).toBe(403);
    expect((await call("GET", path, "cataloger")).status).toBe(403);
    const bad = await call("POST", path, "root", { consent: { ...consent, uses: ["selling"] } });
    expect(bad.status).toBe(422);
    expect(codes(bad)).toEqual(["invalid_uses"]);
    expect((await call("POST", path, "root", { consent, extra: 1 })).status).toBe(422);
    const made = await call("POST", path, "root", { consent });
    expect(made.status).toBe(201);
    const consents = made.json.consents as { id: string; inForce: string[] }[];
    expect(consents).toHaveLength(1);
    expect(consents[0]?.inForce).toEqual(["research"]);
    const id = consents[0]?.id ?? "";
    expect(
      (await call("POST", `${path}/${id}/withdraw`, "cataloger", { reason: "x" })).status,
    ).toBe(403);
    const gone = await call("POST", `${path}/${id}/withdraw`, "root", { reason: "Invented." });
    expect(gone.status).toBe(200);
    expect((gone.json.consents as { withdrawnReason: string }[])[0]?.withdrawnReason).toBe(
      "Invented.",
    );
    expect(
      (await call("POST", `${path}/${id}/withdraw`, "root", { reason: "Again." })).status,
    ).toBe(422);
  });
});

describe("NAGPRA summaries and inventories over HTTP (T-171c1)", () => {
  it("are made and filled by a system manager, hidden from a cataloger", async () => {
    expect((await call("PUT", "/api/nagpra/settings", "root", { enabled: true })).status).toBe(200);
    expect(
      (
        await call("PUT", `/api/records/${basket}/nagpra`, "root", {
          mark: { category: "sacred_object" },
        })
      ).status,
    ).toBe(200);
    const document = {
      title: "Invented summary",
      situation: "acquired",
      situationOn: "2026-03-02",
    };
    expect(
      (
        await call("POST", "/api/nagpra/documents", "cataloger", {
          siteId: w.a1,
          kind: "summary",
          document,
        })
      ).status,
    ).toBe(404);
    const bad = await call("POST", "/api/nagpra/documents", "root", {
      siteId: w.a1,
      kind: "summary",
      document: { ...document, situation: "submitted_before_2024" },
    });
    expect(bad.status).toBe(422);
    expect(codes(bad)).toEqual(["invalid_situation"]);
    const made = await call("POST", "/api/nagpra/documents", "root", {
      siteId: w.a1,
      kind: "summary",
      document,
    });
    expect(made.status).toBe(201);
    expect(made.json).toMatchObject({ dueOn: "2026-09-02", version: 1 });
    const path = `/api/nagpra/documents/${String(made.json.id)}`;
    expect((await call("GET", path, "cataloger")).status).toBe(404);
    expect(
      (await call("GET", "/api/nagpra/documents/00000000-0000-4000-8000-000000000000", "root"))
        .status,
    ).toBe(404);
    const item = await call("PUT", `${path}/items/${basket}`, "root", { item: { objects: 3 } });
    expect(item.status).toBe(200);
    expect(item.json).toMatchObject({ totals: { individuals: 0, objects: 3 }, version: 2 });
    const stale = await call("PUT", path, "root", { expectedVersion: 1, document });
    expect(stale.status).toBe(412);
    expect((await call("DELETE", `${path}/items/${basket}`, "root")).status).toBe(200);
    const listed = await call("GET", "/api/nagpra/documents", "root");
    expect((listed.json.documents as unknown[]).length).toBe(1);
    const history = await call("GET", `${path}/history`, "root");
    expect((history.json.changes as unknown[]).length).toBe(3);
  });
});

describe("a marked record's files (T-171b3b)", () => {
  it("are refused with 403 nagpra_restricted, which the admin tells apart", () => {
    const refusal = fileRefusal({
      ok: false,
      issues: [{ path: ["fileId"], code: "nagpra_restricted", message: "Kept." }],
    });
    expect(refusal?.statusCode).toBe(403);
    expect(refusal?.code).toBe("nagpra_restricted");
  });
});
