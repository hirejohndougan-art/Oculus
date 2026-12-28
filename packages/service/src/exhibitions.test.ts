// Physical exhibitions through the service (T-154a, D-316), over a fresh
// database as the writer role: who may read and save one, the kinds of
// records it may name, numbers, versions, history, overlaps, and that a
// record shown, or a curator, can't be deleted. Every person, site and
// record here is invented.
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
    const role = `oculus_t154a_writer_${newRecordId().slice(0, 8)}`;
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

const field = (key: string, kind: string) => ({
  key,
  label: key,
  kind,
  required: false,
  repeatable: false,
  visibility: "public",
  inherited: false,
});

interface World {
  org: OrganizationId;
  s1: SiteId;
  s2: SiteId;
  cataloger: UserId;
  reader1: UserId;
  reader2: UserId;
  lantern: RecordId;
  ledger: RecordId;
  onTwo: RecordId;
  curator: RecordId;
  place: RecordId;
}

let count = 0;
async function world(): Promise<World> {
  count += 1;
  const tag = String(count);
  const org = newOrganizationId();
  ok(await insertOrganization(s.owner, { id: org, name: `Invented Museum ${tag}` }));
  ok(
    await insertTemplateVersion(s.owner, {
      key: "t-any",
      organizationId: org,
      label: "Any",
      appliesTo: ["object", "agent", "place"],
      fields: [field("note", "text")],
    }),
  );
  const root = folks.root;
  const s1 = await makeSite(service, root, org, `Invented site one ${tag}`);
  const s2 = await makeSite(service, root, org, `Invented site two ${tag}`);
  const person = async (name: string, role: string, siteId: SiteId) => {
    const userId = await folks.member(org, `${name}-${tag}`);
    await grant(service, root, org, { userId, role, siteId });
    return userId;
  };
  const cataloger = await person("cataloger", "cataloger", s1);
  const reader1 = await person("reader1", "read_only", s1);
  const reader2 = await person("reader2", "read_only", s2);
  const make = async (siteId: SiteId, draft: Record<string, unknown>) =>
    ok(
      await service.createRecord(
        { organizationId: org, actor: actorOf(root), siteId },
        {
          templateKey: "t-any",
          fields: {},
          ...draft,
        },
      ),
    ).record.id;
  return {
    org,
    s1,
    s2,
    cataloger,
    reader1,
    reader2,
    lantern: await make(s1, { kind: "object", title: "Invented lantern" }),
    ledger: await make(s1, { kind: "object", title: "Invented ledger" }),
    onTwo: await make(s2, { kind: "object", title: "Invented other-site object" }),
    curator: await make(s1, { kind: "agent", agentType: "person", title: "Invented Curator" }),
    place: await make(s1, { kind: "place", title: "Invented Depot" }),
  };
}

const at = (organizationId: OrganizationId, userId: UserId, siteId?: SiteId) => ({
  organizationId,
  actor: actorOf(userId),
  ...(siteId === undefined ? {} : { siteId }),
});

const draft = (w: World, extra: Record<string, unknown> = {}) => ({
  number: "EX-1",
  title: "Invented railroad days",
  type: "temporary",
  status: "planned",
  opensOn: "2026-03-01",
  closesOn: "2026-06-30",
  curatorIds: [w.curator],
  objects: [{ recordId: w.lantern, section: "Depot", case: "Case 3" }],
  ...extra,
});

describe("exhibitions (T-154a)", () => {
  it("saves, lists, reads and keeps the history of an exhibition", async () => {
    await ready();
    const w = await world();
    const c = at(w.org, w.cataloger, w.s1);
    const made = ok(await service.saveExhibition(c, null, draft(w), { expectedVersion: 0 }));
    expect(made.version).toBe(1);
    expect(made.exhibition.organizationId).toBe(w.org);
    const id = made.exhibition.id;
    const changed = ok(
      await service.saveExhibition(
        c,
        id,
        draft(w, {
          title: "Invented railroad days, longer",
          objects: [{ recordId: w.lantern }, { recordId: w.ledger }],
        }),
        { expectedVersion: 1 },
      ),
    );
    expect(changed.version).toBe(2);
    expect(codes(await service.saveExhibition(c, id, draft(w), { expectedVersion: 1 }))).toEqual([
      "version_conflict",
    ]);
    expect(ok(await service.listExhibitions(c)).map((v) => v.exhibition.id)).toEqual([id]);
    expect(ok(await service.readExhibition(at(w.org, w.reader1), id)).version).toBe(2);
    expect(ok(await service.exhibitionHistory(c, id)).map((v) => v.version)).toEqual([1, 2]);
    expect(ok(await service.recordExhibitions(c, w.ledger)).map((v) => v.exhibition.id)).toEqual([
      id,
    ]);
    // Another site's record answers like a missing one; one in no exhibition, none.
    expect(codes(await service.recordExhibitions(c, w.onTwo))).toEqual(["unknown_record"]);
    expect(ok(await service.recordExhibitions(c, w.curator))).toEqual([]);
  });

  it("refuses numbers used twice, wrong kinds and records out of reach", async () => {
    await ready();
    const w = await world();
    const c = at(w.org, w.cataloger, w.s1);
    ok(await service.saveExhibition(c, null, draft(w), { expectedVersion: 0 }));
    const again = (extra: Record<string, unknown>) =>
      service.saveExhibition(c, null, draft(w, { number: "EX-2", ...extra }), {
        expectedVersion: 0,
      });
    expect(
      codes(
        await service.saveExhibition(c, null, draft(w, { number: "ex-1" }), { expectedVersion: 0 }),
      ),
    ).toEqual(["duplicate_number"]);
    expect(codes(await again({ curatorIds: [w.lantern] }))).toEqual(["not_an_agent"]);
    expect(codes(await again({ objects: [{ recordId: w.place }] }))).toEqual(["not_an_object"]);
    // Another site's record this cataloger can't see: like a missing one.
    expect(codes(await again({ objects: [{ recordId: w.onTwo }] }))).toEqual(["unknown_record"]);
    expect(codes(await again({ objects: [{ recordId: newRecordId() }] }))).toEqual([
      "unknown_record",
    ]);
    expect(codes(await again({ id: newRecordId() }))).toEqual(["not_allowed"]);
    expect(codes(await again({ organizationId: newOrganizationId() }))).toEqual(["not_allowed"]);
    expect(codes(await again({ type: "forever" }))).toEqual(["invalid_type"]);
    // Read-only people save nothing.
    expect(
      codes(
        await service.saveExhibition(at(w.org, w.reader1), null, draft(w, { number: "EX-3" }), {
          expectedVersion: 0,
        }),
      ),
    ).toEqual(["not_permitted"]);
  });

  it("shows nothing of an exhibition to someone who can't see every record it names", async () => {
    await ready();
    const w = await world();
    const made = ok(
      await service.saveExhibition(
        at(w.org, folks.root),
        null,
        draft(w, { objects: [{ recordId: w.lantern }, { recordId: w.onTwo }] }),
        { expectedVersion: 0 },
      ),
    );
    const id = made.exhibition.id;
    for (const who of [w.cataloger, w.reader2]) {
      expect(ok(await service.listExhibitions(at(w.org, who)))).toEqual([]);
      expect(codes(await service.readExhibition(at(w.org, who), id))).toEqual([
        "unknown_exhibition",
      ]);
      expect(codes(await service.exhibitionHistory(at(w.org, who), id))).toEqual([
        "unknown_exhibition",
      ]);
      expect(
        codes(await service.saveExhibition(at(w.org, who), id, draft(w), { expectedVersion: 1 })),
      ).toEqual(who === w.cataloger ? ["unknown_exhibition"] : ["not_permitted"]);
    }
    // Another organization's person: nothing either.
    const other = await world();
    expect(codes(await service.readExhibition(at(other.org, other.cataloger), id))).toEqual([
      "unknown_exhibition",
    ]);
  });

  it("warns of an object shown in two exhibitions at once, and keeps a record shown", async () => {
    await ready();
    const w = await world();
    const c = at(w.org, w.cataloger, w.s1);
    const first = ok(await service.saveExhibition(c, null, draft(w), { expectedVersion: 0 }));
    const second = ok(
      await service.saveExhibition(
        c,
        null,
        draft(w, {
          number: "EX-2",
          title: "Invented second show",
          opensOn: "2026-06-01",
          closesOn: "2026-08-01",
        }),
        { expectedVersion: 0 },
      ),
    );
    expect(second.overlaps.map((o) => [o.recordId, o.exhibitionId])).toEqual([
      [w.lantern, first.exhibition.id],
    ]);
    const deleted = await service.deleteRecord(at(w.org, folks.root, w.s1), w.lantern, {
      expectedVersion: 1,
    });
    expect(codes(deleted)).toContain("in_exhibition");
    const curatorGone = await service.deleteRecord(at(w.org, folks.root, w.s1), w.curator, {
      expectedVersion: 1,
    });
    expect(codes(curatorGone)).toContain("exhibition_curator");
  });

  it("keeps a record of an open exhibition on its site, and checks the version it overwrites", async () => {
    await ready();
    const w = await world();
    const root = at(w.org, folks.root, w.s1);
    const made = ok(await service.saveExhibition(root, null, draft(w), { expectedVersion: 0 }));
    for (const id of [w.lantern, w.curator]) {
      const read = ok(await service.readRecord(root, id));
      const moved = await service.updateRecord(
        root,
        id,
        { ...read.record, siteId: w.s2 },
        { expectedVersion: read.version },
      );
      expect(codes(moved)).toEqual(["in_open_exhibition"]);
    }
    // Installed and closed come only from installing and closing.
    expect(
      codes(
        await service.saveExhibition(root, made.exhibition.id, draft(w, { status: "closed" }), {
          expectedVersion: 1,
        }),
      ),
    ).toEqual(["use_install_or_close"]);
    // Cancelled, it no longer holds them.
    const cancelled = ok(
      await service.saveExhibition(root, made.exhibition.id, draft(w, { status: "cancelled" }), {
        expectedVersion: 1,
      }),
    );
    expect(cancelled.version).toBe(2);
    const read = ok(await service.readRecord(root, w.ledger));
    ok(
      await service.updateRecord(
        root,
        w.ledger,
        { ...read.record, siteId: w.s2 },
        { expectedVersion: read.version },
      ),
    );
    // A save naming an old version is a conflict, whatever it sends.
    expect(
      codes(
        await service.saveExhibition(root, made.exhibition.id, draft(w), { expectedVersion: 1 }),
      ),
    ).toEqual(["version_conflict"]);
  });

  it("installs: each object moves to the exhibition's place; closing brings it back (T-154c)", async () => {
    await ready();
    const w = await world();
    const c = at(w.org, w.cataloger, w.s1);
    const store = ok(
      await service.saveStorageLocation(
        c,
        null,
        { kind: "storage", name: "Invented Store Room", level: 0 },
        { expectedVersion: 0 },
      ),
    ).location;
    const gallery = ok(
      await service.saveStorageLocation(
        c,
        null,
        { kind: "display", name: "Invented East Gallery", level: 0 },
        { expectedVersion: 0 },
      ),
    ).location;
    for (const recordId of [w.lantern, w.ledger]) {
      ok(
        await service.recordMove(c, {
          recordId,
          locationId: store.id,
          movedOn: "2026-01-02",
          reason: "placement",
        }),
      );
    }
    // No place chosen yet: refused, and nothing moves.
    const bare = ok(await service.saveExhibition(c, null, draft(w), { expectedVersion: 0 }));
    expect(
      codes(await service.installExhibition(c, bare.exhibition.id, { expectedVersion: 1 })),
    ).toEqual(["no_location"]);
    // An outside or unknown location isn't one to choose.
    expect(
      codes(
        await service.saveExhibition(
          c,
          bare.exhibition.id,
          draft(w, { locationId: "a2b3c4d5-e6f7-4a8b-9c0d-1e2f3a4b5c6d" }),
          { expectedVersion: 1 },
        ),
      ),
    ).toEqual(["unknown_location"]);
    const placed = ok(
      await service.saveExhibition(
        c,
        bare.exhibition.id,
        draft(w, {
          locationId: gallery.id,
          objects: [
            { recordId: w.lantern, case: "Case 3", position: "Top shelf" },
            { recordId: w.ledger },
          ],
        }),
        { expectedVersion: 1 },
      ),
    );
    expect(placed.version).toBe(2);
    expect(
      codes(await service.installExhibition(c, bare.exhibition.id, { expectedVersion: 1 })),
    ).toEqual(["version_conflict"]);
    // A reader may not install.
    expect(
      codes(
        await service.installExhibition(at(w.org, w.reader1), bare.exhibition.id, {
          expectedVersion: 2,
        }),
      ),
    ).toEqual(["not_permitted"]);
    const installed = ok(
      await service.installExhibition(c, bare.exhibition.id, { expectedVersion: 2 }),
    );
    expect(installed.view.exhibition.status).toBe("installed");
    expect(installed.view.version).toBe(3);
    expect(installed.moved.map((m) => [m.recordId, m.reason, m.position ?? null])).toEqual([
      [w.lantern, "exhibition", "Case 3, Top shelf"],
      [w.ledger, "exhibition", null],
    ]);
    const where = ok(await service.recordStorage(c, w.lantern));
    expect(where.whereabouts?.current.id).toBe(gallery.id);
    // Moves are dated today, never back-dated to the opening day.
    const day = installed.moved[0]?.movedOn ?? "";
    expect(day >= "2026-12-01").toBe(true);
    // A save can't close it without the moves.
    expect(
      codes(
        await service.saveExhibition(
          c,
          bare.exhibition.id,
          draft(w, { status: "closed", locationId: gallery.id }),
          { expectedVersion: 3 },
        ),
      ),
    ).toEqual(["use_install_or_close"]);
    // Nor take an object off the list that closing would then leave at the gallery (S-1576).
    const withoutLedger = draft(w, { status: "installed", locationId: gallery.id });
    expect(
      codes(
        await service.saveExhibition(c, bare.exhibition.id, withoutLedger, { expectedVersion: 3 }),
      ),
    ).toEqual(["still_on_show"]);
    // The ledger comes off display early, by hand.
    ok(
      await service.recordMove(c, {
        recordId: w.ledger,
        locationId: store.id,
        movedOn: day,
        reason: "return",
      }),
    );
    // Back in the store room, it may come off the list, and go on it again.
    ok(await service.saveExhibition(c, bare.exhibition.id, withoutLedger, { expectedVersion: 3 }));
    ok(
      await service.saveExhibition(
        c,
        bare.exhibition.id,
        {
          ...withoutLedger,
          objects: [
            { recordId: w.lantern, case: "Case 3", position: "Top shelf" },
            { recordId: w.ledger },
          ],
        },
        { expectedVersion: 4 },
      ),
    );
    const closed = ok(await service.closeExhibition(c, bare.exhibition.id, { expectedVersion: 5 }));
    expect(closed.view.exhibition.status).toBe("closed");
    expect(closed.moved.map((m) => [m.recordId, m.reason, m.locationId])).toEqual([
      [w.lantern, "return", store.id],
    ]);
    expect(closed.left).toEqual([{ recordId: w.ledger, why: "not_there" }]);
    expect(ok(await service.recordStorage(c, w.lantern)).whereabouts?.current.id).toBe(store.id);
    // Closed is closed: neither installed nor closed again.
    expect(
      codes(await service.installExhibition(c, bare.exhibition.id, { expectedVersion: 6 })),
    ).toEqual(["wrong_status"]);
    expect(
      codes(await service.closeExhibition(c, bare.exhibition.id, { expectedVersion: 6 })),
    ).toEqual(["wrong_status"]);
  });

  it("leaves an object that is away, and one another exhibition still shows there", async () => {
    await ready();
    const w = await world();
    const c = at(w.org, w.cataloger, w.s1);
    const place = async (kind: string, name: string) =>
      ok(
        await service.saveStorageLocation(
          c,
          null,
          { kind, name, level: 0 },
          { expectedVersion: 0 },
        ),
      ).location;
    const store = await place("storage", "Invented Store Room");
    const lab = await place("storage", "Invented Lab");
    const gallery = await place("display", "Invented Gallery");
    for (const recordId of [w.lantern, w.ledger]) {
      ok(
        await service.recordMove(c, {
          recordId,
          locationId: store.id,
          movedOn: "2026-01-02",
          reason: "placement",
        }),
      );
    }
    // The ledger is at conservation, due back later.
    ok(
      await service.recordMove(c, {
        recordId: w.ledger,
        locationId: lab.id,
        movedOn: "2026-02-01",
        reason: "conservation",
      }),
    );
    const both = [{ recordId: w.lantern }, { recordId: w.ledger }];
    const a = ok(
      await service.saveExhibition(c, null, draft(w, { locationId: gallery.id, objects: both }), {
        expectedVersion: 0,
      }),
    );
    const installedA = ok(
      await service.installExhibition(c, a.exhibition.id, { expectedVersion: 1 }),
    );
    expect(installedA.moved.map((m) => m.recordId)).toEqual([w.lantern]);
    expect(installedA.left).toEqual([{ recordId: w.ledger, why: "away" }]);
    expect(ok(await service.recordStorage(c, w.ledger)).whereabouts?.current.id).toBe(lab.id);
    const b = ok(
      await service.saveExhibition(
        c,
        null,
        draft(w, { number: "EX-B", locationId: gallery.id, objects: [{ recordId: w.lantern }] }),
        { expectedVersion: 0 },
      ),
    );
    const installedB = ok(
      await service.installExhibition(c, b.exhibition.id, { expectedVersion: 1 }),
    );
    expect(installedB.left).toEqual([{ recordId: w.lantern, why: "already_there" }]);
    const closedA = ok(await service.closeExhibition(c, a.exhibition.id, { expectedVersion: 2 }));
    expect(closedA.moved).toEqual([]);
    expect(closedA.left).toEqual([
      { recordId: w.lantern, why: "in_another_exhibition" },
      { recordId: w.ledger, why: "not_there" },
    ]);
    const closedB = ok(await service.closeExhibition(c, b.exhibition.id, { expectedVersion: 2 }));
    expect(closedB.moved.map((m) => [m.recordId, m.locationId])).toEqual([[w.lantern, store.id]]);
  });
});
