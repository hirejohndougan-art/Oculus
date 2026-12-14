// The Omeka S import's routes (T-099b, D-528), with an import folder in a
// temporary folder and a stand-in reader (never the Society's Omeka site):
// system managers only; the key taken from the body and never answered
// back; the routes listed as in their module. Every record is invented.
import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { csrfTokenFor, type OrganizationId, type UserId } from "@oculus/core";
import type { FastifyInstance } from "fastify";
import { OCULUS_COOKIES } from "./cookies.js";
import { omekaDirFrom } from "./admin-server.js";
import { omekaImportApiRoutes } from "./omeka-import-api.js";
import type { OmekaReadOptions, OmekaReadResult } from "./omeka-snapshot-read.js";
import { buildServer } from "./server.js";
import { CSRF_HEADER, OMEKA_IMPORT_ROUTES, SITE_HEADER, staffApiRoutes } from "./staff-api.js";
import { fullSession, makeWorld, type World } from "./staff-api.fixtures.js";
import { SAME_ORIGIN, TEST_ENV } from "./test-server.fixtures.js";

let w: World;
let app: FastifyInstance;
let dir: string;
const tokens: Record<string, string> = {};
const reads: OmekaReadOptions[] = [];

/** Records what it was asked and reads nothing. */
function standIn(options: OmekaReadOptions): Promise<OmekaReadResult> {
  reads.push(options);
  return Promise.resolve({ ok: false, code: "unreachable" });
}

beforeAll(async () => {
  w = await makeWorld();
  dir = mkdtempSync(join(tmpdir(), "oculus-t099b-"));
  app = await buildServer({
    env: TEST_ENV,
    routes: staffApiRoutes({
      db: w.db,
      service: w.service,
      log: () => undefined,
      rateLimits: { import: 1000 },
      omekaImport: { dir, read: standIn },
    }),
  });
  const make = async (name: string, user: UserId, org: OrganizationId) => {
    tokens[name] = (await fullSession(w.db, user, org)).token;
  };
  await make("root", w.root, w.a);
  await make("manager", w.manager, w.a);
}, 120_000);

afterAll(async () => {
  await app.close();
  await w.db.close();
  await w.testDb.drop();
  rmSync(dir, { recursive: true, force: true });
});

async function call(method: "GET" | "POST" | "PUT", path: string, as: string, body?: unknown) {
  const token = tokens[as] ?? "";
  const res = await app.inject({
    method,
    url: path,
    headers: {
      origin: SAME_ORIGIN.origin,
      cookie: `${OCULUS_COOKIES.session}=${token}`,
      [SITE_HEADER]: w.a1,
      ...(method === "GET"
        ? {}
        : { "content-type": "application/json", [CSRF_HEADER]: csrfTokenFor(token) ?? "" }),
    },
    ...(body === undefined ? {} : { payload: JSON.stringify(body) }),
  });
  return { status: res.statusCode, text: res.body, json: res.json<Record<string, unknown>>() };
}

describe("Omeka S import routes (T-099b)", () => {
  it("lists the same routes as its module", () => {
    const loaded = omekaImportApiRoutes({
      service: w.service,
      log: () => undefined,
      signedIn: () => () => Promise.resolve(undefined),
      omekaDir: undefined,
    });
    expect(loaded.map((r) => `${r.method} ${r.path}`).sort()).toEqual(
      OMEKA_IMPORT_ROUTES.map((r) => `${r.method} ${r.path}`).sort(),
    );
  });

  it("reads the folder from OCULUS_OMEKA_DIR: an absolute path only", () => {
    expect(omekaDirFrom({ OCULUS_OMEKA_DIR: " /srv/omeka " })).toBe("/srv/omeka");
    expect(omekaDirFrom({ OCULUS_OMEKA_DIR: "omeka" })).toBeUndefined();
    expect(omekaDirFrom({})).toBeUndefined();
  });

  it("is for system managers only", async () => {
    for (const [method, path] of [
      ["GET", "/api/omeka-import"],
      ["GET", "/api/omeka-import/mapping"],
      ["POST", "/api/omeka-import/dry-run"],
      ["GET", "/api/omeka-import/report"],
    ] as const) {
      const r = await call(method, path, "manager", method === "GET" ? undefined : {});
      expect(r.status, path).toBe(403);
    }
    const read = await call("POST", "/api/omeka-import/read", "manager", {
      address: "https://omeka.invalid",
    });
    expect(read.status).toBe(403);
    expect(reads).toHaveLength(0);
  });

  it("starts a read with the key from the body and never answers it back", async () => {
    const status = await call("GET", "/api/omeka-import", "root");
    expect(status.status).toBe(200);
    expect(status.json).toMatchObject({ configured: true, snapshot: null, job: null });
    const extra = await call("POST", "/api/omeka-import/read", "root", {
      address: "https://omeka.invalid",
      key: "x",
    });
    expect(extra.status).toBe(422);
    const started = await call("POST", "/api/omeka-import/read", "root", {
      address: "https://omeka.invalid/omeka",
      keyIdentity: "inventedIdentity",
      keyCredential: "inventedCredential",
    });
    expect(started.status).toBe(202);
    expect(started.text).not.toContain("inventedCredential");
    expect(reads.at(-1)).toMatchObject({
      address: "https://omeka.invalid/omeka",
      keyCredential: "inventedCredential",
    });
    // The stand-in ends at once: the job is over, and says why.
    const after = await call("GET", "/api/omeka-import", "root");
    expect(after.json.job).toMatchObject({ kind: "read", state: "failed", code: "unreachable" });
    expect(after.text).not.toContain("inventedCredential");
    // No snapshot: nothing to map or plan; no import has run.
    const dry = await call("POST", "/api/omeka-import/dry-run", "root", {});
    expect(dry.status).toBe(422);
    expect(dry.text).toContain("no_snapshot");
    expect((await call("GET", "/api/omeka-import/report", "root")).json).toMatchObject({
      error: "invalid",
    });
    expect((await call("POST", "/api/omeka-import/stop", "root", {})).status).toBeGreaterThan(399);
    // No file store here: the import itself can't run.
    const run = await call("POST", "/api/omeka-import/run", "root", {});
    expect(run.status).toBe(503);
  });
});
