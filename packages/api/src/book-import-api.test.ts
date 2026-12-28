// MARC import of books over HTTP (T-149c, D-477): a MARCXML collection read
// record by record, checked first (a record with no title refused, values
// the template has no field for named), then made as draft objects; a file
// with refused records refused unless they are skipped; readers refused.
// Every book is invented.
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { csrfTokenFor, type OrganizationId, type RecordId, type UserId } from "@oculus/core";
import type { FastifyInstance } from "fastify";
import { OCULUS_COOKIES } from "./cookies.js";
import { buildServer } from "./server.js";
import { CSRF_HEADER, SITE_HEADER, staffApiRoutes } from "./staff-api.js";
import { fullSession, makeWorld, type World } from "./staff-api.fixtures.js";
import { SAME_ORIGIN, TEST_ENV } from "./test-server.fixtures.js";

let w: World;
let app: FastifyInstance;
const tokens: Record<string, string> = {};

beforeAll(async () => {
  w = await makeWorld();
  app = await buildServer({
    env: TEST_ENV,
    routes: staffApiRoutes({
      db: w.db,
      service: w.service,
      log: () => undefined,
      rateLimits: { import: 1000 },
    }),
  });
  const make = async (name: string, user: UserId, org: OrganizationId) => {
    tokens[name] = (await fullSession(w.db, user, org)).token;
  };
  await make("cataloger", w.cataloger, w.a);
  await make("reader", w.reader, w.a);
}, 120_000);

afterAll(async () => {
  await app.close();
  await w.db.close();
  await w.testDb.drop();
});

async function post(path: string, as: string, payload: string, server = app) {
  const token = tokens[as] ?? "";
  const res = await server.inject({
    method: "POST",
    url: path,
    headers: {
      origin: SAME_ORIGIN.origin,
      cookie: `${OCULUS_COOKIES.session}=${token}`,
      [SITE_HEADER]: w.a1,
      "content-type": "application/octet-stream",
      [CSRF_HEADER]: csrfTokenFor(token) ?? "",
    },
    payload,
  });
  return { status: res.statusCode, json: res.json<Record<string, unknown>>() };
}

/** A server whose service does some things its own way. */
const serverWith = (own: Partial<World["service"]>) =>
  buildServer({
    env: TEST_ENV,
    routes: staffApiRoutes({
      db: w.db,
      service: { ...w.service, ...own },
      log: () => undefined,
      rateLimits: { import: 1000 },
    }),
  });

const record = (title: string | undefined, isbn = "0140328726") => `
  <record>
    <leader>00000nam a2200000 a 4500</leader>
    <datafield tag="020" ind1=" " ind2=" "><subfield code="a">${isbn}</subfield></datafield>
    <datafield tag="100" ind1="1" ind2=" "><subfield code="a">Invented, Author.</subfield></datafield>
    ${title === undefined ? "" : `<datafield tag="245" ind1="1" ind2="0"><subfield code="a">${title} /</subfield></datafield>`}
  </record>`;

const file = (...records: string[]) =>
  `<?xml version="1.0" encoding="UTF-8"?>
<collection xmlns="http://www.loc.gov/MARC21/slim">${records.join("")}</collection>`;

describe("book imports (T-149c)", () => {
  it("checks every record first, saving nothing", async () => {
    const plan = await post(
      "/api/book-imports/plan?template=t-object",
      "cataloger",
      file(
        record("Invented first book"),
        record(undefined),
        record("Invented &amp; second", "123"),
      ),
    );
    expect(plan.status).toBe(200);
    expect(plan.json.wouldCreate).toBe(2);
    expect(plan.json.refused).toBe(1);
    const rows = plan.json.rows as {
      record: number;
      status: string;
      title?: string;
      problems: string[];
    }[];
    expect(rows.map((r) => [r.record, r.status, r.title])).toEqual([
      [1, "create", "Invented first book"],
      [2, "refused", undefined],
      [3, "create", "Invented & second"],
    ]);
    expect(rows[2]?.problems.join(" ")).toContain("failed their check digit are left out: 123");
  });

  it("refuses a file with refused records unless they are skipped, then makes drafts", async () => {
    const body = file(record("Invented third book"), record(undefined));
    const refusedFirst = await post("/api/book-imports?template=t-object", "cataloger", body);
    expect(refusedFirst.status).toBe(409);
    const made = await post("/api/book-imports?template=t-object&skipRefused=1", "cataloger", body);
    expect(made.status).toBe(201);
    expect(made.json.created).toBe(1);
    expect(made.json.skippedRefused).toBe(1);
    const id = (made.json.records as { recordId?: string }[])[0]?.recordId ?? "";
    const read = await w.service.readRecord(
      { organizationId: w.a, actor: `user:${w.cataloger}`, siteId: w.a1 },
      id as RecordId,
    );
    expect(read.ok && read.value.record.title).toBe("Invented third book");
    expect(read.ok && read.value.state).toBe("draft");
  });

  it("tells of a file imported before, or stopped partway, instead of making its books twice (S-1461)", async () => {
    const at = "/api/book-imports?template=t-object";
    const body = file(...Array.from({ length: 4 }, (_, i) => record(`Invented twin ${String(i)}`)));
    // The host stops Oculus after the second book: nothing more runs, the end included.
    let made = 0;
    let stopped = false;
    const stopping = await serverWith({
      createRecord: (...args) => {
        stopped ||= made === 2;
        if (stopped) return Promise.reject(new Error("stopped"));
        made += 1;
        return w.service.createRecord(...args);
      },
      noteSpreadsheetFile: (...args) =>
        stopped ? Promise.reject(new Error("stopped")) : w.service.noteSpreadsheetFile(...args),
    });
    expect((await post(at, "cataloger", body, stopping)).status).toBe(500);
    await stopping.close();
    const retried = await post(at, "cataloger", body);
    expect(retried.status).toBe(409);
    expect(retried.json).toMatchObject({ error: "same_file", created: 1 });
    const plan = await post("/api/book-imports/plan?template=t-object", "cataloger", body);
    expect(plan.json.alreadySaved).toMatchObject({ created: 1 });
    const meant = await post(`${at}&again=1`, "cataloger", body);
    expect(meant.json).toMatchObject({ created: 4 });
  });

  it("imports a file once when it is asked for twice at the same moment (S-1461)", async () => {
    const body = file(record("Invented double click"), record("Invented second of it"));
    const both = await Promise.all(
      [1, 2].map(() => post("/api/book-imports?template=t-object", "cataloger", body)),
    );
    expect(both.filter((r) => r.status === 201)).toHaveLength(1);
    expect(both.filter((r) => r.status === 409 || r.status === 503)).toHaveLength(1);
  });

  it("lets a file nothing was made of be saved again at once", async () => {
    const body = file(record("Invented refused book"));
    const refusing = await serverWith({
      createRecord: () =>
        Promise.resolve({ ok: false, issues: [{ path: [], code: "x", message: "No." }] }),
    });
    const none = await post("/api/book-imports?template=t-object", "cataloger", body, refusing);
    expect(none.json).toMatchObject({ created: 0 });
    await refusing.close();
    const plan = await post("/api/book-imports/plan?template=t-object", "cataloger", body);
    expect(plan.json.alreadySaved).toBeNull();
    const now = await post("/api/book-imports?template=t-object", "cataloger", body);
    expect(now.json).toMatchObject({ created: 1 });
  });

  it("refuses readers, other files and a template that isn't for objects", async () => {
    expect(
      (await post("/api/book-imports?template=t-object", "reader", file(record("Invented"))))
        .status,
    ).toBe(403);
    expect(
      (await post("/api/book-imports/plan?template=t-object", "cataloger", "not marc at all"))
        .status,
    ).toBe(422);
    expect(
      (await post("/api/book-imports/plan?template=t-unit", "cataloger", file(record("x")))).status,
    ).toBe(422);
  });
});
