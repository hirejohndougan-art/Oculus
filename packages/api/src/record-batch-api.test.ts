// Batch editing a saved set over HTTP (T-147b, D-353): a preview shows what
// each record of the set the person may see would become, and what the
// save's checks would say; apply saves each record through the ordinary
// save at the version previewed (a proposal where the approval step holds
// it); undo restores each one. A record out of the person's sight, out of
// the set, or changed since is never touched; another organization's set
// is 404; CSRF is required. Every person and record here is invented.
import { randomUUID } from "node:crypto";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { csrfTokenFor, type OrganizationId, type RecordId, type UserId } from "@oculus/core";
import type { FastifyInstance } from "fastify";
import { OCULUS_COOKIES } from "./cookies.js";
import { buildServer } from "./server.js";
import { CSRF_HEADER, SITE_HEADER, staffApiRoutes } from "./staff-api.js";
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
  method: "PUT" | "POST",
  url: string,
  as: string,
  body?: unknown,
  { site = w.a1, csrf = true }: { site?: string; csrf?: boolean } = {},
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
      ...(body === undefined ? {} : { "content-type": "application/json" }),
    },
    ...(body === undefined ? {} : { payload: JSON.stringify(body) }),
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
  version: number;
  editable: boolean;
  changes: { field: string; before: unknown; after: unknown }[];
  issues: { code: string }[];
}
interface Result {
  id: string;
  outcome: string;
  from?: number;
  to?: number;
  changeId?: string;
  issues?: { code: string }[];
}

const root = () => ({ organizationId: w.a, actor: actorOf(w.root) });

async function makeSet(as: string, recordIds: string[], shared = false): Promise<string> {
  const id = randomUUID();
  const made = await call("PUT", `/api/sets/${id}`, as, {
    name: "Invented lanterns to fix",
    shared,
    contents: { recordIds },
    expectedVersion: 0,
  });
  expect(made.status).toBe(201);
  return id;
}

const NOTE = [{ field: "note", op: "set", value: "Gift of the Invented Society, 1923." }];

describe("batch edit of a set (T-147b)", () => {
  it("previews, saves each record at the version previewed, and undoes the batch", async () => {
    const one = await makeObject(w, w.a, w.a1, "Invented lantern one");
    const two = await makeObject(w, w.a, w.a1, "Invented lantern two");
    const away = await makeObject(w, w.a, w.a2, "Invented lantern elsewhere");
    const setId = await makeSet("cataloger", [one.id, two.id, away.id]);

    const preview = await call("POST", `/api/sets/${setId}/batch-edit/preview`, "cataloger", {
      edits: NOTE,
    });
    expect(preview.status).toBe(200);
    const rows = preview.json.rows as Row[];
    // The record on the other site is never named.
    expect(rows.map((r) => r.id)).toEqual([one.id, two.id]);
    expect(preview.json.total).toBe(2);
    expect(rows[0]).toMatchObject({
      editable: true,
      changes: [{ field: "note", before: "Tin.", after: "Gift of the Invented Society, 1923." }],
      issues: [],
    });
    // Nothing was written.
    expect(ok(await w.service.readRecord(root(), one.id as RecordId)).version).toBe(one.version);

    const applied = await call("POST", `/api/sets/${setId}/batch-edit/apply`, "cataloger", {
      edits: NOTE,
      records: [
        ...rows.map((r) => ({ id: r.id, version: r.version })),
        { id: away.id, version: 1 },
      ],
      reason: "Credit lines from the deed",
    });
    expect(applied.status).toBe(200);
    const results = applied.json.results as Result[];
    expect(results.map((r) => r.outcome)).toEqual(["saved", "saved", "refused"]);
    expect(results[2]?.issues?.map((i) => i.code)).toEqual(["not_in_set"]);
    const after = ok(await w.service.readRecord(root(), one.id as RecordId));
    expect(after.record.fields.note).toBe("Gift of the Invented Society, 1923.");
    expect(after.version).toBe(one.version + 1);
    const history = ok(await w.service.listVersions(root(), one.id as RecordId));
    expect(JSON.stringify(history)).toContain("Batch edit of the set");
    // The record elsewhere was untouched.
    expect(ok(await w.service.readRecord(root(), away.id as RecordId)).version).toBe(away.version);

    // Saving the same batch again changes nothing.
    const again = await call("POST", `/api/sets/${setId}/batch-edit/apply`, "cataloger", {
      edits: NOTE,
      records: [{ id: one.id, version: after.version }],
    });
    expect((again.json.results as Result[])[0]?.outcome).toBe("unchanged");

    const steps = results
      .filter((r) => r.outcome === "saved")
      .map((r) => ({ id: r.id, from: r.from, to: r.to }));
    // Restoring a public field's value asks for confirmation, as History's restore does (D-065).
    const unconfirmed = await call("POST", `/api/sets/${setId}/batch-edit/undo`, "cataloger", {
      steps,
    });
    expect((unconfirmed.json.results as Result[]).map((r) => r.issues?.map((i) => i.code))).toEqual(
      [["public_field_restored"], ["public_field_restored"]],
    );
    const undone = await call("POST", `/api/sets/${setId}/batch-edit/undo`, "cataloger", {
      steps,
      confirmMadePublic: ["note"],
    });
    expect(undone.status).toBe(200);
    expect((undone.json.results as Result[]).map((r) => r.outcome)).toEqual([
      "restored",
      "restored",
    ]);
    expect(ok(await w.service.readRecord(root(), one.id as RecordId)).record.fields.note).toBe(
      "Tin.",
    );
  });

  it("leaves a record saved since the preview alone, and shows what the checks would refuse", async () => {
    const one = await makeObject(w, w.a, w.a1, "Invented lamp");
    const setId = await makeSet("cataloger", [one.id]);
    // A value the rights field can't hold: the save's dry run says so in the preview.
    const bad = await call("POST", `/api/sets/${setId}/batch-edit/preview`, "cataloger", {
      edits: [{ field: "rights", op: "set", value: "Not a rights statement" }],
    });
    const row = (bad.json.rows as Row[])[0];
    expect(row?.changes).toHaveLength(1);
    expect(row?.issues.length).toBeGreaterThan(0);
    const refused = await call("POST", `/api/sets/${setId}/batch-edit/apply`, "cataloger", {
      edits: [{ field: "rights", op: "set", value: "Not a rights statement" }],
      records: [{ id: one.id, version: one.version }],
    });
    expect((refused.json.results as Result[])[0]?.outcome).toBe("refused");

    const read = ok(await w.service.readRecord(root(), one.id as RecordId));
    ok(
      await w.service.updateRecord(
        root(),
        one.id as RecordId,
        { ...read.record, fields: { ...read.record.fields, note: "Someone else's note" } },
        { expectedVersion: read.version },
      ),
    );
    const stale = await call("POST", `/api/sets/${setId}/batch-edit/apply`, "cataloger", {
      edits: NOTE,
      records: [{ id: one.id, version: read.version }],
    });
    expect((stale.json.results as Result[])[0]?.issues?.map((i) => i.code)).toEqual([
      "version_conflict",
    ]);
    expect(ok(await w.service.readRecord(root(), one.id as RecordId)).record.fields.note).toBe(
      "Someone else's note",
    );
  });

  it("shows a reader the preview but saves nothing for them", async () => {
    const one = await makeObject(w, w.a, w.a1, "Invented candle");
    const setId = await makeSet("cataloger", [one.id], true);
    const preview = await call("POST", `/api/sets/${setId}/batch-edit/preview`, "reader", {
      edits: NOTE,
    });
    expect(preview.status).toBe(200);
    expect((preview.json.rows as Row[])[0]).toMatchObject({ editable: false, issues: [] });
    const applied = await call("POST", `/api/sets/${setId}/batch-edit/apply`, "reader", {
      edits: NOTE,
      records: [{ id: one.id, version: one.version }],
    });
    expect((applied.json.results as Result[])[0]?.issues?.map((i) => i.code)).toEqual([
      "not_permitted",
    ]);
    expect(ok(await w.service.readRecord(root(), one.id as RecordId)).version).toBe(one.version);
  });

  it("proposes the change of a record the approval step holds, and undo takes it back", async () => {
    const one = await makeObject(w, w.a, w.a1, "Invented published lantern");
    await publishAs(w, w.a, one.id, one.version);
    const setId = await makeSet("cataloger", [one.id]);
    ok(await w.service.changeApprovalStep(root(), true));
    try {
      const version = ok(await w.service.readRecord(root(), one.id as RecordId)).version;
      const applied = await call("POST", `/api/sets/${setId}/batch-edit/apply`, "cataloger", {
        edits: NOTE,
        records: [{ id: one.id, version }],
      });
      const result = (applied.json.results as Result[])[0];
      expect(result?.outcome).toBe("proposed");
      expect(ok(await w.service.readRecord(root(), one.id as RecordId)).version).toBe(version);
      const undone = await call("POST", `/api/sets/${setId}/batch-edit/undo`, "cataloger", {
        steps: [{ id: one.id, changeId: result?.changeId }],
      });
      expect((undone.json.results as Result[])[0]?.outcome).toBe("withdrawn");
      const change = ok(await w.service.readPendingChange(root(), result?.changeId ?? ""));
      expect(change.state).not.toBe("pending");
    } finally {
      ok(await w.service.changeApprovalStep(root(), false));
    }
  });

  it("won't let an undo step reach another record's proposal", async () => {
    const one = await makeObject(w, w.a, w.a1, "Invented lantern A");
    const two = await makeObject(w, w.a, w.a1, "Invented lantern B");
    await publishAs(w, w.a, two.id, two.version);
    const setId = await makeSet("cataloger", [one.id]);
    ok(await w.service.changeApprovalStep(root(), true));
    try {
      const read = ok(await w.service.readRecord(root(), two.id as RecordId));
      const change = ok(
        await w.service.proposeRecordChange(
          { organizationId: w.a, actor: actorOf(w.cataloger), siteId: w.a1 },
          two.id as RecordId,
          { ...read.record, fields: { ...read.record.fields, note: "Proposed" } },
          { expectedVersion: read.version },
        ),
      );
      const undone = await call("POST", `/api/sets/${setId}/batch-edit/undo`, "cataloger", {
        steps: [{ id: one.id, changeId: change.id }],
      });
      expect((undone.json.results as Result[])[0]?.issues?.map((i) => i.code)).toEqual([
        "unknown_change",
      ]);
      expect(ok(await w.service.readPendingChange(root(), change.id)).state).toBe("pending");
    } finally {
      ok(await w.service.changeApprovalStep(root(), false));
    }
  });

  it("finds and replaces text in any case and whole words only, previewed, saved or proposed, and undone (S-559)", async () => {
    const draft = await makeObject(w, w.a, w.a1, "Invented tin box");
    const published = await makeObject(w, w.a, w.a1, "Invented tin cup");
    await publishAs(w, w.a, published.id, published.version);
    const setId = await makeSet("cataloger", [draft.id, published.id]);
    const swap = [
      {
        field: "note",
        op: "replace",
        find: "TIN",
        value: "Pewter",
        matchCase: false,
        wholeWords: true,
      },
    ];
    // A pattern is never taken from the browser: an unknown option is refused.
    const bad = await call("POST", `/api/sets/${setId}/batch-edit/preview`, "cataloger", {
      edits: [{ field: "note", op: "replace", find: "t.n", value: "x", regex: true }],
    });
    expect(codes(bad)).toEqual(["unknown_property"]);
    const preview = await call("POST", `/api/sets/${setId}/batch-edit/preview`, "cataloger", {
      edits: swap,
    });
    expect(preview.status).toBe(200);
    const rows = preview.json.rows as Row[];
    expect(rows.map((r) => r.changes)).toEqual([
      [{ field: "note", before: "Tin.", after: "Pewter." }],
      [{ field: "note", before: "Tin.", after: "Pewter." }],
    ]);
    ok(await w.service.changeApprovalStep(root(), true));
    try {
      const applied = await call("POST", `/api/sets/${setId}/batch-edit/apply`, "cataloger", {
        edits: swap,
        records: rows.map((r) => ({ id: r.id, version: r.version })),
      });
      const results = applied.json.results as Result[];
      expect(results.map((r) => r.outcome)).toEqual(["saved", "proposed"]);
      expect(ok(await w.service.readRecord(root(), draft.id as RecordId)).record.fields.note).toBe(
        "Pewter.",
      );
      expect(
        ok(await w.service.readRecord(root(), published.id as RecordId)).record.fields.note,
      ).toBe("Tin.");
      const undone = await call("POST", `/api/sets/${setId}/batch-edit/undo`, "cataloger", {
        steps: results.map((r) =>
          r.outcome === "saved"
            ? { id: r.id, from: r.from, to: r.to }
            : { id: r.id, changeId: r.changeId },
        ),
        confirmMadePublic: ["note"],
      });
      expect((undone.json.results as Result[]).map((r) => r.outcome)).toEqual([
        "restored",
        "withdrawn",
      ]);
      expect(ok(await w.service.readRecord(root(), draft.id as RecordId)).record.fields.note).toBe(
        "Tin.",
      );
    } finally {
      ok(await w.service.changeApprovalStep(root(), false));
    }
  });

  it("answers 404 for another organization's set, and refuses bad input and a missing CSRF token", async () => {
    const one = await makeObject(w, w.a, w.a1, "Invented lantern C");
    const setId = await makeSet("cataloger", [one.id]);
    const foreign = await call(
      "POST",
      `/api/sets/${setId}/batch-edit/preview`,
      "stranger",
      { edits: NOTE },
      { site: w.b1 },
    );
    expect(foreign.status).toBe(404);
    const noCsrf = await call(
      "POST",
      `/api/sets/${setId}/batch-edit/apply`,
      "cataloger",
      { edits: NOTE, records: [{ id: one.id, version: one.version }] },
      { csrf: false },
    );
    expect(noCsrf.status).toBe(403);
    const badEdit = await call("POST", `/api/sets/${setId}/batch-edit/preview`, "cataloger", {
      edits: [{ field: "__proto__", op: "set", value: "x" }],
    });
    expect([badEdit.status, codes(badEdit)]).toEqual([422, ["invalid_field"]]);
    const tooMany = await call("POST", `/api/sets/${setId}/batch-edit/apply`, "cataloger", {
      edits: NOTE,
      records: Array.from({ length: 26 }, () => ({ id: randomUUID(), version: 1 })),
    });
    expect(codes(tooMany)).toEqual(["invalid_records"]);
    const twice = await call("POST", `/api/sets/${setId}/batch-edit/apply`, "cataloger", {
      edits: NOTE,
      records: [
        { id: one.id, version: 1 },
        { id: one.id, version: 1 },
      ],
    });
    expect(codes(twice)).toEqual(["invalid_record"]);
    const badStep = await call("POST", `/api/sets/${setId}/batch-edit/undo`, "cataloger", {
      steps: [{ id: one.id, from: 3, to: 2 }],
    });
    expect(codes(badStep)).toEqual(["invalid_step"]);
    const badReason = await call("POST", `/api/sets/${setId}/batch-edit/apply`, "cataloger", {
      edits: NOTE,
      records: [{ id: one.id, version: 1 }],
      reason: "two\nlines",
    });
    expect(codes(badReason)).toEqual(["invalid_reason"]);
  });
});

interface StateRow {
  id: string;
  version: number;
  state: string;
  applies: boolean;
  permitted: boolean;
}

describe("batch publish or withdraw of a set (T-147c1)", () => {
  it("publishes the set's records after the confirmation, through the ordinary publish, and withdraws them", async () => {
    const one = await makeObject(w, w.a, w.a1, "Invented lantern to publish");
    const two = await makeObject(w, w.a, w.a1, "Invented lantern published already");
    await publishAs(w, w.a, two.id, two.version);
    const away = await makeObject(w, w.a, w.a2, "Invented lantern on the other site");
    const setId = await makeSet("manager", [one.id, two.id, away.id]);

    const preview = await call("POST", `/api/sets/${setId}/batch-state/preview`, "manager", {
      action: "publish",
    });
    expect(preview.status).toBe(200);
    const rows = preview.json.rows as StateRow[];
    expect(rows.map((r) => [r.id, r.applies, r.permitted])).toEqual([
      [one.id, true, true],
      [two.id, false, true],
    ]);
    const records = [
      ...rows.map((r) => ({ id: r.id, version: r.version })),
      { id: away.id, version: 1 },
    ];

    const unconfirmed = await call("POST", `/api/sets/${setId}/batch-state/apply`, "manager", {
      action: "publish",
      records,
    });
    expect(codes(unconfirmed)).toEqual(["confirm_required"]);
    expect(ok(await w.service.readRecord(root(), one.id as RecordId)).state).not.toBe("published");

    const applied = await call("POST", `/api/sets/${setId}/batch-state/apply`, "manager", {
      action: "publish",
      records,
      confirm: true,
    });
    expect(applied.status).toBe(200);
    const results = applied.json.results as Result[];
    expect(results.map((r) => r.outcome)).toEqual(["published", "unchanged", "refused"]);
    expect(results[2]?.issues?.map((i) => i.code)).toEqual(["not_in_set"]);
    expect(ok(await w.service.readRecord(root(), one.id as RecordId)).state).toBe("published");
    expect(ok(await w.service.readRecord(root(), away.id as RecordId)).state).not.toBe("published");

    const again = await call("POST", `/api/sets/${setId}/batch-state/preview`, "manager", {
      action: "withdraw",
    });
    const now = again.json.rows as StateRow[];
    const withdrawn = await call("POST", `/api/sets/${setId}/batch-state/apply`, "manager", {
      action: "withdraw",
      records: now.map((r) => ({ id: r.id, version: r.version })),
      confirm: true,
      reason: "Rights to check",
    });
    expect((withdrawn.json.results as Result[]).map((r) => r.outcome)).toEqual([
      "withdrawn",
      "withdrawn",
    ]);
    expect(ok(await w.service.readRecord(root(), two.id as RecordId)).state).not.toBe("published");
  });

  it("publishes nothing for someone without the publish permission, nor a record changed since the preview", async () => {
    const one = await makeObject(w, w.a, w.a1, "Invented lantern a cataloger sees");
    const setId = await makeSet("cataloger", [one.id], true);
    const preview = await call("POST", `/api/sets/${setId}/batch-state/preview`, "cataloger", {
      action: "publish",
    });
    expect((preview.json.rows as StateRow[])[0]).toMatchObject({ applies: true, permitted: false });
    const refused = await call("POST", `/api/sets/${setId}/batch-state/apply`, "cataloger", {
      action: "publish",
      records: [{ id: one.id, version: one.version }],
      confirm: true,
    });
    expect((refused.json.results as Result[])[0]?.outcome).toBe("refused");
    expect(ok(await w.service.readRecord(root(), one.id as RecordId)).state).not.toBe("published");
    const stale = await call("POST", `/api/sets/${setId}/batch-state/apply`, "manager", {
      action: "publish",
      records: [{ id: one.id, version: one.version + 5 }],
      confirm: true,
    });
    expect((stale.json.results as Result[])[0]?.issues?.map((i) => i.code)).toEqual([
      "version_conflict",
    ]);
    const bad = await call("POST", `/api/sets/${setId}/batch-state/apply`, "manager", {
      action: "delete",
      records: [{ id: one.id, version: one.version }],
      confirm: true,
    });
    expect(codes(bad)).toEqual(["invalid_action"]);
    const foreign = await call(
      "POST",
      `/api/sets/${setId}/batch-state/preview`,
      "stranger",
      { action: "publish" },
      { site: w.b1 },
    );
    expect(foreign.status).toBe(404);
    const noCsrf = await call(
      "POST",
      `/api/sets/${setId}/batch-state/apply`,
      "manager",
      { action: "publish", records: [{ id: one.id, version: one.version }], confirm: true },
      { csrf: false },
    );
    expect(noCsrf.status).toBe(403);
  });

  it("leaves the approval step's rules to publish: a draft is refused while the step is on", async () => {
    const one = await makeObject(w, w.a, w.a1, "Invented lantern under review");
    const setId = await makeSet("manager", [one.id]);
    ok(await w.service.changeApprovalStep(root(), true));
    try {
      const applied = await call("POST", `/api/sets/${setId}/batch-state/apply`, "manager", {
        action: "publish",
        records: [{ id: one.id, version: one.version }],
        confirm: true,
      });
      expect((applied.json.results as Result[])[0]?.issues?.map((i) => i.code)).toEqual([
        "review_required",
      ]);
      expect(ok(await w.service.readRecord(root(), one.id as RecordId)).state).not.toBe(
        "published",
      );
    } finally {
      ok(await w.service.changeApprovalStep(root(), false));
    }
  });
});
