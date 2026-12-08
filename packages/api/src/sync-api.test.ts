// Reading a set for sync (T-162c2b1, D-361): only with a live sync key, as
// its maker within its set; a key whose maker is no longer a system manager
// or whose set is gone or someone else's reaches nothing; one page of
// versions and content hashes, and one record's content without this
// install's organization, site and times. Everything is invented.
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { newRecordId } from "@oculus/core";
import { syncContent, syncHash } from "@oculus/core/sync-plan";
import type { FastifyInstance } from "fastify";
import { OCULUS_COOKIES } from "./cookies.js";
import { buildServer } from "./server.js";
import { staffApiRoutes } from "./staff-api.js";
import {
  actorOf,
  fullSession,
  makeObject,
  makeWorld,
  ok,
  type World,
} from "./staff-api.fixtures.js";
import { SYNC_KEY_HEADER } from "./sync-api.js";
import { TEST_ENV } from "./test-server.fixtures.js";

let w: World;
let staff: FastifyInstance;
let secret = "";
let setId = "";
let inSet: string[] = [];
let outside = "";
let gone = "";

beforeAll(async () => {
  w = await makeWorld();
  staff = await buildServer({
    env: TEST_ENV,
    routes: staffApiRoutes({ db: w.db, service: w.service, log: () => undefined }),
  });
  const root = { organizationId: w.a, actor: actorOf(w.root), siteId: w.a1 };
  inSet = [
    (await makeObject(w, w.a, w.a1, "An invented synced lantern")).id,
    (await makeObject(w, w.a, w.a1, "An invented synced jug")).id,
  ];
  outside = (await makeObject(w, w.a, w.a1, "An invented private ledger")).id;
  gone = newRecordId();
  setId = newRecordId();
  ok(
    await w.service.saveRecordSet(root, setId, {
      name: "Invented partner set",
      shared: false,
      contents: { recordIds: [...inSet, gone] },
      expectedVersion: 0,
    }),
  );
  secret = ok(
    await w.service.makeSyncKey(root, { name: "Invented partner", setId, confirm: true }),
  ).secret;
}, 120_000);

afterAll(async () => {
  await staff.close();
  await w.db.close();
  await w.testDb.drop();
});

const get = (url: string, key?: string, cookie?: string) =>
  staff.inject({
    method: "GET",
    url,
    headers: {
      ...(key === undefined ? {} : { [SYNC_KEY_HEADER]: key }),
      ...(cookie === undefined ? {} : { cookie }),
    },
  });

describe("GET /api/sync/records (T-162c2b1)", () => {
  it("lists the set's records with versions and hashes, a missing one as a tombstone", async () => {
    const res = await get("/api/sync/records", secret);
    expect(res.statusCode).toBe(200);
    const body = res.json<{
      records: { id: string; version: number; hash: string; deleted: boolean }[];
      next: string | null;
    }>();
    expect(body.next).toBeNull();
    expect(res.json<{ format: string; unreadable: string[] }>()).toMatchObject({
      format: "oculus-sync-1",
      unreadable: [],
    });
    expect(body.records.map((r) => r.id)).toEqual([...inSet, gone].sort());
    const tomb = body.records.find((r) => r.id === gone);
    expect(tomb?.deleted).toBe(true);
    const live = body.records.find((r) => r.id === inSet[0]);
    expect(live?.deleted).toBe(false);
    const one = await get(`/api/sync/records/${inSet[0] ?? ""}`, secret);
    expect(one.statusCode).toBe(200);
    const record = one.json<{ hash: string; version: number; content: Record<string, unknown> }>();
    expect(record.hash).toBe(live?.hash);
    expect(record.hash).toBe(syncHash(record.content));
    expect(record.content.title).toBe("An invented synced lantern");
    for (const local of ["organizationId", "siteId", "createdAt", "updatedAt"]) {
      expect(record.content).not.toHaveProperty(local);
    }
    expect(syncHash(syncContent(record.content))).toBe(record.hash);
  });

  it("gives up to 100 records' content in one request", async () => {
    const res = await get(`/api/sync/contents?ids=${inSet.join(",")},${gone}`, secret);
    expect(res.statusCode).toBe(200);
    const body = res.json<{
      records: { id: string; hash: string; content: Record<string, unknown> }[];
      deleted: string[];
      unreadable: string[];
    }>();
    expect(body.records.map((r) => r.id)).toEqual(inSet);
    for (const r of body.records) expect(r.hash).toBe(syncHash(r.content));
    expect(body.deleted).toEqual([gone]);
    expect(body.unreadable).toEqual([]);
    // One outside the set: nothing at all.
    expect(
      (await get(`/api/sync/contents?ids=${inSet[0] ?? ""},${outside}`, secret)).statusCode,
    ).toBe(404);
    const many = Array.from({ length: 101 }, () => inSet[0] ?? "").join(",");
    expect((await get(`/api/sync/contents?ids=${many}`, secret)).statusCode).toBe(422);
    expect((await get("/api/sync/contents", secret)).statusCode).toBe(422);
    expect((await get(`/api/sync/contents?ids=${inSet[0] ?? ""}`)).statusCode).toBe(401);
  });

  it("answers nothing outside the set, and nothing without a live key", async () => {
    expect((await get(`/api/sync/records/${outside}`, secret)).statusCode).toBe(404);
    expect((await get(`/api/sync/records/${gone}`, secret)).statusCode).toBe(422);
    const badAfter = await get("/api/sync/records?after=nope", secret);
    expect(badAfter.statusCode).toBe(422);
    expect(badAfter.body).not.toContain("invented");
    const late = await get(
      `/api/sync/records?after=${"f".repeat(8)}-ffff-4fff-bfff-${"f".repeat(12)}`,
      secret,
    );
    expect(late.json<{ records: unknown[] }>().records).toEqual([]);
    expect((await get("/api/sync/records")).statusCode).toBe(401);
    expect((await get("/api/sync/records", "os_" + "A".repeat(43))).statusCode).toBe(401);
    expect((await get("/api/sync/records", "nonsense")).statusCode).toBe(401);
    // A staff session is no sync key.
    const session = await fullSession(w.db, w.root, w.a);
    expect(
      (await get("/api/sync/records", undefined, `${OCULUS_COOKIES.session}=${session.token}`))
        .statusCode,
    ).toBe(401);
  });

  it("reaches nothing once the set is gone, or made again by someone else", async () => {
    const root = { organizationId: w.a, actor: actorOf(w.root), siteId: w.a1 };
    ok(await w.service.deleteRecordSet(root, setId, 1));
    expect((await get("/api/sync/records", secret)).statusCode).toBe(401);
    // Someone else makes a set under the same ID: still nothing.
    ok(
      await w.service.saveRecordSet(
        { organizationId: w.a, actor: actorOf(w.cataloger), siteId: w.a1 },
        setId,
        {
          name: "Invented look-alike",
          shared: false,
          contents: { recordIds: [outside] },
          expectedVersion: 0,
        },
      ),
    );
    expect((await get("/api/sync/records", secret)).statusCode).toBe(401);
    expect((await get(`/api/sync/records/${outside}`, secret)).statusCode).toBe(401);
  });
});
