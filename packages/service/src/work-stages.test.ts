// Custom working stages through the service (T-193, D-470), over a fresh
// database: only system managers define stage sets; moves need the stage's
// roles at the record's home site (or edit rights where a stage names
// none); checks run on the way forward; the publishing state never
// changes; every move is logged; queues and batch moves see only what the
// person may. Every person, site and record here is invented.
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import {
  newOrganizationId,
  newRecordId,
  type Issue,
  type OrganizationId,
  type RecordId,
  type SiteId,
  type UserId,
  type Validated,
} from "@oculus/core";
import {
  grantWriterRole,
  insertOrganization,
  insertTemplateVersion,
  lockArrangement,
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
import { actorOf, grant, makeSite, people, type People } from "./people.fixtures.js";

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
    const role = `oculus_t193_writer_${newRecordId().slice(0, 8)}`;
    const server = openDatabase(testServerUrl(), { max: 1 });
    try {
      await server.transaction((q) => withRole(q, "CREATE ROLE %I LOGIN", role));
    } finally {
      await server.close();
    }
    const owner = openDatabase(testDb.url, { max: 4 });
    await owner.transaction((q) => grantWriterRole(q, role));
    const u = new URL(testDb.url);
    u.username = role;
    return { testDb, owner, writer: openDatabase(u.toString(), { max: 6 }), roles: [role] };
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

const at = (organizationId: OrganizationId, userId: UserId, siteId?: SiteId) => ({
  organizationId,
  actor: actorOf(userId),
  ...(siteId === undefined ? {} : { siteId }),
});

const photoStages = {
  label: "Invented photo workflow",
  appliesTo: { kind: "object" },
  stages: [
    { key: "needs_photo", label: "Needs photography", movers: ["scanner", "site_manager"] },
    { key: "photographed", label: "Photographed", needsImage: true },
    { key: "cataloged", label: "Cataloged", requiredFields: ["note"] },
    { key: "proofread", label: "Proofread", movers: ["reviewer"] },
    { key: "ready", label: "Ready to publish" },
  ],
};

let count = 0;

async function world() {
  await ready();
  count += 1;
  const tag = String(count);
  const org = newOrganizationId();
  ok(await insertOrganization(s.owner, { id: org, name: `Invented Stages Society ${tag}` }));
  ok(
    await insertTemplateVersion(s.owner, {
      key: "t-object",
      organizationId: org,
      label: "Objects",
      appliesTo: ["object", "digital_asset"],
      fields: [
        {
          key: "note",
          label: "Note",
          kind: "text",
          required: false,
          repeatable: false,
          visibility: "public",
          inherited: false,
        },
      ],
    }),
  );
  const root = folks.root;
  const s1 = await makeSite(service, root, org, `Invented stages one ${tag}`);
  const s2 = await makeSite(service, root, org, `Invented stages two ${tag}`);
  const scanner = await folks.member(org, `scanner-${tag}`);
  await grant(service, root, org, { userId: scanner, role: "scanner", siteId: s1 });
  const cataloger = await folks.member(org, `cataloger-${tag}`);
  await grant(service, root, org, { userId: cataloger, role: "cataloger", siteId: s1 });
  const reviewer = await folks.member(org, `reviewer-${tag}`);
  await grant(service, root, org, { userId: reviewer, role: "reviewer", siteId: s1 });
  const manager2 = await folks.member(org, `manager2-${tag}`);
  await grant(service, root, org, { userId: manager2, role: "site_manager", siteId: s2 });
  const make = async (siteId: SiteId, title: string): Promise<RecordId> =>
    ok(
      await service.createRecord(
        { organizationId: org, actor: actorOf(root), siteId },
        { kind: "object", title, templateKey: "t-object", fields: {} },
      ),
    ).record.id;
  const lantern = await make(s1, "Invented lantern");
  const kettle = await make(s1, "Invented kettle");
  const jug = await make(s2, "Invented jug");
  const setId = newRecordId();
  ok(
    await service.saveStageSet(at(org, root), setId, {
      definition: photoStages,
      expectedVersion: 0,
    }),
  );
  return { org, root, s1, s2, scanner, cataloger, reviewer, manager2, lantern, kettle, jug, setId };
}

async function attachImage(org: OrganizationId, root: UserId, siteId: SiteId, of: RecordId) {
  const asset = ok(
    await service.createRecord(
      { organizationId: org, actor: actorOf(root), siteId },
      {
        kind: "digital_asset",
        title: "Invented scan",
        templateKey: "t-object",
        mediaType: "image/jpeg",
        represents: of,
        fields: {},
      },
    ),
  ).record.id;
  await s.owner.execute(sql`
    INSERT INTO public.stored_files (organization_id, id, record_id, sha256, byte_size,
      media_type, original_name, created_by, created_at)
    VALUES (${org}::uuid, ${newRecordId()}::uuid, ${asset}::uuid, ${"b".repeat(64)},
      10, 'image/jpeg', 'scan.jpg', ${actorOf(root)}, date_trunc('milliseconds', now()))`);
}

async function state(org: OrganizationId, id: RecordId): Promise<string | undefined> {
  const [row] = await s.owner.rows<{ workflow_state: string }>(sql`
    SELECT workflow_state FROM public.records
    WHERE organization_id = ${org}::uuid AND id = ${id}::uuid`);
  return row?.workflow_state;
}

describe("custom working stages (T-193)", () => {
  it("are defined by system managers only, one set per kind and type", async () => {
    const w = await world();
    const other = newRecordId();
    expect(
      codes(
        await service.saveStageSet(at(w.org, w.manager2, w.s2), other, {
          definition: { ...photoStages, appliesTo: { kind: "agent" } },
          expectedVersion: 0,
        }),
      ),
    ).toEqual(["not_permitted"]);
    expect(
      codes(
        await service.saveStageSet(at(w.org, w.root), other, {
          definition: photoStages,
          expectedVersion: 0,
        }),
      ),
    ).toEqual(["target_taken"]);
    expect(
      codes(
        await service.saveStageSet(at(w.org, w.root), other, {
          definition: { ...photoStages, stages: [] },
          expectedVersion: 0,
        }),
      ),
    ).toEqual(["no_stages"]);
    const typed = ok(
      await service.saveStageSet(at(w.org, w.root), other, {
        definition: { ...photoStages, appliesTo: { kind: "object", recordType: "photograph" } },
        expectedVersion: 0,
      }),
    );
    expect(typed.version).toBe(1);
    const listed = ok(await service.listStageSets(at(w.org, w.cataloger, w.s1)));
    expect(listed.map((x) => x.id).sort()).toEqual([w.setId, other].sort());
    expect(
      codes(
        await service.saveStageSet(at(w.org, w.root), w.setId, {
          definition: photoStages,
          expectedVersion: 7,
        }),
      ),
    ).toEqual(["version_conflict"]);
  });

  it("moves records by role and checks, never touching the publishing state, and logs each move", async () => {
    const w = await world();
    const ctx = (u: UserId) => at(w.org, u, w.s1);
    const before = await state(w.org, w.lantern);
    // Entering needs edit rights: a scanner has none.
    expect(
      codes(
        await service.moveRecordStage(ctx(w.scanner), w.lantern, {
          from: null,
          to: "needs_photo",
        }),
      ),
    ).toEqual(["not_permitted"]);
    const entered = ok(
      await service.moveRecordStage(ctx(w.cataloger), w.lantern, {
        from: null,
        to: "needs_photo",
      }),
    );
    expect(entered.stage?.key).toBe("needs_photo");
    // "Needs photography" names scanner and site manager: a cataloger can't move it on.
    expect(
      codes(
        await service.moveRecordStage(ctx(w.cataloger), w.lantern, {
          from: "needs_photo",
          to: "photographed",
        }),
      ),
    ).toEqual(["not_permitted"]);
    // A stale "from" loses.
    expect(
      codes(
        await service.moveRecordStage(ctx(w.scanner), w.lantern, {
          from: null,
          to: "photographed",
        }),
      ),
    ).toEqual(["stage_changed"]);
    ok(
      await service.moveRecordStage(ctx(w.scanner), w.lantern, {
        from: "needs_photo",
        to: "photographed",
        note: "Shot on the copy stand.",
      }),
    );
    // Past "Photographed" needs an image, and past "Cataloged" the note field.
    const blocked = await service.moveRecordStage(ctx(w.cataloger), w.lantern, {
      from: "photographed",
      to: "proofread",
    });
    expect(codes(blocked).sort()).toEqual(["missing_field", "needs_image"]);
    await attachImage(w.org, w.root, w.s1, w.lantern);
    expect(
      codes(
        await service.moveRecordStage(ctx(w.cataloger), w.lantern, {
          from: "photographed",
          to: "proofread",
        }),
      ),
    ).toEqual(["missing_field"]);
    ok(
      await service.moveRecordStage(ctx(w.cataloger), w.lantern, {
        from: "photographed",
        to: "cataloged",
      }),
    );
    // "Proofread" is the reviewer's; going back needs no checks.
    const view = ok(await service.recordStage(ctx(w.reviewer), w.lantern));
    expect(view.stage?.key).toBe("cataloged");
    expect(view.canMoveTo).toContain("proofread");
    expect(view.history.map((h) => [h.from, h.to])).toEqual([
      ["photographed", "cataloged"],
      ["needs_photo", "photographed"],
      [null, "needs_photo"],
    ]);
    expect(view.history[1]?.note).toBe("Shot on the copy stand.");
    ok(
      await service.moveRecordStage(ctx(w.cataloger), w.lantern, {
        from: "cataloged",
        to: "needs_photo",
      }),
    );
    expect(await state(w.org, w.lantern)).toBe(before);
    // The change log can't be changed.
    await expect(
      s.owner.execute(sql`DELETE FROM public.record_stage_events
        WHERE organization_id = ${w.org}::uuid`),
    ).rejects.toThrow(/never changed/);
  });

  it("only looks at a record's stage: two people with a part of the catalog never wait for each other (S-1972)", async () => {
    const w = await world();
    ok(
      await service.moveRecordStage(at(w.org, w.cataloger, w.s1), w.lantern, {
        from: null,
        to: "needs_photo",
      }),
    );
    ok(
      await insertTemplateVersion(s.owner, {
        key: "t-unit",
        organizationId: w.org,
        label: "Units",
        appliesTo: ["archival_unit"],
        fields: ["description", "creator", "date"].map((key) => ({
          key,
          label: key,
          kind: "text",
          required: false,
          repeatable: false,
          visibility: "public",
          inherited: false,
        })),
      }),
    );
    ok(
      await service.saveStageSet(at(w.org, w.root), newRecordId(), {
        definition: {
          label: "Invented unit workflow",
          appliesTo: { kind: "archival_unit" },
          stages: [{ key: "sorted", label: "Sorted" }],
        },
        expectedVersion: 0,
      }),
    );
    const unit = ok(
      await service.createRecord(at(w.org, folks.root, w.s1), {
        kind: "archival_unit",
        level: "fonds",
        title: "Invented papers",
        templateKey: "t-unit",
        fields: {},
      }),
    ).record.id;
    const part = await folks.member(w.org, `part-${w.org}`);
    await grant(service, folks.root, w.org, {
      userId: part,
      role: "cataloger",
      siteId: w.s1,
      scope: unit,
    });
    await s.owner.transaction(async (q) => {
      // Someone else is looking (the shared lock), and someone is moving this record on.
      await lockArrangement(q, w.org, "shared");
      await q.rows(sql`SELECT 1 FROM public.record_stages
        WHERE organization_id = ${w.org}::uuid FOR UPDATE`);
      const looked = await Promise.race([
        Promise.all([
          service.recordStage(at(w.org, part, w.s1), unit),
          service.recordStage(at(w.org, w.reviewer, w.s1), w.lantern),
        ]),
        new Promise<"waited">((done) => setTimeout(() => done("waited"), 3_000)),
      ]);
      expect(looked).not.toBe("waited");
    });
  });

  it("hides records of other sites, and roles held elsewhere don't count", async () => {
    const w = await world();
    // manager2 is site manager of s2 only: the s1 lantern is invisible.
    expect(
      codes(
        await service.moveRecordStage(at(w.org, w.manager2, w.s2), w.lantern, {
          from: null,
          to: "needs_photo",
        }),
      ),
    ).toEqual(["unknown_record"]);
    expect(codes(await service.recordStage(at(w.org, w.manager2, w.s2), w.lantern))).toEqual([
      "unknown_record",
    ]);
    ok(
      await service.moveRecordStage(at(w.org, w.manager2, w.s2), w.jug, {
        from: null,
        to: "needs_photo",
      }),
    );
    // A scanner of s1 can't move s2's jug on: no role there.
    expect(
      codes(
        await service.moveRecordStage(at(w.org, w.scanner, w.s1), w.jug, {
          from: "needs_photo",
          to: "photographed",
        }),
      ),
    ).toEqual(["unknown_record"]);
  });

  it("gives queues and counts for the sites the person sees, and 'mine' by role", async () => {
    const w = await world();
    for (const id of [w.lantern, w.kettle]) {
      ok(
        await service.moveRecordStage(at(w.org, w.cataloger, w.s1), id, {
          from: null,
          to: "needs_photo",
        }),
      );
    }
    ok(
      await service.moveRecordStage(at(w.org, w.manager2, w.s2), w.jug, {
        from: null,
        to: "needs_photo",
      }),
    );
    const sets = ok(await service.listStageSets(at(w.org, w.scanner, w.s1)));
    expect(sets.find((x) => x.id === w.setId)?.counts.needs_photo).toBe(2);
    const everywhere = ok(await service.listStageSets(at(w.org, w.root)));
    expect(everywhere.find((x) => x.id === w.setId)?.counts.needs_photo).toBe(3);
    const queue = ok(await service.stageQueue(at(w.org, w.scanner, w.s1), w.setId, { mine: true }));
    expect(queue.records.map((r) => r.title).sort()).toEqual([
      "Invented kettle",
      "Invented lantern",
    ]);
    const reviewerMine = ok(
      await service.stageQueue(at(w.org, w.reviewer, w.s1), w.setId, { mine: true }),
    );
    // A reviewer can edit, so stages naming no role are theirs too, but not needs_photo.
    expect(reviewerMine.records).toEqual([]);
    const paged = ok(await service.stageQueue(at(w.org, w.scanner, w.s1), w.setId, { limit: 1 }));
    expect(paged.records).toHaveLength(1);
    expect(paged.next).toBe("1");
    expect(
      codes(await service.stageQueue(at(w.org, w.scanner, w.s1), w.setId, { stages: ["nope"] })),
    ).toEqual(["invalid_stages"]);
  });

  it("refuses to drop a stage or a set that holds records", async () => {
    const w = await world();
    ok(
      await service.moveRecordStage(at(w.org, w.cataloger, w.s1), w.lantern, {
        from: null,
        to: "ready",
      }),
    );
    expect(
      codes(
        await service.saveStageSet(at(w.org, w.root), w.setId, {
          definition: { ...photoStages, stages: photoStages.stages.slice(0, 3) },
          expectedVersion: 1,
        }),
      ),
    ).toEqual(["stage_in_use"]);
    expect(codes(await service.deleteStageSet(at(w.org, w.root), w.setId, 1))).toEqual([
      "set_in_use",
    ]);
    const renamed = ok(
      await service.saveStageSet(at(w.org, w.root), w.setId, {
        definition: { ...photoStages, label: "Invented renamed workflow" },
        expectedVersion: 1,
      }),
    );
    expect(renamed.version).toBe(2);
    ok(
      await service.moveRecordStage(at(w.org, w.cataloger, w.s1), w.lantern, {
        from: "ready",
        to: null,
      }),
    );
    ok(await service.deleteStageSet(at(w.org, w.root), w.setId, 2));
  });

  it("moves a saved set's records in a batch, reporting each refusal", async () => {
    const w = await world();
    const set = newRecordId();
    ok(
      await service.saveRecordSet(at(w.org, w.cataloger, w.s1), set, {
        name: "Invented batch",
        shared: false,
        contents: { recordIds: [w.lantern, w.kettle, w.jug] },
        expectedVersion: 0,
      }),
    );
    const entered = ok(
      await service.batchMoveStage(at(w.org, w.cataloger, w.s1), set, { to: "needs_photo" }),
    );
    expect(entered).toEqual({ moved: 2, refused: [], hidden: 1 });
    const onward = ok(
      await service.batchMoveStage(at(w.org, w.cataloger, w.s1), set, { to: "photographed" }),
    );
    expect(onward.moved).toBe(0);
    expect(onward.refused.map((r) => r.issues.map((i) => i.code))).toEqual([
      ["not_permitted"],
      ["not_permitted"],
    ]);
    expect(
      codes(await service.batchMoveStage(at(w.org, w.scanner, w.s1), set, { to: "photographed" })),
    ).toEqual(["unknown_set"]);
  });
});
