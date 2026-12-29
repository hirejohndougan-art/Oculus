// The Authorities screen over HTTP (T-138a, D-293): `GET /api/authorities`
// and `GET /api/authorities/:id/uses`. The working site's authorities with
// their link counts; another site's, another organization's and a missing
// authority all answer 404 alike; people with no catalog permission get
// 403; nothing is answered without a session. Everything is invented.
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
let agentA1 = "";
let agentA2 = "";
let objectA1 = "";
const PRIVATE_LABEL = "Invented private label on site two";

const field = (key: string, kind: string, extra: Record<string, unknown> = {}) => ({
  key,
  label: key,
  kind,
  visibility: "public",
  required: false,
  repeatable: false,
  inherited: false,
  ...extra,
});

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
  await make("other", w.other, w.a);
  await make("stranger", w.stranger, w.b);
  await make("donor", w.donor, w.a);
  const me = { organizationId: w.a, actor: `user:${w.root}` };
  for (const template of [
    { key: "t-auth", label: "Authority", appliesTo: ["agent"], fields: [field("note", "text")] },
    {
      key: "t-obj",
      label: "Object",
      appliesTo: ["object"],
      fields: [
        field("creator", "record_link"),
        field("subjects", "controlled_term", { repeatable: true }),
        field("item_number", "text", { repeatable: true }),
      ],
    },
  ]) {
    const saved = await w.service.saveTemplate(me, template, { expectedVersion: 0 });
    if (!saved.ok) throw new Error(JSON.stringify(saved.issues));
  }
  const create = async (siteId: typeof w.a1, draft: Record<string, unknown>) => {
    const made = await w.service.createRecord({ ...me, siteId }, draft);
    if (!made.ok) throw new Error(JSON.stringify(made.issues));
    return made.value.record.id;
  };
  const agent = (title: string) => ({
    kind: "agent",
    agentType: "person",
    title,
    templateKey: "t-auth",
    fields: {},
  });
  agentA1 = await create(w.a1, agent("Invented Ada Teller"));
  agentA2 = await create(w.a2, agent("Invented Site-Two Person"));
  objectA1 = await create(w.a1, {
    kind: "object",
    title: "Invented lantern",
    templateKey: "t-obj",
    fields: { creator: { recordId: agentA1, label: "Invented Ada Teller" } },
  });
  // Subjects for S-576's suggestions: two uses of one, one of another, one on site two.
  const railroads = {
    label: "Railroads",
    vocabulary: "lcsh",
    uri: "http://id.loc.gov/authorities/subjects/sh85110870",
  };
  const fires = { label: "Invented town fires", vocabulary: "lcsh" };
  for (const [title, subjects] of [
    ["Invented depot photograph", [railroads, fires]],
    ["Invented timetable", [railroads]],
  ] as const) {
    await create(w.a1, { kind: "object", title, templateKey: "t-obj", fields: { subjects } });
  }
  // Numbers for S-3090: site one's are built up, a range among them; site two's are plain.
  for (const [site, title, numbers] of [
    [w.a1, "Invented ledger", ["AB1C2N0101"]],
    [w.a1, "Invented slides", ["AB7C9N0102 - AB7C9N0140", "no number"]],
    [w.a2, "Invented book", ["LIB-900"]],
  ] as const) {
    await create(site, {
      kind: "object",
      title,
      templateKey: "t-obj",
      fields: { item_number: numbers },
    });
  }
  await create(w.a2, {
    kind: "object",
    title: "Invented site-two map",
    templateKey: "t-obj",
    fields: { subjects: [{ label: PRIVATE_LABEL, vocabulary: "lcsh" }] },
  });
  await create(w.a2, {
    kind: "object",
    title: "Invented photograph",
    templateKey: "t-obj",
    fields: { creator: { recordId: agentA1, label: PRIVATE_LABEL } },
  });
}, 120_000);

afterAll(async () => {
  await app.close();
  await w.db.close();
  await w.testDb.drop();
});

async function get(url: string, as: string | undefined, site: string) {
  const token = as === undefined ? undefined : (tokens[as] ?? "");
  const res = await app.inject({
    method: "GET",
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
    },
  });
  return { status: res.statusCode, body: res.body, json: res.json<Record<string, unknown>>() };
}

describe("GET /api/authorities", () => {
  it("lists the working site's agents with their link counts", async () => {
    const r = await get("/api/authorities", "cataloger", w.a1);
    expect(r.status).toBe(200);
    expect(r.json.kind).toBe("agent");
    expect(r.json.next).toBeNull();
    expect(r.json.counts).toEqual({ agent: 1, place: 0, event: 0 });
    const list = r.json.authorities as {
      recordId: string;
      linkedRecords: number;
      attention: string[];
    }[];
    expect(list.map((a) => [a.recordId, a.linkedRecords, a.attention])).toEqual([
      [agentA1, 1, ["no_uri"]],
    ]);
    expect(r.body).not.toContain(agentA2);
    const filtered = await get(
      "/api/authorities?kind=agent&attention=unused&q=ada&limit=5",
      "cataloger",
      w.a1,
    );
    expect(filtered.status).toBe(200);
    expect(filtered.json.authorities).toEqual([]);
  });

  it("refuses malformed queries", async () => {
    for (const query of [
      "kind=AGENT",
      "kind=agent%3Bdrop",
      "attention=a-b",
      "after=-1",
      "after=01",
      "q=%20",
      "limit=0",
      "limit=500",
    ]) {
      expect((await get(`/api/authorities?${query}`, "cataloger", w.a1)).status, query).toBe(400);
    }
    expect((await get("/api/authorities?kind=object", "cataloger", w.a1)).status).toBe(422);
  });

  it("answers nothing without a session, and 403 without catalog permission", async () => {
    expect((await get("/api/authorities", undefined, w.a1)).status).toBe(401);
    expect((await get("/api/authorities", "donor", w.a1)).status).toBe(403);
  });

  it("never lists a site the person doesn't work on", async () => {
    const r = await get("/api/authorities", "other", w.a1);
    expect(r.status).not.toBe(200);
    expect(r.body).not.toContain(agentA1);
    const stranger = await get("/api/authorities", "stranger", w.a1);
    expect(stranger.status).not.toBe(200);
    expect(stranger.body).not.toContain(agentA1);
  });
});

describe("GET /api/authorities/:id/uses", () => {
  it("lists the site's records that link to an authority", async () => {
    const r = await get(`/api/authorities/${agentA1}/uses`, "cataloger", w.a1);
    expect(r.status).toBe(200);
    expect((r.json.authority as { recordId: string }).recordId).toBe(agentA1);
    expect((r.json.records as { recordId: string }[]).map((x) => x.recordId)).toEqual([objectA1]);
    expect(r.json.next).toBeNull();
    // The other site's record and the label it gives are never shown here.
    expect(r.body).not.toContain(PRIVATE_LABEL);
  });

  it("answers 404 alike for anything the person can't open here", async () => {
    const missing = await get(`/api/authorities/${newRecordId()}/uses`, "cataloger", w.a1);
    expect(missing.status).toBe(404);
    for (const [id, who, site] of [
      [objectA1, "cataloger", w.a1],
      [agentA2, "cataloger", w.a1],
      [agentA1, "other", w.a2],
      ["not-an-id", "cataloger", w.a1],
    ] as const) {
      const r = await get(`/api/authorities/${id}/uses`, who, site);
      expect(r.status, `${id} as ${who}`).toBe(404);
      expect(r.body).toBe(missing.body);
    }
    expect((await get(`/api/authorities/${agentA1}/uses?after=x`, "cataloger", w.a1)).status).toBe(
      400,
    );
  });
});

describe("GET /api/data-cleaning (T-138e1)", () => {
  it("reports the working site's link labels that differ, and nothing of another site", async () => {
    const r = await get("/api/data-cleaning?report=labels", "cataloger", w.a1);
    expect(r.status).toBe(200);
    expect(r.json.report).toBe("labels");
    expect(r.json.next).toBeNull();
    expect(r.json.entries).toEqual([]);
    expect(r.body).not.toContain(PRIVATE_LABEL);
    const terms = await get("/api/data-cleaning", "cataloger", w.a1);
    expect(terms.status).toBe(200);
    expect(terms.json.report).toBe("terms");
  });

  it("refuses malformed queries, and answers 403 and 401 as the other routes", async () => {
    for (const query of ["report=all", "after=x", "limit=0"]) {
      expect((await get(`/api/data-cleaning?${query}`, "cataloger", w.a1)).status, query).toBe(400);
    }
    expect((await get("/api/data-cleaning", "donor", w.a1)).status).toBe(403);
    expect((await get("/api/data-cleaning", undefined, w.a1)).status).toBe(401);
  });
});

describe("GET /api/term-suggestions (S-576)", () => {
  it("lists the field's terms used on the working site, most used first, then the starter list", async () => {
    const r = await get("/api/term-suggestions?field=subjects&vocabulary=lcsh", "cataloger", w.a1);
    expect(r.status, r.body).toBe(200);
    expect(r.json.used).toEqual([
      {
        label: "Railroads",
        uri: "http://id.loc.gov/authorities/subjects/sh85110870",
        vocabulary: "lcsh",
        uses: 2,
      },
      { label: "Invented town fires", uri: "", vocabulary: "lcsh", uses: 1 },
    ]);
    expect(r.body).not.toContain(PRIVATE_LABEL);
    const starters = r.json.starters as string[];
    expect(starters).toContain("Churches");
    // What the site uses already isn't offered again.
    expect(starters).not.toContain("Railroads");
    const narrowed = await get(
      "/api/term-suggestions?field=subjects&vocabulary=lcsh&words=FIRE",
      "cataloger",
      w.a1,
    );
    expect(narrowed.json).toEqual({
      used: [{ label: "Invented town fires", uri: "", vocabulary: "lcsh", uses: 1 }],
      starters: ["Fires"],
    });
    const genres = await get(
      "/api/term-suggestions?field=genre&vocabulary=lcgft",
      "cataloger",
      w.a1,
    );
    expect(genres.json.used).toEqual([]);
    expect(genres.json.starters).toContain("Photographs");
  });

  it("refuses malformed queries, and answers 403 and 401 as the other routes", async () => {
    expect((await get("/api/term-suggestions", "cataloger", w.a1)).status).toBe(400);
    for (const query of ["field=Bad-Key", `field=subjects&words=${"x".repeat(201)}`]) {
      expect((await get(`/api/term-suggestions?${query}`, "cataloger", w.a1)).status, query).toBe(
        422,
      );
    }
    expect((await get("/api/term-suggestions?field=subjects", "donor", w.a1)).status).toBe(403);
    expect((await get("/api/term-suggestions?field=subjects", undefined, w.a1)).status).toBe(401);
  });
});

describe("GET /api/next-number (S-3090)", () => {
  const next = (query: string, as: string | undefined = "cataloger", site: string = w.a1) =>
    get(`/api/next-number?field=item_number${query}`, as, site);

  it("goes on from the working site's own numbers, never another site's", async () => {
    expect((await next("")).json).toEqual({ example: "AB7C9N" });
    expect((await next("&start=AB3C3N")).json).toEqual({ value: "AB3C3N0141" });
    expect((await next("&start=LIB-")).json).toEqual({});
    expect((await next("", "other", w.a2)).json).toEqual({ value: "LIB-901" });
  });

  it("refuses malformed queries, and answers 403 and 401 as the other routes", async () => {
    expect((await get("/api/next-number", "cataloger", w.a1)).status).toBe(400);
    expect((await get("/api/next-number?field=Bad-Key", "cataloger", w.a1)).status).toBe(422);
    expect((await next(`&start=${"x".repeat(201)}`)).status).toBe(422);
    expect((await next("", "donor")).status).toBe(403);
    expect((await get("/api/next-number?field=item_number", undefined, w.a1)).status).toBe(401);
  });
});

describe("GET /api/name-groups (T-138e2)", () => {
  it("answers the groups for a template's text and link fields", async () => {
    const saved = await w.service.saveTemplate(
      { organizationId: w.a, actor: `user:${w.root}` },
      {
        key: "t-names",
        label: "Names",
        appliesTo: ["object"],
        fields: [field("creator", "record_link"), field("creator_text", "text")],
      },
      { expectedVersion: 0 },
    );
    if (!saved.ok) throw new Error(JSON.stringify(saved.issues));
    const made = await w.service.createRecord(
      { organizationId: w.a, actor: `user:${w.root}`, siteId: w.a1 },
      {
        kind: "object",
        title: "Invented note",
        templateKey: "t-names",
        fields: { creator_text: "Teller, Ada" },
      },
    );
    if (!made.ok) throw new Error(JSON.stringify(made.issues));
    const r = await get(
      "/api/name-groups?template=t-names&text=creator_text&link=creator",
      "cataloger",
      w.a1,
    );
    expect(r.status).toBe(200);
    expect(r.json.next).toBeNull();
    expect(r.json.groups).toMatchObject([
      { key: "ada teller", recordCount: 1, names: [{ name: "Teller, Ada", records: 1 }] },
    ]);
  });

  it("refuses malformed or missing queries, and answers 403 and 401 as the others", async () => {
    for (const query of [
      "",
      "template=t-names&text=creator_text",
      "template=T&text=creator_text&link=creator",
      "template=t-names&text=creator_text&link=creator&all=yes",
      "template=t-names&text=creator_text&link=creator&after=x",
    ]) {
      expect((await get(`/api/name-groups?${query}`, "cataloger", w.a1)).status, query).toBe(400);
    }
    const q = "/api/name-groups?template=t-names&text=creator_text&link=creator";
    expect((await get(q, "donor", w.a1)).status).toBe(403);
    expect((await get(q, undefined, w.a1)).status).toBe(401);
  });
});

describe("linking a group through the record routes (T-138e2)", () => {
  it("saves a record read with GET, its link field set, with PUT and If-Match", async () => {
    const created = await w.service.createRecord(
      { organizationId: w.a, actor: `user:${w.root}`, siteId: w.a1 },
      {
        kind: "object",
        title: "Invented postcard",
        templateKey: "t-names",
        fields: { creator_text: "Ada Teller" },
      },
    );
    if (!created.ok) throw new Error(JSON.stringify(created.issues));
    const id = created.value.record.id;
    const read = await get(`/api/records/${id}`, "cataloger", w.a1);
    expect(read.status).toBe(200);
    const record = read.json.record as { fields: Record<string, unknown> };
    const token = tokens.cataloger ?? "";
    const res = await app.inject({
      method: "PUT",
      url: `/api/records/${id}`,
      headers: {
        origin: SAME_ORIGIN.origin,
        [SITE_HEADER]: w.a1,
        cookie: `${OCULUS_COOKIES.session}=${token}`,
        [CSRF_HEADER]: csrfTokenFor(token) ?? "",
        "content-type": "application/json",
        "if-match": `"v${String(read.json.version)}"`,
      },
      payload: JSON.stringify({
        record: {
          ...record,
          fields: { ...record.fields, creator: { recordId: agentA1, label: "Ada Teller" } },
        },
      }),
    });
    expect(res.statusCode, res.body).toBe(200);
    const uses = await get(`/api/authorities/${agentA1}/uses`, "cataloger", w.a1);
    expect((uses.json.records as { recordId: string }[]).map((r) => r.recordId)).toContain(id);
  });
});
