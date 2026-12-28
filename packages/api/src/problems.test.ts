// Problems Oculus finds in itself (T-107d, D-212): only code names and code
// locations are kept, never messages or values; the recorder batches and
// counts; system managers alone read and change them; the admin's own
// error reports are cut to fixed shapes; a bug report is a link with only
// the problem's facts. Every person here is invented.
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { csrfTokenFor, type OrganizationId, type UserId } from "@oculus/core";
import { recordProblem, sql } from "@oculus/db";
import type { FastifyInstance } from "fastify";
import { OCULUS_COOKIES } from "./cookies.js";
import {
  bugReportLink,
  createProblemRecorder,
  framesOf,
  ISSUES_URL,
  jobProblemLogger,
} from "./problems.js";
import { screenOf } from "./problems-api.js";
import { buildServer } from "./server.js";
import { CSRF_HEADER, staffApiRoutes } from "./staff-api.js";
import { fullSession, makeWorld, type World } from "./staff-api.fixtures.js";
import { SAME_ORIGIN, TEST_ENV } from "./test-server.fixtures.js";

let w: World;
let app: FastifyInstance;
const tokens: Record<string, string> = {};
let recorder: ReturnType<typeof createProblemRecorder>;
let hostChecks = 0;

beforeAll(async () => {
  w = await makeWorld();
  recorder = createProblemRecorder({ db: w.db, version: "1.2.3", flushMs: 60_000 });
  app = await buildServer({
    env: TEST_ENV,
    routes: staffApiRoutes({
      db: w.db,
      service: w.service,
      log: () => undefined,
      problems: {
        recorder,
        checks: () =>
          Promise.resolve([
            { check: "database role", ok: false, detail: "Wrong role." },
            // Accepted (warn and keep running): shown, never put on the list.
            { check: "virus scanning", ok: false, detail: "No scanner.", accepted: true },
            { check: "files folder", ok: true, detail: "Set." },
          ]),
        // T-111c, T-111d: the health screen's host check and saved results, made up here.
        hostCheck: () => {
          hostChecks += 1;
          return Promise.resolve([]);
        },
        savedHostChecks: () =>
          Promise.resolve([
            {
              feature: "email",
              label: "Email",
              status: "warning" as const,
              using: "SMTP",
              detail: "Sign-in refused.",
              fix: "Check the settings.",
              checkedAt: "2026-12-03T18:00:00.000Z",
              version: "1.4.0",
            },
          ]),
      },
    }),
  });
  const make = async (name: string, user: UserId, org: OrganizationId) => {
    tokens[name] = (await fullSession(w.db, user, org)).token;
  };
  await make("root", w.root, w.a);
  await make("manager", w.manager, w.a);
  await make("cataloger", w.cataloger, w.a);
}, 120_000);

afterAll(async () => {
  await recorder.stop();
  await app.close();
  await w.db.close();
  await w.testDb.drop();
});

async function call(
  method: "GET" | "PUT" | "POST",
  url: string,
  as: string,
  body?: unknown,
  headers: Record<string, string> = {},
) {
  const token = tokens[as] ?? "";
  const res = await app.inject({
    method,
    url,
    headers: {
      origin: SAME_ORIGIN.origin,
      cookie: `${OCULUS_COOKIES.session}=${token}`,
      ...(method === "GET" ? {} : { [CSRF_HEADER]: csrfTokenFor(token) ?? "" }),
      ...(body === undefined ? {} : { "content-type": "application/json" }),
      ...headers,
    },
    ...(body === undefined ? {} : { payload: JSON.stringify(body) }),
  });
  return {
    status: res.statusCode,
    json: res.body === "" ? {} : res.json<Record<string, unknown>>(),
    etag: res.headers.etag,
  };
}

describe("what is kept of an error", () => {
  it("keeps only code locations inside Oculus", () => {
    const stack = [
      "TypeError: Cannot read properties of undefined (reading 'Invented Donor Name')",
      "    at saveThing (/srv/oculus/packages/service/src/files.ts:120:7)",
      "    at /srv/oculus/node_modules/pg/lib/client.js:500:3",
      "    at http://admin.example.org/assets/index-3f2a.js:1:4521",
      "    at evil (/srv/oculus/packages/../../etc/passwd.ts:1:1)",
    ].join("\n");
    expect(framesOf(stack)).toEqual([
      "packages/service/src/files.ts:120:7",
      "assets/index-3f2a.js:1:4521",
    ]);
  });

  it("replaces IDs in an admin screen's path", () => {
    expect(screenOf("/records/0b1c2d3e-4f50-4617-8899-aabbccddeeff/history/12?x=secret")).toBe(
      "/records/:id/history/:n",
    );
  });

  it("refuses a report whose parts don't fit, and drops parts that don't", async () => {
    expect(
      await recordProblem(w.db, {
        source: "server",
        place: "a message with 'quotes' and a value=42!",
      }),
    ).toBe(false);
    expect(
      await recordProblem(w.db, {
        source: "server",
        place: "createRecord",
        errorName: "Error: the donor Invented Quarrington",
        errorCode: "23505",
        frames: ["packages/db/src/x.ts:1", "not a frame with Invented Quarrington"],
      }),
    ).toBe(true);
    const rows = await w.db.rows<Record<string, unknown>>(sql`
      SELECT * FROM public.system_problems WHERE place = 'createRecord'`);
    expect(JSON.stringify(rows)).not.toContain("Quarrington");
    expect(rows[0]).toMatchObject({
      error_name: null,
      error_code: "23505",
      frames: ["packages/db/src/x.ts:1"],
    });
  });

  it("counts the same problem again, and opens a fixed one again", async () => {
    await w.db.execute(
      sql`UPDATE public.system_problems SET state = 'fixed' WHERE place = 'createRecord'`,
    );
    await recordProblem(
      w.db,
      {
        source: "server",
        place: "createRecord",
        errorCode: "23505",
        frames: ["packages/db/src/x.ts:1"],
      },
      3,
    );
    const [row] = await w.db.rows<{ occurrences: string; state: string }>(sql`
      SELECT occurrences::text, state FROM public.system_problems WHERE place = 'createRecord'`);
    expect(row).toEqual({ occurrences: "4", state: "open" });
  });

  it("batches reports in memory and writes each kind once per flush", async () => {
    for (let i = 0; i < 50; i++)
      recorder.report({ source: "job", place: "cleanup", errorName: "TimeLimitError" });
    await recorder.flush();
    const [row] = await w.db.rows<{ occurrences: string; oculus_version: string }>(sql`
      SELECT occurrences::text, oculus_version FROM public.system_problems WHERE place = 'cleanup'`);
    expect(row).toEqual({ occurrences: "50", oculus_version: "1.2.3" });
  });

  it("writes what came in while it was writing, before it stops (S-1554)", async () => {
    let go = (): void => undefined;
    const held = createProblemRecorder({
      db: w.db,
      flushMs: 60_000,
      version: () =>
        new Promise((resolve) => {
          go = () => {
            resolve("1.2.3");
          };
        }),
    });
    held.report({ source: "job", place: "inventedFirst", errorName: "TimeLimitError" });
    const writing = held.flush();
    held.report({ source: "job", place: "inventedSecond", errorName: "TimeLimitError" });
    const stopped = held.stop();
    go();
    await Promise.all([writing, stopped]);
    const rows = await w.db.rows<{ place: string }>(sql`
      SELECT place FROM public.system_problems WHERE place LIKE 'invented%' ORDER BY place`);
    expect(rows.map((r) => r.place)).toEqual(["inventedFirst", "inventedSecond"]);
  });
});

describe("problems over HTTP", () => {
  it("are system managers' only", async () => {
    for (const who of ["manager", "cataloger"]) {
      expect((await call("GET", "/api/system/problems", who)).status).toBe(403);
    }
    const list = await call("GET", "/api/system/problems", "root");
    expect(list.status).toBe(200);
    expect((list.json.problems as unknown[]).length).toBeGreaterThan(0);
  });

  it("take the admin's own error reports from anyone, cut to fixed shapes", async () => {
    const r = await call("POST", "/api/problems/report", "cataloger", {
      kind: "js_error",
      place: "/records/0b1c2d3e-4f50-4617-8899-aabbccddeeff",
      name: "TypeError",
      frames: ["at x (https://admin.example.org/assets/index-9.js:1:200)", "Invented Donor secret"],
    });
    expect(r.status).toBe(204);
    const junk = await call("POST", "/api/problems/report", "cataloger", {
      kind: "rm -rf",
      place: "/x",
    });
    expect(junk.status).toBe(204);
    await recorder.flush();
    const rows = await w.db.rows<{ place: string; frames: string[] }>(sql`
      SELECT place, frames FROM public.system_problems WHERE source = 'admin'`);
    expect(rows).toEqual([{ place: "js_error /records/:id", frames: ["assets/index-9.js:1:200"] }]);
  });

  it("read one with its bug report link, and change its state by version", async () => {
    const [row] = await w.db.rows<{ id: string }>(sql`
      SELECT id::text FROM public.system_problems WHERE place = 'createRecord'`);
    const read = await call("GET", `/api/system/problems/${row?.id ?? ""}`, "root");
    expect(read.status).toBe(200);
    const report = read.json.report as { url: string; body: string };
    expect(report.url.startsWith(`${ISSUES_URL}?`)).toBe(true);
    expect(report.body).toContain("packages/db/src/x.ts:1");
    const changed = await call(
      "PUT",
      `/api/system/problems/${row?.id ?? ""}`,
      "root",
      { state: "diagnosed", note: "A duplicate number." },
      { "if-match": read.etag ?? "" },
    );
    expect(changed.status).toBe(200);
    const stale = await call(
      "PUT",
      `/api/system/problems/${row?.id ?? ""}`,
      "root",
      { state: "fixed" },
      { "if-match": read.etag ?? "" },
    );
    expect(stale.status).toBe(412);
    expect(
      (await call("GET", "/api/system/problems/0b1c2d3e-4f50-4617-8899-aabbccddeeff", "root"))
        .status,
    ).toBe(404);
  });

  it("runs the checks for system managers and records the failing ones", async () => {
    expect((await call("POST", "/api/system/problems/checks", "manager")).status).toBe(403);
    const r = await call("POST", "/api/system/problems/checks", "root");
    expect(r.status).toBe(200);
    const rows = await w.db.rows<{ place: string; error_name: string }>(sql`
      SELECT place, error_name FROM public.system_problems WHERE source = 'check'`);
    expect(rows.map((x) => [x.place, x.error_name])).toEqual([["database role", "failed"]]);
  });
});

describe("the health screen (T-111c)", () => {
  it("runs the host check and shows the saved results, for system managers only", async () => {
    for (const method of ["GET", "POST"] as const) {
      expect((await call(method, "/api/system/health", "manager")).status).toBe(403);
      expect((await call(method, "/api/system/health", "cataloger")).status).toBe(403);
    }
    expect(hostChecks).toBe(0);
    const r = await call("POST", "/api/system/health", "root");
    expect(r.status).toBe(200);
    expect(hostChecks).toBe(1);
    const read = await call("GET", "/api/system/health", "root");
    expect(read.json).toEqual(r.json);
    expect(hostChecks).toBe(1);
    const body = read.json as unknown as { checks: { feature: string; status: string }[] };
    expect(body.checks.map((p) => [p.feature, p.status])).toEqual([["email", "warning"]]);
  });
});

describe("background jobs (S-145)", () => {
  it("logs as before and reports a job's failure by its name, class and code only", () => {
    const logged: unknown[] = [];
    const reported: unknown[] = [];
    const jobLog = jobProblemLogger((r) => logged.push(r), { report: (r) => reported.push(r) });
    jobLog({ event: "cleanup", code: "3" });
    jobLog({
      event: "service_error",
      operation: "sweepFiles",
      name: "TimeLimitError",
      code: "57014",
    });
    jobLog({ event: "mail_failed", operation: "an operation with spaces!" });
    expect(logged).toHaveLength(3);
    expect(reported).toEqual([
      { source: "job", place: "sweepFiles", errorName: "TimeLimitError", errorCode: "57014" },
      { source: "job", place: "mail_failed" },
    ]);
  });
});

describe("the recorder's version", () => {
  it("is found once, when not given, and stamped on what it writes", async () => {
    let asked = 0;
    const found = createProblemRecorder({
      db: w.db,
      flushMs: 60_000,
      version: () => {
        asked += 1;
        return Promise.resolve("2.0.1");
      },
    });
    found.report({ source: "job", place: "versionFound" });
    found.report({ source: "job", place: "versionFound2" });
    await found.stop();
    expect(asked).toBe(1);
    const rows = await w.db.rows<{ oculus_version: string | null }>(sql`
      SELECT oculus_version FROM public.system_problems WHERE place LIKE 'versionFound%'`);
    expect(rows.map((r) => r.oculus_version)).toEqual(["2.0.1", "2.0.1"]);
  });

  it("still records when finding it fails", async () => {
    const broken = createProblemRecorder({
      db: w.db,
      flushMs: 60_000,
      version: () => Promise.reject(new Error("no package.json")),
    });
    broken.report({ source: "job", place: "versionMissing" });
    await broken.stop();
    const rows = await w.db.rows<{ oculus_version: string | null }>(sql`
      SELECT oculus_version FROM public.system_problems WHERE place = 'versionMissing'`);
    expect(rows).toEqual([{ oculus_version: null }]);
  });
});

describe("bugReportLink", () => {
  it("names a failed check's result and points to the Health screen", () => {
    const link = bugReportLink({
      id: "y",
      source: "check",
      place: "host: backups",
      errorName: "warning",
      errorCode: "backups",
      frames: [],
      oculusVersion: "1.0.0",
      occurrences: 1,
      firstSeen: "2026-12-01T00:00:00.000Z",
      lastSeen: "2026-12-01T00:00:00.000Z",
      state: "open",
      note: null,
      changedBy: null,
      changedAt: null,
      version: 1,
    });
    expect(link.title).toBe("Problem: host: backups (warning)");
    expect(link.body).toContain("- Error: warning (backups)");
    expect(link.body).toContain("System settings › Health");
  });

  it("holds only the problem's facts", () => {
    const link = bugReportLink({
      id: "x",
      source: "server",
      place: "publish",
      errorName: "TimeLimitError",
      errorCode: "57014",
      frames: ["packages/service/src/service.ts:10"],
      oculusVersion: "1.0.0",
      occurrences: 2,
      firstSeen: "2026-12-01T00:00:00.000Z",
      lastSeen: "2026-12-01T01:00:00.000Z",
      state: "open",
      note: "Invented private note about a donor",
      changedBy: null,
      changedAt: null,
      version: 1,
    });
    expect(link.body).not.toContain("Invented private note");
    expect(link.title).toBe("Problem: publish (TimeLimitError)");
  });
});
