// The Deleted list over HTTP (S-556a, S-556b, D-586): a site manager lists a
// deleted record, checks a restore (nothing saved), then restores it as a
// draft; a reader sees an empty list and can't restore; an unknown key and a
// missing CSRF token are refused. The connector's two tools pass what they
// are given to the service. Every record here is invented.
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { csrfTokenFor, type OrganizationId, type UserId } from "@oculus/core";
import { sql } from "@oculus/db";
import type { RecordService } from "@oculus/service";
import type { FastifyInstance } from "fastify";
import { ASSISTANT_TOOLS } from "./assistant-tools.js";
import { OCULUS_COOKIES } from "./cookies.js";
import { buildServer } from "./server.js";
import { CSRF_HEADER, SITE_HEADER, staffApiRoutes } from "./staff-api.js";
import {
  actorOf,
  objectDraft,
  fullSession,
  makeObject,
  makeWorld,
  ok,
  type World,
} from "./staff-api.fixtures.js";
import { SAME_ORIGIN, TEST_ENV } from "./test-server.fixtures.js";

let w: World;
let app: FastifyInstance;
const tokens: Record<string, string> = {};
let deleted = "";

beforeAll(async () => {
  w = await makeWorld();
  app = await buildServer({
    env: TEST_ENV,
    routes: staffApiRoutes({ db: w.db, service: w.service, log: () => undefined }),
  });
  const make = async (name: string, user: UserId, org: OrganizationId) => {
    tokens[name] = (await fullSession(w.db, user, org)).token;
  };
  await make("manager", w.manager, w.a);
  await make("reader", w.reader, w.a);
  const made = await makeObject(w, w.a, w.a1, "An invented pewter spoon");
  ok(
    await w.service.deleteRecord(
      { organizationId: w.a, actor: actorOf(w.root), siteId: w.a1 },
      made.id as never,
      { expectedVersion: made.version, reason: "Entered twice" },
    ),
  );
  deleted = made.id;
}, 120_000);

afterAll(async () => {
  await app.close();
  await w.db.close();
  await w.testDb.drop();
});

interface Reply {
  records?: { recordId: string; title: string; reason?: string; restoreUntil: string }[];
  days?: number;
  version?: number;
  checked?: boolean;
  droppedLinks?: unknown[];
  error?: string;
  issues?: { code: string }[];
}

async function call(
  method: "GET" | "POST" | "DELETE",
  url: string,
  as: string,
  body?: unknown,
  { csrf = true, ifMatch }: { csrf?: boolean; ifMatch?: number } = {},
) {
  const token = tokens[as] ?? "";
  const res = await app.inject({
    method,
    url,
    headers: {
      origin: SAME_ORIGIN.origin,
      cookie: `${OCULUS_COOKIES.session}=${token}`,
      [SITE_HEADER]: w.a1,
      ...(ifMatch === undefined ? {} : { "if-match": `"v${String(ifMatch)}"` }),
      ...(csrf && method !== "GET" ? { [CSRF_HEADER]: csrfTokenFor(token) ?? "" } : {}),
      ...(body === undefined ? {} : { "content-type": "application/json" }),
    },
    ...(body === undefined ? {} : { payload: JSON.stringify(body) }),
  });
  return { status: res.statusCode, body: res.json<Reply>() };
}

describe("the Deleted list over HTTP (S-556b)", () => {
  it("lists, checks and restores for a site manager; a reader can't", async () => {
    const listed = await call("GET", "/api/deleted-records", "manager");
    expect(listed.status).toBe(200);
    expect(listed.body.days).toBe(30);
    expect(listed.body.records?.map((r) => [r.recordId, r.title, r.reason])).toEqual([
      [deleted, "An invented pewter spoon", "Entered twice"],
    ]);

    expect((await call("GET", "/api/deleted-records", "reader")).body.records).toEqual([]);
    const refused = await call("POST", `/api/deleted-records/${deleted}/restore`, "reader", {});
    expect(refused.body.issues?.map((i) => i.code)).toEqual(["not_deleted"]);

    const noCsrf = await call(
      "POST",
      `/api/deleted-records/${deleted}/restore`,
      "manager",
      {},
      { csrf: false },
    );
    expect(noCsrf.status).toBe(403);
    const extra = await call("POST", `/api/deleted-records/${deleted}/restore`, "manager", {
      publish: true,
    });
    expect(extra.status).toBe(422);

    const checked = await call("POST", `/api/deleted-records/${deleted}/restore`, "manager", {
      check: true,
    });
    expect(checked.status).toBe(200);
    expect(checked.body.checked).toBe(true);
    expect((await call("GET", "/api/deleted-records", "manager")).body.records).toHaveLength(1);

    const restored = await call("POST", `/api/deleted-records/${deleted}/restore`, "manager", {
      reason: "Not a duplicate",
    });
    expect(restored.status).toBe(200);
    expect(restored.body.checked).toBeUndefined();
    expect(restored.body.droppedLinks).toEqual([]);
    expect((await call("GET", "/api/deleted-records", "manager")).body.records).toEqual([]);
  });
});

describe("the connector's Deleted list tools (S-556b)", () => {
  const tool = (name: string) => {
    const found = ASSISTANT_TOOLS.find((t) => t.name === name);
    if (found === undefined) throw new Error(`no tool ${name}`);
    return found;
  };

  it("lists as a read and restores as a change, passing check and reason on", async () => {
    const calls: unknown[][] = [];
    const fake = {
      listDeletedRecords: (...args: unknown[]) => {
        calls.push(["list", ...args.slice(1)]);
        return Promise.resolve({ ok: true, value: { records: [], days: 30, next: null } });
      },
      restoreDeletedRecord: (...args: unknown[]) => {
        calls.push(["restore", ...args.slice(1)]);
        return Promise.resolve({
          ok: true,
          value: { recordId: args[1], version: 3, title: "x", droppedLinks: [], checked: true },
        });
      },
    } as unknown as RecordService;
    const context = { organizationId: w.a, actor: actorOf(w.root) };
    expect(tool("list_deleted_records").kind).toBe("read");
    expect(tool("restore_deleted_record").kind).toBe("change");
    await tool("list_deleted_records").run(fake, context, { limit: 5 });
    await tool("restore_deleted_record").run(fake, context, {
      recordId: deleted,
      check: true,
      reason: "Why not",
    });
    expect(calls).toEqual([
      ["list", { limit: 5 }],
      ["restore", deleted, { reason: "Why not", check: true }],
    ]);
  });
});

describe("deleting a record with its numbers over HTTP (S-717)", () => {
  it("asks for dropNumbers, then deletes it with them; the restore gives them back", async () => {
    const at = { organizationId: w.a, actor: actorOf(w.root), siteId: w.a1 };
    const made = ok(
      await w.service.createRecord(at, objectDraft("An invented pewter jug"), {
        identifiers: {
          current: [{ type: "object_number", value: "S717-1", primary: true }],
          former: [],
        },
      }),
    );
    const id = made.record.id;
    const url = `/api/records/${id}`;
    const plain = await call("DELETE", url, "manager", undefined, { ifMatch: made.version });
    expect(plain.body.issues?.map((i) => i.code)).toEqual(["holds_identifiers"]);
    const bad = await call("DELETE", url, "manager", { dropNumbers: 1 }, { ifMatch: 1 });
    expect(bad.body.issues?.map((i) => i.code)).toEqual(["invalid_option"]);
    const done = await call("DELETE", url, "manager", { dropNumbers: true }, { ifMatch: 1 });
    expect(done.status).toBe(200);
    const restored = await call("POST", `/api/deleted-records/${id}/restore`, "manager", {});
    expect(restored.status).toBe(200);
    const held = await w.db.rows<{ value: string }>(
      sql`SELECT value FROM public.record_identifiers WHERE record_id = ${id}::uuid`,
    );
    expect(held.map((r) => r.value)).toEqual(["S717-1"]);
  });
});
