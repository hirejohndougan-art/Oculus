// Custom reports over HTTP (T-143a, D-296), against a fresh migrated
// database: a report lists only the records of the sites the person sees
// every record of, never another site's or organization's; staff-only
// fields as the record screen shows them; CSV a spreadsheet can't run as a
// formula; refusals for bad definitions, missing CSRF, and people without
// record access. Every person, site and record is invented.
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { csrfTokenFor, type OrganizationId, type UserId } from "@oculus/core";
import { insertRecordTypeVersion } from "@oculus/db";
import type { FastifyInstance } from "fastify";
import { OCULUS_COOKIES } from "./cookies.js";
import { buildServer } from "./server.js";
import { CSRF_HEADER, SITE_HEADER, staffApiRoutes } from "./staff-api.js";
import { INC, fullSession, makeAs, makeWorld, ok, type World } from "./staff-api.fixtures.js";
import { actorOf } from "../../service/src/people.fixtures.js";
import { SAME_ORIGIN, TEST_ENV } from "./test-server.fixtures.js";

let w: World;
let app: FastifyInstance;
const tokens: Record<string, string> = {};
let tin = "";
let hidden = "";

beforeAll(async () => {
  w = await makeWorld();
  app = await buildServer({
    env: TEST_ENV,
    routes: staffApiRoutes({ db: w.db, service: w.service, log: () => undefined }),
  });
  for (const org of [w.a, w.b]) {
    ok(
      await insertRecordTypeVersion(w.db, {
        key: "lantern",
        organizationId: org,
        label: "Lantern",
        kind: "object",
        defaultTemplateKey: "t-object",
      }),
    );
  }
  const make = async (name: string, user: UserId, org: OrganizationId) => {
    tokens[name] = (await fullSession(w.db, user, org)).token;
  };
  await make("cataloger", w.cataloger, w.a);
  await make("other", w.other, w.a);
  await make("stranger", w.stranger, w.b);
  await make("donor", w.donor, w.a);
  const lantern = (org: OrganizationId, site: typeof w.a1, title: string, fields = {}) =>
    makeAs(w, org, site, {
      kind: "object",
      title,
      templateKey: "t-object",
      recordTypeKey: "lantern",
      fields: { rights: { uri: INC }, ...fields },
    });
  tin = await lantern(w.a, w.a1, "Tin lantern", { note: "Dented", secret: "Invented shelf 4" });
  await lantern(w.a, w.a1, "Brass lantern", { note: "=SUM(A1:A9)" });
  await lantern(w.a, w.a1, "Glass lantern");
  hidden = await lantern(w.a, w.a2, "Hidden lantern on the second site", { note: "Dented" });
  await lantern(w.b, w.b1, "Library lantern", { note: "Dented" });
  // Not a lantern: never in a lantern report.
  await makeAs(w, w.a, w.a1, {
    kind: "object",
    title: "Untyped crate",
    templateKey: "t-object",
    fields: { rights: { uri: INC }, note: "Dented" },
  });
}, 120_000);

afterAll(async () => {
  await app.close();
  await w.db.close();
  await w.testDb.drop();
});

async function post(
  as: string | undefined,
  body: unknown,
  { site = w.a1, csrf = true, query = "" } = {},
) {
  const headers: Record<string, string> = {
    origin: SAME_ORIGIN.origin,
    "content-type": "application/json",
  };
  headers[SITE_HEADER] = site;
  const token = as === undefined ? undefined : tokens[as];
  if (token !== undefined) {
    headers.cookie = `${OCULUS_COOKIES.session}=${token}`;
    if (csrf) headers[CSRF_HEADER] = csrfTokenFor(token) ?? "";
  }
  const res = await app.inject({
    method: "POST",
    url: `/api/reports/run${query}`,
    headers,
    payload: JSON.stringify(body),
  });
  return res;
}

/** A new session for the cataloger: reports share the EAD exports' tight rate bucket (6 a minute). */
async function fresh(): Promise<string> {
  tokens.fresh = (await fullSession(w.db, w.cataloger, w.a)).token;
  return "fresh";
}

const json = (res: { body: string }) => JSON.parse(res.body) as Record<string, unknown>;
const firstColumn = (res: { body: string }) =>
  ((json(res).rows ?? []) as string[][]).map((r) => r[0]);

const REPORT = {
  recordType: "lantern",
  columns: ["title", "note", "secret"],
  sort: { column: "title", direction: "asc" },
};

describe("POST /api/reports/run (T-143a)", () => {
  it("lists events of the records the person may see, one row each (T-159b3)", async () => {
    const root = { organizationId: w.a, actor: actorOf(w.root) };
    for (const [recordId, type, on, by] of [
      [tin, "digitized", "2026-11-02", "Invented scanner"],
      [tin, "rehoused", "2026-12-01", undefined],
      [hidden, "conserved", "2026-11-20", "Invented conservator"],
    ] as const) {
      ok(
        await w.service.addCollectionEvent(root, {
          recordId,
          type,
          on,
          ...(by === undefined ? {} : { by }),
        }),
      );
    }
    const res = await post(await fresh(), {
      definition: {
        source: "events",
        recordType: "lantern",
        columns: ["event_on", "event_type", "title", "event_by"],
        sort: { column: "event_on", direction: "asc" },
      },
    });
    expect(res.statusCode).toBe(200);
    expect(json(res).rows).toEqual([
      ["2026-11-02", "Digitized", "Tin lantern", "Invented scanner"],
      ["2026-12-01", "Rehoused", "Tin lantern", ""],
    ]);
    expect(res.body).not.toContain("Invented conservator");
    expect(res.body).not.toContain("Hidden lantern");
  });

  it("lists the working site's records of the type, staff-only fields included", async () => {
    const res = await post("cataloger", { definition: REPORT });
    expect(res.statusCode).toBe(200);
    const body = json(res);
    expect(firstColumn(res)).toEqual(["Brass lantern", "Glass lantern", "Tin lantern"]);
    expect(body.columns).toEqual([
      { key: "title", label: "Title" },
      { key: "note", label: "note" },
      { key: "secret", label: "secret" },
    ]);
    expect((body.rows as string[][])[2]).toEqual(["Tin lantern", "Dented", "Invented shelf 4"]);
    expect(body.truncated).toBe(false);
    expect(res.body).not.toContain("Hidden lantern");
    expect(res.body).not.toContain("Library lantern");
    expect(res.body).not.toContain("Untyped crate");
  });

  it("filters and groups", async () => {
    const res = await post("cataloger", {
      definition: {
        ...REPORT,
        filters: [{ column: "note", op: "not_empty" }],
        groupBy: "note",
      },
    });
    expect(firstColumn(res)).toEqual(["Brass lantern", "Tin lantern"]);
    expect(json(res).groups).toEqual([
      { value: "=SUM(A1:A9)", count: 1 },
      { value: "Dented", count: 1 },
    ]);
  });

  it("never reaches another site or organization", async () => {
    // A site the person doesn't work on is refused; their own site shows only its records.
    expect((await post("other", { definition: REPORT })).statusCode).toBeGreaterThanOrEqual(400);
    const own = await post("other", { definition: REPORT }, { site: w.a2 });
    expect(firstColumn(own)).toEqual(["Hidden lantern on the second site"]);
    const stranger = await post("stranger", { definition: REPORT }, { site: w.b1 });
    expect(firstColumn(stranger)).toEqual(["Library lantern"]);
  });

  it("gives CSV a spreadsheet can't run as a formula", async () => {
    const res = await post("cataloger", { definition: REPORT }, { query: "?format=csv" });
    expect(res.statusCode).toBe(200);
    expect(res.headers["content-disposition"]).toContain("attachment");
    expect(res.headers["x-content-type-options"]).toBe("nosniff");
    expect(res.body.split("\r\n")[0]).toBe('"Title","note","secret"');
    expect(res.body).toContain('"Brass lantern","\'=SUM(A1:A9)",""');
  });

  it("gives a printable PDF, and refuses a title that isn't one line of text", async () => {
    const res = await post(
      await fresh(),
      { definition: REPORT, title: "Invented lanterns" },
      { query: "?format=pdf" },
    );
    expect(res.statusCode).toBe(200);
    expect(res.headers["content-disposition"]).toContain("report.pdf");
    expect(res.headers["content-disposition"]).toContain("attachment");
    expect(res.rawPayload.subarray(0, 5).toString("latin1")).toBe("%PDF-");
    // Drawn from the same result as the JSON and CSV (staff-only values already left out there).
    expect(res.rawPayload.toString("latin1")).toContain("/StructTreeRoot");
    const long = await post(
      await fresh(),
      { definition: REPORT, title: "x".repeat(201) },
      { query: "?format=pdf" },
    );
    expect(long.statusCode).toBe(400);
    const notText = await post(
      await fresh(),
      { definition: REPORT, title: 5 },
      { query: "?format=pdf" },
    );
    expect(notText.statusCode).toBe(400);
  });

  it("refuses bad definitions, unknown columns, missing CSRF and people without record access", async () => {
    expect([400, 422]).toContain(
      (await post(await fresh(), { definition: { recordType: "lantern" } })).statusCode,
    );
    const unknown = await post(await fresh(), {
      definition: { recordType: "lantern", columns: ["title", "valuation"] },
    });
    expect([400, 422]).toContain(unknown.statusCode);
    expect(unknown.body).toContain("unknown_columns");
    const noType = await post(await fresh(), {
      definition: { recordType: "chair", columns: ["title"] },
    });
    expect([400, 404, 422]).toContain(noType.statusCode);
    expect([400, 422]).toContain(
      (await post(await fresh(), { definition: REPORT, more: 1 })).statusCode,
    );
    expect((await post(await fresh(), { definition: REPORT }, { csrf: false })).statusCode).toBe(
      403,
    );
    expect((await post(undefined, { definition: REPORT })).statusCode).toBe(401);
    const donor = await post("donor", { definition: REPORT });
    expect(donor.statusCode).toBeGreaterThanOrEqual(403);
    expect(donor.body).not.toContain("lantern");
    expect(
      (await post(await fresh(), { definition: REPORT }, { query: "?format=xlsx" })).statusCode,
    ).toBe(400);
  });
});
