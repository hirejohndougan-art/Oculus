// Sync conflicts shown to a person and settled by one (T-162d, D-492). Two
// organizations of one test database stand for two installs, as in
// sync-runner.test.ts: "here" (A) runs the link, "there" (B) answers through
// its own sync routes, reached through a transport that hands each request
// to B's staff server (no network). A record changed on both is held and
// overwrites neither; a system manager lists it, reads both versions with
// the fields that differ, and chooses one; the next run copies the kept
// version over the other, and only while both still hold what was chosen
// between. Everything is invented.
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import {
  csrfTokenFor,
  newRecordId,
  type OrganizationId,
  type RecordId,
  type SiteId,
} from "@oculus/core";
import { loadSecretKeyring, sql, type SecretKeyring } from "@oculus/db";
import { listSyncConflicts, readSyncResolutions, sealSecret } from "@oculus/db/on-demand";
import type { FastifyInstance } from "fastify";
import { FAKE_TEST_SECRET_KEY } from "../../db/src/second-factor.fixtures.js";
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
import { syncDifferences } from "./sync-links-api.js";
import { runDueSync } from "./sync-runner.js";
import type { SyncTransport } from "./sync-transport.js";
import { TEST_ENV } from "./test-server.fixtures.js";

const THERE = "https://there.example.org/oculus";
const ENV = { OCULUS_SYNC_HOSTS: "there.example.org" };

let w: World;
/** B's server: what the other install answers. */
let there: FastifyInstance;
/** A's server: the system manager's screens' routes, reaching B through the transport. */
let staff: FastifyInstance;
let keyring: SecretKeyring;
let ids: string[] = [];
let setHere = "";
let keyHere = "";
let secretThere = "";
let linkId = "";
let session = "";

const at = (org: OrganizationId, siteId: SiteId) => ({
  organizationId: org,
  actor: actorOf(w.root),
  siteId,
});

const transport: SyncTransport = async (method, url, headers, body) => {
  expect(url.host).toBe("there.example.org");
  const res = await there.inject({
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

const deps = () => ({ db: w.db, service: w.service, keyring, env: ENV, transport });

async function due(): Promise<void> {
  await w.db.execute(sql`
    UPDATE public.sync_links SET next_run_at = clock_timestamp() - interval '1 second'
    WHERE id = ${linkId}::uuid`);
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

interface ConflictView {
  recordId: string;
  title: string | null;
  localHash: string;
  remoteHash: string;
  chosen: { keep: string } | null;
}

/** Changes a record on both installs and runs: a conflict held. */
async function conflictOn(id: string, word: string): Promise<ConflictView> {
  await retitle(w.a, w.a1, id, `${word}, here`);
  await retitle(w.b, w.b1, id, `${word}, there`);
  await due();
  const run = await runDueSync(deps());
  expect(run?.report.conflicts).toBeGreaterThanOrEqual(1);
  const list = await send("GET", `/api/system/sync-links/${linkId}/conflicts`);
  expect(list.statusCode, list.body).toBe(200);
  const found = list.json<{ conflicts: ConflictView[] }>().conflicts.find((c) => c.recordId === id);
  expect(found).toBeDefined();
  if (found === undefined) throw new Error("no conflict listed");
  return found;
}

beforeAll(async () => {
  w = await makeWorld();
  keyring = loadSecretKeyring({ OCULUS_SECRET_KEY: FAKE_TEST_SECRET_KEY });
  there = await buildServer({
    env: TEST_ENV,
    routes: staffApiRoutes({ db: w.db, service: w.service, log: () => undefined }),
  });
  staff = await buildServer({
    env: TEST_ENV,
    routes: staffApiRoutes({
      db: w.db,
      service: w.service,
      log: () => undefined,
      syncLinks: { keyring, env: ENV, transport },
    }),
  });
  ids = [
    (await makeObject(w, w.a, w.a1, "An invented brass compass")).id,
    (await makeObject(w, w.a, w.a1, "An invented ship's log")).id,
    (await makeObject(w, w.a, w.a1, "An invented sextant")).id,
  ];
  setHere = newRecordId();
  ok(
    await w.service.saveRecordSet(at(w.a, w.a1), setHere, {
      name: "Invented shared set",
      shared: false,
      contents: { recordIds: ids },
      expectedVersion: 0,
    }),
  );
  keyHere = ok(
    await w.service.makeSyncKey(at(w.a, w.a1), {
      name: "Invented harbour archive",
      setId: setHere,
      confirm: true,
    }),
  ).key.id;
  const seed = (await makeObject(w, w.b, w.b1, "An invented harbour seed")).id;
  const setThere = newRecordId();
  ok(
    await w.service.saveRecordSet(at(w.b, w.b1), setThere, {
      name: "Invented partner set",
      shared: false,
      contents: { recordIds: [seed] },
      expectedVersion: 0,
    }),
  );
  secretThere = ok(
    await w.service.makeSyncKey(at(w.b, w.b1), {
      name: "Invented museum",
      setId: setThere,
      confirm: true,
    }),
  ).secret;
  linkId = ok(
    await w.service.makeSyncLink(
      at(w.a, w.a1),
      {
        name: "Invented harbour",
        url: THERE,
        remoteKey: secretThere,
        syncKeyId: keyHere,
        direction: "both",
        everyMinutes: 60,
        confirm: true,
      },
      (secret, bound) => sealSecret(keyring, Buffer.from(secret, "utf8"), bound),
    ),
  ).id;
  session = (await fullSession(w.db, w.root, w.a)).token;
  // The first run copies the set there: both installs agree.
  const first = await runDueSync(deps());
  expect(first?.report).toMatchObject({ pushed: 3, conflicts: 0, failed: 0 });
}, 120_000);

afterAll(async () => {
  await staff.close();
  await there.close();
  await w.db.close();
  await w.testDb.drop();
});

describe("the fields that differ", () => {
  it("names the top-level fields whose values differ, sorted", async () => {
    expect(
      await syncDifferences(
        { title: "a", fields: { x: 1 }, kind: "o" },
        { title: "b", fields: { x: 1 } },
      ),
    ).toEqual(["kind", "title"]);
    expect(await syncDifferences({ a: { y: 1, z: 2 } }, { a: { z: 2, y: 1 } })).toEqual([]);
    expect(await syncDifferences(undefined, { a: 1 })).toEqual([]);
  });
});

describe("sync conflicts shown and settled (T-162d)", () => {
  it("lists a conflict with its title here, and shows both versions with what differs", async () => {
    const id = ids[0] ?? "";
    const c = await conflictOn(id, "An invented brass compass");
    expect(c.title).toBe("An invented brass compass, here");
    expect(c.chosen).toBeNull();
    const read = await send("GET", `/api/system/sync-links/${linkId}/conflicts/${id}`);
    expect(read.statusCode, read.body).toBe(200);
    const body = read.json<{
      here: { content: { title: string }; hash: string };
      there: { content: { title: string }; hash: string; changed: boolean };
      differences: string[];
    }>();
    expect(body.here.content.title).toBe("An invented brass compass, here");
    expect(body.there.content.title).toBe("An invented brass compass, there");
    expect(body.here.hash).toBe(c.localHash);
    expect(body.there.hash).toBe(c.remoteHash);
    expect(body.there.changed).toBe(false);
    expect(body.differences).toContain("title");
    // Never the other install's key in what a person reads.
    expect(read.body).not.toContain(secretThere);
    // Nothing was overwritten by showing it.
    expect(await titleIn(w.a, id)).toBe("An invented brass compass, here");
    expect(await titleIn(w.b, id)).toBe("An invented brass compass, there");
  });

  it("keeps the other install's version when chosen: the next run brings it here", async () => {
    const id = ids[0] ?? "";
    const [c] = (await listSyncConflicts(w.db, w.a, linkId)).filter((x) => x.recordId === id);
    const asked = await send("POST", `/api/system/sync-links/${linkId}/conflicts/${id}`, {
      keep: "there",
      localHash: c?.localHash,
      remoteHash: c?.remoteHash,
    });
    // Asked first.
    expect(asked.statusCode).toBe(422);
    expect(asked.body).toContain("confirmation_required");
    const chosen = await send("POST", `/api/system/sync-links/${linkId}/conflicts/${id}`, {
      keep: "there",
      localHash: c?.localHash,
      remoteHash: c?.remoteHash,
      confirm: true,
    });
    expect(chosen.statusCode, chosen.body).toBe(200);
    expect(chosen.json<{ conflict: ConflictView }>().conflict.chosen?.keep).toBe("there");
    // Choosing copies nothing by itself; it makes the link due.
    expect(await titleIn(w.a, id)).toBe("An invented brass compass, here");
    const run = await runDueSync(deps());
    expect(run?.report).toMatchObject({ pulled: 1, pushed: 0, conflicts: 0, failed: 0, chosen: 1 });
    expect(await titleIn(w.a, id)).toBe("An invented brass compass, there");
    expect(await titleIn(w.b, id)).toBe("An invented brass compass, there");
    // Settled: no conflict, the choice forgotten at the next run, nothing more to do.
    expect(await listSyncConflicts(w.db, w.a, linkId)).toEqual([]);
    await due();
    expect((await runDueSync(deps()))?.report).toMatchObject({
      pulled: 0,
      pushed: 0,
      conflicts: 0,
    });
    expect(await readSyncResolutions(w.db, w.a, linkId)).toEqual([]);
  });

  it("keeps this install's version when chosen: the next run sends it there", async () => {
    const id = ids[1] ?? "";
    const c = await conflictOn(id, "An invented ship's log");
    const chosen = await send("POST", `/api/system/sync-links/${linkId}/conflicts/${id}`, {
      keep: "here",
      localHash: c.localHash,
      remoteHash: c.remoteHash,
      confirm: true,
    });
    expect(chosen.statusCode, chosen.body).toBe(200);
    const run = await runDueSync(deps());
    expect(run?.report).toMatchObject({ pushed: 1, pulled: 0, conflicts: 0, failed: 0 });
    expect(await titleIn(w.b, id)).toBe("An invented ship's log, here");
    expect(await titleIn(w.a, id)).toBe("An invented ship's log, here");
  });

  it("drops a choice when either side changed since: a new conflict is shown, nothing overwritten", async () => {
    const id = ids[2] ?? "";
    const c = await conflictOn(id, "An invented sextant");
    const chosen = await send("POST", `/api/system/sync-links/${linkId}/conflicts/${id}`, {
      keep: "here",
      localHash: c.localHash,
      remoteHash: c.remoteHash,
      confirm: true,
    });
    expect(chosen.statusCode, chosen.body).toBe(200);
    // Someone there changes it again before the run.
    await retitle(w.b, w.b1, id, "An invented sextant, there again");
    const run = await runDueSync(deps());
    expect(run?.report).toMatchObject({ pushed: 0, pulled: 0, conflicts: 1 });
    expect(await titleIn(w.a, id)).toBe("An invented sextant, here");
    expect(await titleIn(w.b, id)).toBe("An invented sextant, there again");
    expect(await readSyncResolutions(w.db, w.a, linkId)).toEqual([]);
    // A choice over the old versions is refused now.
    const stale = await send("POST", `/api/system/sync-links/${linkId}/conflicts/${id}`, {
      keep: "here",
      localHash: c.localHash,
      remoteHash: c.remoteHash,
      confirm: true,
    });
    expect(stale.statusCode).toBe(409);
    expect(stale.json<{ error: string }>().error).toBe("conflict_changed");
  });

  it("refuses to keep a version a one-way link can't carry", async () => {
    const id = ids[2] ?? "";
    const [c] = (await listSyncConflicts(w.db, w.a, linkId)).filter((x) => x.recordId === id);
    const link = ok(await w.service.listSyncLinks(at(w.a, w.a1))).find((l) => l.id === linkId);
    ok(
      await w.service.changeSyncLink(at(w.a, w.a1), linkId, {
        version: link?.version,
        direction: "pull",
      }),
    );
    const refusedHere = await send("POST", `/api/system/sync-links/${linkId}/conflicts/${id}`, {
      keep: "here",
      localHash: c?.localHash,
      remoteHash: c?.remoteHash,
      confirm: true,
    });
    expect(refusedHere.statusCode).toBe(422);
    expect(refusedHere.body).toContain("direction_refuses");
    // The other way is allowed on a pulling link.
    const theirs = await send("POST", `/api/system/sync-links/${linkId}/conflicts/${id}`, {
      keep: "there",
      localHash: c?.localHash,
      remoteHash: c?.remoteHash,
      confirm: true,
    });
    expect(theirs.statusCode, theirs.body).toBe(200);
    expect((await runDueSync(deps()))?.report).toMatchObject({ pulled: 1, conflicts: 0 });
    expect(await titleIn(w.a, id)).toBe("An invented sextant, there again");
  });

  it("lists copies that keep failing and lets a person try one again", async () => {
    const id = ids[0] ?? "";
    for (let i = 0; i < 3; i++) {
      await w.db.execute(sql`
        INSERT INTO public.sync_failures (organization_id, link_id, record_id, failures, code)
        VALUES (${w.a}::uuid, ${linkId}::uuid, ${id}::uuid, 1, 'review_required')
        ON CONFLICT (organization_id, link_id, record_id) DO UPDATE
          SET failures = public.sync_failures.failures + 1`);
    }
    const list = await send("GET", `/api/system/sync-links/${linkId}/conflicts`);
    const failures = list.json<{
      failures: {
        recordId: string;
        failures: number;
        code: string;
        excluded: boolean;
        title: string;
      }[];
    }>().failures;
    expect(failures).toEqual([
      expect.objectContaining({
        recordId: id,
        failures: 3,
        code: "review_required",
        excluded: true,
        title: "An invented brass compass, there",
      }),
    ]);
    const retried = await send("POST", `/api/system/sync-links/${linkId}/failures/${id}/retry`, {});
    expect(retried.statusCode, retried.body).toBe(200);
    expect(
      (await send("POST", `/api/system/sync-links/${linkId}/failures/${id}/retry`, {})).statusCode,
    ).toBe(404);
    const after = await send("GET", `/api/system/sync-links/${linkId}/conflicts`);
    expect(after.json<{ failures: unknown[] }>().failures).toEqual([]);
  });

  it("is for system managers only; another organization's link and a missing conflict are 404", async () => {
    const cataloger = (await fullSession(w.db, w.cataloger, w.a)).token;
    expect(
      (await send("GET", `/api/system/sync-links/${linkId}/conflicts`, undefined, cataloger))
        .statusCode,
    ).toBe(403);
    const otherOrg = (await fullSession(w.db, w.root, w.b)).token;
    expect(
      (await send("GET", `/api/system/sync-links/${linkId}/conflicts`, undefined, otherOrg))
        .statusCode,
    ).toBe(404);
    expect(
      (await send("GET", `/api/system/sync-links/${linkId}/conflicts/${newRecordId()}`)).statusCode,
    ).toBe(404);
    expect(
      (await send("GET", `/api/system/sync-links/${newRecordId()}/conflicts`)).statusCode,
    ).toBe(404);
  });

  it("says why the other version can't be read, and still shows this one", async () => {
    const id = ids[1] ?? "";
    // Back to both ways, then a fresh conflict.
    const link = ok(await w.service.listSyncLinks(at(w.a, w.a1))).find((l) => l.id === linkId);
    ok(
      await w.service.changeSyncLink(at(w.a, w.a1), linkId, {
        version: link?.version,
        direction: "both",
      }),
    );
    await conflictOn(id, "An invented ship's log again");
    const noHosts = await buildServer({
      env: TEST_ENV,
      routes: staffApiRoutes({
        db: w.db,
        service: w.service,
        log: () => undefined,
        syncLinks: { keyring, env: {}, transport },
      }),
    });
    try {
      const read = await noHosts.inject({
        method: "GET",
        url: `/api/system/sync-links/${linkId}/conflicts/${id}`,
        headers: {
          host: "localhost",
          origin: "http://localhost",
          cookie: `${OCULUS_COOKIES.session}=${session}`,
        },
      });
      expect(read.statusCode, read.body).toBe(200);
      const body = read.json<{
        here: { content: { title: string } };
        there: { unavailable: string };
        differences: string[];
      }>();
      expect(body.here.content.title).toBe("An invented ship's log again, here");
      expect(body.there).toEqual({ unavailable: "host_not_allowed" });
      expect(body.differences).toEqual([]);
    } finally {
      await noHosts.close();
    }
  });
});
