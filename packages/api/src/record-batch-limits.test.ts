// S-424 (D-410): how many records one batch call takes depends on how
// Oculus is served (25 behind the PHP front, or when unknown; 200 on a port
// of its own), and a call stops starting records once its time budget is
// spent, answering the rest `not_reached`, never leaving one unsaid.
// Every person and record here is invented.
import { randomBytes, randomUUID } from "node:crypto";
import { loadSecretKeyring } from "@oculus/db";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { csrfTokenFor, type RecordId } from "@oculus/core";
import type { FastifyInstance } from "fastify";
import { ASSISTANT_TOOLS, claudeContext, type ToolOutcome } from "./assistant-tools.js";
import { OCULUS_COOKIES } from "./cookies.js";
import {
  applyBatchEdit,
  batchLimitsFor,
  editRecords,
  previewBatchEdit,
  previewBatchState,
} from "./record-batch.js";
import { buildServer } from "./server.js";
import { CSRF_HEADER, SITE_HEADER, staffApiRoutes } from "./staff-api.js";
import {
  actorOf,
  fullSession,
  makeObject,
  makeWorld,
  ok,
  type World,
} from "./staff-api.fixtures.js";
import { SAME_ORIGIN, TEST_ENV } from "./test-server.fixtures.js";

let w: World;
const apps: Record<string, FastifyInstance> = {};
let token = "";
const jars: { id: string; version: number }[] = [];

beforeAll(async () => {
  w = await makeWorld();
  for (const [name, servingMode] of [
    ["shared", undefined],
    ["front", "one-request"],
    ["port", "port"],
  ] as const) {
    apps[name] = await buildServer({
      env: TEST_ENV,
      routes: staffApiRoutes({
        db: w.db,
        service: w.service,
        log: () => undefined,
        ...(servingMode === undefined ? {} : { toolSetting: { servingMode } }),
      }),
    });
  }
  token = (await fullSession(w.db, w.cataloger, w.a)).token;
  for (let i = 0; i < 30; i++)
    jars.push(await makeObject(w, w.a, w.a1, `Invented jar ${String(i)}`));
  const root = { organizationId: w.a, actor: actorOf(w.root) };
  const current = ok(await w.service.readAssistantSettings(root));
  ok(
    await w.service.changeAssistantSettings(
      root,
      {
        settings: {
          enabled: false,
          model: "claude-opus-5-5",
          confirm: "every_change",
          connector: true,
        },
      },
      { expectedVersion: current.version },
      loadSecretKeyring({ OCULUS_SECRET_KEY: randomBytes(32).toString("base64url") }),
    ),
  );
  ok(
    await w.service.setAssistantLevel(root, w.cataloger, {
      reach: "sites",
      sites: [w.a1],
      abilities: ["read", "catalog"],
    }),
  );
}, 180_000);

afterAll(async () => {
  for (const app of Object.values(apps)) await app.close();
  await w.db.close();
  await w.testDb.drop();
});

async function call(app: string, method: "PUT" | "POST", url: string, body: unknown) {
  const server = apps[app];
  if (server === undefined) throw new Error(`no app ${app}`);
  const res = await server.inject({
    method,
    url,
    headers: {
      origin: SAME_ORIGIN.origin,
      cookie: `${OCULUS_COOKIES.session}=${token}`,
      [SITE_HEADER]: w.a1,
      [CSRF_HEADER]: csrfTokenFor(token) ?? "",
      "content-type": "application/json",
    },
    payload: JSON.stringify(body),
  });
  return { status: res.statusCode, json: res.json<Record<string, unknown>>() };
}

const context = () => ({ organizationId: w.a, actor: actorOf(w.cataloger), siteId: w.a1 });
const versionOf = async (id: string) =>
  ok(await w.service.readRecord(context(), id as RecordId)).version;

describe("batch limits by host (S-424)", () => {
  it("are a shared host's unless Oculus is on a port of its own", () => {
    expect(batchLimitsFor(undefined).perCall).toBe(25);
    expect(batchLimitsFor("one-request").perCall).toBe(25);
    expect(batchLimitsFor("unknown").perCall).toBe(25);
    expect(batchLimitsFor("port").perCall).toBe(200);
  });

  it("refuse 26 records behind the PHP front, and take 30 on a port", async () => {
    const setId = randomUUID();
    const made = await call("port", "PUT", `/api/sets/${setId}`, {
      name: "Invented jars",
      shared: false,
      contents: { recordIds: jars.map((j) => j.id) },
      expectedVersion: 0,
    });
    expect(made.status).toBe(201);
    const edits = [{ field: "note", op: "set", value: "Invented shelf note." }];
    const records = jars.map((j) => ({ id: j.id, version: j.version }));
    for (const app of ["shared", "front"]) {
      const refused = await call(app, "POST", `/api/sets/${setId}/batch-edit/apply`, {
        edits,
        records: records.slice(0, 26),
      });
      expect(refused.status).toBe(422);
      expect(JSON.stringify(refused.json)).toContain("invalid_records");
    }
    expect(await versionOf(jars[0]?.id ?? "")).toBe(jars[0]?.version);
    const taken = await call("port", "POST", `/api/sets/${setId}/batch-edit/apply`, {
      edits,
      records,
    });
    expect(taken.status).toBe(200);
    const results = taken.json.results as { id: string; outcome: string }[];
    expect(results.map((r) => r.outcome)).toEqual(jars.map(() => "saved"));
    for (const j of jars) j.version += 1;
  }, 120_000);

  it("stop starting records once the time is spent, and say which were left", async () => {
    const setId = randomUUID();
    const three = jars.slice(0, 3);
    expect(
      (
        await call("shared", "PUT", `/api/sets/${setId}`, {
          name: "Invented three jars",
          shared: false,
          contents: { recordIds: three.map((j) => j.id) },
          expectedVersion: 0,
        })
      ).status,
    ).toBe(201);
    const spent = { perCall: 25, budgetMs: 0 };
    const applied = ok(
      await applyBatchEdit(
        w.service,
        context(),
        setId,
        {
          edits: [{ field: "note", op: "set", value: "Invented first only." }],
          records: three.map((j) => ({ id: j.id, version: j.version })),
        },
        spent,
      ),
    );
    expect(applied.results.map((r) => r.outcome)).toEqual(["saved", "not_reached", "not_reached"]);
    expect(await versionOf(three[1]?.id ?? "")).toBe(three[1]?.version);

    const named = ok(
      await editRecords(
        w.service,
        context(),
        {
          recordIds: three.map((j) => j.id),
          edits: [{ field: "note", op: "set", value: "Invented named first only." }],
        },
        spent,
      ),
    );
    expect(named.map((r) => r.outcome)).toEqual(["saved", "not_reached", "not_reached"]);
  });

  it("the connector's tools follow the install's limit", async () => {
    const t = ASSISTANT_TOOLS.find((x) => x.name === "update_records");
    if (t === undefined) throw new Error("no tool");
    const claude = {
      ...claudeContext({ organizationId: w.a, actor: actorOf(w.cataloger) }),
      assistantVia: "connector" as const,
    };
    const input = {
      recordIds: jars.slice(0, 26).map((j) => j.id),
      edits: [{ field: "note", op: "set", value: "Invented check." }],
      check: true,
    };
    const front: ToolOutcome = await t.run(w.service, claude, input, {
      servingMode: "one-request",
    });
    expect(front.ok ? "" : front.code).toBe("invalid_records");
    const unknown: ToolOutcome = await t.run(w.service, claude, input);
    expect(unknown.ok ? "" : unknown.code).toBe("invalid_records");
    const port: ToolOutcome = await t.run(w.service, claude, input, { servingMode: "port" });
    expect(port.ok).toBe(true);
    const rows = port.ok ? (port.value as Record<string, unknown>[]) : [];
    expect(rows.length).toBe(26);
    // Past 25 a refusal is its codes only, so every outcome fits the answer.
    const missing = randomUUID();
    const mixed: ToolOutcome = await t.run(
      w.service,
      claude,
      { ...input, recordIds: [...input.recordIds.slice(0, 25), missing] },
      { servingMode: "port" },
    );
    const last = (mixed.ok ? (mixed.value as Record<string, unknown>[]) : [])[25];
    expect(last).toEqual({ recordId: missing, outcome: "refused", codes: ["unknown_record"] });
  });
});

describe("batch preview pages follow the install's limit (S-425)", () => {
  const edits = [{ field: "note", op: "set", value: "Invented preview note." }];
  const makeSet = async (name: string) => {
    const setId = randomUUID();
    const made = await call("port", "PUT", `/api/sets/${setId}`, {
      name,
      shared: false,
      contents: { recordIds: jars.map((j) => j.id) },
      expectedVersion: 0,
    });
    expect(made.status).toBe(201);
    return setId;
  };

  it("show 25 rows behind the front and name the next page; all 30 on a port, with the limit", async () => {
    const setId = await makeSet("Invented preview jars");
    const shared = await call("shared", "POST", `/api/sets/${setId}/batch-edit/preview`, { edits });
    expect(shared.status).toBe(200);
    expect((shared.json.rows as unknown[]).length).toBe(25);
    expect(shared.json.limit).toBe(25);
    expect(shared.json.next).toBeDefined();
    const rest = await call("shared", "POST", `/api/sets/${setId}/batch-edit/preview`, {
      edits,
      after: shared.json.next,
    });
    expect((rest.json.rows as unknown[]).length).toBe(5);
    expect(rest.json.next).toBeUndefined();
    const port = await call("port", "POST", `/api/sets/${setId}/batch-edit/preview`, { edits });
    expect((port.json.rows as unknown[]).length).toBe(30);
    expect(port.json.limit).toBe(200);
    expect(port.json.next).toBeUndefined();
    const state = await call("shared", "POST", `/api/sets/${setId}/batch-state/preview`, {
      action: "publish",
    });
    expect((state.json.rows as unknown[]).length).toBe(25);
    expect(state.json.limit).toBe(25);
    expect(state.json.next).toBeDefined();
  }, 120_000);

  it("say so when the record to go on from has left the set, never that the set has ended", async () => {
    const setId = await makeSet("Invented changing jars");
    const steps = [
      ["batch-edit", { edits }],
      ["batch-state", { action: "publish" }],
      ["batch-file", { action: "file", collectionId: jars[0]?.id }],
      ["batch-box", { action: "into", containerId: randomUUID() }],
    ] as const;
    for (const [step, body] of steps) {
      const reply = await call("shared", "POST", `/api/sets/${setId}/${step}/preview`, {
        ...body,
        after: randomUUID(),
      });
      if (step === "batch-file") {
        // Its collection is asked about first.
        expect(reply.json).toMatchObject({ issues: [{ code: "unknown_collection" }] });
        continue;
      }
      expect(reply.status, step).toBeGreaterThanOrEqual(400);
      expect(reply.json).toMatchObject({ issues: [{ code: "set_changed", path: ["after"] }] });
    }
  });

  it("stop between records when the time is spent, and name the next page from the last one read", async () => {
    const setId = await makeSet("Invented slow preview");
    const spent = { perCall: 25, budgetMs: 0 };
    const edit = ok(await previewBatchEdit(w.service, context(), setId, { edits }, spent));
    expect(edit.rows.length).toBe(1);
    expect(edit.next).toBe(edit.rows[0]?.id);
    const state = ok(
      await previewBatchState(w.service, context(), setId, { action: "publish" }, spent),
    );
    expect(state.rows.length).toBe(1);
    expect(state.next).toBe(state.rows[0]?.id);
    // Without limits the page is still the old ten.
    const old = ok(await previewBatchEdit(w.service, context(), setId, { edits }));
    expect(old.rows.length).toBe(10);
    expect(old.limit).toBeUndefined();
  }, 120_000);
});
