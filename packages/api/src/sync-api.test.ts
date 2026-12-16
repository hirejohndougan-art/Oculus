// Reading a set for sync (T-162c2b1, D-361): only with a live sync key, as
// its maker within its set; a key whose maker is no longer a system manager
// or whose set is gone or someone else's reaches nothing; one page of
// versions and content hashes, and one record's content without this
// install's organization, site and times. Everything is invented.
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { newRecordId } from "@oculus/core";
import { DELETED_HASH, syncContent, syncHash } from "@oculus/core/sync-plan";
import { insertTemplateVersion, sql } from "@oculus/db";
import type { FastifyInstance } from "fastify";
import { OCULUS_COOKIES } from "./cookies.js";
import { buildServer } from "./server.js";
import { staffApiRoutes } from "./staff-api.js";
import {
  actorOf,
  field,
  fullSession,
  INC,
  makeObject,
  makeWorld,
  objectDraft,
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

/** A deletion made 40 days ago (by the owner, as only a test may): past the days. */
async function ageDeletion(recordId: string, version: number): Promise<void> {
  await w.db.transaction(async (q) => {
    await q.execute(
      sql`ALTER TABLE public.record_versions DISABLE TRIGGER zzzz_record_versions_append_only`,
    );
    await q.execute(sql`
      UPDATE public.record_versions SET recorded_at = date_trunc('milliseconds', now() - interval '40 days')
      WHERE record_id = ${recordId}::uuid AND version = ${version}`);
    await q.execute(
      sql`ALTER TABLE public.record_versions ENABLE ALWAYS TRIGGER zzzz_record_versions_append_only`,
    );
  });
}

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
      format: "oculus-sync-2",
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

describe("PUT /api/sync/records/:id: applying a copy (T-162c2b2, D-365)", () => {
  let key = "";
  let set = "";
  let a = "";
  let b = "";
  let doomedDraft = "";
  let linked = "";
  let partner = "";
  let published = "";
  const root = () => ({ organizationId: w.a, actor: actorOf(w.root), siteId: w.a1 });

  beforeAll(async () => {
    a = (await makeObject(w, w.a, w.a1, "An invented copied lantern")).id;
    b = (await makeObject(w, w.a, w.a1, "An invented copied jug")).id;
    const made = ok(
      await w.service.createRecord(root() as never, objectDraft("An invented published bell")),
    );
    published = made.record.id;
    doomedDraft = (await makeObject(w, w.a, w.a1, "An invented draft deleted elsewhere")).id;
    // S-368: a template with a record link, and a record of the set linked
    // to one outside it already (kept) and to one in it.
    ok(
      await insertTemplateVersion(w.db, {
        key: "t-linked",
        organizationId: w.a,
        label: "Linked",
        appliesTo: ["object"],
        fields: [
          field("rights", "rights"),
          field("related", "record_link", { repeatable: true, recordKinds: ["object"] }),
        ],
      }),
    );
    partner = (await makeObject(w, w.a, w.a1, "An invented linked partner")).id;
    linked = ok(
      await w.service.createRecord(root() as never, {
        kind: "object",
        title: "An invented linked box",
        templateKey: "t-linked",
        fields: {
          rights: { uri: INC },
          related: [
            { recordId: partner, label: "An invented linked partner" },
            { recordId: a, label: "An invented copied lantern" },
          ],
        },
      }),
    ).record.id;
    ok(
      await w.service.saveIdentifiers(
        root() as never,
        made.record.id,
        { current: [{ type: "object_number", value: "SYNC.1", primary: true }], former: [] },
        { expectedVersion: 1 },
      ),
    );
    ok(await w.service.publish(root() as never, made.record.id, { expectedVersion: 2 }));
    set = newRecordId();
    ok(
      await w.service.saveRecordSet(root(), set, {
        name: "Invented applied set",
        shared: false,
        contents: { recordIds: [a, b, published, doomedDraft, linked] },
        expectedVersion: 0,
      }),
    );
    key = ok(
      await w.service.makeSyncKey(root(), { name: "Invented museum", setId: set, confirm: true }),
    ).secret;
  });

  const put = (id: string, copy: unknown, headers: Record<string, string> = {}) =>
    staff.inject({
      method: "PUT",
      url: `/api/sync/records/${id}`,
      headers: { [SYNC_KEY_HEADER]: key, "content-type": "application/json", ...headers },
      payload: JSON.stringify({ copy }),
    });
  const content = async (id: string) =>
    (await get(`/api/sync/records/${id}`, key)).json<{
      version: number;
      hash: string;
      content: Record<string, unknown>;
    }>();

  it("saves a copy at the version it was planned from, and its hash here is the copy's", async () => {
    const here = await content(a);
    const copied = { ...here.content, title: "An invented copied lantern, cleaned" };
    const res = await put(a, { content: copied, version: here.version });
    expect(res.statusCode, res.body).toBe(200);
    const body = res.json<{ applied: string; version: number; hash: string }>();
    expect(body.applied).toBe("updated");
    expect(body.version).toBe(here.version + 1);
    expect(body.hash).toBe(syncHash(copied));
    const after = await content(a);
    expect(after.content.title).toBe("An invented copied lantern, cleaned");
    expect(after.hash).toBe(body.hash);
    // The change log names the other install.
    const history = ok(await w.service.listVersions(root() as never, a as never));
    expect(JSON.stringify(history)).toContain("Copied from Invented museum (sync)");
    // The same copy again changes nothing.
    const again = await put(a, { content: copied, version: body.version });
    expect(again.json<{ applied: string }>().applied).toBe("unchanged");
  });

  it("refuses a copy planned from another version, naming another record, or outside the set", async () => {
    const here = await content(b);
    const stale = await put(b, { content: here.content, version: here.version + 5 });
    expect(stale.statusCode).toBe(409);
    expect(stale.json<{ error: string }>().error).toBe("version_conflict");
    const other = await put(b, { content: { ...here.content, id: a }, version: here.version });
    expect(other.statusCode).toBe(422);
    expect((await put(outside, { content: here.content, version: 1 })).statusCode).toBe(404);
    expect((await put(b, { content: [], version: here.version })).statusCode).toBe(422);
    expect(
      (await put(b, { content: here.content, version: here.version, extra: 1 })).statusCode,
    ).toBe(422);
    // The ordinary checks of a save still run.
    const bad = await put(b, {
      content: { ...here.content, kind: "no_such_kind" },
      version: here.version,
    });
    expect(bad.statusCode).toBe(422);
    expect((await content(b)).version).toBe(here.version);
  });

  it("makes a record of that ID only when none is here, on its set's site, and adds it to the set", async () => {
    const template = (await content(b)).content;
    const fresh = newRecordId();
    const made = await put(fresh, {
      create: true,
      content: { ...template, id: fresh, title: "An invented arrival" },
    });
    expect(made.statusCode, made.body).toBe(200);
    expect(made.json<{ applied: string; version: number }>()).toMatchObject({
      applied: "created",
      version: 1,
    });
    const listed = (await get("/api/sync/records", key)).json<{ records: { id: string }[] }>();
    expect(listed.records.map((r) => r.id)).toContain(fresh);
    const arrived = await content(fresh);
    expect(arrived.content.title).toBe("An invented arrival");
    expect(arrived.content.id).toBe(fresh);
    // Create-only: a record of that ID already here, in the set or not, is refused.
    for (const id of [fresh, outside, a]) {
      const again = await put(id, { create: true, content: { ...template, id } });
      expect(again.statusCode, id).toBe(409);
      expect(again.json<{ error: string }>().error).toBe("record_exists");
    }
    expect((await put(newRecordId(), { create: true, content: null })).statusCode).toBe(422);
  });

  it("makes a deletion that arrives a withdrawal of a published record, and keeps a draft", async () => {
    const pub = await content(published);
    const res = await put(published, { content: null, version: pub.version });
    expect(res.statusCode, res.body).toBe(200);
    expect(res.json<{ applied: string }>().applied).toBe("withdrawn");
    const state = ok(await w.service.readRecord(root() as never, published as never));
    expect(JSON.stringify(state)).toContain("withdrawn");
    const draft = await content(doomedDraft);
    const kept = await put(doomedDraft, { content: null, version: draft.version });
    expect(kept.json<{ applied: string }>().applied).toBe("kept");
    const stays = ok(await w.service.readRecord(root() as never, doomedDraft as never));
    expect(JSON.stringify(stays)).toContain("An invented draft deleted elsewhere");
  });

  it("agrees on a deletion: the record leaves the key's set here, so it is never sent again (S-369)", async () => {
    // Both replies carried the plan's deletion hash, which the puller agrees on.
    const listed = (await get("/api/sync/records", key)).json<{ records: { id: string }[] }>();
    const ids = listed.records.map((r) => r.id);
    // Left the set here: listed by neither side as live, so the plan says
    // `left` and copies nothing either way, and nothing was purged.
    expect(ids).not.toContain(published);
    expect(ids).not.toContain(doomedDraft);
    expect(ids).toContain(a);
    expect((await get(`/api/sync/records/${doomedDraft}`, key)).statusCode).toBe(404);
    const still = ok(await w.service.readRecord(root() as never, published as never));
    expect(JSON.stringify(still)).toContain("An invented published bell");
    // Sending it again finds nothing of the set.
    expect((await put(doomedDraft, { content: null, version: 1 })).statusCode).toBe(404);
  });

  it("answers a deletion with the plan's deletion hash", async () => {
    const extra = (await makeObject(w, w.a, w.a1, "An invented second draft")).id;
    const before = ok(await w.service.readRecordSet(root(), set)) as unknown as {
      version: number;
    };
    ok(
      await w.service.saveRecordSet(root(), set, {
        name: "Invented applied set",
        shared: false,
        contents: { recordIds: [a, b, linked, extra] },
        expectedVersion: before.version,
      }),
    );
    const res = await put(extra, { content: null, version: 1 });
    expect(res.statusCode, res.body).toBe(200);
    expect(res.json<{ applied: string; hash: string }>()).toMatchObject({
      applied: "kept",
      hash: DELETED_HASH,
    });
  });

  it("refuses links in a copy's fields to records outside the set, unless the record here has them (S-368)", async () => {
    const here = await content(linked);
    const fields = here.content.fields as Record<string, unknown>;
    // The same links (one outside the set, which it already has) are kept.
    const same = await put(linked, {
      content: { ...here.content, title: "An invented linked box, renamed" },
      version: here.version,
    });
    expect(same.statusCode, same.body).toBe(200);
    const now = await content(linked);
    // A new link to a record outside the set is refused, in a list or alone,
    // whatever the field.
    for (const related of [
      [{ recordId: outside, label: "x" }],
      [
        { recordId: a, label: "x" },
        { recordId: outside, label: "x" },
      ],
    ]) {
      const out = await put(linked, {
        content: { ...now.content, fields: { ...fields, related } },
        version: now.version,
      });
      expect(out.statusCode).toBe(422);
      expect(out.body).toContain("outside_set");
      expect(out.body).not.toContain("private ledger");
    }
    const hidden = await put(linked, {
      content: {
        ...now.content,
        fields: { ...fields, rights: { uri: INC, deep: [{ recordId: outside }] } },
      },
      version: now.version,
    });
    expect(hidden.statusCode).toBe(422);
    expect(hidden.body).toContain("outside_set");
    // Links within the set, or dropping the outside one, are allowed.
    const within = await put(linked, {
      content: { ...now.content, fields: { ...fields, related: [{ recordId: a, label: "x" }] } },
      version: now.version,
    });
    expect(within.statusCode, within.body).toBe(200);
    // Once dropped, the outside link can't come back by a copy.
    const after = await content(linked);
    const back = await put(linked, {
      content: { ...after.content, fields },
      version: after.version,
    });
    expect(back.statusCode).toBe(422);
    expect(back.body).toContain("outside_set");
    // A new record made from a copy may link only within the set.
    const fresh = newRecordId();
    const made = await put(fresh, {
      create: true,
      content: { ...after.content, id: fresh, fields },
    });
    expect(made.statusCode).toBe(422);
    expect(made.body).toContain("outside_set");
    // Too deep to walk: refused, never passed unchecked.
    let deep: unknown = { recordId: outside };
    for (let i = 0; i < 40; i += 1) deep = [deep];
    const tooDeep = await put(linked, {
      content: { ...after.content, fields: { ...fields, related: deep } },
      version: after.version,
    });
    expect(tooDeep.statusCode).toBe(422);
  });

  it("never lets a copy move its record's site, or place it outside the set (review)", async () => {
    const here = await content(b);
    const moved = await put(b, {
      content: { ...here.content, siteId: w.a2, title: "An invented copied jug, moved" },
      version: here.version,
    });
    expect(moved.statusCode, moved.body).toBe(200);
    const read = ok(await w.service.readRecord(root() as never, b as never));
    expect(JSON.stringify(read)).toContain(w.a1);
    expect(JSON.stringify(read)).not.toContain(w.a2);
    const now = await content(b);
    // A parent or represented record outside the set is refused.
    for (const field of ["parentId", "represents"]) {
      const out = await put(b, {
        content: { ...now.content, [field]: outside },
        version: now.version,
      });
      expect(out.statusCode, field).toBe(422);
      expect(out.body).toContain("outside_set");
    }
    const fresh = newRecordId();
    const under = await put(fresh, {
      create: true,
      content: { ...now.content, id: fresh, parentId: outside },
    });
    expect(under.statusCode).toBe(422);
    expect(under.body).toContain("outside_set");
  });

  it("keeps the owner's order of the set when a record is added, and refuses a deleted record's ID", async () => {
    const before = ok(await w.service.readRecordSet(root(), set));
    const order = JSON.stringify(before);
    const fresh = newRecordId();
    const template = (await content(b)).content;
    expect(
      (await put(fresh, { create: true, content: { ...template, id: fresh } })).statusCode,
    ).toBe(200);
    const after = JSON.stringify(ok(await w.service.readRecordSet(root(), set)));
    const ids = (text: string) =>
      [
        ...text.matchAll(/[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}/g),
      ].map((m) => m[0]);
    const was = ids(order).filter((id) => [a, b, published].includes(id));
    expect(ids(after).filter((id) => [a, b, published, fresh].includes(id))).toEqual([
      ...was,
      fresh,
    ]);
    // A record deleted here keeps its ID: never made again, and a create
    // never carries a restore (S-583: a deleted record outside the set stays
    // out of the key's reach).
    const doomed = ok(
      await w.service.createRecord(root() as never, objectDraft("An invented doomed cup")),
    );
    ok(await w.service.deleteRecord(root() as never, doomed.record.id, { expectedVersion: 1 }));
    const reused = await put(doomed.record.id, {
      create: true,
      content: { ...template, id: doomed.record.id },
    });
    expect(reused.statusCode).toBe(409);
    const stillDeleted = ok(await w.service.listDeletedRecords(root() as never));
    expect(stillDeleted.records.map((r) => r.recordId)).toContain(doomed.record.id);
  });

  it("carries a restore there across when the record was deleted here too (S-583)", async () => {
    const template = (await content(b)).content;
    const both = ok(
      await w.service.createRecord(root() as never, objectDraft("An invented twice-deleted jar")),
    );
    const old = ok(
      await w.service.createRecord(root() as never, objectDraft("An invented long-gone jar")),
    );
    const current = ok(await w.service.readRecordSet(root(), set)) as unknown as {
      version: number;
    };
    const ids = (await get("/api/sync/records", key))
      .json<{ records: { id: string }[] }>()
      .records.map((r) => r.id);
    ok(
      await w.service.saveRecordSet(root(), set, {
        name: "Invented applied set",
        shared: false,
        contents: { recordIds: [...ids, both.record.id, old.record.id] },
        expectedVersion: current.version,
      }),
    );
    ok(await w.service.deleteRecord(root() as never, both.record.id, { expectedVersion: 1 }));
    const gone = ok(
      await w.service.deleteRecord(root() as never, old.record.id, { expectedVersion: 1 }),
    );
    await ageDeletion(old.record.id, gone.version);
    // Both tombstones here (version 1 in the list); the copies come from a
    // restore there, planned over them.
    const listed = (await get("/api/sync/records", key)).json<{
      records: { id: string; version: number; deleted: boolean }[];
    }>();
    expect(listed.records.find((r) => r.id === both.record.id)).toMatchObject({
      version: 1,
      deleted: true,
    });
    const copied = { ...template, id: both.record.id, title: "An invented twice-deleted jar" };
    const stale = await put(both.record.id, { content: copied, version: 3 });
    expect(stale.statusCode).toBe(409);
    const res = await put(both.record.id, { content: copied, version: 1 });
    expect(res.statusCode, res.body).toBe(200);
    const body = res.json<{ applied: string; version: number; hash: string }>();
    expect(body.applied).toBe("restored");
    const here = await content(both.record.id);
    expect(here.version).toBe(body.version);
    expect(here.hash).toBe(body.hash);
    expect(here.content.title).toBe("An invented twice-deleted jar");
    const history = JSON.stringify(
      ok(await w.service.listVersions(root() as never, both.record.id)),
    );
    expect(history).toContain("Restored from Invented museum (sync)");
    // Back as a draft, never published by the sync.
    const state = ok(await w.service.readRecord(root() as never, both.record.id)) as unknown as {
      workflowState?: string;
    };
    expect(JSON.stringify(state)).toContain("draft");
    // A deletion past the days here stays: the restore isn't carried.
    const late = await put(old.record.id, {
      content: { ...template, id: old.record.id },
      version: 1,
    });
    expect(late.statusCode).toBe(422);
    expect(late.body).toContain("deleted_record");
    // A deletion that arrives over a tombstone needs nothing (as before).
    expect((await put(old.record.id, { content: null, version: 1 })).body).toContain(
      "deleted_record",
    );
  });

  it("is only for a program with a live key: no key, a session, or a browser's Origin get nothing", async () => {
    const here = await content(b);
    const copy = { content: here.content, version: here.version };
    expect((await put(b, copy, { [SYNC_KEY_HEADER]: "nonsense" })).statusCode).toBe(401);
    const session = await fullSession(w.db, w.root, w.a);
    const noKey = await staff.inject({
      method: "PUT",
      url: `/api/sync/records/${b}`,
      headers: {
        "content-type": "application/json",
        cookie: `${OCULUS_COOKIES.session}=${session.token}`,
      },
      payload: JSON.stringify({ copy }),
    });
    expect(noKey.statusCode).toBe(401);
    const browser = await put(b, copy, { origin: "https://evil.example" });
    expect([401, 403]).toContain(browser.statusCode);
    expect((await content(b)).version).toBe(here.version);
  });
});
