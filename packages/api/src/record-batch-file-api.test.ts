// Batch filing a set's archival units in a collection, or taking them out
// of it, over HTTP (T-147c2a, D-357): each unit the person may see is
// saved through the ordinary save of its `parentId` at the version
// previewed (a proposal where the approval step holds it), and a batch
// edit's undo takes it back. Objects aren't filed; a collection the person
// can't see answers like a missing one; the save's cycle guard holds; a
// set of another organization is 404; CSRF is required. A batch edit's
// `remove` takes a subject out. Every person and record here is invented.
import { randomUUID } from "node:crypto";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { csrfTokenFor, type OrganizationId, type RecordId, type UserId } from "@oculus/core";
import type { FastifyInstance } from "fastify";
import { OCULUS_COOKIES } from "./cookies.js";
import { buildServer } from "./server.js";
import { CSRF_HEADER, SITE_HEADER, staffApiRoutes } from "./staff-api.js";
import {
  INC,
  actorOf,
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
  url: string,
  as: string,
  body: unknown,
  {
    site = w.a1,
    csrf = true,
    method = "POST",
  }: { site?: string; csrf?: boolean; method?: "PUT" | "POST" } = {},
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
      "content-type": "application/json",
    },
    payload: JSON.stringify(body),
  });
  return {
    status: res.statusCode,
    json: res.body === "" ? {} : res.json<Record<string, unknown>>(),
  };
}

const codes = (r: { json: Record<string, unknown> }) =>
  ((r.json.issues ?? []) as { code: string }[]).map((i) => i.code);

interface Row {
  id: string;
  title: string;
  version: number;
  applies: boolean;
  movesFrom: boolean;
  editable: boolean;
  issues: { code: string }[];
}
interface Result {
  id: string;
  outcome: string;
  from?: number;
  to?: number;
  changeId?: string;
  issues?: { code: string }[];
}

const root = () => ({ organizationId: w.a, actor: actorOf(w.root) });

const unit = (title: string, level: string, parentId?: string) => ({
  kind: "archival_unit",
  title,
  level,
  templateKey: "t-unit",
  fields: {},
  ...(parentId === undefined ? {} : { parentId }),
});

async function makeSet(as: string, recordIds: string[]): Promise<string> {
  const id = randomUUID();
  const made = await call(
    `/api/sets/${id}`,
    as,
    { name: "Invented papers to file", shared: false, contents: { recordIds }, expectedVersion: 0 },
    { method: "PUT" },
  );
  expect(made.status).toBe(201);
  return id;
}

const parentOf = async (id: string) => {
  const record = ok(await w.service.readRecord(root(), id as RecordId)).record;
  return "parentId" in record ? record.parentId : undefined;
};

describe("batch filing in a collection (T-147c2a)", () => {
  it("previews, files each unit and item at the version previewed, and a batch edit's undo takes it back", async () => {
    const fonds = await makeAs(w, w.a, w.a1, unit("Invented Harbor records", "fonds"));
    const loose = await makeAs(w, w.a, w.a1, unit("Invented loose letters", "series"));
    const filed = await makeAs(w, w.a, w.a1, unit("Invented ledgers", "series", fonds));
    const lantern = await makeObject(w, w.a, w.a1, "Invented lantern to file");
    const away = await makeAs(w, w.a, w.a2, unit("Invented Site Two letters", "series"));
    // A scan is filed nowhere: it belongs where what it represents is (D-373).
    const scan = await makeAs(w, w.a, w.a1, {
      kind: "digital_asset",
      title: "Invented scan to file",
      mediaType: "image/tiff",
      templateKey: "t-asset",
      fields: {},
    });
    const setId = await makeSet("cataloger", [loose, filed, lantern.id, scan, away]);

    const preview = await call(`/api/sets/${setId}/batch-file/preview`, "cataloger", {
      action: "file",
      collectionId: fonds,
    });
    expect(preview.status).toBe(200);
    const rows = preview.json.rows as Row[];
    // The other site's unit is out of sight: neither shown nor named.
    expect(rows.map((r) => r.id)).toEqual([loose, filed, lantern.id, scan]);
    // An item (object) is filed like a unit since S-373b; a scan never.
    expect(rows.map((r) => r.applies)).toEqual([true, false, true, false]);
    expect(rows[2]?.issues).toEqual([]);
    expect(rows[3]?.issues.map((i) => i.code)).toEqual(["not_a_unit"]);
    expect(JSON.stringify(preview.json)).not.toContain("Site Two");

    const applied = await call(`/api/sets/${setId}/batch-file/apply`, "cataloger", {
      action: "file",
      collectionId: fonds,
      records: [...rows.map((r) => ({ id: r.id, version: r.version })), { id: away, version: 1 }],
      reason: "Found in the harbor boxes",
    });
    expect(applied.status).toBe(200);
    const results = applied.json.results as Result[];
    expect(results.map((r) => r.outcome)).toEqual([
      "saved",
      "unchanged",
      "saved",
      "refused",
      "refused",
    ]);
    expect(results[3]?.issues?.map((i) => i.code)).toEqual(["not_a_unit"]);
    expect(results[4]?.issues?.map((i) => i.code)).toEqual(["not_in_set"]);
    expect(await parentOf(loose)).toBe(fonds);
    expect(await parentOf(lantern.id)).toBe(fonds);
    expect(await parentOf(away)).toBeUndefined();
    const history = ok(await w.service.listVersions(root(), loose as RecordId));
    expect(JSON.stringify(history)).toContain("Batch filing of the set");

    const saved: Result = results[0] ?? { id: "", outcome: "none" };
    const undone = await call(`/api/sets/${setId}/batch-edit/undo`, "cataloger", {
      steps: [{ id: saved.id, from: saved.from, to: saved.to }],
    });
    expect(undone.status).toBe(200);
    expect((undone.json.results as Result[])[0]?.outcome).toBe("restored");
    expect(await parentOf(loose)).toBeUndefined();
  });

  it("takes out only the units filed directly in the collection", async () => {
    const fonds = await makeAs(w, w.a, w.a1, unit("Invented Mill records", "fonds"));
    const series = await makeAs(w, w.a, w.a1, unit("Invented Mill letters", "series", fonds));
    const deeper = await makeAs(w, w.a, w.a1, unit("Invented Mill letter", "item", series));
    const setId = await makeSet("cataloger", [series, deeper]);
    const preview = await call(`/api/sets/${setId}/batch-file/preview`, "cataloger", {
      action: "take",
      collectionId: fonds,
    });
    const rows = preview.json.rows as Row[];
    expect(rows.map((r) => r.applies)).toEqual([true, false]);
    const moving = await call(`/api/sets/${setId}/batch-file/preview`, "cataloger", {
      action: "file",
      collectionId: series,
    });
    // The series is filed in the fonds already: the preview says filing moves it.
    expect((moving.json.rows as Row[]).map((r) => r.movesFrom)).toEqual([true, false]);
    const applied = await call(`/api/sets/${setId}/batch-file/apply`, "cataloger", {
      action: "take",
      collectionId: fonds,
      records: rows.map((r) => ({ id: r.id, version: r.version })),
    });
    expect((applied.json.results as Result[]).map((r) => r.outcome)).toEqual([
      "saved",
      "unchanged",
    ]);
    expect(await parentOf(series)).toBeUndefined();
    expect(await parentOf(deeper)).toBe(series);
  });

  it("keeps the save's cycle guard: a unit is never filed below itself", async () => {
    const fonds = await makeAs(w, w.a, w.a1, unit("Invented Dock records", "fonds"));
    const series = await makeAs(w, w.a, w.a1, unit("Invented Dock letters", "series", fonds));
    const setId = await makeSet("cataloger", [fonds]);
    const applied = await call(`/api/sets/${setId}/batch-file/apply`, "cataloger", {
      action: "file",
      collectionId: series,
      records: [{ id: fonds, version: 1 }],
    });
    const result = (applied.json.results as Result[])[0];
    expect(result?.outcome).toBe("refused");
    expect(result?.issues?.length).toBeGreaterThan(0);
    expect(await parentOf(fonds)).toBeUndefined();
  });

  it("answers a collection out of sight, an object or nothing alike, and refuses what isn't a batch", async () => {
    const loose = await makeAs(w, w.a, w.a1, unit("Invented Bay letters", "series"));
    const elsewhere = await makeAs(w, w.a, w.a2, unit("Invented Site Two fonds", "fonds"));
    const foreign = await makeAs(w, w.b, w.b1, unit("Invented other society fonds", "fonds"));
    const lantern = await makeObject(w, w.a, w.a1, "Invented lantern as collection");
    const setId = await makeSet("cataloger", [loose]);
    for (const collectionId of [elsewhere, foreign, lantern.id, randomUUID(), "x"]) {
      for (const step of ["preview", "apply"]) {
        const r = await call(`/api/sets/${setId}/batch-file/${step}`, "cataloger", {
          action: "file",
          collectionId,
          ...(step === "apply" ? { records: [{ id: loose, version: 1 }] } : {}),
        });
        expect(codes(r)).toEqual(["unknown_collection"]);
      }
    }
    expect(await parentOf(loose)).toBeUndefined();
    const fonds = await makeAs(w, w.a, w.a1, unit("Invented Creek fonds", "fonds"));
    const bad = await call(`/api/sets/${setId}/batch-file/apply`, "cataloger", {
      action: "move",
      collectionId: fonds,
      records: [{ id: loose, version: 1 }],
    });
    expect(codes(bad)).toEqual(["invalid_action"]);
    const extra = await call(`/api/sets/${setId}/batch-file/preview`, "cataloger", {
      action: "file",
      collectionId: fonds,
      parentId: fonds,
    });
    expect(codes(extra)).toEqual(["unknown_property"]);
    const stale = await call(`/api/sets/${setId}/batch-file/apply`, "cataloger", {
      action: "file",
      collectionId: fonds,
      records: [{ id: loose, version: 7 }],
    });
    expect((stale.json.results as Result[])[0]?.issues?.map((i) => i.code)).toEqual([
      "version_conflict",
    ]);
    const outsider = await call(
      `/api/sets/${setId}/batch-file/preview`,
      "stranger",
      { action: "file", collectionId: fonds },
      { site: w.b1 },
    );
    expect(outsider.status).toBe(404);
    const noCsrf = await call(
      `/api/sets/${setId}/batch-file/apply`,
      "cataloger",
      { action: "file", collectionId: fonds, records: [{ id: loose, version: 1 }] },
      { csrf: false },
    );
    expect(noCsrf.status).toBe(403);
    expect(await parentOf(loose)).toBeUndefined();
  });

  it("shows a read-only reader the units but saves none of them", async () => {
    const fonds = await makeAs(w, w.a, w.a1, unit("Invented Pier records", "fonds"));
    const loose = await makeAs(w, w.a, w.a1, unit("Invented Pier letters", "series"));
    const setId = await makeSet("reader", [loose]);
    const preview = await call(`/api/sets/${setId}/batch-file/preview`, "reader", {
      action: "file",
      collectionId: fonds,
    });
    expect((preview.json.rows as Row[])[0]?.editable).toBe(false);
    const applied = await call(`/api/sets/${setId}/batch-file/apply`, "reader", {
      action: "file",
      collectionId: fonds,
      records: [{ id: loose, version: 1 }],
    });
    expect((applied.json.results as Result[])[0]?.issues?.map((i) => i.code)).toEqual([
      "not_permitted",
    ]);
    expect(await parentOf(loose)).toBeUndefined();
  });

  it("proposes the filing where the approval step holds the unit", async () => {
    const fonds = await makeAs(w, w.a, w.a1, unit("Invented Wharf records", "fonds"));
    const loose = await makeAs(w, w.a, w.a1, {
      ...unit("Invented Wharf letters", "series"),
      fields: { rights: { uri: INC } },
    });
    await publishAs(w, w.a, loose);
    const setId = await makeSet("cataloger", [loose]);
    ok(await w.service.changeApprovalStep(root(), true));
    try {
      const applied = await call(`/api/sets/${setId}/batch-file/apply`, "cataloger", {
        action: "file",
        collectionId: fonds,
        records: [{ id: loose, version: 2 }],
      });
      const result = (applied.json.results as Result[])[0];
      expect(result?.outcome).toBe("proposed");
      expect(await parentOf(loose)).toBeUndefined();
      const undone = await call(`/api/sets/${setId}/batch-edit/undo`, "cataloger", {
        steps: [{ id: loose, changeId: result?.changeId }],
      });
      expect((undone.json.results as Result[])[0]?.outcome).toBe("withdrawn");
    } finally {
      ok(await w.service.changeApprovalStep(root(), false));
    }
  });
});

describe("batch removing a subject (T-147c2a)", () => {
  it("takes the value out of each record's list through the ordinary save", async () => {
    const one = await makeObject(w, w.a, w.a1, "Invented lantern with a note");
    const setId = await makeSet("cataloger", [one.id]);
    const applied = await call(`/api/sets/${setId}/batch-edit/apply`, "cataloger", {
      edits: [{ field: "note", op: "remove", value: "Tin." }],
      records: [{ id: one.id, version: one.version }],
    });
    expect((applied.json.results as Result[])[0]?.outcome).toBe("saved");
    const record = ok(await w.service.readRecord(root(), one.id as RecordId)).record;
    expect(record.fields).not.toHaveProperty("note");
  });
});
