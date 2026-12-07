// Physical exhibitions over HTTP (T-154b, D-316): made, read, changed with
// If-Match, history, a record's exhibitions; another organization's, one
// naming records out of sight and a missing one all answer 404 alike;
// people with no catalog permission get 403; nothing without a session.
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
      key: "t-ex",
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
      { kind: "object", title, templateKey: "t-ex", fields: {} },
    );
    if (!made.ok) throw new Error(JSON.stringify(made.issues));
    return made.value.record.id;
  };
  lantern = await create(w.a1, "Invented lantern");
  onTwo = await create(w.a2, "Invented other-site object");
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

const exhibition = (extra: Record<string, unknown> = {}) => ({
  number: "EX-1",
  title: "Invented railroad days",
  type: "temporary",
  status: "planned",
  curatorIds: [],
  objects: [{ recordId: lantern, case: "Case 3" }],
  ...extra,
});

describe("the exhibition routes (T-154b)", () => {
  it("makes, reads, changes with If-Match and keeps the history", async () => {
    const made = await call("POST", "/api/exhibitions", "cataloger", { exhibition: exhibition() });
    expect(made.status).toBe(201);
    expect(made.etag).toBe('"v1"');
    const id = (made.json.exhibition as { id: string }).id;
    const read = await call("GET", `/api/exhibitions/${id}`, "reader");
    expect(read.status).toBe(200);
    const put = await call(
      "PUT",
      `/api/exhibitions/${id}`,
      "cataloger",
      { exhibition: exhibition({ title: "Invented railroad days, again" }) },
      '"v1"',
    );
    expect(put.status).toBe(200);
    expect(put.etag).toBe('"v2"');
    const stale = await call(
      "PUT",
      `/api/exhibitions/${id}`,
      "cataloger",
      { exhibition: exhibition() },
      '"v1"',
    );
    expect(stale.status).toBe(412);
    expect(
      (await call("PUT", `/api/exhibitions/${id}`, "cataloger", { exhibition: exhibition() }))
        .status,
    ).toBe(428);
    const history = await call("GET", `/api/exhibitions/${id}/history`, "cataloger");
    expect((history.json.versions as { version: number }[]).map((v) => v.version)).toEqual([1, 2]);
    const list = await call("GET", "/api/exhibitions", "reader");
    expect(
      (list.json.exhibitions as { exhibition: { id: string } }[]).map((e) => e.exhibition.id),
    ).toContain(id);
    const ofRecord = await call("GET", `/api/records/${lantern}/exhibitions`, "reader");
    expect(ofRecord.status).toBe(200);
    expect(ofRecord.json.exhibitions).toHaveLength(1);
    expect(
      (await call("POST", "/api/exhibitions", "cataloger", { exhibition: exhibition(), other: 1 }))
        .status,
    ).toBe(422);
    // Install (T-154c): If-Match needed; with no place chosen it is refused, nothing moved.
    expect((await call("POST", `/api/exhibitions/${id}/install`, "cataloger", {})).status).toBe(
      428,
    );
    const noPlace = await call("POST", `/api/exhibitions/${id}/install`, "cataloger", {}, '"v2"');
    expect(noPlace.status).toBe(422);
    expect(noPlace.body).toContain("no_location");
    expect((await call("POST", `/api/exhibitions/${id}/close`, "reader", {}, '"v2"')).status).toBe(
      403,
    );
    expect(
      (
        await call("POST", "/api/exhibitions", "cataloger", {
          exhibition: exhibition({ number: "EX-2", type: "x" }),
        })
      ).status,
    ).toBe(422);
  });

  it("answers 404 alike for what the person can't open, 403 without catalog roles, 401 without a session", async () => {
    const root = await w.service.saveExhibition(
      { organizationId: w.a, actor: `user:${w.root}` },
      null,
      exhibition({ number: "EX-9", objects: [{ recordId: lantern }, { recordId: onTwo }] }),
      { expectedVersion: 0 },
    );
    if (!root.ok) throw new Error(JSON.stringify(root.issues));
    const id = root.value.exhibition.id;
    const missing = await call("GET", `/api/exhibitions/${newRecordId()}`, "cataloger");
    expect(missing.status).toBe(404);
    for (const who of ["cataloger", "other", "stranger"]) {
      const r = await call("GET", `/api/exhibitions/${id}`, who);
      expect(r.status, who).toBe(404);
      expect(r.body).toBe(missing.body);
      expect((await call("GET", `/api/exhibitions/${id}/history`, who)).status, who).toBe(404);
    }
    expect((await call("GET", "/api/exhibitions/not-an-id", "cataloger")).status).toBe(404);
    expect((await call("GET", "/api/exhibitions", "donor")).status).toBe(403);
    expect((await call("GET", "/api/exhibitions", undefined)).status).toBe(401);
    const list = await call("GET", "/api/exhibitions", "cataloger");
    expect(list.body).not.toContain(id);
  });
});
