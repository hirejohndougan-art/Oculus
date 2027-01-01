// Records ticked in the Items list, changed together (S-3510): published,
// returned to draft, deleted, hidden or shown, a field changed and undone,
// each through its ordinary operation. `check` changes nothing; what changes
// the public or deletes is refused unconfirmed; one refused leaves the
// others done; a record on another site or in another organization answers
// as one that doesn't exist. Every person and record here is invented.
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { csrfTokenFor, type OrganizationId, type RecordId, type UserId } from "@oculus/core";
import type { FastifyInstance } from "fastify";
import { OCULUS_COOKIES } from "./cookies.js";
import { sql } from "@oculus/db";
import { changePicked } from "./record-picks.js";
import { buildServer } from "./server.js";
import { CSRF_HEADER, SITE_HEADER, staffApiRoutes } from "./staff-api.js";
import {
  actorOf,
  INC,
  fullSession,
  makeAs,
  makeObject,
  makeWorld,
  ok,
  publishAs,
  type World,
} from "./staff-api.fixtures.js";
import { SAME_ORIGIN, TEST_ENV } from "./test-server.fixtures.js";

let w: World;
let app: FastifyInstance;
const tokens: Record<string, string> = {};

beforeAll(async () => {
  w = await makeWorld();
  app = await buildServer({
    env: TEST_ENV,
    routes: staffApiRoutes({ db: w.db, service: w.service, log: () => undefined }),
  });
  const make = async (name: string, user: UserId, org: OrganizationId) => {
    tokens[name] = (await fullSession(w.db, user, org)).token;
  };
  await make("cataloger", w.cataloger, w.a);
  await make("manager", w.manager, w.a);
  await make("reader", w.reader, w.a);
  await make("stranger", w.stranger, w.b);
}, 120_000);

afterAll(async () => {
  await app.close();
  await w.db.close();
  await w.testDb.drop();
});

async function call(
  method: "POST",
  url: string,
  as: string,
  body?: unknown,
  { site = w.a1, csrf = true }: { site?: string; csrf?: boolean } = {},
) {
  const token = tokens[as] ?? "";
  const res = await app.inject({
    method,
    url,
    headers: {
      origin: SAME_ORIGIN.origin,
      cookie: `${OCULUS_COOKIES.session}=${token}`,
      [SITE_HEADER]: site,
      ...(csrf ? { [CSRF_HEADER]: csrfTokenFor(token) ?? "" } : {}),
      ...(body === undefined ? {} : { "content-type": "application/json" }),
    },
    ...(body === undefined ? {} : { payload: JSON.stringify(body) }),
  });
  return {
    status: res.statusCode,
    json: res.body === "" ? {} : res.json<Record<string, unknown>>(),
  };
}

const codes = (r: { json: Record<string, unknown> }) =>
  ((r.json.issues ?? []) as { code: string }[]).map((i) => i.code);

interface Result {
  id: string;
  outcome: string;
  from?: number;
  to?: number;
  changeId?: string;
  issues?: { code: string }[];
  files?: number;
  scans?: number;
  media?: number;
  canKeep?: boolean;
}

const root = () => ({ organizationId: w.a, actor: actorOf(w.root) });
const stateOf = async (id: string) => ok(await w.service.readRecord(root(), id as RecordId)).state;
const pick = (as: string, body: Record<string, unknown>, how = {}) =>
  call("POST", "/api/picked-records", as, body, how);
const results = (r: { json: Record<string, unknown> }) => r.json.results as Result[];
const outcomes = (r: { json: Record<string, unknown> }) => results(r).map((x) => x.outcome);
const scanOf = (represents: string, title: string) =>
  makeAs(w, w.a, w.a1, {
    kind: "digital_asset",
    title,
    templateKey: "t-asset",
    mediaType: "image/jpeg",
    represents,
    fields: { rights: { uri: INC } },
  });

describe("POST /api/picked-records (S-3510)", () => {
  it("publishes several, and returns published ones to draft", async () => {
    const one = await makeObject(w, w.a, w.a1, "Invented lamp one");
    const two = await makeObject(w, w.a, w.a1, "Invented lamp two");
    const recordIds = [one.id, two.id];
    const asked = await pick("manager", { action: "publish", recordIds, check: true });
    expect(outcomes(asked)).toEqual(["would_publish", "would_publish"]);
    expect(await stateOf(one.id)).toBe("draft");
    const unasked = await pick("manager", { action: "publish", recordIds });
    expect([unasked.status, codes(unasked)]).toEqual([422, ["confirm_required"]]);
    const done = await pick("manager", { action: "publish", recordIds, confirm: true });
    expect(outcomes(done)).toEqual(["published", "published"]);
    expect(done.json.limit).toBeGreaterThan(0);

    const back = { action: "draft", recordIds };
    expect(outcomes(await pick("manager", { ...back, check: true }))).toEqual([
      "would_draft",
      "would_draft",
    ]);
    expect(await stateOf(one.id)).toBe("published");
    // Someone who may not publish may not take them off the public site either.
    const cataloger = await pick("cataloger", { ...back, confirm: true });
    expect(results(cataloger).map((r) => r.issues?.[0]?.code)).toEqual([
      "not_permitted",
      "not_permitted",
    ]);
    expect(await stateOf(one.id)).toBe("published");
    expect(outcomes(await pick("manager", { ...back, confirm: true }))).toEqual([
      "drafted",
      "drafted",
    ]);
    expect([await stateOf(one.id), await stateOf(two.id)]).toEqual(["draft", "draft"]);
    expect(outcomes(await pick("manager", { ...back, confirm: true }))).toEqual([
      "unchanged",
      "unchanged",
    ]);
  });

  it("deletes what it may, leaves published ones, and asks about scans", async () => {
    const plain = await makeObject(w, w.a, w.a1, "Invented cup");
    const live = await makeObject(w, w.a, w.a1, "Invented public cup");
    await publishAs(w, w.a, live.id);
    const photographed = await makeObject(w, w.a, w.a1, "Invented photographed cup");
    const scan = await scanOf(photographed.id, "Invented cup scan");
    const recordIds = [plain.id, live.id, photographed.id, scan];

    const asked = results(await pick("manager", { action: "delete", recordIds, check: true }));
    expect(asked.map((r) => r.outcome)).toEqual([
      "would_delete",
      "refused",
      "would_delete",
      "would_delete",
    ]);
    expect(asked[1]?.issues?.[0]?.code).toBe("published_record");
    expect(asked[2]?.scans).toBe(1);

    // Unanswered, the one with a scan stays; the plain one goes.
    const first = results(
      await pick("manager", { action: "delete", recordIds: recordIds.slice(0, 3), confirm: true }),
    );
    expect(first.map((r) => r.outcome)).toEqual(["deleted", "refused", "refused"]);
    expect(first[2]?.issues?.[0]?.code).toBe("files_unanswered");
    expect(await stateOf(live.id)).toBe("published");

    // Its scan, ticked beside it, went with it.
    const both = await pick("manager", {
      action: "delete",
      recordIds: [photographed.id, scan],
      files: "delete",
      confirm: true,
    });
    expect(outcomes(both)).toEqual(["deleted", "deleted"]);
    expect((await w.service.readRecord(root(), scan as RecordId)).ok).toBe(false);
    // It can be put back.
    const waiting = ok(await w.service.listDeletedRecords(root(), {}));
    expect(JSON.stringify(waiting)).toContain(photographed.id);
  });

  it("lets nobody delete who may not", async () => {
    const one = await makeObject(w, w.a, w.a1, "Invented bowl");
    const r = await pick("cataloger", { action: "delete", recordIds: [one.id], confirm: true });
    expect(outcomes(r)).toEqual(["refused"]);
    expect(await stateOf(one.id)).toBe("draft");
  });

  it("hides an item's photos and shows them again, and says so in its scans (S-3530)", async () => {
    const item = await makeObject(w, w.a, w.a1, "Invented album");
    const a = await scanOf(item.id, "Invented page 1");
    const b = await scanOf(item.id, "Invented page 2");
    const bare = await makeObject(w, w.a, w.a1, "Invented album without photos");
    const hidden = async () =>
      ok(await w.service.listScansOf(root(), item.id as RecordId)).scans.map(
        (s) => s.hidden === true,
      );
    expect(await hidden()).toEqual([false, false]);
    const recordIds = [item.id, bare.id];
    const asked = results(await pick("manager", { action: "hide", recordIds, check: true }));
    expect(asked[0]).toMatchObject({ outcome: "would_hide", media: 2 });
    expect(asked[1]?.issues?.[0]?.code).toBe("no_media");
    expect(await hidden()).toEqual([false, false]);
    const done = results(await pick("cataloger", { action: "hide", recordIds, confirm: true }));
    expect(done[0]).toMatchObject({ outcome: "hidden", media: 2 });
    expect(await hidden()).toEqual([true, true]);
    // Showing takes the right to publish, as on the photo's own page.
    const may = results(await pick("cataloger", { action: "show", recordIds: [a], confirm: true }));
    expect(may[0]?.issues?.[0]?.code).toBe("not_permitted");
    expect(
      outcomes(await pick("manager", { action: "show", recordIds: [a], confirm: true })),
    ).toEqual(["shown"]);
    expect(await hidden()).toEqual([false, true]);
    expect(
      results(await pick("manager", { action: "show", recordIds: [item.id], confirm: true }))[0],
    ).toMatchObject({ outcome: "shown", media: 1 });
    expect(b).toBeTruthy();
  });

  it("hides every photo of an item with more than the staff list shows (S-3610)", async () => {
    const item = await makeObject(w, w.a, w.a1, "Invented yearbook");
    const ids: string[] = [];
    for (let n = 0; n < 203; n += 1) ids.push(await scanOf(item.id, `Invented leaf ${String(n)}`));
    const hidden = async () =>
      (
        await w.db.rows<{ n: string }>(
          sql`SELECT count(*)::text AS n FROM public.hidden_assets WHERE record_id = ANY(${ids}::uuid[])`,
        )
      )[0]?.n;
    const recordIds = [item.id];
    const asked = results(await pick("manager", { action: "hide", recordIds, check: true }));
    expect(asked[0]).toMatchObject({ outcome: "would_hide", media: 203 });
    let last: Result | undefined;
    for (let calls = 0; calls < 20; calls += 1) {
      last = results(await pick("manager", { action: "hide", recordIds, confirm: true }))[0];
      if (last?.outcome !== "not_reached") break;
      // Part done: how many, so the screen goes on.
      expect(last.media).toBeGreaterThan(0);
    }
    expect(last?.outcome).toBe("hidden");
    expect(await hidden()).toBe("203");
  }, 240_000);

  it("goes on with an item it had no time to finish (S-3610)", async () => {
    const item = await makeObject(w, w.a, w.a1, "Invented scrapbook");
    for (const n of [1, 2, 3]) await scanOf(item.id, `Invented leaf ${String(n)}`);
    const context = { organizationId: w.a, actor: actorOf(w.manager), siteId: w.a1 };
    const once = async () =>
      ok(
        await changePicked(
          w.service,
          context as never,
          { action: "hide", recordIds: [item.id], confirm: true },
          { perCall: 1, budgetMs: 0 },
        ),
      ).results[0];
    expect(await once()).toMatchObject({ outcome: "not_reached", media: 1 });
    expect(await once()).toMatchObject({ outcome: "not_reached", media: 1 });
    expect(await once()).toMatchObject({ outcome: "hidden", media: 1 });
  });

  it("changes a field across them and takes it back", async () => {
    const one = await makeObject(w, w.a, w.a1, "Invented jar one");
    const two = await makeObject(w, w.a, w.a1, "Invented jar two");
    const edits = [{ field: "note", op: "set", value: "Glass." }];
    const recordIds = [one.id, two.id];
    const done = results(await pick("cataloger", { action: "edit", recordIds, edits }));
    expect(done.map((r) => r.outcome)).toEqual(["saved", "saved"]);
    const note = async () =>
      ok(await w.service.readRecord(root(), one.id as RecordId)).record.fields.note;
    expect(await note()).toBe("Glass.");
    const steps = done.map(({ id, from, to }) => ({ id, from, to }));
    // A public field's old value is asked about first, as History does (D-065).
    const unasked = await call("POST", "/api/picked-records/undo", "cataloger", { steps });
    expect(results(unasked).map((r) => r.issues?.[0]?.code)).toEqual([
      "public_field_restored",
      "public_field_restored",
    ]);
    const undone = await call("POST", "/api/picked-records/undo", "cataloger", {
      steps,
      confirmMadePublic: ["note"],
    });
    expect(outcomes(undone)).toEqual(["restored", "restored"]);
    expect(await note()).toBe("Tin.");
  });

  it("files them in a collection", async () => {
    const unit = await makeAs(w, w.a, w.a1, {
      kind: "archival_unit",
      level: "fonds",
      title: "Invented papers",
      templateKey: "t-unit",
      fields: { rights: { uri: INC } },
    });
    const one = await makeObject(w, w.a, w.a1, "Invented letter");
    const done = await pick("cataloger", {
      action: "file",
      recordIds: [one.id],
      collectionId: unit,
    });
    expect(outcomes(done)).toEqual(["saved"]);
  });

  it("says nothing of records the person can't see, and refuses what isn't asked rightly", async () => {
    const away = await makeObject(w, w.a, w.a2, "Invented cup elsewhere");
    const other = await makeObject(w, w.b, w.b1, "Invented cup of others");
    const none = "00000000-0000-4000-8000-000000000999";
    for (const action of ["publish", "draft", "delete", "hide", "show"]) {
      const r = await pick("cataloger", {
        action,
        recordIds: [away.id, other.id, none],
        confirm: true,
      });
      const said = results(r).map(({ outcome, issues }) => [outcome, issues?.[0]?.code]);
      expect([action, said]).toEqual([
        action,
        [
          ["refused", "unknown_record"],
          ["refused", "unknown_record"],
          ["refused", "unknown_record"],
        ],
      ]);
    }
    const ids = [none];
    expect(codes(await pick("manager", { action: "burn", recordIds: ids }))).toEqual([
      "invalid_action",
    ]);
    expect(
      codes(
        await pick("manager", { action: "hide", recordIds: ids, files: "keep", confirm: true }),
      ),
    ).toEqual(["unknown_property"]);
    expect(codes(await pick("manager", { action: "hide", recordIds: [], confirm: true }))).toEqual([
      "invalid_records",
    ]);
    expect(
      (await pick("manager", { action: "hide", recordIds: ids, confirm: true }, { csrf: false }))
        .status,
    ).toBe(403);
  });
});
