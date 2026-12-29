// The Deleted list and restoring a deleted record (S-556a, D-586), through
// the service over a fresh database as the writer role: a deleted record is
// listed and put back as a draft with its history whole and both steps in
// it; a record that was published comes back as a draft; a link to a record
// deleted since is dropped and reported; a unit whose parent was deleted
// waits for the parent; only a system manager or someone who may view, edit
// and delete the whole catalog of its site may restore it, and anyone else
// is told it isn't in the list; past the days it is gone for good, for every
// writer. Every name here is invented.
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
  insertIdentifierType,
  insertOrganization,
  runCleanup,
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
    const roles = [`oculus_s556_writer_${newRecordId().slice(0, 8)}`];
    const server = openDatabase(testServerUrl(), { max: 1 });
    try {
      for (const role of roles) {
        await server.transaction((q) => withRole(q, "CREATE ROLE %I LOGIN", role));
      }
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

const field = (key: string, kind: string, extra: object = {}) => ({
  key,
  label: key,
  kind,
  required: false,
  repeatable: false,
  visibility: "staff" as const,
  inherited: false,
  ...extra,
});

interface World {
  org: OrganizationId;
  site: SiteId;
  root: UserId;
  manager: UserId;
  cataloger: UserId;
  elsewhere: UserId;
}

let count = 0;
async function world(): Promise<World> {
  count += 1;
  const tag = String(count);
  const org = newOrganizationId();
  ok(await insertOrganization(s.owner, { id: org, name: `Invented Society ${tag}` }));
  ok(
    await insertTemplateVersion(s.owner, {
      key: "t-object",
      organizationId: org,
      label: "t-object",
      appliesTo: ["object"],
      fields: [
        field("note", "text"),
        field("related", "record_link", { repeatable: true, recordKinds: ["object"] }),
        field("pair", "record_link", { recordKinds: ["object"] }),
        field("rights", "rights", { visibility: "public" }),
      ],
    }),
  );
  ok(
    await insertTemplateVersion(s.owner, {
      key: "t-unit",
      organizationId: org,
      label: "t-unit",
      appliesTo: ["archival_unit"],
      fields: [field("note", "text")],
    }),
  );
  const root = folks.root;
  const site = await makeSite(service, root, org, `Invented archive ${tag}`);
  const otherSite = await makeSite(service, root, org, `Invented library ${tag}`);
  const manager = await folks.member(org, `manager-${tag}`);
  await grant(service, root, org, { userId: manager, role: "site_manager", siteId: site });
  const cataloger = await folks.member(org, `cataloger-${tag}`);
  await grant(service, root, org, { userId: cataloger, role: "cataloger", siteId: site });
  const elsewhere = await folks.member(org, `elsewhere-${tag}`);
  await grant(service, root, org, { userId: elsewhere, role: "site_manager", siteId: otherSite });
  return { org, site, root, manager, cataloger, elsewhere };
}

const at = (w: World, user: UserId) => ({
  organizationId: w.org,
  actor: actorOf(user),
  siteId: w.site,
});

async function object(w: World, title: string, fields: object = {}) {
  return ok(
    await service.createRecord(at(w, w.root), {
      kind: "object",
      title,
      templateKey: "t-object",
      fields: { note: "Invented.", ...fields },
    }),
  );
}

async function remove(w: World, id: RecordId, version: number, reason?: string) {
  return ok(
    await service.deleteRecord(at(w, w.manager), id, {
      expectedVersion: version,
      ...(reason === undefined ? {} : { reason }),
    }),
  );
}

describe("the Deleted list and restoring (S-556a)", () => {
  it("lists a deleted record and puts it back as a draft, with both steps in its history", async () => {
    await ready();
    const w = await world();
    const made = await object(w, "Invented brass lantern");
    ok(
      await service.updateRecord(
        at(w, w.root),
        made.record.id,
        { ...made.record, fields: { note: "Invented, polished." } },
        { expectedVersion: 1 },
      ),
    );
    const deleted = await remove(w, made.record.id, 2, "Entered twice by mistake");
    expect(deleted.version).toBe(3);

    const listed = ok(await service.listDeletedRecords(at(w, w.manager)));
    expect(listed.days).toBe(30);
    expect(listed.records.map((r) => [r.recordId, r.title, r.kind, r.version])).toEqual([
      [made.record.id, "Invented brass lantern", "object", 3],
    ]);
    expect(listed.records[0]?.reason).toBe("Entered twice by mistake");
    expect(listed.records[0]?.deletedBy).not.toBe("");
    expect(listed.next).toBeNull();

    // A page's place that isn't a time is said, not an error of the server's (S-1675).
    for (const when of ["2026-13-45T00:00:00.000Z", "2026-12-28T99:00:00.000Z"]) {
      const bad = await service.listDeletedRecords(at(w, w.manager), {
        before: `${when}|${made.record.id}`,
      });
      expect(codes(bad)).toEqual(["invalid_after"]);
    }

    const restored = ok(
      await service.restoreDeletedRecord(at(w, w.manager), made.record.id, {
        reason: "Not a duplicate after all",
      }),
    );
    expect(restored.version).toBe(4);
    expect(restored.droppedLinks).toEqual([]);
    const read = ok(await service.readRecord(at(w, w.manager), made.record.id));
    expect(read.state).toBe("draft");
    expect(read.version).toBe(4);
    expect(read.record.fields).toEqual({ note: "Invented, polished." });
    expect(read.record.createdAt).toBe(made.record.createdAt);

    const history = await s.owner.rows<{ version: number; action: string; reason: string | null }>(
      sql`SELECT version, action, reason FROM public.record_versions
          WHERE organization_id = ${w.org}::uuid AND record_id = ${made.record.id}::uuid
          ORDER BY version`,
    );
    expect(history.map((h) => [h.version, h.action])).toEqual([
      [1, "save"],
      [2, "save"],
      [3, "delete"],
      [4, "restore"],
    ]);
    expect(history[3]?.reason).toBe("Not a duplicate after all");
    // The audit trail shows both steps.
    const audit = ok(await service.listVersions(at(w, w.manager), made.record.id));
    expect(audit.versions.map((v) => v.action).slice(-2)).toEqual(["delete", "restore"]);

    // Out of the list now; a second restore finds nothing to restore.
    expect(ok(await service.listDeletedRecords(at(w, w.manager))).records).toEqual([]);
    expect(codes(await service.restoreDeletedRecord(at(w, w.manager), made.record.id))).toEqual([
      "not_deleted",
    ]);
    // A living record again: saved, deleted and restored like any other.
    ok(
      await service.updateRecord(
        at(w, w.manager),
        made.record.id,
        { ...read.record, title: "Invented brass lantern, small" },
        { expectedVersion: 4 },
      ),
    );
    await remove(w, made.record.id, 5);
    expect(ok(await service.restoreDeletedRecord(at(w, w.manager), made.record.id)).version).toBe(
      7,
    );
  });

  it("brings a record that was published back as a draft", async () => {
    await ready();
    const w = await world();
    const made = await object(w, "Invented tin whistle", {
      rights: { uri: "http://rightsstatements.org/vocab/InC/1.0/" },
    });
    ok(await service.publish(at(w, w.root), made.record.id, { expectedVersion: 1 }));
    ok(await service.withdraw(at(w, w.root), made.record.id, { expectedVersion: 2 }));
    await remove(w, made.record.id, 3);
    ok(await service.restoreDeletedRecord(at(w, w.root), made.record.id));
    const read = ok(await service.readRecord(at(w, w.root), made.record.id));
    expect(read.state).toBe("draft");
  });

  it("drops links to records deleted since and says which fields lost them", async () => {
    await ready();
    const w = await world();
    const gone = await object(w, "Invented broken jug");
    const kept = await object(w, "Invented whole jug");
    const linker = await object(w, "Invented jug shelf", {
      related: [
        { recordId: gone.record.id, label: "Broken" },
        { recordId: kept.record.id, label: "Whole" },
      ],
      pair: { recordId: gone.record.id, label: "Broken" },
    });
    // The linker first (nothing may link to a record being deleted), then the jug.
    await remove(w, linker.record.id, 1);
    await remove(w, gone.record.id, 1);
    const restored = ok(await service.restoreDeletedRecord(at(w, w.manager), linker.record.id));
    expect(restored.droppedLinks).toEqual([
      { field: "pair", count: 1 },
      { field: "related", count: 1 },
    ]);
    const read = ok(await service.readRecord(at(w, w.manager), linker.record.id));
    expect(read.record.fields).toEqual({
      note: "Invented.",
      related: [{ recordId: kept.record.id, label: "Whole" }],
    });
    // The jug is still in the list, and can come back on its own.
    expect(
      ok(await service.listDeletedRecords(at(w, w.manager))).records.map((r) => r.recordId),
    ).toEqual([gone.record.id]);
  });

  it("keeps a place's name when the place's own record was deleted since (S-1652)", async () => {
    await ready();
    const w = await world();
    ok(
      await insertTemplateVersion(s.owner, {
        key: "t-place",
        organizationId: w.org,
        label: "t-place",
        appliesTo: ["place"],
        fields: [field("note", "text")],
      }),
    );
    ok(
      await insertTemplateVersion(s.owner, {
        key: "t-photo",
        organizationId: w.org,
        label: "t-photo",
        appliesTo: ["object"],
        fields: [field("made_in", "place"), field("shows", "place", { repeatable: true })],
      }),
    );
    const make = async (body: object) => ok(await service.createRecord(at(w, w.root), body));
    const place = (await make({ kind: "place", title: "Invented bend", templateKey: "t-place" }))
      .record.id;
    const uri = "https://edits.nationalmap.gov/apps/gaz-domestic/public/summary/1234567";
    const photo = await make({
      kind: "object",
      title: "Invented view",
      templateKey: "t-photo",
      fields: {
        made_in: { label: "Invented bend", uri, recordId: place },
        shows: [
          { label: "The bend", recordId: place },
          { label: "The mill" },
          { label: "The mill", recordId: place },
        ],
      },
    });
    await remove(w, photo.record.id, 1);
    await remove(w, place, 1);
    const restored = ok(await service.restoreDeletedRecord(at(w, w.manager), photo.record.id));
    expect(restored.droppedLinks).toEqual([
      { field: "made_in", count: 1 },
      { field: "shows", count: 2 },
    ]);
    const read = ok(await service.readRecord(at(w, w.manager), photo.record.id));
    expect(read.record.fields).toEqual({
      made_in: { label: "Invented bend", uri },
      shows: [{ label: "The bend" }, { label: "The mill" }],
    });
  });

  it("with check, says what a restore would do and saves nothing (S-556b)", async () => {
    await ready();
    const w = await world();
    const gone = await object(w, "Invented cracked cup");
    const linker = await object(w, "Invented cup hook", {
      pair: { recordId: gone.record.id, label: "Cracked" },
    });
    await remove(w, linker.record.id, 1);
    await remove(w, gone.record.id, 1);
    const checked = ok(
      await service.restoreDeletedRecord(at(w, w.manager), linker.record.id, { check: true }),
    );
    expect(checked.checked).toBe(true);
    expect(checked.version).toBe(3);
    expect(checked.droppedLinks).toEqual([{ field: "pair", count: 1 }]);
    // Nothing saved: still deleted, still listed, no restore version.
    expect(
      ok(await service.listDeletedRecords(at(w, w.manager))).records.map((r) => r.recordId),
    ).toContain(linker.record.id);
    const versions = await s.owner.rows<{ action: string }>(
      sql`SELECT action FROM public.record_versions
          WHERE organization_id = ${w.org}::uuid AND record_id = ${linker.record.id}::uuid
          ORDER BY version`,
    );
    expect(versions.map((v) => v.action)).toEqual(["save", "delete"]);
    // A check is refused as the restore would be.
    expect(
      codes(
        await service.restoreDeletedRecord(at(w, w.cataloger), linker.record.id, { check: true }),
      ),
    ).toEqual(["not_deleted"]);
    expect(
      codes(await service.restoreDeletedRecord(at(w, w.manager), linker.record.id, { check: 1 })),
    ).toEqual(["invalid_check"]);
    // And the restore itself still runs afterwards.
    const restored = ok(await service.restoreDeletedRecord(at(w, w.manager), linker.record.id));
    expect(restored.checked).toBeUndefined();
    expect(restored.version).toBe(3);
  });

  it("waits for a deleted parent to come back first", async () => {
    await ready();
    const w = await world();
    const fonds = ok(
      await service.createRecord(at(w, w.root), {
        kind: "archival_unit",
        level: "fonds",
        title: "Invented family papers",
        templateKey: "t-unit",
        fields: {},
      }),
    );
    const series = ok(
      await service.createRecord(at(w, w.root), {
        kind: "archival_unit",
        level: "series",
        parentId: fonds.record.id,
        title: "Invented letters",
        templateKey: "t-unit",
        fields: {},
      }),
    );
    await remove(w, series.record.id, 1);
    await remove(w, fonds.record.id, 1);
    expect(codes(await service.restoreDeletedRecord(at(w, w.manager), series.record.id))).toEqual([
      "parent_gone",
    ]);
    ok(await service.restoreDeletedRecord(at(w, w.manager), fonds.record.id));
    ok(await service.restoreDeletedRecord(at(w, w.manager), series.record.id));
    const read = ok(await service.readRecord(at(w, w.manager), series.record.id));
    expect(read.record.kind === "archival_unit" && read.record.parentId).toBe(fonds.record.id);
  });

  it("is only for those who may view, edit and delete the whole catalog of its site", async () => {
    await ready();
    const w = await world();
    const made = await object(w, "Invented iron key");
    await remove(w, made.record.id, 1);
    // A cataloger (no delete) and another site's manager: not in their list,
    // and told it isn't there.
    for (const user of [w.cataloger, w.elsewhere]) {
      expect(ok(await service.listDeletedRecords(at(w, user))).records).toEqual([]);
      expect(codes(await service.restoreDeletedRecord(at(w, user), made.record.id))).toEqual([
        "not_deleted",
      ]);
    }
    // The system manager sees it and may.
    expect(
      ok(await service.listDeletedRecords(at(w, w.root))).records.map((r) => r.recordId),
    ).toEqual([made.record.id]);
    ok(await service.restoreDeletedRecord(at(w, w.root), made.record.id));
  });

  it("is gone for good after the days, for every writer", async () => {
    await ready();
    const w = await world();
    const made = await object(w, "Invented clay pipe");
    const deleted = await remove(w, made.record.id, 1);
    // The deletion made 40 days ago (by the owner, as only a test may).
    await s.owner.transaction(async (q) => {
      await q.execute(
        sql`ALTER TABLE public.record_versions DISABLE TRIGGER zzzz_record_versions_append_only`,
      );
      await q.execute(sql`
        UPDATE public.record_versions SET recorded_at = date_trunc('milliseconds', now() - interval '40 days')
        WHERE organization_id = ${w.org}::uuid AND record_id = ${made.record.id}::uuid
          AND version = ${deleted.version}`);
      await q.execute(
        sql`ALTER TABLE public.record_versions ENABLE ALWAYS TRIGGER zzzz_record_versions_append_only`,
      );
    });
    expect(ok(await service.listDeletedRecords(at(w, w.root))).records).toEqual([]);
    expect(codes(await service.restoreDeletedRecord(at(w, w.root), made.record.id))).toEqual([
      "too_late",
    ]);
    // The database refuses it too, whoever writes: the row and a restore version.
    await expect(
      s.writer.transaction(async (q) => {
        await q.execute(sql`
          INSERT INTO public.records (id, organization_id, site_id, kind, template_key, title,
                                      fields, created_at, updated_at, version, workflow_state)
          VALUES (${made.record.id}::uuid, ${w.org}::uuid, ${w.site}::uuid, 'object', 't-object',
                  'Invented clay pipe', '{}'::jsonb, date_trunc('milliseconds', now()), date_trunc('milliseconds', now()), ${deleted.version + 1}, 'draft')`);
        await q.execute(sql`
          INSERT INTO public.record_versions (organization_id, record_id, version, record, actor,
                                              action)
          SELECT organization_id, id, version, public.record_snapshot(r), 'system:direct_sql',
                 'restore'
          FROM public.records r
          WHERE organization_id = ${w.org}::uuid AND id = ${made.record.id}::uuid`);
      }),
    ).rejects.toThrow(/deleted longer ago/);
    // A longer setting brings it back into the list.
    await s.owner.execute(sql`
      INSERT INTO public.system_settings (singleton, settings, version, changed_by)
      VALUES (true, '{"sessionIdleMinutes": 30, "sessionAbsoluteMinutes": 720,
                      "deletedRecordDays": 60}'::jsonb, 1, ${w.root}::uuid)
      ON CONFLICT (singleton) DO UPDATE SET settings = EXCLUDED.settings,
        version = public.system_settings.version + 1, changed_at = now()`);
    try {
      const listed = ok(await service.listDeletedRecords(at(w, w.root)));
      expect(listed.days).toBe(60);
      expect(listed.records.map((r) => r.recordId)).toEqual([made.record.id]);
    } finally {
      await s.owner.execute(sql`
        UPDATE public.system_settings
        SET settings = settings - 'deletedRecordDays', version = version + 1, changed_at = now()`);
    }
  });

  it("makes a deletion past the days final in the cleanup, never restored after (S-584)", async () => {
    await ready();
    const w = await world();
    const old = await object(w, "Invented tin whistle");
    const oldDeletion = await remove(w, old.record.id, 1);
    const recent = await object(w, "Invented wooden top");
    await remove(w, recent.record.id, 1);
    const back = async (version: number) =>
      s.owner.transaction(async (q) => {
        await q.execute(
          sql`ALTER TABLE public.record_versions DISABLE TRIGGER zzzz_record_versions_append_only`,
        );
        await q.execute(sql`
          UPDATE public.record_versions SET recorded_at = date_trunc('milliseconds', now() - interval '40 days')
          WHERE organization_id = ${w.org}::uuid AND record_id = ${old.record.id}::uuid
            AND version = ${version}`);
        await q.execute(
          sql`ALTER TABLE public.record_versions ENABLE ALWAYS TRIGGER zzzz_record_versions_append_only`,
        );
      });
    await back(oldDeletion.version);
    const finals = async () =>
      (
        await s.owner.rows<{ record_id: string; deletion_version: number }>(sql`
          SELECT record_id::text AS record_id, deletion_version FROM public.final_deletions
          WHERE organization_id = ${w.org}::uuid ORDER BY record_id`)
      ).map((r) => [r.record_id, r.deletion_version]);
    // A deletion still within the days can't be marked, even by direct SQL.
    await expect(
      s.writer.execute(sql`
        INSERT INTO public.final_deletions (organization_id, record_id, deletion_version)
        VALUES (${w.org}::uuid, ${recent.record.id}::uuid, 2)`),
    ).rejects.toThrow(/past the days/);
    // The cleanup, as the writer runs it: the old deletion only, once.
    await runCleanup(s.writer);
    expect(await finals()).toEqual([[old.record.id, oldDeletion.version]]);
    await runCleanup(s.writer);
    expect(await finals()).toEqual([[old.record.id, oldDeletion.version]]);
    // Raising the days brings back only what isn't final.
    await s.owner.execute(sql`
      INSERT INTO public.system_settings (singleton, settings, version, changed_by)
      VALUES (true, '{"sessionIdleMinutes": 30, "sessionAbsoluteMinutes": 720,
                      "deletedRecordDays": 60}'::jsonb, 1, ${w.root}::uuid)
      ON CONFLICT (singleton) DO UPDATE SET settings = EXCLUDED.settings,
        version = public.system_settings.version + 1, changed_at = now()`);
    try {
      expect(
        ok(await service.listDeletedRecords(at(w, w.root))).records.map((r) => r.recordId),
      ).toEqual([recent.record.id]);
      expect(codes(await service.restoreDeletedRecord(at(w, w.root), old.record.id))).toEqual([
        "too_late",
      ]);
      // The database refuses it, for every writer.
      await expect(
        s.writer.transaction(async (q) => {
          await q.execute(sql`
            INSERT INTO public.records (id, organization_id, site_id, kind, template_key, title,
                                        fields, created_at, updated_at, version, workflow_state)
            VALUES (${old.record.id}::uuid, ${w.org}::uuid, ${w.site}::uuid, 'object', 't-object',
                    'Invented tin whistle', '{}'::jsonb, date_trunc('milliseconds', now()),
                    date_trunc('milliseconds', now()), ${oldDeletion.version + 1}, 'draft')`);
          await q.execute(sql`
            INSERT INTO public.record_versions (organization_id, record_id, version, record, actor,
                                                action)
            SELECT organization_id, id, version, public.record_snapshot(r), 'system:direct_sql',
                   'restore'
            FROM public.records r
            WHERE organization_id = ${w.org}::uuid AND id = ${old.record.id}::uuid`);
        }),
      ).rejects.toThrow(/final/);
      // A mark is never taken away, even by the owner.
      await expect(
        s.writer.execute(sql`DELETE FROM public.final_deletions
                             WHERE organization_id = ${w.org}::uuid`),
      ).rejects.toThrow(/permission denied/);
      await expect(
        s.owner.execute(sql`DELETE FROM public.final_deletions
                            WHERE organization_id = ${w.org}::uuid`),
      ).rejects.toThrow(/only grows/);
      // The recent one still comes back.
      ok(await service.restoreDeletedRecord(at(w, w.root), recent.record.id));
    } finally {
      await s.owner.execute(sql`
        UPDATE public.system_settings
        SET settings = settings - 'deletedRecordDays', version = version + 1, changed_at = now()`);
    }
  });

  it("puts back its Labels and Notices from their log", async () => {
    await ready();
    const w = await world();
    const made = await object(w, "Invented reed mat");
    ok(
      await service.setRecordLabels(at(w, w.root), made.record.id, {
        labels: [{ code: "notice_tk" }],
      }),
    );
    await remove(w, made.record.id, 1);
    ok(await service.restoreDeletedRecord(at(w, w.manager), made.record.id));
    const labels = ok(await service.recordLabels(at(w, w.manager), made.record.id));
    expect(labels.labels.map((l) => l.code)).toEqual(["notice_tk"]);
  });

  it("refuses, for every writer, a restore that isn't the record as it was deleted", async () => {
    await ready();
    const w = await world();
    const made = await object(w, "Invented pewter cup");
    const deleted = await remove(w, made.record.id, 1);
    const putBack = (title: string, fields: string) =>
      s.writer.transaction(async (q) => {
        await q.execute(sql`
          INSERT INTO public.records (id, organization_id, site_id, kind, template_key, title,
                                      fields, created_at, updated_at, version, workflow_state)
          VALUES (${made.record.id}::uuid, ${w.org}::uuid, ${w.site}::uuid, 'object', 't-object',
                  ${title}, ${fields}::jsonb, ${made.record.createdAt}::timestamptz,
                  date_trunc('milliseconds', now()), ${deleted.version + 1}, 'draft')`);
        await q.execute(sql`
          INSERT INTO public.record_versions (organization_id, record_id, version, record, actor,
                                              action)
          SELECT organization_id, id, version, public.record_snapshot(r), 'system:direct_sql',
                 'restore'
          FROM public.records r
          WHERE organization_id = ${w.org}::uuid AND id = ${made.record.id}::uuid`);
      });
    await expect(putBack("Invented silver cup", '{"note": "Invented."}')).rejects.toThrow(
      /as it was deleted/,
    );
    await expect(putBack("Invented pewter cup", '{"note": "Changed."}')).rejects.toThrow(
      /as it was deleted/,
    );
    // As it was (a field may only be dropped): accepted.
    await putBack("Invented pewter cup", "{}");
  });

  it("keeps the database's rules: only a restore after a deletion, and as a draft", async () => {
    await ready();
    const w = await world();
    const made = await object(w, "Invented glass bead");
    // A restore version of a living record is refused.
    await expect(
      s.writer.transaction(async (q) => {
        await q.execute(sql`
          UPDATE public.records SET version = version + 1, updated_at = date_trunc('milliseconds', now())
          WHERE organization_id = ${w.org}::uuid AND id = ${made.record.id}::uuid`);
        await q.execute(sql`
          INSERT INTO public.record_versions (organization_id, record_id, version, record, actor,
                                              action)
          SELECT organization_id, id, version, public.record_snapshot(r), 'system:direct_sql',
                 'restore'
          FROM public.records r
          WHERE organization_id = ${w.org}::uuid AND id = ${made.record.id}::uuid`);
      }),
    ).rejects.toThrow(/follows the record's deletion/);
    const deleted = await remove(w, made.record.id, 1);
    // Put back as anything but a draft, or as a new record at version 1: refused.
    await expect(
      s.writer.execute(sql`
        INSERT INTO public.records (id, organization_id, site_id, kind, template_key, title,
                                    fields, created_at, updated_at, version, workflow_state)
        VALUES (${made.record.id}::uuid, ${w.org}::uuid, ${w.site}::uuid, 'object', 't-object',
                'Invented glass bead', '{}'::jsonb, date_trunc('milliseconds', now()), date_trunc('milliseconds', now()), ${deleted.version + 1},
                'withdrawn')`),
    ).rejects.toThrow(/comes back as a draft/);
    await expect(
      s.writer.execute(sql`
        INSERT INTO public.records (id, organization_id, site_id, kind, template_key, title,
                                    fields, created_at, updated_at, version)
        VALUES (${made.record.id}::uuid, ${w.org}::uuid, ${w.site}::uuid, 'object', 't-object',
                'Invented glass bead', '{}'::jsonb, date_trunc('milliseconds', now()), date_trunc('milliseconds', now()), 1)`),
    ).rejects.toThrow(/used before/);
    // A row put back without its restore version doesn't commit.
    await expect(
      s.writer.execute(sql`
        INSERT INTO public.records (id, organization_id, site_id, kind, template_key, title,
                                    fields, created_at, updated_at, version, workflow_state)
        VALUES (${made.record.id}::uuid, ${w.org}::uuid, ${w.site}::uuid, 'object', 't-object',
                'Invented glass bead', '{}'::jsonb, date_trunc('milliseconds', now()), date_trunc('milliseconds', now()), ${deleted.version + 1}, 'draft')`),
    ).rejects.toThrow(/without storing its version/);
  });
});

describe("a record whose template needs its number (S-717)", () => {
  const numbered = async (w: World) => {
    ok(
      await s.owner.transaction((q) =>
        insertIdentifierType(q, {
          organizationId: w.org,
          key: "object_number",
          label: "Object number",
          uniqueness: "current",
        }),
      ),
    );
    ok(
      await insertTemplateVersion(s.owner, {
        key: "t-numbered",
        organizationId: w.org,
        label: "t-numbered",
        appliesTo: ["object"],
        fields: [field("number", "identifier", { required: true })],
      }),
    );
  };
  const withNumber = async (w: World, title: string, value: string) =>
    ok(
      await service.createRecord(
        at(w, w.root),
        {
          kind: "object",
          title,
          templateKey: "t-numbered",
          fields: { number: { type: "object_number", value } },
        },
        {
          identifiers: {
            current: [{ type: "object_number", value, primary: true }],
            former: [{ type: "object_number", value: `OLD-${value}`, note: "Invented." }],
          },
        },
      ),
    );
  const held = async (w: World, id: RecordId) =>
    (
      await s.owner.rows<{ value: string }>(sql`
        SELECT value FROM public.record_identifiers
        WHERE organization_id = ${w.org}::uuid AND record_id = ${id}::uuid ORDER BY value`)
    ).map((r) => r.value);

  it("is deleted with its numbers once asked, and comes back with them", async () => {
    await ready();
    const w = await world();
    await numbered(w);
    const made = await withNumber(w, "Invented pewter jug", "INV-1");
    const id = made.record.id;
    // Not without saying so: its numbers would go with it.
    expect(codes(await service.deleteRecord(at(w, w.manager), id, { expectedVersion: 1 }))).toEqual(
      ["holds_identifiers"],
    );
    expect(
      codes(
        await service.deleteRecord(at(w, w.manager), id, {
          expectedVersion: 1,
          dropNumbers: "yes",
        } as never),
      ),
    ).toEqual(["invalid_option"]);
    ok(await service.deleteRecord(at(w, w.manager), id, { expectedVersion: 1, dropNumbers: true }));
    expect(await held(w, id)).toEqual([]);

    // The check says it would come back, and saves nothing.
    const checked = ok(await service.restoreDeletedRecord(at(w, w.manager), id, { check: true }));
    expect(checked.version).toBe(3);
    expect(await held(w, id)).toEqual([]);

    const restored = ok(await service.restoreDeletedRecord(at(w, w.manager), id));
    expect(restored.version).toBe(3);
    expect(await held(w, id)).toEqual(["INV-1"]);
    const read = ok(await service.readRecord(at(w, w.manager), id));
    expect(read.record.fields).toEqual({ number: { type: "object_number", value: "INV-1" } });
    // The restore version shows the numbers it holds, the former one too.
    const [version] = await s.owner.rows<{ identifiers: unknown }>(sql`
      SELECT identifiers FROM public.record_versions
      WHERE organization_id = ${w.org}::uuid AND record_id = ${id}::uuid AND version = 3`);
    expect(version?.identifiers).toEqual({
      object_number: {
        current: [{ value: "INV-1", primary: true }],
        former: [{ value: "OLD-INV-1", note: "Invented." }],
      },
    });
  });

  it("waits while another record holds one of its numbers, never quoting it", async () => {
    await ready();
    const w = await world();
    await numbered(w);
    const first = await withNumber(w, "Invented copper kettle", "INV-7");
    const id = first.record.id;
    ok(await service.deleteRecord(at(w, w.manager), id, { expectedVersion: 1, dropNumbers: true }));
    // Free meanwhile: another record takes it.
    const other = await withNumber(w, "Invented iron kettle", "INV-7");
    const refused = await service.restoreDeletedRecord(at(w, w.manager), id);
    expect(codes(refused)).toEqual(["number_taken"]);
    expect(JSON.stringify(refused)).not.toContain("INV-7");
    expect(
      codes(await service.restoreDeletedRecord(at(w, w.manager), id, { check: true })),
    ).toEqual(["number_taken"]);
    // Still in the list, nothing stored.
    expect(
      ok(await service.listDeletedRecords(at(w, w.manager))).records.map((r) => r.recordId),
    ).toContain(id);
    // Once the other record gives it up, it comes back.
    ok(
      await service.deleteRecord(at(w, w.manager), other.record.id, {
        expectedVersion: 1,
        dropNumbers: true,
      }),
    );
    ok(await service.restoreDeletedRecord(at(w, w.manager), id));
    expect(await held(w, id)).toEqual(["INV-7"]);
  });

  it("leaves off numbers taken off through an identifier save before the deletion", async () => {
    await ready();
    const w = await world();
    const made = await object(w, "Invented glass float");
    ok(
      await s.owner.transaction((q) =>
        insertIdentifierType(q, {
          organizationId: w.org,
          key: "loan_number",
          label: "Loan number",
          uniqueness: "current",
        }),
      ),
    );
    const id = made.record.id;
    ok(
      await service.saveIdentifiers(
        at(w, w.root),
        id,
        { current: [{ type: "loan_number", value: "L-1", primary: true }], former: [] },
        { expectedVersion: 1 },
      ),
    );
    ok(
      await service.saveIdentifiers(
        at(w, w.root),
        id,
        { current: [], former: [] },
        {
          expectedVersion: 2,
          confirmDropped: [{ type: "loan_number", value: "L-1" }],
        },
      ),
    );
    await remove(w, id, 3);
    ok(await service.restoreDeletedRecord(at(w, w.manager), id));
    expect(await held(w, id)).toEqual([]);
  });
});
