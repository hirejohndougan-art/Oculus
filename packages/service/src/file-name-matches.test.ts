// A batch upload's plan (T-114, D-233). The planner on its own (numbers in
// names, one lookup per number, ambiguity, the lookup cap), then the
// service's `matchFileNames` over a fresh database as the writer role: only
// records of the working site the person may see, nothing written, and only
// for someone who may make records there. Every record here is invented.
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import {
  fileNameMatchers,
  newOrganizationId,
  newRecordId,
  type IdentifierType,
  type Issue,
  type OrganizationId,
  type SiteId,
  type UserId,
  type Validated,
} from "@oculus/core";
import {
  grantWriterRole,
  insertIdentifierType,
  insertOrganization,
  insertTemplateVersion,
  migrate,
  openDatabase,
  sql,
  type Database,
  type Queryable,
} from "@oculus/db";
import {
  freshDatabase,
  testServerUrl,
  type TestDatabase,
} from "../../db/src/test-database.fixtures.js";
import { createService, type RecordService, type ServiceResult } from "./service.js";
import { matchFileNames, type MatchedRecord } from "./file-name-matches.js";
import { actorOf, grant, makeSite, people, type People } from "./people.fixtures.js";

const ORG = newOrganizationId();
const ARCHIVE: IdentifierType = {
  organizationId: ORG,
  key: "archive_number",
  label: "Archive number",
  pattern: "DS5C74####",
  uniqueness: "current",
};

const record = (title: string): MatchedRecord => ({
  recordId: newRecordId(),
  title,
  kind: "object",
  state: "draft",
  version: 1,
});

describe("the planner", () => {
  it("matches the first number one record holds, looking each number up once", async () => {
    const lantern = record("An invented lantern");
    const asked: string[] = [];
    const plan = await matchFileNames(
      ["DS5C740014_front.tif", "ds5c740014_back.tif", "IMG_0001.jpg", "DS5C740099.jpg"],
      fileNameMatchers([ARCHIVE]),
      (value) => {
        asked.push(value);
        return Promise.resolve(value.toUpperCase() === "DS5C740014" ? [lantern] : []);
      },
    );
    expect(asked).toEqual(["DS5C740014", "DS5C740099"]);
    expect(plan.map((p) => p.match?.record.recordId)).toEqual([
      lantern.recordId,
      lantern.recordId,
      undefined,
      undefined,
    ]);
    expect(plan[2]?.candidates).toEqual([]);
    expect(plan[3]?.candidates).toEqual([{ typeKey: "archive_number", value: "DS5C740099" }]);
  });

  it("matches nothing when a number fits more than one record", async () => {
    const plan = await matchFileNames(["DS5C740014.jpg"], fileNameMatchers([ARCHIVE]), () =>
      Promise.resolve([record("One"), record("Two")]),
    );
    expect(plan[0]?.match).toBeUndefined();
    expect(plan[0]?.ambiguous).toEqual({ value: "DS5C740014", records: 2 });
  });

  it("tries the next number when the first finds nothing", async () => {
    const lantern = record("An invented lantern");
    const plan = await matchFileNames(
      ["DS5C740001_DS5C740002.jpg"],
      fileNameMatchers([ARCHIVE]),
      (value) => Promise.resolve(value === "DS5C740002" ? [lantern] : []),
    );
    expect(plan[0]?.match?.value).toBe("DS5C740002");
  });

  it("stops looking up past the cap and says so", async () => {
    const plan = await matchFileNames(
      ["DS5C740001.jpg", "DS5C740002.jpg", "DS5C740001-b.jpg"],
      fileNameMatchers([ARCHIVE]),
      () => Promise.resolve([]),
      1,
    );
    expect(plan.map((p) => p.unchecked === true)).toEqual([false, true, false]);
  });
});

// ---------------------------------------------------------------------------

interface Setup {
  testDb: TestDatabase;
  owner: Database;
  writer: Database;
  roles: string[];
}

let setup: Promise<Setup> | undefined;
let s: Setup;
let service: RecordService;
let folks: People;
let peopleReady: Promise<People> | undefined;

async function withRole(q: Queryable, statement: string, role: string): Promise<void> {
  await q.rows(sql`SELECT set_config('oculus_test.role', ${role}, true),
                          set_config('oculus_test.statement', ${statement}, true)`);
  await q.execute(sql`DO $$ BEGIN
    EXECUTE format(current_setting('oculus_test.statement'), current_setting('oculus_test.role'));
  END $$`);
}

async function ready(): Promise<void> {
  setup ??= (async () => {
    const testDb = await freshDatabase();
    await migrate({ connectionString: testDb.url });
    const roles = [`oculus_t114_writer_${newRecordId().slice(0, 8)}`];
    const server = openDatabase(testServerUrl(), { max: 1 });
    try {
      await server.transaction((q) => withRole(q, "CREATE ROLE %I LOGIN", roles[0] ?? ""));
    } finally {
      await server.close();
    }
    const owner = openDatabase(testDb.url, { max: 4 });
    await owner.transaction((q) => grantWriterRole(q, roles[0] ?? ""));
    const u = new URL(testDb.url);
    u.username = roles[0] ?? "";
    return { testDb, owner, writer: openDatabase(u.toString(), { max: 4 }), roles };
  })();
  s = await setup;
  service = createService(s.writer);
  peopleReady ??= (async () => {
    const holding = newOrganizationId();
    ok(await insertOrganization(s.owner, { id: holding, name: "Invented Holding Society" }));
    return people(s.owner, holding);
  })();
  folks = await peopleReady;
}

beforeAll(() => ready().catch(() => undefined));

afterAll(async () => {
  const done = await setup?.catch(() => undefined);
  if (!done) return;
  for (const pool of [done.writer, done.owner]) await pool.close();
  await done.testDb.drop();
  const server = openDatabase(testServerUrl(), { max: 1 });
  try {
    for (const role of done.roles) {
      await server.transaction((q) => withRole(q, "DROP ROLE IF EXISTS %I", role));
    }
  } finally {
    await server.close();
  }
});

function ok<T>(result: Validated<T> | ServiceResult<T> | undefined): T {
  if (result === undefined) throw new Error("not found");
  if (!result.ok) throw new Error(JSON.stringify(result.issues));
  return result.value;
}

function codes(result: { ok: boolean; issues?: readonly Issue[] }): string[] {
  return result.ok ? [] : (result.issues ?? []).map((i) => i.code);
}

interface World {
  org: OrganizationId;
  here: SiteId;
  there: SiteId;
  cataloger: UserId;
  reader: UserId;
  root: UserId;
}

let count = 0;
async function world(): Promise<World> {
  count += 1;
  const tag = String(count);
  const org = newOrganizationId();
  ok(await insertOrganization(s.owner, { id: org, name: `Invented Archive ${tag}` }));
  ok(
    await insertTemplateVersion(s.owner, {
      key: "t-object",
      organizationId: org,
      label: "Object",
      appliesTo: ["object"],
      fields: [
        {
          key: "note",
          label: "Note",
          kind: "text",
          required: false,
          repeatable: false,
          visibility: "staff",
          inherited: false,
        },
      ],
    }),
  );
  for (const [key, uniqueness, pattern] of [
    ["archive_number", "current", "DS5C74####"],
    ["box_label", "none", "BOX-##"],
  ] as const) {
    ok(
      await s.owner.transaction((q) =>
        insertIdentifierType(q, { organizationId: org, key, label: key, uniqueness, pattern }),
      ),
    );
  }
  const root = folks.root;
  const here = await makeSite(service, root, org, `Invented site ${tag}`);
  const there = await makeSite(service, root, org, `Invented other site ${tag}`);
  const person = async (name: string, role: string) => {
    const userId = await folks.member(org, `${name}-${tag}`);
    await grant(service, root, org, { userId, role, siteId: here });
    return userId;
  };
  return {
    org,
    here,
    there,
    root,
    cataloger: await person("cataloger", "cataloger"),
    reader: await person("reader", "read_only"),
  };
}

const at = (w: World, user: UserId, site: SiteId | null = w.here) => ({
  organizationId: w.org,
  actor: actorOf(user),
  ...(site === null ? {} : { siteId: site }),
});

async function make(w: World, site: SiteId, title: string, type: string, value: string) {
  const made = ok(
    await service.createRecord(
      at(w, w.root, site),
      { kind: "object", title, templateKey: "t-object", fields: {} },
      { identifiers: { current: [{ type, value, primary: true }], former: [] } },
    ),
  );
  return made.record.id;
}

async function recordCount(org: OrganizationId): Promise<number> {
  const [row] = await s.owner.rows<{ n: number }>(sql`
    SELECT count(*)::int AS n FROM public.records WHERE organization_id = ${org}::uuid`);
  return row?.n ?? -1;
}

describe("matchFileNames through the service", () => {
  it("finds the working site's records by the numbers in the names, writing nothing", async () => {
    await ready();
    const w = await world();
    const lantern = await make(w, w.here, "An invented lantern", "archive_number", "DS5C740014");
    await make(w, w.there, "An invented kettle", "archive_number", "DS5C740020");
    const before = await recordCount(w.org);
    const plan = ok(
      await service.matchFileNames(at(w, w.cataloger), [
        "DS5C740014_back.tif",
        "IMG_0001.jpg",
        "DS5C740099.jpg",
        // Another site's record is never found from here.
        "DS5C740020.jpg",
      ]),
    );
    expect(plan.files.map((f) => f.match?.record.recordId)).toEqual([
      lantern,
      undefined,
      undefined,
      undefined,
    ]);
    expect(plan.files[0]?.match?.record.title).toBe("An invented lantern");
    expect(await recordCount(w.org)).toBe(before);
  });

  it("reports a number more than one record holds", async () => {
    await ready();
    const w = await world();
    await make(w, w.here, "An invented box of letters", "box_label", "BOX-07");
    await make(w, w.here, "Another invented box", "box_label", "BOX-07");
    const plan = ok(await service.matchFileNames(at(w, w.cataloger), ["BOX-07 scan.jpg"]));
    expect(plan.files[0]?.match).toBeUndefined();
    expect(plan.files[0]?.ambiguous?.records).toBe(2);
  });

  it("is only for someone who may make records on the working site", async () => {
    await ready();
    const w = await world();
    await make(w, w.here, "An invented lantern", "archive_number", "DS5C740014");
    expect(codes(await service.matchFileNames(at(w, w.reader), ["DS5C740014.jpg"]))).toEqual([
      "not_permitted",
    ]);
    expect(
      codes(await service.matchFileNames(at(w, w.cataloger, null), ["DS5C740014.jpg"])),
    ).toEqual(["site_required"]);
    // The cataloger has no role on the other site: it answers as one that isn't there.
    expect(
      codes(await service.matchFileNames(at(w, w.cataloger, w.there), ["DS5C740014.jpg"])),
    ).toEqual(["unknown_site"]);
  });

  it("refuses names that aren't a short list of text", async () => {
    await ready();
    const w = await world();
    for (const bad of [
      [],
      "DS5C740014.jpg",
      [""],
      [42],
      new Array(501).fill("a.jpg"),
      ["x".repeat(1025)],
    ]) {
      expect(codes(await service.matchFileNames(at(w, w.cataloger), bad))).toEqual([
        "invalid_file_names",
      ]);
    }
  });
});
