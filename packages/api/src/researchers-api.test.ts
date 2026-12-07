// The reading room's researcher register over HTTP (T-198a, D-344): a site
// manager registers, reads, changes with If-Match, records visits and
// deletes on request; the change log names no one; nobody without the
// researcher permissions on the researcher's site sees one (another site's
// manager, another organization, a cataloger, Claude's abilities), and they
// all get the same 404 for one out of sight; an ID number is never kept.
// Every name is invented.
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { ASSISTANT_ABILITY_PERMISSIONS, csrfTokenFor, type UserId } from "@oculus/core";
import { sql } from "@oculus/db";
import type { FastifyInstance } from "fastify";
import { OCULUS_COOKIES } from "./cookies.js";
import { buildServer } from "./server.js";
import { CSRF_HEADER, SITE_HEADER, staffApiRoutes } from "./staff-api.js";
import { fullSession, makeWorld, type World } from "./staff-api.fixtures.js";
import { SAME_ORIGIN, TEST_ENV } from "./test-server.fixtures.js";
import { grant } from "../../service/src/people.fixtures.js";

let w: World;
let app: FastifyInstance;
const tokens: Record<string, string> = {};

beforeAll(async () => {
  w = await makeWorld();
  app = await buildServer({
    env: TEST_ENV,
    routes: staffApiRoutes({ db: w.db, service: w.service, log: () => undefined }),
  });
  const otherManager: UserId = await w.member(w.a, "otto");
  await grant(w.service, w.root, w.a, { userId: otherManager, role: "site_manager", siteId: w.a2 });
  for (const [name, user, org] of [
    ["manager", w.manager, w.a],
    ["otherManager", otherManager, w.a],
    ["cataloger", w.cataloger, w.a],
    ["donor", w.donor, w.a],
    ["stranger", w.stranger, w.b],
  ] as const) {
    tokens[name] = (await fullSession(w.db, user, org)).token;
  }
}, 120_000);

afterAll(async () => {
  await app.close();
  await w.db.close();
  await w.testDb.drop();
});

async function call(
  method: "GET" | "POST" | "PUT" | "DELETE",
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

const ada = (extra: Record<string, unknown> = {}) => ({
  siteId: w.a1,
  name: "Ada Invented",
  email: "ada@example.org",
  affiliation: "Invented University",
  topic: "Depots of the invented railroad",
  rulesAgreedOn: "2026-12-01",
  rulesAgreedBy: "signed",
  idChecked: true,
  idCheckNote: "Driver's licence, Texas",
  ...extra,
});

describe("the researcher routes (T-198a)", () => {
  it("registers, reads, changes with If-Match, records visits and deletes on request", async () => {
    const made = await call("POST", "/api/researchers", "manager", { researcher: ada() });
    expect(made.status, made.body).toBe(201);
    expect(made.etag).toBe('"v1"');
    const id = (made.json.researcher as { id: string }).id;

    const listed = await call("GET", "/api/researchers", "manager");
    expect(listed.status).toBe(200);
    expect((listed.json.researchers as unknown[]).length).toBe(1);

    const stale = await call(
      "PUT",
      `/api/researchers/${id}`,
      "manager",
      { researcher: ada({ topic: "Changed" }) },
      '"v9"',
    );
    expect(stale.status).toBe(412);
    const changed = await call(
      "PUT",
      `/api/researchers/${id}`,
      "manager",
      { researcher: ada({ topic: "Changed" }) },
      '"v1"',
    );
    expect(changed.status, changed.body).toBe(200);
    expect(changed.etag).toBe('"v2"');

    const visit = await call("POST", `/api/researchers/${id}/visits`, "manager", {
      visit: { on: "2026-12-02", note: "Boxes 4 and 5." },
    });
    expect(visit.status, visit.body).toBe(201);
    const visitId = (visit.json.visit as { id: string }).id;
    expect((visit.json.visit as { siteId: string }).siteId).toBe(w.a1);
    const future = await call("POST", `/api/researchers/${id}/visits`, "manager", {
      visit: { on: "2999-01-01" },
    });
    expect(future.status).toBe(422);

    const read = await call("GET", `/api/researchers/${id}`, "manager");
    expect(read.status).toBe(200);
    expect((read.json.visits as unknown[]).length).toBe(1);
    expect(
      (await call("DELETE", `/api/researchers/${id}/visits/${visitId}`, "manager")).status,
    ).toBe(200);

    expect((await call("DELETE", `/api/researchers/${id}`, "manager")).status).toBe(200);
    expect((await call("GET", `/api/researchers/${id}`, "manager")).status).toBe(404);
    // Gone from the database, visits too; the change log names no one.
    const left = await w.db.rows<{ n: number }>(sql`
      SELECT (SELECT count(*) FROM public.researchers)::int
           + (SELECT count(*) FROM public.researcher_visits)::int AS n`);
    expect(left).toEqual([{ n: 0 }]);
    const log = await w.db.rows<{ kind: string; row: string }>(sql`
      SELECT kind, to_jsonb(e)::text AS row FROM public.researcher_events e
      WHERE researcher_id = ${id}::uuid ORDER BY at`);
    expect(log.map((l) => l.kind)).toEqual([
      "created",
      "changed",
      "visit_added",
      "visit_removed",
      "deleted",
    ]);
    expect(log.map((l) => l.row).join(" ")).not.toMatch(/Ada|Invented|ada@|Texas|Boxes/);
  });

  it("shows a researcher only to those with the researcher permissions on its site", async () => {
    const made = await call("POST", "/api/researchers", "manager", {
      researcher: ada({ name: "Grace Invented" }),
    });
    expect(made.status, made.body).toBe(201);
    const id = (made.json.researcher as { id: string }).id;
    const missing = await call(
      "GET",
      "/api/researchers/00000000-0000-4000-8000-0000000000ee",
      "manager",
    );
    expect(missing.status).toBe(404);
    for (const who of ["otherManager", "cataloger", "donor", "stranger"]) {
      for (const [method, url, body] of [
        ["GET", `/api/researchers/${id}`, undefined],
        ["GET", `/api/researchers/${id}/history`, undefined],
        ["DELETE", `/api/researchers/${id}`, undefined],
        ["POST", `/api/researchers/${id}/visits`, { visit: { on: "2026-12-01" } }],
      ] as const) {
        const res = await call(method, url, who, body);
        expect([who, method, url, res.status, res.body]).toEqual([
          who,
          method,
          url,
          404,
          missing.body,
        ]);
      }
    }
    // A visit recorded at site A2 by its manager is A2's: A1's manager
    // neither sees it nor removes it (T-198a review).
    const both: UserId = await w.member(w.a, "bea");
    await grant(w.service, w.root, w.a, { userId: both, role: "site_manager", siteId: w.a2 });
    await grant(w.service, w.root, w.a, { userId: both, role: "site_manager", siteId: w.a1 });
    tokens.both = (await fullSession(w.db, both, w.a)).token;
    const there = await call("POST", `/api/researchers/${id}/visits`, "both", {
      visit: { on: "2026-12-03", siteId: w.a2, note: "At the other site." },
    });
    expect(there.status, there.body).toBe(201);
    const thereId = (there.json.visit as { id: string }).id;
    const mine = await call("GET", `/api/researchers/${id}`, "manager");
    expect(mine.body).not.toContain("At the other site.");
    expect((await call("GET", `/api/researchers/${id}/history`, "manager")).body).not.toContain(
      w.a2,
    );
    expect(
      (await call("DELETE", `/api/researchers/${id}/visits/${thereId}`, "manager")).status,
    ).toBe(404);
    expect((await call("GET", `/api/researchers/${id}`, "both")).body).toContain(
      "At the other site.",
    );
    // Another site's manager sees their own site's list, without this one.
    const theirs = await call("GET", "/api/researchers", "otherManager");
    expect(theirs.status).toBe(200);
    expect(theirs.body).not.toContain("Grace");
    // Asking for a site they don't hold, or registering on it, is the unknown site's 404.
    expect((await call("GET", `/api/researchers?siteId=${w.a1}`, "otherManager")).status).toBe(404);
    expect(
      (await call("POST", "/api/researchers", "otherManager", { researcher: ada() })).status,
    ).toBe(404);
    // No researcher permission anywhere.
    expect((await call("GET", "/api/researchers", "cataloger")).status).toBe(403);
    expect((await call("GET", "/api/researchers", undefined)).status).toBe(401);
    // Claude's abilities never reach researchers (D-344).
    expect(JSON.stringify(ASSISTANT_ABILITY_PERMISSIONS)).not.toContain("researchers");
  });

  it("never keeps an ID number, through the service or around it", async () => {
    const res = await call("POST", "/api/researchers", "manager", {
      researcher: ada({ idCheckNote: "Licence 4417 2209" }),
    });
    expect(res.status).toBe(422);
    expect(res.body).toContain("id_number");
    await expect(
      w.db.execute(sql`
        INSERT INTO public.researchers (organization_id, id, definition, created_by, updated_by)
        VALUES (${w.a}::uuid, '11111111-1111-4111-8111-111111111111',
                jsonb_build_object('id', '11111111-1111-4111-8111-111111111111',
                  'organizationId', ${w.a}::text, 'siteId', ${w.a1}::text,
                  'name', 'Invented', 'idCheckNote', 'ID 12345'),
                ${w.root}::uuid, ${w.root}::uuid)`),
    ).rejects.toMatchObject({ constraint: "researchers_no_id_number" });
    const unknown = await call("POST", "/api/researchers", "manager", {
      researcher: ada({ ssn: "x" }),
    });
    expect(unknown.status).toBe(422);
  });
});
