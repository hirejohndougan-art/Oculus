// Loans and condition checks over the staff API (T-076a, D-191, T-018b):
// people who may edit a loan's records log and change it, with the session's
// CSRF token and the version read (`If-Match`); readers read; another
// organization's loan, one naming a record out of the person's sites and a
// missing one all answer the same 404 on every loan route; a condition check
// is made for the record in the address. Every person, record, lender and
// loan here is invented.
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { csrfTokenFor, type OrganizationId, type SiteId } from "@oculus/core";
import { insertTemplateVersion, type Database } from "@oculus/db";
import { createService } from "@oculus/service";
import type { FastifyInstance } from "fastify";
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
  type World,
} from "./staff-api.fixtures.js";

const ORIGIN = "http://localhost";
const MISSING = "018f0000-0000-7000-8000-00000000abcd";

const RENEWAL = {
  number: "LI-2027-001",
  beginOn: "2026-11-01",
  endOn: "2999-10-31",
  agreedOn: "2026-10-20",
};

let w: World;
let app: FastifyInstance;
const tokens: Record<string, string> = {};
const ids: Record<string, string> = {};

async function agentTemplate(db: Database, org: OrganizationId): Promise<void> {
  ok(
    await insertTemplateVersion(db, {
      key: "t-agent",
      organizationId: org,
      label: "Agent",
      appliesTo: ["agent"],
      fields: [field("rights", "rights")],
    }),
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

const loanIn = (number: string, recordId: string, over: Record<string, unknown> = {}) => ({
  direction: "in",
  number,
  agentId: ids.lender,
  beginOn: "2026-06-01",
  endOn: "2026-10-31",
  status: "agreed",
  statusOn: "2026-05-20",
  items: [{ recordId }],
  ...over,
});

async function agent(org: OrganizationId, site: SiteId, title: string): Promise<string> {
  return makeAs(w, org, site, {
    kind: "agent",
    agentType: "organization",
    title,
    templateKey: "t-agent",
    fields: {},
  });
}

beforeAll(async () => {
  w = await makeWorld();
  await agentTemplate(w.db, w.a);
  await agentTemplate(w.db, w.b);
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
  for (const [name, user, org] of [
    ["root", w.root, w.a],
    ["cataloger", w.cataloger, w.a],
    ["reader", w.reader, w.a],
    ["donor", w.donor, w.a],
    ["bRoot", w.root, w.b],
  ] as const) {
    tokens[name] = (await fullSession(w.db, user, org)).token;
  }
  ids.lender = await agent(w.a, w.a1, "Invented Railroad Club");
  ids.lantern = (await makeObject(w, w.a, w.a1, "An invented brass lantern")).id;
  ids.print = (await makeObject(w, w.a, w.a1, "An invented depot print")).id;
  ids.shelf = ok(
    await w.service.saveStorageLocation(
      { organizationId: w.a, actor: actorOf(w.root) },
      null,
      { siteId: w.a1, kind: "storage", name: "Invented Room", level: 0 },
      { expectedVersion: 0 },
    ),
  ).location.id;
  // A loan of a record on the second site: out of the first site's cataloger's sight.
  ids.far = (await makeObject(w, w.a, w.a2, "An invented far-site clock")).id;
  ids.farLoan = ok(
    await w.service.saveLoan(
      { organizationId: w.a, actor: actorOf(w.root) },
      null,
      loanIn("LI-2026-900", ids.far),
      { expectedVersion: 0 },
    ),
  ).loan.id;
  // The other organization's own loan.
  const bLender = await agent(w.b, w.b1, "An invented library friend");
  ids.bItem = (await makeObject(w, w.b, w.b1, "An invented library globe")).id;
  ids.bLoan = ok(
    await w.service.saveLoan(
      { organizationId: w.b, actor: actorOf(w.root) },
      null,
      { ...loanIn("LI-2026-901", ids.bItem), agentId: bLender },
      { expectedVersion: 0 },
    ),
  ).loan.id;
}, 120_000);

afterAll(async () => {
  await app.close();
  await w.db.close();
  await w.testDb.drop();
});

describe("loans over the staff API (T-076a)", () => {
  it("are logged, listed, read, changed and moved by a cataloger, with versions", async () => {
    const made = await send("/api/loans", {
      as: "cataloger",
      method: "POST",
      body: { loan: loanIn("LI-2026-001", ids.lantern ?? "") },
    });
    expect(made.status, JSON.stringify(made.json)).toBe(201);
    expect(made.headers.etag).toBe('"v1"');
    const id = (made.json.loan as { id: string }).id;
    ids.loan = id;
    expect(made.headers.location).toBe(`/api/loans/${id}`);
    expect((made.json.state as { phase: string }).phase).toBe("agreed");

    // A reader sees it in the book and reads it; the far site's loan isn't in their book.
    const book = await send("/api/loans", { as: "reader" });
    expect(book.status).toBe(200);
    expect((book.json.loans as { loan: { id: string } }[]).map((l) => l.loan.id)).toEqual([id]);
    const read = await send(`/api/loans/${id}`, { as: "reader" });
    expect(read.status).toBe(200);
    expect(read.headers.etag).toBe('"v1"');
    expect(read.json.fitWarnings).toEqual([]);
    // D-196 (Q-16): the reader gets the loan without who lent it, its valuation, insurance
    // and free text; the cataloger who may edit its records gets it whole.
    expect(read.json.restricted).toBe(true);
    expect(Object.hasOwn(read.json.loan as object, "agentId")).toBe(false);
    expect((read.json.loan as { restricted?: boolean }).restricted).toBe(true);
    expect(Object.hasOwn((book.json.loans as { loan: object }[])[0]?.loan ?? {}, "agentId")).toBe(
      false,
    );
    expect(made.json.restricted).toBe(false);
    expect(Object.hasOwn(made.json.loan as object, "agentId")).toBe(true);

    // A change needs the version read; a stale one is refused.
    const loan = loanIn("LI-2026-001", ids.lantern ?? "", { purpose: "An invented exhibit." });
    expect(
      (await send(`/api/loans/${id}`, { as: "cataloger", method: "PUT", body: { loan } })).status,
    ).toBe(428);
    const stale = await send(`/api/loans/${id}`, {
      as: "cataloger",
      method: "PUT",
      headers: { "if-match": '"v7"' },
      body: { loan },
    });
    expect(stale.status).toBe(412);
    expect(stale.json.error).toBe("version_conflict");
    const changed = await send(`/api/loans/${id}`, {
      as: "cataloger",
      method: "PUT",
      headers: { "if-match": '"v1"' },
      body: { loan },
    });
    expect(changed.status, JSON.stringify(changed.json)).toBe(200);
    expect(changed.headers.etag).toBe('"v2"');

    // The borrowed lantern arrives: the move and the loan's link in one save.
    const move = { recordId: ids.lantern, locationId: ids.shelf, movedOn: "2026-06-03" };
    expect(
      (
        await send(`/api/loans/${id}/moves`, {
          as: "cataloger",
          method: "POST",
          body: { move },
        })
      ).status,
    ).toBe(428);
    const arrived = await send(`/api/loans/${id}/moves`, {
      as: "cataloger",
      method: "POST",
      headers: { "if-match": '"v2"' },
      body: { move },
    });
    expect(arrived.status, JSON.stringify(arrived.json)).toBe(201);
    expect(arrived.headers.etag).toBe('"v3"');
    expect((arrived.json.move as { reason: string }).reason).toBe("placement");
    expect(arrived.json.fitWarning).toBeNull();
    expect((arrived.json.loan as { state: { phase: string } }).state.phase).toBe("on_loan");

    const history = await send(`/api/loans/${id}/history`, { as: "reader" });
    expect(history.status).toBe(200);
    expect((history.json.versions as { version: number }[]).map((v) => v.version)).toEqual([
      1, 2, 3,
    ]);
    // Past its end and not gone back: on the overdue list, for a reader too.
    const late = await send("/api/loans/overdue", { as: "reader" });
    expect(late.status).toBe(200);
    expect((late.json.loans as { loan: { id: string } }[]).map((l) => l.loan.id)).toEqual([id]);
    const report = await send("/api/loans/unexplained-moves", { as: "reader" });
    expect(report.status).toBe(200);
    expect(Object.keys(report.json).sort()).toEqual(["arrivals", "departures", "loanOutMoves"]);
  });

  it("refuse a reader's changes, someone with no catalog role, a change without the CSRF token, and extra keys", async () => {
    const loan = loanIn("LI-2026-002", ids.print ?? "");
    expect(
      (await send("/api/loans", { as: "reader", method: "POST", body: { loan } })).status,
    ).toBe(403);
    // Donor relations holds no catalog permission (D-072): not even the book.
    expect((await send("/api/loans", { as: "donor" })).status).toBe(403);
    expect((await send("/api/loans/overdue", { as: "donor" })).status).toBe(403);
    expect(
      (await send("/api/loans", { as: "cataloger", method: "POST", body: { loan }, csrf: false }))
        .status,
    ).toBe(403);
    expect((await send("/api/loans")).status).toBe(401);
    const extra = await send("/api/loans", {
      as: "cataloger",
      method: "POST",
      body: { loan, version: 3 },
    });
    expect(extra.status).toBe(422);
    const inner = await send("/api/loans", {
      as: "cataloger",
      method: "POST",
      body: { loan: { ...loan, id: MISSING } },
    });
    expect(inner.status).toBe(422);
    expect(
      (await send("/api/loans", { as: "cataloger", method: "POST", body: ["not", "a", "loan"] }))
        .status,
    ).toBe(400);
    // Nothing was saved by any of them.
    const book = await send("/api/loans", { as: "cataloger" });
    expect((book.json.loans as unknown[]).length).toBe(1);
  });

  it("answer another organization's, an out-of-sight, a malformed and a missing loan alike, on every route", async () => {
    const others = [ids.bLoan ?? "", ids.farLoan ?? "", MISSING, "not-an-id"];
    const loan = loanIn("LI-2026-003", ids.print ?? "");
    const move = { recordId: ids.print, locationId: ids.shelf, movedOn: "2026-06-03" };
    const replies: Reply[] = [];
    for (const id of others) {
      replies.push(await send(`/api/loans/${id}`, { as: "cataloger" }));
      replies.push(await send(`/api/loans/${id}/history`, { as: "cataloger" }));
      replies.push(
        await send(`/api/loans/${id}`, {
          as: "cataloger",
          method: "PUT",
          headers: { "if-match": '"v1"' },
          body: { loan },
        }),
      );
      replies.push(
        await send(`/api/loans/${id}/moves`, {
          as: "cataloger",
          method: "POST",
          headers: { "if-match": '"v1"' },
          body: { move },
        }),
      );
      replies.push(
        await send(`/api/loans/${id}/renewals`, {
          as: "cataloger",
          method: "POST",
          headers: { "if-match": '"v1"' },
          body: { renewal: RENEWAL },
        }),
      );
      replies.push(
        await send(`/api/loans/${id}/extensions`, {
          as: "cataloger",
          method: "POST",
          headers: { "if-match": '"v1"' },
          body: { extension: { endOn: "2999-03-31", agreedOn: "2026-10-20" } },
        }),
      );
      replies.push(
        await send(`/api/loans/${id}/items/${ids.print ?? ""}/accessions`, { as: "cataloger" }),
      );
    }
    expect(replies).toHaveLength(28);
    for (const r of replies) {
      expect(r.status).toBe(404);
      expect(r.json).toEqual(replies[0]?.json);
      expect(r.headers.etag).toBeUndefined();
    }
    // The far site's loan is there for someone who sees its record, and untouched.
    const far = await send(`/api/loans/${ids.farLoan ?? ""}`, { as: "root" });
    expect(far.status).toBe(200);
    expect(far.headers.etag).toBe('"v1"');
    // And it is in neither list for the first site's people.
    for (const path of ["/api/loans", "/api/loans/overdue"]) {
      const r = await send(path, { as: "cataloger" });
      expect(JSON.stringify(r.json)).not.toContain(ids.farLoan ?? "none");
      expect(JSON.stringify(r.json)).not.toContain("LI-2026-900");
    }
  });
});

describe("renewing a loan and keeping an item over the staff API (T-076b2b)", () => {
  it("renews from the version read, for someone who may change the loan", async () => {
    const path = `/api/loans/${ids.loan ?? ""}/renewals`;
    const post = (as: string, over: Parameters<typeof send>[1] = {}) =>
      send(path, {
        as,
        method: "POST",
        headers: { "if-match": '"v3"' },
        body: { renewal: RENEWAL },
        ...over,
      });
    expect((await post("cataloger", { headers: {} })).status).toBe(428);
    expect((await post("cataloger", { headers: { "if-match": '"v2"' } })).status).toBe(412);
    expect((await post("cataloger", { csrf: false })).status).toBe(403);
    expect((await post("reader")).status).toBe(403);
    expect((await post("donor")).status).toBe(403);
    expect((await post("cataloger", { body: { renewal: RENEWAL, loan: {} } })).status).toBe(422);
    const made = await post("cataloger");
    expect(made.status, JSON.stringify(made.json)).toBe(201);
    const id = (made.json.loan as { id: string }).id;
    expect(made.headers.location).toBe(`/api/loans/${id}`);
    expect(made.headers.etag).toBe('"v1"');
    // A reader sees which loan it continues, and still not who lent it.
    const read = await send(`/api/loans/${id}`, { as: "reader" });
    expect(read.json.restricted).toBe(true);
    expect(Object.hasOwn(read.json.loan as object, "agentId")).toBe(false);
    expect((read.json.loan as { items: unknown }).items).toEqual([
      { recordId: ids.lantern, continuesLoanId: ids.loan },
    ]);
  });

  it("lists an item's accessions only to someone with Donor relations", async () => {
    const path = `/api/loans/${ids.loan ?? ""}/items/${ids.lantern ?? ""}/accessions`;
    expect((await send(path)).status).toBe(401);
    for (const as of ["reader", "cataloger", "donor"]) {
      expect((await send(path, { as })).status).toBe(403);
    }
    const listed = await send(path, { as: "root" });
    expect(listed.status).toBe(200);
    expect(listed.json).toEqual({ accessions: [] });
    const other = await send(`/api/loans/${ids.loan ?? ""}/items/${ids.print ?? ""}/accessions`, {
      as: "root",
    });
    expect(other.status).toBe(404);
  });
});

describe("extending a loan out over the staff API (T-076b3)", () => {
  it("gives it a later end from the version read, for someone who may change it", async () => {
    const made = await send("/api/loans", {
      as: "cataloger",
      method: "POST",
      body: {
        loan: loanIn("LO-2026-050", ids.print ?? "", { direction: "out" }),
      },
    });
    expect(made.status, JSON.stringify(made.json)).toBe(201);
    const id = (made.json.loan as { id: string }).id;
    const post = (as: string, over: Parameters<typeof send>[1] = {}) =>
      send(`/api/loans/${id}/extensions`, {
        as,
        method: "POST",
        headers: { "if-match": '"v1"' },
        body: { extension: { endOn: "2999-03-31", agreedOn: "2026-10-20" } },
        ...over,
      });
    expect((await post("cataloger", { headers: {} })).status).toBe(428);
    expect((await post("cataloger", { headers: { "if-match": '"v2"' } })).status).toBe(412);
    expect((await post("cataloger", { csrf: false })).status).toBe(403);
    expect((await post("reader")).status).toBe(403);
    expect((await post("donor")).status).toBe(403);
    expect((await post("cataloger", { body: { endOn: "2999-03-31" } })).status).toBe(422);
    const done = await post("cataloger");
    expect(done.status, JSON.stringify(done.json)).toBe(201);
    expect(done.headers.etag).toBe('"v2"');
    expect((done.json.loan as { loan: { endOn: string } }).loan.endOn).toBe("2999-03-31");
    // Nothing was away, so nothing moved.
    expect(done.json.moves).toEqual([]);
  });
});

describe("condition checks over the staff API (T-076a)", () => {
  const path = () => `/api/records/${ids.print ?? ""}/condition-checks`;
  const check = {
    checkedOn: "2026-05-30",
    checkedBy: "Invented Conservator",
    condition: "good",
    reason: "routine",
  };

  it("are recorded for the record in the address and read with today's fit to move", async () => {
    const before = await send(path(), { as: "reader" });
    expect(before.status).toBe(200);
    expect(before.json.checks).toEqual([]);
    const made = await send(path(), { as: "cataloger", method: "POST", body: { check } });
    expect(made.status, JSON.stringify(made.json)).toBe(201);
    expect(made.json.recordId).toBe(ids.print);
    const after = await send(path(), { as: "reader" });
    expect((after.json.checks as { condition: string }[]).map((c) => c.condition)).toEqual([
      "good",
    ]);
    expect((after.json.fitToday as { recordId: string }).recordId).toBe(ids.print);
  });

  it("refuse a record named in the body, a reader, a missing token, and a loan that isn't the record's", async () => {
    const named = await send(path(), {
      as: "cataloger",
      method: "POST",
      body: { check: { ...check, recordId: ids.lantern } },
    });
    expect(named.status).toBe(422);
    expect((await send(path(), { as: "reader", method: "POST", body: { check } })).status).toBe(
      403,
    );
    expect(
      (await send(path(), { as: "cataloger", method: "POST", body: { check }, csrf: false }))
        .status,
    ).toBe(403);
    expect(
      (await send(path(), { as: "cataloger", method: "POST", body: { check: "good" } })).status,
    ).toBe(400);
    // A loan in the body that is missing, out of sight, or doesn't list the
    // record: the same 422, never a 404 for an address that exists.
    const loans = [];
    for (const loanId of [MISSING, ids.farLoan, ids.bLoan, ids.loan]) {
      loans.push(
        await send(path(), {
          as: "cataloger",
          method: "POST",
          body: { check: { ...check, reason: "loan_in", loanId } },
        }),
      );
    }
    for (const r of loans) {
      expect(r.status).toBe(422);
      expect(r.json).toEqual(loans[0]?.json);
    }
    // Only the first test's check is stored.
    const after = await send(path(), { as: "reader" });
    expect((after.json.checks as unknown[]).length).toBe(1);
  });

  it("answer another organization's, an out-of-sight and a missing record alike", async () => {
    const replies: Reply[] = [];
    for (const id of [ids.bItem ?? "", ids.far ?? "", MISSING, "not-an-id"]) {
      replies.push(await send(`/api/records/${id}/condition-checks`, { as: "cataloger" }));
      replies.push(
        await send(`/api/records/${id}/condition-checks`, {
          as: "cataloger",
          method: "POST",
          body: { check },
        }),
      );
    }
    for (const r of replies) {
      expect(r.status).toBe(404);
      expect(r.json).toEqual(replies[0]?.json);
    }
  });
});

describe("what records are called, for a whole screen at once (S-1802)", () => {
  const NOBODY = "0b8f0000-0000-4000-8000-00000000abcd";

  it("names those the person may view and leaves out the rest alike", async () => {
    const asked = [ids.lantern, ids.print, ids.far, ids.bItem, NOBODY].join(",");
    const near = await send(`/api/record-titles?ids=${asked}`, { as: "reader" });
    expect(near.status, JSON.stringify(near.json)).toBe(200);
    expect(near.json).toEqual({
      titles: {
        [ids.lantern ?? ""]: "An invented brass lantern",
        [ids.print ?? ""]: "An invented depot print",
      },
    });
    const all = await send(`/api/record-titles?ids=${asked}`, { as: "root" });
    expect(Object.keys(all.json.titles as object).sort()).toEqual(
      [ids.lantern, ids.print, ids.far].sort(),
    );
    const theirs = await send(`/api/record-titles?ids=${asked}`, { as: "bRoot" });
    expect(Object.keys(theirs.json.titles as object)).toEqual([ids.bItem]);
  });

  it("takes 1 to 50 record IDs, from someone signed in", async () => {
    const id = ids.lantern ?? "";
    expect((await send(`/api/record-titles?ids=${id}`)).status).toBe(401);
    for (const bad of ["", "?ids=", "?ids=x", `?ids=${id}&ids=${id}`]) {
      const refused = await send(`/api/record-titles${bad}`, { as: "root" });
      expect([400, 422], bad).toContain(refused.status);
    }
    const many = (n: number) => Array.from({ length: n }, () => id).join(",");
    expect((await send(`/api/record-titles?ids=${many(51)}`, { as: "root" })).status).toBe(422);
    expect((await send(`/api/record-titles?ids=${many(50)}`, { as: "root" })).status).toBe(200);
  });
});
