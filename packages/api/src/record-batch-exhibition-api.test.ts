// Batch adding a set's records to a physical exhibition, or taking them
// off it, over HTTP (T-147c2c, D-357): one ordinary save of the
// exhibition at the version previewed; agents, places and events are never
// shown; an exhibition out of sight answers like a missing one; a save the
// exhibition's own checks refuse changes nothing; a set of another
// organization is 404; CSRF is required. Everything here is invented.
import { randomUUID } from "node:crypto";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { csrfTokenFor, type OrganizationId, type UserId } from "@oculus/core";
import type { FastifyInstance } from "fastify";
import { OCULUS_COOKIES } from "./cookies.js";
import { buildServer } from "./server.js";
import { CSRF_HEADER, SITE_HEADER, staffApiRoutes } from "./staff-api.js";
import {
  actorOf,
  fullSession,
  field,
  makeAs,
  makeObject,
  makeWorld,
  ok,
  type World,
} from "./staff-api.fixtures.js";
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
  await make("cataloger", w.cataloger, w.a);
  await make("manager", w.manager, w.a);
  await make("reader", w.reader, w.a);
  await make("stranger", w.stranger, w.b);
}, 120_000);

afterAll(async () => {
  await app.close();
  await w.db.close();
  await w.testDb.drop();
});

async function call(
  url: string,
  as: string,
  body: unknown,
  {
    site = w.a1,
    csrf = true,
    method = "POST",
  }: { site?: string; csrf?: boolean; method?: "PUT" | "POST" } = {},
) {
  const token = tokens[as] ?? "";
  const res = await app.inject({
    method,
    url,
    headers: {
      origin: SAME_ORIGIN.origin,
      cookie: `${OCULUS_COOKIES.session}=${token}`,
      [SITE_HEADER]: site,
      ...(csrf ? { [CSRF_HEADER]: csrfTokenFor(token) ?? "" } : {}),
      "content-type": "application/json",
    },
    payload: JSON.stringify(body),
  });
  return {
    status: res.statusCode,
    json: res.body === "" ? {} : res.json<Record<string, unknown>>(),
  };
}

const codes = (r: { json: Record<string, unknown> }) =>
  ((r.json.issues ?? []) as { code: string }[]).map((i) => i.code);

interface Row {
  id: string;
  title: string;
  applies: boolean;
  issues: { code: string }[];
}
interface Result {
  id: string;
  outcome: string;
  issues?: { code: string }[];
}

const root = (org = w.a) => ({ organizationId: org, actor: actorOf(w.root) });

async function makeSet(as: string, recordIds: string[]): Promise<string> {
  const id = randomUUID();
  const made = await call(
    `/api/sets/${id}`,
    as,
    { name: "Invented show list", shared: false, contents: { recordIds }, expectedVersion: 0 },
    { method: "PUT" },
  );
  expect(made.status).toBe(201);
  return id;
}

let numbers = 0;
async function makeExhibition(objects: string[], org = w.a, status = "planned") {
  numbers += 1;
  const saved = ok(
    await w.service.saveExhibition(
      root(org),
      null,
      {
        number: `EX-B${String(numbers)}`,
        title: "Invented harbor days",
        type: "temporary",
        status,
        ...(status === "planned" ? {} : { opensOn: "2026-01-10", closesOn: "2026-03-01" }),
        curatorIds: [],
        objects: objects.map((recordId) => ({ recordId, case: "Case 1" })),
      },
      { expectedVersion: 0 },
    ),
  );
  return { id: saved.exhibition.id as string, version: saved.version };
}

const shownIn = async (id: string) =>
  ok(await w.service.readExhibition(root(), id)).exhibition.objects.map((o) => o.recordId);

describe("batch adding to an exhibition (T-147c2c)", () => {
  it("previews, adds the records not shown yet in one save, and takes them off again", async () => {
    const one = (await makeObject(w, w.a, w.a1, "Invented ship model")).id;
    const two = (await makeObject(w, w.a, w.a1, "Invented ship bell")).id;
    ok(
      await w.service.saveTemplate(
        root(),
        {
          key: "t-agent-c2c",
          label: "Agent",
          appliesTo: ["agent"],
          fields: [field("note", "text")],
        },
        { expectedVersion: 0 },
      ),
    );
    const person = await makeAs(w, w.a, w.a1, {
      kind: "agent",
      agentType: "person",
      title: "Invented Captain",
      templateKey: "t-agent-c2c",
      fields: {},
    });
    const away = (await makeObject(w, w.a, w.a2, "Invented Site Two anchor")).id;
    const ex = await makeExhibition([two]);
    const members = [one, two, away, person];
    const setId = await makeSet("cataloger", members);

    const preview = await call(`/api/sets/${setId}/batch-exhibition/preview`, "cataloger", {
      action: "add",
      exhibitionId: ex.id,
    });
    expect(preview.status).toBe(200);
    expect(preview.json.version).toBe(ex.version);
    const rows = preview.json.rows as Row[];
    expect(rows.slice(0, 2).map((r) => r.applies)).toEqual([true, false]);
    expect(JSON.stringify(preview.json)).not.toContain("Site Two");
    expect(rows[2]?.issues.map((i) => i.code)).toEqual(["not_exhibitable"]);
    expect(rows[2]?.applies).toBe(false);

    const applied = await call(`/api/sets/${setId}/batch-exhibition/apply`, "cataloger", {
      action: "add",
      exhibitionId: ex.id,
      expectedVersion: ex.version,
      records: members,
    });
    expect(applied.status).toBe(200);
    const results = applied.json.results as Result[];
    expect(results.map((r) => r.outcome)).toEqual(["added", "unchanged", "refused", "refused"]);
    expect(results[2]?.issues?.map((i) => i.code)).toEqual(["not_in_set"]);
    expect(results[3]?.issues?.map((i) => i.code)).toEqual(["not_exhibitable"]);
    expect(await shownIn(ex.id)).toEqual([two, one]);
    expect(applied.json.version).toBe(ex.version + 1);

    const stale = await call(`/api/sets/${setId}/batch-exhibition/apply`, "cataloger", {
      action: "take",
      exhibitionId: ex.id,
      expectedVersion: ex.version,
      records: [one],
    });
    expect(codes(stale)).toEqual(["version_conflict"]);
    const taken = await call(`/api/sets/${setId}/batch-exhibition/apply`, "cataloger", {
      action: "take",
      exhibitionId: ex.id,
      expectedVersion: ex.version + 1,
      records: [one, two],
    });
    expect((taken.json.results as Result[]).map((r) => r.outcome)).toEqual(["taken", "taken"]);
    expect(await shownIn(ex.id)).toEqual([]);
  });

  it("answers an exhibition out of sight like a missing one, and saves nothing it may not", async () => {
    const one = (await makeObject(w, w.a, w.a1, "Invented oar")).id;
    const far = (await makeObject(w, w.a, w.a2, "Invented far oar")).id;
    // An exhibition showing a record of another site: the cataloger may not see it.
    const hidden = await makeExhibition([far]);
    const foreign = await makeExhibition([], w.b);
    const setId = await makeSet("cataloger", [one]);
    for (const exhibitionId of [hidden.id, foreign.id, randomUUID(), 3]) {
      const preview = await call(`/api/sets/${setId}/batch-exhibition/preview`, "cataloger", {
        action: "add",
        exhibitionId,
      });
      expect(preview.status).not.toBe(200);
      expect(codes(preview)).toEqual(
        codes(
          await call(`/api/sets/${setId}/batch-exhibition/preview`, "cataloger", {
            action: "add",
            exhibitionId: randomUUID(),
          }),
        ),
      );
      const apply = await call(`/api/sets/${setId}/batch-exhibition/apply`, "cataloger", {
        action: "add",
        exhibitionId,
        expectedVersion: 1,
        records: [one],
      });
      expect(apply.status).not.toBe(200);
    }
    expect(await shownIn(hidden.id)).toEqual([far]);
    const reader = await makeSet("reader", [one]);
    const open = await makeExhibition([]);
    const refused = await call(`/api/sets/${reader}/batch-exhibition/apply`, "reader", {
      action: "add",
      exhibitionId: open.id,
      expectedVersion: open.version,
      records: [one],
    });
    expect(refused.status).not.toBe(200);
    expect(await shownIn(open.id)).toEqual([]);
    const base = { action: "add", exhibitionId: open.id, expectedVersion: 1, records: [one] };
    for (const [body, code] of [
      [{ ...base, action: "show" }, "invalid_action"],
      [{ ...base, expectedVersion: 0 }, "invalid_version"],
      [{ ...base, records: [one, one] }, "invalid_records"],
      [{ ...base, objects: [] }, "unknown_property"],
    ] as const) {
      expect(
        codes(await call(`/api/sets/${setId}/batch-exhibition/apply`, "cataloger", body)),
      ).toEqual([code]);
    }
    const outsider = await call(
      `/api/sets/${setId}/batch-exhibition/preview`,
      "stranger",
      { action: "add", exhibitionId: foreign.id },
      { site: w.b1 },
    );
    expect(outsider.status).toBe(404);
    const noCsrf = await call(`/api/sets/${setId}/batch-exhibition/apply`, "cataloger", base, {
      csrf: false,
    });
    expect(noCsrf.status).toBe(403);
    expect(await shownIn(open.id)).toEqual([]);
  });

  it("takes nothing off an installed exhibition and adds nothing to a past one (review)", async () => {
    const one = (await makeObject(w, w.a, w.a1, "Invented flag")).id;
    const installed = await makeExhibition([one], w.a, "installed");
    const closed = await makeExhibition([], w.a, "closed");
    const setId = await makeSet("cataloger", [one]);
    const take = await call(`/api/sets/${setId}/batch-exhibition/apply`, "cataloger", {
      action: "take",
      exhibitionId: installed.id,
      expectedVersion: installed.version,
      records: [one],
    });
    expect(codes(take)).toEqual(["exhibition_installed"]);
    expect(await shownIn(installed.id)).toEqual([one]);
    const add = await call(`/api/sets/${setId}/batch-exhibition/apply`, "cataloger", {
      action: "add",
      exhibitionId: closed.id,
      expectedVersion: closed.version,
      records: [one],
    });
    expect(codes(add)).toEqual(["exhibition_over"]);
    expect(await shownIn(closed.id)).toEqual([]);
  });
});
