// Ready-made profiles by kind of collection (T-177, D-481): listed for anyone
// who reads templates, applied only by a system manager with a recent sign-in,
// adding what is missing and never changing what the organization has.
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { csrfTokenFor, type OrganizationId, type UserId } from "@oculus/core";
import type { FastifyInstance } from "fastify";
import { OCULUS_COOKIES } from "./cookies.js";
import { buildServer } from "./server.js";
import { CSRF_HEADER, staffApiRoutes } from "./staff-api.js";
import { actorOf, ageSession, fullSession, makeWorld, type World } from "./staff-api.fixtures.js";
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
  method: "GET" | "POST" | "PUT" | "DELETE",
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
      cookie: `${OCULUS_COOKIES.session}=${token}`,
      ...(method === "GET" ? {} : { [CSRF_HEADER]: csrfTokenFor(token) ?? "" }),
      ...(body === undefined ? {} : { "content-type": "application/json" }),
    },
    ...(body === undefined ? {} : { payload: JSON.stringify(body) }),
  });
  return {
    status: res.statusCode,
    json: res.body === "" ? {} : res.json<Record<string, unknown>>(),
    res,
  };
}

const codes = (r: { json: Record<string, unknown> }) =>
  ((r.json.issues ?? []) as { code: string }[]).map((i) => i.code);

interface ProfileRow {
  key: string;
  state: string;
  templates: string[];
  recordTypes: { key: string }[];
}

describe("ready-made profiles", () => {
  it("lists the twelve profiles, local history first, for anyone who reads templates", async () => {
    const r = await call("GET", "/api/profiles", "cataloger");
    expect(r.status).toBe(200);
    expect(r.json.default).toBe("local-history");
    const rows = r.json.profiles as ProfileRow[];
    expect(rows.map((p) => p.key)).toEqual([
      "local-history",
      "fine-art",
      "anthropology-archaeology",
      "natural-history",
      "small-library",
      "language-materials",
      "archives",
      "archives-isadg",
      "archives-rad",
      "historic-house",
      "cemeteries-family-history",
      "newspapers",
    ]);
    expect(rows.find((p) => p.key === "fine-art")?.state).toBe("not_applied");
    const signedOut = await app.inject({ method: "GET", url: "/api/profiles" });
    expect(signedOut.statusCode).toBe(401);
  });

  it("adds a profile's templates and record types, and the record types then exist", async () => {
    const r = await call("POST", "/api/profiles", "root", { profiles: ["natural-history"] });
    expect(r.status).toBe(201);
    expect(r.json.createdTemplates).toEqual(
      expect.arrayContaining(["natural-history-specimen", "place-authority"]),
    );
    expect(r.json.createdRecordTypes).toEqual(expect.arrayContaining(["specimen", "locality"]));
    const types = await call("GET", "/api/record-types", "cataloger");
    const keys = (types.json.recordTypes as { key: string; defaultTemplateKey: string }[]).map(
      (t) => `${t.key}:${t.defaultTemplateKey}`,
    );
    expect(keys).toContain("specimen:natural-history-specimen");
    const template = await call("GET", "/api/templates/natural-history-specimen", "cataloger");
    expect(template.status).toBe(200);
    const rows = (await call("GET", "/api/profiles", "cataloger")).json.profiles as ProfileRow[];
    expect(rows.find((p) => p.key === "natural-history")?.state).toBe("applied");
    // The other organization has none of it.
    const other = await call("GET", "/api/templates/natural-history-specimen", "stranger");
    expect(other.status).not.toBe(200);
  });

  it("adds the language materials: a word's form and its record types (T-175)", async () => {
    const r = await call("POST", "/api/profiles", "root", { profiles: ["language-materials"] });
    expect(r.status).toBe(201);
    expect(r.json.createdTemplates).toEqual(expect.arrayContaining(["dictionary-entry"]));
    const types = await call("GET", "/api/record-types", "cataloger");
    const keys = (types.json.recordTypes as { key: string; defaultTemplateKey: string }[]).map(
      (t) => `${t.key}:${t.defaultTemplateKey}`,
    );
    expect(keys).toEqual(
      expect.arrayContaining([
        "dictionary-word:dictionary-entry",
        "word-list:dacs-archival-unit",
        "speaker:isaar-cpf-agent",
      ]),
    );
    const template = await call("GET", "/api/templates/dictionary-entry", "cataloger");
    expect(template.status).toBe(200);
  });

  it("applies another profile beside it, keeping what is shared, and applying again adds nothing", async () => {
    const r = await call("POST", "/api/profiles", "root", {
      profiles: ["natural-history", "small-library"],
    });
    expect(r.status).toBe(201);
    expect(r.json.createdTemplates).toEqual(["library-book", "mods-item"]);
    expect(r.json.keptTemplates).toEqual(expect.arrayContaining(["place-authority"]));
    expect(r.json.createdRecordTypes).toEqual(["book", "author", "digital-library-item"]);
    const again = await call("POST", "/api/profiles", "root", { profiles: ["small-library"] });
    expect(again.status).toBe(201);
    expect(again.json.createdTemplates).toEqual([]);
    expect(again.json.createdRecordTypes).toEqual([]);
  });

  it("never changes a template or record type the organization already has", async () => {
    const before = await call("GET", "/api/templates/place-authority", "root");
    const r = await call("POST", "/api/profiles", "root", { profiles: ["fine-art"] });
    expect(r.status).toBe(201);
    const after = await call("GET", "/api/templates/place-authority", "root");
    expect(after.json.version).toBe(before.json.version);
    expect(r.json.keptTemplates).toEqual(expect.arrayContaining(["place-authority"]));
  });

  it("adds a profile's starter stage sets only for a kind with none yet (S-483)", async () => {
    // Natural history, applied above, brought the photography set for objects.
    const sets = await call("GET", "/api/stage-sets", "cataloger");
    const labels = (s: typeof sets) =>
      (s.json.sets as { definition: { label: string; appliesTo: { kind: string } } }[]).map(
        (x) => `${x.definition.label}:${x.definition.appliesTo.kind}`,
      );
    expect(labels(sets)).toEqual(["Small museum photography:object"]);
    const rows = (await call("GET", "/api/profiles", "cataloger")).json.profiles as (ProfileRow & {
      stageSets: { key: string; stages: string[]; kindHasSet: boolean }[];
    })[];
    expect(rows.find((p) => p.key === "local-history")?.stageSets).toEqual([
      expect.objectContaining({ key: "small-museum-photography", kindHasSet: true }),
      expect.objectContaining({
        key: "archival-processing",
        kindHasSet: false,
        stages: ["Accessioned", "Arranged", "Described", "Proofread"],
      }),
    ]);
    expect(rows.find((p) => p.key === "small-library")?.stageSets).toEqual([]);
    const r = await call("POST", "/api/profiles", "root", { profiles: ["local-history"] });
    expect(r.status).toBe(201);
    expect(r.json.createdStageSets).toEqual(["archival-processing"]);
    expect(r.json.keptStageSets).toEqual(["small-museum-photography"]);
    const after = await call("GET", "/api/stage-sets", "cataloger");
    expect(labels(after).sort()).toEqual([
      "Archival processing:archival_unit",
      "Small museum photography:object",
    ]);
    // Again: nothing more.
    const again = await call("POST", "/api/profiles", "root", { profiles: ["local-history"] });
    expect(again.json.createdStageSets).toEqual([]);
  });

  it("brings each profile's ready-made reports for all staff, once, and they run (S-489)", async () => {
    interface Saved {
      id: string;
      name: string;
      starterKey: string | null;
      organization: boolean;
      mayChange: boolean;
      version: number;
      definition: unknown;
    }
    const reports = async (as: string) =>
      ((await call("GET", "/api/reports/saved", as)).json.reports as Saved[]).filter(
        (r) => r.organization,
      );
    // Natural history, small library, language materials, fine art and local history came above.
    const mine = await reports("cataloger");
    expect(mine.map((r) => r.starterKey)).toEqual(
      expect.arrayContaining([
        "specimens-by-family",
        "type-specimens",
        "books-by-author",
        "archival-collections",
        "museum-objects-by-name",
        "words-without-recordings",
      ]),
    );
    expect(mine.every((r) => !r.mayChange)).toBe(true);
    expect((await reports("root")).every((r) => r.mayChange)).toBe(true);
    expect(await reports("stranger")).toEqual([]);
    for (const r of mine) {
      // As the cataloger, past the HTTP route's own limit on reports a minute.
      const run = await w.service.runReport(
        { organizationId: w.a, actor: actorOf(w.cataloger) },
        r.definition,
      );
      expect([r.name, run.ok ? [] : run.issues]).toEqual([r.name, []]);
    }
    // Renamed, it is still the profile's: adding again adds nothing.
    const family = mine.find((r) => r.starterKey === "specimens-by-family");
    const renamed = await call("PUT", `/api/reports/saved/${family?.id ?? ""}`, "root", {
      name: "Our specimens",
      definition: family?.definition,
      shared: false,
      organization: true,
      expectedVersion: 1,
    });
    expect(renamed.status).toBe(200);
    const again = await call("POST", "/api/profiles", "root", { profiles: ["natural-history"] });
    expect(again.json).toMatchObject({
      createdReports: [],
      keptReports: ["specimens-by-family", "type-specimens"],
      unfitReports: [],
    });
    // Deleted, the profile offers it again and brings it back.
    const gone = await call("DELETE", `/api/reports/saved/${family?.id ?? ""}?version=2`, "root");
    expect(gone.status).toBe(204);
    const row = (
      (await call("GET", "/api/profiles", "cataloger")).json.profiles as (ProfileRow & {
        reports: unknown[];
      })[]
    ).find((p) => p.key === "natural-history");
    expect(row?.reports).toEqual([
      { key: "specimens-by-family", name: "Specimens by family", has: false },
      { key: "type-specimens", name: "Type specimens", has: true },
    ]);
    const back = await call("POST", "/api/profiles", "root", { profiles: ["natural-history"] });
    expect(back.json.createdReports).toEqual(["specimens-by-family"]);
  });

  it("refuses no profiles, unknown ones, repeats and unknown body keys", async () => {
    for (const profiles of [
      [],
      "fine-art",
      ["nope"],
      ["__proto__"],
      ["fine-art", "fine-art"],
      null,
    ]) {
      const r = await call("POST", "/api/profiles", "root", { profiles });
      expect([JSON.stringify(profiles), r.status]).toEqual([JSON.stringify(profiles), 422]);
    }
    expect(codes(await call("POST", "/api/profiles", "root", { profiles: ["nope"] }))).toEqual([
      "unknown_profile",
    ]);
    const extra = await call("POST", "/api/profiles", "root", {
      profiles: ["fine-art"],
      organizationId: w.b,
    });
    expect(extra.status).toBe(422);
  });

  it("only a system manager with a recent sign-in may apply one", async () => {
    for (const who of ["manager", "cataloger", "stranger"]) {
      const r = await call("POST", "/api/profiles", who, {
        profiles: ["anthropology-archaeology"],
      });
      expect([who, r.status]).toEqual([who, 403]);
    }
    const stale = await call("POST", "/api/profiles", "stale", {
      profiles: ["anthropology-archaeology"],
    });
    expect(stale.status).toBe(403);
    const rows = (await call("GET", "/api/profiles", "root")).json.profiles as ProfileRow[];
    expect(rows.find((p) => p.key === "anthropology-archaeology")?.state).not.toBe("applied");
  });
});
