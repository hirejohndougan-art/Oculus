// What a bulk change costs (S-423, D-410): one ordinary record save over
// HTTP, and 25 records saved by a batch edit of a set, counted in database
// round trips and transactions (deterministic, so a change that makes each
// save dearer fails here) and timed (printed with OCULUS_PROFILE=1, never
// asserted: a shared test machine's timings vary). Every record is invented.
import { randomUUID } from "node:crypto";
import { performance } from "node:perf_hooks";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { csrfTokenFor } from "@oculus/core";
import type { Database, Queryable, Sql } from "@oculus/db";
import { createService } from "@oculus/service";
import type { FastifyInstance } from "fastify";
import { OCULUS_COOKIES } from "./cookies.js";
import { buildServer } from "./server.js";
import { CSRF_HEADER, SITE_HEADER, staffApiRoutes } from "./staff-api.js";
import { fullSession, makeObject, makeWorld, type World } from "./staff-api.fixtures.js";
import { SAME_ORIGIN, TEST_ENV } from "./test-server.fixtures.js";

/** Every query through `db`, with its time, and the transactions opened. */
interface Tally {
  queries: { text: string; ms: number }[];
  transactions: number;
}

function counted(db: Database, tally: Tally): Database {
  const wrap = (q: Queryable): Queryable => ({
    async rows(query: Sql) {
      const t = performance.now();
      try {
        return await q.rows(query);
      } finally {
        tally.queries.push({ text: query.text, ms: performance.now() - t });
      }
    },
    async execute(query: Sql) {
      const t = performance.now();
      try {
        return await q.execute(query);
      } finally {
        tally.queries.push({ text: query.text, ms: performance.now() - t });
      }
    },
  });
  return {
    ...wrap(db),
    transaction: (work) => {
      tally.transactions += 1;
      return db.transaction((tx) => work(wrap(tx)));
    },
    close: () => db.close(),
  };
}

let w: World;
let app: FastifyInstance;
let token = "";
const tally: Tally = { queries: [], transactions: 0 };

beforeAll(async () => {
  w = await makeWorld();
  const db = counted(w.db, tally);
  const service = createService(db, {});
  app = await buildServer({
    env: TEST_ENV,
    routes: staffApiRoutes({ db, service, log: () => undefined }),
  });
  token = (await fullSession(w.db, w.cataloger, w.a)).token;
}, 120_000);

afterAll(async () => {
  await app.close();
  await w.db.close();
  await w.testDb.drop();
});

async function call(method: "GET" | "PUT" | "POST", url: string, body?: unknown, ifMatch?: number) {
  const res = await app.inject({
    method,
    url,
    headers: {
      origin: SAME_ORIGIN.origin,
      cookie: `${OCULUS_COOKIES.session}=${token}`,
      [SITE_HEADER]: w.a1,
      [CSRF_HEADER]: csrfTokenFor(token) ?? "",
      ...(ifMatch === undefined ? {} : { "if-match": `"v${String(ifMatch)}"` }),
      ...(body === undefined ? {} : { "content-type": "application/json" }),
    },
    ...(body === undefined ? {} : { payload: JSON.stringify(body) }),
  });
  return { status: res.statusCode, json: res.json<Record<string, unknown>>() };
}

/** Runs `work` and reports its round trips, transactions and time. */
async function measure(label: string, work: () => Promise<void>) {
  tally.queries.length = 0;
  tally.transactions = 0;
  const t = performance.now();
  await work();
  const ms = performance.now() - t;
  const queries = tally.queries.length;
  const dbMs = tally.queries.reduce((sum, q) => sum + q.ms, 0);
  if (process.env.OCULUS_PROFILE === "1") {
    const byText = new Map<string, { n: number; ms: number }>();
    for (const q of tally.queries) {
      const key = q.text.replace(/\s+/g, " ").trim().slice(0, 110);
      const seen = byText.get(key) ?? { n: 0, ms: 0 };
      byText.set(key, { n: seen.n + 1, ms: seen.ms + q.ms });
    }
    const top = [...byText.entries()].sort((a, b) => b[1].ms - a[1].ms).slice(0, 25);
    const lines = [
      `${label}: ${ms.toFixed(0)} ms, ${String(queries)} round trips (${dbMs.toFixed(0)} ms in the database), ${String(tally.transactions)} transactions`,
      ...top.map(
        ([text, s]) => `  ${String(s.n).padStart(4)} ${s.ms.toFixed(1).padStart(7)} ms  ${text}`,
      ),
    ];
    process.stderr.write(`\n${lines.join("\n")}\n`);
  }
  return { ms, queries, transactions: tally.transactions };
}

describe("what a bulk change costs (S-423)", () => {
  it("one ordinary save, and 25 records saved by one batch edit call", async () => {
    const records: { id: string; version: number }[] = [];
    for (let i = 0; i < 26; i++)
      records.push(await makeObject(w, w.a, w.a1, `Invented jar ${String(i)}`));
    const [first, ...rest] = records;
    if (first === undefined) throw new Error("no record");

    const one = await measure("one ordinary save (read, then PUT)", async () => {
      const read = await call("GET", `/api/records/${first.id}`);
      expect(read.status).toBe(200);
      const record = read.json.record as Record<string, unknown>;
      const fields = { ...(record.fields as Record<string, unknown>), note: "Invented note." };
      const saved = await call(
        "PUT",
        `/api/records/${first.id}`,
        { record: { ...record, fields } },
        first.version,
      );
      expect(saved.status).toBe(200);
    });

    const setId = randomUUID();
    const made = await call("PUT", `/api/sets/${setId}`, {
      name: "Invented jars",
      shared: false,
      contents: { recordIds: rest.map((r) => r.id) },
      expectedVersion: 0,
    });
    expect(made.status).toBe(201);
    const edits = [{ field: "note", op: "set", value: "Invented batch note." }];
    const batch = await measure("25 records by one batch edit call", async () => {
      const applied = await call("POST", `/api/sets/${setId}/batch-edit/apply`, {
        edits,
        records: rest.map((r) => ({ id: r.id, version: r.version })),
      });
      expect(applied.status).toBe(200);
      const results = applied.json.results as { outcome: string }[];
      expect(results.map((r) => r.outcome)).toEqual(rest.map(() => "saved"));
    });
    expect(one.queries).toBeGreaterThan(0);
    // S-423 (D-410): each record read and saved in one transaction (one
    // more for the set), at most 52 round trips a record (1,540 for 25
    // before S-423, 1,212 after). A change that makes a save dearer than
    // that fails here: measure it, and raise this only with a reason.
    expect(batch.transactions).toBe(26);
    expect(batch.queries).toBeLessThanOrEqual(1300);
  }, 120_000);
});
