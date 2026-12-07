// Merging authorities over HTTP (T-138d1, D-315): a cataloger merges two
// agents of their site and undoes it; CSRF and sign-in are needed; a record
// of another site that links to the merged one stops the merge without being
// named. Every person here is invented.
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { csrfTokenFor, type OrganizationId, type UserId } from "@oculus/core";
import type { FastifyInstance } from "fastify";
import { OCULUS_COOKIES } from "./cookies.js";
import { buildServer } from "./server.js";
import { CSRF_HEADER, SITE_HEADER, staffApiRoutes } from "./staff-api.js";
import { field, fullSession, makeAs, makeWorld, ok, type World } from "./staff-api.fixtures.js";
import { insertTemplateVersion } from "@oculus/db";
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
  ok(
    await insertTemplateVersion(w.db, {
      key: "t-person",
      organizationId: w.a,
      label: "People",
      appliesTo: ["agent"],
      fields: [field("note", "text")],
    }),
  );
  ok(
    await insertTemplateVersion(w.db, {
      key: "t-thing",
      organizationId: w.a,
      label: "Things",
      appliesTo: ["object"],
      fields: [field("maker", "record_link", { recordKinds: ["agent"] })],
    }),
  );
}, 120_000);

afterAll(async () => {
  await app.close();
  await w.db.close();
  await w.testDb.drop();
});

async function post(url: string, body?: unknown, csrf = true) {
  const token = tokens.cataloger ?? "";
  const res = await app.inject({
    method: "POST",
    url,
    headers: {
      origin: SAME_ORIGIN.origin,
      cookie: `${OCULUS_COOKIES.session}=${token}`,
      [SITE_HEADER]: w.a1,
      ...(csrf ? { [CSRF_HEADER]: csrfTokenFor(token) ?? "" } : {}),
      ...(body === undefined ? {} : { "content-type": "application/json" }),
    },
    ...(body === undefined ? {} : { payload: JSON.stringify(body) }),
  });
  return { status: res.statusCode, json: res.json<Record<string, unknown>>() };
}

const person = (title: string) => ({
  kind: "agent",
  agentType: "person",
  title,
  templateKey: "t-person",
  fields: {},
});
const thing = (title: string, maker: string) => ({
  kind: "object",
  title,
  templateKey: "t-thing",
  fields: { maker: { recordId: maker, label: "x" } },
});

describe("merging authorities over HTTP", () => {
  it("merges, then undoes", async () => {
    const kept = await makeAs(w, w.a, w.a1, person("Invented Teller"));
    const gone = await makeAs(w, w.a, w.a1, person("Teller, Invented"));
    await makeAs(w, w.a, w.a1, thing("Invented lamp", gone));
    const body = { mergedId: gone, keptVersion: 1, mergedVersion: 1 };
    expect((await post(`/api/authorities/${kept}/merge`, body, false)).status).toBe(403);
    const merged = await post(`/api/authorities/${kept}/merge`, body);
    expect(merged.status).toBe(201);
    expect(merged.json).toMatchObject({ keptId: kept, mergedId: gone, moved: 1, undone: false });
    const undone = await post(`/api/authority-merges/${String(merged.json.mergeId)}/undo`);
    expect([undone.status, undone.json.undone]).toEqual([200, true]);
  });

  it("is stopped, without naming it, by a record on another site that links to it", async () => {
    const kept = await makeAs(w, w.a, w.a1, person("Invented Keeper"));
    const gone = await makeAs(w, w.a, w.a1, person("Keeper, Invented"));
    await makeAs(w, w.a, w.a2, thing("Invented private site-two lamp", gone));
    const r = await post(`/api/authorities/${kept}/merge`, {
      mergedId: gone,
      keptVersion: 1,
      mergedVersion: 1,
    });
    expect(r.status).toBe(422);
    expect(JSON.stringify(r.json)).not.toMatch(/site-two|lamp/);
    expect((r.json.issues as { code: string }[]).map((i) => i.code)).toEqual([
      "links_you_cannot_change",
    ]);
  });

  it("refuses unknown body keys", async () => {
    const kept = await makeAs(w, w.a, w.a1, person("Invented Other"));
    const r = await post(`/api/authorities/${kept}/merge`, { mergedId: kept, siteId: w.a2 });
    expect(r.status).toBe(422);
  });
});
