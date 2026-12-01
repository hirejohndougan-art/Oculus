// Proposed changes over HTTP (T-035b2, D-140): while the approval step is
// on, PUT of a published record is refused (review_required) and the same
// body is proposed instead; a site manager approves (the record changes
// then, with a new ETag) or rejects; the proposer withdraws; a cataloger
// can't approve; another organization's proposal is the same 404 as a
// missing one; CSRF is required. Every person and record here is invented.
import { randomUUID } from "node:crypto";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import {
  csrfTokenFor,
  type OrganizationId,
  type RecordId,
  type SiteId,
  type UserId,
} from "@oculus/core";
import { sql } from "@oculus/db";
import type { FastifyInstance } from "fastify";
import { OCULUS_COOKIES } from "./cookies.js";
import { buildServer } from "./server.js";
import { CSRF_HEADER, staffApiRoutes } from "./staff-api.js";
import {
  actorOf,
  fullSession,
  makeObject,
  makeWorld,
  ok,
  publishAs,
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
    routes: staffApiRoutes({ db: w.db, service: w.service }),
  });
  const make = async (name: string, user: UserId, org: OrganizationId) => {
    tokens[name] = (await fullSession(w.db, user, org)).token;
  };
  await make("root", w.root, w.a);
  await make("manager", w.manager, w.a);
  await make("cataloger", w.cataloger, w.a);
  await make("stranger", w.stranger, w.b);
  await make("reader", w.reader, w.a);
  ok(
    await w.service.saveDublinCoreMapping(
      { organizationId: w.a, actor: actorOf(w.root) },
      "t-object",
      {
        entries: [
          { field: "rights", term: "rights" },
          { field: "note", term: "description" },
        ],
      },
      { expectedVersion: 0 },
    ),
  );
  ok(await w.service.changeApprovalStep({ organizationId: w.a, actor: actorOf(w.root) }, true));
}, 120_000);

afterAll(async () => {
  await app.close();
  await w.db.close();
  await w.testDb.drop();
});

async function call(
  method: "GET" | "PUT" | "POST",
  url: string,
  as: string,
  body?: unknown,
  extra: { ifMatch?: string; csrf?: boolean } = {},
) {
  const token = tokens[as] ?? "";
  const headers: Record<string, string> = {
    origin: SAME_ORIGIN.origin,
    cookie: `${OCULUS_COOKIES.session}=${token}`,
  };
  if (method !== "GET" && extra.csrf !== false) headers[CSRF_HEADER] = csrfTokenFor(token) ?? "";
  if (extra.ifMatch !== undefined) headers["if-match"] = extra.ifMatch;
  if (body !== undefined) headers["content-type"] = "application/json";
  const res = await app.inject({
    method,
    url,
    headers,
    ...(body === undefined ? {} : { payload: JSON.stringify(body) }),
  });
  return {
    status: res.statusCode,
    headers: res.headers,
    json: JSON.parse(res.body === "" ? "{}" : res.body) as Record<string, unknown>,
  };
}

const codes = (r: { json: Record<string, unknown> }) =>
  ((r.json.issues ?? []) as { code: string }[]).map((i) => i.code);

async function publishedRecord(): Promise<{ id: string; record: Record<string, unknown> }> {
  const { id } = await makeObject(w, w.a, w.a1, "An invented proposal lantern");
  // Published with the step off, then on again (T-035a: publish only from review).
  ok(await w.service.changeApprovalStep({ organizationId: w.a, actor: actorOf(w.root) }, false));
  await publishAs(w, w.a, id);
  ok(await w.service.changeApprovalStep({ organizationId: w.a, actor: actorOf(w.root) }, true));
  const read = await call("GET", `/api/records/${id}`, "manager");
  return { id, record: read.json.record as Record<string, unknown> };
}

const withNote = (record: Record<string, unknown>, note: string) => ({
  ...record,
  fields: { ...(record.fields as Record<string, unknown>), note },
});

describe("proposed changes over HTTP (T-035b2)", () => {
  it("are proposed instead of saved, and applied when a manager approves", async () => {
    const { id, record } = await publishedRecord();
    const put = await call(
      "PUT",
      `/api/records/${id}`,
      "cataloger",
      { record: withNote(record, "Direct.") },
      {
        ifMatch: '"v2"',
      },
    );
    expect([put.status, put.json.error, codes(put)]).toEqual([
      409,
      "review_required",
      ["review_required"],
    ]);
    const proposed = await call(
      "POST",
      `/api/records/${id}/proposals`,
      "cataloger",
      { record: withNote(record, "Tin and a new wick."), reason: "Wick replaced." },
      { ifMatch: '"v2"' },
    );
    expect(proposed.status).toBe(201);
    const change = proposed.json.change as { id: string; state: string };
    expect(change.state).toBe("pending");
    expect(proposed.headers.location).toBe(`/api/proposals/${change.id}`);
    const listed = await call("GET", "/api/proposals", "manager");
    const mine = (listed.json.changes as Record<string, unknown>[]).find((c) => c.id === change.id);
    // The list names the change; only the read of one carries the draft.
    expect(mine).toMatchObject({ recordId: id, baseVersion: 2, reason: "Wick replaced." });
    expect(mine).not.toHaveProperty("request");
    // With the record's title and home site, for the review queue (T-049).
    expect(mine?.recordTitle).toBe(record.title);
    expect(mine?.siteId).toBe(record.siteId);
    expect(JSON.stringify(listed.json)).not.toContain("new wick");
    // A page at a time (S-086 item 2): `next` is the `?after=` for the next.
    expect(listed.json.next).toBeNull();
    const after = await call("GET", `/api/proposals?after=${change.id}`, "manager");
    expect([after.status, after.json]).toEqual([200, { next: null, changes: [] }]);
    const badAfter = await call("GET", "/api/proposals?after=nope", "manager");
    expect([badAfter.status, badAfter.json.error]).toEqual([422, "invalid"]);
    const one = await call("GET", `/api/proposals/${change.id}`, "manager");
    expect(JSON.stringify(one.json)).toContain("Tin and a new wick.");
    // One change of a record waits at a time.
    const again = await call(
      "POST",
      `/api/records/${id}/proposals`,
      "manager",
      { record: withNote(record, "Another.") },
      { ifMatch: '"v2"' },
    );
    expect([again.status, again.json.error]).toEqual([409, "already_pending"]);

    // A cataloger can't approve; a manager can.
    const refused = await call("POST", `/api/proposals/${change.id}/approve`, "cataloger");
    expect(refused.status).toBe(403);
    const approved = await call("POST", `/api/proposals/${change.id}/approve`, "manager", {
      reason: "Checked against the object.",
    });
    expect(approved.status).toBe(200);
    expect(approved.headers.etag).toBe('"v3"');
    expect(approved.json.change).toMatchObject({ state: "approved", appliedVersion: 3 });
    const now = await call("GET", `/api/records/${id}`, "manager");
    expect((now.json.record as { fields: { note: string } }).fields.note).toBe(
      "Tin and a new wick.",
    );
  });

  // S-086b2b: a restore of a held record was refused with no way to propose it.
  it("proposes a restore of a held record, and approving it restores the old version", async () => {
    const { id, record } = await publishedRecord();
    const root = { organizationId: w.a, actor: actorOf(w.root) };
    // An edit made while the step is off, so there is something to go back from.
    ok(await w.service.changeApprovalStep(root, false));
    const edited = await call(
      "PUT",
      `/api/records/${id}`,
      "manager",
      { record: withNote(record, "A later note.") },
      { ifMatch: '"v2"' },
    );
    expect(edited.status).toBe(200);
    ok(await w.service.changeApprovalStep(root, true));
    const direct = await call(
      "POST",
      `/api/records/${id}/versions/1/restore`,
      "manager",
      { confirmMadePublic: ["note"] },
      { ifMatch: '"v3"' },
    );
    expect([direct.status, direct.json.error]).toEqual([409, "review_required"]);
    // Only the restore's own keys, and the version it starts from.
    const extra = await call(
      "POST",
      `/api/records/${id}/versions/1/restore-proposals`,
      "manager",
      { record },
      { ifMatch: '"v3"' },
    );
    expect(extra.status).toBe(422);
    const stale = await call(
      "POST",
      `/api/records/${id}/versions/1/restore-proposals`,
      "manager",
      { confirmMadePublic: ["note"] },
      { ifMatch: '"v2"' },
    );
    expect(stale.status).toBeGreaterThanOrEqual(400);
    const proposed = await call(
      "POST",
      `/api/records/${id}/versions/1/restore-proposals`,
      "manager",
      // The restore's own confirmation (D-065): the note's old value becomes public.
      { reason: "The later note was wrong.", confirmMadePublic: ["note"] },
      { ifMatch: '"v3"' },
    );
    expect(proposed.status).toBe(201);
    const change = proposed.json.change as {
      id: string;
      state: string;
      baseVersion: number;
      request: { restore?: { version: number } };
    };
    expect(proposed.headers.location).toBe(`/api/proposals/${change.id}`);
    expect(change).toMatchObject({ state: "pending", baseVersion: 3 });
    expect(change.request.restore).toEqual({ version: 1 });
    // Nothing is restored until it is approved.
    const waiting = await call("GET", `/api/records/${id}`, "manager");
    expect(JSON.stringify(waiting.json.record)).toContain("A later note.");
    const approved = await call("POST", `/api/proposals/${change.id}/approve`, "manager", {});
    expect(approved.status).toBe(200);
    const after = await call("GET", `/api/records/${id}`, "manager");
    expect(after.json.version).toBe(4);
    expect(JSON.stringify(after.json.record)).not.toContain("A later note.");
  });

  it("are rejected by a manager or withdrawn by the proposer, changing nothing", async () => {
    const { id, record } = await publishedRecord();
    const first = await call(
      "POST",
      `/api/records/${id}/proposals`,
      "cataloger",
      { record: withNote(record, "A.") },
      {
        ifMatch: '"v2"',
      },
    );
    const firstId = (first.json.change as { id: string }).id;
    expect((await call("POST", `/api/proposals/${firstId}/withdraw`, "manager")).status).toBe(403);
    const withdrawn = await call("POST", `/api/proposals/${firstId}/withdraw`, "cataloger");
    expect(withdrawn.json.change).toMatchObject({ state: "withdrawn" });
    const second = await call(
      "POST",
      `/api/records/${id}/proposals`,
      "cataloger",
      { record: withNote(record, "B.") },
      {
        ifMatch: '"v2"',
      },
    );
    const secondId = (second.json.change as { id: string }).id;
    const rejected = await call("POST", `/api/proposals/${secondId}/reject`, "manager", {
      reason: "Not so.",
    });
    expect(rejected.json.change).toMatchObject({ state: "rejected", decisionReason: "Not so." });
    expect((await call("GET", `/api/records/${id}`, "manager")).headers.etag).toBe('"v2"');
    // Decided once.
    const twice = await call("POST", `/api/proposals/${secondId}/approve`, "manager");
    expect([twice.status, twice.json.error, codes(twice)]).toEqual([
      409,
      "not_pending",
      ["not_pending"],
    ]);
  });

  it("answers 409 version_conflict to an approval when the record changed since it was proposed (S-086b1)", async () => {
    const { id, record } = await publishedRecord();
    const proposed = await call(
      "POST",
      `/api/records/${id}/proposals`,
      "cataloger",
      { record: withNote(record, "Proposed, then the record moved on.") },
      { ifMatch: '"v2"' },
    );
    const changeId = (proposed.json.change as { id: string }).id;
    // Withdrawn and published again: three versions later.
    const root = { organizationId: w.a, actor: actorOf(w.root) };
    const recordId = id as RecordId;
    ok(await w.service.withdraw(root, recordId, { expectedVersion: 2 }));
    ok(await w.service.submitForReview(root, recordId, { expectedVersion: 3 }));
    ok(await w.service.publish(root, recordId, { expectedVersion: 4 }));
    const stale = await call("POST", `/api/proposals/${changeId}/approve`, "manager");
    expect([stale.status, stale.json.error, codes(stale)]).toEqual([
      409,
      "version_conflict",
      ["version_conflict"],
    ]);
    expect((await call("GET", `/api/records/${id}`, "manager")).headers.etag).toBe('"v5"');
    // Since S-086b2b the stale change has closed itself (it waited to be
    // rejected before): nobody decided it, and it can't be rejected now.
    const closed = await call("GET", `/api/proposals/${changeId}`, "manager");
    expect(closed.json.change).toMatchObject({
      state: "closed",
      decisionReason: "record_changed",
      decidedBy: null,
    });
    const rejected = await call("POST", `/api/proposals/${changeId}/reject`, "manager");
    expect([rejected.status, rejected.json.error]).toEqual([409, "not_pending"]);
    // And it is out of the queue, with the record's one waiting place free.
    const queue = await call("GET", "/api/proposals", "manager");
    expect((queue.json.changes as { id: string }[]).map((c) => c.id)).not.toContain(changeId);
  });

  it("answers 409 proposer_not_permitted when the proposer may no longer edit the record (S-086a)", async () => {
    const { id, record } = await publishedRecord();
    const proposed = await call(
      "POST",
      `/api/records/${id}/proposals`,
      "cataloger",
      { record: withNote(record, "Proposed, then the role went.") },
      { ifMatch: '"v2"' },
    );
    const changeId = (proposed.json.change as { id: string }).id;
    const root = { organizationId: w.a, actor: actorOf(w.root) };
    const held = await w.db.rows<{
      id: string;
      role: string;
      site_id: string | null;
      scope: string | null;
    }>(sql`
      SELECT id::text AS id, role, site_id::text AS site_id, scope_record_id::text AS scope
      FROM public.role_assignments
      WHERE organization_id = ${w.a}::uuid AND user_id = ${w.cataloger}::uuid`);
    for (const assignment of held) ok(await w.service.revokeRole(root, assignment.id));
    try {
      const refused = await call("POST", `/api/proposals/${changeId}/approve`, "manager");
      expect([refused.status, refused.json.error, codes(refused)]).toEqual([
        409,
        "proposer_not_permitted",
        ["proposer_not_permitted"],
      ]);
      expect((await call("GET", `/api/records/${id}`, "manager")).headers.etag).toBe('"v2"');
      const rejected = await call("POST", `/api/proposals/${changeId}/reject`, "manager");
      expect(rejected.json.change).toMatchObject({ state: "rejected" });
    } finally {
      for (const assignment of held) {
        ok(
          await w.service.grantRole(root, {
            userId: w.cataloger,
            role: assignment.role,
            siteId: assignment.site_id as SiteId | null,
            scope: assignment.scope,
          }),
        );
      }
    }
  });

  it("is as unknown as a missing one to someone who may only view the record", async () => {
    const { id, record } = await publishedRecord();
    const proposed = await call(
      "POST",
      `/api/records/${id}/proposals`,
      "cataloger",
      { record: withNote(record, "Not for every reader.") },
      { ifMatch: '"v2"' },
    );
    const changeId = (proposed.json.change as { id: string }).id;
    expect((await call("GET", `/api/records/${id}`, "reader")).status).toBe(200);
    const missing = await call("GET", `/api/proposals/${randomUUID()}`, "reader");
    const hidden = await call("GET", `/api/proposals/${changeId}`, "reader");
    expect([hidden.status, hidden.json]).toEqual([404, missing.json]);
    for (const move of ["approve", "reject", "withdraw"]) {
      const asked = await call("POST", `/api/proposals/${changeId}/${move}`, "reader");
      expect([move, asked.status]).toEqual([move, 404]);
    }
    const listed = await call("GET", "/api/proposals", "reader");
    expect([listed.status, listed.json.changes]).toEqual([200, []]);
    // Still waiting, and the record as it was.
    const now = await call("GET", `/api/proposals/${changeId}`, "manager");
    expect((now.json.change as { state: string }).state).toBe("pending");
  });

  it("takes a proposal's body as a save's: the version, only its keys, a real change", async () => {
    const { id, record } = await publishedRecord();
    const path = `/api/records/${id}/proposals`;
    const noVersion = await call("POST", path, "cataloger", { record: withNote(record, "D.") });
    expect(noVersion.status).toBe(428);
    const extra = await call(
      "POST",
      path,
      "cataloger",
      { record: withNote(record, "D."), organizationId: w.b },
      { ifMatch: '"v2"' },
    );
    expect(extra.status).toBe(422);
    const stale = await call(
      "POST",
      path,
      "cataloger",
      { record: withNote(record, "D.") },
      { ifMatch: '"v1"' },
    );
    expect([stale.status, stale.json.error]).toEqual([412, "version_conflict"]);
    const same = await call("POST", path, "cataloger", { record }, { ifMatch: '"v2"' });
    expect([same.status, codes(same)]).toEqual([422, ["no_change"]]);
    expect((await call("GET", "/api/proposals", "manager")).json.changes).not.toContainEqual(
      expect.objectContaining({ recordId: id }),
    );
  });

  it("answers another organization's and a missing proposal alike, and needs CSRF", async () => {
    const { id, record } = await publishedRecord();
    const proposed = await call(
      "POST",
      `/api/records/${id}/proposals`,
      "cataloger",
      { record: withNote(record, "C.") },
      {
        ifMatch: '"v2"',
      },
    );
    const changeId = (proposed.json.change as { id: string }).id;
    const missing = await call("GET", `/api/proposals/${randomUUID()}`, "manager");
    const theirs = await call("GET", `/api/proposals/${changeId}`, "stranger");
    expect([missing.status, theirs.status]).toEqual([404, 404]);
    expect(theirs.json).toEqual(missing.json);
    expect((await call("POST", `/api/proposals/${changeId}/approve`, "stranger")).status).toBe(404);
    expect(
      (
        await call("POST", `/api/proposals/${changeId}/approve`, "manager", undefined, {
          csrf: false,
        })
      ).status,
    ).toBe(403);
    expect(
      (await call("POST", `/api/proposals/${changeId}/approve`, "manager", { extra: true })).status,
    ).toBe(422);
  });
});
