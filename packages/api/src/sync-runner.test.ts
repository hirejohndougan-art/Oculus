// Running a sync between two installs (T-162c3, D-488). Two organizations
// of one test database stand for two installs: "here" (A) runs the link,
// "there" (B) answers through its own sync routes, reached through a
// transport that hands each request to B's staff server (no network). The
// run copies A's set to B, a change on B back to A (the change log naming
// the other install), settles what is the same, holds a change on both as a
// conflict for a person without overwriting either; and never runs to a
// host the settings don't list, with a revoked key here, or with a key the
// other install refuses. Everything is invented.
import { existsSync, mkdirSync, mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { newRecordId, type OrganizationId, type RecordId, type SiteId } from "@oculus/core";
import { loadSecretKeyring, sql, type SecretKeyring } from "@oculus/db";
import { finishSyncRun, listSyncConflicts, readSyncLink, sealSecret } from "@oculus/db/on-demand";
import type { FastifyInstance } from "fastify";
import {
  FAKE_TEST_SECRET_KEY,
  FAKE_TEST_SECRET_KEY_2,
} from "../../db/src/second-factor.fixtures.js";
import { OCULUS_COOKIES } from "./cookies.js";
import { buildServer } from "./server.js";
import { CSRF_HEADER, staffApiRoutes } from "./staff-api.js";
import {
  actorOf,
  fullSession,
  makeObject,
  makeWorld,
  ok,
  type World,
} from "./staff-api.fixtures.js";
import { csrfTokenFor } from "@oculus/core";
import { runDueSync } from "./sync-runner.js";
import { syncHostAllowed, syncHostsAllowed, type SyncTransport } from "./sync-transport.js";
import { TEST_ENV } from "./test-server.fixtures.js";

const THERE = "https://there.example.org/oculus";
const ENV = { OCULUS_SYNC_HOSTS: "there.example.org" };

let w: World;
let staff: FastifyInstance;
let keyring: SecretKeyring;
let here: string[] = [];
let setHere = "";
let keyHere = "";
let secretThere = "";
let keyThereId = "";
let seed = "";
/** What the transport was asked, method and path. */
const asked: string[] = [];
/** What the staff server logged. */
const logged: unknown[] = [];

const at = (org: OrganizationId, siteId: SiteId) => ({
  organizationId: org,
  actor: actorOf(w.root),
  siteId,
});

/** Hands a request for the other install to B's staff server. */
const transport: SyncTransport = async (method, url, headers, body) => {
  expect(url.host).toBe("there.example.org");
  expect(url.pathname.startsWith("/oculus/api/sync/")).toBe(true);
  asked.push(`${method} ${url.pathname.slice("/oculus".length)}`);
  const res = await staff.inject({
    method,
    url: `${url.pathname.slice("/oculus".length)}${url.search}`,
    headers: { ...headers, ...(body === undefined ? {} : { "content-type": "application/json" }) },
    ...(body === undefined ? {} : { payload: JSON.stringify(body) }),
  });
  let json: unknown;
  try {
    json = res.body === "" ? undefined : JSON.parse(res.body);
  } catch {
    json = undefined;
  }
  return { status: res.statusCode, json };
};

const deps = (over: Partial<Parameters<typeof runDueSync>[0]> = {}) => ({
  db: w.db,
  service: w.service,
  keyring,
  env: ENV,
  transport,
  ...over,
});

async function due(linkId: string): Promise<void> {
  await w.db.execute(sql`
    UPDATE public.sync_links SET next_run_at = clock_timestamp() - interval '1 second'
    WHERE id = ${linkId}::uuid`);
}

async function makeLink(name: string, extra: Record<string, unknown> = {}): Promise<string> {
  const link = ok(
    await w.service.makeSyncLink(
      at(w.a, w.a1),
      {
        name,
        url: THERE,
        remoteKey: secretThere,
        syncKeyId: keyHere,
        direction: "both",
        everyMinutes: 60,
        confirm: true,
        ...extra,
      },
      (secret, bound) => sealSecret(keyring, Buffer.from(secret, "utf8"), bound),
    ),
  );
  return link.id;
}

async function titleIn(org: OrganizationId, id: string): Promise<string | undefined> {
  const [row] = await w.db.rows<{ title: string }>(sql`
    SELECT title FROM public.records WHERE organization_id = ${org}::uuid AND id = ${id}::uuid`);
  return row?.title;
}

async function retitle(org: OrganizationId, site: SiteId, id: string, title: string) {
  const now = ok(await w.service.readRecord(at(org, site), id as RecordId));
  ok(
    await w.service.updateRecord(
      at(org, site),
      id as RecordId,
      { ...now.record, title },
      { expectedVersion: now.version },
    ),
  );
}

beforeAll(async () => {
  w = await makeWorld();
  keyring = loadSecretKeyring({ OCULUS_SECRET_KEY: FAKE_TEST_SECRET_KEY });
  staff = await buildServer({
    env: TEST_ENV,
    routes: staffApiRoutes({
      db: w.db,
      service: w.service,
      log: (record) => logged.push(record),
      syncLinks: { keyring, env: ENV },
    }),
  });
  here = [
    (await makeObject(w, w.a, w.a1, "An invented ferry bell")).id,
    (await makeObject(w, w.a, w.a1, "An invented ferry lamp")).id,
  ];
  setHere = newRecordId();
  ok(
    await w.service.saveRecordSet(at(w.a, w.a1), setHere, {
      name: "Invented shared set",
      shared: false,
      contents: { recordIds: here },
      expectedVersion: 0,
    }),
  );
  keyHere = ok(
    await w.service.makeSyncKey(at(w.a, w.a1), {
      name: "Invented library's link",
      setId: setHere,
      confirm: true,
    }),
  ).key.id;
  seed = (await makeObject(w, w.b, w.b1, "An invented library seed")).id;
  const setThere = newRecordId();
  ok(
    await w.service.saveRecordSet(at(w.b, w.b1), setThere, {
      name: "Invented partner set",
      shared: false,
      // A record there already, so a new one knows its site (D-365).
      contents: { recordIds: [seed] },
      expectedVersion: 0,
    }),
  );
  const there = ok(
    await w.service.makeSyncKey(at(w.b, w.b1), {
      name: "Invented archive",
      setId: setThere,
      confirm: true,
    }),
  );
  secretThere = there.secret;
  keyThereId = there.key.id;
}, 120_000);

afterAll(async () => {
  await staff.close();
  await w.db.close();
  await w.testDb.drop();
});

describe("the hosts a run may reach", () => {
  it("only https to a listed host and port", () => {
    const allowed = syncHostsAllowed({
      OCULUS_SYNC_HOSTS: " There.example.org , b.example:8443,bad host",
    });
    expect(allowed).toEqual(["there.example.org", "b.example:8443"]);
    expect(syncHostAllowed(new URL("https://there.example.org/x"), allowed)).toBe(true);
    expect(syncHostAllowed(new URL("https://there.example.org:444/x"), allowed)).toBe(false);
    expect(syncHostAllowed(new URL("http://there.example.org/x"), allowed)).toBe(false);
    expect(syncHostAllowed(new URL("https://u:p@there.example.org/x"), allowed)).toBe(false);
    expect(syncHostAllowed(new URL("https://b.example:8443/"), allowed)).toBe(true);
    expect(syncHostAllowed(new URL("https://other.example.org/"), allowed)).toBe(false);
    expect(syncHostsAllowed({})).toEqual([]);
  });
});

describe("running a sync (T-162c3)", () => {
  let linkId = "";

  it("copies the set both ways, then has nothing to do", async () => {
    linkId = await makeLink("Invented library");
    // The saved public pages go with what it changes: no request did (S-1004's second check).
    const web = mkdtempSync(join(tmpdir(), "oculus-sync-web-"));
    mkdirSync(join(web, "oculus-cache", "archives", "card", "page"), { recursive: true });
    const run = await runDueSync(deps({ env: { ...ENV, OCULUS_WEB_DIR: web } }));
    expect(existsSync(join(web, "oculus-cache", "archives", "card"))).toBe(false);
    rmSync(web, { recursive: true, force: true });
    expect(run?.linkId).toBe(linkId);
    expect(run?.report).toMatchObject({ pushed: 2, pulled: 1, conflicts: 0, failed: 0 });
    for (const id of here) expect(await titleIn(w.b, id)).toBe(await titleIn(w.a, id));
    expect(await titleIn(w.a, seed)).toBe("An invented library seed");
    const link = await readSyncLink(w.db, w.a, linkId);
    expect(link?.lastOutcome).toBe("done");
    expect(Date.parse(link?.nextRunAt ?? "")).toBeGreaterThan(Date.now() + 50 * 60_000);
    // Not due again: nothing runs.
    expect(await runDueSync(deps())).toBeUndefined();
    await due(linkId);
    const again = await runDueSync(deps());
    expect(again?.report).toMatchObject({ pushed: 0, pulled: 0, conflicts: 0 });
    // Never the other install's key in what is kept for people.
    expect(JSON.stringify(link)).not.toContain(secretThere);
  });

  it("pulls a change made there, naming the other install in the change log", async () => {
    const id = here[0] ?? "";
    await retitle(w.b, w.b1, id, "An invented ferry bell, cleaned");
    await due(linkId);
    const run = await runDueSync(deps());
    expect(run?.report).toMatchObject({ pulled: 1, pushed: 0, conflicts: 0, failed: 0 });
    expect(await titleIn(w.a, id)).toBe("An invented ferry bell, cleaned");
    const [last] = await w.db.rows<{ reason: string | null; actor: string }>(sql`
      SELECT reason, actor FROM public.record_versions
      WHERE organization_id = ${w.a}::uuid AND record_id = ${id}::uuid
      ORDER BY version DESC LIMIT 1`);
    expect(last?.reason).toBe("Copied from Invented library (sync)");
    expect(last?.actor).toBe(actorOf(w.root));
  });

  it("holds a change made on both for a person, overwriting neither", async () => {
    const id = here[1] ?? "";
    await retitle(w.a, w.a1, id, "An invented ferry lamp, here");
    await retitle(w.b, w.b1, id, "An invented ferry lamp, there");
    await due(linkId);
    const run = await runDueSync(deps());
    expect(run?.report).toMatchObject({ pulled: 0, pushed: 0, conflicts: 1 });
    expect(await titleIn(w.a, id)).toBe("An invented ferry lamp, here");
    expect(await titleIn(w.b, id)).toBe("An invented ferry lamp, there");
    const held = await listSyncConflicts(w.db, w.a, linkId);
    expect(held.map((c) => c.recordId)).toEqual([id]);
    expect((await readSyncLink(w.db, w.a, linkId))?.conflicts).toBe(1);
  });

  it("never reaches a host the settings don't list, and asks nothing", async () => {
    await due(linkId);
    const before = asked.length;
    const run = await runDueSync(deps({ env: {} }));
    expect(run?.report.stopped).toBe("host_not_allowed");
    expect(asked.length).toBe(before);
    expect((await readSyncLink(w.db, w.a, linkId))?.lastOutcome).toBe("failed");
    // Nor with a secret key that doesn't open the link's sealed key.
    await due(linkId);
    const other = loadSecretKeyring({ OCULUS_SECRET_KEY: FAKE_TEST_SECRET_KEY_2 });
    expect((await runDueSync(deps({ keyring: other })))?.report.stopped).toBe("key_unreadable");
    expect(asked.length).toBe(before);
  });

  it("stops when the other install refuses its key, and when the key here is revoked", async () => {
    ok(await w.service.revokeSyncKey(at(w.b, w.b1), keyThereId, { confirm: true }));
    await due(linkId);
    expect((await runDueSync(deps()))?.report.stopped).toBe("remote_key_refused");
    ok(await w.service.revokeSyncKey(at(w.a, w.a1), keyHere, { confirm: true }));
    await due(linkId);
    const before = asked.length;
    expect((await runDueSync(deps()))?.report.stopped).toBe("local_key_revoked");
    expect(asked.length).toBe(before);
  });
});

describe("sync links over HTTP (T-162c3)", () => {
  it("lets a system manager list, make, change and remove links; nobody else", async () => {
    const session = (await fullSession(w.db, w.root, w.a)).token;
    const send = (method: "GET" | "POST", url: string, payload?: unknown, token = session) =>
      staff.inject({
        method,
        url,
        headers: {
          host: "localhost",
          origin: "http://localhost",
          cookie: `${OCULUS_COOKIES.session}=${token}`,
          [CSRF_HEADER]: csrfTokenFor(token) ?? "",
        },
        ...(payload === undefined ? {} : { payload: payload as object }),
      });
    const key = await send("POST", "/api/system/sync-keys", {
      name: "Invented second link",
      setId: setHere,
      confirm: true,
    });
    expect(key.statusCode, key.body).toBe(201);
    const keyId = key.json<{ key: { id: string } }>().key.id;
    const made = await send("POST", "/api/system/sync-links", {
      name: "Invented museum",
      url: "https://museum.example.org",
      remoteKey: `os_${"A".repeat(43)}`,
      syncKeyId: keyId,
      direction: "pull",
      everyMinutes: 120,
      confirm: true,
    });
    expect(made.statusCode, made.body).toBe(201);
    const link = made.json<{ link: { id: string; version: number; remoteKeyHint: string } }>().link;
    expect(link.remoteKeyHint).toBe("AAAA");
    expect(made.body).not.toContain("A".repeat(43));
    const listed = await send("GET", "/api/system/sync-links");
    expect(listed.statusCode).toBe(200);
    expect(listed.json<{ hostsAllowed: string[] }>().hostsAllowed).toEqual(["there.example.org"]);
    expect(listed.body).not.toContain("A".repeat(43));
    // Asked for more often, it is next due within the new interval (S-1828).
    await finishSyncRun(w.db, w.a, link.id, "done", {});
    const sooner = await send("POST", `/api/system/sync-links/${link.id}`, {
      version: link.version,
      everyMinutes: 15,
    });
    expect(sooner.statusCode, sooner.body).toBe(200);
    const next = sooner.json<{ link: { nextRunAt: string; version: number } }>().link;
    expect(Date.parse(next.nextRunAt) - Date.now()).toBeLessThan(16 * 60_000);
    const changed = await send("POST", `/api/system/sync-links/${link.id}`, {
      version: next.version,
      enabled: false,
      runNow: true,
    });
    expect(changed.statusCode, changed.body).toBe(200);
    expect(changed.json<{ link: { enabled: boolean } }>().link.enabled).toBe(false);
    // An address that isn't https, and another's key, are refused.
    const http = await send("POST", "/api/system/sync-links", {
      name: "Invented plain",
      url: "http://museum.example.org",
      remoteKey: `os_${"B".repeat(43)}`,
      syncKeyId: keyId,
      confirm: true,
    });
    expect(http.statusCode).toBe(422);
    // A cataloger: not a system manager.
    const cataloger = (await fullSession(w.db, w.cataloger, w.a)).token;
    expect((await send("GET", "/api/system/sync-links", undefined, cataloger)).statusCode).toBe(
      403,
    );
    const removed = await send("POST", `/api/system/sync-links/${link.id}/remove`, {
      confirm: true,
    });
    expect(removed.statusCode).toBe(200);
    expect(
      (await send("POST", `/api/system/sync-links/${link.id}/remove`, { confirm: true }))
        .statusCode,
    ).toBe(404);
  });

  it("never lists, logs or keeps a key made or pasted, in the change log or anywhere else (S-495)", async () => {
    const session = (await fullSession(w.db, w.root, w.a)).token;
    const send = (method: "GET" | "POST", url: string, payload?: unknown) =>
      staff.inject({
        method,
        url,
        headers: {
          host: "localhost",
          origin: "http://localhost",
          cookie: `${OCULUS_COOKIES.session}=${session}`,
          [CSRF_HEADER]: csrfTokenFor(session) ?? "",
        },
        ...(payload === undefined ? {} : { payload: payload as object }),
      });
    // The screen's sets are asked for with no site chosen.
    const sets = await send("GET", "/api/sets");
    expect(sets.statusCode, sets.body).toBe(200);
    expect(sets.json<{ sets: { id: string; mine: boolean }[] }>().sets).toContainEqual(
      expect.objectContaining({ id: setHere, mine: true }),
    );
    const made = await send("POST", "/api/system/sync-keys", {
      name: "Invented kept-quiet key",
      setId: setHere,
      confirm: true,
    });
    const { key, secret } = made.json<{ key: { id: string }; secret: string }>();
    expect(secret).toMatch(/^os_/);
    const pasted = `os_${"C".repeat(43)}`;
    const body = {
      name: "Invented quiet link",
      url: "https://quiet.example.org",
      remoteKey: pasted,
      syncKeyId: key.id,
      confirm: true,
    };
    const link = await send("POST", "/api/system/sync-links", body);
    expect(link.statusCode, link.body).toBe(201);
    // A refused one says what is wrong without repeating the key.
    const refused = await send("POST", "/api/system/sync-links", { ...body, url: "http://no" });
    expect(refused.statusCode).toBe(422);
    const answers = [
      link.body,
      refused.body,
      (await send("GET", "/api/system/sync-keys")).body,
      (await send("GET", "/api/system/sync-links")).body,
      (await send("POST", `/api/system/sync-keys/${key.id}/revoke`, { confirm: true })).body,
    ].join("\n");
    // Every row of every table, the change log's among them.
    const tablesHolding = async (text: string) =>
      (
        await w.db.rows<{ name: string }>(sql`
          SELECT t.relname AS name
          FROM (SELECT c.relname, query_to_xml(
                  format('SELECT 1 FROM public.%I x WHERE x::text LIKE %L LIMIT 1',
                    c.relname, '%' || ${text}::text || '%'),
                  false, true, '')::text AS found
                FROM pg_class c JOIN pg_namespace n ON n.oid = c.relnamespace
                WHERE n.nspname = 'public' AND c.relkind = 'r'
                  AND has_table_privilege(c.oid, 'SELECT')) t
          WHERE t.found <> ''`)
      ).map((r) => r.name);
    // The search finds what is kept: the link's name, but neither key.
    expect(await tablesHolding("Invented quiet link")).toContain("sync_links");
    expect(await tablesHolding(secret)).toEqual([]);
    expect(await tablesHolding(pasted)).toEqual([]);
    for (const text of [answers, JSON.stringify(logged)]) {
      expect(text).not.toContain(secret);
      expect(text).not.toContain(pasted);
    }
  });
});
