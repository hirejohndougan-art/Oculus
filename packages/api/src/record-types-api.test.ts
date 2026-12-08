// Saving a record type over HTTP (T-047b1, D-037, D-053): `PUT
// /api/record-types/:key`. Only someone who may change definitions (a
// system manager, D-072) saves one, with a recent sign-in, from the version
// the edit started from; core's rules decide what a type may be, against
// its default template as stored; a change of kind that would leave records
// of the type with another kind is a 409 until confirmed. Every person,
// type and record is invented.
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { csrfTokenFor, newOrganizationId, type OrganizationId, type UserId } from "@oculus/core";
import type { FastifyInstance } from "fastify";
import { OCULUS_COOKIES } from "./cookies.js";
import { buildServer } from "./server.js";
import { CSRF_HEADER, staffApiRoutes } from "./staff-api.js";
import {
  ageSession,
  fullSession,
  makeAs,
  makeWorld,
  objectDraft,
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
  await make("root", w.root, w.a);
  await make("rootB", w.root, w.b);
  await make("manager", w.manager, w.a);
  await make("cataloger", w.cataloger, w.a);
  await make("stranger", w.stranger, w.b);
  const stale = await fullSession(w.db, w.root, w.a);
  await ageSession(w.db, stale.sessionId, 11 * 60);
  tokens.stale = stale.token;
}, 120_000);

afterAll(async () => {
  await app.close();
  await w.db.close();
  await w.testDb.drop();
});

async function call(
  method: "GET" | "PUT",
  url: string,
  as: string,
  body?: unknown,
  headers: Record<string, string> = {},
) {
  const token = tokens[as] ?? "";
  const res = await app.inject({
    method,
    url,
    headers: {
      origin: SAME_ORIGIN.origin,
      cookie: `${OCULUS_COOKIES.session}=${token}`,
      ...(method === "GET" ? {} : { [CSRF_HEADER]: csrfTokenFor(token) ?? "" }),
      ...(body === undefined ? {} : { "content-type": "application/json" }),
      ...headers,
    },
    ...(body === undefined ? {} : { payload: JSON.stringify(body) }),
  });
  return { status: res.statusCode, json: res.json<Record<string, unknown>>(), res };
}

const NEW = { "if-none-match": "*" };
const LANTERN = { label: "Lantern", kind: "object", defaultTemplateKey: "t-object" };
const codes = (r: { json: Record<string, unknown> }) =>
  ((r.json.issues ?? []) as { code: string }[]).map((i) => i.code);
const listed = async (as: string) =>
  ((await call("GET", "/api/record-types", as)).json.recordTypes ?? []) as {
    key: string;
    label: string;
    kind: string;
  }[];

describe("saving a record type", () => {
  it("is for a system manager only, with a recent sign-in", async () => {
    for (const who of ["manager", "cataloger"]) {
      const r = await call("PUT", "/api/record-types/lantern", who, { recordType: LANTERN }, NEW);
      expect([who, r.status, r.json]).toEqual([who, 403, { error: "not_permitted" }]);
    }
    const other = await call(
      "PUT",
      "/api/record-types/lantern",
      "stranger",
      { recordType: LANTERN },
      NEW,
    );
    expect(other.status).toBe(403);
    const stale = await call(
      "PUT",
      "/api/record-types/lantern",
      "stale",
      { recordType: LANTERN },
      NEW,
    );
    expect([stale.status, stale.json.error]).toEqual([403, "reauthentication_required"]);
    expect(await listed("root")).toEqual([]);
  });

  it("stores the first version, then the next from If-Match; a stale edit is 412, none 428", async () => {
    const none = await call("PUT", "/api/record-types/lantern", "root", { recordType: LANTERN });
    expect(none.status).toBe(428);
    const first = await call(
      "PUT",
      "/api/record-types/lantern",
      "root",
      { recordType: LANTERN },
      NEW,
    );
    expect(first.status).toBe(201);
    expect(first.res.headers.etag).toBe('"v1"');
    expect(first.json).toEqual({
      key: "lantern",
      version: 1,
      recordType: { ...LANTERN, key: "lantern", organizationId: w.a },
    });
    // The list says the version an edit starts from.
    expect(await listed("cataloger")).toEqual([
      {
        key: "lantern",
        label: "Lantern",
        kind: "object",
        defaultTemplateKey: "t-object",
        version: 1,
      },
    ]);
    // The other organization has none of it.
    expect(await listed("stranger")).toEqual([]);

    const again = await call(
      "PUT",
      "/api/record-types/lantern",
      "root",
      { recordType: LANTERN },
      NEW,
    );
    expect([again.status, again.json.error]).toEqual([412, "version_conflict"]);
    const unknown = await call(
      "PUT",
      "/api/record-types/never-made",
      "root",
      { recordType: LANTERN },
      { "if-match": '"v3"' },
    );
    expect([unknown.status, unknown.json.error]).toEqual([412, "version_conflict"]);
    const renamed = await call(
      "PUT",
      "/api/record-types/lantern",
      "root",
      {
        recordType: {
          ...LANTERN,
          label: "Lanterns and lamps",
          description: "Anything that gave light.",
          icon: "catalog-card",
        },
      },
      { "if-match": '"v1"' },
    );
    expect([renamed.status, renamed.json.version]).toEqual([200, 2]);
    expect(renamed.res.headers.etag).toBe('"v2"');
    const stale = await call(
      "PUT",
      "/api/record-types/lantern",
      "root",
      { recordType: LANTERN },
      { "if-match": '"v1"' },
    );
    expect(stale.status).toBe(412);
    expect(await listed("root")).toMatchObject([
      { key: "lantern", label: "Lanterns and lamps", icon: "catalog-card" },
    ]);
  });

  it("refuses what core refuses, another key or organization in the body, and stray keys", async () => {
    const save = (recordType: unknown, key = "bad-type", extra: Record<string, unknown> = {}) =>
      call("PUT", `/api/record-types/${key}`, "root", { recordType, ...extra }, NEW);
    // A template for another kind, and one that doesn't exist.
    const wrongKind = await save({ ...LANTERN, defaultTemplateKey: "t-unit" });
    expect([wrongKind.status, codes(wrongKind)]).toEqual([422, ["template_wrong_kind"]]);
    const noTemplate = await save({ ...LANTERN, defaultTemplateKey: "t-never" });
    expect([noTemplate.status, codes(noTemplate)]).toEqual([422, ["unknown_template"]]);
    const noLabel = await save({ kind: "object", defaultTemplateKey: "t-object" });
    expect(noLabel.status).toBe(422);
    const badIcon = await save({ ...LANTERN, icon: "no-such-icon" });
    expect([badIcon.status, codes(badIcon)]).toEqual([422, ["invalid_icon"]]);
    const badKind = await save({ ...LANTERN, kind: "spaceship" });
    expect(badKind.status).toBe(422);
    const badKey = await save(LANTERN, "Bad%20Key");
    expect([badKey.status, codes(badKey)]).toEqual([422, ["invalid_key"]]);
    const otherKey = await save({ ...LANTERN, key: "another" });
    expect([otherKey.status, codes(otherKey)]).toEqual([422, ["wrong_key"]]);
    for (const organizationId of [w.b, newOrganizationId()]) {
      const r = await save({ ...LANTERN, organizationId });
      expect([r.status, codes(r)]).toEqual([422, ["wrong_organization"]]);
    }
    expect((await save(LANTERN, "bad-type", { confirmPublished: true })).status).toBe(422);
    expect((await save("lantern")).status).toBe(400);
    expect((await listed("root")).map((t) => t.key)).toEqual(["lantern"]);
    // Organization B's manager saves B's own type with the same key: A's is untouched.
    const inB = await call(
      "PUT",
      "/api/record-types/lantern",
      "rootB",
      { recordType: LANTERN },
      NEW,
    );
    expect(inB.status).toBe(201);
    expect((inB.json.recordType as { organizationId: string }).organizationId).toBe(w.b);
    expect(await listed("root")).toMatchObject([{ key: "lantern", label: "Lanterns and lamps" }]);
  });

  it("asks before a change of kind that leaves records of the type with another kind", async () => {
    const made = await call(
      "PUT",
      "/api/record-types/box-file",
      "root",
      { recordType: { label: "Box file", kind: "object", defaultTemplateKey: "t-object" } },
      NEW,
    );
    expect(made.status).toBe(201);
    // No record uses it yet: the kind changes without a question.
    const unit = { label: "Box file", kind: "archival_unit", defaultTemplateKey: "t-unit" };
    const free = await call(
      "PUT",
      "/api/record-types/box-file",
      "root",
      { recordType: unit },
      { "if-match": '"v1"' },
    );
    expect([free.status, free.json.version]).toEqual([200, 2]);
    const back = await call(
      "PUT",
      "/api/record-types/box-file",
      "root",
      { recordType: { ...unit, kind: "object", defaultTemplateKey: "t-object" } },
      { "if-match": '"v2"' },
    );
    expect(back.status).toBe(200);

    // Two objects of the type, one on each site.
    const first = await makeAs(w, w.a, w.a1, {
      ...objectDraft("A box file"),
      recordTypeKey: "box-file",
    });
    await makeAs(w, w.a, w.a2, { ...objectDraft("Another box file"), recordTypeKey: "box-file" });
    const asked = await call(
      "PUT",
      "/api/record-types/box-file",
      "root",
      { recordType: unit },
      { "if-match": '"v3"' },
    );
    expect([asked.status, asked.json.error]).toEqual([409, "confirmation_required"]);
    const issues = asked.json.issues as { path: string[]; code: string; message: string }[];
    expect(issues.map((i) => [i.path, i.code])).toEqual([
      [["confirm", "kind_changed", "box-file"], "needs_confirmation"],
    ]);
    // Counts and keys only: no record's title.
    expect(issues[0]?.message).toContain("2");
    expect(asked.res.body).not.toContain("A box file");
    expect(asked.res.body).not.toContain(first);
    // A confirmation of something else isn't this one.
    const wrong = await call(
      "PUT",
      "/api/record-types/box-file",
      "root",
      { recordType: unit, confirm: [{ code: "kind_changed", key: "lantern" }] },
      { "if-match": '"v3"' },
    );
    expect(wrong.status).toBe(409);
    // A change that can't be saved is said before any confirmation is asked.
    const unsavable = await call(
      "PUT",
      "/api/record-types/box-file",
      "root",
      { recordType: { ...unit, defaultTemplateKey: "t-object" } },
      { "if-match": '"v3"' },
    );
    expect([unsavable.status, codes(unsavable)]).toEqual([422, ["template_wrong_kind"]]);
    const confirmed = await call(
      "PUT",
      "/api/record-types/box-file",
      "root",
      { recordType: unit, confirm: [{ code: "kind_changed", key: "box-file" }] },
      { "if-match": '"v3"' },
    );
    expect([confirmed.status, confirmed.json.version]).toEqual([200, 4]);
    // The label alone never asks, records or not.
    const relabelled = await call(
      "PUT",
      "/api/record-types/box-file",
      "root",
      { recordType: { ...unit, label: "Box files" } },
      { "if-match": '"v4"' },
    );
    expect(relabelled.status).toBe(200);
  });
});
