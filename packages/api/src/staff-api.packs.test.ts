// Installing widget and section packs over HTTP (T-123b, D-283, D-518),
// against a fresh migrated database of its own: only a system manager with
// a recent sign-in installs; the file is checked whole by core first (a
// refused pack writes nothing); the file's SHA-256 is kept and the install
// is in the change log with the pack's key, name, version and SHA-256, not
// its whole JSON; a new version needs If-Match and the same key. Every
// person, site and pack is invented.
import { createHash, createPrivateKey } from "node:crypto";
import { Readable } from "node:stream";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { csrfTokenFor, type OrganizationId, type UserId } from "@oculus/core";
import { PACK_FORMAT } from "@oculus/core/packs";
import type { FastifyInstance } from "fastify";
import { OCULUS_COOKIES } from "./cookies.js";
import { buildServer } from "./server.js";
import { CSRF_HEADER, serviceErrorLogger, staffApiRoutes, type ApiLogRecord } from "./staff-api.js";
import { sql } from "@oculus/db";
import {
  actorOf,
  fullSession,
  makeWorld,
  ok,
  staleReauth,
  type World,
} from "./staff-api.fixtures.js";
import { SAME_ORIGIN, TEST_ENV } from "./test-server.fixtures.js";
import { AddOnDirectory } from "./directory.js";
import { GitHubReleases, type HttpGet } from "./update-github.js";
import { signManifest } from "./update-package.js";
import { testKey } from "./update.fixtures.js";

let w: World;
let app: FastifyInstance;
const logged: ApiLogRecord[] = [];
const tokens: Record<string, string> = {};
const sessions: Record<string, string> = {};

beforeAll(async () => {
  w = await makeWorld({ onError: serviceErrorLogger((r) => logged.push(r)) });
  app = await buildServer({
    env: TEST_ENV,
    routes: staffApiRoutes({ db: w.db, service: w.service, log: (r) => logged.push(r) }),
  });
  const make = async (name: string, user: UserId, org: OrganizationId) => {
    const s = await fullSession(w.db, user, org);
    tokens[name] = s.token;
    sessions[name] = s.sessionId;
  };
  await make("root", w.root, w.a);
  await make("staleRoot", w.root, w.a);
  await make("manager", w.manager, w.a);
  await make("cataloger", w.cataloger, w.a);
  await staleReauth(w.db, sessions.staleRoot ?? "", 3600);
}, 120_000);

afterAll(async () => {
  await app.close();
  await w.db.close();
  await w.testDb.drop();
});

interface Call {
  as?: string;
  body?: unknown;
  headers?: Record<string, string>;
}

async function call(method: string, url: string, c: Call = {}) {
  const token = c.as === undefined ? undefined : tokens[c.as];
  const headers: Record<string, string> = { origin: SAME_ORIGIN.origin, ...c.headers };
  if (token !== undefined) headers.cookie = `${OCULUS_COOKIES.session}=${token}`;
  if (method !== "GET" && token !== undefined) headers[CSRF_HEADER] = csrfTokenFor(token) ?? "";
  let payload: string | undefined;
  if (c.body !== undefined) {
    payload = JSON.stringify(c.body);
    headers["content-type"] = "application/json";
  }
  const res = await app.inject({
    method: method as "GET",
    url,
    headers,
    ...(payload === undefined ? {} : { payload }),
  });
  let json: unknown;
  try {
    json = JSON.parse(res.body);
  } catch {
    json = undefined;
  }
  return { status: res.statusCode, json: json as Record<string, unknown>, res };
}

function packFile(version = "1.0.0", text = "Visit the reading room", key = "visitor-basics") {
  return JSON.stringify({
    format: PACK_FORMAT,
    formatVersion: 1,
    key,
    name: "Visitor basics",
    version,
    license: "MIT",
    layoutFormat: 1,
    presets: [
      {
        key: "hours",
        name: "Opening hours",
        kind: "section",
        node: {
          id: "hoursec",
          kind: "section",
          children: [
            {
              id: "hourcol",
              kind: "column",
              span: { desktop: 12 },
              children: [
                {
                  id: "hourhead",
                  kind: "widget",
                  widget: "heading",
                  settings: { level: 2, text },
                },
              ],
            },
          ],
        },
      },
    ],
  });
}

const count = async () =>
  (await w.db.rows<{ n: number }>(sql`SELECT count(*)::int AS n FROM public.packs`))[0]?.n;

describe("installing a pack (T-123b)", () => {
  it("is refused to a site manager, a cataloger, a stale sign-in and no session, installing nothing", async () => {
    for (const as of ["manager", "cataloger"]) {
      const r = await call("POST", "/api/packs", { as, body: { file: packFile() } });
      expect(r.status).toBe(403);
      // The role before the body: a bad file tells them nothing either.
      expect((await call("POST", "/api/packs", { as, body: { file: "{" } })).status).toBe(403);
      expect((await call("GET", "/api/packs", { as })).status).toBe(403);
    }
    const stale = await call("POST", "/api/packs", { as: "staleRoot", body: { file: packFile() } });
    expect([stale.status, stale.json]).toEqual([403, { error: "reauthentication_required" }]);
    expect((await call("POST", "/api/packs", { body: { file: packFile() } })).status).toBe(401);
    expect(await count()).toBe(0);
  });

  it("refuses a pack core refuses, whole, writing nothing", async () => {
    const bad = await call("POST", "/api/packs", {
      as: "root",
      body: { file: packFile("1.0.0", "See https://example.org") },
    });
    expect(bad.status).toBe(422);
    expect((bad.json.issues as { code: string }[]).map((i) => i.code)).toEqual(["url_in_pack"]);
    const notText = await call("POST", "/api/packs", { as: "root", body: { file: { a: 1 } } });
    expect(notText.status).toBe(422);
    const extra = await call("POST", "/api/packs", {
      as: "root",
      body: { file: packFile(), more: 1 },
    });
    expect(extra.status).toBeGreaterThanOrEqual(400);
    expect(await count()).toBe(0);
  });

  it("installs a checked pack with its SHA-256, logged by key, name, version and SHA-256", async () => {
    const file = packFile();
    const r = await call("POST", "/api/packs", { as: "root", body: { file } });
    expect(r.status).toBe(201);
    expect(r.res.headers.etag).toBe('"v1"');
    const sha = createHash("sha256").update(file, "utf8").digest("hex");
    expect(r.json.sha256).toBe(sha);
    expect((r.json.pack as { key: string }).key).toBe("visitor-basics");
    const listed = await call("GET", "/api/packs", { as: "root" });
    expect(listed.status).toBe(200);
    expect(listed.json.packs as { sha256: string; revision: number }[]).toMatchObject([
      { sha256: sha, revision: 1 },
    ]);
    const log = await w.db.rows<{ actor: string; after: Record<string, unknown> }>(sql`
      SELECT actor, after FROM public.definition_events
      WHERE subject = 'pack' AND subject_key = 'visitor-basics'`);
    expect(log).toHaveLength(1);
    expect(log[0]?.actor).toBe(`user:${w.root}`);
    expect(log[0]?.after).toMatchObject({
      key: "visitor-basics",
      name: "Visitor basics",
      version: "1.0.0",
      sha256: sha,
      revision: 1,
    });
    expect(log[0]?.after).not.toHaveProperty("pack");
    // The same key again as new is a conflict.
    const again = await call("POST", "/api/packs", { as: "root", body: { file } });
    expect(again.status).toBe(412);
  });

  it("installs a new version with If-Match and the same key only", async () => {
    const v2 = packFile("1.1.0", "Plan your visit");
    expect(
      (await call("PUT", "/api/packs/visitor-basics", { as: "root", body: { file: v2 } })).status,
    ).toBe(428);
    const other = await call("PUT", "/api/packs/visitor-basics", {
      as: "root",
      body: { file: packFile("1.1.0", "Hours", "another-pack") },
      headers: { "if-match": '"v1"' },
    });
    expect([other.status, (other.json.issues as { code: string }[])[0]?.code]).toEqual([
      422,
      "key_mismatch",
    ]);
    const missing = await call("PUT", "/api/packs/no-such-pack", {
      as: "root",
      body: { file: packFile("1.1.0", "Hours", "no-such-pack") },
      headers: { "if-match": '"v1"' },
    });
    expect(missing.status).toBe(404);
    const ok = await call("PUT", "/api/packs/visitor-basics", {
      as: "root",
      body: { file: v2 },
      headers: { "if-match": '"v1"' },
    });
    expect([ok.status, ok.res.headers.etag]).toEqual([200, '"v2"']);
    const stale = await call("PUT", "/api/packs/visitor-basics", {
      as: "root",
      body: { file: v2 },
      headers: { "if-match": '"v1"' },
    });
    expect(stale.status).toBe(412);
    const rows = await w.db.rows<{ version: string; revision: number }>(
      sql`SELECT version, revision FROM public.packs`,
    );
    expect(rows).toEqual([{ version: "1.1.0", revision: 2 }]);
  });
});

describe("installing from the directory (T-123c)", () => {
  let withDir: FastifyInstance;
  const key = testKey();
  const file = Buffer.from(packFile("2.0.0", "Welcome to the reading room"));
  const index = Buffer.from(
    JSON.stringify({
      format: "oculus-directory",
      formatVersion: 1,
      entries: [
        {
          kind: "pack",
          key: "visitor-basics",
          name: "Visitor basics",
          version: "2.0.0",
          file: "packs/visitor-basics.json",
          sha256: createHash("sha256").update(file).digest("hex"),
          bytes: file.length,
        },
      ],
    }),
  );
  const served: Record<string, Buffer> = {
    "index.json": index,
    "index.sig": signManifest(index, createPrivateKey(key.pem)),
    "packs/visitor-basics.json": file,
  };
  const get: HttpGet = (url) => {
    const name = url.pathname.split("/contents/directory/")[1] ?? "";
    const body = served[name];
    return Promise.resolve({
      status: body === undefined ? 404 : 200,
      header: () => undefined,
      body: Readable.from([body ?? Buffer.alloc(0)]),
      close: () => undefined,
    });
  };

  beforeAll(async () => {
    withDir = await buildServer({
      env: TEST_ENV,
      routes: staffApiRoutes({
        db: w.db,
        service: w.service,
        log: (r) => logged.push(r),
        directory: new AddOnDirectory({
          source: new GitHubReleases({ owner: "invented-org", repo: "oculus", get }),
          keys: key.trusted,
        }),
      }),
    });
  });
  afterAll(async () => {
    await withDir.close();
  });

  async function dirCall(method: string, url: string, as: string, body?: unknown) {
    const token = tokens[as] ?? "";
    const res = await withDir.inject({
      method: method as "GET",
      url,
      headers: {
        origin: SAME_ORIGIN.origin,
        cookie: `${OCULUS_COOKIES.session}=${token}`,
        ...(method === "GET" ? {} : { [CSRF_HEADER]: csrfTokenFor(token) ?? "" }),
        ...(body === undefined ? {} : { "content-type": "application/json" }),
      },
      ...(body === undefined ? {} : { payload: JSON.stringify(body) }),
    });
    return { status: res.statusCode, json: JSON.parse(res.body) as Record<string, unknown> };
  }

  it("answers 503 on a server without a directory, and 403 to anyone but a system manager", async () => {
    expect((await call("GET", "/api/directory", { as: "root" })).status).toBe(503);
    expect((await dirCall("GET", "/api/directory", "manager")).status).toBe(403);
    const install = await dirCall("POST", "/api/directory/install", "manager", {
      kind: "pack",
      key: "visitor-basics",
    });
    expect(install.status).toBe(403);
    const stale = await dirCall("POST", "/api/directory/install", "staleRoot", {
      kind: "pack",
      key: "visitor-basics",
    });
    expect(stale.status).toBe(403);
  });

  it("lists the signed entries with what is installed, and installs the next version through the full check", async () => {
    const listed = await dirCall("GET", "/api/directory", "root");
    expect(listed.status).toBe(200);
    expect(listed.json.entries).toMatchObject([
      { kind: "pack", key: "visitor-basics", version: "2.0.0", installed: "1.1.0" },
    ]);
    const missing = await dirCall("POST", "/api/directory/install", "root", {
      kind: "pack",
      key: "not-listed",
    });
    expect(missing.status).toBe(404);
    const ok = await dirCall("POST", "/api/directory/install", "root", {
      kind: "pack",
      key: "visitor-basics",
    });
    expect(ok.status).toBe(201);
    expect(ok.json.revision).toBe(3);
    const rows = await w.db.rows<{ version: string; sha256: string }>(
      sql`SELECT version, sha256 FROM public.packs WHERE key = 'visitor-basics'`,
    );
    expect(rows).toEqual([
      { version: "2.0.0", sha256: createHash("sha256").update(file).digest("hex") },
    ]);
  });
});

describe("removing a pack (S-519)", () => {
  const at = "/api/packs/visitor-basics";
  const revision = async () =>
    (await w.db.rows<{ revision: number }>(sql`SELECT revision FROM public.packs`))[0]?.revision;
  const tag = (n: number) => ({ "if-match": `"v${String(n)}"` });

  it("is a system manager's with a recent sign-in, from the revision read", async () => {
    const now = (await revision()) ?? 0;
    expect(now).toBeGreaterThan(1);
    for (const as of ["manager", "cataloger"]) {
      expect((await call("DELETE", at, { as, headers: tag(now) })).status).toBe(403);
    }
    const stale = await call("DELETE", at, { as: "staleRoot", headers: tag(now) });
    expect([stale.status, stale.json]).toEqual([403, { error: "reauthentication_required" }]);
    expect((await call("DELETE", at, { as: "root" })).status).toBe(428);
    expect((await call("DELETE", at, { as: "root", headers: tag(now - 1) })).status).toBe(412);
    const none = await call("DELETE", "/api/packs/no-such-pack", { as: "root", headers: tag(1) });
    expect(none.status).toBe(404);
    expect(await count()).toBe(1);
  });

  it("leaves every page as it is, is logged with who and what, and the pack can come back", async () => {
    // A page holding a copy of the preset.
    const as = { organizationId: w.a, actor: actorOf(w.root) };
    const preset = (JSON.parse(packFile()) as { presets: { node: unknown }[] }).presets[0]?.node;
    ok(
      await w.service.saveSitePagesDraft(
        as,
        w.a1,
        {
          pages: [
            {
              id: "6a2f4c1e-3b5d-4e7f-8a9b-0c1d2e3f4a5b",
              title: "Visit",
              address: "/visit",
              blocks: [],
              layout: { sections: [preset] },
            },
          ],
        },
        { expectedVersion: 0 },
      ),
    );
    const page = async () =>
      JSON.stringify(ok(await w.service.readSiteDesignDraft(as, w.a1)).pages);
    const before = await page();
    expect(before).toContain("Visit the reading room");

    const now = (await revision()) ?? 0;
    const gone = await call("DELETE", at, { as: "root", headers: tag(now) });
    expect([gone.status, gone.json]).toEqual([200, { removed: true }]);
    expect((await call("GET", "/api/packs", { as: "root" })).json).toEqual({ packs: [] });
    expect(await page()).toBe(before);

    const [event] = await w.db.rows<{ actor: string; before: unknown; after: unknown }>(sql`
      SELECT actor, before, after FROM public.definition_events
      WHERE subject = 'pack' AND action = 'deleted'`);
    expect(event).toMatchObject({
      actor: `user:${w.root}`,
      before: { key: "visitor-basics", name: "Visitor basics", version: "2.0.0", revision: now },
      after: {},
    });
    expect(event?.before).not.toHaveProperty("pack");
    const line = ok(await w.service.auditTrail(as, { limit: 5 })).entries.find(
      (e) => e.type === "definition" && e.action === "deleted",
    );
    expect(line).toMatchObject({ subject: "pack", name: "Visitor basics", changes: [] });
    // Nothing but a pack can be logged as deleted.
    await expect(
      w.db.execute(sql`
        INSERT INTO public.definition_events (subject, subject_key, action, before, after)
        VALUES ('theme', 'reading-room', 'deleted', '{}'::jsonb, '{}'::jsonb)`),
    ).rejects.toMatchObject({ code: "23514" });

    const back = await call("POST", "/api/packs", { as: "root", body: { file: packFile() } });
    expect([back.status, back.json.revision]).toEqual([201, 1]);
  });
});

describe("the packs a site offers (S-520)", () => {
  const at = () => `/api/sites/${w.a1}/packs`;
  type Listed = { key: string; offered: boolean; count: number; presets: { key: string }[] }[];
  const listed = async (as = "manager", url = at()) =>
    (await call("GET", url, { as })).json.packs as Listed;
  const offer = (offered: unknown, as = "manager", url = at()) =>
    call("PUT", url, { as, body: { offered } });

  it("are chosen by the site's own managers, from the installed ones, none at first", async () => {
    expect(await listed()).toMatchObject([
      { key: "visitor-basics", name: "Visitor basics", offered: false, count: 1, presets: [] },
    ]);
    for (const as of ["cataloger", undefined]) {
      const r = await call("GET", at(), as === undefined ? {} : { as });
      expect(r.status).toBe(as === undefined ? 401 : 404);
    }
    expect((await offer(["visitor-basics"], "cataloger")).status).toBe(404);
    // A site they don't manage.
    expect((await offer(["visitor-basics"], "manager", `/api/sites/${w.a2}/packs`)).status).toBe(
      404,
    );
    for (const bad of [["no-such-pack"], "visitor-basics", [1], null]) {
      expect((await offer(bad)).status).toBe(422);
    }
    expect((await listed())[0]?.offered).toBe(false);
  });

  it("come with their presets, on that site alone", async () => {
    const saved = await offer(["visitor-basics", "visitor-basics"]);
    expect(saved.status).toBe(200);
    const [pack] = await listed();
    expect(pack?.offered).toBe(true);
    expect(pack?.presets).toMatchObject([
      { key: "hours", name: "Opening hours", kind: "section", node: { kind: "section" } },
    ]);
    const other = await listed("root", `/api/sites/${w.a2}/packs`);
    expect(other).toMatchObject([{ offered: false, presets: [] }]);
    // Unticked, it is offered no more.
    await offer([]);
    expect(await listed()).toMatchObject([{ offered: false, presets: [] }]);
  });

  it("stop being offered when the pack is removed, and stay so if it comes back", async () => {
    await offer(["visitor-basics"]);
    const gone = await call("DELETE", "/api/packs/visitor-basics", {
      as: "root",
      headers: { "if-match": '"v1"' },
    });
    expect(gone.status).toBe(200);
    expect(await listed()).toEqual([]);
    await call("POST", "/api/packs", { as: "root", body: { file: packFile() } });
    expect(await listed()).toMatchObject([{ key: "visitor-basics", offered: false }]);
  });
});
