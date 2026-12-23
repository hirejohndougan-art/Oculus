// Copies the receiving organization reviews before the public sees them
// (S-497, D-750). Two organizations of one test database stand for two
// installs, as in sync-conflicts.test.ts: "here" (A) runs the link, "there"
// (B) answers through its own sync routes. A copy that would change a
// published record where such changes are reviewed is proposed in that
// organization's queue, naming the other install, and never counts as a
// failure; it is agreed once approved; rejected, the two versions are a
// conflict for a person and neither overwrites. Everything is invented.
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import {
  csrfTokenFor,
  newRecordId,
  type OrganizationId,
  type RecordId,
  type SiteId,
} from "@oculus/core";
import {
  insertTemplateVersion,
  loadSecretKeyring,
  saveTerm,
  sql,
  type SecretKeyring,
} from "@oculus/db";
import { readSyncResolutions, readSyncReviews, sealSecret } from "@oculus/db/on-demand";
import type { FastifyInstance } from "fastify";
import { FAKE_TEST_SECRET_KEY } from "../../db/src/second-factor.fixtures.js";
import { OCULUS_COOKIES } from "./cookies.js";
import { buildServer } from "./server.js";
import { CSRF_HEADER, staffApiRoutes } from "./staff-api.js";
import {
  INC,
  actorOf,
  field,
  fullSession,
  makeObject,
  makeAs,
  makeWorld,
  ok,
  publishAs,
  type World,
} from "./staff-api.fixtures.js";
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

interface Listed {
  conflicts: (ConflictView & { rejected: string | null })[];
  reviews: { recordId: string; title: string; side: string; state: string }[];
  failures: { recordId: string; code: string }[];
}

async function listed(): Promise<Listed> {
  const got = await send("GET", `/api/system/sync-links/${linkId}/conflicts`);
  expect(got.statusCode, got.body).toBe(200);
  return got.json<Listed>();
}

async function run() {
  await due();
  return (await runDueSync(deps()))?.report;
}

const step = async (org: OrganizationId, on: boolean) => {
  ok(await w.service.changeApprovalStep({ organizationId: org, actor: actorOf(w.root) }, on));
};

/** Publishes the record there (or here) and turns on that organization's review of changes. */
async function reviewed(org: OrganizationId, id: string): Promise<void> {
  await step(org, false);
  const site = org === w.a ? w.a1 : w.b1;
  const { version } = ok(await w.service.readRecord(at(org, site), id as RecordId));
  await publishAs(w, org, id, version);
  // The publishing alone changes nothing that travels.
  expect(await run()).toMatchObject({ pushed: 0, pulled: 0, conflicts: 0 });
  await step(org, true);
}

async function waitingOf(org: OrganizationId, id: string) {
  const { changes } = ok(
    await w.service.listPendingChanges({ organizationId: org, actor: actorOf(w.root) }),
  );
  return changes.filter((c) => c.recordId === id);
}

async function decide(org: OrganizationId, changeId: string, how: "approve" | "reject") {
  const who = { organizationId: org, actor: actorOf(w.root) };
  if (how === "approve") {
    return ok(await w.service.approveRecordChange(who, changeId, { reason: "Checked" }));
  }
  return ok(await w.service.rejectRecordChange(who, changeId, { reason: "Not ours" }));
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
    (await makeObject(w, w.a, w.a1, "An invented quadrant")).id,
    (await makeObject(w, w.a, w.a1, "An invented astrolabe")).id,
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
  expect(first?.report).toMatchObject({ pushed: 5, conflicts: 0, failed: 0 });
}, 120_000);

afterAll(async () => {
  await staff.close();
  await there.close();
  await w.db.close();
  await w.testDb.drop();
});

describe("a copy pushed to an install that reviews changes", () => {
  it("is proposed there, naming this install, once, and agreed when approved", async () => {
    const id = ids[0] ?? "";
    await reviewed(w.b, id);
    await retitle(w.a, w.a1, id, "An invented brass compass, cleaned");
    expect(await run()).toMatchObject({ pushed: 0, failed: 0, conflicts: 0, reviewing: 1 });
    expect(await titleIn(w.b, id)).toBe("An invented brass compass");
    const [change] = await waitingOf(w.b, id);
    expect(change).toMatchObject({
      reason: "Copied from Invented museum (sync)",
      state: "pending",
      request: { draft: { title: "An invented brass compass, cleaned" } },
    });
    // Asked again: the same one waits, no second and no failure.
    for (let i = 0; i < 4; i++) {
      expect(await run()).toMatchObject({ failed: 0, reviewing: 1 });
    }
    expect(await waitingOf(w.b, id)).toHaveLength(1);
    const now = await listed();
    expect(now.failures).toEqual([]);
    expect(now.conflicts).toEqual([]);
    expect(now.reviews).toEqual([
      expect.objectContaining({
        recordId: id,
        title: "An invented brass compass, cleaned",
        side: "there",
        state: "waiting",
      }),
    ]);

    await decide(w.b, change?.id ?? "", "approve");
    expect(await titleIn(w.b, id)).toBe("An invented brass compass, cleaned");
    // The change log names the other install beside the approver's words.
    const versions = ok(await w.service.listVersions(at(w.b, w.b1), id as RecordId));
    expect(JSON.stringify(versions)).toContain("Copied from Invented museum (sync). Checked");
    expect(await run()).toMatchObject({ pushed: 0, pulled: 0, settled: 1, conflicts: 0 });
    expect((await listed()).reviews).toEqual([]);
    // Agreed: a change there afterwards comes back here by itself.
    await step(w.b, false);
    await retitle(w.b, w.b1, id, "An invented brass compass, polished there");
    expect(await run()).toMatchObject({ pulled: 1, conflicts: 0 });
    expect(await titleIn(w.a, id)).toBe("An invented brass compass, polished there");
  });

  it("replaces its older copy when the record changes again meanwhile", async () => {
    const id = ids[1] ?? "";
    await reviewed(w.b, id);
    await retitle(w.a, w.a1, id, "An invented ship's log, first");
    await run();
    await retitle(w.a, w.a1, id, "An invented ship's log, second");
    expect(await run()).toMatchObject({ failed: 0, reviewing: 1 });
    const waiting = await waitingOf(w.b, id);
    expect(waiting.map((c) => (c.request.draft as { title: string }).title)).toEqual([
      "An invented ship's log, second",
    ]);
    // Back to the first: proposed again, since nobody rejected it.
    await retitle(w.a, w.a1, id, "An invented ship's log, first");
    expect(await run()).toMatchObject({ failed: 0, reviewing: 1 });
    expect(await waitingOf(w.b, id)).toHaveLength(1);
  });

  it("when rejected becomes a conflict: never copied over, never asked again, settled by a person", async () => {
    const id = ids[1] ?? "";
    const [change] = await waitingOf(w.b, id);
    await decide(w.b, change?.id ?? "", "reject");
    expect(await run()).toMatchObject({ pushed: 0, failed: 0, conflicts: 1 });
    expect(await run()).toMatchObject({ pushed: 0, failed: 0, conflicts: 1 });
    expect(await waitingOf(w.b, id)).toEqual([]);
    expect(await titleIn(w.b, id)).toBe("An invented ship's log");
    expect(await titleIn(w.a, id)).toBe("An invented ship's log, first");
    const { conflicts, reviews } = await listed();
    expect(reviews).toEqual([]);
    const held = conflicts.find((c) => c.recordId === id);
    expect(held?.rejected).toBe("there");
    const settle = (keep: string) =>
      send("POST", `/api/system/sync-links/${linkId}/conflicts/${id}`, {
        keep,
        localHash: held?.localHash,
        remoteHash: held?.remoteHash,
        confirm: true,
      });
    // Sending the rejected version again is refused; theirs can be kept.
    const again = await settle("here");
    expect(again.statusCode, again.body).toBe(422);
    expect(again.body).toContain("rejected_in_review");
    expect((await settle("there")).statusCode).toBe(200);
    expect(await run()).toMatchObject({ pulled: 1 });
    expect(await titleIn(w.a, id)).toBe("An invented ship's log");
    expect(await run()).toMatchObject({ pulled: 0, pushed: 0, conflicts: 0 });
    expect((await listed()).conflicts).toEqual([]);
    expect(await readSyncReviews(w.db, w.a, linkId)).toEqual([]);
  });

  it("is proposed again when the rejected record changes again", async () => {
    const id = ids[1] ?? "";
    await retitle(w.a, w.a1, id, "An invented ship's log, third");
    expect(await run()).toMatchObject({ reviewing: 1 });
    const [change] = await waitingOf(w.b, id);
    await decide(w.b, change?.id ?? "", "reject");
    expect(await run()).toMatchObject({ conflicts: 1 });
    await retitle(w.a, w.a1, id, "An invented ship's log, fourth");
    const report = await run();
    expect(report).toMatchObject({ failed: 0, conflicts: 0, reviewing: 1 });
    const [next] = await waitingOf(w.b, id);
    await decide(w.b, next?.id ?? "", "approve");
    expect(await run()).toMatchObject({ settled: 1, conflicts: 0 });
  });

  it("waits behind another person's proposed change, which it never replaces", async () => {
    const id = ids[2] ?? "";
    await reviewed(w.b, id);
    const now = ok(await w.service.readRecord(at(w.b, w.b1), id as RecordId));
    const theirs = ok(
      await w.service.proposeRecordChange(
        at(w.b, w.b1),
        id as RecordId,
        { ...now.record, title: "An invented sextant, proposed there" },
        { expectedVersion: now.version },
      ),
    );
    await retitle(w.a, w.a1, id, "An invented sextant, from here");
    expect(await run()).toMatchObject({ failed: 0, reviewing: 1 });
    expect((await listed()).reviews).toEqual([
      expect.objectContaining({ recordId: id, state: "busy", side: "there" }),
    ]);
    expect((await waitingOf(w.b, id)).map((c) => c.id)).toEqual([theirs.id]);
    await decide(w.b, theirs.id, "reject");
    await run();
    expect((await waitingOf(w.b, id)).map((c) => c.reason)).toEqual([
      "Copied from Invented museum (sync)",
    ]);
  });

  it("answers an install that doesn't know reviews with the word it always gave", async () => {
    const id = ids[2] ?? "";
    const mine = ok(await w.service.syncRecordContent(at(w.a, w.a1), setHere, id));
    const place = ok(await w.service.readRecord(at(w.b, w.b1), id as RecordId));
    const put = await there.inject({
      method: "PUT",
      url: `/api/sync/records/${id}`,
      headers: { "x-oculus-sync-key": secretThere, "content-type": "application/json" },
      payload: JSON.stringify({ copy: { version: place.version, content: mine.content } }),
    });
    expect(put.statusCode).toBe(409);
    expect(put.json()).toEqual({ error: "review_required", review: "waiting" });
  });
});

describe("a copy pulled to this install, which reviews changes", () => {
  it("waits in this install's queue, and a choice that led to a rejection is spent", async () => {
    const id = ids[3] ?? "";
    // With no review there any more, the copy waiting there is saved at once.
    await step(w.b, false);
    expect(await run()).toMatchObject({ pushed: 1 });
    expect((await listed()).reviews).toEqual([]);
    await reviewed(w.a, id);
    await retitle(w.b, w.b1, id, "An invented quadrant, there");
    expect(await run()).toMatchObject({ pulled: 0, failed: 0, reviewing: 1 });
    const [change] = await waitingOf(w.a, id);
    expect(change?.reason).toBe("Copied from Invented harbour (sync)");
    expect((await listed()).reviews).toEqual([
      expect.objectContaining({ recordId: id, side: "here", state: "waiting" }),
    ]);
    await decide(w.a, change?.id ?? "", "reject");
    expect(await run()).toMatchObject({ conflicts: 1 });
    const held = (await listed()).conflicts.find((c) => c.recordId === id);
    expect(held?.rejected).toBe("here");
    const settled = await send("POST", `/api/system/sync-links/${linkId}/conflicts/${id}`, {
      keep: "here",
      localHash: held?.localHash,
      remoteHash: held?.remoteHash,
      confirm: true,
    });
    expect(settled.statusCode, settled.body).toBe(200);
    expect(await run()).toMatchObject({ pushed: 1 });
    expect(await titleIn(w.b, id)).toBe("An invented quadrant");
  });

  it("changed on both, kept from there: still reviewed here, and shown again if rejected", async () => {
    const id = ids[4] ?? "";
    await reviewed(w.a, id);
    await step(w.a, false);
    await retitle(w.a, w.a1, id, "An invented astrolabe, here");
    await step(w.a, true);
    await retitle(w.b, w.b1, id, "An invented astrolabe, there");
    await run();
    const held = (await listed()).conflicts.find((c) => c.recordId === id);
    expect(held?.rejected).toBeNull();
    const kept = await send("POST", `/api/system/sync-links/${linkId}/conflicts/${id}`, {
      keep: "there",
      localHash: held?.localHash,
      remoteHash: held?.remoteHash,
      confirm: true,
    });
    expect(kept.statusCode, kept.body).toBe(200);
    await run();
    expect(await titleIn(w.a, id)).toBe("An invented astrolabe, here");
    const [change] = await waitingOf(w.a, id);
    await decide(w.a, change?.id ?? "", "reject");
    await run();
    const again = (await listed()).conflicts.find((c) => c.recordId === id);
    expect(again).toMatchObject({ rejected: "here", chosen: null });
    expect(await readSyncResolutions(w.db, w.a, linkId)).toEqual([]);
  });
});

describe("the stored terms a proposed copy brings (D-491)", () => {
  it("are added only once it is approved", async () => {
    const TERM = {
      label: "Invented ferries",
      vocabulary: "lcsh",
      uri: "http://id.loc.gov/authorities/subjects/sh85110870",
    };
    for (const org of [w.a, w.b]) {
      ok(
        await insertTemplateVersion(w.db, {
          key: "t-subjects",
          organizationId: org,
          label: "Subjects",
          appliesTo: ["object"],
          fields: [
            field("rights", "rights"),
            field("subjects", "controlled_term", { repeatable: true }),
          ],
        }),
      );
    }
    await step(w.a, false);
    ok(await w.db.transaction((tx) => saveTerm(tx, { organizationId: w.a, term: TERM })));
    const id = await makeAs(w, w.a, w.a1, {
      kind: "object",
      title: "An invented timetable",
      templateKey: "t-subjects",
      fields: { rights: { uri: INC } },
    });
    const [set] = await w.db.rows<{ version: number }>(sql`
      SELECT version FROM public.record_sets WHERE id = ${setHere}::uuid`);
    ok(
      await w.service.saveRecordSet(at(w.a, w.a1), setHere, {
        name: "Invented shared set",
        shared: false,
        contents: { recordIds: [...ids, id] },
        expectedVersion: set?.version,
      }),
    );
    await run();
    await step(w.b, false);
    await publishAs(w, w.b, id);
    await step(w.b, true);
    const now = ok(await w.service.readRecord(at(w.a, w.a1), id as RecordId));
    ok(
      await w.service.updateRecord(
        at(w.a, w.a1),
        id as RecordId,
        { ...now.record, fields: { ...now.record.fields, subjects: [TERM] } },
        { expectedVersion: now.version },
      ),
    );
    await run();
    const termsThere = () =>
      w.db.rows<{ label: string }>(sql`
        SELECT label FROM public.terms WHERE organization_id = ${w.b}::uuid AND label = ${TERM.label}`);
    const [change] = await waitingOf(w.b, id);
    expect(change).toBeDefined();
    expect(await termsThere()).toEqual([]);
    await decide(w.b, change?.id ?? "", "approve");
    expect(await termsThere()).toEqual([{ label: TERM.label }]);
  });
});

describe("many copies waiting", () => {
  it("never fill a run: only some are asked about again, the longest unasked first", async () => {
    await step(w.b, false);
    await step(w.a, false);
    const two: string[] = [];
    for (const name of ["An invented buoy", "An invented beacon"]) {
      two.push((await makeObject(w, w.a, w.a1, name)).id);
    }
    const [set] = await w.db.rows<{ version: number }>(sql`
      SELECT version FROM public.record_sets WHERE id = ${setHere}::uuid`);
    ok(
      await w.service.saveRecordSet(at(w.a, w.a1), setHere, {
        name: "Invented shared set",
        shared: false,
        contents: { recordIds: two },
        expectedVersion: set?.version,
      }),
    );
    expect(await run()).toMatchObject({ pushed: 2 });
    for (const id of two) await publishAs(w, w.b, id);
    await step(w.b, true);
    for (const id of two) await retitle(w.a, w.a1, id, "An invented light, relit");
    expect(await run()).toMatchObject({ reviewing: 2, failed: 0 });
    const asked: string[] = [];
    const counting: SyncTransport = (method, url, headers, body, signal) => {
      if (method === "PUT") asked.push(url.pathname.split("/").at(-1) ?? "");
      return transport(method, url, headers, body, signal);
    };
    for (let i = 0; i < 4; i++) {
      await due();
      const done = await runDueSync({ ...deps(), transport: counting, reviewsAsked: 1 });
      expect(done?.report).toMatchObject({ reviewing: 2, failed: 0 });
    }
    // One a run, in turn.
    expect(asked).toHaveLength(4);
    expect(new Set(asked.slice(0, 2))).toEqual(new Set(two));
    expect(asked.slice(2)).toEqual(asked.slice(0, 2));
  });
});
