// Deaccessions over HTTP (T-146b, D-339): proposed, read, decided with
// If-Match, history, a record's deaccessions; another organization's, one
// naming records out of sight and a missing one all answer 404 alike;
// people without the step's permission get 403; nothing without a session.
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
let lantern = "";
let onTwo = "";
let ledger = "";

beforeAll(async () => {
  w = await makeWorld();
  app = await buildServer({
    env: TEST_ENV,
    routes: staffApiRoutes({ db: w.db, service: w.service, log: () => undefined }),
  });
  const make = async (name: string, user: UserId, org: OrganizationId) => {
    tokens[name] = (await fullSession(w.db, user, org)).token;
  };
  await make("cataloger", w.cataloger, w.a);
  await make("reader", w.reader, w.a);
  await make("other", w.other, w.a);
  await make("stranger", w.stranger, w.b);
  await make("donor", w.donor, w.a);
  const me = { organizationId: w.a, actor: `user:${w.root}` };
  const saved = await w.service.saveTemplate(
    me,
    {
      key: "t-dx",
      label: "Objects",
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
  const create = async (siteId: typeof w.a1, title: string) => {
    const made = await w.service.createRecord(
      { ...me, siteId },
      { kind: "object", title, templateKey: "t-dx", fields: {} },
    );
    if (!made.ok) throw new Error(JSON.stringify(made.issues));
    return made.value.record.id;
  };
  lantern = await create(w.a1, "Invented lantern");
  onTwo = await create(w.a2, "Invented other-site object");
  ledger = await create(w.a1, "Invented ledger");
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
    json: (res.headers["content-type"] ?? "").includes("json")
      ? res.json<Record<string, unknown>>()
      : {},
  };
}

const proposal = (extra: Record<string, unknown> = {}) => ({
  number: "D-1",
  status: "proposed",
  recordIds: [lantern],
  reason: "duplicate",
  proposedOn: "2026-12-01",
  donorNotice: "not_needed",
  ...extra,
});

describe("deaccessions over HTTP (T-146b)", () => {
  it("proposes, reads, decides with If-Match and keeps the history", async () => {
    const made = await call("POST", "/api/deaccessions", "cataloger", { deaccession: proposal() });
    expect(made.status).toBe(201);
    expect(made.etag).toBe('"v1"');
    const d = made.json.deaccession as { id: string; proposedBy: string };
    expect(d.proposedBy).toBe(w.cataloger);
    const read = await call("GET", `/api/deaccessions/${d.id}`, "cataloger");
    expect(read.status).toBe(200);
    expect(read.json.checks).toBeDefined();
    expect((await call("GET", "/api/deaccessions", "cataloger")).json.deaccessions).toHaveLength(1);
    // A cataloger may not decide.
    const reject = { deaccession: { ...proposal(), proposedBy: w.cataloger, status: "rejected" } };
    expect(
      (await call("PUT", `/api/deaccessions/${d.id}`, "cataloger", reject, '"v1"')).status,
    ).toBe(403);
    // A stale version.
    const edited = { deaccession: { ...proposal(), proposedBy: w.cataloger, notes: "Checked." } };
    expect(
      (await call("PUT", `/api/deaccessions/${d.id}`, "cataloger", edited, '"v9"')).status,
    ).toBe(412);
    const saved = await call("PUT", `/api/deaccessions/${d.id}`, "cataloger", edited, '"v1"');
    expect(saved.status).toBe(200);
    expect(saved.etag).toBe('"v2"');
    const history = await call("GET", `/api/deaccessions/${d.id}/history`, "cataloger");
    expect((history.json.versions as unknown[]).length).toBe(2);
    const of = await call("GET", `/api/records/${lantern}/deaccessions`, "cataloger");
    expect((of.json.deaccessions as unknown[]).length).toBe(1);
    // Another organization's person, a missing one: 404 alike; no session: 401.
    expect((await call("GET", `/api/deaccessions/${d.id}`, "stranger")).status).toBe(404);
    expect((await call("GET", `/api/deaccessions/${newRecordId()}`, "cataloger")).status).toBe(404);
    expect((await call("GET", "/api/deaccessions", undefined)).status).toBe(401);
    // Donor relations has no catalog permission.
    expect((await call("GET", "/api/deaccessions", "donor")).status).toBe(403);
  });

  it("refuses unknown keys and records out of sight", async () => {
    expect(
      (await call("POST", "/api/deaccessions", "cataloger", { deaccession: proposal(), extra: 1 }))
        .status,
    ).toBe(422);
    const out = await call("POST", "/api/deaccessions", "cataloger", {
      deaccession: proposal({ number: "D-2", recordIds: [onTwo] }),
    });
    expect([404, 422]).toContain(out.status);
    expect(out.body).not.toContain("other-site");
  });

  it("gives the year's completed deaccessions as JSON, CSV and PDF (T-146c)", async () => {
    const me = { organizationId: w.a, actor: `user:${w.cataloger}` };
    const root = { organizationId: w.a, actor: `user:${w.root}` };
    const made = await w.service.saveDeaccession(
      me,
      null,
      proposal({ number: "D-9", recordIds: [ledger] }),
      {
        expectedVersion: 0,
      },
    );
    if (!made.ok) throw new Error(JSON.stringify(made.issues));
    const base = { ...proposal({ number: "D-9", recordIds: [ledger] }), proposedBy: w.cataloger };
    const approval = { kind: "board", by: w.root, decidedOn: "2026-11-30", minute: "Item 4" };
    const approved = await w.service.saveDeaccession(
      root,
      made.value.deaccession.id,
      { ...base, status: "approved", approval },
      { expectedVersion: 1 },
    );
    if (!approved.ok) throw new Error(JSON.stringify(approved.issues));
    const done = await w.service.saveDeaccession(
      root,
      made.value.deaccession.id,
      {
        ...base,
        status: "completed",
        approval,
        disposal: { method: "destruction", disposedOn: "2026-12-05" },
        completedOn: "2026-12-06",
      },
      { expectedVersion: 2 },
    );
    if (!done.ok) throw new Error(JSON.stringify(done.issues));
    const json = await call("GET", "/api/deaccessions/report?year=2026", "cataloger");
    expect(json.status).toBe(200);
    expect(json.json.rows).toEqual([
      [
        "D-9",
        "2026-12-06",
        "Invented ledger",
        "duplicate",
        "destruction",
        "2026-12-05",
        "",
        "Board, 2026-11-30, Item 4",
        "",
      ],
    ]);
    expect(
      (await call("GET", "/api/deaccessions/report?year=2025", "cataloger")).json.rows,
    ).toEqual([]);
    const csv = await call("GET", "/api/deaccessions/report?year=2026&format=csv", "cataloger");
    expect(csv.status).toBe(200);
    expect(csv.body).toContain("D-9");
    const pdf = await app.inject({
      method: "GET",
      url: "/api/deaccessions/report?year=2026&format=pdf",
      headers: {
        origin: SAME_ORIGIN.origin,
        [SITE_HEADER]: w.a1,
        cookie: `${OCULUS_COOKIES.session}=${tokens.cataloger ?? ""}`,
      },
    });
    expect(pdf.statusCode).toBe(200);
    expect(pdf.body.startsWith("%PDF-")).toBe(true);
    expect((await call("GET", "/api/deaccessions/report?year=26", "cataloger")).status).toBe(400);
    expect((await call("GET", "/api/deaccessions/report?year=2026", "stranger")).json.rows).toEqual(
      [],
    );
  });
});
