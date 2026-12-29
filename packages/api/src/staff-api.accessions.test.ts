// Accessions and donors' contact details over the staff API (T-073a, T-018c):
// only people who work with donors list, read, log and change them (a
// cataloger is refused); every change needs the session's CSRF token and
// the version read (`If-Match`, or `If-None-Match: *` for a first contact);
// another organization's accession or contact, one out of the person's
// sites (S-059a) and a missing one all answer the same 404; a save that
// holds a published record back names it. A contact out of the person's
// sites can't be removed either (a fix to the service with this task). Every person, record and
// accession here is invented.
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { csrfTokenFor, type OrganizationId } from "@oculus/core";
import { insertIdentifierType, insertTemplateVersion, type Database } from "@oculus/db";
import { createService } from "@oculus/service";
import type { FastifyInstance } from "fastify";
import { grant } from "../../service/src/people.fixtures.js";
import { OCULUS_COOKIES } from "./cookies.js";
import { buildServer } from "./server.js";
import { CSRF_HEADER, staffApiRoutes } from "./staff-api.js";
import {
  actorOf,
  field,
  fullSession,
  makeAs,
  makeObject,
  makeWorld,
  ok,
  publishAs,
  type World,
} from "./staff-api.fixtures.js";

const ORIGIN = "http://localhost";

let w: World;
let app: FastifyInstance;
const tokens: Record<string, string> = {};
const ids: Record<string, string> = {};

async function donorCatalog(db: Database, org: OrganizationId): Promise<void> {
  ok(
    await insertTemplateVersion(db, {
      key: "t-agent",
      organizationId: org,
      label: "Agent",
      appliesTo: ["agent"],
      fields: [field("rights", "rights")],
    }),
  );
  ok(
    await db.transaction((q) =>
      insertIdentifierType(q, {
        organizationId: org,
        key: "accession_number",
        label: "Accession number",
        uniqueness: "all_time",
        public: false,
      }),
    ),
  );
}

interface Reply {
  status: number;
  headers: Record<string, unknown>;
  json: Record<string, unknown>;
}

async function send(
  path: string,
  s: {
    as?: string;
    method?: "GET" | "POST" | "PUT" | "DELETE";
    body?: unknown;
    csrf?: boolean;
    headers?: Record<string, string>;
  } = {},
): Promise<Reply> {
  const method = s.method ?? "GET";
  const token = s.as === undefined ? undefined : tokens[s.as];
  const headers: Record<string, string> = { origin: ORIGIN, host: "localhost", ...s.headers };
  if (token !== undefined) headers.cookie = `${OCULUS_COOKIES.session}=${token}`;
  if ((s.csrf ?? method !== "GET") && token !== undefined) {
    headers[CSRF_HEADER] = csrfTokenFor(token) ?? "";
  }
  const r = await app.inject({
    method,
    url: path,
    headers,
    ...(s.body === undefined ? {} : { payload: s.body as Record<string, unknown> }),
  });
  let json: Record<string, unknown> = {};
  try {
    json = r.json<Record<string, unknown>>();
  } catch {
    // An empty reply.
  }
  return { status: r.statusCode, headers: r.headers, json };
}

const input = (number: string, records: readonly string[], over: Record<string, unknown> = {}) => ({
  number: { type: "accession_number", value: number },
  sourceAgent: { recordId: ids.agent, label: "The invented Quarrington family" },
  receivedOn: "2026-03-14",
  method: "gift",
  materials: "Invented letters, one box.",
  deedStatus: "missing",
  records: records.map((recordId) => ({ recordId, label: "Invented" })),
  ...over,
});

beforeAll(async () => {
  w = await makeWorld();
  await donorCatalog(w.db, w.a);
  await donorCatalog(w.db, w.b);
  const service = createService(w.db);
  app = await buildServer({
    env: { OCULUS_ORIGINS: ORIGIN },
    logger: false,
    routes: staffApiRoutes({
      db: w.db,
      service,
      log: () => undefined,
      rateLimits: { write: 10_000, read: 10_000 },
    }),
  });
  // Donor relations on the second site only: the first site's register is out of sight.
  const elsewhere = await w.member(w.a, "Elsewhere");
  await grant(w.service, w.root, w.a, {
    userId: elsewhere,
    role: "donor_relations",
    siteId: w.a2,
  });
  for (const [name, user, org] of [
    ["root", w.root, w.a],
    ["donor", w.donor, w.a],
    ["cataloger", w.cataloger, w.a],
    ["elsewhere", elsewhere, w.a],
    // A system manager of the other organization, signed in there.
    ["bRoot", w.root, w.b],
  ] as const) {
    tokens[name] = (await fullSession(w.db, user, org)).token;
  }
  ids.agent = await makeAs(w, w.a, w.a1, {
    kind: "agent",
    agentType: "family",
    title: "The invented Quarrington family",
    templateKey: "t-agent",
    fields: {},
  });
  ids.item = (await makeObject(w, w.a, w.a1, "An invented quilt")).id;
  await publishAs(w, w.a, ids.item);
  ids.other = (await makeObject(w, w.a, w.a1, "An invented lamp")).id;
  // B's own accession, for the cross-organization checks.
  const bAgent = await makeAs(w, w.b, w.b1, {
    kind: "agent",
    agentType: "person",
    title: "An invented library donor",
    templateKey: "t-agent",
    fields: {},
  });
  ids.bAgent = bAgent;
  const bMade = ok(
    await w.service.createAccession(
      { organizationId: w.b, actor: actorOf(w.root) },
      {
        number: { type: "accession_number", value: "2026.900" },
        sourceAgent: { recordId: bAgent, label: "An invented library donor" },
        receivedOn: "2026-02-01",
        materials: "Invented papers.",
        method: "gift",
        deedStatus: "missing",
        records: [],
      },
    ),
  );
  ids.b = bMade.accession.id;
}, 120_000);

afterAll(async () => {
  await app.close();
  await w.db.close();
  await w.testDb.drop();
});

describe("accessions over the staff API (T-073a)", () => {
  it("are logged, listed, read and changed by Donor relations, with versions", async () => {
    const made = await send("/api/accessions", {
      as: "donor",
      method: "POST",
      body: { accession: input("2026.001", [ids.other ?? ""]) },
    });
    expect(made.status, JSON.stringify(made.json)).toBe(201);
    const accession = made.json.accession as { id: string; number: { value: string } };
    ids.a = accession.id;
    expect(made.headers.etag).toBe('"v1"');
    expect(made.headers.location).toBe(`/api/accessions/${accession.id}`);
    expect(made.json.nowHeld).toEqual([]);

    const list = await send("/api/accessions", { as: "donor" });
    expect(list.status).toBe(200);
    expect(
      (list.json.accessions as { accession: { id: string } }[]).map((a) => a.accession.id),
    ).toEqual([accession.id]);
    expect(list.json.next).toBeNull();

    const read = await send(`/api/accessions/${accession.id}`, { as: "donor" });
    expect(read.status).toBe(200);
    expect(read.headers.etag).toBe('"v1"');
    expect((read.json.accession as { materials: string }).materials).toBe(
      "Invented letters, one box.",
    );

    // Restricted access on a published record holds it back, and says so.
    const changed = await send(`/api/accessions/${accession.id}`, {
      as: "donor",
      method: "PUT",
      headers: { "if-match": '"v1"' },
      body: {
        accession: input("2026.001", [ids.other ?? "", ids.item ?? ""], {
          accessRestriction: { kind: "closed_until", until: "2099-01-01" },
        }),
      },
    });
    expect(changed.status, JSON.stringify(changed.json)).toBe(200);
    expect(changed.headers.etag).toBe('"v2"');
    expect(changed.json.nowHeld).toEqual([ids.item]);

    // The version read is required, and a stale one is a conflict.
    const missing = await send(`/api/accessions/${accession.id}`, {
      as: "donor",
      method: "PUT",
      body: { accession: input("2026.001", []) },
    });
    expect(missing.status).toBe(428);
    const stale = await send(`/api/accessions/${accession.id}`, {
      as: "donor",
      method: "PUT",
      headers: { "if-match": '"v1"' },
      body: { accession: input("2026.001", []) },
    });
    expect(stale.status).toBe(412);
    expect(stale.json.error).toBe("version_conflict");
  });

  it("refuse a cataloger, a change without the CSRF token, and extra keys", async () => {
    expect((await send("/api/accessions", { as: "cataloger" })).status).toBe(403);
    expect((await send(`/api/accessions/${ids.a ?? ""}`, { as: "cataloger" })).status).toBe(403);
    expect(
      (
        await send("/api/accessions", {
          as: "cataloger",
          method: "POST",
          body: { accession: input("2026.002", []) },
        })
      ).status,
    ).toBe(403);
    expect(
      (
        await send("/api/accessions", {
          as: "donor",
          method: "POST",
          csrf: false,
          body: { accession: input("2026.002", []) },
        })
      ).status,
    ).toBe(403);
    expect((await send("/api/accessions")).status).toBe(401);
    const extra = await send("/api/accessions", {
      as: "donor",
      method: "POST",
      body: { accession: input("2026.002", []), organizationId: w.b },
    });
    expect(extra.status).toBe(422);
  });

  it("answer another organization's, an out-of-sight and a missing accession alike", async () => {
    const missing = "4a0f2d34-8a8f-4c1e-9b21-0d4f3e5a6b7c";
    const answers = [];
    for (const [who, id] of [
      ["donor", ids.b],
      ["donor", missing],
      ["donor", "not-an-id"],
      ["elsewhere", ids.a],
      ["bRoot", ids.a],
    ] as const) {
      const r = await send(`/api/accessions/${id ?? ""}`, { as: who });
      answers.push([r.status, r.json]);
      const put = await send(`/api/accessions/${id ?? ""}`, {
        as: who,
        method: "PUT",
        headers: { "if-match": '"v2"' },
        body: { accession: input("2026.001", []) },
      });
      answers.push([put.status, put.json]);
    }
    for (const [status, json] of answers) {
      expect(status).toBe(404);
      expect(json).toEqual(answers[0]?.[1]);
    }
    // Out of the person's sites: not listed either.
    const list = await send("/api/accessions", { as: "elsewhere" });
    expect(list.status).toBe(200);
    expect(list.json.accessions).toEqual([]);
    expect((await send("/api/accessions?before=x&before=y", { as: "donor" })).status).toBe(400);
    expect((await send("/api/accessions?donor=x&donor=y", { as: "donor" })).status).toBe(400);
    // One donor's, and those whose deed still waits (S-1795).
    expect((await send("/api/accessions?donor=x", { as: "donor" })).status).toBe(422);
    expect((await send("/api/accessions?deed=signed", { as: "donor" })).status).toBe(422);
    expect((await send("/api/accessions?deed=waiting", { as: "donor" })).status).toBe(200);
  });
});

describe("donors' contact details over the staff API (T-073a)", () => {
  const path = () => `/api/donors/${ids.agent ?? ""}/contact`;
  const contact = { email: "quarrington@example.invalid", phone: "+1 512 555 0100" };

  it("are saved first with If-None-Match, then changed with If-Match, read and removed", async () => {
    expect((await send(path(), { as: "donor" })).status).toBe(404);
    const first = await send(path(), {
      as: "donor",
      method: "PUT",
      headers: { "if-none-match": "*" },
      body: { contact },
    });
    expect(first.status, JSON.stringify(first.json)).toBe(201);
    expect(first.headers.etag).toBe('"v1"');
    const again = await send(path(), {
      as: "donor",
      method: "PUT",
      headers: { "if-none-match": "*" },
      body: { contact },
    });
    expect(again.status).toBe(412);
    const changed = await send(path(), {
      as: "donor",
      method: "PUT",
      headers: { "if-match": '"v1"' },
      body: { contact: { ...contact, note: "Prefers letters." } },
    });
    expect(changed.status).toBe(200);
    expect(changed.headers.etag).toBe('"v2"');
    const read = await send(path(), { as: "donor" });
    expect(read.status).toBe(200);
    expect((read.json.contact as { note: string }).note).toBe("Prefers letters.");
    expect((await send(path(), { as: "donor", method: "PUT", body: { contact } })).status).toBe(
      428,
    );
    expect((await send(path(), { as: "cataloger" })).status).toBe(403);
  });

  it("refuse every agent that isn't the person's alike, on each route (Stage 2 review)", async () => {
    // Saved by the test before; "elsewhere" works with donors on the second site only.
    expect((await send(path(), { as: "donor" })).status).toBe(200);
    const missing = "018f0000-0000-7000-8000-00000000abcd";
    const others = [ids.agent ?? "", missing, ids.bAgent ?? "", "not-an-id"];
    // Saving: the agent of another site answers as one that isn't there (it was 403).
    const saves = [];
    for (const id of others) {
      saves.push(
        await send(`/api/donors/${id}/contact`, {
          as: "elsewhere",
          method: "PUT",
          headers: { "if-none-match": "*" },
          body: { contact: { email: "invented@example.invalid" } },
        }),
      );
    }
    for (const r of saves) {
      expect(r.status).toBe(422);
      expect(r.json).toEqual(saves[1]?.json);
    }
    // Reading and removing: one 404, whatever the reason.
    const reads = [];
    const removals = [];
    for (const id of others) {
      reads.push(await send(`/api/donors/${id}/contact`, { as: "elsewhere" }));
      removals.push(
        await send(`/api/donors/${id}/contact`, {
          as: "elsewhere",
          method: "DELETE",
          headers: { "if-match": '"v2"' },
        }),
      );
    }
    for (const r of [...reads, ...removals]) {
      expect(r.status).toBe(404);
      expect(r.json).toEqual(reads[1]?.json);
      expect(r.headers.etag).toBeUndefined();
    }
    // Nothing was changed or removed.
    const still = await send(path(), { as: "donor" });
    expect(still.status).toBe(200);
    expect(still.headers.etag).toBe('"v2"');
    // A removal takes no body, as the other removals.
    expect(
      (
        await send(path(), {
          as: "donor",
          method: "DELETE",
          headers: { "if-match": '"v2"' },
          body: { contact: {} },
        })
      ).status,
    ).toBe(400);
  });

  it("answer out of sight, another organization's and none saved alike, and remove with If-Match", async () => {
    const none = await send(`/api/donors/${ids.other ?? ""}/contact`, { as: "donor" });
    const elsewhere = await send(path(), { as: "elsewhere" });
    const stranger = await send(path(), { as: "bRoot" });
    const bAgent = await send(`/api/donors/${ids.bAgent ?? ""}/contact`, { as: "donor" });
    for (const r of [none, elsewhere, stranger, bAgent]) {
      expect(r.status).toBe(404);
      expect(r.json).toEqual(none.json);
    }
    // Someone with Donor relations on another site can't remove them either.
    const outOfSight = await send(path(), {
      as: "elsewhere",
      method: "DELETE",
      headers: { "if-match": '"v2"' },
    });
    expect(outOfSight.status).toBe(404);
    expect((await send(path(), { as: "donor" })).status).toBe(200);
    expect(
      (await send(path(), { as: "donor", method: "DELETE", headers: { "if-match": '"v1"' } }))
        .status,
    ).toBe(412);
    const removed = await send(path(), {
      as: "donor",
      method: "DELETE",
      headers: { "if-match": '"v2"' },
    });
    expect(removed.status).toBe(200);
    expect(removed.json).toEqual({ deleted: true });
    expect((await send(path(), { as: "donor" })).status).toBe(404);
  });
});

describe("the donor list over the staff API (T-073c1)", () => {
  it("lists this organization's donors connected to the person's sites, for Donor relations only", async () => {
    const list = await send("/api/donors", { as: "donor" });
    expect(list.status, JSON.stringify(list.json)).toBe(200);
    const donors = list.json.donors as { agentId: string; label: string; accessions: number }[];
    expect(donors.map((d) => d.agentId)).toEqual([ids.agent]);
    expect(donors[0]?.label).toBe("The invented Quarrington family");
    expect(donors[0]?.accessions).toBe(1);
    expect(list.json.complete).toBe(true);
    // Another organization's donor never appears; nor this one's to the other.
    expect(JSON.stringify(list.json)).not.toContain(ids.bAgent ?? "-");
    const bList = await send("/api/donors", { as: "bRoot" });
    expect((bList.json.donors as { agentId: string }[]).map((d) => d.agentId)).toEqual([
      ids.bAgent,
    ]);
    // Out of the person's sites: not listed.
    expect((await send("/api/donors", { as: "elsewhere" })).json.donors).toEqual([]);
    expect((await send("/api/donors", { as: "cataloger" })).status).toBe(403);
    expect((await send("/api/donors")).status).toBe(401);
  });
});

// Cases the older Intake routes' tests (Chat AC's autopilot/T-073) had and
// these did not, kept when S-076 dropped those routes (D-198).
describe("what the older Intake routes' tests held (S-076)", () => {
  const SECRET_EMAIL = "never-quote-me@example.invalid";

  it("refuse a number used once already, and a body with keys the route doesn't know", async () => {
    const first = input("2026.410", []);
    const made = await send("/api/accessions", {
      as: "donor",
      method: "POST",
      body: { accession: first },
    });
    expect(made.status, JSON.stringify(made.json)).toBe(201);
    const again = await send("/api/accessions", {
      as: "donor",
      method: "POST",
      body: { accession: first },
    });
    expect(again.status).toBe(422);
    expect(JSON.stringify(again.json)).toContain("duplicate_number");
    const extra = await send("/api/accessions", {
      as: "donor",
      method: "POST",
      body: { accession: input("2026.411", []), x: 1 },
    });
    expect(extra.status).toBe(422);
  });

  it("answer a malformed page cursor with a refusal before the database is asked", async () => {
    const bad = await send("/api/accessions?before=x'%3B", { as: "donor" });
    expect(bad.status).toBe(422);
  });

  it("refuse a contact for a record that isn't an agent, and never quote what was sent", async () => {
    const r = await send(`/api/donors/${ids.item ?? ""}/contact`, {
      as: "donor",
      method: "PUT",
      headers: { "if-none-match": "*" },
      body: { contact: { email: SECRET_EMAIL } },
    });
    expect(r.status).toBeGreaterThanOrEqual(400);
    expect(JSON.stringify(r.json)).not.toContain(SECRET_EMAIL);
  });

  it("refuse a DELETE that carries a body", async () => {
    const r = await send(`/api/donors/${ids.agent ?? ""}/contact`, {
      as: "donor",
      method: "DELETE",
      headers: { "if-match": '"v1"' },
      body: { x: 1 },
    });
    expect(r.status).toBe(400);
  });

  it("let a system manager read the list without a working site", async () => {
    const r = await send("/api/accessions", { as: "root" });
    expect(r.status).toBe(200);
  });
});
